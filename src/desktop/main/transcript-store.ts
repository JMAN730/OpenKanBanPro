import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

export interface TranscriptStoreOptions {
  readonly sessionsRoot: string;
  readonly debounceMs?: number;
  readonly rotationBytes?: number;
  readonly maxPendingBytes?: number;
}

export interface TranscriptChunk {
  readonly kind: "live" | "rotated";
  readonly sequence: number;
  readonly bytes: number;
  readonly text: string;
}

export interface SessionTranscript {
  readonly totalBytes: number;
  readonly chunks: readonly TranscriptChunk[];
}

interface Writer {
  buffer: string;
  timer: NodeJS.Timeout | undefined;
  queue: Promise<void>;
}

export class TranscriptStoreError extends Error {
  public constructor(
    public readonly code: "INVALID_SESSION_ID" | "TRANSCRIPT_BUFFER_FULL",
  ) {
    super(code);
    this.name = "TranscriptStoreError";
  }
}

function assertSessionId(sessionId: string): void {
  if (
    !/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId) ||
    sessionId === "." ||
    sessionId === ".."
  ) {
    throw new TranscriptStoreError("INVALID_SESSION_ID");
  }
}

async function readGzip(path: string): Promise<Buffer> {
  const parts: Buffer[] = [];
  const gunzip = createGunzip();
  gunzip.on("data", (part: Buffer) => {
    parts.push(part);
  });
  await pipeline(createReadStream(path), gunzip);
  return Buffer.concat(parts);
}

export class TranscriptStore {
  readonly #sessionsRoot: string;
  readonly #debounceMs: number;
  readonly #rotationBytes: number;
  readonly #maxPendingBytes: number;
  readonly #writers = new Map<string, Writer>();

  public constructor(options: TranscriptStoreOptions) {
    this.#sessionsRoot = options.sessionsRoot;
    this.#debounceMs = options.debounceMs ?? 50;
    this.#rotationBytes = options.rotationBytes ?? 5 * 1024 * 1024;
    this.#maxPendingBytes = options.maxPendingBytes ?? 1024 * 1024;
  }

  public append(sessionId: string, chunk: string): void {
    assertSessionId(sessionId);
    const writer = this.#writer(sessionId);
    if (
      Buffer.byteLength(writer.buffer, "utf8") +
        Buffer.byteLength(chunk, "utf8") >
      this.#maxPendingBytes
    ) {
      void this.flush(sessionId);
      if (Buffer.byteLength(chunk, "utf8") > this.#maxPendingBytes) {
        throw new TranscriptStoreError("TRANSCRIPT_BUFFER_FULL");
      }
    }
    writer.buffer += chunk;
    if (writer.timer !== undefined) {
      clearTimeout(writer.timer);
    }
    writer.timer = setTimeout(() => {
      writer.timer = undefined;
      void this.flush(sessionId);
    }, this.#debounceMs);
    writer.timer.unref();
  }

  public async flush(sessionId: string): Promise<void> {
    assertSessionId(sessionId);
    const writer = this.#writer(sessionId);
    if (writer.timer !== undefined) {
      clearTimeout(writer.timer);
      writer.timer = undefined;
    }
    const content = writer.buffer;
    writer.buffer = "";
    if (content.length === 0) {
      await writer.queue;
      return;
    }

    const operation = writer.queue
      .catch(() => undefined)
      .then(async () => {
        const directory = join(this.#sessionsRoot, sessionId);
        const livePath = join(directory, "transcript.log");
        await mkdir(directory, { recursive: true });
        await appendFile(livePath, content, { encoding: "utf8", flag: "a" });
        const metadata = await stat(livePath);
        if (metadata.size >= this.#rotationBytes) {
          await this.#rotate(directory, livePath);
        }
      });
    writer.queue = operation;
    await operation;
  }

  public async read(sessionId: string): Promise<SessionTranscript> {
    assertSessionId(sessionId);
    await this.flush(sessionId);
    const directory = join(this.#sessionsRoot, sessionId);
    await mkdir(directory, { recursive: true });
    const livePath = join(directory, "transcript.log");
    let live = Buffer.alloc(0);
    try {
      live = await readFile(livePath);
    } catch (error) {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "ENOENT"
      ) {
        throw error;
      }
    }

    const chunks: TranscriptChunk[] = [
      {
        kind: "live",
        sequence: 0,
        bytes: live.byteLength,
        text: live.toString("utf8"),
      },
    ];
    const entries = await readdir(directory);
    const rotations = new Map<number, { path: string; gzip: boolean }>();
    for (const entry of entries) {
      const match = /^transcript\.log\.(\d+)(\.gz)?$/.exec(entry);
      const sequenceText = match?.[1];
      if (sequenceText === undefined) {
        continue;
      }
      const sequence = Number.parseInt(sequenceText, 10);
      const gzip = match?.[2] === ".gz";
      const current = rotations.get(sequence);
      if (current === undefined || gzip) {
        rotations.set(sequence, { path: join(directory, entry), gzip });
      }
    }
    for (const [sequence, source] of [...rotations.entries()].sort(
      ([left], [right]) => right - left,
    )) {
      const bytes = source.gzip
        ? await readGzip(source.path)
        : await readFile(source.path);
      chunks.push({
        kind: "rotated",
        sequence,
        bytes: bytes.byteLength,
        text: bytes.toString("utf8"),
      });
    }

    return {
      chunks,
      totalBytes: chunks.reduce((total, chunk) => total + chunk.bytes, 0),
    };
  }

  public async close(): Promise<void> {
    await Promise.all(
      [...this.#writers.keys()].map(async (sessionId) => this.flush(sessionId)),
    );
  }

  #writer(sessionId: string): Writer {
    let writer = this.#writers.get(sessionId);
    if (writer === undefined) {
      writer = { buffer: "", timer: undefined, queue: Promise.resolve() };
      this.#writers.set(sessionId, writer);
    }
    return writer;
  }

  async #rotate(directory: string, livePath: string): Promise<void> {
    const entries = await readdir(directory);
    const sequence =
      entries.reduce((highest, entry) => {
        const match = /^transcript\.log\.(\d+)(?:\.gz)?$/.exec(entry);
        return match?.[1] === undefined
          ? highest
          : Math.max(highest, Number.parseInt(match[1], 10));
      }, 0) + 1;
    const rawPath = `${livePath}.${sequence}`;
    const gzipPath = `${rawPath}.gz`;
    const temporaryGzipPath = `${gzipPath}.tmp`;
    await rename(livePath, rawPath);
    await writeFile(livePath, "");
    try {
      await pipeline(
        createReadStream(rawPath),
        createGzip(),
        createWriteStream(temporaryGzipPath, { flags: "wx" }),
      );
      await rename(temporaryGzipPath, gzipPath);
      await unlink(rawPath);
    } catch (error) {
      await unlink(temporaryGzipPath).catch(() => undefined);
      throw error;
    }
  }
}

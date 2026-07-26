import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { writeFile as writeFileImpl } from "node:fs/promises";
import { extname, join } from "node:path";

import { z } from "zod";

import { parseSafeYamlMapping } from "@core/formats/safe-yaml";

import type { UpdateDriver } from "./updater-boundary";

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_ARTIFACT_BYTES = 512 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;

export class UpdateDriverError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "UpdateDriverError";
  }
}

const releaseFileSchema = z
  .object({
    url: z.string().min(1).max(2_048),
    sha512: z.string().min(16).max(512),
  })
  .passthrough();

const manifestSchema = z
  .object({
    version: z.string().min(1).max(64),
    path: z.string().min(1).max(2_048).optional(),
    sha512: z.string().min(16).max(512).optional(),
    files: z.array(releaseFileSchema).max(16).optional(),
  })
  .passthrough();

function manifestFileName(platform: NodeJS.Platform): string {
  if (platform === "darwin") {
    return "latest-mac.yml";
  }
  if (platform === "linux") {
    return "latest-linux.yml";
  }
  return "latest.yml";
}

/**
 * Appends `name` as a single, opaque path segment on `providerUrl`'s own
 * origin. `encodeURIComponent` prevents any `/` or `..` inside `name` (which
 * originates from a fetched manifest) from escaping that segment.
 */
function joinProviderPath(providerUrl: string, name: string): string {
  const target = new URL(providerUrl);
  const base = target.pathname.endsWith("/")
    ? target.pathname
    : `${target.pathname}/`;
  target.pathname = `${base}${encodeURIComponent(name)}`;
  target.search = "";
  target.hash = "";
  return target.toString();
}

function parseSemver(
  version: string,
): readonly [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version.trim());
  if (match === null) {
    return undefined;
  }
  const [, major, minor, patch] = match;
  if (major === undefined || minor === undefined || patch === undefined) {
    return undefined;
  }
  return [Number(major), Number(minor), Number(patch)];
}

function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseSemver(candidate);
  const installed = parseSemver(current);
  if (next === undefined || installed === undefined) {
    return false;
  }
  for (let index = 0; index < 3; index += 1) {
    const a = next[index] ?? 0;
    const b = installed[index] ?? 0;
    if (a !== b) {
      return a > b;
    }
  }
  return false;
}

function sameDigest(actualBase64: string, expectedBase64: string): boolean {
  try {
    const actual = Buffer.from(actualBase64, "base64");
    const expected = Buffer.from(expectedBase64, "base64");
    return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
    );
  } catch {
    return false;
  }
}

export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  headers: { get(name: string): string | null };
}

export type FetchLike = (
  url: string,
  init: { readonly signal: AbortSignal; readonly redirect: "error" },
) => Promise<FetchResponseLike>;

export interface GenericProviderUpdateDriverOptions {
  /** The currently running app version (e.g. `app.getVersion()`). */
  readonly currentVersion: string;
  /** A writable directory to stage the downloaded artifact in. */
  readonly downloadDirectory: string;
  readonly platform?: NodeJS.Platform;
  readonly fetch?: FetchLike;
  readonly writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  /** Hands the verified, downloaded installer to the OS (e.g. `shell.openPath`). */
  readonly openInstaller: (filePath: string) => Promise<void>;
}

interface PendingRelease {
  readonly version: string;
  readonly artifactUrl: string;
  readonly sha512: string;
  readonly fileName: string;
}

/**
 * A thin, dependency-free `UpdateDriver` that checks a trusted HTTPS
 * "generic provider" style feed (an electron-builder `latest*.yml` manifest)
 * and, on install, downloads exactly one checksummed artifact and hands it to
 * the OS to launch. It never links `electron-updater` and never silently
 * auto-installs: every network target is re-derived from the boundary's own
 * validated `providerUrl`, and every downgrade or malformed manifest is a
 * hard failure rather than a best-effort fallback.
 */
export class GenericProviderUpdateDriver implements UpdateDriver {
  readonly #currentVersion: string;
  readonly #downloadDirectory: string;
  readonly #platform: NodeJS.Platform;
  readonly #fetch: FetchLike;
  readonly #writeFile: (path: string, data: Uint8Array) => Promise<void>;
  readonly #openInstaller: (filePath: string) => Promise<void>;
  #pending: PendingRelease | undefined;

  public constructor(options: GenericProviderUpdateDriverOptions) {
    this.#currentVersion = options.currentVersion;
    this.#downloadDirectory = options.downloadDirectory;
    this.#platform = options.platform ?? process.platform;
    this.#fetch = options.fetch ?? (globalThis.fetch);
    this.#writeFile = options.writeFile ?? writeFileImpl;
    this.#openInstaller = options.openInstaller;
  }

  public async check(input: {
    readonly providerUrl: string;
    readonly allowDowngrade: false;
  }): Promise<{ readonly version: string }> {
    const manifestUrl = joinProviderPath(
      input.providerUrl,
      manifestFileName(this.#platform),
    );
    const response = await this.#request(manifestUrl);
    const text = await response.text();
    if (text.length > MAX_MANIFEST_BYTES) {
      throw new UpdateDriverError("UPDATE_MANIFEST_TOO_LARGE");
    }

    let mapping: Record<string, unknown>;
    try {
      mapping = parseSafeYamlMapping(text);
    } catch {
      throw new UpdateDriverError("UPDATE_MANIFEST_INVALID");
    }
    const manifest = manifestSchema.parse(mapping);
    const fileEntry = manifest.files?.[0];
    const fileName = manifest.path ?? fileEntry?.url;
    const sha512 = manifest.sha512 ?? fileEntry?.sha512;
    if (fileName === undefined || sha512 === undefined) {
      throw new UpdateDriverError("UPDATE_MANIFEST_INCOMPLETE");
    }
    if (!isNewerVersion(manifest.version, this.#currentVersion)) {
      throw new UpdateDriverError("NO_UPDATE_AVAILABLE");
    }

    this.#pending = {
      version: manifest.version,
      artifactUrl: joinProviderPath(input.providerUrl, fileName),
      sha512,
      fileName,
    };
    return { version: manifest.version };
  }

  public async install(): Promise<void> {
    const pending = this.#pending;
    if (pending === undefined) {
      throw new UpdateDriverError("NO_PENDING_UPDATE");
    }
    const response = await this.#request(pending.artifactUrl);
    const lengthHeader = response.headers.get("content-length");
    if (
      lengthHeader !== null &&
      Number(lengthHeader) > MAX_ARTIFACT_BYTES
    ) {
      throw new UpdateDriverError("UPDATE_ARTIFACT_TOO_LARGE");
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_ARTIFACT_BYTES) {
      throw new UpdateDriverError("UPDATE_ARTIFACT_TOO_LARGE");
    }
    const digest = createHash("sha512").update(buffer).digest("base64");
    if (!sameDigest(digest, pending.sha512)) {
      throw new UpdateDriverError("UPDATE_CHECKSUM_MISMATCH");
    }

    const filePath = join(
      this.#downloadDirectory,
      `open-kanban-update-${randomBytes(8).toString("hex")}${extname(pending.fileName)}`,
    );
    await this.#writeFile(filePath, buffer);
    await this.#openInstaller(filePath);
    this.#pending = undefined;
  }

  async #request(url: string): Promise<FetchResponseLike> {
    const target = new URL(url);
    if (target.protocol !== "https:") {
      throw new UpdateDriverError("UPDATE_URL_UNTRUSTED");
    }
    const response = await this.#fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "error",
    });
    if (!response.ok) {
      throw new UpdateDriverError("UPDATE_REQUEST_FAILED");
    }
    return response;
  }
}

import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

import { assertAuthoritativePath, assertContained } from "./path-policy";

export interface AtomicChange {
  readonly relativePath: string;
  readonly content?: Uint8Array | string;
  readonly delete?: boolean;
  readonly expectedHash?: string;
}

export interface AtomicTransactionInput {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly recoveryStoreRoot: string;
  readonly recoveryCopyId: string;
  readonly reason: string;
  readonly changes: readonly AtomicChange[];
}

interface Original {
  readonly path: string;
  readonly relativePath: string;
  readonly exists: boolean;
  readonly bytes: Uint8Array;
  readonly mode: number | null;
  readonly hash: string;
}

function sha256(value: Uint8Array): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

async function writeDurably(path: string, bytes: Uint8Array): Promise<void> {
  const handle = await open(path, "wx", 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function ensurePrivateRecoveryRoot(
  input: AtomicTransactionInput,
): Promise<string> {
  const requested = resolve(input.recoveryStoreRoot);
  await mkdir(requested, { recursive: true, mode: 0o700 });
  const canonical = await realpath(requested);
  const projectRelative = relative(input.projectRoot, canonical);
  if (
    projectRelative === "" ||
    (projectRelative !== ".." &&
      !projectRelative.startsWith(`..${sep}`) &&
      !isAbsolute(projectRelative))
  ) {
    throw new Error("RECOVERY_STORE_INSIDE_PROJECT");
  }
  return canonical;
}

export async function commitAtomicTransaction(
  input: AtomicTransactionInput,
): Promise<void> {
  if (input.changes.length === 0) {
    return;
  }
  const recoveryRoot = await ensurePrivateRecoveryRoot(input);
  const copyRoot = join(
    recoveryRoot,
    input.projectId,
    input.recoveryCopyId,
  );
  const originalsRoot = join(copyRoot, "originals");
  await mkdir(originalsRoot, { recursive: true, mode: 0o700 });

  const originals: Original[] = [];
  for (const change of [...input.changes].sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath),
  )) {
    const target = join(input.projectRoot, change.relativePath);
    assertContained(input.projectRoot, target);
    await assertAuthoritativePath(input.projectRoot, target, true);
    let bytes = new Uint8Array();
    let exists = true;
    let mode: number | null = null;
    try {
      const metadata = await stat(target);
      if (!metadata.isFile()) {
        throw new Error("TRANSACTION_TARGET_NOT_FILE");
      }
      bytes = await readFile(target);
      mode = metadata.mode;
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        exists = false;
      } else {
        throw error;
      }
    }
    const hash = sha256(bytes);
    if (change.expectedHash !== undefined && change.expectedHash !== hash) {
      throw new Error("TRANSACTION_EXPECTED_HASH_MISMATCH");
    }
    if (change.delete === true && !exists) {
      throw new Error("TRANSACTION_DELETE_MISSING");
    }
    if (change.delete !== true && change.content === undefined) {
      throw new Error("TRANSACTION_CONTENT_MISSING");
    }
    originals.push({
      path: target,
      relativePath: change.relativePath,
      exists,
      bytes,
      mode,
      hash,
    });
    if (exists) {
      const backup = join(originalsRoot, change.relativePath);
      await mkdir(dirname(backup), { recursive: true, mode: 0o700 });
      await copyFile(target, backup);
      if (mode !== null) {
        await chmod(backup, mode);
      }
    }
  }

  const manifest = {
    version: 1,
    reason: input.reason,
    files: originals.map((item) => ({
      relativePath: item.relativePath.replaceAll("\\", "/"),
      size: item.bytes.byteLength,
      sha256: item.hash,
      existed: item.exists,
      ...(item.mode === null ? {} : { mode: item.mode }),
    })),
  };
  await writeFile(
    join(copyRoot, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    { encoding: "utf8", flag: "wx", mode: 0o600 },
  );

  const journalPath = join(copyRoot, "journal.json");
  await writeFile(
    journalPath,
    `${JSON.stringify({
      version: 1,
      state: "prepared",
      changes: input.changes.map((change) =>
        change.relativePath.replaceAll("\\", "/"),
      ),
    })}\n`,
    { encoding: "utf8", flag: "wx", mode: 0o600 },
  );

  const staged: Array<{ target: string; temporary: string; bytes: Uint8Array }> =
    [];
  try {
    for (const change of input.changes) {
      if (change.delete === true) {
        continue;
      }
      const target = join(input.projectRoot, change.relativePath);
      await mkdir(dirname(target), { recursive: true });
      await assertAuthoritativePath(input.projectRoot, dirname(target));
      const temporary = join(
        dirname(target),
        `.${basename(target)}.open-kanban-${input.recoveryCopyId}.tmp`,
      );
      const bytes =
        typeof change.content === "string"
          ? Buffer.from(change.content, "utf8")
          : (change.content as Uint8Array);
      await writeDurably(temporary, bytes);
      const verified = await readFile(temporary);
      if (sha256(verified) !== sha256(bytes)) {
        throw new Error("TRANSACTION_STAGE_VERIFY_FAILED");
      }
      staged.push({ target, temporary, bytes });
    }

    for (const change of input.changes) {
      const target = join(input.projectRoot, change.relativePath);
      if (change.delete === true) {
        await rm(target);
      } else {
        const item = staged.find((entry) => entry.target === target);
        if (item === undefined) {
          throw new Error("TRANSACTION_STAGE_MISSING");
        }
        await rename(item.temporary, item.target);
        const verified = await readFile(item.target);
        if (sha256(verified) !== sha256(item.bytes)) {
          throw new Error("TRANSACTION_COMMIT_VERIFY_FAILED");
        }
      }
    }
    await writeFile(
      journalPath,
      `${JSON.stringify({
        version: 1,
        state: "committed",
        changes: input.changes.map((change) =>
          change.relativePath.replaceAll("\\", "/"),
        ),
      })}\n`,
      "utf8",
    );
  } catch (error) {
    for (const item of staged) {
      await rm(item.temporary, { force: true });
    }
    for (const original of originals.toReversed()) {
      if (!original.exists) {
        await rm(original.path, { force: true });
        continue;
      }
      const rollback = join(
        dirname(original.path),
        `.${basename(original.path)}.open-kanban-rollback-${input.recoveryCopyId}.tmp`,
      );
      await rm(rollback, { force: true });
      await writeDurably(rollback, original.bytes);
      await rename(rollback, original.path);
      if (original.mode !== null) {
        await chmod(original.path, original.mode);
      }
    }
    await writeFile(
      journalPath,
      `${JSON.stringify({
        version: 1,
        state: "rolled-back",
        changes: input.changes.map((change) =>
          change.relativePath.replaceAll("\\", "/"),
        ),
      })}\n`,
      "utf8",
    );
    throw error;
  }
}

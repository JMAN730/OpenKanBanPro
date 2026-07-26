import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

import { LIMITS } from "../model/limits";

const windowsReservedName =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/iu;

export class PathPolicyError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "PathPolicyError";
  }
}

export function assertSafeBasename(value: string): void {
  if (
    value === "" ||
    value.includes("\0") ||
    value.includes("/") ||
    value.includes("\\") ||
    value === "." ||
    value === ".." ||
    value.endsWith(".") ||
    value.endsWith(" ") ||
    isAbsolute(value) ||
    windowsReservedName.test(value) ||
    (process.platform === "win32" && value.includes(":")) ||
    Buffer.byteLength(value, "utf8") > LIMITS.segmentBytes
  ) {
    throw new PathPolicyError("UNSAFE_BASENAME");
  }
}

export function assertContained(root: string, target: string): void {
  const rel = relative(root, target);
  if (
    rel === "" ||
    (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel))
  ) {
    const segments = rel === "" ? [] : rel.split(sep);
    if (
      segments.length > LIMITS.pathDepth ||
      Buffer.byteLength(rel, "utf8") > LIMITS.relativePathBytes
    ) {
      throw new PathPolicyError("PATH_LIMIT");
    }
    return;
  }
  throw new PathPolicyError("PATH_ESCAPE");
}

export async function canonicalizeApprovedRoot(input: string): Promise<string> {
  const absolute = resolve(input);
  const canonical = await realpath(absolute);
  const metadata = await lstat(canonical);
  if (!metadata.isDirectory()) {
    throw new PathPolicyError("PROJECT_ROOT_NOT_DIRECTORY");
  }
  return canonical;
}

export async function assertAuthoritativePath(
  canonicalRoot: string,
  target: string,
  allowMissing = false,
): Promise<void> {
  assertContained(canonicalRoot, target);
  const rel = relative(canonicalRoot, target);
  const parts = rel === "" ? [] : rel.split(sep);
  let current = canonicalRoot;
  for (const part of parts) {
    current = resolve(current, part);
    let metadata;
    try {
      metadata = await lstat(current);
    } catch (error) {
      if (
        allowMissing &&
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return;
      }
      throw error;
    }
    if (metadata.isSymbolicLink()) {
      throw new PathPolicyError("AUTHORITATIVE_SYMLINK");
    }
    const resolved = await realpath(current);
    assertContained(canonicalRoot, resolved);
  }
}


import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

const WINDOWS_DEVICE_NAME =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

export class PathSecurityError extends Error {
  public constructor(
    public readonly code:
      | "PATH_ESCAPE"
      | "SYMLINK_FORBIDDEN"
      | "UNSAFE_PATH_SEGMENT",
  ) {
    super(code);
    this.name = "PathSecurityError";
  }
}

export function assertSafeBasename(segment: string): string {
  const normalized = segment.normalize("NFC");
  if (
    normalized.length === 0 ||
    normalized === "." ||
    normalized === ".." ||
    normalized.includes("\0") ||
    normalized.includes("/") ||
    normalized.includes("\\") ||
    normalized.includes(":") ||
    normalized.endsWith(".") ||
    normalized.endsWith(" ") ||
    isAbsolute(normalized) ||
    /^[a-zA-Z]:/.test(normalized) ||
    /^\\\\/.test(normalized) ||
    WINDOWS_DEVICE_NAME.test(normalized) ||
    Buffer.byteLength(normalized, "utf8") > 255
  ) {
    throw new PathSecurityError("UNSAFE_PATH_SEGMENT");
  }
  return normalized;
}

function assertContained(root: string, candidate: string): void {
  const difference = relative(root, candidate);
  if (
    difference === ".." ||
    difference.startsWith(`..\\`) ||
    difference.startsWith("../") ||
    isAbsolute(difference)
  ) {
    throw new PathSecurityError("PATH_ESCAPE");
  }
}

async function canonicalRoot(projectRoot: string): Promise<string> {
  const root = await realpath(projectRoot);
  const metadata = await lstat(root);
  if (!metadata.isDirectory()) {
    throw new PathSecurityError("PATH_ESCAPE");
  }
  return root;
}

async function rejectLinkedComponents(
  root: string,
  segments: readonly string[],
  requireFinal: boolean,
): Promise<string> {
  const safeSegments = segments.map(assertSafeBasename);
  let candidate = root;
  let missingComponent = false;
  for (const segment of safeSegments) {
    candidate = join(candidate, segment);
    assertContained(root, resolve(candidate));
    if (missingComponent) {
      continue;
    }
    try {
      const metadata = await lstat(candidate);
      if (metadata.isSymbolicLink()) {
        throw new PathSecurityError("SYMLINK_FORBIDDEN");
      }
    } catch (error) {
      if (
        error instanceof PathSecurityError ||
        (requireFinal &&
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code !== "ENOENT")
      ) {
        throw error;
      }
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        if (requireFinal) {
          throw error;
        }
        missingComponent = true;
        continue;
      }
      throw error;
    }
  }

  if (requireFinal) {
    const resolved = await realpath(candidate);
    assertContained(root, resolved);
    return resolved;
  }
  return candidate;
}

export async function resolveContainedExistingPath(
  projectRoot: string,
  segments: readonly string[],
): Promise<string> {
  const root = await canonicalRoot(projectRoot);
  return rejectLinkedComponents(root, segments, true);
}

export async function resolveContainedNewPath(
  projectRoot: string,
  segments: readonly string[],
): Promise<string> {
  const root = await canonicalRoot(projectRoot);
  return rejectLinkedComponents(root, segments, false);
}

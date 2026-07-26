import { EXPORT_LIMITS } from "./limits";

export class ExportPathError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "ExportPathError";
  }
}

const windowsReservedName =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/iu;

/**
 * Validates a ZIP archive entry path against the hardening contract:
 * forward slashes, Unicode NFC, safe segments, deterministic bytes. Absolute
 * paths, drive/UNC prefixes, `.`/`..`, NUL, backslashes, empty segments, and
 * over-length segments are rejected.
 */
export function assertSafeZipEntryPath(path: string): void {
  if (path === "" || path !== path.normalize("NFC")) {
    throw new ExportPathError("ZIP_PATH_INVALID");
  }
  if (path.includes("\\") || path.includes("\0")) {
    throw new ExportPathError("ZIP_PATH_UNSAFE_CHARACTER");
  }
  if (path.startsWith("/") || /^[A-Za-z]:/u.test(path)) {
    throw new ExportPathError("ZIP_PATH_ABSOLUTE");
  }
  if (Buffer.byteLength(path, "utf8") > EXPORT_LIMITS.maxEntryPathBytes) {
    throw new ExportPathError("ZIP_PATH_LIMIT");
  }
  const segments = path.split("/");
  for (const segment of segments) {
    if (
      segment === "" ||
      segment === "." ||
      segment === ".." ||
      segment.endsWith(" ") ||
      segment.endsWith(".") ||
      windowsReservedName.test(segment) ||
      Buffer.byteLength(segment, "utf8") > 255
    ) {
      throw new ExportPathError("ZIP_PATH_SEGMENT_UNSAFE");
    }
  }
}

/** Lowercase, hyphenated slug safe for use as a filename or folder segment. */
export function slugify(value: string, fallback = "item"): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return slug === "" ? fallback : slug;
}

/**
 * Returns `base`, or `base-2`, `base-3`, ... on collision, recording the
 * chosen name in `used` so subsequent calls stay deterministic.
 */
export function uniqueSlug(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  let candidate = `${base}-${suffix}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

/** Trims trailing whitespace, e.g. a Ticket body's trailing newline. */
export function trimTrailingWhitespace(value: string): string {
  return value.replace(/\s+$/u, "");
}

/** RFC 4180 field escaping: quotes fields containing a comma, quote, or newline. */
export function csvField(value: string): string {
  if (/[",\n\r]/u.test(value)) {
    return `"${value.replace(/"/gu, '""')}"`;
  }
  return value;
}

export function csvRow(values: readonly string[]): string {
  return values.map(csvField).join(",");
}

/** Joins Ticket tags for a flat/CSV cell without colliding with the CSV delimiter. */
export function joinTags(tags: readonly string[]): string {
  return tags.join(";");
}

/**
 * Strips control characters and non-printable-ASCII codepoints so text is
 * safe to embed in a PDF content stream string literal, then escapes the
 * PDF string-literal metacharacters.
 */
export function sanitizePdfText(value: string): string {
  /* eslint-disable no-control-regex -- intentional C0/control strip for PDF literals */
  const withoutControls = value.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu,
    "",
  );
  /* eslint-enable no-control-regex */
  const asciiOnly = withoutControls.replace(/[^\x20-\x7E]/gu, "?");
  return asciiOnly
    .replace(/\\/gu, "\\\\")
    .replace(/\(/gu, "\\(")
    .replace(/\)/gu, "\\)");
}

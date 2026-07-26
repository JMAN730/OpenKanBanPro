import { parseDocument } from "yaml";

import { assertBoundedJsonValue } from "./safe-data";

export class SafeYamlError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "SafeYamlError";
  }
}

export function parseSafeYamlMapping(source: string): Record<string, unknown> {
  const document = parseDocument(source, {
    uniqueKeys: true,
  });
  if (document.errors.length > 0 || document.warnings.length > 0) {
    throw new SafeYamlError("YAML_AMBIGUOUS");
  }
  let value: unknown;
  try {
    value = document.toJS({ maxAliasCount: 0 });
  } catch {
    throw new SafeYamlError("YAML_UNSAFE");
  }
  assertBoundedJsonValue(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new SafeYamlError("YAML_NOT_MAPPING");
  }
  return value;
}

export function splitMarkdownFrontmatter(source: string): {
  frontmatter: string;
  body: string;
} {
  const normalized = source.replaceAll("\r\n", "\n");
  if (!normalized.startsWith("---\n")) {
    throw new SafeYamlError("FRONTMATTER_MISSING");
  }
  const end = normalized.indexOf("\n---\n", 4);
  if (end < 0) {
    throw new SafeYamlError("FRONTMATTER_UNTERMINATED");
  }
  return {
    frontmatter: normalized.slice(4, end),
    body: normalized.slice(end + 5).replace(/^\n/u, ""),
  };
}


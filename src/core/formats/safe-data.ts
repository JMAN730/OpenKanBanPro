import { LIMITS } from "../model/limits";
import type { JsonValue } from "../model/types";

export class StructuredDataLimitError extends Error {
  public constructor(public readonly code: "DEPTH_LIMIT" | "NODE_LIMIT") {
    super(code);
    this.name = "StructuredDataLimitError";
  }
}

export function assertBoundedJsonValue(value: unknown): asserts value is JsonValue {
  const pending: Array<{ value: unknown; depth: number }> = [
    { value, depth: 0 },
  ];
  const seen = new Set<object>();
  let nodes = 0;

  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) {
      break;
    }
    nodes += 1;
    if (nodes > LIMITS.structuredNodes) {
      throw new StructuredDataLimitError("NODE_LIMIT");
    }
    if (current.depth > LIMITS.structuredDepth) {
      throw new StructuredDataLimitError("DEPTH_LIMIT");
    }

    const item = current.value;
    if (
      item === null ||
      typeof item === "string" ||
      typeof item === "boolean" ||
      (typeof item === "number" && Number.isFinite(item))
    ) {
      continue;
    }
    if (typeof item !== "object") {
      throw new TypeError("Structured data contains an unsupported value.");
    }
    if (seen.has(item)) {
      throw new TypeError("Structured data contains a cycle or alias.");
    }
    seen.add(item);

    if (Array.isArray(item)) {
      for (const child of item) {
        pending.push({ value: child, depth: current.depth + 1 });
      }
      continue;
    }

    const prototype = Object.getPrototypeOf(item) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Structured data contains a custom object.");
    }
    for (const child of Object.values(item)) {
      pending.push({ value: child, depth: current.depth + 1 });
    }
  }
}

export function takeExtensions(
  value: Readonly<Record<string, unknown>>,
  knownKeys: ReadonlySet<string>,
): Record<string, JsonValue> {
  const extensions: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!knownKeys.has(key)) {
      assertBoundedJsonValue(item);
      extensions[key] = item;
    }
  }
  return extensions;
}


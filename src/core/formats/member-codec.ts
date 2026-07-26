import { stringify } from "yaml";

import type { JsonValue, Member } from "../model/types";
import { takeExtensions } from "./safe-data";
import { hashBytes } from "./ticket-codec";
import {
  parseSafeYamlMapping,
  splitMarkdownFrontmatter,
} from "./safe-yaml";

const memberIdPattern = /^[A-Za-z0-9_-]{1,128}$/u;
const knownKeys = new Set(["id", "name", "kind", "status", "reportsTo"]);

export function decodeMember(
  source: string,
  filenameStem: string,
): Member {
  const split = splitMarkdownFrontmatter(source);
  const row = parseSafeYamlMapping(split.frontmatter);
  if (
    !memberIdPattern.test(filenameStem) ||
    row["id"] !== filenameStem ||
    typeof row["name"] !== "string" ||
    row["name"].trim() === ""
  ) {
    throw new Error("MEMBER_SCHEMA_INVALID");
  }
  const kind = row["kind"] ?? "agent";
  if (kind !== "human" && kind !== "agent") {
    throw new Error("MEMBER_SCHEMA_INVALID");
  }
  const status = row["status"];
  if (
    status !== undefined &&
    status !== "active" &&
    status !== "paused" &&
    status !== "retired"
  ) {
    throw new Error("MEMBER_SCHEMA_INVALID");
  }
  if (
    row["reportsTo"] !== undefined &&
    typeof row["reportsTo"] !== "string"
  ) {
    throw new Error("MEMBER_SCHEMA_INVALID");
  }
  return {
    id: filenameStem,
    name: row["name"],
    kind,
    ...(status === undefined ? {} : { status }),
    ...(typeof row["reportsTo"] === "string"
      ? { reportsTo: row["reportsTo"] }
      : {}),
    body: split.body,
    hash: hashBytes(source),
    extensions: takeExtensions(row, knownKeys),
  };
}

export function encodeMember(member: Member): string {
  const document: Record<string, JsonValue> = {
    ...member.extensions,
    id: member.id,
    name: member.name,
    kind: member.kind,
    ...(member.status === undefined ? {} : { status: member.status }),
    ...(member.reportsTo === undefined ? {} : { reportsTo: member.reportsTo }),
  };
  return `---\n${stringify(document, { lineWidth: 0 }).trimEnd()}\n---\n\n${member.body}`;
}

export function withMemberHash(member: Member): {
  readonly member: Member;
  readonly source: string;
} {
  const source = encodeMember(member);
  return { member: { ...member, hash: hashBytes(source) }, source };
}


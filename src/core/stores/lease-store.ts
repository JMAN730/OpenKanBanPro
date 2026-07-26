import { join } from "node:path";

import { readUtf8Bounded } from "../filesystem/read-bounded";
import { assertBoundedJsonValue } from "../formats/safe-data";
import { hashBytes } from "../formats/ticket-codec";
import { LIMITS } from "../model/limits";
import type { Lease } from "../model/types";

const resourcePattern =
  /^(?:agents-yaml|board|tickets\/[A-Za-z0-9_.-]{1,128}|member\/[A-Za-z0-9_.-]{1,128}|profiles\/[A-Za-z0-9_.-]{1,128})$/u;

export function validateLeaseResource(resource: string): boolean {
  return resourcePattern.test(resource);
}

export function leaseRelativePath(resource: string): string {
  return `.kanban/leases/${resource.replaceAll("/", "__")}.json`;
}

export function encodeLease(lease: Lease): string {
  return `${JSON.stringify(lease, null, 2)}\n`;
}

export async function readLease(
  projectRoot: string,
  resource: string,
): Promise<{ lease: Lease; hash: string } | null> {
  const path = join(projectRoot, leaseRelativePath(resource));
  let source: string;
  try {
    source = await readUtf8Bounded(path, LIMITS.metadataBytes);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return null;
    }
    throw error;
  }
  const value: unknown = JSON.parse(source);
  assertBoundedJsonValue(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("LEASE_INVALID");
  }
  const row = value as Record<string, unknown>;
  const holder = row["holder"];
  if (
    row["resource"] !== resource ||
    typeof row["acquiredAt"] !== "string" ||
    typeof row["expiresAt"] !== "string" ||
    typeof row["ttlSeconds"] !== "number" ||
    !Number.isInteger(row["ttlSeconds"]) ||
    holder === null ||
    typeof holder !== "object" ||
    Array.isArray(holder) ||
    typeof (holder as Record<string, unknown>)["machineId"] !== "string"
  ) {
    throw new Error("LEASE_INVALID");
  }
  const holderRow = holder as Record<string, unknown>;
  return {
    hash: hashBytes(source),
    lease: {
      resource,
      holder: {
        machineId: holderRow["machineId"] as string,
        ...(typeof holderRow["memberId"] === "string"
          ? { memberId: holderRow["memberId"] }
          : {}),
        ...(typeof holderRow["sessionId"] === "string"
          ? { sessionId: holderRow["sessionId"] }
          : {}),
      },
      acquiredAt: row["acquiredAt"],
      expiresAt: row["expiresAt"],
      ttlSeconds: row["ttlSeconds"],
    },
  };
}


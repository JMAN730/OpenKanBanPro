import { appendFile } from "node:fs/promises";
import { join } from "node:path";

import { assertAuthoritativePath } from "../filesystem/path-policy";
import type { JsonValue, ProjectActor } from "../model/types";

export interface AuditReceipt {
  readonly verb: string;
  readonly args: Readonly<Record<string, JsonValue>>;
  readonly actor: ProjectActor;
  readonly result: Readonly<Record<string, JsonValue>>;
}

export async function appendAuditReceipt(
  projectRoot: string,
  at: Date,
  receipt: AuditReceipt,
): Promise<void> {
  const path = join(projectRoot, ".kanban", "audit.ndjson");
  await assertAuthoritativePath(projectRoot, path, true);
  const record = {
    ts: at.toISOString(),
    kpShimVersion: "open-kanban/1",
    verb: receipt.verb,
    args: receipt.args,
    actor: {
      ...(receipt.actor.memberId === undefined
        ? {}
        : { memberId: receipt.actor.memberId }),
      machineId: receipt.actor.machineId,
    },
    machineId: receipt.actor.machineId,
    sessionId: receipt.actor.sessionId ?? null,
    result: receipt.result,
  };
  await appendFile(path, `${JSON.stringify(record)}\n`, {
    encoding: "utf8",
    flag: "a",
  });
}


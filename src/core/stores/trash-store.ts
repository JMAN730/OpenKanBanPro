import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rmdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  assertAuthoritativePath,
  assertContained,
} from "../filesystem/path-policy";

interface TrashMoveInput {
  readonly projectRoot: string;
  readonly ticketId: string;
  readonly transactionId: string;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

async function writeJournal(
  path: string,
  state: "prepared" | "committed" | "rolled-back",
  operation: "delete" | "restore",
  ticketId: string,
): Promise<void> {
  await writeFile(
    path,
    `${JSON.stringify({
      version: 1,
      state,
      operation,
      ticketId,
    })}\n`,
    "utf8",
  );
}

export async function softDeleteTicket(
  input: TrashMoveInput & { readonly deletedAt: string },
): Promise<Uint8Array> {
  const ticketSource = join(
    input.projectRoot,
    "tickets",
    `${input.ticketId}.md`,
  );
  const attachmentSource = join(
    input.projectRoot,
    "attachments",
    input.ticketId,
  );
  const trashRoot = join(
    input.projectRoot,
    ".kanban",
    "trash",
    input.ticketId,
  );
  const ticketDestination = join(trashRoot, `${input.ticketId}.md`);
  const attachmentDestination = join(trashRoot, "attachments");
  const transactions = join(input.projectRoot, ".kanban", ".transactions");
  const journal = join(
    transactions,
    `trash-${input.ticketId}-${input.transactionId}.json`,
  );
  for (const path of [
    ticketSource,
    attachmentSource,
    trashRoot,
    ticketDestination,
    attachmentDestination,
    transactions,
    journal,
  ]) {
    assertContained(input.projectRoot, path);
  }
  await assertAuthoritativePath(input.projectRoot, ticketSource);
  await assertAuthoritativePath(input.projectRoot, attachmentSource, true);
  await assertAuthoritativePath(input.projectRoot, trashRoot, true);
  if (await exists(trashRoot)) {
    throw new Error("TRASH_COLLISION");
  }
  const bytes = await readFile(ticketSource);
  await mkdir(trashRoot, { recursive: true });
  await mkdir(transactions, { recursive: true });
  await writeJournal(journal, "prepared", "delete", input.ticketId);
  const attachmentExists = await exists(attachmentSource);
  let attachmentMoved = false;
  let ticketMoved = false;
  try {
    if (attachmentExists) {
      await rename(attachmentSource, attachmentDestination);
      attachmentMoved = true;
    }
    await rename(ticketSource, ticketDestination);
    ticketMoved = true;
    const metaTemporary = join(
      trashRoot,
      `.meta.json.${input.transactionId}.tmp`,
    );
    await writeFile(
      metaTemporary,
      `${JSON.stringify({ deletedAt: input.deletedAt }, null, 2)}\n`,
      { encoding: "utf8", flag: "wx" },
    );
    await rename(metaTemporary, join(trashRoot, "meta.json"));
    await writeJournal(journal, "committed", "delete", input.ticketId);
    await rm(journal, { force: true });
    return bytes;
  } catch (error) {
    if (ticketMoved) {
      await rename(ticketDestination, ticketSource);
    }
    if (attachmentMoved) {
      await rename(attachmentDestination, attachmentSource);
    }
    await writeJournal(journal, "rolled-back", "delete", input.ticketId);
    await rm(trashRoot, { recursive: true, force: true });
    throw error;
  }
}

export async function restoreTicket(
  input: TrashMoveInput,
): Promise<Uint8Array> {
  const ticketDestination = join(
    input.projectRoot,
    "tickets",
    `${input.ticketId}.md`,
  );
  const attachmentDestination = join(
    input.projectRoot,
    "attachments",
    input.ticketId,
  );
  const trashRoot = join(
    input.projectRoot,
    ".kanban",
    "trash",
    input.ticketId,
  );
  const ticketSource = join(trashRoot, `${input.ticketId}.md`);
  const attachmentSource = join(trashRoot, "attachments");
  const transactions = join(input.projectRoot, ".kanban", ".transactions");
  const journal = join(
    transactions,
    `trash-${input.ticketId}-${input.transactionId}.json`,
  );
  for (const path of [
    ticketDestination,
    attachmentDestination,
    trashRoot,
    ticketSource,
    attachmentSource,
    transactions,
    journal,
  ]) {
    assertContained(input.projectRoot, path);
  }
  await assertAuthoritativePath(input.projectRoot, ticketSource);
  await assertAuthoritativePath(input.projectRoot, attachmentSource, true);
  await assertAuthoritativePath(input.projectRoot, ticketDestination, true);
  if (await exists(ticketDestination) || (await exists(attachmentDestination))) {
    throw new Error("RESTORE_COLLISION");
  }
  const bytes = await readFile(ticketSource);
  await mkdir(dirname(ticketDestination), { recursive: true });
  await mkdir(dirname(attachmentDestination), { recursive: true });
  await mkdir(transactions, { recursive: true });
  await writeJournal(journal, "prepared", "restore", input.ticketId);
  const attachmentExists = await exists(attachmentSource);
  let attachmentMoved = false;
  let ticketMoved = false;
  try {
    if (attachmentExists) {
      await rename(attachmentSource, attachmentDestination);
      attachmentMoved = true;
    }
    await rename(ticketSource, ticketDestination);
    ticketMoved = true;
    await writeJournal(journal, "committed", "restore", input.ticketId);
    await rm(journal, { force: true });
    await rm(join(trashRoot, "meta.json"), { force: true });
    await rmdir(trashRoot);
    return bytes;
  } catch (error) {
    if (ticketMoved) {
      await rename(ticketDestination, ticketSource);
    }
    if (attachmentMoved) {
      await rename(attachmentDestination, attachmentSource);
    }
    await writeJournal(journal, "rolled-back", "restore", input.ticketId);
    throw error;
  }
}

const ticketIdPattern = /^[A-Za-z0-9_-]{1,128}$/u;

interface TrashJournalRecord {
  readonly state: "prepared" | "committed" | "rolled-back";
  readonly operation: "delete" | "restore";
  readonly ticketId: string;
}

function isTrashJournalRecord(value: unknown): value is TrashJournalRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const row = value as Record<string, unknown>;
  return (
    row["version"] === 1 &&
    typeof row["ticketId"] === "string" &&
    ticketIdPattern.test(row["ticketId"]) &&
    (row["operation"] === "delete" || row["operation"] === "restore") &&
    (row["state"] === "prepared" ||
      row["state"] === "committed" ||
      row["state"] === "rolled-back")
  );
}

async function completeTrashMeta(trashRoot: string): Promise<void> {
  const metaPath = join(trashRoot, "meta.json");
  if (await exists(metaPath)) {
    return;
  }
  let entries: string[] = [];
  try {
    entries = await readdir(trashRoot);
  } catch {
    entries = [];
  }
  const temporary = entries.find(
    (name) => name.startsWith(".meta.json.") && name.endsWith(".tmp"),
  );
  if (temporary !== undefined) {
    try {
      await rename(join(trashRoot, temporary), metaPath);
      return;
    } catch {
      // Fall through to a safe reconstruction below.
    }
  }
  await writeFile(
    metaPath,
    `${JSON.stringify({ deletedAt: new Date().toISOString() }, null, 2)}\n`,
    "utf8",
  );
}

async function recoverPreparedDelete(
  projectRoot: string,
  ticketId: string,
): Promise<void> {
  const ticketSource = join(projectRoot, "tickets", `${ticketId}.md`);
  const attachmentSource = join(projectRoot, "attachments", ticketId);
  const trashRoot = join(projectRoot, ".kanban", "trash", ticketId);
  const ticketDestination = join(trashRoot, `${ticketId}.md`);
  const attachmentDestination = join(trashRoot, "attachments");
  for (const path of [
    ticketSource,
    attachmentSource,
    trashRoot,
    ticketDestination,
    attachmentDestination,
  ]) {
    assertContained(projectRoot, path);
  }

  const ticketInTrash = await exists(ticketDestination);
  const ticketStillOut = await exists(ticketSource);

  if (ticketInTrash && !ticketStillOut) {
    // The Ticket move became durable; finish the commit idempotently.
    if (
      (await exists(attachmentSource)) &&
      !(await exists(attachmentDestination))
    ) {
      await rename(attachmentSource, attachmentDestination);
    }
    await completeTrashMeta(trashRoot);
    return;
  }

  // The move never became durable (ticketStillOut is true here); undo any
  // partial attachment progress and discard the incomplete trash entry.
  if (
    (await exists(attachmentDestination)) &&
    !(await exists(attachmentSource))
  ) {
    await rename(attachmentDestination, attachmentSource);
  }
  await rm(trashRoot, { recursive: true, force: true });
}

async function recoverPreparedRestore(
  projectRoot: string,
  ticketId: string,
): Promise<void> {
  const trashRoot = join(projectRoot, ".kanban", "trash", ticketId);
  const ticketSource = join(trashRoot, `${ticketId}.md`);
  const attachmentSource = join(trashRoot, "attachments");
  const ticketDestination = join(projectRoot, "tickets", `${ticketId}.md`);
  const attachmentDestination = join(projectRoot, "attachments", ticketId);
  for (const path of [
    trashRoot,
    ticketSource,
    attachmentSource,
    ticketDestination,
    attachmentDestination,
  ]) {
    assertContained(projectRoot, path);
  }

  const ticketRestored = await exists(ticketDestination);
  const ticketStillTrashed = await exists(ticketSource);

  if (ticketRestored && !ticketStillTrashed) {
    // The Ticket move became durable; finish the commit idempotently.
    if (
      (await exists(attachmentSource)) &&
      !(await exists(attachmentDestination))
    ) {
      await rename(attachmentSource, attachmentDestination);
    }
    await rm(join(trashRoot, "meta.json"), { force: true });
    try {
      await rmdir(trashRoot);
    } catch (error) {
      if (
        !(
          error instanceof Error &&
          "code" in error &&
          (error.code === "ENOENT" || error.code === "ENOTEMPTY")
        )
      ) {
        throw error;
      }
    }
    return;
  }

  // The move never became durable; keep the Ticket safely trashed.
  if (
    (await exists(attachmentDestination)) &&
    !(await exists(attachmentSource))
  ) {
    await rename(attachmentDestination, attachmentSource);
  }
}

/**
 * Scans `.kanban/.transactions/trash-*.json` journals left behind by an
 * interrupted `softDeleteTicket`/`restoreTicket` call and resolves each one
 * idempotently: `prepared` journals are finished forward if the move already
 * became durable or rolled back otherwise, while `committed`/`rolled-back`
 * remnants (whose filesystem effects are already final) are simply cleared.
 */
export async function recoverInterruptedTrashJournals(
  projectRoot: string,
): Promise<void> {
  const transactions = join(projectRoot, ".kanban", ".transactions");
  assertContained(projectRoot, transactions);
  let entries: string[];
  try {
    entries = await readdir(transactions);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }
    throw error;
  }
  for (const name of entries) {
    if (!name.startsWith("trash-") || !name.endsWith(".json")) {
      continue;
    }
    const journalPath = join(transactions, name);
    assertContained(projectRoot, journalPath);
    let record: unknown;
    try {
      record = JSON.parse(await readFile(journalPath, "utf8"));
    } catch {
      await rm(journalPath, { force: true });
      continue;
    }
    if (!isTrashJournalRecord(record)) {
      await rm(journalPath, { force: true });
      continue;
    }
    if (record.state === "committed" || record.state === "rolled-back") {
      await rm(journalPath, { force: true });
      continue;
    }
    try {
      if (record.operation === "delete") {
        await recoverPreparedDelete(projectRoot, record.ticketId);
      } else {
        await recoverPreparedRestore(projectRoot, record.ticketId);
      }
    } finally {
      await rm(journalPath, { force: true });
    }
  }
}

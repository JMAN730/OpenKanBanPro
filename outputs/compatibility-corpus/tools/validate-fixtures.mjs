#!/usr/bin/env node
/**
 * PROTOTYPE — throwaway structural validator for the clean-room compatibility corpus.
 * Answers: do seed fixtures match the MANIFEST and basic format-spec invariants?
 * Not the product test runner.
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const errors = [];
const EXPECTATIONS = new Set(["compat", "secure-divergence", "deferred-gap", "out"]);
const TRACE_STATUSES = new Set(["ok", "rejected", "conflict", "secure-divergence"]);

function fail(msg) {
  errors.push(msg);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function listTicketFiles(projectDir) {
  const ticketsDir = join(projectDir, "tickets");
  if (!existsSync(ticketsDir)) return [];
  return readdirSync(ticketsDir).filter((f) => f.endsWith(".md"));
}

function assertTicketFrontmatter(projectId, filePath) {
  const text = readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) {
    fail(`${projectId}: ${filePath} missing YAML frontmatter opener`);
    return;
  }
  const end = text.indexOf("\n---\n", 4);
  if (end < 0) {
    fail(`${projectId}: ${filePath} missing YAML frontmatter closer`);
    return;
  }
  const fm = text.slice(4, end);
  for (const key of ["id:", "title:", "status:", "rank:", "assignee:", "tags:", "created:", "type:"]) {
    if (!fm.includes(key)) fail(`${projectId}: ${filePath} missing required frontmatter key ${key}`);
  }
}

function validateProject(fixture) {
  const projectDir = join(ROOT, fixture.path);
  if (!existsSync(projectDir)) {
    fail(`missing project path ${fixture.path}`);
    return;
  }
  const boardPath = join(projectDir, ".kanban", "board.json");
  if (!existsSync(boardPath)) {
    fail(`${fixture.id}: missing .kanban/board.json`);
    return;
  }
  const board = readJson(boardPath);
  if (typeof board.version !== "number") fail(`${fixture.id}: board.version not a number`);
  if (fixture.id === "minimal-v8" || fixture.id === "full-surface" || fixture.id === "malformed-agents" || fixture.id === "security-traversal") {
    if (board.version !== 8) fail(`${fixture.id}: expected board.version 8, got ${board.version}`);
  }
  if (fixture.id === "board-v6-migrate" && board.version !== 6) {
    fail(`${fixture.id}: expected board.version 6, got ${board.version}`);
  }
  if (!Array.isArray(board.columns) || board.columns.length < 1) {
    fail(`${fixture.id}: board.columns empty`);
  }
  for (const ticketFile of listTicketFiles(projectDir)) {
    assertTicketFrontmatter(fixture.id, join(projectDir, "tickets", ticketFile));
  }
  if (fixture.id === "security-traversal") {
    const ticket = readFileSync(join(projectDir, "tickets", "tkt_safe.md"), "utf8");
    if (!ticket.includes("..\\") && !ticket.includes("C:/")) {
      fail(`${fixture.id}: expected adversarial filenames in frontmatter`);
    }
  }
  if (fixture.id === "malformed-agents") {
    const agents = join(projectDir, ".kanban", "agents.yaml");
    if (!existsSync(agents)) fail(`${fixture.id}: missing agents.yaml`);
  }
}

function validateArchiveEntryPath(layoutId, entryPath, seen) {
  if (typeof entryPath !== "string" || entryPath.length === 0) {
    fail(`${layoutId}: archive entry path must be a nonempty string`);
    return;
  }
  if (
    entryPath.includes("\\") ||
    entryPath.includes("\0") ||
    entryPath.startsWith("/") ||
    entryPath.startsWith("//") ||
    /^[A-Za-z]:/.test(entryPath)
  ) {
    fail(`${layoutId}: unsafe archive entry path ${JSON.stringify(entryPath)}`);
    return;
  }
  const segments = entryPath.split("/");
  if (
    segments.some(
      (segment) =>
        segment === "" ||
        segment === "." ||
        segment === ".." ||
        Buffer.byteLength(segment, "utf8") > 255,
    ) ||
    Buffer.byteLength(entryPath, "utf8") > 1024
  ) {
    fail(`${layoutId}: invalid archive entry segments ${JSON.stringify(entryPath)}`);
    return;
  }
  if (seen.has(entryPath)) fail(`${layoutId}: duplicate archive entry ${entryPath}`);
  seen.add(entryPath);
}

function validateLayoutContract(item, fullPath) {
  if (!item.path.endsWith(".layout.json")) return;
  const layout = readJson(fullPath);
  if (layout.schemaVersion !== 1) fail(`${item.id}: expected layout schemaVersion 1`);
  if (layout.container !== "zip") fail(`${item.id}: expected ZIP container`);
  if (layout.format !== "markdown-bundle" && layout.format !== "obsidian-vault") {
    fail(`${item.id}: unsupported layout format ${layout.format}`);
  }
  if (layout.entryComparison !== "set") {
    fail(`${item.id}: entryComparison must be set`);
  }
  if (!Array.isArray(layout.entries) || layout.entries.length === 0) {
    fail(`${item.id}: entries must be a nonempty array`);
    return;
  }
  const seen = new Set();
  for (const entry of layout.entries) {
    validateArchiveEntryPath(item.id, entry?.path, seen);
    if (typeof entry?.kind !== "string" || entry.kind.length === 0) {
      fail(`${item.id}: every archive entry needs a kind`);
    }
  }
  for (const required of layout.format === "markdown-bundle"
    ? ["index.md", "tickets/tkt_alpha.md", "tickets/tkt_beta.md"]
    : [
        "Epics/platform/tkt_alpha-plan-sprint-board.md",
        "Tickets/tkt_beta-blocked-follow-up.md",
      ]) {
    if (!seen.has(required)) fail(`${item.id}: missing expected synthetic entry ${required}`);
  }
}

function validateTrace(item, fullPath) {
  const lines = readFileSync(fullPath, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    fail(`${item.id}: trace is empty`);
    return;
  }
  let previous = 0;
  for (let index = 0; index < lines.length; index += 1) {
    let step;
    try {
      step = JSON.parse(lines[index]);
    } catch {
      fail(`${item.id}: line ${index + 1} is not valid JSON`);
      continue;
    }
    if (!Number.isInteger(step.t) || step.t <= previous) {
      fail(`${item.id}: line ${index + 1} has non-monotonic integer t`);
    }
    previous = step.t;
    if (typeof step.action !== "string" || step.action.length === 0) {
      fail(`${item.id}: line ${index + 1} missing action`);
    }
    if (!step.args || typeof step.args !== "object" || Array.isArray(step.args)) {
      fail(`${item.id}: line ${index + 1} args must be an object`);
    }
    if (!TRACE_STATUSES.has(step.expect?.status)) {
      fail(`${item.id}: line ${index + 1} has invalid expectation status`);
    }
    if (
      step.expect?.observable !== undefined &&
      (typeof step.expect.observable !== "object" ||
        step.expect.observable === null ||
        Array.isArray(step.expect.observable))
    ) {
      fail(`${item.id}: line ${index + 1} observable must be an object`);
    }
  }
}

function main() {
  const manifestPath = join(ROOT, "MANIFEST.json");
  if (!existsSync(manifestPath)) {
    console.error("MANIFEST.json missing");
    process.exit(1);
  }
  const manifest = readJson(manifestPath);

  for (const specRef of manifest.specRefs ?? []) {
    if (!existsSync(join(ROOT, specRef))) fail(`missing specRef ${specRef}`);
  }
  for (const fixture of manifest.fixtures) {
    if (!EXPECTATIONS.has(fixture.expectation)) {
      fail(`${fixture.id}: invalid expectation ${fixture.expectation}`);
    }
    validateProject(fixture);
  }
  for (const item of manifest.exports) {
    if (!EXPECTATIONS.has(item.expectation)) {
      fail(`${item.id}: invalid expectation ${item.expectation}`);
    }
    if (item.expectation === "deferred-gap") continue;
    if (!item.path) {
      fail(`${item.id}: path required unless deferred-gap`);
      continue;
    }
    const full = join(ROOT, item.path);
    if (!existsSync(full)) fail(`missing ${item.path}`);
    else if (!statSync(full).isFile()) fail(`${item.path} is not a file`);
    else validateLayoutContract(item, full);
  }
  for (const item of manifest.traces) {
    if (!EXPECTATIONS.has(item.expectation)) {
      fail(`${item.id}: invalid expectation ${item.expectation}`);
    }
    if (item.expectation === "deferred-gap") continue;
    if (!item.path) {
      fail(`${item.id}: path required unless deferred-gap`);
      continue;
    }
    const full = join(ROOT, item.path);
    if (!existsSync(full)) fail(`missing ${item.path}`);
    else if (!statSync(full).isFile()) fail(`${item.path} is not a file`);
    else validateTrace(item, full);
  }

  if (errors.length) {
    console.error("corpus validate FAILED");
    for (const e of errors) console.error(" -", e);
    process.exit(1);
  }
  console.log("corpus validate OK");
  console.log(` projects=${manifest.fixtures.length} exports=${manifest.exports.filter((e) => e.path).length} traces=${manifest.traces.length}`);
}

main();

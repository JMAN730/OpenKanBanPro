import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  normalizeV8Board,
  parseBoardDocument,
} from "../../../src/core/formats/board-codec";
import { decodeMember } from "../../../src/core/formats/member-codec";
import { decodeTicket } from "../../../src/core/formats/ticket-codec";
import { exportProjectCsv } from "../../../src/core/exports/project-csv";
import { exportProject } from "../../../src/core/exports";
import { buildSnapshot } from "./support/build-snapshot";

const fixturesRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects/full-surface",
);
const exportsRoot = resolve("outputs/compatibility-corpus/fixtures/exports");
const now = new Date("2026-07-25T00:00:00.000Z");

function readGolden(name: string): string {
  return readFileSync(resolve(exportsRoot, name), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
}

function loadFullSurfaceSnapshot() {
  const boardSource = readFileSync(
    resolve(fixturesRoot, ".kanban/board.json"),
    "utf8",
  );
  const board = normalizeV8Board(parseBoardDocument(boardSource));
  const alpha = decodeTicket(
    readFileSync(resolve(fixturesRoot, "tickets/tkt_alpha.md"), "utf8"),
    "tkt_alpha",
    now,
  ).ticket;
  const beta = decodeTicket(
    readFileSync(resolve(fixturesRoot, "tickets/tkt_beta.md"), "utf8"),
    "tkt_beta",
    now,
  ).ticket;
  const alex = decodeMember(
    readFileSync(
      resolve(fixturesRoot, ".kanban/team/members/mem_alex.md"),
      "utf8",
    ),
    "mem_alex",
  );
  const bot = decodeMember(
    readFileSync(
      resolve(fixturesRoot, ".kanban/team/members/mem_bot.md"),
      "utf8",
    ),
    "mem_bot",
  );
  return buildSnapshot({ board, tickets: [alpha, beta], members: [alex, bot] });
}

describe("Project CSV exports against corpus goldens", () => {
  const snapshot = loadFullSurfaceSnapshot();

  it("matches fixtures/exports/project-flat.csv", () => {
    expect(exportProjectCsv(snapshot, "flat-csv")).toBe(
      readGolden("project-flat.csv"),
    );
  });

  it("matches fixtures/exports/project-jira.csv", () => {
    expect(exportProjectCsv(snapshot, "jira-csv")).toBe(
      readGolden("project-jira.csv"),
    );
  });

  it("flat CSV shares its header with the per-Ticket csv format", () => {
    const flat = exportProjectCsv(snapshot, "flat-csv");
    const [header] = flat.split("\n");
    expect(header).toBe(
      "id,title,status,rank,assignee,tags,created,type,priority,startDate,dueDate,sprint,epic",
    );
  });

  it("joins multi-tag Tickets with ';' so no stray CSV column appears", () => {
    const multiTag = { ...snapshot.tickets[0]!, tags: ["infra", "urgent"] };
    const flat = exportProjectCsv(
      buildSnapshot({ ...snapshot, tickets: [multiTag] }),
      "flat-csv",
    );
    const rows = flat.trim().split("\n");
    expect(rows[1]?.split(",")).toHaveLength(13);
    expect(flat).toContain("infra;urgent");
  });

  it("respects scope filters", () => {
    const scoped = exportProjectCsv(snapshot, "flat-csv", {
      scope: { type: "status", status: "col_todo" },
    });
    expect(scoped).toContain("tkt_beta");
    expect(scoped).not.toContain("tkt_alpha");
  });

  it("jira CSV resolves assignee names and maps priority/status/type", () => {
    const jira = exportProjectCsv(snapshot, "jira-csv");
    expect(jira).toContain("Alex Rivera");
    expect(jira).toContain("Corpus Bot");
    expect(jira).toContain("Doing");
    expect(jira).toContain("High");
    expect(jira).toContain("Story");
  });

  it("the public exportProject() entry point matches exportProjectCsv()", () => {
    expect(exportProject(snapshot, "flat-csv")).toBe(
      exportProjectCsv(snapshot, "flat-csv"),
    );
    expect(exportProject(snapshot, "jira-csv")).toBe(
      exportProjectCsv(snapshot, "jira-csv"),
    );
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  normalizeV8Board,
  parseBoardDocument,
} from "../../../src/core/formats/board-codec";
import { decodeTicket } from "../../../src/core/formats/ticket-codec";
import { exportTicket } from "../../../src/core/exports";
import { exportTicketText } from "../../../src/core/exports/ticket";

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

function loadFullSurfaceAlpha() {
  const boardSource = readFileSync(
    resolve(fixturesRoot, ".kanban/board.json"),
    "utf8",
  );
  const board = normalizeV8Board(parseBoardDocument(boardSource));
  const ticketSource = readFileSync(
    resolve(fixturesRoot, "tickets/tkt_alpha.md"),
    "utf8",
  );
  const ticket = decodeTicket(ticketSource, "tkt_alpha", now).ticket;
  return { board, ticket };
}

describe("exportTicket against the tkt_alpha corpus goldens", () => {
  const { board, ticket } = loadFullSurfaceAlpha();

  it.each(["md", "txt", "json", "yaml", "csv"] as const)(
    "matches fixtures/exports/tkt_alpha.%s",
    (format) => {
      const actual = exportTicketText(ticket, format, { board });
      const expected = readGolden(`tkt_alpha.${format}`);
      expect(actual).toBe(expected);
    },
  );

  it("resolves the Board Column name for the md Status row", () => {
    const md = exportTicketText(ticket, "md", { board });
    expect(md).toContain("Status: Doing");
  });

  it("keeps the raw status id when no Board is supplied", () => {
    const md = exportTicketText(ticket, "md");
    expect(md).toContain("Status: col_doing");
  });

  it("excludes bookkeeping fields from the json/yaml projection", () => {
    const json = JSON.parse(exportTicketText(ticket, "json")) as Record<
      string,
      unknown
    >;
    expect(json).not.toHaveProperty("hash");
    expect(json).not.toHaveProperty("extensions");
    expect(json).not.toHaveProperty("attachments");
    expect(json).not.toHaveProperty("modified");
    expect(json).not.toHaveProperty("modifiedBy");
  });

  it("omits priority in json/yaml when priority is none", () => {
    const withoutPriority = { ...ticket, priority: "none" as const };
    const json = JSON.parse(
      exportTicketText(withoutPriority, "json"),
    ) as Record<string, unknown>;
    expect(json).not.toHaveProperty("priority");
    const csv = exportTicketText(withoutPriority, "csv");
    expect(csv).toContain(",none,");
  });

  it("the public exportTicket() entry point matches exportTicketText() for text formats", () => {
    for (const format of ["md", "txt", "json", "yaml", "csv"] as const) {
      expect(exportTicket(ticket, format, { board })).toBe(
        exportTicketText(ticket, format, { board }),
      );
    }
  });
});

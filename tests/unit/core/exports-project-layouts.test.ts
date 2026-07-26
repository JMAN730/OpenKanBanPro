import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import {
  normalizeV8Board,
  parseBoardDocument,
} from "../../../src/core/formats/board-codec";
import { decodeMember } from "../../../src/core/formats/member-codec";
import { decodeTicket } from "../../../src/core/formats/ticket-codec";
import { exportProject } from "../../../src/core/exports";
import { exportProjectJsonSnapshot } from "../../../src/core/exports/project-json";
import {
  exportProjectZip,
  type ProjectZipOptions,
} from "../../../src/core/exports/project-zip";
import type { JsonValue } from "../../../src/core/model/types";
import { buildSnapshot } from "./support/build-snapshot";

const fixturesRoot = resolve(
  "outputs/compatibility-corpus/fixtures/projects/full-surface",
);
const exportsRoot = resolve("outputs/compatibility-corpus/fixtures/exports");
const now = new Date("2026-07-25T00:00:00.000Z");

interface LayoutEntry {
  readonly path: string;
  readonly kind: string;
}

interface LayoutFixture {
  readonly entries: readonly LayoutEntry[];
  readonly forbiddenEntries: readonly string[];
}

function readLayout(name: string): LayoutFixture {
  return JSON.parse(
    readFileSync(resolve(exportsRoot, name), "utf8"),
  ) as LayoutFixture;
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
  const comments = JSON.parse(
    readFileSync(
      resolve(fixturesRoot, "attachments/tkt_alpha/comments.json"),
      "utf8",
    ),
  ) as Array<Readonly<Record<string, JsonValue>>>;
  const notesContent = readFileSync(
    resolve(fixturesRoot, "attachments/tkt_alpha/notes.txt"),
  );

  return {
    snapshot: buildSnapshot({
      board,
      tickets: [alpha, beta],
      members: [alex, bot],
      comments: [
        { ticketId: "tkt_alpha", available: true, records: comments },
        { ticketId: "tkt_beta", available: true, records: [] },
      ],
    }),
    notesContent,
  };
}

function fullOptions(
  notesContent: Buffer,
): Required<Pick<
  ProjectZipOptions,
  "includeAttachments" | "includeComments" | "includeBoardMetadata"
>> &
  ProjectZipOptions {
  return {
    includeAttachments: true,
    includeComments: true,
    includeBoardMetadata: true,
    getAttachmentContent: (ticketId, filename) =>
      ticketId === "tkt_alpha" && filename === "notes.txt"
        ? new Uint8Array(notesContent)
        : undefined,
    now: () => now,
  };
}

describe("Project ZIP export layouts", () => {
  const { snapshot, notesContent } = loadFullSurfaceSnapshot();

  it("matches the markdown-bundle layout entry set", () => {
    const layout = readLayout("markdown-bundle.layout.json");
    const zip = exportProjectZip(
      snapshot,
      "markdown-bundle",
      fullOptions(notesContent),
    );
    const unzipped = unzipSync(zip);
    const paths = Object.keys(unzipped).sort();

    expect(paths).toEqual(
      [...layout.entries.map((entry) => entry.path)].sort(),
    );
    for (const forbidden of layout.forbiddenEntries) {
      expect(paths).not.toContain(forbidden);
      expect(paths.some((path) => path.startsWith(forbidden))).toBe(false);
    }
  });

  it("markdown-bundle ticket files are portable Markdown with frontmatter", () => {
    const zip = exportProjectZip(
      snapshot,
      "markdown-bundle",
      fullOptions(notesContent),
    );
    const unzipped = unzipSync(zip);
    const alphaFile = unzipped["tickets/tkt_alpha.md"];
    expect(alphaFile).toBeDefined();
    const text = Buffer.from(alphaFile!).toString("utf8");
    expect(text.startsWith("---\n")).toBe(true);
    expect(text).toContain("id: tkt_alpha");
  });

  it("markdown-bundle index.md groups Tickets by Board Column", () => {
    const zip = exportProjectZip(snapshot, "markdown-bundle", {
      now: () => now,
    });
    const unzipped = unzipSync(zip);
    const index = Buffer.from(unzipped["index.md"]!).toString("utf8");
    expect(index).toContain("## Doing");
    expect(index).toContain("## Todo");
    expect(index.indexOf("## Todo")).toBeLessThan(index.indexOf("## Doing"));
  });

  it("matches the obsidian-vault layout entry set", () => {
    const layout = readLayout("obsidian-vault.layout.json");
    const zip = exportProjectZip(
      snapshot,
      "obsidian-vault",
      fullOptions(notesContent),
    );
    const unzipped = unzipSync(zip);
    const paths = Object.keys(unzipped).sort();

    expect(paths).toEqual(
      [...layout.entries.map((entry) => entry.path)].sort(),
    );
    for (const forbidden of layout.forbiddenEntries) {
      expect(paths).not.toContain(forbidden);
      expect(paths.some((path) => path.startsWith(forbidden))).toBe(false);
    }
  });

  it("obsidian-vault embeds comments in the owning note, never a root comments.json", () => {
    const zip = exportProjectZip(
      snapshot,
      "obsidian-vault",
      fullOptions(notesContent),
    );
    const unzipped = unzipSync(zip);
    const note = Buffer.from(
      unzipped["Epics/platform/tkt_alpha-plan-sprint-board.md"]!,
    ).toString("utf8");
    expect(note).toContain("## Comments");
    expect(note).toContain("Synthetic comment body.");
    expect(Object.keys(unzipped)).not.toContain("comments.json");
  });

  it("obsidian-vault links a Ticket from both its epic and sprint index", () => {
    const zip = exportProjectZip(
      snapshot,
      "obsidian-vault",
      fullOptions(notesContent),
    );
    const unzipped = unzipSync(zip);
    const epicIndex = Buffer.from(
      unzipped["Epics/platform/_index.md"]!,
    ).toString("utf8");
    const sprintIndex = Buffer.from(
      unzipped["Sprints/sprint-one/_index.md"]!,
    ).toString("utf8");
    expect(epicIndex).toContain("Epics/platform/tkt_alpha-plan-sprint-board");
    expect(sprintIndex).toContain(
      "Epics/platform/tkt_alpha-plan-sprint-board",
    );
  });

  it("rejects unsafe attachment filenames instead of dereferencing them", () => {
    const unsafeTicket = {
      ...snapshot.tickets[0]!,
      attachments: [
        {
          id: "att_evil",
          filename: "../../evil.txt",
          mimeType: "text/plain",
          size: 1,
          created: "2026-07-03T10:00:00.000Z",
          extensions: {},
        },
      ],
    };
    expect(() =>
      exportProjectZip(
        buildSnapshot({ ...snapshot, tickets: [unsafeTicket] }),
        "markdown-bundle",
        { includeAttachments: true, now: () => now },
      ),
    ).toThrow();
  });

  it("respects scope filters for both ZIP formats", () => {
    const zip = exportProjectZip(snapshot, "markdown-bundle", {
      scope: { type: "status", status: "col_todo" },
      now: () => now,
    });
    const unzipped = unzipSync(zip);
    expect(Object.keys(unzipped)).toContain("tickets/tkt_beta.md");
    expect(Object.keys(unzipped)).not.toContain("tickets/tkt_alpha.md");
  });

  it("the public exportProject() entry point matches exportProjectZip()", () => {
    const a = exportProject(snapshot, "markdown-bundle", { now: () => now });
    const b = exportProjectZip(snapshot, "markdown-bundle", {
      now: () => now,
    });
    expect(Buffer.from(a as Uint8Array).equals(Buffer.from(b))).toBe(true);
  });
});

describe("Project JSON snapshot export", () => {
  const { snapshot } = loadFullSurfaceSnapshot();

  it("is a direct JSON document, never ZIP-wrapped", () => {
    const output = exportProjectJsonSnapshot(snapshot, { now: () => now });
    expect(() => JSON.parse(output)).not.toThrow();
    const parsed = JSON.parse(output) as Record<string, unknown>;
    expect(parsed["format"]).toBe("project-json-snapshot");
    expect(Array.isArray(parsed["tickets"])).toBe(true);
    expect(parsed).not.toHaveProperty("board");
    expect(parsed).not.toHaveProperty("comments");
    expect(parsed).not.toHaveProperty("activity");
    expect(parsed).not.toHaveProperty("members");
  });

  it("adds optional sections only when selected", () => {
    const output = exportProjectJsonSnapshot(snapshot, {
      includeBoardMetadata: true,
      includeComments: true,
      includeProfiles: true,
      now: () => now,
    });
    const parsed = JSON.parse(output) as Record<string, unknown>;
    expect(parsed).toHaveProperty("board");
    expect(parsed).toHaveProperty("comments");
    expect(parsed).toHaveProperty("members");
    const members = parsed["members"] as Array<Record<string, unknown>>;
    expect(members[0]).not.toHaveProperty("body");
  });

  it("scopes tickets, comments, and activity together", () => {
    const output = exportProjectJsonSnapshot(snapshot, {
      scope: { type: "status", status: "col_todo" },
      includeComments: true,
      now: () => now,
    });
    const parsed = JSON.parse(output) as {
      tickets: Array<{ id: string }>;
      comments: Record<string, unknown>;
    };
    expect(parsed.tickets.map((ticket) => ticket.id)).toEqual(["tkt_beta"]);
    expect(parsed.comments).not.toHaveProperty("tkt_alpha");
  });
});

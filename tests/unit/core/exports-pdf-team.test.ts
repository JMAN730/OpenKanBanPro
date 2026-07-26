import { describe, expect, it } from "vitest";

import { exportTeam as exportTeamPublic, exportTicket } from "../../../src/core/exports";
import { exportTicketPdf } from "../../../src/core/exports/ticket-pdf";
import { exportTeam } from "../../../src/core/exports/team";
import { encodeMinimalPng } from "../../../src/core/exports/png-encoder";
import { buildMember, buildTicket } from "./support/build-snapshot";

function toLatin1(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

describe("Ticket PDF export (behavioral smoke)", () => {
  const ticket = buildTicket({
    id: "tkt_alpha",
    title: "Plan sprint board",
    status: "col_doing",
    priority: "high",
    type: "story",
    assignee: "mem_alex",
    dueDate: "2026-07-12",
  });

  it("starts with a valid %PDF header", () => {
    const pdf = exportTicketPdf(ticket);
    expect(toLatin1(pdf.slice(0, 8))).toMatch(/^%PDF-1\.\d/u);
  });

  it("embeds the Ticket title as PDF text and ends with %%EOF", () => {
    const pdf = exportTicketPdf(ticket);
    const text = toLatin1(pdf);
    expect(text).toContain("(Plan sprint board) Tj");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
  });

  it("has a structurally consistent xref table", () => {
    const pdf = exportTicketPdf(ticket);
    const text = toLatin1(pdf);
    const startxrefMatch = /startxref\n(\d+)\n/u.exec(text);
    expect(startxrefMatch).not.toBeNull();
    const xrefOffset = Number(startxrefMatch![1]);
    expect(text.slice(xrefOffset, xrefOffset + 4)).toBe("xref");
  });

  it("sanitizes control characters and escapes parentheses/backslashes", () => {
    const hostile = buildTicket({
      ...ticket,
      title: "Evil (title)\\with\u0007control",
    });
    const pdf = exportTicketPdf(hostile);
    const text = toLatin1(pdf);
    expect(text).toContain("Evil \\(title\\)\\\\with");
    expect(text).not.toContain("\u0007");
  });

  it("falls back to Untitled for an empty title", () => {
    const pdf = exportTicketPdf(buildTicket({ ...ticket, title: "" }));
    expect(toLatin1(pdf)).toContain("(Untitled) Tj");
  });

  it("exportTicket('pdf') matches exportTicketPdf()", () => {
    const viaIndex = exportTicket(ticket, "pdf");
    const direct = exportTicketPdf(ticket);
    expect(Buffer.from(viaIndex as Uint8Array).equals(Buffer.from(direct))).toBe(
      true,
    );
  });
});

describe("Team export (behavioral smoke)", () => {
  const alex = buildMember({
    id: "mem_alex",
    name: "Alex Rivera",
    kind: "human",
  });
  const bot = buildMember({
    id: "mem_bot",
    name: "Corpus Bot",
    kind: "agent",
    reportsTo: "mem_alex",
  });

  it("SVG export contains an org chart with every Member's name", () => {
    const svg = exportTeam([alex, bot], "svg") as string;
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("Alex Rivera");
    expect(svg).toContain("Corpus Bot");
    expect(svg).toContain("<line");
  });

  it("SVG escapes Member names against markup injection", () => {
    const hostile = buildMember({
      id: "mem_evil",
      name: "<script>alert(1)</script>",
      kind: "human",
    });
    const svg = exportTeam([hostile], "svg") as string;
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("produces a stable, non-empty chart for an empty roster", () => {
    const svg = exportTeam([], "svg") as string;
    expect(svg.startsWith("<svg")).toBe(true);
  });

  it("PNG export is a valid, decodable PNG", () => {
    const png = exportTeam([alex, bot], "png") as Uint8Array;
    expect(Array.from(png.slice(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const ihdrType = Buffer.from(png.slice(12, 16)).toString("ascii");
    expect(ihdrType).toBe("IHDR");
    const iendType = Buffer.from(png.slice(png.length - 8, png.length - 4)).toString(
      "ascii",
    );
    expect(iendType).toBe("IEND");
  });

  it("the public exportTeam() entry point matches team.ts", () => {
    expect(exportTeamPublic([alex, bot], "svg")).toBe(
      exportTeam([alex, bot], "svg"),
    );
  });
});

describe("encodeMinimalPng", () => {
  it("round-trips dimensions via IHDR", () => {
    const rgba = new Uint8Array(4 * 3 * 4).fill(255);
    const png = encodeMinimalPng(4, 3, rgba);
    const width = Buffer.from(png.slice(16, 20)).readUInt32BE(0);
    const height = Buffer.from(png.slice(20, 24)).readUInt32BE(0);
    expect(width).toBe(4);
    expect(height).toBe(3);
  });

  it("rejects a mismatched pixel buffer", () => {
    expect(() => encodeMinimalPng(2, 2, new Uint8Array(3))).toThrow();
  });
});

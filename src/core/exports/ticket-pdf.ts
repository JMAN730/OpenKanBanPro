import type { Ticket } from "../model/types";
import { sanitizePdfText } from "./text-utils";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const LEFT_MARGIN = 50;
const TITLE_Y = 740;
const TITLE_SIZE = 16;
const BODY_SIZE = 11;
const LINE_HEIGHT = 16;
const MAX_LINES = 40;

function buildFieldLines(ticket: Ticket): string[] {
  const lines = [`Status: ${ticket.status}`, `Type: ${ticket.type}`];
  if (ticket.priority !== "none") {
    lines.push(`Priority: ${ticket.priority}`);
  }
  if (ticket.assignee !== "") {
    lines.push(`Assignee: ${ticket.assignee}`);
  }
  if (ticket.dueDate !== undefined) {
    lines.push(`Due: ${ticket.dueDate}`);
  }
  return lines;
}

function buildContentStream(ticket: Ticket): string {
  const title = sanitizePdfText(ticket.title === "" ? "Untitled" : ticket.title);
  const fieldLines = buildFieldLines(ticket)
    .slice(0, MAX_LINES)
    .map((line) => sanitizePdfText(line));

  const operations: string[] = [
    "BT",
    `/F1 ${TITLE_SIZE} Tf`,
    `${LEFT_MARGIN} ${TITLE_Y} Td`,
    `(${title}) Tj`,
    `/F1 ${BODY_SIZE} Tf`,
  ];
  for (const line of fieldLines) {
    operations.push(`0 -${LINE_HEIGHT} Td`, `(${line}) Tj`);
  }
  operations.push("ET");
  return operations.join("\n");
}

interface PdfObject {
  readonly id: number;
  readonly body: string;
}

/**
 * Renders a minimal, valid, text-only PDF: no forms/JS/embedded fonts,
 * only a Helvetica base-14 font and Tj text operators. Callers never pass
 * arbitrary HTML; text is sanitized to printable ASCII before embedding.
 */
export function exportTicketPdf(ticket: Ticket): Uint8Array {
  const contentStream = buildContentStream(ticket);
  const contentBytes = Buffer.byteLength(contentStream, "latin1");

  const objects: PdfObject[] = [
    { id: 1, body: "<< /Type /Catalog /Pages 2 0 R >>" },
    { id: 2, body: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>" },
    {
      id: 3,
      body:
        "<< /Type /Page /Parent 2 0 R " +
        `/MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
        "/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    },
    {
      id: 4,
      body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    },
    {
      id: 5,
      body: `<< /Length ${contentBytes} >>\nstream\n${contentStream}\nendstream`,
    },
  ];

  const chunks: string[] = ["%PDF-1.4\n"];
  const offsets: number[] = [0];
  let offset = Buffer.byteLength(chunks[0] ?? "", "latin1");

  for (const object of objects) {
    const text = `${object.id} 0 obj\n${object.body}\nendobj\n`;
    offsets[object.id] = offset;
    chunks.push(text);
    offset += Buffer.byteLength(text, "latin1");
  }

  const xrefOffset = offset;
  const xrefLines = ["xref", `0 ${objects.length + 1}`, "0000000000 65535 f "];
  for (let id = 1; id <= objects.length; id += 1) {
    xrefLines.push(`${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n `);
  }
  const xrefBlock = `${xrefLines.join("\n")}\n`;
  chunks.push(xrefBlock);

  const trailer =
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(trailer);

  return new Uint8Array(Buffer.from(chunks.join(""), "latin1"));
}

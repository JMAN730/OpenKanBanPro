import type { Member, ProjectSnapshot, Ticket } from "../model/types";
import { exportProjectCsv, type ProjectCsvFormat, type ProjectCsvOptions } from "./project-csv";
import {
  exportProjectJsonSnapshot,
  type ProjectJsonSnapshotOptions,
} from "./project-json";
import { exportProjectZip, type ProjectZipFormat, type ProjectZipOptions } from "./project-zip";
import { exportTeam as exportTeamChart, type TeamExportFormat } from "./team";
import { exportTicketPdf } from "./ticket-pdf";
import {
  exportTicketText,
  type TicketExportOptions,
  type TicketTextExportFormat,
} from "./ticket";

export type { TicketExportOptions, TicketTextExportFormat } from "./ticket";
export type { ProjectCsvFormat, ProjectCsvOptions } from "./project-csv";
export type { ProjectJsonSnapshotOptions } from "./project-json";
export type { ProjectZipFormat, ProjectZipOptions } from "./project-zip";
export type { ExportScope } from "./scope";
export type { TeamExportFormat } from "./team";
export { exportTicketPdf } from "./ticket-pdf";
export { encodeMinimalPng } from "./png-encoder";
export { ExportLimitError, EXPORT_LIMITS } from "./limits";
export { ExportPathError, assertSafeZipEntryPath, slugify } from "./zip-paths";

export type TicketExportFormat = TicketTextExportFormat | "pdf";
export type ProjectExportFormat = "json-snapshot" | ProjectCsvFormat | ProjectZipFormat;

/** Superset of every Project export format's options; each field is optional. */
export type ProjectExportOptions = ProjectJsonSnapshotOptions &
  ProjectCsvOptions &
  ProjectZipOptions;

/**
 * Single-Ticket export across every non-binary format plus the minimal PDF.
 * Text formats return `string`; `pdf` returns `Uint8Array`.
 */
export function exportTicket(
  ticket: Ticket,
  format: TicketExportFormat,
  options: TicketExportOptions = {},
): string | Uint8Array {
  if (format === "pdf") {
    return exportTicketPdf(ticket);
  }
  return exportTicketText(ticket, format, options);
}

/**
 * Project-wide export across the JSON snapshot, flat/Jira CSV, and the
 * Markdown bundle / Obsidian vault ZIP containers.
 */
export function exportProject(
  snapshot: ProjectSnapshot,
  format: ProjectExportFormat,
  options: ProjectExportOptions = {},
): string | Uint8Array {
  switch (format) {
    case "json-snapshot":
      return exportProjectJsonSnapshot(snapshot, options);
    case "flat-csv":
    case "jira-csv":
      return exportProjectCsv(snapshot, format, options);
    case "markdown-bundle":
    case "obsidian-vault":
      return exportProjectZip(snapshot, format, options);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported Project export format: ${String(exhaustive)}`);
    }
  }
}

/** Team org-chart export: SVG (full) or a minimal deterministic PNG chart. */
export function exportTeam(
  members: readonly Member[],
  format: TeamExportFormat,
): string | Uint8Array {
  return exportTeamChart(members, format);
}

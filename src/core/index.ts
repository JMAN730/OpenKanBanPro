export { DefaultProjectEngine } from "./project-engine/engine";
export type { ProjectEngineOptions } from "./project-engine/engine";
export type * from "./model/types";
export { ProjectSearchIndex } from "./search";
export type { SearchHit, SearchIndexOptions } from "./search";
export {
  exportProject,
  exportTeam,
  exportTicket,
  exportTicketPdf,
} from "./exports";
export type {
  ExportScope,
  ProjectCsvFormat,
  ProjectCsvOptions,
  ProjectExportFormat,
  ProjectExportOptions,
  ProjectJsonSnapshotOptions,
  ProjectZipFormat,
  ProjectZipOptions,
  TeamExportFormat,
  TicketExportFormat,
  TicketExportOptions,
  TicketTextExportFormat,
} from "./exports";

import {
  DefaultProjectEngine,
  type ProjectEngineOptions,
} from "./project-engine/engine";
import type { ProjectEngine } from "./model/types";

export function createProjectEngine(
  options: ProjectEngineOptions,
): ProjectEngine {
  return new DefaultProjectEngine(options);
}


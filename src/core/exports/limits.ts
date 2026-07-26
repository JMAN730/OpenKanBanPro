/**
 * Archive hardening caps from the inventory gap resolution (§3.4). Exceeding
 * any cap fails the export before a partial archive is produced.
 */
export const EXPORT_LIMITS = Object.freeze({
  maxArchiveEntries: 10_000,
  maxEntryBytes: 100 * 1024 * 1024,
  maxTotalUncompressedBytes: 1024 * 1024 * 1024,
  maxEntryPathBytes: 1024,
  maxTicketsPerExport: 250_000,
});

export class ExportLimitError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "ExportLimitError";
  }
}

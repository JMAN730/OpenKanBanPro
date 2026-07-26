export const LIMITS = Object.freeze({
  metadataBytes: 16 * 1024 * 1024,
  ticketBytes: 32 * 1024 * 1024,
  ticketFrontmatterBytes: 1024 * 1024,
  commentsBytes: 64 * 1024 * 1024,
  jsonlLineBytes: 2 * 1024 * 1024,
  structuredDepth: 64,
  structuredNodes: 1_000_000,
  projectEntries: 250_000,
  diagnostics: 10_000,
  activityEntries: 500,
  newAttachmentBytes: 100 * 1024 * 1024,
  pathDepth: 64,
  relativePathBytes: 4096,
  segmentBytes: 255,
});


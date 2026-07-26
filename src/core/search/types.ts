export interface SearchHit {
  readonly ticketId: string;
  readonly score: number;
  readonly matchedFields: readonly string[];
  readonly snippet: string;
}

export interface SearchIndexOptions {
  readonly snippetRadius?: number;
}

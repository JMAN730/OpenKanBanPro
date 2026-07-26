import type { ProjectSnapshot, Ticket } from "../model/types";

/**
 * Ticket selection for a Project-wide export. Mirrors the product's scope
 * picker (all, by status, assignee, tag, sprint, or epic). "current view" is
 * a renderer concept and is out of scope for this pure core module.
 */
export type ExportScope =
  | { readonly type: "all" }
  | { readonly type: "status"; readonly status: string }
  | { readonly type: "assignee"; readonly assignee: string }
  | { readonly type: "tag"; readonly tag: string }
  | { readonly type: "sprint"; readonly sprint: string }
  | { readonly type: "epic"; readonly epic: string };

export const ALL_SCOPE: ExportScope = { type: "all" };

export function selectTickets(
  snapshot: ProjectSnapshot,
  scope: ExportScope = ALL_SCOPE,
): Ticket[] {
  switch (scope.type) {
    case "all":
      return [...snapshot.tickets];
    case "status":
      return snapshot.tickets.filter((ticket) => ticket.status === scope.status);
    case "assignee":
      return snapshot.tickets.filter(
        (ticket) => ticket.assignee === scope.assignee,
      );
    case "tag":
      return snapshot.tickets.filter((ticket) => ticket.tags.includes(scope.tag));
    case "sprint":
      return snapshot.tickets.filter((ticket) => ticket.sprint === scope.sprint);
    case "epic":
      return snapshot.tickets.filter((ticket) => ticket.epic === scope.epic);
    default: {
      const exhaustive: never = scope;
      throw new Error(`Unsupported export scope: ${String(exhaustive)}`);
    }
  }
}

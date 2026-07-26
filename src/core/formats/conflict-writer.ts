import { stringify } from "yaml";

import type { ProjectActor, Ticket } from "../model/types";
import { encodeTicket } from "./ticket-writer";

export interface ConflictDocumentInput {
  readonly id: string;
  readonly ticketId: string;
  readonly detectedAt: string;
  readonly actor: ProjectActor;
  readonly expectedHash: string;
  readonly current: Ticket;
  readonly rejected: Ticket;
}

export function encodeConflict(input: ConflictDocumentInput): string {
  const frontmatter = stringify(
    {
      id: input.id,
      ticketId: input.ticketId,
      detectedAt: input.detectedAt,
      ...(input.actor.memberId === undefined
        ? {}
        : { detectedBy: input.actor.memberId }),
      localHash: input.current.hash,
      remoteHash: input.rejected.hash,
      baseHash: input.expectedHash,
      ...(input.current.modifiedBy === undefined
        ? {}
        : { localModifiedBy: input.current.modifiedBy }),
      ...(input.actor.memberId === undefined
        ? {}
        : { remoteModifiedBy: input.actor.memberId }),
      resolution: null,
    },
    { lineWidth: 0 },
  ).trimEnd();
  return `---\n${frontmatter}\n---\n\n## Current\n\n\`\`\`markdown\n${encodeTicket(input.current)}\n\`\`\`\n\n## Rejected\n\n\`\`\`markdown\n${encodeTicket(input.rejected)}\n\`\`\`\n`;
}


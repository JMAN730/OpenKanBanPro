import { stringify } from "yaml";

import type {
  JsonValue,
  Ticket,
  TicketAttachment,
  TicketLink,
  TicketSubtask,
} from "../model/types";
import { hashBytes } from "./ticket-codec";

function attachmentDocument(
  attachment: TicketAttachment,
): Record<string, JsonValue> {
  return {
    ...attachment.extensions,
    id: attachment.id,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    size: attachment.size,
    created: attachment.created,
  };
}

function linkDocument(link: TicketLink): Record<string, JsonValue> {
  return {
    targetId: link.targetId,
    type: link.type,
    ...(link.isInverse === true ? { isInverse: true } : {}),
  };
}

function subtaskDocument(subtask: TicketSubtask): Record<string, JsonValue> {
  return {
    ...subtask.extensions,
    id: subtask.id,
    title: subtask.title,
    done: subtask.done,
    ...(subtask.description === undefined
      ? {}
      : { description: subtask.description }),
    ...(subtask.assignee === undefined ? {} : { assignee: subtask.assignee }),
    ...(subtask.dueDate === undefined ? {} : { dueDate: subtask.dueDate }),
    ...(subtask.created === undefined ? {} : { created: subtask.created }),
  };
}

export function ticketDocument(ticket: Ticket): Record<string, JsonValue> {
  return {
    ...ticket.extensions,
    ...ticket.customFields,
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    rank: ticket.rank,
    assignee: ticket.assignee,
    tags: [...ticket.tags],
    created: ticket.created,
    type: ticket.type,
    ...(ticket.priority === "none" ? {} : { priority: ticket.priority }),
    ...(ticket.dueDate === undefined ? {} : { dueDate: ticket.dueDate }),
    ...(ticket.startDate === undefined ? {} : { startDate: ticket.startDate }),
    ...(ticket.sprint === undefined ? {} : { sprint: ticket.sprint }),
    ...(ticket.epic === undefined ? {} : { epic: ticket.epic }),
    ...(ticket.icon === undefined ? {} : { icon: ticket.icon }),
    ...(ticket.iconColor === undefined ? {} : { iconColor: ticket.iconColor }),
    ...(ticket.modified === undefined ? {} : { modified: ticket.modified }),
    ...(ticket.modifiedBy === undefined
      ? {}
      : { modifiedBy: ticket.modifiedBy }),
    ...(ticket.completedAt === undefined
      ? {}
      : { completedAt: ticket.completedAt }),
    ...(ticket.attachments.length === 0
      ? {}
      : { attachments: ticket.attachments.map(attachmentDocument) }),
    ...(ticket.links.length === 0
      ? {}
      : { links: ticket.links.map(linkDocument) }),
    ...(ticket.subtasks.length === 0
      ? {}
      : { subtasks: ticket.subtasks.map(subtaskDocument) }),
  };
}

export function encodeTicket(ticket: Ticket): string {
  const frontmatter = stringify(ticketDocument(ticket), {
    lineWidth: 0,
    sortMapEntries: false,
  }).trimEnd();
  return `---\n${frontmatter}\n---\n\n${ticket.body}`;
}

export function withEncodedHash(ticket: Ticket): {
  readonly ticket: Ticket;
  readonly source: string;
} {
  const source = encodeTicket(ticket);
  return {
    source,
    ticket: { ...ticket, hash: hashBytes(source) },
  };
}


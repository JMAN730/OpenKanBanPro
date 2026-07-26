# Reconstruct project file formats

Type: research
Status: resolved
Blocked by: 01

## Question

What are the complete schemas, invariants, ordering rules, migrations, and failure behavior for boards, tickets, activity, comments, members, skills, sessions, leases, conflicts, attachments, assets, and machine-local state?

## Answer

The recovered persistence contract is documented in the
[Kanban Pro 1.1.51 project-format compatibility specification](../../../outputs/project-file-format-spec.md).
It separates canonical shared records, generated projections, machine-local
coordination files, and recoverable deletion state; specifies board version-8
migrations, ticket normalization and ordering, graph validation,
session/lease/conflict/audit behavior, atomicity, and security boundaries; and
marks renderer-owned pass-through payloads for fixture-based follow-up.

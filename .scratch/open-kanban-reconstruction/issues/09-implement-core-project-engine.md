# Implement the core project engine

Type: task
Status: resolved
Labels: wayfinder:claimed
Assignee: codex
Blocked by: 06, 07, 08, 15

## Question

Implement and verify the clean-room project, board, ticket, activity, attachment, member, session, lease, conflict, migration, locking, and filesystem-watching modules against the compatibility corpus.

## Decision

ProjectEngine `open`/`perform`/`observe` is implemented with v8 corpus loading, backed v6/v7 migration, Recovery Mode, trash-journal startup recovery, expanded watchers (members/sessions/leases/agents), atomic agent→human `agents.yaml` binding removal, and green core unit/integration suites.

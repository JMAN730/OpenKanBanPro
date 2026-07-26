# Open Kanban Context

An open-source, local-first work coordination system whose canonical project data remains portable and human-readable.

## Language

**Project**:
A user-chosen folder that contains one board and all of its portable work data.
_Avoid_: Workspace, repository

**Board**:
The ordered set of workflow columns and project-level presentation settings.
_Avoid_: Project, dashboard

**Column**:
An ordered workflow state that contains tickets.
_Avoid_: List, lane, status

**Ticket**:
A Markdown-backed unit of work with structured metadata, content, and related activity.
_Avoid_: Card, task, issue

**Activity Entry**:
An append-only record of a meaningful change to a ticket or project.
_Avoid_: Event, log line

**Member**:
A human or agent identity that may be assigned work within a project.
_Avoid_: User, profile, persona

**Agent Binding**:
The association between a member and an external command-line agent runtime.
_Avoid_: Bot account, integration

**Session**:
A resumable terminal or agent conversation associated with project work.
_Avoid_: Process, terminal tab

**Lease**:
A time-bounded claim by a member or machine over a shared project resource.
_Avoid_: Lock

**Conflict**:
A stored divergence between concurrent edits that requires deterministic or human resolution.
_Avoid_: Error, merge failure

**Compatibility Corpus**:
Independently authored synthetic Projects, golden exports, interaction traces, and acceptance cases that prove format and behavior compatibility — and Security Divergences — without proprietary recovered material.
_Avoid_: Upstream samples, proprietary fixtures

**Compatibility Repair**:
A deterministic, evidence-backed transformation that makes a recognized legacy Project canonical without changing its intended work data.
_Avoid_: Guess, silent fix

**Recovery Mode**:
A read-only Project state that exposes safely decoded data and diagnostics while preserving source bytes when normal loading or mutation is unsafe.
_Avoid_: Partial Board, degraded write mode

**Security Divergence**:
An intentional departure from reference behavior that preserves a security boundary even when a legacy Project relied on the weaker behavior.
_Avoid_: Compatibility defect, optional hardening

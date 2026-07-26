# Define malformed and legacy Project compatibility promises

Type: grilling
Assignee: codex
Status: resolved
Blocked by: 02, 06, 13

## Question

Given the format spec’s forgiving readers, quarantine rules, and the corpus’s adversarial fixtures (`malformed-agents`, `security-traversal`, `board-v6-migrate`), how aggressively must the open implementation accept undocumented or malformed legacy Projects — which repairs are mandatory for v1 carbon-copy, which become explicit diagnostics/refusals, and which remain best-effort without compatibility promises?

## Answer

The decision is recorded in the independently authored
[malformed and legacy Project compatibility contract](../../../outputs/malformed-legacy-compatibility.md).

v1 guarantees direct version-8 compatibility and backed-up, idempotent
version-6/version-7 upgrades. Documented forgiving Ticket defaults and
optional-record salvage are mandatory, while safe unknown values round-trip
without acquiring invented semantics. Ambiguous canonical data, future or
undocumented Board versions, and resource-limit violations enter a visibly
read-only Recovery Mode rather than being guessed or silently rewritten.

Traversal paths, symlinks/reparse points, executable-on-open behavior, active
content, and other Security Divergences never gain authority from legacy
compatibility. The contract also locks structured diagnostics, bounded parsing,
atomic recovery copies and rollback, no-partial-Board behavior, and the
additional black-box corpus cases required before v1 compatibility is green.

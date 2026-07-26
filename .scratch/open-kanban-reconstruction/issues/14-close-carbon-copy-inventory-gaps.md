# Close carbon-copy inventory gaps

Type: research
Status: resolved
Assignee: codex
Blocked by: 13

## Question

For each remaining product-behavior inventory gap that the v1 carbon-copy bar left DEFERRED or best-effort — Notes data model, Table view existence, project-bundle ZIP layouts, companion CLI flags/UX, widget OS support matrix, icon auto-suggest replacement (local vs none; never vendor network), and testable renderer precision (zen scope, undo depth) — what is the concrete behavior the compatibility corpus should lock, and which gaps stay explicitly DEFERRED past v1?

## Answer

The independently authored
[carbon-copy inventory gap resolution](../../../outputs/inventory-gap-resolution.md)
locks Notes as a Ticket projection, normalized Markdown-bundle and Obsidian ZIP
layouts, a replacement companion CLI grammar and exit contract, a network-silent
manual icon picker, the macOS-only widget gate, and precise zen/undo behavior.
Table, local automatic icon suggestion, Windows/Linux widgets, and pixel-level
renderer physics remain explicitly DEFERRED.

The synthetic contracts are indexed by the
[compatibility corpus manifest](../../../outputs/compatibility-corpus/MANIFEST.json)
and its [acceptance suite map](../../../outputs/compatibility-corpus/acceptance/suite-map.md).
`npm run corpus:validate` passes with five Projects, eight export contracts, and
ten interaction traces.

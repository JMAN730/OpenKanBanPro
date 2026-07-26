# Define the v1 feature-parity boundary

Type: grilling
Status: resolved
Assignee: jo
Blocked by: 03, 04

## Question

Given the recovered feature inventory and the security posture, which inventoried workflows, views, exports, search/localization behaviors, and terminal/agent features are IN the v1 feature-parity scope, which are DEFERRED to later, and which are explicitly OUT of scope? This is the concrete parity contract the compatibility corpus and the architecture decision build to.

## Answer

The v1 parity contract is recorded in the independently authored
[v1 feature-parity boundary](../../../outputs/v1-parity-boundary.md).

**Philosophy:** carbon-copy of the inventoried Kanban Pro 1.1.51 product surface;
hardened guts (Security Divergences SD-1..SD-9) rather than cloning weak IPC/fs/PTY
trust; inventory gaps are best-effort with explicit DEFERRED follow-ups — not silent
cuts. Hard OUT: upstream trademarks/identity, vendor Support/review funnel,
vendor-tied network auto-suggest, insecure reference behaviors, user-facing HTML
export, and the `kp` name. Companion CLI stays IN under an original name.

**IN (headline):** Windows + macOS; all seven primary views + zen (not Table);
full Project/Column/Ticket/subtask/editor/attachment workflows; Members, Agent
Bindings, Sessions, Leases, Conflicts, sprints, epics; all fourteen settings tabs
with Support rehomed; FlexSearch + macOS Spotlight; full export set; i18n
architecture for 39 locale codes with independently authored en-US/en-GB;
rebindable shortcuts; native menus; auto-update UX on this project’s signed
provider.

**DEFERRED:** Linux desktop; Table view until proven; non-English locale *content*
completeness; unresolved inventory gaps (Notes model, ZIP layouts, CLI flag
details, widget OS matrix, renderer physics precision) tracked by
[Close carbon-copy inventory gaps](14-close-carbon-copy-inventory-gaps.md).

**OUT:** mobile/web-only shell; copied translation catalogs / proprietary strings;
app-store review prompts; upstream Support URLs; unconfined fs / traversal /
substring asset auth / trust-the-caller pty auto-exec patterns listed as Security
Divergences.

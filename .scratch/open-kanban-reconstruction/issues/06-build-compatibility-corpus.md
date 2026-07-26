# Build a clean-room compatibility corpus

Type: prototype
Status: resolved
Assignee: jo
Blocked by: 02, 03, 13

## Question

What synthetic projects, golden files, interaction traces, and black-box acceptance tests can prove compatibility without redistributing proprietary code, text, or assets?

## Answer

The corpus design and seed pack are recorded in the independently authored
[Clean-room compatibility corpus](../../../outputs/compatibility-corpus.md)
with artifact root
[outputs/compatibility-corpus/](../../../outputs/compatibility-corpus/).

**Shape:** publishable four-class fixture pack (canonical, projection, machine-local, adversarial) indexed by `MANIFEST.json`, with expectation kinds `compat`, `secure-divergence`, `deferred-gap`, and `out`.

**Seed:** five synthetic Projects (`minimal-v8`, `full-surface`, `board-v6-migrate`, `malformed-agents`, `security-traversal`); per-Ticket export goldens + project JSON snapshot stub; five black-box NDJSON traces; suite map tied to v1 IN rows and SD-1..SD-9. ZIP bundle layouts and other inventory gaps stay `deferred-gap` pending *Close carbon-copy inventory gaps*.

**Run:** `npm run corpus:validate` (throwaway structural validator).

Architecture and implementation tickets consume this pack; gap research fills deferred slots without changing the index shape.

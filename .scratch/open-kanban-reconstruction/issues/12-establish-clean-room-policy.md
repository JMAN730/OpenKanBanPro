# Establish the clean-room contribution and licensing policy

Type: research
Status: resolved
Assignee: JMAN730
Blocked by: 01

## Question

Which open-source license, contributor provenance controls, third-party dependency review, trademark boundaries, SBOM requirements, and release-review gates will prevent proprietary recovered material from entering the public project?

## Answer

The adoptable policy is documented in the independently authored
[Kanban Pro clean-room contribution and licensing policy](../../../outputs/clean-room-policy.md).
It is governance/engineering policy, not legal advice.

Decisions: **License — Apache-2.0** (over MIT, which lacks a patent grant, and MPL-2.0's file-level
copyleft overhead): express patent grant with retaliation termination, explicit trademark carve-out,
inbound=outbound terms, and full compatibility with the MIT/ISC-dominant dependency set; enforced via
REUSE 3.3 SPDX headers + `LICENSES/` + `reuse lint` in CI. **Provenance — DCO 1.1 sign-off (no CLA)**
per commit, plus a mandatory PR-template clean-room certification ("independently authored, never viewed
`work/recovered/`"), a hard ban on recovered material in commits/issues/reviews/**AI prompts**, and
recorded spec-author/implementation-author separation. **Dependencies** — fresh upstream selection only
(never the recovered `node_modules`), per-package license review, license allowlist (MIT/ISC/BSD/
Apache-2.0/MPL-2.0/CC0/…) and denylist (GPL/AGPL/SSPL/BUSL/CC-BY-NC/no-license), committed exact pins.
**Trademarks** — Kanban Pro / GoodGuyApps / donkruger names, logos, icons, screenshots, fonts, trade
dress banned everywhere; an original name and identity are required before first release (the naming
itself is downstream fog for the foundation ticket); nominative fair use only, with a non-affiliation
disclaimer. **SBOM** — CycloneDX JSON generated in CI at each tagged release from the actual lockfile,
attached to release artifacts, release fails on unknown/denylisted licenses. **Release gates** — five
automated CI blocks (recovered-path/hash scan against the catalog SHA-256 anchors, reuse lint, license
scan, DCO, SBOM present) plus five manual checklist items (branding spot-check, dep-review records,
certifications, notices, counsel sign-off before first public release).

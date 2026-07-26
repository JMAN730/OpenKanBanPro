# Clean-Room Contribution and Licensing Policy

Status: Recommended policy for adoption by the foundation ticket ("Product name, visual identity, governance").
Scope: The open-source reconstruction of the workflow described in `CONTEXT.md` ("Open Kanban" working name), built clean-room relative to the proprietary "Kanban Pro 1.1.51" product (upstream: `donkruger/Kanban`, GoodGuyApps branding).

> **Not legal advice.** This is an engineering-governance recommendation synthesized from primary sources (SPDX, Apache-2.0 text, Developer Certificate of Origin 1.1, REUSE spec 3.3, CycloneDX/ECMA-424, ISO/IEC 5962:2021) and the project's own recovery catalog (`outputs/recovery-catalog.md`). Qualified counsel must review the reverse-engineering/interoperability posture before first public release (recovery-catalog control 7).

---

## 1. Project license: Apache License 2.0

**Decision: license all first-party code and documentation of the public project under Apache-2.0** (SPDX: `Apache-2.0`), with documentation optionally dual-marked `Apache-2.0 OR CC-BY-4.0` if the foundation ticket prefers.

Rationale and tradeoffs:

| Criterion | MIT / ISC | MPL-2.0 | **Apache-2.0** |
|---|---|---|---|
| Express patent grant | No (at best implied) | Yes | **Yes — §3, per-contributor grant with litigation-termination clause** |
| Trademark carve-out in license text | No | No explicit section | **Yes — §6 expressly withholds trade names/marks** (directly useful for §4 below) |
| Contribution intake default | None | None | **§5: contributions submitted for inclusion are licensed under Apache-2.0 unless stated otherwise (inbound = outbound)** |
| Compatibility with the MIT/ISC-dominant dependency landscape | Yes | Yes | **Yes — Apache-2.0 project code may depend on and redistribute MIT/ISC/BSD/CC0/Unlicense/Python-2.0 packages; MPL-2.0 deps can be consumed as-is under MPL's file-level terms** |
| Modification-marking / NOTICE hygiene | None | Per-file | §4 requires retained notices + NOTICE file — mild overhead, but it is exactly the provenance discipline a clean-room project wants |

Why not MIT: a from-scratch reimplementation of a proprietary product is precisely the situation where an explicit patent license and patent-retaliation clause reduce risk for adopters and contributors; MIT provides neither. Why not MPL-2.0: its file-level copyleft adds ongoing per-file compliance burden without materially improving protection here, and permissive licensing maximizes adoption of a local-first tool. The dependency landscape observed in the recovered bundle (MIT/ISC dominant, plus BSD, Apache-2.0, MPL, CC0, Unlicense, Python-2.0) is fully compatible with an Apache-2.0 top-level license.

Implementation requirements:

1. `LICENSE` file at repo root = verbatim Apache-2.0 text.
2. `NOTICE` file naming the project and stating: "This project is an independent implementation. It is not affiliated with, endorsed by, or derived from the source code of Kanban Pro or GoodGuyApps."
3. Adopt **REUSE 3.3** conventions: every file carries `SPDX-FileCopyrightText:` and `SPDX-License-Identifier: Apache-2.0` headers (or `.license` companions / `REUSE.toml` for binary and generated files); full texts of all licenses used live in `LICENSES/<SPDX-ID>.txt`; `reuse lint` runs in CI.

## 2. Contributor provenance controls

**Decision: DCO 1.1 sign-off, not a CLA, plus a project-specific clean-room certification.**

- **DCO over CLA.** The Developer Certificate of Origin 1.1 (developercertificate.org) requires each contributor to certify per commit — via `Signed-off-by:` — that (a) they created the contribution and have the right to submit it under the project license, (b) any prior work it builds on is appropriately open-source licensed, (c) pass-through contributions are unmodified and certified, and (d) the contribution and sign-off are public and retained indefinitely. A CLA adds administrative friction and asymmetric rights assignment without adding clean-room protection; DCO + Apache-2.0 §5 gives clear inbound = outbound licensing. Enforce with a DCO check bot; unsigned commits block merge.
- **Clean-room certification.** `CONTRIBUTING.md` must require each PR to affirm, via checkbox in the PR template: *"This contribution is independently authored. I did not copy from, view, decompile, or paraphrase the recovered Kanban Pro binaries, bundles, or any material under `work/recovered/`, and I worked only from the project's published specifications and my own observation of public behavior."*
- **Hard bans (mirror recovery-catalog controls 1 and 4):**
  - `work/recovered/` (and any copy of the proprietary bundle) stays git-ignored and must never appear in any commit, branch, archive, package, CI artifact, issue, wiki page, or release.
  - No pasting, quoting, screenshotting, or paraphrasing recovered implementation code into issues, PRs, code reviews, commit messages, documentation, **or prompts to AI coding tools**. AI-assisted contributions are permitted only when the prompt context contains no recovered material; the independently written specs in `outputs/` are the sole permitted reference for compatibility behavior.
  - Contributors who have inspected the recovered first-party code in depth should not write the corresponding first-party module directly; they contribute by writing/refining the behavioral specification, which a non-exposed author (human or AI working spec-only) implements. Specification authors and implementation authors are recorded per module in `docs/provenance.md`.
- **Spec-first rule.** Behavioral requirements and format schemas are recorded in original prose (as in `outputs/project-file-format-spec.md`) before implementation; compatibility tests use synthetic fixtures only — never recovered tickets, prose, translations, or assets.

## 3. Third-party dependency review

1. **Fresh upstream selection only.** Every dependency is chosen anew from its public registry release (npm, etc.) under its own license. Nothing is vendored, copied, or version-matched from the recovered `node_modules` tree; the recovered dependency list is at most a hint about the problem space, never a source of code or versions.
2. **Per-package license review before first use.** Each new direct dependency requires a PR note recording: package name, version, SPDX license identifier, and confirmation the license is on the allowlist. Transitive licenses are checked mechanically in CI (e.g. `license-checker` / CycloneDX tooling) on every lockfile change.
3. **License allowlist / denylist.**
   - Allowed by default: `MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `CC0-1.0`, `Unlicense`, `Python-2.0`, `Zlib`, `BlueOak-1.0.0`, `0BSD`, `MPL-2.0` (unmodified use; modifications to MPL files stay MPL and are upstreamed).
   - Requires maintainer review: `LGPL-2.1/3.0` (dynamic-linking-equivalent use only), `CC-BY-4.0` (assets, attribution kept), `OFL-1.1` (fonts, with required notices — note the recovered bundle's fonts may not be reusable; select fonts fresh and verify licenses per the recovery catalog).
   - Disallowed: `GPL-2.0/3.0`, `AGPL-*` (incompatible copyleft for an Apache-2.0-distributed app), `SSPL-1.0`, `BUSL-1.1`, Commons Clause, `CC-BY-NC-*`, JSON license, any package with no license or a custom unreviewed license, and any package whose provenance traces to the proprietary vendor.
4. **Pinning.** Committed lockfile is mandatory; exact-version pins for direct deps; automated update PRs (Renovate/Dependabot) so every version bump passes the same CI license gate. Registry integrity hashes (lockfile `integrity` fields) are the tamper check.
5. **Bundled assets** (fonts, icons, third-party agent logos) follow the same review: fresh upstream, explicit license, required notices in `NOTICE`/`LICENSES/`. The seven external-agent logos in the recovered bundle are not reusable without separate permission.

## 4. Trademark boundaries

- The public project **must not** use "Kanban Pro", "GoodGuyApps", the `donkruger/Kanban` identity, or any of their logos, icons, screenshots, visual assets, color-scheme trade dress, or distinctive branding — in the product, repo name, package names, domains, marketing, or app metadata (including updater feeds and default configuration).
- **An original product name and visual identity are required before first public release.** Choosing them is the downstream foundation ticket; this policy only sets the boundary: the name must not be confusingly similar to "Kanban Pro" (generic use of the word "kanban" alone is acceptable; the combination and styling must be distinct), and all icons/logos/fonts must be originally created or properly licensed.
- **Nominative fair use only:** documentation may state factually that the project "reads and writes the project folder format used by Kanban Pro 1.1.51" for interoperability description, with a standing disclaimer of affiliation/endorsement (mirrored in `NOTICE` and README). Apache-2.0 §6 already withholds trademark rights over *our* marks from downstream users beyond customary origin description.

## 5. SBOM requirements

- **Format:** CycloneDX JSON (`bom.json`, media type `application/vnd.cyclonedx+json`) as the primary SBOM — CycloneDX 1.6+ is standardized as ECMA-424. Emitting an SPDX document (ISO/IEC 5962:2021) in addition is optional and encouraged for consumers that require it; tooling exists to produce both from the same lockfile.
- **Source of truth:** the SBOM is generated **only from the dependencies actually chosen for the replacement** (the committed lockfile) — never from the recovered bundle's dependency tree (recovery-catalog control 6).
- **When:** generated in CI on every tagged release build (and on demand for main); the release SBOM is attached to the release artifacts and archived with the tag. Each SBOM includes component licenses and the dependency graph.
- **Validation:** release CI fails if SBOM generation fails, if any component's license is missing/unknown, or if any component license is on the denylist in §3.

## 6. Release-review gates

A release may be tagged and published only when every item passes; any failure blocks the release.

**Automated (CI, required checks):**
1. No path matching the recovered-material patterns (`work/recovered/**`, known recovered-file SHA-256 hashes from the recovery catalog's integrity-anchor table) exists in the release tree, package, or CI artifacts.
2. `reuse lint` passes (every file has SPDX license/copyright info; `LICENSES/` complete).
3. Dependency license scan passes: zero denylisted or unknown licenses in the full transitive tree of the lockfile.
4. DCO check green for all commits in the release range.
5. SBOM (CycloneDX JSON) generated, validated, and attached to the release.

**Manual (release manager checklist, recorded in the release PR):**
6. Spot-check: no Kanban Pro/GoodGuyApps names, logos, icons, screenshots, fonts, translations, or updater/release metadata anywhere in the artifacts, app UI, or store/package listings.
7. All new direct dependencies since the previous release have a recorded license review (§3.2).
8. Clean-room certification checkbox present on all merged PRs in the range; `docs/provenance.md` current for any newly implemented compatibility module.
9. `NOTICE`, README non-affiliation disclaimer, and third-party notices up to date.
10. First public release only: counsel sign-off on the reverse-engineering/interoperability posture (recovery-catalog control 7) is on file.

---

## Sources

- Apache License 2.0 text (apache.org/licenses/LICENSE-2.0) — §§2, 3, 4, 5, 6.
- Developer Certificate of Origin 1.1 (developercertificate.org).
- REUSE Specification 3.3 (reuse.software/spec-3.3) — file annotation, `LICENSES/`, `REUSE.toml`, `reuse lint`.
- CycloneDX specification overview (cyclonedx.org) — ECMA-424, JSON format, media types, pedigree/provenance support.
- SPDX overview (spdx.dev) — ISO/IEC 5962:2021; SPDX 3.0.
- Project recovery record: `outputs/recovery-catalog.md` (clean-room controls 1–7, provenance/publication boundaries, dependency license landscape) and `outputs/project-file-format-spec.md`.

# Contributing to Open Kanban

Open Kanban is a clean-room project. Contributions must be independently
authored, reviewable, secure by default, and signed off under the Developer
Certificate of Origin 1.1.

## Before contributing

- Do not submit recovered, decompiled, disassembled, copied, or translated
  proprietary source, strings, screenshots, icons, fonts, tests, fixtures, or
  trade dress.
- Do not use the quarantined `work/recovered/` tree as an implementation
  source. Behavioral facts may be recorded in independently written
  specifications and synthetic black-box tests.
- Use original names, prose, fixtures, visual assets, and translations.
- Add dependencies only when their source, maintenance, integrity, and license
  have been reviewed against `docs/dependency-policy.md`.
- Treat Project folders, Markdown, YAML, SVG, Mermaid, Lottie, attachments,
  deep links, IPC payloads, CLI output, and update metadata as untrusted.

## Development workflow

1. Create a focused branch.
2. Add a failing behavior test at an agreed public seam.
3. Implement the smallest vertical slice that makes it pass.
4. Run `npm run verify`.
5. Run `npm run security:audit`.
6. Add `Signed-off-by: Name <email>` to every commit.

Use conventional commit subjects such as `feat:`, `fix:`, `security:`,
`refactor:`, `test:`, `docs:`, and `chore:`.

## Clean-room certification

Every pull request must state:

> I certify that this contribution is independently authored; contains no
> recovered or copied proprietary material; uses original branding, prose,
> fixtures, assets, and translations; and complies with the Developer
> Certificate of Origin 1.1.

Reviewers reject contributions that cannot establish provenance.

## Required checks

- clean-room and trademark scan
- dependency-license policy
- lint and strict TypeScript
- unit, integration, compatibility-corpus, authorization, and abuse tests
- renderer accessibility and desktop smoke tests
- production build
- high-severity dependency audit
- release SBOM and signing checks for release commits

See [SECURITY.md](SECURITY.md) for private vulnerability reporting.


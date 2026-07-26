# Catalog recovered artifacts and provenance

Type: research
Status: resolved

## Question

What exactly was recovered from Kanban Pro 1.1.51, how was each artifact obtained, what are its hashes and licensing/provenance constraints, and which materials may be used only as clean-room behavioral references?

## Answer

Recovery provenance, integrity hashes, bundle structure, dependency/license observations, publication boundaries, and clean-room controls are recorded in [Kanban Pro 1.1.51 Recovery Catalog](../../../outputs/recovery-catalog.md).

The installer was inspected without execution. Recovered first-party code, UI bundles, tests, translations, fonts, icons, and branding are quarantined reference-only materials; they must not enter the open-source repository. Third-party components require fresh upstream selection and package-specific license review.

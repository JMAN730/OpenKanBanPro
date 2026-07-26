# Harden, package, and release

Type: task
Status: resolved
Blocked by: 04, 10, 12

## Question

Complete application-security review, dependency and supply-chain controls, abuse and malformed-project tests, cross-platform packaging, signing, update verification, migration rollback, documentation, and release readiness.

## Decision

`npm run verify` is green; audit/signatures clean; CycloneDX SBOMs generated; Windows `--dir` package with fuses succeeds; checksums cover the unpacked app binary; findings-first review fixed the dead updater install path. No git remote configured, so push/upstream PR were not performed.

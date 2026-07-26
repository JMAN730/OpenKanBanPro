# Release process

Releases are fail-closed and reproducible from a clean tagged commit.

1. Confirm every Wayfinder ticket in the release map is resolved.
2. Run `npm ci`, `npm run verify`, and `npm run security:audit`.
3. Run the desktop smoke suite on Windows and macOS.
4. Generate and validate the runtime and build CycloneDX documents under
   `artifacts/sbom.*.cdx.json`.
5. Confirm provenance review, original assets, dependency notices, and no
   quarantined material.
6. Provide platform signing credentials only through the protected release
   environment; run `node scripts/check-release-env.mjs`.
7. Build Windows and macOS artifacts from the same tag.
8. Verify signatures, ASAR integrity/fuses, package contents, install,
   upgrade, rollback refusal, and clean uninstall behavior.
9. Publish checksums, SBOM, notices, migration/rollback notes, and known
   deferred compatibility items.
10. Enable update metadata only after every artifact and signature is present.

Unsigned local packages are development artifacts and must never be placed on
the production update channel.

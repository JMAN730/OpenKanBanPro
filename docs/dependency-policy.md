# Dependency policy

Open Kanban selects dependencies freshly from public registries and pins every
direct version exactly. The lockfile integrity hashes are part of the supply
chain control.

Default license allowlist:

- MIT, ISC, BSD-2-Clause, BSD-3-Clause
- MIT-0
- Apache-2.0
- CC0-1.0, Unlicense, 0BSD, Zlib, BlueOak-1.0.0
- Python-2.0
- Unicode-3.0
- MPL-2.0 only when unmodified

LGPL, CC-BY, and OFL require explicit maintainer review. GPL, AGPL, SSPL,
BUSL, Commons Clause, non-commercial Creative Commons, JSON license, unknown,
and custom licenses are denied by default.

Every direct dependency addition records package, exact version, SPDX license,
maintenance/provenance assessment, whether it executes install scripts, and
why an existing module cannot meet the need. `npm run check:licenses` checks
the complete installed dependency graph. `npm run sbom` emits separate runtime
and build-time CycloneDX documents for each release.

`npm run check:lockfile` rejects ranges, non-registry sources, package links,
and entries without SHA-512 integrity. Connected CI and release jobs also run
`npm run security:signatures` to verify npm registry signatures and
attestations independently of the committed integrity hashes.

Native dependencies receive extra review for prebuilt binary provenance,
platform coverage, rebuild behavior, and ASAR unpacking. Project data can
never select a package or load executable extension code.

The official `node-pty` pre-release is pinned while its stable line lacks
Node-API prebuilds. Its packaged prebuild provenance, release notes, and
platform coverage must be reviewed on every upgrade, followed by terminal
smoke tests on every supported operating system.

Reviewed transitive exceptions are deliberately narrow:

- `caniuse-lite` data is CC-BY-4.0 and retains its attribution through the
  release notices.
- `khroma` omits its SPDX field but ships the standard MIT license.
- `spdx-exceptions` is CC-BY-3.0 data used only to parse and enforce dependency
  license expressions.
- `truncate-utf8-bytes` is WTFPL; its small, transitive use is accepted only
  for the pinned Electron packaging toolchain.

The automated check matches these exceptions by both package and license so a
package replacement or license change fails closed.

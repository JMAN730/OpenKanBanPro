# Kanban Pro 1.1.51 Recovery Catalog

## Purpose

This catalog records what was recovered from the locally downloaded Kanban Pro 1.1.51 Windows distribution, how it was recovered, and how each class of material may be used during a clean-room open-source reimplementation.

It is an engineering provenance record, not legal advice. The recovered first-party implementation must not be copied into or distributed with the open-source product.

## Source artifacts

| Artifact | Size | SHA-256 | Provenance |
|---|---:|---|---|
| `Kanban-Pro-Setup-1.1.51.exe` | 131,595,754 bytes | `5A246F01F9CBEC707D5B0B239566450FD442F9AC77980D52DBC967FCAC23D8F1` | User-downloaded Windows installer |
| `Kanban-1.1.51-early-access.zip` | 7,235 bytes | `A327F04DB0D934609E281A1759BB9CBACF5B952072F5F4F7D5909FC7B182C012` | User-downloaded release documentation |
| `resources/app.asar` | 162,343,553 bytes | `D0A6EE21BDEF1C8DF6EF038E430A8403491EF6325404BF8EF3C4CF336DC3D6F6` | Extracted from the installer |

The Windows installer was not executed. Its NSIS/7z payload was inspected and selectively extracted with the official portable 7-Zip console extractor. The Electron ASAR was unpacked with Electron's official `@electron/asar` utility. Recovered files live under `work/recovered/`, which is ignored by Git.

## Recovered application structure

### Application manifest

- Product: `kanban-pro`
- Version: `1.1.51`
- Description: local-first, filesystem-backed Kanban application
- Runtime entry point: `dist/electron/electron/main.js`
- Declared but absent packaged CLI path: `dist/kp/kp`
- Node requirement: 22 or newer
- Package marked `private: true`
- Primary framework: Angular 21 in Electron
- Native/runtime integrations include `node-pty`, Electron updater/logging/window state, file watching, full-text search, rich Markdown editing, diagrams, graph visualization, ZIP export, PDF/HTML capture, and xterm

### Electron and shared code

The bundle contains 109 readable JavaScript files totaling 1,291,649 bytes:

- Main process: 185,217 bytes
- Preload bridge: 37,722 bytes
- 49 main-process service modules
- Shared models, validators, parsers, path rules, and coordination primitives
- Five compiled first-party specification files
- 161 registered `ipcMain.handle` occurrences
- 145 preload `ipcRenderer.invoke` occurrences

Recovered service areas include:

- project initialization, loading, quick-start projects, and recent projects
- board and ticket persistence, ranking, mutation, trash, and restoration
- append-only audit and activity records
- attachments, custom icons, avatars, and project assets
- file watching, locks, ticket mutexes, content-addressed writes, and hash caches
- terminal PTYs, transcripts, sessions, pop-out windows, and recovery
- external CLI detection and member-to-agent bindings
- generated agent/context/mapping/dossier/organogram files
- members, skills, profiles, machines, heartbeats, leases, and conflicts
- cloud-folder detection, snapshot mirroring, and sync coordination
- full-text search, snippets, indexing, and platform spotlight integration
- notifications, due dates, widgets, localization, exports, and updates

### Renderer

The compiled Angular renderer contains:

- 94 JavaScript entry/chunk files
- one compiled stylesheet
- 39 JSON localization catalogs
- bundled fonts
- seven external-agent logo images
- rich editor, terminal, board, graph, search, export, settings, and collaboration dependencies

The primary renderer bundle is 2,177,498 bytes with SHA-256:

`C09FFABCE91954D9AB54872543874C0826C9A754E0C7F1709FAE89D49286F2DA`

No source maps were shipped. Renderer recovery is therefore compiled/minified behavior evidence, not original TypeScript or Angular templates.

### Dependencies

The ASAR includes 28,151 files under `node_modules`, totaling 145,200,415 bytes, with 205 top-level package directories. At least 317 license files are present across the dependency tree.

Top-level package metadata is predominantly MIT and ISC, with BSD, Apache-2.0, MPL/Apache alternatives, CC0, Unlicense, Python-2.0, and other licenses also represented. This count is informational only: a Software Bill of Materials and package-by-package license review are required before reusing or redistributing any dependency or asset.

## Integrity anchors

| Recovered artifact | SHA-256 |
|---|---|
| `package.json` | `743B21176DD9F511D9C9528EE7548DEF8A6AD01BC7074CE84B46B9EC108AF166` |
| Electron `main.js` | `9953A2D27034F1DCD96260F16E078A513BD14B2625F38005968B17806F7E6965` |
| Electron `preload.js` | `BBCE3DF83F2FF670041539ECEC2E44583F9B5E015F18E25D754F31F3D1A81B19` |
| Renderer primary bundle | `C09FFABCE91954D9AB54872543874C0826C9A754E0C7F1709FAE89D49286F2DA` |
| Portable `7zr.exe` used for extraction | `56B8CC9F4971CEF253644FAFE54063ED7FDCA551D4DEE0F8C6BAA81B855ACD72` |

The packaged updater metadata identifies GitHub repository `donkruger/Kanban` and updater cache `kanban-pro-updater`.

## Provenance and publication boundaries

The bundled Kanban Pro license:

- licenses binary versions for use;
- states that the software is proprietary and licensed, not sold;
- does not license source code;
- reserves ungranted rights; and
- permits reverse engineering only where applicable law prevents that restriction from being excluded.

### Reference-only material

Do not publish, copy into, or derive line-by-line implementation code for the open-source repository from:

- recovered first-party Electron, preload, shared, or renderer code;
- first-party tests, text, translations, generated templates, or internal names where expressive;
- Kanban Pro/GoodGuyApps names, logos, icons, screenshots, visual assets, or distinctive branding;
- bundled external-agent logos without separate permission;
- bundled fonts without confirming their exact licenses and required notices;
- release metadata or updater configuration as project defaults.

These materials may support black-box behavior observation, compatibility research, schema discovery where legally permitted, security analysis, and independently written acceptance specifications.

### Potentially reusable material after independent review

- Third-party packages may be selected afresh from their public upstream releases under their own licenses.
- Generic facts, public interfaces, file-format facts, and non-expressive compatibility requirements may be documented independently.
- Synthetic fixtures may model discovered formats but must not contain copied proprietary tickets, prose, translations, or assets.
- Independently authored code may implement equivalent behavior without copying recovered code structure or expression.

## Clean-room controls

1. Keep `work/recovered/` ignored and out of every public commit, archive, package, and CI artifact.
2. Record behavioral requirements and format schemas in original prose before implementation.
3. Write compatibility tests from synthetic inputs and observable outputs.
4. Do not paste recovered implementation fragments into issues, prompts, code reviews, or generated code.
5. Track contributor provenance and require certification that contributions are independently authored.
6. Generate an SBOM and license report from the dependencies actually chosen for the replacement.
7. Have qualified counsel review the jurisdiction-specific reverse-engineering and interoperability posture before public release.

## Gaps and anomalies

- No source maps were shipped.
- The manifest declares a `kp` CLI entry, but that path is absent from the recovered ASAR.
- Native unpacked modules were recovered as runtime dependencies; their inclusion does not imply that the replacement should use the same versions or binaries.
- This catalog does not yet describe project file schemas, UI behavior, or the security correctness of IPC handlers; those are separate investigations on the reconstruction map.

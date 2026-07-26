# Malformed and legacy Project compatibility contract

Status: Adopted for v1.

Evidence basis: [Project file-format specification](./project-file-format-spec.md),
[v1 parity boundary](./v1-parity-boundary.md),
[privileged-boundaries specification](./privileged-boundaries-spec.md),
[compatibility corpus](./compatibility-corpus.md), and
[clean-room architecture](./clean-room-architecture.md).

This document uses **MUST**, **SHOULD**, and **MAY** normatively. It defines what
Open Kanban accepts; it does not turn undocumented reference behavior into a
public format guarantee.

---

## 1. Locked decision

v1 uses a conservative compatibility boundary:

1. Read and write well-formed version-8 Projects directly.
2. Automatically upgrade recognizable version-6 and version-7 Boards through
   pure, idempotent Compatibility Repairs.
3. Apply the format specification's documented forgiving Ticket defaults and
   optional-record salvage behavior.
4. Preserve safe unknown data, but do not assign it invented meaning.
5. Put ambiguous, lossy, unsupported, or structurally malformed canonical data
   into Recovery Mode instead of guessing.
6. Refuse the unsafe operation, not unrelated safe Project data, when a
   traversal string, symlink, executable binding, active-content payload, or
   other Security Divergence is encountered.
7. Make no v1 compatibility promise for undocumented Board versions below 6,
   versionless Boards, future versions above 8, unsafe YAML constructs, or
   inputs above the resource ceilings in §8.

The precedence order is:

> security invariant → preservation of source bytes → complete-Project
> invariant → documented legacy parity → convenience

“The reference opened it” never overrides this order.

## 2. Self-grill outcome

| Stress question | Decision |
|---|---|
| Should opening a Project be allowed to mutate it? | Only a fully preflighted, recognized v6/v7 migration, the documented invalid-status repair, and the legacy-profile migration may write during open. Each requires a recovery copy and atomic commit. |
| Is a plausible repair enough? | No. A repair is mandatory only when the format specification defines its source shape and result. Ambiguous intent is not repaired by guessing. |
| May one corrupt canonical Ticket disappear so the rest of the Board opens? | No. Normal open is all-or-abort. Recovery Mode may show clearly labelled recovered records, but it cannot masquerade as a complete Board. |
| May malformed optional state look empty? | It may project as empty for UI continuity only when the UI also exposes a diagnostic and prevents an empty write from replacing the corrupt source. |
| Are unknown keys discarded to obtain canonical output? | No. Safe unknown values round-trip through extension bags. If preservation cannot be proved, the record is not rewritten. |
| Does accepting a legacy Project authorize paths or commands stored in it? | No. Project content is data, never authority. |
| Should an oversized file be truncated or treated as empty? | No. The reader emits a limit diagnostic and either isolates the optional record or enters Recovery Mode for canonical state. |
| Can a future Board version be downgraded because its visible fields look familiar? | No. It remains opaque and read-only; writing version 8 over it is forbidden. |

## 3. Compatibility tiers

| Input | v1 promise | Mutation policy |
|---|---|---|
| Valid Board v8 and valid records | Full compatibility | Normal atomic writes |
| Recognizable Board v6 or v7 | Full compatibility after the mandatory migration in §4 | One backed-up, atomic v8 migration |
| Valid Ticket YAML with documented fields missing | Full forgiving-read compatibility | Normalize in memory; persist on an otherwise requested Ticket write |
| Safe unknown keys/files | Preservation, not semantic compatibility | Round-trip or leave byte-for-byte untouched |
| Malformed optional record | Isolate and diagnose where §5 allows it | Never overwrite merely because the read projected empty |
| Malformed or unavailable canonical Board/Ticket data | Safe Recovery Mode, not a partial normal open | No canonical writes |
| Board version greater than 8 | Safe inspection/export when possible | No downgrade and no canonical writes |
| Board below v6 or versionless undocumented shape | Best-effort import into a copy only | No in-place compatibility promise |
| Path escape, unsafe symlink, executable-on-open request, or active-content violation | Security Divergence | Refuse the unsafe operation |
| Input above §8 limits | Diagnostic and bounded recovery | No truncation or automatic rewrite |

## 4. Mandatory Compatibility Repairs

### 4.1 Preflight shared by every automatic repair

Before changing a byte, the implementation MUST:

1. Resolve an operator-approved Project root and establish the path rules in
   §7.
2. Inventory every canonical file needed for a complete open.
3. Parse and validate the entire proposed migration input without invoking
   watchers, renderers, search indexers, Agent Bindings, Sessions, or external
   programs.
4. Construct a dry-run change set and prove that every safe unknown value will
   survive.
5. Create the recovery material required by §9.
6. Recheck file identities and hashes immediately before commit.

If any step fails, no automatic repair starts.

### 4.2 Board v6/v7 to v8

The v1 implementation MUST upgrade recognizable v6 and v7 Boards to v8. The
migration is a pure sequence and MUST:

- seed missing built-in field definitions;
- collect legacy Ticket assignees into the assignee field options;
- backfill field scope as `global`;
- seed sprints, Gantt configuration, and the start-date field when absent;
- seed epics when absent;
- make start date visible on cards at order `2.5`;
- preserve existing valid values and safe unknown extension values;
- write `version: 8` only after every migration step succeeds; and
- be idempotent: reopening the migrated Project produces no write.

Only versions 6 and 7 are guaranteed migration inputs. A lower, missing,
non-integer, negative, or otherwise unrecognized version is not silently
coerced to 6.

### 4.3 Forgiving Ticket normalization

A Ticket file with a syntactically valid YAML mapping and safe scalar/container
values MUST receive the documented read defaults:

- missing `id` → filename stem;
- missing/blank `title` → `Untitled`;
- missing `status` → `__uncategorized`;
- missing `rank` → one generated fractional-index key;
- missing `assignee` or `tags` → empty value;
- missing `created` → one captured migration/read timestamp;
- missing `priority` → `none`;
- missing `type` → `task`;
- parseable dates → `YYYY-MM-DD`.

Defaults are materialized in the normalized model. Except for the invalid
status rule below, merely reading a Ticket MUST NOT rewrite it. If the Ticket
is later written for a user-requested change, the writer includes required
fields, retains safe unknown values, and uses the data-loss safeguards in §9.

An invalid status MUST map to `__uncategorized`; the Board MUST contain one
synthetic `Uncategorized` Column at order 999. The repaired Ticket and Board
are written as one backed-up logical transaction. Multiple invalid Tickets
reuse the same Column. The repair is idempotent.

Impossible dates, a non-mapping frontmatter document, duplicate YAML keys,
unsafe YAML tags/aliases, a filename/explicit-ID disagreement, duplicate IDs,
and Unicode/case-fold ID collisions are ambiguous. They do not receive guessed
values; they trigger Recovery Mode for the affected canonical load.

Invalid link entries are excluded from the normalized relationship graph and
diagnosed. Raw source is retained until a backed-up user-requested write.
Reciprocal link creation/deletion remains one logical mutation.

### 4.4 Other documented repairs and salvage

| Record | Mandatory behavior |
|---|---|
| Missing optional directories | Treat as empty collections; do not create them until a write requires them. |
| Profiles | Valid per-profile files override the legacy aggregate. Migrate missing per-profile files and `.migrated` atomically; skip corrupt individual profiles with diagnostics and preserve their bytes. |
| Members | First valid duplicate wins; dangling managers become roots with a diagnostic; cyclic members are excluded. Invalid files remain untouched. |
| Skills | Remove dangling dependency edges in memory with a diagnostic; exclude cycles; preserve invalid files. |
| `agents.yaml` | On malformed YAML/schema, leave the file byte-for-byte unchanged, disable the registry, and append a content-minimized quarantine entry. Opening never executes a binding, valid or invalid. |
| Comments | Missing file projects as empty. Invalid JSON projects as unavailable/empty with a diagnostic and write gate; it is never silently replaced by `[]`. |
| Activity and audit JSONL | Stream valid lines; skip and diagnose malformed or over-limit individual lines; preserve the original file and append only complete new lines. |
| Notifications | Salvage through the last complete array terminator when possible; otherwise project empty with an explicit corruption diagnostic and write gate. |
| Preferences | Merge a valid partial object over defaults. Invalid JSON uses defaults with a diagnostic and no automatic overwrite. |
| Sessions and machine-local records | Skip malformed records with diagnostics. They never determine canonical Project truth. |
| Trash | Use `deletedAt`; use directory modification time only when the metadata timestamp is absent. |
| Legacy Ticket locks | Treat as stale only after the documented 60-minute age. |

Cloud-backed unavailability is not malformed data. If any canonical Ticket
cannot be read within the configured per-file timeout, normal Project open
aborts and offers retry/Recovery Mode; it MUST NOT return a partial Board.

## 5. Safe unknown-data preservation

Unknown does not mean invalid.

| Unknown material | Preservation promise |
|---|---|
| `field_*` Ticket values | Preserve as custom fields with their decoded value types. |
| Safe unknown keys in known JSON/YAML mappings | Retain in extension bags and merge back on read-modify-write. |
| Opaque profile, comment, Activity Entry, notification, runtime-variant, and display payload fields | Preserve keys, scalar types, array order, nested structure, and `null` values. Do not infer new behavior from them. |
| Unknown files/directories below the Project | Do not edit, move, delete, execute, index as code, or follow unknown symlinks. |
| Future Board versions | Preserve the entire source as opaque; do not write a downgraded Board. |
| Unsafe or undecodable content | Preserve raw bytes for recovery; do not construct custom YAML objects or rewrite the record. |

Semantic round-trip preservation does not promise identical whitespace,
frontmatter key order, quote style, or comments after an otherwise authorized
rewrite. A file not selected for rewrite remains byte-for-byte untouched.
Generated projections named by the format specification are the exception:
they are replaceable and carry no unknown-data preservation promise.

If the serializer cannot prove that an unknown value is representable in its
safe data model, the write is refused. No “canonicalization” is allowed to
erase evidence.

## 6. Diagnostics and Recovery Mode

Every nontrivial repair, isolation, or refusal MUST produce a structured,
user-visible diagnostic with:

- stable code and severity;
- Project-relative path only;
- safe field/line location where known;
- classification (`repair`, `corrupt`, `unsupported`, `security`, `limit`, or
  `unavailable`);
- the action taken and whether mutation remains allowed;
- a content-free source hash when useful; and
- the recovery-copy identifier when a write occurred.

Diagnostics MUST NOT contain Markdown bodies, comments, command arguments,
environment values, secrets, absolute paths, or raw malicious strings. At
10,000 findings, reporting may coalesce repetitions by code/path class, but it
must retain counts and every finding that blocks mutation.

Recovery Mode is visibly distinct from a normal Board. It MAY provide:

- a raw-text-safe inventory of files;
- safely decoded Board/Ticket fields and bodies;
- diagnostics and proposed repairs;
- retry after cloud files become available; and
- export of an untouched copy or explicit repair candidate to a
  dialog-selected destination.

Recovery Mode MUST disable canonical writes, automatic migrations, filesystem
watcher reactions, projection regeneration, indexing side effects, attachment
launch, active Markdown/SVG/Lottie rendering, Agent Binding execution, PTY
spawn, and external/network fetches.

### Normal-open refusal rules

Normal open is refused, with Recovery Mode offered when it can be done safely,
for:

- missing, unreadable, syntactically malformed, or structurally invalid
  `.kanban/board.json`;
- an unsupported Board version;
- an unavailable or syntactically ambiguous canonical Ticket;
- duplicate/colliding canonical identities;
- a symlink/reparse point in an authoritative record path;
- an interrupted migration whose journal cannot be safely resolved; or
- a canonical file or Project inventory above §8 limits.

A folder without `.kanban/board.json` is uninitialized, not a legacy Project.
It is initialized only by an explicit create action.

The entire selection is refused when the approved root cannot be resolved to a
stable directory, safe bounded enumeration is impossible, or Recovery Mode
itself would require following an unauthorized path. An isolated unsafe
attachment/asset path refuses only that resource while the Ticket metadata
remains visible.

## 7. Path, symlink, and platform handling

1. The user or a trusted dialog approves a Project root. The implementation
   resolves it to one canonical directory identity and binds the Project
   capability to that identity.
2. A selected root that is itself a symlink/junction MAY be accepted only
   after explicit selection and canonical resolution. Retargeting it
   invalidates the capability.
3. Authoritative descendants (`.kanban`, `tickets`, `attachments`, `skills`,
   `team`, assets, trash, and their files) MUST be opened without following
   symlinks or reparse points. Any such component is isolated or causes
   Recovery Mode according to §6, even if its current target appears internal.
4. Existing targets are checked with real paths and file identity. New targets
   are created through an already-authorized parent using no-follow semantics.
   A lexical `startsWith` or substring test is never authorization.
5. Metadata filenames are untrusted basenames. Reject parent traversal,
   absolute/UNC/device paths, drive-relative paths, NULs, alternate data
   streams, separators, reserved Windows device names, trailing-dot/space
   aliases, and Unicode/case-fold collisions.
6. The platform's stricter segment/path limit wins. Containment checks are
   separator-aware and use the volume's case behavior.
7. External file-picker sources are copied as bytes into an authorized
   destination. Their original path never becomes continuing authority.

Unknown symlinks outside authoritative directories are ignored and never
followed. No legacy exception permits a link or junction to escape the
canonical Project root.

## 8. Resource limits and abuse resistance

These are v1 hard parser/enumeration ceilings, intentionally high enough for
normal local Projects. Project content cannot raise them.

| Resource | v1 ceiling |
|---|---:|
| `board.json`, `agents.yaml`, profile/member/skill/session/machine/lease/preference/conflict metadata file | 16 MiB each |
| Ticket Markdown file | 32 MiB, including at most 1 MiB of frontmatter |
| Comments or notifications JSON file | 64 MiB |
| One JSONL line | 2 MiB, streamed rather than loading the file wholesale |
| JSON/YAML nesting | 64 levels |
| Decoded nodes in one structured document | 1,000,000 |
| YAML aliases and custom tags | 0; duplicate mapping keys are invalid |
| Enumerated Project entries during open | 250,000 |
| Structured bytes parsed during one open | 4 GiB |
| Authoritative relative-path depth | 64 segments |
| Relative path / segment | 4,096 UTF-8 bytes / 255 UTF-8 bytes, or lower platform limit |
| Detailed diagnostics retained per open | 10,000, then counted/coalesced |

Activity/audit files are streamed and may exceed 64 MiB; only the per-line
ceiling applies. The aggregate Activity feed remains capped at 500 and
notifications at 200 as specified. Attachments are never eagerly buffered and
have no retroactive size cap merely for existing on disk. New logos,
backgrounds, and fonts keep the specified 5 MiB, 50 MiB, and 2 MiB limits;
SVG is sanitized and Lottie with external assets is rejected.

Exceeding a limit never causes truncation, deletion, an empty rewrite, or
partial normal load. Oversized optional records are unavailable with a
diagnostic; oversized canonical Board/Ticket state enters Recovery Mode. File
sizes declared inside Project metadata are not trusted.

## 9. Data-loss safeguards

Every automatic canonical rewrite MUST satisfy all of the following:

1. **Dry run:** produce the complete semantic diff before writing.
2. **Loss check:** compare known fields plus unknown extension bags; any
   unexplained removal blocks the write.
3. **Recovery copy:** store byte-exact originals and a manifest of relative
   paths, sizes, permissions where portable, and SHA-256 hashes in a
   private implementation-controlled recovery store. A Project-controlled
   path cannot choose this destination.
4. **Durability:** acquire Leases in stable order, compare expected hashes,
   journal multi-file intent, write same-directory temporary files, atomically
   rename, and verify critical outputs.
5. **Rollback:** on interruption, either complete the verified journal or
   restore originals; never expose a mixed version as a normal Project.
6. **Idempotence:** reopening after success makes no further compatibility
   write.
7. **Receipt:** append a content-minimized audit receipt with before/after
   hashes after the durable mutation.

The recovery copy remains discoverable for at least 30 days and until one
successful post-migration reopen. If recovery storage, hashing, journaling, or
verification fails, migration does not proceed. Corrupt optional files remain
write-gated until the user explicitly preserves/replaces them; a UI operation
must not accidentally overwrite them with an empty projection.

Stale writes continue to preserve both versions as Conflict records.

## 10. Security Divergences always win

Legacy compatibility cannot disable SD-1 through SD-9:

- path strings never grant generic filesystem access;
- traversal/absolute attachment and asset names remain metadata only and are
  never dereferenced;
- valid or malformed `agents.yaml` never auto-executes on Project open;
- Project-defined commands, arguments, working directories, environment
  policy, update origins, or external URLs never become trusted
  configuration;
- Project content cannot add IPC channels or executable extensions;
- Markdown, Mermaid, SVG, Lottie, HTML-like content, and URLs remain untrusted
  and sanitized under CSP;
- unknown URL schemes and implicit network fetches are refused, preventing
  SSRF and unsafe redirects; and
- persisted Session state remains secret-redacted even if a legacy file asks
  otherwise.

When a secure replacement behaves differently from the reference, the
diagnostic and corpus expectation are labelled `secure-divergence`, not
“malformed compatibility failure.”

## 11. Explicitly best-effort, without v1 promises

- in-place migration of Board versions below 6 or versionless Boards;
- inference of malformed YAML/JSON intent, duplicate-key precedence, or
  filename/ID authority;
- semantic behavior of unknown opaque fields;
- byte-identical formatting after an authorized rewrite;
- following symlinks, junctions, shortcuts, aliases, or external attachment
  references;
- Projects exceeding §8 limits;
- recovery of missing attachment bytes or unavailable cloud files; and
- accepting future Board versions for write.

A best-effort importer MUST operate read-only or on a user-selected copy, emit
diagnostics, retain originals, and apply the same security rules. It must not
advertise a successful v8 migration unless the result passes the complete v8
validator and reopens cleanly.

## 12. Corpus obligations

Existing seed cases remain normative:

- `board-v6-migrate`: backed-up, idempotent v6 → v8 migration;
- `malformed-agents`: unchanged registry, quarantine diagnostic, no auto-exec;
- `security-traversal`: Ticket remains visible while bait paths are refused.

Before v1 compatibility is green, the corpus MUST also cover:

1. v7 → v8 migration with unknown Board/Ticket extension values preserved;
2. missing Ticket defaults and invalid-status/Uncategorized repair across
   reopen;
3. malformed and future-version Boards entering Recovery Mode with zero
   canonical writes;
4. invalid comments, JSONL lines, profiles, members, skills, Sessions, and
   preferences isolated without source overwrite;
5. duplicate IDs and case/Unicode collisions;
6. unavailable cloud Ticket aborting normal open without a partial Board;
7. Windows junction/reparse and POSIX symlink escapes;
8. Windows device/UNC/ADS names and mixed-separator traversal;
9. each resource ceiling at limit and one unit over; and
10. interrupted migration recovery, unknown-field loss detection, and
    recovery-copy failure.

Release acceptance requires every mandatory repair, Recovery Mode transition,
refusal, preservation rule, and Security Divergence above to have a black-box
assertion. “Best effort” cases may never be counted as passing compatibility
coverage.

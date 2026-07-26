import { randomBytes } from "node:crypto";
import { isAbsolute, win32 } from "node:path";

import type { RendererIdentity } from "./project-capability-registry";

export type ExportKind =
  | "project-csv"
  | "project-jira"
  | "project-json"
  | "project-markdown"
  | "project-obsidian"
  | "team-png"
  | "team-svg"
  | "ticket-csv"
  | "ticket-json"
  | "ticket-markdown"
  | "ticket-pdf"
  | "ticket-text"
  | "ticket-yaml";

export interface PublicFileGrant {
  readonly token: string;
}

interface SaveGrantRecord {
  readonly owner: RendererIdentity;
  readonly path: string;
  readonly kind: ExportKind;
  readonly expiresAt: number;
}

interface RevealGrantRecord {
  readonly owner: RendererIdentity;
  readonly path: string;
  readonly expiresAt: number;
}

export class FileGrantError extends Error {
  public constructor(
    public readonly code: "FILE_GRANT_DENIED" | "INVALID_DIALOG_PATH",
  ) {
    super(code);
    this.name = "FileGrantError";
  }
}

function sameRenderer(
  expected: RendererIdentity,
  actual: RendererIdentity,
): boolean {
  return (
    expected.webContentsId === actual.webContentsId &&
    expected.frameRoutingId === actual.frameRoutingId &&
    expected.origin === actual.origin
  );
}

function validDialogPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 32_767 &&
    !path.includes("\0") &&
    (isAbsolute(path) || win32.isAbsolute(path))
  );
}

export class FileGrantRegistry {
  readonly #grants = new Map<string, SaveGrantRecord>();
  readonly #revealGrants = new Map<string, RevealGrantRecord>();
  readonly #now: () => number;

  public constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  public mintSaveGrant(
    owner: RendererIdentity,
    dialogSelectedPath: string,
    kind: ExportKind,
  ): PublicFileGrant {
    if (!validDialogPath(dialogSelectedPath)) {
      throw new FileGrantError("INVALID_DIALOG_PATH");
    }
    const token = randomBytes(32).toString("hex");
    this.#grants.set(token, {
      owner: Object.freeze({ ...owner }),
      path: dialogSelectedPath,
      kind,
      expiresAt: this.#now() + 10 * 60 * 1_000,
    });
    return Object.freeze({ token });
  }

  public consumeSaveGrant(
    grant: PublicFileGrant,
    owner: RendererIdentity,
    kind: ExportKind,
  ): string {
    const record =
      typeof grant === "object" &&
      grant !== null &&
      /^[a-f0-9]{64}$/.test(grant.token)
        ? this.#grants.get(grant.token)
        : undefined;
    if (
      record === undefined ||
      record.expiresAt < this.#now() ||
      record.kind !== kind ||
      !sameRenderer(record.owner, owner)
    ) {
      throw new FileGrantError("FILE_GRANT_DENIED");
    }
    this.#grants.delete(grant.token);
    return record.path;
  }

  public mintRevealGrant(
    owner: RendererIdentity,
    trustedPath: string,
  ): PublicFileGrant {
    if (!validDialogPath(trustedPath)) {
      throw new FileGrantError("INVALID_DIALOG_PATH");
    }
    const token = randomBytes(32).toString("hex");
    this.#revealGrants.set(token, {
      owner: Object.freeze({ ...owner }),
      path: trustedPath,
      expiresAt: this.#now() + 10 * 60 * 1_000,
    });
    return Object.freeze({ token });
  }

  public consumeRevealGrant(
    grant: PublicFileGrant,
    owner: RendererIdentity,
  ): string {
    const record =
      typeof grant === "object" &&
      grant !== null &&
      /^[a-f0-9]{64}$/.test(grant.token)
        ? this.#revealGrants.get(grant.token)
        : undefined;
    if (
      record === undefined ||
      record.expiresAt < this.#now() ||
      !sameRenderer(record.owner, owner)
    ) {
      throw new FileGrantError("FILE_GRANT_DENIED");
    }
    this.#revealGrants.delete(grant.token);
    return record.path;
  }

  public revokeRenderer(owner: RendererIdentity): void {
    for (const [token, record] of this.#grants) {
      if (sameRenderer(record.owner, owner)) {
        this.#grants.delete(token);
      }
    }
    for (const [token, record] of this.#revealGrants) {
      if (sameRenderer(record.owner, owner)) {
        this.#revealGrants.delete(token);
      }
    }
  }
}

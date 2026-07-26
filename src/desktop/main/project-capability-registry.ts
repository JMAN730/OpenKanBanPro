import { randomBytes } from "node:crypto";
import { realpath, stat } from "node:fs/promises";

export interface RendererIdentity {
  readonly webContentsId: number;
  readonly frameRoutingId: number;
  readonly origin: string;
}

export interface PublicProjectCapability {
  readonly token: string;
}

interface DirectoryIdentity {
  readonly device: bigint;
  readonly inode: bigint;
  readonly birthtimeMs: number;
}

interface CapabilityRecord {
  readonly owner: RendererIdentity;
  readonly canonicalRoot: string;
  readonly directoryIdentity: DirectoryIdentity;
  readonly nativeCapability: unknown;
  readonly projectId: string | undefined;
}

export interface ResolvedProjectAuthority {
  readonly canonicalRoot: string;
  readonly nativeCapability: unknown;
  readonly projectId: string | undefined;
}

export class CapabilityError extends Error {
  public constructor(
    public readonly code:
      | "CAPABILITY_DENIED"
      | "CAPABILITY_INVALID"
      | "CAPABILITY_STALE",
  ) {
    super(code);
    this.name = "CapabilityError";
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

async function readDirectoryIdentity(root: string): Promise<DirectoryIdentity> {
  const metadata = await stat(root, { bigint: true });
  if (!metadata.isDirectory()) {
    throw new CapabilityError("CAPABILITY_STALE");
  }
  return {
    device: metadata.dev,
    inode: metadata.ino,
    birthtimeMs: Number(metadata.birthtimeMs),
  };
}

function sameDirectory(
  expected: DirectoryIdentity,
  actual: DirectoryIdentity,
): boolean {
  return (
    expected.device === actual.device &&
    expected.inode === actual.inode &&
    expected.birthtimeMs === actual.birthtimeMs
  );
}

function parseToken(capability: PublicProjectCapability): string {
  if (
    typeof capability !== "object" ||
    capability === null ||
    typeof capability.token !== "string" ||
    !/^[a-f0-9]{64}$/.test(capability.token)
  ) {
    throw new CapabilityError("CAPABILITY_INVALID");
  }
  return capability.token;
}

export class ProjectCapabilityRegistry {
  readonly #records = new Map<string, CapabilityRecord>();

  public async mint(
    owner: RendererIdentity,
    approvedRoot: string,
    nativeCapability: unknown,
    projectId?: string,
  ): Promise<PublicProjectCapability> {
    const canonicalRoot = await realpath(approvedRoot);
    const directoryIdentity = await readDirectoryIdentity(canonicalRoot);
    let token: string;
    do {
      token = randomBytes(32).toString("hex");
    } while (this.#records.has(token));

    this.#records.set(token, {
      owner: Object.freeze({ ...owner }),
      canonicalRoot,
      directoryIdentity,
      nativeCapability,
      projectId,
    });
    return Object.freeze({ token });
  }

  public async resolve(
    capability: PublicProjectCapability,
    renderer: RendererIdentity,
  ): Promise<ResolvedProjectAuthority> {
    const token = parseToken(capability);
    const record = this.#records.get(token);
    if (record === undefined || !sameRenderer(record.owner, renderer)) {
      throw new CapabilityError("CAPABILITY_DENIED");
    }

    try {
      const currentIdentity = await readDirectoryIdentity(record.canonicalRoot);
      if (!sameDirectory(record.directoryIdentity, currentIdentity)) {
        this.#records.delete(token);
        throw new CapabilityError("CAPABILITY_STALE");
      }
    } catch (error) {
      this.#records.delete(token);
      if (error instanceof CapabilityError) {
        throw error;
      }
      throw new CapabilityError("CAPABILITY_STALE");
    }

    return {
      canonicalRoot: record.canonicalRoot,
      nativeCapability: record.nativeCapability,
      projectId: record.projectId,
    };
  }

  public revoke(capability: PublicProjectCapability): void {
    this.#records.delete(parseToken(capability));
  }

  public revokeRenderer(renderer: RendererIdentity): void {
    for (const [token, record] of this.#records) {
      if (sameRenderer(record.owner, renderer)) {
        this.#records.delete(token);
      }
    }
  }
}

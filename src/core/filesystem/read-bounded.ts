import { open } from "node:fs/promises";

export class FileLimitError extends Error {
  public constructor(public readonly code: string) {
    super(code);
    this.name = "FileLimitError";
  }
}

export async function readUtf8Bounded(
  path: string,
  maximumBytes: number,
): Promise<string> {
  const handle = await open(path, "r");
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) {
      throw new FileLimitError("NOT_REGULAR_FILE");
    }
    if (metadata.size > maximumBytes) {
      throw new FileLimitError("FILE_SIZE_LIMIT");
    }
    return await handle.readFile({ encoding: "utf8" });
  } finally {
    await handle.close();
  }
}


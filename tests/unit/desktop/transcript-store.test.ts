import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { afterEach, describe, expect, it } from "vitest";

import { TranscriptStore } from "@desktop/main/transcript-store";

const roots: string[] = [];

async function sessionsRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "open-kanban-transcript-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

describe("TranscriptStore", () => {
  it("flushes, rotates, and gzip-compresses transcripts without deleting the source before compression succeeds", async () => {
    const root = await sessionsRoot();
    const store = new TranscriptStore({
      sessionsRoot: root,
      debounceMs: 5,
      rotationBytes: 10,
    });

    store.append("session-1", "12345678901");
    await store.flush("session-1");

    const directory = join(root, "session-1");
    expect(await readdir(directory)).toContain("transcript.log.1.gz");
    expect(
      gunzipSync(await readFile(join(directory, "transcript.log.1.gz"))).toString(
        "utf8",
      ),
    ).toBe("12345678901");
    expect(await readFile(join(directory, "transcript.log"), "utf8")).toBe("");

    store.append("session-1", "tail");
    await store.flush("session-1");
    await expect(store.read("session-1")).resolves.toMatchObject({
      totalBytes: 15,
      chunks: [
        { kind: "live", text: "tail" },
        { kind: "rotated", sequence: 1, text: "12345678901" },
      ],
    });

    await store.close();
  });

  it("rejects path-like Session identifiers", async () => {
    const store = new TranscriptStore({
      sessionsRoot: await sessionsRoot(),
    });

    expect(() => store.append("../escape", "data")).toThrowError(
      expect.objectContaining({ code: "INVALID_SESSION_ID" }),
    );
    await store.close();
  });
});

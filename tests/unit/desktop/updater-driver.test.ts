import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  GenericProviderUpdateDriver,
  UpdateDriverError,
} from "@desktop/main/updater-driver";

function textResponse(body: string, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    text: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
    headers: { get: () => null },
  };
}

function binaryResponse(bytes: Uint8Array, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    text: async () => Buffer.from(bytes).toString("utf8"),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    headers: { get: () => String(bytes.byteLength) },
  };
}

const providerUrl = "https://updates.openkanban.example/stable";
const downloadDirectory = join(tmpdir(), "open-kanban-test-updates");

describe("GenericProviderUpdateDriver", () => {
  it("reports a newer version from a trusted manifest and never links electron-updater", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      textResponse(
        ["version: 2.0.0", "path: open-kanban-2.0.0.exe", "sha512: YWJjZGVmZ2hpamtsbW5vcA=="].join(
          "\n",
        ),
      ),
    );
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: fetchImpl,
      openInstaller: vi.fn(),
    });

    await expect(
      driver.check({ providerUrl, allowDowngrade: false }),
    ).resolves.toEqual({ version: "2.0.0" });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://updates.openkanban.example/stable/latest.yml",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("refuses a manifest version that is not strictly newer (allowDowngrade: false)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      textResponse(
        ["version: 1.0.0", "path: open-kanban-1.0.0.exe", "sha512: YWJjZGVmZ2hpamtsbW5vcA=="].join(
          "\n",
        ),
      ),
    );
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: fetchImpl,
      openInstaller: vi.fn(),
    });

    await expect(
      driver.check({ providerUrl, allowDowngrade: false }),
    ).rejects.toMatchObject({ code: "NO_UPDATE_AVAILABLE" });
  });

  it("refuses an http (non-https) provider URL", async () => {
    const fetchImpl = vi.fn();
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: fetchImpl,
      openInstaller: vi.fn(),
    });

    await expect(
      driver.check({
        providerUrl: "http://updates.openkanban.example/stable",
        allowDowngrade: false,
      }),
    ).rejects.toBeInstanceOf(UpdateDriverError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a malformed or hostile YAML manifest instead of guessing", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(textResponse("version: [1, 2, 3"));
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: fetchImpl,
      openInstaller: vi.fn(),
    });

    await expect(
      driver.check({ providerUrl, allowDowngrade: false }),
    ).rejects.toMatchObject({ code: "UPDATE_MANIFEST_INVALID" });
  });

  it("downloads, verifies the sha512 checksum, and hands the artifact to the OS", async () => {
    const artifact = new Uint8Array([1, 2, 3, 4, 5]);
    const sha512 = createHash("sha512").update(artifact).digest("base64");
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse(
          [
            "version: 2.0.0",
            "path: open-kanban-2.0.0.exe",
            `sha512: ${sha512}`,
          ].join("\n"),
        ),
      )
      .mockResolvedValueOnce(binaryResponse(artifact));
    const writeFile = vi.fn().mockResolvedValue(undefined);
    const openInstaller = vi.fn().mockResolvedValue(undefined);
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: fetchImpl,
      writeFile,
      openInstaller,
    });

    await driver.check({ providerUrl, allowDowngrade: false });
    await driver.install();

    expect(writeFile).toHaveBeenCalledTimes(1);
    const [filePath, bytes] = writeFile.mock.calls[0] as [string, Uint8Array];
    expect(dirname(filePath)).toBe(downloadDirectory);
    expect(filePath.endsWith(".exe")).toBe(true);
    expect(Buffer.from(bytes)).toEqual(Buffer.from(artifact));
    expect(openInstaller).toHaveBeenCalledWith(filePath);
  });

  it("refuses to install when the downloaded bytes do not match the pinned checksum", async () => {
    const artifact = new Uint8Array([9, 9, 9]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse(
          [
            "version: 2.0.0",
            "path: open-kanban-2.0.0.exe",
            "sha512: dGFtcGVyZWQtY2hlY2tzdW0=",
          ].join("\n"),
        ),
      )
      .mockResolvedValueOnce(binaryResponse(artifact));
    const openInstaller = vi.fn();
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: fetchImpl,
      writeFile: vi.fn(),
      openInstaller,
    });

    await driver.check({ providerUrl, allowDowngrade: false });
    await expect(driver.install()).rejects.toMatchObject({
      code: "UPDATE_CHECKSUM_MISMATCH",
    });
    expect(openInstaller).not.toHaveBeenCalled();
  });

  it("refuses to install before any check has produced a pending release", async () => {
    const driver = new GenericProviderUpdateDriver({
      currentVersion: "1.0.0",
      downloadDirectory: downloadDirectory,
      fetch: vi.fn(),
      openInstaller: vi.fn(),
    });

    await expect(driver.install()).rejects.toMatchObject({
      code: "NO_PENDING_UPDATE",
    });
  });
});


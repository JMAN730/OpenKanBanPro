import { describe, expect, it } from "vitest";

import { FileGrantRegistry } from "@desktop/main/file-grant-registry";

const owner = {
  webContentsId: 2,
  frameRoutingId: 4,
  origin: "app://open-kanban",
};

describe("FileGrantRegistry", () => {
  it("turns a dialog-selected destination into a sender-bound, one-use token", () => {
    const registry = new FileGrantRegistry();
    const grant = registry.mintSaveGrant(
      owner,
      "C:\\Exports\\Project.zip",
      "project-markdown",
    );

    expect(grant).toEqual({
      token: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(JSON.stringify(grant)).not.toContain("Exports");
    expect(() =>
      registry.consumeSaveGrant(
        grant,
        { ...owner, webContentsId: 99 },
        "project-markdown",
      ),
    ).toThrowError(expect.objectContaining({ code: "FILE_GRANT_DENIED" }));

    expect(
      registry.consumeSaveGrant(grant, owner, "project-markdown"),
    ).toBe("C:\\Exports\\Project.zip");
    expect(() =>
      registry.consumeSaveGrant(grant, owner, "project-markdown"),
    ).toThrowError(expect.objectContaining({ code: "FILE_GRANT_DENIED" }));
  });

  it("binds reveal grants to one renderer and consumes them once", () => {
    const registry = new FileGrantRegistry();
    const grant = registry.mintRevealGrant(
      owner,
      "C:\\Exports\\Project.zip",
    );

    expect(() =>
      registry.consumeRevealGrant(grant, {
        ...owner,
        frameRoutingId: 999,
      }),
    ).toThrowError(expect.objectContaining({ code: "FILE_GRANT_DENIED" }));
    expect(registry.consumeRevealGrant(grant, owner)).toBe(
      "C:\\Exports\\Project.zip",
    );
    expect(() =>
      registry.consumeRevealGrant(grant, owner),
    ).toThrowError(expect.objectContaining({ code: "FILE_GRANT_DENIED" }));
  });
});

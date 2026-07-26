import { describe, expect, it } from "vitest";

import { parseCliArguments } from "../../../src/cli/parser";

describe("open-kanban CLI parser", () => {
  it("parses the locked assignment grammar without shell interpretation", () => {
    expect(
      parseCliArguments([
        "--project",
        ".",
        "--json",
        "ticket",
        "assign",
        "Roadmap",
        "--member",
        "Alex",
      ]),
    ).toEqual({
      kind: "command",
      project: ".",
      json: true,
      noColor: true,
      command: {
        domain: "ticket",
        action: "assign",
        ticketSelector: "Roadmap",
        memberSelector: "Alex",
        clear: false,
      },
    });
  });

  it("rejects mutually exclusive assignment modes and unknown flags", () => {
    expect(() =>
      parseCliArguments([
        "ticket",
        "assign",
        "tkt_1",
        "--member",
        "mem_1",
        "--clear",
      ]),
    ).toThrowError(expect.objectContaining({ code: "USAGE" }));
    expect(() =>
      parseCliArguments(["agents", "list", "--execute", "calc.exe"]),
    ).toThrowError(expect.objectContaining({ code: "USAGE" }));
  });

  it("rejects NUL-bearing argv before command dispatch", () => {
    expect(() =>
      parseCliArguments(["agents", "list\0--version"]),
    ).toThrowError(expect.objectContaining({ code: "USAGE" }));
  });
});

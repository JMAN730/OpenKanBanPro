// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { OpenKanbanApp } from "@renderer/app/OpenKanbanApp";
import { createDemoRendererClient } from "@renderer/demo/demo-client";

afterEach(cleanup);

describe("Project lifecycle states", () => {
  it("shows a safe actionable load failure without internal details", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({
      startOpen: false,
      openFailure: "permission-denied",
    });

    render(<OpenKanbanApp client={client} />);
    await user.click(await screen.findByRole("button", { name: "Open project" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Open Kanban could not read this project",
    );
    expect(screen.getByRole("button", { name: "Try another folder" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("C:\\");
    expect(document.body.textContent).not.toContain("Error:");
  });

  it("opens malformed legacy data in read-only recovery mode", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({
      startOpen: false,
      recoveryMode: true,
    });

    render(<OpenKanbanApp client={client} />);
    await user.click(await screen.findByRole("button", { name: "Open project" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Recovery mode");
    expect(screen.getByText(/source files have not been changed/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create ticket" })).toBeDisabled();
  });
});

// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { OpenKanbanApp } from "@renderer/app/OpenKanbanApp";
import { createDemoRendererClient } from "@renderer/demo/demo-client";

afterEach(cleanup);

describe("OpenKanbanApp workflows", () => {
  it("moves from the launcher into a fully navigable Project", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({ startOpen: false });

    render(<OpenKanbanApp client={client} />);

    expect(
      screen.getByRole("heading", { name: "Your projects" }),
    ).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Quick start" }));

    expect(
      await screen.findByRole("heading", { name: "Product launch" }),
    ).toBeTruthy();

    const primaryNavigation = screen.getByRole("navigation", {
      name: "Project views",
    });
    for (const view of [
      "Board",
      "List",
      "Calendar",
      "Notes",
      "Gantt",
      "Team",
      "Graph",
    ]) {
      expect(within(primaryNavigation).getByRole("button", { name: view })).toBeTruthy();
    }

    await user.click(within(primaryNavigation).getByRole("button", { name: "List" }));
    expect(screen.getByRole("heading", { name: "Ticket list" })).toBeTruthy();
  });

  it("creates, finds, and opens a Ticket through working shell actions", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({ startOpen: true });

    render(<OpenKanbanApp client={client} />);

    await user.click(
      await screen.findByRole("button", { name: "Create ticket" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Create ticket" });
    await user.type(within(dialog).getByLabelText("Title"), "Threat model review");
    await user.click(within(dialog).getByRole("button", { name: "Create ticket" }));

    expect(
      await screen.findByRole("button", { name: /Open Threat model review/ }),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Search" }));
    const palette = screen.getByRole("dialog", { name: "Search and navigate" });
    await user.type(within(palette).getByRole("searchbox"), "threat model");
    await user.click(
      await within(palette).findByRole("option", {
        name: /Threat model review/,
      }),
    );

    expect(
      screen.getByRole("dialog", { name: "Ticket details" }),
    ).toBeTruthy();
  });

  it("keeps zen mode Notes-only and preserves the visible safety indicators", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({
      startOpen: true,
      seedConflict: true,
    });

    render(<OpenKanbanApp client={client} />);

    await user.click(
      within(
        await screen.findByRole("navigation", { name: "Project views" }),
      ).getByRole("button", { name: "Notes" }),
    );
    await user.click(screen.getByRole("button", { name: /Open note Launch checklist/ }));
    await user.click(screen.getByRole("button", { name: "Enter zen" }));

    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.getByRole("button", { name: "Exit zen" })).toBeTruthy();
    expect(screen.getByText(/Conflict requires attention/)).toBeTruthy();
    expect(screen.getByRole("toolbar", { name: "Markdown formatting" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Exit zen" }));
    expect(screen.getByRole("banner")).toBeTruthy();
  });
});

// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { OpenKanbanApp } from "@renderer/app/OpenKanbanApp";
import { createDemoRendererClient } from "@renderer/demo/demo-client";

afterEach(cleanup);

describe("Settings and operational panels", () => {
  it("exposes all fourteen settings sections and persists local preferences", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({ startOpen: true });

    render(<OpenKanbanApp client={client} />);
    await user.click(await screen.findByRole("button", { name: "Settings" }));

    const settings = screen.getByRole("dialog", { name: "Settings" });
    for (const section of [
      "Display",
      "Views",
      "Fields",
      "Profiles",
      "Agents",
      "Machines",
      "Project sync",
      "Notifications",
      "Widgets",
      "Shortcuts",
      "Language",
      "Export",
      "Support",
      "Project",
    ]) {
      expect(within(settings).getByRole("tab", { name: section })).toBeTruthy();
    }

    await user.click(within(settings).getByRole("tab", { name: "Display" }));
    await user.click(within(settings).getByRole("radio", { name: "Light" }));
    expect(document.documentElement.dataset["theme"]).toBe("light");

    await user.click(within(settings).getByRole("tab", { name: "Language" }));
    await user.selectOptions(within(settings).getByLabelText("Language"), "en-GB");
    expect(document.documentElement.lang).toBe("en-GB");

    await user.click(within(settings).getByRole("tab", { name: "Widgets" }));
    expect(within(settings).getByText(/macOS packaged builds/)).toBeTruthy();
  });

  it("launches and controls a terminal session through the narrow client", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({ startOpen: true });

    render(<OpenKanbanApp client={client} />);
    await user.click(await screen.findByRole("button", { name: "Sessions" }));

    const panel = screen.getByRole("complementary", { name: "Sessions" });
    await user.selectOptions(within(panel).getByLabelText("Runtime"), "runtime_local");
    await user.click(within(panel).getByRole("button", { name: "Start session" }));

    expect(await within(panel).findByText("Session ready")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Suspend session" }));

    expect(client.inspect().sessionControls).toContain("suspend");
  });

  it("resolves a stored Conflict without hiding either side", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({
      startOpen: true,
      seedConflict: true,
    });

    render(<OpenKanbanApp client={client} />);
    await user.click(
      await screen.findByRole("button", { name: "Review 1 conflict" }),
    );

    const dialog = screen.getByRole("dialog", { name: "Resolve conflicts" });
    expect(within(dialog).getByRole("region", { name: "Local version" })).toBeTruthy();
    expect(within(dialog).getByRole("region", { name: "Remote version" })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Keep merged version" }));

    expect(await screen.findByText("Conflict resolved")).toBeTruthy();
    expect(client.inspect().performed.some((intent) => intent.type === "conflict.resolve")).toBe(true);
  });
});

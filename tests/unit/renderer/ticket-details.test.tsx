// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { OpenKanbanApp } from "@renderer/app/OpenKanbanApp";
import { createDemoRendererClient } from "@renderer/demo/demo-client";

afterEach(cleanup);

describe("Ticket details", () => {
  it("edits Markdown safely and supports the complete collaboration panel", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({ startOpen: true });

    render(<OpenKanbanApp client={client} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Launch checklist" }),
    );

    const dialog = screen.getByRole("dialog", { name: "Ticket details" });
    const description = within(dialog).getByLabelText("Description");
    await user.clear(description);
    await user.click(description);
    await user.paste(
      "# Safe preview\n<script>window.__unsafe = true</script>\n- [ ] Verify",
    );
    await user.click(within(dialog).getByRole("tab", { name: "Preview" }));

    expect(within(dialog).getByRole("heading", { name: "Safe preview" })).toBeTruthy();
    expect(dialog.querySelector("script")).toBeNull();

    await user.click(within(dialog).getByRole("tab", { name: "Write" }));
    await user.type(within(dialog).getByLabelText("New subtask"), "Publish checklist");
    await user.click(within(dialog).getByRole("button", { name: "Add subtask" }));
    expect(within(dialog).getByText("Publish checklist")).toBeTruthy();

    await user.type(within(dialog).getByLabelText("New comment"), "Reviewed locally.");
    await user.click(within(dialog).getByRole("button", { name: "Add comment" }));
    expect(within(dialog).getByText("Reviewed locally.")).toBeTruthy();

    await user.selectOptions(
      within(dialog).getByLabelText("Related ticket"),
      "tkt_security",
    );
    await user.click(within(dialog).getByRole("button", { name: "Add relationship" }));
    expect(within(dialog).getByText(/blocks · Security review/)).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "Attach file" }));
    expect(within(dialog).getByText("local-notes.txt")).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText("All changes saved")).toBeTruthy();
    expect(client.inspect().performed.some((intent) => intent.type === "ticket.update")).toBe(true);
  });

  it("provides keyboard alternatives for ordering and performs bulk updates", async () => {
    const user = userEvent.setup();
    const client = createDemoRendererClient({ startOpen: true });

    render(<OpenKanbanApp client={client} />);

    await user.click(
      await screen.findByRole("button", { name: "Selection mode" }),
    );
    await user.click(screen.getByRole("checkbox", { name: "Select Launch checklist" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Security review" }));
    await user.selectOptions(screen.getByLabelText("Bulk move to"), "col_done");
    await user.click(screen.getByRole("button", { name: "Apply bulk move" }));

    expect(screen.getByText("2 tickets moved")).toBeTruthy();
    expect(
      client
        .inspect()
        .performed.some(
          (intent) => intent.type === "ticket.bulkUpdate" && intent.ticketIds.length === 2,
        ),
    ).toBe(true);

    await user.click(screen.getByRole("button", { name: "Move Security review right" }));
    expect(
      client
        .inspect()
        .performed.some(
          (intent) => intent.type === "ticket.move" && intent.ticketId === "tkt_security",
        ),
    ).toBe(true);
  });
});

import { describe, expect, it } from "vitest";

import { ProjectSearchIndex } from "../../../src/core/search";
import {
  buildCommentRecord,
  buildSnapshot,
  buildTicket,
} from "./support/build-snapshot";

const alpha = buildTicket({
  id: "tkt_alpha",
  title: "Plan sprint board",
  body: "Draft the sprint board layout for the platform epic.",
  tags: ["infra"],
  status: "col_doing",
  assignee: "mem_alex",
});

const beta = buildTicket({
  id: "tkt_beta",
  title: "Blocked follow-up",
  body: "Waiting on the design review before continuing.",
  tags: ["docs"],
  status: "col_todo",
  assignee: "mem_bot",
});

describe("ProjectSearchIndex", () => {
  it("indexes tickets from a snapshot and ranks title matches first", () => {
    const index = new ProjectSearchIndex();
    index.indexSnapshot(buildSnapshot({ tickets: [alpha, beta] }));

    expect(index.size()).toBe(2);

    const hits = index.query("sprint");
    expect(hits.map((hit) => hit.ticketId)).toContain("tkt_alpha");
    const top = hits[0];
    expect(top).toBeDefined();
    expect(top?.ticketId).toBe("tkt_alpha");
    expect(top?.matchedFields).toContain("title");
    expect(top?.snippet.toLowerCase()).toContain("sprint");
  });

  it("matches tags, status, and assignee fields", () => {
    const index = new ProjectSearchIndex();
    index.indexSnapshot(buildSnapshot({ tickets: [alpha, beta] }));

    expect(index.query("infra").map((hit) => hit.ticketId)).toEqual([
      "tkt_alpha",
    ]);
    expect(index.query("mem_bot").map((hit) => hit.ticketId)).toEqual([
      "tkt_beta",
    ]);
    expect(
      index.query("doing").map((hit) => hit.ticketId),
    ).toEqual(["tkt_alpha"]);
  });

  it("includes ticket comment text when present", () => {
    const index = new ProjectSearchIndex();
    const withComment = buildCommentRecord({
      ticketId: "tkt_beta",
      records: [
        {
          id: "cmt_1",
          body: "Escalating to the reliability oncall rotation.",
          authorId: "mem_alex",
        },
      ],
    });
    index.indexSnapshot(
      buildSnapshot({ tickets: [alpha, beta], comments: [withComment] }),
    );

    const hits = index.query("oncall");
    expect(hits.map((hit) => hit.ticketId)).toEqual(["tkt_beta"]);
    expect(hits[0]?.matchedFields).toContain("comments");
  });

  it("skips unavailable or empty comment records", () => {
    const index = new ProjectSearchIndex();
    const unavailable = buildCommentRecord({
      ticketId: "tkt_alpha",
      available: false,
      records: [{ id: "cmt_x", body: "hidden text token" }],
    });
    index.indexSnapshot(
      buildSnapshot({ tickets: [alpha, beta], comments: [unavailable] }),
    );

    expect(index.query("hidden")).toEqual([]);
  });

  it("upserts and removes tickets incrementally", () => {
    const index = new ProjectSearchIndex();
    index.indexSnapshot(buildSnapshot({ tickets: [alpha] }));
    expect(index.query("blocked")).toEqual([]);

    index.upsertTicket(beta);
    expect(index.size()).toBe(2);
    expect(index.query("blocked").map((hit) => hit.ticketId)).toEqual([
      "tkt_beta",
    ]);

    const updatedBeta = buildTicket({
      ...beta,
      title: "Renamed follow-up",
      body: beta.body,
    });
    index.upsertTicket(updatedBeta);
    expect(index.size()).toBe(2);
    expect(index.query("blocked")).toEqual([]);
    expect(index.query("renamed").map((hit) => hit.ticketId)).toEqual([
      "tkt_beta",
    ]);

    index.removeTicket("tkt_beta");
    expect(index.size()).toBe(1);
    expect(index.query("renamed")).toEqual([]);
    expect(index.query("sprint").map((hit) => hit.ticketId)).toEqual([
      "tkt_alpha",
    ]);
  });

  it("removeTicket is a no-op for an unknown id", () => {
    const index = new ProjectSearchIndex();
    index.indexSnapshot(buildSnapshot({ tickets: [alpha] }));
    expect(() => index.removeTicket("tkt_missing")).not.toThrow();
    expect(index.size()).toBe(1);
  });

  it("bounds empty queries, whitespace, and the result limit", () => {
    const index = new ProjectSearchIndex();
    index.indexSnapshot(buildSnapshot({ tickets: [alpha, beta] }));

    expect(index.query("")).toEqual([]);
    expect(index.query("   ")).toEqual([]);
    expect(index.query("the", 1)).toHaveLength(1);
  });

  it("clear() empties the index", () => {
    const index = new ProjectSearchIndex();
    index.indexSnapshot(buildSnapshot({ tickets: [alpha, beta] }));
    index.clear();
    expect(index.size()).toBe(0);
    expect(index.query("sprint")).toEqual([]);
  });
});

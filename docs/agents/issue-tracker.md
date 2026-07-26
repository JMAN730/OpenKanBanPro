# Issue tracker

This repository uses the local Markdown tracker until a remote tracker is
configured.

## Wayfinding operations

- A map is `.scratch/<map-name>/map.md` and carries `Label: wayfinder:map`.
- Child tickets are adjacent Markdown files under `issues/`.
- `Status: open|resolved` represents issue state.
- `Labels: wayfinder:claimed` must be added before work and removed when the
  ticket resolves.
- `Blocked by: 01, 02` names ticket file prefixes. A ticket is unblocked only
  when every blocker is resolved.
- The frontier is every open, unblocked, unclaimed child, sorted by numeric
  filename.
- A resolution adds `## Answer`, links the independently authored asset, marks
  the ticket resolved, and appends one linked gist to the map's
  `Decisions so far`.
- Newly sharp questions become child tickets before blocking edges are wired.
  Unshaped uncertainty stays in `Fog`.

Human-facing text refers to maps and tickets by title. Numeric prefixes are
storage identifiers only.


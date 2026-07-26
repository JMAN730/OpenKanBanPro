# Implement the desktop product

Type: task
Status: resolved
Blocked by: 06, 07, 08, 09

## Question

Implement and verify the independently designed desktop shell, complete board workflows, editor, search, exports, localization, settings, terminal, agent coordination, accessibility, and responsive behavior.

## Decision

Desktop product ships with capability-scoped ApplicationService, FlexSearch, corpus-backed exporters (including flat/Jira CSV, PDF, team SVG/PNG), Electron boot/PTY/updater, production renderer entry (demo only behind explicit flag), CLI agent-files, and green unit/integration/E2E smoke coverage.

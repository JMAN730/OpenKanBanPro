# Create the open-source project foundation

Type: task
Status: resolved
Assignee: codex
Blocked by: 07, 12

## Question

Create the independently authored repository structure, license, contribution policy, security policy, architectural records, automated checks, and release guardrails selected by the architecture decision.

## Answer

The independently authored Apache-2.0 repository foundation now includes
contribution and DCO policy, vulnerability reporting, threat modeling,
dependency/provenance controls, pinned CI actions, release signing gates,
CycloneDX SBOM generation, and Electron Builder packaging with fail-closed
fuses. Dependencies are exactly pinned, license-reviewed, and currently pass
`npm audit` with zero known vulnerabilities.

The build uses official `node-pty` Node-API prebuilds instead of requiring
host-specific native compilation. Windows and macOS release credentials are
read only from protected environment variables, updates remain disabled
without an explicit signed release endpoint, and the clean-room checker blocks
quarantined paths and upstream branding from publishable inputs.

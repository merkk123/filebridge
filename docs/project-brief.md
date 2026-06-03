# Filebridge Project Brief

## Objective

Make Filebridge GitHub-ready as a narrow open-source tool: a temporary,
read-only, explicit-root, token-protected file bridge for remote AI coding
workflows.

Filebridge is unofficial and is not affiliated with OpenAI or Codex.

## Company Objective Served

Filebridge supports open-source developer trust around one real remote AI coding
workflow. It is not a company platform, hosted service, sync product, or official
OpenAI/Codex tool.

## User

Primary user: a developer running an AI coding agent on machine B while useful
context files live on machine A.

Initial use cases:

- Remote SSH development where the local laptop has private notes or specs.
- Cloud or VM coding sessions that need a local file for context.
- Agent workflows where committing a file to the repo would be unnecessary or
  unsafe.

## Sharp Problem

The user can either copy files manually, commit context into the repository, or
weaken the remote environment. All three are bad for fast AI coding workflows.

Filebridge provides an explicit middle path: share only a directory, only with a
token, only for the current task, and read-only by default.

## Non-Goals

- Writes to the exposed root or machine A.
- Sync, background watch, or automatic merge behavior.
- Hosted service or cloud file storage.
- Broad filesystem exposure.
- Automatic tunnel or networking service.
- Full remote filesystem or FUSE mount.
- MCP launch scope.
- Agent sandbox bypass.
- Secret management product.
- Official OpenAI or Codex endorsement, affiliation, or product status.

## First Validation

Within seven days, Filebridge must prove this loop:

1. Machine A starts a read-only Filebridge server.
2. Machine B connects through an explicit URL and token.
3. Machine B lists and reads an allowed file from A.
4. A remote AI coding agent uses that file to complete a real task.
5. The user can understand the security model from the README in under five
   minutes.

Demo frame for launch copy:

- Allowed read: `node ./bin/filebridge.mjs read docs/project-brief.md` returns
  a file under the explicit root.
- Rejected unsafe access: `node ./bin/filebridge.mjs read ../.ssh/id_rsa`
  returns `403 Forbidden` because the path is outside the explicit root.

## Acceptance Criteria

- `filebridge serve` exposes one root directory.
- `filebridge list`, `read`, and `pull` work against that server.
- Path traversal attempts are rejected.
- Symlink escapes are rejected by real-path checks.
- Files above `--max-bytes` are rejected.
- README includes a clear threat model and non-goals.
- The project can be published to GitHub without proprietary references.
- README first screen says temporary, read-only, explicit-root,
  token-protected, unofficial, and not affiliated with OpenAI or Codex.
- Public copy does not promise writes, sync, hosted service, broad filesystem
  exposure, automatic tunnels, MCP launch scope, or official endorsement.
- Package metadata does not use MCP keywords or imply official OpenAI/Codex
  product scope.

## Risk

The biggest risk is scope expansion. If Filebridge becomes a generic sync,
mount, identity, collaboration, or hosted service before the first dogfood loop,
it will lose the trust that makes the narrow bridge credible.

## Elon Directive

Keep it narrow. Prove the remote read bridge first. Earn every larger feature
with actual dogfood evidence.

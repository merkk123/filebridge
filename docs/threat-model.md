# Threat Model

Filebridge exists because remote AI coding workflows need useful context without
silent local-file exposure. The security target is a temporary, explicit,
read-only bridge for a known task.

## Assets

- Local files on machine A.
- Private project notes or specs.
- Secrets that may accidentally exist near shared files.
- The user's trust in the remote coding workflow.

## Trusted Parties

- The user starting the server.
- The user configuring the remote client.
- The transport selected by the user, such as SSH or a private network.

## Not Trusted By Default

- The public internet.
- Arbitrary processes on the remote machine.
- Agent-generated file paths.
- Symlinks inside the shared root.
- Future write requests.

## Protections In The MVP

- The server exposes one root directory.
- Paths are resolved with real paths before access.
- Reads outside the root are rejected.
- Symlink escapes are rejected because the resolved target must remain inside
  the root.
- Bearer token auth is required.
- The default mode is read-only.
- `--max-bytes` limits accidental large file reads.
- `--allow` can restrict exposure to selected paths or extensions.
- Every request is audit logged to stderr.

## Known Limitations

- Tokens are shown in the terminal and must be handled carefully.
- The MVP does not rotate tokens automatically.
- File contents are returned as UTF-8 text.
- Transport security is the user's responsibility.
- The MVP does not classify or detect secrets.
- Allow rules are simple and not a full glob engine.

## Rules For Future Write Support

Write support must not be added as direct overwrite. It must use:

- Proposed diff.
- Human approval.
- Size and path limits.
- Audit log.
- Reversible operation where possible.

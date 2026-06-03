# Filebridge

Filebridge is a temporary, read-only, explicit-root, token-protected file bridge
for remote AI coding workflows.

Filebridge is unofficial and is not affiliated with OpenAI or Codex.

It solves one narrow problem: a remote AI coding agent on machine B needs a
local-only file from machine A, and the user wants to share that file without
committing it, syncing it, or exposing a broad filesystem. Filebridge exposes one
explicit root directory for a short session, requires a bearer token, and only
serves allowed reads.

## Why

Remote coding workflows usually protect users by keeping local files out of the
remote machine unless the user deliberately shares them. That boundary is good,
but it creates friction when an agent needs a design note, local config example,
private spec, screenshot path, or other file that is not in the remote checkout.

Filebridge gives the user a small bridge:

- Run a local server on machine A for one allowed directory.
- Connect from machine B with a short-lived token.
- List, read, or manually copy one explicitly allowed file.
- Keep writes, sync, mounts, hosted services, and tunnel automation out of the
  product.

## Quickstart

From a Filebridge checkout on both machines:

Machine A:

```bash
cd /path/to/filebridge
node ./bin/filebridge.mjs serve . --allow "README.md,docs/**" --max-bytes 1048576
```

Machine B:

```bash
cd /path/to/filebridge
export FILEBRIDGE_URL=http://127.0.0.1:37831
export FILEBRIDGE_TOKEN=copy-the-token-from-machine-a

node ./bin/filebridge.mjs list docs
node ./bin/filebridge.mjs read docs/project-brief.md
node ./bin/filebridge.mjs pull docs/project-brief.md ./project-brief.md
```

`pull` is a manual one-file copy from an allowed read. It is not sync, and it
does not write back to machine A.

Use SSH reverse tunnels or another trusted transport you already control to
connect the two machines. Filebridge does not create tunnels, manage identity, or
provide a hosted service.

## Demo Frame

Allowed read:

```bash
node ./bin/filebridge.mjs read docs/project-brief.md
# 200 OK: returns the allowed file from the explicit root
```

Rejected unsafe access:

```bash
node ./bin/filebridge.mjs read ../.ssh/id_rsa
# 403 Forbidden: outside the explicit root
```

## Commands

```bash
node ./bin/filebridge.mjs serve <root> [--host 127.0.0.1] [--port 37831] [--token <token>] [--allow <rules>] [--max-bytes <bytes>]
node ./bin/filebridge.mjs list [path] --url <server> --token <token>
node ./bin/filebridge.mjs read <path> --url <server> --token <token>
node ./bin/filebridge.mjs pull <path> [local-path] --url <server> --token <token>
```

`--url` and `--token` may also be provided by `FILEBRIDGE_URL` and
`FILEBRIDGE_TOKEN`.

After installing or linking the package locally, the same commands can use
`filebridge` instead of `node ./bin/filebridge.mjs`.

## Security Model

Filebridge is designed around a conservative default:

- Read-only access to files under the served root.
- One explicit root directory per server process.
- Bearer-token authentication.
- Simple allow rules before a file is exposed.
- Path traversal protection using resolved real paths.
- Symlink escape protection.
- File-size limit before read.
- Audit logging for every request.
- User-managed transport.

See [docs/threat-model.md](docs/threat-model.md) before using this outside a
local dogfood loop.

## What This Is Not

- No writes to the exposed root or machine A.
- No sync, background watch, or automatic merge behavior.
- No hosted service or cloud file storage.
- No broad filesystem exposure.
- No automatic tunnel or networking service.
- No full remote filesystem or FUSE mount.
- No agent sandbox bypass.
- No MCP launch scope.
- No official endorsement, affiliation, or product status from OpenAI or Codex.

## License

MIT

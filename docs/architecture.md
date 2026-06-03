# Architecture

## Components

```text
Machine A                                  Machine B
---------                                  ---------
Local files                                Remote agent workspace
     |                                            |
     v                                            v
filebridge serve  <--- trusted transport ---> filebridge CLI
     |                                            |
     v                                            v
Allowed root                              list / read / pull
```

## Server

The server is a small read-only HTTP service. It accepts authenticated requests
for files under one root directory.

Endpoints:

- `GET /health`
- `GET /v1/list?path=<path>`
- `GET /v1/read?path=<path>`

Server controls:

- `--host`
- `--port`
- `--token`
- `--allow`
- `--max-bytes`

## Client

The client is a CLI that can be run on the remote machine.

Commands:

- `list`
- `read`
- `pull`

The client receives connection details through flags or environment variables.

## Transport

Filebridge intentionally does not own transport in the MVP. Recommended
transports:

- SSH reverse tunnel.
- Tailscale.
- Cloudflare Tunnel.
- Any user-managed private network.

The first release should document transport recipes but avoid becoming a
networking product.

## Future MCP Adapter

The MCP adapter should expose the same operations as tools:

- `filebridge_list`
- `filebridge_read`
- `filebridge_pull`

The adapter should not expand the permission model. It should call the same
client layer and inherit the same URL/token requirements.

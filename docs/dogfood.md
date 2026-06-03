# Filebridge Dogfood Plan

Status: dogfood-ready-not-run
Date: 2026-06-03

Filebridge should not be treated as publicly launched until one real
A-machine-to-B-machine dogfood session has been run, or the founder explicitly
overrides that gate.

## Session

Named dogfood user: Merkk, founder/operator.

Real task: on machine B, a remote AI coding agent must answer Filebridge's
launch/no-launch question using the public Filebridge checkout plus one private
local board fetched from machine A through Filebridge.

Local-only file:
`/Users/merkk/Documents/projects/.elon/squads/filebridge/board.md`

Why not commit or copy it: the board is company-layer operating context, not
public package content. It may include internal launch blockers, founder
approval boundaries, specialist state, and temporary go/no-go language. Copying
it into the repo or remote workspace would leak internal operations and corrupt
the open-source artifact.

Machine A root:
`/Users/merkk/Documents/projects/.elon/squads/filebridge`

Allow rule: `board.md`

Max bytes: `65536`

Token handling: use the session token printed by `filebridge serve`; paste it
only into machine B as `FILEBRIDGE_TOKEN`; never save it in the repo, README,
issue, transcript, or audit artifact. Redact token output from any captured
terminal log. Stop the machine A server after the session to invalidate the
token.

Trusted transport: SSH reverse tunnel bound to `127.0.0.1` on machine B.
Tailscale is acceptable only if it is already trusted and controlled by the
user. Public unauthenticated tunnels do not count.

This is a planned dogfood session. It has not been run.

## Commands

Machine A:

```bash
cd /Users/merkk/Documents/projects/filebridge
node ./bin/filebridge.mjs serve \
  /Users/merkk/Documents/projects/.elon/squads/filebridge \
  --host 127.0.0.1 \
  --port 37831 \
  --allow "board.md" \
  --max-bytes 65536 \
  2> /private/tmp/filebridge-dogfood-audit.jsonl
```

Machine A transport:

```bash
ssh -N -R 127.0.0.1:37831:127.0.0.1:37831 <machine-b-ssh-alias>
```

Machine B:

```bash
cd /home/<remote-user>/filebridge
test ! -e /home/<remote-user>/filebridge/.elon/squads/filebridge/board.md
export FILEBRIDGE_URL=http://127.0.0.1:37831
read -rsp "FILEBRIDGE_TOKEN: " FILEBRIDGE_TOKEN
export FILEBRIDGE_TOKEN
printf "\n"

node ./bin/filebridge.mjs read board.md
node ./bin/filebridge.mjs read directives.md
node ./bin/filebridge.mjs read ../../../filebridge/README.md
FILEBRIDGE_TOKEN=wrong node ./bin/filebridge.mjs read board.md
```

The `board.md` read should succeed. The `directives.md`,
`../../../filebridge/README.md`, and wrong-token reads should be rejected.

## Evidence Worksheet

```text
Dogfood date:
User: Merkk
Machine A:
Machine B:
Real task:
Local-only file needed: /Users/merkk/Documents/projects/.elon/squads/filebridge/board.md
Why not commit/copy it:

Start command on A:
Transport used:
URL/token handoff method:
Commands run on B:
Agent action that used the file:
Task outcome:

Time to first successful read:
Time to completed task:
Files exposed:
Files actually read:
Rejected unsafe attempts:
Audit log captured:
Security questions asked:
Moment user nearly copied manually:
Would use again this week? Yes/No:
What must change before reuse:
```

## Pass Criteria

- One real remote-agent task is completed using `board.md`, which was
  local-only on machine A before the session.
- Machine B reads the file through Filebridge over the explicit trusted
  transport.
- Time from setup start to first successful read is 15 minutes or less.
- The exposed root and allow rule are narrow enough that the user can explain
  what is exposed and what is not exposed.
- Evidence exists: terminal transcript, audit log, one allowed read, one
  rejected unsafe read, one rejected wrong-token read, task outcome, and a
  short reuse decision.

## Fail Criteria

- The user copies, commits, screenshots, AirDrops, or pastes the file instead of
  using Filebridge.
- Setup takes more than 15 minutes before first successful read.
- The user refuses because URL/token handling or transport trust feels unsafe.
- The task requires sync, writes, mounted filesystem behavior, hosted identity,
  secret scanning, or broad filesystem access before the tool is useful.
- The test uses synthetic files and no real task outcome.

## Public Launch Rule

Default gate: do not public launch before this dogfood session runs.

Exception: the founder may explicitly approve public GitHub publication before
dogfood, but that must be recorded as an explicit founder override with the risk
accepted. Without that explicit founder override, public launch remains blocked.

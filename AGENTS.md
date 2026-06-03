# Filebridge Agent Notes

Filebridge is a security-sensitive open-source tool. Keep changes small,
auditable, and biased toward explicit user consent.

## Local Rules

- Default behavior must remain read-only.
- Never add broad filesystem access without allowlist and path-escape tests.
- Do not add background sync, FUSE mounting, or automatic writes in the MVP.
- Prefer zero-dependency Node.js code until the first dogfood loop is proven.
- Any write feature must use a patch/diff approval model.

## Verification

Run:

```bash
npm test
node bin/filebridge.mjs --help
```

When modifying file access rules, add or update tests for path traversal,
symlink escape, allow rules, and max file size.

# Testing

Run from the repository root after `npm ci`:

```bash
dev/check.sh          # Hook and sync tests, ESLint, Vitest and production build
dev/check.sh --hooks  # Hook and sync tests only
npm test              # Headless plugin tests
npm run test:watch    # Run Vitest in watch mode
npm run build         # Write the importable plugin to dist/
```

The full command checks for ECC and Honey updates. The active revisions are
recorded in `.local/workflow-sync/current/revisions.json`, with successful
refreshes cached for 24 hours. Run `python3 dev/ecc-sync.py --force` to refresh
immediately. For an offline run, use `WORKFLOW_SYNC_OFFLINE=1 dev/check.sh`.
See [AGENTS.md](../AGENTS.md#honey-and-ecc) for the bundled workflow links.
Hook and sync tests use disposable Git repositories and local fixture remotes.
The project commands are tracked in [dev/project.conf](../dev/project.conf).

## Plugin checks

Vitest covers page scanning, frame placement, export messages, compression
decisions and utility functions. Tests use
[a mock Figma runtime](../tests/support/mock-figma.ts) and
[a fake canvas](../tests/support/fake-canvas.ts). They do not verify native
image encoding, rendered UI or the Figma host.

For changes to those areas, import `dist/manifest.json` into the Figma
desktop app. Place selected frames in a test page, export the affected
formats and inspect the ZIP contents and file sizes. Check the relevant UI
states directly in Figma.

## CI

The [CI workflow](../.github/workflows/ci.yml) validates branch name, title
and source commits for pull requests. It runs `dev/check.sh` with Node.js
24 for pull requests and pushes to the default branch. The release
workflow handles version tags.

# Token Goblin docs

## Using Token Goblin

- [Terminal TUI](./tui.md) — Interactive terminal app (OpenTUI + Bun), 6 views, 20-week activity heatmap, keyboard controls, and quick exports.
- [Web dashboard and importers](./dashboard.md) — Static browser app, 10 supported import formats (JSON, CSV, JSONL), IndexedDB persistence, local file linking, shortcuts, and mobile gestures.
- [Supported providers](./providers.md) — All 12 coding agents, local log paths, environment variables, and billing modes.
- [CLI, export, and pricing](./cli-and-pricing.md) — Bun and Python CLI subcommands (`tui`, `summary`, `export`, `serve`), incremental parse cache, standalone HTML reports, and offline pricing overrides.

## Working on Token Goblin

- [Architecture and development](./architecture.md) — Monorepo workspaces (`@token-goblin/core`, `@token-goblin/cli`, Vite web app, Python collector), Schema v2 payload, HMR setup, and test suites.
- [Contributing guide](../CONTRIBUTING.md) — Commit conventions, privacy checklist, and how to add a new tool adapter.

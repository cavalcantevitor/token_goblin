# Architecture and development

Token Goblin is a workspace monorepo built around one shared pure TypeScript core (`@token-goblin/core`), a zero-dependency Python 3.10+ collector, a Bun + OpenTUI terminal app (`@token-goblin/cli`), and a static Vite 6 web dashboard (`src/`).

## Data flow

```text
Local agent logs (12 providers: ~/.claude, ~/.codex, ~/.hermes/state.db, ...)
        │
        ▼  collector/adapters/* + collector/cache.py  (Python 3.10+ stdlib only)
collector/aggregator.py + collector/pricing.py + collector/exporters.py
        │
        ▼  Schema v2 JSON (usage.v2.json) / CSV / Standalone HTML
  ┌─────┼───────────────────────────────┐
  ▼     ▼                               ▼
Terminal TUI & CLI              Static Web App (GitHub Pages / dist)
packages/cli (Bun + OpenTUI)    • 10 client-side import formats (JSON/CSV/JSONL)
• 6-tab TUI + heatmap           • IndexedDB persistence + File System Access link
• summary & export commands     • Optional local server (GET /api/usage, POST /api/refresh)
  └─────┬───────────────────────────────┘
        ▼
  packages/core (@token-goblin/core)
  Pure TS metrics, analytics, Hermes engine, pricing, i18n, importers & exporters
```

## Project layout

```text
token_goblin/
├── packages/
│   ├── core/                     # @token-goblin/core — shared pure TypeScript engine
│   │   └── src/
│   │       ├── types/payload.ts  # Schema v2 & import interfaces
│   │       ├── analytics.ts      # Daily/hourly series, 20-week heatmap, pulse, tools, sessions
│   │       ├── metrics.ts        # Cost/token aggregation, repricing, filtering
│   │       ├── hermes-metrics.ts # Hermes autonomous-agent analytics
│   │       ├── pricing.ts        # Client-side pricing helpers
│   │       ├── format.ts         # Locale-aware currency, number, date, and 24h formatting
│   │       ├── i18n/             # Runtime EN & PT-BR locale dictionaries
│   │       ├── importers/        # 10 format parsers (Token Goblin, ccusage, Tokscale, CSVs, JSONL)
│   │       └── exporters/        # JSON & CSV serializers
│   └── cli/                      # @token-goblin/cli — Bun + OpenTUI terminal app & CLI
│       └── src/
│           ├── index.ts          # CLI entrypoint (tui, summary, export)
│           ├── commands/         # summary.ts, export.ts
│           ├── data/source.ts    # Cache loader + Python collector bridge
│           └── tui/              # app.ts, state.ts, chrome.ts, theme.ts, views/ (6 tabs)
├── collector/                    # Zero-dependency Python 3.10+ collector, exporters & server
│   ├── adapters/                 # 12 provider parsers + _common.py + enums.json
│   ├── cache.py                  # Incremental mtime+size JSONL parse cache
│   ├── pricing.py                # 3-layer offline pricing loader & long-context calculator
│   ├── pricing_fallback.json     # Bundled offline model pricing catalog
│   ├── aggregator.py             # Schema v2 payload builder (records, sessions, hourly, hermes)
│   ├── exporters.py              # Period slicer, anonymizer, JSON/CSV/HTML exporters
│   ├── server.py                 # Optional local server (GET /api/usage, POST /api/refresh)
│   └── cli.py                    # Python CLI entrypoint (export, summary, serve)
├── src/                          # Static TypeScript web dashboard (Vite 6)
│   ├── core/                     # Web adapters (file-link.ts, web-storage.ts, html-format.ts)
│   ├── state/                    # Reactive store, URL hash routing, Dark/Light theme
│   ├── ui/                       # Filters, modals, tooltips, gestures, motion, SVG icons
│   └── views/                    # overview.ts, compare.ts, sessions.ts, hermes.ts
├── styles/                       # Yggdrasil design tokens, layout, charts, modals, motion
├── public/data/demo.v2.json      # 100% synthetic dataset for demo mode & tests
├── docs/                         # User & contributor documentation + screenshots
└── tests/unit/                   # Vitest (web + core) & unittest (Python) suites
```

## Schema v2 payload

`usage.v2.json` follows a single versioned structure typed in [`packages/core/src/types/payload.ts`](../packages/core/src/types/payload.ts):

- `schemaVersion`: Always `2`.
- `generatedAt`: UTC timestamp of the last collection run.
- `sourcesStatus`: Per-tool summary (`tool`, `billing`, `lastActivityAt`, `sessions`, `calls`, `warnings`).
- `records`: Daily/monthly aggregated rows keyed by `(date, month, model, level, tool, billing)` with 5-way `tokens`, `pricing`, `ctxBuckets`, `longCalls`, and `longExtraCost`.
- `sessions`: Merged union of top-cost (up to 80) and most-recent (up to 80) sessions across all tools, including optional `project` and `hour`.
- `hourly`: Optional per-day/per-hour (`0–23`) buckets (`HourlyBucket[]`) powering the TUI hourly breakdown.
- `hermes`: Granular autonomous-agent audit (`totals`, `tasks`, `systemPrompt`, `sources`, `sessions`, `tools`, `hourly`).
- `pricing`: Resolved per-model rate table used for client-side repricing and comparison simulations.

## Local development

### Web dashboard (HMR)

```bash
# Terminal 1 — optional local API server on http://127.0.0.1:4173
python3 -m collector.cli serve --no-open

# Terminal 2 — Vite HMR frontend on http://localhost:5173 (proxies /api -> :4173)
npm run dev
```

### Terminal TUI & CLI

```bash
# Launch interactive TUI against local logs
npm run tui

# Launch TUI with synthetic demo data
bun run packages/cli/src/index.ts tui --demo

# Run terminal summary
bun run packages/cli/src/index.ts summary --30d
```

## Builds & validation

Run the full validation suite before opening a PR:

```bash
# Typecheck all 3 TypeScript workspaces (core, web, cli)
npm run typecheck

# Unit tests: Vitest (core + web), Bun (TUI), and Python unittest (collector)
npm test
npm run test:tui
python3 -m unittest discover -s tests/unit -p "test_*.py"

# Production web bundle (dist/) and standalone single-file template (dist-single/)
npm run build
npm run build:single
```

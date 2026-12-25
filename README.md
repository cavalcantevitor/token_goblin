# Token Goblin

> **100% local AI token & cost analytics dashboard.**  
> Audit where your LLM budget actually goes — across **Input**, **Cache Hit**, **Cache Write**, **Reasoning**, and **Answer** tokens — without ever sending your logs to a server.

[![CI](https://img.shields.io/github/actions/workflow/status/cavalcantevitor/token_goblin/ci.yml?branch=main&label=CI)](https://github.com/cavalcantevitor/token_goblin/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-FE5196.svg)](https://cavalcantevitor.github.io/token_goblin/)
[![Conventional Commits](https://img.shields.io/badge/Conventional%20Commits-1.0.0-FE5196.svg)](https://www.conventionalcommits.org/en/v1.0.0/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

![Token Goblin Overview — Dark Mode](./docs/screenshots/overview-dark.png)

<details>
<summary>Light Mode & Hermes Audit Preview</summary>

![Token Goblin Overview — Light Mode](./docs/screenshots/overview-light.png)
![Token Goblin Hermes Audit — 24h Axis](./docs/screenshots/hermes-dark.png)

</details>

---

## Why Token Goblin?

Modern AI coding agents and autonomous assistants spend **75–85% of their bill reading context**, not generating answers. Flat monthly totals hide what actually drives cost: prompt caching efficiency, reasoning-level escalation (`medium` vs `high` vs `xhigh`), long-context surcharges (`> 200k` tokens), and autonomous tool-calling loops.

Token Goblin reads the local logs your tools already store on disk and builds an interactive dashboard on `localhost` (or exports a portable single-file HTML report) with **zero telemetry, zero accounts, and zero Python runtime dependencies**.

### Key Features

- **5-Way Cost & Token Breakdown:** Compare `Input`, `Cache hit`, `Cache write`, `Reasoning`, and `Answer` across models and reasoning levels.
- **Month-over-Month Evolution & Automatic Deltas:** Isolate any month to see automatic `MoM` deltas across spend, tokens, effective `$/1M`, output share, and cache hit rate.
- **Price × Volume Scatter & 1×1 Comparator:** Spot high-volume + high-price variants, measure the real cost jump between reasoning tiers, and simulate model routing mixes (e.g., *20% frontier + 80% flash*).
- **Context Window & Subscription ROI:** Track calls crossing `200k` context thresholds, cache efficiency per variant, and subscription equivalent value vs. direct API spend.
- **Hermes Agent Audit:** Deep audit for autonomous agents (`~/.hermes/state.db`) — loop amplification (`API calls ÷ user turns`), chat vs. background/cron spend, 24-hour chronological usage axis with interactive scrubbing, tool payload inflation, and turn-by-turn context snowball X-Ray.
- **Multi-Language UI (`EN / PT`):** Instant runtime switching between English and Brazilian Portuguese (including currency, number, and month formatting) via the topbar toggle, `L` shortcut, or `?lang=en` / `?lang=pt`.
- **Desktop Shortcuts & Mobile Gestures:** Press `?` for the keyboard guide (`1–4` tabs, `[`/`]` step months, `/` model search, `G` variants/models, `0` reset with Undo, `←`/`→` modal navigation, `T` theme, `L` language). On mobile, swipe between tabs and modal items, drag bottom sheets to dismiss, and scrub charts by touch.
- **Browser-Local JSON Import:** In static / GitHub Pages demo mode, click **Load JSON** or drag-and-drop any `usage.v2.json` directly onto the window (processed 100% client-side).

---

## Supported Tools

| Tool | Local Source | Billing Mode | Notes |
| --- | --- | --- | --- |
| **Claude Code** | `~/.claude/projects/**/*.jsonl` | Subscription equiv. | Deduplicates streaming chunks; tracks `cacheWrite` |
| **Codex** | `~/.codex/sessions/**/*.jsonl` | Subscription equiv. | Extracts reasoning effort (`low`/`medium`/`high`/`xhigh`) |
| **Antigravity** | Local conversation metadata | Subscription equiv. | Maps model enums via `collector/adapters/enums.json` |
| **Hermes** | `~/.hermes/state.db` | Direct API | Full loop amplification, background tasks, 24h axis & tool payloads |
| **OpenCode** | Local OpenCode DB / logs | Free / API | Gracefully skipped if not installed |

Missing tools are silently ignored, and the **Hermes** tab hides automatically if no Hermes database is present.

---

## Quick Start

### 1. Run locally from source

Requires **Node.js 20+** (to build the frontend once) and **Python 3.10+** (standard library only).

```bash
git clone https://github.com/cavalcantevitor/token_goblin.git
cd token_goblin

npm install
npm run build

# Collect local logs, start localhost server (http://127.0.0.1:4173), and open browser
python3 -m collector.cli
```

### 2. Install as a local CLI (`token-goblin`)

```bash
pip install -e .
token-goblin
```

### Common CLI Flags

```bash
# Start local server without auto-opening a browser tab
token-goblin --no-open

# Collect usage.v2.json only (no HTTP server)
token-goblin --json-only --out ./usage.v2.json

# Mask session titles and project folder names before sharing
token-goblin --anonymize --export ./report.html

# Override or add model prices with a custom JSON file
token-goblin --pricing ./my-pricing.json
```

> **Offline Pricing:** Token Goblin ships with a bundled `collector/pricing_fallback.json` catalog so cost estimates work out of the box even offline. If a local `models.dev` cache exists (`~/.hermes/models_dev_cache.json` or `ccusage` cache), it overlays automatically, and `--pricing` takes highest priority.

---

## Development & Tests

```bash
# Typecheck + unit tests (TypeScript & Python)
npm run typecheck
npm test
python3 -m unittest discover -s tests/unit -p "test_*.py"

# Dev server with HMR (proxies /api to localhost:4173)
npm run dev

# Production bundle (dist/) and standalone single-file bundle (dist-single/)
npm run build
npm run build:single
```

---

## Architecture

```text
token-goblin/
├── collector/                  # Zero-dependency Python 3.10+ local collector & HTTP server
│   ├── adapters/               # Per-tool parsers (claude_code, codex, antigravity, hermes, opencode)
│   ├── pricing_fallback.json   # Bundled offline model pricing catalog
│   ├── aggregator.py           # Schema v2 payload builder
│   ├── server.py               # Local server (/api/usage, POST /api/refresh)
│   └── cli.py                  # `token-goblin` CLI entrypoint
├── src/                        # Modular TypeScript frontend (Vite)
│   ├── core/                   # Pure metrics, repricing, formatting, CSV export
│   ├── i18n/                   # Typed multi-language runtime & locale dictionaries (EN, PT-BR)
│   ├── state/                  # Store, URL hash routing, Dark/Light theme
│   ├── ui/                     # Filters, active chips, modals, gestures, motion
│   └── views/                  # Overview, Compare, Sessions & Data, Hermes
├── styles/                     # Design system tokens, layout, charts, modals, motion
├── public/data/demo.v2.json    # 100% synthetic demo dataset for GitHub Pages
└── tests/unit/                 # Vitest (TS) + unittest (Python) suites
```

---

## Contributing

Contributions — especially new tool adapters (Cursor, Windsurf, Aider, Cline, Gemini CLI) and pricing updates — are welcome!  
Please see [CONTRIBUTING.md](./CONTRIBUTING.md). All commits follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

## License

[MIT](./LICENSE)

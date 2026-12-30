<h1 align="center">Token Goblin</h1>

<p align="center">100% local token and cost analytics for AI coding agents — in your terminal or browser.</p>

<p align="center">
  <a href="https://cavalcantevitor.github.io/token_goblin/"><strong>Live Demo</strong></a> ·
  <a href="#install">Install</a> ·
  <a href="./docs/tui.md">TUI</a> ·
  <a href="./docs/providers.md">Providers</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://github.com/cavalcantevitor/token_goblin/releases">Releases</a>
</p>

<p align="center">
  <a href="https://cavalcantevitor.github.io/token_goblin/">
    <img src="./docs/screenshots/overview-dark.png" width="100%" alt="Token Goblin overview dashboard showing 5-way token and cost breakdown across models in dark mode" />
  </a>
</p>

Token Goblin reads the local logs your coding agents already write to disk and gives you one fast, private analytics suite across an **interactive terminal TUI** and a **static web dashboard**. Audit where your LLM budget actually goes — across **Input**, **Cache hit**, **Cache write**, **Reasoning**, and **Answer** tokens — without ever uploading your data.

It collects locally from Claude Code, Codex, Antigravity, Hermes, OpenCode, Pi, GitHub Copilot, Kiro, Grok Build, Muse Code, fx, and any [ACP](./docs/providers.md) agent — and imports 10 JSON, CSV, and JSONL formats (`ccusage`, `Tokscale`, Anthropic, OpenAI, OpenRouter, Cursor, Claude Code, and Codex) directly in the browser or CLI.

## What you get

- **100% local and private.** Zero telemetry, zero accounts, zero cloud uploads, and a zero-dependency Python 3.10+ collector with incremental parse caching.
- **Terminal TUI and CLI.** Run `npm run tui` for a 6-tab OpenTUI dashboard (`Overview` with a 20-week activity heatmap, `Models`, `Daily` with 24h hourly breakdown, `Tools`, `Sessions`, and `Hermes`), or run `summary` and `export` commands right from your shell.
- **Static web app — no server required.** Open the web dashboard directly on GitHub Pages, drop any supported JSON, CSV, or JSONL file, keep it persisted locally in `IndexedDB`, or link a local file via the File System Access API for one-key (`R`) live refresh.
- **5-way cost and token breakdown.** Modern coding agents spend 75–85% of their bill reading context. Separate `Input`, `Cache hit`, `Cache write`, `Reasoning`, and `Answer` across models, reasoning tiers, and `> 200k` long-context surcharges.
- **Compare and simulate.** Plot models on a Price × Volume log scatter, measure the real cost jump across reasoning tiers (`low` to `xhigh`), compare subscription ROI against direct API spend, and reprice workloads across any two variants.
- **Deep Hermes agent audit.** Reconcile chat vs. background/cron spend from `~/.hermes/state.db`, spot loop amplification (`API calls ÷ user turns`), scrub a 24-hour usage axis, and inspect tool payload inflation.
- **Offline pricing and portable reports.** Ships with a bundled offline pricing catalog, overlays local `models.dev` caches or `--pricing` overrides, warns on unpriced models or malformed logs in Source Health, and exports anonymized JSON, CSV, or standalone single-file HTML reports.
- **Fast, bilingual, and open.** Automatic system theme detection (`prefers-color-scheme`) with instant Dark/Light switching (`color-scheme: only light` opt-out against mobile force-dark), runtime `EN` / `PT-BR` parity, desktop keyboard shortcuts (`?`), adaptive tablet/phone layouts, and MIT licensed.

## Install

### Try in the browser (no install)

Open the [Live Demo](https://cavalcantevitor.github.io/token_goblin/) running on a 100% synthetic dataset. Click **Import data** or drag and drop any supported file (`usage.v2.json`, `ccusage`, `Tokscale`, Anthropic/OpenAI/OpenRouter/Cursor CSV, or Claude Code/Codex JSONL) — everything stays 100% local in your browser.

### Terminal TUI & CLI

Requires **Bun** (for the OpenTUI terminal app) and **Python 3.10+** (standard library only, for local log collection).

```bash
git clone https://github.com/cavalcantevitor/token_goblin.git
cd token_goblin
bun install --frozen-lockfile

# Launch the interactive terminal TUI
npm run tui

# Or print a quick terminal summary / export data
bun run packages/cli/src/index.ts summary --30d
bun run packages/cli/src/index.ts export --format json --out ./usage.v2.json
```

### Python collector & optional local web server

Requires **Python 3.10+** (standard library only; add **Bun** once if building the web bundle locally).

```bash
# Export local logs without starting a server (json, csv, sessions-csv, or html)
python3 -m collector.cli export --format json --out ./usage.v2.json
python3 -m collector.cli export --format csv --period 30d --anonymize

# Or install the Python CLI (`token-goblin` / `token-goblin-collector`) and run the optional local web server (http://127.0.0.1:4173)
pip install -e .
bun install --frozen-lockfile && npm run build
token-goblin-collector serve
```

See [CLI, export, and pricing](./docs/cli-and-pricing.md) for all flags, incremental caching, standalone HTML exports, and custom `--pricing` overrides.

## Documentation

- [Terminal TUI](./docs/tui.md)
- [Web dashboard and importers](./docs/dashboard.md)
- [Supported providers](./docs/providers.md)
- [CLI, export, and pricing](./docs/cli-and-pricing.md)
- [Architecture and development](./docs/architecture.md)

[All docs](./docs/README.md) has the full index.

## Contributing

Contributions — especially new tool adapters (Cursor, Windsurf, Aider, Cline, Gemini CLI), importers, and pricing updates — are welcome.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.
- Follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for commit messages.
- Set up local dev, TUI, and test suites with [Architecture and development](./docs/architecture.md).

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

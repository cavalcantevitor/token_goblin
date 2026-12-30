# CLI, export, and pricing

Token Goblin exposes two complementary CLI entrypoints backed by the same Schema v2 payload:

- **Bun CLI (`packages/cli`, `npm run cli` / `npm run tui`):** Interactive Terminal TUI, quick terminal `summary`, and multi-format `export` (works with local logs, `--demo`, or any `--input` file in 10 supported formats).
- **Python Collector CLI (`python3 -m collector.cli` / `token-goblin-collector` / `token-goblin`):** Zero-dependency Python 3.10+ local log collector with incremental file caching, `export`, `summary`, standalone HTML generation, and an optional local HTTP server (`serve`). The `token-goblin-collector` alias avoids `PATH` collisions when the Bun TUI `token-goblin` binary is also installed.

---

## Bun CLI & TUI (`packages/cli`)

```bash
# Interactive TUI (default command)
bun run packages/cli/src/index.ts [tui] [--period today|7d|30d|90d|ytd|all] [--demo] [--refresh] [--no-cache] [--input FILE]

# Concise terminal summary
bun run packages/cli/src/index.ts summary [--today|--7d|--30d|--90d|--ytd|--period ...] [--tool NAME] [--no-color] [--demo] [--input FILE]

# Export sliced data (JSON or CSV)
bun run packages/cli/src/index.ts export [--format json|csv|rows-csv|sessions-csv] [--out PATH] \
  [--period ...] [--since YYYY-MM-DD] [--until YYYY-MM-DD] \
  [--tool NAME] [--anonymize] [--compact] [--demo] [--input FILE]
```

By default, the Bun CLI reads `~/.cache/token-goblin/usage.v2.json` if present (or runs the Python collector bridge on demand) and re-collects when `--refresh` is passed.

---

## Python Collector CLI (`collector.cli`)

### Subcommands

#### `export` — Export local logs without starting a server

```bash
python3 -m collector.cli export \
  --format json|csv|sessions-csv|html \
  --out ./usage.v2.json \
  --period all|today|7d|30d|90d|ytd \
  --since 2026-01-01 --until 2026-12-31 \
  --tool "Claude Code" --tool Codex \
  --anonymize --compact --no-cache
```

- `--format json` writes Schema v2 JSON (ready for the Web App or TUI).
- `--format csv` writes granular daily/model/level records CSV.
- `--format sessions-csv` writes per-session usage CSV.
- `--format html` writes a self-contained single-file HTML report (requires `npm run build:single` once).

#### `summary` — Print a terminal summary

```bash
python3 -m collector.cli summary --period 30d --tool Codex
```

#### `serve` — Optional local HTTP server

```bash
# Collect logs, serve on http://127.0.0.1:4173, and open your browser
python3 -m collector.cli serve

# Start in the background without opening a browser tab
python3 -m collector.cli serve --no-open --host 127.0.0.1 --port 4173
```

While running locally, `GET /api/usage` serves the collected payload and clicking **Refresh** (`R`) calls `POST /api/refresh` to re-scan local logs live. For local safety, `serve` binds to loopback (`127.0.0.1`) by default (warning on non-loopback `--host`), injects an ephemeral per-run refresh token via `<meta name="tg-refresh-token">` verified alongside the local `Origin` header on `POST /api/refresh`, and sends a strict `script-src 'self'` Content-Security-Policy header.

### All Python CLI flags

| Flag | Default | Description |
| --- | --- | --- |
| `--version` | — | Print the installed version and exit |
| `--out PATH` | `public/data/usage.v2.json` (in checkout) or `~/.cache/token-goblin/usage.v2.json` | Output path for Schema v2 JSON |
| `--pricing PATH` | `None` | Custom pricing JSON file that overrides bundled and cached rates |
| `--anonymize` | `false` | Mask session titles and project names (`Tool #01`, `project-01`, `Hermes #01`) |
| `--json-only` | `false` | Collect `usage.v2.json` and exit without starting a server |
| `--csv PATH` | `None` | Also write a granular records CSV ready for web import |
| `--export PATH` | `None` | Export a portable standalone single-file HTML report |
| `--serve` | Auto when no export-only flag is passed | Start the local HTTP server (`GET /api/usage` and `POST /api/refresh`) |
| `--no-open` | `false` | Do not open a browser tab automatically when serving |
| `--no-cache` | `false` | Bypass the incremental `mtime + size` parse cache |
| `--host HOST` | `127.0.0.1` | Host interface to bind the local HTTP server |
| `--port PORT` | `4173` | Port for the local HTTP server |
| `--inject-html PATH` | `[]` | Inject collected data into an existing standalone HTML file (repeatable) |

---

## Incremental parse cache

Repeated local scans cache parsed JSONL session results keyed by file path, `mtime_ns`, and byte size at:

```text
~/.cache/token-goblin/parse_cache.v1.json
```

Unchanged session files are skipped on subsequent runs. Pass `--no-cache` to force a full re-parse.

---

## Offline pricing & custom overrides

Token Goblin estimates costs completely offline using a 3-layer priority cascade:

1. **Bundled fallback catalog (`collector/pricing_fallback.json`):** Ships inside the repo so cost calculations work out of the box with no internet access.
2. **Local `models.dev` cache overlay:** If `~/.hermes/models_dev_cache.json` or a local `ccusage` cache (`~/.cache/ccusage/http-cache/models.dev-api.json-*`) is present on your machine, matching models overlay automatically.
3. **Custom `--pricing` JSON file (highest priority):** Overrides or adds any model entry.

### Custom pricing file format

All rates are in **USD per 1M tokens**. Long-context fields (`long_*`) apply when a single call's total prompt (`input + cacheHit + cacheWrite`) exceeds `long_threshold`.

Record CSV `total_usd` is the base-rate cost plus `long_extra_usd`. Do not add those two columns together. Session CSV `cost_usd` stays the stored base session cost; the long-context extra remains in the session payload as `longExtraCost`.

```json
{
  "my-custom-model": {
    "input": 2.5,
    "output": 10.0,
    "cache_read": 0.25,
    "cache_write": 3.125,
    "long_threshold": 200000,
    "long_input": 5.0,
    "long_output": 15.0,
    "long_cache_read": 0.5,
    "long_cache_write": 6.25
  }
}
```

Pass it on the command line:

```bash
python3 -m collector.cli export --pricing ./my-pricing.json
```

# Terminal TUI

Token Goblin includes a full-screen interactive terminal dashboard built with **Bun** and **OpenTUI** (`packages/cli`), sharing the same `@token-goblin/core` analytics engine as the web dashboard.

## Launch

```bash
# Run the interactive TUI (reads local cache or collects via Python collector)
npm run tui

# Launch with a specific period preset
bun run packages/cli/src/index.ts tui --period 7d

# Explore with the synthetic demo dataset
bun run packages/cli/src/index.ts tui --demo

# Open any supported JSON, CSV, or JSONL file directly
bun run packages/cli/src/index.ts tui --input ./usage.v2.json

# Force a fresh local scan before opening
bun run packages/cli/src/index.ts tui --refresh

# Optional: link globally so `token-goblin` works from any folder
cd packages/cli && bun link
```

## Views

| Tab | Key | What it shows |
| --- | --- | --- |
| **Overview** | `1` | KPI pulse (`today`, `7d`, `30d`, `all`), 5-way token & cost breakdown, and a **20-week activity heatmap** |
| **Models** | `2` | Sortable table of variants or grouped models (`cost`, `$/1M`, `calls`, `tokens`, `cache %`) with live search |
| **Daily** | `3` | Time-series view with toggleable **Daily (`d`)**, **Hourly 24h (`h`)**, and **Monthly (`m`)** granularity plus per-day sessions |
| **Tools** | `4` | Per-harness cost, call volume, cache hit rate, and source health; press `Enter` to isolate a tool across every tab |
| **Sessions** | `5` | Recent and highest-cost sessions sorted by recency or spend, with live search |
| **Hermes** | `6` | Shown automatically when Hermes sessions exist — loop amplification, background spend, and tool payload audit |

## Keyboard shortcuts

Press `?` inside the TUI to open the built-in shortcuts overlay.

| Key | Action |
| --- | --- |
| `1` – `6` / `Tab` | Switch tabs (`Overview`, `Models`, `Daily`, `Tools`, `Sessions`, `Hermes`) |
| `↑` / `↓` or `j` / `k` | Navigate rows in the active table |
| `t` | Cycle period preset (`today` → `7d` → `30d` → `90d` → `ytd` → `all`) |
| `f` | Cycle harness/tool filter (`All` → `Claude Code` → `Codex` → ...) |
| `Enter` | Isolate the selected tool when on the `Tools` tab |
| `g` | Toggle `Variants` vs. grouped `Models` |
| `s` | Cycle sort column (`Models`: cost, `$/1M`, calls, tokens, cache; `Sessions`: recent/cost) |
| `d` / `h` / `m` | Switch `Daily` / `Hourly (24h)` / `Monthly` granularity on the `Daily` tab |
| `/` | Search models or sessions (`Enter` to apply, `Esc` to clear) |
| `e` | Export filtered `usage.v2.json` (ready to drop into the static Web App) |
| `c` | Export filtered records CSV (`token_goblin_usage.csv`) |
| `r` | Refresh local logs using the incremental parse cache |
| `T` / `L` | Toggle Dark / Light palette · Switch language (`EN` / `PT-BR`) |
| `?` / `Esc` / `q` | Toggle help · Clear active filters · Quit |

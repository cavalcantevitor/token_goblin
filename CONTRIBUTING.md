# Contributing to Token Goblin

Thanks for helping improve **Token Goblin**!

## Commit Convention

This project strictly follows **[Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/)**:

```text
<type>[optional scope]: <short imperative description>
```

Common types:
- `feat`: new feature or tool adapter (e.g., `feat(collector): add cursor adapter`)
- `fix`: bug fix (e.g., `fix(ui): prevent peak bar label overlap on mobile`)
- `docs`: documentation updates (`docs: add quickstart flags to README`)
- `refactor`: code restructuring without behavior change
- `test`: adding or updating unit tests
- `ci`: GitHub Actions or build pipeline changes
- `chore`: tooling, dependencies, release bumps

## Local Development Setup

```bash
bun install --frozen-lockfile
npm run typecheck
npm test
python3 -m unittest discover -s tests/unit -p "test_*.py"
```

Use Bun to install. The repo is a Bun workspace, and `workspace:*` dependencies are not resolved by `npm install`.

Run the Vite dev server alongside the local collector:

```bash
# Terminal 1 — local API server
python3 -m collector.cli --no-open

# Terminal 2 — frontend with HMR (proxies /api to :4173)
npm run dev
```

## Adding a New Tool Adapter

1. Create `collector/adapters/<tool_name>.py` exporting `collect_<tool_name>(home, prices, add_call) -> tuple[list[dict], dict]`.
2. Deduplicate streaming chunks carefully so tokens are never double-counted.
3. Register the adapter in `collector/aggregator.py`.
4. Add unit tests using temporary fixtures in `tests/unit/test_collector.py` (never commit real personal logs or paths).
5. Verify both `python3 -m unittest` and `npm run build` pass cleanly.

## Privacy Checklist

Before opening a Pull Request:
- Never commit `public/data/usage.v2.json` or any personal session titles, paths, emails, or API keys.
- Any demo data updates must remain 100% synthetic in `public/data/demo.v2.json`.

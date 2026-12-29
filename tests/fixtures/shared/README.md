# Shared fixtures

These files lock the Python collector and the TypeScript core to the same Claude Code, Codex, pricing, and timestamp cases.

## Layout

- `pricing/catalog.min.json` — fixed rates used only by pricing fixtures. Do not point these tests at `collector/pricing_fallback.json`.
- `claude/streaming-dedup.jsonl` and `claude/streaming-dedup.expected.json`
- `codex/token-deltas.jsonl` and `codex/token-deltas.expected.json`
- `codex/negative-delta.jsonl` and `codex/negative-delta.expected.json`
- `pricing/long-context.calls.json` and `pricing/long-context.expected.json`
- `pricing/unpriced-model.calls.json` and `pricing/unpriced-model.expected.json`
- `time/invalid-timestamp.cases.json`

## Runners

Python: `tests/unit/test_shared_fixtures.py`, executed by:

```bash
python3 -m unittest discover -s tests/unit -p "test_*.py"
```

The test writes each JSONL into a temporary home at the path the adapter already reads, then compares a normalized projection with the expected file.

TypeScript: `tests/unit/shared-fixtures.test.ts`, executed by `npm test`. It reads the same files from the repository root and sends Claude and Codex JSONL through `tryParseJsonlSession`.

Expected files use `fixtureVersion: 1`. Token counts are integers. Costs, when present, use 6 decimal places. Timestamps are absolute. Warning entries are stable codes, not translated sentences.

The Codex negative-delta fixture is asserted in Python in this change. The TypeScript importer still drops a negative delta, so the Vitest case stays `it.todo` until that importer matches `last_token_usage`.

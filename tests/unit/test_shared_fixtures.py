"""Cross-runtime fixtures shared with tests/unit/shared-fixtures.test.ts."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from collector.adapters.claude_code import collect_claude_code
from collector.adapters.codex import collect_codex
from collector.pricing import ZERO_PRICING, call_cost, ts_to_month_date_hour

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests" / "fixtures" / "shared"


def _load(rel: str):
    return json.loads((FIXTURES / rel).read_text(encoding="utf-8"))


def _sum_tokens(records: list[dict]) -> dict[str, int]:
    keys = ("input", "cacheHit", "cacheWrite", "reasoning", "answer")
    out = {k: 0 for k in keys}
    for rec in records:
        tokens = rec["tokens"]
        for k in keys:
            out[k] += int(tokens.get(k) or 0)
    return out


class TestSharedFixtures(unittest.TestCase):
    def test_claude_streaming_dedup_matches_expected(self) -> None:
        expected = _load("claude/streaming-dedup.expected.json")
        src = (FIXTURES / "claude" / "streaming-dedup.jsonl").read_text(encoding="utf-8")
        records: list[dict] = []

        def add_call(month, model, level, tool, billing, sid, inp, cr, cw, reas, ans, date_str=None, hour=None):
            records.append({
                "model": model,
                "level": level,
                "date": date_str,
                "hour": hour,
                "tokens": {"input": inp, "cacheHit": cr, "cacheWrite": cw, "reasoning": reas, "answer": ans},
            })
            return 0.0

        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            proj = home / ".claude" / "projects" / "-tmp-fixture"
            proj.mkdir(parents=True)
            (proj / "session.jsonl").write_text(src, encoding="utf-8")
            collect_claude_code(home, {}, add_call)

        self.assertEqual(len(records), expected["calls"])
        self.assertEqual(records[0]["model"], expected["model"])
        self.assertEqual(records[0]["level"], expected["level"])
        self.assertEqual(records[0]["date"], expected["date"])
        self.assertEqual(records[0]["hour"], expected["hour"])
        self.assertEqual(_sum_tokens(records), expected["tokens"])

    def test_codex_token_deltas_match_expected(self) -> None:
        expected = _load("codex/token-deltas.expected.json")
        src = (FIXTURES / "codex" / "token-deltas.jsonl").read_text(encoding="utf-8")
        records: list[dict] = []

        def add_call(month, model, level, tool, billing, sid, inp, cr, cw, reas, ans, date_str=None, hour=None):
            records.append({
                "model": model,
                "level": level,
                "date": date_str,
                "tokens": {"input": inp, "cacheHit": cr, "cacheWrite": cw, "reasoning": reas, "answer": ans},
            })
            return 0.0

        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            folder = home / ".codex" / "sessions" / "2026" / "04" / "18"
            folder.mkdir(parents=True)
            (folder / "rollout.jsonl").write_text(src, encoding="utf-8")
            collect_codex(home, {}, add_call)

        self.assertEqual(len(records), expected["calls"])
        self.assertEqual(records[0]["model"], expected["model"])
        self.assertEqual(records[0]["level"], expected["level"])
        self.assertEqual(records[0]["date"], expected["date"])
        self.assertEqual(_sum_tokens(records), expected["tokens"])

    def test_codex_negative_delta_uses_last_token_usage(self) -> None:
        expected = _load("codex/negative-delta.expected.json")
        src = (FIXTURES / "codex" / "negative-delta.jsonl").read_text(encoding="utf-8")
        records: list[dict] = []

        def add_call(month, model, level, tool, billing, sid, inp, cr, cw, reas, ans, date_str=None, hour=None):
            records.append({
                "tokens": {"input": inp, "cacheHit": cr, "cacheWrite": cw, "reasoning": reas, "answer": ans},
            })
            return 0.0

        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            folder = home / ".codex" / "sessions" / "2026" / "04" / "18"
            folder.mkdir(parents=True)
            (folder / "rollout.jsonl").write_text(src, encoding="utf-8")
            collect_codex(home, {}, add_call)

        self.assertEqual(len(records), expected["calls"])
        self.assertEqual(_sum_tokens(records), expected["tokens"])

    def test_long_context_call_cost_matches_expected(self) -> None:
        catalog = _load("pricing/catalog.min.json")
        spec = _load("pricing/long-context.calls.json")
        expected = _load("pricing/long-context.expected.json")
        pricing = catalog[spec["model"]]
        base_total = 0.0
        extra_total = 0.0
        long_calls = 0
        for call in spec["calls"]:
            base, extra, is_long = call_cost(
                pricing, call["input"], call["cacheHit"], call["cacheWrite"], call["reasoning"], call["answer"]
            )
            base_total += base
            extra_total += extra
            long_calls += int(is_long)
        self.assertEqual(long_calls, expected["longCalls"])
        self.assertAlmostEqual(base_total, expected["baseCost"], places=6)
        self.assertAlmostEqual(extra_total, expected["longExtraCost"], places=6)
        # Current collector hourly buckets store base cost only. PR 1.2 flips this.
        self.assertFalse(expected["hourlyCostIncludesExtra"])
        self.assertAlmostEqual(expected["hourlyCost"], expected["baseCost"], places=6)

    def test_unpriced_model_costs_zero(self) -> None:
        catalog = _load("pricing/catalog.min.json")
        spec = _load("pricing/unpriced-model.calls.json")
        expected = _load("pricing/unpriced-model.expected.json")
        pricing = catalog.get(spec["model"], ZERO_PRICING)
        base, extra, _ = call_cost(
            pricing, spec["input"], spec["cacheHit"], spec["cacheWrite"], spec["reasoning"], spec["answer"]
        )
        self.assertAlmostEqual(base, expected["baseCost"], places=6)
        self.assertAlmostEqual(extra, expected["extraCost"], places=6)

    def test_valid_timestamps_match_shared_cases(self) -> None:
        cases = _load("time/invalid-timestamp.cases.json")["cases"]
        for case in cases:
            if case["invalid"]:
                continue
            month, date, hour = ts_to_month_date_hour(case["input"])
            self.assertEqual(month, case["month"], case["id"])
            self.assertEqual(date, case["date"], case["id"])
            self.assertEqual(hour, case["hour"], case["id"])


if __name__ == "__main__":
    unittest.main()

import json
import tempfile
import unittest
from pathlib import Path

from collector.adapters.antigravity import load_ag_enums
from collector.adapters.claude_code import collect_claude_code
from collector.adapters.hermes import _is_tool_error
from collector.pricing import call_cost, ctx_bucket, load_pricing, normalize_model_id


class TestCollector(unittest.TestCase):
    def test_call_cost_calculation(self) -> None:
        pricing = {
            "input": 2.5,
            "cache_read": 0.25,
            "cache_write": 0.0,
            "output": 15.0,
            "long_threshold": 0,
            "long_input": 0.0,
            "long_output": 0.0,
            "long_cache_read": 0.0,
            "long_cache_write": 0.0,
        }
        # 1M input ($2.5), 4M cache hit ($1.0), 0.1M reas + 0.4M ans ($7.5) => $11.0
        base, extra, is_long = call_cost(pricing, 1_000_000, 4_000_000, 0, 100_000, 400_000)
        self.assertAlmostEqual(base, 11.0, places=6)
        self.assertAlmostEqual(extra, 0.0, places=6)
        self.assertFalse(is_long)

    def test_ctx_bucket_boundaries(self) -> None:
        self.assertEqual(ctx_bucket(500), "<50k")
        self.assertEqual(ctx_bucket(80_000), "50k-150k")
        self.assertEqual(ctx_bucket(175_000), "150k-200k")
        self.assertEqual(ctx_bucket(250_000), ">200k")

    def test_hermes_tool_error_parser_avoids_false_positives(self) -> None:
        self.assertFalse(_is_tool_error('{"output": "ok", "error": null, "exit_code": 0}'))
        self.assertFalse(_is_tool_error('{"success": true, "error": ""}'))
        self.assertFalse(_is_tool_error('{"status": "done", "message": "no error found"}'))

        self.assertTrue(_is_tool_error('{"error": "FileNotFoundError: missing"}'))
        self.assertTrue(_is_tool_error('{"success": false, "output": ""}'))
        self.assertTrue(_is_tool_error('{"exit_code": 1, "stderr": "boom"}'))
        self.assertTrue(_is_tool_error("Traceback (most recent call last):\nValueError: bad"))

    def test_antigravity_enums_load_from_json(self) -> None:
        enums = load_ag_enums()
        self.assertGreaterEqual(len(enums), 15)
        self.assertEqual(enums[1318], ("gemini-3.8-flash", "high"))

    def test_offline_pricing_fallback_and_normalization(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            prices = load_pricing(home=Path(td))
            self.assertGreater(prices["claude-sonnet-4-5"]["cache_write"], 0)
            self.assertGreater(prices["gpt-5.5"]["input"], 0)
            self.assertEqual(prices["big-pickle"]["input"], 0.0)
        self.assertEqual(normalize_model_id("claude-sonnet-4-5-20250929"), "claude-sonnet-4-5")
        self.assertEqual(normalize_model_id("google/gemini-3.8-flash"), "gemini-3.8-flash")

    def test_claude_code_adapter_dedupes_chunks_and_tracks_cache_write(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            proj = home / ".claude" / "projects" / "-Users-dev-acme-api"
            proj.mkdir(parents=True)
            lines = [
                # Duplicate streaming chunk for req_1 (should be replaced by the second chunk)
                {
                    "type": "assistant",
                    "requestId": "req_1",
                    "timestamp": "2026-11-12T10:00:00Z",
                    "message": {
                        "id": "msg_1",
                        "model": "claude-sonnet-4-5-20250929",
                        "usage": {
                            "input_tokens": 1000,
                            "cache_read_input_tokens": 50000,
                            "cache_creation_input_tokens": 20000,
                            "output_tokens": 50,
                        },
                    },
                },
                {
                    "type": "assistant",
                    "requestId": "req_1",
                    "timestamp": "2026-11-12T10:00:02Z",
                    "message": {
                        "id": "msg_1",
                        "model": "claude-sonnet-4-5-20250929",
                        "usage": {
                            "input_tokens": 1000,
                            "cache_read_input_tokens": 50000,
                            "cache_creation_input_tokens": 20000,
                            "output_tokens": 500,
                        },
                    },
                },
            ]
            (proj / "session-abc.jsonl").write_text("\n".join(json.dumps(x) for x in lines), encoding="utf-8")
            prices = load_pricing(home=home)
            captured = []

            def add_call(*args):
                captured.append(args)
                return 0.0

            sessions, status = collect_claude_code(home, prices, add_call)
            self.assertEqual(len(captured), 1)
            self.assertEqual(captured[0][1], "claude-sonnet-4-5")
            self.assertEqual(captured[0][3], "Claude Code")
            self.assertEqual(captured[0][8], 20000)  # cacheWrite
            self.assertEqual(captured[0][10], 500)  # deduped final output
            self.assertEqual(status["calls"], 1)
            self.assertEqual(sessions[0]["title"], "api")


if __name__ == "__main__":
    unittest.main()

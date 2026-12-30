import json
import sqlite3
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

from collector.adapters.acp import collect_acp
from collector.adapters.antigravity import load_ag_enums
from collector.adapters.claude_code import collect_claude_code
from collector.adapters.copilot import collect_copilot
from collector.adapters.fx import collect_fx
from collector.adapters.grok_build import collect_grok_build
from collector.adapters.hermes import _is_tool_error, collect_hermes
from collector.adapters.kiro import collect_kiro
from collector.adapters.muse_code import collect_muse_code
from collector.adapters.opencode import collect_opencode
from collector.adapters.pi import collect_pi
from collector.aggregator import _merge_top_and_recent_sessions, extract_all
from collector.cache import FileParseCache
from collector.exporters import anonymize_payload, serialize_records_csv, serialize_sessions_csv, slice_payload
from collector.pricing import call_cost, ctx_bucket, load_pricing, normalize_model_id, ts_to_month_date_hour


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

    def test_hermes_adapter_emits_granular_model_task_and_tools(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            hdir = home / ".hermes"
            hdir.mkdir()
            db_path = hdir / "state.db"
            con = sqlite3.connect(db_path)
            con.executescript(
                """
                CREATE TABLE system_prompts (hash TEXT PRIMARY KEY, prompt TEXT NOT NULL);
                CREATE TABLE sessions (
                    id TEXT PRIMARY KEY, source TEXT, title TEXT, model TEXT,
                    started_at REAL, ended_at REAL, end_reason TEXT, parent_session_id TEXT,
                    system_prompt_hash TEXT, api_call_count INTEGER, tool_call_count INTEGER,
                    input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER,
                    cache_write_tokens INTEGER, reasoning_tokens INTEGER, estimated_cost_usd REAL
                );
                CREATE TABLE messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT,
                    tool_name TEXT, content TEXT, token_count INTEGER, compacted INTEGER DEFAULT 0
                );
                CREATE TABLE session_model_usage (
                    session_id TEXT, model TEXT, task TEXT, api_call_count INTEGER,
                    input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER,
                    cache_write_tokens INTEGER, reasoning_tokens INTEGER,
                    estimated_cost_usd REAL, actual_cost_usd REAL, first_seen REAL
                );
                """
            )
            con.execute("INSERT INTO system_prompts VALUES ('h1', ?)", ("x" * 16000,))
            con.execute(
                "INSERT INTO sessions VALUES ('s1', 'local', 'Refactor CLI', 'claude-sonnet-5-6', 1796040000, 1796040900, 'cli_close', NULL, 'h1', 4, 2, 10000, 2000, 90000, 0, 500, 0.0)"
            )
            con.execute("INSERT INTO messages (session_id, role, content) VALUES ('s1', 'user', 'fix it')")
            con.execute(
                "INSERT INTO messages (session_id, role, tool_name, content) VALUES ('s1', 'tool', 'terminal', '{\"exit_code\": 1, \"stderr\": \"fail\"}')"
            )
            con.execute(
                "INSERT INTO messages (session_id, role, tool_name, content) VALUES ('s1', 'tool', 'read_file', 'ok content')"
            )
            con.execute(
                "INSERT INTO session_model_usage VALUES ('s1', 'claude-sonnet-5-6', '', 4, 10000, 2000, 90000, 0, 500, 0.0, 0.0, 1796040000)"
            )
            con.execute(
                "INSERT INTO session_model_usage VALUES ('s1', 'gemini-helium', 'background_review', 2, 5000, 1000, 10000, 0, 100, 0.0, 0.0, 1796040100)"
            )
            con.commit()
            con.close()

            prices = load_pricing(home=home)
            captured = []
            sessions_global, audit, status = collect_hermes(home, prices, lambda *a: (captured.append(a), 0.0)[1])
            self.assertEqual(status["sessions"], 1)
            self.assertEqual(len(audit["sessions"]), 1)
            s = audit["sessions"][0]
            self.assertEqual(s["durationSec"], 900)
            self.assertEqual(s["systemPromptTokens"], 4000)
            self.assertEqual(len(s["usageByModelTask"]), 2)
            self.assertEqual(len(s["tools"]), 2)
            self.assertEqual(s["tools"][0]["errors"], 1)

    def test_new_harness_adapters_parse_all_formats(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            prices = load_pricing(home=home)

            # 1. Pi
            pi_dir = home / ".pi" / "agent" / "sessions" / "--home-dev-app--"
            pi_dir.mkdir(parents=True)
            (pi_dir / "2026-12-10_s1.jsonl").write_text(
                json.dumps({
                    "type": "message",
                    "role": "assistant",
                    "model": "claude-sonnet-5-6",
                    "timestamp": "2026-12-10T10:00:00Z",
                    "usage": {"input": 1000, "output": 400, "cacheRead": 5000, "cacheWrite": 200},
                }) + "\n",
                encoding="utf-8",
            )
            pi_sess, pi_st = collect_pi(home, prices, lambda *a: 0.0)
            self.assertEqual(pi_st["calls"], 1)
            self.assertEqual(pi_sess[0]["tool"], "Pi")

            # 2. GitHub Copilot
            cop_dir = home / ".copilot" / "session-state" / "sess-1"
            cop_dir.mkdir(parents=True)
            (cop_dir / "events.jsonl").write_text(
                "\n".join([
                    json.dumps({"type": "user.message", "timestamp": "2026-12-11T12:00:00Z", "data": {"content": "Fix auth"}}),
                    json.dumps({
                        "type": "session.shutdown",
                        "timestamp": "2026-12-11T12:05:00Z",
                        "data": {
                            "modelMetrics": {
                                "gpt-6.2-sol": {
                                    "requests": {"count": 3},
                                    "usage": {"inputTokens": 2000, "outputTokens": 500, "cacheReadTokens": 8000},
                                }
                            }
                        },
                    }),
                ]) + "\n",
                encoding="utf-8",
            )
            cop_sess, cop_st = collect_copilot(home, prices, lambda *a: 0.0)
            self.assertEqual(cop_st["calls"], 3)
            self.assertEqual(cop_sess[0]["title"], "Fix auth")

            # 3. Kiro (SQLite conversations_v2)
            kiro_dir = home / ".kiro"
            kiro_dir.mkdir()
            kcon = sqlite3.connect(kiro_dir / "data.sqlite3")
            kcon.execute("CREATE TABLE conversations_v2 (key TEXT, conversation_id TEXT, value TEXT)")
            kcon.execute(
                "INSERT INTO conversations_v2 VALUES (?, ?, ?)",
                (
                    "/workspace/api",
                    "k-1",
                    json.dumps({
                        "conversation_id": "k-1",
                        "history": [
                            {
                                "request_metadata": {
                                    "model_id": "claude-sonnet-5-6",
                                    "timestamp": "2026-12-12T09:00:00Z",
                                    "input_tokens": 1500,
                                    "CacheRead": 6000,
                                    "CacheWrite": 500,
                                    "output_tokens": 300,
                                }
                            }
                        ],
                    }),
                ),
            )
            kcon.commit()
            kcon.close()
            kiro_sess, kiro_st = collect_kiro(home, prices, lambda *a: 0.0)
            self.assertEqual(kiro_st["calls"], 1)
            self.assertEqual(kiro_sess[0]["tool"], "Kiro")

            # 4. Grok Build
            grok_dir = home / ".grok" / "sessions" / "myrepo" / "g-1"
            grok_dir.mkdir(parents=True)
            (grok_dir / "updates.jsonl").write_text(
                json.dumps({
                    "method": "_x.ai/session/update",
                    "timestamp": "2026-12-13T14:00:00Z",
                    "params": {
                        "update": {
                            "sessionUpdate": "turn_completed",
                            "data": {
                                "model": "grok-4.7",
                                "usage": {
                                    "input_tokens": 3000,
                                    "cache_read_input_tokens": 9000,
                                    "output_tokens": 800,
                                    "reasoning_output_tokens": 300,
                                },
                            },
                        }
                    },
                }) + "\n",
                encoding="utf-8",
            )
            grok_sess, grok_st = collect_grok_build(home, prices, lambda *a: 0.0)
            self.assertEqual(grok_st["calls"], 1)
            self.assertEqual(grok_sess[0]["model"], "grok-4.7")
            self.assertEqual(grok_sess[0]["reasoning"], 300)
            self.assertEqual(grok_sess[0]["answer"], 500)

            # 5. Muse Code
            muse_dir = home / ".local" / "share" / "muse" / "sessions" / "2026" / "12" / "14" / "m-1"
            muse_dir.mkdir(parents=True)
            (muse_dir / "session.jsonl").write_text(
                json.dumps({
                    "timestamp": "2026-12-14T15:00:00Z",
                    "model": "muse-spark",
                    "usage": {"input_tokens": 5000, "cached_input_tokens": 3000, "output_tokens": 600, "reasoning_tokens": 200},
                }) + "\n",
                encoding="utf-8",
            )
            muse_sess, muse_st = collect_muse_code(home, prices, lambda *a: 0.0)
            self.assertEqual(muse_st["calls"], 1)
            self.assertEqual(muse_sess[0]["input"], 2000)  # 5000 - 3000 cached, no double count!
            self.assertEqual(muse_sess[0]["cacheHit"], 3000)

            # 6. fx
            fx_dir = home / ".fx" / "sessions" / "v2" / "fx-1"
            fx_dir.mkdir(parents=True)
            (fx_dir / "log.jsonl").write_text(
                json.dumps({
                    "timestamp": "2026-12-15T11:00:00Z",
                    "model": "gemini-helium",
                    "usage": {"input_tokens": 1200, "output_tokens": 300},
                }) + "\n",
                encoding="utf-8",
            )
            fx_sess, fx_st = collect_fx(home, prices, lambda *a: 0.0)
            self.assertEqual(fx_st["calls"], 1)
            self.assertEqual(fx_sess[0]["tool"], "fx")

            # 7. ACP
            acp_dir = home / ".acp" / "sessions"
            acp_dir.mkdir(parents=True)
            (acp_dir / "acp-1.jsonl").write_text(
                "\n".join([
                    json.dumps({"result": {"agentInfo": {"name": "ZedAgent"}, "modelId": "claude-sonnet-5-6"}}),
                    json.dumps({
                        "timestamp": "2026-12-16T16:00:00Z",
                        "result": {"usage": {"input_tokens": 2500, "output_tokens": 450}},
                    }),
                ]) + "\n",
                encoding="utf-8",
            )
            acp_sess, acp_st = collect_acp(home, prices, lambda *a: 0.0)
            self.assertEqual(acp_st["calls"], 1)
            self.assertEqual(acp_sess[0]["tool"], "ACP (ZedAgent)")

    def test_incremental_parse_cache_and_hourly_buckets(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            cache_file = home / "cache.json"
            sample = home / "a.jsonl"
            sample.write_text("hello", encoding="utf-8")

            c1 = FileParseCache(path=cache_file, enabled=True)
            self.assertIsNone(c1.get(sample))
            c1.set(sample, {"ok": 1})
            c1.save()

            c2 = FileParseCache(path=cache_file, enabled=True)
            self.assertEqual(c2.get(sample), {"ok": 1})

            # Modifying file invalidates cache entry
            sample.write_text("hello world!", encoding="utf-8")
            self.assertIsNone(c2.get(sample))

            m, d, h = ts_to_month_date_hour("2026-04-18T17:45:00Z")
            self.assertEqual((m, d, h), ("2026-04", "2026-04-18", 17))

    def test_opencode_sessions_and_exporters_and_recent_session_retention(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            oc_dir = home / ".local" / "share" / "opencode"
            oc_dir.mkdir(parents=True)
            db = oc_dir / "opencode.db"
            con = sqlite3.connect(db)
            con.execute("CREATE TABLE session (id TEXT, title TEXT)")
            con.execute("CREATE TABLE message (session_id TEXT, time_created INTEGER, data TEXT)")
            con.execute("INSERT INTO session VALUES ('s-oc-1', 'Refactor TUI')")
            con.execute(
                "INSERT INTO message VALUES ('s-oc-1', 1776531600000, ?)",
                (
                    json.dumps({
                        "role": "assistant",
                        "modelID": "claude-sonnet-4-6",
                        "tokens": {
                            "input": 10000,
                            "output": 2000,
                            "reasoning": 500,
                            "cache": {"read": 80000, "write": 5000},
                        },
                    }),
                ),
            )
            con.commit()
            con.close()

            payload = extract_all(home=home, use_cache=False)
            self.assertEqual(len(payload["sessions"]), 1)
            self.assertEqual(payload["sessions"][0]["tool"], "OpenCode")
            self.assertEqual(payload["sessions"][0]["title"], "Refactor TUI")
            self.assertGreaterEqual(len(payload["hourly"]), 1)

            anon = anonymize_payload(payload)
            self.assertEqual(anon["sessions"][0]["title"], "OpenCode #01")

            sliced = slice_payload(payload, period="today", tools=["opencode"])
            self.assertEqual(len(sliced["records"]), 1)
            csv_rec = serialize_records_csv(sliced)
            self.assertIn("cache_write_tokens", csv_rec)
            self.assertIn("OpenCode", csv_rec)
            csv_sess = serialize_sessions_csv(sliced)
            self.assertIn("Refactor TUI", csv_sess)

            # Verify recent sessions are never dropped by top-80 cost cutoff
            many = [
                {"id": f"old-{i}", "date": "2026-01-01", "cost": 100.0 + i, "tool": "Codex", "title": f"old-{i}"}
                for i in range(90)
            ]
            many.append({"id": "today-cheap", "date": "2026-04-18", "hour": 21, "cost": 0.15, "tool": "Codex", "title": "today"})
            merged = _merge_top_and_recent_sessions(many, limit_each=80)
            self.assertIn("today-cheap", {s["id"] for s in merged})

    def test_refresh_requires_token_and_local_origin(self) -> None:
        from collector.server import run_server

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            dist = root / "dist"
            dist.mkdir()
            (dist / "index.html").write_text(
                "<!DOCTYPE html><html><head><title>Token Goblin</title></head>"
                "<body><script type=\"module\" src=\"./assets/app.js\"></script></body></html>",
                encoding="utf-8",
            )
            data_path = root / "usage.v2.json"
            payload = {"schemaVersion": 2, "records": [], "sessions": [], "sourcesStatus": []}
            started = threading.Event()
            holder: dict[str, object] = {}

            def fake_extract(**_kwargs):
                return payload

            def serve() -> None:
                from http.server import ThreadingHTTPServer
                from collector import server as server_mod

                original = server_mod.ThreadingHTTPServer

                def capture(addr, handler):
                    httpd = original(addr, handler)
                    holder["httpd"] = httpd
                    started.set()
                    return httpd

                with patch.object(server_mod, "extract_all", fake_extract), patch.object(
                    server_mod, "ThreadingHTTPServer", capture
                ):
                    run_server(root, data_path, host="127.0.0.1", port=0)

            thread = threading.Thread(target=serve, daemon=True)
            thread.start()
            self.assertTrue(started.wait(5))
            httpd = holder["httpd"]
            port = httpd.server_address[1]
            base = f"http://127.0.0.1:{port}"
            try:
                with urllib.request.urlopen(base + "/", timeout=5) as resp:
                    html = resp.read().decode("utf-8")
                    csp = resp.headers.get("Content-Security-Policy", "")
                self.assertIn('name="tg-refresh-token"', html)
                self.assertIn("script-src 'self'", csp)
                self.assertNotIn("unsafe-inline", csp.split("script-src", 1)[1])
                token = html.split('name="tg-refresh-token" content="', 1)[1].split('"', 1)[0]

                def post(headers: dict[str, str]) -> int:
                    req = urllib.request.Request(base + "/api/refresh", method="POST", headers=headers)
                    try:
                        with urllib.request.urlopen(req, timeout=5) as resp:
                            return resp.status
                    except urllib.error.HTTPError as err:
                        return err.code

                self.assertEqual(post({}), 403)
                self.assertEqual(
                    post({"X-Token-Goblin-Refresh": token, "Origin": f"http://127.0.0.1:{port}"}),
                    200,
                )
                self.assertEqual(
                    post({"X-Token-Goblin-Refresh": token, "Origin": "http://evil.example"}),
                    403,
                )
            finally:
                httpd.shutdown()
                httpd.server_close()
                thread.join(timeout=5)

    def test_invalid_jsonl_and_adapter_failure_are_reported(self) -> None:
        from collector.adapters._common import count_invalid_jsonl_file

        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            folder = home / ".codex" / "sessions" / "2026" / "04" / "18"
            folder.mkdir(parents=True)
            (folder / "rollout.jsonl").write_text(
                '{"type":"turn_context","payload":{"model":"gpt-5.4"}}\n'
                "not-json\n"
                '{"type":"event_msg","timestamp":"2026-04-18T12:00:01Z","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"cached_input_tokens":0,"output_tokens":4,"reasoning_output_tokens":1}}}}\n',
                encoding="utf-8",
            )
            self.assertEqual(count_invalid_jsonl_file(folder / "rollout.jsonl"), 1)
            cache_path = home / "parse_cache.json"
            with patch("collector.aggregator.collect_claude_code", side_effect=RuntimeError("boom")):
                payload = extract_all(home=home, use_cache=True, cache_path=cache_path)
            codex = next(s for s in payload["sourcesStatus"] if s["tool"] == "Codex")
            self.assertIn("invalid-jsonl:1", codex["warnings"])
            claude = next(s for s in payload["sourcesStatus"] if s["tool"] == "Claude Code")
            self.assertIn("collector-failed:Claude Code", claude["warnings"])

            # Second run hits FileParseCache without re-parsing the JSONL file and preserves invalid-jsonl count
            with patch("collector.adapters.codex._parse_codex_file", side_effect=AssertionError("should use cache")):
                cached_payload = extract_all(home=home, use_cache=True, cache_path=cache_path)
            cached_codex = next(s for s in cached_payload["sourcesStatus"] if s["tool"] == "Codex")
            self.assertIn("invalid-jsonl:1", cached_codex["warnings"])

    def test_jsonl_invalid_count_matches_single_read(self) -> None:
        from collector.adapters._common import count_invalid_jsonl_file, load_jsonl_dicts

        with tempfile.TemporaryDirectory() as td:
            fp = Path(td) / "session.jsonl"
            fp.write_text(
                '\n{"type":"assistant"}\nnot-json\n\n{"ok":true}\n',
                encoding="utf-8",
            )
            rows, invalid = load_jsonl_dicts(fp)
            self.assertEqual(invalid, 1)
            self.assertEqual(len(rows), 2)
            self.assertEqual(count_invalid_jsonl_file(fp), invalid)

    def test_pi_parse_cache_reuses_calls_and_invalid_count(self) -> None:
        from collector.adapters.pi import collect_pi

        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            folder = home / ".pi" / "agent" / "sessions"
            folder.mkdir(parents=True)
            session = folder / "chat.jsonl"
            session.write_text(
                "not-json\n"
                '{"type":"message","message":{"role":"assistant","model":"gpt-5.4","timestamp":"2026-04-18T12:00:00Z","usage":{"input_tokens":10,"output_tokens":4}}}\n',
                encoding="utf-8",
            )
            cache_file = home / "cache.json"
            cache = FileParseCache(path=cache_file, enabled=True)
            calls: list[tuple] = []

            def add_call(*args):
                calls.append(args)
                return 0.0

            sessions, status = collect_pi(home, {}, add_call, cache=cache)
            cache.save()
            self.assertEqual(len(sessions), 1)
            self.assertIn("invalid-jsonl:1", status["warnings"])
            self.assertEqual(len(calls), 1)

            cache2 = FileParseCache(path=cache_file, enabled=True)
            with patch("collector.adapters.pi.load_jsonl_dicts", side_effect=AssertionError("cache miss")):
                sessions2, status2 = collect_pi(home, {}, add_call, cache=cache2)
            self.assertEqual(len(sessions2), 1)
            self.assertIn("invalid-jsonl:1", status2["warnings"])


if __name__ == "__main__":
    unittest.main()

"""Hermes Agent SQLite adapter (~/.hermes/state.db) producing Schema v2 audit."""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import tempfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from collector.pricing import ts_to_month_date


def _is_tool_error(content: str | None) -> bool:
    """Accurate tool error detector avoiding false positives on JSON {\"error\": null}."""
    if not content:
        return False
    s = content.strip()
    if s.startswith("{") and s.endswith("}"):
        try:
            obj = json.loads(s)
            if isinstance(obj, dict):
                if obj.get("success") is False or obj.get("ok") is False:
                    return True
                err = obj.get("error")
                if err not in (None, "", False):
                    return True
                ec = obj.get("exit_code")
                if isinstance(ec, int) and ec != 0:
                    return True
                return False
        except Exception:
            pass
    low = s[:300].lower()
    return (
        "traceback (most recent call last)" in low
        or low.startswith("error:")
        or low.startswith("exception:")
        or "command failed with exit code" in low
    )


def _normalize_hermes_model(raw: str | None) -> str:
    if not raw:
        return "gemini-3.8-flash"
    m = raw.split("/")[-1].strip()
    if m == "gemini-3.8-flash-preview":
        return "gemini-3.8-flash"
    return m


def collect_hermes(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    hdb = home / ".hermes/state.db"
    empty_audit: dict[str, Any] = {
        "totals": {
            "chatCost": 0.0,
            "backgroundCost": 0.0,
            "totalCost": 0.0,
            "sessions": 0,
            "userTurns": 0,
            "apiCalls": 0,
            "toolCalls": 0,
            "compactions": 0,
        },
        "tasks": [],
        "systemPrompt": {
            "versions": 0,
            "avgChars": 0,
            "minChars": 0,
            "maxChars": 0,
            "estAvgTokens": 0,
            "estMaxTokens": 0,
        },
        "sources": [],
        "sessions": [],
        "tools": [],
        "hourly": [],
    }
    if not hdb.exists():
        return [], empty_audit, {
            "tool": "Hermes",
            "billing": "api",
            "lastActivityAt": None,
            "sessions": 0,
            "calls": 0,
            "warnings": [],
        }

    tmp_h = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp_h.close()
    sessions_global: list[dict[str, Any]] = []
    last_date: str | None = None
    total_overview_calls = 0

    try:
        shutil.copy(hdb, tmp_h.name)
        for ext in ["-wal", "-shm"]:
            if os.path.exists(str(hdb) + ext):
                try:
                    shutil.copy(str(hdb) + ext, tmp_h.name + ext)
                except FileNotFoundError:
                    pass

        con = sqlite3.connect(tmp_h.name)
        con.row_factory = sqlite3.Row
        cur = con.cursor()

        sess_rows = cur.execute(
            """
            SELECT id, source, title, model, started_at, ended_at, end_reason,
                   parent_session_id, api_call_count, tool_call_count,
                   input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
                   reasoning_tokens, estimated_cost_usd
            FROM sessions
            """
        ).fetchall()
        sess_map = {r["id"]: dict(r) for r in sess_rows}

        # Count user turns + build per-session turn timeline & tool stats from messages
        msg_rows = cur.execute(
            """
            SELECT session_id, role, tool_name, content, token_count, compacted
            FROM messages
            ORDER BY id ASC
            """
        ).fetchall()

        user_turns_by_sess: dict[str, int] = defaultdict(int)
        compactions_by_sess: dict[str, int] = defaultdict(int)
        tool_global: dict[str, dict[str, Any]] = defaultdict(
            lambda: {"calls": 0, "totalChars": 0, "maxChars": 0, "errors": 0}
        )
        tool_by_sess: dict[str, dict[str, dict[str, Any]]] = defaultdict(
            lambda: defaultdict(lambda: {"calls": 0, "chars": 0, "maxChars": 0, "errors": 0})
        )
        payload_chars_by_sess: dict[str, int] = defaultdict(int)
        # Track cumulative context chars per user turn for snowball chart
        timeline_by_sess: dict[str, list[dict[str, Any]]] = defaultdict(list)
        cum_chars_by_sess: dict[str, int] = defaultdict(int)
        turn_tool_chars_by_sess: dict[str, int] = defaultdict(int)

        for mr in msg_rows:
            sid = mr["session_id"]
            role = mr["role"] or ""
            content = mr["content"] or ""
            clen = len(content)
            if mr["compacted"]:
                compactions_by_sess[sid] += 1
            if role == "user":
                user_turns_by_sess[sid] += 1
                cum_chars_by_sess[sid] += clen
                timeline_by_sess[sid].append({
                    "turn": user_turns_by_sess[sid],
                    "estTokens": round(cum_chars_by_sess[sid] / 4),
                    "toolChars": 0,
                })
                turn_tool_chars_by_sess[sid] = 0
            elif role == "tool":
                tname = mr["tool_name"] or "unknown"
                is_err = _is_tool_error(content)
                tg = tool_global[tname]
                tg["calls"] += 1
                tg["totalChars"] += clen
                tg["maxChars"] = max(tg["maxChars"], clen)
                if is_err:
                    tg["errors"] += 1

                ts = tool_by_sess[sid][tname]
                ts["calls"] += 1
                ts["chars"] += clen
                ts["maxChars"] = max(ts["maxChars"], clen)
                if is_err:
                    ts["errors"] += 1

                payload_chars_by_sess[sid] += clen
                cum_chars_by_sess[sid] += clen
                turn_tool_chars_by_sess[sid] += clen
                if timeline_by_sess[sid]:
                    timeline_by_sess[sid][-1]["estTokens"] = round(cum_chars_by_sess[sid] / 4)
                    timeline_by_sess[sid][-1]["toolChars"] = turn_tool_chars_by_sess[sid]
            else:
                cum_chars_by_sess[sid] += clen
                if timeline_by_sess[sid]:
                    timeline_by_sess[sid][-1]["estTokens"] = round(cum_chars_by_sess[sid] / 4)

        # System prompts overhead stats
        sp_stats = {"versions": 0, "avgChars": 0, "minChars": 0, "maxChars": 0, "estAvgTokens": 0, "estMaxTokens": 0}
        try:
            sp_row = cur.execute(
                "SELECT COUNT(*), AVG(LENGTH(prompt)), MIN(LENGTH(prompt)), MAX(LENGTH(prompt)) FROM system_prompts"
            ).fetchone()
            if sp_row and sp_row[0]:
                avg_c = int(round(sp_row[1] or 0))
                max_c = int(sp_row[3] or 0)
                sp_stats = {
                    "versions": int(sp_row[0]),
                    "avgChars": avg_c,
                    "minChars": int(sp_row[2] or 0),
                    "maxChars": max_c,
                    "estAvgTokens": int(round(avg_c / 4)),
                    "estMaxTokens": int(round(max_c / 4)),
                }
        except Exception:
            pass

        # 1. Global Overview records & Task breakdown from session_model_usage (reconciled!)
        smu_rows = cur.execute(
            """
            SELECT session_id, model, task, api_call_count,
                   input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
                   reasoning_tokens, estimated_cost_usd, first_seen
            FROM session_model_usage
            """
        ).fetchall()

        task_acc: dict[str, dict[str, Any]] = defaultdict(
            lambda: {"calls": 0, "cost": 0.0, "models": set(), "input": 0, "cacheHit": 0, "output": 0}
        )
        total_smu_cost = 0.0

        for r in smu_rows:
            sid = r["session_id"]
            s_info = sess_map.get(sid) or {}
            month, date_str = ts_to_month_date(s_info.get("started_at") or r["first_seen"])
            if not last_date or date_str > last_date:
                last_date = date_str
            model = _normalize_hermes_model(r["model"])
            inp = int(r["input_tokens"] or 0)
            cr = int(r["cache_read_tokens"] or 0)
            cw = int(r["cache_write_tokens"] or 0)
            out_t = int(r["output_tokens"] or 0)
            reas = int(r["reasoning_tokens"] or 0)
            ans = max(0, out_t - reas)
            calls = max(1, int(r["api_call_count"] or 1))
            if inp + cr + cw + out_t > 0:
                # Add aggregated tokens once, then adjust calls count cleanly
                add_call(month, model, "default", "Hermes", "api", "hermes:" + sid, inp, cr, cw, reas, ans, date_str)
                if calls > 1:
                    # add_call increments calls by 1; record extra calls on the same bucket
                    for _ in range(calls - 1):
                        add_call(month, model, "default", "Hermes", "api", "hermes:" + sid, 0, 0, 0, 0, 0, date_str)
                total_overview_calls += calls

            p = prices.get(model)
            if p:
                c_val = (inp * p["input"] + cr * p["cache_read"] + cw * p["cache_write"] + (reas + ans) * p["output"]) / 1e6
            else:
                c_val = float(r["estimated_cost_usd"] or 0.0)
            total_smu_cost += c_val

            t_key = (r["task"] or "").strip() or "chat"
            ta = task_acc[t_key]
            ta["calls"] += calls
            ta["cost"] += c_val
            ta["models"].add(model)
            ta["input"] += inp
            ta["cacheHit"] += cr
            ta["output"] += out_t

        # 2. Per-source, per-session & hourly Hermes audit
        src_acc: dict[str, dict[str, Any]] = defaultdict(
            lambda: {
                "sessions": 0, "subagents": 0, "userTurns": 0, "apiCalls": 0, "toolCalls": 0,
                "compactions": 0, "input": 0, "cacheHit": 0, "cacheWrite": 0, "reasoning": 0, "answer": 0, "cost": 0.0,
            }
        )
        hourly_acc: dict[int, dict[str, Any]] = defaultdict(lambda: {"sessions": 0, "cost": 0.0})
        hermes_sessions: list[dict[str, Any]] = []
        tot_chat_cost = 0.0
        tot_turns = 0
        tot_api_calls = 0
        tot_tool_calls = 0
        tot_compactions = 0

        for r in sess_rows:
            sid = r["id"]
            src = (r["source"] or "local").strip() or "local"
            month, date_str = ts_to_month_date(r["started_at"])
            model = _normalize_hermes_model(r["model"])
            turns = user_turns_by_sess[sid]
            api_c = int(r["api_call_count"] or 0)
            tool_c = int(r["tool_call_count"] or 0)
            comp_c = compactions_by_sess[sid]
            inp = int(r["input_tokens"] or 0)
            cr = int(r["cache_read_tokens"] or 0)
            cw = int(r["cache_write_tokens"] or 0)
            out_t = int(r["output_tokens"] or 0)
            reas = int(r["reasoning_tokens"] or 0)
            ans = max(0, out_t - reas)

            p = prices.get(model)
            if p and (inp + cr + cw + out_t) > 0:
                cost_val = (inp * p["input"] + cr * p["cache_read"] + cw * p["cache_write"] + (reas + ans) * p["output"]) / 1e6
            else:
                cost_val = float(r["estimated_cost_usd"] or 0.0)

            tot_chat_cost += cost_val
            tot_turns += turns
            tot_api_calls += api_c
            tot_tool_calls += tool_c
            tot_compactions += comp_c

            sa = src_acc[src]
            sa["sessions"] += 1
            if r["parent_session_id"]:
                sa["subagents"] += 1
            sa["userTurns"] += turns
            sa["apiCalls"] += api_c
            sa["toolCalls"] += tool_c
            sa["compactions"] += comp_c
            sa["input"] += inp
            sa["cacheHit"] += cr
            sa["cacheWrite"] += cw
            sa["reasoning"] += reas
            sa["answer"] += ans
            sa["cost"] += cost_val

            if r["started_at"]:
                try:
                    hr_local = datetime.fromtimestamp(float(r["started_at"])).hour
                    hourly_acc[hr_local]["sessions"] += 1
                    hourly_acc[hr_local]["cost"] += cost_val
                except Exception:
                    pass

            if api_c > 0 or cost_val > 0:
                hr_rate = cr / (inp + cr) if (inp + cr) > 0 else 0.0
                amp = api_c / turns if turns > 0 else float(api_c)
                cpt = cost_val / turns if turns > 0 else cost_val
                top_tools = [
                    {
                        "tool": tn,
                        "calls": tv["calls"],
                        "chars": tv["chars"],
                        "maxChars": tv["maxChars"],
                        "errors": tv["errors"],
                        "errorRate": round(tv["errors"] / tv["calls"], 4) if tv["calls"] else 0.0,
                    }
                    for tn, tv in sorted(tool_by_sess[sid].items(), key=lambda kv: -kv[1]["chars"])[:6]
                ]
                # Downsample timeline to at most 24 points to keep JSON lean
                raw_tl = timeline_by_sess[sid]
                if len(raw_tl) > 24:
                    step = (len(raw_tl) - 1) / 23.0
                    tl = [raw_tl[int(round(i * step))] for i in range(24)]
                else:
                    tl = raw_tl

                title = (r["title"] or f"Sessão {sid[:8]}").strip()
                hermes_sessions.append({
                    "id": sid,
                    "title": title,
                    "date": date_str,
                    "source": src,
                    "endReason": r["end_reason"] or "unknown",
                    "model": model,
                    "userTurns": turns,
                    "apiCalls": api_c,
                    "toolCalls": tool_c,
                    "amplification": round(amp, 2),
                    "cacheHitRate": round(hr_rate, 4),
                    "costPerTurn": round(cpt, 6),
                    "cost": round(cost_val, 6),
                    "toolPayloadChars": payload_chars_by_sess[sid],
                    "compactions": comp_c,
                    "topTools": top_tools,
                    "turnTimeline": tl,
                })
                sessions_global.append({
                    "id": "hermes:" + sid,
                    "title": title,
                    "date": date_str,
                    "month": month,
                    "tool": "Hermes",
                    "billing": "api",
                    "model": model,
                    "level": "default",
                    "calls": api_c,
                    "maxPrompt": max(inp + cr + cw, 0),
                    "tokens": inp + cr + cw + reas + ans,
                    "input": inp,
                    "cacheHit": cr,
                    "reasoning": reas,
                    "answer": ans,
                    "cost": round(cost_val, 6),
                    "longExtraCost": 0.0,
                })

        con.close()

        bg_cost = max(0.0, total_smu_cost - tot_chat_cost)
        tasks_list = [
            {
                "task": tk,
                "calls": tv["calls"],
                "models": sorted(tv["models"]),
                "cost": round(tv["cost"], 6),
                "share": round(tv["cost"] / total_smu_cost, 4) if total_smu_cost > 0 else 0.0,
            }
            for tk, tv in sorted(task_acc.items(), key=lambda kv: -kv[1]["cost"])
        ]
        sources_list = [
            {
                "source": sk,
                **{k: (round(v, 6) if k == "cost" else v) for k, v in sv.items()},
            }
            for sk, sv in sorted(src_acc.items(), key=lambda kv: -kv[1]["cost"])
        ]
        tools_list = [
            {
                "tool": tn,
                "calls": tv["calls"],
                "totalChars": tv["totalChars"],
                "avgChars": int(round(tv["totalChars"] / tv["calls"])) if tv["calls"] else 0,
                "maxChars": tv["maxChars"],
                "estTokens": int(round(tv["totalChars"] / 4)),
                "estAvgTokens": int(round((tv["totalChars"] / tv["calls"]) / 4)) if tv["calls"] else 0,
                "errorCount": tv["errors"],
                "errorRate": round(tv["errors"] / tv["calls"], 4) if tv["calls"] else 0.0,
            }
            for tn, tv in sorted(tool_global.items(), key=lambda kv: -kv[1]["totalChars"])
        ]
        hourly_list = [
            {"hour": h, "sessions": hourly_acc[h]["sessions"], "cost": round(hourly_acc[h]["cost"], 4)}
            for h in range(24)
            if hourly_acc[h]["sessions"] > 0
        ]

        hermes_audit = {
            "totals": {
                "chatCost": round(tot_chat_cost, 6),
                "backgroundCost": round(bg_cost, 6),
                "totalCost": round(total_smu_cost, 6),
                "sessions": len(sess_rows),
                "userTurns": tot_turns,
                "apiCalls": tot_api_calls,
                "toolCalls": tot_tool_calls,
                "compactions": tot_compactions,
            },
            "tasks": tasks_list,
            "systemPrompt": sp_stats,
            "sources": sources_list,
            "sessions": sorted(hermes_sessions, key=lambda x: -x["cost"]),
            "tools": tools_list,
            "hourly": hourly_list,
        }
        status = {
            "tool": "Hermes",
            "billing": "api",
            "lastActivityAt": last_date,
            "sessions": len(sess_rows),
            "calls": total_overview_calls,
            "warnings": [],
        }
        return sessions_global, hermes_audit, status
    finally:
        for ext in ["", "-wal", "-shm"]:
            if os.path.exists(tmp_h.name + ext):
                os.remove(tmp_h.name + ext)

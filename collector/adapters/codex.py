"""Codex JSONL session adapter (~/.codex/sessions)."""

from __future__ import annotations

import glob
import json
import os
import re
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable

from collector.pricing import ts_to_month_date


def collect_codex(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0

    for f in sorted(glob.glob(str(home / ".codex/sessions/*/*/*/*.jsonl"))):
        rel = os.path.relpath(f, str(home / ".codex/sessions"))
        m_date = re.search(r"(\d{4})/(\d{2})/(\d{2})", rel)
        default_date = f"{m_date.group(1)}-{m_date.group(2)}-{m_date.group(3)}" if m_date else "2026-06-01"
        default_month = default_date[:7]
        sid = "codex:" + os.path.basename(f).replace(".jsonl", "")

        cur_model = "unknown"
        cur_effort = "default"
        prev_total: dict[str, int] | None = None
        sess_acc: dict[tuple[str, str], dict[str, Any]] = defaultdict(
            lambda: {"in": 0, "cr": 0, "cw": 0, "re": 0, "an": 0, "calls": 0, "maxP": 0, "extra": 0.0}
        )
        sess_cwd = ""

        with open(f, encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                try:
                    obj = json.loads(line)
                except Exception:
                    continue
                t = obj.get("type")
                p = obj.get("payload") or {}
                if t == "turn_context":
                    if p.get("model"):
                        cur_model = p["model"]
                    if p.get("cwd") and not sess_cwd:
                        sess_cwd = os.path.basename(p["cwd"].rstrip("/"))
                    eff = p.get("effort")
                    if not eff and isinstance(p.get("collaboration_mode"), dict):
                        eff = (p["collaboration_mode"].get("settings") or {}).get("reasoning_effort")
                    if eff:
                        cur_effort = eff
                elif t == "event_msg" and p.get("type") == "token_count":
                    info = p.get("info")
                    if not info:
                        continue
                    tot = info.get("total_token_usage")
                    if not tot or (prev_total and tot == prev_total):
                        continue
                    if prev_total:
                        di = tot["input_tokens"] - prev_total["input_tokens"]
                        dc = tot.get("cached_input_tokens", 0) - prev_total.get("cached_input_tokens", 0)
                        do = tot["output_tokens"] - prev_total["output_tokens"]
                        dr = tot.get("reasoning_output_tokens", 0) - prev_total.get("reasoning_output_tokens", 0)
                    else:
                        di = tot["input_tokens"]
                        dc = tot.get("cached_input_tokens", 0)
                        do = tot["output_tokens"]
                        dr = tot.get("reasoning_output_tokens", 0)
                    prev_total = dict(tot)
                    if di < 0 or do < 0:
                        lu = info.get("last_token_usage") or {}
                        di = lu.get("input_tokens", 0)
                        dc = lu.get("cached_input_tokens", 0)
                        do = lu.get("output_tokens", 0)
                        dr = lu.get("reasoning_output_tokens", 0)

                    model = "gpt-5.4" if cur_model == "codex-auto-review" else cur_model
                    non_cached = max(0, di - dc)
                    ans = max(0, do - dr)
                    month, date_str = ts_to_month_date(obj.get("timestamp") or default_date)
                    if not last_date or date_str > last_date:
                        last_date = date_str
                    extra = add_call(month, model, cur_effort, "Codex", "subscription", sid, non_cached, dc, 0, dr, ans, date_str)
                    total_calls += 1
                    sa = sess_acc[(model, cur_effort)]
                    sa["in"] += non_cached
                    sa["cr"] += dc
                    sa["re"] += dr
                    sa["an"] += ans
                    sa["calls"] += 1
                    sa["maxP"] = max(sa["maxP"], non_cached + dc)
                    sa["extra"] += extra

        if sess_acc:
            dom = max(sess_acc.items(), key=lambda kv: kv[1]["in"] + kv[1]["cr"] + kv[1]["re"] + kv[1]["an"])
            tot_in = sum(v["in"] for v in sess_acc.values())
            tot_cr = sum(v["cr"] for v in sess_acc.values())
            tot_re = sum(v["re"] for v in sess_acc.values())
            tot_an = sum(v["an"] for v in sess_acc.values())
            tot_calls = sum(v["calls"] for v in sess_acc.values())
            max_p = max(v["maxP"] for v in sess_acc.values())
            tot_extra = sum(v["extra"] for v in sess_acc.values())
            cost_base = sum(
                (v["in"] * prices[m]["input"] + v["cr"] * prices[m]["cache_read"] + (v["re"] + v["an"]) * prices[m]["output"]) / 1e6
                for (m, _), v in sess_acc.items()
                if m in prices
            )
            sessions_list.append({
                "id": sid,
                "title": sess_cwd or os.path.basename(f)[8:27],
                "date": default_date,
                "month": default_month,
                "tool": "Codex",
                "billing": "subscription",
                "model": dom[0][0],
                "level": dom[0][1],
                "calls": tot_calls,
                "maxPrompt": max_p,
                "tokens": tot_in + tot_cr + tot_re + tot_an,
                "input": tot_in,
                "cacheHit": tot_cr,
                "reasoning": tot_re,
                "answer": tot_an,
                "cost": round(cost_base, 6),
                "longExtraCost": round(tot_extra, 6),
            })

    status = {
        "tool": "Codex",
        "billing": "subscription",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": [],
    }
    return sessions_list, status

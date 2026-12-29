"""OpenCode SQLite adapter (~/.local/share/opencode/opencode.db)."""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import jsonl_warnings
from collector.pricing import ZERO_PRICING, call_cost, ts_to_month_date_hour


def collect_opencode(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    odb = home / ".local/share/opencode/opencode.db"
    if not odb.exists():
        return [], {
            "tool": "OpenCode",
            "billing": "free",
            "lastActivityAt": None,
            "sessions": 0,
            "calls": 0,
            "warnings": [],
        }

    tmp_o = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp_o.close()
    last_date: str | None = None
    invalid_jsonl = 0
    total_calls = 0
    sessions_list: list[dict[str, Any]] = []
    sess_titles: dict[str, str] = {}
    sess_buckets: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "date": "",
            "month": "",
            "hour": None,
            "billing": "free",
            "by_model": defaultdict(
                lambda: {"in": 0, "cr": 0, "cw": 0, "re": 0, "an": 0, "calls": 0, "maxP": 0, "extra": 0.0}
            ),
        }
    )

    try:
        shutil.copy(odb, tmp_o.name)
        for ext in ["-wal", "-shm"]:
            if os.path.exists(str(odb) + ext):
                try:
                    shutil.copy(str(odb) + ext, tmp_o.name + ext)
                except FileNotFoundError:
                    pass

        con = sqlite3.connect(tmp_o.name)
        cur = con.cursor()
        try:
            tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            if "session" in tables:
                cols = {r[1] for r in cur.execute("PRAGMA table_info(session)").fetchall()}
                if "id" in cols and "title" in cols:
                    for sid, title in cur.execute("SELECT id, title FROM session"):
                        if title:
                            sess_titles[str(sid)] = str(title)[:60]
        except Exception:
            pass

        for sid, tc, raw_data in cur.execute("SELECT session_id, time_created, data FROM message"):
            try:
                d = json.loads(raw_data)
            except Exception:
                invalid_jsonl += 1
                continue
            if d.get("role") != "assistant":
                continue
            tok = d.get("tokens") or {}
            inp = int(tok.get("input", 0) or 0)
            out_t = int(tok.get("output", 0) or 0)
            reas = int(tok.get("reasoning", 0) or 0)
            cache = tok.get("cache") or {}
            cr = int(cache.get("read", 0) or 0)
            cw = int(cache.get("write", 0) or 0)
            if inp + out_t + reas + cr + cw == 0:
                continue
            model = d.get("modelID") or "big-pickle"
            month, date_str, hour = ts_to_month_date_hour(tc)
            if not last_date or date_str > last_date:
                last_date = date_str
            billing = "free" if model == "big-pickle" else "api"
            sid_str = str(sid)
            extra = add_call(
                month, model, "default", "OpenCode", billing, "oc:" + sid_str, inp, cr, cw, reas, out_t, date_str, hour
            )
            total_calls += 1

            sb = sess_buckets[sid_str]
            if not sb["date"] or date_str > sb["date"]:
                sb["date"] = date_str
                sb["month"] = month
                sb["hour"] = hour
            if billing == "api":
                sb["billing"] = "api"
            ma = sb["by_model"][model]
            ma["in"] += inp
            ma["cr"] += cr
            ma["cw"] += cw
            ma["re"] += reas
            ma["an"] += out_t
            ma["calls"] += 1
            ma["maxP"] = max(ma["maxP"], inp + cr + cw)
            ma["extra"] += extra
        con.close()
    except Exception:
        pass
    finally:
        for ext in ["", "-wal", "-shm"]:
            if os.path.exists(tmp_o.name + ext):
                os.remove(tmp_o.name + ext)

    for sid_str, sb in sess_buckets.items():
        by_model = sb["by_model"]
        if not by_model:
            continue
        dom_model = max(
            by_model.items(),
            key=lambda kv: kv[1]["in"] + kv[1]["cr"] + kv[1]["cw"] + kv[1]["re"] + kv[1]["an"],
        )[0]
        tot_in = sum(v["in"] for v in by_model.values())
        tot_cr = sum(v["cr"] for v in by_model.values())
        tot_cw = sum(v["cw"] for v in by_model.values())
        tot_re = sum(v["re"] for v in by_model.values())
        tot_an = sum(v["an"] for v in by_model.values())
        tot_calls = sum(v["calls"] for v in by_model.values())
        max_p = max(v["maxP"] for v in by_model.values())
        tot_extra = sum(v["extra"] for v in by_model.values())
        cost_base = sum(
            call_cost(prices.get(m, ZERO_PRICING), v["in"], v["cr"], v["cw"], v["re"], v["an"])[0]
            for m, v in by_model.items()
        )
        sessions_list.append({
            "id": "oc:" + sid_str,
            "title": sess_titles.get(sid_str) or sid_str[:24],
            "date": sb["date"] or "2026-06-01",
            "month": sb["month"] or "2026-06",
            "hour": sb["hour"],
            "tool": "OpenCode",
            "billing": sb["billing"],
            "model": dom_model,
            "level": "default",
            "calls": tot_calls,
            "maxPrompt": max_p,
            "tokens": tot_in + tot_cr + tot_cw + tot_re + tot_an,
            "input": tot_in,
            "cacheHit": tot_cr,
            "cacheWrite": tot_cw,
            "reasoning": tot_re,
            "answer": tot_an,
            "cost": round(cost_base, 6),
            "longExtraCost": round(tot_extra, 6),
        })

    status = {
        "tool": "OpenCode",
        "billing": "free",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }
    return sessions_list, status

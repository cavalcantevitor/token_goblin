"""OpenCode SQLite adapter (~/.local/share/opencode/opencode.db)."""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path
from typing import Any, Callable

from collector.pricing import ts_to_month_date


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
    total_calls = 0
    seen_sessions: set[str] = set()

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
        for sid, tc, raw_data in cur.execute("SELECT session_id, time_created, data FROM message"):
            try:
                d = json.loads(raw_data)
            except Exception:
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
            month, date_str = ts_to_month_date(tc)
            if not last_date or date_str > last_date:
                last_date = date_str
            billing = "free" if model == "big-pickle" else "api"
            add_call(month, model, "default", "OpenCode", billing, "oc:" + str(sid), inp, cr, cw, reas, out_t, date_str)
            seen_sessions.add(str(sid))
            total_calls += 1
        con.close()
    except Exception:
        pass
    finally:
        for ext in ["", "-wal", "-shm"]:
            if os.path.exists(tmp_o.name + ext):
                os.remove(tmp_o.name + ext)

    status = {
        "tool": "OpenCode",
        "billing": "free",
        "lastActivityAt": last_date,
        "sessions": len(seen_sessions),
        "calls": total_calls,
        "warnings": [],
    }
    return [], status

"""Antigravity SQLite + protobuf conversation adapter."""

from __future__ import annotations

import glob
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable

from collector.pricing import find_ccusage_bin, ts_to_month_date_hour

ENUMS_PATH = Path(__file__).resolve().parent / "enums.json"


def _varint(b: bytes, i: int) -> tuple[int, int]:
    r = s = 0
    while True:
        x = b[i]
        i += 1
        r |= (x & 0x7F) << s
        s += 7
        if not (x & 0x80):
            return r, i


def _pb_parse(b: bytes) -> list[tuple[int, int, Any]] | None:
    out: list[tuple[int, int, Any]] = []
    i = 0
    try:
        while i < len(b):
            k, i = _varint(b, i)
            f, w = k >> 3, k & 7
            if f == 0:
                return None
            if w == 0:
                v, i = _varint(b, i)
            elif w == 1:
                v = b[i : i + 8]
                i += 8
            elif w == 5:
                v = b[i : i + 4]
                i += 4
            elif w == 2:
                l, i = _varint(b, i)
                v = b[i : i + l]
                i += l
                if i > len(b):
                    return None
            else:
                return None
            out.append((f, w, v))
        return out
    except IndexError:
        return None


def _pb_fields(b: bytes) -> dict[int, list[Any]]:
    r: dict[int, list[Any]] = defaultdict(list)
    for f, _, v in _pb_parse(b) or []:
        r[f].append(v)
    return r


def load_ag_enums() -> dict[int, tuple[str, str]]:
    raw = json.loads(ENUMS_PATH.read_text(encoding="utf-8"))
    return {int(k): (v[0], v[1]) for k, v in raw.items()}


def collect_antigravity(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    ag_enum = load_ag_enums()
    sessions_list: list[dict[str, Any]] = []
    ag_dates: dict[str, tuple[str, str, int | None]] = {}
    ag_flash_lite: list[tuple[str, str, str, int | None, dict[str, Any]]] = []

    cc_bin = find_ccusage_bin(home)
    if cc_bin:
        try:
            out = subprocess.check_output(
                [cc_bin, "antigravity", "session", "--json", "--offline"],
                text=True,
                stderr=subprocess.DEVNULL,
            )
            ag_cc = json.loads(out)
            for s in ag_cc.get("sessions", []):
                m_str, d_str, h_val = ts_to_month_date_hour(s.get("firstActivity") or s.get("lastActivity"))
                ag_dates[s["sessionId"]] = (m_str, d_str, h_val)
                for b in s.get("modelBreakdowns", []):
                    if b.get("modelName") == "gemini-3.1-flash-lite":
                        ag_flash_lite.append((s["sessionId"], m_str, d_str, h_val, b))
        except Exception:
            pass

    ag_titles: dict[str, str] = {}
    roots = ["antigravity", "antigravity-ide", "antigravity-cli", "antigravity-backup"]
    for root in roots:
        sdb = home / ".gemini" / root / "conversation_summaries.db"
        if sdb.exists():
            tmp_s = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
            tmp_s.close()
            try:
                shutil.copy(sdb, tmp_s.name)
                if os.path.exists(str(sdb) + "-wal"):
                    try:
                        shutil.copy(str(sdb) + "-wal", tmp_s.name + "-wal")
                    except FileNotFoundError:
                        pass
                sc = sqlite3.connect(tmp_s.name)
                cols = [r[1] for r in sc.execute("pragma table_info(conversation_summaries)").fetchall()]
                if "cascade_id" in cols and "summary" in cols:
                    for cid, summ in sc.execute(
                        "select cascade_id, summary from conversation_summaries where summary is not null"
                    ):
                        if cid and summ and cid not in ag_titles:
                            ag_titles[cid] = str(summ).strip().splitlines()[0][:60]
                sc.close()
            except Exception:
                pass
            finally:
                for ext in ["", "-wal", "-shm"]:
                    if os.path.exists(tmp_s.name + ext):
                        os.remove(tmp_s.name + ext)

    ag_best: dict[str, tuple[int, float, dict[int, list[tuple[int, int, int, int, int, int]]]]] = {}
    tmp_dir = tempfile.mkdtemp()
    try:
        for root in roots:
            for f in glob.glob(str(home / ".gemini" / root / "conversations/*.db")):
                sid = os.path.basename(f)[:-3]
                t = os.path.join(tmp_dir, "x.db")
                for ext in ["", "-wal", "-shm"]:
                    if os.path.exists(t + ext):
                        os.remove(t + ext)
                    if os.path.exists(f + ext):
                        try:
                            shutil.copy(f + ext, t + ext)
                        except FileNotFoundError:
                            pass
                try:
                    c = sqlite3.connect(t)
                    db_rows = c.execute("select idx, data from gen_metadata").fetchall()
                    c.close()
                except Exception:
                    continue
                per: dict[int, list[tuple[int, int, int, int, int, int]]] = defaultdict(list)
                for _, d in db_rows:
                    g = _pb_fields(d)
                    if not g[1]:
                        continue
                    u = _pb_fields(g[1][0])
                    if not u[4]:
                        continue
                    x = _pb_fields(u[4][0])
                    gv = lambda k: x[k][0] if x[k] else 0
                    per[gv(1)].append((gv(2), gv(3), gv(4), gv(5), gv(9), gv(10)))
                tot = sum(sum(q[0] + q[1] for q in v) for v in per.values())
                mtime = os.path.getmtime(f)
                if sid not in ag_best or tot > ag_best[sid][0]:
                    ag_best[sid] = (tot, mtime, dict(per))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    unknown_enums: dict[int, int] = defaultdict(int)
    last_date: str | None = None
    total_calls = 0

    for sid, (_, mtime, per) in ag_best.items():
        month, date_str, hour_val = ag_dates[sid] if sid in ag_dates else ts_to_month_date_hour(mtime)
        if not last_date or date_str > last_date:
            last_date = date_str
        full_sid = "ag:" + sid
        sess_acc: dict[tuple[str, str], dict[str, Any]] = defaultdict(
            lambda: {"in": 0, "cr": 0, "cw": 0, "re": 0, "an": 0, "calls": 0, "maxP": 0, "extra": 0.0}
        )
        for en, reqs in per.items():
            if en not in ag_enum:
                if en != 0:
                    unknown_enums[en] += len(reqs)
                continue
            model, lvl = ag_enum[en]
            for inp, _, cw, cr, think, resp in reqs:
                extra = add_call(month, model, lvl, "Antigravity", "subscription", full_sid, inp, cr, cw, think, resp, date_str, hour_val)
                total_calls += 1
                sa = sess_acc[(model, lvl)]
                sa["in"] += inp
                sa["cr"] += cr
                sa["cw"] += cw
                sa["re"] += think
                sa["an"] += resp
                sa["calls"] += 1
                sa["maxP"] = max(sa["maxP"], inp + cr + cw)
                sa["extra"] += extra
        if sess_acc:
            dom = max(sess_acc.items(), key=lambda kv: kv[1]["in"] + kv[1]["cr"] + kv[1]["re"] + kv[1]["an"])
            tot_in = sum(v["in"] for v in sess_acc.values())
            tot_cr = sum(v["cr"] for v in sess_acc.values())
            tot_cw = sum(v["cw"] for v in sess_acc.values())
            tot_re = sum(v["re"] for v in sess_acc.values())
            tot_an = sum(v["an"] for v in sess_acc.values())
            tot_calls = sum(v["calls"] for v in sess_acc.values())
            max_p = max(v["maxP"] for v in sess_acc.values())
            tot_extra = sum(v["extra"] for v in sess_acc.values())
            cost_base = sum(
                (
                    v["in"] * prices[m]["input"]
                    + v["cr"] * prices[m]["cache_read"]
                    + v["cw"] * prices[m]["cache_write"]
                    + (v["re"] + v["an"]) * prices[m]["output"]
                )
                / 1e6
                for (m, _), v in sess_acc.items()
                if m in prices
            )
            sessions_list.append({
                "id": full_sid,
                "title": ag_titles.get(sid) or f"Sessão {sid[:8]}",
                "date": date_str,
                "month": month,
                **({"hour": hour_val} if hour_val is not None else {}),
                "tool": "Antigravity",
                "billing": "subscription",
                "model": dom[0][0],
                "level": dom[0][1],
                "calls": tot_calls,
                "maxPrompt": max_p,
                "tokens": tot_in + tot_cr + tot_cw + tot_re + tot_an,
                "input": tot_in,
                "cacheHit": tot_cr,
                "reasoning": tot_re,
                "answer": tot_an,
                "cost": round(cost_base, 6),
                "longExtraCost": round(tot_extra, 6),
            })

    # Flash-lite fallback from ccusage antigravity
    for sid, m_str, d_str, h_val, b in ag_flash_lite:
        inp = int(b.get("inputTokens", 0))
        cr = int(b.get("cacheReadTokens", 0))
        cw = int(b.get("cacheCreationTokens", 0))
        out_t = int(b.get("outputTokens", 0))
        if inp + cr + cw + out_t > 0:
            add_call(m_str, "gemini-3.1-flash-lite", "none", "Antigravity", "subscription", "ag-fl:" + sid, inp, cr, cw, 0, out_t, d_str, h_val)
            total_calls += 1

    warnings = [
        f"Unmapped Antigravity enum: {en} ({cnt} calls)"
        for en, cnt in sorted(unknown_enums.items(), key=lambda x: -x[1])
    ]
    status = {
        "tool": "Antigravity",
        "billing": "subscription",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": warnings,
    }
    return sessions_list, status

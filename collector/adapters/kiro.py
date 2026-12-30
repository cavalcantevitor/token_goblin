"""Kiro CLI / IDE adapter (SQLite conversations_v2 & JSONL fallback)."""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import jsonl_warnings, load_jsonl_dicts
from collector.cache import FileParseCache


def _kiro_db_candidates(home: Path) -> list[Path]:
    cands = [
        home / ".kiro" / "data.sqlite3",
        home / ".local" / "share" / "kiro-cli" / "data.sqlite3",
        home / "Library" / "Application Support" / "kiro-cli" / "data.sqlite3",
        home / ".config" / "kiro-cli" / "data.sqlite3",
    ]
    appdata = os.environ.get("APPDATA")
    if appdata:
        cands.append(Path(appdata) / "kiro-cli" / "data.sqlite3")
    seen: set[Path] = set()
    out: list[Path] = []
    for p in cands:
        if p.exists() and p.is_file():
            r = p.resolve()
            if r not in seen:
                seen.add(r)
                out.append(p)
    return out


def _parse_kiro_history(
    conv_id: str,
    title: str,
    payload: dict[str, Any],
) -> list[dict[str, Any]]:
    history = payload.get("history")
    if not isinstance(history, list):
        return []
    calls: list[dict[str, Any]] = []
    for turn in history:
        if not isinstance(turn, dict):
            continue
        meta = turn.get("request_metadata")
        if not isinstance(meta, dict):
            continue
        usage = meta.get("usage") if isinstance(meta.get("usage"), dict) else meta
        inp, cr, cw, reas, ans = extract_usage_tokens(usage)
        if inp + cr + cw + reas + ans <= 0:
            continue
        raw_m = meta.get("model_id") or meta.get("model") or payload.get("model_id") or payload.get("model") or "unknown"
        ts = (
            meta.get("request_start_timestamp_ms")
            or meta.get("timestamp")
            or turn.get("timestamp")
            or payload.get("updated_at")
        )
        calls.append({
            "model": normalize_model_id(str(raw_m)),
            "level": normalize_level(meta.get("reasoning_effort") or meta.get("thinking")),
            "ts": ts,
            "in": inp,
            "cr": cr,
            "cw": cw,
            "re": reas,
            "an": ans,
        })
    return calls


def collect_kiro(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for db_path in _kiro_db_candidates(home):
        tmp = tempfile.NamedTemporaryFile(suffix=".sqlite3", delete=False)
        tmp.close()
        try:
            shutil.copy(db_path, tmp.name)
            for ext in ("-wal", "-shm"):
                if os.path.exists(str(db_path) + ext):
                    try:
                        shutil.copy(str(db_path) + ext, tmp.name + ext)
                    except FileNotFoundError:
                        pass
            con = sqlite3.connect(tmp.name)
            cur = con.cursor()
            tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            if "conversations_v2" in tables:
                cols = [r[1] for r in cur.execute("PRAGMA table_info(conversations_v2)").fetchall()]
                id_col = "conversation_id" if "conversation_id" in cols else "key" if "key" in cols else cols[0]
                val_col = "value" if "value" in cols else cols[-1]
                for row_id, raw_val in cur.execute(f"SELECT {id_col}, {val_col} FROM conversations_v2"):
                    if not raw_val:
                        continue
                    try:
                        obj = json.loads(raw_val) if isinstance(raw_val, str) else raw_val
                    except Exception:
                        continue
                    if not isinstance(obj, dict):
                        continue
                    cid = str(obj.get("conversation_id") or row_id)
                    title = Path(str(row_id)).name if "/" in str(row_id) else cid[:24]
                    calls_data = _parse_kiro_history(cid, title, obj)
                    sess, s_last, s_calls = emit_session(
                        sid="kiro:" + cid,
                        title=title,
                        tool="Kiro",
                        billing="subscription",
                        calls_data=calls_data,
                        prices=prices,
                        add_call=add_call,
                    )
                    if sess:
                        sessions_list.append(sess)
                        total_calls += s_calls
                        if s_last and (not last_date or s_last > last_date):
                            last_date = s_last
            con.close()
        except Exception:
            pass
        finally:
            for ext in ("", "-wal", "-shm"):
                if os.path.exists(tmp.name + ext):
                    os.remove(tmp.name + ext)

    # Also scan optional JSONL sessions under ~/.kiro/sessions/
    for fp in discover_files([home / ".kiro" / "sessions"], ("*.jsonl",)):
        calls_data: list[dict[str, Any]] = []
        cached = cache.get(fp) if cache else None
        if isinstance(cached, dict) and isinstance(cached.get("calls"), list):
            invalid_jsonl += int(cached.get("invalidLines") or 0)
            if cached.get("title"):
                title = str(cached["title"])
            calls_data = cached["calls"]
            rows = []
        else:
            rows, invalid = load_jsonl_dicts(fp)
            invalid_jsonl += invalid
            calls_data = []

        for obj in rows:
            usage = obj.get("usage") or obj.get("request_metadata")
            if not isinstance(usage, dict):
                continue
            inp, cr, cw, reas, ans = extract_usage_tokens(usage)
            if inp + cr + cw + reas + ans <= 0:
                continue
            calls_data.append({
                "model": normalize_model_id(str(obj.get("model") or obj.get("model_id") or "unknown")),
                "level": normalize_level(obj.get("reasoning_effort")),
                "ts": obj.get("timestamp"),
                "in": inp,
                "cr": cr,
                "cw": cw,
                "re": reas,
                "an": ans,
            })
        if cache and not (isinstance(cached, dict) and isinstance(cached.get("calls"), list)):
            cache.set(fp, {"title": fp.stem[:24], "calls": calls_data, "invalidLines": invalid})

        sess, s_last, s_calls = emit_session(
            sid="kiro:" + fp.stem,
            title=fp.stem[:24],
            tool="Kiro",
            billing="subscription",
            calls_data=calls_data,
            prices=prices,
            add_call=add_call,
        )
        if sess:
            sessions_list.append(sess)
            total_calls += s_calls
            if s_last and (not last_date or s_last > last_date):
                last_date = s_last

    return sessions_list, {
        "tool": "Kiro",
        "billing": "subscription",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

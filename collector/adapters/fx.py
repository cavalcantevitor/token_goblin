"""fx CLI session adapter (~/.fx/sessions/**/log.jsonl & usage-v2.json)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import jsonl_warnings, load_jsonl_dicts
from collector.cache import FileParseCache


def collect_fx(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    roots = [home / ".fx" / "sessions"]
    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0
    seen_sids: set[str] = set()

    for fp in discover_files(roots, ("log.jsonl", "*.jsonl")):
        sid_raw = fp.parent.name if fp.name == "log.jsonl" else fp.stem
        sid = "fx:" + sid_raw
        title = sid_raw[:24]
        current_model = "unknown"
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
            if obj.get("model"):
                current_model = normalize_model_id(str(obj["model"]))
            if obj.get("role") == "user" and title == sid_raw[:24]:
                txt = obj.get("content") or obj.get("prompt")
                if isinstance(txt, str) and txt.strip():
                    title = txt.strip().splitlines()[0][:64]
            usage = obj.get("usage")
            if not isinstance(usage, dict):
                continue
            inp, cr, cw, reas, ans = extract_usage_tokens(usage)
            if inp + cr + cw + reas + ans <= 0:
                continue
            calls_data.append({
                "model": normalize_model_id(str(obj.get("model") or current_model)),
                "level": normalize_level(obj.get("reasoning_effort") or obj.get("effort")),
                "ts": obj.get("timestamp") or obj.get("created_at"),
                "in": inp,
                "cr": cr,
                "cw": cw,
                "re": reas,
                "an": ans,
            })

        if cache and not (isinstance(cached, dict) and isinstance(cached.get("calls"), list)):
            cache.set(fp, {"title": title, "calls": calls_data, "invalidLines": invalid})

        sess, s_last, s_calls = emit_session(
            sid=sid,
            title=title,
            tool="fx",
            billing="api",
            calls_data=calls_data,
            prices=prices,
            add_call=add_call,
        )
        if sess:
            seen_sids.add(sid_raw)
            sessions_list.append(sess)
            total_calls += s_calls
            if s_last and (not last_date or s_last > last_date):
                last_date = s_last

    # Legacy per-session aggregate usage-v2.json fallback
    for fp in discover_files(roots, ("usage-v2.json",)):
        sid_raw = fp.parent.name
        if sid_raw in seen_sids:
            continue
        try:
            obj = json.loads(fp.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(obj, dict):
            continue
        entries = obj.get("models") if isinstance(obj.get("models"), dict) else {str(obj.get("model") or "unknown"): obj}
        calls_data = []
        for raw_m, u in entries.items():
            if not isinstance(u, dict):
                continue
            usage = u.get("usage") if isinstance(u.get("usage"), dict) else u
            inp, cr, cw, reas, ans = extract_usage_tokens(usage)
            if inp + cr + cw + reas + ans <= 0:
                continue
            calls_data.append({
                "model": normalize_model_id(raw_m),
                "level": normalize_level(u.get("reasoning_effort")),
                "ts": u.get("timestamp") or obj.get("updated_at"),
                "calls": int(u.get("calls") or 1),
                "in": inp,
                "cr": cr,
                "cw": cw,
                "re": reas,
                "an": ans,
            })
        sess, s_last, s_calls = emit_session(
            sid="fx:" + sid_raw,
            title=str(obj.get("title") or sid_raw[:24]),
            tool="fx",
            billing="api",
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
        "tool": "fx",
        "billing": "api",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

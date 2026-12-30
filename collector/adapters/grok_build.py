"""Grok Build (xAI grok CLI) session adapter (~/.grok/sessions/**/updates.jsonl)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import jsonl_warnings, load_jsonl_dicts
from collector.cache import FileParseCache


def collect_grok_build(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    roots = [home / ".grok" / "sessions"]
    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for fp in discover_files(roots, ("updates.jsonl", "*.jsonl")):
        sid_raw = fp.parent.name if fp.name == "updates.jsonl" else fp.stem
        sid = "grok:" + sid_raw
        title = fp.parent.parent.name if fp.name == "updates.jsonl" and fp.parent.parent.name != "sessions" else sid_raw[:24]
        current_model = "grok-4.7"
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

            params = obj.get("params") if isinstance(obj.get("params"), dict) else obj
            update = params.get("update") if isinstance(params.get("update"), dict) else params
            data = update.get("data") if isinstance(update.get("data"), dict) else update

            raw_m = data.get("model") or update.get("model") or obj.get("model")
            if raw_m:
                current_model = normalize_model_id(str(raw_m))

            # Capture user prompt as session title if available
            if update.get("sessionUpdate") == "user_message" or obj.get("type") == "user":
                txt = data.get("text") or data.get("content")
                if isinstance(txt, str) and txt.strip():
                    title = txt.strip().splitlines()[0][:64]

            usage = data.get("usage") if isinstance(data.get("usage"), dict) else None
            if usage is None and isinstance(obj.get("usage"), dict):
                usage = obj["usage"]
            if not isinstance(usage, dict):
                continue

            inp, cr, cw, reas, ans = extract_usage_tokens(usage)
            if inp + cr + cw + reas + ans <= 0:
                continue

            ts = obj.get("timestamp") or params.get("timestamp") or data.get("timestamp")
            calls_data.append({
                "model": current_model,
                "level": normalize_level(data.get("reasoning_effort") or update.get("reasoning_effort")),
                "ts": ts,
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
            tool="Grok Build",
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
        "tool": "Grok Build",
        "billing": "api",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

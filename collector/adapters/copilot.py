"""GitHub Copilot CLI session-state JSONL adapter (~/.copilot/session-state/)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, env_path, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import jsonl_warnings, load_jsonl_dicts
from collector.cache import FileParseCache


def collect_copilot(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    roots: list[Path] = []
    custom = env_path("COPILOT_HOME")
    if custom:
        roots.append(custom / "session-state")
    roots.append(home / ".copilot" / "session-state")

    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for fp in discover_files(roots, ("events.jsonl", "*.jsonl")):
        sid_raw = fp.parent.name if fp.name == "events.jsonl" else fp.stem
        sid = "copilot:" + sid_raw
        title = sid_raw[:24]
        turn_calls: list[dict[str, Any]] = []
        shutdown_calls: list[dict[str, Any]] = []
        last_ts: Any = None
        current_model = "unknown"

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

            ev_type = str(obj.get("type") or "")
            data = obj.get("data") if isinstance(obj.get("data"), dict) else obj
            ts = obj.get("timestamp") or data.get("timestamp")
            if ts:
                last_ts = ts

            if data.get("model"):
                current_model = normalize_model_id(str(data["model"]))

            if ev_type == "user.message" and title == sid_raw[:24]:
                txt = data.get("content") or data.get("transformedContent") or data.get("message")
                if isinstance(txt, str) and txt.strip():
                    title = txt.strip().splitlines()[0][:64]
                continue

            if ev_type == "session.shutdown" and isinstance(data.get("modelMetrics"), dict):
                for raw_m, m_info in data["modelMetrics"].items():
                    if not isinstance(m_info, dict):
                        continue
                    usage = m_info.get("usage") if isinstance(m_info.get("usage"), dict) else m_info
                    inp, cr, cw, reas, ans = extract_usage_tokens(usage)
                    if inp + cr + cw + reas + ans <= 0:
                        continue
                    reqs = m_info.get("requests")
                    n_calls = int(reqs.get("count") or 1) if isinstance(reqs, dict) else int(m_info.get("calls") or 1)
                    shutdown_calls.append({
                        "model": normalize_model_id(str(raw_m)),
                        "level": normalize_level(m_info.get("reasoningEffort")),
                        "ts": ts or last_ts,
                        "calls": max(1, n_calls),
                        "in": inp,
                        "cr": cr,
                        "cw": cw,
                        "re": reas,
                        "an": ans,
                    })
                continue

            # Per-turn usage event (e.g. assistant.usage or assistant.turn_end with usage)
            usage = data.get("usage")
            if ev_type in ("assistant.usage", "assistant.turn_end", "assistant.message") and isinstance(usage, dict):
                inp, cr, cw, reas, ans = extract_usage_tokens(usage)
                if inp + cr + cw + reas + ans > 0:
                    turn_calls.append({
                        "model": normalize_model_id(str(data.get("model") or current_model)),
                        "level": normalize_level(data.get("reasoningEffort") or data.get("effort")),
                        "ts": ts or last_ts,
                        "in": inp,
                        "cr": cr,
                        "cw": cw,
                        "re": reas,
                        "an": ans,
                    })

        # Prefer granular per-turn events if present; otherwise use session.shutdown modelMetrics (no double-count!)
        if isinstance(cached, dict) and isinstance(cached.get("calls"), list):
            chosen = cached["calls"]
        else:
            chosen = turn_calls if turn_calls else shutdown_calls
            if cache:
                cache.set(fp, {"title": title, "calls": chosen, "invalidLines": invalid})
        sess, s_last, s_calls = emit_session(
            sid=sid,
            title=title,
            tool="GitHub Copilot",
            billing="subscription",
            calls_data=chosen,
            prices=prices,
            add_call=add_call,
        )
        if sess:
            sessions_list.append(sess)
            total_calls += s_calls
            if s_last and (not last_date or s_last > last_date):
                last_date = s_last

    return sessions_list, {
        "tool": "GitHub Copilot",
        "billing": "subscription",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

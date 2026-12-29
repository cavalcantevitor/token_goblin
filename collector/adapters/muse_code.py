"""Muse Code (Meta) JSONL session adapter (~/.local/share/muse/sessions/)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, env_path, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import count_invalid_jsonl_file, jsonl_warnings


def collect_muse_code(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    roots: list[Path] = []
    xdg = env_path("XDG_DATA_HOME")
    if xdg:
        roots.append(xdg / "muse" / "sessions")
    roots.extend([
        home / ".local" / "share" / "muse" / "sessions",
        home / "Library" / "Application Support" / "muse" / "sessions",
        home / ".muse" / "sessions",
    ])

    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for fp in discover_files(roots, ("session.jsonl", "*.jsonl")):
        invalid_jsonl += count_invalid_jsonl_file(fp)
        sid_raw = fp.parent.name if fp.name == "session.jsonl" else fp.stem
        sid = "muse:" + sid_raw
        title = sid_raw[:24]
        current_model = "muse-spark"
        calls_data: list[dict[str, Any]] = []

        with fp.open(encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                try:
                    obj = json.loads(line)
                except Exception:
                    continue
                if not isinstance(obj, dict):
                    continue

                payload = obj.get("payload") if isinstance(obj.get("payload"), dict) else obj
                if payload.get("model"):
                    current_model = normalize_model_id(str(payload["model"]))
                elif obj.get("model"):
                    current_model = normalize_model_id(str(obj["model"]))

                if (obj.get("role") == "user" or obj.get("type") == "user_message") and title == sid_raw[:24]:
                    txt = payload.get("content") or payload.get("text")
                    if isinstance(txt, str) and txt.strip():
                        title = txt.strip().splitlines()[0][:64]

                usage = payload.get("usage") if isinstance(payload.get("usage"), dict) else obj.get("usage")
                if not isinstance(usage, dict):
                    continue
                inp, cr, cw, reas, ans = extract_usage_tokens(usage)
                if inp + cr + cw + reas + ans <= 0:
                    continue

                calls_data.append({
                    "model": current_model,
                    "level": normalize_level(payload.get("reasoning_effort") or obj.get("reasoning_effort")),
                    "ts": obj.get("timestamp") or payload.get("timestamp"),
                    "in": inp,
                    "cr": cr,
                    "cw": cw,
                    "re": reas,
                    "an": ans,
                })

        sess, s_last, s_calls = emit_session(
            sid=sid,
            title=title,
            tool="Muse Code",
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
        "tool": "Muse Code",
        "billing": "api",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

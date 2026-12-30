"""Pi coding agent JSONL adapter (~/.pi/agent/sessions/**/*.jsonl)."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, env_path, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import jsonl_warnings, load_jsonl_dicts
from collector.cache import FileParseCache


def _clean_workspace_name(fp: Path) -> str:
    parent = fp.parent.name.strip("-")
    parts = [p for p in parent.split("-") if p]
    return parts[-1] if parts else fp.stem[:24]


def collect_pi(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    roots: list[Path] = []
    custom = env_path("PI_CODING_AGENT_DIR")
    if custom:
        roots.append(custom / "sessions")
    roots.append(home / ".pi" / "agent" / "sessions")

    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for fp in discover_files(roots, ("*.jsonl",)):
        sid = "pi:" + fp.stem
        title = _clean_workspace_name(fp)
        current_model = "unknown"
        current_level = "default"
        calls_data: list[dict[str, Any]] = []
        cached = cache.get(fp) if cache else None
        if isinstance(cached, dict) and isinstance(cached.get("calls"), list):
            invalid_jsonl += int(cached.get("invalidLines") or 0)
            title = str(cached.get("title") or title)
            calls_data = cached["calls"]
            rows = []
        else:
            rows, invalid = load_jsonl_dicts(fp)
            invalid_jsonl += invalid

        for obj in rows:

            entry_type = str(obj.get("type") or "")
            if entry_type == "model_change" and obj.get("modelId"):
                current_model = normalize_model_id(str(obj["modelId"]))
                continue
            if entry_type == "thinking_level_change" and obj.get("thinkingLevel"):
                current_level = normalize_level(obj["thinkingLevel"])
                continue

            msg = obj.get("message") if isinstance(obj.get("message"), dict) else obj
            role = msg.get("role") or obj.get("role")
            if role == "user" and title == _clean_workspace_name(fp):
                content = msg.get("content")
                if isinstance(content, str) and content.strip():
                    title = content.strip().splitlines()[0][:64]
                elif isinstance(content, list):
                    for blk in content:
                        if isinstance(blk, dict) and blk.get("type") == "text" and blk.get("text"):
                            title = str(blk["text"]).strip().splitlines()[0][:64]
                            break
                continue

            if role != "assistant":
                continue
            usage = msg.get("usage") or obj.get("usage")
            if not isinstance(usage, dict):
                continue
            inp, cr, cw, reas, ans = extract_usage_tokens(usage)
            if inp + cr + cw + reas + ans <= 0:
                continue

            raw_model = msg.get("model") or obj.get("model") or current_model
            model = normalize_model_id(str(raw_model))
            level = normalize_level(
                msg.get("thinkingLevel") or msg.get("reasoningEffort") or obj.get("thinkingLevel") or current_level
            )
            ts = msg.get("timestamp") or obj.get("timestamp")
            calls_data.append({
                "model": model,
                "level": level,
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
            tool="Pi",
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
        "tool": "Pi",
        "billing": "api",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

"""Agent Client Protocol (ACP) JSONL session adapter (~/.acp/sessions/, $ACP_SESSIONS_DIR)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

from collector.adapters._common import discover_files, emit_session, env_path, extract_usage_tokens, normalize_level
from collector.pricing import normalize_model_id
from collector.adapters._common import jsonl_warnings, load_jsonl_dicts
from collector.cache import FileParseCache


def collect_acp(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    roots: list[Path] = []
    custom = env_path("ACP_SESSIONS_DIR")
    if custom:
        roots.append(custom)
    xdg = env_path("XDG_DATA_HOME")
    if xdg:
        roots.append(xdg / "acp" / "sessions")
    roots.extend([
        home / ".acp" / "sessions",
        home / ".local" / "share" / "acp" / "sessions",
        home / ".config" / "zed" / "acp",
    ])

    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for fp in discover_files(roots, ("*.jsonl",)):
        sid = "acp:" + fp.stem
        title = fp.stem[:24]
        agent_name: str | None = None
        current_model = "unknown"
        calls_data: list[dict[str, Any]] = []

        cached = cache.get(fp) if cache else None
        if isinstance(cached, dict) and isinstance(cached.get("calls"), list):
            invalid_jsonl += int(cached.get("invalidLines") or 0)
            if cached.get("title"):
                title = str(cached["title"])
            calls_data = cached["calls"]
            if cached.get("agent"):
                agent_name = str(cached["agent"])
            rows = []
        else:
            rows, invalid = load_jsonl_dicts(fp)
            invalid_jsonl += invalid
            calls_data = []

        for obj in rows:

            method = str(obj.get("method") or "")
            params = obj.get("params") if isinstance(obj.get("params"), dict) else {}
            result = obj.get("result") if isinstance(obj.get("result"), dict) else {}

            # Identify ACP provider / agent name if initialized
            if isinstance(result.get("agentInfo"), dict) and result["agentInfo"].get("name"):
                agent_name = str(result["agentInfo"]["name"]).strip()
            if obj.get("agent") and not agent_name:
                agent_name = str(obj["agent"]).strip()

            # Track model from session/new, session/set_model, or update metadata
            for src_d in (params, result, obj):
                if isinstance(src_d, dict) and src_d.get("modelId"):
                    current_model = normalize_model_id(str(src_d["modelId"]))
                elif isinstance(src_d, dict) and src_d.get("model"):
                    current_model = normalize_model_id(str(src_d["model"]))

            # Extract usage from JSON-RPC PromptResponse.usage or session/update usage_update
            usage: dict[str, Any] | None = None
            if isinstance(result.get("usage"), dict):
                usage = result["usage"]
            elif method == "session/update":
                upd = params.get("update") if isinstance(params.get("update"), dict) else params
                if upd.get("sessionUpdate") == "usage_update" and isinstance(upd.get("usage"), dict):
                    usage = upd["usage"]
            elif isinstance(obj.get("usage"), dict):
                usage = obj["usage"]

            if not isinstance(usage, dict):
                continue
            inp, cr, cw, reas, ans = extract_usage_tokens(usage)
            if inp + cr + cw + reas + ans <= 0:
                continue

            calls_data.append({
                "model": current_model,
                "level": normalize_level(result.get("reasoningEffort") or params.get("reasoningEffort")),
                "ts": obj.get("timestamp") or params.get("timestamp") or result.get("timestamp"),
                "in": inp,
                "cr": cr,
                "cw": cw,
                "re": reas,
                "an": ans,
            })

        if cache and not (isinstance(cached, dict) and isinstance(cached.get("calls"), list)):
            cache.set(fp, {"title": title, "calls": calls_data, "invalidLines": invalid, "agent": agent_name})

        tool_label = f"ACP ({agent_name})" if agent_name else "ACP"
        sess, s_last, s_calls = emit_session(
            sid=sid,
            title=title,
            tool=tool_label,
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
        "tool": "ACP",
        "billing": "api",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }

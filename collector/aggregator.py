"""Central aggregator assembling Schema v2 payload from all adapters."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from collector.adapters.acp import collect_acp
from collector.adapters.antigravity import collect_antigravity
from collector.adapters.claude_code import collect_claude_code
from collector.adapters.codex import collect_codex
from collector.adapters.copilot import collect_copilot
from collector.adapters.fx import collect_fx
from collector.adapters.grok_build import collect_grok_build
from collector.adapters.hermes import collect_hermes
from collector.adapters.kiro import collect_kiro
from collector.adapters.muse_code import collect_muse_code
from collector.adapters.opencode import collect_opencode
from collector.adapters.pi import collect_pi
from collector.cache import DEFAULT_CACHE_PATH, FileParseCache
from collector.pricing import HOME, ZERO_PRICING, call_cost, ctx_bucket, load_pricing


def _merge_top_and_recent_sessions(sessions_list: list[dict[str, Any]], limit_each: int = 80) -> list[dict[str, Any]]:
    """Keep union of top-cost sessions and most-recent sessions so daily views never lose today's activity."""
    by_cost = sorted(sessions_list, key=lambda x: (-x.get("cost", 0.0), x.get("date", "")))[:limit_each]
    by_recent = sorted(
        sessions_list,
        key=lambda x: (x.get("date", ""), x.get("hour") if x.get("hour") is not None else -1, x.get("cost", 0.0)),
        reverse=True,
    )[:limit_each]
    merged: dict[str, dict[str, Any]] = {}
    for s in by_cost + by_recent:
        sid = s.get("id") or f"{s.get('tool')}:{s.get('date')}:{s.get('title')}"
        if sid not in merged:
            merged[sid] = s
    return sorted(merged.values(), key=lambda x: (-x.get("cost", 0.0), x.get("date", "")))


def extract_all(
    home: Path = HOME,
    anonymize: bool = False,
    custom_pricing: Path | None = None,
    use_cache: bool = True,
    cache_path: Path | None = None,
) -> dict[str, Any]:
    prices = load_pricing(home, custom_pricing=custom_pricing)
    resolved_cache_path = cache_path if cache_path is not None else (
        DEFAULT_CACHE_PATH if home == HOME else home / ".cache" / "token-goblin" / "parse_cache.v1.json"
    )
    parse_cache = FileParseCache(path=resolved_cache_path, enabled=use_cache)

    rows: dict[tuple[str, str, str, str, str, str], dict[str, Any]] = defaultdict(
        lambda: {
            "input": 0, "cacheHit": 0, "cacheWrite": 0, "reasoning": 0, "answer": 0,
            "calls": 0, "sessions": set(), "longCalls": 0, "longExtraCost": 0.0,
            "ctxBuckets": {
                "<50k": 0,
                "50k-150k": 0,
                "150k-200k": 0,
                "200k-300k": 0,
                "300k-500k": 0,
                "500k-1M": 0,
                ">1M": 0,
            },
        }
    )
    hourly_rows: dict[tuple[str, int, str, str, str, str], dict[str, Any]] = defaultdict(
        lambda: {
            "input": 0, "cacheHit": 0, "cacheWrite": 0, "reasoning": 0, "answer": 0,
            "calls": 0, "cost": 0.0,
        }
    )

    def add_call(
        month: str,
        model: str,
        level: str,
        tool: str,
        billing: str,
        sid: str,
        inp: int,
        cr: int,
        cw: int,
        reas: int,
        ans: int,
        date_str: str | None = None,
        hour: int | None = None,
    ) -> float:
        day = date_str if (date_str and len(date_str) == 10) else f"{month}-01"
        r = rows[(day, month, model, level, tool, billing)]
        r["input"] += inp
        r["cacheHit"] += cr
        r["cacheWrite"] += cw
        r["reasoning"] += reas
        r["answer"] += ans
        r["calls"] += 1
        r["sessions"].add(sid)
        prompt = inp + cr + cw
        if prompt > 0:
            r["ctxBuckets"][ctx_bucket(prompt)] += 1
        token_total = inp + cr + cw + reas + ans
        if billing != "free" and model != "big-pickle" and model not in prices and token_total > 0:
            unpriced_by_tool[tool].add(model)
        p = prices.get(model, ZERO_PRICING)
        base_c, extra, is_long = call_cost(p, inp, cr, cw, reas, ans)
        if is_long:
            r["longCalls"] += 1
            r["longExtraCost"] += extra
        if hour is not None and 0 <= hour <= 23:
            hr = hourly_rows[(day, hour, tool, model, level, billing)]
            hr["input"] += inp
            hr["cacheHit"] += cr
            hr["cacheWrite"] += cw
            hr["reasoning"] += reas
            hr["answer"] += ans
            hr["calls"] += 1
            hr["cost"] += base_c + extra
        return extra

    sessions_list: list[dict[str, Any]] = []
    sources_status: list[dict[str, Any]] = []
    unpriced_by_tool: dict[str, set[str]] = defaultdict(set)

    def failed_status(tool: str, billing: str) -> dict[str, Any]:
        return {
            "tool": tool,
            "billing": billing,
            "lastActivityAt": None,
            "sessions": 0,
            "calls": 0,
            "warnings": [f"collector-failed:{tool}"],
        }

    def run_pair(tool: str, billing: str, fn: Any, *args: Any, **kwargs: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        try:
            return fn(*args, **kwargs)
        except Exception:
            return [], failed_status(tool, billing)

    codex_sess, codex_st = run_pair("Codex", "subscription", collect_codex, home, prices, add_call, cache=parse_cache)
    sessions_list.extend(codex_sess)
    sources_status.append(codex_st)

    ag_sess, ag_st = run_pair("Antigravity", "subscription", collect_antigravity, home, prices, add_call)
    sessions_list.extend(ag_sess)
    sources_status.append(ag_st)

    try:
        hermes_sess, hermes_audit, hermes_st = collect_hermes(home, prices, add_call)
    except Exception:
        hermes_sess, hermes_st = [], failed_status("Hermes", "api")
        hermes_audit = {
            "totals": {
                "chatCost": 0.0,
                "backgroundCost": 0.0,
                "totalCost": 0.0,
                "sessions": 0,
                "userTurns": 0,
                "apiCalls": 0,
                "toolCalls": 0,
                "compactions": 0,
            },
            "tasks": [],
            "systemPrompt": {
                "versions": 0,
                "avgChars": 0,
                "minChars": 0,
                "maxChars": 0,
                "estAvgTokens": 0,
                "estMaxTokens": 0,
            },
            "sources": [],
            "sessions": [],
            "tools": [],
            "hourly": [],
        }
    sessions_list.extend(hermes_sess)
    sources_status.append(hermes_st)

    oc_sess, oc_st = run_pair("OpenCode", "free", collect_opencode, home, prices, add_call)
    sessions_list.extend(oc_sess)
    sources_status.append(oc_st)

    cc_sess, cc_st = run_pair("Claude Code", "subscription", collect_claude_code, home, prices, add_call, cache=parse_cache)
    sessions_list.extend(cc_sess)
    sources_status.append(cc_st)

    for tool, billing, collector_fn in (
        ("Pi", "api", collect_pi),
        ("GitHub Copilot", "subscription", collect_copilot),
        ("Kiro", "subscription", collect_kiro),
        ("Grok Build", "api", collect_grok_build),
        ("Muse Code", "api", collect_muse_code),
        ("fx", "api", collect_fx),
        ("ACP", "api", collect_acp),
    ):
        extra_sess, extra_st = run_pair(tool, billing, collector_fn, home, prices, add_call)
        sessions_list.extend(extra_sess)
        if extra_st["sessions"] > 0 or extra_st["calls"] > 0 or extra_st["warnings"]:
            sources_status.append(extra_st)

    for status in sources_status:
        missing = sorted(unpriced_by_tool.get(status.get("tool"), set()))
        for model in missing:
            code = f"unpriced-model:{model}"
            if code not in status.setdefault("warnings", []):
                status["warnings"].append(code)

    parse_cache.save()

    invalid_tools = {
        tool
        for (day, _month, _model, _level, tool, _billing) in rows
        if day == "1970-01-01"
    }
    for status in sources_status:
        if status.get("tool") in invalid_tools and "invalid-timestamp" not in status.get("warnings", []):
            status.setdefault("warnings", []).append("invalid-timestamp")

    records: list[dict[str, Any]] = []
    for (day, month, model, level, tool, billing), r in sorted(rows.items()):
        p = prices.get(model, ZERO_PRICING)
        records.append({
            "date": day,
            "month": month,
            "model": model,
            "level": level,
            "tool": tool,
            "billing": billing,
            "calls": r["calls"],
            "sessions": len(r["sessions"]),
            "longCalls": r["longCalls"],
            "longExtraCost": round(r["longExtraCost"], 6),
            "ctxBuckets": r["ctxBuckets"],
            "tokens": {
                "input": r["input"],
                "cacheHit": r["cacheHit"],
                "cacheWrite": r["cacheWrite"],
                "reasoning": r["reasoning"],
                "answer": r["answer"],
            },
            "pricing": {
                "input": p["input"],
                "output": p["output"],
                "cache_read": p["cache_read"],
                "cache_write": p["cache_write"],
                "long_threshold": p["long_threshold"],
            },
        })

    hourly: list[dict[str, Any]] = []
    for (day, hour, tool, model, level, billing), hr in sorted(hourly_rows.items()):
        hourly.append({
            "date": day,
            "hour": hour,
            "tool": tool,
            "model": model,
            "level": level,
            "billing": billing,
            "calls": hr["calls"],
            "tokens": {
                "input": hr["input"],
                "cacheHit": hr["cacheHit"],
                "cacheWrite": hr["cacheWrite"],
                "reasoning": hr["reasoning"],
                "answer": hr["answer"],
            },
            "cost": round(hr["cost"], 6),
        })

    merged_sessions = _merge_top_and_recent_sessions(sessions_list, limit_each=80)

    if anonymize:
        for idx, s in enumerate(merged_sessions, 1):
            s["title"] = f"{s['tool']} #{idx:02d}"
            if s.get("project"):
                s["project"] = f"project-{idx:02d}"
        for idx, s in enumerate(hermes_audit["sessions"], 1):
            s["title"] = f"Hermes #{idx:02d}"

    return {
        "schemaVersion": 2,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "sourcesStatus": sources_status,
        "records": records,
        "sessions": merged_sessions,
        "hourly": hourly,
        "hermes": hermes_audit,
        "pricing": {m: dict(p) for m, p in prices.items()},
    }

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
from collector.pricing import HOME, ZERO_PRICING, call_cost, ctx_bucket, load_pricing


def extract_all(
    home: Path = HOME,
    anonymize: bool = False,
    custom_pricing: Path | None = None,
) -> dict[str, Any]:
    prices = load_pricing(home, custom_pricing=custom_pricing)

    rows: dict[tuple[str, str, str, str, str, str], dict[str, Any]] = defaultdict(
        lambda: {
            "input": 0, "cacheHit": 0, "cacheWrite": 0, "reasoning": 0, "answer": 0,
            "calls": 0, "sessions": set(), "longCalls": 0, "longExtraCost": 0.0,
            "ctxBuckets": {"<50k": 0, "50k-150k": 0, "150k-200k": 0, ">200k": 0},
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
        p = prices.get(model, ZERO_PRICING)
        _, extra, is_long = call_cost(p, inp, cr, cw, reas, ans)
        if is_long:
            r["longCalls"] += 1
            r["longExtraCost"] += extra
        return extra

    sessions_list: list[dict[str, Any]] = []
    sources_status: list[dict[str, Any]] = []

    codex_sess, codex_st = collect_codex(home, prices, add_call)
    sessions_list.extend(codex_sess)
    sources_status.append(codex_st)

    ag_sess, ag_st = collect_antigravity(home, prices, add_call)
    sessions_list.extend(ag_sess)
    sources_status.append(ag_st)

    hermes_sess, hermes_audit, hermes_st = collect_hermes(home, prices, add_call)
    sessions_list.extend(hermes_sess)
    sources_status.append(hermes_st)

    oc_sess, oc_st = collect_opencode(home, prices, add_call)
    sessions_list.extend(oc_sess)
    sources_status.append(oc_st)

    cc_sess, cc_st = collect_claude_code(home, prices, add_call)
    sessions_list.extend(cc_sess)
    sources_status.append(cc_st)

    for collector_fn in (
        collect_pi,
        collect_copilot,
        collect_kiro,
        collect_grok_build,
        collect_muse_code,
        collect_fx,
        collect_acp,
    ):
        extra_sess, extra_st = collector_fn(home, prices, add_call)
        sessions_list.extend(extra_sess)
        if extra_st["sessions"] > 0 or extra_st["calls"] > 0 or extra_st["warnings"]:
            sources_status.append(extra_st)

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

    sessions_list.sort(key=lambda x: -x["cost"])
    top_sessions = sessions_list[:80]

    if anonymize:
        for idx, s in enumerate(top_sessions, 1):
            s["title"] = f"{s['tool']} #{idx:02d}"
        for idx, s in enumerate(hermes_audit["sessions"], 1):
            s["title"] = f"Hermes #{idx:02d}"

    return {
        "schemaVersion": 2,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "sourcesStatus": sources_status,
        "records": records,
        "sessions": top_sessions,
        "hermes": hermes_audit,
        "pricing": {m: dict(p) for m, p in prices.items()},
    }

"""Shared parsing & session-building helpers for JSONL/SQLite harness adapters."""

from __future__ import annotations

import json
import os
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable

from collector.pricing import ZERO_PRICING, call_cost, ts_to_month_date


def load_jsonl_dicts(fp: Path) -> tuple[list[dict[str, Any]], int]:
    """Parse JSONL once. Blank lines are ignored. Invalid JSON lines are counted, not returned."""
    rows: list[dict[str, Any]] = []
    invalid = 0
    try:
        with fp.open(encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                if not line.strip():
                    continue
                try:
                    obj = json.loads(line)
                except Exception:
                    invalid += 1
                    continue
                if isinstance(obj, dict):
                    rows.append(obj)
    except Exception:
        return rows, invalid
    return rows, invalid


def count_invalid_jsonl_file(fp: Path) -> int:
    invalid = 0
    try:
        with fp.open(encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                if not line.strip():
                    continue
                try:
                    json.loads(line)
                except Exception:
                    invalid += 1
    except Exception:
        return invalid
    return invalid


def jsonl_warnings(invalid: int, existing: list[str] | None = None) -> list[str]:
    warnings = list(existing or [])
    if invalid:
        warnings.append(f"invalid-jsonl:{invalid}")
    return warnings


def discover_files(roots: list[Path], patterns: tuple[str, ...] = ("*.jsonl",)) -> list[Path]:
    seen: set[Path] = set()
    files: list[Path] = []
    for root in roots:
        if not root.exists():
            continue
        for pat in patterns:
            for p in sorted(root.rglob(pat)):
                if not p.is_file():
                    continue
                try:
                    resolved = p.resolve()
                except Exception:
                    resolved = p
                if resolved not in seen:
                    seen.add(resolved)
                    files.append(p)
    return files


def normalize_level(raw: Any) -> str:
    if not raw:
        return "default"
    s = str(raw).strip().lower()
    if s in ("none", "off", "disabled", "minimal"):
        return "none"
    if s in ("low", "medium", "high", "xhigh"):
        return s
    if s in ("max", "very_high", "extra_high"):
        return "xhigh"
    if s in ("thinking", "enabled", "on", "true"):
        return "high"
    return "default"


def _first_int(d: dict[str, Any], *keys: str) -> int:
    for k in keys:
        v = d.get(k)
        if v is not None and not isinstance(v, bool):
            try:
                return max(0, int(v))
            except (ValueError, TypeError):
                pass
    return 0


def extract_usage_tokens(usage: dict[str, Any]) -> tuple[int, int, int, int, int]:
    """Return (input, cacheHit, cacheWrite, reasoning, answer) safely avoiding double-counts."""
    if not isinstance(usage, dict):
        return 0, 0, 0, 0, 0

    cr = _first_int(
        usage,
        "cache_read_input_tokens",
        "cacheRead",
        "cacheReadTokens",
        "cached_input_tokens",
        "cached_tokens",
        "CacheRead",
        "cache_read_tokens",
    )
    if cr == 0 and isinstance(usage.get("prompt_tokens_details"), dict):
        cr = _first_int(usage["prompt_tokens_details"], "cached_tokens")
    if cr == 0 and isinstance(usage.get("input_tokens_details"), dict):
        cr = _first_int(usage["input_tokens_details"], "cached_tokens")

    cw = _first_int(
        usage,
        "cache_creation_input_tokens",
        "cacheWrite",
        "cacheWriteTokens",
        "cache_write_tokens",
        "CacheWrite",
    )

    raw_in = _first_int(
        usage,
        "input_tokens",
        "inputTokens",
        "input",
        "prompt_tokens",
        "promptTokens",
        "uncached_input_tokens",
    )
    # OpenAI-style prompt_tokens / cached_input_tokens often include cached tokens inside raw_in
    if (
        ("prompt_tokens" in usage or "cached_input_tokens" in usage or "prompt_tokens_details" in usage)
        and "cache_read_input_tokens" not in usage
        and "cacheRead" not in usage
        and raw_in >= cr
    ):
        inp = max(0, raw_in - cr)
    else:
        inp = raw_in

    reas = _first_int(
        usage,
        "reasoning_output_tokens",
        "reasoning_tokens",
        "reasoningTokens",
        "thinking_tokens",
        "thinkingTokens",
        "reasoning",
    )
    if reas == 0 and isinstance(usage.get("completion_tokens_details"), dict):
        reas = _first_int(usage["completion_tokens_details"], "reasoning_tokens")
    if reas == 0 and isinstance(usage.get("output_tokens_details"), dict):
        reas = _first_int(usage["output_tokens_details"], "reasoning_tokens")

    raw_out = _first_int(
        usage,
        "output_tokens",
        "outputTokens",
        "output",
        "completion_tokens",
        "completionTokens",
    )
    # If output_tokens already includes reasoning_tokens, split cleanly without double counting
    if raw_out >= reas and reas > 0 and "answer_tokens" not in usage:
        ans = max(0, raw_out - reas)
    else:
        ans = _first_int(usage, "answer_tokens", "answer") or raw_out

    return inp, cr, cw, reas, ans


def emit_session(
    *,
    sid: str,
    title: str,
    tool: str,
    billing: str,
    calls_data: list[dict[str, Any]],
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
) -> tuple[dict[str, Any] | None, str | None, int]:
    """Emit per-call records via add_call and assemble a Schema v2 SessionItem."""
    if not calls_data:
        return None, None, 0

    sess_acc: dict[tuple[str, str], dict[str, Any]] = defaultdict(
        lambda: {"in": 0, "cr": 0, "cw": 0, "re": 0, "an": 0, "calls": 0, "maxP": 0, "extra": 0.0}
    )
    sess_date = ""
    sess_month = ""
    last_date: str | None = None
    total_calls = 0

    for rec in calls_data:
        inp, cr, cw, reas, ans = rec["in"], rec["cr"], rec["cw"], rec["re"], rec["an"]
        if inp + cr + cw + reas + ans <= 0:
            continue
        month, date_str = ts_to_month_date(rec.get("ts"))
        if not sess_date or date_str > sess_date:
            sess_date = date_str
            sess_month = month
        if not last_date or date_str > last_date:
            last_date = date_str

        model = rec["model"]
        level = rec.get("level") or "default"
        n_calls = max(1, int(rec.get("calls") or 1))

        extra = add_call(month, model, level, tool, billing, sid, inp, cr, cw, reas, ans, date_str)
        if n_calls > 1:
            for _ in range(n_calls - 1):
                add_call(month, model, level, tool, billing, sid, 0, 0, 0, 0, 0, date_str)
        total_calls += n_calls

        sa = sess_acc[(model, level)]
        sa["in"] += inp
        sa["cr"] += cr
        sa["cw"] += cw
        sa["re"] += reas
        sa["an"] += ans
        sa["calls"] += n_calls
        sa["maxP"] = max(sa["maxP"], inp + cr + cw)
        sa["extra"] += extra

    if not sess_acc:
        return None, None, 0

    dom = max(sess_acc.items(), key=lambda kv: kv[1]["in"] + kv[1]["cr"] + kv[1]["cw"] + kv[1]["re"] + kv[1]["an"])
    tot_in = sum(v["in"] for v in sess_acc.values())
    tot_cr = sum(v["cr"] for v in sess_acc.values())
    tot_cw = sum(v["cw"] for v in sess_acc.values())
    tot_re = sum(v["re"] for v in sess_acc.values())
    tot_an = sum(v["an"] for v in sess_acc.values())
    tot_calls = sum(v["calls"] for v in sess_acc.values())
    max_p = max(v["maxP"] for v in sess_acc.values())
    tot_extra = sum(v["extra"] for v in sess_acc.values())
    cost_base = sum(
        call_cost(prices.get(m, ZERO_PRICING), v["in"], v["cr"], v["cw"], v["re"], v["an"])[0]
        for (m, _), v in sess_acc.items()
    )

    sess_item = {
        "id": sid,
        "title": (title or sid)[:72],
        "date": sess_date or "2026-06-01",
        "month": sess_month or "2026-06",
        "tool": tool,
        "billing": billing,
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
    }
    return sess_item, last_date, total_calls


def env_path(var_name: str) -> Path | None:
    val = os.environ.get(var_name, "").strip()
    return Path(val).expanduser() if val else None

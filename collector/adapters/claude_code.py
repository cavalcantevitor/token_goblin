"""Claude Code JSONL session adapter (~/.claude/projects & ~/.config/claude/projects)."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable

from collector.cache import FileParseCache
from collector.pricing import ZERO_PRICING, call_cost, normalize_model_id, ts_to_month_date_hour
from collector.adapters._common import jsonl_warnings


def _discover_claude_files(home: Path) -> list[Path]:
    roots = [
        home / ".claude" / "projects",
        home / ".config" / "claude" / "projects",
    ]
    seen: set[Path] = set()
    files: list[Path] = []
    for root in roots:
        if not root.exists():
            continue
        for p in sorted(root.rglob("*.jsonl")):
            resolved = p.resolve()
            if resolved not in seen:
                seen.add(resolved)
                files.append(p)
    return files


def _clean_project_label(path: Path) -> str:
    folder = path.parent.name
    # Claude Code encodes paths like "-Users-alice-dev-myapp"
    parts = [seg for seg in folder.split("-") if seg]
    return parts[-1] if parts else path.stem[:20]


def _parse_claude_file(fp: Path) -> dict[str, Any]:
    # Deduplicate streaming usage chunks by requestId/message.id, keeping the final highest-token record
    deduped: dict[str, dict[str, Any]] = {}
    seq = 0
    invalid_lines = 0
    with fp.open(encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except Exception:
                invalid_lines += 1
                continue
            if obj.get("type") != "assistant":
                continue
            msg = obj.get("message")
            if not isinstance(msg, dict):
                continue
            usage = msg.get("usage")
            if not isinstance(usage, dict):
                continue
            inp = int(usage.get("input_tokens") or 0)
            cr = int(usage.get("cache_read_input_tokens") or 0)
            cw = int(usage.get("cache_creation_input_tokens") or 0)
            out = int(usage.get("output_tokens") or 0)
            if inp + cr + cw + out <= 0:
                continue

            raw_model = str(msg.get("model") or obj.get("model") or "unknown")
            if raw_model == "<synthetic>":
                continue
            model = normalize_model_id(raw_model)
            req_key = str(obj.get("requestId") or msg.get("id") or f"seq:{seq}")
            seq += 1

            content = msg.get("content")
            has_thinking = isinstance(content, list) and any(
                isinstance(b, dict) and b.get("type") == "thinking" for b in content
            )
            level = "high" if has_thinking else "default"

            prev = deduped.get(req_key)
            if not prev or (inp + cr + cw + out) >= (prev["in"] + prev["cr"] + prev["cw"] + prev["out"]):
                month, date_str, hour = ts_to_month_date_hour(obj.get("timestamp"))
                deduped[req_key] = {
                    "model": model,
                    "level": level,
                    "month": month,
                    "date": date_str,
                    "hour": hour,
                    "in": inp,
                    "cr": cr,
                    "cw": cw,
                    "out": out,
                }
    return {"records": list(deduped.values()), "invalidLines": invalid_lines}


def collect_claude_code(
    home: Path,
    prices: dict[str, dict[str, Any]],
    add_call: Callable[..., float],
    cache: FileParseCache | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    sessions_list: list[dict[str, Any]] = []
    last_date: str | None = None
    total_calls = 0
    invalid_jsonl = 0

    for fp in _discover_claude_files(home):
        sid = "claude:" + fp.stem
        project = _clean_project_label(fp)

        cached = cache.get(fp) if cache else None
        if cached is None:
            parsed = _parse_claude_file(fp)
            if cache:
                cache.set(fp, parsed)
        elif isinstance(cached, list):
            parsed = {"records": cached, "invalidLines": 0}
        else:
            parsed = cached

        invalid_jsonl += int(parsed.get("invalidLines") or 0)
        records = parsed.get("records") or []

        if not records:
            continue

        sess_acc: dict[tuple[str, str], dict[str, Any]] = defaultdict(
            lambda: {"in": 0, "cr": 0, "cw": 0, "re": 0, "an": 0, "calls": 0, "maxP": 0, "extra": 0.0}
        )
        sess_date = ""
        sess_month = ""
        sess_hour: int | None = None

        for rec in records:
            month = rec["month"]
            date_str = rec["date"]
            hour = rec.get("hour")
            if not sess_date or date_str > sess_date:
                sess_date = date_str
                sess_month = month
                sess_hour = hour
            if not last_date or date_str > last_date:
                last_date = date_str

            extra = add_call(
                month,
                rec["model"],
                rec["level"],
                "Claude Code",
                "subscription",
                sid,
                rec["in"],
                rec["cr"],
                rec["cw"],
                0,
                rec["out"],
                date_str,
                hour,
            )
            total_calls += 1
            sa = sess_acc[(rec["model"], rec["level"])]
            sa["in"] += rec["in"]
            sa["cr"] += rec["cr"]
            sa["cw"] += rec["cw"]
            sa["an"] += rec["out"]
            sa["calls"] += 1
            sa["maxP"] = max(sa["maxP"], rec["in"] + rec["cr"] + rec["cw"])
            sa["extra"] += extra

        dom = max(sess_acc.items(), key=lambda kv: kv[1]["in"] + kv[1]["cr"] + kv[1]["cw"] + kv[1]["an"])
        tot_in = sum(v["in"] for v in sess_acc.values())
        tot_cr = sum(v["cr"] for v in sess_acc.values())
        tot_cw = sum(v["cw"] for v in sess_acc.values())
        tot_an = sum(v["an"] for v in sess_acc.values())
        tot_calls = sum(v["calls"] for v in sess_acc.values())
        max_p = max(v["maxP"] for v in sess_acc.values())
        tot_extra = sum(v["extra"] for v in sess_acc.values())
        cost_base = sum(
            call_cost(prices.get(m, ZERO_PRICING), v["in"], v["cr"], v["cw"], 0, v["an"])[0]
            for (m, _), v in sess_acc.items()
        )
        sessions_list.append({
            "id": sid,
            "title": project,
            "project": project,
            "date": sess_date or "2026-06-01",
            "month": sess_month or "2026-06",
            "hour": sess_hour,
            "tool": "Claude Code",
            "billing": "subscription",
            "model": dom[0][0],
            "level": dom[0][1],
            "calls": tot_calls,
            "maxPrompt": max_p,
            "tokens": tot_in + tot_cr + tot_cw + tot_an,
            "input": tot_in,
            "cacheHit": tot_cr,
            "cacheWrite": tot_cw,
            "reasoning": 0,
            "answer": tot_an,
            "cost": round(cost_base, 6),
            "longExtraCost": round(tot_extra, 6),
        })

    status = {
        "tool": "Claude Code",
        "billing": "subscription",
        "lastActivityAt": last_date,
        "sessions": len(sessions_list),
        "calls": total_calls,
        "warnings": jsonl_warnings(invalid_jsonl),
    }
    return sessions_list, status

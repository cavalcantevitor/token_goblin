"""Shared exporters (JSON, CSV, Sessions CSV, Standalone HTML), period slicer, and anonymizer."""

from __future__ import annotations

import copy
import csv
import io
import json
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

PACKAGE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = PACKAGE_DIR.parent


def find_singlefile_template() -> Path | None:
    candidates = [
        PROJECT_ROOT / "dist-single" / "index.html",
        PACKAGE_DIR / "_web_single" / "index.html",
    ]
    for p in candidates:
        if p.exists():
            return p
    return None


def inject_standalone(html_path: Path, payload: dict[str, Any]) -> bool:
    if not html_path.exists():
        return False
    blob = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    script_tag = f'<script id="tg-inline-data">window.__TOKEN_GOBLIN_DATA__={blob};</script>'
    html = html_path.read_text(encoding="utf-8")
    updated, n = re.subn(
        r'<script id="tg-inline-data">.*?</script>',
        lambda _: script_tag,
        html,
        flags=re.S,
    )
    if n == 0:
        updated, n = re.subn(
            r"</head>",
            lambda _: f"{script_tag}\n</head>",
            html,
            count=1,
            flags=re.I,
        )
    if n > 0:
        html_path.write_text(updated, encoding="utf-8")
        return True
    return False


def anonymize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(payload)
    for idx, s in enumerate(out.get("sessions", []), 1):
        s["title"] = f"{s.get('tool', 'Session')} #{idx:02d}"
        if s.get("project"):
            s["project"] = f"project-{idx:02d}"
    hermes = out.get("hermes")
    if isinstance(hermes, dict) and isinstance(hermes.get("sessions"), list):
        for idx, s in enumerate(hermes["sessions"], 1):
            s["title"] = f"Hermes #{idx:02d}"
    return out


def _shift_days(ymd: str, delta: int) -> str:
    dt = datetime.strptime(ymd, "%Y-%m-%d").replace(tzinfo=timezone.utc) + timedelta(days=delta)
    return dt.strftime("%Y-%m-%d")


def slice_payload(
    payload: dict[str, Any],
    period: str | None = None,
    since: str | None = None,
    until: str | None = None,
    tools: list[str] | None = None,
    anonymize: bool = False,
) -> dict[str, Any]:
    out = anonymize_payload(payload) if anonymize else copy.deepcopy(payload)
    records = out.get("records", [])
    dates = sorted(r["date"] for r in records if r.get("date") and len(r["date"]) == 10)
    anchor = dates[-1] if dates else None

    eff_since = since
    eff_until = until
    if anchor and period and period != "all":
        if period == "today":
            eff_since = max(eff_since, anchor) if eff_since else anchor
            eff_until = min(eff_until, anchor) if eff_until else anchor
        elif period == "7d":
            s7 = _shift_days(anchor, -6)
            eff_since = max(eff_since, s7) if eff_since else s7
        elif period == "30d":
            s30 = _shift_days(anchor, -29)
            eff_since = max(eff_since, s30) if eff_since else s30
        elif period == "90d":
            s90 = _shift_days(anchor, -89)
            eff_since = max(eff_since, s90) if eff_since else s90
        elif period == "ytd":
            y0 = f"{anchor[:4]}-01-01"
            eff_since = max(eff_since, y0) if eff_since else y0

    tool_set = {t.strip().lower() for t in tools if t.strip()} if tools else None

    def ok_date(month: str, date_str: str | None) -> bool:
        d = date_str if (date_str and len(date_str) == 10) else f"{month}-01"
        if eff_since and d < eff_since:
            return False
        if eff_until and d > eff_until:
            return False
        return True

    def ok_tool(tool: str) -> bool:
        return tool_set is None or tool.lower() in tool_set

    out["records"] = [r for r in records if ok_date(r.get("month", ""), r.get("date")) and ok_tool(r.get("tool", ""))]
    out["sessions"] = [
        s for s in out.get("sessions", []) if ok_date(s.get("month", ""), s.get("date")) and ok_tool(s.get("tool", ""))
    ]
    if isinstance(out.get("hourly"), list):
        out["hourly"] = [
            h
            for h in out["hourly"]
            if ok_date(str(h.get("date", ""))[:7], h.get("date")) and ok_tool(h.get("tool", ""))
        ]
    hermes = out.get("hermes")
    if isinstance(hermes, dict) and isinstance(hermes.get("sessions"), list):
        hermes["sessions"] = [
            s
            for s in hermes["sessions"]
            if ok_date(s.get("month") or str(s.get("date", ""))[:7], s.get("date")) and ok_tool("Hermes")
        ]
    return out


def record_total_cost(r: dict[str, Any]) -> float:
    """Base-rate cost plus the stored long-context extra. Does not reprice aggregated tokens."""
    return record_base_cost(r) + float(r.get("longExtraCost") or 0.0)


def record_base_cost(r: dict[str, Any]) -> float:
    tok = r.get("tokens", {})
    p = r.get("pricing", {})
    return (
        tok.get("input", 0) * p.get("input", 0.0)
        + tok.get("cacheHit", 0) * p.get("cache_read", 0.0)
        + tok.get("cacheWrite", 0) * p.get("cache_write", 0.0)
        + (tok.get("reasoning", 0) + tok.get("answer", 0)) * p.get("output", 0.0)
    ) / 1e6


def serialize_records_csv(payload: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow([
        "date", "month", "tool", "billing", "model", "reasoning_level",
        "calls", "sessions",
        "input_tokens", "cache_hit_tokens", "cache_write_tokens", "reasoning_tokens", "answer_tokens",
        "total_tokens", "total_usd", "long_calls", "long_extra_usd",
    ])
    for r in payload.get("records", []):
        tok = r.get("tokens", {})
        inp = int(tok.get("input", 0))
        cr = int(tok.get("cacheHit", 0))
        cw = int(tok.get("cacheWrite", 0))
        re_t = int(tok.get("reasoning", 0))
        an = int(tok.get("answer", 0))
        tot_tok = inp + cr + cw + re_t + an
        cost = record_total_cost(r)
        writer.writerow([
            r.get("date") or f"{r.get('month', '2026-01')}-01",
            r.get("month", ""),
            r.get("tool", ""),
            r.get("billing", ""),
            r.get("model", ""),
            r.get("level", "default"),
            int(r.get("calls", 0)),
            int(r.get("sessions", 0)),
            inp, cr, cw, re_t, an, tot_tok,
            f"{cost:.6f}",
            int(r.get("longCalls", 0)),
            f"{float(r.get('longExtraCost', 0.0)):.6f}",
        ])
    return buf.getvalue()


def serialize_sessions_csv(payload: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow([
        "id", "date", "tool", "billing", "project", "title", "model", "reasoning_level",
        "calls", "max_prompt", "input_tokens", "cache_hit_tokens", "cache_write_tokens",
        "reasoning_tokens", "answer_tokens", "total_tokens", "cost_usd",
    ])
    for s in payload.get("sessions", []):
        writer.writerow([
            s.get("id", ""),
            s.get("date", ""),
            s.get("tool", ""),
            s.get("billing", ""),
            s.get("project", ""),
            s.get("title", ""),
            s.get("model", ""),
            s.get("level", "default"),
            int(s.get("calls", 0)),
            int(s.get("maxPrompt", 0)),
            int(s.get("input", 0)),
            int(s.get("cacheHit", 0)),
            int(s.get("cacheWrite", 0)),
            int(s.get("reasoning", 0)),
            int(s.get("answer", 0)),
            int(s.get("tokens", 0)),
            f"{float(s.get('cost', 0.0)):.6f}",
        ])
    return buf.getvalue()


def write_json(payload: dict[str, Any], out_path: Path, pretty: bool = True) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    text = (
        json.dumps(payload, ensure_ascii=False, indent=2)
        if pretty
        else json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    )
    out_path.write_text(text, encoding="utf-8")
    return out_path


def write_records_csv(payload: dict[str, Any], out_path: Path) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(serialize_records_csv(payload), encoding="utf-8")
    return out_path


def write_sessions_csv(payload: dict[str, Any], out_path: Path) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(serialize_sessions_csv(payload), encoding="utf-8")
    return out_path


def write_standalone_html(payload: dict[str, Any], out_path: Path) -> bool:
    tpl = find_singlefile_template()
    if not tpl:
        return False
    out_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(tpl, out_path)
    return inject_standalone(out_path, payload)

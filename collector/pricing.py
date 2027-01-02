"""Model pricing loader (bundled fallback + models.dev local cache + custom JSON) and cost helpers."""

from __future__ import annotations

import glob
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HOME = Path.home()
FALLBACK_PRICING_PATH = Path(__file__).resolve().parent / "pricing_fallback.json"

ZERO_PRICING: dict[str, Any] = {
    "input": 0.0,
    "output": 0.0,
    "cache_read": 0.0,
    "cache_write": 0.0,
    "long_threshold": 0,
    "long_input": 0.0,
    "long_output": 0.0,
    "long_cache_read": 0.0,
    "long_cache_write": 0.0,
}

MODEL_CATALOG: list[tuple[str, str, str]] = [
    ("gpt-5.5", "openai", "gpt-5.5"),
    ("gpt-5.6-sol", "openai", "gpt-5.6-sol"),
    ("gpt-5.6-terra", "openai", "gpt-5.6-terra"),
    ("gpt-5.4", "openai", "gpt-5.4"),
    ("gpt-5.4-mini", "openai", "gpt-5.4-mini"),
    ("gpt-5", "openai", "gpt-5"),
    ("gpt-5-mini", "openai", "gpt-5-mini"),
    ("gpt-4.1", "openai", "gpt-4.1"),
    ("o3", "openai", "o3"),
    ("o4-mini", "openai", "o4-mini"),
    ("gemini-3.8-flash", "google", "gemini-3.8-flash"),
    ("gemini-3.7-flash", "google", "gemini-3.7-flash"),
    ("gemini-3.5-flash", "google", "gemini-3.5-flash"),
    ("gemini-3.1-pro", "google", "gemini-3.1-pro-preview"),
    ("gemini-3.1-flash-lite", "google", "gemini-3.1-flash-lite"),
    ("gemini-4-argon", "google", "gemini-4-argon"),
    ("gemini-4-carbon", "google", "gemini-4-carbon"),
    ("gemini-4-hydrogen", "google", "gemini-4-hydrogen"),
    ("gemini-4-neon", "google", "gemini-4-neon"),
    ("gemini-2.5-pro", "google", "gemini-2.5-pro"),
    ("gemini-2.5-flash", "google", "gemini-2.5-flash"),
    ("claude-opus-4-6", "anthropic", "claude-opus-4-6"),
    ("claude-sonnet-4-6", "anthropic", "claude-sonnet-4-6"),
    ("claude-opus-5-5", "anthropic", "claude-opus-5-5"),
    ("claude-opus-4-5", "anthropic", "claude-opus-4-5"),
    ("claude-sonnet-4-5", "anthropic", "claude-sonnet-4-5"),
    ("claude-haiku-4-5", "anthropic", "claude-haiku-4-5"),
    ("claude-3-7-sonnet", "anthropic", "claude-3-7-sonnet-latest"),
    ("claude-3-5-sonnet", "anthropic", "claude-3-5-sonnet-latest"),
    ("claude-3-5-haiku", "anthropic", "claude-3-5-haiku-latest"),
]


def normalize_model_id(raw: str) -> str:
    """Normalize provider prefixes and YYYYMMDD date suffixes (e.g. claude-sonnet-4-5-20250929 -> claude-sonnet-4-5)."""
    s = (raw or "").strip()
    if "/" in s:
        s = s.rsplit("/", 1)[-1]
    s = re.sub(r"-\d{8}$", "", s)
    s = re.sub(r"-latest$", "", s)
    return s or "unknown"


def _merge_entry(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    out = dict(ZERO_PRICING)
    out.update(base)
    for k in ZERO_PRICING:
        if k in override and override[k] is not None:
            out[k] = int(override[k]) if k == "long_threshold" else float(override[k])
    return out


def load_pricing(home: Path = HOME, custom_pricing: Path | None = None) -> dict[str, dict[str, Any]]:
    # 1. Bundled offline fallback catalog so Token Goblin works out of the box everywhere
    out: dict[str, dict[str, Any]] = {}
    if FALLBACK_PRICING_PATH.exists():
        try:
            raw_fb = json.loads(FALLBACK_PRICING_PATH.read_text(encoding="utf-8"))
            for alias, entry in raw_fb.items():
                if isinstance(entry, dict):
                    out[alias] = _merge_entry(ZERO_PRICING, entry)
        except Exception:
            pass

    # 2. Local models.dev cache overlay when available on the user's machine
    cache_candidates = [
        home / ".hermes/models_dev_cache.json",
        home / ".cache/ccusage/http-cache/models.dev-api.json-f93268b2b9a7944a.cache",
    ]
    mdev: dict[str, Any] = {}
    for p in cache_candidates:
        if p.exists():
            try:
                mdev = json.loads(p.read_text(encoding="utf-8"))
                break
            except Exception:
                pass

    if mdev:
        for alias, prov, mid in MODEL_CATALOG:
            c = mdev.get(prov, {}).get("models", {}).get(mid, {}).get("cost")
            if not isinstance(c, dict) or not c:
                continue
            base = {
                "input": float(c.get("input", 0.0)),
                "output": float(c.get("output", 0.0)),
                "cache_read": float(c.get("cache_read", 0.0)),
                "cache_write": float(c.get("cache_write", c.get("input", 0.0))),
                "long_threshold": 0,
                "long_input": 0.0,
                "long_output": 0.0,
                "long_cache_read": 0.0,
                "long_cache_write": 0.0,
            }
            for t in c.get("tiers") or []:
                tier_info = t.get("tier") or {}
                if tier_info.get("type") == "context" and tier_info.get("size"):
                    base["long_threshold"] = int(tier_info["size"])
                    base["long_input"] = float(t.get("input", base["input"]))
                    base["long_output"] = float(t.get("output", base["output"]))
                    base["long_cache_read"] = float(t.get("cache_read", base["cache_read"]))
                    base["long_cache_write"] = float(t.get("cache_write", base["long_input"]))
                    break
            if base["long_threshold"] == 0 and isinstance(c.get("context_over_200k"), dict):
                ov = c["context_over_200k"]
                base["long_threshold"] = 200_000
                base["long_input"] = float(ov.get("input", base["input"]))
                base["long_output"] = float(ov.get("output", base["output"]))
                base["long_cache_read"] = float(ov.get("cache_read", base["cache_read"]))
                base["long_cache_write"] = float(ov.get("cache_write", base["long_input"]))
            out[alias] = base

    # 3. Optional user-provided custom pricing JSON override
    if custom_pricing and custom_pricing.exists():
        try:
            custom = json.loads(custom_pricing.read_text(encoding="utf-8"))
            if isinstance(custom, dict):
                for alias, entry in custom.items():
                    if isinstance(entry, dict):
                        out[alias] = _merge_entry(out.get(alias, ZERO_PRICING), entry)
        except Exception:
            pass

    out.setdefault("big-pickle", dict(ZERO_PRICING))
    return out


def call_cost(
    pricing: dict[str, Any],
    inp: int,
    cr: int,
    cw: int,
    reas: int,
    ans: int,
) -> tuple[float, float, bool]:
    prompt = inp + cr + cw
    base_c = (
        inp * pricing["input"]
        + cr * pricing["cache_read"]
        + cw * pricing["cache_write"]
        + (reas + ans) * pricing["output"]
    ) / 1e6
    thr = pricing.get("long_threshold", 0)
    if thr > 0 and prompt > thr:
        long_c = (
            inp * pricing["long_input"]
            + cr * pricing["long_cache_read"]
            + cw * pricing["long_cache_write"]
            + (reas + ans) * pricing["long_output"]
        ) / 1e6
        return base_c, max(0.0, long_c - base_c), True
    return base_c, 0.0, False


def ctx_bucket(prompt_tokens: int) -> str:
    if prompt_tokens < 50_000:
        return "<50k"
    if prompt_tokens < 150_000:
        return "50k-150k"
    if prompt_tokens < 200_000:
        return "150k-200k"
    if prompt_tokens < 300_000:
        return "200k-300k"
    if prompt_tokens < 500_000:
        return "300k-500k"
    if prompt_tokens < 1_000_000:
        return "500k-1M"
    return ">1M"


def find_ccusage_bin(home: Path = HOME) -> str | None:
    bins = sorted(glob.glob(str(home / ".bun/install/cache/@ccusage/ccusage-*/bin/ccusage*")))
    if bins:
        return bins[-1]
    return shutil.which("ccusage")


INVALID_TIMESTAMP_MONTH = "1970-01"
INVALID_TIMESTAMP_DATE = "1970-01-01"


def ts_to_month_date_hour(ts: Any) -> tuple[str, str, int | None]:
    if not ts:
        return INVALID_TIMESTAMP_MONTH, INVALID_TIMESTAMP_DATE, None
    if isinstance(ts, (int, float)):
        if ts > 1e12:
            ts = ts / 1000.0
        dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        return dt.strftime("%Y-%m"), dt.strftime("%Y-%m-%d"), dt.hour
    s = str(ts)
    m = re.match(r"(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}))?", s)
    if m:
        hour = int(m.group(2)) if m.group(2) is not None else None
        if hour is not None and (hour < 0 or hour > 23):
            hour = None
        return m.group(1)[:7], m.group(1), hour
    return INVALID_TIMESTAMP_MONTH, INVALID_TIMESTAMP_DATE, None


def ts_to_month_date(ts: Any) -> tuple[str, str]:
    month, date_str, _ = ts_to_month_date_hour(ts)
    return month, date_str

"""CLI entrypoint for Token Goblin local collector, exporters, and optional local server."""

from __future__ import annotations

import argparse
import sys
import threading
import time
import webbrowser
from collections import defaultdict
from pathlib import Path
from typing import Any

from collector.aggregator import extract_all
from collector.exporters import (
    inject_standalone,
    record_total_cost,
    slice_payload,
    write_json,
    write_records_csv,
    write_sessions_csv,
    write_standalone_html,
)
from collector.server import run_server

__version__ = "0.3.1"

PACKAGE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = PACKAGE_DIR.parent
IS_DEV_CHECKOUT = (PROJECT_ROOT / "package.json").exists()
DEFAULT_OUT = (
    PROJECT_ROOT / "public" / "data" / "usage.v2.json"
    if IS_DEV_CHECKOUT
    else Path.home() / ".cache" / "token-goblin" / "usage.v2.json"
)


def _open_browser_soon(url: str) -> None:
    def _worker() -> None:
        time.sleep(0.45)
        try:
            webbrowser.open(url)
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()


def _print_payload_summary(payload: dict[str, Any], out_label: str | None = None) -> None:
    tot_base = sum(record_total_cost(r) for r in payload.get("records", []))
    tot_tokens = sum(
        sum(int(v) for v in (r.get("tokens") or {}).values())
        for r in payload.get("records", [])
    )
    tot_in = sum(int((r.get("tokens") or {}).get("input", 0)) for r in payload.get("records", []))
    tot_cr = sum(int((r.get("tokens") or {}).get("cacheHit", 0)) for r in payload.get("records", []))
    cache_pct = (tot_cr / (tot_in + tot_cr) * 100.0) if (tot_in + tot_cr) > 0 else 0.0
    months = sorted({r["month"] for r in payload.get("records", [])})

    header = f"Token Goblin v{__version__} — Schema v{payload.get('schemaVersion', 2)}"
    if out_label:
        header += f" saved to {out_label}"
    print(header)
    print(
        f"Months: {months} | Records: {len(payload.get('records', []))} | "
        f"Tokens: {tot_tokens:,} | Cache hit: {cache_pct:.1f}% | Estimated cost: US$ {tot_base:.2f}"
    )

    by_model: dict[str, float] = defaultdict(float)
    for r in payload.get("records", []):
        by_model[r["model"]] += record_total_cost(r)
    top_models = sorted(by_model.items(), key=lambda kv: -kv[1])[:5]
    if top_models:
        top_str = ", ".join(f"{m} (US$ {c:.2f})" for m, c in top_models)
        print(f"Top models: {top_str}")

    if payload.get("hermes", {}).get("sessions"):
        ht = payload["hermes"]["totals"]
        print(
            f"Hermes reconciled: US$ {ht['totalCost']:.2f} "
            f"(chat US$ {ht['chatCost']:.2f} + background US$ {ht['backgroundCost']:.2f})"
        )
    for st in payload.get("sourcesStatus", []):
        if st.get("warnings"):
            print(f"Warnings [{st['tool']}]: {st['warnings']}")


def _run_export(argv: list[str]) -> None:
    ap = argparse.ArgumentParser(
        prog="token-goblin export",
        description="Export local AI usage data (JSON, CSV, Sessions CSV, or standalone HTML) without starting a server.",
    )
    ap.add_argument(
        "--format",
        "-f",
        choices=["json", "csv", "sessions-csv", "html"],
        default="json",
        help="Output format (default: json)",
    )
    ap.add_argument("--out", "-o", type=Path, default=None, help="Output file path")
    ap.add_argument("--period", choices=["all", "today", "7d", "30d", "90d", "ytd"], default="all", help="Period slice")
    ap.add_argument("--since", default=None, help="Include records on or after YYYY-MM-DD")
    ap.add_argument("--until", default=None, help="Include records on or before YYYY-MM-DD")
    ap.add_argument("--tool", action="append", default=[], help="Filter by harness/tool (repeatable)")
    ap.add_argument("--anonymize", action="store_true", help="Mask session titles and project names")
    ap.add_argument("--compact", action="store_true", help="Minify JSON output")
    ap.add_argument("--pricing", type=Path, default=None, help="Optional custom pricing JSON override")
    ap.add_argument("--no-cache", action="store_true", help="Bypass incremental file parse cache")
    args = ap.parse_args(argv)

    raw_payload = extract_all(
        anonymize=False,
        custom_pricing=args.pricing,
        use_cache=not args.no_cache,
    )
    payload = slice_payload(
        raw_payload,
        period=args.period,
        since=args.since,
        until=args.until,
        tools=args.tool or None,
        anonymize=args.anonymize,
    )

    default_names = {
        "json": Path("usage.v2.json"),
        "csv": Path("token_goblin_usage.csv"),
        "sessions-csv": Path("token_goblin_sessions.csv"),
        "html": Path("token_goblin_report.html"),
    }
    out_path = args.out or default_names[args.format]

    if args.format == "json":
        write_json(payload, out_path, pretty=not args.compact)
    elif args.format == "csv":
        write_records_csv(payload, out_path)
    elif args.format == "sessions-csv":
        write_sessions_csv(payload, out_path)
    elif args.format == "html":
        if not write_standalone_html(payload, out_path):
            print("Single-file template not found. Run `npm run build:single` first.", file=sys.stderr)
            sys.exit(1)

    _print_payload_summary(payload, out_label=str(out_path))


def _run_summary(argv: list[str]) -> None:
    ap = argparse.ArgumentParser(
        prog="token-goblin summary",
        description="Print a concise local usage summary to the terminal.",
    )
    ap.add_argument("--period", choices=["all", "today", "7d", "30d", "90d", "ytd"], default="all")
    ap.add_argument("--tool", action="append", default=[])
    ap.add_argument("--pricing", type=Path, default=None)
    ap.add_argument("--no-cache", action="store_true")
    args = ap.parse_args(argv)

    raw_payload = extract_all(custom_pricing=args.pricing, use_cache=not args.no_cache)
    payload = slice_payload(raw_payload, period=args.period, tools=args.tool or None)
    _print_payload_summary(payload)


def main(argv: list[str] | None = None) -> None:
    args_list = list(sys.argv[1:] if argv is None else argv)

    if args_list and args_list[0] == "export":
        _run_export(args_list[1:])
        return
    if args_list and args_list[0] == "summary":
        _run_summary(args_list[1:])
        return
    if args_list and args_list[0] == "serve":
        args_list = ["--serve", *args_list[1:]]

    ap = argparse.ArgumentParser(
        prog="token-goblin",
        description="Token Goblin — 100% local AI token & cost analytics collector and dashboard",
    )
    ap.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output JSON path (Schema v2)")
    ap.add_argument("--pricing", type=Path, default=None, help="Optional custom pricing JSON override")
    ap.add_argument("--anonymize", action="store_true", help="Mask session titles and project names")
    ap.add_argument("--json-only", action="store_true", help="Collect usage.v2.json and exit without starting server")
    ap.add_argument("--csv", type=Path, default=None, help="Export granular records CSV ready for web import")
    ap.add_argument("--export", type=Path, default=None, help="Export a portable standalone HTML report")
    ap.add_argument("--serve", action="store_true", help="Start local HTTP server with live /api/refresh")
    ap.add_argument("--no-open", action="store_true", help="Do not automatically open the browser when serving")
    ap.add_argument("--no-cache", action="store_true", help="Bypass incremental file parse cache")
    ap.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    ap.add_argument("--port", type=int, default=4173, help="Bind port (default: 4173)")
    ap.add_argument("--inject-html", type=Path, action="append", default=[], help="Inject data into an existing HTML file")
    args = ap.parse_args(args_list)

    payload = extract_all(
        anonymize=args.anonymize,
        custom_pricing=args.pricing,
        use_cache=not args.no_cache,
    )
    write_json(payload, args.out, pretty=True)

    if args.csv:
        write_records_csv(payload, args.csv)
        print(f"Exported records CSV: {args.csv}")

    if args.export:
        if write_standalone_html(payload, args.export):
            print(f"Exported standalone report: {args.export}")
        else:
            print("Single-file template not found. Run `npm run build:single` first.")

    for target in args.inject_html:
        if inject_standalone(target, payload):
            print(f"Injected into: {target}")

    _print_payload_summary(payload, out_label=str(args.out))

    should_serve = args.serve or (not args.json_only and not args.export and not args.csv and not args.inject_html)
    if should_serve:
        if not args.no_open:
            _open_browser_soon(f"http://{args.host}:{args.port}")
        run_server(
            PROJECT_ROOT,
            args.out,
            host=args.host,
            port=args.port,
            anonymize=args.anonymize,
            custom_pricing=args.pricing,
        )


if __name__ == "__main__":
    main()

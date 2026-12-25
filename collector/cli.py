"""CLI entrypoint for Token Goblin local collector and dashboard server."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import threading
import time
import webbrowser
from pathlib import Path

from collector.aggregator import extract_all
from collector.server import run_server

__version__ = "0.1.0"

PACKAGE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = PACKAGE_DIR.parent
IS_DEV_CHECKOUT = (PROJECT_ROOT / "package.json").exists()
DEFAULT_OUT = (
    PROJECT_ROOT / "public" / "data" / "usage.v2.json"
    if IS_DEV_CHECKOUT
    else Path.home() / ".cache" / "token-goblin" / "usage.v2.json"
)


def _find_singlefile_template() -> Path | None:
    candidates = [
        PROJECT_ROOT / "dist-single" / "index.html",
        PACKAGE_DIR / "_web_single" / "index.html",
    ]
    for p in candidates:
        if p.exists():
            return p
    return None


def inject_standalone(html_path: Path, payload: dict) -> bool:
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


def _open_browser_soon(url: str) -> None:
    def _worker() -> None:
        time.sleep(0.45)
        try:
            webbrowser.open(url)
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()


def main() -> None:
    ap = argparse.ArgumentParser(
        prog="token-goblin",
        description="Token Goblin — 100% local AI token & cost analytics dashboard",
    )
    ap.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output JSON path (Schema v2)")
    ap.add_argument("--pricing", type=Path, default=None, help="Optional custom pricing JSON override")
    ap.add_argument("--anonymize", action="store_true", help="Mask session titles and project names")
    ap.add_argument("--json-only", action="store_true", help="Collect usage.v2.json and exit without starting server")
    ap.add_argument("--export", type=Path, default=None, help="Export a portable standalone HTML report")
    ap.add_argument("--serve", action="store_true", help="Start local HTTP server with live /api/refresh")
    ap.add_argument("--no-open", action="store_true", help="Do not automatically open the browser when serving")
    ap.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    ap.add_argument("--port", type=int, default=4173, help="Bind port (default: 4173)")
    ap.add_argument("--inject-html", type=Path, action="append", default=[], help="Inject data into an existing HTML file")
    args = ap.parse_args()

    payload = extract_all(anonymize=args.anonymize, custom_pricing=args.pricing)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    if args.export:
        tpl = _find_singlefile_template()
        if not tpl:
            print("Single-file template not found. Run `npm run build:single` first.")
        else:
            args.export.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(tpl, args.export)
            inject_standalone(args.export, payload)
            print(f"Exported standalone report: {args.export}")

    for target in args.inject_html:
        if inject_standalone(target, payload):
            print(f"Injected into: {target}")

    tot_base = sum(
        (
            r["tokens"]["input"] * r["pricing"]["input"]
            + r["tokens"]["cacheHit"] * r["pricing"]["cache_read"]
            + r["tokens"]["cacheWrite"] * r["pricing"]["cache_write"]
            + (r["tokens"]["reasoning"] + r["tokens"]["answer"]) * r["pricing"]["output"]
        )
        / 1e6
        for r in payload["records"]
    )
    months = sorted({r["month"] for r in payload["records"]})
    print(f"Token Goblin v{__version__} — Schema v{payload['schemaVersion']} saved to {args.out}")
    print(f"Months: {months} | Records: {len(payload['records'])} | Estimated cost: US$ {tot_base:.2f}")
    if payload["hermes"]["sessions"]:
        ht = payload["hermes"]["totals"]
        print(
            f"Hermes reconciled: US$ {ht['totalCost']:.2f} "
            f"(chat US$ {ht['chatCost']:.2f} + background US$ {ht['backgroundCost']:.2f})"
        )
    for st in payload["sourcesStatus"]:
        if st["warnings"]:
            print(f"Warnings [{st['tool']}]: {st['warnings']}")

    should_serve = args.serve or (not args.json_only and not args.export and not args.inject_html)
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

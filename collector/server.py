"""Lightweight local HTTP server serving built assets + GET /api/usage + POST /api/refresh."""

from __future__ import annotations

import json
import secrets
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from collector.aggregator import extract_all

PACKAGE_DIR = Path(__file__).resolve().parent

LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost"}
REFRESH_HEADER = "X-Token-Goblin-Refresh"
CSP = (
    "default-src 'self'; img-src 'self' data:; "
    "style-src 'self' 'unsafe-inline'; script-src 'self'"
)
META_NAME = "tg-refresh-token"


def _resolve_serve_dir(root_dir: Path) -> Path:
    for candidate in (root_dir / "dist", PACKAGE_DIR / "_web", root_dir / "public"):
        if candidate.exists():
            return candidate
    return root_dir


def _html_escape_attr(value: str) -> str:
    return (
        value.replace("&", "&amp;")
        .replace('"', "&quot;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def _inject_refresh_meta(html: str, token: str) -> str:
    meta = f'<meta name="{META_NAME}" content="{_html_escape_attr(token)}" />'
    lower = html.lower()
    head = lower.find("<head>")
    if head >= 0:
        insert_at = head + len("<head>")
        return html[:insert_at] + meta + html[insert_at:]
    return meta + html


def _allowed_origin(origin: str, port: int) -> bool:
    allowed = {
        f"http://127.0.0.1:{port}",
        f"http://localhost:{port}",
        f"http://[::1]:{port}",
    }
    return origin in allowed


def run_server(
    root_dir: Path,
    data_path: Path,
    host: str = "127.0.0.1",
    port: int = 4173,
    anonymize: bool = False,
    custom_pricing: Path | None = None,
) -> None:
    if host not in LOOPBACK_HOSTS:
        print(
            f"Warning: --host {host} is not a loopback address. "
            "The dashboard and refresh endpoint will be reachable beyond this machine.",
            file=sys.stderr,
        )

    serve_dir = _resolve_serve_dir(root_dir)
    cache: dict[str, Any] = {}
    refresh_token = secrets.token_urlsafe(32)

    def refresh_payload() -> dict[str, Any]:
        payload = extract_all(anonymize=anonymize, custom_pricing=custom_pricing)
        data_path.parent.mkdir(parents=True, exist_ok=True)
        data_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        cache["payload"] = payload
        return payload

    if data_path.exists():
        try:
            cache["payload"] = json.loads(data_path.read_text(encoding="utf-8"))
        except Exception:
            refresh_payload()
    else:
        refresh_payload()

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(serve_dir), **kwargs)

        def end_headers(self) -> None:
            self.send_header("Content-Security-Policy", CSP)
            super().end_headers()

        def _send_json(self, obj: Any, status: int = 200) -> None:
            raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def _serve_index(self) -> None:
            index_path = serve_dir / "index.html"
            if not index_path.is_file():
                self.send_error(404, "Not Found")
                return
            html = index_path.read_text(encoding="utf-8")
            if "<script" in html.lower() and "src=" not in html.lower().split("<script", 1)[1][:80]:
                print(
                    "Warning: served HTML contains an inline script. "
                    "script-src 'self' will block it. Serve the dist build, not the single-file build.",
                    file=sys.stderr,
                )
            body = _inject_refresh_meta(html, refresh_token).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            path = urlparse(self.path).path
            if path == "/api/usage":
                self._send_json(cache["payload"])
                return
            if path in ("/", "/index.html"):
                self._serve_index()
                return
            super().do_GET()

        def do_POST(self) -> None:
            if urlparse(self.path).path != "/api/refresh":
                self.send_error(404, "Not Found")
                return
            origin = self.headers.get("Origin")
            bound = int(self.server.server_address[1])
            if origin and not _allowed_origin(origin, bound):
                self._send_json({"error": "forbidden"}, status=403)
                return
            sent = self.headers.get(REFRESH_HEADER, "")
            if len(sent) != len(refresh_token) or not secrets.compare_digest(sent, refresh_token):
                self._send_json({"error": "forbidden"}, status=403)
                return
            payload = refresh_payload()
            self._send_json(payload)

    httpd = ThreadingHTTPServer((host, port), Handler)
    bound_port = int(httpd.server_address[1])
    print(f"Token Goblin running at http://{host}:{bound_port} (serving {serve_dir})")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        httpd.server_close()

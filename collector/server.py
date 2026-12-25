"""Lightweight local HTTP server serving built assets + GET /api/usage + POST /api/refresh."""

from __future__ import annotations

import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from collector.aggregator import extract_all

PACKAGE_DIR = Path(__file__).resolve().parent


def _resolve_serve_dir(root_dir: Path) -> Path:
    for candidate in (root_dir / "dist", PACKAGE_DIR / "_web", root_dir / "public"):
        if candidate.exists():
            return candidate
    return root_dir


def run_server(
    root_dir: Path,
    data_path: Path,
    host: str = "127.0.0.1",
    port: int = 4173,
    anonymize: bool = False,
    custom_pricing: Path | None = None,
) -> None:
    serve_dir = _resolve_serve_dir(root_dir)
    cache: dict[str, Any] = {}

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

        def _send_json(self, obj: Any, status: int = 200) -> None:
            raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            if self.path.split("?")[0] == "/api/usage":
                self._send_json(cache["payload"])
                return
            super().do_GET()

        def do_POST(self) -> None:
            if self.path.split("?")[0] == "/api/refresh":
                payload = refresh_payload()
                self._send_json(payload)
                return
            self.send_error(404, "Not Found")

    httpd = ThreadingHTTPServer((host, port), Handler)
    print(f"Token Goblin running at http://{host}:{port} (serving {serve_dir})")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
        httpd.server_close()

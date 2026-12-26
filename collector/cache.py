"""Incremental mtime+size file parse cache for fast repeated local collection."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

CACHE_VERSION = 1
DEFAULT_CACHE_PATH = Path.home() / ".cache" / "token-goblin" / "parse_cache.v1.json"


class FileParseCache:
    def __init__(self, path: Path | None = DEFAULT_CACHE_PATH, enabled: bool = True) -> None:
        self.path = path
        self.enabled = enabled and path is not None
        self._entries: dict[str, dict[str, Any]] = {}
        self._dirty = False
        if self.enabled and self.path and self.path.exists():
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(raw, dict) and raw.get("version") == CACHE_VERSION and isinstance(raw.get("entries"), dict):
                    self._entries = raw["entries"]
            except Exception:
                self._entries = {}

    def _sig(self, file_path: Path) -> tuple[str, int, int] | None:
        try:
            st = file_path.stat()
            return str(file_path.resolve()), int(st.st_mtime_ns), int(st.st_size)
        except OSError:
            return None

    def get(self, file_path: Path) -> Any | None:
        if not self.enabled:
            return None
        sig = self._sig(file_path)
        if not sig:
            return None
        key, mtime_ns, size = sig
        entry = self._entries.get(key)
        if not isinstance(entry, dict):
            return None
        if entry.get("mtime_ns") == mtime_ns and entry.get("size") == size:
            return entry.get("data")
        return None

    def set(self, file_path: Path, data: Any) -> None:
        if not self.enabled:
            return
        sig = self._sig(file_path)
        if not sig:
            return
        key, mtime_ns, size = sig
        self._entries[key] = {"mtime_ns": mtime_ns, "size": size, "data": data}
        self._dirty = True

    def save(self) -> None:
        if not self.enabled or not self._dirty or not self.path:
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            payload = {"version": CACHE_VERSION, "entries": self._entries}
            tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            os.replace(tmp, self.path)
            self._dirty = False
        except Exception:
            pass

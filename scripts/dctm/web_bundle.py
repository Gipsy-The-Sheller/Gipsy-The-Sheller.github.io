#!/usr/bin/env python3
"""Shared helpers for the DCTM Android WebView web hot-update bundle.

The hot-update zip contains only front-end files used by the Android WebView
shell (HTML / CSS / JS / icons / small static pages). Canonical datasets and
the offline manifest are deliberately excluded: they are updated separately by
``dctm-offline.js`` (IndexedDB snapshot) and must not be shadowed by a hot
bundle.
"""
from __future__ import annotations

import hashlib
import json
import os
import zipfile
from pathlib import Path

HOT_DIRS = ("assets", "cv", "dctm", "works", "yrplot", "zjxc", "biowasm")
# Canonical datasets are synced by dctm-offline.js; preview/ is a large
# standalone app that is not part of the mobile shell.
HOT_EXCLUDE_DIRS = (
    "assets/data",
    "dctm/preview",
)
HOT_ROOT_FILES = ("bhl.svg", "favicon.ico", "open-access.svg")
IGNORE_NAMES = {".DS_Store", "Thumbs.db"}
IGNORE_SUFFIXES = (".local.txt", ".pyc")
# Normalize CRLF so the content hash and bundle are identical on Windows/Linux.
TEXT_SUFFIXES = (
    ".html", ".htm", ".js", ".mjs", ".css", ".svg", ".json", ".jsonl",
    ".md", ".txt", ".xml", ".csv", ".webmanifest",
)
DEFAULT_MIN_APP_VERSION_CODE = 6
DEFAULT_BUNDLE_URL = "https://gipsy-the-sheller.github.io/android-web-update/dctm-web.zip"

# Fixed timestamp so rebuilding unchanged sources produces byte-identical zips.
ZIP_DATE_TIME = (2020, 1, 1, 0, 0, 0)


def _is_excluded(rel: str) -> bool:
    parts = rel.split("/")
    if any(p in IGNORE_NAMES or p.startswith("_test") for p in parts):
        return True
    if rel.endswith(IGNORE_SUFFIXES):
        return True
    for excluded in HOT_EXCLUDE_DIRS:
        if rel == excluded or rel.startswith(excluded + "/"):
            return True
    return False


def collect_files(repo: Path) -> list[tuple[str, Path]]:
    """Return sorted (relative posix path, absolute path) web files to ship."""
    repo = Path(repo).resolve()
    files: list[tuple[str, Path]] = []
    for name in HOT_DIRS:
        base = repo / name
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(repo).as_posix()
            if _is_excluded(rel):
                continue
            files.append((rel, path))
    for name in HOT_ROOT_FILES:
        path = repo / name
        if path.is_file():
            files.append((name, path))
    files.sort(key=lambda item: item[0])
    return files


def normalized_bytes(rel: str, path: Path) -> bytes:
    data = path.read_bytes()
    if rel.lower().endswith(TEXT_SUFFIXES):
        data = data.replace(bytes((13, 10)), bytes((10,)))
    return data


def content_hash(files: list[tuple[str, Path]]) -> str:
    digest = hashlib.sha256()
    for rel, path in files:
        data = normalized_bytes(rel, path)
        digest.update(rel.encode("utf-8"))
        digest.update(b"\0")
        digest.update(str(len(data)).encode("ascii"))
        digest.update(b"\0")
        digest.update(data)
        digest.update(b"\0")
    return digest.hexdigest()


def web_version(repo: Path) -> str:
    """Deterministic version derived from the hot-update file set."""
    return "web-" + content_hash(collect_files(repo))[:12]


def _atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def write_bundle(
    repo: Path,
    out_dir: Path,
    min_app_version_code: int = DEFAULT_MIN_APP_VERSION_CODE,
    bundle_url: str = DEFAULT_BUNDLE_URL,
) -> dict:
    """Build ``dctm-web.zip`` + ``latest.json`` into *out_dir*.

    Returns the manifest dict (also written to ``latest.json``).
    """
    repo = Path(repo).resolve()
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    files = collect_files(repo)
    if not files:
        raise RuntimeError(f"no web files collected from {repo}")
    version = "web-" + content_hash(files)[:12]

    zip_path = out_dir / "dctm-web.zip"
    tmp_zip = out_dir / "dctm-web.zip.tmp"
    with zipfile.ZipFile(
        tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9
    ) as zf:
        for rel, path in files:
            info = zipfile.ZipInfo(rel, date_time=ZIP_DATE_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            info.flag_bits |= 0x800  # UTF-8 file names
            zf.writestr(info, normalized_bytes(rel, path))
    os.replace(tmp_zip, zip_path)

    zip_bytes = zip_path.read_bytes()
    sha = hashlib.sha256(zip_bytes).hexdigest()
    manifest = {
        "schema_version": 1,
        "kind": "dctm-web",
        "version": version,
        "min_app_version_code": int(min_app_version_code),
        "bundle": {
            "url": bundle_url,
            "sha256": "sha256:" + sha,
            "bytes": len(zip_bytes),
            "file_count": len(files),
        },
    }
    manifest_text = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    _atomic_write(out_dir / "latest.json", manifest_text.encode("utf-8"))
    return manifest

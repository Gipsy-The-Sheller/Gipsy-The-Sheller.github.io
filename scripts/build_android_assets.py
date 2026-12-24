#!/usr/bin/env python3
"""Copy the static DCTM site into the Android WebView app assets.

Output defaults to ../dctm-android/app/src/main/assets/ (the separate Android
source repository; generated, ignored by git). The Android app serves these
files via WebViewAssetLoader at https://appassets.androidplatform.net/,
mirroring the GitHub Pages root paths.

The bundled canonical JSON files give the app an immediate offline baseline;
the in-page DCTM offline layer (assets/js/dctm-offline.js) then syncs newer
datasets from GitHub Pages into IndexedDB.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "dctm"))
from web_bundle import web_version  # noqa: E402

DIRS = ["assets", "dctm", "curation", "cv", "works", "zjxc", "yrplot", "biowasm"]
ROOT_FILES = [
    "dctm-offline-manifest.json",
    "favicon.ico",
    "literature.json",
    "taxonomy.json",
    "sample.json",
    "molecular_resources.json",
    "taxonomists.json",
    "institutions.json",
    "orthologs.json",
    "zjxc.json",
    "literature_network.json",
    "dctm_overview.json",
    "open-access.svg",
    "bhl.svg",
]
IGNORE = shutil.ignore_patterns(
    ".DS_Store", "Thumbs.db", "__pycache__", "*.pyc", "*.local.txt", "*.local.*"
)

ROOT_REDIRECT_HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>中国陆贝数据库 · DCTM</title>
  <meta http-equiv="refresh" content="0; url=dctm/index.html">
  <script>location.replace('dctm/index.html' + location.search + location.hash);</script>
</head>
<body>
  <p><a href="dctm/">进入中国陆贝数据库 · DCTM</a></p>
</body>
</html>
"""


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="repository root")
    parser.add_argument(
        "--dest",
        default=None,
        help="destination assets dir (default: <repo>/../dctm-android/app/src/main/assets)",
    )
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    dest = (
        Path(args.dest).resolve()
        if args.dest
        else repo.parent / "dctm-android" / "app" / "src" / "main" / "assets"
    )
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)

    copied = 0
    total_bytes = 0
    for name in DIRS:
        src = repo / name
        if not src.is_dir():
            raise FileNotFoundError(f"missing directory: {name}")
        shutil.copytree(src, dest / name, ignore=IGNORE)
    for dirpath, _, filenames in [(dest, [], [])]:
        pass  # (placeholder to keep structure clear)
    for p in dest.rglob("*"):
        if p.is_file():
            copied += 1
            total_bytes += p.stat().st_size

    for name in ROOT_FILES:
        src = repo / name
        if not src.is_file():
            raise FileNotFoundError(f"missing file: {name}")
        shutil.copy2(src, dest / name)
        copied += 1
        total_bytes += src.stat().st_size

    (dest / "index.html").write_text(ROOT_REDIRECT_HTML, encoding="utf-8")
    copied += 1
    total_bytes += len(ROOT_REDIRECT_HTML.encode("utf-8"))

    # Bundled web version lets the native hot-update manager compare the APK
    # baseline with the remote manifest (same content hash as build_web_update).
    bundle_version = web_version(repo)
    build_info = json.dumps(
        {"schema_version": 1, "kind": "dctm-web", "version": bundle_version},
        ensure_ascii=False,
        indent=2,
    ) + "\n"
    (dest / "web-build.json").write_text(build_info, encoding="utf-8")
    copied += 1
    total_bytes += len(build_info.encode("utf-8"))

    print(
        f"Copied {copied} files ({total_bytes / (1024 * 1024):.1f} MB) into {dest} "
        f"[{bundle_version}]"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Build the Android WebView web hot-update bundle + manifest.

Outputs into --out-dir (default: android-web-update/):
  dctm-web.zip   deterministic front-end bundle (HTML/CSS/JS/icons)
  latest.json    manifest with version, min app versionCode, sha256 & size

Published to GitHub Pages by ``.github/workflows/publish-web-update.yml``.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_bundle import (  # noqa: E402
    DEFAULT_BUNDLE_URL,
    DEFAULT_MIN_APP_VERSION_CODE,
    collect_files,
    write_bundle,
)


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="site repository root")
    parser.add_argument(
        "--out-dir",
        default=None,
        help="output directory (default: <repo>/android-web-update)",
    )
    parser.add_argument(
        "--min-app-version-code",
        type=int,
        default=DEFAULT_MIN_APP_VERSION_CODE,
        help="minimum Android versionCode that may install this bundle",
    )
    parser.add_argument(
        "--bundle-url",
        default=DEFAULT_BUNDLE_URL,
        help="public download URL for dctm-web.zip",
    )
    parser.add_argument("--check", action="store_true", help="build & print summary only")
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    out_dir = Path(args.out_dir).resolve() if args.out_dir else repo / "android-web-update"
    files = collect_files(repo)
    manifest = write_bundle(
        repo,
        out_dir,
        min_app_version_code=args.min_app_version_code,
        bundle_url=args.bundle_url,
    )
    bundle = manifest["bundle"]
    print(
        f"Built {manifest['version']} from {len(files)} files -> {out_dir}\n"
        f"  {bundle['bytes']} bytes  {bundle['sha256']}  "
        f"file_count={bundle['file_count']}  min_app_version_code={manifest['min_app_version_code']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

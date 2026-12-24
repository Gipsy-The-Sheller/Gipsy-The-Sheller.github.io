#!/usr/bin/env python3
"""Build the DCTM offline data manifest (`dctm-offline-manifest.json`).

The Android WebView app and the browser offline layer compare per-dataset
SHA-256 hashes against this manifest and only download changed datasets from
GitHub Pages. Run after canonical JSON files (and dctm_overview.json) change.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

DATASETS = [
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
    "curation/verifications.json",
    "curation/contributors.json",
    "curation/reviews.jsonl",
    "assets/data/china-provinces.json",
    "assets/data/province-aliases.json",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def git_commit(repo: Path) -> str:
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "--short=12", "HEAD"], cwd=str(repo), stderr=subprocess.DEVNULL
        )
        return out.decode("utf-8").strip()
    except Exception:
        return ""


def build(repo: Path, version: str | None = None) -> dict:
    datasets = {}
    for rel in DATASETS:
        path = repo / rel
        if not path.is_file():
            raise FileNotFoundError(f"missing dataset file: {rel}")
        raw = path.read_bytes()
        datasets[rel] = {
            "sha256": "sha256:" + hashlib.sha256(raw).hexdigest(),
            "bytes": len(raw),
            "json": rel.endswith(".json"),
        }
    generated_at = now_iso()
    commit = git_commit(repo)
    dataset_version = version or (f"{commit}-{generated_at}" if commit else generated_at)
    return {
        "schema_version": 1,
        "app": "dctm",
        "generated_at": generated_at,
        "dataset_version": dataset_version,
        "commit": commit,
        "cloud_base": "https://gipsy-the-sheller.github.io/",
        "datasets": datasets,
    }


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="repository root")
    parser.add_argument("--out", default=None, help="output path (default: <repo>/dctm-offline-manifest.json)")
    parser.add_argument("--version", default=None, help="dataset_version override")
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    manifest = build(repo, args.version)
    out_path = Path(args.out).resolve() if args.out else repo / "dctm-offline-manifest.json"
    out_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total = sum(item["bytes"] for item in manifest["datasets"].values())
    print(
        f"Wrote {out_path} ({len(manifest['datasets'])} datasets, {total} bytes, "
        f"version {manifest['dataset_version']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

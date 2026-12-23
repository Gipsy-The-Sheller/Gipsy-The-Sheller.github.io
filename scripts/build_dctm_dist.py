#!/usr/bin/env python3
"""Build generated DCTM data artifacts (BGZF + index + meta + manifest).

Binary artifacts are generated at build/deploy time and are never committed:
  python scripts/build_dctm_dist.py --repo . --out dist

Outputs:
  dist/data/manifest.json
  dist/data/<dataset>.jsonl.bgz   (BGZF, JSONL sorted by id)
  dist/data/<dataset>.idx.json    (block table + id -> {block, byte offset})
  dist/data/<dataset>.meta.json   (compact list/meta records)
  dist/<canonical>.json           (JSON fallback copy, unless --no-copy-fallback)
  dist/curation/*.json            (curation ledgers copied for static deployment)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import struct
import subprocess
import sys
import zlib
from datetime import datetime, timezone
from pathlib import Path

BLOCK_CAP = 60000  # keep BGZF compressed block <= 65536 bytes total

BUILD_DATASETS = [
    {
        "name": "literature", "file": "literature.json", "id_field": "id",
        "meta_fields": ["id", "title", "authors", "journal", "year", "doi", "is_oa", "url"],
    },
    {
        "name": "taxonomy", "file": "taxonomy.json", "id_field": "id",
        "meta_fields": ["id", "name", "chinese_name", "level", "type", "family", "genus", "authority", "status", "aphia_id", "lit_id"],
    },
    {
        "name": "sample", "file": "sample.json", "id_field": "id",
        "meta_fields": ["id", "tax_id", "country", "province", "verbatim_locality", "voucher", "type_status", "collector", "latitude", "longitude", "altitude", "bioproject", "biosample"],
    },
    {
        "name": "taxonomist", "file": "taxonomists.json", "id_field": "id",
        "meta_fields": ["id", "name", "full_name", "aliases", "orcid", "zoobank"],
    },
    {
        "name": "institution", "file": "institutions.json", "id_field": "id",
        "meta_fields": ["id", "abbreviation", "name", "name_en", "aliases", "kind", "country"],
    },
    {
        "name": "molecular", "file": "molecular_resources.json", "id_field": "id",
        "meta_fields": None,
    },
    {
        "name": "ortholog", "file": "orthologs.json", "id_field": "id",
        "meta_fields": None,
    },
    {
        "name": "zjxc", "file": "zjxc.json", "list_key": "specimens", "id_field": "id",
        "meta_fields": ["id", "number", "species", "species_zh", "tax_id", "time", "biosample", "bioproject"],
    },
]


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def git_commit(repo: Path) -> str | None:
    try:
        out = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "--short", "HEAD"], stderr=subprocess.DEVNULL)
        return out.decode("utf-8").strip()
    except Exception:
        return None


def make_bgzf_block(data: bytes) -> bytes:
    """Create one BGZF block (gzip member with BC extra subfield)."""
    if len(data) > 65536:
        raise ValueError("BGZF uncompressed block exceeds 65536 bytes")
    comp = zlib.compressobj(level=6, method=zlib.DEFLATED, wbits=-15)
    cdata = comp.compress(data) + comp.flush()
    total = 18 + len(cdata) + 8
    if total > 65536:
        raise ValueError(f"BGZF compressed block too large: {total}")
    header = bytearray()
    header += b"\x1f\x8b\x08\x04"          # ID1 ID2 CM=8 FLG=FEXTRA
    header += b"\x00\x00\x00\x00"          # MTIME
    header += b"\x00\xff"                  # XFL OS
    header += struct.pack("<H", 6)         # XLEN
    header += b"BC" + struct.pack("<H", 2) + struct.pack("<H", total - 1)
    trailer = struct.pack("<I", zlib.crc32(data) & 0xFFFFFFFF) + struct.pack("<I", len(data))
    return bytes(header) + cdata + trailer


def parse_bgzf_blocks(raw: bytes):
    """Decode BGZF bytes sequentially and return list of (coffset, clength, ulen, data)."""
    blocks = []
    offset = 0
    while offset < len(raw):
        if raw[offset:offset + 2] != b"\x1f\x8b":
            raise ValueError("invalid BGZF magic")
        xlen = struct.unpack_from("<H", raw, offset + 10)[0]
        pos = offset + 12
        bsize = None
        while pos + 4 <= offset + 12 + xlen:
            si1, si2 = raw[pos], raw[pos + 1]
            slen = struct.unpack_from("<H", raw, pos + 2)[0]
            if si1 == 66 and si2 == 67 and slen == 2:
                bsize = struct.unpack_from("<H", raw, pos + 4)[0]
                break
            pos += 4 + slen
        if bsize is None:
            raise ValueError("missing BGZF BC subfield")
        total = bsize + 1
        block = raw[offset:offset + total]
        isize = struct.unpack_from("<I", block, len(block) - 4)[0]
        data = b"" if isize == 0 else zlib.decompress(block[18:-8], wbits=-15)
        if isize and len(data) != isize:
            raise ValueError("BGZF ISIZE mismatch")
        blocks.append((offset, total, isize, data))
        offset += total
    return blocks


def load_records(repo: Path, cfg: dict):
    path = repo / cfg["file"]
    if not path.exists():
        return [], None
    raw = path.read_text(encoding="utf-8")
    data = json.loads(raw)
    if cfg.get("list_key"):
        records = data.get(cfg["list_key"], []) if isinstance(data, dict) else []
    else:
        records = data if isinstance(data, list) else []
    return records, raw


def build_one_dataset(name: str, records: list, id_field: str, data_dir: Path, out_dir: Path, fallback_file: str | None):
    records = [r for r in records if isinstance(r, dict) and r.get(id_field) is not None]
    records.sort(key=lambda r: str(r.get(id_field)))
    bgz_path = data_dir / f"{name}.jsonl.bgz"
    idx_path = data_dir / f"{name}.idx.json"
    meta_path = data_dir / f"{name}.meta.json"

    raw_file = bytearray()

    def flush_block(buf: bytearray, blocks: list, record_starts: dict, current_ids: list):
        if not buf:
            return
        data = bytes(buf)
        block = make_bgzf_block(data)
        offset = len(raw_file)
        raw_file.extend(block)
        blocks.append({
            "i": len(blocks),
            "coffset": offset,
            "clength": len(block),
            "ulen": len(data),
            "first_id": current_ids[0] if current_ids else "",
            "last_id": current_ids[-1] if current_ids else "",
        })
        buf.clear()
        current_ids.clear()

    blocks = []
    ids_index = {}
    current = bytearray()
    current_ids = []
    for rec in records:
        rid = str(rec[id_field])
        line = json.dumps(rec, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
        if len(line) > BLOCK_CAP:
            if current:
                flush_block(current, blocks, ids_index, current_ids)
            start_block = len(blocks)
            start_offset = 0
            ids_index[rid] = {"block": start_block, "offset": start_offset}
            pos = 0
            while pos < len(line):
                end = min(pos + BLOCK_CAP, len(line))
                while end < len(line) and (line[end] & 0xC0) == 0x80:
                    end -= 1
                if end == pos:
                    end = min(pos + BLOCK_CAP, len(line))
                chunk = line[pos:end]
                if not current:
                    current_ids = [rid if pos == 0 else ""]
                    if pos != 0:
                        current_ids = [""]
                current.extend(chunk)
                if len(current) >= BLOCK_CAP or end == len(line):
                    flush_block(current, blocks, ids_index, current_ids)
                pos = end
            continue
        if current and len(current) + len(line) > BLOCK_CAP:
            flush_block(current, blocks, ids_index, current_ids)
        start_block = len(blocks)
        start_offset = len(current)
        ids_index[rid] = {"block": start_block, "offset": start_offset}
        if not current_ids:
            current_ids = []
        current_ids.append(rid)
        current.extend(line)
    if current:
        flush_block(current, blocks, ids_index, current_ids)
    # standard BGZF EOF marker block (empty)
    raw_file.extend(make_bgzf_block(b""))

    bgz_path.write_bytes(bytes(raw_file))
    sha = "sha256:" + hashlib.sha256(bytes(raw_file)).hexdigest()

    idx = {
        "format": "bgzf-jsonl",
        "dataset": name,
        "id_field": id_field,
        "count": len(records),
        "block_max_uncompressed": BLOCK_CAP,
        "blocks": blocks,
        "ids": ids_index,
    }
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

    return {
        "path": bgz_path, "index": idx_path, "meta_path": meta_path,
        "sha256": sha, "bytes": len(raw_file), "blocks": len(blocks),
    }, records


def build_meta(records: list, id_field: str, meta_fields, name: str, count: int) -> dict:
    if meta_fields is None:
        return {"dataset": name, "count": count, "id_field": id_field, "records": records}
    out = []
    for rec in records:
        item = {"id": rec.get(id_field)}
        for f in meta_fields:
            if f == "id":
                continue
            if f in rec:
                item[f] = rec[f]
        out.append(item)
    return {"dataset": name, "count": count, "id_field": id_field, "records": out}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--repo", default=".", help="site repository root (default: current directory)")
    parser.add_argument("--out", default="dist", help="output root directory (default: dist)")
    parser.add_argument("--version", help="dataset_version override (default: git commit + timestamp)")
    parser.add_argument("--no-copy-fallback", action="store_true", help="do not copy canonical JSON fallback into dist root")
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    out_root = Path(args.out).resolve()
    data_dir = out_root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    for stale in data_dir.glob("*"):
        if stale.is_file():
            stale.unlink()

    generated_at = now_iso()
    commit = git_commit(repo)
    dataset_version = args.version or (f"{commit}-{generated_at}" if commit else generated_at)
    manifest = {
        "schema_version": 1,
        "dataset_version": dataset_version,
        "source_commit": commit,
        "generated_at": generated_at,
        "block_format": "bgzf-jsonl",
        "datasets": {},
    }

    summary = {}
    for cfg in BUILD_DATASETS:
        records, _ = load_records(repo, cfg)
        records = [r for r in records if isinstance(r, dict) and r.get(cfg["id_field"]) is not None]
        records_sorted = sorted(records, key=lambda r: str(r.get(cfg["id_field"])))
        info, records_sorted = build_one_dataset(cfg["name"], records, cfg["id_field"], data_dir, out_root, cfg["file"])
        meta = build_meta(records_sorted, cfg["id_field"], cfg.get("meta_fields"), cfg["name"], len(records_sorted))
        info["meta_path"].write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        manifest["datasets"][cfg["name"]] = {
            "count": len(records_sorted),
            "id_field": cfg["id_field"],
            "fallback_json": f"../{cfg['file']}",
            "meta": f"{cfg['name']}.meta.json",
            "binary": {
                "format": "bgzf-jsonl",
                "path": f"{cfg['name']}.jsonl.bgz",
                "index": f"{cfg['name']}.idx.json",
                "meta": f"{cfg['name']}.meta.json",
                "sha256": info["sha256"],
                "bytes": info["bytes"],
                "block_max_uncompressed": BLOCK_CAP,
                "eof_marker": True,
            },
        }
        if not args.no_copy_fallback:
            target = out_root / cfg["file"]
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(repo / cfg["file"], target)
        summary[cfg["name"]] = {"count": len(records_sorted), "blocks": info["blocks"], "bytes": info["bytes"], "sha256": info["sha256"]}

    # Copy curation ledgers (text only) for static deployments.
    cur_src = repo / "curation"
    cur_dst = out_root / "curation"
    if cur_src.exists():
        cur_dst.mkdir(parents=True, exist_ok=True)
        for name in ("verifications.json", "contributors.json", "reviews.jsonl"):
            src = cur_src / name
            if src.exists():
                shutil.copy2(src, cur_dst / name)

    (data_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "out": str(out_root),
        "dataset_version": dataset_version,
        "datasets": summary,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

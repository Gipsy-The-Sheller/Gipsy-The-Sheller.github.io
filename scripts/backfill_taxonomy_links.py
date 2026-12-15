#!/usr/bin/env python3
"""Backfill explicit TAXid cross-links in taxonomy.json.

Adds:
  - valid_tax_id: the TAXid matching valid_aphia_id (self for accepted names)
  - synonyms[].tax_id: TAXid matching each synonym entry's aphia_id (when present)

Usage:
  python scripts/backfill_taxonomy_links.py [--repo .] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=".")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    repo = Path(args.repo).resolve()
    path = repo / "taxonomy.json"
    raw = path.read_text(encoding="utf-8")
    data = json.loads(raw)

    aphia_to_tax = {}
    dup_aphia = []
    for t in data:
        aph = t.get("aphia_id")
        if aph is None or aph == "":
            continue
        try:
            key = int(aph)
        except (TypeError, ValueError):
            key = aph
        if key in aphia_to_tax and aphia_to_tax[key] != t.get("id"):
            dup_aphia.append((key, aphia_to_tax[key], t.get("id")))
        else:
            aphia_to_tax[key] = t.get("id")
    name_to_tax = {}
    for t in data:
        name = str(t.get("name") or "").strip().lower()
        if name and name not in name_to_tax:
            name_to_tax[name] = t.get("id")

    valid_added = 0
    valid_unresolved = []
    syn_added = 0
    syn_unresolved = 0
    for t in data:
        target_aphia = t.get("valid_aphia_id")
        target_id = None
        if target_aphia not in (None, ""):
            try:
                target_id = aphia_to_tax.get(int(target_aphia))
            except (TypeError, ValueError):
                target_id = aphia_to_tax.get(target_aphia)
        if target_id is None and str(t.get("status") or "").lower() == "accepted":
            target_id = t.get("id")
        if target_id:
            if t.get("valid_tax_id") != target_id:
                t["valid_tax_id"] = target_id
                valid_added += 1
        elif target_aphia not in (None, "") and not t.get("valid_tax_id"):
            valid_unresolved.append({"id": t.get("id"), "name": t.get("name"), "valid_aphia_id": target_aphia})
        for syn in t.get("synonyms") or []:
            if not isinstance(syn, dict):
                continue
            sid = None
            if syn.get("aphia_id") not in (None, ""):
                try:
                    sid = aphia_to_tax.get(int(syn["aphia_id"]))
                except (TypeError, ValueError):
                    sid = aphia_to_tax.get(syn["aphia_id"])
            if sid is None and syn.get("name"):
                sid = name_to_tax.get(str(syn["name"]).strip().lower())
            if sid:
                if syn.get("tax_id") != sid:
                    syn["tax_id"] = sid
                    syn_added += 1
            else:
                syn_unresolved += 1

    out = json.dumps(data, ensure_ascii=False, indent=2)
    if raw.endswith("\n"):
        out += "\n"
    print(json.dumps({
        "taxa": len(data),
        "valid_tax_id_added_or_updated": valid_added,
        "synonym_tax_id_added_or_updated": syn_added,
        "valid_unresolved": valid_unresolved,
        "synonyms_unresolved": syn_unresolved,
        "duplicate_aphia": dup_aphia[:5],
        "dry_run": args.dry_run,
    }, ensure_ascii=False, indent=2))
    if not args.dry_run and out != raw:
        path.write_text(out, encoding="utf-8")


if __name__ == "__main__":
    main()

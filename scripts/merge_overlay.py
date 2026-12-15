#!/usr/bin/env python3
"""Merge a DCTM browser overlay JSON into canonical data and curation ledgers.

Usage:
    python scripts/merge_overlay.py --overlay dctm-overlay.json --repo . --dry-run
    python scripts/merge_overlay.py --overlay dctm-overlay.json --repo .

The overlay format matches the export from the DCTM main site 审核 / 维护 mode:
  kind = "dctm-overlay", schema_version = 1
  reviews[]:       {dataset, id, decision, note, at}
  verifications[]: {dataset, id, verified, stale, basis, at}
  edits[]:         {op: set|add_field|remove_field, dataset, id, field,
                    old_value, new_value, value, field_type, field_label, at}

Conflicts (unknown ids, protected fields, old_value mismatch) are reported and
skipped rather than overwritten.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

DATASETS = {
    "literature": {"file": "literature.json"},
    "taxonomy": {"file": "taxonomy.json"},
    "sample": {"file": "sample.json"},
    "molecular": {"file": "molecular_resources.json"},
    "ortholog": {"file": "orthologs.json"},
    "zjxc": {"file": "zjxc.json", "list_key": "specimens"},
}
META_KEYS = {"contributors", "provenance", "verification", "verifications"}
PROTECTED_FIELDS = {"id", "contributors", "provenance", "verification", "verifications"}
CUSTOM_KEY_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,40}$")
ORCID_RE = re.compile(r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$")


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def js_normalize(value):
    """Normalize values so Python JSON serialization matches JS JSON.stringify
    for hashing (integral floats become ints, keys sorted by caller)."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [js_normalize(v) for v in value]
    if isinstance(value, dict):
        return {k: js_normalize(v) for k, v in value.items()}
    return value


def canonical_json(value) -> str:
    return json.dumps(js_normalize(value), ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def content_hash(record: dict) -> str:
    filtered = {k: v for k, v in record.items() if k not in META_KEYS}
    return "sha256:" + hashlib.sha256(canonical_json(filtered).encode("utf-8")).hexdigest()


def norm_value(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return str(value)


def load_json(path: Path, default=None):
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


class DatasetStore:
    def __init__(self, repo: Path):
        self.repo = repo
        self.data = {}
        self.records = {}
        self.trailing_newline = {}
        self.text_cache = {}
        for ds, cfg in DATASETS.items():
            path = repo / cfg["file"]
            if not path.exists():
                continue
            raw = path.read_text(encoding="utf-8")
            self.text_cache[ds] = raw
            self.trailing_newline[ds] = raw.endswith("\n")
            data = json.loads(raw)
            self.data[ds] = data
            if cfg.get("list_key"):
                records = data.get(cfg["list_key"], []) if isinstance(data, dict) else []
            else:
                records = data if isinstance(data, list) else []
            self.records[ds] = {}
            for rec in records:
                if isinstance(rec, dict) and rec.get("id") is not None:
                    self.records[ds][str(rec["id"])] = rec
        self.dirty = set()

    def find_record(self, dataset: str, record_id: str):
        if dataset not in self.records:
            return None
        return self.records[dataset].get(str(record_id))

    def write_dirty(self):
        for ds in sorted(self.dirty):
            path = self.repo / DATASETS[ds]["file"]
            text = json.dumps(self.data[ds], ensure_ascii=False, indent=2)
            if self.trailing_newline.get(ds, True):
                text += "\n"
            path.write_text(text, encoding="utf-8")


class CurationStore:
    def __init__(self, repo: Path, dry_run: bool):
        self.repo = repo
        self.dry_run = dry_run
        self.dir = repo / "curation"
        self.verifications_path = self.dir / "verifications.json"
        self.contributors_path = self.dir / "contributors.json"
        self.reviews_path = self.dir / "reviews.jsonl"
        v = load_json(self.verifications_path, {"schema_version": 1, "items": {}})
        if not isinstance(v, dict):
            v = {"schema_version": 1, "items": {}}
        v.setdefault("schema_version", 1)
        if not isinstance(v.get("items"), dict):
            v["items"] = {}
        self.verifications = v
        c = load_json(self.contributors_path, {"schema_version": 1, "contributors": {}})
        if not isinstance(c, dict):
            c = {"schema_version": 1, "contributors": {}}
        c.setdefault("schema_version", 1)
        if not isinstance(c.get("contributors"), dict):
            c["contributors"] = {}
        self.contributors_doc = c
        self.contributors = c["contributors"]
        self.review_events = []
        self.curation_dirty = False

    def resolve_contributor(self, reviewer: dict, explicit_id: str | None):
        cid = (explicit_id or "").strip()
        name = str((reviewer or {}).get("name") or "").strip()
        contact = str((reviewer or {}).get("contact") or "").strip()
        if cid:
            return cid, False
        if not name:
            return "anonymous", False
        for existing_id, profile in self.contributors.items():
            if not isinstance(profile, dict):
                continue
            if str(profile.get("name") or "").strip().lower() == name.lower():
                return existing_id, False
            if profile.get("orcid") and contact and profile.get("orcid") == contact:
                return existing_id, False
        existing_nums = []
        for existing_id in self.contributors:
            m = re.match(r"^C-(\d+)$", str(existing_id))
            if m:
                existing_nums.append(int(m.group(1)))
        next_num = (max(existing_nums) if existing_nums else 0) + 1
        new_id = f"C-{next_num:04d}"
        profile = {"name": name}
        if contact and ORCID_RE.match(contact):
            profile["orcid"] = contact
        self.contributors[new_id] = profile
        self.curation_dirty = True
        return new_id, True

    def add_contributor_provenance(self, record: dict, cid: str, action: str, fields: list[str] | None, at: str):
        if not cid or cid == "anonymous":
            return
        contribs = record.get("contributors")
        if not isinstance(contribs, list):
            contribs = []
        if cid not in contribs:
            contribs.append(cid)
        record["contributors"] = sorted(str(c) for c in contribs)
        prov = record.get("provenance")
        if not isinstance(prov, list):
            prov = []
        event = {"contributor_id": cid, "action": action, "at": at or now_iso()}
        if fields:
            event["fields"] = fields
        prov.append(event)
        record["provenance"] = prov

    def apply_verification(self, dataset: str, record_id: str, event: dict, cid: str, record: dict, at: str):
        key = f"{dataset}:{record_id}"
        verified = bool(event.get("verified"))
        basis = str(event.get("basis") or "")
        if verified:
            self.verifications["items"][key] = {
                "verified": True,
                "by": cid if cid != "anonymous" else str(event.get("by") or "anonymous"),
                "at": at or now_iso(),
                "basis": basis,
                "record_hash": content_hash(record),
            }
        else:
            prev = self.verifications["items"].get(key)
            entry = {
                "verified": False,
                "stale": bool(event.get("stale")),
                "by": cid if cid != "anonymous" else (prev or {}).get("by", ""),
                "at": at or now_iso(),
                "basis": basis,
            }
            if prev and isinstance(prev, dict) and prev.get("verified"):
                entry["previous"] = {
                    "by": prev.get("by", ""), "at": prev.get("at", ""),
                    "basis": prev.get("basis", ""), "record_hash": prev.get("record_hash", ""),
                }
            self.verifications["items"][key] = entry
        self.curation_dirty = True

    def save(self):
        if self.dry_run:
            return
        self.dir.mkdir(parents=True, exist_ok=True)
        if self.curation_dirty:
            self.verifications_path.write_text(
                json.dumps(self.verifications, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
            self.contributors_path.write_text(
                json.dumps(self.contributors_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
        if self.review_events:
            with self.reviews_path.open("a", encoding="utf-8", newline="\n") as fh:
                for event in self.review_events:
                    fh.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")


TAXONOMY_LEVEL_OPTIONS = {
    "Species", "Subspecies", "Variety", "Genus", "Tribe",
    "Subfamily", "Family", "Superfamily", "Order", "Subclass",
}
TAXONOMY_TYPE_OPTIONS = {"new taxon", "new combination", "new status", "new nomen"}
RESTRICTED_TAXONOMY_FIELDS = {"parent_tax_id", "lit_id", "level", "type"}


def taxonomy_edit_error(store: DatasetStore, record_id: str, field: str, value):
    if field == "parent_tax_id":
        parent_val = str(value or "").strip()
        if not parent_val or parent_val == str(record_id) or parent_val not in store.records.get("taxonomy", {}):
            return "parent_tax_id must be an existing TAXid selected from options"
    elif field == "lit_id":
        lit_val = str(value or "").strip()
        if not lit_val or lit_val not in store.records.get("literature", {}):
            return "lit_id must be an existing LITid selected from options"
    elif field == "level":
        if str(value) not in TAXONOMY_LEVEL_OPTIONS:
            return "level must be one of the allowed taxonomy levels"
    elif field == "type":
        if str(value) not in TAXONOMY_TYPE_OPTIONS:
            return "type must be new taxon, new combination, new status or new nomen"
    return None


def normalize_edit_op(op: str) -> str:
    val = str(op or "set").strip()
    if val not in ("set", "add_field", "remove_field"):
        return "set"
    return val


def apply_edits(store: DatasetStore, overlay: dict, cid: str, report: dict):
    edits = overlay.get("edits")
    if not isinstance(edits, list):
        return set(), set()
    edits_sorted = sorted(
        enumerate(edits), key=lambda pair: (str((pair[1] or {}).get("at") or ""), pair[0])
    )
    edited_keys = set()
    explicitly_verified = set()
    applied = 0
    for _, edit in edits_sorted:
        if not isinstance(edit, dict):
            continue
        dataset = str(edit.get("dataset") or "")
        record_id = str(edit.get("id") or "")
        field = str(edit.get("field") or "").strip()
        op = normalize_edit_op(edit.get("op"))
        at = str(edit.get("at") or now_iso())
        if dataset not in DATASETS:
            report["conflicts"].append({"type": "edit", "reason": "unknown dataset", "dataset": dataset, "id": record_id, "field": field})
            continue
        record = store.find_record(dataset, record_id)
        if record is None:
            report["conflicts"].append({"type": "edit", "reason": "record not found", "dataset": dataset, "id": record_id, "field": field})
            continue
        if not field:
            report["conflicts"].append({"type": "edit", "reason": "missing field", "dataset": dataset, "id": record_id})
            continue
        if field in PROTECTED_FIELDS or field.startswith("verification"):
            report["conflicts"].append({"type": "edit", "reason": "protected field", "dataset": dataset, "id": record_id, "field": field})
            continue
        is_custom = field.startswith("custom_fields.")
        if is_custom:
            custom_key = field[len("custom_fields."):]
            if not CUSTOM_KEY_RE.match(custom_key):
                report["conflicts"].append({"type": "edit", "reason": "invalid custom field key", "dataset": dataset, "id": record_id, "field": field})
                continue
            custom = record.get("custom_fields")
            if not isinstance(custom, dict):
                custom = {}
            current = custom.get(custom_key)
            exists = custom_key in custom
        else:
            # Allow nested dotted paths only for one level (field.subfield); protect meta keys.
            path_parts = field.split(".")
            if path_parts[0] in PROTECTED_FIELDS:
                report["conflicts"].append({"type": "edit", "reason": "protected field", "dataset": dataset, "id": record_id, "field": field})
                continue
            if len(path_parts) > 2:
                report["conflicts"].append({"type": "edit", "reason": "field path too deep", "dataset": dataset, "id": record_id, "field": field})
                continue
            if len(path_parts) == 2:
                parent = record.get(path_parts[0])
                if isinstance(parent, dict):
                    current = parent.get(path_parts[1])
                    exists = path_parts[1] in parent
                else:
                    current = None
                    exists = False
            else:
                current = record.get(field)
                exists = field in record

        if op == "remove_field":
            if dataset == "taxonomy" and field in RESTRICTED_TAXONOMY_FIELDS:
                report["conflicts"].append({
                    "type": "edit", "reason": f"{field} cannot be removed; it must be selected from allowed options",
                    "dataset": dataset, "id": record_id, "field": field
                })
                continue
            if not exists:
                report["conflicts"].append({"type": "edit", "reason": "field does not exist", "dataset": dataset, "id": record_id, "field": field})
                continue
            expected_old = edit.get("old_value")
            if expected_old is not None and norm_value(expected_old) != norm_value(current):
                report["conflicts"].append({
                    "type": "conflict", "reason": "old_value mismatch", "dataset": dataset,
                    "id": record_id, "field": field, "expected": expected_old, "actual": current
                })
                continue
            if is_custom:
                custom.pop(custom_key, None)
                if not custom and "custom_fields" in record:
                    del record["custom_fields"]
            elif len(field.split(".")) == 2:
                record[field.split(".")[0]].pop(field.split(".")[1], None)
            else:
                del record[field]
            at_used = at
        else:
            if op == "set" or is_custom:
                expected_old = edit.get("old_value")
                if expected_old is not None:
                    if norm_value(expected_old) != norm_value(current if exists else None):
                        report["conflicts"].append({
                            "type": "conflict", "reason": "old_value mismatch", "dataset": dataset,
                            "id": record_id, "field": field, "expected": expected_old, "actual": current
                        })
                        continue
                value = edit.get("new_value") if edit.get("new_value") is not None else edit.get("value")
                if dataset == "taxonomy":
                    err = taxonomy_edit_error(store, record_id, field, value)
                    if err:
                        report["conflicts"].append({
                            "type": "edit", "reason": err,
                            "dataset": dataset, "id": record_id, "field": field, "value": value
                        })
                        continue
                if not exists and op == "set" and expected_old is None and not is_custom:
                    # Creating a new top-level field via op=set is allowed only if not protected; design uses custom_fields.
                    pass
                if is_custom:
                    custom[custom_key] = value
                    record["custom_fields"] = custom
                elif len(field.split(".")) == 2:
                    parent_key, child_key = field.split(".")
                    parent = record.get(parent_key)
                    if not isinstance(parent, dict):
                        parent = {}
                        record[parent_key] = parent
                    parent[child_key] = value
                else:
                    record[field] = value
                at_used = at
            elif op == "add_field":
                # Non-custom add_field: treat as set of a new top-level field.
                expected_old = edit.get("old_value")
                if exists and expected_old is not None and norm_value(expected_old) != norm_value(current):
                    report["conflicts"].append({
                        "type": "conflict", "reason": "old_value mismatch", "dataset": dataset,
                        "id": record_id, "field": field, "expected": expected_old, "actual": current
                    })
                    continue
                value = edit.get("value") if edit.get("value") is not None else edit.get("new_value")
                if dataset == "taxonomy":
                    err = taxonomy_edit_error(store, record_id, field, value)
                    if err:
                        report["conflicts"].append({
                            "type": "edit", "reason": err,
                            "dataset": dataset, "id": record_id, "field": field, "value": value
                        })
                        continue
                record[field] = value
                at_used = at
            else:
                continue

        store.dirty.add(dataset)
        edited_keys.add(f"{dataset}:{record_id}")
        if cid and cid != "anonymous":
            store_curation = report.get("_curation")
            if store_curation is not None:
                store_curation.add_contributor_provenance(record, cid, "edit", [field], at_used)
        applied += 1
    report["counts"]["edits_applied"] = applied
    return edited_keys, explicitly_verified


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--overlay", required=True, help="dctm-overlay JSON exported by the site")
    parser.add_argument("--repo", default=".", help="site repository root (default: current directory)")
    parser.add_argument("--dry-run", action="store_true", help="validate and report without writing files")
    parser.add_argument("--report", help="write JSON merge report to this path")
    parser.add_argument("--contributor-id", help="force contributor id (C-xxxx) for this overlay")
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    overlay_path = Path(args.overlay)
    try:
        overlay = json.loads(overlay_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"Could not read overlay JSON: {exc}", file=sys.stderr)
        return 2
    if not isinstance(overlay, dict):
        print("Overlay JSON must be an object", file=sys.stderr)
        return 2

    report = {
        "overlay": str(overlay_path),
        "repo": str(repo),
        "dry_run": bool(args.dry_run),
        "generated_at": now_iso(),
        "reviewer": overlay.get("reviewer") if isinstance(overlay.get("reviewer"), dict) else {},
        "counts": {
            "reviews": 0, "edits_applied": 0, "verifications_applied": 0,
            "stale_marked": 0, "conflicts": 0, "dataset_files_changed": [],
        },
        "conflicts": [],
        "contributor": None,
        "new_contributor": False,
    }

    store = DatasetStore(repo)
    cur = CurationStore(repo, args.dry_run)
    reviewer = report["reviewer"]
    cid, is_new = cur.resolve_contributor(reviewer, args.contributor_id)
    report["contributor"] = cid
    report["new_contributor"] = is_new

    # 1) Reviews -> append-only ledger
    reviews = overlay.get("reviews")
    if isinstance(reviews, list):
        for rev in reviews:
            if not isinstance(rev, dict):
                continue
            dataset = str(rev.get("dataset") or "")
            record_id = str(rev.get("id") or "")
            decision = str(rev.get("decision") or "")
            note = str(rev.get("note") or "")
            if not dataset or not record_id:
                continue
            if dataset not in DATASETS:
                report["conflicts"].append({"type": "review", "reason": "unknown dataset", "dataset": dataset, "id": record_id})
                continue
            if store.find_record(dataset, record_id) is None:
                report["conflicts"].append({"type": "review", "reason": "record not found", "dataset": dataset, "id": record_id})
                continue
            if decision not in ("approved", "unsure", "rejected", ""):
                report["conflicts"].append({"type": "review", "reason": "invalid decision", "dataset": dataset, "id": record_id, "decision": decision})
                continue
            if not decision and not note:
                continue
            event = {
                "dataset": dataset, "id": record_id, "decision": decision, "note": note,
                "contributor_id": cid, "reviewer_name": str(reviewer.get("name") or ""),
                "at": str(rev.get("at") or now_iso()), "merged_at": now_iso(),
            }
            cur.review_events.append(event)
            report["counts"]["reviews"] += 1

    # 2) Edits -> canonical records
    report["_curation"] = cur
    edited_keys, _ = apply_edits(store, overlay, cid, report)
    report.pop("_curation", None)

    # 3) Verifications -> verification ledger (after edits so hashes reflect merged content)
    verifications = overlay.get("verifications")
    reverified = set()
    verification_applied = 0
    if isinstance(verifications, list):
        for ver in verifications:
            if not isinstance(ver, dict):
                continue
            dataset = str(ver.get("dataset") or "")
            record_id = str(ver.get("id") or "")
            if dataset not in DATASETS:
                report["conflicts"].append({"type": "verification", "reason": "unknown dataset", "dataset": dataset, "id": record_id})
                continue
            record = store.find_record(dataset, record_id)
            if record is None:
                report["conflicts"].append({"type": "verification", "reason": "record not found", "dataset": dataset, "id": record_id})
                continue
            at = str(ver.get("at") or now_iso())
            cur.apply_verification(dataset, record_id, ver, cid, record, at)
            verification_applied += 1
            key = f"{dataset}:{record_id}"
            if ver.get("verified") is True:
                reverified.add(key)
                cur.add_contributor_provenance(record, cid, "verify", None, at)
                store.dirty.add(dataset)
            elif key in edited_keys:
                # Explicitly withdrawn/updated verification is not stale.
                pass
            report["counts"]["verifications_applied"] = verification_applied

    # 4) Any pre-existing verified record changed by edits becomes stale unless re-verified here.
    stale_count = 0
    for key in sorted(edited_keys):
        if key in reverified:
            continue
        dataset, record_id = key.split(":", 1)
        record = store.find_record(dataset, record_id)
        if record is None:
            continue
        item = cur.verifications["items"].get(key)
        if not isinstance(item, dict) or not item.get("verified"):
            continue
        new_hash = content_hash(record)
        if item.get("record_hash") and item.get("record_hash") == new_hash:
            continue
        item["previous"] = {
            "verified": True, "by": item.get("by", ""), "at": item.get("at", ""),
            "basis": item.get("basis", ""), "record_hash": item.get("record_hash", ""),
        }
        item["verified"] = False
        item["stale"] = True
        item["stale_at"] = now_iso()
        item["stale_reason"] = "content changed after merge (record_hash mismatch)"
        cur.curation_dirty = True
        stale_count += 1
    report["counts"]["stale_marked"] = stale_count

    report["counts"]["conflicts"] = len(report["conflicts"])
    report["counts"]["dataset_files_changed"] = sorted(store.dirty)
    report["curation_would_change"] = cur.curation_dirty or bool(cur.review_events)

    if not args.dry_run:
        store.write_dirty()
        cur.save()
        report["written"] = True
    else:
        report["written"] = False

    report_path = Path(args.report) if args.report else None
    if report_path:
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({
        "dry_run": report["dry_run"],
        "contributor": report["contributor"],
        "new_contributor": report["new_contributor"],
        "counts": report["counts"],
        "written": report["written"],
        "report": str(report_path) if report_path else None,
    }, ensure_ascii=False, indent=2))
    return 1 if report["conflicts"] else 0


if __name__ == "__main__":
    sys.exit(main())

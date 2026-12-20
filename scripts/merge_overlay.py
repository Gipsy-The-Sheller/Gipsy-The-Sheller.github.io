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
  creations[]:     {dataset, id, record, at}
  deletions[]:     {dataset, id, at}   (taxonomy / sample / molecular only)

Conflicts (unknown ids, protected fields, old_value mismatch) are reported and
skipped rather than overwritten.
"""
from __future__ import annotations

import argparse
import copy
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
    "taxonomist": {"file": "taxonomists.json"},
    "institution": {"file": "institutions.json"},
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
TAXONOMY_TYPE_OPTIONS = {"new taxon", "new combination", "new status", "new nomen", "common record"}
TAXONOMY_INHERIT_REQUIRED_TYPES = {"new combination", "new status", "new nomen", "common record"}
TAXONOMY_INHERITABLE_TYPES = {"new taxon", "new combination", "new status", "new nomen"}
RESTRICTED_TAXONOMY_FIELDS = {"parent_tax_id", "inherited_tax_id", "lit_id", "level", "type"}


def taxonomy_edit_error(store: DatasetStore, record_id: str, field: str, value):
    taxonomy_map = store.records.get("taxonomy", {})
    record = taxonomy_map.get(str(record_id)) or {}
    if field == "name":
        if str(record.get("type") or "").strip() == "common record":
            return "common record name is derived from inherited_tax_id and cannot be edited or saved"
        if not str(value or "").strip():
            return "name is required"
    elif field == "inherited_tax_id":
        inherited_val = str(value or "").strip()
        if not inherited_val or inherited_val == str(record_id) or inherited_val not in taxonomy_map:
            return "inherited_tax_id must be an existing TAXid selected from options"
        target = taxonomy_map.get(inherited_val) or {}
        if str(target.get("type") or "").strip() not in TAXONOMY_INHERITABLE_TYPES:
            return "inherited_tax_id must reference new taxon, new combination, new status or new nomen (common record cannot be inherited)"
    elif field == "parent_tax_id":
        parent_val = str(value or "").strip()
        if not parent_val or parent_val == str(record_id) or parent_val not in taxonomy_map:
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
            return "type must be new taxon, new combination, new status, new nomen or common record"
        if str(value) in TAXONOMY_INHERIT_REQUIRED_TYPES:
            if not str(record.get("inherited_tax_id") or "").strip():
                return "type %s requires an inherited_tax_id" % value
    return None


def normalize_author_token(token: str) -> str:
    tok = str(token or "").strip()
    if tok.lower().startswith("auth-"):
        return "AUTH-" + tok[5:].strip()
    return tok


def author_tokens(value) -> list[str]:
    return [normalize_author_token(p) for p in re.split(r"[;\n]+", str(value or "")) if p.strip()]


def authors_reference_error(store: DatasetStore, value) -> str | None:
    taxonomists = store.records.get("taxonomist", {})
    for token in author_tokens(value):
        if token.lower().startswith("auth-") and token not in taxonomists:
            return f"authors references unknown AUTHid: {token}"
    return None


def record_field_edit_error(store: DatasetStore, dataset: str, record_id: str, field: str, value) -> str | None:
    if dataset == "taxonomy":
        err = taxonomy_edit_error(store, record_id, field, value)
        if err:
            return err
    if dataset in ("literature", "taxonomy") and field == "authors":
        err = authors_reference_error(store, value)
        if err:
            return err
    if dataset == "taxonomist" and field == "name" and not str(value or "").strip():
        return "taxonomist name is required"
    if dataset == "institution" and field in ("abbreviation", "name") and not str(value or "").strip():
        return f"institution {field} is required"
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
                err = record_field_edit_error(store, dataset, record_id, field, value)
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
                err = record_field_edit_error(store, dataset, record_id, field, value)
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

        if dataset == "taxonomy" and field == "type" and str(record.get("type") or "").strip() == "common record":
            record.pop("name", None)
        store.dirty.add(dataset)
        edited_keys.add(f"{dataset}:{record_id}")
        if cid and cid != "anonymous":
            store_curation = report.get("_curation")
            if store_curation is not None:
                store_curation.add_contributor_provenance(record, cid, "edit", [field], at_used)
        applied += 1
    report["counts"]["edits_applied"] = applied
    return edited_keys, explicitly_verified


CREATABLE_DATASETS = ("literature", "taxonomy", "sample", "molecular", "taxonomist", "institution")
DELETABLE_DATASETS = ("taxonomy", "sample", "molecular")
MOLECULAR_TYPES = {"dna_barcode", "genome_assembly", "sra", "bioproject", "biosample"}


def apply_deletions(store: DatasetStore, overlay: dict, report: dict):
    deletions = overlay.get("deletions")
    if not isinstance(deletions, list):
        return set()
    deleted_keys = set()
    applied = 0
    for item in deletions:
        if not isinstance(item, dict):
            continue
        dataset = str(item.get("dataset") or "").strip()
        record_id = str(item.get("id") or "").strip()
        if dataset not in DELETABLE_DATASETS:
            report["conflicts"].append({
                "type": "deletion", "reason": "unsupported dataset for deletion",
                "dataset": dataset, "id": record_id
            })
            continue
        if not record_id:
            report["conflicts"].append({
                "type": "deletion", "reason": "missing id", "dataset": dataset, "id": ""
            })
            continue
        key = f"{dataset}:{record_id}"
        if key in deleted_keys:
            report["conflicts"].append({
                "type": "deletion", "reason": "duplicate deletion in overlay",
                "dataset": dataset, "id": record_id
            })
            continue
        record = store.find_record(dataset, record_id)
        if record is None:
            report["conflicts"].append({
                "type": "deletion", "reason": "record not found",
                "dataset": dataset, "id": record_id
            })
            continue
        data = store.data.get(dataset, [])
        removed = False
        for idx, existing in enumerate(data):
            if existing is record or (isinstance(existing, dict) and str(existing.get("id") or "") == record_id):
                data.pop(idx)
                removed = True
                break
        if not removed:
            report["conflicts"].append({
                "type": "deletion", "reason": "record missing from dataset list",
                "dataset": dataset, "id": record_id
            })
            continue
        store.records.get(dataset, {}).pop(record_id, None)
        store.dirty.add(dataset)
        deleted_keys.add(key)
        applied += 1
    report["counts"]["deletions_applied"] = applied
    return deleted_keys


def creation_structural_error(dataset: str, record: dict) -> str | None:
    if dataset not in CREATABLE_DATASETS:
        return "unsupported dataset for creation"
    if dataset == "literature":
        if not str(record.get("title") or "").strip():
            return "title is required"
    elif dataset == "taxonomy":
        if str(record.get("type") or "").strip() != "common record" and not str(record.get("name") or "").strip():
            return "name is required"
    elif dataset == "sample":
        if not str(record.get("tax_id") or "").strip():
            return "tax_id is required"
    elif dataset == "molecular":
        if not str(record.get("accession") or "").strip():
            return "accession is required"
        if str(record.get("type") or "") not in MOLECULAR_TYPES:
            return "type must be dna_barcode, genome_assembly, sra, bioproject or biosample"
    elif dataset == "taxonomist":
        if not str(record.get("name") or "").strip():
            return "name is required"
    elif dataset == "institution":
        if not re.match(r"^INST-", str(record.get("id") or "")):
            return "institution id must start with INST-"
        if not str(record.get("abbreviation") or "").strip():
            return "primary abbreviation is required"
        if not str(record.get("name") or "").strip():
            return "name is required"
    return None


def creation_reference_error(store: DatasetStore, dataset: str, record: dict, record_id: str) -> str | None:
    if dataset in ("literature", "taxonomy"):
        err = authors_reference_error(store, record.get("authors"))
        if err:
            return err
    if dataset == "taxonomy":
        level = str(record.get("level") or "")
        if level not in TAXONOMY_LEVEL_OPTIONS:
            return "level must be one of the allowed taxonomy levels"
        ttype = str(record.get("type") or "")
        if ttype not in TAXONOMY_TYPE_OPTIONS:
            return "type must be new taxon, new combination, new status, new nomen or common record"
        lit_id = str(record.get("lit_id") or "").strip()
        if lit_id and lit_id not in store.records.get("literature", {}):
            return "lit_id must be an existing LITid"
        inherited_id = str(record.get("inherited_tax_id") or "").strip()
        if ttype in TAXONOMY_INHERIT_REQUIRED_TYPES and not inherited_id:
            return "type %s requires an inherited_tax_id" % ttype
        if inherited_id:
            taxonomy_map = store.records.get("taxonomy", {})
            if inherited_id == str(record_id) or inherited_id not in taxonomy_map:
                return "inherited_tax_id must be an existing TAXid"
            target = taxonomy_map.get(inherited_id) or {}
            if str(target.get("type") or "").strip() not in TAXONOMY_INHERITABLE_TYPES:
                return "inherited_tax_id must reference new taxon, new combination, new status or new nomen (common record cannot be inherited)"
        parent_id = str(record.get("parent_tax_id") or "").strip()
        if parent_id and (parent_id == str(record_id) or parent_id not in store.records.get("taxonomy", {})):
            return "parent_tax_id must be an existing TAXid"
    elif dataset == "molecular":
        lit_id = str(record.get("lit_id") or "").strip()
        if lit_id and lit_id not in store.records.get("literature", {}):
            return "lit_id must be an existing LITid"
        tax_id = str(record.get("tax_id") or "").strip()
        if tax_id and tax_id not in store.records.get("taxonomy", {}):
            return "tax_id must be an existing TAXid"
    return None


def get_record_field(record: dict, field_path: str):
    parts = field_path.split(".")
    cur = record
    for part in parts:
        if not isinstance(cur, dict) or part not in cur:
            return False, None
        cur = cur[part]
    return True, cur


def set_record_field(record: dict, field_path: str, value):
    parts = field_path.split(".")
    if len(parts) == 1:
        record[parts[0]] = value
        return
    parent = record.get(parts[0])
    if not isinstance(parent, dict):
        parent = {}
        record[parts[0]] = parent
    parent[parts[1]] = value


def preview_creation_with_edits(store: DatasetStore, overlay: dict, dataset: str, record_id: str, record: dict) -> dict:
    """Return the effective created record after applying local edits that target it.

    The curation UI can store edits to a newly created record in edits[] (e.g.
    filling a required field after creation). Validate the final shape, while
    keeping the raw creation record for apply_edits' old_value checks.
    """
    effective = copy.deepcopy(record)
    edits = overlay.get("edits")
    if not isinstance(edits, list):
        return effective
    edits_sorted = sorted(enumerate(edits), key=lambda pair: (str((pair[1] or {}).get("at") or ""), pair[0]))
    for _, edit in edits_sorted:
        if not isinstance(edit, dict):
            continue
        if str(edit.get("dataset") or "") != dataset or str(edit.get("id") or "") != record_id:
            continue
        field = str(edit.get("field") or "").strip()
        if not field:
            continue
        if field in PROTECTED_FIELDS or field.startswith("verification"):
            continue
        op = normalize_edit_op(edit.get("op"))
        is_custom = field.startswith("custom_fields.")
        parts = field.split(".")
        if is_custom:
            custom_key = field[len("custom_fields."):]
            if not CUSTOM_KEY_RE.match(custom_key):
                continue
            custom = effective.get("custom_fields") if isinstance(effective.get("custom_fields"), dict) else {}
            exists = custom_key in custom
            current = custom.get(custom_key)
        else:
            if parts[0] in PROTECTED_FIELDS or len(parts) > 2:
                continue
            exists, current = get_record_field(effective, field)
        if op == "remove_field":
            if dataset == "taxonomy" and field in RESTRICTED_TAXONOMY_FIELDS:
                continue
            if not exists:
                continue
            expected_old = edit.get("old_value")
            if expected_old is not None and norm_value(expected_old) != norm_value(current):
                continue
            if is_custom:
                custom = effective.get("custom_fields")
                if isinstance(custom, dict):
                    custom.pop(custom_key, None)
                    if not custom:
                        effective.pop("custom_fields", None)
            elif len(parts) == 2:
                parent = effective.get(parts[0])
                if isinstance(parent, dict):
                    parent.pop(parts[1], None)
            else:
                effective.pop(field, None)
        else:
            expected_old = edit.get("old_value")
            if expected_old is not None and norm_value(expected_old) != norm_value(current if exists else None):
                continue
            value = edit.get("new_value") if edit.get("new_value") is not None else edit.get("value")
            err = record_field_edit_error(store, dataset, record_id, field, value)
            if err:
                continue
            if is_custom:
                custom = effective.get("custom_fields")
                if not isinstance(custom, dict):
                    custom = {}
                    effective["custom_fields"] = custom
                custom[custom_key] = value
            else:
                set_record_field(effective, field, value)
        if dataset == "taxonomy" and str(effective.get("type") or "").strip() == "common record":
            effective.pop("name", None)
    return effective


def apply_creations(store: DatasetStore, overlay: dict, cid: str, cur, report: dict):
    creations = overlay.get("creations")
    if not isinstance(creations, list):
        return set()
    prepared = []
    effective_by_key = {}
    seen_ids = set()
    for c in creations:
        if not isinstance(c, dict):
            continue
        dataset = str(c.get("dataset") or "").strip()
        record = c.get("record")
        at = str(c.get("at") or c.get("created_at") or now_iso())
        if dataset not in CREATABLE_DATASETS:
            report["conflicts"].append({
                "type": "creation", "reason": "unsupported dataset for creation",
                "dataset": dataset, "id": str(c.get("id") or "")
            })
            continue
        if not isinstance(record, dict):
            report["conflicts"].append({
                "type": "creation", "reason": "record object required",
                "dataset": dataset, "id": str(c.get("id") or "")
            })
            continue
        record_id = str(c.get("id") or record.get("id") or "").strip()
        if not record_id:
            report["conflicts"].append({
                "type": "creation", "reason": "missing id", "dataset": dataset, "id": ""
            })
            continue
        if (dataset, record_id) in seen_ids:
            report["conflicts"].append({
                "type": "creation", "reason": "duplicate id in overlay",
                "dataset": dataset, "id": record_id
            })
            continue
        if record_id in store.records.get(dataset, {}):
            report["conflicts"].append({
                "type": "creation", "reason": "record already exists",
                "dataset": dataset, "id": record_id
            })
            continue
        rec = copy.deepcopy(record)
        for meta_key in META_KEYS:
            rec.pop(meta_key, None)
        rec["id"] = record_id
        if dataset == "taxonomy" and str(rec.get("type") or "").strip() == "common record":
            rec.pop("name", None)
        effective = preview_creation_with_edits(store, overlay, dataset, record_id, rec)
        err = creation_structural_error(dataset, effective)
        if err:
            report["conflicts"].append({
                "type": "creation", "reason": err,
                "dataset": dataset, "id": record_id
            })
            continue
        if dataset not in store.records:
            store.records[dataset] = {}
            store.data[dataset] = []
        store.records[dataset][record_id] = rec
        store.data[dataset].append(rec)
        effective_by_key[(dataset, record_id)] = effective
        seen_ids.add((dataset, record_id))
        prepared.append((dataset, record_id, rec, at))

    applied = 0
    for dataset, record_id, rec, at in prepared:
        effective_rec = effective_by_key.get((dataset, record_id), rec)
        err = creation_reference_error(store, dataset, effective_rec, record_id)
        if err:
            store.records.get(dataset, {}).pop(record_id, None)
            try:
                store.data.get(dataset, []).remove(rec)
            except ValueError:
                pass
            report["conflicts"].append({
                "type": "creation", "reason": err,
                "dataset": dataset, "id": record_id
            })
            continue
        if cid and cid != "anonymous":
            cur.add_contributor_provenance(rec, cid, "create", None, at)
        store.dirty.add(dataset)
        applied += 1
    report["counts"]["creations_applied"] = applied
    return {f"{dataset}:{rid}" for dataset, rid, _, _ in prepared}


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
            "reviews": 0, "creations_applied": 0, "edits_applied": 0, "deletions_applied": 0, "verifications_applied": 0,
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

    # 1) Creations -> append new records before reviews/edits/verifications
    report["_curation"] = cur
    apply_creations(store, overlay, cid, cur, report)

    # 2) Reviews -> append-only ledger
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

    # 3) Edits -> canonical records
    edited_keys, _ = apply_edits(store, overlay, cid, report)

    # 3b) Deletions -> remove records (taxonomy / sample / molecular)
    deleted_keys = apply_deletions(store, overlay, report)
    cur_cleanup = report.get("_curation")
    if cur_cleanup is not None and deleted_keys:
        items = cur_cleanup.verifications.get("items", {})
        for key in sorted(deleted_keys):
            if key in items:
                items.pop(key, None)
                cur_cleanup.curation_dirty = True
    report.pop("_curation", None)

    # 4) Verifications -> verification ledger (after edits so hashes reflect merged content)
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

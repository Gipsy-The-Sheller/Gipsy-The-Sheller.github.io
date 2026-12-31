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
# Fields excluded from verification hashes / audit staleness checks.
# source_uses is a deprecated legacy MolluscaBase field that is no longer stored.
AUDIT_EXCLUDED_FIELDS = {"distribution", "source_uses"}
# Dataset-specific audit exclusions: TAXid ecological photos are not audited.
AUDIT_EXCLUDED_BY_DATASET = {"taxonomy": {"images"}}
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


def is_audit_excluded_field(dataset: str | None, field: str) -> bool:
    if field in AUDIT_EXCLUDED_FIELDS:
        return True
    return field in AUDIT_EXCLUDED_BY_DATASET.get(str(dataset or ""), set())


def content_hash(record: dict, dataset: str | None = None) -> str:
    filtered = {k: v for k, v in record.items() if k not in META_KEYS and not is_audit_excluded_field(dataset, k)}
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
                "record_hash": content_hash(record, dataset),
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
    "Species", "Subspecies", "Variety", "Genus", "Subgenus", "Tribe",
    "Subfamily", "Family", "Superfamily", "Order", "Subclass",
}
TAXONOMY_TYPE_OPTIONS = {"new taxon", "new combination", "new status", "new nomen", "new synonym", "type species designation", "common record", "re-description"}
TAXONOMY_INHERIT_REQUIRED_TYPES = {"new combination", "new status", "new nomen", "common record", "re-description"}
TAXONOMY_INHERITABLE_TYPES = {"new taxon", "new combination", "new status", "new nomen"}
TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS = {
    "name", "chinese_name", "level", "authority", "rank", "aphia_id",
    "valid_aphia_id", "status", "parent_tax_id", "zoobank", "molluscabase_url",
}
TAXONOMY_TYPE_SPECIES_MODES = {"monotypy", "original_designation", "tautonymy"}
TAXONOMY_TYPE_SPECIES_HOST_TYPES = {"new taxon", "new status", "new nomen"}
TAXONOMY_TYPE_SPECIES_LEVELS = {"species", "subspecies"}
TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS = {
    "name", "chinese_name", "level", "authority", "rank", "aphia_id",
    "valid_aphia_id", "status", "parent_tax_id", "zoobank", "molluscabase_url",
    "valid_tax_id", "verbatim_old_name",
}
TAXONOMY_NAME_FORBIDDEN_TYPES = {"common record", "re-description", "new synonym", "type species designation"}
RESTRICTED_TAXONOMY_FIELDS = {"parent_tax_id", "inherited_tax_id", "lit_id", "level", "type", "type_species_mode", "type_species_id"}


def is_genus_level(level) -> bool:
    return str(level or "").strip().lower() == "genus"


def is_type_species_level(level) -> bool:
    return str(level or "").strip().lower() in TAXONOMY_TYPE_SPECIES_LEVELS


def synonym_levels_compatible(a, b) -> bool:
    la = str(a or "").strip().lower()
    lb = str(b or "").strip().lower()
    if not la or not lb:
        return True
    if la == lb:
        return True
    return (la == "species" and lb == "subspecies") or (la == "subspecies" and lb == "species")


def sanitize_taxonomy_record(record: dict) -> dict:
    if not isinstance(record, dict):
        return record
    ttype = str(record.get("type") or "").strip()
    level = str(record.get("level") or "").strip()
    record.pop("source_uses", None)
    if ttype == "common record":
        record.pop("name", None)
    elif ttype == "re-description":
        record.pop("name", None)
        record.pop("level", None)
    elif ttype == "new synonym":
        for key in TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS:
            record.pop(key, None)
    elif ttype == "type species designation":
        for key in TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS:
            record.pop(key, None)
        record["level"] = "Genus"
        record.pop("type_species_mode", None)
    if not (ttype == "new taxon" and is_genus_level(level)) and ttype != "type species designation":
        record.pop("type_species_mode", None)
        record.pop("type_species_id", None)
    return record


def sanitize_molecular_record(record: dict) -> dict:
    if isinstance(record, dict):
        record.pop("tax_id", None)
    return record


def taxonomy_inherited_chain_contains(taxonomy_map: dict, start_id: str, needle_id: str) -> bool:
    current = str(start_id or "").strip()
    needle = str(needle_id or "").strip()
    if not current or not needle:
        return False
    seen = set()
    while current and current not in seen:
        if current == needle:
            return True
        seen.add(current)
        rec = taxonomy_map.get(current)
        if not isinstance(rec, dict):
            break
        current = str(rec.get("inherited_tax_id") or "").strip()
    return False


def taxonomy_synonym_error(taxonomy_map: dict, record: dict, record_id: str):
    rec = record or {}
    old_id = str(rec.get("inherited_tax_id") or "").strip()
    new_id = str(rec.get("valid_tax_id") or "").strip()
    if not new_id:
        return "new synonym requires a designated new taxon TAXid (valid_tax_id)"
    if new_id == str(record_id):
        return "designated new taxon cannot be the record itself"
    new_target = taxonomy_map.get(new_id)
    if not isinstance(new_target, dict):
        return "designated new taxon TAXid must be an existing TAXid"
    if str(new_target.get("type") or "").strip() in TAXONOMY_NAME_FORBIDDEN_TYPES:
        return "designated new taxon cannot be common record, re-description, new synonym or an action record"
    if old_id:
        if old_id == str(record_id):
            return "old-name TAXid cannot be the record itself"
        if old_id == new_id:
            return "old name and new name cannot be the same TAXid"
        old_target = taxonomy_map.get(old_id)
        if not isinstance(old_target, dict):
            return "old-name TAXid must be an existing TAXid"
        if str(old_target.get("type") or "").strip() in TAXONOMY_NAME_FORBIDDEN_TYPES:
            return "old name cannot be common record, re-description, new synonym or an action record"
        if not synonym_levels_compatible(old_target.get("level"), new_target.get("level")):
            return "old and new names must have the same level (Species and Subspecies may synonymize each other)"
        old_valid = str(old_target.get("valid_tax_id") or "").strip()
        if old_valid and old_valid != old_id and old_valid != new_id:
            return "old-name TAXid valid_tax_id conflicts with the designated new taxon"
        if taxonomy_inherited_chain_contains(taxonomy_map, new_id, old_id) or taxonomy_inherited_chain_contains(taxonomy_map, old_id, new_id):
            return "old and new names form an inheritance cycle or belong to the same treatment chain"
    if taxonomy_inherited_chain_contains(taxonomy_map, new_id, str(record_id)):
        return "designated new taxon inheritance chain cannot lead back to this record"
    return None


def taxonomy_type_species_id_error(taxonomy_map: dict, value, record_id: str):
    sp_id = str(value or "").strip()
    if not sp_id:
        return "type_species_id is required"
    if sp_id == str(record_id):
        return "type species TAXid cannot be the record itself"
    target = taxonomy_map.get(sp_id)
    if not isinstance(target, dict):
        return "type species TAXid must be an existing TAXid"
    if str(target.get("type") or "").strip() in TAXONOMY_NAME_FORBIDDEN_TYPES:
        return "type species cannot be a common record, re-description, new synonym or an action record"
    if not is_type_species_level(target.get("level")):
        return "type species must be Species or Subspecies"
    return None


def taxonomy_genus_type_species_error(taxonomy_map: dict, record: dict, record_id: str):
    rec = record or {}
    mode = str(rec.get("type_species_mode") or "").strip()
    if not mode:
        return "genus-level new taxon requires a type species mode (monotypy / original_designation / tautonymy)"
    if mode not in TAXONOMY_TYPE_SPECIES_MODES:
        return "type_species_mode must be monotypy, original_designation or tautonymy"
    return taxonomy_type_species_id_error(taxonomy_map, rec.get("type_species_id"), record_id)


def taxonomy_type_species_designation_error(taxonomy_map: dict, record: dict, record_id: str):
    rec = record or {}
    host_id = str(rec.get("inherited_tax_id") or "").strip()
    if not host_id:
        return "type species designation requires an inherited genus TAXid (inherited_tax_id)"
    if host_id == str(record_id):
        return "inherited genus TAXid cannot be the record itself"
    host = taxonomy_map.get(host_id)
    if not isinstance(host, dict):
        return "inherited genus TAXid must be an existing TAXid"
    if not is_genus_level(host.get("level")):
        return "inherited TAXid level must be Genus"
    if str(host.get("type") or "").strip() not in TAXONOMY_TYPE_SPECIES_HOST_TYPES:
        return "type species designation can only inherit a genus-level new taxon, new status (n. stat.) or new nomen (n. nom.) TAXid"
    return taxonomy_type_species_id_error(taxonomy_map, rec.get("type_species_id"), record_id)


def taxonomy_edit_error(store: DatasetStore, record_id: str, field: str, value, record_override: dict | None = None):
    taxonomy_map = store.records.get("taxonomy", {})
    record = record_override if isinstance(record_override, dict) else (taxonomy_map.get(str(record_id)) or {})
    current_type = str(record.get("type") or "").strip()
    effective_type = str(value or "").strip() if field == "type" else current_type
    if field == "status":
        return "taxonomy status is inferred automatically and cannot be edited"
    if field == "source_uses":
        return "source_uses is deprecated and cannot be edited or saved"
    if effective_type == "new synonym" and field in TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS:
        return "name, Chinese name, level, authority and related fields of new synonym are derived and cannot be edited"
    if effective_type == "type species designation" and field in TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS:
        return "name, Chinese name, level, authority and related fields of type species designation are derived and cannot be edited"
    if effective_type == "re-description" and field in ("name", "level"):
        return "name and level of re-description are derived from inherited_tax_id and cannot be edited or saved"
    if field == "valid_tax_id" and effective_type != "new synonym":
        return "valid_tax_id is disabled for %s records; only new synonym can set it" % (effective_type or "unspecified type")
    candidate = copy.deepcopy(record)
    candidate[field] = value
    if field == "name":
        if current_type == "common record":
            return "common record / re-description name is derived from inherited_tax_id and cannot be edited or saved"
        if not str(value or "").strip():
            return "name is required"
    elif field == "inherited_tax_id":
        inherited_val = str(value or "").strip()
        if effective_type == "type species designation":
            if not inherited_val or inherited_val == str(record_id) or inherited_val not in taxonomy_map:
                return "inherited_tax_id must be an existing genus TAXid selected from options"
            target = taxonomy_map.get(inherited_val) or {}
            if not is_genus_level(target.get("level")):
                return "inherited TAXid level must be Genus"
            if str(target.get("type") or "").strip() not in TAXONOMY_TYPE_SPECIES_HOST_TYPES:
                return "type species designation can only inherit a genus-level new taxon, new status or new nomen TAXid"
            if str(candidate.get("type_species_id") or "").strip():
                err = taxonomy_type_species_designation_error(taxonomy_map, candidate, record_id)
                if err:
                    return err
        elif effective_type == "new synonym":
            if inherited_val:
                target = taxonomy_map.get(inherited_val) or {}
                if inherited_val == str(record_id) or not isinstance(target, dict) or not target:
                    return "old-name TAXid must be an existing TAXid selected from options"
                if str(target.get("type") or "").strip() in TAXONOMY_NAME_FORBIDDEN_TYPES:
                    return "old-name TAXid cannot reference common record, re-description, new synonym or an action record"
                err = taxonomy_synonym_error(taxonomy_map, candidate, record_id)
                if err:
                    return err
        else:
            if not inherited_val or inherited_val == str(record_id) or inherited_val not in taxonomy_map:
                return "inherited_tax_id must be an existing TAXid selected from options"
            target = taxonomy_map.get(inherited_val) or {}
            if str(target.get("type") or "").strip() not in TAXONOMY_INHERITABLE_TYPES:
                return "inherited_tax_id must reference new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)"
    elif field == "type_species_mode":
        if not (effective_type == "new taxon" and is_genus_level(candidate.get("level"))):
            return "type_species_mode only applies to genus-level new taxon records"
        mode_val = str(value or "").strip()
        if not mode_val:
            return "genus-level new taxon requires type_species_mode"
        if mode_val not in TAXONOMY_TYPE_SPECIES_MODES:
            return "type_species_mode must be monotypy, original_designation or tautonymy"
    elif field == "type_species_id":
        applicable = effective_type == "type species designation" or (effective_type == "new taxon" and is_genus_level(candidate.get("level")))
        if not applicable:
            return "type_species_id only applies to genus-level new taxon or type species designation records"
        sp_err = taxonomy_type_species_id_error(taxonomy_map, value, record_id)
        if sp_err:
            return sp_err
        if effective_type == "type species designation" and str(candidate.get("inherited_tax_id") or "").strip():
            err = taxonomy_type_species_designation_error(taxonomy_map, candidate, record_id)
            if err:
                return err
    elif field == "valid_tax_id":
        valid_val = str(value or "").strip()
        if effective_type == "new synonym":
            if not str(candidate.get("lit_id") or "").strip():
                return "new synonym requires the literature LITid establishing the synonymy"
            lit_id = str(candidate.get("lit_id") or "").strip()
            if lit_id not in store.records.get("literature", {}):
                return "lit_id must be an existing LITid selected from options"
            err = taxonomy_synonym_error(taxonomy_map, candidate, record_id)
            if err:
                return err
        elif valid_val:
            if valid_val not in taxonomy_map:
                return "valid_tax_id must be an existing TAXid selected from options"
            target = taxonomy_map.get(valid_val) or {}
            if str(target.get("type") or "").strip() in TAXONOMY_NAME_FORBIDDEN_TYPES:
                return "valid_tax_id cannot reference common record, re-description, new synonym or an action record"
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
        for sid, syn in taxonomy_map.items():
            if not isinstance(syn, dict) or str(syn.get("type") or "").strip() != "new synonym":
                continue
            old_id = str(syn.get("inherited_tax_id") or "").strip()
            new_id = str(syn.get("valid_tax_id") or "").strip()
            if old_id != str(record_id) and new_id != str(record_id):
                continue
            old_rec = taxonomy_map.get(old_id) or {}
            new_rec = taxonomy_map.get(new_id) or {}
            old_level = value if old_id == str(record_id) else old_rec.get("level")
            new_level = value if new_id == str(record_id) else new_rec.get("level")
            if not synonym_levels_compatible(old_level, new_level):
                return "changing level would make existing new synonym %s incompatible" % sid
        for tid, rec in taxonomy_map.items():
            if not isinstance(rec, dict):
                continue
            if str(rec.get("type_species_id") or "").strip() == str(record_id) and not is_type_species_level(value):
                return "record %s is used as a type species; its level must remain Species or Subspecies" % tid
            if str(rec.get("type") or "").strip() == "type species designation" and str(rec.get("inherited_tax_id") or "").strip() == str(record_id) and not is_genus_level(value):
                return "record %s is inherited by a type species designation; its level must remain Genus" % tid
    elif field == "type":
        if str(value) not in TAXONOMY_TYPE_OPTIONS:
            return "type must be new taxon, new combination, new status, new nomen, new synonym, type species designation, common record or re-description"
        if str(value) in TAXONOMY_INHERIT_REQUIRED_TYPES:
            if not str(record.get("inherited_tax_id") or "").strip():
                return "type %s requires an inherited_tax_id" % value
        if str(value) == "new synonym":
            if not str(candidate.get("lit_id") or "").strip():
                return "new synonym requires the literature LITid establishing the synonymy"
            if str(candidate.get("lit_id") or "").strip() not in store.records.get("literature", {}):
                return "lit_id must be an existing LITid selected from options"
            err = taxonomy_synonym_error(taxonomy_map, candidate, record_id)
            if err:
                return err
        elif str(value) == "type species designation":
            if not str(candidate.get("lit_id") or "").strip():
                return "type species designation requires a literature LITid"
            if str(candidate.get("lit_id") or "").strip() not in store.records.get("literature", {}):
                return "lit_id must be an existing LITid selected from options"
            err = taxonomy_type_species_designation_error(taxonomy_map, candidate, record_id)
            if err:
                return err
        elif str(value) == "new taxon" and is_genus_level(candidate.get("level")):
            err = taxonomy_genus_type_species_error(taxonomy_map, candidate, record_id)
            if err:
                return err
        elif str(value) == "re-description":
            if not str(candidate.get("lit_id") or "").strip():
                return "re-description requires a literature LITid"
            if str(candidate.get("lit_id") or "").strip() not in store.records.get("literature", {}):
                return "lit_id must be an existing LITid selected from options"
            inherited_val = str(record.get("inherited_tax_id") or "").strip()
            if not inherited_val or inherited_val == str(record_id) or inherited_val not in taxonomy_map:
                return "re-description requires an existing inherited_tax_id"
            target = taxonomy_map.get(inherited_val) or {}
            if str(target.get("type") or "").strip() not in TAXONOMY_INHERITABLE_TYPES:
                return "inherited_tax_id must reference new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)"
        elif str(value) not in ("common record", "re-description"):
            if not str(record.get("name") or "").strip():
                return "name is required"
            if str(record.get("level") or "") not in TAXONOMY_LEVEL_OPTIONS:
                return "level must be one of the allowed taxonomy levels"
    elif field == "verbatim_old_name":
        pass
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


def record_field_edit_error(store: DatasetStore, dataset: str, record_id: str, field: str, value, record_override: dict | None = None) -> str | None:
    if dataset == "taxonomy":
        err = taxonomy_edit_error(store, record_id, field, value, record_override=record_override)
        if err:
            return err
    if dataset in ("literature", "taxonomy") and field == "authors":
        err = authors_reference_error(store, value)
        if err:
            return err
    if dataset == "sample" and field == "tax_id":
        tax_id = str(value or "").strip()
        tax_target = store.records.get("taxonomy", {}).get(tax_id)
        if tax_id and not isinstance(tax_target, dict):
            return "tax_id must be an existing TAXid"
        if isinstance(tax_target, dict) and str(tax_target.get("type") or "").strip() in ("new synonym", "type species designation"):
            return "sample tax_id cannot point to a new synonym or action record TAXid"
    if dataset == "molecular" and field == "tax_id":
        return "molecular tax_id field has been removed"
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


def build_taxonomy_edit_projections(store: DatasetStore, overlay: dict) -> dict:
    """Project the final record state for each taxonomy record with multiple edits.

    Field-by-field validation cannot represent coordinated changes (for example,
    changing a legacy ``higher taxon`` genus to ``new taxon`` while adding
    ``type_species_mode`` and ``type_species_id``). Validate each edit against
    this projected final state, while old_value checks still run sequentially.
    """
    edits = overlay.get("edits")
    if not isinstance(edits, list):
        return {}
    edits_sorted = sorted(enumerate(edits), key=lambda pair: (str((pair[1] or {}).get("at") or ""), pair[0]))
    groups = {}
    for _, edit in edits_sorted:
        if not isinstance(edit, dict):
            continue
        if str(edit.get("dataset") or "") != "taxonomy":
            continue
        rid = str(edit.get("id") or "")
        if not rid:
            continue
        groups.setdefault(rid, []).append(edit)
    projections = {}
    taxmap = store.records.get("taxonomy", {})
    for rid, edit_group in groups.items():
        if len(edit_group) < 2:
            continue
        current_record = taxmap.get(rid)
        if not isinstance(current_record, dict):
            continue
        work = copy.deepcopy(current_record)
        for edit in edit_group:
            field = str(edit.get("field") or "").strip()
            if not field:
                continue
            op = normalize_edit_op(edit.get("op"))
            is_custom = field.startswith("custom_fields.")
            parts = field.split(".")
            if is_custom:
                custom_key = field[len("custom_fields."):]
                if not CUSTOM_KEY_RE.match(custom_key):
                    continue
                custom = work.get("custom_fields") if isinstance(work.get("custom_fields"), dict) else {}
                exists = custom_key in custom
                current = custom.get(custom_key)
            else:
                if parts[0] in PROTECTED_FIELDS or len(parts) > 2:
                    continue
                exists, current = get_record_field(work, field)
            if op == "remove_field":
                if field in RESTRICTED_TAXONOMY_FIELDS or not exists:
                    continue
                expected_old = edit.get("old_value")
                if expected_old is not None and norm_value(expected_old) != norm_value(current):
                    continue
                if is_custom:
                    custom = work.get("custom_fields")
                    if isinstance(custom, dict):
                        custom.pop(custom_key, None)
                        if not custom:
                            work.pop("custom_fields", None)
                elif len(parts) == 2:
                    parent = work.get(parts[0])
                    if isinstance(parent, dict):
                        parent.pop(parts[1], None)
                else:
                    work.pop(field, None)
                continue
            expected_old = edit.get("old_value")
            if expected_old is not None and norm_value(expected_old) != norm_value(current if exists else None):
                continue
            value = edit.get("new_value") if edit.get("new_value") is not None else edit.get("value")
            if is_custom:
                custom = work.get("custom_fields")
                if not isinstance(custom, dict):
                    custom = {}
                    work["custom_fields"] = custom
                custom[custom_key] = value
            else:
                set_record_field(work, field, value)
        sanitize_taxonomy_record(work)
        projections[rid] = work
    return projections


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
    taxonomy_projections = build_taxonomy_edit_projections(store, overlay)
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
                override = taxonomy_projections.get(record_id) if dataset == "taxonomy" else None
                err = record_field_edit_error(store, dataset, record_id, field, value, record_override=override)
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
                override = taxonomy_projections.get(record_id) if dataset == "taxonomy" else None
                err = record_field_edit_error(store, dataset, record_id, field, value, record_override=override)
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

        if dataset == "taxonomy":
            sanitize_taxonomy_record(record)
        if dataset == "molecular":
            sanitize_molecular_record(record)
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
        ttype = str(record.get("type") or "").strip()
        if ttype not in TAXONOMY_TYPE_OPTIONS:
            return "type must be new taxon, new combination, new status, new nomen, new synonym, type species designation, common record or re-description"
        if ttype not in ("common record", "re-description", "new synonym", "type species designation") and not str(record.get("name") or "").strip():
            return "name is required"
        if ttype == "new synonym":
            if not str(record.get("valid_tax_id") or "").strip():
                return "new synonym requires a designated new taxon TAXid (valid_tax_id)"
            if not str(record.get("lit_id") or "").strip():
                return "new synonym requires a literature LITid"
        if ttype == "type species designation":
            if not str(record.get("inherited_tax_id") or "").strip():
                return "type species designation requires an inherited genus TAXid"
            if not str(record.get("type_species_id") or "").strip():
                return "type species designation requires type_species_id"
            if not str(record.get("lit_id") or "").strip():
                return "type species designation requires a literature LITid"
        if ttype == "new taxon" and is_genus_level(record.get("level")):
            if not str(record.get("type_species_mode") or "").strip():
                return "genus-level new taxon requires type_species_mode"
            if not str(record.get("type_species_id") or "").strip():
                return "genus-level new taxon requires type_species_id"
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
        ttype = str(record.get("type") or "").strip()
        if ttype not in TAXONOMY_TYPE_OPTIONS:
            return "type must be new taxon, new combination, new status, new nomen, new synonym, type species designation, common record or re-description"
        if ttype not in ("new synonym", "type species designation", "re-description"):
            level = str(record.get("level") or "")
            if level not in TAXONOMY_LEVEL_OPTIONS:
                return "level must be one of the allowed taxonomy levels"
        lit_id = str(record.get("lit_id") or "").strip()
        if ttype in ("new synonym", "type species designation", "re-description") and not lit_id:
            return "%s requires a literature LITid" % ttype
        if lit_id and lit_id not in store.records.get("literature", {}):
            return "lit_id must be an existing LITid"
        if ttype == "new synonym":
            taxonomy_map = store.records.get("taxonomy", {})
            err = taxonomy_synonym_error(taxonomy_map, record, record_id)
            if err:
                return err
        elif ttype == "type species designation":
            taxonomy_map = store.records.get("taxonomy", {})
            err = taxonomy_type_species_designation_error(taxonomy_map, record, record_id)
            if err:
                return err
        else:
            if ttype == "new taxon" and is_genus_level(record.get("level")):
                taxonomy_map = store.records.get("taxonomy", {})
                err = taxonomy_genus_type_species_error(taxonomy_map, record, record_id)
                if err:
                    return err
            inherited_id = str(record.get("inherited_tax_id") or "").strip()
            if ttype in TAXONOMY_INHERIT_REQUIRED_TYPES and not inherited_id:
                return "type %s requires an inherited_tax_id" % ttype
            if inherited_id:
                taxonomy_map = store.records.get("taxonomy", {})
                if inherited_id == str(record_id) or inherited_id not in taxonomy_map:
                    return "inherited_tax_id must be an existing TAXid"
                target = taxonomy_map.get(inherited_id) or {}
                if str(target.get("type") or "").strip() not in TAXONOMY_INHERITABLE_TYPES:
                    return "inherited_tax_id must reference new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)"
            valid_id = str(record.get("valid_tax_id") or "").strip()
            if valid_id:
                taxonomy_map = store.records.get("taxonomy", {})
                if valid_id not in taxonomy_map:
                    return "valid_tax_id must be an existing TAXid"
                target = taxonomy_map.get(valid_id) or {}
                if str(target.get("type") or "").strip() in TAXONOMY_NAME_FORBIDDEN_TYPES:
                    return "valid_tax_id cannot reference common record, re-description, new synonym or an action record"
            parent_id = str(record.get("parent_tax_id") or "").strip()
            if parent_id and (parent_id == str(record_id) or parent_id not in store.records.get("taxonomy", {})):
                return "parent_tax_id must be an existing TAXid"
    elif dataset == "sample":
        tax_id = str(record.get("tax_id") or "").strip()
        if tax_id not in store.records.get("taxonomy", {}):
            return "tax_id must be an existing TAXid"
        tax_target = store.records.get("taxonomy", {}).get(tax_id)
        if isinstance(tax_target, dict) and str(tax_target.get("type") or "").strip() in ("new synonym", "type species designation"):
            return "sample tax_id cannot point to a new synonym or action record TAXid"
    elif dataset == "molecular":
        lit_id = str(record.get("lit_id") or "").strip()
        if lit_id and lit_id not in store.records.get("literature", {}):
            return "lit_id must be an existing LITid"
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
        if dataset == "taxonomy":
            sanitize_taxonomy_record(effective)
            effective.pop("status", None)
            if str(effective.get("type") or "").strip() != "new synonym":
                effective.pop("valid_tax_id", None)
        if dataset == "molecular":
            sanitize_molecular_record(effective)
    return effective


def prepare_creations(store: DatasetStore, overlay: dict, cid: str, cur, report: dict):
    creations = overlay.get("creations")
    if not isinstance(creations, list):
        return [], {}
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
        if dataset == "taxonomy":
            sanitize_taxonomy_record(rec)
            rec.pop("status", None)
            if str(rec.get("type") or "").strip() != "new synonym":
                rec.pop("valid_tax_id", None)
        if dataset == "molecular":
            sanitize_molecular_record(rec)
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

    return prepared, effective_by_key


def finalize_creations(store: DatasetStore, prepared: list, effective_by_key: dict, cid: str, cur, report: dict):
    applied = 0
    applied_keys = set()
    for dataset, record_id, rec, at in prepared:
        effective_rec = store.find_record(dataset, record_id) or effective_by_key.get((dataset, record_id), rec)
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
        applied_keys.add(f"{dataset}:{record_id}")
    report["counts"]["creations_applied"] = applied
    return applied_keys


TREATMENT_CHAIN_TYPES = {"new combination", "new status", "new nomen", "new synonym"}


def resolve_taxonomy_chains(store: DatasetStore) -> dict:
    """Derive accepted/unaccepted status through taxonomic treatment chains.

    - new combination / new status / new nomen continue a nominal lineage;
    - new synonym links an old-name lineage to another accepted lineage via valid_tax_id;
    - the latest publication year among outgoing treatments wins;
    - if multiple treatments tie for the latest year, all tied TAXids are marked
      ``taxon inquirendum`` (待考种) instead of silently picking one.
    """
    taxmap = store.records.get("taxonomy", {})
    if not isinstance(taxmap, dict):
        return {"updated": 0, "changed_ids": [], "conflicts": [], "accepted": []}
    outgoing = {}
    targets = set()
    for rid, rec in list(taxmap.items()):
        if not isinstance(rec, dict):
            continue
        rtype = str(rec.get("type") or "").strip()
        if rtype == "new synonym":
            target = str(rec.get("valid_tax_id") or "").strip()
            if target:
                targets.add(target)
        if rtype not in TREATMENT_CHAIN_TYPES:
            continue
        old_id = str(rec.get("inherited_tax_id") or "").strip()
        if not old_id or old_id == rid or old_id not in taxmap:
            continue
        outgoing.setdefault(old_id, []).append(rid)
    if not outgoing:
        return {"updated": 0, "changed_ids": [], "conflicts": [], "accepted": []}

    def year_of(rid: str) -> int:
        rec = taxmap.get(rid) or {}
        y = None
        lit_id = str(rec.get("lit_id") or "").strip()
        lit = store.records.get("literature", {}).get(lit_id)
        if isinstance(lit, dict):
            y = lit.get("year") or lit.get("year_int")
        if y in (None, ""):
            y = rec.get("year")
        if y in (None, ""):
            return 0
        m = re.search(r"(1[5-9]\d{2}|20\d{2})", str(y))
        if m:
            return int(m.group(1))
        try:
            return int(float(str(y)))
        except (TypeError, ValueError):
            return 0

    def follow_valid_fallback(tid: str) -> str:
        cur = str(tid or "").strip()
        seen = set()
        while cur and cur not in seen:
            seen.add(cur)
            rec = taxmap.get(cur)
            if not isinstance(rec, dict):
                break
            rtype = str(rec.get("type") or "").strip()
            if rtype in TREATMENT_CHAIN_TYPES or rtype in ("common record", "re-description", "type species designation"):
                break
            status = str(rec.get("status") or "").strip()
            nxt = str(rec.get("valid_tax_id") or "").strip()
            if status in ("unaccepted", "superseded combination", "alternative representation") and nxt and nxt != cur and nxt in taxmap:
                cur = nxt
                continue
            break
        return cur

    updates = {}

    def set_update(rid: str, key: str, value):
        updates.setdefault(str(rid), {})[key] = value

    conflicts = []
    accepted_terms = set()
    memo = {}

    def resolve(rid: str, stack: set):
        rid = str(rid)
        if rid in memo:
            return memo[rid]
        if rid in stack:
            conflict = {"reason": "inheritance cycle", "ids": [rid]}
            conflicts.append(conflict)
            return {"terminal": None, "conflict": True, "conflict_ids": [rid]}
        rec = taxmap.get(rid)
        if not isinstance(rec, dict):
            return {"terminal": rid, "conflict": False}
        succs = outgoing.get(rid) or []
        if not succs:
            term = follow_valid_fallback(rid)
            res = {"terminal": term, "conflict": False}
            memo[rid] = res
            return res
        years = {sid: year_of(sid) for sid in succs}
        latest_year = max(years.values()) if years else 0
        latest = [sid for sid in succs if years.get(sid) == latest_year]
        older = [sid for sid in succs if sid not in latest]
        next_stack = set(stack)
        next_stack.add(rid)
        if len(latest) > 1:
            conflict_ids = []
            for cid in latest:
                set_update(cid, "status", "taxon inquirendum")
                set_update(cid, "valid_tax_id", cid)
                conflict_ids.append(cid)
            if str(rec.get("type") or "").strip() not in TREATMENT_CHAIN_TYPES:
                set_update(rid, "status", "unaccepted")
            conflicts.append({
                "reason": "multiple latest treatments",
                "year": latest_year,
                "from": rid,
                "ids": conflict_ids,
            })
            res = {"terminal": None, "conflict": True, "conflict_ids": conflict_ids}
            memo[rid] = res
            return res
        sid = latest[0]
        srec = taxmap.get(sid) or {}
        stype = str(srec.get("type") or "").strip()
        if stype == "new synonym":
            target = str(srec.get("valid_tax_id") or "").strip()
            if not target or target not in taxmap or target == sid:
                set_update(rid, "status", "unaccepted")
                conflicts.append({"reason": "new synonym target missing", "id": sid, "target": target})
                res = {"terminal": None, "conflict": True, "conflict_ids": []}
                memo[rid] = res
                return res
            if target == rid or target in next_stack:
                set_update(sid, "status", "taxon inquirendum")
                set_update(sid, "valid_tax_id", sid)
                if str(rec.get("type") or "").strip() not in TREATMENT_CHAIN_TYPES:
                    set_update(rid, "status", "unaccepted")
                conflicts.append({"reason": "new synonym cycle", "ids": [rid, sid]})
                res = {"terminal": None, "conflict": True, "conflict_ids": [sid]}
                memo[rid] = res
                return res
            tres = resolve(target, next_stack)
            if tres.get("conflict"):
                set_update(rid, "status", "unaccepted")
                memo[rid] = tres
                return tres
            term = tres.get("terminal") or target
            set_update(rid, "status", "unaccepted")
            set_update(rid, "valid_tax_id", term)
            set_update(sid, "valid_tax_id", term)
            for oid in older:
                set_update(oid, "status", "unaccepted")
                set_update(oid, "valid_tax_id", term)
            accepted_terms.add(term)
            res = {"terminal": term, "conflict": False}
            memo[rid] = res
            return res
        # new combination / new status / new nomen
        sres = resolve(sid, next_stack)
        if sres.get("conflict"):
            set_update(rid, "status", "unaccepted")
            memo[rid] = sres
            return sres
        term = sres.get("terminal") or sid
        if str(rec.get("type") or "").strip() not in TREATMENT_CHAIN_TYPES:
            set_update(rid, "status", "unaccepted")
            set_update(rid, "valid_tax_id", term)
        for oid in older:
            set_update(oid, "status", "unaccepted")
            set_update(oid, "valid_tax_id", term)
        accepted_terms.add(term)
        res = {"terminal": term, "conflict": False}
        memo[rid] = res
        return res

    roots = set(outgoing.keys())
    for root in sorted(roots):
        res = resolve(root, set())
        if res and not res.get("conflict") and res.get("terminal"):
            accepted_terms.add(res["terminal"])

    conflict_ids = set()
    for c in conflicts:
        for cid in c.get("ids") or []:
            conflict_ids.add(str(cid))
    for term in sorted(accepted_terms):
        if not term or term in conflict_ids:
            continue
        rec = taxmap.get(term)
        if not isinstance(rec, dict):
            continue
        rtype = str(rec.get("type") or "").strip()
        if rtype in TAXONOMY_NAME_FORBIDDEN_TYPES:
            continue
        set_update(term, "status", "accepted")
        set_update(term, "valid_tax_id", term)

    changed_ids = []
    for rid, patch in updates.items():
        rec = taxmap.get(rid)
        if not isinstance(rec, dict):
            continue
        changed = False
        for key, value in patch.items():
            if rec.get(key) != value:
                rec[key] = value
                changed = True
        if changed:
            changed_ids.append(rid)
    if changed_ids:
        store.dirty.add("taxonomy")
    return {
        "updated": len(changed_ids),
        "changed_ids": sorted(changed_ids),
        "conflicts": conflicts,
        "accepted": sorted(accepted_terms),
    }


def _taxonomy_lit_year(store: DatasetStore, rec: dict) -> int:
    y = None
    lit_id = str((rec or {}).get("lit_id") or "").strip()
    lit = store.records.get("literature", {}).get(lit_id)
    if isinstance(lit, dict):
        y = lit.get("year") or lit.get("year_int")
    if y in (None, ""):
        y = (rec or {}).get("year")
    if y in (None, ""):
        return 0
    m = re.search(r"(1[5-9]\d{2}|20\d{2})", str(y))
    if m:
        return int(m.group(1))
    try:
        return int(float(str(y)))
    except (TypeError, ValueError):
        return 0


def resolve_type_species_designations(store: DatasetStore) -> dict:
    """Apply ICZN priority to type species designation actions.

    - Original fixation on a genus-level ``new taxon`` (original designation,
      monotypy or absolute tautonymy) takes precedence; any subsequent
      designation actions for that genus are marked ``invalid``.
    - Otherwise the earliest subsequent designation by literature year is
      ``effective`` and later ones are ``superseded`` (ICZN first subsequent
      designation rule). If several earliest designations tie in year and
      point to different species, they are marked ``conflict`` and reported.
    """
    taxmap = store.records.get("taxonomy", {})
    if not isinstance(taxmap, dict):
        return {"updated": 0, "changed_ids": [], "conflicts": []}
    groups = {}
    for rid, rec in taxmap.items():
        if not isinstance(rec, dict) or str(rec.get("type") or "").strip() != "type species designation":
            continue
        host_id = str(rec.get("inherited_tax_id") or "").strip()
        if not host_id:
            continue
        groups.setdefault(host_id, []).append(str(rid))
    if not groups:
        return {"updated": 0, "changed_ids": [], "conflicts": []}
    updates = {}
    conflicts = []

    def set_status(rid: str, value: str):
        rec = taxmap.get(rid)
        if isinstance(rec, dict):
            updates[str(rid)] = value

    for host_id, rids in groups.items():
        host = taxmap.get(host_id)
        host_rec = host if isinstance(host, dict) else {}
        original_fixed = (
            str(host_rec.get("type") or "").strip() == "new taxon"
            and is_genus_level(host_rec.get("level"))
            and str(host_rec.get("type_species_mode") or "").strip() in TAXONOMY_TYPE_SPECIES_MODES
            and bool(str(host_rec.get("type_species_id") or "").strip())
        )
        if original_fixed:
            for rid in rids:
                set_status(rid, "invalid")
            continue
        items = []
        for rid in rids:
            rec = taxmap.get(rid) or {}
            items.append((_taxonomy_lit_year(store, rec), rid, str(rec.get("type_species_id") or "").strip()))
        items.sort(key=lambda x: (x[0], x[1]))
        first_year = items[0][0]
        earliest = [it for it in items if it[0] == first_year]
        later = [it for it in items if it[0] != first_year]
        for _, rid, _ in later:
            set_status(rid, "superseded")
        distinct_targets = sorted({it[2] for it in earliest})
        if len(earliest) == 1 or len(distinct_targets) == 1:
            winner = earliest[0][1]
            set_status(winner, "effective")
            for _, rid, _ in earliest[1:]:
                set_status(rid, "superseded")
        else:
            conflict_ids = [it[1] for it in earliest]
            for rid in conflict_ids:
                set_status(rid, "conflict")
            conflicts.append({
                "reason": "multiple earliest same-year subsequent designations with different type species",
                "genus": host_id,
                "year": first_year,
                "ids": conflict_ids,
                "type_species_ids": distinct_targets,
            })

    changed_ids = []
    for rid, status_value in updates.items():
        rec = taxmap.get(rid)
        if not isinstance(rec, dict):
            continue
        if rec.get("designation_status") != status_value:
            rec["designation_status"] = status_value
            changed_ids.append(rid)
    if changed_ids:
        store.dirty.add("taxonomy")
    return {
        "updated": len(changed_ids),
        "changed_ids": sorted(changed_ids),
        "conflicts": conflicts,
    }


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

    # 1) Creations -> insert raw new records first (reference checks happen after edits)
    report["_curation"] = cur
    prepared_creations, creation_effective = prepare_creations(store, overlay, cid, cur, report)

    # 2) Edits -> canonical records (may include coordinated edits and edits targeting new records)
    edited_keys, _ = apply_edits(store, overlay, cid, report)

    # 2b) Validate creation references against the post-edit state (e.g. a creation
    # inheriting an existing record whose type is changed by an edit in the same overlay).
    finalize_creations(store, prepared_creations, creation_effective, cid, cur, report)

    # 2c) Reviews -> append-only ledger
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

    # 3c) Derive accepted/unaccepted and conflicts through taxonomy treatment chains.
    chain_resolution = {"updated": 0, "changed_ids": [], "conflicts": [], "accepted": []}
    type_species_resolution = {"updated": 0, "changed_ids": [], "conflicts": []}
    if "taxonomy" in store.dirty:
        chain_resolution = resolve_taxonomy_chains(store)
        for rid in chain_resolution.get("changed_ids") or []:
            edited_keys.add(f"taxonomy:{rid}")
        type_species_resolution = resolve_type_species_designations(store)
        for rid in type_species_resolution.get("changed_ids") or []:
            edited_keys.add(f"taxonomy:{rid}")
    report["chain_resolution"] = chain_resolution
    report["type_species_resolution"] = type_species_resolution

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
            if ver.get("verified") is True and dataset == "taxonomy":
                if str(record.get("type") or "").strip() == "new synonym" and not str(record.get("inherited_tax_id") or "").strip():
                    report["conflicts"].append({
                        "type": "verification",
                        "reason": "new synonym has no old-name TAXid (inherited_tax_id) linked yet; verification is blocked via merge policy",
                        "dataset": dataset, "id": record_id
                    })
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
        new_hash = content_hash(record, dataset)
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

    report["counts"]["chain_conflicts"] = len(chain_resolution.get("conflicts") or [])
    report["counts"]["type_species_conflicts"] = len(type_species_resolution.get("conflicts") or [])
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

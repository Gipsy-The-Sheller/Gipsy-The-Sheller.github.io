#!/usr/bin/env python3
"""Backfill structured volume / issue / pages / article_number in literature.json.

Sources, in order:
  1. Existing non-empty values are always preserved.
  2. A conservative parser extracts volume(issue): pages / volume: pages from the
     MolluscaBase reference text (single unambiguous occurrence only; multi-part
     citations, which contain several ranges, are left for manual curation).
  3. Crossref metadata fills missing fields (volume, issue, page, article-number).
     Explicit Crossref article-number is stored in article_number. If Crossref
     only has a page value it is stored in pages; single-token pages (e-numbers
     or online article codes) remain a single token and RIS export writes them
     to SP without EP.

The script never overwrites existing non-empty values. Use --dry-run to inspect
the summary and --report to write per-record details/conflicts.

Usage:
  python scripts/backfill_literature_pages.py --repo . --dry-run
  python scripts/backfill_literature_pages.py --repo . --cache crossref-cache.json
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

NEW_FIELDS = ("volume", "issue", "pages", "article_number")
CROSSREF_UA = "DCTM-literature-page-backfill/1.0 (mailto:zjxmolls@outlook.com)"

DASH_CHARS = r"\-‐-―−"
P_ISSUE_PAGES = re.compile(
    r"(?<![A-Za-z0-9])((?:Supplement\s+)?\d{1,4})\s*\(([^()]{1,15})\)\s*[:,]\s*"
    r"([A-Za-z]{0,2}\d+(?:\s*[" + DASH_CHARS + r"]\s*[A-Za-z]{0,2}\d+)?)"
)
P_VOL_ISSUE_PAGES = re.compile(
    r"(?<![A-Za-z0-9])((?:Supplement\s+)?\d{1,4})\s*:\s*(\d{1,3})\s*,\s*"
    r"([A-Za-z]{0,2}\d+(?:\s*[" + DASH_CHARS + r"]\s*[A-Za-z]{0,2}\d+)?)"
)
P_VOL_PAGES = re.compile(
    r"(?<![A-Za-z0-9])((?:Supplement\s+)?\d{1,4})\s*:\s*"
    r"([A-Za-z]{0,2}\d+(?:\s*[" + DASH_CHARS + r"]\s*[A-Za-z]{0,2}\d+)?)"
)


def clean_text(value) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def normalize_dash(value) -> str:
    s = re.sub(r"[" + DASH_CHARS + r"]", "-", clean_text(value))
    return re.sub(r"\s*-\s*", "-", s).strip()


def normalize_issue(value) -> str:
    s = normalize_dash(value)
    return s.replace(" ", "")


def strip_title(reference: str, title: str) -> str:
    ref = clean_text(reference)
    title = clean_text(title)
    if len(title) >= 12:
        ref = re.sub(re.escape(title) + r"\.?", " ", ref, flags=re.I)
    return clean_text(ref)


def parse_reference(record: dict):
    reference = strip_title(record.get("reference"), record.get("title"))
    if not reference:
        return None
    year = str(record.get("year_int") or record.get("year") or "")
    candidates = []
    covered = []
    for rx in (P_ISSUE_PAGES, P_VOL_ISSUE_PAGES, P_VOL_PAGES):
        for match in rx.finditer(reference):
            span = match.span()
            if any(not (span[1] <= s or span[0] >= e) for s, e in covered):
                continue
            covered.append(span)
            if rx is P_ISSUE_PAGES or rx is P_VOL_ISSUE_PAGES:
                vol, issue, pages = match.group(1), match.group(2), match.group(3)
            else:
                vol, issue, pages = match.group(1), "", match.group(2)
            vol = clean_text(vol)
            issue = normalize_issue(issue)
            pages = normalize_dash(pages)
            if vol.isdigit() and len(vol) == 4 and year[:4] == vol:
                continue
            nums = re.match(r"^(\d+)-(\d+)$", pages)
            if nums:
                start, end = int(nums.group(1)), int(nums.group(2))
                if start > end:
                    continue
                if start == end:
                    pages = nums.group(1)
            candidates.append((vol, issue, pages))
    if not candidates:
        return None
    unique = list(dict.fromkeys(candidates))
    if len(unique) > 1:
        return {"ambiguous": True, "matches": unique}
    vol, issue, pages = unique[0]
    return {"volume": vol, "issue": issue, "pages": pages}


def page_kind(value: str) -> str:
    norm = normalize_dash(value)
    if not norm:
        return ""
    if re.match(r"^e\d+-\d+$", norm, re.I):
        return "single"
    if re.match(r"^[A-Za-z]{0,3}\d+[A-Za-z]?-[A-Za-z]{0,3}\d+[A-Za-z]?$", norm):
        return "range"
    if re.match(r"^[ivxlcdm]+-[ivxlcdm]+$", norm, re.I):
        return "range"
    if re.match(r"^[A-Za-z]{0,4}\d+[A-Za-z0-9.]*$", norm) or re.match(r"^[ivxlcdm]+$", norm, re.I):
        return "single"
    return "raw"


def bare_doi(record: dict) -> str:
    d = str(record.get("doi") or "").strip()
    d = re.sub(r"^https?://(dx\.)?doi\.org/", "", d, flags=re.I)
    d = re.sub(r"^doi:\s*", "", d, flags=re.I)
    return d.strip()


def fetch_crossref(doi: str, cache: dict, use_cache: bool, timeout: int = 20):
    entry = cache.get(doi) if use_cache else None
    if entry and entry.get("message"):
        return entry["message"], None
    url = "https://api.crossref.org/works/" + urllib.parse.quote(doi, safe="")
    req = urllib.request.Request(url, headers={"User-Agent": CROSSREF_UA})
    last_err = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                msg = json.load(res).get("message") or {}
            return msg, None
        except urllib.error.HTTPError as exc:
            last_err = "HTTP %s" % exc.code
            if exc.code == 404:
                break
            if exc.code == 429:
                time.sleep(1.5 * (attempt + 1))
                continue
            break
        except Exception as exc:  # noqa: BLE001 - network failures are reported per DOI
            last_err = str(exc)[:160]
            time.sleep(0.8 * (attempt + 1))
    return None, last_err


def crossref_fields(msg: dict) -> dict:
    out = {}
    if not isinstance(msg, dict):
        return out
    vol = clean_text(msg.get("volume"))
    issue = normalize_issue(msg.get("issue"))
    page = normalize_dash(msg.get("page"))
    article = clean_text(msg.get("article-number"))
    if vol:
        out["volume"] = vol
    if issue:
        out["issue"] = issue
    if article:
        if page and page.lower() != article.lower() and page_kind(page) in ("range", "raw"):
            out["pages"] = page
        elif page and page.lower() != article.lower() and page_kind(page) == "single":
            out["pages"] = page
        else:
            out["article_number"] = article
    elif page:
        out["pages"] = page
    return out


def merge_candidate(record: dict, ref: dict | None, cr: dict, report_conflicts: list):
    existing = {k: clean_text(record.get(k)) for k in NEW_FIELDS if clean_text(record.get(k))}
    if ref and ref.get("ambiguous"):
        ref = None
    ref_vals = {k: clean_text(v) for k, v in (ref or {}).items() if k in NEW_FIELDS and clean_text(v)}
    values = dict(existing)

    # Reference text is domain-curated and often more precise for old treatments;
    # fill missing fields from Crossref afterwards.
    for key in ("volume", "issue", "pages"):
        if key not in values and ref_vals.get(key):
            values[key] = ref_vals[key]
    if values.get("pages"):
        values["pages"] = normalize_dash(values["pages"])

    for key in ("volume", "issue"):
        if key not in values and cr.get(key):
            values[key] = cr[key]
        elif ref_vals.get(key) and cr.get(key) and ref_vals[key] != cr[key] and key in ("volume", "issue"):
            same_issue = key == "issue" and re.sub(r"[-/]", "", ref_vals[key]) == re.sub(r"[-/]", "", cr[key])
            if not same_issue:
                report_conflicts.append({
                    "field": key,
                    "reference": ref_vals[key],
                    "crossref": cr[key],
                })

    # Pages / article number merge.
    if not values.get("pages") and not values.get("article_number"):
        if cr.get("article_number"):
            values["article_number"] = cr["article_number"]
        elif cr.get("pages"):
            values["pages"] = normalize_dash(cr["pages"])

    if values.get("pages") and not values.get("article_number") and cr.get("article_number"):
        page_norm = normalize_dash(values["pages"])
        art_norm = clean_text(cr["article_number"])
        if page_norm.lower() == art_norm.lower():
            values["article_number"] = art_norm
            values.pop("pages", None)
        else:
            # A real page range from the reference is kept; report the Crossref code.
            report_conflicts.append({
                "field": "article_number",
                "reference": page_norm,
                "crossref": art_norm,
            })

    # Crossref page disagreements are informational (reference text is preferred).
    if ref_vals.get("pages") and cr.get("pages") and normalize_dash(ref_vals["pages"]) != normalize_dash(cr["pages"]):
        report_conflicts.append({
            "field": "pages",
            "reference": normalize_dash(ref_vals["pages"]),
            "crossref": normalize_dash(cr["pages"]),
        })

    # Cleanup: keep only non-empty values and avoid duplicate pages/article code.
    for key in list(values):
        if not values[key]:
            values.pop(key)
    if values.get("pages") and values.get("article_number"):
        if normalize_dash(values["pages"]).lower() == values["article_number"].lower():
            values.pop("pages")

    changed = {}
    for key, value in values.items():
        if existing.get(key) != value:
            changed[key] = value
    return values, changed


def apply_fields(record: dict, values: dict) -> dict:
    if not values:
        return {k: v for k, v in record.items() if k not in NEW_FIELDS}
    out = {}
    inserted = False
    for key, value in record.items():
        if key in NEW_FIELDS:
            continue
        out[key] = value
        if key == "year":
            for field in NEW_FIELDS:
                if values.get(field):
                    out[field] = values[field]
            inserted = True
    if not inserted:
        for field in NEW_FIELDS:
            if values.get(field):
                out[field] = values[field]
    return out


def is_journal_like(record: dict) -> bool:
    journal = clean_text(record.get("journal"))
    if not journal:
        return False
    if journal.strip().lower() == "[book]":
        return False
    if re.search(r"\bpp\.?\b", journal, re.I):
        return False
    if re.search(r"\b\d+\s*pp\b", journal, re.I):
        return False
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=".")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-crossref", action="store_true")
    ap.add_argument("--cache", default="", help="optional JSON cache keyed by DOI")
    ap.add_argument("--report", default="", help="optional path for detailed JSON report")
    args = ap.parse_args()

    repo = Path(args.repo).resolve()
    path = repo / "literature.json"
    raw = path.read_text(encoding="utf-8")
    data = json.loads(raw)

    cache = {}
    if args.cache and Path(args.cache).exists():
        cache = json.loads(Path(args.cache).read_text(encoding="utf-8"))

    do_crossref = not args.no_crossref
    cr_results = {}
    if do_crossref:
        doi_records = [(rec.get("id"), bare_doi(rec)) for rec in data if bare_doi(rec)]
        def _work(item):
            rid, doi = item
            msg, err = fetch_crossref(doi, cache, bool(args.cache))
            return rid, doi, msg, err
        with ThreadPoolExecutor(max_workers=5) as pool:
            for rid, doi, msg, err in pool.map(_work, doi_records):
                cr_results[rid] = {"doi": doi, "message": msg, "error": err}
                if args.cache:
                    if msg:
                        cache[doi] = {"message": msg}
                    elif err:
                        cache[doi] = {"error": err}
    else:
        cr_results = {}

    counts = {k: 0 for k in NEW_FIELDS}
    details = []
    conflicts = []
    ambiguous = []
    unresolved = []
    updated_records = 0
    new_data = []

    for rec in data:
        cr_msg = (cr_results.get(rec.get("id")) or {}).get("message")
        cr = crossref_fields(cr_msg or {}) if cr_msg else {}
        ref = parse_reference(rec) if is_journal_like(rec) else None
        if ref and ref.get("ambiguous"):
            ambiguous.append({"id": rec.get("id"), "journal": rec.get("journal"), "matches": ref.get("matches")})
            ref = None
        conflict_list = []
        values, changed = merge_candidate(rec, ref, cr, conflict_list)
        for item in conflict_list:
            conflicts.append({"id": rec.get("id"), **item})
        if changed:
            updated_records += 1
            for key in changed:
                counts[key] += 1
            details.append({"id": rec.get("id"), "changed": changed, "values": values,
                            "reference": ref, "crossref": cr})
        if not values:
            unresolved.append({
                "id": rec.get("id"), "journal": rec.get("journal"),
                "doi": bare_doi(rec), "reference_present": bool(clean_text(rec.get("reference"))),
            })
        new_data.append(apply_fields(rec, values))

    out = json.dumps(new_data, ensure_ascii=False, indent=2)
    if raw.endswith("\n"):
        out += "\n"

    cr_errors = [
        {"id": rid, "doi": item.get("doi"), "error": item.get("error")}
        for rid, item in cr_results.items() if item.get("error")
    ]
    summary = {
        "records": len(data),
        "updated_records": updated_records,
        "fields": counts,
        "crossref_ok": sum(1 for r in cr_results.values() if r.get("message")),
        "crossref_error": len(cr_errors),
        "reference_ambiguous": len(ambiguous),
        "unresolved": len(unresolved),
        "conflicts": len(conflicts),
        "dry_run": args.dry_run,
    }
    report = {
        "summary": summary,
        "crossref_errors": cr_errors,
        "conflicts": conflicts,
        "ambiguous_references": ambiguous,
        "unresolved": unresolved,
        "details": details,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    if args.cache:
        Path(args.cache).write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
    if not args.dry_run and out != raw:
        path.write_text(out, encoding="utf-8")


if __name__ == "__main__":
    main()

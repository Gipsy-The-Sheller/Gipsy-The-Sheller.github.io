# DCTM curation ledger

Text-only curation data used by the DCTM main site and `scripts/merge_overlay.py`.

- `verifications.json` — item-level verification (★) ledger keyed by `dataset:id`:
  ```json
  {"schema_version":1,"items":{"taxonomy:TAX-...":{"verified":true,"by":"C-0001","at":"2026-12-15T...","basis":"...","record_hash":"sha256:..."}}}
  ```
  `record_hash` is SHA-256 of the stable JSON serialization of the canonical record
  (sorted keys, compact separators, UTF-8) after excluding `contributors`,
  `provenance`, `verification` and `verifications`. If the record changes later,
  the hash no longer matches and the site displays ☆（待复核）.
- `contributors.json` — public contributor registry (name / ORCID / affiliation only;
  do **not** store private emails or phone numbers here).
- `reviews.jsonl` — append-only review event log written by `merge_overlay.py`
  (`approved` / `unsure` / `rejected` + note + reviewer + timestamp).

Browser edits in 审核 / 维护 mode stay in IndexedDB and are exported as
`dctm-overlay-*.json`, then applied locally with:

```bash
python scripts/merge_overlay.py --overlay dctm-overlay.json --repo . --dry-run
python scripts/merge_overlay.py --overlay dctm-overlay.json --repo .
```

Accepted field edits / custom fields also add `contributors` and `provenance` to
the modified entry.

Maintain mode can also create brand-new locally drafted entries (`literature`,
`taxonomy`, `sample`, `taxonomist`, `institution`, `molecular`); these are
exported under `creations[]` in the same overlay JSON and applied by
`merge_overlay.py` before edits/verifications. Taxonomist records use `AUTH-` ids
(`taxonomists.json`); their `name` is stored as given name + surname and
referenced from semicolon-delimited `authors` fields alongside plain-string
authors; RIS export resolves `AUTH-` ids to citation form. Institution records
live in `institutions.json` with a random standard `INST-` id, a primary
`abbreviation` (e.g. `IZ CAS` → `中国科学院动物所`), and `aliases` for other
abbreviations used in the literature; SMPid `voucher` entries store the
canonical INSTid plus number as `{institution, number}` objects and render as
nested voucher entry → institution id/abbreviation/institution → number.
SMPid `type_status` radio choices are `holotype` (正模), `paratype` (副模),
`non_type` (非模式标本), and `lectotype` (选模); `syntype` is intentionally
excluded because syntypes are treated as holotypes at publication.
SMPid `verbatim_locality` stores the original locality description (source
language preferred) for unverified or non-standardized place names.
Optional ZooBank URNs live in the `zoobank` field of literature and taxonomy
records. The create-entry dialog also offers TSV templates and batch upload with
an editable preview table; unknown template columns become `custom_fields`, and
yellow cells flag finite/enum, numeric, required, and cross-reference issues.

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

After a merged overlay has been committed/pushed, reopening either the main
DCTM curation UI (IndexedDB/localStorage overlay) or the immersive maintenance
page (localStorage workspace) reconciles local drafts against the latest
canonical JSON and curation ledgers. Edits, creations, deletions, reviews, and
verifications already present in canonical data/ledgers are removed
automatically; unmerged changes remain, and conflicting drafts are kept with a
conflict badge (immersive page) and reported in the toast. The immersive page
stores per-record edit baselines (`origins`) for three-way comparison and drops
pristine workspaces from localStorage; legacy workspaces without baselines are
matched conservatively (only values already equal to canonical are cleared).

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
Literature records also carry optional `volume`, `issue`, `pages`, and
`article_number` strings (all kept as text to support values such as
`Supplement 2`, `1–2`, `123-145`, `e12345`, or `106999`). RIS export emits
`VL`/`IS`, then `SP`/`EP` from a page range; when only `article_number` is
present (or `pages` is a single code), it is written to `SP` and `EP` is
omitted. `scripts/backfill_literature_pages.py` can conservatively backfill
these fields from reference text and Crossref without overwriting existing
values.
Taxonomy TAXid types `new combination`, `new status`, `new nomen`, and
`common record` must inherit an existing TAXid via `inherited_tax_id`
(enforced in the curation UI, TSV validation, `scripts/merge_overlay.py`, and
the local admin API). The inherited TAXid must itself be one of `new taxon`
(n. tax.), `new combination` (n. comb.), `new status` (n. stat.), or
`new nomen` (n. nom.); `common record` cannot be inherited because it carries
no taxonomic claim. `parent_tax_id` remains the taxonomic hierarchy parent
(e.g., genus for a species) and is optional when not established. A
`common record` stores no `name`: its displayed scientific name is derived
from the inherited TAXid. In pickers and lists a common record is disambiguated
by its literature citation, e.g. `Acusta ravida [CR: Zhang, 2013]`,
`Acusta ravida [CR: Zhang & Li, 2014]`, or `Acusta ravida [CR: Zhang et al., 2015]`,
using the first author(s) and year of its `lit_id`. Specimen `tax_id` values may
point to common record TAXids, and the pickers search by taxon name as well as
the CR author/year/citation terms.
Optional ZooBank URNs live in the `zoobank` field of literature and taxonomy
records. The create-entry dialog also offers TSV templates and batch upload with
an editable preview table; unknown template columns become `custom_fields`, and
yellow cells flag finite/enum, numeric, required, and cross-reference issues.
Downloaded TSV templates start with a `sep=<tab>` directive so Excel (which
otherwise uses the Windows regional list separator and puts the whole row in one
cell) splits the columns correctly; the upload parser ignores that directive line.

## Experimental immersive maintenance page

`dctm/maintain/` (linked from the DCTM title block as “沉浸式维护（实验）”) is
an experimental split-pane workbench. The left pane previews a local/URL PDF
(vendored PDF.js 3.11.174, selectable text layer) or a local/Pensoft JATS XML
(Pensoft article URLs and `doi.org/10.3897/...` URLs are normalised to
`/download/xml/`; direct fetch falls back to public CORS proxies when needed);
XML metadata can fill empty literature fields. The right pane exposes collapsible
Literature / Taxonomy / Sample / Molecular sections for the selected LITid.
Selecting text on the left offers two ways to fill fields: click a right-hand
field or entry first to get a floating `r` (replace) / `+` (append) menu, or
select text first and use the `+` / `r` actions on every text field box. With an
active target field, keyboard shortcuts `Alt+R` (replace) and `Alt+=` (append;
`Alt+Shift+=` or numpad `+` also accepted) act on the current selection. Edits
and new drafts stay in localStorage under `dctm-immersive-maintenance-v1`; the
“导出 overlay JSON” button emits the same `dctm-overlay` schema handled by
`scripts/merge_overlay.py`. Taxonomy, sample and molecular entry cards have a
top-right trash button that deletes the entry locally (new drafts are simply
removed; base-record deletions are exported under `deletions[]` and applied by
`merge_overlay.py` for the `taxonomy`, `sample`, and `molecular` datasets); the
toast offers an immediate Undo.

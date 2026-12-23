# DCTM curation ledger

Text-only curation data used by the DCTM main site and `scripts/merge_overlay.py`.

- `verifications.json` — item-level verification (★) ledger keyed by `dataset:id`:
  ```json
  {"schema_version":1,"items":{"taxonomy:TAX-...":{"verified":true,"by":"C-0001","at":"2026-12-15T...","basis":"...","record_hash":"sha256:..."}}}
  ```
  `record_hash` is SHA-256 of the stable JSON serialization of the canonical record
  (sorted keys, compact separators, UTF-8) after excluding `contributors`,
  `provenance`, `verification`, `verifications`, and audit-excluded fields
  (`distribution`, deprecated `source_uses`). Changes to excluded fields do not
  invalidate verification or mark the record as stale. If any audited content
  changes later, the hash no longer matches and the site displays ☆（待复核）.
- `contributors.json` — public contributor registry (name / ORCID / affiliation only;
  do **not** store private emails or phone numbers here).
- `reviews.jsonl` — append-only review event log written by `merge_overlay.py`
  (`approved` / `unsure` / `rejected` + note + reviewer + timestamp).

Browser edits in 审核 / 维护 mode and in the immersive maintenance page share one
local overlay store (IndexedDB `dctm-curation` / `kv` / `overlay`, mirrored to
localStorage `dctm-curation-overlay-fallback-v1`). The shared overlay also stores
`deletions` (`dataset:id` → `{dataset, id, deleted_at}`), which the main page
filters out of its views and includes in exported overlays. Both pages listen for
overlay revisions and refresh when the other page saves; the main page can be
edited and the immersive page reflects those drafts on its next refresh, while
immersive edits/creations/deletions appear on the main page immediately. Legacy
`dctm-immersive-maintenance-v1` workspace data is automatically converted into
the shared overlay on first load of either page (and its workspaces cleared after
successful migration; `lastLitId` is retained). Overlays are exported as
`dctm-overlay-*.json`, then applied locally with:

```bash
python scripts/merge_overlay.py --overlay dctm-overlay.json --repo . --dry-run
python scripts/merge_overlay.py --overlay dctm-overlay.json --repo .
```

Local web merge UI (localhost only): when `server.py` is running, open
`/dctm/merge` (linked from the main page when local admin is available and from
`/dctm/admin`). The page loads canonical JSON, imports an external
`dctm-overlay` JSON, computes all diffs (creations, field edits, deletions,
reviews, verifications), tags each diff by primary dataset category, change
type and field, and groups/sorts by primary category (optionally by change
type). Each diff renders as Git-style two-column cards (current canonical on
the left, incoming overlay result on the right) with removed/added field
highlighting. `+` includes a diff and `−` excludes it (per item, per group, or
globally); the filtered overlay can be downloaded, dry-run via
`/api/dctm/merge/apply` (`dry_run: true`), or applied to canonical JSON through
the local-only endpoint (which invokes `scripts/merge_overlay.py` and rebuilds
`dctm_overview.json`). Both the page route and API return 403 from non-local
addresses.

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
language preferred) for unverified or non-standardized place names. Optional
SMPid `altitude` stores elevation (metres recommended; numeric, negative values
allowed). Optional TAXid `distribution` is a free-text field only; it is
displayed on TAXid detail views and indexed by search, and is excluded from
verification hashes / audit staleness (see `AUDIT_EXCLUDED_FIELDS` in
`assets/js/dctm-curation.js` and `scripts/merge_overlay.py`).
SMPid `images` stores an array of external http(s) image URLs (one per line
in the editing forms). They are lazy-loaded (`loading="lazy"` +
`decoding="async"`) and displayed on the SMPid card/detail window as well as
on its direct parent TAXid and effective `valid_tax_id` TAXid pages. The same
TAXid detail panels draw a local GeoJSON + D3 map of the linked SMPid
coordinate points and province-level counts (zero/zero placeholder coordinates
are ignored). Coordinate points are binned into a regular hexagonal grid
(50% fill opacity, shaded light to deep red by SMPid count; the full-map hex
side length is one third of the earlier base size, and the grid re-bins finer
at each 2× zoom threshold, iNaturalist-style); a custom hover tooltip lists the
specific SMPids in each hex cell and allows opening their specimen previews.
The map is zoomable/pannable (scroll wheel, drag, and +/−/reset controls).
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
Molecular resource editing (main curation forms, create modal, and immersive
maintenance) includes two helpers from `assets/js/dctm-molecular-tools.js`:
the `smp_ids` picker can search by SMPid or by voucher format
`institution abbreviation + space + number` (e.g. `IZ CAS 12345`,
`NMNS 8469-010`), resolving institution abbreviations/aliases through
`institutions.json`; and entering an INSDC accession (`accession`) fetches the
record Definition/title from NCBI E-utilities and shows it in a dropdown
suggestion that fills the `title` field when clicked. The suggestion also
shows organism and specimen voucher metadata when available.

Taxonomy TAXid type `new synonym` records a literature-anchored synonymy act
rather than a new name. It stores no `name`, `chinese_name`, `level`,
`authority`, `rank`, aphia/status or other name-derived fields (the form marks
the name/Chinese name/level/authority fields disabled and the merge script
strips derived fields). `inherited_tax_id` is the optional old-name TAXid
(may be blank when tracing a new paper backwards; `verbatim_old_name` can hold
a placeholder text/search string, and the entry cannot be verified / starred
as validated until the old-name TAXid is linked). `valid_tax_id` is the
required designated new-taxon TAXid and `lit_id` is required. It renders as
`old name = new name (syn)`. Level validation requires equal levels except
`Species` ↔ `Subspecies` compatibility; the old-name TAXid's existing
non-self `valid_tax_id` must agree with the designated target; `new synonym`
records cannot be inherited by other treatments and cannot be referenced by
sample `tax_id` fields (molecular records no longer carry a linked taxon
`tax_id` field). `valid_tax_id` is shown and enabled only for `new synonym`
(designated new taxon); it is hidden/disabled for `new taxon`, `new
combination`, `new status`, `new nomen`, `higher taxon`, `common record`, and
`type species designation`, and overlay edits to `valid_tax_id` on those types
are rejected. Existing canonical `valid_tax_id` values on treatment records
remain as derived chain-resolution links. `higher taxon` is a deprecated
legacy type: it is not selectable for new records and existing values are
labelled `higher taxon（已弃用）/ higher taxon (deprecated)` in edit forms.
The legacy MolluscaBase fields `aphia_id`, `valid_aphia_id`, and
`molluscabase_url` are no longer present in any editing form (their UI boxes
are removed from curation, maintenance, and admin forms), but they remain
allowed in JSON data and are still displayed on TAXid detail views with a
`（已弃用）/ (deprecated)` label. Likewise the literature `reference`
("MolluscaBase 引用文本 / MolluscaBase reference") field no longer has an
editing box in any UI form; existing values remain allowed in JSON and are
displayed on literature detail views with a deprecated label. The legacy
MolluscaBase `source_uses` field is deprecated and no longer stored: its
values were removed from `taxonomy.json`; overlay edits to `source_uses` are
rejected, creations are sanitized to drop it, and local admin/server writes
strip it. Verification hashes exclude `source_uses` (and the affected verified
taxonomy hashes were recomputed after removal). `scripts/dctm/build_network.py`
uses source-use edges only in memory when rebuilding `literature_network.json`
and no longer writes `source_uses` to taxonomy output.

Taxonomic treatment chains link through `inherited_tax_id` for `new
combination`, `new status`, `new nomen`, and `new synonym`. The main DCTM
page's Taxonomic change timeline and literature change records are auto-solved
from these treatment records (`assets/js/dctm-taxonomy-timeline.js`): connected
lineages follow `inherited_tax_id` (plus `valid_tax_id` for `new synonym`),
events use literature years / `lit_id`, and chains render e.g.
`Oospira (Atractophaedusa) zhaoyifani` [new taxon] → `Oospira
(Distortiphaedusa) zhaoyifani` [new combination]. Legacy
`literature_network.json` `name_changes` and `timeline` entries are no longer
used by the timeline. After merging
taxonomy changes, `scripts/merge_overlay.py` derives accepted/unaccepted
status through the chain: the latest treatment by its literature year wins
(superseded names become `unaccepted`, the terminal valid name becomes
`accepted`). When several treatments tie for the latest year, all tied TAXid
records are marked `taxon inquirendum` (待考种) instead of silently choosing
one, and upstream names are marked `unaccepted`; inheritance cycles are also
reported. The result is written to `chain_resolution` in the merge report and
the existing `status` / `valid_tax_id` fields are updated accordingly. TAXid
`status` is no longer editable in any form: the status input is removed from
the curation/maintenance schemas, manual/overlay status edits are rejected,
and new records are created without a manual status so it is inferred
automatically by chain resolution.

On accepted TAXid detail views (side panel and full-detail modal),
`assets/js/dctm-taxon-content.js` folds the entry's own direct content
(description, SMPid, provincial distribution/map) into a collapsible
`仅本次分类学行为 / Only this taxonomic act` block. The main description,
SMPid and geographic-distribution sections aggregate all inherited TAXids
following `inherited_tax_id`, the `common record` (CR) entries extending
those inherited TAXids, and the CR entries extending the current accepted
TAXid; synonym-linked old-name samples are also collected and deduplicated.
Descriptions are prefixed as `原始描述 / original description` or
`重新描述（APA 引证）/ Re-description (APA citation)` with clickable
literature citations. Holotype/paratype specimens originating from true
synonym names (linked through `new synonym`) are re-annotated as
`综模 / Syntype` for display only (stored `type_status` is not changed);
specimens inherited through a combination change (`new combination` /
`new status`) keep their original holotype/paratype annotations because
changing the combination does not synonymize the name. Each aggregated SMPid
row is labelled `来源于 / from` with an interactive source-literature citation.

Genus-level `new taxon` records require a type-species designation mode
(`type_species_mode`: `monotypy`, `original_designation`, or `tautonymy`) and a
`type_species_id` TAXid (the target must be an existing name-bearing `Species`
or `Subspecies`, and the field is disabled for non-applicable types).
Subsequent type-species designations are recorded as TAXid type `type species
designation`: they inherit an existing genus-level TAXid via `inherited_tax_id`
(allowed inherited types: `new taxon`, `new status` (n. stat.), and `new nomen`
(n. nom.); the inherited TAXid must have `level = Genus`), require
`type_species_id` and `lit_id`, store `level = Genus`, and disable/strip name,
Chinese name, authority, and other name-derived fields. These designation
actions do not enter the accepted tree and cannot be inherited. On merge,
`resolve_type_species_designations` applies ICZN priority: an original fixation
on the genus (`type_species_mode` + `type_species_id`) makes subsequent
designations `invalid`; otherwise the earliest subsequent designation by
literature year is `effective` and later ones are `superseded` (ties for the
earliest year with different species are marked `conflict` and reported under
`type_species_resolution`).

Optional ZooBank LSIDs live in the `zoobank` field of literature and taxonomy
records. Latitude / longitude fields in the main curation forms and the
immersive maintenance page use the shared DMS popover
(`assets/js/dms-coordinate.js`): it floats above the decimal input and accepts
degrees / minutes / seconds with 0–6 decimal places on seconds, converting live
to decimal degrees in the field below. The create-entry dialog also offers TSV templates and batch upload with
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
Taxonomy, sample and molecular entry cards are collapsed by default (click an
entry header or its chevron to expand it) so long papers open as a compact
record list. Selecting text on the left offers two ways to fill fields: click a right-hand
field or entry first to get a floating `r` (replace) / `+` (append) menu, or
select text first and use the `+` / `r` actions on every text field box. With an
active target field, keyboard shortcuts `Alt+R` (replace) and `Alt+=` (append;
`Alt+Shift+=` or numpad `+` also accepted) act on the current selection. Edits,
new drafts and deletions are stored in the shared local overlay store (legacy
`dctm-immersive-maintenance-v1` workspace data is migrated automatically); the
“导出 overlay JSON” button emits the same `dctm-overlay` schema handled by
`scripts/merge_overlay.py`. Taxonomy, sample and molecular entry cards have a
top-right trash button that deletes the entry locally (new drafts are simply
removed; base-record deletions are exported under `deletions[]` and applied by
`merge_overlay.py` for the `taxonomy`, `sample`, and `molecular` datasets); the
toast offers an immediate Undo. Immersive edits, new drafts and deletions are
saved into the shared local overlay store rather than a separate workspace file;
the page shows main-page drafts (edits, creations and deletions) and the main
DCTM page shows immersive drafts in turn.

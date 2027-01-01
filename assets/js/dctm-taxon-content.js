/* DCTM accepted-taxon content aggregation and rendering.
 *
 * For an accepted TAXid:
 * - its own direct description/SMPid content is isolated in a collapsible
 *   "仅本次分类学行为" (Only this taxonomic act) block;
 * - the main description, photo gallery, SMPid and geographic distribution
 *   sections combine the current entry's own content together with all
 *   inherited TAXids (following inherited_tax_id), common records ("CR") and
 *   re-descriptions ("RD") extending those inherited TAXids, the current
 *   accepted TAXid, and synonym old-name TAXids;
 * - descriptions are tagged as original descriptions or re-descriptions with
 *   an interactive APA-style literature citation;
 * - specimens from synonym names that were labelled holotype or paratype are
 *   re-annotated as Syntype for display (stored data is untouched); specimens
 *   inherited through a new combination / new status keep their original
 *   holotype / paratype annotations because a combination change does not
 *   synonymize the name;
 * - every SMPid row carries "来源于 / from" plus an interactive source citation.
 *
 * For an accepted higher-rank TAXid (family / genus / ..., i.e. level outside
 * Species / Subspecies / Variety / Form):
 * - all valid species-group descendants are resolved through the
 *   parent_tax_id hierarchy (including through unaccepted intermediate taxa);
 *   newly added taxa with a blank status are treated as valid, and missing
 *   parent_tax_id links are inferred from the genus field or the scientific
 *   name's genus / subgenus prefix (e.g. Cathaica danqin -> Cathaica);
 * - the main photo gallery, description list, SMPid list, specimen images,
 *   province summary and locality map aggregate the higher taxon's own base
 *   content together with the aggregated content of every descendant species;
 * - aggregated descriptions and SMPid rows keep a clickable descendant-species
 *   tag for jumping to that species.
 */
(function () {
  'use strict';

  // Only true synonym-linked names are re-annotated; inherited combinations
  // keep their original type status (e.g. holotype stays holotype).
  const SYNONYM_TYPE_KINDS = {
    synonym: true,
    synonym_cr: true,
    synonym_rd: true
  };
  const EXTENSION_RECORD_TYPES = {
    'common record': true,
    're-description': true
  };
  const SPECIES_GROUP_LEVELS = {
    species: true,
    subspecies: true,
    variety: true,
    form: true
  };

  function trim(value) {
    return String(value === null || value === undefined ? '' : value).trim();
  }

  function lower(value) {
    return trim(value).toLowerCase();
  }

  function toTaxonMap(taxonomy) {
    const map = new Map();
    if (Array.isArray(taxonomy)) {
      taxonomy.forEach((rec) => { if (rec && rec.id) map.set(String(rec.id), rec); });
    } else if (taxonomy && typeof taxonomy === 'object') {
      Object.keys(taxonomy).forEach((key) => {
        const rec = taxonomy[key];
        if (rec && rec.id) map.set(String(rec.id), rec);
      });
    }
    return map;
  }

  function toLitMap(litById) {
    const map = new Map();
    if (litById instanceof Map) {
      litById.forEach((lit, id) => { if (lit) map.set(String(id), lit); });
    } else if (litById && typeof litById === 'object') {
      Object.keys(litById).forEach((id) => { if (litById[id]) map.set(String(id), litById[id]); });
    }
    return map;
  }

  function toSampleList(samples) {
    if (Array.isArray(samples)) return samples.filter((s) => s && typeof s === 'object');
    if (samples && typeof samples === 'object') {
      return Object.keys(samples).map((key) => samples[key]).filter((s) => s && typeof s === 'object');
    }
    return [];
  }

  function parseYear(value) {
    const raw = trim(value);
    if (!raw) return null;
    const m = raw.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
    if (m) return Number(m[1]);
    const n = Number(raw);
    return Number.isFinite(n) && n > 1000 && n < 3000 ? n : null;
  }

  function recordType(rec) {
    return lower(rec && rec.type);
  }

  function isExtensionRecord(rec) {
    return !!EXTENSION_RECORD_TYPES[recordType(rec)];
  }

  function extensionKind(rec) {
    return recordType(rec) === 're-description' ? 'rd' : 'cr';
  }

  function isNameBearingTaxonRecord(taxon) {
    if (!taxon) return false;
    const type = recordType(taxon);
    return type !== 'new synonym' && type !== 'type species designation' && type !== 'common record' && type !== 're-description';
  }

  function isAcceptedTaxon(taxon) {
    if (!taxon) return false;
    const status = lower(taxon.status);
    if (status === 'accepted') return true;
    if (status) return false;
    // Newly created taxa may not carry a resolved status yet; treat blank
    // status on name-bearing records as valid for display/aggregation.
    return !!lower(taxon.level) && isNameBearingTaxonRecord(taxon);
  }

  function isSpeciesGroupLevel(level) {
    return !!SPECIES_GROUP_LEVELS[lower(level)];
  }

  function isHigherRankTaxon(taxon) {
    if (!isAcceptedTaxon(taxon)) return false;
    const level = lower(taxon && taxon.level);
    return !!level && !isSpeciesGroupLevel(level);
  }

  function normalizeTaxonLookupName(value) {
    return trim(value).replace(/\s+/g, ' ').toLowerCase();
  }

  function buildParentLookupIndex(taxMap) {
    const index = new Map();
    taxMap.forEach((rec) => {
      if (!rec || !rec.id || !isNameBearingTaxonRecord(rec)) return;
      const level = lower(rec.level);
      if (level !== 'genus' && level !== 'subgenus' && !isSpeciesGroupLevel(level)) return;
      const key = normalizeTaxonLookupName(rec.name);
      if (!key) return;
      const list = index.get(key);
      if (list) list.push(rec);
      else index.set(key, [rec]);
    });
    return index;
  }

  function inferParentTaxonId(rec, lookupIndex) {
    const recId = trim(rec && rec.id);
    if (!rec || !recId || !isSpeciesGroupLevel(rec.level)) return '';
    const level = lower(rec.level);
    const name = trim(rec.name).replace(/\s+/g, ' ');
    if (!name) return '';
    const candidates = [];
    let genus = '';
    let subgenusFull = '';
    let rest = '';
    const parenMatch = name.match(/^([^\s(]+)\s+\(([^)]+)\)\s+(.+)$/);
    if (parenMatch) {
      genus = parenMatch[1];
      subgenusFull = parenMatch[1] + ' (' + parenMatch[2] + ')';
      rest = parenMatch[3];
    } else {
      const parts = name.split(' ');
      genus = parts[0] || '';
      rest = parts.slice(1).join(' ');
    }
    // Subspecies / variety / form: prefer the parent species binomial first.
    if (level !== 'species') {
      const epithet = (rest.split(' ')[0] || '').trim();
      if (epithet) {
        const speciesName = subgenusFull ? (subgenusFull + ' ' + epithet) : (genus + ' ' + epithet);
        candidates.push({ name: speciesName, levels: { species: true } });
      }
    }
    if (subgenusFull) candidates.push({ name: subgenusFull, levels: { subgenus: true } });
    const recGenus = trim(rec.genus).replace(/\s+/g, ' ');
    if (recGenus && (!genus || normalizeTaxonLookupName(recGenus) !== normalizeTaxonLookupName(genus))) {
      candidates.push({ name: recGenus, levels: { genus: true, subgenus: true } });
    }
    if (genus) candidates.push({ name: genus, levels: { genus: true } });
    for (let ci = 0; ci < candidates.length; ci += 1) {
      const candidate = candidates[ci];
      const hits = lookupIndex.get(normalizeTaxonLookupName(candidate.name)) || [];
      let best = null;
      for (let hi = 0; hi < hits.length; hi += 1) {
        const hit = hits[hi];
        if (!hit || !hit.id || String(hit.id) === recId) continue;
        if (!candidate.levels[lower(hit.level)]) continue;
        if (!isAcceptedTaxon(hit)) continue;
        if (!best) best = hit;
        else {
          const bestAccepted = lower(best.status) === 'accepted';
          const hitAccepted = lower(hit.status) === 'accepted';
          if (hitAccepted && !bestAccepted) best = hit;
        }
      }
      if (best) return String(best.id);
    }
    return '';
  }

  function photoEntryKey(entry) {
    const crop = entry && entry.crop ? entry.crop : null;
    return String(entry && entry.url || '') + '|' + (crop ? [crop.x, crop.y, crop.w, crop.h].join(',') : '');
  }

  function appendPhotoEntries(out, seen, value) {
    normalizePhotoEntries(value).forEach((entry) => {
      if (!entry || !entry.url) return;
      const key = photoEntryKey(entry);
      if (seen[key]) return;
      seen[key] = true;
      out.push(entry);
    });
  }

  function resolveDescendantSpecies(higher, taxMap, displayNameFn) {
    const rootId = trim(higher && higher.id);
    if (!rootId) return [];
    const parentLookup = buildParentLookupIndex(taxMap);
    const childrenByParent = new Map();
    taxMap.forEach((rec) => {
      const id = trim(rec && rec.id);
      if (!id) return;
      let parentId = trim(rec.parent_tax_id);
      if (!parentId || parentId === id || !taxMap.has(parentId)) {
        parentId = inferParentTaxonId(rec, parentLookup);
      }
      if (!parentId || parentId === id) return;
      const list = childrenByParent.get(parentId);
      if (list) list.push(rec);
      else childrenByParent.set(parentId, [rec]);
    });
    const descendants = [];
    const visited = new Set([rootId]);
    const stack = [rootId];
    while (stack.length) {
      const parentId = stack.pop();
      const children = childrenByParent.get(parentId) || [];
      for (let i = 0; i < children.length; i += 1) {
        const rec = children[i];
        const id = trim(rec && rec.id);
        if (!id || visited.has(id)) continue;
        visited.add(id);
        if (isAcceptedTaxon(rec) && isSpeciesGroupLevel(rec.level)) descendants.push(rec);
        stack.push(id);
      }
    }
    const labelOf = (rec) => {
      const viaHook = displayNameFn ? String(displayNameFn(rec) || '').trim() : '';
      return viaHook || trim(rec && rec.name) || trim(rec && rec.id);
    };
    descendants.sort((a, b) => (
      labelOf(a).localeCompare(labelOf(b), undefined, { numeric: true, sensitivity: 'base' }) ||
      String(a.id || '').localeCompare(String(b.id || ''))
    ));
    return descendants;
  }

  function sourceLitId(rec) {
    const direct = trim(rec && rec.lit_id);
    if (direct) return direct;
    if (rec && Array.isArray(rec.lit_ids)) {
      for (let i = 0; i < rec.lit_ids.length; i++) {
        const id = trim(rec.lit_ids[i]);
        if (id) return id;
      }
    }
    return '';
  }

  function recordYear(rec, litMap) {
    const litId = trim(rec && rec.lit_id);
    if (litId && litMap && litMap.has(litId)) {
      const lit = litMap.get(litId);
      const y = parseYear(lit && lit.year_int) || parseYear(lit && lit.year);
      if (y) return y;
    }
    return parseYear(rec && rec.year);
  }

  function compareYears(a, b) {
    const ya = a === null || a === undefined ? 9999 : a;
    const yb = b === null || b === undefined ? 9999 : b;
    return ya - yb;
  }

  function descriptionRole(rec) {
    const type = recordType(rec);
    if (!type || type === 'new taxon' || type === 'higher taxon') return 'original';
    return 'redescription';
  }

  function displayTypeStatus(rawStatus, sourceKind) {
    const raw = lower(rawStatus);
    if (!raw) return '';
    if (SYNONYM_TYPE_KINDS[sourceKind] && (raw === 'holotype' || raw === 'paratype')) {
      return 'syntype';
    }
    return raw;
  }

  function buildTaxonContent(taxon, taxonomy, samples, options) {
    const opts = options || {};
    const shared = opts._ctx || null;
    const taxMap = shared ? shared.taxMap : toTaxonMap(taxonomy);
    const litMap = shared ? shared.litMap : toLitMap(opts.litById);
    const sampleList = shared ? shared.sampleList : toSampleList(samples);
    const sharedCtx = shared || { taxMap: taxMap, litMap: litMap, sampleList: sampleList };
    const current = taxon && typeof taxon === 'object' ? taxon : null;
    const currentId = trim(current && current.id);

    if (!current || !currentId || !isAcceptedTaxon(current)) {
      return {
        active: false,
        current: current,
        inherited: [],
        inheritedCommonRecords: [],
        currentCommonRecords: [],
        inheritedExtensionRecords: [],
        currentExtensionRecords: [],
        synonymExtensionRecords: [],
        isHigher: false,
        descendantTaxa: [],
        descendantCount: 0,
        photos: [],
        direct: { descriptions: [], samples: [] },
        aggregated: { descriptions: [], samples: [], inherited: [], inheritedCommonRecords: [], currentCommonRecords: [], inheritedExtensionRecords: [], currentExtensionRecords: [], synonymExtensionRecords: [], synonymTaxa: [], descendantTaxa: [] }
      };
    }

    /* 1) Inherited lineage: all ancestors via inherited_tax_id, oldest -> nearest. */
    const inheritedNearestFirst = [];
    const inheritedSeen = new Set([currentId]);
    let nextId = trim(current.inherited_tax_id);
    while (nextId && !inheritedSeen.has(nextId)) {
      const rec = taxMap.get(nextId);
      if (!rec) break;
      inheritedSeen.add(nextId);
      inheritedNearestFirst.push(rec);
      nextId = trim(rec.inherited_tax_id);
    }
    const inherited = inheritedNearestFirst.slice().reverse();
    const inheritedById = new Map();
    const inheritedOrder = new Map();
    inherited.forEach((rec, idx) => {
      const id = String(rec.id);
      inheritedById.set(id, rec);
      inheritedOrder.set(id, idx);
    });

    /* 2) Extension records (common records + re-descriptions) indexed by the
       TAXid they extend. */
    const crsByTarget = new Map();
    taxMap.forEach((rec) => {
      if (!isExtensionRecord(rec)) return;
      const targetId = trim(rec.inherited_tax_id);
      if (!targetId) return;
      if (!crsByTarget.has(targetId)) crsByTarget.set(targetId, []);
      crsByTarget.get(targetId).push(rec);
    });
    function sortedCrsFor(targetId) {
      const list = crsByTarget.get(String(targetId)) || [];
      return list.slice().sort((a, b) => {
        const byYear = compareYears(recordYear(a, litMap), recordYear(b, litMap));
        if (byYear) return byYear;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    }

    /* 3) Descriptions: inherited records + their extension records + current
       entry + its extension records. */
    function pushDescription(list, seen, rec, sourceKind, explicitRole, allowEmpty) {
      const text = trim(rec && rec.description);
      if (!text && !allowEmpty) return;
      const recId = trim(rec && rec.id);
      const role = explicitRole || descriptionRole(rec);
      const key = (recId || 'record') + '|' + sourceKind;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        key: key,
        text: text,
        empty: !text,
        role: role,
        sourceKind: sourceKind,
        sourceTaxonId: recId,
        sourceRecord: rec,
        litId: sourceLitId(rec),
        year: recordYear(rec, litMap)
      });
    }

    const aggregatedDescriptions = [];
    const aggregatedDescriptionSeen = new Set();
    const inheritedCommonRecords = [];
    const inheritedExtensionRecords = [];
    inherited.forEach((ancestor) => {
      pushDescription(aggregatedDescriptions, aggregatedDescriptionSeen, ancestor, 'inherited', descriptionRole(ancestor));
      sortedCrsFor(ancestor.id).forEach((ext) => {
        const kind = extensionKind(ext);
        inheritedExtensionRecords.push(ext);
        if (kind === 'cr') inheritedCommonRecords.push(ext);
        pushDescription(aggregatedDescriptions, aggregatedDescriptionSeen, ext, 'inherited_' + kind, 'redescription', kind === 'rd');
      });
    });
    // The main aggregate includes this entry's own content (A) together with
    // all inherited/CR/RD content (B); the "Only this taxonomic act" block
    // below keeps A isolated.
    pushDescription(aggregatedDescriptions, aggregatedDescriptionSeen, current, 'direct', descriptionRole(current));
    const currentExtensions = sortedCrsFor(currentId);
    const currentCommonRecords = currentExtensions.filter((ext) => extensionKind(ext) === 'cr');
    const currentExtensionRecords = currentExtensions.slice();
    currentExtensions.forEach((ext) => {
      const kind = extensionKind(ext);
      pushDescription(aggregatedDescriptions, aggregatedDescriptionSeen, ext, 'current_' + kind, 'redescription', kind === 'rd');
    });

    const directDescriptions = [];
    pushDescription(directDescriptions, new Set(), current, 'direct', descriptionRole(current));

    /* 4) Samples for inherited records / extension records / synonyms. */
    const crMeta = new Map();
    inherited.forEach((ancestor, idx) => {
      sortedCrsFor(ancestor.id).forEach((ext, extIdx) => {
        const kind = extensionKind(ext);
        crMeta.set(String(ext.id), {
          kind: 'inherited_' + kind,
          sourceTaxonId: String(ancestor.id),
          order: [0, idx, 1 + extIdx]
        });
      });
    });
    currentExtensions.forEach((ext, extIdx) => {
      const kind = extensionKind(ext);
      crMeta.set(String(ext.id), {
        kind: 'current_' + kind,
        sourceTaxonId: currentId,
        order: [2, 0, extIdx]
      });
    });

    // Names linked through a new synonym record (old-name TAXid -> current valid name).
    const synonymOldIds = new Map();
    const synonymOldOrder = new Map();
    taxMap.forEach((rec) => {
      if (recordType(rec) !== 'new synonym') return;
      const oldId = trim(rec.inherited_tax_id);
      const newId = trim(rec.valid_tax_id);
      if (!oldId || oldId === currentId || !newId) return;
      if (newId === currentId) {
        if (!synonymOldIds.has(oldId)) synonymOldIds.set(oldId, rec);
      }
    });
    // Add old names whose derived valid_tax_id chain reaches this accepted
    // name. Combination/status/nomen treatments are deliberately excluded:
    // changing a combination does not synonymize the name, and their samples
    // must retain their original holotype/paratype annotations.
    taxMap.forEach((rec) => {
      const id = trim(rec.id);
      if (!id || id === currentId || inheritedById.has(id) || synonymOldIds.has(id)) return;
      const recType = recordType(rec);
      if (isExtensionRecord(rec) || recType === 'new synonym' || recType === 'type species designation') return;
      if (recType === 'new combination' || recType === 'new status' || recType === 'new nomen') return;
      if (effectiveValidId(id) === currentId) synonymOldIds.set(id, rec);
    });
    Array.from(synonymOldIds.keys()).sort().forEach((id, idx) => synonymOldOrder.set(id, idx));
    const synonymIds = Array.from(synonymOldOrder.keys());

    function effectiveValidId(id) {
      let cur = trim(id);
      const visited = new Set();
      let steps = 0;
      while (cur && steps < 64 && !visited.has(cur)) {
        visited.add(cur);
        steps += 1;
        const rec = taxMap.get(cur);
        if (!rec) break;
        const next = trim(rec.valid_tax_id);
        if (!next || next === cur) break;
        cur = next;
      }
      return cur;
    }

    // Extension records (CR / RD) that extend synonym old-name TAXids are
    // included as synonym_cr / synonym_rd (descriptions + samples).
    const synonymCrsByTarget = new Map();
    const synonymExtensionRecords = [];
    if (synonymIds.length) {
      synonymIds.forEach((oldId) => {
        const crs = sortedCrsFor(oldId);
        if (crs.length) synonymCrsByTarget.set(oldId, crs);
      });
      synonymCrsByTarget.forEach((exts) => {
        exts.forEach((ext) => {
          const kind = extensionKind(ext);
          synonymExtensionRecords.push(ext);
          pushDescription(aggregatedDescriptions, aggregatedDescriptionSeen, ext, 'synonym_' + kind, 'redescription', kind === 'rd');
        });
      });
    }

    function classifySample(sample) {
      const taxId = trim(sample && sample.tax_id);
      if (!taxId) return null;
      if (taxId === currentId) {
        return { kind: 'direct', sourceTaxon: current, order: [1, 0, 0] };
      }
      if (inheritedById.has(taxId)) {
        const ancestor = inheritedById.get(taxId);
        return {
          kind: 'inherited',
          sourceTaxon: ancestor,
          order: [0, inheritedOrder.get(taxId), 0]
        };
      }
      if (crMeta.has(taxId)) {
        const meta = crMeta.get(taxId);
        const cr = taxMap.get(taxId);
        if (cr) return { kind: meta.kind, sourceTaxon: cr, order: meta.order };
      }
      const rec = taxMap.get(taxId);
      if (rec && isExtensionRecord(rec)) {
        const kind = extensionKind(rec);
        const targetId = trim(rec.inherited_tax_id);
        if (targetId === currentId) {
          return { kind: 'current_' + kind, sourceTaxon: rec, order: [2, 0, 0] };
        }
        if (inheritedById.has(targetId)) {
          return {
            kind: 'inherited_' + kind,
            sourceTaxon: rec,
            order: [0, inheritedOrder.get(targetId), 0]
          };
        }
        if (synonymOldIds.has(targetId)) {
          const crs = synonymCrsByTarget.get(targetId) || [];
          const crIdx = Math.max(0, crs.findIndex((item) => String(item.id) === taxId));
          return {
            kind: 'synonym_' + kind,
            sourceTaxon: rec,
            order: [3, synonymOldOrder.get(targetId), 1 + crIdx]
          };
        }
      }
      if (synonymOldIds.has(taxId)) {
        return {
          kind: 'synonym',
          sourceTaxon: taxMap.get(taxId) || synonymOldIds.get(taxId),
          order: [3, synonymOldOrder.get(taxId), 0]
        };
      }
      return null;
    }

    function makeSampleRow(sample, info, sampleIndex) {
      const sourceTaxon = info.sourceTaxon;
      const rawStatus = lower(sample && sample.type_status);
      const displayStatus = displayTypeStatus(rawStatus, info.kind);
      return {
        key: trim(sample && sample.id) + '|' + info.kind + '|' + trim(sourceTaxon && sourceTaxon.id),
        id: trim(sample && sample.id),
        sample: sample,
        sourceKind: info.kind,
        sourceTaxonId: trim(sourceTaxon && sourceTaxon.id),
        sourceTaxon: sourceTaxon,
        sourceLitId: sourceLitId(sourceTaxon),
        rawTypeStatus: rawStatus,
        typeStatus: displayStatus,
        typeStatusAnnotated: !!displayStatus && displayStatus !== rawStatus,
        order: info.order || [9, 0, 0],
        sampleIndex: sampleIndex
      };
    }

    const directSamples = [];
    const aggregatedSamples = [];
    const directSeen = new Set();
    const aggregatedSeen = new Set();
    sampleList.forEach((sample, sampleIndex) => {
      const sampleId = trim(sample && sample.id);
      if (!sampleId) return;
      const info = classifySample(sample);
      if (!info) return;
      const row = makeSampleRow(sample, info, sampleIndex);
      if (info.kind === 'direct' && !directSeen.has(sampleId)) {
        directSeen.add(sampleId);
        directSamples.push(row);
      }
      if (aggregatedSeen.has(sampleId)) return;
      aggregatedSeen.add(sampleId);
      aggregatedSamples.push(row);
    });

    function compareOrder(a, b) {
      const oa = a.order || [];
      const ob = b.order || [];
      for (let i = 0; i < 3; i++) {
        const da = oa[i] === undefined ? 0 : oa[i];
        const db = ob[i] === undefined ? 0 : ob[i];
        if (da !== db) return da - db;
      }
      return (a.sampleIndex || 0) - (b.sampleIndex || 0);
    }
    aggregatedSamples.sort(compareOrder);

    const synonymTaxa = [];
    const synonymSeen = new Set();
    aggregatedSamples.forEach((row) => {
      if (row.sourceKind !== 'synonym' && row.sourceKind !== 'synonym_cr' && row.sourceKind !== 'synonym_rd') return;
      if (row.sourceTaxon && row.sourceTaxon.id && !synonymSeen.has(String(row.sourceTaxon.id))) {
        synonymSeen.add(String(row.sourceTaxon.id));
        synonymTaxa.push(row.sourceTaxon);
      }
    });

    /* 5) Photos for this entry (own + inherited lineage + extending CR / RD). */
    const photos = [];
    const photoSeen = {};
    appendPhotoEntries(photos, photoSeen, current && current.images);
    inherited.forEach((rec) => appendPhotoEntries(photos, photoSeen, rec && rec.images));
    inheritedExtensionRecords.forEach((rec) => appendPhotoEntries(photos, photoSeen, rec && rec.images));
    currentExtensionRecords.forEach((rec) => appendPhotoEntries(photos, photoSeen, rec && rec.images));
    synonymExtensionRecords.forEach((rec) => appendPhotoEntries(photos, photoSeen, rec && rec.images));

    /* 6) Accepted higher-rank taxa (family / genus / ...): resolve all valid
       descendant species-group taxa through parent_tax_id and merge their
       descriptions, photos, specimens and distribution data. */
    const isHigher = isHigherRankTaxon(current);
    const descendantTaxa = isHigher ? resolveDescendantSpecies(current, taxMap, opts.displayName) : [];
    if (isHigher && descendantTaxa.length) {
      const displayNameFn = typeof opts.displayName === 'function' ? opts.displayName : null;
      descendantTaxa.forEach((child) => {
        const childId = trim(child && child.id);
        const childModel = buildTaxonContent(child, taxonomy, samples, Object.assign({}, opts, { _ctx: sharedCtx }));
        if (!childModel || !childModel.active) return;
        const childLabel = (displayNameFn ? String(displayNameFn(child) || '').trim() : '') || trim(child && child.name) || childId;
        appendPhotoEntries(photos, photoSeen, childModel.photos || []);
        const childDescriptions = (childModel.aggregated && childModel.aggregated.descriptions) || [];
        childDescriptions.forEach((d) => {
          const key = 'desc:' + childId + ':' + d.key;
          if (aggregatedDescriptionSeen.has(key)) return;
          aggregatedDescriptionSeen.add(key);
          aggregatedDescriptions.push(Object.assign({}, d, {
            key: key,
            descendant: true,
            taxonId: childId,
            taxonName: childLabel,
            taxonRecord: child
          }));
        });
        const childSamples = (childModel.aggregated && childModel.aggregated.samples) || [];
        childSamples.forEach((row) => {
          const sid = trim(row && row.id);
          if (!sid || aggregatedSeen.has(sid)) return;
          aggregatedSeen.add(sid);
          aggregatedSamples.push(Object.assign({}, row, {
            key: 'desc:' + childId + ':' + row.key,
            descendant: true,
            taxonId: childId,
            taxonName: childLabel,
            taxonRecord: child
          }));
        });
        (childModel.synonymTaxa || []).forEach((taxonRec) => {
          const tid = trim(taxonRec && taxonRec.id);
          if (!tid || synonymSeen.has(tid)) return;
          synonymSeen.add(tid);
          synonymTaxa.push(taxonRec);
        });
      });
    }

    return {
      active: true,
      current: current,
      inherited: inherited,
      inheritedCommonRecords: inheritedCommonRecords,
      currentCommonRecords: currentCommonRecords,
      inheritedExtensionRecords: inheritedExtensionRecords,
      currentExtensionRecords: currentExtensionRecords,
      synonymExtensionRecords: synonymExtensionRecords,
      synonymTaxa: synonymTaxa,
      isHigher: isHigher,
      descendantTaxa: descendantTaxa,
      descendantCount: descendantTaxa.length,
      photos: photos,
      direct: {
        descriptions: directDescriptions,
        samples: directSamples
      },
      aggregated: {
        descriptions: aggregatedDescriptions,
        samples: aggregatedSamples,
        inherited: inherited,
        inheritedCommonRecords: inheritedCommonRecords,
        currentCommonRecords: currentCommonRecords,
        inheritedExtensionRecords: inheritedExtensionRecords,
        currentExtensionRecords: currentExtensionRecords,
        synonymExtensionRecords: synonymExtensionRecords,
        synonymTaxa: synonymTaxa,
        descendantTaxa: descendantTaxa
      }
    };
  }

  const SampleGallery = (window.TaxonMedia && window.TaxonMedia.SampleGallery) || null;
  const TaxonSampleMap = (window.TaxonMedia && window.TaxonMedia.TaxonSampleMap) || null;
  const PhotoGallery = (window.DctmPhotoTools && window.DctmPhotoTools.PhotoGallery) || null;
  function normalizePhotoEntries(value) {
    if (window.DctmPhotoTools && typeof window.DctmPhotoTools.normalizeEntries === 'function') {
      return window.DctmPhotoTools.normalizeEntries(value);
    }
    return window.TaxonMedia && typeof window.TaxonMedia.normalizeImageEntries === 'function'
      ? window.TaxonMedia.normalizeImageEntries(value)
      : [];
  }

  const TaxonAcceptedContent = {
    name: 'TaxonAcceptedContent',
    components: Object.assign(
      {},
      SampleGallery ? { 'sample-gallery': SampleGallery } : {},
      TaxonSampleMap ? { 'taxon-sample-map': TaxonSampleMap } : {},
      PhotoGallery ? { 'photo-gallery': PhotoGallery } : {}
    ),
    props: {
      taxon: { type: Object, default: null },
      taxonomy: { type: Array, default: function () { return []; } },
      samples: { type: Array, default: function () { return []; } },
      litById: { type: Object, default: function () { return {}; } },
      geo: { type: Object, default: null },
      lang: { type: String, default: 'zh' },
      variant: { type: String, default: 'side' }
    },
    emits: ['open-literature', 'open-sample', 'jump-taxon'],
    computed: {
      model() {
        const root = this.$root;
        return buildTaxonContent(this.taxon, this.taxonomy, this.samples, {
          litById: this.litById,
          displayName: function (rec) {
            if (root && typeof root.taxonomyDisplayName === 'function') return root.taxonomyDisplayName(rec) || '';
            return rec && rec.name ? String(rec.name).trim() : '';
          }
        });
      },
      active() {
        return !!(this.model && this.model.active);
      },
      isHigher() {
        return !!(this.model && this.model.isHigher);
      },
      descendantTaxa() {
        return (this.model && this.model.descendantTaxa) || [];
      },
      descendantCount() {
        return this.descendantTaxa.length;
      },
      inherited() {
        return (this.model && this.model.inherited) || [];
      },
      inheritedCommonRecords() {
        return (this.model && this.model.inheritedCommonRecords) || [];
      },
      currentCommonRecords() {
        return (this.model && this.model.currentCommonRecords) || [];
      },
      directDescriptions() {
        return (this.model && this.model.direct && this.model.direct.descriptions) || [];
      },
      directSamples() {
        return (this.model && this.model.direct && this.model.direct.samples) || [];
      },
      aggregatedDescriptions() {
        return (this.model && this.model.aggregated && this.model.aggregated.descriptions) || [];
      },
      aggregatedSamples() {
        return (this.model && this.model.aggregated && this.model.aggregated.samples) || [];
      },
      hasDirectContent() {
        return !!(this.directDescriptions.length || this.directSamples.length);
      },
      hasAggregateSources() {
        return !!(
          this.aggregatedDescriptions.length ||
          this.aggregatedSamples.length ||
          this.inherited.length ||
          this.inheritedCommonRecords.length ||
          this.currentCommonRecords.length ||
          this.descendantCount ||
          ((this.model && this.model.inheritedExtensionRecords) || []).length ||
          ((this.model && this.model.currentExtensionRecords) || []).length ||
          ((this.model && this.model.synonymExtensionRecords) || []).length
        );
      },
      hasAggregatedVisibleContent() {
        return !!(this.aggregatedDescriptions.length || this.aggregatedSamples.length);
      },
      directOpen() {
        // The main sections always include the current entry's direct content
        // (A) alongside inherited/CR/RD content (B), so the isolated direct-only
        // block starts collapsed whenever there is aggregated content to show.
        return !this.hasAggregatedVisibleContent;
      },
      aggregatedRawSamples() {
        return this.aggregatedSamples.map((row) => row.sample);
      },
      directRawSamples() {
        return this.directSamples.map((row) => row.sample);
      },
      taxonPhotos() {
        return (this.model && this.model.photos) || [];
      },
      taxonTitle() {
        if (!this.taxon) return '';
        if (typeof this.$root.taxonomyDisplayName === 'function') return this.$root.taxonomyDisplayName(this.taxon) || '';
        return String(this.taxon.name || '').trim();
      },
      aggregatedImageItems() {
        return this.buildImageItems(this.aggregatedSamples, 'agg');
      },
      directImageItems() {
        return this.buildImageItems(this.directSamples, 'direct');
      },
      aggregatedGeoSummary() {
        return this.buildGeoSummary(this.aggregatedSamples);
      },
      directGeoSummary() {
        return this.buildGeoSummary(this.directSamples);
      },
      aggregatedHasGeo() {
        return this.aggregatedRawSamples.some((sample) => this.sampleHasGeo(sample));
      },
      directHasGeo() {
        return this.directRawSamples.some((sample) => this.sampleHasGeo(sample));
      }
    },
    methods: {
      L(zh, en) {
        return this.lang === 'en' ? en : zh;
      },
      litFor(litId) {
        const id = trim(litId);
        if (!id) return null;
        return (this.litById && this.litById[id]) || null;
      },
      hasLit(litId) {
        return !!this.litFor(litId);
      },
      citationLabel(litId) {
        const id = trim(litId);
        if (!id) return '';
        const lit = this.litFor(id);
        if (!lit) return id;
        if (typeof this.$root.literatureApaCitation === 'function') {
          const apa = this.$root.literatureApaCitation(lit);
          if (apa) return apa;
        }
        if (typeof this.$root.literatureShortCitation === 'function') {
          const short = this.$root.literatureShortCitation(lit);
          if (short) return short;
        }
        return [lit.authors, lit.year || lit.year_int].filter(Boolean).join(', ') || id;
      },
      citationTitle(litId) {
        const id = trim(litId);
        if (!id) return '';
        const lit = this.litFor(id);
        if (!lit) return id;
        if (typeof this.$root.literatureApaReference === 'function') {
          const ref = this.$root.literatureApaReference(lit);
          if (ref) return ref;
        }
        if (typeof this.$root.litTitle === 'function') return this.$root.litTitle(id);
        return [lit.authors, lit.year, lit.title, lit.journal].filter(Boolean).join(' ');
      },
      openLiterature(litId) {
        const id = trim(litId);
        if (!id || !this.hasLit(id)) return;
        this.$emit('open-literature', id);
      },
      openSample(sampleId) {
        const id = trim(sampleId);
        if (id) this.$emit('open-sample', id);
      },
      openTaxon(taxon) {
        if (taxon && taxon.id) this.$emit('jump-taxon', taxon);
      },
      copySampleId(sampleId) {
        if (sampleId && typeof this.$root.copyWithToast === 'function') {
          this.$root.copyWithToast(sampleId, 'SMPid');
        }
      },
      galleryHint() {
        if (this.isHigher && this.descendantCount) {
          const n = this.descendantCount;
          return this.L(
            '主要为非 voucher 的生态照 / 活体照片（含本条目、被继承项目、延伸 CR / RD 记录，以及其下 ' + n + ' 个有效种的照片）；默认仅加载第一张，可点击“全部加载”后使用 ‹ › 或左右滑动浏览。',
            'Mainly non-voucher ecological / live photos (including this entry, inherited entries, extending CR / RD records, and all ' + n + ' valid descendant species); only the first photo is loaded initially — click “Load all”, then browse with ‹ › or swipe.'
          );
        }
        return this.L(
          '主要为非 voucher 的生态照 / 活体照片（含被继承项目与本条目延伸 CR / RD 记录的照片）；默认仅加载第一张，可点击“全部加载”后使用 ‹ › 或左右滑动浏览。',
          'Mainly non-voucher ecological / live photos (including photos from extending CR / RD records attached to inherited entries and this entry); only the first photo is loaded initially — click “Load all”, then browse with ‹ › or swipe.'
        );
      },
      aggregateDescriptionHint() {
        if (this.isHigher && this.descendantCount) {
          const n = this.descendantCount;
          return this.L(
            '叠加自本条目自身、被继承项目、延伸 CR / RD，以及其下 ' + n + ' 个有效种的全部描述。',
            'Aggregated from this entry itself, inherited entries, extending CRs / RDs, and all descriptions of the ' + n + ' valid descendant species.'
          );
        }
        return this.L(
          '叠加自本条目自身、所有被继承项目、被继承项目的延伸 CR / RD、本条目延伸 CR / RD 以及异名延伸 CR / RD。',
          'Aggregated from this entry itself, all inherited entries, their extending CRs / RDs, CRs / RDs extending this entry, and CRs / RDs extending synonym old names.'
        );
      },
      aggregateSampleHint() {
        if (this.isHigher && this.descendantCount) {
          const n = this.descendantCount;
          return this.L(
            '叠加自本条目自身、被继承项目、延伸 CR / RD，以及其下 ' + n + ' 个有效种的 SMPid。',
            'SMPid combined from this entry itself, inherited entries, extending CRs / RDs, and the ' + n + ' valid descendant species.'
          );
        }
        return this.L(
          '叠加自本条目自身、被继承项目、被继承项目延伸 CR / RD、本条目延伸 CR / RD 与异名延伸 CR / RD 的 SMPid。',
          'SMPid combined from this entry itself, inherited entries, CRs / RDs extending inherited entries, CRs / RDs extending this entry, and CRs / RDs extending synonym old names.'
        );
      },
      descriptionKindLabel(desc) {
        if (!desc) return '';
        if (desc.role === 'original') return this.L('原始描述', 'original description');
        return this.L('重新描述', 'Re-description');
      },
      sourceKindLabel(kind) {
        if (kind === 'inherited') return this.L('被继承项目', 'inherited');
        if (kind === 'inherited_cr') return this.L('被继承项目延伸 CR', 'inherited CR');
        if (kind === 'current_cr') return this.L('本条目延伸 CR', 'extending CR');
        if (kind === 'inherited_rd') return this.L('被继承项目延伸 RD', 'inherited RD');
        if (kind === 'current_rd') return this.L('本条目延伸 RD', 'extending RD');
        if (kind === 'synonym') return this.L('异名', 'synonym');
        if (kind === 'synonym_cr') return this.L('异名延伸 CR', 'synonym CR');
        if (kind === 'synonym_rd') return this.L('异名延伸 RD', 'synonym RD');
        return '';
      },
      sourceFallbackLabel(row) {
        const taxon = row && row.sourceTaxon;
        if (taxon && typeof this.$root.taxonomyDisplayName === 'function') {
          const name = this.$root.taxonomyDisplayName(taxon);
          if (name) return name;
        }
        return (row && row.sourceTaxonId) || (row && row.sourceLitId) || '—';
      },
      typeStatusLabel(status) {
        if (!status) return '';
        if (typeof this.$root.sampleTypeStatusLabel === 'function') {
          return this.$root.sampleTypeStatusLabel(status);
        }
        const map = {
          holotype: ['正模', 'Holotype'],
          paratype: ['副模', 'Paratype'],
          syntype: ['综模', 'Syntype'],
          lectotype: ['选模', 'Lectotype'],
          non_type: ['非模式标本', 'Non-type']
        };
        const pair = map[lower(status)];
        return pair ? this.L(pair[0], pair[1]) : status;
      },
      voucherSummary(sample) {
        if (!sample) return '';
        if (typeof this.$root.sampleVoucherSummary === 'function') {
          return this.$root.sampleVoucherSummary(sample);
        }
        return sample.collector || '';
      },
      sampleHasGeo(sample) {
        if (!sample) return false;
        if (typeof this.$root.sampleHasGeo === 'function') {
          return this.$root.sampleHasGeo(sample);
        }
        const hasProvince = !!sample.province && (!sample.country || sample.country === 'China');
        if (hasProvince) return true;
        const latRaw = sample.latitude;
        const lonRaw = sample.longitude;
        if (latRaw === null || latRaw === undefined || latRaw === '' || lonRaw === null || lonRaw === undefined || lonRaw === '') return false;
        const lat = Number(latRaw);
        const lon = Number(lonRaw);
        return isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
      },
      buildImageItems(rows, scope) {
        const items = [];
        (rows || []).forEach((row) => {
          const sample = row && row.sample;
          if (!sample) return;
          const entries = typeof this.$root.sampleImageEntries === 'function'
            ? this.$root.sampleImageEntries(sample)
            : normalizePhotoEntries(sample.images);
          const voucherLabel = this.voucherSummary(sample);
          const sourceText = row.sourceLitId ? this.citationLabel(row.sourceLitId) : '';
          const localityParts = [];
          if (sample.country === 'China') {
            if (sample.province) localityParts.push(sample.province);
          } else if (sample.country) {
            localityParts.push(sample.country === 'Other' ? this.L('其他国家', 'Other countries / regions') : sample.country);
          }
          if (sample.verbatim_locality) localityParts.push(sample.verbatim_locality);
          for (let i = 0; i < entries.length; i++) {
            items.push({
              key: scope + '-' + row.id + '-' + i,
              url: entries[i].url,
              crop: entries[i].crop || null,
              sampleId: row.id,
              sampleLabel: voucherLabel || sample.collector || this.L('样本', 'Specimen'),
              meta: [sample.collector, sourceText].filter(Boolean).join(' · '),
              taxonLabel: row.descendant && row.taxonName ? row.taxonName : this.taxonTitle,
              voucherLabel: voucherLabel,
              collector: sample.collector || '',
              locality: localityParts.join(' · ')
            });
          }
        });
        return items;
      },
      buildGeoSummary(rows) {
        const counts = {};
        (rows || []).forEach((row) => {
          const sample = row && row.sample;
          if (!sample || !sample.province) return;
          if (sample.country && sample.country !== 'China') return;
          const name = trim(sample.province);
          if (!name) return;
          counts[name] = (counts[name] || 0) + 1;
        });
        return Object.keys(counts)
          .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b))
          .map((name) => ({ name: name, count: counts[name] }));
      },
      sampleRowTitle(row) {
        if (!row) return '';
        return row.typeStatusAnnotated
          ? this.L('点击打开样本预览（异名模式标本在此显示为综模 Syntype）', 'Click to open specimen preview (synonym type shown here as Syntype)')
          : this.L('点击打开样本预览', 'Click to open specimen preview');
      },
      sampleChipTitle(row) {
        if (!row) return '';
        const parts = [];
        if (row.id) parts.push('SMPid: ' + row.id);
        if (row.descendant && row.taxonName) {
          parts.push(this.L('物种：', 'Species: ') + row.taxonName);
        }
        if (row.typeStatus) {
          parts.push(this.L('模式状态：', 'Type status: ') + this.typeStatusLabel(row.typeStatus));
        }
        let sourceText = '';
        if (row.sourceLitId) {
          sourceText = this.citationLabel(row.sourceLitId);
        } else {
          sourceText = this.sourceFallbackLabel(row);
        }
        if (sourceText && sourceText !== '—') {
          const kind = this.sourceKindLabel(row.sourceKind);
          parts.push(this.L('来源于：', 'From: ') + sourceText + (kind ? ' (' + kind + ')' : ''));
        }
        parts.push(this.sampleRowTitle(row));
        return parts.join(' · ');
      }
    },
    template: `
      <div v-if="active" class="taxon-accepted-content" :class="'taxon-accepted-content-' + variant">
        <div v-if="taxonPhotos.length" class="detail-block taxon-content-block taxon-photo-gallery-block">
          <h3 class="taxon-content-heading">
            {{ L('照片画廊', 'Photo gallery') }}
            <span class="taxon-content-count">{{ taxonPhotos.length }}</span>
          </h3>
          <p class="form-hint taxon-content-hint">{{ galleryHint }}</p>
          <photo-gallery :photos="taxonPhotos" :info-title="taxonTitle" :info-id="taxon ? taxon.id : ''" :lang="lang"></photo-gallery>
        </div>
        <details v-if="hasDirectContent" class="taxon-act-scope" :open="directOpen">
          <summary class="taxon-act-scope-summary">
            <span class="taxon-act-scope-title">{{ L('仅本次分类学行为', 'Only this taxonomic act') }}</span>
            <span class="taxon-act-scope-meta">
              <template v-if="directDescriptions.length">{{ directDescriptions.length }} {{ L('条描述', 'description(s)') }}</template>
              <template v-if="directDescriptions.length && directSamples.length"> · </template>
              <template v-if="directSamples.length">{{ directSamples.length }} SMPid</template>
            </span>
          </summary>
          <div class="taxon-act-scope-body">
            <div v-if="directDescriptions.length" class="taxon-description-list">
              <div class="taxon-description-item" v-for="d in directDescriptions" :key="'direct-' + d.key">
                <div class="taxon-description-meta">
                  <span v-if="d.role === 'original'" class="tag sm taxon-description-kind is-original">{{ L('原始描述', 'original description') }}</span>
                  <span v-else class="tag sm accent taxon-description-kind is-redescription">
                    <template v-if="d.litId && hasLit(d.litId)">{{ L('重新描述（', 'Re-description (') }}<button type="button" class="taxon-citation-link" :title="citationTitle(d.litId)" @click.stop="openLiterature(d.litId)">{{ citationLabel(d.litId) }}</button>{{ L('）', ')') }}</template>
                    <template v-else-if="d.litId">{{ L('重新描述（', 'Re-description (') }}<span class="taxon-citation-code">{{ d.litId }}</span>{{ L('）', ')') }}</template>
                    <template v-else>{{ L('重新描述', 'Re-description') }}</template>
                  </span>
                  <template v-if="d.role === 'original'">
                    <button v-if="d.litId && hasLit(d.litId)" type="button" class="taxon-citation-link taxon-citation-separate" :title="citationTitle(d.litId)" @click.stop="openLiterature(d.litId)">{{ citationLabel(d.litId) }}</button>
                    <span v-else-if="d.litId" class="lit-id-code">{{ d.litId }}</span>
                  </template>
                </div>
                <p class="taxon-description-text">{{ d.text }}</p>
              </div>
            </div>
            <div v-if="directSamples.length" class="taxon-sample-links">
              <div class="taxon-sample-row" v-for="row in directSamples" :key="'direct-' + row.key">
                <button type="button" class="taxon-sample-voucher" :title="sampleChipTitle(row)" @click="openSample(row.id)">
                  <span class="sample-voucher-text">{{ voucherSummary(row.sample) || row.sample.collector || L('无凭证标本', 'No voucher') }}</span>
                  <span v-if="row.typeStatus" class="tag sm accent taxon-sample-type-inline">{{ typeStatusLabel(row.typeStatus) }}</span>
                </button>
              </div>
            </div>
            <div v-if="directImageItems.length" class="taxon-modal-media-block">
              <h4>{{ L('样本图片', 'Specimen images') }}</h4>
              <sample-gallery :items="directImageItems" :show-sample-id="true" :lang="lang" @open-sample="openSample"></sample-gallery>
            </div>
            <div v-if="directGeoSummary.length" class="taxon-geo-summary">
              <span class="taxon-geo-summary-label">{{ L('省级分布', 'Province distribution') }}</span>
              <span class="taxon-geo-chip" v-for="g in directGeoSummary" :key="'direct-geo-' + g.name">{{ g.name }} ×{{ g.count }}</span>
            </div>
            <div v-if="directHasGeo" class="taxon-modal-media-block">
              <h4>{{ L('样本地理分布', 'Specimen locality map') }}</h4>
              <taxon-sample-map :samples="directRawSamples" :geo="geo" :lang="lang" @select-sample="openSample"></taxon-sample-map>
            </div>
          </div>
        </details>

        <template v-if="aggregatedDescriptions.length || aggregatedSamples.length">
          <div v-if="aggregatedDescriptions.length" class="detail-block taxon-content-block taxon-aggregate-description-block">
            <h3 class="taxon-content-heading">
              {{ L('描述', 'Description') }}
              <span v-if="aggregatedDescriptions.length" class="taxon-content-count">{{ aggregatedDescriptions.length }}</span>
            </h3>
            <p class="form-hint taxon-content-hint">{{ aggregateDescriptionHint }}</p>
            <div v-if="aggregatedDescriptions.length" class="taxon-description-list">
              <div class="taxon-description-item" v-for="d in aggregatedDescriptions" :key="d.key">
                <div class="taxon-description-meta">
                  <button v-if="d.descendant && d.taxonRecord" type="button" class="tag sm taxon-descendant-tag" :title="L('打开该种', 'Open this species')" @click.stop="openTaxon(d.taxonRecord)">{{ d.taxonName }}</button>
                  <span v-if="d.role === 'original'" class="tag sm taxon-description-kind is-original">{{ L('原始描述', 'original description') }}</span>
                  <span v-else class="tag sm accent taxon-description-kind is-redescription">
                    <template v-if="d.litId && hasLit(d.litId)">{{ L('重新描述（', 'Re-description (') }}<button type="button" class="taxon-citation-link" :title="citationTitle(d.litId)" @click.stop="openLiterature(d.litId)">{{ citationLabel(d.litId) }}</button>{{ L('）', ')') }}</template>
                    <template v-else-if="d.litId">{{ L('重新描述（', 'Re-description (') }}<span class="taxon-citation-code">{{ d.litId }}</span>{{ L('）', ')') }}</template>
                    <template v-else>{{ L('重新描述', 'Re-description') }}</template>
                  </span>
                  <template v-if="d.role === 'original'">
                    <button v-if="d.litId && hasLit(d.litId)" type="button" class="taxon-citation-link taxon-citation-separate" :title="citationTitle(d.litId)" @click.stop="openLiterature(d.litId)">{{ citationLabel(d.litId) }}</button>
                    <span v-else-if="d.litId" class="lit-id-code">{{ d.litId }}</span>
                  </template>
                  <span v-if="sourceKindLabel(d.sourceKind)" class="form-hint taxon-description-origin">{{ sourceKindLabel(d.sourceKind) }}</span>
                </div>
                <p v-if="d.text" class="taxon-description-text">{{ d.text }}</p>
                <p v-else class="taxon-description-text taxon-description-placeholder">{{ L('已登记重新描述文献，尚未录入描述文本。', 'Re-description recorded; no description text entered yet.') }}</p>
              </div>
            </div>
            <p v-else class="state-line taxon-content-empty">{{ L('暂无来自被继承项目或延伸 CR / RD 的叠加描述。', 'No aggregated description from inherited entries or extending CRs / RDs yet.') }}</p>
          </div>

          <div v-if="aggregatedSamples.length" class="detail-block taxon-content-block taxon-aggregate-sample-block taxon-specimen-media">
            <h3 class="taxon-content-heading">
              {{ L('样本 SMPid 与地理分布', 'SMPid & geographic distribution') }}
              <span v-if="aggregatedSamples.length" class="taxon-content-count">{{ aggregatedSamples.length }}</span>
            </h3>
            <p class="form-hint taxon-content-hint">{{ aggregateSampleHint }}</p>
            <div v-if="aggregatedSamples.length" class="taxon-sample-links">
              <div class="taxon-sample-row" v-for="row in aggregatedSamples" :key="row.key">
                <button type="button" class="taxon-sample-voucher" :title="sampleChipTitle(row)" @click="openSample(row.id)">
                  <span class="sample-voucher-text">{{ voucherSummary(row.sample) || row.sample.collector || L('无凭证标本', 'No voucher') }}</span>
                  <span v-if="row.typeStatus" class="tag sm accent taxon-sample-type-inline">{{ typeStatusLabel(row.typeStatus) }}</span>
                </button>
              </div>
            </div>
            <p v-else class="state-line taxon-content-empty">{{ L('暂无来自被继承项目或延伸 CR / RD 的叠加 SMPid。', 'No aggregated SMPid from inherited entries or extending CRs / RDs yet.') }}</p>
            <div v-if="aggregatedImageItems.length" class="taxon-modal-media-block">
              <h4>{{ L('样本图片', 'Specimen images') }}</h4>
              <sample-gallery :items="aggregatedImageItems" :show-sample-id="true" :lang="lang" @open-sample="openSample"></sample-gallery>
            </div>
            <div v-if="aggregatedGeoSummary.length" class="taxon-geo-summary">
              <span class="taxon-geo-summary-label">{{ L('省级分布', 'Province distribution') }}</span>
              <span class="taxon-geo-chip" v-for="g in aggregatedGeoSummary" :key="'agg-geo-' + g.name">{{ g.name }} ×{{ g.count }}</span>
            </div>
            <div v-if="aggregatedHasGeo" class="taxon-modal-media-block">
              <h4>{{ L('样本地理分布', 'Specimen locality map') }}</h4>
              <taxon-sample-map :samples="aggregatedRawSamples" :geo="geo" :lang="lang" @select-sample="openSample"></taxon-sample-map>
            </div>
            <p v-if="aggregatedSamples.length && !aggregatedImageItems.length && !aggregatedHasGeo" class="form-hint">{{ L('这些样本暂无图片链接、有效坐标或省级地理信息。', 'These specimens have no image URLs, valid coordinates, or province-level geography yet.') }}</p>
          </div>
        </template>


      </div>
    `
  };

  window.DctmTaxonContent = {
    isAcceptedTaxon: isAcceptedTaxon,
    buildTaxonContent: buildTaxonContent,
    displayTypeStatus: displayTypeStatus,
    component: TaxonAcceptedContent
  };
})();

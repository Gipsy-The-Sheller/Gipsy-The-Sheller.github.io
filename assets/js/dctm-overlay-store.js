/* DCTM shared local overlay store.
 *
 * Bridges the main /dctm curation overlay (IndexedDB dctm-curation / kv / "overlay",
 * with localStorage fallback) and the immersive maintenance workbench.
 *
 * Overlay shape:
 *   {
 *     reviews: { "dataset:id": { decision, note, updated_at } },
 *     verifications: { "dataset:id": { verified, stale, basis, updated_at } },
 *     edits: { "dataset:id": { fields: { field: { op, old_value, new_value, updated_at } } } },
 *     creations: { "dataset:id": { dataset, id, record, created_at } },
 *     deletions: { "dataset:id": { dataset, id, deleted_at } }
 *   }
 */
(function () {
  'use strict';

  const IDB_NAME = 'dctm-curation';
  const IDB_STORE = 'kv';
  const LS_OVERLAY_FALLBACK = 'dctm-curation-overlay-fallback-v1';
  const LS_REV = 'dctm-curation-overlay-rev';
  const LS_LEGACY_IMMERSIVE = 'dctm-immersive-maintenance-v1';
  const META_KEYS = ['contributors', 'provenance', 'verification', 'verifications'];
  const OVERLAY_DATASETS = ['literature', 'taxonomy', 'sample', 'molecular'];
  const TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS = [
    'name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id',
    'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url'
  ];
  const TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS = [
    'name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id',
    'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url',
    'valid_tax_id', 'verbatim_old_name'
  ];

  function nowIso() { return new Date().toISOString(); }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function splitKey(key) {
    const s = String(key || '');
    const idx = s.indexOf(':');
    if (idx === -1) return { dataset: '', id: s };
    return { dataset: s.slice(0, idx), id: s.slice(idx + 1) };
  }

  function curationKey(dataset, id) { return String(dataset) + ':' + String(id); }

  function normalizeValue(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function valuesEqual(a, b) {
    return normalizeValue(a) === normalizeValue(b);
  }

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }

  function pickMap(value) {
    return isPlainObject(value) ? clone(value) : {};
  }

  function normalizeOverlay(overlay) {
    const out = isPlainObject(overlay) ? overlay : {};
    out.reviews = pickMap(out.reviews);
    out.verifications = pickMap(out.verifications);
    const rawEdits = pickMap(out.edits);
    const edits = {};
    Object.keys(rawEdits).forEach((key) => {
      const entry = rawEdits[key];
      if (!isPlainObject(entry)) return;
      const fields = isPlainObject(entry.fields) ? entry.fields : {};
      if (Object.keys(fields).length) edits[key] = { fields: fields };
    });
    out.edits = edits;
    out.creations = pickMap(out.creations);
    out.deletions = pickMap(out.deletions);
    return out;
  }

  function emptyOverlay() {
    return { reviews: {}, verifications: {}, edits: {}, creations: {}, deletions: {} };
  }

  function overlayIsEmpty(overlay) {
    const o = overlay || {};
    return !Object.keys(o.reviews || {}).length &&
      !Object.keys(o.verifications || {}).length &&
      !Object.keys(o.edits || {}).length &&
      !Object.keys(o.creations || {}).length &&
      !Object.keys(o.deletions || {}).length;
  }

  /* ---------- IndexedDB / localStorage persistence ---------- */

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb open error'));
    });
  }

  function idbGet(key) {
    return openIdb().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }

  function idbSet(key, value) {
    return openIdb().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    }));
  }

  function readFallbackOverlay() {
    try {
      const raw = localStorage.getItem(LS_OVERLAY_FALLBACK);
      if (!raw) return null;
      return normalizeOverlay(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  function broadcastRevision() {
    try {
      localStorage.setItem(LS_REV, String(Date.now()) + ':' + Math.random().toString(36).slice(2));
    } catch (e) { /* ignore */ }
  }

  async function loadOverlay() {
    let overlay = null;
    try {
      overlay = await idbGet('overlay');
    } catch (e) {
      overlay = null;
    }
    if (!overlay) overlay = readFallbackOverlay();
    return normalizeOverlay(overlay);
  }

  async function saveOverlay(overlay) {
    const snapshot = normalizeOverlay(clone(overlay) || emptyOverlay());
    const empty = overlayIsEmpty(snapshot);
    let storedIdb = false;
    try {
      await idbSet('overlay', snapshot);
      storedIdb = true;
    } catch (e) {
      storedIdb = false;
    }
    if (!storedIdb) {
      try { localStorage.setItem(LS_OVERLAY_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
    } else if (empty) {
      try { localStorage.removeItem(LS_OVERLAY_FALLBACK); } catch (e) { /* ignore */ }
    } else {
      // Keep a localStorage mirror for fallback/cross-page compatibility.
      try { localStorage.setItem(LS_OVERLAY_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
    }
    broadcastRevision();
    return snapshot;
  }

  let localUpdateQueue = Promise.resolve();

  function updateOverlay(mutator) {
    const run = async () => {
      const overlay = await loadOverlay();
      const result = await mutator(overlay);
      const next = result && isPlainObject(result) ? result : overlay;
      return saveOverlay(next);
    };
    const locked = () => {
      if (navigator.locks && typeof navigator.locks.request === 'function') {
        return navigator.locks.request('dctm-curation-overlay-v1', run);
      }
      return run();
    };
    const p = localUpdateQueue.then(locked, locked);
    localUpdateQueue = p.catch(() => {});
    return p;
  }

  function onExternalChange(callback) {
    if (typeof callback !== 'function') return function () {};
    let timer = null;
    const handler = (ev) => {
      if (!ev) return;
      if (ev.key !== LS_REV && ev.key !== LS_OVERLAY_FALLBACK) return;
      if (ev.key === LS_OVERLAY_FALLBACK && ev.newValue === null) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        loadOverlay().then((overlay) => callback(overlay)).catch(() => {});
      }, 120);
    };
    window.addEventListener('storage', handler);
    return function () {
      if (timer) clearTimeout(timer);
      window.removeEventListener('storage', handler);
    };
  }

  /* ---------- record / taxonomy helpers ---------- */

  function isGenusLevel(level) {
    return String(level === null || level === undefined ? '' : level).trim().toLowerCase() === 'genus';
  }

  function isTaxonomyValidTaxIdDisabledType(recType) {
    return String(recType === null || recType === undefined ? '' : recType).trim() !== 'new synonym';
  }

  function taxonomyFieldDisabledForType(recType, fieldKey) {
    const t = String(recType || '');
    if (fieldKey === 'status') return true;
    if (fieldKey === 'source_uses') return true;
    if (fieldKey === 'valid_tax_id' && isTaxonomyValidTaxIdDisabledType(t)) return true;
    if (t === 'common record' && fieldKey === 'name') return true;
    if (t === 're-description' && (fieldKey === 'name' || fieldKey === 'level')) return true;
    if (t === 'new synonym' && TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.indexOf(fieldKey) !== -1) return true;
    if (t === 'type species designation' && TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS.indexOf(fieldKey) !== -1) return true;
    return false;
  }

  function sanitizeTaxonomyRecord(record) {
    const out = record || {};
    const type = String(out.type || '').trim();
    const level = String(out.level || '').trim();
    delete out.source_uses;
    if (type === 'common record') {
      delete out.name;
    } else if (type === 're-description') {
      delete out.name;
      delete out.level;
    } else if (type === 'new synonym') {
      TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.forEach((key) => { delete out[key]; });
    } else if (type === 'type species designation') {
      TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS.forEach((key) => { delete out[key]; });
      out.level = 'Genus';
      delete out.type_species_mode;
    }
    if (!(type === 'new taxon' && isGenusLevel(level)) && type !== 'type species designation') {
      delete out.type_species_mode;
      delete out.type_species_id;
    }
    return out;
  }

  function cleanRecord(dataset, record) {
    const rec = clone(record) || {};
    Object.keys(rec).forEach((key) => {
      if (key.charAt(0) === '_' || META_KEYS.indexOf(key) !== -1) delete rec[key];
    });
    if (dataset === 'taxonomy') sanitizeTaxonomyRecord(rec);
    return rec;
  }

  function diffRecordFields(dataset, base, entry, now) {
    const fields = {};
    if (!base || !entry) return fields;
    const keys = new Set(Object.keys(base).concat(Object.keys(entry)));
    keys.forEach((key) => {
      if (key.charAt(0) === '_' || META_KEYS.indexOf(key) !== -1) return;
      if (key === 'custom_fields') return; // preserved from existing overlay ops
      if (dataset === 'taxonomy' && taxonomyFieldDisabledForType(entry.type, key)) return;
      const oldVal = base[key] === undefined ? null : base[key];
      const newVal = entry[key] === undefined ? null : entry[key];
      if (valuesEqual(oldVal, newVal)) return;
      fields[key] = {
        op: 'set',
        old_value: oldVal,
        new_value: entry[key] === undefined ? '' : entry[key],
        updated_at: now
      };
    });
    return fields;
  }

  function isRecordDeleted(overlay, dataset, id) {
    return !!(overlay && overlay.deletions && overlay.deletions[curationKey(dataset, id)]);
  }

  function applyFieldOp(record, fieldPath, op) {
    const parts = String(fieldPath || '').split('.');
    if (!parts.length) return;
    const isRemove = String((op && op.op) || 'set') === 'remove_field';
    const value = op && op.new_value !== undefined ? op.new_value : (op ? op.value : undefined);
    if (parts.length === 1) {
      if (isRemove) delete record[parts[0]];
      else record[parts[0]] = value;
      return;
    }
    if (parts.length === 2) {
      const parentKey = parts[0];
      const childKey = parts[1];
      let parent = record[parentKey];
      if (!parent || typeof parent !== 'object' || Array.isArray(parent)) {
        if (isRemove) return;
        parent = {};
        record[parentKey] = parent;
      }
      if (isRemove) {
        delete parent[childKey];
        if (parentKey === 'custom_fields' && !Object.keys(parent).length) delete record[parentKey];
      } else {
        parent[childKey] = value;
      }
    }
  }

  function applyEditsToRecord(dataset, record, overlay, id) {
    if (!record) return record;
    const key = curationKey(dataset, id !== undefined ? id : record.id);
    const editEntry = overlay && overlay.edits && overlay.edits[key];
    const fields = (editEntry && editEntry.fields) || {};
    Object.keys(fields).forEach((fieldPath) => {
      applyFieldOp(record, fieldPath, fields[fieldPath] || {});
    });
    return record;
  }

  function creationRecord(overlay, dataset, id) {
    const c = overlay && overlay.creations && overlay.creations[curationKey(dataset, id)];
    return c && isPlainObject(c.record) ? clone(c.record) : null;
  }

  function deletedIds(overlay, dataset) {
    const ids = [];
    Object.keys((overlay && overlay.deletions) || {}).forEach((key) => {
      const sp = splitKey(key);
      if (sp.dataset === dataset) ids.push(sp.id);
    });
    return ids;
  }

  function preserveMatchingMetadata(op, prev, now) {
    if (!prev) return op;
    if (String(prev.op || 'set') === String(op.op || 'set') &&
        valuesEqual(prev.old_value, op.old_value) &&
        valuesEqual(prev.new_value, op.new_value)) {
      if (prev.updated_at) op.updated_at = prev.updated_at;
      return op;
    }
    if (!op.updated_at) op.updated_at = now;
    return op;
  }

  /* ---------- legacy immersive workspace -> overlay conversion ---------- */

  function legacyStoreHasChanges(store) {
    return !!(store && isPlainObject(store.workspaces) && Object.keys(store.workspaces).length > 0);
  }

  function legacyStoreHasDataset(store, dataset) {
    if (!legacyStoreHasChanges(store) || OVERLAY_DATASETS.indexOf(dataset) === -1) return false;
    if (dataset === 'literature') {
      return Object.keys(store.workspaces).some((litId) => {
        const ws = store.workspaces[litId];
        return !!(ws && ws.literature);
      });
    }
    return Object.keys(store.workspaces).some((litId) => {
      const ws = store.workspaces[litId];
      if (!ws) return false;
      const list = Array.isArray(ws[dataset]) ? ws[dataset] : [];
      const deleted = ws.deleted && Array.isArray(ws.deleted[dataset]) ? ws.deleted[dataset] : [];
      return list.length > 0 || deleted.length > 0;
    });
  }

  function collectLegacyChanges(store, canonicalMaps, now) {
    const edits = {};
    const creations = {};
    const deletions = {};
    const skippedDatasets = [];
    const maps = canonicalMaps || {};

    const addEdit = (dataset, id, fields) => {
      if (!Object.keys(fields).length) return;
      const key = curationKey(dataset, id);
      if (deletions[key]) return;
      edits[key] = { fields: fields };
    };
    const addCreation = (dataset, id, record) => {
      const key = curationKey(dataset, id);
      if (deletions[key]) return;
      creations[key] = { dataset: dataset, id: id, record: cleanRecord(dataset, record), created_at: now };
    };
    const addDeletion = (dataset, id) => {
      const key = curationKey(dataset, id);
      delete edits[key];
      delete creations[key];
      deletions[key] = { dataset: dataset, id: id, deleted_at: now };
    };

    const workspaces = store && isPlainObject(store.workspaces) ? store.workspaces : {};
    Object.keys(workspaces).forEach((litId) => {
      const ws = workspaces[litId];
      if (!ws || typeof ws !== 'object') return;

      // Literature
      if (isPlainObject(ws.literature) && ws.literature.id) {
        const id = String(ws.literature.id);
        const litMap = maps.literature;
        if (litMap !== null && litMap !== undefined) {
          const base = litMap[id];
          if (!base) addCreation('literature', id, ws.literature);
          else addEdit('literature', id, diffRecordFields('literature', base, ws.literature, now));
        }
      }

      // Taxonomy / sample / molecular
      ['taxonomy', 'sample', 'molecular'].forEach((dataset) => {
        const baseMap = maps[dataset];
        if (baseMap === null || baseMap === undefined) {
          const hasAny = (Array.isArray(ws[dataset]) && ws[dataset].length) ||
            !!(ws.deleted && Array.isArray(ws.deleted[dataset]) && ws.deleted[dataset].length);
          if (hasAny) skippedDatasets.push(dataset);
          return;
        }
        const deletedList = ws.deleted && Array.isArray(ws.deleted[dataset]) ? ws.deleted[dataset] : [];
        const deletedSet = new Set(deletedList.map((id) => String(id)));
        deletedList.forEach((id) => {
          const sid = String(id);
          if (!sid) return;
          if (baseMap[sid]) addDeletion(dataset, sid);
          else {
            const key = curationKey(dataset, sid);
            delete edits[key];
            delete creations[key];
          }
        });
        const entries = Array.isArray(ws[dataset]) ? ws[dataset] : [];
        entries.forEach((entry) => {
          if (!entry || !entry.id) return;
          const id = String(entry.id);
          if (deletedSet.has(id)) return;
          const base = baseMap[id];
          if (!base) addCreation(dataset, id, entry);
          else addEdit(dataset, id, diffRecordFields(dataset, base, entry, now));
        });
      });
    });

    const count = (map) => Object.keys(map).length;
    return {
      edits: edits,
      creations: creations,
      deletions: deletions,
      skippedDatasets: skippedDatasets,
      counts: { edits: count(edits), creations: count(creations), deletions: count(deletions) }
    };
  }

  function mergeConvertedIntoOverlay(overlay, converted, now) {
    const out = normalizeOverlay(overlay);
    // Deletions supersede pending edits/creations for the same record.
    Object.keys(converted.deletions || {}).forEach((key) => {
      const d = converted.deletions[key];
      out.deletions[key] = out.deletions[key] || d;
      delete out.edits[key];
      delete out.creations[key];
      delete out.reviews[key];
      delete out.verifications[key];
    });
    Object.keys(converted.creations || {}).forEach((key) => {
      if (out.deletions[key]) return;
      out.creations[key] = converted.creations[key];
    });
    Object.keys(converted.edits || {}).forEach((key) => {
      if (out.deletions[key] || out.creations[key]) return;
      const incoming = converted.edits[key].fields || {};
      const existing = (out.edits[key] && out.edits[key].fields) || {};
      Object.keys(incoming).forEach((field) => {
        const prev = existing[field];
        const op = clone(incoming[field]);
        if (prev && valuesEqual(prev.new_value, op.new_value) && valuesEqual(prev.old_value, op.old_value)) {
          if (prev.updated_at) op.updated_at = prev.updated_at;
        }
        existing[field] = op;
      });
      if (Object.keys(existing).length) out.edits[key] = { fields: existing };
    });
    return out;
  }

  async function clearLegacyWorkspaces(legacyStore) {
    try {
      let parsed = null;
      try {
        const raw = localStorage.getItem(LS_LEGACY_IMMERSIVE);
        if (raw) parsed = JSON.parse(raw);
      } catch (e) { parsed = null; }
      const base = isPlainObject(parsed) ? parsed : (isPlainObject(legacyStore) ? legacyStore : {});
      const next = {
        schema: 2,
        lastLitId: typeof base.lastLitId === 'string' ? base.lastLitId : '',
        workspaces: {},
        migratedAt: nowIso()
      };
      localStorage.setItem(LS_LEGACY_IMMERSIVE, JSON.stringify(next));
    } catch (e) { /* ignore quota/storage errors */ }
  }

  async function migrateLegacyImmersive(legacyStore, canonicalMaps, options) {
    const opts = options || {};
    const store = legacyStore || readLegacyImmersiveStore();
    if (!legacyStoreHasChanges(store)) {
      const overlay = opts.baseOverlay ? normalizeOverlay(clone(opts.baseOverlay)) : await loadOverlay();
      return { overlay: overlay, migrated: false, counts: { edits: 0, creations: 0, deletions: 0 }, skippedDatasets: [] };
    }
    const now = opts.now || nowIso();
    const converted = collectLegacyChanges(store, canonicalMaps || {}, now);
    const overlay = await updateOverlay((current) => mergeConvertedIntoOverlay(current, converted, now));
    const cleared = opts.clearLegacy !== false && !converted.skippedDatasets.length;
    if (cleared) await clearLegacyWorkspaces(store);
    return {
      overlay: overlay,
      migrated: true,
      cleared: cleared,
      counts: converted.counts,
      skippedDatasets: converted.skippedDatasets
    };
  }

  function readLegacyImmersiveStore() {
    try {
      const raw = localStorage.getItem(LS_LEGACY_IMMERSIVE);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed) || !isPlainObject(parsed.workspaces)) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  /* ---------- immersive workspace -> overlay updates ---------- */

  function recordOverlayState(overlay, dataset, entry, baseMap, now, options) {
    if (!entry || !entry.id) return;
    const id = String(entry.id);
    const key = curationKey(dataset, id);
    const base = baseMap ? baseMap[id] : null;
    const opts = options || {};
    if (!base) {
      if (opts.skipNewCreations) return;
      const clean = cleanRecord(dataset, entry);
      clean.id = id;
      const prev = overlay.creations[key];
      overlay.creations[key] = {
        dataset: dataset,
        id: id,
        record: clean,
        created_at: prev && prev.created_at ? prev.created_at : now
      };
      delete overlay.edits[key];
      delete overlay.deletions[key];
      return;
    }
    const existing = (overlay.edits[key] && overlay.edits[key].fields) || {};
    const fields = diffRecordFields(dataset, base, entry, now);
    Object.keys(existing).forEach((fieldPath) => {
      if (fieldPath.indexOf('custom_fields.') === 0) fields[fieldPath] = existing[fieldPath];
    });
    if (Object.keys(fields).length) overlay.edits[key] = { fields: fields };
    else delete overlay.edits[key];
    if (overlay.creations[key]) delete overlay.creations[key];
    if (overlay.deletions[key]) delete overlay.deletions[key];
  }

  function applyWorkspaceToOverlay(overlayArg, workspace, canonicalMaps, now) {
    const overlay = normalizeOverlay(overlayArg);
    if (!workspace) return overlay;
    const maps = canonicalMaps || {};
    const stamp = now || nowIso();

    // Literature record
    if (isPlainObject(workspace.literature) && workspace.literature.id) {
      recordOverlayState(overlay, 'literature', workspace.literature, maps.literature || {}, stamp);
    }

    ['taxonomy', 'sample', 'molecular'].forEach((dataset) => {
      const baseMap = maps[dataset] || {};
      const deleted = workspace.deleted && Array.isArray(workspace.deleted[dataset]) ? workspace.deleted[dataset] : [];
      const deletedSet = new Set(deleted.map((id) => String(id)));
      deleted.forEach((id) => {
        const sid = String(id);
        if (!sid) return;
        const key = curationKey(dataset, sid);
        if (baseMap[sid]) {
          if (!overlay.deletions[key]) {
            overlay.deletions[key] = { dataset: dataset, id: sid, deleted_at: stamp };
          }
          delete overlay.edits[key];
          delete overlay.creations[key];
          delete overlay.reviews[key];
          delete overlay.verifications[key];
        } else {
          // Deleting a locally created draft: remove it from local creations.
          delete overlay.creations[key];
          delete overlay.edits[key];
        }
      });
      const entries = Array.isArray(workspace[dataset]) ? workspace[dataset] : [];
      entries.forEach((entry) => {
        if (!entry || !entry.id) return;
        if (deletedSet.has(String(entry.id))) return;
        recordOverlayState(overlay, dataset, entry, baseMap, stamp);
      });
    });
    return overlay;
  }

  /* ---------- overlay -> export payload ---------- */

  function overlayToPayload(overlayArg, counts, options) {
    const overlay = normalizeOverlay(clone(overlayArg) || {});
    const opts = options || {};
    const reviews = [];
    Object.keys(overlay.reviews).sort().forEach((key) => {
      const sp = splitKey(key);
      const r = overlay.reviews[key] || {};
      reviews.push({ dataset: sp.dataset, id: sp.id, decision: r.decision || '', note: r.note || '', at: r.updated_at || '' });
    });
    const verifications = [];
    Object.keys(overlay.verifications).sort().forEach((key) => {
      const sp = splitKey(key);
      const v = overlay.verifications[key] || {};
      verifications.push({
        dataset: sp.dataset, id: sp.id, verified: v.verified === true, stale: !!v.stale,
        basis: v.basis || '', at: v.updated_at || v.at || ''
      });
    });
    const edits = [];
    Object.keys(overlay.edits).sort().forEach((key) => {
      const sp = splitKey(key);
      const fields = (overlay.edits[key] && overlay.edits[key].fields) || {};
      Object.keys(fields).sort().forEach((fieldPath) => {
        const op = fields[fieldPath] || {};
        const item = {
          op: op.op || 'set', dataset: sp.dataset, id: sp.id, field: fieldPath, at: op.updated_at || ''
        };
        if (item.op === 'add_field') {
          item.value = op.value !== undefined ? op.value : op.new_value;
          item.new_value = op.new_value !== undefined ? op.new_value : op.value;
          item.field_type = op.field_type || 'text';
          item.field_label = op.field_label || '';
        } else if (item.op === 'remove_field') {
          item.old_value = op.old_value === undefined ? null : op.old_value;
        } else {
          item.old_value = op.old_value === undefined ? null : op.old_value;
          item.new_value = op.new_value;
          if (op.field_type) item.field_type = op.field_type;
          if (op.field_label) item.field_label = op.field_label;
        }
        edits.push(item);
      });
    });
    const creations = [];
    Object.keys(overlay.creations).sort().forEach((key) => {
      const sp = splitKey(key);
      const c = overlay.creations[key] || {};
      if (!c.record) return;
      creations.push({
        dataset: c.dataset || sp.dataset,
        id: c.id || sp.id,
        record: clone(c.record),
        at: c.created_at || c.at || ''
      });
    });
    const deletions = [];
    Object.keys(overlay.deletions).sort().forEach((key) => {
      const sp = splitKey(key);
      const d = overlay.deletions[key] || {};
      deletions.push({
        dataset: d.dataset || sp.dataset,
        id: d.id || sp.id,
        at: d.deleted_at || d.at || ''
      });
    });
    return {
      kind: 'dctm-overlay',
      schema_version: 1,
      created_at: nowIso(),
      tool: opts.tool || 'dctm-shared-overlay',
      base: { dataset: 'dctm-main', counts: counts || {} },
      reviewer: opts.reviewer || { name: '', contact: '' },
      reviews: reviews,
      verifications: verifications,
      edits: edits,
      creations: creations,
      deletions: deletions
    };
  }

  window.DctmOverlayStore = {
    IDB_NAME: IDB_NAME,
    IDB_STORE: IDB_STORE,
    LS_OVERLAY_FALLBACK: LS_OVERLAY_FALLBACK,
    LS_REV: LS_REV,
    LS_LEGACY_IMMERSIVE: LS_LEGACY_IMMERSIVE,
    normalizeOverlay: normalizeOverlay,
    emptyOverlay: emptyOverlay,
    overlayIsEmpty: overlayIsEmpty,
    loadOverlay: loadOverlay,
    saveOverlay: saveOverlay,
    updateOverlay: updateOverlay,
    onExternalChange: onExternalChange,
    splitKey: splitKey,
    curationKey: curationKey,
    cleanRecord: cleanRecord,
    sanitizeTaxonomyRecord: sanitizeTaxonomyRecord,
    taxonomyFieldDisabledForType: taxonomyFieldDisabledForType,
    applyFieldOp: applyFieldOp,
    applyEditsToRecord: applyEditsToRecord,
    creationRecord: creationRecord,
    isRecordDeleted: isRecordDeleted,
    deletedIds: deletedIds,
    readLegacyImmersiveStore: readLegacyImmersiveStore,
    legacyStoreHasChanges: legacyStoreHasChanges,
    legacyStoreHasDataset: legacyStoreHasDataset,
    collectLegacyChanges: collectLegacyChanges,
    migrateLegacyImmersive: migrateLegacyImmersive,
    applyWorkspaceToOverlay: applyWorkspaceToOverlay,
    overlayToPayload: overlayToPayload,
    valuesEqual: valuesEqual
  };
})();

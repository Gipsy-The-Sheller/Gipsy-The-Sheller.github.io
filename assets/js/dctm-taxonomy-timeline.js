/* DCTM taxonomy timeline auto-solver.
 *
 * Derives taxonomic-change timelines directly from the current taxonomy
 * treatment model (new taxon / new combination / new status / new nomen /
 * new synonym linked through inherited_tax_id / valid_tax_id + lit_id years).
 * It deliberately does not rely on legacy MolluscaBase name_changes or
 * literature_network timeline entries.
 */
(function () {
  'use strict';

  const CHANGE_TYPES = ['new taxon', 'new combination', 'new status', 'new nomen', 'new synonym'];
  const LINEAGE_TYPES = ['new taxon', 'new combination', 'new status', 'new nomen'];
  const EXTENSION_TYPES = ['common record', 're-description'];
  const TYPE_ORDER = {
    'new taxon': 0,
    'new combination': 1,
    'new status': 2,
    'new nomen': 3,
    'new synonym': 4,
    're-description': 5
  };

  function trim(value) {
    return String(value === null || value === undefined ? '' : value).trim();
  }

  function parseYear(value) {
    const raw = trim(value);
    if (!raw) return null;
    const m = raw.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
    if (m) return Number(m[1]);
    const n = Number(raw);
    return Number.isFinite(n) && n > 1000 && n < 3000 ? n : null;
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

  function createSolver(taxonomy, litById, options) {
    const opts = options || {};
    const taxMap = toTaxonMap(taxonomy);
    const litMap = toLitMap(litById);
    const nameCache = new Map();

    function displayNameInternal(rec, seen) {
      if (!rec) return '';
      const id = trim(rec.id);
      if (id && seen && seen.has(id)) return trim(rec.name || rec.verbatim_old_name || id);
      if (id && nameCache.has(id)) return nameCache.get(id);
      const nextSeen = new Set(seen || []);
      if (id) nextSeen.add(id);
      const own = trim(rec.name);
      let out = '';
      if (rec.type === 'new synonym') {
        const oldRec = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
        let oldName = oldRec && oldRec.id !== rec.id ? displayNameInternal(oldRec, nextSeen) : '';
        if (!oldName) oldName = trim(rec.verbatim_old_name) || trim(rec.inherited_tax_id) || '[old TAXid pending]';
        const newRec = rec.valid_tax_id ? taxMap.get(trim(rec.valid_tax_id)) : null;
        let newName = newRec && newRec.id !== rec.id ? displayNameInternal(newRec, nextSeen) : '';
        if (!newName) newName = trim(rec.valid_tax_id) || '[valid name pending]';
        out = oldName + ' = ' + newName + ' (syn)';
      } else if (rec.type === 'common record' || rec.type === 're-description') {
        const target = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
        const targetName = target && target.id !== rec.id ? displayNameInternal(target, nextSeen) : '';
        out = targetName || own || id;
      } else if (own) {
        out = own;
      } else {
        const target = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
        out = (target && target.id !== rec.id ? displayNameInternal(target, nextSeen) : '') || own;
      }
      if (id && out) nameCache.set(id, out);
      return out;
    }

    const displayName = typeof opts.displayName === 'function'
      ? (rec) => opts.displayName(rec) || displayNameInternal(rec, new Set())
      : (rec) => displayNameInternal(rec, new Set());

    function yearForRecord(rec) {
      const litId = trim(rec && rec.lit_id);
      if (litId) {
        const lit = litMap.get(litId);
        if (lit) {
          const y = parseYear(lit.year_int) || parseYear(lit.year);
          if (y) return y;
        }
      }
      const recYear = parseYear(rec && rec.year);
      if (recYear) return recYear;
      return null;
    }

    function chainForRecord(rec) {
      const type = trim(rec && rec.type);
      const ownName = displayName(rec);
      if (type === 'new synonym') {
        const oldRec = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
        let oldName = oldRec && oldRec.id !== rec.id ? displayName(oldRec) : '';
        if (!oldName) oldName = trim(rec.verbatim_old_name) || trim(rec.inherited_tax_id) || '[old TAXid pending]';
        const newRec = rec.valid_tax_id ? taxMap.get(trim(rec.valid_tax_id)) : null;
        let newName = newRec && newRec.id !== rec.id ? displayName(newRec) : '';
        if (!newName) newName = trim(rec.valid_tax_id) || '[valid name pending]';
        if (oldName && newName && oldName !== newName) return [oldName, newName];
        return [newName || oldName || ownName].filter(Boolean);
      }
      if (type === 'new combination' || type === 'new status' || type === 'new nomen') {
        const oldRec = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
        const oldName = oldRec && oldRec.id !== rec.id ? displayName(oldRec) : '';
        if (oldName && ownName && oldName !== ownName) return [oldName, ownName];
        return [ownName || oldName].filter(Boolean);
      }
      if (type === 'new taxon') return [ownName].filter(Boolean);
      // common record / re-description extend an existing name; show the base
      // taxon chain without appending the citation suffix.
      if (EXTENSION_TYPES.indexOf(type) !== -1) {
        const target = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
        const targetName = target && target.id !== rec.id ? displayName(target) : '';
        return [targetName || ownName].filter(Boolean);
      }
      // legacy / action records
      const target = rec.inherited_tax_id ? taxMap.get(trim(rec.inherited_tax_id)) : null;
      const targetName = target && target.id !== rec.id ? displayName(target) : '';
      if (targetName && ownName && targetName !== ownName) return [targetName, ownName];
      return [ownName || targetName].filter(Boolean);
    }

    function makeEvent(rec, fallbackType) {
      const type = trim(rec && rec.type) || trim(fallbackType) || 'taxonomic change';
      const chain = chainForRecord(rec);
      return {
        year: yearForRecord(rec),
        use: type,
        lit_id: trim(rec && rec.lit_id),
        chains: chain.length ? [chain] : [],
        taxonName: displayName(rec),
        isRedescription: type === 're-description',
        isChange: CHANGE_TYPES.indexOf(type) !== -1 || /original description|taxonomic change/i.test(type)
      };
    }

    function compareEvents(a, b) {
      const ya = a.year === null || a.year === undefined ? 9999 : a.year;
      const yb = b.year === null || b.year === undefined ? 9999 : b.year;
      if (ya !== yb) return ya - yb;
      const oa = Object.prototype.hasOwnProperty.call(TYPE_ORDER, a.use) ? TYPE_ORDER[a.use] : 90;
      const ob = Object.prototype.hasOwnProperty.call(TYPE_ORDER, b.use) ? TYPE_ORDER[b.use] : 90;
      if (oa !== ob) return oa - ob;
      const ca = (a.chains && a.chains[0] ? a.chains[0].join(' → ') : a.taxonName) || '';
      const cb = (b.chains && b.chains[0] ? b.chains[0].join(' → ') : b.taxonName) || '';
      return ca.localeCompare(cb);
    }

    function lineageForTaxon(taxonOrId) {
      const targetRec = typeof taxonOrId === 'string' || typeof taxonOrId === 'number'
        ? taxMap.get(String(taxonOrId))
        : (taxonOrId && taxonOrId.id ? taxMap.get(String(taxonOrId.id)) || taxonOrId : taxonOrId);
      if (!targetRec) return { targetRec: null, component: new Set() };

      const adjacency = new Map();
      const addEdge = (a, b) => {
        if (!a || !b) return;
        if (!adjacency.has(a)) adjacency.set(a, new Set());
        if (!adjacency.has(b)) adjacency.set(b, new Set());
        adjacency.get(a).add(b);
        adjacency.get(b).add(a);
      };
      taxMap.forEach((rec) => {
        const type = trim(rec.type);
        if (LINEAGE_TYPES.indexOf(type) === -1) return;
        const oldId = trim(rec.inherited_tax_id);
        if (oldId && taxMap.has(oldId)) addEdge(String(rec.id), oldId);
      });

      const seeds = [];
      const addSeed = (id) => {
        const sid = trim(id);
        if (sid && taxMap.has(sid) && seeds.indexOf(sid) === -1) seeds.push(sid);
      };
      if (EXTENSION_TYPES.indexOf(trim(targetRec.type)) !== -1) {
        if (targetRec.inherited_tax_id) addSeed(targetRec.inherited_tax_id);
        else addSeed(targetRec.id);
      } else if (trim(targetRec.type) === 'new synonym') {
        addSeed(targetRec.id);
        addSeed(targetRec.inherited_tax_id);
        addSeed(targetRec.valid_tax_id);
      } else {
        addSeed(targetRec.id);
      }

      const component = new Set();
      const queue = seeds.slice();
      while (queue.length) {
        const id = queue.shift();
        if (component.has(id)) continue;
        component.add(id);
        const neighbors = adjacency.get(id);
        if (!neighbors) continue;
        neighbors.forEach((nid) => { if (!component.has(nid)) queue.push(nid); });
      }
      return { targetRec, component };
    }

    function timelineForTaxon(taxonOrId) {
      const { targetRec, component } = lineageForTaxon(taxonOrId);
      if (!targetRec && !component.size) return [];
      const events = [];
      const seenIds = new Set();
      const addEventForRecord = (rec) => {
        if (!rec || !rec.id) return;
        const id = String(rec.id);
        if (seenIds.has(id)) return;
        seenIds.add(id);
        events.push(makeEvent(rec));
      };
      component.forEach((id) => {
        const rec = taxMap.get(id);
        if (!rec) return;
        if (CHANGE_TYPES.indexOf(trim(rec.type)) !== -1) addEventForRecord(rec);
      });
      // Include synonym acts that point to any member of this lineage, even
      // though they live under a separate synonym-record TAXid.
      const relatedIds = new Set(component);
      taxMap.forEach((rec) => {
        if (trim(rec.type) !== 'new synonym') return;
        if (seenIds.has(String(rec.id))) return;
        const oldId = trim(rec.inherited_tax_id);
        const newId = trim(rec.valid_tax_id);
        if ((oldId && component.has(oldId)) || (newId && component.has(newId))) {
          if (oldId) relatedIds.add(oldId);
          if (newId) relatedIds.add(newId);
          addEventForRecord(rec);
        }
      });
      // Re-description events are important literature milestones (often
      // accompanying lectotype designations); mark them on the timeline.
      taxMap.forEach((rec) => {
        if (trim(rec.type) !== 're-description') return;
        if (seenIds.has(String(rec.id))) return;
        const targetId = trim(rec.inherited_tax_id);
        if (targetId && relatedIds.has(targetId)) addEventForRecord(rec);
      });
      if (!events.length && targetRec) {
        events.push(makeEvent(targetRec, targetRec.type || 'taxonomic change'));
      }
      return events.sort(compareEvents);
    }

    function allChanges() {
      const rows = [];
      taxMap.forEach((rec) => {
        const type = trim(rec.type);
        if (CHANGE_TYPES.indexOf(type) === -1) return;
        const chain = chainForRecord(rec);
        rows.push({
          dataset: 'taxonomy',
          taxon_id: String(rec.id),
          record_type: type,
          use: type,
          year: yearForRecord(rec),
          lit_id: trim(rec.lit_id),
          lit_ids: Array.isArray(rec.lit_ids) ? rec.lit_ids.slice() : [],
          chain_names: chain,
          orig_name: chain[0] || '',
          accepted_name: chain.length ? chain[chain.length - 1] : displayName(rec)
        });
      });
      rows.sort((a, b) => {
        const ya = a.year === null || a.year === undefined ? 9999 : a.year;
        const yb = b.year === null || b.year === undefined ? 9999 : b.year;
        if (ya !== yb) return ya - yb;
        const oa = Object.prototype.hasOwnProperty.call(TYPE_ORDER, a.use) ? TYPE_ORDER[a.use] : 90;
        const ob = Object.prototype.hasOwnProperty.call(TYPE_ORDER, b.use) ? TYPE_ORDER[b.use] : 90;
        if (oa !== ob) return oa - ob;
        return String(a.accepted_name || '').localeCompare(String(b.accepted_name || ''));
      });
      return rows;
    }

    function changesForLiterature(litId) {
      const target = trim(litId);
      if (!target) return [];
      return allChanges().filter((row) => row.lit_id === target);
    }

    return {
      timelineForTaxon: timelineForTaxon,
      changesForLiterature: changesForLiterature,
      allChanges: allChanges,
      lineageIdsForTaxon: (taxonOrId) => Array.from(lineageForTaxon(taxonOrId).component)
    };
  }

  window.DctmTaxonomyTimeline = {
    CHANGE_TYPES: CHANGE_TYPES,
    LINEAGE_TYPES: LINEAGE_TYPES,
    EXTENSION_TYPES: EXTENSION_TYPES,
    createSolver: createSolver,
    timelineForTaxon: function (taxon, taxonomy, litById, options) {
      return createSolver(taxonomy, litById, options).timelineForTaxon(taxon);
    },
    changesForLiterature: function (litId, taxonomy, litById, options) {
      return createSolver(taxonomy, litById, options).changesForLiterature(litId);
    },
    allChanges: function (taxonomy, litById, options) {
      return createSolver(taxonomy, litById, options).allChanges();
    }
  };
})();

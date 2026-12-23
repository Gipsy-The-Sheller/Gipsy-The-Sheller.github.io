/* DCTM local web merge — overlay diff visualizer and localhost merge bridge. */
(function () {
  'use strict';

  const DATASETS = {
    taxonomy: { zh: '分类 TAXid', en: 'Taxonomy (TAXid)', order: 10 },
    literature: { zh: '文献 LITid', en: 'Literature (LITid)', order: 20 },
    sample: { zh: '样本 SMPid', en: 'Specimens (SMPid)', order: 30 },
    molecular: { zh: '分子资源 MOLid', en: 'Molecular (MOLid)', order: 40 },
    taxonomist: { zh: '分类学家 AUTHid', en: 'Taxonomists (AUTHid)', order: 50 },
    institution: { zh: '收藏机构 INSTid', en: 'Institutions (INSTid)', order: 60 },
    ortholog: { zh: 'Ortholog', en: 'Ortholog', order: 70 },
    zjxc: { zh: 'ZJXC 标本', en: 'ZJXC specimens', order: 80 }
  };
  const DATASET_KEYS = Object.keys(DATASETS).sort((a, b) => DATASETS[a].order - DATASETS[b].order);

  const ACTIONS = {
    creation: { zh: '新增', en: 'New', order: 10 },
    edit: { zh: '字段修改', en: 'Edit', order: 20 },
    deletion: { zh: '删除', en: 'Delete', order: 30 },
    review: { zh: '审核', en: 'Review', order: 40 },
    verification: { zh: '核验', en: 'Verification', order: 50 }
  };
  const ACTION_KEYS = Object.keys(ACTIONS).sort((a, b) => ACTIONS[a].order - ACTIONS[b].order);

  const DATASET_URLS = {
    literature: '/literature.json',
    taxonomy: '/taxonomy.json',
    sample: '/sample.json',
    molecular: '/molecular_resources.json',
    taxonomist: '/taxonomists.json',
    institution: '/institutions.json',
    ortholog: '/orthologs.json',
    zjxc: '/zjxc.json'
  };

  const META_KEYS = ['contributors', 'provenance', 'verification', 'verifications'];

  const FIELD_LABELS = {
    id: ['ID', 'ID'],
    name: ['学名', 'Name'],
    chinese_name: ['中文名', 'Chinese name'],
    title: ['题名', 'Title'],
    authors: ['作者', 'Authors'],
    journal: ['期刊', 'Journal'],
    year: ['年份', 'Year'],
    volume: ['卷', 'Volume'],
    issue: ['期', 'Issue'],
    pages: ['页码', 'Pages'],
    article_number: ['文章编号', 'Article number'],
    doi: ['DOI', 'DOI'],
    url: ['URL', 'URL'],
    zoobank: ['ZooBank LSID', 'ZooBank LSID'],
    is_oa: ['开放获取', 'Open Access'],
    abstract: ['摘要', 'Abstract'],
    reference: ['引用文本', 'Reference'],
    level: ['级别', 'Level'],
    type: ['类型', 'Type'],
    rank: ['阶元', 'Rank'],
    authority: ['命名人 / 年份', 'Authority'],
    status: ['状态', 'Status'],
    valid_tax_id: ['有效名称 TAXid', 'Valid TAXid'],
    inherited_tax_id: ['继承 / 旧名 TAXid', 'Inherited / old-name TAXid'],
    verbatim_old_name: ['旧名原文', 'Verbatim old name'],
    parent_tax_id: ['上一级分类 TAXid', 'Parent TAXid'],
    type_species_mode: ['属模式种指定方式', 'Type species designation mode'],
    type_species_id: ['模式种 TAXid', 'Type species TAXid'],
    family: ['科', 'Family'],
    genus: ['属', 'Genus'],
    description: ['描述', 'Description'],
    distribution: ['分布', 'Distribution'],
    aphia_id: ['AphiaID（已弃用）', 'AphiaID (deprecated)'],
    valid_aphia_id: ['Valid AphiaID（已弃用）', 'Valid AphiaID (deprecated)'],
    molluscabase_url: ['MolluscaBase URL（已弃用）', 'MolluscaBase URL (deprecated)'],
    tax_id: ['分类 TAXid', 'Taxon TAXid'],
    collector: ['采集者', 'Collector'],
    type_status: ['模式状态', 'Type status'],
    country: ['国家', 'Country'],
    province: ['省 / 直辖市 / 自治区', 'Province / region'],
    verbatim_locality: ['原始采集地点描述', 'Original locality'],
    voucher: ['凭证标本', 'Voucher'],
    latitude: ['纬度', 'Latitude'],
    longitude: ['经度', 'Longitude'],
    altitude: ['海拔', 'Altitude'],
    bioproject: ['BioProject', 'BioProject'],
    biosample: ['BioSample', 'BioSample'],
    images: ['图片链接', 'Image URLs'],
    database: ['数据库', 'Database'],
    accession: ['登录号', 'Accession'],
    smp_ids: ['关联 SMPid', 'Linked SMPid'],
    tags: ['Ortholog 标签', 'Ortholog tags'],
    features: ['Features', 'Features'],
    notes: ['备注', 'Notes'],
    markers: ['Markers', 'Markers'],
    source: ['来源', 'Source'],
    full_name: ['全名', 'Full name'],
    aliases: ['别名', 'Aliases'],
    orcid: ['ORCID', 'ORCID'],
    abbreviation: ['缩写', 'Abbreviation'],
    name_en: ['英文名称', 'English name'],
    kind: ['类型', 'Kind'],
    genetic_compartments: ['遗传区室', 'Genetic compartments'],
    locality: ['产地', 'Locality'],
    locality_text: ['产地描述', 'Locality text'],
    '@review_decision': ['审核决定', 'Review decision'],
    '@review_note': ['审核备注', 'Review note'],
    '@review_at': ['审核时间', 'Review time'],
    '@review_reviewer': ['审核人', 'Reviewer'],
    '@verification_verified': ['已核验', 'Verified'],
    '@verification_stale': ['待复核', 'Stale'],
    '@verification_basis': ['核验依据', 'Basis'],
    '@verification_by': ['核验人', 'Verified by'],
    '@verification_at': ['核验时间', 'Verified at']
  };

  const FIELD_PRIORITY = {
    id: 0,
    name: 1,
    chinese_name: 2,
    title: 1,
    abbreviation: 1,
    full_name: 2,
    tax_id: 2,
    level: 3,
    type: 4,
    status: 5,
    authority: 6,
    year: 7,
    journal: 8,
    country: 9,
    province: 10,
    locality: 11,
    description: 30
  };

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return value; }
  }

  function trim(value) {
    return String(value === null || value === undefined ? '' : value).trim();
  }

  function splitKey(key) {
    const s = String(key || '');
    const idx = s.indexOf(':');
    if (idx === -1) return { dataset: '', id: s };
    return { dataset: s.slice(0, idx), id: s.slice(idx + 1) };
  }

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }

  function compareValue(value) {
    if (value === null || value === undefined) return '';
    if (isPlainObject(value) || Array.isArray(value)) return stableStringify(value);
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return String(value);
  }

  function normalizeDataset(value) {
    const key = trim(value).toLowerCase();
    if (DATASETS[key]) return key;
    if (key === 'samples' || key === 'specimens') return 'sample';
    if (key === 'taxa') return 'taxonomy';
    if (key === 'taxonomists') return 'taxonomist';
    if (key === 'institutions') return 'institution';
    if (key === 'orthologs') return 'ortholog';
    if (key === 'molecular_resources') return 'molecular';
    return key || 'other';
  }

  function normalizeDatasetRecords(dataset, data) {
    if (Array.isArray(data)) return data.filter((r) => r && typeof r === 'object');
    if (!data || typeof data !== 'object') return [];
    if (dataset === 'zjxc') return Array.isArray(data.specimens) ? data.specimens.filter((r) => r && typeof r === 'object') : [];
    if (dataset === 'molecular') return Array.isArray(data.resources) ? data.resources.filter((r) => r && typeof r === 'object') : [];
    return [];
  }

  function normalizeCollection(value) {
    if (Array.isArray(value)) return value.filter(isPlainObject).map((item) => clone(item));
    if (!isPlainObject(value)) return [];
    const out = [];
    Object.keys(value).forEach((key) => {
      const item = value[key];
      if (!isPlainObject(item)) return;
      const sp = splitKey(key);
      const rec = Object.assign({}, clone(item));
      if (!rec.dataset) rec.dataset = sp.dataset;
      if (!rec.id) rec.id = sp.id;
      out.push(rec);
    });
    return out;
  }

  function normalizeReviews(value) {
    return normalizeCollection(value).map((r) => {
      const out = clone(r);
      out.dataset = normalizeDataset(out.dataset);
      out.id = trim(out.id);
      return out;
    });
  }

  function normalizeVerifications(value) {
    return normalizeCollection(value).map((r) => {
      const out = clone(r);
      out.dataset = normalizeDataset(out.dataset);
      out.id = trim(out.id);
      return out;
    });
  }

  function normalizeEdits(value) {
    if (Array.isArray(value)) {
      return value.filter(isPlainObject).map((e) => {
        const out = clone(e);
        out.dataset = normalizeDataset(out.dataset);
        out.id = trim(out.id);
        out.field = String(out.field || '').trim();
        out.op = String(out.op || 'set').trim() || 'set';
        return out;
      });
    }
    if (!isPlainObject(value)) return [];
    const out = [];
    Object.keys(value).forEach((key) => {
      const entry = value[key];
      if (!isPlainObject(entry)) return;
      const sp = splitKey(key);
      const fields = isPlainObject(entry.fields) ? entry.fields : {};
      Object.keys(fields).forEach((field) => {
        const op = fields[field];
        if (!isPlainObject(op)) return;
        const id = trim(sp.id || entry.id);
        const editOp = String(op.op || 'set').trim() || 'set';
        out.push({
          op: editOp,
          dataset: normalizeDataset(entry.dataset || sp.dataset),
          id: id,
          field: field,
          old_value: op.old_value,
          new_value: op.new_value !== undefined ? op.new_value : op.value,
          value: op.value,
          field_type: op.field_type,
          field_label: op.field_label,
          at: op.at || op.updated_at || entry.updated_at || ''
        });
      });
    });
    return out;
  }

  function normalizeCreations(value) {
    return normalizeCollection(value).map((c) => {
      const out = clone(c);
      out.dataset = normalizeDataset(out.dataset);
      const rec = isPlainObject(out.record) ? out.record : {};
      out.id = trim(out.id || rec.id);
      out.record = rec;
      return out;
    });
  }

  function normalizeDeletions(value) {
    return normalizeCollection(value).map((d) => {
      const out = clone(d);
      out.dataset = normalizeDataset(out.dataset);
      out.id = trim(out.id);
      out.at = out.at || out.deleted_at || '';
      return out;
    });
  }

  function parseOverlay(raw, fileName) {
    if (!isPlainObject(raw)) throw new Error('JSON 根节点必须是一个对象 / JSON root must be an object');
    const keys = ['reviews', 'verifications', 'edits', 'creations', 'deletions'];
    if (!keys.some((key) => Object.prototype.hasOwnProperty.call(raw, key))) {
      throw new Error('不是有效的 dctm-overlay JSON：缺少 reviews / verifications / edits / creations / deletions 字段');
    }
    return {
      raw: raw,
      fileName: fileName || 'overlay.json',
      created_at: raw.created_at || '',
      tool: raw.tool || '',
      reviewer: isPlainObject(raw.reviewer) ? raw.reviewer : { name: '', contact: '' },
      base: isPlainObject(raw.base) ? raw.base : null,
      context: isPlainObject(raw.context) ? raw.context : null,
      reviews: normalizeReviews(raw.reviews),
      verifications: normalizeVerifications(raw.verifications),
      edits: normalizeEdits(raw.edits),
      creations: normalizeCreations(raw.creations),
      deletions: normalizeDeletions(raw.deletions)
    };
  }

  function getFieldValue(record, field) {
    if (!record || typeof record !== 'object' || !field) return { exists: false, value: undefined };
    const parts = String(field).split('.');
    let cur = record;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) {
        return { exists: false, value: undefined };
      }
      cur = cur[part];
    }
    return { exists: true, value: cur };
  }

  function setFieldValue(record, field, value, op) {
    const parts = String(field || '').split('.');
    if (!parts.length || !parts[0]) return;
    const isRemove = String(op || 'set') === 'remove_field';
    if (parts.length === 1) {
      if (isRemove) delete record[parts[0]];
      else record[parts[0]] = value;
      return;
    }
    const parentKey = parts[0];
    const childKey = parts[1];
    const parent = isPlainObject(record[parentKey]) ? record[parentKey] : {};
    if (isRemove) {
      delete parent[childKey];
      if (!Object.keys(parent).length) delete record[parentKey];
      else record[parentKey] = parent;
    } else {
      parent[childKey] = value;
      record[parentKey] = parent;
    }
  }

  function editValue(edit) {
    if (!edit) return undefined;
    if (edit.new_value !== undefined && edit.new_value !== null) return edit.new_value;
    if (edit.value !== undefined) return edit.value;
    return edit.new_value;
  }

  function applyEditToRecord(record, edit) {
    if (!record || !edit || !edit.field) return record;
    const op = String(edit.op || 'set');
    if (op === 'remove_field') setFieldValue(record, edit.field, undefined, 'remove_field');
    else setFieldValue(record, edit.field, editValue(edit), op);
    return record;
  }

  function isEmptyValue(value) {
    if (value === null || value === undefined) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    if (isPlainObject(value)) return Object.keys(value).length === 0;
    return false;
  }

  function formatFieldValue(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value.trim() ? value : '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      if (!value.length) return '';
      if (value.every((v) => v === null || typeof v !== 'object')) return value.join(', ');
      try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
    }
    if (isPlainObject(value)) {
      if (!Object.keys(value).length) return '';
      try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
    }
    return String(value);
  }

  function recordTitle(dataset, record) {
    if (!record || typeof record !== 'object') return '';
    if (dataset === 'taxonomy') {
      const name = trim(record.name);
      const zh = trim(record.chinese_name);
      if (name) return zh ? name + ' · ' + zh : name;
      if (zh) return zh;
      return trim(record.id);
    }
    if (dataset === 'literature') {
      return trim(record.title) || trim(record.id);
    }
    if (dataset === 'sample') {
      const bits = [
        record.tax_id ? ('TAXid ' + record.tax_id) : '',
        trim(record.province),
        trim(record.collector),
        trim(record.verbatim_locality)
      ].filter(Boolean);
      return bits.join(' · ') || trim(record.id);
    }
    if (dataset === 'molecular') {
      return trim(record.title) || trim(record.accession) || trim(record.id);
    }
    if (dataset === 'taxonomist') {
      return [trim(record.name), trim(record.full_name)].filter(Boolean).join(' · ') || trim(record.id);
    }
    if (dataset === 'institution') {
      return [trim(record.abbreviation), trim(record.name)].filter(Boolean).join(' · ') || trim(record.id);
    }
    if (dataset === 'ortholog') {
      return [trim(record.abbreviation), trim(record.full_name)].filter(Boolean).join(' · ') || trim(record.id);
    }
    if (dataset === 'zjxc') {
      return trim(record.label) || trim(record.number) || trim(record.id);
    }
    return trim(record.name) || trim(record.title) || trim(record.id);
  }

  function subtypeTag(dataset, record) {
    if (!record || typeof record !== 'object') return '';
    if (dataset === 'taxonomy') return trim(record.type);
    if (dataset === 'sample') return trim(record.type_status);
    if (dataset === 'molecular') return trim(record.type);
    if (dataset === 'literature') return record.is_oa ? 'Open Access' : '';
    if (dataset === 'institution' || dataset === 'taxonomist') return trim(record.kind);
    return trim(record.type);
  }

  function recordKeys(record) {
    if (!record || typeof record !== 'object') return [];
    return Object.keys(record).filter((key) => key.charAt(0) !== '_' && META_KEYS.indexOf(key) === -1);
  }

  const app = {
    data() {
      return {
        loadingCanonical: true,
        canonicalError: '',
        datasets: {
          literature: [], taxonomy: [], sample: [], molecular: [],
          taxonomist: [], institution: [], ortholog: [], zjxc: []
        },
        overlay: null,
        items: [],
        filters: { query: '', dataset: 'all', action: 'all', status: 'all' },
        sortBy: 'dataset',
        dragOver: false,
        busy: false,
        importError: '',
        report: null,
        reportMessage: '',
        reportIsError: false,
        applied: false
      };
    },
    computed: {
      datasetKeys() { return DATASET_KEYS; },
      actionKeys() { return ACTION_KEYS; },
      canonicalCountsText() {
        return [
          'TAXid ' + this.datasets.taxonomy.length,
          'LITid ' + this.datasets.literature.length,
          'SMPid ' + this.datasets.sample.length,
          'MOLid ' + this.datasets.molecular.length
        ].join(' · ');
      },
      baseCountsText() {
        const counts = this.overlay && this.overlay.base && this.overlay.base.counts;
        if (!counts || typeof counts !== 'object') return '';
        return Object.keys(counts).map((k) => k + ' ' + counts[k]).join(' · ');
      },
      includedCount() { return this.items.filter((i) => i.included).length; },
      excludedCount() { return this.items.length - this.includedCount; },
      warningCount() { return this.items.filter((i) => i.warnings && i.warnings.length).length; },
      datasetStats() {
        const rows = [];
        const seen = new Set();
        DATASET_KEYS.concat(['other']).forEach((key) => {
          const list = this.items.filter((i) => i.dataset === key);
          if (!list.length) return;
          seen.add(key);
          const actionCounts = {};
          list.forEach((item) => { actionCounts[item.action] = (actionCounts[item.action] || 0) + 1; });
          rows.push({
            key: key,
            total: list.length,
            included: list.filter((i) => i.included).length,
            actions: ACTION_KEYS.filter((a) => actionCounts[a]).map((a) => this.actionLabel(a) + ' ' + actionCounts[a]).join(' · ')
          });
        });
        this.items.forEach((i) => {
          if (seen.has(i.dataset)) return;
          seen.add(i.dataset);
          const list = this.items.filter((x) => x.dataset === i.dataset);
          rows.push({ key: i.dataset, total: list.length, included: list.filter((x) => x.included).length, actions: '' });
        });
        return rows;
      },
      actionStats() {
        return ACTION_KEYS.map((key) => {
          const list = this.items.filter((i) => i.action === key);
          return { key: key, total: list.length, included: list.filter((i) => i.included).length };
        }).filter((row) => row.total > 0);
      },
      summarySentence() {
        if (!this.items.length) return this.L('已导入 overlay，但其中没有可显示的 diff。', 'Overlay imported, but it contains no displayable diffs.');
        const byDataset = this.datasetStats.map((row) => {
          return this.datasetLabel(row.key) + ' ' + row.total + (row.actions ? '（' + row.actions + '）' : '');
        });
        return this.L(
          '共 ' + this.items.length + ' 项 diff：' + byDataset.join('、') + '。当前已纳入 ' + this.includedCount + ' 项，已排除 ' + this.excludedCount + ' 项。',
          this.items.length + ' diffs: ' + byDataset.join('; ') + '. Currently ' + this.includedCount + ' included and ' + this.excludedCount + ' excluded.'
        );
      },
      visibleItems() {
        const q = trim(this.filters.query).toLowerCase();
        return this.items.filter((item) => {
          if (this.filters.dataset !== 'all' && item.dataset !== this.filters.dataset) return false;
          if (this.filters.action !== 'all' && item.action !== this.filters.action) return false;
          if (this.filters.status === 'included' && !item.included) return false;
          if (this.filters.status === 'excluded' && item.included) return false;
          if (this.filters.status === 'warnings' && !(item.warnings && item.warnings.length)) return false;
          if (q && (item.searchText || '').indexOf(q) === -1) return false;
          return true;
        });
      },
      groupedItems() {
        const groups = new Map();
        const keyFor = (item) => this.sortBy === 'action' ? item.action : item.dataset;
        this.visibleItems.forEach((item) => {
          const key = keyFor(item);
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(item);
        });
        const keys = Array.from(groups.keys()).sort((a, b) => {
          if (this.sortBy === 'action') {
            const ao = ACTIONS[a] ? ACTIONS[a].order : 999;
            const bo = ACTIONS[b] ? ACTIONS[b].order : 999;
            return ao - bo || a.localeCompare(b);
          }
          const ao = DATASETS[a] ? DATASETS[a].order : (a === 'other' ? 999 : 500);
          const bo = DATASETS[b] ? DATASETS[b].order : (b === 'other' ? 999 : 500);
          return ao - bo || a.localeCompare(b);
        });
        return keys.map((key) => {
          const list = groups.get(key).slice().sort((a, b) => {
            const dsA = DATASETS[a.dataset] ? DATASETS[a.dataset].order : 999;
            const dsB = DATASETS[b.dataset] ? DATASETS[b.dataset].order : 999;
            const actA = ACTIONS[a.action] ? ACTIONS[a.action].order : 999;
            const actB = ACTIONS[b.action] ? ACTIONS[b.action].order : 999;
            if (this.sortBy === 'dataset') {
              if (actA !== actB) return actA - actB;
            } else if (dsA !== dsB) {
              return dsA - dsB;
            }
            return String(a.recordId).localeCompare(String(b.recordId)) ||
              String(a.field || '').localeCompare(String(b.field || '')) ||
              a.sourceIndex - b.sourceIndex;
          });
          return {
            key: key,
            items: list,
            included: list.filter((i) => i.included).length
          };
        });
      },
      reportTitle() {
        if (!this.report) return '';
        return this.report.dry_run ? this.L('预检结果（未写入）', 'Preflight result (not written)') : this.L('合并结果', 'Merge result');
      }
    },
    mounted() {
      this._canonicalMaps = {};
      this._verificationsLedger = {};
      this._reviewsLedger = {};
      this.loadCanonical(true);
    },
    methods: {
      datasetLabel(key) {
        const def = DATASETS[key];
        return def ? this.L(def.zh, def.en) : (key || '—');
      },
      actionLabel(key) {
        const def = ACTIONS[key];
        return def ? this.L(def.zh, def.en) : (key || '—');
      },
      fieldLabel(key) {
        const def = FIELD_LABELS[key];
        return def ? this.L(def[0], def[1]) : (key || '');
      },
      groupLabel(group) {
        if (!group) return '';
        return this.sortBy === 'action' ? this.actionLabel(group.key) : this.datasetLabel(group.key);
      },
      formatDateTime(value) {
        const raw = trim(value);
        if (!raw) return '';
        const date = new Date(raw);
        if (isNaN(date.getTime())) return raw;
        const p = (n) => String(n).padStart(2, '0');
        return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate()) +
          ' ' + p(date.getHours()) + ':' + p(date.getMinutes()) + ':' + p(date.getSeconds());
      },
      async fetchJson(url, fallback) {
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
          return await res.json();
        } catch (err) {
          if (fallback !== undefined) return fallback;
          throw err;
        }
      },
      async loadCanonical(rebuildExisting) {
        if (this.loadingCanonical && this._canonicalLoadedOnce) return;
        this.loadingCanonical = true;
        this.canonicalError = '';
        try {
          const results = await Promise.all(DATASET_KEYS.map(async (ds) => {
            const data = await this.fetchJson(DATASET_URLS[ds], ds === 'taxonomy' || ds === 'literature' || ds === 'sample' ? undefined : []);
            return [ds, normalizeDatasetRecords(ds, data)];
          }));
          const next = {};
          DATASET_KEYS.forEach((ds) => {
            const found = results.find((pair) => pair[0] === ds);
            next[ds] = found ? found[1] : [];
          });
          this.datasets = next;
          const ver = await this.fetchJson('/curation/verifications.json', { items: {} });
          this._verificationsLedger = isPlainObject(ver) && isPlainObject(ver.items) ? ver.items : {};
          let reviewMap = {};
          try {
            const res = await fetch('/curation/reviews.jsonl', { cache: 'no-store' });
            if (res.ok) {
              const text = await res.text();
              text.split(/\r?\n/).forEach((line) => {
                const t = line.trim();
                if (!t) return;
                try {
                  const ev = JSON.parse(t);
                  if (isPlainObject(ev) && ev.dataset && ev.id) {
                    reviewMap[normalizeDataset(ev.dataset) + ':' + ev.id] = ev;
                  }
                } catch (e) { /* ignore malformed ledger line */ }
              });
            }
          } catch (e) { /* ledger optional */ }
          this._reviewsLedger = reviewMap;
          this.buildCanonicalMaps();
          this._canonicalLoadedOnce = true;
          if (rebuildExisting && this.overlay) this.rebuildItems();
        } catch (err) {
          this.canonicalError = this.L('加载正式数据失败：', 'Failed to load canonical data: ') + (err && err.message ? err.message : String(err));
        } finally {
          this.loadingCanonical = false;
        }
      },
      buildCanonicalMaps() {
        const maps = {};
        DATASET_KEYS.forEach((ds) => {
          const map = new Map();
          (this.datasets[ds] || []).forEach((rec) => {
            if (rec && rec.id !== undefined && rec.id !== null) map.set(String(rec.id), rec);
          });
          maps[ds] = map;
        });
        this._canonicalMaps = maps;
      },
      canonicalRecord(dataset, id) {
        const map = this._canonicalMaps && this._canonicalMaps[dataset];
        if (!map || id === undefined || id === null) return null;
        return map.get(String(id)) || null;
      },
      triggerFileInput() {
        if (this.$refs.fileInput) this.$refs.fileInput.click();
      },
      onFileInputChange(event) {
        const file = event && event.target && event.target.files ? event.target.files[0] : null;
        if (event && event.target) event.target.value = '';
        if (file) this.importFile(file);
      },
      onDrop(event) {
        this.dragOver = false;
        const files = event && event.dataTransfer ? event.dataTransfer.files : null;
        const file = files && files.length ? files[0] : null;
        if (file) this.importFile(file);
      },
      async importFile(file) {
        this.importError = '';
        if (this.loadingCanonical) {
          this.importError = this.L('正式数据仍在加载，请稍候再导入。', 'Canonical data is still loading; please try again in a moment.');
          return;
        }
        if (!/\.json$/i.test(file.name) && file.type && file.type.indexOf('json') === -1) {
          this.importError = this.L('请选择 JSON 文件。', 'Please choose a JSON file.');
          return;
        }
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const overlay = parseOverlay(parsed, file.name);
          this.overlay = overlay;
          this.filters = { query: '', dataset: 'all', action: 'all', status: 'all' };
          this.sortBy = 'dataset';
          this.report = null;
          this.reportMessage = '';
          this.reportIsError = false;
          this.applied = false;
          this.rebuildItems();
        } catch (err) {
          this.importError = this.L('导入失败：', 'Import failed: ') + (err && err.message ? err.message : String(err));
        }
      },
      clearOverlay() {
        this.overlay = null;
        this.items = [];
        this.filters = { query: '', dataset: 'all', action: 'all', status: 'all' };
        this.sortBy = 'dataset';
        this.report = null;
        this.reportMessage = '';
        this.reportIsError = false;
        this.applied = false;
        this.importError = '';
      },
      missingCard(dataset, recordId, missingType) {
        return {
          missing: true,
          missingType: missingType || 'not-found',
          subtitle: recordId || '',
          title: '',
          fields: []
        };
      },
      buildDiffCards(dataset, oldRecord, newRecord, changedFields, options) {
        const opts = options || {};
        const action = opts.action || 'edit';
        const recordId = opts.recordId || (oldRecord && oldRecord.id) || (newRecord && newRecord.id) || '';
        const oldMissing = oldRecord === null || oldRecord === undefined;
        const newMissing = newRecord === null || newRecord === undefined;
        const changed = changedFields || [];
        const skipEmptyChanged = !!opts.skipEmptyChanged;

        const keys = [];
        const seen = new Set();
        const collect = (rec) => {
          if (!rec || typeof rec !== 'object') return;
          recordKeys(rec).forEach((key) => {
            if (!seen.has(key)) {
              seen.add(key);
              keys.push(key);
            }
          });
        };
        collect(oldRecord);
        collect(newRecord);
        changed.forEach((key) => {
          if (!seen.has(key)) {
            seen.add(key);
            keys.push(key);
          }
        });

        const rows = [];
        keys.forEach((key) => {
          const oldGet = oldMissing ? { exists: false, value: undefined } : getFieldValue(oldRecord, key);
          const newGet = newMissing ? { exists: false, value: undefined } : getFieldValue(newRecord, key);
          const oldDisplay = formatFieldValue(oldGet.value);
          const newDisplay = formatFieldValue(newGet.value);
          const isChanged = changed.indexOf(key) !== -1;
          if (!isChanged && !oldDisplay && !newDisplay) return;
          if (isChanged && skipEmptyChanged && !oldDisplay && !newDisplay) return;
          if (!isChanged && key === 'custom_fields' && changed.some((k) => k.indexOf('custom_fields.') === 0)) return;
          rows.push({
            key: key,
            oldDisplay: oldDisplay,
            newDisplay: newDisplay,
            changed: isChanged,
            synthetic: key.charAt(0) === '@'
          });
        });

        const ordered = rows.slice().sort((a, b) => {
          const ai = changed.indexOf(a.key);
          const bi = changed.indexOf(b.key);
          if (ai !== -1 || bi !== -1) {
            if (ai === -1) return 1;
            if (bi === -1) return -1;
            return ai - bi;
          }
          return 0;
        });
        // Keep non-changed rows sorted; changed rows remain in changedFields order.
        const changedRows = ordered.filter((r) => r.changed);
        const otherRows = ordered.filter((r) => !r.changed).sort((a, b) => {
          const ap = Object.prototype.hasOwnProperty.call(FIELD_PRIORITY, a.key) ? FIELD_PRIORITY[a.key] : 100;
          const bp = Object.prototype.hasOwnProperty.call(FIELD_PRIORITY, b.key) ? FIELD_PRIORITY[b.key] : 100;
          if (ap !== bp) return ap - bp;
          return a.key.localeCompare(b.key);
        });
        const finalRows = changedRows.concat(otherRows);

        const oldEmpty = this.L('（空）', '(empty)');
        const removedEmpty = this.L('（已移除）', '(removed)');
        const oldFields = [];
        const newFields = [];
        finalRows.forEach((row) => {
          const oldKind = row.changed ? 'removed' : 'normal';
          let newKind = row.changed ? 'added' : 'normal';
          if (row.changed && opts.removeField) newKind = 'removed';
          oldFields.push({
            key: row.key,
            display: row.oldDisplay,
            kind: oldKind,
            synthetic: row.synthetic,
            emptyLabel: row.changed ? oldEmpty : '—'
          });
          newFields.push({
            key: row.key,
            display: row.newDisplay,
            kind: newKind,
            synthetic: row.synthetic,
            emptyLabel: row.changed ? (opts.removeField ? removedEmpty : oldEmpty) : '—'
          });
        });

        const oldCard = oldMissing ? this.missingCard(dataset, recordId, action === 'creation' ? 'new' : 'not-found') : {
          missing: false,
          subtitle: recordId,
          title: recordTitle(dataset, oldRecord),
          fields: oldFields
        };
        const newCard = newMissing ? this.missingCard(dataset, recordId, action === 'deletion' ? 'deleted' : 'not-found') : {
          missing: false,
          subtitle: recordId,
          title: recordTitle(dataset, newRecord),
          fields: newFields
        };
        return { old: oldCard, new: newCard };
      },
      pushWarning(item, zh, en) {
        item.warnings.push({ zh: zh, en: en, message: zh + ' / ' + en });
      },
      finalizeItem(item) {
        const searchParts = [
          item.dataset, this.datasetLabel(item.dataset), item.action, this.actionLabel(item.action),
          item.recordId, item.field || '', this.fieldLabel(item.field || ''), item.title || '',
          item.recordType || '', item.payload && item.payload.at ? item.payload.at : ''
        ];
        const collectFields = (card) => {
          if (!card || !card.fields) return;
          card.fields.forEach((f) => { searchParts.push(f.key, f.display || ''); });
        };
        collectFields(item.oldCard);
        collectFields(item.newCard);
        (item.warnings || []).forEach((w) => searchParts.push(w.zh || '', w.en || ''));
        item.searchText = searchParts.join(' ').toLowerCase();
        return item;
      },
      rebuildItems() {
        if (!this.overlay) {
          this.items = [];
          return;
        }
        const ov = this.overlay;
        const items = [];
        const creationLookup = {};
        ov.creations.forEach((c) => {
          const rec = c.record || {};
          const key = c.dataset + ':' + (c.id || rec.id || '');
          creationLookup[key] = c;
        });

        ov.creations.forEach((c, idx) => {
          const rec = clone(c.record || {});
          const ds = c.dataset;
          const id = trim(c.id || rec.id);
          const keys = recordKeys(rec);
          const cards = this.buildDiffCards(ds, null, rec, keys, { action: 'creation', recordId: id, skipEmptyChanged: true });
          const item = {
            key: 'creation:' + ds + ':' + id + ':' + idx,
            action: 'creation',
            dataset: ds,
            recordId: id,
            field: '',
            op: 'create',
            title: recordTitle(ds, rec) || id,
            at: c.at || c.created_at || '',
            recordType: subtypeTag(ds, rec),
            payload: c,
            sourceIndex: idx,
            included: true,
            warnings: [],
            oldCard: cards.old,
            newCard: cards.new
          };
          if (!DATASETS[ds]) this.pushWarning(item, '未知数据集', 'Unknown dataset');
          if (this.canonicalRecord(ds, id)) this.pushWarning(item, '记录 ID 已存在', 'Record ID already exists');
          items.push(this.finalizeItem(item));
        });

        ov.edits.forEach((e, idx) => {
          const ds = e.dataset;
          const id = trim(e.id);
          const field = String(e.field || '').trim();
          const op = String(e.op || 'set');
          const canonical = this.canonicalRecord(ds, id);
          const creation = creationLookup[ds + ':' + id];
          const base = canonical || (creation && creation.record ? clone(creation.record) : null);
          const item = {
            key: 'edit:' + ds + ':' + id + ':' + field + ':' + idx,
            action: 'edit',
            dataset: ds,
            recordId: id,
            field: field,
            op: op,
            title: recordTitle(ds, base || {}) || id,
            at: e.at || '',
            recordType: subtypeTag(ds, base || {}),
            payload: e,
            sourceIndex: idx,
            included: true,
            warnings: [],
            oldCard: null,
            newCard: null
          };
          if (!DATASETS[ds]) this.pushWarning(item, '未知数据集', 'Unknown dataset');
          if (!field) this.pushWarning(item, '缺少字段名', 'Missing field name');
          if (canonical && Object.prototype.hasOwnProperty.call(e, 'old_value')) {
            const actual = getFieldValue(canonical, field);
            const actualValue = actual.exists ? actual.value : null;
            if (compareValue(actualValue) !== compareValue(e.old_value)) {
              this.pushWarning(item, 'old_value 与当前数据不一致', 'old_value mismatch');
            }
          }
          if (!canonical && !creation) {
            this.pushWarning(item, '当前数据中不存在该记录', 'Record not found in canonical data');
          }
          let after;
          if (base) {
            after = clone(base);
            applyEditToRecord(after, e);
          } else {
            after = {};
            applyEditToRecord(after, e);
          }
          const cards = this.buildDiffCards(ds, base, after, field ? [field] : [], {
            action: 'edit',
            recordId: id,
            removeField: op === 'remove_field'
          });
          item.oldCard = cards.old;
          item.newCard = cards.new;
          items.push(this.finalizeItem(item));
        });

        ov.deletions.forEach((d, idx) => {
          const ds = d.dataset;
          const id = trim(d.id);
          const canonical = this.canonicalRecord(ds, id);
          const creation = creationLookup[ds + ':' + id];
          const record = canonical || (creation && creation.record ? clone(creation.record) : null);
          const keys = record ? recordKeys(record) : [];
          const cards = record
            ? this.buildDiffCards(ds, record, null, keys, { action: 'deletion', recordId: id, skipEmptyChanged: true })
            : { old: this.missingCard(ds, id, 'not-found'), new: this.missingCard(ds, id, 'deleted') };
          const item = {
            key: 'deletion:' + ds + ':' + id + ':' + idx,
            action: 'deletion',
            dataset: ds,
            recordId: id,
            field: '',
            op: 'delete',
            title: recordTitle(ds, record || {}) || id,
            at: d.at || d.deleted_at || '',
            recordType: subtypeTag(ds, record || {}),
            payload: d,
            sourceIndex: idx,
            included: true,
            warnings: [],
            oldCard: cards.old,
            newCard: cards.new
          };
          if (!DATASETS[ds]) this.pushWarning(item, '未知数据集', 'Unknown dataset');
          if (!record) this.pushWarning(item, '当前数据中不存在该记录', 'Record not found in canonical data');
          items.push(this.finalizeItem(item));
        });

        ov.reviews.forEach((r, idx) => {
          const ds = r.dataset;
          const id = trim(r.id);
          const canonical = this.canonicalRecord(ds, id);
          const creation = creationLookup[ds + ':' + id];
          const rec = canonical || (creation && creation.record ? clone(creation.record) : null);
          const oldReview = this._reviewsLedger[ds + ':' + id] || {};
          const oldRec = Object.assign({}, rec || {});
          const newRec = Object.assign({}, rec || {});
          oldRec['@review_decision'] = oldReview.decision || '';
          oldRec['@review_note'] = oldReview.note || '';
          oldRec['@review_at'] = oldReview.at || '';
          newRec['@review_decision'] = r.decision || '';
          newRec['@review_note'] = r.note || '';
          newRec['@review_at'] = r.at || '';
          const changed = ['@review_decision', '@review_note', '@review_at'];
          if (oldReview.reviewer_name || r.reviewer_name) {
            oldRec['@review_reviewer'] = oldReview.reviewer_name || '';
            newRec['@review_reviewer'] = r.reviewer_name || '';
            changed.push('@review_reviewer');
          }
          const cards = this.buildDiffCards(ds, oldRec, newRec, changed, { action: 'review', recordId: id });
          const item = {
            key: 'review:' + ds + ':' + id + ':' + idx,
            action: 'review',
            dataset: ds,
            recordId: id,
            field: '',
            op: 'review',
            title: recordTitle(ds, rec || {}) || id,
            at: r.at || '',
            recordType: subtypeTag(ds, rec || {}),
            payload: r,
            sourceIndex: idx,
            included: true,
            warnings: [],
            oldCard: cards.old,
            newCard: cards.new
          };
          if (!DATASETS[ds]) this.pushWarning(item, '未知数据集', 'Unknown dataset');
          if (!rec) this.pushWarning(item, '当前数据中不存在该记录', 'Record not found in canonical data');
          items.push(this.finalizeItem(item));
        });

        ov.verifications.forEach((v, idx) => {
          const ds = v.dataset;
          const id = trim(v.id);
          const canonical = this.canonicalRecord(ds, id);
          const creation = creationLookup[ds + ':' + id];
          const rec = canonical || (creation && creation.record ? clone(creation.record) : null);
          const oldVer = this._verificationsLedger[ds + ':' + id] || {};
          const oldRec = Object.assign({}, rec || {});
          const newRec = Object.assign({}, rec || {});
          oldRec['@verification_verified'] = oldVer.verified === undefined ? '' : !!oldVer.verified;
          oldRec['@verification_stale'] = oldVer.stale === undefined ? '' : !!oldVer.stale;
          oldRec['@verification_basis'] = oldVer.basis || '';
          oldRec['@verification_by'] = oldVer.by || '';
          oldRec['@verification_at'] = oldVer.at || '';
          newRec['@verification_verified'] = v.verified === undefined ? '' : !!v.verified;
          newRec['@verification_stale'] = v.stale === undefined ? '' : !!v.stale;
          newRec['@verification_basis'] = v.basis || '';
          newRec['@verification_by'] = v.by || '';
          newRec['@verification_at'] = v.at || '';
          const changed = ['@verification_verified', '@verification_stale', '@verification_basis', '@verification_by', '@verification_at'];
          const cards = this.buildDiffCards(ds, oldRec, newRec, changed, { action: 'verification', recordId: id });
          const item = {
            key: 'verification:' + ds + ':' + id + ':' + idx,
            action: 'verification',
            dataset: ds,
            recordId: id,
            field: '',
            op: 'verify',
            title: recordTitle(ds, rec || {}) || id,
            at: v.at || '',
            recordType: subtypeTag(ds, rec || {}),
            payload: v,
            sourceIndex: idx,
            included: true,
            warnings: [],
            oldCard: cards.old,
            newCard: cards.new
          };
          if (!DATASETS[ds]) this.pushWarning(item, '未知数据集', 'Unknown dataset');
          if (!rec) this.pushWarning(item, '当前数据中不存在该记录', 'Record not found in canonical data');
          items.push(this.finalizeItem(item));
        });

        // Stable display order for initial loading is handled by groupedItems;
        // keep source order per action in items for export reconstruction.
        this.items = items;
      },
      toggleFilter(kind, key) {
        const prop = kind === 'dataset' ? 'dataset' : 'action';
        this.filters[prop] = this.filters[prop] === key ? 'all' : key;
      },
      setItemIncluded(item, value) {
        if (!item) return;
        item.included = !!value;
        if (this.report) {
          this.report = null;
          this.reportMessage = '';
          this.reportIsError = false;
        }
      },
      assignAll(value) {
        this.items.forEach((item) => { item.included = !!value; });
        if (this.report) {
          this.report = null;
          this.reportMessage = '';
          this.reportIsError = false;
        }
      },
      assignGroup(group, value) {
        if (!group) return;
        group.items.forEach((item) => { item.included = !!value; });
        if (this.report) {
          this.report = null;
          this.reportMessage = '';
          this.reportIsError = false;
        }
      },
      buildFilteredOverlay() {
        const ov = this.overlay;
        if (!ov) return null;
        const raw = ov.raw || {};
        const out = {};
        ['kind', 'schema_version', 'created_at', 'tool', 'base', 'reviewer', 'context'].forEach((key) => {
          if (raw[key] !== undefined && raw[key] !== null) out[key] = clone(raw[key]);
        });
        if (!out.kind) out.kind = 'dctm-overlay';
        if (out.schema_version === undefined) out.schema_version = 1;
        if (!out.created_at) out.created_at = new Date().toISOString();
        const pick = (action) => this.items
          .filter((item) => item.action === action && item.included)
          .sort((a, b) => a.sourceIndex - b.sourceIndex)
          .map((item) => clone(item.payload));
        out.reviews = pick('review');
        out.verifications = pick('verification');
        out.edits = pick('edit');
        out.creations = pick('creation');
        out.deletions = pick('deletion');
        return out;
      },
      downloadFiltered() {
        const overlay = this.buildFilteredOverlay();
        if (!overlay) return;
        const now = new Date();
        const stamp = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
        const baseName = (this.overlay.fileName || 'overlay.json').replace(/\.json$/i, '');
        const blob = new Blob([JSON.stringify(overlay, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = baseName + '-filtered-' + stamp + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      async runMerge(dryRun) {
        if (this.busy) return;
        if (!dryRun && this.applied) return;
        if (!this.items.length) return;
        if (this.includedCount === 0) {
          this.reportIsError = true;
          this.reportMessage = this.L('当前没有任何已纳入 (+) 的条目。', 'No diffs are currently included (+).');
          return;
        }
        if (!dryRun) {
          const msg = this.L(
            '确定将已纳入的 ' + this.includedCount + ' 项变更写入正式 JSON 数据文件吗？\n\n此操作会调用 scripts/merge_overlay.py 写入 literature.json / taxonomy.json / sample.json 等文件，建议写入后检查 git diff 并提交。',
            'Write the ' + this.includedCount + ' included diff(s) into canonical JSON files?\n\nThis invokes scripts/merge_overlay.py and updates files such as literature.json / taxonomy.json / sample.json. Review git diff and commit afterwards.'
          );
          if (!window.confirm(msg)) return;
        }
        this.busy = true;
        this.report = null;
        this.reportMessage = '';
        this.reportIsError = false;
        try {
          const overlay = this.buildFilteredOverlay();
          const res = await fetch('/api/dctm/merge/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ overlay: overlay, dry_run: !!dryRun })
          });
          const data = await res.json().catch(() => ({ error: 'HTTP ' + res.status }));
          if (!res.ok) {
            this.reportIsError = true;
            this.reportMessage = (data && data.error) ? data.error : ('HTTP ' + res.status);
            this.report = data && data.report ? data.report : null;
            return;
          }
          this.report = data.report || null;
          this.reportMessage = dryRun
            ? this.L('预检完成（未写入正式数据）。', 'Preflight complete (nothing written).')
            : this.L('合并成功，已写入正式数据；请检查 git diff 并提交。', 'Merge applied to canonical data; review git diff and commit when ready.');
          this.reportIsError = false;
          if (!dryRun) {
            this.applied = true;
            await this.loadCanonical(false);
          }
        } catch (err) {
          this.reportIsError = true;
          this.reportMessage = this.L('请求失败：', 'Request failed: ') + (err && err.message ? err.message : String(err));
        } finally {
          this.busy = false;
        }
      }
    }
  };

  window.DctmMerge = {
    DATASETS: DATASETS,
    ACTIONS: ACTIONS,
    parseOverlay: parseOverlay,
    getFieldValue: getFieldValue,
    setFieldValue: setFieldValue,
    applyEditToRecord: applyEditToRecord,
    formatFieldValue: formatFieldValue,
    recordTitle: recordTitle
  };

  Site.mount(Object.assign({
    pageTitle: { zh: 'DCTM Merge · Overlay diff', en: 'DCTM Merge · Overlay diff' }
  }, app));
})();

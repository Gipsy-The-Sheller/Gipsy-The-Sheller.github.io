/* DCTM curation overlay (review / verification / maintenance) shared core.
 *
 * - All edits stay in this browser (IndexedDB, with localStorage fallback).
 * - Canonical JSON files are never mutated by the page itself.
 * - Export `dctm-overlay` JSON and apply it with scripts/merge_overlay.py.
 */
(function () {
  'use strict';

  const REVIEW_EMAIL = 'zjxmolls@outlook.com';
  const LS_MODE = 'dctm-curation-mode';
  const LS_OVERLAY_FALLBACK = 'dctm-curation-overlay-fallback-v1';
  const LS_PROFILE_FALLBACK = 'dctm-curation-profile-v1';
  const IDB_NAME = 'dctm-curation';
  const IDB_STORE = 'kv';
  const META_KEYS = ['contributors', 'provenance', 'verification', 'verifications'];

  const DATASET_LABELS = {
    literature: ['文献', 'Literature'],
    taxonomy: ['分类单元', 'Taxa'],
    sample: ['样本', 'Specimens'],
    molecular: ['分子资源', 'Molecular resources'],
    ortholog: ['Ortholog', 'Ortholog'],
    zjxc: ['ZJXC 标本', 'ZJXC specimens']
  };

  const TAXONOMY_LEVEL_OPTIONS = [
    'Species', 'Subspecies', 'Variety', 'Genus', 'Tribe',
    'Subfamily', 'Family', 'Superfamily', 'Order', 'Subclass'
  ];
  const TAXONOMY_TYPE_OPTIONS = [
    'new taxon', 'new combination', 'new status', 'new nomen'
  ];

  const FIELD_SCHEMAS = {
    literature: [
      { key: 'title', labelZh: '题名', labelEn: 'Title', type: 'textarea', full: true },
      { key: 'authors', labelZh: '作者', labelEn: 'Authors', type: 'text', full: true },
      { key: 'journal', labelZh: '期刊', labelEn: 'Journal', type: 'text' },
      { key: 'year', labelZh: '年份', labelEn: 'Year', type: 'number' },
      { key: 'doi', labelZh: 'DOI', labelEn: 'DOI', type: 'text' },
      { key: 'url', labelZh: 'URL', labelEn: 'URL', type: 'url' },
      { key: 'is_oa', labelZh: 'Open Access', labelEn: 'Open Access', type: 'boolean' },
      { key: 'abstract', labelZh: '摘要', labelEn: 'Abstract', type: 'textarea', full: true },
      { key: 'reference', labelZh: 'MolluscaBase 引用文本', labelEn: 'MolluscaBase reference', type: 'textarea', full: true }
    ],
    taxonomy: [
      { key: 'name', labelZh: '学名', labelEn: 'Name', type: 'text' },
      { key: 'chinese_name', labelZh: '中文名', labelEn: 'Chinese name', type: 'text' },
      { key: 'level', labelZh: '级别', labelEn: 'Level', type: 'select', options: TAXONOMY_LEVEL_OPTIONS },
      { key: 'type', labelZh: '类型', labelEn: 'Type', type: 'select', options: TAXONOMY_TYPE_OPTIONS },
      { key: 'rank', labelZh: '阶元', labelEn: 'Rank', type: 'text' },
      { key: 'authority', labelZh: '命名人/年份', labelEn: 'Authority', type: 'text' },
      { key: 'status', labelZh: '状态', labelEn: 'Status', type: 'text' },
      { key: 'aphia_id', labelZh: 'MolluscaBase AphiaID', labelEn: 'MolluscaBase AphiaID', type: 'text' },
      { key: 'valid_aphia_id', labelZh: '有效 AphiaID', labelEn: 'Valid AphiaID', type: 'text' },
      { key: 'valid_tax_id', labelZh: '有效名称 TAXid', labelEn: 'Valid TAXid', type: 'text' },
      { key: 'molluscabase_url', labelZh: 'MolluscaBase URL', labelEn: 'MolluscaBase URL', type: 'url', full: true },
      { key: 'lit_id', labelZh: '母级文献（LITid）', labelEn: 'Mother literature (LITid)', type: 'lit_ref', full: true },
      { key: 'parent_tax_id', labelZh: '上一级分类（TAXid）', labelEn: 'Parent taxonomy (TAXid)', type: 'taxon_ref', full: true },
      { key: 'description', labelZh: '描述', labelEn: 'Description', type: 'textarea', full: true }
    ],
    sample: [
      { key: 'tax_id', labelZh: '分类 TAXid', labelEn: 'Taxon TAXid', type: 'text' },
      { key: 'collector', labelZh: '采集者', labelEn: 'Collector', type: 'text' },
      { key: 'latitude', labelZh: '纬度', labelEn: 'Latitude', type: 'number' },
      { key: 'longitude', labelZh: '经度', labelEn: 'Longitude', type: 'number' },
      { key: 'bioproject', labelZh: 'BioProject', labelEn: 'BioProject', type: 'text' },
      { key: 'biosample', labelZh: 'BioSample', labelEn: 'BioSample', type: 'text' },
      { key: 'description', labelZh: '描述', labelEn: 'Description', type: 'textarea', full: true }
    ]
  };

  function nowIso() { return new Date().toISOString(); }

  function splitKey(key) {
    const idx = String(key || '').indexOf(':');
    if (idx === -1) return { dataset: '', id: String(key || '') };
    return { dataset: key.slice(0, idx), id: key.slice(idx + 1) };
  }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function normalizeValue(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }

  function contentStringify(record) {
    const out = {};
    Object.keys(record || {}).forEach((key) => {
      if (META_KEYS.indexOf(key) === -1) out[key] = record[key];
    });
    return stableStringify(out);
  }

  function sha256Hex(text) {
    if (!(window.crypto && window.crypto.subtle)) return Promise.resolve(null);
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then((buf) => {
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }).catch(() => null);
  }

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

  const mixin = {
    data() {
      return {
        curationMode: 'browse',
        curationReady: false,
        curationSubmitOpen: false,
        curationToast: '',
        curationOverlay: { reviews: {}, verifications: {}, edits: {} },
        curationReviewer: { name: '', contact: '' },
        curationFilters: { literature: 'all', taxonomy: 'all', sample: 'all', molecular: 'all', ortholog: 'all', zjxc: 'all' },
        curationBaseVerifications: {},
        curationBaseContributors: {},
        curationBaseHashes: {},
        curationDatasetCounts: {}
      };
    },
    computed: {
      curationOverlayEntryCount() {
        const keys = new Set();
        Object.keys(this.curationOverlay.reviews).forEach((k) => keys.add(k));
        Object.keys(this.curationOverlay.verifications).forEach((k) => keys.add(k));
        Object.keys(this.curationOverlay.edits).forEach((k) => keys.add(k));
        return keys.size;
      },
      curationCounts() {
        const reviews = this.curationOverlay.reviews;
        let approved = 0, unsure = 0, rejected = 0, noted = 0;
        Object.keys(reviews).forEach((key) => {
          const r = reviews[key] || {};
          if (r.decision === 'approved') approved += 1;
          else if (r.decision === 'unsure') unsure += 1;
          else if (r.decision === 'rejected') rejected += 1;
          if (String(r.note || '').trim()) noted += 1;
        });
        const verifications = this.curationOverlay.verifications;
        let verified = 0, unverified = 0;
        Object.keys(verifications).forEach((key) => {
          const sp = splitKey(key);
          const entryMap = this._curationEntries && this._curationEntries[sp.dataset];
          const record = entryMap && entryMap.get(sp.id);
          const info = this.verificationInfo(sp.dataset, sp.id, record);
          if (info.state === 'verified') verified += 1;
          else unverified += 1;
        });
        let editedRecords = 0, editedFields = 0;
        Object.keys(this.curationOverlay.edits).forEach((key) => {
          const fields = (this.curationOverlay.edits[key] && this.curationOverlay.edits[key].fields) || {};
          const n = Object.keys(fields).length;
          if (n) { editedRecords += 1; editedFields += n; }
        });
        return {
          reviewsTotal: Object.keys(reviews).length,
          approved: approved, unsure: unsure, rejected: rejected, noted: noted,
          verificationsTotal: Object.keys(verifications).length,
          verified: verified, unverified: unverified,
          editedRecords: editedRecords, editedFields: editedFields
        };
      },
      curationDatasetStats() {
        const map = {};
        const ensure = (ds) => {
          if (!map[ds]) {
            map[ds] = {
              dataset: ds,
              total: this.curationDatasetCounts[ds] || 0,
              reviews: 0, approved: 0, unsure: 0, rejected: 0,
              verified: 0, edited: 0
            };
          }
          return map[ds];
        };
        Object.keys(this.curationDatasetCounts).forEach(ensure);
        Object.keys(this.curationOverlay.reviews).forEach((key) => {
          const sp = splitKey(key); if (!sp.dataset) return;
          const row = ensure(sp.dataset);
          const r = this.curationOverlay.reviews[key] || {};
          if (r.decision) {
            row.reviews += 1;
            if (r.decision === 'approved') row.approved += 1;
            else if (r.decision === 'unsure') row.unsure += 1;
            else if (r.decision === 'rejected') row.rejected += 1;
          }
        });
        Object.keys(this.curationOverlay.verifications).forEach((key) => {
          const sp = splitKey(key); if (!sp.dataset) return;
          const row = ensure(sp.dataset);
          const entryMap = this._curationEntries && this._curationEntries[sp.dataset];
          const record = entryMap && entryMap.get(sp.id);
          const info = this.verificationInfo(sp.dataset, sp.id, record);
          if (info.state === 'verified') row.verified += 1;
        });
        Object.keys(this.curationOverlay.edits).forEach((key) => {
          const sp = splitKey(key); if (!sp.dataset) return;
          const row = ensure(sp.dataset);
          const fields = (this.curationOverlay.edits[key] && this.curationOverlay.edits[key].fields) || {};
          if (Object.keys(fields).length) row.edited += 1;
        });
        const order = ['literature', 'taxonomy', 'sample', 'molecular', 'ortholog', 'zjxc'];
        return Object.keys(map).sort((a, b) => {
          const ia = order.indexOf(a); const ib = order.indexOf(b);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
        }).map((ds) => map[ds]);
      },
      curationExportFilename() {
        const now = new Date();
        const stamp = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
        const raw = String((this.curationReviewer && this.curationReviewer.name) || '').trim();
        const safe = raw.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24) || 'review';
        return 'dctm-overlay-' + safe + '-' + stamp + '.json';
      },
      curationMailtoHref() {
        const counts = this.curationCounts;
        const name = String((this.curationReviewer && this.curationReviewer.name) || '').trim() || this.L('未署名贡献者', 'Unnamed contributor');
        const contact = String((this.curationReviewer && this.curationReviewer.contact) || '').trim();
        const subject = '[DCTM 审核/维护] ' + name + ' · ' + this.curationOverlayEntryCount + ' 条记录';
        const lines = [
          '您好，',
          '',
          '我参与了 DCTM 主站的审核 / 维护模式，提交内容如下：',
          '- 涉及记录：' + this.curationOverlayEntryCount + ' 条',
          '- 审核决定：' + counts.reviewsTotal + ' 条（通过 ' + counts.approved + ' / 存疑 ' + counts.unsure + ' / 拒绝 ' + counts.rejected + '），含备注 ' + counts.noted + ' 条',
          '- 核验标记：' + counts.verificationsTotal + ' 条（标记已核验 ' + counts.verified + ' / 取消或待复核 ' + counts.unverified + '）',
          '- 字段修改：' + counts.editedRecords + ' 条记录，共 ' + counts.editedFields + ' 个字段'
        ];
        this.curationDatasetStats.forEach((row) => {
          lines.push('- ' + this.datasetLabel(row.dataset) + '：审核 ' + row.reviews + ' / 核验 ' + row.verified + ' / 修改 ' + row.edited + '（共 ' + row.total + '）');
        });
        lines.push('- 贡献者：' + name + (contact ? '（' + contact + '）' : ''));
        lines.push('');
        lines.push('请查收随邮件发送的 overlay JSON 附件（由页面“下载 overlay JSON”生成）。');
        lines.push('如果无法添加附件，也可在页面“复制 JSON”后粘贴到本邮件正文。');
        lines.push('');
        lines.push('—— 来自 DCTM 主站审核 / 维护模式');
        return 'mailto:' + REVIEW_EMAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(lines.join('\r\n'));
      }
    },
    mounted() {
      try {
        const mode = localStorage.getItem(LS_MODE);
        if (['browse', 'review', 'maintain'].indexOf(mode) !== -1) this.curationMode = mode;
      } catch (e) { /* ignore */ }
      this._curationReadyPromise = this.loadCurationState();
    },
    methods: {
      /* ---------- labels & helpers ---------- */

      curationKey(dataset, id) { return String(dataset) + ':' + String(id); },
      datasetLabel(dataset) {
        const pair = DATASET_LABELS[dataset];
        return pair ? this.L(pair[0], pair[1]) : String(dataset || '');
      },
      curationFields(dataset) {
        return FIELD_SCHEMAS[dataset] || [];
      },
      curationDisplayValue(entry, field) {
        if (!entry) return '';
        const val = entry[field.key];
        return val === null || val === undefined ? '' : val;
      },
      reviewLabel(decision) {
        if (decision === 'approved') return this.L('通过', 'Approved');
        if (decision === 'unsure') return this.L('存疑', 'Unsure');
        if (decision === 'rejected') return this.L('拒绝', 'Rejected');
        return this.L('未审核', 'Unreviewed');
      },
      verificationTitleFromInfo(info) {
        if (info.state === 'verified') {
          const who = info.by ? ' · ' + info.by : '';
          const when = info.at ? ' · ' + String(info.at).slice(0, 10) : '';
          const basis = info.basis ? ' · ' + info.basis : '';
          return this.L('★ 已核验', '★ Verified') + who + when + basis;
        }
        if (info.state === 'stale') {
          return this.L('☆ 待复核', '☆ Needs re-check') + (info.staleReason ? ' · ' + info.staleReason : '');
        }
        return this.L('☆ 未核验（维护模式点击可核验）', '☆ Unverified (switch to Maintain mode to verify)');
      },

      /* ---------- state loading / persistence ---------- */

      whenCurationReady() {
        return this._curationReadyPromise || Promise.resolve();
      },
      async loadCurationState() {
        let overlay = null;
        let profile = null;
        try {
          overlay = await idbGet('overlay');
          profile = await idbGet('profile');
        } catch (e) {
          try {
            const raw = localStorage.getItem(LS_OVERLAY_FALLBACK);
            if (raw) overlay = JSON.parse(raw);
            const rawP = localStorage.getItem(LS_PROFILE_FALLBACK);
            if (rawP) profile = JSON.parse(rawP);
          } catch (err) { /* ignore */ }
        }
        if (overlay && typeof overlay === 'object') {
          this.curationOverlay = {
            reviews: overlay.reviews && typeof overlay.reviews === 'object' ? overlay.reviews : {},
            verifications: overlay.verifications && typeof overlay.verifications === 'object' ? overlay.verifications : {},
            edits: overlay.edits && typeof overlay.edits === 'object' ? overlay.edits : {}
          };
        }
        if (profile && typeof profile === 'object') {
          this.curationReviewer = {
            name: typeof profile.name === 'string' ? profile.name : '',
            contact: typeof profile.contact === 'string' ? profile.contact : ''
          };
        }
        this.curationReady = true;
        this.syncAllRegisteredViews();
        return true;
      },
      persistCurationOverlay() {
        if (this._curationPersistTimer) clearTimeout(this._curationPersistTimer);
        this._curationPersistTimer = setTimeout(() => {
          const snapshot = clone(this.curationOverlay);
          idbSet('overlay', snapshot).catch(() => {
            try { localStorage.setItem(LS_OVERLAY_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
          });
        }, 120);
      },
      persistCurationOverlayNow() {
        if (this._curationPersistTimer) clearTimeout(this._curationPersistTimer);
        const snapshot = clone(this.curationOverlay);
        return idbSet('overlay', snapshot).catch(() => {
          try { localStorage.setItem(LS_OVERLAY_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
        });
      },
      persistCurationProfile() {
        if (this._curationProfileTimer) clearTimeout(this._curationProfileTimer);
        this._curationProfileTimer = setTimeout(() => {
          const snapshot = {
            name: String((this.curationReviewer && this.curationReviewer.name) || ''),
            contact: String((this.curationReviewer && this.curationReviewer.contact) || '')
          };
          idbSet('profile', snapshot).catch(() => {
            try { localStorage.setItem(LS_PROFILE_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
          });
        }, 120);
      },

      /* ---------- mode / filters / submit UI ---------- */

      setCurationMode(mode) {
        if (['browse', 'review', 'maintain'].indexOf(mode) === -1) return;
        this.curationMode = mode;
        try { localStorage.setItem(LS_MODE, mode); } catch (e) { /* ignore */ }
      },
      setCurationFilter(dataset, value) {
        this.curationFilters[dataset] = value || 'all';
      },
      openCurationSubmit() { this.curationSubmitOpen = true; },
      closeCurationSubmit() { this.curationSubmitOpen = false; },
      notifyCuration(message) {
        if (typeof this.notify === 'function') { this.notify(message); return; }
        this.curationToast = message;
        if (this._curationToastTimer) clearTimeout(this._curationToastTimer);
        this._curationToastTimer = setTimeout(() => { this.curationToast = ''; }, 2800);
      },

      /* ---------- dataset registration & effective view ---------- */

      registerCurationDataset(dataset, items) {
        if (!this._curationBase) this._curationBase = {};
        if (!this._curationEntries) this._curationEntries = {};
        const baseMap = new Map();
        const entryMap = new Map();
        (items || []).forEach((item) => {
          if (!item || item.id === undefined || item.id === null) return;
          const base = {};
          Object.keys(item).forEach((key) => {
            if (META_KEYS.indexOf(key) === -1) base[key] = item[key];
          });
          baseMap.set(String(item.id), base);
          entryMap.set(String(item.id), item);
        });
        this._curationBase[dataset] = baseMap;
        this._curationEntries[dataset] = entryMap;
        this.curationDatasetCounts[dataset] = (items || []).length;
        this.syncDatasetView(dataset);
        this.refreshCurationHashes();
      },
      syncAllRegisteredViews() {
        if (!this._curationEntries) return;
        Object.keys(this._curationEntries).forEach((dataset) => this.syncDatasetView(dataset));
      },
      syncDatasetView(dataset) {
        const entryMap = this._curationEntries && this._curationEntries[dataset];
        if (!entryMap) return;
        entryMap.forEach((entry, id) => this.syncEntryView(dataset, id));
      },
      syncEntryView(dataset, id) {
        const entryMap = this._curationEntries && this._curationEntries[dataset];
        const baseMap = this._curationBase && this._curationBase[dataset];
        if (!entryMap || !baseMap) return;
        const entry = entryMap.get(String(id));
        const base = baseMap.get(String(id));
        if (!entry || !base) return;
        Object.keys(base).forEach((field) => {
          if (field === 'custom_fields') return;
          entry[field] = base[field];
        });
        const baseCustom = (base.custom_fields && typeof base.custom_fields === 'object') ? base.custom_fields : {};
        const nextCustom = {};
        Object.keys(baseCustom).forEach((key) => { nextCustom[key] = baseCustom[key]; });
        const key = this.curationKey(dataset, id);
        const editsEntry = this.curationOverlay.edits[key];
        const fields = (editsEntry && editsEntry.fields) || {};
        Object.keys(fields).forEach((fieldPath) => {
          const op = fields[fieldPath] || {};
          if (fieldPath.indexOf('custom_fields.') === 0) {
            const ck = fieldPath.slice('custom_fields.'.length);
            if (op.op === 'remove_field') delete nextCustom[ck];
            else nextCustom[ck] = op.op === 'set' ? op.new_value : (op.value !== undefined ? op.value : op.new_value);
          } else if (op.op === 'remove_field') {
            delete entry[fieldPath];
          } else {
            entry[fieldPath] = op.op === 'set' ? op.new_value : (op.value !== undefined ? op.value : op.new_value);
          }
        });
        if (Object.keys(nextCustom).length) entry.custom_fields = nextCustom;
        else delete entry.custom_fields;
      },

      /* ---------- reviews ---------- */

      reviewInfo(dataset, id) {
        return this.curationOverlay.reviews[this.curationKey(dataset, id)] || null;
      },
      reviewDecision(dataset, id) {
        const r = this.reviewInfo(dataset, id);
        return r && r.decision ? r.decision : '';
      },
      reviewNote(dataset, id) {
        const r = this.reviewInfo(dataset, id);
        return r && r.note ? r.note : '';
      },
      setReviewDecision(dataset, id, decision) {
        if (['approved', 'unsure', 'rejected'].indexOf(decision) === -1) return;
        const key = this.curationKey(dataset, id);
        const existing = this.curationOverlay.reviews[key] || { decision: '', note: '', updated_at: '' };
        const next = Object.assign({}, existing, {
          decision: existing.decision === decision ? '' : decision,
          updated_at: nowIso()
        });
        if (!next.decision && !next.note) delete this.curationOverlay.reviews[key];
        else this.curationOverlay.reviews[key] = next;
        this.persistCurationOverlay();
      },
      setReviewNote(dataset, id, note) {
        const key = this.curationKey(dataset, id);
        const existing = this.curationOverlay.reviews[key] || { decision: '', note: '', updated_at: '' };
        const next = Object.assign({}, existing, {
          note: String(note === null || note === undefined ? '' : note),
          updated_at: nowIso()
        });
        if (!next.decision && !next.note) delete this.curationOverlay.reviews[key];
        else this.curationOverlay.reviews[key] = next;
        this.persistCurationOverlay();
      },
      clearReview(dataset, id) {
        delete this.curationOverlay.reviews[this.curationKey(dataset, id)];
        this.persistCurationOverlay();
      },

      /* ---------- verification ---------- */

      verificationInfo(dataset, id, entry) {
        const key = this.curationKey(dataset, id);
        const local = this.curationOverlay.verifications[key] || null;
        const base = this.curationBaseVerifications[key] || null;
        const editsEntry = this.curationOverlay.edits[key];
        const fields = (editsEntry && editsEntry.fields) || {};
        const fieldKeys = Object.keys(fields);
        let lastEditAt = '';
        fieldKeys.forEach((fp) => {
          const at = (fields[fp] && fields[fp].updated_at) || '';
          if (at > lastEditAt) lastEditAt = at;
        });
        const localAt = (local && (local.updated_at || local.at)) || '';
        if (local && local.verified === true) {
          if (lastEditAt && localAt && localAt < lastEditAt) {
            return {
              state: 'stale', verified: false, by: local.by || '', at: localAt,
              basis: local.basis || '', source: 'local',
              staleReason: this.L('本机已修改，需重新核验', 'Edited locally; re-verification needed')
            };
          }
          return {
            state: 'verified', verified: true, by: local.by || '', at: localAt,
            basis: local.basis || '', source: 'local', staleReason: ''
          };
        }
        if (local && local.verified === false) {
          return {
            state: local.stale ? 'stale' : 'unverified', verified: false, by: local.by || '', at: localAt,
            basis: local.basis || '', source: 'local',
            staleReason: local.stale ? this.L('已取消或待复核', 'Withdrawn or needs re-check') : ''
          };
        }
        if (base && base.verified === true) {
          if (fieldKeys.length) {
            return {
              state: 'stale', verified: false, by: base.by || '', at: base.at || '', basis: base.basis || '',
              source: 'base', staleReason: this.L('条目已在本机修改，需重新核验', 'Record edited locally; re-verification needed')
            };
          }
          const hash = this.curationBaseHashes[key];
          if (base.record_hash && hash && hash !== base.record_hash) {
            return {
              state: 'stale', verified: false, by: base.by || '', at: base.at || '', basis: base.basis || '',
              source: 'base', staleReason: this.L('内容与核验时不一致（hash 不匹配）', 'Content differs from verified version (hash mismatch)')
            };
          }
          return {
            state: 'verified', verified: true, by: base.by || '', at: base.at || '', basis: base.basis || '',
            source: 'base', staleReason: ''
          };
        }
        if (base && base.stale) {
          return {
            state: 'stale', verified: false, by: base.by || '', at: base.at || '', basis: base.basis || '',
            source: 'base', staleReason: base.stale_reason || this.L('曾核验，已修改待复核', 'Previously verified; changed and needs re-check')
          };
        }
        return { state: 'unverified', verified: false, by: '', at: '', basis: '', source: '', staleReason: '' };
      },
      toggleVerification(dataset, id, entry) {
        if (this.curationMode !== 'maintain') return;
        const info = this.verificationInfo(dataset, id, entry);
        const key = this.curationKey(dataset, id);
        const now = nowIso();
        if (info.state === 'verified') {
          this.curationOverlay.verifications[key] = {
            verified: false, stale: false, by: info.by || '', updated_at: now, basis: info.basis || ''
          };
        } else {
          this.curationOverlay.verifications[key] = {
            verified: true, stale: false, by: String((this.curationReviewer && this.curationReviewer.name) || ''),
            updated_at: now, basis: info.basis || ''
          };
        }
        this.persistCurationOverlay();
      },
      async loadCurationLedger(baseUrl) {
        const base = baseUrl || '';
        let verifications = {};
        let contributors = {};
        try {
          const [vRes, cRes] = await Promise.all([
            fetch(base + 'verifications.json', { cache: 'no-store' }).catch(() => null),
            fetch(base + 'contributors.json', { cache: 'no-store' }).catch(() => null)
          ]);
          if (vRes && vRes.ok) {
            const v = await vRes.json();
            if (v && v.items && typeof v.items === 'object') verifications = v.items;
          }
          if (cRes && cRes.ok) {
            const c = await cRes.json();
            if (c && c.contributors && typeof c.contributors === 'object') contributors = c.contributors;
          }
        } catch (e) { /* ledger is optional */ }
        this.curationBaseVerifications = verifications;
        this.curationBaseContributors = contributors;
        this.refreshCurationHashes();
      },
      refreshCurationHashes() {
        if (!this._curationBase) return;
        const keys = Object.keys(this.curationBaseVerifications || {});
        keys.forEach((key) => {
          const info = this.curationBaseVerifications[key];
          if (!info || !info.record_hash) return;
          const sp = splitKey(key);
          const baseMap = this._curationBase[sp.dataset];
          const base = baseMap && baseMap.get(sp.id);
          if (!base) return;
          sha256Hex(contentStringify(base)).then((hex) => {
            if (hex) this.curationBaseHashes[key] = 'sha256:' + hex;
          });
        });
      },
      contributorName(contributorId) {
        const c = this.curationBaseContributors && this.curationBaseContributors[contributorId];
        return c && c.name ? c.name : (contributorId || '');
      },

      /* ---------- field edits ---------- */

      isFieldEdited(dataset, id, field) {
        const editsEntry = this.curationOverlay.edits[this.curationKey(dataset, id)];
        return !!(editsEntry && editsEntry.fields && Object.prototype.hasOwnProperty.call(editsEntry.fields, field));
      },
      entryDirtyCount(dataset, id) {
        const editsEntry = this.curationOverlay.edits[this.curationKey(dataset, id)];
        return editsEntry && editsEntry.fields ? Object.keys(editsEntry.fields).length : 0;
      },
      setFieldEdit(dataset, id, field, newValue) {
        if (dataset === 'taxonomy') {
          if (field === 'parent_tax_id') {
            // Only an existing TAXid selected from the picker may be saved as parent.
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            const entryMap = this._curationEntries && this._curationEntries.taxonomy;
            if (!value || !entryMap || !entryMap.has(value) || value === String(id)) return;
          } else if (field === 'lit_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            const litMap = this._curationEntries && this._curationEntries.literature;
            if (!value || !litMap || !litMap.has(value)) return;
          } else if (field === 'level') {
            if (TAXONOMY_LEVEL_OPTIONS.indexOf(String(newValue)) === -1) return;
          } else if (field === 'type') {
            if (TAXONOMY_TYPE_OPTIONS.indexOf(String(newValue)) === -1) return;
          }
        }
        const baseMap = this._curationBase && this._curationBase[dataset];
        const base = baseMap && baseMap.get(String(id));
        if (!base) return;
        const key = this.curationKey(dataset, id);
        const existing = this.curationOverlay.edits[key] || { fields: {} };
        const fields = Object.assign({}, existing.fields || {});
        const baseVal = base[field];
        const same = normalizeValue(baseVal) === normalizeValue(newValue);
        if (same) {
          delete fields[field];
        } else {
          fields[field] = {
            op: 'set',
            old_value: baseVal === undefined ? null : baseVal,
            new_value: newValue,
            updated_at: nowIso()
          };
        }
        if (Object.keys(fields).length) this.curationOverlay.edits[key] = { fields: fields };
        else delete this.curationOverlay.edits[key];
        this.syncEntryView(dataset, id);
        this.persistCurationOverlay();
      },
      clearFieldEdit(dataset, id, field) {
        const key = this.curationKey(dataset, id);
        const existing = this.curationOverlay.edits[key];
        if (!existing || !existing.fields || !Object.prototype.hasOwnProperty.call(existing.fields, field)) return;
        const fields = Object.assign({}, existing.fields);
        delete fields[field];
        if (Object.keys(fields).length) this.curationOverlay.edits[key] = { fields: fields };
        else delete this.curationOverlay.edits[key];
        this.syncEntryView(dataset, id);
        this.persistCurationOverlay();
      },
      resetEntryEdits(dataset, id) {
        const key = this.curationKey(dataset, id);
        if (!this.curationOverlay.edits[key]) return;
        delete this.curationOverlay.edits[key];
        this.syncEntryView(dataset, id);
        this.persistCurationOverlay();
      },

      /* ---------- custom fields ---------- */

      customFieldDefs(dataset, id) {
        const key = this.curationKey(dataset, id);
        const baseMap = this._curationBase && this._curationBase[dataset];
        const base = baseMap && baseMap.get(String(id));
        const baseCustom = (base && base.custom_fields && typeof base.custom_fields === 'object') ? base.custom_fields : {};
        const editsEntry = this.curationOverlay.edits[key];
        const fields = (editsEntry && editsEntry.fields) || {};
        const defs = [];
        const seen = {};
        Object.keys(baseCustom).forEach((ck) => {
          defs.push({
            key: ck, label: ck,
            type: typeof baseCustom[ck] === 'number' ? 'number' : 'text',
            value: baseCustom[ck], baseValue: baseCustom[ck], local: false
          });
          seen[ck] = true;
        });
        Object.keys(fields).forEach((fieldPath) => {
          if (fieldPath.indexOf('custom_fields.') !== 0) return;
          const ck = fieldPath.slice('custom_fields.'.length);
          const op = fields[fieldPath] || {};
          if (op.op === 'remove_field') return;
          const entryDef = {
            key: ck,
            label: op.field_label || (seen[ck] && defs.find((d) => d.key === ck) ? defs.find((d) => d.key === ck).label : ck),
            type: op.field_type || (seen[ck] && defs.find((d) => d.key === ck) ? defs.find((d) => d.key === ck).type : 'text'),
            value: op.op === 'set' ? op.new_value : (op.value !== undefined ? op.value : op.new_value),
            baseValue: Object.prototype.hasOwnProperty.call(baseCustom, ck) ? baseCustom[ck] : undefined,
            local: !Object.prototype.hasOwnProperty.call(baseCustom, ck)
          };
          const idx = defs.findIndex((d) => d.key === ck);
          if (idx === -1) defs.push(entryDef);
          else defs[idx] = entryDef;
        });
        return defs;
      },
      addCustomField(dataset, id, meta) {
        const key = String((meta && meta.key) || '').trim();
        const label = String((meta && meta.label) || '').trim() || key;
        const type = (meta && meta.type) || 'text';
        let value = meta && meta.value !== undefined ? meta.value : '';
        if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(key)) {
          return { ok: false, error: this.L('字段键必须以字母开头，仅含字母、数字、下划线（最多 41 字符）', 'Key must start with a letter and contain letters, digits, underscores (max 41 chars)') };
        }
        const schema = this.curationFields(dataset);
        if (schema.some((f) => f.key === key)) {
          return { ok: false, error: this.L('该字段已存在于内置字段中', 'This key already exists in the built-in schema') };
        }
        const baseMap = this._curationBase && this._curationBase[dataset];
        const base = baseMap && baseMap.get(String(id));
        const baseCustom = (base && base.custom_fields && typeof base.custom_fields === 'object') ? base.custom_fields : {};
        if (Object.prototype.hasOwnProperty.call(baseCustom, key) || this.customFieldDefs(dataset, id).some((d) => d.key === key)) {
          return { ok: false, error: this.L('自定义字段键已存在', 'This custom field key already exists') };
        }
        if (type === 'number' && value !== '' && value !== null && value !== undefined) {
          const n = Number(value);
          if (!Number.isNaN(n)) value = n;
        }
        const keyComposite = this.curationKey(dataset, id);
        const existing = this.curationOverlay.edits[keyComposite] || { fields: {} };
        const fields = Object.assign({}, existing.fields || {});
        fields['custom_fields.' + key] = {
          op: 'add_field',
          old_value: null,
          value: value,
          new_value: value,
          field_type: type,
          field_label: label,
          updated_at: nowIso()
        };
        this.curationOverlay.edits[keyComposite] = { fields: fields };
        this.syncEntryView(dataset, id);
        this.persistCurationOverlay();
        return { ok: true };
      },
      updateCustomFieldValue(dataset, id, fieldKey, newValue) {
        const keyComposite = this.curationKey(dataset, id);
        const editsEntry = this.curationOverlay.edits[keyComposite];
        if (!editsEntry || !editsEntry.fields) return;
        const fieldPath = 'custom_fields.' + fieldKey;
        const prev = editsEntry.fields[fieldPath];
        if (!prev) return;
        const baseMap = this._curationBase && this._curationBase[dataset];
        const base = baseMap && baseMap.get(String(id));
        const baseCustom = (base && base.custom_fields && typeof base.custom_fields === 'object') ? base.custom_fields : {};
        const hasBase = Object.prototype.hasOwnProperty.call(baseCustom, fieldKey);
        const fields = Object.assign({}, editsEntry.fields);
        let value = newValue;
        if (prev.field_type === 'number' && value !== '' && value !== null && value !== undefined) {
          const n = Number(value);
          if (!Number.isNaN(n)) value = n;
        }
        if (hasBase && normalizeValue(baseCustom[fieldKey]) === normalizeValue(value)) {
          delete fields[fieldPath];
        } else if (prev.op === 'add_field') {
          fields[fieldPath] = Object.assign({}, prev, { value: value, new_value: value, updated_at: nowIso() });
        } else {
          fields[fieldPath] = Object.assign({}, prev, { op: 'set', new_value: value, updated_at: nowIso() });
        }
        if (Object.keys(fields).length) this.curationOverlay.edits[keyComposite] = { fields: fields };
        else delete this.curationOverlay.edits[keyComposite];
        this.syncEntryView(dataset, id);
        this.persistCurationOverlay();
      },
      removeCustomField(dataset, id, fieldKey) {
        const keyComposite = this.curationKey(dataset, id);
        const editsEntry = this.curationOverlay.edits[keyComposite];
        const fields = Object.assign({}, (editsEntry && editsEntry.fields) || {});
        const fieldPath = 'custom_fields.' + fieldKey;
        const baseMap = this._curationBase && this._curationBase[dataset];
        const base = baseMap && baseMap.get(String(id));
        const baseCustom = (base && base.custom_fields && typeof base.custom_fields === 'object') ? base.custom_fields : {};
        if (Object.prototype.hasOwnProperty.call(baseCustom, fieldKey)) {
          fields[fieldPath] = { op: 'remove_field', old_value: baseCustom[fieldKey], updated_at: nowIso() };
        } else {
          delete fields[fieldPath];
        }
        if (Object.keys(fields).length) this.curationOverlay.edits[keyComposite] = { fields: fields };
        else delete this.curationOverlay.edits[keyComposite];
        this.syncEntryView(dataset, id);
        this.persistCurationOverlay();
      },

      /* ---------- combined filter ---------- */

      curationFilterMatch(dataset, id, entry) {
        const filter = (this.curationFilters && this.curationFilters[dataset]) || 'all';
        if (filter === 'all') return true;
        const decision = this.reviewDecision(dataset, id);
        if (filter === 'approved' || filter === 'unsure' || filter === 'rejected') return decision === filter;
        if (filter === 'unreviewed') return !decision;
        if (filter === 'edited') return this.entryDirtyCount(dataset, id) > 0;
        const info = this.verificationInfo(dataset, id, entry);
        if (filter === 'verified') return info.state === 'verified';
        if (filter === 'unverified') return info.state === 'unverified';
        if (filter === 'stale') return info.state === 'stale';
        return true;
      },

      /* ---------- export / import / submit ---------- */

      buildCurationPayload() {
        const reviews = [];
        Object.keys(this.curationOverlay.reviews).sort().forEach((key) => {
          const sp = splitKey(key);
          const r = this.curationOverlay.reviews[key] || {};
          reviews.push({ dataset: sp.dataset, id: sp.id, decision: r.decision || '', note: r.note || '', at: r.updated_at || '' });
        });
        const verifications = [];
        Object.keys(this.curationOverlay.verifications).sort().forEach((key) => {
          const sp = splitKey(key);
          const v = this.curationOverlay.verifications[key] || {};
          const entryMap = this._curationEntries && this._curationEntries[sp.dataset];
          const record = entryMap && entryMap.get(sp.id);
          const info = this.verificationInfo(sp.dataset, sp.id, record);
          const effectiveVerified = info.state === 'verified';
          const effectiveStale = info.state === 'stale' && (v.verified === true || v.stale === true);
          verifications.push({
            dataset: sp.dataset, id: sp.id, verified: effectiveVerified, stale: effectiveStale,
            basis: v.basis || '', at: info.at || v.updated_at || v.at || ''
          });
        });
        const edits = [];
        Object.keys(this.curationOverlay.edits).sort().forEach((key) => {
          const sp = splitKey(key);
          const fields = (this.curationOverlay.edits[key] && this.curationOverlay.edits[key].fields) || {};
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
        const counts = {};
        Object.keys(this.curationDatasetCounts || {}).forEach((ds) => { counts[ds] = this.curationDatasetCounts[ds]; });
        return {
          kind: 'dctm-overlay',
          schema_version: 1,
          created_at: nowIso(),
          base: { dataset: 'dctm-main', counts: counts },
          reviewer: {
            name: String((this.curationReviewer && this.curationReviewer.name) || '').trim(),
            contact: String((this.curationReviewer && this.curationReviewer.contact) || '').trim()
          },
          reviews: reviews,
          verifications: verifications,
          edits: edits
        };
      },
      exportCurationOverlay() {
        if (!this.curationOverlayEntryCount) {
          this.notifyCuration(this.L('暂无可导出的审核/修改记录', 'No review or edit records to export'));
          return;
        }
        const payload = this.buildCurationPayload();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = this.curationExportFilename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.notifyCuration(this.L('已导出 overlay JSON；请发送至 ' + REVIEW_EMAIL, 'Exported overlay JSON; please email it to ' + REVIEW_EMAIL));
      },
      copyCurationText(text) {
        const content = String(text == null ? '' : text);
        if (navigator.clipboard && window.isSecureContext) {
          return navigator.clipboard.writeText(content).then(() => true).catch(() => this.fallbackCurationCopy(content));
        }
        return Promise.resolve(this.fallbackCurationCopy(content));
      },
      fallbackCurationCopy(text) {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', 'readonly');
          ta.style.position = 'fixed';
          ta.style.top = '-1000px';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand('copy');
          document.body.removeChild(ta);
          return ok;
        } catch (e) { return false; }
      },
      copyCurationJSON() {
        if (!this.curationOverlayEntryCount) {
          this.notifyCuration(this.L('暂无可复制的记录', 'Nothing to copy'));
          return;
        }
        const text = JSON.stringify(this.buildCurationPayload(), null, 2);
        this.copyCurationText(text).then((ok) => {
          this.notifyCuration(ok
            ? this.L('已复制 overlay JSON，可粘贴到邮件正文', 'Overlay JSON copied; paste it into the email body')
            : this.L('复制失败，请使用“下载 overlay JSON”', 'Copy failed; use “Download overlay JSON” instead'));
        });
      },
      copyCurationEmail() {
        this.copyCurationText(REVIEW_EMAIL).then((ok) => {
          this.notifyCuration(ok
            ? this.L('已复制邮箱地址：' + REVIEW_EMAIL, 'Email address copied: ' + REVIEW_EMAIL)
            : this.L('复制失败，请手动填写：' + REVIEW_EMAIL, 'Copy failed; please type: ' + REVIEW_EMAIL));
        });
      },
      openCurationMail() {
        if (!this.curationOverlayEntryCount) {
          this.notifyCuration(this.L('还没有记录可提交；请先审核或修改条目并导出 JSON', 'No records yet; review or edit entries and export JSON first'));
          return;
        }
        window.location.href = this.curationMailtoHref;
      },
      triggerCurationImport() {
        if (this.$refs.curationImportInput) this.$refs.curationImportInput.click();
      },
      importCurationOverlay(event) {
        const input = event.target;
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || ''));
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid overlay file');
            const reviewsMap = {};
            const verificationsMap = {};
            const editsMap = {};
            let count = 0;
            (Array.isArray(parsed.reviews) ? parsed.reviews : []).forEach((r) => {
              if (!r || !r.dataset || !r.id) return;
              const key = this.curationKey(r.dataset, r.id);
              const decision = ['approved', 'unsure', 'rejected'].indexOf(r.decision) !== -1 ? r.decision : '';
              const note = typeof r.note === 'string' ? r.note : '';
              if (!decision && !note) return;
              reviewsMap[key] = { decision: decision, note: note, updated_at: r.at || nowIso() };
              count += 1;
            });
            (Array.isArray(parsed.verifications) ? parsed.verifications : []).forEach((v) => {
              if (!v || !v.dataset || !v.id) return;
              const key = this.curationKey(v.dataset, v.id);
              verificationsMap[key] = {
                verified: v.verified === true, stale: !!v.stale,
                basis: typeof v.basis === 'string' ? v.basis : '', updated_at: v.at || v.updated_at || nowIso()
              };
              count += 1;
            });
            (Array.isArray(parsed.edits) ? parsed.edits : []).forEach((e) => {
              if (!e || !e.dataset || !e.id || !e.field) return;
              const key = this.curationKey(e.dataset, e.id);
              const op = ['set', 'add_field', 'remove_field'].indexOf(e.op) !== -1 ? e.op : 'set';
              if (!editsMap[key]) editsMap[key] = { fields: {} };
              const fieldOp = {
                op: op,
                old_value: e.old_value === undefined ? null : e.old_value,
                updated_at: e.at || nowIso()
              };
              if (op === 'add_field') {
                fieldOp.value = e.value !== undefined ? e.value : e.new_value;
                fieldOp.new_value = e.new_value !== undefined ? e.new_value : e.value;
                fieldOp.field_type = e.field_type || 'text';
                fieldOp.field_label = e.field_label || '';
              } else if (op === 'remove_field') {
                fieldOp.old_value = e.old_value === undefined ? null : e.old_value;
              } else {
                fieldOp.new_value = e.new_value;
                if (e.field_type) fieldOp.field_type = e.field_type;
                if (e.field_label) fieldOp.field_label = e.field_label;
              }
              editsMap[key].fields[e.field] = fieldOp;
              count += 1;
            });
            if (!count) throw new Error(this.L('没有可识别的审核/修改记录', 'No review/edit records found'));
            if (this.curationOverlayEntryCount && !window.confirm(this.L('导入将替换当前浏览器中的全部审核/修改草稿，继续？', 'Importing will replace all current review/edit drafts in this browser. Continue?'))) {
              return;
            }
            if (parsed.reviewer && typeof parsed.reviewer === 'object') {
              if (!this.curationReviewer.name && typeof parsed.reviewer.name === 'string') this.curationReviewer.name = parsed.reviewer.name;
              if (!this.curationReviewer.contact && typeof parsed.reviewer.contact === 'string') this.curationReviewer.contact = parsed.reviewer.contact;
              this.persistCurationProfile();
            }
            this.curationOverlay = { reviews: reviewsMap, verifications: verificationsMap, edits: editsMap };
            this.syncAllRegisteredViews();
            this.persistCurationOverlayNow();
            this.notifyCuration(this.L('已导入 ' + count + ' 条记录', 'Imported ' + count + ' records'));
          } catch (err) {
            window.alert(this.L('导入失败：', 'Import failed: ') + err.message);
          } finally {
            input.value = '';
          }
        };
        reader.onerror = () => {
          window.alert(this.L('读取文件失败', 'Could not read the file'));
          input.value = '';
        };
        reader.readAsText(file, 'utf-8');
      },
      clearAllCuration() {
        if (!this.curationOverlayEntryCount) {
          this.notifyCuration(this.L('当前没有审核/修改草稿', 'No drafts to clear'));
          return;
        }
        if (!window.confirm(this.L('确定清除当前浏览器中的全部审核、核验和字段修改草稿？已保存到原数据的修改不受影响。', 'Clear all review, verification, and field-edit drafts stored in this browser? Canonical data is unaffected.'))) return;
        this.curationOverlay = { reviews: {}, verifications: {}, edits: {} };
        this.syncAllRegisteredViews();
        this.persistCurationOverlayNow();
        this.notifyCuration(this.L('已清除全部本机草稿', 'Cleared all local drafts'));
      }
    }
  };

  /* ---------- shared Vue components (used by DCTM pages) ---------- */

  const ModeBar = {
    name: 'CurationModeBar',
    computed: {
      mode() { return this.$root.curationMode; },
      count() { return this.$root.curationOverlayEntryCount; }
    },
    template: `
      <div class="curation-topbar">
        <div class="curation-mode-bar">
          <span class="curation-mode-label">{{ $root.L('模式', 'Mode') }}</span>
          <div class="curation-mode-buttons" role="group" :aria-label="$root.L('审核/维护模式', 'Curation mode')">
            <button type="button" :class="{ active: mode === 'browse' }" @click="$root.setCurationMode('browse')">{{ $root.L('浏览', 'Browse') }}</button>
            <button type="button" :class="{ active: mode === 'review' }" @click="$root.setCurationMode('review')">{{ $root.L('审核', 'Review') }}</button>
            <button type="button" :class="{ active: mode === 'maintain' }" @click="$root.setCurationMode('maintain')">{{ $root.L('维护', 'Maintain') }}</button>
          </div>
          <span class="curation-mode-hint" v-if="mode === 'review'">{{ $root.L('审核模式：对条目标记通过 / 存疑 / 拒绝并写备注；不修改原数据。', 'Review mode: mark entries approve / unsure / reject with notes; canonical data is untouched.') }}</span>
          <span class="curation-mode-hint" v-if="mode === 'maintain'">{{ $root.L('维护模式：点击 ☆/★ 核验、编辑字段或添加字段；改动仅保存在本机。', 'Maintenance mode: toggle ☆/★ verification, edit fields or add fields; changes stay local.') }}</span>
          <span class="curation-mode-hint" v-if="mode === 'browse' && count > 0">{{ $root.L('本机有未提交的审核/修改草稿。', 'There are unsubmitted review/edit drafts in this browser.') }}</span>
          <span class="curation-draft-count" v-if="count > 0">{{ $root.L('本机草稿', 'Local drafts') }}: {{ count }}</span>
          <button type="button" class="btn btn-primary btn-sm" v-if="mode !== 'browse' || count > 0" @click="$root.openCurationSubmit()">{{ $root.L('提交审核结果', 'Submit review') }} ({{ count }})</button>
        </div>
      </div>
    `
  };

  const FilterSelect = {
    name: 'CurationFilterSelect',
    props: { dataset: { type: String, required: true } },
    computed: {
      value() { return (this.$root.curationFilters && this.$root.curationFilters[this.dataset]) || 'all'; }
    },
    methods: {
      onChange(event) { this.$root.setCurationFilter(this.dataset, event.target.value); }
    },
    template: `
      <select class="input compact curation-filter-select" :value="value" @change="onChange" :aria-label="$root.L('审核/核验筛选', 'Curation filter')">
        <option value="all">{{ $root.L('全部审核/核验状态', 'All curation states') }}</option>
        <option value="unreviewed">{{ $root.L('未审核', 'Unreviewed') }}</option>
        <option value="approved">{{ $root.L('通过', 'Approved') }}</option>
        <option value="unsure">{{ $root.L('存疑', 'Unsure') }}</option>
        <option value="rejected">{{ $root.L('拒绝', 'Rejected') }}</option>
        <option value="verified">{{ $root.L('★ 已核验', '★ Verified') }}</option>
        <option value="unverified">{{ $root.L('☆ 未核验', '☆ Unverified') }}</option>
        <option value="stale">{{ $root.L('☆ 待复核', '☆ Needs re-check') }}</option>
        <option value="edited">{{ $root.L('有本机修改', 'Locally edited') }}</option>
      </select>
    `
  };

  const Star = {
    name: 'CurationStar',
    props: {
      dataset: { type: String, required: true },
      id: { type: String, required: true },
      entry: { type: Object, default: null }
    },
    computed: {
      info() { return this.$root.verificationInfo(this.dataset, this.id, this.entry); },
      title() { return this.$root.verificationTitleFromInfo(this.info); }
    },
    methods: {
      onClick() { this.$root.toggleVerification(this.dataset, this.id, this.entry); }
    },
    template: `
      <button type="button" class="curation-star" :class="[info.state, { interactive: $root.curationMode === 'maintain' }]" :title="title" :aria-label="title" :disabled="$root.curationMode !== 'maintain'" @click.stop="onClick" @dblclick.stop>
        <span class="star-glyph">{{ info.state === 'verified' ? '★' : '☆' }}</span><span v-if="info.state === 'stale'" class="star-stale-dot"></span>
      </button>
    `
  };

  const CardActions = {
    name: 'CurationCardActions',
    props: {
      dataset: { type: String, required: true },
      id: { type: String, required: true }
    },
    computed: {
      mode() { return this.$root.curationMode; },
      decision() { return this.$root.reviewDecision(this.dataset, this.id); },
      note() { return this.$root.reviewNote(this.dataset, this.id); }
    },
    methods: {
      mark(decision) { this.$root.setReviewDecision(this.dataset, this.id, decision); }
    },
    template: `
      <div class="curation-mini-actions" v-if="mode !== 'browse'" @click.stop @dblclick.stop>
        <button type="button" class="curation-mini-btn approve" :class="{ active: decision === 'approved' }" @click.stop="mark('approved')" :title="$root.L('通过', 'Approved')">✓ {{ $root.L('通过', 'OK') }}</button>
        <button type="button" class="curation-mini-btn unsure" :class="{ active: decision === 'unsure' }" @click.stop="mark('unsure')" :title="$root.L('存疑', 'Unsure')">? {{ $root.L('存疑', 'Unsure') }}</button>
        <button type="button" class="curation-mini-btn reject" :class="{ active: decision === 'rejected' }" @click.stop="mark('rejected')" :title="$root.L('拒绝', 'Rejected')">✗ {{ $root.L('拒绝', 'Reject') }}</button>
        <span v-if="note" class="curation-note-indicator" :title="note">✎</span>
      </div>
    `
  };

  const Panel = {
    name: 'CurationPanel',
    props: {
      dataset: { type: String, required: true },
      entry: { type: Object, required: true }
    },
    data() {
      return {
        showAddField: false,
        newField: { key: '', label: '', type: 'text', value: '' },
        addError: '',
        taxonQuery: '',
        taxonPickerOpen: false,
        litQuery: '',
        litPickerOpen: false
      };
    },
    computed: {
      fields() { return this.$root.curationFields(this.dataset); },
      mode() { return this.$root.curationMode; },
      review() { return this.$root.reviewInfo(this.dataset, this.entry.id); },
      decision() { return this.$root.reviewDecision(this.dataset, this.entry.id); },
      note() { return this.$root.reviewNote(this.dataset, this.entry.id); },
      star() { return this.$root.verificationInfo(this.dataset, this.entry.id, this.entry); },
      starTitle() { return this.$root.verificationTitleFromInfo(this.star); },
      customFields() { return this.$root.customFieldDefs(this.dataset, this.entry.id); },
      dirtyCount() { return this.$root.entryDirtyCount(this.dataset, this.entry.id); },
      parentId() { return this.entry && this.entry.parent_tax_id ? String(this.entry.parent_tax_id) : ''; },
      taxonCatalog() {
        const list = this.$root.taxonomy;
        return Array.isArray(list) ? list : [];
      },
      currentParentTaxon() {
        const pid = this.parentId;
        if (!pid) return null;
        if (this.$root.taxaById && this.$root.taxaById[pid]) return this.$root.taxaById[pid];
        return this.taxonCatalog.find((t) => String(t.id) === pid) || null;
      },
      taxonMatches() {
        const q = String(this.taxonQuery || '').trim().toLowerCase();
        const selfId = this.entry ? String(this.entry.id) : '';
        let list = this.taxonCatalog.filter((t) => t && String(t.id) !== selfId);
        if (q) {
          list = list.filter((t) => {
            const hay = [t.name, t.chinese_name, t.family, t.genus, t.authority, t.level, t.id].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        list = list.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        return list.slice(0, 40);
      },
      litCatalog() {
        const list = this.$root.literature;
        return Array.isArray(list) ? list : [];
      },
      currentLitId() { return this.entry && this.entry.lit_id ? String(this.entry.lit_id) : ''; },
      currentLit() {
        const lid = this.currentLitId;
        if (!lid) return null;
        if (this.$root.litById && this.$root.litById[lid]) return this.$root.litById[lid];
        return this.litCatalog.find((l) => String(l.id) === lid) || null;
      },
      litMatches() {
        const q = String(this.litQuery || '').trim().toLowerCase();
        let list = this.litCatalog.slice();
        if (q) {
          list = list.filter((l) => {
            const hay = [l.id, l.title, l.authors, l.journal, l.year, l.doi].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        list = list.slice().sort((a, b) => String(b.year || '').localeCompare(String(a.year || '')) || String(a.title || '').localeCompare(String(b.title || '')));
        return list.slice(0, 40);
      }
    },
    watch: {
      'entry.id'() {
        this.showAddField = false;
        this.addError = '';
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
        this.litQuery = '';
        this.litPickerOpen = false;
      }
    },
    methods: {
      fieldValue(field) { return this.$root.curationDisplayValue(this.entry, field); },
      booleanSelectValue(field) {
        const v = this.fieldValue(field);
        return v === true || v === 'true' ? 'true' : 'false';
      },
      fieldDirty(field) { return this.$root.isFieldEdited(this.dataset, this.entry.id, field.key); },
      onFieldChange(field, event) {
        let val = event.target.value;
        if (field.type === 'number') {
          if (val === '') val = '';
          else {
            const n = Number(val);
            if (!Number.isNaN(n)) val = n;
          }
        }
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, val);
      },
      onBooleanChange(field, event) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, event.target.value === 'true');
      },
      onSelectChange(field, event) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, event.target.value);
      },
      resetField(field) { this.$root.clearFieldEdit(this.dataset, this.entry.id, field.key); },
      resetEntry() { this.$root.resetEntryEdits(this.dataset, this.entry.id); },
      openTaxonPicker() { this.taxonPickerOpen = true; },
      onTaxonQueryInput() { this.taxonPickerOpen = true; },
      closeTaxonPicker() { this.taxonPickerOpen = false; },
      onTaxonBlur() {
        const self = this;
        setTimeout(function () {
          self.taxonPickerOpen = false;
          self.taxonQuery = '';
        }, 150);
      },
      selectParentTaxon(taxon) {
        if (!taxon || !taxon.id) return;
        this.$root.setFieldEdit('taxonomy', this.entry.id, 'parent_tax_id', taxon.id);
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
      },
      openLitPicker() { this.litPickerOpen = true; },
      onLitQueryInput() { this.litPickerOpen = true; },
      closeLitPicker() { this.litPickerOpen = false; },
      onLitBlur() {
        const self = this;
        setTimeout(function () {
          self.litPickerOpen = false;
          self.litQuery = '';
        }, 150);
      },
      selectLit(lit) {
        if (!lit || !lit.id) return;
        this.$root.setFieldEdit('taxonomy', this.entry.id, 'lit_id', lit.id);
        this.litQuery = '';
        this.litPickerOpen = false;
      },
      onCustomChange(cf, event) { this.$root.updateCustomFieldValue(this.dataset, this.entry.id, cf.key, event.target.value); },
      removeCustom(cf) { this.$root.removeCustomField(this.dataset, this.entry.id, cf.key); },
      submitAddField() {
        const key = String(this.newField.key || '').trim();
        const label = String(this.newField.label || '').trim() || key;
        const type = this.newField.type || 'text';
        let value = this.newField.value;
        if (type === 'number' && value !== '') {
          const n = Number(value);
          if (!Number.isNaN(n)) value = n;
        }
        const res = this.$root.addCustomField(this.dataset, this.entry.id, { key: key, label: label, type: type, value: value });
        if (res && res.ok) {
          this.newField = { key: '', label: '', type: 'text', value: '' };
          this.addError = '';
          this.showAddField = false;
        } else {
          this.addError = (res && res.error) || this.$root.L('添加失败', 'Could not add field');
        }
      }
    },
    template: `
      <div class="curation-panel">
        <div class="curation-panel-head">
          <div class="curation-panel-title">
            <button v-if="mode === 'maintain'" type="button" class="curation-star interactive" :class="star.state" :title="starTitle" :aria-label="starTitle" @click.stop="$root.toggleVerification(dataset, entry.id, entry)">
              <span class="star-glyph">{{ star.state === 'verified' ? '★' : '☆' }}</span><span v-if="star.state === 'stale'" class="star-stale-dot"></span>
            </button>
            <span v-else class="curation-star" :class="star.state" :title="starTitle">
              <span class="star-glyph">{{ star.state === 'verified' ? '★' : '☆' }}</span><span v-if="star.state === 'stale'" class="star-stale-dot"></span>
            </span>
            <span class="curation-star-label">{{ star.state === 'verified' ? $root.L('已核验', 'Verified') : (star.state === 'stale' ? $root.L('待复核', 'Needs re-check') : $root.L('未核验', 'Unverified')) }}</span>
            <span v-if="star.by && star.state === 'verified'" class="curation-star-meta">· {{ star.by }}<span v-if="star.at"> · {{ String(star.at).slice(0, 10) }}</span></span>
          </div>
          <div class="curation-panel-badges">
            <span v-if="decision" class="curation-review-badge" :class="decision">{{ $root.reviewLabel(decision) }}</span>
            <span v-if="dirtyCount" class="curation-dirty-badge">{{ $root.L('本机修改', 'Local edits') }} {{ dirtyCount }}</span>
          </div>
        </div>

        <div v-if="mode !== 'browse'" class="curation-review-controls">
          <div class="curation-review-row">
            <button type="button" class="curation-review-btn approve" :class="{ active: decision === 'approved' }" @click.stop="$root.setReviewDecision(dataset, entry.id, 'approved')">✓ {{ $root.L('通过', 'Approve') }}</button>
            <button type="button" class="curation-review-btn unsure" :class="{ active: decision === 'unsure' }" @click.stop="$root.setReviewDecision(dataset, entry.id, 'unsure')">? {{ $root.L('存疑', 'Unsure') }}</button>
            <button type="button" class="curation-review-btn reject" :class="{ active: decision === 'rejected' }" @click.stop="$root.setReviewDecision(dataset, entry.id, 'rejected')">✗ {{ $root.L('拒绝', 'Reject') }}</button>
            <button type="button" class="curation-review-btn clear" :disabled="!review" @click.stop="$root.clearReview(dataset, entry.id)">{{ $root.L('清除', 'Clear') }}</button>
          </div>
          <textarea class="input curation-note" rows="2" :value="note" @input="$root.setReviewNote(dataset, entry.id, $event.target.value)" :placeholder="$root.L('审核备注（仅保存在本机浏览器）', 'Review note (stored in this browser only)')"></textarea>
        </div>

        <div v-if="mode === 'maintain'" class="curation-maintain">
          <div class="curation-section-head">
            <h4>{{ $root.L('编辑字段', 'Edit fields') }}</h4>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="dirtyCount === 0" @click.stop="resetEntry">{{ $root.L('重置本条目修改', 'Reset entry edits') }}</button>
          </div>
          <div class="curation-fields">
            <div class="curation-field" v-for="field in fields" :key="field.key" :class="{ dirty: fieldDirty(field), full: field.full }">
              <div class="curation-field-label">
                <label>{{ $root.L(field.labelZh, field.labelEn) }}</label>
                <button v-if="fieldDirty(field)" type="button" class="curation-reset-field" @click.stop="resetField(field)">{{ $root.L('还原', 'Reset') }}</button>
                <span v-if="fieldDirty(field)" class="curation-dirty-dot" :title="$root.L('本机已修改', 'Edited locally')"></span>
              </div>
              <textarea v-if="field.type === 'textarea'" class="input curation-input" :value="fieldValue(field)" @change="onFieldChange(field, $event)"></textarea>
              <select v-else-if="field.type === 'boolean'" class="input curation-input" :value="booleanSelectValue(field)" @change="onBooleanChange(field, $event)">
                <option value="true">{{ $root.L('是', 'Yes') }}</option>
                <option value="false">{{ $root.L('否', 'No') }}</option>
              </select>
              <select v-else-if="field.type === 'select'" class="input curation-input" :value="fieldValue(field)" @change="onSelectChange(field, $event)">
                <option v-if="field.options.indexOf(fieldValue(field)) === -1" :value="fieldValue(field)">{{ fieldValue(field) ? fieldValue(field) + ' (' + $root.L('当前值', 'current') + ')' : $root.L('请选择...', 'Select...') }}</option>
                <option v-for="opt in field.options" :key="opt" :value="opt">{{ opt }}</option>
              </select>
              <div v-else-if="field.type === 'lit_ref'" class="curation-taxon-picker">
                <input
                  class="input curation-input"
                  type="text"
                  v-model="litQuery"
                  autocomplete="off"
                  @focus="openLitPicker"
                  @input="onLitQueryInput"
                  @keydown.esc="closeLitPicker"
                  @blur="onLitBlur"
                  :placeholder="$root.L('输入题名 / 作者 / 年份 / LITid 搜索并点选...', 'Type title / authors / year / LITid to search and select...')"
                >
                <div v-if="litPickerOpen" class="curation-taxon-menu" role="listbox">
                  <button
                    type="button"
                    class="curation-taxon-option"
                    v-for="l in litMatches"
                    :key="l.id"
                    @mousedown.prevent="selectLit(l)"
                  >
                    <span class="curation-lit-title">{{ l.title || l.id }}</span>
                    <span class="curation-taxon-meta">{{ [l.authors, l.journal, l.year, l.id].filter(Boolean).join(' · ') }}</span>
                  </button>
                  <div v-if="litMatches.length === 0" class="curation-taxon-empty">{{ $root.L('没有匹配的 LITid', 'No matching LITid') }}</div>
                </div>
                <div class="curation-taxon-current">
                  <span class="curation-taxon-current-label">{{ $root.L('当前母级文献', 'Current mother literature') }}:</span>
                  <template v-if="currentLit"><strong class="curation-lit-current-title">{{ currentLit.title }}</strong> <span class="lit-id-code">{{ currentLit.id }}</span></template>
                  <span v-else-if="currentLitId" class="lit-id-code">{{ currentLitId }}</span>
                  <span v-else class="form-hint">{{ $root.L('未设置', 'Not set') }}</span>
                </div>
                <p class="form-hint">{{ $root.L('键入仅用于筛选；只有点选带 LITid 的选项才会保存修改。', 'Typing only filters; changes are saved only when a LITid option is clicked.') }}</p>
              </div>
              <div v-else-if="field.type === 'taxon_ref'" class="curation-taxon-picker">
                <input
                  class="input curation-input"
                  type="text"
                  v-model="taxonQuery"
                  autocomplete="off"
                  @focus="openTaxonPicker"
                  @input="onTaxonQueryInput"
                  @keydown.esc="closeTaxonPicker"
                  @blur="onTaxonBlur"
                  :placeholder="$root.L('输入学名 / 中文名 / TAXid 搜索并点选...', 'Type name / Chinese name / TAXid to search and select...')"
                >
                <div v-if="taxonPickerOpen" class="curation-taxon-menu" role="listbox">
                  <button
                    type="button"
                    class="curation-taxon-option"
                    v-for="t in taxonMatches"
                    :key="t.id"
                    @mousedown.prevent="selectParentTaxon(t)"
                  >
                    <span class="curation-taxon-name">{{ t.name }}</span><span v-if="t.chinese_name" class="curation-taxon-zh"> · {{ t.chinese_name }}</span>
                    <span class="curation-taxon-meta">{{ t.level || '' }}<span v-if="t.family"> · {{ t.family }}</span> · {{ t.id }}</span>
                  </button>
                  <div v-if="taxonMatches.length === 0" class="curation-taxon-empty">{{ $root.L('没有匹配的 TAXid', 'No matching TAXid') }}</div>
                </div>
                <div class="curation-taxon-current">
                  <span class="curation-taxon-current-label">{{ $root.L('当前上级', 'Current parent') }}:</span>
                  <template v-if="currentParentTaxon"><strong>{{ currentParentTaxon.name }}</strong> <span class="lit-id-code">{{ currentParentTaxon.id }}</span></template>
                  <span v-else-if="parentId" class="lit-id-code">{{ parentId }}</span>
                  <span v-else class="form-hint">{{ $root.L('未设置', 'Not set') }}</span>
                </div>
                <p class="form-hint">{{ $root.L('键入仅用于筛选；只有点选带 TAXid 的选项才会保存修改。', 'Typing only filters; changes are saved only when a TAXid option is clicked.') }}</p>
              </div>
              <input v-else class="input curation-input" :type="field.type === 'number' ? 'number' : (field.type === 'url' ? 'url' : 'text')" :value="fieldValue(field)" @change="onFieldChange(field, $event)">
            </div>
          </div>

          <div class="curation-custom-section">
            <div class="curation-section-head">
              <h4>{{ $root.L('自定义字段', 'Custom fields') }}</h4>
              <button type="button" class="btn btn-ghost btn-sm" @click.stop="showAddField = !showAddField">{{ $root.L('+ 添加字段', '+ Add field') }}</button>
            </div>
            <p v-if="customFields.length === 0" class="form-hint">{{ $root.L('暂无自定义字段。可添加扩展字段，导出后由维护者合并到正式数据。', 'No custom fields yet. Add extension fields; they can be merged into canonical data after export.') }}</p>
            <div class="curation-field" v-for="cf in customFields" :key="cf.key" :class="{ dirty: cf.local }">
              <div class="curation-field-label">
                <label>{{ cf.label }} <span class="curation-cf-key">{{ cf.key }}</span></label>
                <span v-if="cf.local" class="tag sm">{{ $root.L('本机新增', 'Local') }}</span>
                <button type="button" class="curation-reset-field" @click.stop="removeCustom(cf)">{{ $root.L('删除', 'Remove') }}</button>
              </div>
              <textarea v-if="cf.type === 'textarea'" class="input curation-input" :value="cf.value" @change="onCustomChange(cf, $event)"></textarea>
              <input v-else class="input curation-input" :type="cf.type === 'number' ? 'number' : (cf.type === 'url' ? 'url' : 'text')" :value="cf.value" @change="onCustomChange(cf, $event)">
            </div>
            <div v-if="showAddField" class="curation-add-field">
              <div class="curation-add-field-grid">
                <div class="field">
                  <label>{{ $root.L('字段键（英文）', 'Field key') }}</label>
                  <input class="input" type="text" v-model="newField.key" :placeholder="$root.L('例如 ecology_note', 'e.g. ecology_note')" maxlength="41">
                </div>
                <div class="field">
                  <label>{{ $root.L('显示标签', 'Label') }}</label>
                  <input class="input" type="text" v-model="newField.label" :placeholder="$root.L('例如 生态备注', 'e.g. Ecology note')" maxlength="60">
                </div>
                <div class="field">
                  <label>{{ $root.L('类型', 'Type') }}</label>
                  <select class="input" v-model="newField.type">
                    <option value="text">text</option>
                    <option value="textarea">textarea</option>
                    <option value="number">number</option>
                    <option value="url">url</option>
                  </select>
                </div>
                <div class="field">
                  <label>{{ $root.L('值', 'Value') }}</label>
                  <input class="input" :type="newField.type === 'number' ? 'number' : 'text'" v-model="newField.value">
                </div>
              </div>
              <p v-if="addError" class="curation-add-error">{{ addError }}</p>
              <div class="curation-add-actions">
                <button type="button" class="btn btn-primary btn-sm" @click.stop="submitAddField">{{ $root.L('添加字段', 'Add field') }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click.stop="showAddField = false; addError = ''">{{ $root.L('取消', 'Cancel') }}</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `
  };

  window.DctmCuration = {
    REVIEW_EMAIL: REVIEW_EMAIL,
    FIELD_SCHEMAS: FIELD_SCHEMAS,
    DATASET_LABELS: DATASET_LABELS,
    stableStringify: stableStringify,
    contentStringify: contentStringify,
    mixin: mixin,
    components: {
      'curation-mode-bar': ModeBar,
      'curation-filter-select': FilterSelect,
      'curation-star': Star,
      'curation-card-actions': CardActions,
      'curation-panel': Panel
    }
  };
})();

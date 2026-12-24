/* DCTM "我的 / Me" page: local overlay diff viewer + local PDF library. */
(function () {
  'use strict';

  const META_KEYS = ['contributors', 'provenance', 'verification', 'verifications'];
  const DATASET_ORDER = ['literature', 'taxonomy', 'sample', 'molecular', 'taxonomist', 'institution', 'ortholog', 'zjxc'];
  const DATASET_LABELS = {
    literature: ['文献 LITid', 'Literature LITid'],
    taxonomy: ['分类 TAXid', 'Taxa TAXid'],
    sample: ['样本 SMPid', 'Specimen SMPid'],
    molecular: ['分子资源', 'Molecular'],
    taxonomist: ['分类学家', 'Taxonomist'],
    institution: ['收藏机构', 'Institution'],
    ortholog: ['同源基因', 'Ortholog'],
    zjxc: ['ZJXC 标本', 'ZJXC specimen']
  };
  const FIELD_LABELS = {
    title: ['题名', 'Title'],
    authors: ['作者', 'Authors'],
    journal: ['期刊', 'Journal'],
    year: ['年份', 'Year'],
    volume: ['卷', 'Volume'],
    issue: ['期', 'Issue'],
    pages: ['页码范围', 'Pages'],
    article_number: ['文章编号', 'Article number'],
    doi: ['DOI', 'DOI'],
    url: ['URL', 'URL'],
    zoobank: ['ZooBank LSID', 'ZooBank LSID'],
    abstract: ['摘要', 'Abstract'],
    reference: ['MolluscaBase 引用文本（已弃用）', 'MolluscaBase reference (deprecated)'],
    is_oa: ['开放获取', 'Open access'],
    name: ['学名', 'Scientific name'],
    chinese_name: ['中文名', 'Chinese name'],
    level: ['级别', 'Level'],
    type: ['类型', 'Type'],
    authority: ['命名人', 'Authority'],
    status: ['状态', 'Status'],
    parent_tax_id: ['上一级分类 TAXid', 'Parent TAXid'],
    inherited_tax_id: ['继承 / 旧名 TAXid', 'Inherited / old-name TAXid'],
    valid_tax_id: ['指定新分类 TAXid', 'Designated new taxon TAXid'],
    verbatim_old_name: ['旧名原文', 'Verbatim old name'],
    type_species_mode: ['属模式种指定方式', 'Type species mode'],
    type_species_id: ['模式种 TAXid', 'Type species TAXid'],
    family: ['科', 'Family'],
    genus: ['属', 'Genus'],
    rank: ['等级', 'Rank'],
    lit_id: ['文献 LITid', 'Literature LITid'],
    lit_ids: ['文献 LITid 列表', 'Literature LITids'],
    description: ['描述', 'Description'],
    original_description: ['原始描述', 'Original description'],
    distribution: ['分布（仅文字）', 'Distribution (text)'],
    tax_id: ['分类 TAXid', 'Taxon TAXid'],
    country: ['国家', 'Country'],
    province: ['省 / 自治区 / 直辖市', 'Province / region'],
    verbatim_locality: ['原始采集地点描述', 'Original locality'],
    voucher: ['凭证标本', 'Voucher'],
    type_status: ['模式状态', 'Type status'],
    collector: ['采集者', 'Collector'],
    latitude: ['纬度', 'Latitude'],
    longitude: ['经度', 'Longitude'],
    altitude: ['海拔', 'Altitude'],
    bioproject: ['BioProject', 'BioProject'],
    biosample: ['BioSample', 'BioSample'],
    images: ['图片链接', 'Image URLs'],
    accession: ['Accession', 'Accession'],
    database: ['数据库', 'Database'],
    markers: ['Markers', 'Markers'],
    smp_ids: ['关联 SMPid', 'Linked SMPid'],
    notes: ['备注', 'Notes'],
    full_name: ['全名', 'Full name'],
    aliases: ['别名', 'Aliases'],
    orcid: ['ORCID', 'ORCID'],
    abbreviation: ['缩写', 'Abbreviation'],
    name_en: ['英文名', 'English name'],
    kind: ['类别', 'Kind'],
    address: ['地址', 'Address'],
    website: ['网站', 'Website'],
    email: ['邮箱', 'Email'],
    phone: ['电话', 'Phone'],
    code: ['代码', 'Code'],
    full_name_en: ['英文全名', 'Full name (EN)'],
    notes_en: ['英文备注', 'Notes (EN)'],
    markers_list: ['Markers 列表', 'Markers list'],
    genetic_compartments: ['遗传区室', 'Genetic compartments']
  };

  function isEnLang() {
    try { return localStorage.getItem('gts-site-lang') === 'en'; } catch (e) { return false; }
  }

  function splitKey(key) {
    const s = String(key || '');
    const idx = s.indexOf(':');
    if (idx === -1) return { dataset: '', id: s };
    return { dataset: s.slice(0, idx), id: s.slice(idx + 1) };
  }

  function formatValue(value, L) {
    if (value === undefined || value === null || value === '') {
      return L('（空）', '(empty)');
    }
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (Array.isArray(value)) {
      if (!value.length) return L('（空）', '(empty)');
      if (value.every(function (v) { return typeof v !== 'object' || v === null; })) {
        return value.map(function (v) { return String(v); }).join('\n');
      }
      try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
    }
    if (typeof value === 'object') {
      try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
    }
    return String(value);
  }

  function fieldLabel(fieldPath, op, L) {
    const fp = String(fieldPath || '');
    if (fp.indexOf('custom_fields.') === 0) {
      const custom = (op && op.field_label) || fp.slice('custom_fields.'.length);
      return custom + L('（自定义字段）', ' (custom field)');
    }
    const hit = FIELD_LABELS[fp];
    if (hit) return L(hit[0], hit[1]);
    return fp;
  }

  function decisionLabel(decision, L) {
    if (decision === 'approved') return L('通过 (approved)', 'Approved');
    if (decision === 'unsure') return L('存疑 (unsure)', 'Unsure');
    if (decision === 'rejected') return L('拒绝 (rejected)', 'Rejected');
    return String(decision || '');
  }

  function datasetLabel(dataset, L) {
    const pair = DATASET_LABELS[dataset];
    return pair ? L(pair[0], pair[1]) : String(dataset || '');
  }

  function getPath(obj, path) {
    if (!obj || !path) return undefined;
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length; i += 1) {
      if (cur === null || cur === undefined) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function recordDisplayName(dataset, record, id, taxonById, L) {
    if (!record) return '';
    if (dataset === 'taxonomy') {
      const name = record.name || '';
      const zh = record.chinese_name ? ' · ' + record.chinese_name : '';
      return (name || zh ? name + zh : '') || id;
    }
    if (dataset === 'literature') return record.title || id;
    if (dataset === 'sample') {
      let out = id;
      if (record.taxon_id && taxonById && taxonById[record.taxon_id]) {
        const t = taxonById[record.taxon_id];
        out += ' · ' + (t.name || record.taxon_id);
      }
      if (record.collector) out += ' · ' + record.collector;
      return out;
    }
    if (dataset === 'molecular') return record.title || record.accession || id;
    if (dataset === 'taxonomist') return record.name || record.full_name || id;
    if (dataset === 'institution') {
      const abbr = record.abbreviation || '';
      const name = record.name || record.name_en || '';
      return [abbr, name].filter(Boolean).join(' · ') || id;
    }
    if (dataset === 'ortholog') return record.abbreviation || record.full_name || id;
    if (dataset === 'zjxc') return [record.number, record.species].filter(Boolean).join(' · ') || id;
    return record.name || record.title || id;
  }

  function buildGroups(overlay, maps, L) {
    const src = overlay || {};
    const groups = {};
    const taxonById = (maps && maps.taxonomy) || {};

    function ensure(dataset, id) {
      const key = dataset + '|' + id;
      if (!groups[key]) {
        groups[key] = {
          key: key,
          dataset: dataset,
          id: id,
          items: [],
          creationRecord: null,
          editFields: {}
        };
      }
      return groups[key];
    }

    Object.keys(src.edits || {}).forEach(function (key) {
      const sp = splitKey(key);
      if (!sp.dataset || !sp.id) return;
      const entry = src.edits[key] || {};
      const fields = entry.fields || {};
      const g = ensure(sp.dataset, sp.id);
      Object.keys(fields).sort().forEach(function (fp) {
        const op = fields[fp] || {};
        const opName = op.op || 'set';
        const label = fieldLabel(fp, op, L);
        const rec = (maps && maps[sp.dataset] && maps[sp.dataset][sp.id]) || null;
        let oldVal;
        let newVal;
        if (opName === 'add_field') {
          oldVal = undefined;
          newVal = op.value !== undefined ? op.value : op.new_value;
        } else if (opName === 'remove_field') {
          oldVal = op.old_value !== undefined ? op.old_value : getPath(rec, fp);
          newVal = undefined;
        } else {
          oldVal = op.old_value !== undefined ? op.old_value : getPath(rec, fp);
          newVal = op.new_value;
        }
        g.editFields[fp] = op;
        g.items.push({
          kind: 'edit',
          label: label,
          oldText: formatValue(oldVal, L),
          newText: opName === 'remove_field' ? L('（已移除）', '(removed)') : formatValue(newVal, L)
        });
      });
    });

    Object.keys(src.reviews || {}).forEach(function (key) {
      const sp = splitKey(key);
      if (!sp.dataset || !sp.id) return;
      const r = src.reviews[key] || {};
      if (!r.decision && !r.note) return;
      const g = ensure(sp.dataset, sp.id);
      if (r.decision) {
        g.items.push({
          kind: 'review',
          label: L('审核决定', 'Review decision'),
          oldText: L('（未标注）', '(none)'),
          newText: decisionLabel(r.decision, L)
        });
      }
      if (r.note) {
        g.items.push({
          kind: 'review',
          label: L('审核备注', 'Review note'),
          oldText: formatValue(undefined, L),
          newText: String(r.note)
        });
      }
    });

    Object.keys(src.verifications || {}).forEach(function (key) {
      const sp = splitKey(key);
      if (!sp.dataset || !sp.id) return;
      const v = src.verifications[key] || {};
      const g = ensure(sp.dataset, sp.id);
      const wasVerified = v.verified === true;
      let newText = wasVerified ? L('★ 已核验', '★ Verified') : L('☆ 未核验', '☆ Unverified');
      if (v.stale) newText = L('☆ 待复核 / 本机修改', '☆ Stale / locally edited');
      if (v.basis) newText += L('（依据：', ' (basis: ') + String(v.basis) + L('）', ')');
      g.items.push({
        kind: 'verify',
        label: L('核验状态', 'Verification'),
        oldText: wasVerified ? L('☆ 未核验', '☆ Unverified') : L('★ 已核验', '★ Verified'),
        newText: newText
      });
    });

    Object.keys(src.creations || {}).forEach(function (key) {
      const sp = splitKey(key);
      if (!sp.dataset || !sp.id) return;
      const c = src.creations[key] || {};
      const rec = c.record || {};
      const g = ensure(sp.dataset, sp.id);
      g.creationRecord = rec;
      let added = 0;
      Object.keys(rec).forEach(function (field) {
        if (META_KEYS.indexOf(field) !== -1) return;
        const val = rec[field];
        if (val === undefined || val === null || val === '') return;
        if (Array.isArray(val) && !val.length) return;
        added += 1;
        g.items.push({
          kind: 'create',
          label: fieldLabel(field, {}, L),
          oldText: formatValue(undefined, L),
          newText: formatValue(val, L)
        });
      });
      if (!added) {
        g.items.push({
          kind: 'create',
          label: L('新建记录', 'New record'),
          oldText: formatValue(undefined, L),
          newText: formatValue(rec, L)
        });
      }
    });

    Object.keys(src.deletions || {}).forEach(function (key) {
      const sp = splitKey(key);
      if (!sp.dataset || !sp.id) return;
      const g = ensure(sp.dataset, sp.id);
      const rec = (maps && maps[sp.dataset] && maps[sp.dataset][sp.id]) || null;
      const title = recordDisplayName(sp.dataset, rec, sp.id, taxonById, L) || sp.id;
      g.items.push({
        kind: 'delete',
        label: L('删除记录', 'Delete record'),
        oldText: title,
        newText: L('已标记删除', 'Marked for deletion')
      });
    });

    const out = Object.keys(groups).map(function (key) {
      const g = groups[key];
      const rec = (maps && maps[g.dataset] && maps[g.dataset][g.id]) || g.creationRecord || null;
      let title = recordDisplayName(g.dataset, rec, g.id, taxonById, L);
      if (!title) {
        if (g.editFields.title) title = String(g.editFields.title.new_value || g.editFields.title.old_value || '');
        else if (g.editFields.name) title = String(g.editFields.name.new_value || g.editFields.name.old_value || '');
      }
      if (!title) title = g.id;
      const kinds = [];
      g.items.forEach(function (item) {
        if (kinds.indexOf(item.kind) === -1) kinds.push(item.kind);
      });
      return {
        key: g.key,
        dataset: g.dataset,
        id: g.id,
        title: title,
        items: g.items,
        kinds: kinds
      };
    });

    out.sort(function (a, b) {
      const ia = DATASET_ORDER.indexOf(a.dataset);
      const ib = DATASET_ORDER.indexOf(b.dataset);
      const da = ia === -1 ? 99 : ia;
      const db = ib === -1 ? 99 : ib;
      if (da !== db) return da - db;
      return String(a.title || a.id).localeCompare(String(b.title || b.id));
    });
    return out;
  }

  function mapById(list) {
    const out = {};
    (Array.isArray(list) ? list : []).forEach(function (rec) {
      if (rec && rec.id) out[String(rec.id)] = rec;
    });
    return out;
  }

  function emptyHotStatus() {
    return {
      supported: false,
      appVersion: '',
      appVersionCode: 0,
      bundledVersion: '',
      activeVersion: '',
      webVersion: '',
      hotActive: false,
      state: 'unsupported',
      busy: false,
      error: '',
      requiresAppUpdate: false,
      minAppVersionCode: 0,
      lastCheckAt: '',
      updatedAt: '',
      downloadPercent: -1,
      needsReload: false
    };
  }

  Site.mount({
    pageTitle: { zh: '我的 · DCTM', en: 'Me · DCTM' },
    data() {
      return {
        loading: true,
        loadError: '',
        overlay: { reviews: {}, verifications: {}, edits: {}, creations: {}, deletions: {} },
        canonical: { taxonomy: [], literature: [], sample: [], taxonomists: [], institutions: [], molecular: [] },
        filterType: 'all',
        pdfs: [],
        pdfLoading: false,
        pdfError: '',
        focusPdfId: '',
        renameOpen: false,
        renameTarget: null,
        renameValue: '',
        toast: '',
        profileName: '',
        profileContact: '',
        profileOrcid: '',
        profileSavedAt: '',
        changesOpen: true,
        pdfOpen: true,
        hotOpen: true,
        hotStatus: emptyHotStatus(),
        hotAutoCheck: true
      };
    },
    computed: {
      orcidValid() {
        if (!this.profileOrcid || !this.profileOrcid.trim()) return true;
        if (!window.DctmProfile) return true;
        return window.DctmProfile.isValidOrcid(this.profileOrcid);
      },
      canonicalMaps() {
        const c = this.canonical || {};
        return {
          taxonomy: mapById(c.taxonomy),
          literature: mapById(c.literature),
          sample: mapById(c.sample),
          taxonomists: mapById(c.taxonomists),
          institutions: mapById(c.institutions),
          molecular: mapById(c.molecular)
        };
      },
      groups() {
        return buildGroups(this.overlay, this.canonicalMaps, this.L);
      },
      typeCounts() {
        const defs = [
          { kind: 'edit', zh: '字段修改', en: 'Edits' },
          { kind: 'review', zh: '审核', en: 'Reviews' },
          { kind: 'verify', zh: '核验', en: 'Verifications' },
          { kind: 'create', zh: '新建', en: 'Creations' },
          { kind: 'delete', zh: '删除', en: 'Deletions' }
        ];
        const counts = {};
        this.groups.forEach(function (g) {
          g.items.forEach(function (item) { counts[item.kind] = (counts[item.kind] || 0) + 1; });
        });
        return defs.filter(function (d) { return counts[d.kind] > 0; }).map(function (d) {
          return { kind: d.kind, label: this.L(d.zh, d.en), count: counts[d.kind] || 0 };
        }, this);
      },
      totalChangeItems() {
        let n = 0;
        this.groups.forEach(function (g) { n += g.items.length; });
        return n;
      },
      visibleGroups() {
        const ft = this.filterType;
        const out = [];
        this.groups.forEach(function (g) {
          const items = ft === 'all' ? g.items : g.items.filter(function (item) { return item.kind === ft; });
          if (!items.length) return;
          out.push(Object.assign({}, g, { filteredItems: items }));
        });
        return out;
      },
      overlayEntryCount() {
        const o = this.overlay || {};
        return Object.keys(o.reviews || {}).length + Object.keys(o.verifications || {}).length +
          Object.keys(o.edits || {}).length + Object.keys(o.creations || {}).length +
          Object.keys(o.deletions || {}).length;
      },
      hotHeadLabel() {
        const h = this.hotStatus || {};
        if (!h.supported) return this.L('仅 Android 应用', 'Android app only');
        if (h.busy) return this.L('更新中…', 'Updating…');
        if (h.needsReload) return this.L('已就绪 · 需刷新', 'Ready · reload');
        return (h.webVersion || h.bundledVersion || this.L('未检查', 'Not checked'));
      },
      hotStatusText() {
        if (window.DctmHotUpdate && typeof window.DctmHotUpdate.stateText === 'function') {
          return window.DctmHotUpdate.stateText(this.hotStatus, isEnLang() ? 'en' : 'zh');
        }
        return this.L('热更新仅在 Android 应用内可用', 'Hot updates are available in the Android app only');
      }
    },
    mounted() {
      try {
        const pref = localStorage.getItem('dctm-me-panels-v1');
        if (pref) {
          const parsed = JSON.parse(pref);
          if (typeof parsed.changesOpen === 'boolean') this.changesOpen = parsed.changesOpen;
          if (typeof parsed.pdfOpen === 'boolean') this.pdfOpen = parsed.pdfOpen;
          if (typeof parsed.hotOpen === 'boolean') this.hotOpen = parsed.hotOpen;
        }
      } catch (e) { /* ignore */ }
      if (window.DctmHotUpdate) {
        this.hotStatus = Object.assign(emptyHotStatus(), window.DctmHotUpdate.getStatus());
        this.hotAutoCheck = window.DctmHotUpdate.getAutoCheck ? window.DctmHotUpdate.getAutoCheck() : true;
      }
      this._onHotChange = (ev) => {
        const detail = ev && ev.detail ? ev.detail : (window.DctmHotUpdate ? window.DctmHotUpdate.getStatus() : null);
        this.hotStatus = Object.assign(emptyHotStatus(), detail || {});
      };
      window.addEventListener('dctm-hotupdate:change', this._onHotChange);
      this._onProfileChange = (ev) => {
        const p = ev && ev.detail ? ev.detail : (window.DctmProfile ? window.DctmProfile.getCached() : null);
        if (!p) return;
        if (typeof p.name === 'string' && p.name !== this.profileName) this.profileName = p.name;
        if (typeof p.contact === 'string' && p.contact !== this.profileContact) this.profileContact = p.contact;
        if (typeof p.orcid === 'string' && p.orcid !== this.profileOrcid) this.profileOrcid = p.orcid;
      };
      window.addEventListener('dctm-profile-change', this._onProfileChange);
      this._onExternalOverlay = () => { this.reloadOverlay(); };
      if (window.DctmOverlayStore && window.DctmOverlayStore.onExternalChange) {
        this._unsubOverlay = window.DctmOverlayStore.onExternalChange(this._onExternalOverlay);
      }
      this._onPdfChange = (ev) => {
        const opened = ev && ev.detail && ev.detail.opened;
        this.refreshPdfs(opened && opened.id ? opened.id : null);
        if (opened && opened.id) {
          this.toastMessage(this.L('PDF 已保存到本机文献库', 'PDF saved to local library'));
        }
      };
      window.addEventListener('dctm-pdf-library-change', this._onPdfChange);
      this._onVisible = () => {
        if (document.visibilityState === 'visible') {
          this.reloadOverlay();
          this.refreshPdfs();
        }
      };
      document.addEventListener('visibilitychange', this._onVisible);
      this.bootstrap();
    },
    beforeUnmount() {
      if (this._unsubOverlay) this._unsubOverlay();
      if (this._onProfileChange) window.removeEventListener('dctm-profile-change', this._onProfileChange);
      if (this._onHotChange) window.removeEventListener('dctm-hotupdate:change', this._onHotChange);
      if (this._onPdfChange) window.removeEventListener('dctm-pdf-library-change', this._onPdfChange);
      if (this._onVisible) document.removeEventListener('visibilitychange', this._onVisible);
      if (this._profileSaveTimer) { clearTimeout(this._profileSaveTimer); this._profileSaveTimer = null; }
    },
    methods: {
      datasetLabel(dataset) { return datasetLabel(dataset, this.L); },
      formatSize(bytes) {
        return window.DctmPdfLibrary ? window.DctmPdfLibrary.formatSize(bytes) : String(bytes || '');
      },
      formatDate(iso) {
        return window.DctmPdfLibrary ? window.DctmPdfLibrary.formatDate(iso) : String(iso || '');
      },
      async bootstrap() {
        this.loading = true;
        this.loadError = '';
        try {
          const params = new URLSearchParams(location.search);
          const focus = params.get('focus') || '';
          if (focus) this.focusPdfId = focus;
          let overlay = {};
          const profilePromise = window.DctmProfile
            ? window.DctmProfile.load().catch(function () { return null; })
            : Promise.resolve(null);
          if (window.DctmOverlayStore) {
            overlay = await window.DctmOverlayStore.loadOverlay();
          }
          this.overlay = (window.DctmOverlayStore
            ? window.DctmOverlayStore.normalizeOverlay(overlay)
            : (overlay || {}));
          const profile = await profilePromise;
          if (profile) {
            this.profileName = profile.name || '';
            this.profileContact = profile.contact || '';
            this.profileOrcid = profile.orcid || '';
          }
          await this.loadCanonical();
          await this.refreshPdfs(this.focusPdfId);
          if (this.focusPdfId) {
            const hit = this.pdfs.find((p) => String(p.id) === String(this.focusPdfId));
            if (hit) {
              this.toastMessage(this.L('PDF 已保存到本机文献库', 'PDF saved to local library'));
              this.$nextTick(() => {
                const el = document.querySelector('.pdf-card.is-focus');
                if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              });
            }
          }
        } catch (err) {
          this.loadError = this.L('加载失败：', 'Failed to load: ') + (err && err.message ? err.message : String(err));
        } finally {
          this.loading = false;
        }
      },
      async loadCanonical() {
        const hasMolecular = Object.keys((this.overlay && this.overlay.edits) || {}).some((k) => k.indexOf('molecular:') === 0) ||
          Object.keys((this.overlay && this.overlay.creations) || {}).some((k) => k.indexOf('molecular:') === 0) ||
          Object.keys((this.overlay && this.overlay.deletions) || {}).some((k) => k.indexOf('molecular:') === 0);
        const fetchJson = (url) => fetch(url, { cache: 'no-store' }).then(function (res) {
          if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
          return res.json();
        }).catch(function () { return []; });
        const reqs = [
          fetchJson('../../taxonomy.json'),
          fetchJson('../../literature.json'),
          fetchJson('../../sample.json'),
          fetchJson('../../taxonomists.json'),
          fetchJson('../../institutions.json')
        ];
        if (hasMolecular) reqs.push(fetchJson('../../molecular_resources.json'));
        const res = await Promise.all(reqs);
        const arr = (v) => (Array.isArray(v) ? v : []);
        this.canonical = {
          taxonomy: arr(res[0]),
          literature: arr(res[1]),
          sample: arr(res[2]),
          taxonomists: arr(res[3]),
          institutions: arr(res[4]),
          molecular: hasMolecular ? arr(res[5]) : []
        };
      },
      async reloadOverlay() {
        if (!window.DctmOverlayStore) return;
        try {
          const overlay = await window.DctmOverlayStore.loadOverlay();
          this.overlay = window.DctmOverlayStore.normalizeOverlay(overlay);
          if (this.filterType !== 'all' && !this.typeCounts.some((c) => c.kind === this.filterType)) {
            this.filterType = 'all';
          }
        } catch (e) { /* ignore */ }
      },
      async refreshPdfs(focusId) {
        if (!window.DctmPdfLibrary) return;
        try {
          const list = await window.DctmPdfLibrary.list();
          this.pdfs = Array.isArray(list) ? list.slice().sort(function (a, b) {
            return String(b.addedAt || '').localeCompare(String(a.addedAt || ''));
          }) : [];
          if (focusId) this.focusPdfId = focusId;
          this.pdfError = '';
        } catch (err) {
          this.pdfError = this.L('读取本机 PDF 列表失败：', 'Failed to list local PDFs: ') + (err && err.message ? err.message : String(err));
        }
      },
      toastMessage(msg) {
        this.toast = msg;
        if (this._toastTimer) clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => { this.toast = ''; }, 3200);
      },
      togglePanel(which) {
        if (which === 'changes') this.changesOpen = !this.changesOpen;
        else if (which === 'pdf') this.pdfOpen = !this.pdfOpen;
        else if (which === 'hot') this.hotOpen = !this.hotOpen;
        try {
          localStorage.setItem('dctm-me-panels-v1', JSON.stringify({ changesOpen: this.changesOpen, pdfOpen: this.pdfOpen, hotOpen: this.hotOpen }));
        } catch (e) { /* ignore */ }
      },
      hotTime(iso) {
        if (window.DctmHotUpdate && typeof window.DctmHotUpdate.formatTime === 'function') {
          return window.DctmHotUpdate.formatTime(iso);
        }
        return String(iso || '');
      },
      async checkHotUpdate() {
        if (!window.DctmHotUpdate) return;
        const result = await window.DctmHotUpdate.check();
        const s = result && result.status ? result.status : window.DctmHotUpdate.getStatus();
        this.hotStatus = Object.assign(emptyHotStatus(), s);
        if (s.state === 'updated') {
          this.toastMessage(this.L('热更新已下载，刷新页面后生效', 'Web update downloaded; reload to apply'));
        } else if (s.state === 'up-to-date') {
          this.toastMessage(this.L('已是最新 Web 版本', 'Web front-end is up to date'));
        } else if (s.state === 'skipped' && s.requiresAppUpdate) {
          this.toastMessage(this.L('此热更新需要更新 APK', 'This web update requires a newer APK'));
        } else if (s.state === 'error') {
          this.toastMessage(this.L('热更新失败：', 'Hot update failed: ') + (s.error || ''));
        }
      },
      reloadForHotUpdate() {
        if (window.DctmHotUpdate) window.DctmHotUpdate.reload();
        else location.reload();
      },
      async resetHotUpdate() {
        if (!window.DctmHotUpdate) return;
        const ok = window.confirm(this.L('恢复内置 Web 版本并清除已下载的热更新？页面将重新加载。', 'Restore the bundled web assets and remove downloaded hot updates? The page will reload.'));
        if (!ok) return;
        const result = await window.DctmHotUpdate.reset();
        if (result && result.ok) {
          this.toastMessage(this.L('已恢复内置版本，正在刷新…', 'Bundled version restored; reloading…'));
          setTimeout(() => { location.reload(); }, 250);
        } else {
          this.toastMessage(this.L('恢复失败', 'Restore failed'));
        }
      },
      onHotAutoToggle(checked) {
        this.hotAutoCheck = window.DctmHotUpdate ? window.DctmHotUpdate.setAutoCheck(!!checked) : !!checked;
      },
      onProfileInput() {
        if (this._profileSaveTimer) clearTimeout(this._profileSaveTimer);
        this._profileSaveTimer = setTimeout(() => { this._profileSaveTimer = null; this.saveProfile(); }, 250);
      },
      onProfileBlur() {
        if (this._profileSaveTimer) { clearTimeout(this._profileSaveTimer); this._profileSaveTimer = null; }
        if (window.DctmProfile) this.profileOrcid = window.DctmProfile.normalizeOrcid(this.profileOrcid);
        this.saveProfile();
      },
      async saveProfile() {
        if (!window.DctmProfile) return;
        try {
          const orcid = window.DctmProfile.normalizeOrcid(this.profileOrcid);
          this.profileOrcid = orcid;
          const saved = await window.DctmProfile.save({
            name: this.profileName,
            contact: this.profileContact,
            orcid: orcid
          });
          this.profileContact = saved.contact || '';
          try {
            this.profileSavedAt = new Date().toLocaleTimeString(isEnLang() ? 'en-US' : 'zh-CN', { hour12: false });
          } catch (e) { this.profileSavedAt = new Date().toLocaleTimeString(); }
        } catch (e) { /* ignore */ }
      },
      async exportChanges() {
        if (!this.groups.length) return;
        const Store = window.DctmOverlayStore;
        const offline = window.DctmOffline;
        let text;
        if (Store && typeof Store.overlayToPayload === 'function') {
          const counts = {
            literature: (this.canonical.literature || []).length,
            taxonomy: (this.canonical.taxonomy || []).length,
            sample: (this.canonical.sample || []).length,
            molecular: (this.canonical.molecular || []).length
          };
          const reviewer = window.DctmProfile
            ? window.DctmProfile.reviewerPayload({ name: this.profileName, contact: this.profileContact, orcid: this.profileOrcid })
            : { name: this.profileName || '', contact: this.profileContact || '', orcid: this.profileOrcid || '' };
          text = JSON.stringify(Store.overlayToPayload(Store.normalizeOverlay(this.overlay), counts, { tool: 'dctm-mobile-me', reviewer: reviewer }), null, 2);
        } else {
          text = JSON.stringify(this.overlay, null, 2);
        }
        const now = new Date();
        const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
        const filename = 'dctm-overlay-' + stamp + '.json';
        try {
          let mode = 'download';
          if (offline && typeof offline.shareJsonFile === 'function') {
            mode = await offline.shareJsonFile(filename, text);
          } else if (offline && typeof offline.downloadTextFile === 'function') {
            offline.downloadTextFile(filename, text, 'application/json');
          }
          if (mode === 'cancelled') return;
          if (mode === 'native-share' || mode === 'web-share') {
            this.toastMessage(this.L('已打开系统分享（QQ / 微信 / 邮件等）', 'System share opened (QQ / WeChat / mail…)'));
          } else {
            this.toastMessage(this.L('已导出 overlay JSON', 'Exported overlay JSON'));
          }
        } catch (err) {
          this.toastMessage(this.L('导出失败：', 'Export failed: ') + (err && err.message ? err.message : String(err)));
        }
      },
      triggerAddPdf() {
        if (this.$refs.pdfInput) this.$refs.pdfInput.click();
      },
      async onAddPdfFiles(ev) {
        const input = ev && ev.target;
        const files = input && input.files ? Array.from(input.files) : [];
        if (input) input.value = '';
        if (!files.length || !window.DctmPdfLibrary) return;
        this.pdfLoading = true;
        this.pdfError = '';
        let created = 0;
        let lastId = '';
        const errors = [];
        for (let i = 0; i < files.length; i += 1) {
          try {
            const rec = await window.DctmPdfLibrary.importFile(files[i]);
            if (rec && rec.id) {
              lastId = rec.id;
              if (rec.created !== false) created += 1;
            }
          } catch (err) {
            errors.push(files[i].name + ': ' + (err && err.message ? err.message : String(err)));
          }
        }
        this.pdfLoading = false;
        await this.refreshPdfs();
        if (lastId) this.focusPdfId = lastId;
        if (errors.length) {
          this.pdfError = this.L('部分 PDF 添加失败：', 'Some PDFs failed: ') + errors.join('； ');
        }
        if (created > 0) {
          this.toastMessage(this.L('已添加 ' + created + ' 个 PDF 到本机文献库', 'Added ' + created + ' PDF(s) to local library'));
        } else if (!errors.length && files.length) {
          this.toastMessage(this.L('PDF 已在本机文献库中', 'PDF already in local library'));
        }
        this.$nextTick(() => {
          const el = document.querySelector('.pdf-card.is-focus');
          if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      },
      openInMaintain(pdf) {
        if (!pdf || !pdf.id) return;
        location.href = '../maintain/index.html?pdf=' + encodeURIComponent(pdf.id);
      },
      startRename(pdf) {
        if (!pdf) return;
        this.renameTarget = pdf;
        this.renameValue = pdf.title || '';
        this.renameOpen = true;
        this.$nextTick(() => {
          const el = this.$refs.renameInput;
          if (el) {
            try { el.focus(); el.select(); } catch (e) { /* ignore */ }
          }
        });
      },
      cancelRename() {
        this.renameOpen = false;
        this.renameTarget = null;
        this.renameValue = '';
      },
      async submitRename() {
        if (!this.renameTarget || !this.renameValue.trim() || !window.DctmPdfLibrary) return;
        try {
          await window.DctmPdfLibrary.rename(this.renameTarget.id, this.renameValue.trim());
          const id = this.renameTarget.id;
          this.cancelRename();
          await this.refreshPdfs();
          this.focusPdfId = id;
          this.toastMessage(this.L('已重命名文献', 'PDF renamed'));
        } catch (err) {
          this.toastMessage(this.L('重命名失败：', 'Rename failed: ') + (err && err.message ? err.message : String(err)));
        }
      },
      async removePdf(pdf) {
        if (!pdf || !pdf.id || !window.DctmPdfLibrary) return;
        const ok = window.confirm(this.L('确定从本机移除这个 PDF 文献？\n\n', 'Remove this PDF from local library?\n\n') + (pdf.title || pdf.id));
        if (!ok) return;
        try {
          await window.DctmPdfLibrary.remove(pdf.id);
          if (this.focusPdfId === pdf.id) this.focusPdfId = '';
          await this.refreshPdfs();
          this.toastMessage(this.L('已移除 PDF', 'PDF removed'));
        } catch (err) {
          this.toastMessage(this.L('移除失败：', 'Remove failed: ') + (err && err.message ? err.message : String(err)));
        }
      }
    }
  });
})();

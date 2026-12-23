/* Shared molecular editing tools for DCTM (curation UI + immersive maintenance).
 * - SampleRefPicker: search SMPid by SMPid or voucher text (INST abbr + number).
 * - InsdcAccessionField: fetch INSDC Definition (title) for an accession and show
 *   a dropdown suggestion that fills the linked title field.
 */
(function () {
  'use strict';

  const INSDC_CACHE = {};
  const INSDC_INFLIGHT = {};

  function normalizeText(value) {
    return String(value === null || value === undefined ? '' : value)
      .trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function normalizeAccession(value) {
    return String(value === null || value === undefined ? '' : value)
      .trim().toUpperCase().replace(/\s+/g, '');
  }

  function insdcDbForAccession(value) {
    const acc = normalizeAccession(value);
    if (!acc) return '';
    if (/^GC[AF]_\d{9}(\.\d+)?$/.test(acc)) return 'assembly';
    if (/^PRJ[NED][A-Z]?\d+(\.\d+)?$/.test(acc)) return 'bioproject';
    if (/^SAM[NED][A-Z]?\d+(\.\d+)?$/.test(acc)) return 'biosample';
    if (/^(SRR|ERR|DRR|SRX|ERX|DRX|SRS|ERS|DRS|SRP|ERP|DRP)\d+(\.\d+)?$/.test(acc)) return 'sra';
    if (/^[A-Z]{1,4}_?\d{5,}(\.\d+)?$/.test(acc)) return 'nuccore';
    if (/^[A-Z]{2,6}\d{3,}(\.\d+)?$/.test(acc) && acc.replace(/\.\d+$/, '').length >= 6) return 'nuccore';
    return '';
  }

  function isPlausibleInsdcAccession(value) {
    return !!insdcDbForAccession(value);
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || 15000) : null;
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        signal: controller ? controller.signal : undefined
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function parseInsdcSummary(db, acc, uid, item) {
    const obj = item && typeof item === 'object' ? item : {};
    let title = '';
    let organism = '';
    let voucher = '';
    let accessionVersion = '';
    if (db === 'nuccore') {
      title = String(obj.title || '').trim();
      organism = String(obj.organism || '').trim();
      voucher = String(obj.subname || obj.voucher || '').trim();
      accessionVersion = String(obj.accessionversion || obj.caption || acc).trim();
    } else if (db === 'biosample') {
      title = String(obj.title || '').trim();
      organism = String(obj.organism || '').trim();
      accessionVersion = String(obj.accession || acc).trim();
    } else if (db === 'assembly') {
      const assemblyName = String(obj.assemblyname || '').trim();
      organism = String(obj.organism || '').trim();
      title = [assemblyName, organism].filter(Boolean).join(' · ');
      accessionVersion = String(obj.assemblyaccession || acc).trim();
    } else if (db === 'sra') {
      const xml = String(obj.expxml || '');
      const match = xml.match(/<Title>([\s\S]*?)<\/Title>/i);
      if (match) {
        title = match[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
      }
      if (!title) title = String(obj.title || '').trim();
      organism = String(obj.organism || '').trim();
      accessionVersion = String(obj.accession || acc).trim();
    } else if (db === 'bioproject') {
      title = String(obj.project_title || obj.title || '').trim();
      organism = String(obj.organism || '').trim();
      accessionVersion = String(obj.project_acc || acc).trim();
    }
    return {
      db: db,
      accession: acc,
      accessionversion: accessionVersion || acc,
      uid: String(uid || ''),
      title: title,
      organism: organism,
      voucher: voucher,
      source: 'INSDC'
    };
  }

  async function esummaryLookup(db, acc) {
    let json = await fetchJsonWithTimeout(
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=' + encodeURIComponent(db) +
      '&id=' + encodeURIComponent(acc) + '&retmode=json',
      15000
    );
    let result = json && json.result ? json.result : null;
    let uid = result && Array.isArray(result.uids) ? String(result.uids[0] || '') : '';
    if (!uid) {
      const term = db === 'nuccore' ? (acc + '[Accession]') : acc;
      const search = await fetchJsonWithTimeout(
        'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=' + encodeURIComponent(db) +
        '&term=' + encodeURIComponent(term) + '&retmode=json',
        15000
      );
      uid = search && search.esearchresult && search.esearchresult.idlist && search.esearchresult.idlist[0]
        ? String(search.esearchresult.idlist[0]) : '';
      if (uid) {
        const summary = await fetchJsonWithTimeout(
          'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=' + encodeURIComponent(db) +
          '&id=' + encodeURIComponent(uid) + '&retmode=json',
          15000
        );
        result = summary && summary.result ? summary.result : null;
      }
    }
    if (!uid || !result || !result[uid]) throw new Error('NOT_FOUND');
    return { uid: uid, item: result[uid] };
  }

  function fetchInsdcDefinition(accession) {
    const acc = normalizeAccession(accession);
    const db = insdcDbForAccession(acc);
    if (!db) return Promise.reject(new Error('INVALID_ACCESSION'));
    const cacheKey = db + ':' + acc;
    if (INSDC_CACHE[cacheKey]) return Promise.resolve(INSDC_CACHE[cacheKey]);
    if (INSDC_INFLIGHT[cacheKey]) return INSDC_INFLIGHT[cacheKey];
    const task = (async () => {
      let resolved;
      try {
        resolved = await esummaryLookup(db, acc);
      } catch (e) {
        if (db === 'nuccore' && /\.\d+$/.test(acc)) {
          resolved = await esummaryLookup(db, acc.replace(/\.\d+$/, ''));
        } else {
          throw e;
        }
      }
      const parsed = parseInsdcSummary(db, acc, resolved.uid, resolved.item);
      if (!parsed.title) throw new Error('NO_DEFINITION');
      INSDC_CACHE[cacheKey] = parsed;
      return parsed;
    })().finally(() => {
      delete INSDC_INFLIGHT[cacheKey];
    });
    INSDC_INFLIGHT[cacheKey] = task;
    return task;
  }

  function buildInstitutionLookup(institutions) {
    const map = {};
    (Array.isArray(institutions) ? institutions : []).forEach((inst) => {
      if (!inst) return;
      const aliases = Array.isArray(inst.aliases)
        ? inst.aliases
        : (inst.aliases ? String(inst.aliases).split(/[;\n]+/) : []);
      [inst.id, inst.abbreviation, inst.name, inst.name_en].concat(aliases).forEach((key) => {
        const n = normalizeText(key);
        if (n && !map[n]) map[n] = inst;
        const compact = n.replace(/\s+/g, '');
        if (compact && !map[compact]) map[compact] = inst;
      });
    });
    return map;
  }

  function voucherEntriesOf(sample) {
    const raw = sample && sample.voucher;
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (!text) return [];
      if (text.charAt(0) === '[') {
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) { /* ignore */ }
      }
      return [text];
    }
    if (typeof raw === 'object') return [raw];
    return [];
  }

  function voucherEntryParts(entry, lookup) {
    if (entry === null || entry === undefined) return { code: '', number: '', inst: null };
    if (typeof entry === 'string') {
      const text = entry.trim();
      if (!text) return { code: '', number: '', inst: null };
      const inst = lookup[normalizeText(text).replace(/\s+/g, '')] || lookup[normalizeText(text)] || null;
      if (inst) return { code: String(inst.abbreviation || inst.name || text), number: '', inst: inst };
      const space = text.lastIndexOf(' ');
      if (space > 0) {
        const code = text.slice(0, space).trim();
        const number = text.slice(space + 1).trim();
        const found = lookup[normalizeText(code)] || lookup[normalizeText(code).replace(/\s+/g, '')] || null;
        return { code: found ? String(found.abbreviation || found.name || code) : code, number: number, inst: found };
      }
      return { code: text, number: '', inst: null };
    }
    const institution = entry.institution !== undefined ? entry.institution
      : (entry.institution_id !== undefined ? entry.institution_id : (entry.repository !== undefined ? entry.repository : ''));
    const number = entry.number !== undefined ? entry.number
      : (entry.voucher_number !== undefined ? entry.voucher_number : (entry.code !== undefined ? entry.code : ''));
    const key = normalizeText(institution);
    const inst = lookup[key] || lookup[key.replace(/\s+/g, '')] || null;
    return {
      code: inst ? String(inst.abbreviation || inst.name || institution || '') : String(institution || ''),
      number: String(number === null || number === undefined ? '' : number).trim(),
      inst: inst
    };
  }

  function sampleVoucherLabels(sample, institutions) {
    const lookup = buildInstitutionLookup(institutions);
    const labels = [];
    voucherEntriesOf(sample).forEach((entry) => {
      const parts = voucherEntryParts(entry, lookup);
      const label = [parts.code, parts.number].filter(Boolean).join(' ');
      if (label && labels.indexOf(label) === -1) labels.push(label);
    });
    return labels;
  }

  function sampleVoucherSummary(sample, institutions) {
    return sampleVoucherLabels(sample, institutions).join('; ');
  }

  function sampleSearchHaystack(sample, institutions) {
    if (!sample) return '';
    const lookup = buildInstitutionLookup(institutions);
    const parts = [
      sample.id, sample.tax_id, sample.collector, sample.country,
      sample.province, sample.verbatim_locality, sample.description, sample.altitude
    ];
    voucherEntriesOf(sample).forEach((entry) => {
      const partsOfEntry = voucherEntryParts(entry, lookup);
      if (partsOfEntry.code) parts.push(partsOfEntry.code);
      if (partsOfEntry.number) parts.push(partsOfEntry.number);
      if (partsOfEntry.code && partsOfEntry.number) {
        parts.push(partsOfEntry.code + ' ' + partsOfEntry.number);
        parts.push(partsOfEntry.code + partsOfEntry.number);
      }
      if (partsOfEntry.inst) {
        const aliases = Array.isArray(partsOfEntry.inst.aliases)
          ? partsOfEntry.inst.aliases
          : (partsOfEntry.inst.aliases ? String(partsOfEntry.inst.aliases).split(/[;\n]+/) : []);
        [partsOfEntry.inst.abbreviation].concat(aliases).forEach((alias) => {
          const a = String(alias === null || alias === undefined ? '' : alias).trim();
          if (!a) return;
          parts.push(a);
          if (partsOfEntry.number) parts.push(a + ' ' + partsOfEntry.number);
        });
      }
    });
    return parts.filter(Boolean).join(' ');
  }

  function sampleMatchesQuery(sample, query, institutions) {
    const q = normalizeText(query);
    if (!q) return true;
    const hay = normalizeText(sampleSearchHaystack(sample, institutions));
    return q.split(' ').filter(Boolean).every((token) => hay.indexOf(token) !== -1);
  }

  const SampleRefPicker = {
    name: 'MoleculeSampleRefPicker',
    props: {
      modelValue: { type: [Array, String], default: function () { return []; } },
      samples: { type: Array, default: function () { return []; } },
      institutions: { type: Array, default: function () { return []; } },
      lang: { type: String, default: 'zh' },
      disabled: { type: Boolean, default: false },
      inputClass: { type: String, default: '' }
    },
    emits: ['update:modelValue'],
    data() {
      return {
        query: '',
        open: false,
        activeIndex: 0,
        menuStyle: {}
      };
    },
    computed: {
      selectedIds() {
        if (Array.isArray(this.modelValue)) {
          return this.modelValue.map((x) => String(x === null || x === undefined ? '' : x).trim()).filter(Boolean);
        }
        return String(this.modelValue || '').split(/[\s,;，；]+/).map((x) => x.trim()).filter(Boolean);
      },
      sampleMap() {
        const map = {};
        (Array.isArray(this.samples) ? this.samples : []).forEach((s) => {
          if (s && s.id) map[String(s.id)] = s;
        });
        return map;
      },
      selectedItems() {
        return this.selectedIds.map((id) => {
          const sample = this.sampleMap[id] || null;
          return { id: id, label: sample ? sampleVoucherSummary(sample, this.institutions) : '' };
        });
      },
      matches() {
        const chosen = {};
        this.selectedIds.forEach((id) => { chosen[id] = true; });
        const q = String(this.query || '').trim();
        let list = (Array.isArray(this.samples) ? this.samples : []).filter((s) => s && s.id && !chosen[String(s.id)]);
        if (q) list = list.filter((s) => sampleMatchesQuery(s, q, this.institutions));
        return list.slice().sort((a, b) => {
          const av = sampleVoucherSummary(a, this.institutions);
          const bv = sampleVoucherSummary(b, this.institutions);
          return String(av || a.id).localeCompare(String(bv || b.id)) || String(a.id).localeCompare(String(b.id));
        }).slice(0, 50);
      },
      placeholderText() {
        return this.L('搜索 SMPid，或输入机构缩写 + 编号（如 NMNS 8469-010）',
          'Search SMPid, or type institution abbr + number (e.g. NMNS 8469-010)');
      }
    },
    watch: {
      disabled(val) {
        if (val) this.closeMenu();
      }
    },
    beforeUnmount() {
      this.closeMenu();
      if (this._blurTimer) clearTimeout(this._blurTimer);
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? (en || zh || '') : (zh || en || ''); },
      voucherLabel(sample) { return sampleVoucherSummary(sample, this.institutions); },
      sampleMeta(sample) {
        if (!sample) return '';
        return [sample.collector, sample.province, sample.description].filter(Boolean).join(' · ');
      },
      updateMenuRect() {
        const input = this.$refs.input;
        if (!input) return;
        const rect = input.getBoundingClientRect();
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;
        const width = Math.min(Math.max(rect.width, 320), vw - 16);
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        const style = { position: 'fixed', left: left + 'px', width: width + 'px', zIndex: 600 };
        const spaceBelow = vh - rect.bottom - 8;
        if (spaceBelow >= 160) {
          style.top = (rect.bottom + 4) + 'px';
          style.maxHeight = Math.min(280, spaceBelow) + 'px';
        } else {
          style.bottom = (vh - rect.top + 4) + 'px';
          style.maxHeight = Math.min(280, Math.max(120, rect.top - 12)) + 'px';
        }
        this.menuStyle = style;
      },
      bindGlobal() {
        if (this._globalBound) return;
        this._globalBound = true;
        this._onDocDown = (ev) => {
          if (!this.open) return;
          const root = this.$el;
          const menu = this.$refs.menu;
          if (root && root.contains && root.contains(ev.target)) return;
          if (menu && menu.contains && menu.contains(ev.target)) return;
          this.closeMenu();
        };
        this._onViewportChange = () => {
          if (this.open) this.updateMenuRect();
        };
        document.addEventListener('mousedown', this._onDocDown, true);
        window.addEventListener('resize', this._onViewportChange, true);
        window.addEventListener('scroll', this._onViewportChange, true);
      },
      unbindGlobal() {
        if (!this._globalBound) return;
        this._globalBound = false;
        if (this._onDocDown) document.removeEventListener('mousedown', this._onDocDown, true);
        if (this._onViewportChange) {
          window.removeEventListener('resize', this._onViewportChange, true);
          window.removeEventListener('scroll', this._onViewportChange, true);
        }
        this._onDocDown = null;
        this._onViewportChange = null;
      },
      openMenu() {
        if (this.disabled) return;
        this.open = true;
        this.bindGlobal();
        this.$nextTick(() => this.updateMenuRect());
      },
      closeMenu() {
        this.open = false;
        this.unbindGlobal();
      },
      onFocus() {
        if (this.disabled) return;
        this.openMenu();
      },
      onInput(ev) {
        if (this.disabled) return;
        this.query = ev && ev.target ? ev.target.value : '';
        this.activeIndex = 0;
        this.openMenu();
        this.$nextTick(() => this.updateMenuRect());
      },
      onKeydown(ev) {
        if (this.disabled) return;
        const list = this.matches;
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          if (!this.open) this.openMenu();
          else if (list.length) this.activeIndex = Math.min(list.length - 1, this.activeIndex + 1);
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (list.length) this.activeIndex = Math.max(0, this.activeIndex - 1);
        } else if (ev.key === 'Enter') {
          if (this.open && list.length) {
            ev.preventDefault();
            this.addSample(list[Math.min(this.activeIndex, list.length - 1)]);
          }
        } else if (ev.key === 'Escape') {
          this.closeMenu();
        }
      },
      addSample(sample) {
        if (this.disabled || !sample || !sample.id) return;
        const id = String(sample.id);
        if (this.selectedIds.indexOf(id) !== -1) return;
        this.$emit('update:modelValue', this.selectedIds.concat([id]));
        this.query = '';
        this.activeIndex = 0;
        this.openMenu();
        this.$nextTick(() => {
          this.updateMenuRect();
          if (this.$refs.input) this.$refs.input.focus();
        });
      },
      removeId(id) {
        if (this.disabled) return;
        this.$emit('update:modelValue', this.selectedIds.filter((x) => x !== String(id)));
        this.$nextTick(() => { if (this.open) this.updateMenuRect(); });
      }
    },
    template: `
      <div class="mol-picker" :class="{ 'is-disabled': disabled }">
        <div v-if="selectedItems.length" class="mol-picker-tokens">
          <span v-for="item in selectedItems" :key="item.id" class="mol-picker-token" :title="item.id">
            <span class="mol-picker-token-label">{{ item.label || item.id }}</span>
            <span v-if="item.label" class="mol-picker-token-id">{{ item.id }}</span>
            <button type="button" class="mol-picker-token-remove" :disabled="disabled" :title="L('移除', 'Remove')" :aria-label="L('移除 ', 'Remove ') + item.id" @click.stop="removeId(item.id)">×</button>
          </span>
        </div>
        <div class="mol-picker-input-wrap">
          <input ref="input" class="mol-picker-input" :class="inputClass" type="text" :value="query" :disabled="disabled" :placeholder="placeholderText" autocomplete="off" spellcheck="false" @focus="onFocus" @input="onInput" @keydown="onKeydown">
        </div>
        <teleport to="body">
          <div v-if="open && !disabled" ref="menu" class="mol-picker-menu" :style="menuStyle" role="listbox">
            <button type="button" class="mol-picker-option" :class="{ active: idx === activeIndex }" v-for="(s, idx) in matches" :key="s.id" @mousedown.prevent @mouseenter="activeIndex = idx" @click="addSample(s)">
              <span class="mol-picker-option-head">
                <strong class="mol-picker-option-id">{{ s.id }}</strong>
                <span v-if="voucherLabel(s)" class="mol-picker-option-voucher">{{ voucherLabel(s) }}</span>
              </span>
              <span v-if="sampleMeta(s)" class="mol-picker-option-meta">{{ sampleMeta(s) }}</span>
            </button>
            <div v-if="matches.length === 0" class="mol-picker-empty">{{ query ? L('没有匹配的 SMPid', 'No matching SMPid') : L('暂无可用 SMPid', 'No SMPid available') }}</div>
          </div>
        </teleport>
      </div>
    `
  };

  const InsdcAccessionField = {
    name: 'InsdcAccessionField',
    props: {
      modelValue: { type: [String, Number], default: '' },
      currentTitle: { type: String, default: '' },
      lang: { type: String, default: 'zh' },
      disabled: { type: Boolean, default: false },
      inputClass: { type: String, default: '' },
      placeholder: { type: String, default: '' }
    },
    emits: ['update:modelValue', 'apply-title'],
    data() {
      return {
        draft: String(this.modelValue === null || this.modelValue === undefined ? '' : this.modelValue),
        loading: false,
        error: '',
        result: null,
        menuOpen: false,
        menuStyle: {},
        focused: false
      };
    },
    computed: {
      metaText() {
        if (!this.result) return '';
        return [
          this.result.organism,
          this.result.voucher ? ('Voucher: ' + this.result.voucher) : '',
          this.result.db && this.result.db !== 'nuccore' ? this.result.db : ''
        ].filter(Boolean).join(' · ');
      },
      isApplied() {
        if (!this.result || !this.result.title) return false;
        return String(this.currentTitle || '').trim() === String(this.result.title || '').trim();
      }
    },
    watch: {
      modelValue(val) {
        const next = String(val === null || val === undefined ? '' : val);
        if (next === this.draft) return;
        this.draft = next;
        this.error = '';
        this._lookupSeq = (this._lookupSeq || 0) + 1;
        this.loading = false;
        this.clearLookupTimer();
        if (this.result && normalizeAccession(this.result.accession) !== normalizeAccession(next)) {
          this.result = null;
        }
        this.closeMenu();
      },
      disabled(val) {
        if (val) this.closeMenu();
      }
    },
    beforeUnmount() {
      this.clearLookupTimer();
      this.closeMenu();
      if (this._blurTimer) clearTimeout(this._blurTimer);
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? (en || zh || '') : (zh || en || ''); },
      clearLookupTimer() {
        if (this._lookupTimer) {
          clearTimeout(this._lookupTimer);
          this._lookupTimer = null;
        }
      },
      updateMenuRect() {
        const input = this.$refs.input;
        if (!input) return;
        const rect = input.getBoundingClientRect();
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;
        const width = Math.min(Math.max(rect.width, 340), vw - 16);
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        const style = { position: 'fixed', left: left + 'px', width: width + 'px', zIndex: 600 };
        const spaceBelow = vh - rect.bottom - 8;
        if (spaceBelow >= 150) {
          style.top = (rect.bottom + 4) + 'px';
          style.maxHeight = Math.min(280, spaceBelow) + 'px';
        } else {
          style.bottom = (vh - rect.top + 4) + 'px';
          style.maxHeight = Math.min(280, Math.max(120, rect.top - 12)) + 'px';
        }
        this.menuStyle = style;
      },
      bindGlobal() {
        if (this._globalBound) return;
        this._globalBound = true;
        this._onDocDown = (ev) => {
          if (!this.menuOpen) return;
          const root = this.$el;
          const menu = this.$refs.menu;
          if (root && root.contains && root.contains(ev.target)) return;
          if (menu && menu.contains && menu.contains(ev.target)) return;
          this.closeMenu();
        };
        this._onViewportChange = () => {
          if (this.menuOpen) this.updateMenuRect();
        };
        document.addEventListener('mousedown', this._onDocDown, true);
        window.addEventListener('resize', this._onViewportChange, true);
        window.addEventListener('scroll', this._onViewportChange, true);
      },
      unbindGlobal() {
        if (!this._globalBound) return;
        this._globalBound = false;
        if (this._onDocDown) document.removeEventListener('mousedown', this._onDocDown, true);
        if (this._onViewportChange) {
          window.removeEventListener('resize', this._onViewportChange, true);
          window.removeEventListener('scroll', this._onViewportChange, true);
        }
        this._onDocDown = null;
        this._onViewportChange = null;
      },
      openMenu() {
        if (this.disabled || !this.result) return;
        this.menuOpen = true;
        this.bindGlobal();
        this.$nextTick(() => this.updateMenuRect());
      },
      closeMenu() {
        this.menuOpen = false;
        this.unbindGlobal();
      },
      onFocus() {
        if (this.disabled) return;
        this.focused = true;
        if (this.result && normalizeAccession(this.result.accession) === normalizeAccession(this.draft)) {
          this.openMenu();
        }
      },
      onBlur() {
        this.focused = false;
        if (this._blurTimer) clearTimeout(this._blurTimer);
        this._blurTimer = setTimeout(() => {
          if (!this.focused) this.closeMenu();
        }, 120);
      },
      onInput(ev) {
        if (this.disabled) return;
        const val = ev && ev.target ? ev.target.value : '';
        this.draft = val;
        this.$emit('update:modelValue', val);
        this.error = '';
        this.clearLookupTimer();
        const key = normalizeAccession(val);
        if (this.result && normalizeAccession(this.result.accession) !== key) this.result = null;
        this.closeMenu();
        if (!key || !isPlausibleInsdcAccession(key)) return;
        this._lookupTimer = setTimeout(() => {
          this._lookupTimer = null;
          this.lookupNow(false);
        }, 650);
      },
      onEnter() {
        if (this.disabled) return;
        this.focused = true;
        this.lookupNow(true);
      },
      onFetchClick() {
        if (this.disabled) return;
        this.focused = true;
        if (this.$refs.input && typeof this.$refs.input.focus === 'function') {
          try { this.$refs.input.focus(); } catch (e) { /* ignore */ }
        }
        this.lookupNow(true);
      },
      lookupNow(showErrors) {
        if (this.disabled) return;
        this.clearLookupTimer();
        const acc = normalizeAccession(this.draft);
        if (!acc) {
          if (showErrors) this.error = this.L('请输入 INSDC 登录号', 'Enter an INSDC accession');
          return;
        }
        if (!isPlausibleInsdcAccession(acc)) {
          if (showErrors) this.error = this.L('不是可识别的 INSDC 登录号', 'Not a recognized INSDC accession');
          return;
        }
        if (this.result && normalizeAccession(this.result.accession) === acc) {
          if (this.focused) this.openMenu();
          return;
        }
        const seq = (this._lookupSeq = (this._lookupSeq || 0) + 1);
        this.loading = true;
        this.error = '';
        fetchInsdcDefinition(acc).then((res) => {
          if (seq !== this._lookupSeq) return;
          if (normalizeAccession(this.draft) !== acc) return;
          this.loading = false;
          this.result = res;
          if (this.focused || showErrors) this.openMenu();
        }).catch((err) => {
          if (seq !== this._lookupSeq) return;
          this.loading = false;
          this.result = null;
          const msg = err && err.message ? err.message : String(err);
          if (showErrors || msg !== 'INVALID_ACCESSION') {
            this.error = this.L('抓取 INSDC Definition 失败：', 'Failed to fetch INSDC Definition: ') + msg;
          }
        });
      },
      applyTitle() {
        if (!this.result || !this.result.title) return;
        this.$emit('apply-title', this.result.title);
        this.closeMenu();
      }
    },
    template: `
      <div class="mol-insdc" :class="{ 'is-disabled': disabled }">
        <div class="mol-insdc-input-wrap">
          <input ref="input" class="mol-picker-input mol-insdc-input" :class="inputClass" type="text" :value="draft" :disabled="disabled" :placeholder="placeholder || L('INSDC 登录号，如 KP398563', 'INSDC accession, e.g. KP398563')" autocomplete="off" spellcheck="false" @focus="onFocus" @blur="onBlur" @input="onInput" @keydown.enter.prevent="onEnter" @keydown.esc="closeMenu">
          <span v-if="loading" class="mol-insdc-spinner" :title="L('正在抓取 INSDC Definition…', 'Fetching INSDC Definition…')"></span>
          <button v-else type="button" class="mol-insdc-fetch-btn" :disabled="disabled" :title="L('抓取 INSDC Definition', 'Fetch INSDC Definition')" :aria-label="L('抓取 INSDC Definition', 'Fetch INSDC Definition')" @mousedown.prevent @click="onFetchClick">↻</button>
        </div>
        <p v-if="error" class="mol-insdc-error">{{ error }}</p>
        <teleport to="body">
          <div v-if="menuOpen && result" ref="menu" class="mol-insdc-menu" :style="menuStyle" role="listbox">
            <div class="mol-insdc-menu-head">
              <span>{{ L('INSDC Definition', 'INSDC Definition') }}</span>
              <span class="mol-insdc-menu-acc">{{ result.accessionversion || result.accession }}</span>
            </div>
            <button type="button" class="mol-insdc-menu-item" @mousedown.prevent @click="applyTitle">
              <span class="mol-insdc-def">{{ result.title || L('（无 Definition）', '(no Definition)') }}</span>
              <span v-if="metaText" class="mol-insdc-meta">{{ metaText }}</span>
              <span class="mol-insdc-apply-hint">{{ isApplied ? L('已填入题名', 'Title already applied') : L('点击填入题名', 'Click to fill title') }}</span>
            </button>
          </div>
        </teleport>
      </div>
    `
  };

  window.DctmMolecularTools = {
    normalizeText: normalizeText,
    normalizeAccession: normalizeAccession,
    insdcDbForAccession: insdcDbForAccession,
    isPlausibleInsdcAccession: isPlausibleInsdcAccession,
    fetchInsdcDefinition: fetchInsdcDefinition,
    sampleVoucherLabels: sampleVoucherLabels,
    sampleVoucherSummary: sampleVoucherSummary,
    sampleSearchHaystack: sampleSearchHaystack,
    sampleMatchesQuery: sampleMatchesQuery,
    SampleRefPicker: SampleRefPicker,
    InsdcAccessionField: InsdcAccessionField
  };
})();

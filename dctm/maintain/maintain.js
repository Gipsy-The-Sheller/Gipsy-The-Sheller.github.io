/* Immersive DCTM maintenance mode — experimental prototype.
 *
 * Left: PDF (PDF.js text layer) / Pensoft JATS XML preview.
 * Right: collapsible workbench for the current LITid and its linked
 *        TAXid / SMPid / molecular records.
 */
(function () {
  'use strict';

  const { createApp } = Vue;
  const DmsCoordinate = (window.DmsCoordinate && window.DmsCoordinate.component)
    ? window.DmsCoordinate.component
    : null;
  const MolecularTools = window.DctmMolecularTools || {};
  const SampleRefPicker = MolecularTools.SampleRefPicker || null;
  const SampleCopyField = MolecularTools.SampleCopyField || null;
  const InsdcAccessionField = MolecularTools.InsdcAccessionField || null;
  const PhotoTools = window.DctmPhotoTools || {};
  const PhotoField = PhotoTools.PhotoField || null;
  function normalizePhotoFieldValue(value) {
    if (!PhotoTools || typeof PhotoTools.entriesToValue !== 'function') return value;
    return PhotoTools.entriesToValue(PhotoTools.normalizeEntries(value));
  }

  const LS_KEY = 'dctm-immersive-maintenance-v1';
  const LANG_KEY = 'dctm-immersive-lang';
  const PAGE_STEP = 20;
  const META_KEYS = ['contributors', 'provenance', 'verification', 'verifications'];

  const CORS_PROXIES = [
    function (u) { return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u); },
    function (u) { return 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u); },
    function (u) { return 'https://corsproxy.io/?url=' + encodeURIComponent(u); }
  ];

  const TAXONOMY_LEVEL_OPTIONS = [
    'Species', 'Subspecies', 'Variety', 'Genus', 'Subgenus', 'Tribe',
    'Subfamily', 'Family', 'Superfamily', 'Order', 'Subclass'
  ];
  const TAXONOMY_TYPE_OPTIONS = [
    'new taxon', 'new combination', 'new status', 'new nomen', 'new synonym', 'type species designation', 'common record', 're-description'
  ];
  const TAXONOMY_EXTENSION_TYPES = ['common record', 're-description'];
  const TAXONOMY_TYPE_SPECIES_MODES = ['monotypy', 'original_designation', 'tautonymy'];
  const TAXONOMY_TYPE_SPECIES_HOST_TYPES = ['new taxon', 'new status', 'new nomen'];
  const TAXONOMY_TYPE_SPECIES_LEVELS = ['species', 'subspecies'];
  const TAXONOMY_INHERIT_REQUIRED_TYPES = [
    'new combination', 'new status', 'new nomen', 'common record', 're-description'
  ];
  const TAXONOMY_INHERITABLE_TYPES = [
    'new taxon', 'new combination', 'new status', 'new nomen'
  ];
  const TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS = [
    'name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id',
    'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url'
  ];
  const TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS = [
    'name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id',
    'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url',
    'valid_tax_id', 'verbatim_old_name'
  ];
  const TAXONOMY_NAME_FORBIDDEN_TYPES = ['common record', 're-description', 'new synonym', 'type species designation'];
  function isTaxonomyExtensionType(recType) {
    return TAXONOMY_EXTENSION_TYPES.indexOf(String(recType === null || recType === undefined ? '' : recType).trim()) !== -1;
  }
  const TAXONOMY_HIGHER_TAXON_DEPRECATED_LABEL = ['higher taxon（已弃用）', 'higher taxon (deprecated)'];
  function isTaxonomyValidTaxIdDisabledType(recType) {
    return String(recType === null || recType === undefined ? '' : recType).trim() !== 'new synonym';
  }
  function isGenusLevel(level) {
    return String(level === null || level === undefined ? '' : level).trim().toLowerCase() === 'genus';
  }
  function isTypeSpeciesLevel(level) {
    return TAXONOMY_TYPE_SPECIES_LEVELS.indexOf(String(level === null || level === undefined ? '' : level).trim().toLowerCase()) !== -1;
  }
  function synonymLevelsCompatible(a, b) {
    const la = String(a === null || a === undefined ? '' : a).trim().toLowerCase();
    const lb = String(b === null || b === undefined ? '' : b).trim().toLowerCase();
    if (!la || !lb) return true;
    if (la === lb) return true;
    return (la === 'species' && lb === 'subspecies') || (la === 'subspecies' && lb === 'species');
  }
  const CHINA_PROVINCES = [
    '北京市', '天津市', '河北省', '山西省', '内蒙古自治区', '辽宁省', '吉林省', '黑龙江省',
    '上海市', '江苏省', '浙江省', '安徽省', '福建省', '江西省', '山东省', '河南省',
    '湖北省', '湖南省', '广东省', '广西壮族自治区', '海南省', '重庆市', '四川省', '贵州省',
    '云南省', '西藏自治区', '陕西省', '甘肃省', '青海省', '宁夏回族自治区', '新疆维吾尔自治区',
    '台湾省', '香港特别行政区', '澳门特别行政区'
  ];

  const DATASET_LABELS = {
    literature: ['文献', 'Literature'],
    taxonomy: ['分类', 'Taxonomy'],
    sample: ['样本', 'Sample'],
    molecular: ['分子资源', 'Molecular']
  };

  const SAMPLE_TYPE_STATUS_LABELS = {
    holotype: ['正模', 'Holotype'],
    paratype: ['副模', 'Paratype'],
    non_type: ['非模式标本', 'Non-type'],
    lectotype: ['选模', 'Lectotype']
  };

  const FIELD_DEFS = {
    literature: [
      { key: 'title', labelZh: '题名', labelEn: 'Title', type: 'textarea', full: true },
      { key: 'authors', labelZh: '作者（; 分隔，支持 AUTHid 搜索）', labelEn: 'Authors (semicolon-delimited; AUTHid searchable)', type: 'authors', full: true },
      { key: 'journal', labelZh: '期刊', labelEn: 'Journal', type: 'text' },
      { key: 'year', labelZh: '年份', labelEn: 'Year', type: 'text' },
      { key: 'volume', labelZh: '卷', labelEn: 'Volume', type: 'text' },
      { key: 'issue', labelZh: '期', labelEn: 'Issue', type: 'text' },
      { key: 'pages', labelZh: '页码范围', labelEn: 'Pages', type: 'text', placeholder: '如 62–69' },
      { key: 'article_number', labelZh: '文章编号', labelEn: 'Article number', type: 'text', placeholder: '如 e12345 / 106999' },
      { key: 'doi', labelZh: 'DOI', labelEn: 'DOI', type: 'text' },
      { key: 'url', labelZh: 'URL', labelEn: 'URL', type: 'url' },
      { key: 'zoobank', labelZh: 'ZooBank LSID', labelEn: 'ZooBank LSID', type: 'text', full: true },
      { key: 'is_oa', labelZh: '开放获取', labelEn: 'Open Access', type: 'select', options: [
        { value: '', labelZh: '—', labelEn: '—' },
        { value: 'true', labelZh: '是 true', labelEn: 'Yes true' },
        { value: 'false', labelZh: '否 false', labelEn: 'No false' }
      ] },
      { key: 'abstract', labelZh: '摘要', labelEn: 'Abstract', type: 'textarea', full: true, rows: 3 }
    ],
    taxonomy: [
      { key: 'name', labelZh: '学名', labelEn: 'Name', type: 'text' },
      { key: 'chinese_name', labelZh: '中文名', labelEn: 'Chinese name', type: 'text' },
      { key: 'level', labelZh: '级别', labelEn: 'Level', type: 'select', options: TAXONOMY_LEVEL_OPTIONS },
      { key: 'type', labelZh: '类型', labelEn: 'Type', type: 'select', options: TAXONOMY_TYPE_OPTIONS, optionLabels: { 'higher taxon': TAXONOMY_HIGHER_TAXON_DEPRECATED_LABEL } },
      { key: 'type_species_mode', labelZh: '属模式种指定方式', labelEn: 'Type species designation mode', type: 'radio', full: true, options: [
        { value: 'monotypy', labelZh: '单型', labelEn: 'Monotypy' },
        { value: 'original_designation', labelZh: '原始指定（人工指定）', labelEn: 'Original designation' },
        { value: 'tautonymy', labelZh: '属种同名', labelEn: 'Absolute tautonymy' }
      ], hintZh: '仅当 level 为 Genus 且 type 为 new taxon 时必填。', hintEn: 'Required when level is Genus and type is new taxon.' },
      { key: 'type_species_id', labelZh: '模式种 TAXid', labelEn: 'Type species TAXid', type: 'taxon_ref', full: true,
        hintZh: '属级 new taxon 的原始指定 / 单型 / 同名，以及 type species designation 后续指定均必填；允许 Species 或 Subspecies。',
        hintEn: 'Required for original designation / monotypy / tautonymy on a genus new taxon and for subsequent type species designation records; Species or Subspecies allowed.' },
      { key: 'rank', labelZh: '阶元', labelEn: 'Rank', type: 'text' },
      { key: 'authority', labelZh: '命名人/年份', labelEn: 'Authority', type: 'text' },
      { key: 'valid_tax_id', labelZh: '指定新分类 TAXid', labelEn: 'Designated new taxon TAXid', type: 'taxon_ref', full: true,
        hintZh: '仅 new synonym 必填；其他类型不显示此字段。',
        hintEn: 'Required for new synonym only; hidden for all other types.' },
      { key: 'zoobank', labelZh: 'ZooBank LSID', labelEn: 'ZooBank LSID', type: 'text', full: true },
      { key: 'lit_id', labelZh: '母级文献（LITid）', labelEn: 'Mother literature (LITid)', type: 'lit_ref', full: true, hintZh: 'new synonym / type species designation / re-description 必填；re-description 用于标明重新描述该分类单元的文献。', hintEn: 'Required for new synonym, type species designation and re-description; for re-description it identifies the publication re-describing the inherited taxon.' },
      { key: 'inherited_tax_id', labelZh: '继承 / 旧名 TAXid', labelEn: 'Inherited / old-name TAXid', type: 'taxon_ref', full: true,
        hintZh: 'new combination / new status / new nomen / common record / re-description 必填，只能继承 new taxon / new combination / new status / new nomen；不能继承 common record / re-description。new synonym 时为旧名 TAXid（可留空待补，但留空时禁止星标为 validated）；type species designation 时继承属级 new taxon / new status / new nomen TAXid（level 必须为 Genus）。common record / re-description 不保存名称；re-description 的级别也仅显示并由继承 TAXid 派生。',
        hintEn: 'Required for new combination / new status / new nomen / common record / re-description (inheritable types: new taxon / new combination / new status / new nomen; common record / re-description cannot be inherited). For new synonym this is the old-name TAXid (may be blank temporarily; verification blocked until linked). For type species designation inherit a genus-level new taxon / new status / new nomen TAXid (level Genus). common record / re-description store no name; re-description level is also display-only and derived from the inherited TAXid.' },
      { key: 'verbatim_old_name', labelZh: '旧名原文（占位）', labelEn: 'Verbatim old name (placeholder)', type: 'text', full: true,
        showIf: { key: 'type', value: 'new synonym' }, placeholder: '旧名 TAXid 尚未关联时用于占位/搜索' },
      { key: 'parent_tax_id', labelZh: '上一级分类（TAXid）', labelEn: 'Parent taxonomy (TAXid)', type: 'taxon_ref', full: true },
      { key: 'description', labelZh: '描述', labelEn: 'Description', type: 'textarea', full: true, rows: 3 },
      { key: 'distribution', labelZh: '分布（仅文字，不纳入审计）', labelEn: 'Distribution (text only, excluded from audit)', type: 'textarea', full: true, rows: 2,
        hintZh: '可选字段；仅保存文字，不参与核验哈希 / 审计。',
        hintEn: 'Optional free-text field; excluded from the verification hash / audit.' },
      { key: 'images', labelZh: '照片链接（主要为非 voucher 生态照，不纳入审计）', labelEn: 'Photo URLs (mainly non-voucher ecological photos; excluded from audit)', type: 'photos', full: true,
        hintZh: '可选字段；主要用于非 voucher 的生态照 / 活体照片。粘贴 URL 后可加载预览并人工裁剪（多物种合一的图版可只保留单一物种），裁剪参数随照片保存并在下次展示自动应用；不参与核验哈希 / 审计。',
        hintEn: 'Optional field; mainly non-voucher ecological / live photos. Paste a URL to load a preview and crop manually (crop one species from a multi-species plate); crop parameters are saved with the photo and applied automatically when displayed again. Excluded from the verification hash / audit.' }
    ],
    sample: [
      { key: 'tax_id', labelZh: '分类 TAXid', labelEn: 'Taxon TAXid', type: 'taxon_ref', full: true,
        hintZh: '可输入 TAXid，或从候选列表中选择；common record / re-description 会分别显示 CR / RD 引文标签。',
        hintEn: 'Enter a TAXid or pick from the list; common records / re-descriptions are labelled with CR / RD citations.' },
      { key: 'collector', labelZh: '采集者', labelEn: 'Collector', type: 'text' },
      { key: 'type_status', labelZh: '模式状态', labelEn: 'Type status', type: 'select', options: [
        { value: '', labelZh: '—', labelEn: '—' },
        { value: 'holotype', labelZh: '正模 Holotype', labelEn: 'Holotype' },
        { value: 'paratype', labelZh: '副模 Paratype', labelEn: 'Paratype' },
        { value: 'non_type', labelZh: '非模式标本 Non-type', labelEn: 'Non-type' },
        { value: 'lectotype', labelZh: '选模 Lectotype', labelEn: 'Lectotype' }
      ] },
      { key: 'country', labelZh: '国家', labelEn: 'Country', type: 'select', options: [
        { value: 'China', labelZh: '中国 China', labelEn: 'China' },
        { value: 'Other', labelZh: '其他国家 Other', labelEn: 'Other' }
      ] },
      { key: 'province', labelZh: '省 / 自治区 / 直辖市', labelEn: 'Province / region', type: 'select', options: CHINA_PROVINCES },
      { key: 'voucher', labelZh: '凭证标本（机构 + 编号）', labelEn: 'Voucher (institution + number)', type: 'voucher', full: true,
        hintZh: '选择收藏机构并输入馆藏编号；可添加多个凭证条目。',
        hintEn: 'Select an institution and enter its catalog number; multiple voucher entries are allowed.' },
      { key: 'latitude', labelZh: '纬度', labelEn: 'Latitude', type: 'text' },
      { key: 'longitude', labelZh: '经度', labelEn: 'Longitude', type: 'text' },
      { key: 'altitude', labelZh: '海拔', labelEn: 'Altitude', type: 'text', placeholder: '如 1200（米）',
        hintZh: '可选字段；建议填写海拔高度（米），可填负数。', hintEn: 'Optional; elevation (metres recommended). Negative values allowed.' },
      { key: 'bioproject', labelZh: 'BioProject', labelEn: 'BioProject', type: 'text' },
      { key: 'biosample', labelZh: 'BioSample', labelEn: 'BioSample', type: 'text' },
      { key: 'images', labelZh: '照片链接（支持预览与裁剪）', labelEn: 'Photo URLs (preview & crop)', type: 'photos', full: true,
        hintZh: '外部照片链接；粘贴 URL 后可加载预览并人工裁剪（多物种合一的图版可只保留单一物种），裁剪参数随照片保存并在下次展示自动应用；会在 SMPid、直接上级 TAXid 与有效 TAXid 页面展示并按需懒加载。',
        hintEn: 'External photo URLs; paste a URL to load a preview and crop manually (crop one species from a multi-species plate); crop parameters are saved with the photo and applied automatically when displayed again. Shown on the SMPid, direct parent TAXid and valid TAXid pages; lazy-loaded.' },
      { key: 'verbatim_locality', labelZh: '原始采集地点描述', labelEn: 'Original locality description', type: 'textarea', full: true, rows: 2,
        hintZh: '尽量使用源语言。', hintEn: 'Use the source language when possible.' },
      { key: 'description', labelZh: '描述', labelEn: 'Description', type: 'textarea', full: true, rows: 2 }
    ],
    molecular: [
      { key: 'type', labelZh: '类型', labelEn: 'Type', type: 'select', options: [
        'dna_barcode', 'genome_assembly', 'sra', 'bioproject', 'biosample'
      ] },
      { key: 'accession', labelZh: 'Accession（INSDC）', labelEn: 'Accession (INSDC)', type: 'text',
        hintZh: '输入 INSDC 登录号后自动抓取 Definition（题名）并下拉显示，点击可填入标题。',
        hintEn: 'Enter an INSDC accession to fetch its Definition (title) into a dropdown; click to fill the title.' },
      { key: 'database', labelZh: '数据库', labelEn: 'Database', type: 'text' },
      { key: 'title', labelZh: '题名 / 物种', labelEn: 'Title / species', type: 'text', full: true },
      { key: 'markers', labelZh: 'Markers', labelEn: 'Markers', type: 'text', full: true },
      { key: 'smp_ids', labelZh: '关联 SMPid（搜索 SMPid 或 机构缩写 编号）', labelEn: 'Linked SMPid (search SMPid or institution abbr + number)', type: 'list', full: true,
        hintZh: '可按 SMPid 搜索，或输入凭证格式（如 IZ CAS 12345、NMNS 8469-010）；可关联多个。',
        hintEn: 'Search by SMPid or type a voucher string (e.g. IZ CAS 12345, NMNS 8469-010); multiple links allowed.' },
      { key: 'lit_id', labelZh: '来源文献（LITid）', labelEn: 'Source literature (LITid)', type: 'lit_ref', full: true },
      { key: 'notes', labelZh: '备注', labelEn: 'Notes', type: 'textarea', full: true, rows: 2 }
    ]
  };

  const ENTRY_COLLECTION = {
    literature: 'literature',
    taxonomy: 'taxonomy',
    sample: 'sample',
    molecular: 'molecular'
  };

  const DEFAULT_TARGET_FIELD = {
    literature: 'title',
    taxonomy: 'name',
    sample: 'description',
    molecular: 'title'
  };

  const TEXTAREA_APPEND_FIELDS = ['abstract', 'description', 'notes', 'verbatim_locality', 'reference', 'distribution'];

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function uid() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    } catch (e) { /* ignore */ }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function normalizeSearchText(value) {
    let text = String(value === null || value === undefined ? '' : value);
    try { text = text.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* ignore */ }
    return text.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function normalizeAuthorToken(token) {
    const s = String(token === null || token === undefined ? '' : token).trim();
    if (/^auth-/i.test(s)) return 'AUTH-' + s.slice(5).trim();
    return s;
  }

  function searchTerms(query) {
    return normalizeSearchText(query).split(/\s+/).filter(Boolean);
  }

  function matchesSearchTerms(hay, query) {
    const terms = searchTerms(query);
    if (!terms.length) return true;
    const text = normalizeSearchText(hay);
    return terms.every(function (term) { return text.indexOf(term) !== -1; });
  }

  function taxonomistSearchHay(t) {
    if (!t) return '';
    return [t.id, t.name, t.full_name, t.orcid, t.zoobank, t.notes]
      .concat(Array.isArray(t.aliases) ? t.aliases : [])
      .filter(function (x) { return x !== null && x !== undefined && String(x).trim() !== ''; })
      .join(' ');
  }

  function setDatalistOptions() {
    /* placeholder kept for readability; real logic lives in the component methods */
  }

  /* ---------- Reusable field box component ---------- */

  const MaintVoucherField = {
    name: 'MaintVoucherField',
    props: {
      modelValue: { type: [Array, String], default: function () { return []; } },
      institutions: { type: Array, default: function () { return []; } },
      lang: { type: String, default: 'zh' },
      disabled: { type: Boolean, default: false }
    },
    emits: ['update:modelValue'],
    computed: {
      entries() {
        let raw = this.modelValue;
        if (typeof raw === 'string' && raw.trim()) {
          try {
            const parsed = JSON.parse(raw);
            raw = Array.isArray(parsed) ? parsed : [];
          } catch (e) {
            raw = [];
          }
        }
        if (!Array.isArray(raw)) return [];
        return raw.filter((x) => x !== null && x !== undefined).map((entry) => {
          if (entry && typeof entry === 'object') {
            return {
              institution: String(entry.institution !== undefined ? entry.institution : (entry.institution_id || '')),
              number: String(entry.number !== undefined ? entry.number : (entry.voucher_number || entry.code || ''))
            };
          }
          return { institution: '', number: String(entry) };
        });
      },
      institutionOptions() {
        const list = (Array.isArray(this.institutions) ? this.institutions : []).filter((inst) => inst && inst.id);
        const seen = {};
        const out = [];
        list.forEach((inst) => {
          const id = String(inst.id);
          if (seen[id]) return;
          seen[id] = true;
          out.push(inst);
        });
        this.entries.forEach((entry) => {
          const id = String(entry.institution || '');
          if (id && !seen[id]) {
            seen[id] = true;
            out.push({ id: id, abbreviation: id, name: '' });
          }
        });
        out.sort((a, b) => String(a.abbreviation || a.name || a.id).localeCompare(String(b.abbreviation || b.name || b.id)));
        return out;
      }
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? (en || zh || '') : (zh || en || ''); },
      instLabel(inst) {
        if (!inst) return '';
        const abbr = String(inst.abbreviation || '').trim();
        const name = String(inst.name || inst.name_en || '').trim();
        if (abbr && name) return abbr + ' · ' + name;
        return abbr || name || String(inst.id || '');
      },
      emitEntries(next) {
        this.$emit('update:modelValue', next.map((entry) => ({
          institution: String(entry.institution || '').trim(),
          number: String(entry.number || '').trim()
        })));
      },
      updateEntry(idx, key, value) {
        if (this.disabled) return;
        const next = this.entries.map((entry) => ({ institution: entry.institution, number: entry.number }));
        if (!next[idx]) return;
        next[idx][key] = value;
        this.emitEntries(next);
      },
      addEntry() {
        if (this.disabled) return;
        const next = this.entries.map((entry) => ({ institution: entry.institution, number: entry.number }));
        next.push({ institution: '', number: '' });
        this.emitEntries(next);
      },
      removeEntry(idx) {
        if (this.disabled) return;
        const next = this.entries.filter((_, i) => i !== idx).map((entry) => ({ institution: entry.institution, number: entry.number }));
        this.emitEntries(next);
      }
    },
    template: `
      <div class="m-voucher-field">
        <div v-if="entries.length" class="m-voucher-rows">
          <div class="m-voucher-row" v-for="(entry, idx) in entries" :key="idx">
            <select class="m-voucher-inst" :value="entry.institution" :disabled="disabled" :aria-label="L('收藏机构', 'Institution')" @change="updateEntry(idx, 'institution', $event.target.value)">
              <option value="">{{ L('— 选择机构 —', '— Select institution —') }}</option>
              <option v-for="inst in institutionOptions" :key="inst.id" :value="inst.id">{{ instLabel(inst) }}</option>
            </select>
            <input class="m-voucher-num" type="text" :value="entry.number" :disabled="disabled" :placeholder="L('编号 / 馆藏号', 'Number / catalog no.')" :aria-label="L('凭证编号', 'Voucher number')" @input="updateEntry(idx, 'number', $event.target.value)">
            <button type="button" class="m-voucher-remove" :disabled="disabled" :title="L('移除凭证', 'Remove voucher')" :aria-label="L('移除凭证', 'Remove voucher')" @click="removeEntry(idx)">×</button>
          </div>
        </div>
        <p v-else class="m-field-hint">{{ L('暂无凭证标本条目；点击下方按钮添加。', 'No voucher entries yet; use the button below to add one.') }}</p>
        <button type="button" class="m-add-btn m-voucher-add" :disabled="disabled" @click="addEntry">＋ {{ L('添加凭证标本', 'Add voucher') }}</button>
      </div>
    `
  };

  const MaintAuthorField = {
    name: 'MaintAuthorField',
    props: {
      modelValue: { type: String, default: '' }
    },
    data() {
      return { query: '', open: false };
    },
    computed: {
      tokens() {
        const raw = String(this.modelValue || '').trim();
        if (!raw) return [];
        return raw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((token) => {
          const norm = normalizeAuthorToken(token);
          const isAuth = /^AUTH-/i.test(norm);
          const who = isAuth && this.$root.findTaxonomist ? this.$root.findTaxonomist(norm) : null;
          return {
            raw: norm,
            kind: isAuth ? 'auth' : 'text',
            id: isAuth ? norm : '',
            known: !isAuth || !!who,
            name: who ? String(who.name || who.full_name || norm) : ''
          };
        });
      },
      queryMatches() {
        const q = this.query;
        if (!q || !q.trim()) return [];
        const list = Array.isArray(this.$root.taxonomists) ? this.$root.taxonomists : [];
        return list.filter((t) => t && t.id && matchesSearchTerms(taxonomistSearchHay(t), q))
          .slice()
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
          .slice(0, 20);
      }
    },
    methods: {
      emitTokens(list) {
        const out = (list || []).map((t) => {
          if (typeof t === 'string') return t;
          return (t && (t.raw || t.value || t.id)) || '';
        }).map(normalizeAuthorToken).filter(Boolean);
        const seen = {};
        const dedup = [];
        out.forEach((token) => {
          if (seen[token]) return;
          seen[token] = true;
          dedup.push(token);
        });
        this.$emit('update:modelValue', dedup.join('; '));
      },
      removeToken(idx) {
        const list = this.tokens.map((t) => t.raw);
        list.splice(idx, 1);
        this.emitTokens(list);
      },
      moveToken(idx, delta) {
        const list = this.tokens.map((t) => t.raw);
        const target = idx + delta;
        if (target < 0 || target >= list.length) return;
        const moved = list[idx];
        list[idx] = list[target];
        list[target] = moved;
        this.emitTokens(list);
      },
      onFreeChange(idx, event) {
        const pieces = String(event && event.target ? event.target.value : '').split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
        const list = this.tokens.map((t) => t.raw);
        list.splice(idx, 1, ...(pieces.length ? pieces : ['']));
        this.emitTokens(list.filter((s) => String(s).trim() !== ''));
      },
      convertToAuth(idx, taxonomist) {
        if (!taxonomist || !taxonomist.id) return;
        const list = this.tokens.map((t) => t.raw);
        list[idx] = String(taxonomist.id);
        this.emitTokens(list);
      },
      pick(taxonomist) {
        if (!taxonomist || !taxonomist.id) return;
        this.emitTokens(this.tokens.map((t) => t.raw).concat([String(taxonomist.id)]));
        this.query = '';
        this.open = false;
        if (this.$refs.search) this.$refs.search.blur();
      },
      addFreeTokens() {
        const pieces = String(this.query || '').split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
        if (!pieces.length) return;
        this.emitTokens(this.tokens.map((t) => t.raw).concat(pieces));
        this.query = '';
        this.open = false;
        if (this.$refs.search) this.$refs.search.blur();
      },
      onEnter() {
        const q = normalizeSearchText(this.query);
        if (!q) return;
        const exact = this.queryMatches.find((t) => {
          const keys = [t.id, t.name, t.full_name]
            .concat(Array.isArray(t.aliases) ? t.aliases : [])
            .filter(Boolean)
            .map((x) => normalizeSearchText(x));
          return keys.indexOf(q) !== -1 || normalizeSearchText(t.id) === normalizeSearchText(normalizeAuthorToken(this.query));
        });
        if (exact) this.pick(exact);
        else this.addFreeTokens();
      },
      onFocus() {
        this.open = true;
      },
      onBlur() {
        const self = this;
        setTimeout(function () { self.open = false; }, 180);
      }
    },
    template: `
      <div class="m-author-field">
        <div v-if="tokens.length" class="m-author-list">
          <div class="m-author-token" v-for="(tok, idx) in tokens" :key="tok.raw + '|' + idx" :class="tok.kind === 'auth' ? 'is-auth' : 'is-free'">
            <template v-if="tok.kind === 'auth'">
              <span class="m-author-badge auth">AUTHid</span>
              <span v-if="tok.known" class="m-author-name">{{ tok.name }}</span>
              <span v-else class="m-author-unknown">{{ $root.L('未登记 AUTHid', 'Unregistered AUTHid') }}</span>
            </template>
            <template v-else>
              <span class="m-author-badge free">Free</span>
              <input class="m-author-free-input" type="text" :value="tok.raw" :placeholder="$root.L('非标准作者字符串', 'Free-text author')" @change="onFreeChange(idx, $event)" @keydown.enter.prevent="$event.target.blur()">
            </template>
            <span class="m-author-actions">
              <button type="button" class="m-author-move" :disabled="idx === 0" :title="$root.L('上移作者', 'Move author up')" :aria-label="$root.L('上移作者', 'Move author up')" @click="moveToken(idx, -1)">↑</button>
              <button type="button" class="m-author-move" :disabled="idx === tokens.length - 1" :title="$root.L('下移作者', 'Move author down')" :aria-label="$root.L('下移作者', 'Move author down')" @click="moveToken(idx, 1)">↓</button>
              <button type="button" class="m-author-remove" :title="$root.L('移除', 'Remove')" :aria-label="$root.L('移除作者', 'Remove author')" @click="removeToken(idx)">×</button>
            </span>
          </div>
        </div>
        <p v-else class="m-author-empty">{{ $root.L('暂无作者；可搜索 AUTHid 添加标准作者，或直接输入作者名后用 ; 分隔。', 'No authors yet; search an AUTHid to add a standard author, or type names separated by ;.') }}</p>
        <div class="m-author-add">
          <input ref="search" class="m-author-search" type="text" v-model="query" autocomplete="off" spellcheck="false"
                 @focus="onFocus" @input="open = true" @keydown.enter.prevent="onEnter" @keydown.esc.prevent="open = false" @blur="onBlur"
                 :placeholder="$root.L('搜索 AUTHid（AUTHid / 姓名 / 全名 / 别名 / ORCID / ZooBank），或输入作者名后回车', 'Search AUTHid (AUTHid / name / full name / alias / ORCID / ZooBank), or type names and press Enter')">
          <div v-if="open && (queryMatches.length || query.trim())" class="m-author-menu" role="listbox">
            <button type="button" class="m-author-option" v-for="t in queryMatches" :key="'auth-opt-' + t.id" role="option"
                    @pointerdown.prevent="pick(t)" @keydown.enter.prevent="pick(t)" @keydown.space.prevent="pick(t)">
              <span class="m-author-option-name">{{ t.name }}<template v-if="t.full_name"> · {{ t.full_name }}</template></span>
              <span class="m-author-option-meta">{{ [t.id, (t.aliases || []).join('; '), t.orcid, t.zoobank].filter(Boolean).join(' · ') }}</span>
            </button>
            <button v-if="query.trim()" type="button" class="m-author-option is-free" role="option"
                    @pointerdown.prevent="addFreeTokens" @keydown.enter.prevent="addFreeTokens" @keydown.space.prevent="addFreeTokens">
              <span class="m-author-option-name">+ {{ $root.L('作为非标准作者添加：', 'Add as free-text author: ') }}{{ query.trim() }}</span>
            </button>
          </div>
        </div>
      </div>
    `
  };

  const MaintRefField = {
    name: 'MaintRefField',
    props: {
      field: { type: Object, required: true },
      entry: { type: Object, required: true },
      dataset: { type: String, required: true }
    },
    data() {
      return { query: '', open: false, activeIndex: -1, dirty: false };
    },
    computed: {
      value() { return this.$root.fieldDisplayValue(this.dataset, this.entry, this.field); },
      kind() {
        return (this.field.type === 'lit_ref' || this.field.key === 'lit_id') ? 'literature' : 'taxonomy';
      },
      candidates() {
        return typeof this.$root.refCandidates === 'function'
          ? this.$root.refCandidates(this.field, this.entry, this.dataset)
          : [];
      },
      matches() {
        const terms = searchTerms(this.query);
        const list = this.candidates || [];
        if (!terms.length) return list.slice(0, 30);
        return list.filter((opt) => terms.every((term) => opt.hay.indexOf(term) !== -1)).slice(0, 40);
      },
      currentLabel() {
        return typeof this.$root.refCurrentLabel === 'function'
          ? this.$root.refCurrentLabel(this.kind, this.value)
          : '';
      },
      placeholder() {
        if (this.kind === 'literature') {
          return this.$root.L('输入题名 / 作者 / AUTHid / 年份 / LITid 搜索并点选…', 'Search title / author / AUTHid / year / LITid…');
        }
        if (this.field.key === 'inherited_tax_id') {
          if (this.entry && this.entry.type === 'new synonym') {
            return this.$root.L('搜索旧名 TAXid（可稍后补）…', 'Search old-name TAXid (can be linked later)…');
          }
          return this.$root.L('搜索可继承的 TAXid（new taxon / new combination / new status / new nomen）…', 'Search inheritable TAXid (new taxon / new combination / new status / new nomen)…');
        }
        if (this.field.key === 'type_species_id') return this.$root.L('搜索模式种 TAXid（Species / Subspecies）…', 'Search type species TAXid (Species / Subspecies)…');
        if (this.field.key === 'valid_tax_id') return this.$root.L('搜索指定的新分类 TAXid…', 'Search designated new taxon TAXid…');
        return this.$root.L('输入学名 / 中文名 / TAXid 搜索并点选…', 'Search name / Chinese name / TAXid to select…');
      }
    },
    watch: {
      value(next) {
        if (!this.open) {
          this.query = next;
          this.dirty = false;
        } else if (!next && !this.dirty) {
          this.query = '';
        }
      },
      'field.key'() {
        this.query = this.value;
        this.open = false;
        this.activeIndex = -1;
        this.dirty = false;
      }
    },
    mounted() {
      this.query = this.value;
    },
    methods: {
      onFocus() {
        this.open = true;
        this.activeIndex = -1;
        this.dirty = false;
        if (this.query === this.value) this.query = '';
        if (this.$root.setActiveTarget) this.$root.setActiveTarget(this.dataset, this.entry, this.field);
      },
      onInput(ev) {
        this.query = ev && ev.target ? ev.target.value : '';
        this.open = true;
        this.activeIndex = -1;
        this.dirty = true;
      },
      commitRaw() {
        if (this.query === this.value) return;
        if (this.$root.setFieldValue) this.$root.setFieldValue(this.dataset, this.entry, this.field, this.query);
      },
      pick(opt) {
        if (!opt || !opt.id) return;
        this.query = opt.id;
        this.open = false;
        this.activeIndex = -1;
        this.dirty = false;
        if (this.$root.setFieldValue) this.$root.setFieldValue(this.dataset, this.entry, this.field, opt.id);
        if (this.$refs.input && this.$refs.input.blur) this.$refs.input.blur();
      },
      onEnter() {
        const list = this.matches;
        if (this.activeIndex >= 0 && list[this.activeIndex]) {
          this.pick(list[this.activeIndex]);
          return;
        }
        const q = normalizeSearchText(this.query);
        const exact = list.find((opt) => normalizeSearchText(opt.id) === q);
        if (exact) {
          this.pick(exact);
          return;
        }
        if (list.length === 1 && q.length >= 2) {
          this.pick(list[0]);
          return;
        }
        this.open = false;
        this.commitRaw();
        this.dirty = false;
      },
      moveActive(dir) {
        if (!this.open) this.open = true;
        const count = this.matches.length;
        if (!count) return;
        this.activeIndex = (this.activeIndex + dir + count) % count;
      },
      onEsc() {
        this.query = this.value;
        this.open = false;
        this.activeIndex = -1;
        this.dirty = false;
      },
      onBlur() {
        const self = this;
        setTimeout(function () {
          const wasOpen = self.open;
          self.open = false;
          self.activeIndex = -1;
          if (!wasOpen) return;
          if (self.dirty) {
            const q = String(self.query || '').trim();
            if (!q || /^(TAX|LIT)-/i.test(q)) {
              self.commitRaw();
            } else {
              self.query = self.value;
            }
            self.dirty = false;
          } else {
            self.query = self.value;
          }
        }, 180);
      }
    },
    template: `
      <div class="m-ref-field">
        <input ref="input" class="m-ref-input" type="text" :value="query" autocomplete="off" spellcheck="false"
               :placeholder="placeholder"
               @focus="onFocus" @input="onInput" @blur="onBlur"
               @keydown.down.prevent="moveActive(1)" @keydown.up.prevent="moveActive(-1)"
               @keydown.enter.prevent="onEnter" @keydown.esc.prevent="onEsc">
        <div v-if="open" class="m-ref-menu" role="listbox">
          <button v-for="(opt, idx) in matches" :key="opt.id" type="button" class="m-ref-option" role="option"
                  :class="{ 'is-active': idx === activeIndex }"
                  @pointerdown.prevent="pick(opt)" @keydown.enter.prevent="pick(opt)" @keydown.space.prevent="pick(opt)">
            <span class="m-ref-option-title">{{ opt.label }}</span>
            <span class="m-ref-option-meta">{{ opt.meta }}</span>
          </button>
          <div v-if="!matches.length" class="m-ref-empty">{{ $root.L('没有匹配结果；也可直接键入 ID 后离开输入框保存', 'No matches; you can also type an ID and leave the input to save') }}</div>
        </div>
        <div v-if="currentLabel" class="m-ref-current">
          <span>{{ $root.L('当前', 'Current') }}:</span>
          <strong>{{ currentLabel }}</strong>
        </div>
      </div>
    `
  };

  const FieldBox = {
    name: 'FieldBox',
    components: Object.assign({ 'dms-coordinate': DmsCoordinate, 'sample-ref-picker': SampleRefPicker, 'insdc-accession-field': InsdcAccessionField, 'maint-voucher-field': MaintVoucherField, 'maint-author-field': MaintAuthorField, 'maint-ref-field': MaintRefField }, PhotoField ? { 'photo-field': PhotoField } : {}),
    props: {
      field: { type: Object, required: true },
      entry: { type: Object, required: true },
      dataset: { type: String, required: true }
    },
    data() {
      return { localText: null };
    },
    computed: {
      disabled() { return this.$root.isFieldDisabled(this.dataset, this.entry, this.field); },
      displayValue() { return this.$root.fieldDisplayValue(this.dataset, this.entry, this.field); },
      usesLocalText() {
        return this.field.type === 'list';
      },
      isCoordinate() {
        return this.dataset === 'sample' && (this.field.key === 'latitude' || this.field.key === 'longitude');
      },
      customMolecularControl() {
        return this.dataset === 'molecular' && (this.field.key === 'smp_ids' || this.field.key === 'accession');
      },
      isVoucherControl() {
        return this.dataset === 'sample' && this.field.key === 'voucher';
      },
      shownValue() {
        if (this.usesLocalText && this.localText !== null) return this.localText;
        return this.displayValue;
      },
      hasContent() { return this.$root.fieldHasContent(this.dataset, this.entry, this.field); },
      options() {
        const opts = this.$root.fieldOptions(this.dataset, this.field).slice();
        if (this.field.type === 'select') {
          const cur = String(this.displayValue === null || this.displayValue === undefined ? '' : this.displayValue);
          if (cur && !opts.some((opt) => String(opt.value) === cur)) {
            opts.unshift({
              value: cur,
              label: this.$root.fieldOptionLabel(this.dataset, this.field, cur) + this.$root.L('（当前值）', ' (current)')
            });
          }
        }
        return opts;
      },
      listId() { return this.$root.fieldListId(this.dataset, this.field, this.entry); },
      isActive() { return this.$root.isActiveTarget(this.dataset, this.entry, this.field); },
      applied() { return this.$root.isJustApplied(this.dataset, this.entry, this.field); },
      showActions() {
        return !this.disabled && !this.customMolecularControl && !this.isVoucherControl && this.field.type !== 'select' && this.field.type !== 'radio' && this.field.type !== 'photos' && this.field.type !== 'authors' && !!this.$root.selectedText;
      },
      hint() { return this.$root.fieldHint(this.dataset, this.entry, this.field); },
      warning() { return this.$root.fieldWarning(this.dataset, this.entry, this.field); },
      radioName() {
        return 'm-radio-' + this.dataset + '-' + String(this.entry && this.entry.id || '') + '-' + String(this.field && this.field.key || '');
      },
      controlType() {
        if (this.field.type === 'textarea' || (this.field.type === 'list' && this.field.multiline)) return 'textarea';
        if (this.field.type === 'select') return 'select';
        if (this.field.type === 'radio') return 'radio';
        return 'input';
      },
      inputType() { return this.field.type === 'url' ? 'url' : 'text'; }
    },
    methods: {
      activate() {
        if (this.disabled) return;
        this.$root.setActiveTarget(this.dataset, this.entry, this.field);
      },
      onFocus() {
        if (this.disabled) return;
        this.activate();
        if (this.usesLocalText) this.localText = this.displayValue;
      },
      onBlur() {
        if (this.usesLocalText) this.localText = null;
      },
      onInput(ev) {
        if (this.disabled) return;
        if (this.usesLocalText) this.localText = ev.target.value;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, ev.target.value);
      },
      onChange(ev) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, ev.target.value);
      },
      onPasteField(field, ev) {
        if (this.disabled || !field || field.key !== 'zoobank' || !window.DctmZoobank) return;
        const text = ev && ev.clipboardData ? ev.clipboardData.getData('text') : '';
        if (!text || !window.DctmZoobank.isUrlLike(text)) return;
        ev.preventDefault();
        this.$root.notify(this.$root.L('正在从 ZooBank 链接提取 LSID…', 'Resolving ZooBank LSID from URL…'));
        window.DctmZoobank.resolve(text).then((res) => {
          if (!res || !res.lsid) throw new Error('empty LSID');
          this.$root.setFieldValue(this.dataset, this.entry, field, res.lsid);
          this.$root.notify(this.$root.L('已提取 ZooBank LSID：', 'ZooBank LSID extracted: ') + res.lsid);
        }).catch((err) => {
          this.$root.notify(this.$root.L('ZooBank LSID 解析失败：', 'Failed to resolve ZooBank LSID: ') + (err && err.message ? err.message : String(err)));
        });
      },
      onCoordinateInput(value) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, value);
      },
      onRadioChange(value) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, value);
      },
      onSampleIdsChange(ids) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, Array.isArray(ids) ? ids : []);
      },
      onVoucherChange(entries) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, Array.isArray(entries) ? entries : []);
      },
      onPhotosChange(value) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, value);
      },
      onAuthorChange(value) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, value);
      },
      onAccessionChange(value) {
        if (this.disabled) return;
        this.$root.setFieldValue(this.dataset, this.entry, this.field, value);
      },
      onInsdcTitleApply(title) {
        if (this.disabled || !title) return;
        const titleField = (this.$root.fieldsFor(this.dataset, this.entry) || []).find((f) => f.key === 'title') || { key: 'title', type: 'text' };
        this.$root.setFieldValue(this.dataset, this.entry, titleField, title);
        this.$root.notify(this.$root.L('已填入题名', 'Title filled'));
      },
      onBoxClick() {
        if (this.disabled) return;
        this.activate();
      }
    },
    template: `
      <div class="m-field"
           :data-field="field.key"
           :data-dataset="dataset"
           :class="{ 'is-full': field.full, 'is-active-target': isActive, 'is-disabled': disabled, 'has-box-actions': showActions, 'just-applied': applied }"
           @click="onBoxClick">
        <div class="m-field-head">
          <label class="m-field-label">{{ $root.L(field.labelZh, field.labelEn) }}</label>
          <span class="m-field-key">{{ field.key }}</span>
        </div>
        <div class="m-field-control">
          <maint-ref-field v-if="field.type === 'taxon_ref' || field.type === 'lit_ref'"
                           :field="field"
                           :entry="entry"
                           :dataset="dataset"></maint-ref-field>
          <maint-author-field v-else-if="field.type === 'authors'"
                              :model-value="displayValue"
                              @update:model-value="onAuthorChange"></maint-author-field>
          <dms-coordinate v-else-if="isCoordinate"
                          :model-value="displayValue"
                          :coordinate="field.key"
                          :disabled="disabled"
                          @update:model-value="onCoordinateInput"
                          @focus="onFocus"
                          @blur="onBlur"></dms-coordinate>
          <insdc-accession-field v-else-if="dataset === 'molecular' && field.key === 'accession'"
                                 :model-value="displayValue"
                                 :current-title="entry && entry.title ? String(entry.title) : ''"
                                 :lang="$root.lang"
                                 :disabled="disabled"
                                 @update:model-value="onAccessionChange"
                                 @apply-title="onInsdcTitleApply"></insdc-accession-field>
          <sample-ref-picker v-else-if="dataset === 'molecular' && field.key === 'smp_ids'"
                             :model-value="Array.isArray(entry[field.key]) ? entry[field.key] : []"
                             :samples="$root.sampleCatalog"
                             :institutions="$root.institutionCatalog"
                             :lang="$root.lang"
                             :disabled="disabled"
                             @update:model-value="onSampleIdsChange"></sample-ref-picker>
          <maint-voucher-field v-else-if="dataset === 'sample' && field.key === 'voucher'"
                               :model-value="Array.isArray(entry.voucher) ? entry.voucher : []"
                               :institutions="$root.institutionCatalog"
                               :lang="$root.lang"
                               :disabled="disabled"
                               @update:model-value="onVoucherChange"></maint-voucher-field>
          <photo-field v-else-if="field.type === 'photos'"
                       :model-value="entry[field.key]"
                       :lang="$root.lang"
                       :disabled="disabled"
                       @update:model-value="onPhotosChange"></photo-field>
          <textarea v-else-if="controlType === 'textarea'"
                    :value="shownValue"
                    :disabled="disabled"
                    :rows="field.rows || 2"
                    :placeholder="field.placeholder || ''"
                    @focus="onFocus"
                    @blur="onBlur"
                    @input="onInput"></textarea>
          <select v-else-if="controlType === 'select'"
                  :value="displayValue"
                  :disabled="disabled"
                  @focus="onFocus"
                  @change="onChange">
            <option v-for="opt in options" :key="String(opt.value)" :value="opt.value">{{ opt.label }}</option>
          </select>
          <div v-else-if="controlType === 'radio'" class="m-radio-group" role="radiogroup">
            <label v-for="opt in options" :key="String(opt.value)" class="m-radio-option" :class="{ active: String(displayValue) === String(opt.value) }">
              <input type="radio" :name="radioName" :value="opt.value" :checked="String(displayValue) === String(opt.value)" :disabled="disabled" @change="onRadioChange(opt.value)" @focus="onFocus">
              <span>{{ opt.label }}</span>
            </label>
          </div>
          <input v-else
                 :type="inputType"
                 :value="shownValue"
                 :disabled="disabled"
                 :list="listId || null"
                 :placeholder="field.placeholder || ''"
                 autocomplete="off"
                 spellcheck="false"
                 @focus="onFocus"
                 @blur="onBlur"
                 @input="onInput"
                 @paste="onPasteField(field, $event)">
          <div v-if="showActions" class="m-box-actions" @mousedown.prevent>
            <button type="button" class="m-mini-btn plus"
                    @mousedown.prevent
                    @click.stop="$root.applyToEntryField(dataset, entry, field, 'append')"
                    :title="$root.L('追加选中文本 (+)', 'Append selected text (+)')">+</button>
            <button v-if="hasContent" type="button" class="m-mini-btn rep"
                    @mousedown.prevent
                    @click.stop="$root.applyToEntryField(dataset, entry, field, 'replace')"
                    :title="$root.L('替换为选中文本 (r)', 'Replace with selected text (r)')">r</button>
          </div>
        </div>
        <p v-if="hint" class="m-field-hint">{{ hint }}</p>
        <p v-if="warning" class="m-field-warning">{{ warning }}</p>
      </div>
    `
  };

  /* ---------- App ---------- */

  const app = createApp({
    components: { 'field-box': FieldBox, 'dms-coordinate': DmsCoordinate, 'sample-ref-picker': SampleRefPicker, 'sample-copy-field': SampleCopyField, 'insdc-accession-field': InsdcAccessionField },
    data() {
      return {
        lang: 'zh',
        loading: true,
        loadError: '',
        dataVersion: 0,

        // source / viewer state
        sourceMode: 'pdf',
        pdfUrl: '',
        pdfLoading: false,
        pdfLoaded: false,
        pdfError: '',
        pdfStatus: '',
        pdfLabel: '',
        pdfPageCount: 0,
        pdfRendered: 0,
        pdfRotation: 0,
        libraryPdfs: [],
        libraryPdfId: '',

        xmlUrl: '',
        xmlLoading: false,
        xmlLoaded: false,
        xmlError: '',
        xmlStatus: '',
        xmlLabel: '',
        xmlText: '',
        xmlMeta: null,

        // selection state
        selectedText: '',
        selectionMenu: null,
        activeTarget: null,
        activeRecordKey: '',
        appliedKey: '',

        // workspace
        currentLitId: '',
        litIdInput: '',
        draftLitIds: [],
        workspace: null,
        saveState: 'saved',

        // UI state
        mobilePane: 'literature',
        literatureSort: 'time_desc',
        taxonomySort: 'time_desc',
        profileReviewer: { name: '', contact: '', orcid: '' },
        openSections: {
          literature: true,
          taxonomy: true,
          sample: true,
          molecular: true
        },
        expandedEntries: {},
        sectionFilters: { taxonomy: '', sample: '', molecular: '' },
        sectionLimits: { taxonomy: PAGE_STEP, sample: PAGE_STEP, molecular: PAGE_STEP },
        toast: '',
        toastUndo: false
      };
    },
    computed: {
      saveStateLabel() {
        if (this.saveState === 'saving') return this.L('保存中…', 'Saving…');
        if (this.saveState === 'error') return this.L('本地保存失败', 'Local save failed');
        return this.L('已保存到本地', 'Saved locally');
      },
      sourceStatusText() {
        if (this.sourceMode === 'pdf') {
          if (this.pdfError) return this.pdfError;
          if (this.pdfLoading) return this.pdfStatus || this.L('正在加载 PDF…', 'Loading PDF…');
          if (this.pdfLoaded) return this.pdfStatus;
          return '';
        }
        if (this.xmlError) return this.xmlError;
        if (this.xmlLoading) return this.xmlStatus || this.L('正在加载 XML…', 'Loading XML…');
        if (this.xmlLoaded) return this.xmlStatus;
        return '';
      },
      sourceStatusError() {
        return this.sourceMode === 'pdf' ? !!this.pdfError : !!this.xmlError;
      },
      sourceStatusLoading() {
        return this.sourceMode === 'pdf' ? this.pdfLoading : this.xmlLoading;
      },
      selectedPreview() {
        const t = this.selectedText || '';
        return t.length > 64 ? t.slice(0, 64) + '…' : t;
      },
      floatMenuStyle() {
        const m = this.selectionMenu;
        if (!m) return { display: 'none' };
        return { left: m.left + 'px', top: m.top + 'px' };
      },
      activeTargetResolved() {
        const t = this.activeTarget;
        const ws = this.workspace;
        if (!t || !ws) return null;
        const entries = this.entriesFor(t.dataset);
        const entry = entries.find(function (e) { return e && e.id === t.recordId; });
        const field = this.fieldsFor(t.dataset, entry).find(function (f) { return f.key === t.field; });
        if (!entry || !field) return null;
        return { dataset: t.dataset, entry: entry, field: field };
      },
      activeTargetShortLabel() {
        const t = this.activeTargetResolved;
        if (!t) return '';
        let name = t.entry.id;
        if (t.dataset === 'literature') name = t.entry.title || t.entry.id;
        else if (t.dataset === 'taxonomy') name = this.taxonomyDisplayName(t.entry) || t.entry.id;
        else if (t.dataset === 'sample') name = this.sampleEntryTitle(t.entry);
        else if (t.dataset === 'molecular') name = this.molecularEntryTitle(t.entry);
        if (name.length > 28) name = name.slice(0, 28) + '…';
        return this.datasetLabel(t.dataset) + ' · ' + name + ' · ' + t.field.key;
      },
      literatureOptions() {
        if (!this.dataVersion) return [];
        const map = new Map();
        (this._base ? this._base.literature : []).forEach((lit) => { if (lit && lit.id) map.set(lit.id, lit); });
        Object.keys((this._overlay && this._overlay.creations) || {}).forEach((key) => {
          if (key.indexOf('literature:') !== 0) return;
          const id = key.slice('literature:'.length);
          if (!id || map.has(id)) return;
          const c = this._overlay.creations[key];
          if (!c || !c.record) return;
          const rec = clone(c.record);
          if (window.DctmOverlayStore) window.DctmOverlayStore.applyEditsToRecord('literature', rec, this._overlay, id);
          map.set(id, rec);
        });
        const rows = Array.from(map.values()).map((lit) => ({
          id: lit.id,
          label: this.litOptionLabel(lit),
          title: String(lit.title || ''),
          year: Number(lit.year_int || String(lit.year || '').slice(0, 4)) || 0
        }));
        const mode = this.literatureSort || 'time_desc';
        rows.sort((a, b) => {
          const nameCmp = String(a.title || a.label || a.id).localeCompare(String(b.title || b.label || b.id), undefined, { numeric: true, sensitivity: 'base' });
          if (mode === 'name_asc') return nameCmp;
          if (mode === 'name_desc') return -nameCmp;
          const dy = (a.year || 0) - (b.year || 0);
          if (mode === 'time_asc') return dy || nameCmp;
          return -dy || nameCmp;
        });
        return rows;
      },
      draftLitOptions() {
        if (!this.dataVersion) return [];
        const ids = (this.draftLitIds || []).slice();
        if (this.workspace && this.workspace.isNewLit && this.workspace.litId && ids.indexOf(this.workspace.litId) === -1) {
          ids.push(this.workspace.litId);
        }
        return ids.map((id) => {
          let lit = null;
          if (this.currentLitId === id && this.workspace) lit = this.workspace.literature;
          else {
            const saved = this._store && this._store.workspaces && this._store.workspaces[id];
            if (saved && saved.literature) lit = saved.literature;
            if (!lit) lit = this.overlayLiteratureRecord(id);
          }
          return { id: id, label: this.L('草稿', 'Draft') + ' · ' + (lit && lit.title ? lit.title : id) };
        });
      },
      filteredTaxa() {
        if (!this.workspace) return [];
        const q = this.normalizeQuery(this.sectionFilters.taxonomy);
        const list = this.workspace.taxonomy.filter((entry) => this.entryMatchesFilter('taxonomy', entry, q)).slice();
        const mode = this.taxonomySort || 'time_desc';
        const nameOf = (entry) => String(this.taxonomyDisplayName(entry) || entry.id || '');
        const timeOf = (entry) => {
          const litId = entry && entry.lit_id ? String(entry.lit_id) : '';
          let lit = litId && this._baseMaps && this._baseMaps.literature ? this._baseMaps.literature[litId] : null;
          if (!lit && this._base && Array.isArray(this._base.literature)) {
            lit = this._base.literature.find((l) => l && String(l.id) === litId) || null;
          }
          const raw = (lit && (lit.year_int || lit.year)) || (entry && entry.year) || '';
          const y = parseInt(String(raw).slice(0, 4), 10);
          return isNaN(y) ? 0 : y;
        };
        const nameCmp = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true, sensitivity: 'base' }) || String(a.id).localeCompare(String(b.id));
        const timeCmpAsc = (a, b) => (timeOf(a) - timeOf(b)) || nameCmp(a, b);
        const timeCmpDesc = (a, b) => (timeOf(b) - timeOf(a)) || nameCmp(a, b);
        if (mode === 'name_asc') list.sort(nameCmp);
        else if (mode === 'name_desc') list.sort((a, b) => nameCmp(b, a));
        else if (mode === 'time_asc') list.sort(timeCmpAsc);
        else list.sort(timeCmpDesc);
        return list;
      },
      filteredSamples() {
        if (!this.workspace) return [];
        const q = this.normalizeQuery(this.sectionFilters.sample);
        return this.workspace.sample.filter((entry) => this.entryMatchesFilter('sample', entry, q));
      },
      filteredMolecular() {
        if (!this.workspace) return [];
        const q = this.normalizeQuery(this.sectionFilters.molecular);
        return this.workspace.molecular.filter((entry) => this.entryMatchesFilter('molecular', entry, q));
      },
      institutionCatalog() {
        return this._base && Array.isArray(this._base.institutions) ? this._base.institutions : [];
      },
      taxonomists() {
        return this._base && Array.isArray(this._base.taxonomists) ? this._base.taxonomists : [];
      },
      taxonomistById() {
        const map = {};
        this.taxonomists.forEach((t) => {
          if (!t || !t.id) return;
          const id = normalizeAuthorToken(t.id);
          map[id] = t;
          map[id.toUpperCase()] = t;
        });
        return map;
      },
      sampleCatalog() {
        if (!this._base) return [];
        const map = new Map();
        (this._base.sample || []).forEach((s) => { if (s && s.id) map.set(String(s.id), s); });
        if (this.workspace) {
          const deleted = (this.workspace.deleted && Array.isArray(this.workspace.deleted.sample))
            ? this.workspace.deleted.sample.map((id) => String(id)) : [];
          deleted.forEach((id) => map.delete(id));
          (this.workspace.sample || []).forEach((s) => { if (s && s.id) map.set(String(s.id), s); });
        }
        Object.keys((this._overlay && this._overlay.creations) || {}).forEach((key) => {
          if (key.indexOf('sample:') !== 0) return;
          const id = key.slice('sample:'.length);
          if (!id || map.has(id)) return;
          const c = this._overlay.creations[key];
          if (!c || !c.record) return;
          const rec = clone(c.record);
          if (window.DctmOverlayStore) window.DctmOverlayStore.applyEditsToRecord('sample', rec, this._overlay, id);
          map.set(id, rec);
        });
        return Array.from(map.values());
      },
      visibleTaxa() { return this.filteredTaxa.slice(0, this.sectionLimits.taxonomy); },
      visibleSamples() { return this.filteredSamples.slice(0, this.sectionLimits.sample); },
      visibleMolecular() { return this.filteredMolecular.slice(0, this.sectionLimits.molecular); },
      xmlHighlighted() { return this.highlightXml(this.xmlText); },
      xmlMatchedLit() {
        if (!this.xmlMeta) return null;
        const doi = String(this.xmlMeta.doi || '').trim().toLowerCase();
        const title = String(this.xmlMeta.title || '').trim().toLowerCase();
        if (!doi && !title) return null;
        const list = this._base ? this._base.literature : [];
        for (let i = 0; i < list.length; i += 1) {
          const lit = list[i];
          if (!lit || lit.id === this.currentLitId) continue;
          const ldoi = String(lit.doi || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
          if (doi && ldoi && doi === ldoi) return lit;
          if (title && String(lit.title || '').trim().toLowerCase() === title) return lit;
        }
        return null;
      },
      datalistTaxa() {
        if (!this.dataVersion) return [];
        const map = new Map();
        if (this.workspace && this.workspace.taxonomy) {
          this.workspace.taxonomy.forEach((t) => { if (t && t.id) map.set(t.id, t); });
        }
        const base = this._baseTaxMap || {};
        const deletedTaxa = (this.workspace && this.workspace.deleted && Array.isArray(this.workspace.deleted.taxonomy))
          ? this.workspace.deleted.taxonomy : [];
        Object.keys(base).forEach((id) => {
          if (!map.has(id) && deletedTaxa.indexOf(id) === -1) map.set(id, base[id]);
        });
        Object.keys((this._overlay && this._overlay.creations) || {}).forEach((key) => {
          if (key.indexOf('taxonomy:') !== 0) return;
          const id = key.slice('taxonomy:'.length);
          if (!id || map.has(id) || deletedTaxa.indexOf(id) !== -1) return;
          const c = this._overlay.creations[key];
          if (!c || !c.record) return;
          const rec = clone(c.record);
          if (window.DctmOverlayStore) window.DctmOverlayStore.applyEditsToRecord('taxonomy', rec, this._overlay, id);
          map.set(id, rec);
        });
        const list = Array.from(map.values());
        list.sort((a, b) => String(this.taxonomyDisplayName(a)).localeCompare(String(this.taxonomyDisplayName(b))));
        return list;
      },
      datalistInheritableTaxa() {
        return this.datalistTaxa.filter((t) => this.isInheritableTaxon(t));
      },
      datalistLiterature() {
        if (!this.dataVersion) return [];
        const map = new Map();
        (this._base ? this._base.literature : []).forEach((l) => { if (l && l.id) map.set(l.id, l); });
        if (this.workspace && this.workspace.literature && this.workspace.literature.id) {
          map.set(this.workspace.literature.id, this.workspace.literature);
        }
        Object.keys((this._overlay && this._overlay.creations) || {}).forEach((key) => {
          if (key.indexOf('literature:') !== 0) return;
          const id = key.slice('literature:'.length);
          if (!id || map.has(id)) return;
          const c = this._overlay.creations[key];
          if (!c || !c.record) return;
          const rec = clone(c.record);
          if (window.DctmOverlayStore) window.DctmOverlayStore.applyEditsToRecord('literature', rec, this._overlay, id);
          map.set(id, rec);
        });
        return Array.from(map.values());
      }
    },
    methods: {
      /* ---------- i18n / notifications ---------- */

      L(zh, en) {
        return this.lang === 'en' ? (en || zh || '') : (zh || en || '');
      },
      setLang(lang) {
        if (lang !== 'zh' && lang !== 'en') return;
        this.lang = lang;
        try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* ignore */ }
      },
      notify(message, undoAction) {
        if (!message) return;
        this.toast = message;
        this.toastUndo = typeof undoAction === 'function';
        this._undoAction = typeof undoAction === 'function' ? undoAction : null;
        if (this._toastTimer) clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
          this.toast = '';
          this.toastUndo = false;
          this._undoAction = null;
        }, 3200);
      },
      runUndo() {
        const fn = this._undoAction;
        this._undoAction = null;
        this.toastUndo = false;
        this.toast = '';
        if (this._toastTimer) {
          clearTimeout(this._toastTimer);
          this._toastTimer = null;
        }
        if (typeof fn === 'function') fn();
      },
      datasetLabel(dataset) {
        const pair = DATASET_LABELS[dataset];
        return pair ? this.L(pair[0], pair[1]) : String(dataset || '');
      },
      normalizeQuery(q) {
        return String(q === null || q === undefined ? '' : q).trim().toLowerCase();
      },

      /* ---------- base loading & workspaces ---------- */

      async fetchJson(url) {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
        return res.json();
      },
      async loadBaseData() {
        this.loading = true;
        this.loadError = '';
        try {
          const results = await Promise.all([
            this.fetchJson('../../literature.json'),
            this.fetchJson('../../taxonomy.json'),
            this.fetchJson('../../sample.json'),
            this.fetchJson('../../molecular_resources.json'),
            this.fetchJson('../../institutions.json').catch(() => []),
            this.fetchJson('../../taxonomists.json').catch(() => [])
          ]);
          this._base = {
            literature: Array.isArray(results[0]) ? results[0] : [],
            taxonomy: Array.isArray(results[1]) ? results[1] : [],
            sample: Array.isArray(results[2]) ? results[2] : [],
            molecular: Array.isArray(results[3]) ? results[3] : [],
            institutions: Array.isArray(results[4]) ? results[4] : [],
            taxonomists: Array.isArray(results[5]) ? results[5] : []
          };
          this._baseMaps = {
            literature: {},
            taxonomy: {},
            sample: {},
            molecular: {}
          };
          this._baseMaps.literature = this._base.literature.reduce((acc, r) => { if (r && r.id) acc[r.id] = r; return acc; }, {});
          this._baseMaps.taxonomy = this._base.taxonomy.reduce((acc, r) => { if (r && r.id) acc[r.id] = r; return acc; }, {});
          this._baseMaps.sample = this._base.sample.reduce((acc, r) => { if (r && r.id) acc[r.id] = r; return acc; }, {});
          this._baseMaps.molecular = this._base.molecular.reduce((acc, r) => { if (r && r.id) acc[r.id] = r; return acc; }, {});
          this._baseLitMap = this._baseMaps.literature;
          this._baseTaxMap = this._baseMaps.taxonomy;
          const Store = window.DctmOverlayStore;
          if (!Store) throw new Error('dctm-overlay-store.js is not loaded');
          const legacyStore = this.loadStore();
          let overlay = await Store.loadOverlay();
          let migration = null;
          if (Store.legacyStoreHasChanges(legacyStore)) {
            migration = await Store.migrateLegacyImmersive(legacyStore, this._baseMaps, { clearLegacy: true });
            overlay = migration.overlay;
          }
          this._overlay = Store.normalizeOverlay(overlay);
          this._store = {
            schema: 2,
            lastLitId: legacyStore && typeof legacyStore.lastLitId === 'string' ? legacyStore.lastLitId : '',
            workspaces: {}
          };
          this.writeStore();
          this.refreshDraftLitIds();
          this.dataVersion += 1;

          const params = new URLSearchParams(window.location.search);
          const queryId = params.get('litid') || params.get('lit') || '';
          let target = queryId;
          if (!target) target = this._store.lastLitId || '';
          if (!target || !this.hasLiteratureId(target)) {
            target = this.defaultLiteratureId();
          }
          if (!target) throw new Error(this.L('没有可用的文献记录', 'No literature records available'));
          this.currentLitId = target;
          this.loadWorkspaceState(target);
          this.ensurePdfJs();
          this.loading = false;
          if (migration && migration.migrated) {
            const c = migration.counts || { edits: 0, creations: 0, deletions: 0 };
            if (c.edits || c.creations || c.deletions) {
              this.notify(this.L(
                '已把旧的沉浸式维护草稿迁移到共享维护数据（修改 ' + c.edits + ' / 新建 ' + c.creations + ' / 删除 ' + c.deletions + '）',
                'Migrated legacy immersive drafts into shared maintenance data (' + c.edits + ' edits / ' + c.creations + ' creations / ' + c.deletions + ' deletions)'
              ));
            }
          }
        } catch (e) {
          this.loadError = this.L('加载基础数据失败：', 'Failed to load base data: ') + (e && e.message ? e.message : String(e));
          this.loading = false;
        }
      },
      defaultLiteratureId() {
        const samples = this._base ? this._base.sample : [];
        for (let i = 0; i < samples.length; i += 1) {
          const tax = this._baseTaxMap && samples[i] && this._baseTaxMap[samples[i].tax_id];
          if (tax && tax.lit_id && this._baseLitMap[tax.lit_id]) return tax.lit_id;
        }
        return this._base && this._base.literature[0] ? this._base.literature[0].id : '';
      },
      overlayLiteratureRecord(id) {
        const key = 'literature:' + String(id || '');
        const c = this._overlay && this._overlay.creations && this._overlay.creations[key];
        return c && c.record ? c.record : null;
      },
      hasLiteratureId(id) {
        if (!id) return false;
        if (this._baseLitMap && this._baseLitMap[id]) return true;
        return !!this.overlayLiteratureRecord(id);
      },
      refreshDraftLitIds() {
        const ids = [];
        Object.keys((this._overlay && this._overlay.creations) || {}).forEach((key) => {
          if (key.indexOf('literature:') !== 0) return;
          const id = key.slice('literature:'.length);
          if (!id || (this._baseLitMap && this._baseLitMap[id])) return;
          if (ids.indexOf(id) === -1) ids.push(id);
        });
        (this.draftLitIds || []).forEach((id) => {
          if (ids.indexOf(id) === -1 && !(this._baseLitMap && this._baseLitMap[id])) ids.push(id);
        });
        this.draftLitIds = ids;
      },
      loadStore() {
        try {
          const raw = localStorage.getItem(LS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.workspaces && typeof parsed.workspaces === 'object') {
              return parsed;
            }
          }
        } catch (e) { /* ignore */ }
        return { schema: 1, lastLitId: '', workspaces: {} };
      },
      blankLiterature(id) {
        return {
          id: id,
          title: '',
          authors: '',
          journal: '',
          year: '',
          volume: '',
          issue: '',
          pages: '',
          article_number: '',
          doi: '',
          url: '',
          zoobank: '',
          is_oa: '',
          abstract: '',
          source: 'maintenance',
          _isNew: true
        };
      },
      buildBaseWorkspace(litId) {
        const Store = window.DctmOverlayStore;
        const overlay = this._overlay || (Store ? Store.emptyOverlay() : { edits: {}, creations: {}, deletions: {} });
        const isDeleted = (dataset, id) => !!(overlay.deletions && overlay.deletions[dataset + ':' + id]);
        const creationFor = (dataset, id) => {
          const c = overlay.creations && overlay.creations[dataset + ':' + id];
          return c && c.record ? c.record : null;
        };
        const applyEdits = (dataset, record) => {
          if (!record) return record;
          if (Store) Store.applyEditsToRecord(dataset, record, overlay, record.id);
          return record;
        };

        const litBase = this._baseLitMap[litId];
        const litCreated = !litBase ? creationFor('literature', litId) : null;
        let lit = null;
        let isNewLit = !litBase;
        if (litCreated) {
          lit = clone(litCreated);
          lit.id = litId;
          lit._isNew = true;
          isNewLit = true;
        } else if (litBase) {
          lit = clone(litBase);
        } else {
          lit = this.blankLiterature(litId);
        }
        applyEdits('literature', lit);

        const taxa = [];
        const taxSeen = new Set();
        this._base.taxonomy.forEach((t) => {
          if (!t || !t.id || taxSeen.has(t.id)) return;
          const linked = t.lit_id === litId || (Array.isArray(t.lit_ids) && t.lit_ids.indexOf(litId) !== -1);
          if (!linked || isDeleted('taxonomy', t.id)) return;
          const rec = clone(t);
          applyEdits('taxonomy', rec);
          taxa.push(rec);
          taxSeen.add(t.id);
        });
        Object.keys(overlay.creations || {}).forEach((key) => {
          const c = overlay.creations[key];
          if (!c || c.dataset !== 'taxonomy' || !c.record || !c.id) return;
          const id = String(c.id);
          if (taxSeen.has(id) || isDeleted('taxonomy', id)) return;
          const rec = c.record;
          const linked = rec.lit_id === litId || (Array.isArray(rec.lit_ids) && rec.lit_ids.indexOf(litId) !== -1);
          if (!linked) return;
          const copy = clone(rec);
          copy.id = id;
          copy._isNew = true;
          applyEdits('taxonomy', copy);
          taxa.push(copy);
          taxSeen.add(id);
        });
        const taxIds = new Set(taxa.map((t) => t.id));

        const samples = [];
        const sampleSeen = new Set();
        this._base.sample.forEach((s) => {
          if (!s || !s.id || sampleSeen.has(s.id)) return;
          const linked = s.lit_id === litId || (s.tax_id && taxIds.has(s.tax_id));
          if (!linked || isDeleted('sample', s.id)) return;
          const rec = clone(s);
          applyEdits('sample', rec);
          samples.push(rec);
          sampleSeen.add(s.id);
        });
        Object.keys(overlay.creations || {}).forEach((key) => {
          const c = overlay.creations[key];
          if (!c || c.dataset !== 'sample' || !c.record || !c.id) return;
          const id = String(c.id);
          if (sampleSeen.has(id) || isDeleted('sample', id)) return;
          const rec = c.record;
          const linked = rec.lit_id === litId || (rec.tax_id && taxIds.has(rec.tax_id));
          if (!linked) return;
          const copy = clone(rec);
          copy.id = id;
          copy._isNew = true;
          applyEdits('sample', copy);
          samples.push(copy);
          sampleSeen.add(id);
        });
        const sampleIds = new Set(samples.map((s) => s.id));

        const molecular = [];
        const molSeen = new Set();
        this._base.molecular.forEach((m) => {
          if (!m || !m.id || molSeen.has(m.id)) return;
          const linked = m.lit_id === litId || (Array.isArray(m.smp_ids) && m.smp_ids.some((id) => sampleIds.has(id)));
          if (!linked || isDeleted('molecular', m.id)) return;
          const rec = clone(m);
          applyEdits('molecular', rec);
          molecular.push(rec);
          molSeen.add(m.id);
        });
        Object.keys(overlay.creations || {}).forEach((key) => {
          const c = overlay.creations[key];
          if (!c || c.dataset !== 'molecular' || !c.record || !c.id) return;
          const id = String(c.id);
          if (molSeen.has(id) || isDeleted('molecular', id)) return;
          const rec = c.record;
          const linked = rec.lit_id === litId || (Array.isArray(rec.smp_ids) && rec.smp_ids.some((sid) => sampleIds.has(sid)));
          if (!linked) return;
          const copy = clone(rec);
          copy.id = id;
          copy._isNew = true;
          applyEdits('molecular', copy);
          molecular.push(copy);
          molSeen.add(id);
        });

        const deleted = { taxonomy: [], sample: [], molecular: [] };
        ['taxonomy', 'sample', 'molecular'].forEach((dataset) => {
          const prefix = dataset + ':';
          Object.keys(overlay.deletions || {}).forEach((key) => {
            if (key.indexOf(prefix) === 0) deleted[dataset].push(key.slice(prefix.length));
          });
        });

        return {
          litId: litId,
          isNewLit: isNewLit,
          literature: lit,
          taxonomy: taxa,
          sample: samples,
          molecular: molecular,
          deleted: deleted,
          origins: this.blankOrigins()
        };
      },
      blankOrigins() {
        return { literature: {}, taxonomy: {}, sample: {}, molecular: {} };
      },
      normalizeWorkspace(ws) {
        if (!ws || typeof ws !== 'object') return ws;
        ['taxonomy', 'sample', 'molecular'].forEach((key) => {
          if (!Array.isArray(ws[key])) ws[key] = [];
        });
        if (!ws.deleted || typeof ws.deleted !== 'object') ws.deleted = {};
        ['taxonomy', 'sample', 'molecular'].forEach((key) => {
          if (!Array.isArray(ws.deleted[key])) ws.deleted[key] = [];
        });
        if (!ws.origins || typeof ws.origins !== 'object' || Array.isArray(ws.origins)) ws.origins = this.blankOrigins();
        ['literature', 'taxonomy', 'sample', 'molecular'].forEach((key) => {
          if (!ws.origins[key] || typeof ws.origins[key] !== 'object' || Array.isArray(ws.origins[key])) ws.origins[key] = {};
        });
        return ws;
      },
      workspaceValuesEqual(a, b) {
        const norm = (value) => {
          if (value === null || value === undefined) return '';
          if (typeof value === 'object') return JSON.stringify(value);
          return String(value);
        };
        return norm(a) === norm(b);
      },
      workspaceRecordsEqual(dataset, a, b) {
        const clean = (record) => {
          const out = {};
          Object.keys(record || {}).forEach((key) => {
            if (key.charAt(0) === '_' || META_KEYS.indexOf(key) !== -1) return;
            out[key] = record[key];
          });
          if (dataset === 'taxonomy') this.sanitizeTaxonomyRecord(out);
          return out;
        };
        const left = clean(a);
        const right = clean(b);
        const keys = new Set(Object.keys(left).concat(Object.keys(right)));
        for (const key of keys) {
          if (!this.workspaceValuesEqual(left[key], right[key])) return false;
        }
        return true;
      },
      recordEntryOrigin(dataset, entry) {
        if (!this.workspace || !entry || !entry.id) return;
        if (entry._isNew) return;
        const base = this._baseMaps && this._baseMaps[dataset] && this._baseMaps[dataset][entry.id];
        if (!base) return;
        if (!this.workspace.origins || typeof this.workspace.origins !== 'object') this.workspace.origins = this.blankOrigins();
        if (!this.workspace.origins[dataset] || typeof this.workspace.origins[dataset] !== 'object') this.workspace.origins[dataset] = {};
        if (!this.workspace.origins[dataset][entry.id]) this.workspace.origins[dataset][entry.id] = clone(base);
      },
      workspaceHasLocalChanges(ws) {
        if (ws === undefined) ws = this.workspace;
        if (!ws) return false;
        const litId = ws.litId || (ws.literature && ws.literature.id) || '';
        const litBase = litId && this._baseLitMap ? this._baseLitMap[litId] : null;
        if (!litBase) return true;
        if (!ws.literature || !this.workspaceRecordsEqual('literature', litBase, ws.literature)) return true;
        const baseMaps = this._baseMaps || {};
        const datasets = ['taxonomy', 'sample', 'molecular'];
        for (let i = 0; i < datasets.length; i += 1) {
          const ds = datasets[i];
          const baseMap = baseMaps[ds] || {};
          const deleted = ws.deleted && Array.isArray(ws.deleted[ds]) ? ws.deleted[ds] : [];
          for (let j = 0; j < deleted.length; j += 1) {
            if (baseMap[deleted[j]]) return true;
          }
          const list = Array.isArray(ws[ds]) ? ws[ds] : [];
          for (let j = 0; j < list.length; j += 1) {
            const entry = list[j];
            if (!entry || !entry.id) continue;
            const canonical = baseMap[entry.id];
            if (!canonical) return true;
            if (!this.workspaceRecordsEqual(ds, canonical, entry)) return true;
          }
        }
        return false;
      },
      reconcileEntryDraft(dataset, canonical, entry, origin) {
        const merged = clone(canonical);
        const keys = new Set(Object.keys(origin || {}).concat(Object.keys(entry || {})).concat(Object.keys(canonical || {})));
        let pending = false;
        let conflicts = 0;
        let cleaned = 0;
        keys.forEach((key) => {
          if (key.charAt(0) === '_' || META_KEYS.indexOf(key) !== -1) return;
          if (dataset === 'taxonomy' && key === 'name' &&
              (isTaxonomyExtensionType(canonical && canonical.type) || isTaxonomyExtensionType(entry && entry.type))) return;
          if (dataset === 'taxonomy' && key === 'level' &&
              (String((canonical && canonical.type) || '') === 're-description' || String((entry && entry.type) || '') === 're-description')) return;
          const o = origin ? origin[key] : undefined;
          const l = entry ? entry[key] : undefined;
          const c = canonical ? canonical[key] : undefined;
          if (this.workspaceValuesEqual(l, o)) return;
          if (this.workspaceValuesEqual(c, l)) {
            cleaned += 1;
            return;
          }
          if (this.workspaceValuesEqual(c, o)) {
            if (l === undefined) delete merged[key];
            else merged[key] = l;
            pending = true;
            return;
          }
          if (l === undefined) delete merged[key];
          else merged[key] = l;
          pending = true;
          conflicts += 1;
        });
        return { merged: merged, pending: pending, conflicts: conflicts, cleaned: cleaned };
      },
      reconcileSavedWorkspace(saved, litId) {
        const fresh = this.normalizeWorkspace(this.buildBaseWorkspace(litId));
        const savedOrigins = saved && saved.origins && typeof saved.origins === 'object' ? saved.origins : null;
        const result = {
          litId: litId,
          isNewLit: fresh.isNewLit,
          literature: clone(fresh.literature),
          taxonomy: [],
          sample: [],
          molecular: [],
          deleted: { taxonomy: [], sample: [], molecular: [] },
          origins: this.blankOrigins()
        };
        let cleaned = 0;
        let conflicts = 0;
        const canonicalLit = this._baseLitMap && this._baseLitMap[litId] ? this._baseLitMap[litId] : null;
        const savedLit = saved && saved.literature ? clone(saved.literature) : null;

        if (!savedLit) {
          result.literature = clone(fresh.literature);
          result.isNewLit = !canonicalLit;
        } else if (saved.isNewLit || savedLit._isNew) {
          if (canonicalLit) {
            if (this.workspaceRecordsEqual('literature', canonicalLit, savedLit)) {
              result.literature = clone(canonicalLit);
              result.isNewLit = false;
              cleaned += 1;
            } else {
              conflicts += 1;
              const kept = clone(savedLit);
              delete kept._isNew;
              kept._syncConflict = true;
              result.literature = kept;
              result.isNewLit = false;
              result.origins.literature[litId] = clone(canonicalLit);
            }
          } else {
            const kept = clone(savedLit);
            kept._isNew = true;
            result.literature = kept;
            result.isNewLit = true;
          }
        } else if (canonicalLit) {
          const litOriginStore = savedOrigins && savedOrigins.literature ? savedOrigins.literature : null;
          const origin = litOriginStore && litOriginStore[litId]
            ? clone(litOriginStore[litId])
            : clone(canonicalLit);
          const rec = this.reconcileEntryDraft('literature', canonicalLit, savedLit, origin);
          cleaned += rec.cleaned;
          conflicts += rec.conflicts;
          if (rec.pending) {
            result.literature = rec.merged;
            if (rec.conflicts) result.literature._syncConflict = true;
            result.origins.literature[litId] = clone(origin);
          } else {
            result.literature = clone(canonicalLit);
          }
        } else {
          const kept = clone(savedLit);
          kept._isNew = true;
          result.literature = kept;
          result.isNewLit = true;
        }

        const datasets = ['taxonomy', 'sample', 'molecular'];
        datasets.forEach((ds) => {
          const canonicalMap = (this._baseMaps && this._baseMaps[ds]) || {};
          const pendingDeleted = new Set();
          const savedDeleted = saved && saved.deleted && Array.isArray(saved.deleted[ds]) ? saved.deleted[ds] : [];
          savedDeleted.forEach((id) => {
            if (!id) return;
            if (canonicalMap[id]) {
              pendingDeleted.add(id);
              result.deleted[ds].push(id);
            } else {
              cleaned += 1;
            }
          });
          const resultList = [];
          (fresh[ds] || []).forEach((entry) => {
            if (!entry || !entry.id || pendingDeleted.has(entry.id)) return;
            resultList.push(clone(entry));
          });
          const savedList = saved && Array.isArray(saved[ds]) ? saved[ds] : [];
          savedList.forEach((savedEntry) => {
            if (!savedEntry || !savedEntry.id) return;
            const id = String(savedEntry.id);
            if (pendingDeleted.has(id)) return;
            const entry = clone(savedEntry);
            const canonical = canonicalMap[id];
            if (entry._isNew) {
              if (!canonical) {
                const idx = resultList.findIndex((x) => x.id === id);
                if (idx >= 0) resultList[idx] = entry; else resultList.push(entry);
                return;
              }
              if (this.workspaceRecordsEqual(ds, canonical, entry)) {
                cleaned += 1;
                return;
              }
              conflicts += 1;
              entry._isNew = false;
              entry._syncConflict = true;
              result.origins[ds][id] = clone(canonical);
              const idx = resultList.findIndex((x) => x.id === id);
              if (idx >= 0) resultList[idx] = entry; else resultList.push(entry);
              return;
            }
            if (!canonical) {
              const originStore = savedOrigins && savedOrigins[ds] ? savedOrigins[ds] : null;
              const origin = originStore && originStore[id] ? originStore[id] : null;
              if (origin && this.workspaceRecordsEqual(ds, origin, entry)) cleaned += 1;
              else conflicts += 1;
              return;
            }
            const originStore = savedOrigins && savedOrigins[ds] ? savedOrigins[ds] : null;
            const origin = originStore && originStore[id] ? clone(originStore[id]) : clone(canonical);
            const rec = this.reconcileEntryDraft(ds, canonical, entry, origin);
            cleaned += rec.cleaned;
            conflicts += rec.conflicts;
            if (rec.pending) {
              const kept = rec.merged;
              if (rec.conflicts) kept._syncConflict = true; else delete kept._syncConflict;
              result.origins[ds][id] = clone(origin);
              const idx = resultList.findIndex((x) => x.id === id);
              if (idx >= 0) resultList[idx] = kept; else resultList.push(kept);
            }
          });
          result[ds] = resultList;
        });

        const dirty = this.workspaceHasLocalChanges(result);
        if (!dirty) {
          return { workspace: this.normalizeWorkspace(fresh), clean: true, changed: true, cleaned: cleaned, conflicts: conflicts };
        }
        return { workspace: this.normalizeWorkspace(result), clean: false, changed: true, cleaned: cleaned, conflicts: conflicts };
      },
      loadWorkspaceState(litId) {
        if (!this._store) this._store = { schema: 2, lastLitId: '', workspaces: {} };
        this.workspace = this.normalizeWorkspace(this.buildBaseWorkspace(litId));
        this._store.lastLitId = litId;
        this.writeStore();
        this.resetInteractionState();
      },
      async onExternalOverlayChange() {
        if (!window.DctmOverlayStore || this.loading) return;
        if (this.saveState === 'saving' || this._saveTimer) return;
        try {
          const overlay = await window.DctmOverlayStore.loadOverlay();
          this._overlay = overlay;
          this.refreshDraftLitIds();
          if (this.workspace && this.currentLitId) {
            this.loadWorkspaceState(this.currentLitId);
            this.notify(this.L('已同步主页面维护数据', 'Synced maintenance drafts from the main page'));
          }
        } catch (e) { /* ignore */ }
      },
      resetInteractionState() {
        this.selectedText = '';
        this.selectionMenu = null;
        this.activeTarget = null;
        this.activeRecordKey = '';
        this.appliedKey = '';
        this.expandedEntries = {};
        this.sectionFilters = { taxonomy: '', sample: '', molecular: '' };
        this.sectionLimits = { taxonomy: PAGE_STEP, sample: PAGE_STEP, molecular: PAGE_STEP };
        this._lastRange = null;
        this._undoAction = null;
        this.toastUndo = false;
        this.toast = '';
      },
      writeStore() {
        if (!this._store) return false;
        try {
          const persistent = {
            schema: 2,
            lastLitId: this._store.lastLitId || '',
            workspaces: {}
          };
          localStorage.setItem(LS_KEY, JSON.stringify(persistent));
          this._store.schema = 2;
          this._store.workspaces = {};
          this.saveState = 'saved';
          return true;
        } catch (e) {
          this.saveState = 'error';
          this.notify(this.L('本地存储空间不足，无法自动保存；请导出 overlay JSON 以免丢失修改。',
            'Local storage is full and autosave failed; export the overlay JSON so your edits are not lost.'));
          return false;
        }
      },
      persistStore() {
        if (!this.workspace || !this.currentLitId) return Promise.resolve();
        if (!this._store) this._store = { schema: 2, lastLitId: '', workspaces: {} };
        this._store.lastLitId = this.currentLitId;
        this.writeStore();
        const Store = window.DctmOverlayStore;
        if (!Store) return Promise.resolve();
        const snapshot = clone(this.workspace);
        const now = new Date().toISOString();
        try {
          this._overlay = Store.applyWorkspaceToOverlay(
            Store.normalizeOverlay(clone(this._overlay || {})),
            snapshot,
            this._baseMaps || {},
            now
          );
          this.refreshDraftLitIds();
        } catch (e) { /* keep going; async update below will report */ }
        const seq = (this._overlaySaveSeq = (this._overlaySaveSeq || 0) + 1);
        this.saveState = 'saving';
        const run = () => Store.updateOverlay((overlay) => {
          return Store.applyWorkspaceToOverlay(overlay, snapshot, this._baseMaps || {}, now);
        }).then((overlay) => {
          if (seq === this._overlaySaveSeq) {
            this._overlay = overlay;
            this.refreshDraftLitIds();
            this.saveState = 'saved';
          }
          return overlay;
        }).catch(() => {
          if (seq === this._overlaySaveSeq) {
            this.saveState = 'error';
            this.notify(this.L('本地维护数据保存失败；请导出 overlay JSON 以免丢失修改。',
              'Failed to save local maintenance data; export the overlay JSON so your edits are not lost.'));
          }
        });
        this._saveChain = (this._saveChain || Promise.resolve()).then(run, run);
        return this._saveChain;
      },
      scheduleSave() {
        this.saveState = 'saving';
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
          this._saveTimer = null;
          this.persistStore();
        }, 500);
      },
      flushSave() {
        if (this._saveTimer) {
          clearTimeout(this._saveTimer);
          this._saveTimer = null;
        }
        if (this.workspace && this.currentLitId) return this.persistStore();
        return Promise.resolve();
      },
      switchLiterature(id) {
        if (!id || id === this.currentLitId) return;
        this.flushSave();
        this.currentLitId = id;
        this.refreshDraftLitIds();
        this.loadWorkspaceState(id);
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('litid', id);
          window.history.replaceState(null, '', url);
        } catch (e) { /* ignore */ }
      },
      onLitSelectChange(ev) {
        const value = ev && ev.target ? ev.target.value : '';
        if (!value || value === this.currentLitId) return;
        this.switchLiterature(value);
      },
      loadExistingLit() {
        let raw = String(this.litIdInput || '').trim();
        if (!raw) {
          this.notify(this.L('请输入现有 LITid', 'Enter an existing LITid'));
          return;
        }
        if (/[?&]litid=/i.test(raw)) {
          try {
            const u = new URL(raw, window.location.href);
            raw = String(u.searchParams.get('litid') || '').trim() || raw;
          } catch (e) { /* ignore */ }
        }
        if (!/^LIT-/i.test(raw) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
          raw = 'LIT-' + raw;
        }
        const query = raw.toLowerCase();
        const ids = [];
        Object.keys(this._baseLitMap || {}).forEach((id) => ids.push(id));
        (this.draftLitIds || []).forEach((id) => { if (ids.indexOf(id) === -1) ids.push(id); });
        if (this._store && this._store.workspaces) {
          Object.keys(this._store.workspaces).forEach((id) => { if (ids.indexOf(id) === -1) ids.push(id); });
        }
        Object.keys((this._overlay && this._overlay.creations) || {}).forEach((key) => {
          if (key.indexOf('literature:') !== 0) return;
          const id = key.slice('literature:'.length);
          if (id && ids.indexOf(id) === -1) ids.push(id);
        });
        let matched = '';
        for (let i = 0; i < ids.length; i += 1) {
          if (String(ids[i]).toLowerCase() === query) { matched = ids[i]; break; }
        }
        if (!matched) {
          this.notify(this.L('未找到现有 LITid：' + raw, 'Existing LITid not found: ' + raw));
          return;
        }
        this.litIdInput = '';
        if (matched === this.currentLitId) {
          this.notify(this.L('当前已加载文献 ' + matched, 'Already viewing literature ' + matched));
          return;
        }
        this.switchLiterature(matched);
        this.notify(this.L('已加载现有文献 ' + matched, 'Loaded existing literature ' + matched));
      },
      createNewLit() {
        this.flushSave();
        const id = 'LIT-' + uid();
        const lit = this.blankLiterature(id);
        this.draftLitIds.push(id);
        this.currentLitId = id;
        this.workspace = {
          litId: id,
          isNewLit: true,
          literature: lit,
          taxonomy: [],
          sample: [],
          molecular: [],
          deleted: { taxonomy: [], sample: [], molecular: [] },
          origins: this.blankOrigins()
        };
        this.resetInteractionState();
        this.scheduleSave();
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('litid', id);
          window.history.replaceState(null, '', url);
        } catch (e) { /* ignore */ }
        this.notify(this.L('已新建文献草稿 ', 'Created literature draft ') + id);
      },

      /* ---------- lookup & display helpers ---------- */

      fieldsFor(dataset, entry) {
        const list = FIELD_DEFS[dataset] || [];
        const rec = entry || {};
        const recType = String(rec.type || '');
        const recLevel = String(rec.level || '');
        return list.filter((field) => {
          if (dataset === 'taxonomy') {
            if (field.key === 'valid_tax_id' && isTaxonomyValidTaxIdDisabledType(recType)) return false;
            if (recType === 'new synonym') {
              if (TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.indexOf(field.key) !== -1) {
                return ['name', 'chinese_name', 'level', 'authority'].indexOf(field.key) !== -1;
              }
              if (field.key === 'type_species_mode' || field.key === 'type_species_id') return false;
            }
            if (recType === 'type species designation') {
              if (TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS.indexOf(field.key) !== -1) {
                return ['name', 'chinese_name', 'level', 'authority'].indexOf(field.key) !== -1;
              }
              if (field.key === 'type_species_mode' || field.key === 'verbatim_old_name' || field.key === 'valid_tax_id') return false;
            }
            if (field.key === 'type_species_mode') return recType === 'new taxon' && isGenusLevel(recLevel);
            if (field.key === 'type_species_id') {
              return (recType === 'new taxon' && isGenusLevel(recLevel)) || recType === 'type species designation';
            }
          }
          if (!field.showIf) return true;
          const raw = rec[field.showIf.key];
          const val = String(raw === null || raw === undefined ? '' : raw);
          return val === String(field.showIf.value);
        });
      },
      taxonomyFieldDisabledForType(recType, fieldKey) {
        const t = String(recType || '');
        if (fieldKey === 'status') return true;
        if (fieldKey === 'source_uses') return true;
        if (fieldKey === 'valid_tax_id' && isTaxonomyValidTaxIdDisabledType(t)) return true;
        if (t === 'common record' && fieldKey === 'name') return true;
        if (t === 're-description' && (fieldKey === 'name' || fieldKey === 'level')) return true;
        if (t === 'new synonym' && TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.indexOf(fieldKey) !== -1) return true;
        if (t === 'type species designation' && TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS.indexOf(fieldKey) !== -1) return true;
        return false;
      },
      sanitizeTaxonomyRecord(rec) {
        const out = rec || {};
        const type = String(out.type || '').trim();
        const level = String(out.level || '').trim();
        delete out.source_uses;
        if (type === 'common record') delete out.name;
        else if (type === 're-description') { delete out.name; delete out.level; }
        else if (type === 'new synonym') {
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
      },
      entriesFor(dataset) {
        if (!this.workspace) return [];
        if (dataset === 'literature') return this.workspace.literature ? [this.workspace.literature] : [];
        const key = ENTRY_COLLECTION[dataset];
        return key && Array.isArray(this.workspace[key]) ? this.workspace[key] : [];
      },
      entryKey(dataset, entry) {
        return String(dataset) + ':' + String(entry && entry.id);
      },
      findTaxon(id) {
        const key = String(id === null || id === undefined ? '' : id).trim();
        if (!key) return null;
        if (this.workspace && Array.isArray(this.workspace.taxonomy)) {
          for (let i = 0; i < this.workspace.taxonomy.length; i += 1) {
            if (this.workspace.taxonomy[i] && this.workspace.taxonomy[i].id === key) return this.workspace.taxonomy[i];
          }
        }
        const deletedTaxa = (this.workspace && this.workspace.deleted && Array.isArray(this.workspace.deleted.taxonomy))
          ? this.workspace.deleted.taxonomy : [];
        if (deletedTaxa.indexOf(key) !== -1) return null;
        if (this._baseTaxMap && this._baseTaxMap[key]) return this._baseTaxMap[key];
        const c = this._overlay && this._overlay.creations && this._overlay.creations['taxonomy:' + key];
        if (c && c.record) {
          const rec = clone(c.record);
          if (window.DctmOverlayStore) window.DctmOverlayStore.applyEditsToRecord('taxonomy', rec, this._overlay, key);
          return rec;
        }
        return null;
      },
      findLiterature(id) {
        const key = String(id === null || id === undefined ? '' : id).trim();
        if (!key) return null;
        if (this.workspace && this.workspace.literature && this.workspace.literature.id === key) return this.workspace.literature;
        if (this._baseLitMap && this._baseLitMap[key]) return this._baseLitMap[key];
        const created = this.overlayLiteratureRecord(key);
        if (created) return created;
        const saved = this._store && this._store.workspaces && this._store.workspaces[key];
        if (saved && saved.literature) return saved.literature;
        return null;
      },
      isInheritableTaxon(taxon) {
        return !!(taxon && TAXONOMY_INHERITABLE_TYPES.indexOf(String(taxon.type || '')) !== -1);
      },
      findTaxonomist(id) {
        const key = normalizeAuthorToken(id);
        if (!key) return null;
        const map = this.taxonomistById || {};
        return map[key] || map[key.toUpperCase()] || null;
      },
      authorKeyFields(authors) {
        const raw = String(authors === null || authors === undefined ? '' : authors).trim();
        if (!raw) return [];
        const out = [];
        const add = (value) => {
          if (value === null || value === undefined) return;
          const text = String(value).trim();
          if (text && out.indexOf(text) === -1) out.push(text);
        };
        raw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).forEach((token) => {
          add(token);
          const norm = normalizeAuthorToken(token);
          if (!/^AUTH-/i.test(norm)) return;
          const who = this.findTaxonomist(norm);
          if (!who) return;
          add(who.id);
          add(who.name);
          add(who.full_name);
          add(who.orcid);
          add(who.zoobank);
          if (Array.isArray(who.aliases)) who.aliases.forEach(add);
        });
        return out;
      },
      authorDisplay(authors) {
        return String(authors === null || authors === undefined ? '' : authors).split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((token) => {
          const norm = normalizeAuthorToken(token);
          if (/^AUTH-/i.test(norm)) {
            const who = this.findTaxonomist(norm);
            if (who) return String(who.name || who.full_name || norm);
          }
          return norm;
        }).join('; ');
      },
      refCandidates(field, entry, dataset) {
        const isLit = !!(field && (field.type === 'lit_ref' || field.key === 'lit_id'));
        if (isLit) {
          const selfId = dataset === 'literature' && entry ? String(entry.id || '') : '';
          const lits = this.datalistLiterature || [];
          return lits.filter((l) => l && l.id && String(l.id) !== selfId).map((l) => {
            const resolvedAuthors = this.authorDisplay(l.authors);
            const authorHay = this.authorKeyFields(l.authors);
            const hay = normalizeSearchText([
              l.id, l.title, l.authors, resolvedAuthors, l.journal, l.year, l.year_int, l.doi, l.url, l.zoobank
            ].concat(authorHay).filter(Boolean).join(' '));
            const title = String(l.title || '').replace(/\s+/g, ' ').trim();
            const year = l.year || l.year_int || '';
            const cite = this.literatureShortCitation(l) || resolvedAuthors || String(l.authors || '');
            return {
              id: String(l.id),
              label: title || String(l.id),
              meta: [year, cite, l.journal, l.id].filter(Boolean).join(' · '),
              hay: hay
            };
          });
        }
        let taxa = this.datalistTaxa || [];
        if (field && field.key === 'inherited_tax_id' && entry && entry.type !== 'new synonym') {
          taxa = this.datalistInheritableTaxa || [];
        }
        const selfId = dataset === 'taxonomy' && entry ? String(entry.id || '') : '';
        return taxa.filter((t) => t && t.id && String(t.id) !== selfId).map((t) => {
          const litIds = [];
          if (t.lit_id) litIds.push(t.lit_id);
          if (Array.isArray(t.lit_ids)) t.lit_ids.forEach((id) => { if (id && litIds.indexOf(id) === -1) litIds.push(id); });
          const litParts = [];
          litIds.forEach((id) => {
            const lit = this.findLiterature(id);
            if (!lit) { litParts.push(id); return; }
            litParts.push(lit.id, lit.title, lit.journal, lit.year, lit.year_int, lit.authors, this.authorDisplay(lit.authors));
            this.authorKeyFields(lit.authors).forEach((value) => litParts.push(value));
          });
          const name = this.taxonomyDisplayName(t);
          const hay = normalizeSearchText([
            name, t.name, t.chinese_name, t.type, t.level, t.family, t.genus, t.authority, t.id,
            t.parent_tax_id, t.inherited_tax_id, t.valid_tax_id, t.type_species_id, t.verbatim_old_name,
            t.lit_id, t.zoobank, t.description, t.distribution
          ].concat(litParts).filter(Boolean).join(' '));
          const label = name + (t.chinese_name ? ' · ' + t.chinese_name : '');
          const meta = [t.type || t.level || '', t.type && t.level ? t.level : '', t.family || '', t.id].filter(Boolean).join(' · ');
          return { id: String(t.id), label: label || String(t.id), meta: meta, hay: hay };
        });
      },
      refCurrentLabel(kind, id) {
        const key = String(id === null || id === undefined ? '' : id).trim();
        if (!key) return '';
        if (kind === 'literature') {
          const lit = this.findLiterature(key);
          return lit ? this.litOptionLabel(lit) : '';
        }
        const taxon = this.findTaxon(key);
        if (!taxon) return '';
        const name = this.taxonomyDisplayName(taxon);
        return name + (taxon.chinese_name ? ' · ' + taxon.chinese_name : '');
      },
      citationAuthorTokens(authors) {
        const rawOriginal = String(authors === null || authors === undefined ? '' : authors).trim();
        if (!rawOriginal) return [];
        const authSurname = (token) => {
          const norm = normalizeAuthorToken(token);
          const who = this.findTaxonomist(norm);
          const display = who && who.name ? String(who.name) : norm;
          if (display.indexOf(',') !== -1) return display.split(',')[0].trim();
          const parts = display.split(/\s+/).filter(Boolean);
          return parts.length > 1 ? parts[parts.length - 1] : display;
        };
        const raw = rawOriginal.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!raw) return [];
        const authorRe = /([A-ZÀ-ÖØ-Þ][\p{L}'’.-]+(?:\s+(?:[A-ZÀ-ÖØ-Þ][\p{L}'’.-]+|de|van|von|der|den|la|le|da|do)){0,2})\s*,\s*((?:[A-Z][a-z]?\.(?:\s*-\s*[A-Z][a-z]?\.?)?\s*)+|[A-Z][a-z]+(?:[-\s][A-Z][a-z]+)*)/gu;
        const names = [];
        for (const m of raw.matchAll(authorRe)) {
          const surname = String(m[1] || '').trim();
          if (surname && names.indexOf(surname) === -1) names.push(surname);
        }
        if (names.length) return names;
        const chunks = raw.split(/[;\n]+|\s*(?:&|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
        chunks.forEach((chunk) => {
          if (/^AUTH-/i.test(chunk)) {
            names.push(authSurname(chunk));
            return;
          }
          const beforeComma = chunk.indexOf(',') !== -1 ? chunk.split(',')[0].trim() : '';
          if (beforeComma) {
            names.push(beforeComma);
            return;
          }
          const words = chunk.split(/\s+/).filter(Boolean);
          if (words.length) names.push(words[0].replace(/[,.;]+$/g, ''));
        });
        return names.filter(Boolean);
      },
      literatureShortCitation(lit) {
        if (!lit) return '';
        const names = this.citationAuthorTokens(lit.authors);
        let authors = '';
        if (names.length === 1) authors = names[0];
        else if (names.length === 2) authors = names[0] + ' & ' + names[1];
        else if (names.length > 2) authors = names[0] + ' et al.';
        const yraw = String(lit.year || lit.year_int || '').trim();
        const ym = yraw.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
        const year = ym ? ym[1] : yraw;
        return [authors, year].filter(Boolean).join(', ');
      },
      extensionRecordCitation(taxon) {
        if (!taxon) return '';
        const recType = String(taxon.type || '').trim();
        const tag = recType === 're-description' ? 'RD' : (recType === 'common record' ? 'CR' : '');
        if (!tag) return '';
        const lit = taxon.lit_id ? this.findLiterature(taxon.lit_id) : null;
        const cite = lit ? this.literatureShortCitation(lit) : '';
        const fallback = String(taxon.lit_id || taxon.id || '?');
        return tag + ': ' + (cite || fallback);
      },
      commonRecordCitation(taxon) {
        return this.extensionRecordCitation(taxon);
      },
      taxonomyTypeSpeciesModeLabel(mode) {
        const m = String(mode === null || mode === undefined ? '' : mode).trim();
        if (m === 'monotypy') return this.L('单型', 'Monotypy');
        if (m === 'original_designation') return this.L('原始指定（人工指定）', 'Original designation');
        if (m === 'tautonymy') return this.L('属种同名', 'Absolute tautonymy');
        return m;
      },
      taxonomyDisplayName(taxon) {
        return this._taxonomyDisplayNameInternal(taxon, {});
      },
      _taxonomyDisplayNameInternal(taxon, seen) {
        if (!taxon) return '';
        const tid = String(taxon.id === null || taxon.id === undefined ? '' : taxon.id).trim();
        if (tid && seen[tid]) return String(taxon.name || taxon.verbatim_old_name || tid).trim();
        const nextSeen = Object.assign({}, seen);
        if (tid) nextSeen[tid] = true;
        const own = String(taxon.name === null || taxon.name === undefined ? '' : taxon.name).trim();
        if (taxon.type === 'type species designation') {
          const hostId = String(taxon.inherited_tax_id || '').trim();
          const host = hostId ? this.findTaxon(hostId) : null;
          let hostName = host && host.id !== taxon.id ? this._taxonomyDisplayNameInternal(host, nextSeen) : '';
          if (!hostName) hostName = hostId || this.L('[属 TAXid 待关联]', '[genus TAXid pending]');
          const spId = String(taxon.type_species_id || '').trim();
          const sp = spId ? this.findTaxon(spId) : null;
          let spName = sp && sp.id !== taxon.id ? this._taxonomyDisplayNameInternal(sp, nextSeen) : '';
          if (!spName) spName = spId || this.L('[模式种 TAXid 待关联]', '[type species TAXid pending]');
          return hostName + this.L(' — 模式种：', ' — type species: ') + spName + this.L('（后续指定）', ' (subsequent designation)');
        }
        if (taxon.type === 'new synonym') {
          const oldId = String(taxon.inherited_tax_id || '').trim();
          const oldTaxon = oldId ? this.findTaxon(oldId) : null;
          let oldName = '';
          if (oldTaxon && oldTaxon.id !== taxon.id) oldName = this._taxonomyDisplayNameInternal(oldTaxon, nextSeen);
          if (!oldName) oldName = String(taxon.verbatim_old_name || '').trim();
          if (!oldName && oldId) oldName = oldId;
          if (!oldName) oldName = this.L('[旧名 TAXid 待关联]', '[old TAXid pending]');
          const newId = String(taxon.valid_tax_id || '').trim();
          const newTaxon = newId ? this.findTaxon(newId) : null;
          let newName = '';
          if (newTaxon && newTaxon.id !== taxon.id) newName = this._taxonomyDisplayNameInternal(newTaxon, nextSeen);
          if (!newName) newName = newId || this.L('[有效名待关联]', '[valid name pending]');
          return oldName + ' = ' + newName + ' (syn)';
        }
        if (taxon.type === 'common record' || taxon.type === 're-description') {
          const target = taxon.inherited_tax_id ? this.findTaxon(taxon.inherited_tax_id) : null;
          let base = own;
          if (target && target.id !== taxon.id) {
            const targetName = this._taxonomyDisplayNameInternal(target, nextSeen);
            if (targetName) base = targetName;
          }
          const cite = this.extensionRecordCitation(taxon);
          return [base, cite ? '[' + cite + ']' : ''].filter(Boolean).join(' ').trim();
        }
        if (own) return own;
        const target = taxon.inherited_tax_id ? this.findTaxon(taxon.inherited_tax_id) : null;
        if (target && target.id !== taxon.id) {
          const targetName = this._taxonomyDisplayNameInternal(target, nextSeen);
          if (targetName) return targetName;
        }
        return own;
      },
      taxonomyDisplayLevel(taxon) {
        if (!taxon) return '';
        if (String(taxon.type || '') === 'type species designation') {
          const host = taxon.inherited_tax_id ? this.findTaxon(taxon.inherited_tax_id) : null;
          return (host && host.level) || 'Genus';
        }
        if (String(taxon.type || '') === 'new synonym') {
          const oldTaxon = taxon.inherited_tax_id ? this.findTaxon(taxon.inherited_tax_id) : null;
          if (oldTaxon && oldTaxon.level) return oldTaxon.level;
          const newTaxon = taxon.valid_tax_id ? this.findTaxon(taxon.valid_tax_id) : null;
          if (newTaxon && newTaxon.level) return newTaxon.level;
          return '';
        }
        if (String(taxon.type || '') === 're-description') {
          const target = taxon.inherited_tax_id ? this.findTaxon(taxon.inherited_tax_id) : null;
          return target ? this.taxonomyDisplayLevel(target) : String(taxon.level || '');
        }
        return String(taxon.level || '');
      },
      isNameBearingTaxon(taxon) {
        return !!(taxon && taxon.id && TAXONOMY_NAME_FORBIDDEN_TYPES.indexOf(String(taxon.type || '')) === -1);
      },
      isTypeSpeciesHostTaxon(taxon) {
        return !!(taxon && taxon.id && TAXONOMY_TYPE_SPECIES_HOST_TYPES.indexOf(String(taxon.type || '')) !== -1 && isGenusLevel(taxon.level));
      },
      isTypeSpeciesTargetTaxon(taxon) {
        return !!(taxon && taxon.id && this.isNameBearingTaxon(taxon) && isTypeSpeciesLevel(taxon.level));
      },
      litOptionLabel(lit) {
        if (!lit) return '';
        const y = lit.year || lit.year_int || '—';
        const cite = this.literatureShortCitation(lit) || lit.authors || '';
        const title = String(lit.title || '').replace(/\s+/g, ' ').trim();
        const shortTitle = title.length > 72 ? title.slice(0, 72) + '…' : title;
        return [y, cite, shortTitle].filter(Boolean).join(' · ');
      },
      sampleEntryTitle(entry) {
        if (!entry) return '';
        const taxon = entry.tax_id ? this.findTaxon(entry.tax_id) : null;
        const taxonName = taxon ? this.taxonomyDisplayName(taxon) : '';
        return taxonName || String(entry.description || '').trim() || String(entry.collector || '').trim() || this.L('（未指定分类的样本）', '(Unclassified sample)');
      },
      molecularEntryTitle(entry) {
        if (!entry) return '';
        const type = String(entry.type || '').trim();
        const acc = String(entry.accession || '').trim();
        if (type && acc) return type + ' · ' + acc;
        if (acc) return acc;
        if (type) return type;
        return String(entry.title || '').trim() || this.L('（未命名分子资源）', '(Unnamed molecular resource)');
      },
      shortValue(value, max) {
        const s = String(value === null || value === undefined ? '' : value).replace(/\s+/g, ' ').trim();
        const limit = max || 48;
        return s.length > limit ? s.slice(0, limit) + '…' : s;
      },

      /* ---------- field component helpers ---------- */

      isFieldDisabled(dataset, entry, field) {
        return !!(dataset === 'taxonomy' && field && entry && this.taxonomyFieldDisabledForType(entry.type, field.key));
      },
      fieldDisplayValue(dataset, entry, field) {
        if (!entry || !field) return '';
        if (this.isFieldDisabled(dataset, entry, field)) {
          if (field.key === 'name') return this.taxonomyDisplayName(entry);
          if (field.key === 'level') return this.taxonomyDisplayLevel(entry);
          if (field.key === 'chinese_name' || field.key === 'authority') {
            const oldTaxon = entry.inherited_tax_id ? this.findTaxon(entry.inherited_tax_id) : null;
            const newTaxon = entry.valid_tax_id ? this.findTaxon(entry.valid_tax_id) : null;
            if (String(entry.type || '') === 'type species designation') return (oldTaxon && oldTaxon[field.key]) || '';
            return (oldTaxon && oldTaxon[field.key]) || (newTaxon && newTaxon[field.key]) || '';
          }
          return '';
        }
        const v = entry[field.key];
        if (field.type === 'photos') {
          return normalizePhotoFieldValue(v);
        }
        if (field.type === 'list') {
          const joinSep = field.listSeparator === '\n' ? '\n' : ', ';
          if (Array.isArray(v)) return v.join(joinSep);
          return v === null || v === undefined ? '' : String(v);
        }
        if (v === null || v === undefined) return '';
        if (typeof v === 'boolean') return String(v);
        if (typeof v === 'object') return JSON.stringify(v);
        return String(v);
      },
      fieldHasContent(dataset, entry, field) {
        const v = this.fieldDisplayValue(dataset, entry, field);
        if (field && field.type === 'photos') return Array.isArray(v) && v.length > 0;
        return String(v || '').trim() !== '';
      },
      fieldOptionLabel(dataset, field, opt) {
        const key = String(opt === null || opt === undefined ? '' : opt);
        const labels = field && field.optionLabels;
        if (labels && labels[key]) {
          const pair = labels[key];
          return Array.isArray(pair) ? this.L(pair[0], pair[1]) : String(pair);
        }
        return key;
      },
      fieldOptions(dataset, field) {
        if (!field || !field.options) return [];
        const opts = field.options.map((opt) => {
          if (typeof opt === 'object' && opt !== null) {
            return { value: String(opt.value), label: this.L(opt.labelZh, opt.labelEn) };
          }
          return { value: String(opt), label: this.fieldOptionLabel(dataset, field, opt) };
        });
        if (field.type === 'select' && opts.every((opt) => opt.value !== '')) {
          opts.unshift({ value: '', label: '—' });
        }
        return opts;
      },
      fieldListId(dataset, field, entry) {
        if (!field) return null;
        if (field.key === 'inherited_tax_id') {
          return entry && entry.type === 'new synonym' ? 'maint-taxa-datalist' : 'maint-taxa-inheritable-datalist';
        }
        if (field.type === 'taxon_ref' || field.key === 'valid_tax_id') return 'maint-taxa-datalist';
        if (field.type === 'lit_ref' || field.key === 'lit_id') return 'maint-lit-datalist';
        return null;
      },
      fieldHint(dataset, entry, field) {
        if (this.isFieldDisabled(dataset, entry, field)) {
          if (entry && entry.type === 'type species designation') {
            return this.L('type species designation 不保存名称、级别与命名人；显示值由继承属 TAXid 派生。',
              'type species designation stores no name, level or authority; shown values are derived from the inherited genus TAXid.');
          }
          if (entry && entry.type === 'new synonym') {
            return this.L('new synonym 不保存名称、级别与命名人；显示值由旧名 / 新名 TAXid 派生。',
              'new synonym stores no name, level or authority; shown values are derived from the old/new TAXids.');
          }
          if (entry && entry.type === 're-description') {
            return this.L('re-description 不保存名称与级别；显示值由继承 TAXid 派生。必须关联文献 LITid；描述可留空。',
              're-description stores no name or level; shown values are derived from the inherited TAXid. It requires a literature LITid; description may be empty.');
          }
          return this.L('common record 不保存名称；显示值由继承 TAXid 派生。',
            'common record does not store a name; the shown value is derived from the inherited TAXid.');
        }
        return field && (field.hintZh || field.hintEn) ? this.L(field.hintZh || '', field.hintEn || '') : '';
      },
      fieldWarning(dataset, entry, field) {
        if (!entry || !field) return '';
        const val = String(entry[field.key] === null || entry[field.key] === undefined ? '' : entry[field.key]).trim();
        if (dataset === 'taxonomy' && String(entry.type || '') === 'type species designation') {
          if (field.key === 'inherited_tax_id') {
            if (!val) return this.L('type species designation 必须继承一个属级 TAXid', 'type species designation requires an inherited genus TAXid');
            const host = this.findTaxon(val);
            if (!host) return this.L('未找到继承属 TAXid', 'Inherited genus TAXid not found');
            if (!isGenusLevel(host.level)) return this.L('被继承的 TAXid 级别必须为 Genus', 'Inherited TAXid level must be Genus');
            if (!this.isTypeSpeciesHostTaxon(host)) return this.L('后续指定只能继承 new taxon / new status / new nomen 属级 TAXid', 'Subsequent designation can only inherit a genus-level new taxon, new status or new nomen TAXid');
          }
          if (field.key === 'type_species_id') {
            if (!val) return this.L('必须填写模式种 TAXid', 'Type species TAXid is required');
            const sp = this.findTaxon(val);
            if (!sp) return this.L('未找到模式种 TAXid', 'Type species TAXid not found');
            if (!this.isTypeSpeciesTargetTaxon(sp)) return this.L('模式种必须是 Species 或 Subspecies，且不能是行为记录', 'Type species must be Species or Subspecies and cannot be an action record');
          }
          if (field.key === 'lit_id' && !val) return this.L('type species designation 必须填写文献 LITid', 'type species designation requires a literature LITid');
        }
        if (dataset === 'taxonomy' && String(entry.type || '') === 'new taxon' && isGenusLevel(entry.level)) {
          if (field.key === 'type_species_mode') {
            if (!val) return this.L('属级 new taxon 必须选择模式种指定方式', 'Genus-level new taxon requires a type species designation mode');
            if (TAXONOMY_TYPE_SPECIES_MODES.indexOf(val) === -1) return this.L('请选择有效的属模式种指定方式', 'Select a valid type species designation mode');
          }
          if (field.key === 'type_species_id') {
            if (!val) return this.L('属级 new taxon 必须填写模式种 TAXid', 'Genus-level new taxon requires a type species TAXid');
            const sp = this.findTaxon(val);
            if (!sp) return this.L('未找到模式种 TAXid', 'Type species TAXid not found');
            if (!this.isTypeSpeciesTargetTaxon(sp)) return this.L('模式种必须是 Species 或 Subspecies，且不能是行为记录', 'Type species must be Species or Subspecies and cannot be an action record');
          }
        }
        if (dataset === 'taxonomy' && String(entry.type || '') === 'new synonym') {
          const newId = String(entry.valid_tax_id || '').trim();
          const oldId = String(entry.inherited_tax_id || '').trim();
          const newTaxon = newId ? this.findTaxon(newId) : null;
          const oldTaxon = oldId ? this.findTaxon(oldId) : null;
          if (field.key === 'valid_tax_id') {
            if (!newId) return this.L('new synonym 必须指定新分类 TAXid', 'new synonym requires a designated new taxon TAXid');
            if (newId === entry.id) return this.L('指定新分类不能是自身', 'Designated new taxon cannot be itself');
            if (!newTaxon) return this.L('未找到指定的新分类 TAXid', 'Designated new taxon TAXid not found');
            if (!this.isNameBearingTaxon(newTaxon)) return this.L('指定的新分类不能是 common record / re-description / new synonym / 行为记录', 'Designated new taxon cannot be a common record, re-description, new synonym, or action record');
            if (oldTaxon && !synonymLevelsCompatible(oldTaxon.level, newTaxon.level)) {
              return this.L('旧名与新名的级别必须相同（Species 与 Subspecies 可互相异名）', 'Old and new names must have the same level (Species and Subspecies may synonymize each other)');
            }
            if (oldTaxon) {
              const oldValid = String(oldTaxon.valid_tax_id || '').trim();
              if (oldValid && oldValid !== oldId && oldValid !== newId) {
                return this.L('旧名 TAXid 的 valid_tax_id 与指定新分类不一致', 'Old-name TAXid valid_tax_id conflicts with the designated new taxon');
              }
            }
          }
          if (field.key === 'inherited_tax_id') {
            if (!val) return this.L('旧名 TAXid 尚未关联；留空时整条禁止星标为 validated', 'Old-name TAXid not linked yet; verification is blocked while blank');
            if (val === entry.id) return this.L('旧名 TAXid 不能是自身', 'Old-name TAXid cannot be itself');
            if (val === newId) return this.L('旧名与新名不能是同一 TAXid', 'Old name and new name cannot be the same TAXid');
            if (!oldTaxon) return this.L('未找到旧名 TAXid', 'Old-name TAXid not found');
            if (!this.isNameBearingTaxon(oldTaxon)) return this.L('旧名不能是 common record / re-description / new synonym / 行为记录', 'Old name cannot be a common record, re-description, new synonym, or action record');
            if (newTaxon && !synonymLevelsCompatible(oldTaxon.level, newTaxon.level)) {
              return this.L('旧名与新名的级别必须相同（Species 与 Subspecies 可互相异名）', 'Old and new names must have the same level (Species and Subspecies may synonymize each other)');
            }
            const oldValid = String(oldTaxon.valid_tax_id || '').trim();
            if (oldValid && oldValid !== oldId && oldValid !== newId) {
              return this.L('旧名 TAXid 的 valid_tax_id 与指定新分类不一致', 'Old-name TAXid valid_tax_id conflicts with the designated new taxon');
            }
          }
          if (field.key === 'lit_id' && !val) {
            return this.L('new synonym 必须填写建立异名关系的文献 LITid', 'new synonym requires the literature LITid establishing the synonymy');
          }
        }
        if (dataset === 'taxonomy' && String(entry.type || '') === 're-description') {
          if (field.key === 'lit_id' && !val) {
            return this.L('re-description 必须填写重新描述文献的 LITid', 're-description requires a literature LITid');
          }
        }
        if (dataset === 'taxonomy' && field.key === 'inherited_tax_id' && String(entry.type || '') !== 'new synonym') {
          const required = TAXONOMY_INHERIT_REQUIRED_TYPES.indexOf(String(entry.type || '')) !== -1;
          if (!val) return required ? this.L('此类型必须填写继承 TAXid', 'This type requires an inherited TAXid') : '';
          if (val === entry.id) return this.L('不能继承自身', 'Cannot inherit itself');
          const target = this.findTaxon(val);
          if (!target) return this.L('未找到该 TAXid', 'TAXid not found');
          if (!this.isInheritableTaxon(target)) {
            return this.L('继承目标必须是 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）',
              'Inherited target must be new taxon / new combination / new status or new nomen (common record / re-description cannot be inherited)');
          }
        }
        if (dataset === 'taxonomy' && field.key === 'parent_tax_id' && val) {
          if (val === entry.id) return this.L('上一级分类不能是自身', 'Parent cannot be itself');
          if (!this.findTaxon(val)) return this.L('未找到该 TAXid', 'TAXid not found');
        }
        if (dataset === 'sample' && field.key === 'tax_id' && val) {
          const targetTax = this.findTaxon(val);
          if (!targetTax) return this.L('未找到该 TAXid', 'TAXid not found');
          if (['new synonym', 'type species designation'].indexOf(String(targetTax.type || '')) !== -1) {
            return this.L('tax_id 不能指向 new synonym / 行为记录，请指向有效名称 TAXid', 'tax_id cannot point to a new synonym / action record; use a name-bearing TAXid');
          }
        }
        if ((dataset === 'taxonomy' || dataset === 'molecular') && field.key === 'lit_id' && val) {
          if (!this.findLiterature(val)) return this.L('未找到该 LITid', 'LITid not found');
        }
        return '';
      },

      /* ---------- field editing / selection capture / applying ---------- */

      setFieldValue(dataset, entry, field, rawValue) {
        if (!entry || !field) return;
        if (dataset === 'taxonomy' && field.key === 'status') {
          this.notify(this.L('分类状态由系统自动推理，不能手动修改', 'Taxonomy status is inferred automatically and cannot be edited'));
          return;
        }
        if (this.isFieldDisabled(dataset, entry, field)) return;
        let value = rawValue;
        if (field.key === 'is_oa') {
          value = rawValue === '' ? '' : rawValue === 'true';
        } else if (field.type === 'photos') {
          value = normalizePhotoFieldValue(rawValue);
        } else if (field.type === 'list') {
          value = this.parseListValue(rawValue, field.listSeparator);
        } else if (field.type === 'voucher') {
          const arr = Array.isArray(rawValue) ? rawValue : [];
          value = arr.map((entry) => ({
            institution: String(entry && entry.institution !== undefined ? entry.institution : '').trim(),
            number: String(entry && entry.number !== undefined ? entry.number : '').trim()
          }));
        } else if (dataset === 'sample' && (field.key === 'latitude' || field.key === 'longitude' || field.key === 'altitude')) {
          const s = String(rawValue === null || rawValue === undefined ? '' : rawValue).trim();
          if (!s) value = '';
          else if (Number.isFinite(Number(s))) value = Number(s);
          else value = s;
        }
        if (dataset === 'taxonomy' && this.taxonomyFieldDisabledForType(entry.type, field.key)) return;
        if (!this.workspaceValuesEqual(entry[field.key], value)) this.recordEntryOrigin(dataset, entry);
        entry[field.key] = value;
        if (dataset === 'taxonomy' && field.key === 'type') {
          if (String(value) === 'common record') entry.name = '';
          if (String(value) === 're-description') { entry.name = ''; entry.level = ''; }
          if (String(value) === 'new synonym') {
            TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.forEach((key) => { entry[key] = ''; });
            this.expandedEntries[this.entryKey('taxonomy', entry)] = true;
          }
          if (String(value) === 'type species designation') {
            TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS.forEach((key) => { entry[key] = ''; });
            entry.level = 'Genus';
            entry.type_species_mode = '';
            this.expandedEntries[this.entryKey('taxonomy', entry)] = true;
          }
        }
        this.setActiveTarget(dataset, entry, field);
        this.scheduleSave();
      },
      copySampleFields(target, source) {
        if (!target || !target.id || !source || !source.id) return;
        if (String(target.id) === String(source.id)) return;
        const values = typeof MolecularTools.sampleCopyValues === 'function'
          ? MolecularTools.sampleCopyValues(source)
          : {};
        const keys = Object.keys(values);
        if (!keys.length) return;
        keys.forEach((key) => {
          if (key === 'images') values[key] = normalizePhotoFieldValue(values[key]);
        });
        const snapshot = {};
        keys.forEach((key) => { snapshot[key] = clone(target[key]); });
        const changed = keys.some((key) => !this.workspaceValuesEqual(target[key], values[key]));
        let voucher = '';
        if (typeof MolecularTools.sampleVoucherSummary === 'function') {
          voucher = MolecularTools.sampleVoucherSummary(source, this.institutionCatalog) || '';
        }
        const sourceLabel = [voucher, String(source.id)].filter(Boolean).join(' · ');
        if (!changed) {
          this.notify(this.L('当前 SMPid 的全部信息已与所选条目相同：', 'All fields already match the selected SMPid: ') + sourceLabel);
          return;
        }
        this.recordEntryOrigin('sample', target);
        keys.forEach((key) => { target[key] = clone(values[key]); });
        this.expandedEntries[this.entryKey('sample', target)] = true;
        this.scheduleSave();
        const undo = () => {
          if (!this.workspace || !Array.isArray(this.workspace.sample)) return;
          if (!this.workspace.sample.some((x) => x && x.id === target.id)) return;
          keys.forEach((key) => {
            if (snapshot[key] === undefined) delete target[key];
            else target[key] = clone(snapshot[key]);
          });
          this.scheduleSave();
          this.notify(this.L('已撤销 SMPid 复制', 'Reverted SMPid copy'));
        };
        this.notify(this.L('已复制 SMPid 全部信息：', 'Copied all fields from ') + sourceLabel, undo);
      },
      parseListValue(raw, separator) {
        if (field.key === 'authors') return '; ';
        if (field.type === 'list') return field.listSeparator === '\n' ? '\n' : ', ';
        if (TEXTAREA_APPEND_FIELDS.indexOf(field.key) !== -1) return '\n';
        return ' ';
      },
      captureSelection() {
        const viewer = this.$refs.viewer;
        if (!viewer) return;
        const sel = window.getSelection ? window.getSelection() : null;
        const mobilePaneHidden = this.mobilePane !== 'reader' &&
          !!(window.DctmPlatform && typeof window.DctmPlatform.isMobilePortrait === 'function' &&
             window.DctmPlatform.isMobilePortrait(880));
        if (!sel || sel.rangeCount === 0) {
          if (!mobilePaneHidden && this.selectedText) this.clearSelection();
          return;
        }
        const range = sel.getRangeAt(0);
        if (!viewer.contains(range.commonAncestorContainer)) return;
        const text = String(sel.toString() || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
        if (!text) {
          if (!mobilePaneHidden && this.selectedText) this.clearSelection();
          return;
        }
        this.selectedText = text;
        try { this._lastRange = range.cloneRange(); } catch (e) { this._lastRange = null; }
        this.positionMenuForRange(range);
      },
      onTouchEnd() {
        setTimeout(() => { this.captureSelection(); }, 30);
      },
      positionMenuForRange(range) {
        let rect = null;
        try {
          const rects = range.getClientRects ? range.getClientRects() : [];
          if (rects && rects.length) {
            // Prefer the last non-empty line rect so the popup sits near the selection end.
            for (let i = rects.length - 1; i >= 0; i -= 1) {
              if (rects[i] && (rects[i].width > 0 || rects[i].height > 0)) { rect = rects[i]; break; }
            }
          }
          if (!rect) rect = range.getBoundingClientRect();
        } catch (e) { rect = null; }
        if (!rect || (!rect.width && !rect.height)) {
          this.selectionMenu = null;
          return;
        }
        const below = rect.top < 104;
        const margin = 160;
        const left = Math.max(margin, Math.min(window.innerWidth - margin, rect.left + rect.width / 2));
        const top = below ? rect.bottom + 10 : rect.top - 10;
        this.selectionMenu = { left: left, top: top, below: below };
      },
      onViewerScroll() {
        if (!this.selectedText || !this._lastRange) return;
        this.positionMenuForRange(this._lastRange);
      },
      clearSelection() {
        if (window.getSelection) {
          try { window.getSelection().removeAllRanges(); } catch (e) { /* ignore */ }
        }
        this.selectedText = '';
        this.selectionMenu = null;
        this._lastRange = null;
      },
      applyActiveTarget(mode) {
        const t = this.activeTargetResolved;
        if (!t) {
          this.notify(this.L('请先点击右侧字段框设为当前目标', 'Click a field box on the right to set the target first'));
          return;
        }
        this.applyToEntryField(t.dataset, t.entry, t.field, mode);
      },
      applyToEntryField(dataset, entry, field, mode) {
        const text = this.selectedText;
        if (!text) {
          this.notify(this.L('请先在左侧 PDF / XML 中划选文本', 'Select text in the PDF / XML on the left first'));
          return;
        }
        if (!entry || !field) return;
        if (this.isFieldDisabled(dataset, entry, field)) {
          if (entry && entry.type === 'type species designation') {
            this.notify(this.L('type species designation 的名称、级别、命名人等字段由继承属 TAXid 派生，不可直接编辑。',
              'Name, level and authority of a type species designation are derived from the inherited genus TAXid and cannot be edited directly.'));
          } else if (entry && entry.type === 'new synonym') {
            this.notify(this.L('new synonym 的名称、级别、命名人等字段由两端 TAXid 派生，不可直接编辑。',
              'Name, level and authority of a new synonym are derived from the linked TAXids and cannot be edited directly.'));
          } else if (entry && entry.type === 're-description') {
            this.notify(this.L('re-description 的名称与级别由继承 TAXid 派生，不可直接编辑。',
              'Name and level of a re-description are derived from the inherited TAXid and cannot be edited directly.'));
          } else {
            this.notify(this.L('common record 的名称不可直接编辑，请编辑继承 TAXid。',
              'The common record name is derived and cannot be edited directly; edit the inherited TAXid.'));
          }
          return;
        }
        if (field.type === 'select' || field.type === 'radio') {
          this.notify(this.L('下拉 / 单选字段不支持划词填入', 'Select / radio fields do not accept pasted text'));
          return;
        }
        const incoming = String(text).replace(/\s+/g, ' ').trim();
        let nextValue;
        if (field.type === 'photos') {
          const oldList = PhotoTools && typeof PhotoTools.normalizeEntries === 'function' ? PhotoTools.normalizeEntries(entry[field.key]) : [];
          const incomingList = PhotoTools && typeof PhotoTools.normalizeEntries === 'function' ? PhotoTools.normalizeEntries([incoming]) : [];
          nextValue = normalizePhotoFieldValue(mode === 'replace' ? incomingList : oldList.concat(incomingList));
        } else if (field.type === 'list') {
          const oldList = Array.isArray(entry[field.key]) ? entry[field.key].slice() : this.parseListValue(entry[field.key], field.listSeparator);
          const incomingList = this.parseListValue(incoming, field.listSeparator);
          nextValue = mode === 'replace' ? incomingList : oldList.concat(incomingList);
        } else {
          const oldStr = String(this.fieldDisplayValue(dataset, entry, field) || '');
          if (mode === 'replace') {
            nextValue = incoming;
          } else {
            nextValue = oldStr.trim()
              ? oldStr.replace(/\s+$/, '') + this.appendSeparator(dataset, field) + incoming
              : incoming;
          }
        }
        if (!this.workspaceValuesEqual(entry[field.key], nextValue)) this.recordEntryOrigin(dataset, entry);
        entry[field.key] = nextValue;
        if (this.activeTarget) this.setActiveTarget(dataset, entry, field);
        this.markApplied(dataset, entry, field);
        this.scheduleSave();
        const verb = mode === 'replace' ? this.L('已替换', 'Replaced') : this.L('已追加', 'Appended');
        this.notify(verb + ' → ' + this.datasetLabel(dataset) + ' / ' + field.key);
      },
      markApplied(dataset, entry, field) {
        const key = this.entryKey(dataset, entry) + ':' + field.key;
        this.appliedKey = key;
        if (this._appliedTimer) clearTimeout(this._appliedTimer);
        this._appliedTimer = setTimeout(() => {
          if (this.appliedKey === key) this.appliedKey = '';
        }, 750);
      },
      isJustApplied(dataset, entry, field) {
        return this.appliedKey === (this.entryKey(dataset, entry) + ':' + field.key);
      },

      /* ---------- active target / entries UI ---------- */

      setActiveTarget(dataset, entry, field) {
        if (!entry || !field) return;
        if (this.isFieldDisabled(dataset, entry, field)) return;
        if (field.type === 'select' || field.type === 'radio') {
          if (this.activeTarget && this.activeTarget.dataset === dataset && this.activeTarget.recordId === entry.id) {
            this.activeTarget = null;
          }
          return;
        }
        this.activeRecordKey = this.entryKey(dataset, entry);
        this.activeTarget = { dataset: dataset, recordId: entry.id, field: field.key };
      },
      isActiveRecord(dataset, entry) {
        return !!entry && this.activeRecordKey === this.entryKey(dataset, entry);
      },
      isActiveTarget(dataset, entry, field) {
        const t = this.activeTarget;
        return !!(t && entry && field && t.dataset === dataset && t.recordId === entry.id && t.field === field.key);
      },
      defaultFieldFor(dataset, entry) {
        const fields = this.fieldsFor(dataset, entry);
        let preferred = DEFAULT_TARGET_FIELD[dataset] || (fields[0] && fields[0].key);
        if (dataset === 'taxonomy' && entry && (entry.type === 'common record' || entry.type === 're-description') && preferred === 'name') {
          preferred = 'description';
        }
        if (dataset === 'taxonomy' && entry && entry.type === 're-description' && preferred === 'level') {
          preferred = 'description';
        }
        if (dataset === 'taxonomy' && entry && entry.type === 'new synonym' && preferred === 'name') {
          preferred = 'valid_tax_id';
        }
        if (dataset === 'taxonomy' && entry && entry.type === 'type species designation' && preferred === 'name') {
          preferred = 'type_species_id';
        }
        let found = fields.find((f) => f.key === preferred && f.type !== 'select' && f.type !== 'radio' && !this.isFieldDisabled(dataset, entry, f));
        if (!found) found = fields.find((f) => f.type !== 'select' && f.type !== 'radio' && !this.isFieldDisabled(dataset, entry, f));
        if (!found) found = fields.find((f) => !this.isFieldDisabled(dataset, entry, f));
        return found || fields[0] || null;
      },
      selectEntry(dataset, entry) {
        if (!entry) return;
        this.activeRecordKey = this.entryKey(dataset, entry);
        if (dataset === 'taxonomy' || dataset === 'sample' || dataset === 'molecular') {
          this.expandedEntries[this.entryKey(dataset, entry)] = true;
        }
        const existing = this.activeTargetResolved;
        if (existing && existing.dataset === dataset && existing.entry.id === entry.id) return;
        const field = this.defaultFieldFor(dataset, entry);
        if (field) this.setActiveTarget(dataset, entry, field);
      },
      toggleEntry(key) {
        this.expandedEntries[key] = !this.expandedEntries[key];
      },
      toggleSection(key) {
        this.openSections[key] = !this.openSections[key];
      },
      setMobilePane(pane) {
        if (!pane) return;
        this.mobilePane = pane;
        if (pane === 'reader') {
          this.$nextTick(() => { this.onViewerScroll(); });
          return;
        }
        if (Object.prototype.hasOwnProperty.call(this.openSections, pane)) {
          this.openSections[pane] = true;
        }
        this.$nextTick(() => {
          const scroll = this.$refs.rightScroll;
          if (scroll) scroll.scrollTop = 0;
        });
      },
      mobileGoFill() {
        const t = this.activeTargetResolved;
        if (t) {
          this.setMobilePane(t.dataset);
          this.$nextTick(() => {
            const el = document.querySelector('.m-field.is-active-target');
            if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
          return;
        }
        if (this.mobilePane === 'reader') this.setMobilePane('literature');
      },
      entryModified(dataset, entry) {
        if (!entry || entry._isNew) return false;
        if (!this._baseMaps || !this._baseMaps[dataset]) return false;
        const base = this._baseMaps[dataset][entry.id];
        if (!base) return false;
        const keys = new Set(Object.keys(base).concat(Object.keys(entry)));
        for (const key of keys) {
          if (key.charAt(0) === '_' || META_KEYS.indexOf(key) !== -1) continue;
          if (dataset === 'taxonomy' && this.taxonomyFieldDisabledForType(entry.type, key)) continue;
          const a = base[key] === undefined ? null : base[key];
          const b = entry[key] === undefined ? null : entry[key];
          if (JSON.stringify(a) !== JSON.stringify(b)) return true;
        }
        return false;
      },
      entryMatchesFilter(dataset, entry, q) {
        if (!q) return true;
        const parts = [entry.id, entry.name, entry.chinese_name, entry.type, entry.level, entry.description, entry.authority];
        if (dataset === 'taxonomy') {
          parts.push(this.taxonomyDisplayName(entry), entry.inherited_tax_id, entry.valid_tax_id, entry.verbatim_old_name, entry.type_species_id, entry.type_species_mode, entry.distribution);
          const litIds = [];
          if (entry.lit_id) litIds.push(entry.lit_id);
          if (Array.isArray(entry.lit_ids)) entry.lit_ids.forEach((id) => { if (id && litIds.indexOf(id) === -1) litIds.push(id); });
          litIds.forEach((id) => {
            const lit = this.findLiterature(id);
            if (!lit) { parts.push(id); return; }
            parts.push(lit.id, lit.title, lit.journal, lit.year, lit.year_int, lit.authors, this.authorDisplay(lit.authors));
            this.authorKeyFields(lit.authors).forEach((value) => parts.push(value));
          });
          if (entry.images) {
            const urls = PhotoTools && typeof PhotoTools.normalizeImageUrls === 'function' ? PhotoTools.normalizeImageUrls(entry.images) : [];
            urls.forEach((url) => parts.push(url));
          }
        }
        if (dataset === 'sample') {
          parts.push(entry.tax_id, this.sampleEntryTitle(entry), entry.collector, entry.country, entry.province, entry.verbatim_locality, entry.description, entry.altitude);
        }
        if (dataset === 'molecular') {
          parts.push(entry.accession, entry.database, entry.title, entry.markers, entry.notes,
            Array.isArray(entry.smp_ids) ? entry.smp_ids.join(' ') : entry.smp_ids);
        }
        if (dataset === 'literature') {
          parts.push(entry.title, entry.authors, this.authorDisplay(entry.authors), entry.journal, entry.doi);
          this.authorKeyFields(entry.authors).forEach((value) => parts.push(value));
        }
        const hay = normalizeSearchText(parts.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' '));
        return searchTerms(q).every((term) => hay.indexOf(term) !== -1);
      },
      loadMore(dataset) {
        if (dataset === 'taxonomy') this.sectionLimits.taxonomy += PAGE_STEP;
        else if (dataset === 'sample') this.sectionLimits.sample += PAGE_STEP;
        else if (dataset === 'molecular') this.sectionLimits.molecular += PAGE_STEP;
      },
      addEntry(dataset) {
        if (!this.workspace) return;
        let entry;
        if (dataset === 'taxonomy') {
          entry = {
            id: 'TAX-' + uid(),
            name: '',
            chinese_name: '',
            level: 'Species',
            type: 'new taxon',
            rank: '',
            authority: '',
            valid_tax_id: '',
            zoobank: '',
            lit_id: this.currentLitId,
            inherited_tax_id: '',
            verbatim_old_name: '',
            type_species_mode: '',
            type_species_id: '',
            parent_tax_id: '',
            description: '',
            distribution: '',
            images: [],
            _isNew: true
          };
          this.workspace.taxonomy.push(entry);
          this.sectionFilters.taxonomy = '';
          this.sectionLimits.taxonomy = Math.max(this.sectionLimits.taxonomy, this.filteredTaxa.length);
        } else if (dataset === 'sample') {
          entry = {
            id: 'SMP-' + uid(),
            tax_id: '',
            collector: '',
            type_status: 'non_type',
            country: 'China',
            province: '',
            voucher: [],
            latitude: '',
            longitude: '',
            altitude: '',
            bioproject: '',
            biosample: '',
            images: [],
            verbatim_locality: '',
            description: '',
            _isNew: true
          };
          this.workspace.sample.push(entry);
          this.sectionFilters.sample = '';
          this.sectionLimits.sample = Math.max(this.sectionLimits.sample, this.filteredSamples.length);
        } else if (dataset === 'molecular') {
          entry = {
            id: 'MOL-' + uid(),
            type: 'dna_barcode',
            accession: '',
            database: '',
            title: '',
            markers: '',
            smp_ids: [],
            lit_id: this.currentLitId,
            notes: '',
            source: 'maintenance',
            _isNew: true
          };
          this.workspace.molecular.push(entry);
          this.sectionFilters.molecular = '';
          this.sectionLimits.molecular = Math.max(this.sectionLimits.molecular, this.filteredMolecular.length);
        } else {
          return;
        }
        this.openSections[dataset] = true;
        this.selectEntry(dataset, entry);
        this.scheduleSave();
        this.$nextTick(() => {
          const selector = '[data-entry-key="' + this.entryKey(dataset, entry) + '"]';
          const el = document.querySelector(selector);
          if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      },
      removeEntry(dataset, entry) {
        if (!entry || !entry.id) return;
        if (dataset !== 'taxonomy' && dataset !== 'sample' && dataset !== 'molecular') return;
        const key = ENTRY_COLLECTION[dataset];
        if (!this.workspace) return;
        const list = this.workspace[key];
        if (!Array.isArray(list)) return;
        const index = list.findIndex((x) => x && x.id === entry.id);
        if (index === -1) return;
        const isBase = !!(this._baseMaps && this._baseMaps[dataset] && this._baseMaps[dataset][entry.id]);
        this.workspace[key] = list.filter((x) => !(x && x.id === entry.id));
        if (!this.workspace.deleted || typeof this.workspace.deleted !== 'object') this.workspace.deleted = {};
        if (!Array.isArray(this.workspace.deleted[dataset])) this.workspace.deleted[dataset] = [];
        if (this.workspace.deleted[dataset].indexOf(entry.id) === -1) {
          this.workspace.deleted[dataset].push(entry.id);
        }
        if (this.activeTarget && this.activeTarget.dataset === dataset && this.activeTarget.recordId === entry.id) {
          this.activeTarget = null;
        }
        if (this.activeRecordKey === this.entryKey(dataset, entry)) this.activeRecordKey = '';
        this.scheduleSave();
        const label = dataset === 'taxonomy'
          ? (this.taxonomyDisplayName(entry) || entry.id)
          : dataset === 'sample'
            ? this.sampleEntryTitle(entry)
            : this.molecularEntryTitle(entry);
        const msg = this.L('已删除条目：', 'Deleted record: ') + this.shortValue(label || entry.id, 36) +
          (isBase ? this.L('（导出 overlay 时提交删除）', ' (deletion exported in overlay)') : '');
        this.notify(msg, () => { this.undoRemoveEntry(dataset, entry, index, isBase); });
      },
      undoRemoveEntry(dataset, entry, index, isBase) {
        if (!this.workspace || !entry) return;
        const key = ENTRY_COLLECTION[dataset];
        if (!key || !Array.isArray(this.workspace[key])) return;
        if (this.workspace.deleted && Array.isArray(this.workspace.deleted[dataset])) {
          this.workspace.deleted[dataset] = this.workspace.deleted[dataset].filter((id) => id !== entry.id);
        }
        const list = this.workspace[key];
        if (!list.some((x) => x && x.id === entry.id)) {
          const at = Math.max(0, Math.min(index, list.length));
          list.splice(at, 0, entry);
        }
        this.scheduleSave();
        this.notify(this.L('已恢复条目 ', 'Restored record ') + entry.id);
      },

      /* ---------- PDF viewer ---------- */

      ensurePdfJs() {
        if (!window.pdfjsLib) return false;
        try {
          const workerUrl = new URL('../../assets/js/vendor/pdf.worker.min.js', window.location.href).href;
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
          return true;
        } catch (e) {
          return false;
        }
      },
      switchSource(mode) {
        if (mode !== 'pdf' && mode !== 'xml') return;
        if (mode !== this.sourceMode && this.selectedText) this.clearSelection();
        this.sourceMode = mode;
      },
      resetPdfView() {
        this._pdfToken = (this._pdfToken || 0) + 1;
        if (this._pdfDoc) {
          try { this._pdfDoc.destroy(); } catch (e) { /* ignore */ }
          this._pdfDoc = null;
        }
        if (this.$refs.pdfRoot) this.$refs.pdfRoot.innerHTML = '';
        this.pdfPageCount = 0;
        this.pdfRendered = 0;
        this.pdfLoaded = false;
        this.pdfRotation = 0;
      },
      onPdfFile(ev) {
        const input = ev && ev.target;
        const file = input && input.files && input.files[0];
        if (input) input.value = '';
        if (!file) return;
        this.sourceMode = 'pdf';
        this.resetPdfView();
        this.pdfError = '';
        this.pdfLoading = true;
        this.pdfStatus = this.L('正在读取本地 PDF…', 'Reading local PDF…');
        this.pdfLabel = file.name;
        file.arrayBuffer().then((buffer) => {
          // Copy the opened PDF into the app's local PDF library ("我的").
          if (window.DctmPdfLibrary) {
            window.DctmPdfLibrary.importBytes(file.name || 'document.pdf', new Uint8Array(buffer)).then((rec) => {
              if (rec && rec.id) {
                this.libraryPdfId = rec.id;
                this.refreshLibraryPdfs();
                if (rec.created !== false) {
                  this.notify(this.L('PDF 已复制到本机文献库（可在「我的」中管理）', 'PDF copied to local PDF library (manage in Me)'));
                }
              }
            }).catch(() => { /* ignore copy failure; viewing still works */ });
          }
          return this.loadPdfFromArrayBuffer(buffer, file.name);
        }).catch((err) => {
          this.pdfLoading = false;
          this.pdfError = this.L('PDF 读取失败：', 'Failed to read PDF: ') + (err && err.message ? err.message : String(err));
        });
      },
      async refreshLibraryPdfs() {
        if (!window.DctmPdfLibrary) return;
        try {
          const list = await window.DctmPdfLibrary.list();
          this.libraryPdfs = Array.isArray(list) ? list.slice().sort(function (a, b) {
            return String(b.addedAt || '').localeCompare(String(a.addedAt || ''));
          }) : [];
          if (this.libraryPdfId && !this.libraryPdfs.some((p) => String(p.id) === String(this.libraryPdfId))) {
            this.libraryPdfId = '';
          }
        } catch (e) { /* ignore */ }
      },
      async loadLibraryPdf(id) {
        if (!id || !window.DctmPdfLibrary) return;
        const rec = this.libraryPdfs.find((p) => String(p.id) === String(id));
        this.sourceMode = 'pdf';
        this.resetPdfView();
        this.pdfError = '';
        this.pdfLoading = true;
        const label = ((rec && rec.title) || id) + '.pdf';
        this.pdfLabel = label;
        this.pdfStatus = this.L('正在读取本机 PDF…', 'Reading local PDF…');
        try {
          const bytes = await window.DctmPdfLibrary.readBytes(id);
          if (!bytes || !bytes.length) throw new Error('PDF not found');
          const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          await this.loadPdfFromArrayBuffer(buffer, label);
        } catch (err) {
          this.pdfLoading = false;
          this.pdfError = this.L('本机 PDF 读取失败：', 'Failed to read local PDF: ') + (err && err.message ? err.message : String(err));
        }
      },
      openInitialPdfFromQuery() {
        const params = new URLSearchParams(window.location.search);
        const pdfId = params.get('pdf') || params.get('pdfid') || '';
        if (!pdfId) return;
        if (!this.libraryPdfs.some((p) => String(p.id) === String(pdfId))) return;
        this.libraryPdfId = pdfId;
        this.mobilePane = 'reader';
        this.$nextTick(() => { this.loadLibraryPdf(pdfId); });
      },
      async loadPdfFromArrayBuffer(buffer, label) {
        if (!this.ensurePdfJs()) throw new Error('PDF.js 未加载');
        this.sourceMode = 'pdf';
        this.pdfError = '';
        this.pdfLoading = true;
        this.pdfStatus = this.L('正在解析 PDF…', 'Parsing PDF…');
        const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
        await this.renderPdfDocument(doc, label || '');
      },
      pensoftDoiTarget(u, kind) {
        const host = u.hostname.toLowerCase();
        if (host !== 'doi.org' && host !== 'dx.doi.org' && host !== 'www.doi.org') return false;
        const m = u.pathname.match(/^\/10\.3897\/([a-z0-9]+)\.[^/]+\.([a-z]?)(\d+)\/?$/i);
        if (!m) return false;
        u.hostname = m[1].toLowerCase() + '.pensoft.net';
        u.pathname = '/article/' + m[3] + '/download/' + kind + '/';
        u.search = '';
        u.hash = '';
        return true;
      },
      normalizePdfUrl(input) {
        let raw = String(input || '').trim();
        if (!raw) throw new Error(this.L('请输入 PDF URL', 'Enter a PDF URL'));
        if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
        let u;
        try { u = new URL(raw); } catch (e) { throw new Error(this.L('URL 格式无效', 'Invalid URL')); }
        if (this.pensoftDoiTarget(u, 'pdf')) return u.href;
        const host = u.hostname.toLowerCase();
        if (host.endsWith('pensoft.net') && /\/article\/\d+/i.test(u.pathname) && !/\/download\/(pdf|xml)/i.test(u.pathname)) {
          u.pathname = u.pathname.replace(/\/?$/, '/') + 'download/pdf/';
          u.search = '';
          u.hash = '';
        }
        return u.href;
      },
      async loadPdfUrl() {
        const raw = String(this.pdfUrl || '').trim();
        if (!raw) {
          this.notify(this.L('请输入 PDF URL', 'Enter a PDF URL first'));
          return;
        }
        if (this.pdfLoading) return;
        let target;
        try {
          target = this.normalizePdfUrl(raw);
        } catch (e) {
          this.pdfError = e && e.message ? e.message : String(e);
          return;
        }
        if (!this.ensurePdfJs()) {
          this.pdfError = this.L('PDF.js 未能加载', 'PDF.js failed to load');
          return;
        }
        this.sourceMode = 'pdf';
        this.resetPdfView();
        this.pdfError = '';
        this.pdfLoading = true;
        this.pdfLabel = this.pdfLabelFromUrl(target);
        this.pdfStatus = this.L('正在从 URL 加载 PDF…', 'Loading PDF from URL…');
        try {
          let doc = null;
          try {
            const task = window.pdfjsLib.getDocument({ url: target, withCredentials: false });
            doc = await task.promise;
          } catch (directErr) {
            this.pdfStatus = this.L('直接加载失败，尝试通过 CORS 代理加载 PDF…', 'Direct load failed; trying CORS proxies…');
            let buf = null;
            const errors = [directErr && directErr.message ? directErr.message : String(directErr)];
            for (const makeProxy of CORS_PROXIES) {
              try {
                const res = await this.fetchWithTimeout(makeProxy(target), {}, 30000);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const ab = await res.arrayBuffer();
                if (!ab || ab.byteLength < 100) throw new Error('empty response');
                buf = ab;
                break;
              } catch (e) {
                errors.push(e && e.message ? e.message : String(e));
              }
            }
            if (!buf) throw new Error(errors[errors.length - 1] || 'network error');
            doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
          }
          await this.renderPdfDocument(doc, this.pdfLabel);
        } catch (e) {
          this.pdfLoading = false;
          this.pdfError = this.L('PDF URL 加载失败：', 'PDF URL load failed: ') + (e && e.message ? e.message : String(e)) +
            this.L('（跨域地址可能被浏览器拦截，可尝试本地上传）', ' (Cross-origin URLs may be blocked by CORS; try uploading the file instead.)');
        }
      },
      pdfLabelFromUrl(url) {
        try {
          const u = new URL(url);
          const parts = u.pathname.split('/').filter(Boolean);
          return decodeURIComponent(parts[parts.length - 1] || u.hostname);
        } catch (e) { return url; }
      },
      async renderPdfDocument(doc, label, options) {
        const preserveScroll = !!(options && options.preserveScroll);
        const viewerBefore = this.$refs.viewer;
        let restoreScrollRatio = 0;
        if (preserveScroll && viewerBefore && viewerBefore.scrollHeight > viewerBefore.clientHeight) {
          restoreScrollRatio = viewerBefore.scrollTop / Math.max(1, viewerBefore.scrollHeight - viewerBefore.clientHeight);
          restoreScrollRatio = Math.max(0, Math.min(1, restoreScrollRatio));
        }
        this._pdfToken = (this._pdfToken || 0) + 1;
        const token = this._pdfToken;
        if (this._pdfDoc && this._pdfDoc !== doc) {
          try { this._pdfDoc.destroy(); } catch (e) { /* ignore */ }
        }
        this._pdfDoc = doc;
        this.sourceMode = 'pdf';
        this.pdfLoading = true;
        this.pdfError = '';
        this.pdfLoaded = true;
        this.pdfLabel = label || '';
        this.pdfPageCount = doc.numPages;
        this.pdfRendered = 0;
        this.pdfStatus = this.L('正在渲染 PDF（第 0 / ', 'Rendering PDF (0 / ') + doc.numPages + this.L(' 页）…', ' pages)…');
        this.clearSelection();
        await this.$nextTick();
        const root = this.$refs.pdfRoot;
        const viewer = this.$refs.viewer;
        if (!root) throw new Error('PDF viewer container missing');
        root.innerHTML = '';
        if (viewer && !preserveScroll && viewer.scrollTop) viewer.scrollTop = 0;
        const availableWidth = Math.max((viewer && viewer.clientWidth ? viewer.clientWidth : 820) - 40, 240);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rotationOffset = ((Number(this.pdfRotation) || 0) % 360 + 360) % 360;
        try {
          for (let n = 1; n <= doc.numPages; n += 1) {
            if (token !== this._pdfToken) return;
            this.pdfStatus = this.L('正在渲染 PDF（第 ', 'Rendering PDF (') + n + ' / ' + doc.numPages + this.L(' 页）…', ' pages)…');
            const page = await doc.getPage(n);
            if (token !== this._pdfToken) return;
            const totalRotation = (((Number(page.rotate) || 0) + rotationOffset) % 360 + 360) % 360;
            const vp1 = page.getViewport({ scale: 1, rotation: totalRotation });
            const scale = Math.min(Math.max(availableWidth / vp1.width, 0.45), 1.6);
            const viewportCss = page.getViewport({ scale: scale, rotation: totalRotation });
            const viewportDpr = page.getViewport({ scale: scale * dpr, rotation: totalRotation });

            const wrap = document.createElement('div');
            wrap.className = 'pdf-page-wrap';
            wrap.dataset.page = String(n);
            const pageEl = document.createElement('div');
            pageEl.className = 'pdf-page';
            pageEl.style.width = viewportCss.width + 'px';
            pageEl.style.height = viewportCss.height + 'px';

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(viewportDpr.width));
            canvas.height = Math.max(1, Math.floor(viewportDpr.height));
            canvas.style.width = viewportCss.width + 'px';
            canvas.style.height = viewportCss.height + 'px';
            const ctx = canvas.getContext('2d', { alpha: false });

            const textLayer = document.createElement('div');
            textLayer.className = 'textLayer';
            textLayer.style.setProperty('--scale-factor', String(viewportCss.scale));

            const pageNum = document.createElement('div');
            pageNum.className = 'pdf-page-num';
            pageNum.textContent = n + ' / ' + doc.numPages;

            pageEl.appendChild(canvas);
            pageEl.appendChild(textLayer);
            wrap.appendChild(pageEl);
            wrap.appendChild(pageNum);
            root.appendChild(wrap);

            const renderTask = page.render({ canvasContext: ctx, viewport: viewportDpr });
            const textContent = await page.getTextContent();
            if (token !== this._pdfToken) {
              try { renderTask.cancel(); } catch (e) { /* ignore */ }
              return;
            }
            const textTask = window.pdfjsLib.renderTextLayer({
              textContentSource: textContent,
              container: textLayer,
              viewport: viewportCss,
              textDivs: []
            });
            await Promise.all([renderTask.promise, textTask.promise]);
            if (token !== this._pdfToken) return;
            this.pdfRendered = n;
          }
          if (token !== this._pdfToken) return;
          if (preserveScroll && viewer) {
            const maxScroll = Math.max(0, viewer.scrollHeight - viewer.clientHeight);
            viewer.scrollTop = Math.round(restoreScrollRatio * maxScroll);
          }
          this.pdfLoading = false;
          this.pdfStatus = this.L('PDF 已加载 · ', 'PDF loaded · ') + doc.numPages + this.L(' 页', ' page(s)') + (label ? ' · ' + label : '');
          this.applyPdfMetadata(doc, label);
        } catch (e) {
          if (token !== this._pdfToken) return;
          this.pdfLoading = false;
          this.pdfError = this.L('PDF 渲染失败：', 'PDF render failed: ') + (e && e.message ? e.message : String(e));
        }
      },
      async onPdfRotationChange(ev) {
        const deg = (((Number(ev && ev.target ? ev.target.value : 0) || 0) % 360) + 360) % 360;
        if (deg === this.pdfRotation) return;
        this.pdfRotation = deg;
        if (!this._pdfDoc) return;
        await this.renderPdfDocument(this._pdfDoc, this.pdfLabel, { preserveScroll: true });
      },
      async applyPdfMetadata(doc, label) {
        try {
          if (!doc || typeof doc.getMetadata !== 'function') return;
          const meta = await doc.getMetadata();
          const info = (meta && meta.info) || {};
          let title = String(info.Title || '').trim();
          if (!title && meta && meta.metadata && typeof meta.metadata.get === 'function') {
            title = String(meta.metadata.get('dc:title') || '').trim();
          }
          if (!title || /^untitled$/i.test(title)) return;
          if (!this.workspace || !this.workspace.literature) return;
          if (!String(this.workspace.literature.title || '').trim()) {
            this.workspace.literature.title = title;
            this.scheduleSave();
            this.notify(this.L('已从 PDF 元数据填充题名', 'Filled title from PDF metadata'));
          }
        } catch (e) { /* metadata is optional */ }
      },
      fetchWithTimeout(url, options, ms) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ms || 20000);
        const opts = Object.assign({}, options || {}, { signal: ctrl.signal, cache: 'no-store' });
        return fetch(url, opts).finally(() => clearTimeout(timer));
      },

      /* ---------- XML viewer ---------- */

      looksLikeHtml(text) {
        const s = String(text || '').trim().slice(0, 400).toLowerCase();
        return s.indexOf('<!doctype html') === 0 || s.indexOf('<html') === 0 || s.indexOf('<html ') !== -1;
      },
      normalizePensoftXmlUrl(input) {
        let raw = String(input || '').trim();
        if (!raw) throw new Error(this.L('请输入 Pensoft 文章 URL 或 XML URL', 'Enter a Pensoft article URL or XML URL'));
        if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
        let u;
        try { u = new URL(raw); } catch (e) { throw new Error(this.L('URL 格式无效', 'Invalid URL')); }
        if (/\/download\/xml\/?$/i.test(u.pathname)) {
          if (!u.pathname.endsWith('/')) u.pathname += '/';
          return u.href;
        }
        if (this.pensoftDoiTarget(u, 'xml')) return u.href;
        const host = u.hostname.toLowerCase();
        if (host.endsWith('pensoft.net') && /\/article\/\d+/i.test(u.pathname)) {
          if (/\/download\/pdf\/?$/i.test(u.pathname)) {
            u.pathname = u.pathname.replace(/\/download\/pdf\/?$/i, '/download/xml/');
            return u.href;
          }
          if (/\/article\/\d+\/?$/i.test(u.pathname)) {
            u.pathname = u.pathname.replace(/\/?$/, '/') + 'download/xml/';
            u.search = '';
            u.hash = '';
            return u.href;
          }
        }
        return u.href;
      },
      extractXmlLinkFromHtml(html, baseUrl) {
        try {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const selectors = [
            'meta[name="citation_xml_url"]',
            'meta[name="citation_xml"]',
            'link[type="application/xml"]',
            'link[type="text/xml"]'
          ];
          for (const selector of selectors) {
            const el = doc.querySelector(selector);
            const href = el ? (el.getAttribute('content') || el.getAttribute('href') || '') : '';
            if (href) return new URL(href, baseUrl).href;
          }
        } catch (e) { /* ignore */ }
        return '';
      },
      onXmlFile(ev) {
        const input = ev && ev.target;
        const file = input && input.files && input.files[0];
        if (input) input.value = '';
        if (!file) return;
        this.sourceMode = 'xml';
        this.xmlError = '';
        this.xmlLoading = true;
        this.xmlStatus = this.L('正在读取本地 XML…', 'Reading local XML…');
        file.text().then((text) => {
          this.xmlLoading = false;
          this.applyXmlText(text, file.name);
        }).catch((err) => {
          this.xmlLoading = false;
          this.xmlError = this.L('XML 读取失败：', 'Failed to read XML: ') + (err && err.message ? err.message : String(err));
        });
      },
      async loadPensoftXml() {
        const raw = String(this.xmlUrl || '').trim();
        if (!raw) {
          this.notify(this.L('请输入 Pensoft 文章 URL 或 XML URL', 'Enter a Pensoft article URL or XML URL first'));
          return;
        }
        if (this.xmlLoading) return;
        let target;
        try {
          target = this.normalizePensoftXmlUrl(raw);
        } catch (e) {
          this.xmlError = e && e.message ? e.message : String(e);
          return;
        }
        this.sourceMode = 'xml';
        this.xmlError = '';
        this.xmlLoading = true;
        this.xmlStatus = this.L('正在从 Pensoft 加载 XML…', 'Loading XML from Pensoft…');
        try {
          let text = null;
          let directError = null;
          try {
            const res = await this.fetchWithTimeout(target, { headers: { Accept: 'application/xml,text/xml,*/*' } }, 20000);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            let t = await res.text();
            if (this.looksLikeHtml(t)) {
              const alt = this.extractXmlLinkFromHtml(t, target);
              if (alt && alt !== target) {
                target = alt;
                const res2 = await this.fetchWithTimeout(target, { headers: { Accept: 'application/xml,text/xml,*/*' } }, 20000);
                if (!res2.ok) throw new Error('HTTP ' + res2.status);
                t = await res2.text();
              }
              if (this.looksLikeHtml(t)) throw new Error(this.L('返回的是 HTML 页面而非 XML', 'Server returned HTML instead of XML'));
            }
            if (!t || !/<[A-Za-z]/.test(t)) throw new Error('empty response');
            text = t;
          } catch (err) {
            directError = err;
          }

          if (!text) {
            this.xmlStatus = this.L('直接请求失败，尝试通过 CORS 代理加载 XML…', 'Direct request failed; trying CORS proxies…');
            const errors = [directError && directError.message ? directError.message : String(directError)];
            for (const makeProxy of CORS_PROXIES) {
              try {
                const res = await this.fetchWithTimeout(makeProxy(target), {}, 24000);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const t = await res.text();
                if (!t || this.looksLikeHtml(t) || !/<[A-Za-z]/.test(t)) throw new Error('response is not XML');
                text = t;
                break;
              } catch (e) {
                errors.push(e && e.message ? e.message : String(e));
              }
            }
            if (!text) throw new Error(errors[errors.length - 1] || 'network error');
          }

          this.xmlUrl = target;
          this.xmlLoading = false;
          this.applyXmlText(text, target);
        } catch (e) {
          this.xmlLoading = false;
          this.xmlError = this.L('从 Pensoft 加载 XML 失败：', 'Pensoft XML load failed: ') +
            (e && e.message ? e.message : String(e)) +
            this.L('（浏览器可能被 Pensoft 的 CORS 策略拦截；可在浏览器打开 XML 链接后下载并本地上传）',
              ' (Pensoft may block cross-origin browser requests; open the XML URL in a tab, save it, and upload the local file.)');
        }
      },
      parseXmlMeta(xmlText) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(xmlText, 'application/xml');
        const pe = doc.getElementsByTagName('parsererror')[0];
        if (pe) throw new Error(this.L('XML 解析失败：', 'XML parse failed: ') + String(pe.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160));
        const rootName = doc.documentElement ? String(doc.documentElement.localName || doc.documentElement.nodeName || '').toLowerCase() : '';
        if (rootName === 'html') throw new Error(this.L('返回内容为 HTML 而不是 Pensoft / JATS XML', 'Response is HTML, not Pensoft / JATS XML'));
        const byName = {};
        const allEls = doc.getElementsByTagName('*');
        for (let i = 0; i < allEls.length; i += 1) {
          const el = allEls[i];
          const name = el.localName || el.nodeName;
          if (!name) continue;
          if (!byName[name]) byName[name] = [];
          byName[name].push(el);
        }
        const get = (name) => byName[name] || [];
        const clean = (s) => String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
        const txt = (el) => clean(el ? el.textContent : '');
        const childByName = (el, name) => {
          if (!el) return null;
          const kids = el.children || [];
          for (let i = 0; i < kids.length; i += 1) {
            if ((kids[i].localName || kids[i].nodeName) === name) return kids[i];
          }
          return null;
        };
        const descendantsByName = (el, name) => {
          if (!el) return [];
          const out = [];
          const nodes = el.getElementsByTagName('*');
          for (let i = 0; i < nodes.length; i += 1) {
            if ((nodes[i].localName || nodes[i].nodeName) === name) out.push(nodes[i]);
          }
          return out;
        };

        const title = txt(get('article-title')[0] || get('title')[0]);
        let journal = txt(get('journal-title')[0]);
        if (!journal) {
          const jtg = get('journal-title-group')[0];
          if (jtg) journal = txt(descendantsByName(jtg, 'journal-title')[0]);
        }
        let doi = '';
        get('article-id').forEach((el) => {
          const typ = String(el.getAttribute('pub-id-type') || '').toLowerCase();
          if (!doi && typ === 'doi') doi = txt(el);
        });
        doi = doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim();

        const contribs = get('contrib');
        const authorNames = [];
        contribs.forEach((c) => {
          const ctype = String(c.getAttribute('contrib-type') || 'author').toLowerCase();
          if (ctype && ctype !== 'author') return;
          const nameEl = descendantsByName(c, 'name')[0] || null;
          let entry = '';
          if (nameEl) {
            const surname = txt(descendantsByName(nameEl, 'surname')[0] || childByName(nameEl, 'surname'));
            const given = txt(descendantsByName(nameEl, 'given-names')[0] || childByName(nameEl, 'given-names'));
            if (surname && given) entry = surname + ', ' + given;
            else if (surname) entry = surname;
            else entry = txt(nameEl);
          }
          if (!entry) {
            const collab = descendantsByName(c, 'collab')[0];
            if (collab) entry = txt(collab);
          }
          if (entry && authorNames.indexOf(entry) === -1) authorNames.push(entry);
        });
        const authors = authorNames.join('; ');

        let year = '';
        const pubDates = get('pub-date');
        let chosenDate = null;
        for (let i = 0; i < pubDates.length; i += 1) {
          const pd = pubDates[i];
          const typ = String(pd.getAttribute('date-type') || pd.getAttribute('pub-type') || '').toLowerCase();
          const y = txt(childByName(pd, 'year') || descendantsByName(pd, 'year')[0]);
          if (y && (typ.indexOf('pub') !== -1 || typ.indexOf('epub') !== -1 || typ.indexOf('collection') !== -1)) {
            chosenDate = pd;
            year = y;
            break;
          }
        }
        if (!chosenDate) {
          for (let i = 0; i < pubDates.length; i += 1) {
            const y = txt(childByName(pubDates[i], 'year') || descendantsByName(pubDates[i], 'year')[0]);
            if (y) { chosenDate = pubDates[i]; year = y; break; }
          }
        }
        if (!year && chosenDate) year = txt(chosenDate);
        const ym = year.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
        if (ym) year = ym[1];
        else if (year.length > 4) year = year.slice(0, 4);

        const volume = txt(get('volume')[0]);
        const issue = txt(get('issue')[0]);
        const fpage = txt(get('fpage')[0]);
        const lpage = txt(get('lpage')[0]);
        const elocation = txt(get('elocation-id')[0]);
        const pageRange = txt(get('page-range')[0]);
        let pages = '';
        if (fpage && lpage && fpage !== lpage) pages = fpage + '–' + lpage;
        else if (fpage) pages = fpage;
        else if (pageRange) pages = pageRange;
        const articleNumber = elocation || (pageRange && !fpage ? pageRange : '');

        let abstractText = '';
        const absEl = get('abstract')[0];
        if (absEl) {
          const ps = descendantsByName(absEl, 'p');
          if (ps.length) abstractText = ps.map(txt).filter(Boolean).join(' ');
          else abstractText = txt(absEl);
        }

        let zoobank = '';
        get('article-id').forEach((el) => {
          const typ = String(el.getAttribute('pub-id-type') || '').toLowerCase();
          const v = txt(el);
          if (!zoobank && (typ.indexOf('zoobank') !== -1 || /urn:lsid:zoobank\.org:pub:/i.test(v))) zoobank = v;
        });
        if (!zoobank) {
          const m = String(xmlText).match(/urn:lsid:zoobank\.org:pub:[0-9A-Fa-f-]+/i);
          if (m) zoobank = m[0];
        }

        let url = '';
        const selfUri = get('self-uri')[0];
        if (selfUri) {
          url = selfUri.getAttribute('xlink:href') || selfUri.getAttribute('href') || selfUri.getAttribute('XML:link') || '';
        }

        return {
          title: title,
          authors: authors,
          journal: journal,
          year: year,
          volume: volume,
          issue: issue,
          pages: pages,
          article_number: articleNumber,
          doi: doi,
          url: url,
          zoobank: zoobank,
          abstract: abstractText
        };
      },
      applyXmlText(xmlText, label) {
        const text = String(xmlText === null || xmlText === undefined ? '' : xmlText);
        const meta = this.parseXmlMeta(text);
        this.xmlText = text;
        this.xmlLabel = label || '';
        this.xmlMeta = meta;
        this.xmlLoaded = true;
        this.xmlError = '';
        this.sourceMode = 'xml';
        this.selectedText = '';
        this.selectionMenu = null;
        this._lastRange = null;
        this.xmlStatus = this.L('XML 已加载 · ', 'XML loaded · ') + (label || '') +
          (meta.title ? ' · ' + this.shortValue(meta.title, 70) : '');
        const filled = this.fillLitFromXml(false, true);
        if (filled > 0) {
          this.notify(this.L('已解析 XML，并填充文献元数据的空字段（' + filled + ' 项）；可在文献区选择覆盖。',
            'Parsed XML and filled ' + filled + ' empty literature field(s); use Overwrite in the Literature section if needed.'));
        }
      },
      fillLitFromXml(overwrite, silent) {
        if (!this.workspace || !this.workspace.literature || !this.xmlMeta) {
          if (!silent) this.notify(this.L('请先加载 Pensoft XML', 'Load a Pensoft XML file first'));
          return 0;
        }
        const lit = this.workspace.literature;
        const meta = this.xmlMeta;
        const keys = ['title', 'authors', 'journal', 'year', 'volume', 'issue', 'pages', 'article_number', 'doi', 'url', 'zoobank', 'abstract'];
        let changed = 0;
        keys.forEach((key) => {
          const incoming = String(meta[key] === null || meta[key] === undefined ? '' : meta[key]).trim();
          if (!incoming) return;
          const current = String(lit[key] === null || lit[key] === undefined ? '' : lit[key]).trim();
          if (!overwrite && current) return;
          if (String(lit[key] === null || lit[key] === undefined ? '' : lit[key]) !== incoming) {
            lit[key] = incoming;
            changed += 1;
          }
        });
        if (changed > 0) {
          this.scheduleSave();
          if (!silent) {
            this.notify(this.L('已用 XML 更新 ' + changed + ' 个文献字段', 'Updated ' + changed + ' literature field(s) from XML'));
          }
        } else if (!silent) {
          this.notify(this.L('XML 元数据没有可更新的字段', 'No literature fields were changed from XML'));
        }
        return changed;
      },
      switchToMatchedLit() {
        const lit = this.xmlMatchedLit;
        if (!lit) return;
        this.switchLiterature(lit.id);
        this.fillLitFromXml(false, true);
        this.notify(this.L('已切换到匹配文献 ' + lit.id, 'Switched to matching literature ' + lit.id));
      },
      highlightXml(xml) {
        const text = String(xml || '').replace(/\r\n?/g, '\n').trim();
        if (!text) return '';
        const formatted = text.replace(/>\s*</g, '>\n<');
        const escaped = formatted.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return escaped.replace(/(&lt;\/?)([A-Za-z_][\w:.-]*)((?:(?!&gt;).)*)(\/?&gt;)/g, function (m, open, name, attrs, close) {
          return '<span class="xml-punct">' + open + '</span><span class="xml-tagname">' + name + '</span>' + attrs + '<span class="xml-punct">' + close + '</span>';
        });
      },

      /* ---------- overlay export ---------- */

      cleanRecord(dataset, entry) {
        const rec = clone(entry);
        Object.keys(rec).forEach((key) => {
          if (key.charAt(0) === '_') delete rec[key];
        });
        if (dataset === 'taxonomy') this.sanitizeTaxonomyRecord(rec);
        return rec;
      },
      buildOverlayPayload() {
        const profile = this.profileReviewer || {};
        const reviewer = {
          name: String(profile.name || '').trim(),
          contact: String(profile.contact || '').trim(),
          orcid: String(profile.orcid || '').trim()
        };
        const counts = {
          literature: this._base && Array.isArray(this._base.literature) ? this._base.literature.length : 0,
          taxonomy: this._base && Array.isArray(this._base.taxonomy) ? this._base.taxonomy.length : 0,
          sample: this._base && Array.isArray(this._base.sample) ? this._base.sample.length : 0,
          molecular: this._base && Array.isArray(this._base.molecular) ? this._base.molecular.length : 0
        };
        const Store = window.DctmOverlayStore;
        if (Store) {
          const payload = Store.overlayToPayload(this._overlay || {}, counts, { tool: 'dctm-immersive-maintenance', reviewer: reviewer });
          payload.context = { lit_id: this.currentLitId };
          return payload;
        }
        return {
          kind: 'dctm-overlay', schema_version: 1, created_at: new Date().toISOString(),
          tool: 'dctm-immersive-maintenance', context: { lit_id: this.currentLitId },
          base: { dataset: 'dctm-main', counts: counts }, reviewer: reviewer,
          reviews: [], verifications: [], edits: [], creations: [], deletions: []
        };
      },
      exportOverlay() {
        if (!this.workspace) return;
        this.flushSave();
        const payload = this.buildOverlayPayload();
        if (!payload.edits.length && !payload.creations.length && !payload.deletions.length &&
            !payload.reviews.length && !payload.verifications.length) {
          this.notify(this.L('没有修改、新建或删除条目可导出', 'No edits, new records or deletions to export'));
          return;
        }
        const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
        const filename = 'dctm-overlay-maintenance-' + stamp + '.json';
        const jsonText = JSON.stringify(payload, null, 2);
        const summary = this.L('（' + payload.edits.length + ' 项修改 / ' + payload.creations.length + ' 项新建 / ' + payload.deletions.length + ' 项删除）',
          ' (' + payload.edits.length + ' edits / ' + payload.creations.length + ' creations / ' + payload.deletions.length + ' deletions)');
        const offline = window.DctmOffline;
        if (offline && typeof offline.shareJsonFile === 'function') {
          Promise.resolve(offline.shareJsonFile(filename, jsonText)).then((mode) => {
            if (mode === 'cancelled') return;
            if (mode === 'native-share' || mode === 'web-share') {
              this.notify(this.L('已打开系统分享，可选择 QQ / 微信 / 邮件等发送 overlay JSON', 'System share opened; choose QQ / WeChat / mail to send the overlay JSON') + summary);
            } else {
              this.notify(this.L('已导出 overlay JSON', 'Exported overlay JSON') + summary);
            }
          }).catch(() => {
            this.notify(this.L('导出失败，请重试', 'Export failed; please retry'));
          });
          return;
        }
        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.notify(this.L('已导出 overlay JSON', 'Exported overlay JSON') + summary);
      },

      /* ---------- keyboard ---------- */

      onKeydown(ev) {
        if (ev.key === 'Escape') {
          if (this.selectedText) {
            this.clearSelection();
            ev.preventDefault();
          }
          return;
        }
        // Alt (Option on macOS) + R = replace, Alt + = (or Alt + Shift + = / numpad +) = append.
        if (!ev.altKey || ev.ctrlKey || ev.metaKey) return;
        const key = String(ev.key || '');
        const code = String(ev.code || '');
        const isReplace = code === 'KeyR' || key.toLowerCase() === 'r';
        const isAppend = code === 'Equal' || code === 'NumpadAdd' || key === '=' || key === '+';
        if (!isReplace && !isAppend) return;
        ev.preventDefault();
        if (ev.repeat || !this.workspace) return;
        if (!this.selectedText) {
          this.notify(this.L('请先在左侧 PDF / XML 中划选文本', 'Select text in the PDF / XML on the left first'));
          return;
        }
        if (!this.activeTargetResolved) {
          this.notify(this.L('请先点击右侧字段框设为当前目标', 'Click a field box on the right to set the target first'));
          return;
        }
        this.applyActiveTarget(isReplace ? 'replace' : 'append');
      }
    },
    mounted() {
      try {
        const savedLang = localStorage.getItem(LANG_KEY);
        if (savedLang === 'zh' || savedLang === 'en') this.lang = savedLang;
      } catch (e) { /* ignore */ }
      window.addEventListener('keydown', this.onKeydown);
      window.addEventListener('resize', this.onViewerScroll);
      this._onSelectionChange = () => {
        if (this.mobilePane !== 'reader') return;
        if (this._selectionTimer) clearTimeout(this._selectionTimer);
        this._selectionTimer = setTimeout(() => {
          if (this.mobilePane === 'reader') this.captureSelection();
        }, 200);
      };
      document.addEventListener('selectionchange', this._onSelectionChange);
      window.addEventListener('beforeunload', () => {
        if (this._saveTimer) {
          clearTimeout(this._saveTimer);
          this._saveTimer = null;
        }
        if (this.workspace && this.currentLitId) this.persistStore();
      });
      if (window.DctmOverlayStore && window.DctmOverlayStore.onExternalChange) {
        this._overlayExternalUnsub = window.DctmOverlayStore.onExternalChange(() => {
          this.onExternalOverlayChange();
        });
      }
      if (window.DctmProfile) {
        window.DctmProfile.load().then((p) => { if (p) this.profileReviewer = p; }).catch(() => {});
        this._profileUnsub = window.DctmProfile.onChange((p) => {
          if (p) this.profileReviewer = Object.assign({}, p);
        });
      }
      this._onPdfLibraryChange = () => { this.refreshLibraryPdfs(); };
      window.addEventListener('dctm-pdf-library-change', this._onPdfLibraryChange);
      Promise.all([this.refreshLibraryPdfs(), this.loadBaseData()]).then(() => {
        this.openInitialPdfFromQuery();
      }).catch(() => { /* loadBaseData surfaces its own error */ });
    },
    beforeUnmount() {
      window.removeEventListener('keydown', this.onKeydown);
      window.removeEventListener('resize', this.onViewerScroll);
      if (this._onPdfLibraryChange) {
        window.removeEventListener('dctm-pdf-library-change', this._onPdfLibraryChange);
        this._onPdfLibraryChange = null;
      }
      if (this._onSelectionChange) {
        document.removeEventListener('selectionchange', this._onSelectionChange);
        this._onSelectionChange = null;
      }
      if (this._selectionTimer) {
        clearTimeout(this._selectionTimer);
        this._selectionTimer = null;
      }
      if (this._overlayExternalUnsub) {
        this._overlayExternalUnsub();
        this._overlayExternalUnsub = null;
      }
      if (this._profileUnsub) {
        this._profileUnsub();
        this._profileUnsub = null;
      }
    }
  });

  app.mount('#app');
})();

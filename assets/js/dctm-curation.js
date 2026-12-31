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
  const OverlayStore = window.DctmOverlayStore || null;
  const META_KEYS = ['contributors', 'provenance', 'verification', 'verifications'];
  // Fields intentionally excluded from verification hashes / audit staleness.
  // source_uses is a deprecated legacy MolluscaBase field that is no longer stored.
  const AUDIT_EXCLUDED_FIELDS = ['distribution', 'source_uses'];
  // Dataset-specific audit exclusions: TAXid ecological photos are not audited.
  const AUDIT_EXCLUDED_BY_DATASET = {
    taxonomy: ['images']
  };
  function isAuditExcludedField(dataset, fieldPath) {
    const fp = String(fieldPath || '');
    if (!fp) return false;
    if (AUDIT_EXCLUDED_FIELDS.indexOf(fp) !== -1) return true;
    const list = AUDIT_EXCLUDED_BY_DATASET[String(dataset || '')] || [];
    return list.indexOf(fp) !== -1;
  }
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
    if (!PhotoField) return value;
    return PhotoTools.entriesToValue(PhotoTools.normalizeEntries(value));
  }

  const DATASET_LABELS = {
    literature: ['文献', 'Literature'],
    taxonomy: ['分类单元', 'Taxa'],
    sample: ['样本', 'Specimens'],
    taxonomist: ['分类学家', 'Taxonomists'],
    institution: ['收藏机构', 'Institutions'],
    molecular: ['分子资源', 'Molecular resources'],
    ortholog: ['Ortholog', 'Ortholog'],
    zjxc: ['ZJXC 标本', 'ZJXC specimens']
  };

  const TAXONOMY_LEVEL_OPTIONS = [
    'Species', 'Subspecies', 'Variety', 'Genus', 'Subgenus', 'Tribe',
    'Subfamily', 'Family', 'Superfamily', 'Order', 'Subclass'
  ];
  const TAXONOMY_TYPE_OPTIONS = [
    'new taxon', 'new combination', 'new status', 'new nomen', 'new synonym', 'type species designation', 'common record', 're-description'
  ];
  const TAXONOMY_TYPE_SPECIES_MODES = ['monotypy', 'original_designation', 'tautonymy'];
  const TAXONOMY_TYPE_SPECIES_HOST_TYPES = ['new taxon', 'new status', 'new nomen'];
  const TAXONOMY_TYPE_SPECIES_LEVELS = ['species', 'subspecies'];
  const TAXONOMY_EXTENSION_TYPES = ['common record', 're-description'];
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
  const TAXONOMY_ACTION_TYPES = ['new synonym', 'type species designation'];
  const TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS = [
    'name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id',
    'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url',
    'valid_tax_id', 'verbatim_old_name'
  ];
  const TAXONOMY_NAME_FORBIDDEN_TYPES = ['common record', 're-description', 'new synonym', 'type species designation'];
  const TAXONOMY_HIGHER_TAXON_DEPRECATED_LABEL = ['higher taxon（已弃用）', 'higher taxon (deprecated)'];
  function isTaxonomyExtensionType(recType) {
    return TAXONOMY_EXTENSION_TYPES.indexOf(String(recType === null || recType === undefined ? '' : recType).trim()) !== -1;
  }
  function isTaxonomyValidTaxIdDisabledType(recType) {
    // valid_tax_id is only editable for new synonym (designated new taxon).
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
  const ID_PREFIXES = { literature: 'LIT-', taxonomy: 'TAX-', sample: 'SMP-', molecular: 'MOL-', taxonomist: 'AUTH-', institution: 'INST-' };
  const TSV_REQUIRED_FIELDS = {
    literature: ['title'],
    taxonomy: ['name', 'level', 'type'],
    sample: ['tax_id', 'country'],
    molecular: ['type', 'accession'],
    taxonomist: ['name'],
    institution: ['abbreviation', 'name']
  };
  const TSV_REF_FIELDS = {
    taxonomy: {
      lit_id: { dataset: 'literature', prefix: 'LIT-', list: false },
      inherited_tax_id: { dataset: 'taxonomy', prefix: 'TAX-', list: false },
      valid_tax_id: { dataset: 'taxonomy', prefix: 'TAX-', list: false },
      type_species_id: { dataset: 'taxonomy', prefix: 'TAX-', list: false },
      parent_tax_id: { dataset: 'taxonomy', prefix: 'TAX-', list: false }
    },
    sample: {
      tax_id: { dataset: 'taxonomy', prefix: 'TAX-', list: false }
    },
    molecular: {
      lit_id: { dataset: 'literature', prefix: 'LIT-', list: false },
      smp_ids: { dataset: 'sample', prefix: 'SMP-', list: true }
    }
  };
  const CREATE_DATASETS = ['literature', 'taxonomy', 'sample', 'molecular', 'taxonomist', 'institution'];

  const FIELD_SCHEMAS = {
    literature: [
      { key: 'title', labelZh: '题名', labelEn: 'Title', type: 'textarea', full: true },
      { key: 'authors', labelZh: '作者（; 分隔，可填 AUTHid）', labelEn: 'Authors (semicolon-delimited; AUTHid allowed)', type: 'authors', full: true },
      { key: 'journal', labelZh: '期刊', labelEn: 'Journal', type: 'text' },
      { key: 'year', labelZh: '年份', labelEn: 'Year', type: 'number' },
      { key: 'volume', labelZh: '卷', labelEn: 'Volume', type: 'text', placeholder: '如 43 / Supplement 2' },
      { key: 'issue', labelZh: '期', labelEn: 'Issue', type: 'text', placeholder: '如 2 / 1–2' },
      { key: 'pages', labelZh: '页码范围', labelEn: 'Pages', type: 'text', placeholder: '如 62–69', hintZh: '可填起止页码（123–145）或单个页码/文章编号（e12345 / 106999）；复杂格式会原样写入 RIS 的 SP。', hintEn: 'Accepts a page range (123–145) or a single page/article code (e12345 / 106999). Unparseable values are written to RIS SP as-is.' },
      { key: 'article_number', labelZh: '文章编号（无连续页码时）', labelEn: 'Article number (online-only)', type: 'text', placeholder: '如 e12345 / 106999', hintZh: '在线期刊没有连续页码时填写；RIS 导出写入 SP 并省略 EP。与页码范围同时填写时以此字段优先。', hintEn: 'For online-only journals without continuous pages; exported as RIS SP with no EP. Takes precedence over Pages.' },
      { key: 'doi', labelZh: 'DOI', labelEn: 'DOI', type: 'text' },
      { key: 'url', labelZh: 'URL', labelEn: 'URL', type: 'url' },
      { key: 'zoobank', labelZh: 'ZooBank LSID', labelEn: 'ZooBank LSID', type: 'text', full: true, placeholder: 'urn:lsid:zoobank.org:pub:...' },
      { key: 'is_oa', labelZh: 'Open Access', labelEn: 'Open Access', type: 'boolean' },
      { key: 'abstract', labelZh: '摘要', labelEn: 'Abstract', type: 'textarea', full: true }
    ],
    taxonomy: [
      { key: 'name', labelZh: '学名', labelEn: 'Name', type: 'text' },
      { key: 'chinese_name', labelZh: '中文名', labelEn: 'Chinese name', type: 'text' },
      { key: 'level', labelZh: '级别', labelEn: 'Level', type: 'select', options: TAXONOMY_LEVEL_OPTIONS, hintZh: 're-description 的级别由继承 TAXid 自动派生，仅显示不可编辑；common record 等仍按原规则保存。', hintEn: 'The level of a re-description is derived from the inherited TAXid and is display-only; other types keep the existing stored level.' },
      { key: 'type', labelZh: '类型', labelEn: 'Type', type: 'select', options: TAXONOMY_TYPE_OPTIONS, optionLabels: { 'higher taxon': TAXONOMY_HIGHER_TAXON_DEPRECATED_LABEL } },
      { key: 'type_species_mode', labelZh: '属模式种指定方式', labelEn: 'Type species designation mode', type: 'radio', defaultEmpty: true, full: true, options: TAXONOMY_TYPE_SPECIES_MODES, optionLabels: { monotypy: ['单型', 'Monotypy'], original_designation: ['原始指定（人工指定）', 'Original designation'], tautonymy: ['属种同名', 'Absolute tautonymy'] }, hintZh: '仅当 level 为 Genus 且 type 为 new taxon 时必填。', hintEn: 'Required when level is Genus and type is new taxon.' },
      { key: 'type_species_id', labelZh: '模式种 TAXid', labelEn: 'Type species TAXid', type: 'taxon_ref', full: true, hintZh: '属级 new taxon 的原始指定 / 单型 / 同名，以及 type species designation 后续指定均必填；允许 Species 或 Subspecies。', hintEn: 'Required for original designation / monotypy / tautonymy on a genus new taxon and for subsequent type species designation records; Species or Subspecies allowed.' },
      { key: 'rank', labelZh: '阶元', labelEn: 'Rank', type: 'text' },
      { key: 'authority', labelZh: '命名人/年份', labelEn: 'Authority', type: 'text' },
      { key: 'valid_tax_id', labelZh: '指定新分类 TAXid', labelEn: 'Designated new taxon TAXid', type: 'taxon_ref', full: true, hintZh: '仅 new synonym 必填；其他类型不显示此字段。', hintEn: 'Required for new synonym only; hidden for all other types.' },
      { key: 'zoobank', labelZh: 'ZooBank LSID', labelEn: 'ZooBank LSID', type: 'text', full: true, placeholder: 'urn:lsid:zoobank.org:act:...' },
      { key: 'lit_id', labelZh: '母级文献（LITid）', labelEn: 'Mother literature (LITid)', type: 'lit_ref', full: true, hintZh: 'new synonym / type species designation / re-description 必填；re-description 用于标明重新描述该分类单元的文献。', hintEn: 'Required for new synonym, type species designation and re-description; for re-description it identifies the publication re-describing the inherited taxon.' },
      { key: 'inherited_tax_id', labelZh: '继承 TAXid / 旧名 TAXid', labelEn: 'Inherited TAXid / old-name TAXid', type: 'taxon_ref', full: true, hintZh: 'new combination / new status / new nomen / common record / re-description 必须继承一个 TAXid；被继承的 TAXid 类型必须为 new taxon（n. tax.）/ new combination（n. comb.）/ new status（n. stat.）/ new nomen（n. nom.），不能继承 common record / re-description。new synonym 的 inherited_tax_id 表示旧名 TAXid，可暂时留空但留空时禁止星标为 validated。common record / re-description 不保存名称；re-description 的级别也由继承 TAXid 派生仅显示，展示时两者都从被继承的 TAXid 读取。', hintEn: 'new combination / new status / new nomen / common record / re-description must inherit a TAXid whose type is new taxon (n. tax.), new combination (n. comb.), new status (n. stat.), or new nomen (n. nom.); common record / re-description cannot be inherited. For new synonym, inherited_tax_id is the old-name TAXid; it may be blank temporarily but the entry cannot be verified until linked. common record / re-description do not store a name; a re-description level is also display-only and derived from the inherited TAXid.' },
      { key: 'verbatim_old_name', labelZh: '旧名原文（占位）', labelEn: 'Verbatim old name (placeholder)', type: 'text', showIf: { key: 'type', value: 'new synonym' }, full: true, placeholder: '旧名 TAXid 尚未关联时用于占位/搜索' },
      { key: 'parent_tax_id', labelZh: '上一级分类（TAXid）', labelEn: 'Parent taxonomy (TAXid)', type: 'taxon_ref', full: true },
      { key: 'description', labelZh: '描述', labelEn: 'Description', type: 'textarea', full: true },
      { key: 'distribution', labelZh: '分布（仅文字，不纳入审计）', labelEn: 'Distribution (text only, excluded from audit)', type: 'textarea', full: true, placeholder: '自由文字记录分布，例如 广西；贵州南部', hintZh: '可选字段；仅保存文字，不参与核验哈希 / 审计。', hintEn: 'Optional free-text field; stored as text only and excluded from the verification hash / audit.' },
      { key: 'images', labelZh: '照片链接（主要为非 voucher 生态照，不纳入审计）', labelEn: 'Photo URLs (mainly non-voucher ecological photos; excluded from audit)', type: 'photos', full: true, hintZh: '可选字段；主要用于非 voucher 的生态照 / 活体照片。粘贴 URL 后可加载预览并人工裁剪（多物种合一的图版可只保留单一物种），裁剪参数会随照片保存并在下次展示时自动应用；不参与核验哈希 / 审计。', hintEn: 'Optional field; mainly non-voucher ecological / live photos. Paste a URL to load a preview and crop manually (crop one species from a multi-species plate); crop parameters are saved with the photo and applied automatically when displayed again. Excluded from the verification hash / audit.' }
    ],
    taxonomist: [
      { key: 'name', labelZh: '标准姓名（名称 + 姓氏）', labelEn: 'Standard name (given name + surname)', type: 'text', full: true, placeholder: 'e.g. Chung-Chi Hwang' },
      { key: 'full_name', labelZh: '全名 / 中文名', labelEn: 'Full name / Chinese name', type: 'text', full: true },
      { key: 'aliases', labelZh: '别名 / 其他写法（分号分隔）', labelEn: 'Aliases / variants (semicolon separated)', type: 'list', listSeparator: ';', full: true, placeholder: 'Hwang, C.-C.; 黄佳琪; Hwang Chia-Chi' },
      { key: 'orcid', labelZh: 'ORCID', labelEn: 'ORCID', type: 'text' },
      { key: 'zoobank', labelZh: 'ZooBank Author LSID', labelEn: 'ZooBank author LSID', type: 'text' },
      { key: 'notes', labelZh: '备注', labelEn: 'Notes', type: 'textarea', full: true }
    ],
    institution: [
      { key: 'abbreviation', labelZh: '主要缩写', labelEn: 'Primary abbreviation', type: 'text', full: true, placeholder: 'e.g. IZ CAS' },
      { key: 'name', labelZh: '机构名称（中文）', labelEn: 'Institution name (zh)', type: 'text', full: true, placeholder: 'e.g. 中国科学院动物所' },
      { key: 'name_en', labelZh: '英文名称', labelEn: 'English name', type: 'text', full: true },
      { key: 'aliases', labelZh: '别名 / 其他代码（分号分隔）', labelEn: 'Aliases / other codes (semicolon separated)', type: 'list', listSeparator: ';', full: true, placeholder: 'IZCAS; IOZ; 中国科学院动物研究所' },
      { key: 'kind', labelZh: '类型', labelEn: 'Kind', type: 'select', options: ['institution', 'personal'], optionLabels: { institution: ['正规机构', 'Institution'], personal: ['个人收藏', 'Personal collection'] } },
      { key: 'country', labelZh: '国家 / 地区', labelEn: 'Country / region', type: 'text' },
      { key: 'notes', labelZh: '备注', labelEn: 'Notes', type: 'textarea', full: true }
    ],
    sample: [
      { key: 'tax_id', labelZh: '分类 TAXid', labelEn: 'Taxon TAXid', type: 'taxon_ref', full: true, hintZh: '可搜索学名、中文名、TAXid，或 common record / re-description 的作者与年份（如 Acusta ravida 2024）。', hintEn: 'Search by scientific name, Chinese name, TAXid, or common-record / re-description author/year (e.g. Acusta ravida 2024).' },
      { key: 'country', labelZh: '国家', labelEn: 'Country', type: 'select', options: ['China', 'Other'], optionLabels: { Other: ['其他国家', 'Other countries / regions'] } },
      { key: 'province', labelZh: '省 / 直辖市 / 自治区', labelEn: 'Province / municipality / autonomous region', type: 'select', options: CHINA_PROVINCES, showIf: { key: 'country', value: 'China' } },
      { key: 'verbatim_locality', labelZh: '原始采集地点描述', labelEn: 'Original locality description', type: 'textarea', full: true, placeholder: '尽量使用源语言记录原始地名（可包含无法核实的地名）', hintZh: '尽量使用源语言（原始文献 / 标本标签中的语言）记录；用于收纳无法核实或未标准化的地名。', hintEn: 'Use the source language whenever possible; store unverified or non-standardized place names verbatim here.' },
      { key: 'voucher', labelZh: '凭证标本（voucher）', labelEn: 'Voucher', type: 'voucher', full: true },
      { key: 'type_status', labelZh: '模式状态', labelEn: 'Type status', type: 'radio', defaultValue: 'non_type', full: true, options: ['holotype', 'paratype', 'non_type', 'lectotype'], optionLabels: { holotype: ['正模', 'Holotype'], paratype: ['副模', 'Paratype'], non_type: ['非模式标本', 'Non-type'], lectotype: ['选模', 'Lectotype'] } },
      { key: 'collector', labelZh: '采集者', labelEn: 'Collector', type: 'text' },
      { key: 'latitude', labelZh: '纬度', labelEn: 'Latitude', type: 'number' },
      { key: 'longitude', labelZh: '经度', labelEn: 'Longitude', type: 'number' },
      { key: 'altitude', labelZh: '海拔', labelEn: 'Altitude', type: 'number', placeholder: '如 1200（米）', hintZh: '可选字段；建议填写海拔高度（米），可填负数表示低于海平面。', hintEn: 'Optional field; elevation (metres recommended). Negative values are allowed.' },
      { key: 'bioproject', labelZh: 'BioProject', labelEn: 'BioProject', type: 'text' },
      { key: 'biosample', labelZh: 'BioSample', labelEn: 'BioSample', type: 'text' },
      { key: 'images', labelZh: '照片链接（支持预览与裁剪）', labelEn: 'Photo URLs (preview & crop)', type: 'photos', full: true, hintZh: '外部照片链接；粘贴 URL 后可加载预览并人工裁剪（多物种合一的图版可只保留单一物种），裁剪参数会随照片保存并在下次展示时自动应用；会在 SMPid、直接上级 TAXid 与有效 TAXid 页面展示并按需懒加载。', hintEn: 'External photo URLs; paste a URL to load a preview and crop manually (crop one species from a multi-species plate); crop parameters are saved with the photo and applied automatically when displayed again. Shown on the SMPid page, its direct parent TAXid and valid TAXid; lazy-loaded.' },
      { key: 'description', labelZh: '描述', labelEn: 'Description', type: 'textarea', full: true }
    ],
    molecular: [
      { key: 'type', labelZh: '类型', labelEn: 'Type', type: 'select', options: ['dna_barcode', 'genome_assembly', 'sra', 'bioproject', 'biosample'] },
      { key: 'accession', labelZh: 'Accession（INSDC）', labelEn: 'Accession (INSDC)', type: 'text', hintZh: '输入 INSDC 登录号后会自动抓取 Definition（题名）并在下拉中显示，点击即可填入标题。', hintEn: 'Enter an INSDC accession to fetch its Definition (title); click the dropdown suggestion to fill the title.' },
      { key: 'database', labelZh: '数据库', labelEn: 'Database', type: 'text' },
      { key: 'title', labelZh: '题名 / 物种', labelEn: 'Title / species', type: 'text', full: true },
      { key: 'markers', labelZh: 'Markers', labelEn: 'Markers', type: 'text', full: true },
      { key: 'smp_ids', labelZh: '关联 SMPid（搜索 SMPid 或 机构缩写 编号）', labelEn: 'Linked SMPid (search SMPid or institution abbr + number)', type: 'list', full: true, hintZh: '可按 SMPid 搜索，也可直接输入凭证格式（如 IZ CAS 12345、NMNS 8469-010）查找对应标本；可关联多个。', hintEn: 'Search by SMPid, or type a voucher string such as IZ CAS 12345 / NMNS 8469-010; multiple SMPids can be linked.' },
      { key: 'lit_id', labelZh: '来源文献（LITid）', labelEn: 'Source literature (LITid)', type: 'lit_ref', full: true },
      { key: 'notes', labelZh: '备注', labelEn: 'Notes', type: 'textarea', full: true }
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

  function contentStringify(record, dataset) {
    const out = {};
    Object.keys(record || {}).forEach((key) => {
      if (META_KEYS.indexOf(key) !== -1 || isAuditExcludedField(dataset, key)) return;
      out[key] = record[key];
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
        curationCreateOpen: false,
        curationCreateDataset: 'literature',
        curationToast: '',
        curationOverlay: { reviews: {}, verifications: {}, edits: {}, creations: {}, deletions: {} },
        curationReviewer: { name: '', contact: '', orcid: '' },
        curationFilters: { literature: 'all', taxonomy: 'all', sample: 'all', taxonomist: 'all', institution: 'all', molecular: 'all', ortholog: 'all', zjxc: 'all' },
        curationBaseVerifications: {},
        curationBaseContributors: {},
        curationBaseReviewEvents: [],
        curationBaseHashes: {},
        curationVerificationsLoaded: false,
        curationReviewsLoaded: false,
        curationLedgerAttempted: false,
        curationDatasetCounts: {}
      };
    },
    computed: {
      curationOverlayEntryCount() {
        const keys = new Set();
        Object.keys(this.curationOverlay.reviews).forEach((k) => keys.add(k));
        Object.keys(this.curationOverlay.verifications).forEach((k) => keys.add(k));
        Object.keys(this.curationOverlay.edits).forEach((k) => keys.add(k));
        Object.keys(this.curationOverlay.creations || {}).forEach((k) => keys.add(k));
        Object.keys(this.curationOverlay.deletions || {}).forEach((k) => keys.add(k));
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
        const created = Object.keys(this.curationOverlay.creations || {}).length;
        const deleted = Object.keys(this.curationOverlay.deletions || {}).length;
        return {
          reviewsTotal: Object.keys(reviews).length,
          approved: approved, unsure: unsure, rejected: rejected, noted: noted,
          verificationsTotal: Object.keys(verifications).length,
          verified: verified, unverified: unverified,
          editedRecords: editedRecords, editedFields: editedFields,
          created: created, deleted: deleted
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
              verified: 0, edited: 0, created: 0, deleted: 0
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
        Object.keys(this.curationOverlay.creations || {}).forEach((key) => {
          const sp = splitKey(key); if (!sp.dataset) return;
          ensure(sp.dataset).created += 1;
        });
        Object.keys(this.curationOverlay.deletions || {}).forEach((key) => {
          const sp = splitKey(key); if (!sp.dataset) return;
          ensure(sp.dataset).deleted += 1;
        });
        const order = ['literature', 'taxonomy', 'sample', 'taxonomist', 'institution', 'molecular', 'ortholog', 'zjxc'];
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
          '- 字段修改：' + counts.editedRecords + ' 条记录，共 ' + counts.editedFields + ' 个字段',
          '- 本机新建：' + counts.created + ' 条',
          '- 删除记录：' + counts.deleted + ' 条'
        ];
        this.curationDatasetStats.forEach((row) => {
          lines.push('- ' + this.datasetLabel(row.dataset) + '：审核 ' + row.reviews + ' / 核验 ' + row.verified + ' / 修改 ' + row.edited + ' / 新建 ' + row.created + ' / 删除 ' + row.deleted + '（共 ' + row.total + '）');
        });
        lines.push('- 贡献者：' + name + (contact ? '（' + contact + '）' : ''));
        lines.push('');
        lines.push('请查收随邮件发送的 overlay JSON 附件（由页面“分享 / 导出 overlay JSON”生成）。');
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
      if (OverlayStore && OverlayStore.onExternalChange) {
        this._curationOverlayExternalUnsub = OverlayStore.onExternalChange(() => {
          this.reloadCurationOverlayFromStore();
        });
      }
      if (window.DctmProfile && typeof window.DctmProfile.onChange === 'function') {
        this._curationProfileUnsub = window.DctmProfile.onChange((profile) => {
          if (!profile) return;
          const next = {
            name: typeof profile.name === 'string' ? profile.name : '',
            contact: typeof profile.contact === 'string' ? profile.contact : '',
            orcid: typeof profile.orcid === 'string' ? profile.orcid : ''
          };
          if (next.name !== this.curationReviewer.name || next.contact !== this.curationReviewer.contact || next.orcid !== this.curationReviewer.orcid) {
            this.curationReviewer = Object.assign({}, this.curationReviewer, next);
          }
        });
      }
    },
    beforeUnmount() {
      if (this._curationOverlayExternalUnsub) {
        this._curationOverlayExternalUnsub();
        this._curationOverlayExternalUnsub = null;
      }
      if (this._curationProfileUnsub) {
        this._curationProfileUnsub();
        this._curationProfileUnsub = null;
      }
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
      curationFieldVisible(field, record) {
        if (!field) return true;
        const rec = record || {};
        const recType = String(rec.type || '');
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
          if (field.key === 'type_species_mode') return false;
          if (field.key === 'valid_tax_id' || field.key === 'verbatim_old_name') return false;
        }
        if (field.key === 'type_species_mode') {
          return recType === 'new taxon' && isGenusLevel(rec.level);
        }
        if (field.key === 'type_species_id') {
          return (recType === 'new taxon' && isGenusLevel(rec.level)) || recType === 'type species designation';
        }
        if (!field.showIf) return true;
        return String(rec[field.showIf.key] === null || rec[field.showIf.key] === undefined ? '' : rec[field.showIf.key]) === String(field.showIf.value);
      },
      isTaxonomyFieldDisabledForType(recType, fieldKey) {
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
      curationFieldDisabled(dataset, field, record) {
        if (!field || dataset !== 'taxonomy' || !record) return false;
        return this.isTaxonomyFieldDisabledForType(record.type, field.key);
      },
      curationFieldRequired(dataset, field, record) {
        if (!field) return false;
        const recType = String((record && record.type) || '');
        const recLevel = String((record && record.level) || '');
        if (dataset === 'taxonomy') {
          if (field.key === 'inherited_tax_id') {
            return TAXONOMY_INHERIT_REQUIRED_TYPES.indexOf(recType) !== -1 || recType === 'type species designation';
          }
          if (recType === 'new synonym') {
            if (field.key === 'valid_tax_id' || field.key === 'lit_id') return true;
          }
          if (recType === 'type species designation') {
            if (field.key === 'inherited_tax_id' || field.key === 'type_species_id' || field.key === 'lit_id') return true;
          }
          if (recType === 're-description') {
            if (field.key === 'lit_id') return true;
          }
          if (recType === 'new taxon' && isGenusLevel(recLevel)) {
            if (field.key === 'type_species_mode' || field.key === 'type_species_id') return true;
          }
        }
        return false;
      },
      isInheritableTaxon(taxon) {
        return !!(taxon && TAXONOMY_INHERITABLE_TYPES.indexOf(String(taxon.type || '')) !== -1);
      },
      isNameBearingTaxon(taxon) {
        return !!(taxon && taxon.id && TAXONOMY_NAME_FORBIDDEN_TYPES.indexOf(String(taxon.type || '')) === -1);
      },
      taxonomyEffectiveValidId(id) {
        let current = String(id === null || id === undefined ? '' : id).trim();
        if (!current) return '';
        const visited = {};
        for (let i = 0; i < 64; i++) {
          if (!current || visited[current]) break;
          visited[current] = true;
          const taxon = this.curationTaxonById(current);
          if (!taxon) break;
          if (String(taxon.type || '') === 'new synonym') {
            const target = String(taxon.valid_tax_id || '').trim();
            if (!target || target === current) break;
            current = target;
            continue;
          }
          const next = String(taxon.valid_tax_id || '').trim();
          if (!next || next === current) break;
          current = next;
        }
        return current;
      },
      taxonomyInheritedChainContains(startId, needleId) {
        let current = String(startId === null || startId === undefined ? '' : startId).trim();
        const needle = String(needleId === null || needleId === undefined ? '' : needleId).trim();
        if (!current || !needle) return false;
        const visited = {};
        for (let i = 0; i < 64; i++) {
          if (!current || visited[current]) break;
          if (current === needle) return true;
          visited[current] = true;
          const taxon = this.curationTaxonById(current);
          if (!taxon) break;
          current = String(taxon.inherited_tax_id || '').trim();
        }
        return false;
      },
      isTypeSpeciesHostTaxon(taxon) {
        return !!(taxon && taxon.id && TAXONOMY_TYPE_SPECIES_HOST_TYPES.indexOf(String(taxon.type || '')) !== -1 && isGenusLevel(taxon.level));
      },
      isTypeSpeciesTargetTaxon(taxon) {
        return !!(taxon && taxon.id && this.isNameBearingTaxon(taxon) && isTypeSpeciesLevel(taxon.level));
      },
      taxonomyTypeSpeciesIdError(value, selfId) {
        const val = String(value === null || value === undefined ? '' : value).trim();
        if (!val) return this.L('请选择模式种 TAXid（type_species_id）', 'Select a type species TAXid (type_species_id)');
        if (String(selfId === null || selfId === undefined ? '' : selfId).trim() === val) return this.L('模式种 TAXid 不能是本条目自身', 'Type species TAXid cannot be the record itself');
        const target = this.curationTaxonById(val);
        if (!target) return this.L('模式种 TAXid 不存在', 'Type species TAXid does not exist');
        if (!this.isTypeSpeciesTargetTaxon(target)) {
          return this.L('模式种必须是 Species 或 Subspecies，且不能是 common record / re-description / new synonym / 行为记录', 'Type species must be a Species or Subspecies and cannot be a common record, re-description, new synonym, or action record');
        }
        return '';
      },
      taxonomyGenusSpeciesError(rec, selfId) {
        const r = rec || {};
        const mode = String(r.type_species_mode || '').trim();
        if (!mode) return this.L('属级 new taxon 必须选择模式种指定方式（单型 / 原始指定 / 属种同名）', 'Genus new taxon requires a type species mode (monotypy / original designation / tautonymy)');
        if (TAXONOMY_TYPE_SPECIES_MODES.indexOf(mode) === -1) return this.L('请选择有效的属模式种指定方式', 'Select a valid type species designation mode');
        const idErr = this.taxonomyTypeSpeciesIdError(r.type_species_id, selfId);
        return idErr;
      },
      taxonomyDesignationError(rec, selfId) {
        const r = rec || {};
        const id = String(selfId === null || selfId === undefined ? (r.id || '') : selfId).trim();
        const inheritedId = String(r.inherited_tax_id || '').trim();
        if (!inheritedId) return this.L('type species designation 必须继承一个属级 TAXid（inherited_tax_id）', 'type species designation requires an inherited genus TAXid (inherited_tax_id)');
        if (inheritedId === id) return this.L('继承属 TAXid 不能是本条目自身', 'Inherited genus TAXid cannot be the record itself');
        const host = this.curationTaxonById(inheritedId);
        if (!host) return this.L('继承属 TAXid 不存在', 'Inherited genus TAXid does not exist');
        if (!isGenusLevel(host.level)) return this.L('被继承的 TAXid 级别必须为 Genus', 'Inherited TAXid level must be Genus');
        if (TAXONOMY_TYPE_SPECIES_HOST_TYPES.indexOf(String(host.type || '')) === -1) {
          return this.L('后续指定只能继承 new taxon（新属）/ new status（n. stat.）/ new nomen（n. nom.）属级 TAXid', 'Subsequent designation can only inherit a genus-level new taxon, new status (n. stat.) or new nomen (n. nom.) TAXid');
        }
        return this.taxonomyTypeSpeciesIdError(r.type_species_id, id);
      },
      taxonomySynonymError(rec, selfId) {
        const r = rec || {};
        const id = String(selfId === null || selfId === undefined ? (r.id || '') : selfId).trim();
        const oldId = String(r.inherited_tax_id || '').trim();
        const newId = String(r.valid_tax_id || '').trim();
        if (!newId) return this.L('new synonym 必须指定原新分类（valid_tax_id）', 'new synonym requires a designated new taxon (valid_tax_id)');
        if (newId === id) return this.L('指定新分类不能是本条目自身', 'Designated new taxon cannot be the record itself');
        const newTaxon = this.curationTaxonById(newId);
        if (!newTaxon) return this.L('指定的新分类 TAXid 不存在', 'Designated new taxon TAXid does not exist');
        if (!this.isNameBearingTaxon(newTaxon)) {
          return this.L('指定的新分类不能是 common record / re-description / new synonym / 行为记录', 'Designated new taxon cannot be a common record, re-description, new synonym, or action record');
        }
        if (oldId) {
          if (oldId === id) return this.L('旧名 TAXid 不能是本条目自身', 'Old-name TAXid cannot be the record itself');
          if (oldId === newId) return this.L('旧名与新名不能是同一 TAXid', 'Old name and new name cannot be the same TAXid');
          const oldTaxon = this.curationTaxonById(oldId);
          if (!oldTaxon) return this.L('旧名 TAXid 不存在', 'Old-name TAXid does not exist');
          if (!this.isNameBearingTaxon(oldTaxon)) {
            return this.L('旧名不能是 common record / re-description / new synonym / 行为记录', 'Old name cannot be a common record, re-description, new synonym, or action record');
          }
          if (!synonymLevelsCompatible(oldTaxon.level, newTaxon.level)) {
            return this.L('旧名与新名的级别必须相同（Species 与 Subspecies 可互相异名）', 'Old and new names must have the same level (Species and Subspecies may synonymize each other)');
          }
          const oldValid = String(oldTaxon.valid_tax_id || '').trim();
          if (oldValid && oldValid !== oldId && oldValid !== newId) {
            return this.L('旧名 TAXid 的 valid_tax_id 与指定新分类不一致', 'Old-name TAXid valid_tax_id conflicts with the designated new taxon');
          }
          if (this.taxonomyInheritedChainContains(newId, oldId) || this.taxonomyInheritedChainContains(oldId, newId)) {
            return this.L('旧名与新名之间存在继承环或属于同一处理链', 'Old and new names form an inheritance cycle or belong to the same treatment chain');
          }
        }
        if (this.taxonomyInheritedChainContains(newId, id)) {
          return this.L('指定新分类的继承链不能回到本条目', 'Designated new taxon inheritance chain cannot lead back to this record');
        }
        return '';
      },
      curationTaxonList() {
        const map = this._curationEntries && this._curationEntries.taxonomy;
        if (map && typeof map.forEach === 'function') {
          const list = [];
          map.forEach((value) => list.push(value));
          return list;
        }
        return Array.isArray(this.taxonomy) ? this.taxonomy : [];
      },
      curationTaxonById(id) {
        const key = String(id === null || id === undefined ? '' : id).trim();
        if (!key) return null;
        const map = this._curationEntries && this._curationEntries.taxonomy;
        if (map && map.has(key)) return map.get(key);
        if (this.taxaById && this.taxaById[key]) return this.taxaById[key];
        if (Array.isArray(this.taxonomy)) return this.taxonomy.find((t) => t && String(t.id) === key) || null;
        return null;
      },
      curationLiteratureById(id) {
        const key = String(id === null || id === undefined ? '' : id).trim();
        if (!key) return null;
        const map = this._curationEntries && this._curationEntries.literature;
        if (map && map.has(key)) return map.get(key);
        if (this.litById && this.litById[key]) return this.litById[key];
        if (Array.isArray(this.literature)) return this.literature.find((l) => l && String(l.id) === key) || null;
        return null;
      },
      citationAuthorTokens(authors) {
        const rawOriginal = String(authors === null || authors === undefined ? '' : authors).trim();
        if (!rawOriginal) return [];
        const taxMap = (this.taxonomistById && typeof this.taxonomistById === 'object') ? this.taxonomistById : {};
        const authSurname = (token) => {
          const norm = this.normalizeAuthorToken(token);
          const who = taxMap[norm] || null;
          const name = who && who.name ? String(who.name) : norm;
          if (name.indexOf(',') !== -1) return name.split(',')[0].trim();
          const parts = name.split(/\s+/).filter(Boolean);
          return parts.length > 1 ? parts[parts.length - 1] : name;
        };
        const raw = rawOriginal.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!raw) return [];
        const authorRe = /([A-ZÀ-ÖØ-Þ][\p{L}'’.-]+(?:\s+(?:[A-ZÀ-ÖØ-Þ][\p{L}'’.-]+|de|van|von|der|den|la|le|da|do)){0,2})\s*,\s*((?:[A-Z][a-z]?\.(?:\s*-\s*[A-Z][a-z]?\.?)?\s*)+|[A-Z][a-z]+(?:[-\s][A-Z][a-z]+)*)/gu;
        const names = [];
        for (const m of raw.matchAll(authorRe)) {
          const surname = String(m[1] || '').trim();
          if (surname) names.push(surname);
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
        const lit = taxon.lit_id ? this.curationLiteratureById(taxon.lit_id) : null;
        const cite = lit ? this.literatureShortCitation(lit) : '';
        const fallback = String(taxon.lit_id || taxon.id || '?');
        return tag + ': ' + (cite || fallback);
      },
      commonRecordCitation(taxon) {
        return this.extensionRecordCitation(taxon);
      },
      taxonomyDisplayName(taxon) {
        return this._taxonomyDisplayNameInternal(taxon, {});
      },
      _taxonomyDisplayNameInternal(taxon, seen) {
        if (!taxon) return '';
        const tid = String(taxon.id === null || taxon.id === undefined ? '' : taxon.id).trim();
        if (tid && seen[tid]) {
          return String(taxon.name || taxon.verbatim_old_name || tid).trim();
        }
        const nextSeen = Object.assign({}, seen);
        if (tid) nextSeen[tid] = true;
        const own = String(taxon.name === null || taxon.name === undefined ? '' : taxon.name).trim();
        if (taxon.type === 'type species designation') {
          const hostId = String(taxon.inherited_tax_id || '').trim();
          const host = hostId ? this.curationTaxonById(hostId) : null;
          let hostName = host && host.id !== taxon.id ? this._taxonomyDisplayNameInternal(host, nextSeen) : '';
          if (!hostName) hostName = hostId || this.L('[属 TAXid 待关联]', '[genus TAXid pending]');
          const spId = String(taxon.type_species_id || '').trim();
          const sp = spId ? this.curationTaxonById(spId) : null;
          let spName = sp && sp.id !== taxon.id ? this._taxonomyDisplayNameInternal(sp, nextSeen) : '';
          if (!spName) spName = spId || this.L('[模式种 TAXid 待关联]', '[type species TAXid pending]');
          return hostName + this.L(' — 模式种：', ' — type species: ') + spName + this.L('（后续指定）', ' (subsequent designation)');
        }
        if (taxon.type === 'new synonym') {
          const oldId = String(taxon.inherited_tax_id || '').trim();
          const oldTaxon = oldId ? this.curationTaxonById(oldId) : null;
          let oldName = '';
          if (oldTaxon && oldTaxon.id !== taxon.id) oldName = this._taxonomyDisplayNameInternal(oldTaxon, nextSeen);
          if (!oldName) oldName = String(taxon.verbatim_old_name || '').trim();
          if (!oldName && oldId) oldName = oldId;
          if (!oldName) oldName = this.L('[旧名 TAXid 待关联]', '[old TAXid pending]');
          const newId = String(taxon.valid_tax_id || '').trim();
          const newTaxon = newId ? this.curationTaxonById(newId) : null;
          let newName = '';
          if (newTaxon && newTaxon.id !== taxon.id) newName = this._taxonomyDisplayNameInternal(newTaxon, nextSeen);
          if (!newName) newName = newId || this.L('[有效名待关联]', '[valid name pending]');
          return oldName + ' = ' + newName + ' (syn)';
        }
        if (taxon.type === 'common record' || taxon.type === 're-description') {
          const target = taxon.inherited_tax_id ? this.curationTaxonById(taxon.inherited_tax_id) : null;
          let base = own;
          if (target && target.id !== taxon.id) {
            const targetName = this._taxonomyDisplayNameInternal(target, nextSeen);
            if (targetName) base = targetName;
          }
          const cite = this.extensionRecordCitation(taxon);
          return [base, cite ? '[' + cite + ']' : ''].filter(Boolean).join(' ').trim();
        }
        if (own) return own;
        const target = taxon.inherited_tax_id ? this.curationTaxonById(taxon.inherited_tax_id) : null;
        if (target && target.id !== taxon.id) {
          const targetName = this._taxonomyDisplayNameInternal(target, nextSeen);
          if (targetName) return targetName;
        }
        return own;
      },
      taxonomyTypeSpeciesModeLabel(mode) {
        const m = String(mode === null || mode === undefined ? '' : mode).trim();
        if (m === 'monotypy') return this.L('单型', 'Monotypy');
        if (m === 'original_designation') return this.L('原始指定（人工指定）', 'Original designation');
        if (m === 'tautonymy') return this.L('属种同名', 'Absolute tautonymy');
        return m;
      },
      taxonomyDisplayLevel(taxon) {
        if (!taxon) return '';
        if (String(taxon.type || '') === 'type species designation') {
          const host = taxon.inherited_tax_id ? this.curationTaxonById(taxon.inherited_tax_id) : null;
          return (host && host.level) || 'Genus';
        }
        if (String(taxon.type || '') === 'new synonym') {
          const oldTaxon = taxon.inherited_tax_id ? this.curationTaxonById(taxon.inherited_tax_id) : null;
          if (oldTaxon && oldTaxon.level) return oldTaxon.level;
          const newTaxon = taxon.valid_tax_id ? this.curationTaxonById(taxon.valid_tax_id) : null;
          if (newTaxon && newTaxon.level) return newTaxon.level;
          return '';
        }
        if (String(taxon.type || '') === 're-description') {
          const target = taxon.inherited_tax_id ? this.curationTaxonById(taxon.inherited_tax_id) : null;
          return target ? this.taxonomyDisplayLevel(target) : String(taxon.level || '');
        }
        return String(taxon.level || '');
      },
      taxonomySearchText(taxon) {
        if (!taxon) return '';
        const parts = [
          this.taxonomyDisplayName(taxon), taxon.name, taxon.chinese_name, taxon.family, taxon.genus,
          taxon.authority, taxon.level, this.taxonomyDisplayLevel(taxon), taxon.type, taxon.id, taxon.inherited_tax_id, taxon.valid_tax_id,
          taxon.verbatim_old_name, taxon.type_species_id, taxon.type_species_mode, taxon.lit_id, taxon.description, taxon.distribution, taxon.zoobank
        ];
        if (String(taxon.type || '') === 're-description') parts.push('RD', '重新描述');
        if (taxon.images) {
          const imageList = (window.DctmPhotoTools && window.DctmPhotoTools.normalizeImageUrls)
            ? window.DctmPhotoTools.normalizeImageUrls(taxon.images)
            : (Array.isArray(taxon.images) ? taxon.images.map((x) => (x && typeof x === 'object' ? x.url : x)).filter(Boolean) : []);
          imageList.forEach((url) => parts.push(url));
        }
        if (isTaxonomyExtensionType(taxon.type)) {
          const lit = taxon.lit_id ? this.curationLiteratureById(taxon.lit_id) : null;
          const cite = lit ? this.literatureShortCitation(lit) : '';
          const tag = String(taxon.type || '') === 're-description' ? 'RD' : 'CR';
          if (cite) parts.push(cite, cite.replace(/,/g, ' '), tag + ' ' + cite);
          if (lit) {
            const taxMap = (this.taxonomistById && typeof this.taxonomistById === 'object') ? this.taxonomistById : {};
            const tokens = this.citationAuthorTokens(lit.authors);
            const ym = String(lit.year || lit.year_int || '').match(/\b(1[5-9]\d{2}|20[0-2]\d)\b/);
            const year = ym ? ym[1] : '';
            parts.push(lit.id, lit.title, lit.journal, this.authorDisplayText(lit.authors, taxMap), this.authorSearchText(lit.authors, taxMap), lit.authors, lit.year, lit.year_int);
            if (tokens.length) {
              parts.push(tokens.join(' '), tokens.join(' & '));
              if (year) parts.push(tokens[0] + ' ' + year, tokens[0] + ' et al ' + year, tokens.join(' & ') + ' ' + year);
            }
          } else if (taxon.lit_id) {
            parts.push(taxon.lit_id);
          }
        }
        return parts.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ').toLowerCase();
      },
      taxonomyPickerText(taxon) {
        if (!taxon) return '';
        const parts = [
          this.taxonomyDisplayName(taxon), taxon.name, taxon.chinese_name, taxon.family, taxon.genus,
          taxon.authority, taxon.level, this.taxonomyDisplayLevel(taxon), taxon.type, taxon.id, taxon.inherited_tax_id, taxon.valid_tax_id,
          taxon.verbatim_old_name, taxon.type_species_id, taxon.type_species_mode, taxon.lit_id
        ];
        if (String(taxon.type || '') === 're-description') parts.push('RD', '重新描述');
        if (taxon.images) {
          const imageList = (window.DctmPhotoTools && window.DctmPhotoTools.normalizeImageUrls)
            ? window.DctmPhotoTools.normalizeImageUrls(taxon.images)
            : (Array.isArray(taxon.images) ? taxon.images.map((x) => (x && typeof x === 'object' ? x.url : x)).filter(Boolean) : []);
          imageList.forEach((url) => parts.push(url));
        }
        if (isTaxonomyExtensionType(taxon.type)) {
          const lit = taxon.lit_id ? this.curationLiteratureById(taxon.lit_id) : null;
          const cite = lit ? this.literatureShortCitation(lit) : '';
          const tag = String(taxon.type || '') === 're-description' ? 'RD' : 'CR';
          if (cite) parts.push(cite, cite.replace(/,/g, ' '), tag + ' ' + cite);
          if (lit) {
            const taxMap = (this.taxonomistById && typeof this.taxonomistById === 'object') ? this.taxonomistById : {};
            const tokens = this.citationAuthorTokens(lit.authors);
            const ym = String(lit.year || lit.year_int || '').match(/\b(1[5-9]\d{2}|20[0-2]\d)\b/);
            const year = ym ? ym[1] : '';
            parts.push(lit.id, lit.title, lit.journal, lit.authors, this.authorDisplayText(lit.authors, taxMap), this.authorSearchText(lit.authors, taxMap), lit.year, lit.year_int);
            if (tokens.length) {
              parts.push(tokens.join(' '), tokens.join(' & '));
              if (year) parts.push(tokens[0] + ' ' + year, tokens[0] + ' et al ' + year, tokens.join(' & ') + ' ' + year);
            }
          } else if (taxon.lit_id) {
            parts.push(taxon.lit_id);
          }
        }
        return parts.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ').toLowerCase();
      },
      normalizeCurationSearch(value) {
        let text = String(value === null || value === undefined ? '' : value);
        try { text = text.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* ignore */ }
        return text.toLowerCase();
      },
      taxonomyPickerMatchesQuery(taxon, query) {
        const q = this.normalizeCurationSearch(query).trim();
        if (!q) return true;
        const hay = this.normalizeCurationSearch(this.taxonomyPickerText(taxon));
        return q.split(/\s+/).filter(Boolean).every((term) => hay.includes(term));
      },
      taxonomyMatchesQuery(taxon, query) {
        const q = this.normalizeCurationSearch(query).trim();
        if (!q) return true;
        const hay = this.normalizeCurationSearch(this.taxonomySearchText(taxon));
        return q.split(/\s+/).filter(Boolean).every((term) => hay.includes(term));
      },
      fieldOptionLabel(field, opt) {
        const labels = field && field.optionLabels;
        if (labels && labels[opt]) {
          const pair = labels[opt];
          return Array.isArray(pair) ? this.L(pair[0], pair[1]) : String(pair);
        }
        return opt;
      },
      splitListFieldValue(field, raw) {
        const val = String(raw === null || raw === undefined ? '' : raw).trim();
        if (!val) return [];
        if (field && field.listSeparator === '\n') return val.split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
        if (field && field.listSeparator === ';') return val.split(/;\s*|\n+/).map((x) => x.trim()).filter(Boolean);
        return val.split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
      },
      joinListFieldValue(field, value) {
        const arr = Array.isArray(value) ? value : (value ? [value] : []);
        if (field && field.listSeparator === '\n') return arr.join('\n');
        return arr.join(field && field.listSeparator === ';' ? '; ' : ', ');
      },
      normalizeLiteratureDash(value) {
        return String(value === null || value === undefined ? '' : value)
          .replace(/[‐-―−]/g, '-')
          .replace(/\s*-\s*/g, '-')
          .replace(/\s+/g, ' ')
          .trim();
      },
      literaturePageInfo(pages, articleNumber) {
        const rawPages = String(pages === null || pages === undefined ? '' : pages).trim();
        const article = String(articleNumber === null || articleNumber === undefined ? '' : articleNumber).trim();
        if (article) {
          return { sp: article, ep: '', kind: 'article', valid: true, raw: rawPages };
        }
        const norm = this.normalizeLiteratureDash(rawPages);
        if (!norm) return { sp: '', ep: '', kind: '', valid: true, raw: '' };
        // Hyphenated e-locators (e.g. e2024-123) are article numbers, not page ranges.
        const eloc = /^e\d+-\d+$/i.test(norm);
        const range = eloc
          ? null
          : (norm.match(/^([A-Za-z]{0,3}\d+[A-Za-z]?)-([A-Za-z]{0,3}\d+[A-Za-z]?)$/)
            || norm.match(/^([ivxlcdm]+)-([ivxlcdm]+)$/i));
        if (range) {
          return { sp: range[1], ep: range[2], kind: 'range', valid: true, raw: rawPages };
        }
        const single = eloc || /^[A-Za-z]{0,4}\d+[A-Za-z0-9.]*$/.test(norm) || /^[ivxlcdm]+$/i.test(norm);
        if (single) {
          return { sp: norm, ep: '', kind: 'single', valid: true, raw: rawPages };
        }
        return { sp: norm, ep: '', kind: 'raw', valid: false, raw: rawPages };
      },
      literatureCitation(lit) {
        const rec = lit || {};
        const volume = String(rec.volume === null || rec.volume === undefined ? '' : rec.volume).trim();
        const issue = String(rec.issue === null || rec.issue === undefined ? '' : rec.issue).trim();
        const info = this.literaturePageInfo(rec.pages, rec.article_number);
        const pageText = info.sp ? (info.ep ? (info.sp + '–' + info.ep) : info.sp) : '';
        let head = volume;
        if (issue) head += (head ? '(' + issue + ')' : '(' + issue + ')');
        if (head && pageText) return head + ': ' + pageText;
        return head || pageText;
      },
      normalizeAuthorToken(token) {
        const s = String(token === null || token === undefined ? '' : token).trim();
        if (/^auth-/i.test(s)) return 'AUTH-' + s.slice(5).trim();
        return s;
      },
      parseAuthorsField(value) {
        const raw = String(value === null || value === undefined ? '' : value);
        return raw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((token) => {
          const norm = this.normalizeAuthorToken(token);
          const isAuth = /^AUTH-/i.test(norm);
          return { raw: norm, kind: isAuth ? 'auth' : 'text', id: isAuth ? norm : '', value: norm };
        });
      },
      joinAuthorsField(tokens) {
        if (!Array.isArray(tokens)) return '';
        return tokens.map((t) => {
          if (typeof t === 'string') return t;
          return (t && (t.raw || t.value || t.id)) || '';
        }).map((s) => this.normalizeAuthorToken(s)).filter(Boolean).join('; ');
      },
      resolveAuthorName(token, taxMap) {
        const norm = this.normalizeAuthorToken(token);
        if (!/^AUTH-/i.test(norm)) return norm;
        const map = taxMap || {};
        const who = map[norm] || map[String(token || '').trim()] || null;
        return who ? String(who.name || norm) : norm;
      },
      authorDisplayText(value, taxMap) {
        return this.parseAuthorsField(value).map((t) => this.resolveAuthorName(t.raw, taxMap)).join('; ');
      },
      authorSearchText(value, taxMap) {
        const map = taxMap || this.taxonomistById || {};
        const parts = [];
        this.parseAuthorsField(value).forEach((tok) => {
          parts.push(tok.raw);
          const norm = this.normalizeAuthorToken(tok.raw);
          if (!/^AUTH-/i.test(norm)) return;
          const who = map[norm] || map[norm.toUpperCase()] || null;
          if (!who) return;
          parts.push(who.id, who.name, who.full_name, who.orcid, who.zoobank, who.notes);
          if (Array.isArray(who.aliases)) who.aliases.forEach((alias) => parts.push(alias));
        });
        return parts.filter(Boolean).join(' ');
      },
      zoobankHref(value) {
        const s = String(value === null || value === undefined ? '' : value).trim();
        if (!s) return '';
        const bare = s.match(/(?:zoobank\.org\/(?:urn:lsid:zoobank\.org:(?:pub|act|author):)?|urn:lsid:zoobank\.org:(?:pub|act|author):)?([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})/i);
        if (bare) return 'https://zoobank.org/' + bare[1];
        return '';
      },
      normalizeInstitutionKey(value) {
        return String(value === null || value === undefined ? '' : value)
          .normalize('NFD').replace(/[̀-ͯ]/g, '')
          .toLowerCase().replace(/\s+/g, ' ').trim();
      },
      curationInstitutionList() {
        if (Array.isArray(this.institutions)) return this.institutions;
        const entryMap = this._curationEntries && this._curationEntries.institution;
        if (entryMap && typeof entryMap.forEach === 'function') {
          const list = [];
          entryMap.forEach((value) => list.push(value));
          return list;
        }
        return [];
      },
      curationSampleList() {
        if (Array.isArray(this.samples)) return this.samples;
        const entryMap = this._curationEntries && this._curationEntries.sample;
        if (entryMap && typeof entryMap.forEach === 'function') {
          const list = [];
          entryMap.forEach((value) => list.push(value));
          return list;
        }
        return [];
      },
      buildInstitutionLookup(institutions) {
        const list = Array.isArray(institutions) ? institutions : this.curationInstitutionList();
        const map = {};
        (list || []).forEach((inst) => {
          if (!inst) return;
          const aliases = Array.isArray(inst.aliases) ? inst.aliases : (inst.aliases ? String(inst.aliases).split(/[;\n]+/) : []);
          [inst.id, inst.abbreviation, inst.name, inst.name_en].concat(aliases).forEach((key) => {
            const n = this.normalizeInstitutionKey(key);
            if (n && !map[n]) map[n] = inst;
          });
        });
        return map;
      },
      resolveInstitution(value, institutions) {
        const raw = String(value === null || value === undefined ? '' : value).trim();
        if (!raw) return null;
        const lookup = this.buildInstitutionLookup(institutions);
        const n = this.normalizeInstitutionKey(raw);
        return lookup[n] || lookup[n.replace(/\s+/g, '')] || null;
      },
      normalizeVoucherEntry(entry, institutions) {
        const obj = entry && typeof entry === 'object' ? entry : {};
        let institution = obj.institution !== undefined ? obj.institution
          : (obj.institution_id !== undefined ? obj.institution_id : (obj.repository !== undefined ? obj.repository : ''));
        let number = obj.number !== undefined ? obj.number
          : (obj.voucher_number !== undefined ? obj.voucher_number : (obj.code !== undefined ? obj.code : ''));
        institution = String(institution === null || institution === undefined ? '' : institution).trim();
        number = String(number === null || number === undefined ? '' : number).trim();
        const inst = this.resolveInstitution(institution, institutions);
        if (inst && inst.id !== undefined && inst.id !== null && String(inst.id).trim()) institution = String(inst.id).trim();
        return { institution: institution, number: number };
      },
      parseVoucherString(text, institutions) {
        const raw = String(text === null || text === undefined ? '' : text).trim();
        if (!raw) return [];
        const list = Array.isArray(institutions) ? institutions : this.curationInstitutionList();
        const candidates = [];
        (list || []).forEach((inst) => {
          if (!inst) return;
          const aliases = Array.isArray(inst.aliases) ? inst.aliases : (inst.aliases ? String(inst.aliases).split(/[;\n]+/) : []);
          [inst.id, inst.abbreviation, inst.name, inst.name_en].concat(aliases).forEach((code) => {
            const c = String(code === null || code === undefined ? '' : code).trim();
            if (c) candidates.push({ code: c, inst: inst });
          });
        });
        candidates.sort((a, b) => b.code.length - a.code.length);
        const pieces = raw.split(/;\s*|\n+/).map((s) => s.trim()).filter(Boolean);
        const out = [];
        pieces.forEach((piece) => {
          const lower = piece.toLowerCase();
          let matched = null;
          for (const cand of candidates) {
            const code = cand.code;
            const cl = code.toLowerCase();
            if (lower === cl) {
              matched = { inst: cand.inst, number: '' };
              break;
            }
            if (lower.indexOf(cl) === 0) {
              const nextChar = piece.charAt(code.length);
              if (/\s/.test(nextChar)) {
                matched = { inst: cand.inst, number: piece.slice(code.length).trim() };
                break;
              }
            }
          }
          if (matched) {
            const id = matched.inst && matched.inst.id !== undefined && matched.inst.id !== null ? String(matched.inst.id).trim() : '';
            out.push(this.normalizeVoucherEntry({ institution: id, number: matched.number }, list));
            return;
          }
          const colonIdx = piece.indexOf(':');
          if (colonIdx > 0) {
            const label = piece.slice(0, colonIdx).trim();
            const number = piece.slice(colonIdx + 1).trim();
            out.push(this.normalizeVoucherEntry({ institution: label, number: number }, list));
            return;
          }
          out.push({ institution: '', number: piece });
        });
        return out;
      },
      parseVoucherEntries(value, institutions) {
        const list = Array.isArray(institutions) ? institutions : null;
        if (value === null || value === undefined) return [];
        if (typeof value === 'string') {
          const text = value.trim();
          if (!text) return [];
          if (text.startsWith('[')) {
            try {
              const parsed = JSON.parse(text);
              if (Array.isArray(parsed)) return this.parseVoucherEntries(parsed, list);
            } catch (e) { /* treat as raw string */ }
          }
          return this.parseVoucherString(text, list);
        }
        if (Array.isArray(value)) {
          const out = [];
          value.forEach((item) => {
            if (item === null || item === undefined) return;
            if (typeof item === 'string') {
              out.push.apply(out, this.parseVoucherString(item, list));
            } else if (typeof item === 'object') {
              const entry = this.normalizeVoucherEntry(item, list);
              if (entry.institution || entry.number) out.push(entry);
            }
          });
          return out;
        }
        if (typeof value === 'object') {
          const entry = this.normalizeVoucherEntry(value, list);
          return entry.institution || entry.number ? [entry] : [];
        }
        return [];
      },
      formatVoucherText(value, institutions) {
        const list = Array.isArray(institutions) ? institutions : null;
        return this.parseVoucherEntries(value, list).map((entry) => {
          if (!entry.institution) return entry.number || '';
          if (entry.institution.indexOf(':') !== -1) {
            return entry.institution + (entry.number ? '; ' + entry.number : '');
          }
          const inst = this.resolveInstitution(entry.institution, list);
          if (inst) {
            const label = String(inst.abbreviation || inst.name || entry.institution).trim();
            return [label, entry.number].filter(Boolean).join(' ');
          }
          return entry.institution + (entry.number ? ': ' + entry.number : '');
        }).filter(Boolean).join('; ');
      },
      voucherInstitutionInfo(entryOrInstitution, institutions) {
        const value = entryOrInstitution && typeof entryOrInstitution === 'object'
          ? (entryOrInstitution.institution !== undefined ? entryOrInstitution.institution : entryOrInstitution.institution_id)
          : entryOrInstitution;
        const id = String(value === null || value === undefined ? '' : value).trim();
        const inst = this.resolveInstitution(id, institutions);
        if (inst) {
          return {
            known: true,
            id: String(inst.id !== undefined && inst.id !== null ? inst.id : id),
            abbreviation: String(inst.abbreviation || ''),
            name: String(inst.name || ''),
            name_en: String(inst.name_en || ''),
            kind: String(inst.kind || 'institution'),
            country: String(inst.country || '')
          };
        }
        return { known: false, id: id, abbreviation: '', name: '', name_en: '', kind: 'personal', country: '' };
      },
      curationDisplayValue(entry, field) {
        if (!entry) return '';
        if (String(entry.type || '') === 'type species designation') {
          const key = field && field.key;
          const host = entry.inherited_tax_id ? this.curationTaxonById(entry.inherited_tax_id) : null;
          if (key === 'name') return this.taxonomyDisplayName(entry);
          if (key === 'level') return this.taxonomyDisplayLevel(entry);
          if (key === 'chinese_name') return (host && host.chinese_name) || '';
          if (key === 'authority') return (host && host.authority) || '';
          if (TAXONOMY_TYPE_SPECIES_DISABLED_FIELDS.indexOf(key) !== -1) return '';
        }
        if (String(entry.type || '') === 'new synonym') {
          const key = field && field.key;
          const oldTaxon = entry.inherited_tax_id ? this.curationTaxonById(entry.inherited_tax_id) : null;
          const newTaxon = entry.valid_tax_id ? this.curationTaxonById(entry.valid_tax_id) : null;
          if (key === 'name') return this.taxonomyDisplayName(entry);
          if (key === 'level') return this.taxonomyDisplayLevel(entry);
          if (key === 'chinese_name') return (oldTaxon && oldTaxon.chinese_name) || (newTaxon && newTaxon.chinese_name) || '';
          if (key === 'authority') return (oldTaxon && oldTaxon.authority) || (newTaxon && newTaxon.authority) || '';
          if (TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.indexOf(key) !== -1) return '';
        }
        if (String(entry.type || '') === 're-description') {
          const key = field && field.key;
          if (key === 'name') return this.taxonomyDisplayName(entry);
          if (key === 'level') return this.taxonomyDisplayLevel(entry);
        }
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
        if (info.blocked && info.blockReason) return '☆ ' + info.blockReason;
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
          if (OverlayStore) overlay = await OverlayStore.loadOverlay();
          else overlay = await idbGet('overlay');
          if (window.DctmProfile) profile = await window.DctmProfile.load();
          else profile = await idbGet('profile');
        } catch (e) {
          try {
            const raw = localStorage.getItem(LS_OVERLAY_FALLBACK);
            if (raw) overlay = JSON.parse(raw);
            const rawP = localStorage.getItem(LS_PROFILE_FALLBACK);
            if (rawP) profile = JSON.parse(rawP);
          } catch (err) { /* ignore */ }
        }
        if (overlay && typeof overlay === 'object') {
          this.curationOverlay = OverlayStore ? OverlayStore.normalizeOverlay(overlay) : {
            reviews: overlay.reviews && typeof overlay.reviews === 'object' ? overlay.reviews : {},
            verifications: overlay.verifications && typeof overlay.verifications === 'object' ? overlay.verifications : {},
            edits: overlay.edits && typeof overlay.edits === 'object' ? overlay.edits : {},
            creations: overlay.creations && typeof overlay.creations === 'object' ? overlay.creations : {},
            deletions: overlay.deletions && typeof overlay.deletions === 'object' ? overlay.deletions : {}
          };
        }
        if (profile && typeof profile === 'object') {
          this.curationReviewer = {
            name: typeof profile.name === 'string' ? profile.name : '',
            contact: typeof profile.contact === 'string' ? profile.contact : '',
            orcid: typeof profile.orcid === 'string' ? profile.orcid : ''
          };
        }
        this.curationReady = true;
        this.syncAllRegisteredViews();
        return true;
      },
      persistCurationOverlay() {
        if (this._curationPersistTimer) clearTimeout(this._curationPersistTimer);
        this._curationPersistTimer = setTimeout(() => {
          this._curationPersistTimer = null;
          this.persistCurationOverlayNow();
        }, 120);
      },
      persistCurationOverlayNow() {
        if (this._curationPersistTimer) {
          clearTimeout(this._curationPersistTimer);
          this._curationPersistTimer = null;
        }
        const snapshot = clone(this.curationOverlay);
        if (OverlayStore) {
          return OverlayStore.saveOverlay(snapshot).then(() => true).catch(() => false);
        }
        const empty = !Object.keys(snapshot.reviews || {}).length &&
          !Object.keys(snapshot.verifications || {}).length &&
          !Object.keys(snapshot.edits || {}).length &&
          !Object.keys(snapshot.creations || {}).length &&
          !Object.keys(snapshot.deletions || {}).length;
        return idbSet('overlay', snapshot).then(() => {
          if (empty) {
            try { localStorage.removeItem(LS_OVERLAY_FALLBACK); } catch (e) { /* ignore */ }
          }
          return true;
        }).catch(() => {
          try { localStorage.setItem(LS_OVERLAY_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
        });
      },
      async reloadCurationOverlayFromStore() {
        if (!OverlayStore) return false;
        if (this._curationPersistTimer) return false;
        try {
          const overlay = await OverlayStore.loadOverlay();
          this.curationOverlay = overlay;
          if (typeof this.refreshAllCurationViews === 'function') this.refreshAllCurationViews();
          if (typeof this.syncAllRegisteredViews === 'function') this.syncAllRegisteredViews();
          return true;
        } catch (e) {
          return false;
        }
      },
      persistCurationProfile() {
        if (this._curationProfileTimer) clearTimeout(this._curationProfileTimer);
        this._curationProfileTimer = setTimeout(() => {
          this._curationProfileTimer = null;
          const snapshot = {
            name: String((this.curationReviewer && this.curationReviewer.name) || ''),
            contact: String((this.curationReviewer && this.curationReviewer.contact) || ''),
            orcid: String((this.curationReviewer && this.curationReviewer.orcid) || '')
          };
          if (window.DctmProfile) {
            window.DctmProfile.save(snapshot).catch(() => {
              try { localStorage.setItem(LS_PROFILE_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
            });
            return;
          }
          idbSet('profile', snapshot).catch(() => {
            try { localStorage.setItem(LS_PROFILE_FALLBACK, JSON.stringify(snapshot)); } catch (e) { /* ignore */ }
          });
        }, 120);
      },
      normalizeCurationOrcid() {
        if (!this.curationReviewer) return;
        if (window.DctmProfile) {
          this.curationReviewer.orcid = window.DctmProfile.normalizeOrcid(this.curationReviewer.orcid);
        } else {
          this.curationReviewer.orcid = String(this.curationReviewer.orcid || '').trim();
        }
        this.persistCurationProfile();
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
      openCurationCreate(dataset) {
        if (CREATE_DATASETS.indexOf(dataset) !== -1) this.curationCreateDataset = dataset;
        this.curationCreateOpen = true;
      },
      closeCurationCreate() { this.curationCreateOpen = false; },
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
      curationHostArrayProp(dataset) {
        if (typeof this.curationHostArrayPropOverride === 'function') {
          const prop = this.curationHostArrayPropOverride(dataset);
          if (prop) return prop;
        }
        return { literature: 'literature', taxonomy: 'taxonomy', sample: 'samples', molecular: 'molecularResources', taxonomist: 'taxonomists', institution: 'institutions' }[dataset] || '';
      },
      buildCurationDatasetItems(dataset, canonicalItems) {
        // Clone items so local overlay edits applied to view entries never mutate
        // the canonical snapshot used for merge reconciliation.
        const items = Array.isArray(canonicalItems) ? canonicalItems.map(clone) : [];
        const seen = new Set(items.map((item) => String(item && item.id)));
        const creations = (this.curationOverlay && this.curationOverlay.creations) || {};
        const deletions = (this.curationOverlay && this.curationOverlay.deletions) || {};
        Object.keys(creations).forEach((key) => {
          const c = creations[key];
          if (!c || c.dataset !== dataset || !c.id || !c.record) return;
          const id = String(c.id);
          if (seen.has(id) || deletions[this.curationKey(dataset, id)]) return;
          seen.add(id);
          items.push(clone(c.record));
        });
        return items.filter((item) => {
          if (!item || item.id === undefined || item.id === null) return true;
          return !deletions[this.curationKey(dataset, item.id)];
        });
      },
      applyCurationCreations(dataset, canonicalItems) {
        if (!this._curationCanonicalItems) this._curationCanonicalItems = {};
        this._curationCanonicalItems[dataset] = Array.isArray(canonicalItems) ? canonicalItems.map(clone) : [];
        return this.buildCurationDatasetItems(dataset, this._curationCanonicalItems[dataset]);
      },
      refreshCurationDatasetView(dataset) {
        if (!this._curationCanonicalItems || !Object.prototype.hasOwnProperty.call(this._curationCanonicalItems, dataset)) return;
        const items = this.buildCurationDatasetItems(dataset, this._curationCanonicalItems[dataset]);
        const prop = this.curationHostArrayProp(dataset);
        if (prop && Array.isArray(this[prop])) this[prop] = items;
        this.registerCurationDataset(dataset, items);
      },
      refreshAllCurationViews() {
        if (!this._curationCanonicalItems) {
          this.syncAllRegisteredViews();
          return;
        }
        Object.keys(this._curationCanonicalItems).forEach((dataset) => this.refreshCurationDatasetView(dataset));
        if (typeof this.onCurationViewsRefreshed === 'function') this.onCurationViewsRefreshed();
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

      verificationBlockReason(dataset, id, entry) {
        if (dataset === 'taxonomy' && entry && String(entry.type || '') === 'new synonym') {
          if (!String(entry.inherited_tax_id || '').trim()) {
            return this.L('new synonym 尚未关联旧名 TAXid（inherited_tax_id），在补齐前禁止星标为 validated', 'new synonym has no old-name TAXid (inherited_tax_id) linked yet; verification is blocked until linked');
          }
        }
        if (dataset === 'taxonomy' && entry && String(entry.type || '') === 're-description') {
          if (!String(entry.inherited_tax_id || '').trim()) {
            return this.L('re-description 尚未关联继承 TAXid（inherited_tax_id），在补齐前禁止星标为 validated', 're-description has no inherited TAXid (inherited_tax_id) linked yet; verification is blocked until linked');
          }
          if (!String(entry.lit_id || '').trim()) {
            return this.L('re-description 尚未关联文献 LITid，在补齐前禁止星标为 validated', 're-description has no literature LITid linked yet; verification is blocked until linked');
          }
        }
        return '';
      },
      verificationInfo(dataset, id, entry) {
        const key = this.curationKey(dataset, id);
        const local = this.curationOverlay.verifications[key] || null;
        const base = this.curationBaseVerifications[key] || null;
        const editsEntry = this.curationOverlay.edits[key];
        const fields = (editsEntry && editsEntry.fields) || {};
        const fieldKeys = Object.keys(fields);
        const auditedFieldKeys = fieldKeys.filter((fp) => !isAuditExcludedField(dataset, fp));
        let lastEditAt = '';
        auditedFieldKeys.forEach((fp) => {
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
          if (auditedFieldKeys.length) {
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
        const blockReason = this.verificationBlockReason(dataset, id, entry);
        return { state: 'unverified', verified: false, by: '', at: '', basis: '', source: '', staleReason: '', blocked: !!blockReason, blockReason: blockReason || '' };
      },
      toggleVerification(dataset, id, entry) {
        if (this.curationMode !== 'maintain') return;
        const info = this.verificationInfo(dataset, id, entry);
        const key = this.curationKey(dataset, id);
        const now = nowIso();
        if (info.state !== 'verified') {
          const blockReason = this.verificationBlockReason(dataset, id, entry);
          if (blockReason) {
            this.notifyCuration(blockReason);
            return;
          }
        }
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
        let reviewEvents = [];
        let verificationsLoaded = false;
        let reviewsLoaded = false;
        try {
          const [vRes, cRes, rRes] = await Promise.all([
            fetch(base + 'verifications.json', { cache: 'no-store' }).catch(() => null),
            fetch(base + 'contributors.json', { cache: 'no-store' }).catch(() => null),
            fetch(base + 'reviews.jsonl', { cache: 'no-store' }).catch(() => null)
          ]);
          if (vRes && vRes.ok) {
            try {
              const v = await vRes.json();
              if (v && v.items && typeof v.items === 'object') {
                verifications = v.items;
                verificationsLoaded = true;
              }
            } catch (e) { /* ignore malformed ledger */ }
          }
          if (cRes && cRes.ok) {
            try {
              const c = await cRes.json();
              if (c && c.contributors && typeof c.contributors === 'object') contributors = c.contributors;
            } catch (e) { /* ignore malformed ledger */ }
          }
          if (rRes && rRes.ok) {
            try {
              const text = await rRes.text();
              const parsed = [];
              text.split(/\r?\n/).forEach((line) => {
                const trimmed = line.trim();
                if (!trimmed) return;
                try {
                  const event = JSON.parse(trimmed);
                  if (event && typeof event === 'object') parsed.push(event);
                } catch (e) { /* skip malformed line */ }
              });
              reviewEvents = parsed;
              reviewsLoaded = true;
            } catch (e) { /* ignore malformed ledger */ }
          }
        } catch (e) { /* ledger is optional */ }
        this.curationBaseVerifications = verifications;
        this.curationBaseContributors = contributors;
        this.curationBaseReviewEvents = reviewEvents;
        this.curationVerificationsLoaded = verificationsLoaded;
        this.curationReviewsLoaded = reviewsLoaded;
        this.curationLedgerAttempted = true;
        this.refreshCurationHashes();
      },

      /* ---------- reconcile local overlay against canonical data ---------- */

      curationCompareValue(value) {
        if (value === null || value === undefined) return '';
        if (typeof value === 'object') return stableStringify(value);
        return String(value);
      },
      curationValuesEqual(a, b) {
        return this.curationCompareValue(a) === this.curationCompareValue(b);
      },
      curationReadField(obj, fieldPath) {
        const parts = String(fieldPath || '').split('.');
        let cur = obj;
        for (let i = 0; i < parts.length; i += 1) {
          const part = parts[i];
          if (cur === null || cur === undefined || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) {
            return { exists: false, value: undefined };
          }
          cur = cur[part];
        }
        return { exists: true, value: cur };
      },
      curationApplyFieldOp(record, fieldPath, op) {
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
      },
      curationSanitizeTaxonomyRecord(record) {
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
      },
      curationStripMetaRecord(dataset, record) {
        const out = {};
        Object.keys(record || {}).forEach((key) => {
          if (META_KEYS.indexOf(key) !== -1 || key.charAt(0) === '_') return;
          out[key] = record[key];
        });
        if (dataset === 'taxonomy') this.curationSanitizeTaxonomyRecord(out);
        return out;
      },
      curationRecordsEqualIgnoringMeta(dataset, a, b) {
        const left = this.curationStripMetaRecord(dataset, a);
        const right = this.curationStripMetaRecord(dataset, b);
        const keys = new Set(Object.keys(left).concat(Object.keys(right)));
        for (const key of keys) {
          if (!this.curationValuesEqual(left[key], right[key])) return false;
        }
        return true;
      },
      reconcileCurationOverlayWithCanonical(datasets) {
        const canonicalItems = this._curationCanonicalItems || {};
        const dsList = Array.isArray(datasets)
          ? datasets.filter((ds) => Object.prototype.hasOwnProperty.call(canonicalItems, ds))
          : Object.keys(canonicalItems);
        if (!dsList.length || !this.curationOverlay) return { removed: 0, conflicts: 0, changed: false };
        const dsSet = new Set(dsList);
        const canonicalMaps = {};
        dsList.forEach((ds) => {
          const map = new Map();
          (canonicalItems[ds] || []).forEach((item) => {
            if (item && item.id !== undefined && item.id !== null) map.set(String(item.id), item);
          });
          canonicalMaps[ds] = map;
        });
        const overlay = this.curationOverlay;
        if (!overlay.reviews) overlay.reviews = {};
        if (!overlay.verifications) overlay.verifications = {};
        if (!overlay.edits) overlay.edits = {};
        if (!overlay.creations) overlay.creations = {};
        if (!overlay.deletions) overlay.deletions = {};
        let removed = 0;
        let conflicts = 0;
        let changed = false;
        const canonicalRecordFor = (dataset, id) => {
          const map = canonicalMaps[dataset];
          return map ? (map.get(String(id)) || null) : null;
        };

        // 1) Creations: compare canonical record (if it now exists) against local record
        // plus any local edit operations, since merge applies creations before edits.
        Object.keys(overlay.creations).forEach((key) => {
          const sp = splitKey(key);
          if (!dsSet.has(sp.dataset)) return;
          const c = overlay.creations[key];
          if (!c || !c.record) return;
          const id = String(c.id || sp.id);
          const canonical = canonicalRecordFor(sp.dataset, id);
          if (!canonical) return;
          let matched = this.curationRecordsEqualIgnoringMeta(sp.dataset, canonical, c.record);
          if (!matched) {
            const editEntry = overlay.edits[key];
            if (editEntry && editEntry.fields && Object.keys(editEntry.fields).length) {
              const effective = clone(c.record);
              Object.keys(editEntry.fields).forEach((fieldPath) => {
                this.curationApplyFieldOp(effective, fieldPath, editEntry.fields[fieldPath] || {});
              });
              if (sp.dataset === 'taxonomy') this.curationSanitizeTaxonomyRecord(effective);
              matched = this.curationRecordsEqualIgnoringMeta(sp.dataset, canonical, effective);
            }
          }
          if (matched) {
            delete overlay.creations[key];
            changed = true;
            removed += 1;
          } else {
            conflicts += 1;
          }
        });

        // 1b) Deletions: settled once the canonical record no longer exists.
        Object.keys(overlay.deletions).forEach((key) => {
          const sp = splitKey(key);
          if (!dsSet.has(sp.dataset)) return;
          const canonical = canonicalRecordFor(sp.dataset, sp.id);
          if (canonical) return;
          delete overlay.deletions[key];
          changed = true;
          removed += 1;
        });

        // 2) Field edits: a field op is settled once canonical already equals its target value.
        Object.keys(overlay.edits).forEach((key) => {
          const sp = splitKey(key);
          if (!dsSet.has(sp.dataset)) return;
          const editEntry = overlay.edits[key];
          const fields = editEntry && editEntry.fields;
          if (!fields || typeof fields !== 'object') {
            delete overlay.edits[key];
            changed = true;
            return;
          }
          const canonical = canonicalRecordFor(sp.dataset, sp.id);
          if (!canonical) return;
          let fieldsChanged = false;
          Object.keys(fields).forEach((fieldPath) => {
            const op = fields[fieldPath] || {};
            const opName = String(op.op || 'set');
            const current = this.curationReadField(canonical, fieldPath);
            if (opName === 'remove_field') {
              if (!current.exists) {
                delete fields[fieldPath];
                fieldsChanged = true;
                removed += 1;
                return;
              }
              if (op.old_value !== undefined && op.old_value !== null && !this.curationValuesEqual(current.value, op.old_value)) {
                conflicts += 1;
              }
              return;
            }
            const expected = op.new_value !== undefined ? op.new_value : op.value;
            if (current.exists && this.curationValuesEqual(current.value, expected)) {
              delete fields[fieldPath];
              fieldsChanged = true;
              removed += 1;
              return;
            }
            if (op.old_value !== undefined && op.old_value !== null && !this.curationValuesEqual(current.value, op.old_value)) {
              conflicts += 1;
            }
          });
          if (fieldsChanged) {
            changed = true;
            if (!Object.keys(fields).length) delete overlay.edits[key];
          }
        });

        // 3) Verifications: match canonical ledger by timestamp/state/basis.
        if (this.curationVerificationsLoaded) {
          Object.keys(overlay.verifications).forEach((key) => {
            const sp = splitKey(key);
            if (!dsSet.has(sp.dataset)) return;
            const local = overlay.verifications[key] || {};
            const base = this.curationBaseVerifications && this.curationBaseVerifications[key];
            if (!base || typeof base !== 'object') return;
            const localAt = String(local.updated_at || local.at || '').trim();
            if (!localAt || String(base.at || '').trim() !== localAt) return;
            if ((local.verified === true) !== (base.verified === true)) return;
            if (local.verified !== true && base.stale !== undefined && !!base.stale !== !!local.stale) return;
            if (String(local.basis || '').trim() !== String(base.basis || '').trim()) return;
            delete overlay.verifications[key];
            changed = true;
            removed += 1;
          });
        }

        // 4) Reviews: match append-only ledger events by dataset/id/decision/note/at.
        if (this.curationReviewsLoaded) {
          const events = Array.isArray(this.curationBaseReviewEvents) ? this.curationBaseReviewEvents : [];
          Object.keys(overlay.reviews).forEach((key) => {
            const sp = splitKey(key);
            if (!dsSet.has(sp.dataset)) return;
            const local = overlay.reviews[key] || {};
            const at = String(local.updated_at || local.at || '').trim();
            if (!at) return;
            const decision = String(local.decision || '');
            const note = String(local.note || '');
            const matched = events.some((event) => (
              event &&
              String(event.dataset || '') === sp.dataset &&
              String(event.id || '') === sp.id &&
              String(event.decision || '') === decision &&
              String(event.note || '') === note &&
              String(event.at || '').trim() === at
            ));
            if (matched) {
              delete overlay.reviews[key];
              changed = true;
              removed += 1;
            }
          });
        }

        if (changed) {
          if (typeof this.refreshAllCurationViews === 'function') this.refreshAllCurationViews();
          if (typeof this.syncAllRegisteredViews === 'function') this.syncAllRegisteredViews();
          Promise.resolve(this.persistCurationOverlayNow()).catch(() => {});
        }
        if (removed > 0 || conflicts > 0) {
          let message = this.L('已与总数据核对：清理 ' + removed + ' 项已合并草稿',
            'Reconciled with canonical data: cleared ' + removed + ' synced draft(s)');
          if (conflicts > 0) {
            message += this.L('，保留 ' + conflicts + ' 项冲突草稿',
              ', kept ' + conflicts + ' conflicting draft(s)');
          }
          this.notifyCuration(message);
        }
        return { removed: removed, conflicts: conflicts, changed: changed };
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
          sha256Hex(contentStringify(base, sp.dataset)).then((hex) => {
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
        if (dataset === 'taxonomy' && field === 'status') {
          this.notifyCuration(this.L('分类状态由系统自动推理，不能手动修改', 'Taxonomy status is inferred automatically and cannot be edited'));
          return;
        }
        if (dataset === 'taxonomy' && field === 'source_uses') {
          this.notifyCuration(this.L('source_uses 字段已弃用，不能编辑或保存', 'source_uses is deprecated and cannot be edited or saved'));
          return;
        }
        if (field === 'authors') {
          newValue = this.joinAuthorsField(this.parseAuthorsField(newValue));
        }
        if (field === 'voucher') {
          newValue = this.parseVoucherEntries(newValue);
        }
        if (dataset === 'institution' && field === 'name' && !String(newValue === null || newValue === undefined ? '' : newValue).trim()) return;
        if (dataset === 'taxonomy') {
          const entryMap = this._curationEntries && this._curationEntries.taxonomy;
          const currentEntry = entryMap && entryMap.get(String(id));
          const currentType = String((currentEntry && currentEntry.type) || '');
          const effectiveType = field === 'type' ? String(newValue === null || newValue === undefined ? '' : newValue).trim() : currentType;
          const candidate = Object.assign({}, currentEntry || {}, { [field]: newValue });
          if (field === 'name' && (currentType === 'common record' || currentType === 're-description')) {
            return;
          }
          if (this.isTaxonomyFieldDisabledForType(effectiveType, field)) {
            const msg = effectiveType === 'type species designation'
              ? this.L('type species designation 的学名、中文名、级别、命名人等字段由继承属 TAXid 派生，不可直接编辑', 'Name, Chinese name, level, authority and related fields of a type species designation are derived and cannot be edited')
              : (effectiveType === 'new synonym'
                ? this.L('new synonym 的学名、中文名、级别、命名人等字段由两端 TAXid 派生，不可直接编辑', 'Name, Chinese name, level, authority and related fields of a new synonym are derived and cannot be edited')
                : (effectiveType === 're-description'
                  ? this.L('re-description 的学名与级别由继承 TAXid 派生，不可直接编辑', 'Name and level of re-description are derived from the inherited TAXid and cannot be edited')
                  : this.L('该字段当前不可编辑', 'This field is disabled for this record type')));
            this.notifyCuration(msg);
            return;
          }
          if (field === 'inherited_tax_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            if (effectiveType === 'type species designation') {
              if (!value || value === String(id) || !entryMap || !entryMap.has(value)) {
                this.notifyCuration(this.L('type species designation 必须继承一个有效的属级 TAXid', 'type species designation requires an existing genus-level TAXid'));
                return;
              }
              const host = entryMap.get(value);
              if (!isGenusLevel(host.level)) {
                this.notifyCuration(this.L('被继承的 TAXid 级别必须为 Genus', 'Inherited TAXid level must be Genus'));
                return;
              }
              if (TAXONOMY_TYPE_SPECIES_HOST_TYPES.indexOf(String(host.type || '')) === -1) {
                this.notifyCuration(this.L('后续指定只能继承 new taxon / new status（n. stat.）/ new nomen（n. nom.）属级 TAXid', 'Subsequent designation can only inherit a genus-level new taxon, new status (n. stat.) or new nomen (n. nom.) TAXid'));
                return;
              }
              if (candidate.type_species_id) {
                const derr = this.taxonomyDesignationError(candidate, id);
                if (derr) { this.notifyCuration(derr); return; }
              }
            } else if (effectiveType === 'new synonym') {
              if (value) {
                const target = entryMap && entryMap.get(value);
                if (!target || value === String(id) || !this.isNameBearingTaxon(target)) {
                  this.notifyCuration(this.L('旧名 TAXid 必须存在，且不能是 common record / re-description / new synonym / 行为记录', 'Old-name TAXid must exist and cannot be a common record, re-description, new synonym, or action record'));
                  return;
                }
                const err = this.taxonomySynonymError(candidate, id);
                if (err) { this.notifyCuration(err); return; }
              }
            } else {
              const target = entryMap && entryMap.get(value);
              if (!value || !target || value === String(id) || !this.isInheritableTaxon(target)) {
                this.notifyCuration(this.L('继承的 TAXid 必须存在，且类型为 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）', 'Inherited TAXid must exist and be new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)'));
                return;
              }
            }
          } else if (field === 'type_species_mode') {
            const mode = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            if (!(effectiveType === 'new taxon' && isGenusLevel(candidate.level))) {
              this.notifyCuration(this.L('属模式种指定方式仅适用于 level=Genus 且 type=new taxon 的记录', 'Type species mode only applies to genus-level new taxon records'));
              return;
            }
            if (!mode) {
              this.notifyCuration(this.L('属级 new taxon 必须选择模式种指定方式', 'Genus-level new taxon requires a type species designation mode'));
              return;
            }
            if (TAXONOMY_TYPE_SPECIES_MODES.indexOf(mode) === -1) {
              this.notifyCuration(this.L('请选择有效的属模式种指定方式', 'Select a valid type species designation mode'));
              return;
            }
          } else if (field === 'type_species_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            const applicable = effectiveType === 'type species designation' || (effectiveType === 'new taxon' && isGenusLevel(candidate.level));
            if (!applicable) {
              this.notifyCuration(this.L('模式种 TAXid 仅适用于属级 new taxon 或 type species designation 记录', 'Type species TAXid only applies to genus-level new taxon or type species designation records'));
              return;
            }
            if (!value) {
              this.notifyCuration(this.L('模式种 TAXid 必填', 'Type species TAXid is required'));
              return;
            }
            const spErr = this.taxonomyTypeSpeciesIdError(value, id);
            if (spErr) { this.notifyCuration(spErr); return; }
            if (effectiveType === 'type species designation') {
              const derr = this.taxonomyDesignationError(candidate, id);
              if (derr) { this.notifyCuration(derr); return; }
            }
          } else if (field === 'valid_tax_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            if (effectiveType === 'new synonym') {
              const err = this.taxonomySynonymError(candidate, id);
              if (err) { this.notifyCuration(err); return; }
            } else if (value) {
              const target = entryMap && entryMap.get(value);
              if (!target || value === String(id)) {
                this.notifyCuration(this.L('有效名称 TAXid 必须存在且不能是自己', 'Valid TAXid must exist and cannot be itself'));
                return;
              }
            }
          } else if (field === 'verbatim_old_name') {
            /* placeholder text for new synonym */
          } else if (field === 'parent_tax_id') {
            // Only an existing TAXid selected from the picker may be saved as parent.
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            if (!value || !entryMap || !entryMap.has(value) || value === String(id)) return;
          } else if (field === 'lit_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            const litMap = this._curationEntries && this._curationEntries.literature;
            if (!value || !litMap || !litMap.has(value)) return;
          } else if (field === 'level') {
            if (TAXONOMY_LEVEL_OPTIONS.indexOf(String(newValue)) === -1) return;
            const allTaxa = this.curationTaxonList();
            for (const syn of allTaxa) {
              if (!syn) continue;
              if (String(syn.type || '') === 'new synonym') {
                const oldId = String(syn.inherited_tax_id || '').trim();
                const newId = String(syn.valid_tax_id || '').trim();
                if (oldId !== String(id) && newId !== String(id)) continue;
                const oldTaxon = oldId ? (entryMap && entryMap.get(oldId)) || this.curationTaxonById(oldId) : null;
                const newTaxon = newId ? (entryMap && entryMap.get(newId)) || this.curationTaxonById(newId) : null;
                const oldLevel = oldId === String(id) ? newValue : (oldTaxon && oldTaxon.level);
                const newLevel = newId === String(id) ? newValue : (newTaxon && newTaxon.level);
                if (!synonymLevelsCompatible(oldLevel, newLevel)) {
                  this.notifyCuration(this.L('修改 level 会使已有 new synonym 条目的两端级别不兼容，请先处理异名记录', 'Changing level would make an existing new synonym incompatible; fix the synonym record first'));
                  return;
                }
              }
              if (String(syn.type_species_id || '').trim() === String(id) && !isTypeSpeciesLevel(newValue)) {
                this.notifyCuration(this.L('该 TAXid 已被用作模式种，级别必须保持 Species 或 Subspecies', 'This TAXid is used as a type species; its level must remain Species or Subspecies'));
                return;
              }
              if (String(syn.type || '') === 'type species designation' && String(syn.inherited_tax_id || '').trim() === String(id) && !isGenusLevel(newValue)) {
                this.notifyCuration(this.L('该 TAXid 已被子属级后续指定记录继承，级别必须保持 Genus', 'This TAXid is inherited by a type species designation record; its level must remain Genus'));
                return;
              }
            }
          } else if (field === 'type') {
            if (TAXONOMY_TYPE_OPTIONS.indexOf(String(newValue)) === -1) return;
            if (TAXONOMY_INHERIT_REQUIRED_TYPES.indexOf(String(newValue)) !== -1) {
              const curInherited = currentEntry ? currentEntry.inherited_tax_id : '';
              if (!String(curInherited === null || curInherited === undefined ? '' : curInherited).trim()) {
                this.notifyCuration(this.L('该 Type 必须继承一个 TAXid，请先选择继承 TAXid', 'This Type must inherit a TAXid; select the inherited TAXid first'));
                return;
              }
            }
            if (String(newValue) === 'new synonym') {
              if (!String(candidate.lit_id || '').trim()) {
                this.notifyCuration(this.L('new synonym 必须填写建立异名关系的文献 LITid', 'new synonym requires the literature LITid establishing the synonymy'));
                return;
              }
              const err = this.taxonomySynonymError(candidate, id);
              if (err) { this.notifyCuration(err); return; }
            } else if (String(newValue) === 're-description') {
              if (!String(candidate.lit_id || '').trim()) {
                this.notifyCuration(this.L('re-description 必须填写重新描述文献的 LITid', 're-description requires a literature LITid'));
                return;
              }
              const litMap = this._curationEntries && this._curationEntries.literature;
              if (!litMap || !litMap.has(String(candidate.lit_id || '').trim())) {
                this.notifyCuration(this.L('re-description 的文献 LITid 必须存在', 're-description literature LITid must exist'));
                return;
              }
            }
          }
        }
        if (dataset === 'sample') {
          if (field === 'tax_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            const entryMap = this._curationEntries && this._curationEntries.taxonomy;
            if (!value || !entryMap || !entryMap.has(value)) return;
            const target = entryMap.get(value);
            if (target && TAXONOMY_ACTION_TYPES.indexOf(String(target.type || '')) !== -1) {
              this.notifyCuration(this.L('样本 tax_id 不能指向 new synonym / 行为记录 TAXid，请指向有效名称 TAXid', 'Specimen tax_id cannot point to a new synonym / action TAXid; use a name-bearing TAXid'));
              return;
            }
          }
        }
        if (dataset === 'molecular') {
          if (field === 'lit_id') {
            const value = String(newValue === null || newValue === undefined ? '' : newValue).trim();
            if (value) {
              const litMap = this._curationEntries && this._curationEntries.literature;
              if (!litMap || !litMap.has(value)) return;
            }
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
      applySampleCopyToEntry(targetId, source) {
        const id = String(targetId === null || targetId === undefined ? '' : targetId).trim();
        if (!id || !source || !source.id || String(source.id) === id) return false;
        const baseMap = this._curationBase && this._curationBase.sample;
        const base = baseMap && baseMap.get(id);
        if (!base) return false;
        if (typeof MolecularTools.sampleCopyValues !== 'function') return false;
        const values = MolecularTools.sampleCopyValues(source);
        const schema = this.curationFields('sample') || [];
        const allowed = {};
        schema.forEach((field) => { if (field && field.key) allowed[field.key] = field; });
        const editKey = this.curationKey('sample', id);
        const existing = this.curationOverlay.edits[editKey] || { fields: {} };
        const fields = Object.assign({}, existing.fields || {});
        const now = nowIso();
        Object.keys(values).forEach((fieldKey) => {
          if (!allowed[fieldKey]) return;
          let value = clone(values[fieldKey]);
          const field = allowed[fieldKey];
          if (field.type === 'voucher') {
            value = this.parseVoucherEntries(value);
          } else if (field.type === 'photos') {
            value = normalizePhotoFieldValue(value);
          } else if (field.type === 'number') {
            if (value === '' || value === null || value === undefined) value = '';
            else {
              const n = Number(value);
              if (!Number.isNaN(n)) value = n;
            }
          }
          const baseVal = base[fieldKey];
          const same = normalizeValue(baseVal) === normalizeValue(value);
          if (same) {
            delete fields[fieldKey];
          } else {
            fields[fieldKey] = {
              op: 'set',
              old_value: baseVal === undefined ? null : baseVal,
              new_value: value,
              updated_at: now
            };
          }
        });
        if (Object.keys(fields).length) this.curationOverlay.edits[editKey] = { fields: fields };
        else delete this.curationOverlay.edits[editKey];
        this.syncEntryView('sample', id);
        this.persistCurationOverlay();
        return true;
      },

      /* ---------- new entry creation & duplicate assistance ---------- */

      ensureCurationDatasetReady(dataset) {
        if (typeof this.onCurationDatasetNeeded === 'function') {
          try { return Promise.resolve(this.onCurationDatasetNeeded(dataset)).catch(() => {}); } catch (e) { return Promise.resolve(); }
        }
        return Promise.resolve();
      },
      isCurationCreation(dataset, id) {
        return !!(this.curationOverlay.creations && this.curationOverlay.creations[this.curationKey(dataset, id)]);
      },
      curationCreationList() {
        const creations = (this.curationOverlay && this.curationOverlay.creations) || {};
        return Object.keys(creations).sort().map((key) => {
          const c = creations[key] || {};
          const rec = c.record || {};
          let label = rec.title || rec.name || rec.accession || rec.id || c.id || '';
          if (c.dataset === 'taxonomy') {
            const derivedName = this.taxonomyDisplayName(rec);
            if (derivedName) label = derivedName + (rec.chinese_name ? ' · ' + rec.chinese_name : '');
          }
          if (c.dataset === 'literature' && rec.title) label = rec.title;
          return {
            key: key, dataset: c.dataset || splitKey(key).dataset, id: c.id || splitKey(key).id,
            record: rec, label: String(label || ''), created_at: c.created_at || ''
          };
        });
      },
      generateCurationId(dataset) {
        const prefix = ID_PREFIXES[dataset] || 'REC-';
        const make = () => {
          let uid = '';
          if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            uid = window.crypto.randomUUID();
          } else {
            uid = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
              const r = Math.random() * 16 | 0;
              const v = ch === 'x' ? r : ((r & 0x3) | 0x8);
              return v.toString(16);
            });
          }
          return prefix + uid;
        };
        const entryMap = this._curationEntries && this._curationEntries[dataset];
        let id = make();
        let guard = 0;
        while (entryMap && entryMap.has(id) && guard < 20) { id = make(); guard += 1; }
        return id;
      },
      curationBlankRecord(dataset) {
        const record = {};
        (this.curationFields(dataset) || []).forEach((field) => {
          if (field.type === 'boolean') record[field.key] = false;
          else if (field.type === 'select') record[field.key] = field.options && field.options.length ? field.options[0] : '';
          else if (field.type === 'radio') {
            if (field.defaultEmpty) record[field.key] = '';
            else record[field.key] = field.defaultValue || (field.options && field.options[0]) || '';
          }
          else if (field.type === 'list' || field.type === 'voucher' || field.type === 'photos') record[field.key] = [];
          else if (field.type === 'number') record[field.key] = '';
          else record[field.key] = '';
        });
        if (dataset === 'taxonomy') {
          record.level = 'Species';
          record.type = 'new taxon';
        }
        if (dataset === 'sample') {
          record.country = 'China';
          record.province = '';
        }
        if (dataset === 'molecular') {
          record.type = 'dna_barcode';
          record.smp_ids = [];
          record.features = [];
          record.tags = [];
        }
        if (dataset === 'taxonomist') record.aliases = [];
        return record;
      },
      validateCurationRecord(dataset, record) {
        if (CREATE_DATASETS.indexOf(dataset) === -1) {
          return this.L('不支持的条目类型', 'Unsupported entry type');
        }
        const rec = record || {};
        const id = String(rec.id === null || rec.id === undefined ? '' : rec.id).trim();
        if (!id) return this.L('ID 不能为空', 'ID is required');
        const entryMap = this._curationEntries && this._curationEntries[dataset];
        if (entryMap && entryMap.has(id)) {
          return this.L('ID 已存在：' + id, 'ID already exists: ' + id);
        }
        if (dataset === 'literature') {
          if (!String(rec.title || '').trim()) return this.L('文献题名不能为空', 'Literature title is required');
        } else if (dataset === 'taxonomy') {
          const recType = String(rec.type || '');
          if (TAXONOMY_TYPE_OPTIONS.indexOf(recType) === -1) {
            return this.L('请选择有效的 Type', 'Select a valid Type');
          }
          const isNewSynonym = recType === 'new synonym';
          const isDesignation = recType === 'type species designation';
          const isRedescription = recType === 're-description';
          const isGenusNewTaxon = recType === 'new taxon' && isGenusLevel(rec.level);
          if (!isNewSynonym && !isDesignation && recType !== 'common record' && !isRedescription && !String(rec.name || '').trim()) {
            return this.L('学名不能为空', 'Taxon name is required');
          }
          if (!isNewSynonym && !isDesignation && !isRedescription && TAXONOMY_LEVEL_OPTIONS.indexOf(String(rec.level || '')) === -1) {
            return this.L('请选择有效的 Level', 'Select a valid Level');
          }
          const litId = String(rec.lit_id || '').trim();
          if ((isNewSynonym || isDesignation || isRedescription) && !litId) {
            return this.L(isDesignation ? 'type species designation 必须填写文献 LITid' : (isRedescription ? 're-description 必须填写重新描述文献的 LITid' : 'new synonym 必须填写建立异名关系的文献 LITid'),
              isDesignation ? 'type species designation requires a literature LITid' : (isRedescription ? 're-description requires a literature LITid' : 'new synonym requires the literature LITid establishing the synonymy'));
          }
          if (litId) {
            const litMap = this._curationEntries && this._curationEntries.literature;
            if (!litMap || !litMap.has(litId)) return this.L('母级文献 LITid 必须存在', 'Mother literature LITid must exist');
          }
          const inheritedId = String(rec.inherited_tax_id || '').trim();
          if (TAXONOMY_INHERIT_REQUIRED_TYPES.indexOf(recType) !== -1 && !inheritedId) {
            return this.L('该 Type 必须继承一个 TAXid', 'This Type must inherit a TAXid');
          }
          if (inheritedId && !isNewSynonym && !isDesignation) {
            const taxMap = this._curationEntries && this._curationEntries.taxonomy;
            const target = (taxMap && taxMap.get(inheritedId)) || this.curationTaxonById(inheritedId);
            if (inheritedId === id || !target) {
              return this.L('继承的 TAXid 必须存在且不能是自己', 'Inherited TAXid must exist and cannot be itself');
            }
            if (!this.isInheritableTaxon(target)) {
              return this.L('被继承的 TAXid 类型必须为 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）', 'Inherited TAXid must be new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)');
            }
          }
          if (isNewSynonym) {
            const synErr = this.taxonomySynonymError(rec, id);
            if (synErr) return synErr;
          }
          if (isDesignation) {
            const derr = this.taxonomyDesignationError(rec, id);
            if (derr) return derr;
          }
          if (isGenusNewTaxon) {
            const gerr = this.taxonomyGenusSpeciesError(rec, id);
            if (gerr) return gerr;
          }
          const parentId = String(rec.parent_tax_id || '').trim();
          if (!isNewSynonym && !isDesignation && parentId) {
            const taxMap = this._curationEntries && this._curationEntries.taxonomy;
            if (parentId === id || !taxMap || !taxMap.has(parentId)) {
              return this.L('上一级分类 TAXid 必须存在且不能是自己', 'Parent TAXid must exist and cannot be itself');
            }
          }
        } else if (dataset === 'sample') {
          if (!String(rec.tax_id || '').trim()) return this.L('样本必须填写分类 TAXid', 'Specimen tax_id is required');
          const sampleTax = this.curationTaxonById(String(rec.tax_id || '').trim());
          if (sampleTax && TAXONOMY_ACTION_TYPES.indexOf(String(sampleTax.type || '')) !== -1) {
            return this.L('样本 tax_id 不能指向 new synonym / 行为记录 TAXid，请指向有效名称 TAXid', 'Specimen tax_id cannot point to a new synonym / action TAXid; use a name-bearing TAXid');
          }
          if (String(rec.country || '') === 'China' && !String(rec.province || '').trim()) {
            return this.L('国家为 China 时必须选择省份 / 直辖市 / 自治区', 'Select a province / municipality / autonomous region when country is China');
          }
        } else if (dataset === 'molecular') {
          if (!String(rec.accession || '').trim()) return this.L('Accession 不能为空', 'Accession is required');
          const molTypes = ['dna_barcode', 'genome_assembly', 'sra', 'bioproject', 'biosample'];
          if (molTypes.indexOf(String(rec.type || '')) === -1) return this.L('请选择有效的分子资源类型', 'Select a valid molecular resource type');
          const litId = String(rec.lit_id || '').trim();
          if (litId) {
            const litMap = this._curationEntries && this._curationEntries.literature;
            if (!litMap || !litMap.has(litId)) return this.L('来源文献 LITid 必须存在', 'Source literature LITid must exist');
          }
        } else if (dataset === 'taxonomist') {
          if (!String(rec.name || '').trim()) return this.L('分类学家标准姓名不能为空', 'Taxonomist standard name is required');
        } else if (dataset === 'institution') {
          if (!/^INST-/.test(id)) return this.L('机构 ID 必须是 INST- 开头的标准标识符（如 INST-...）', 'Institution ID must be a standard identifier starting with INST-');
          if (!String(rec.abbreviation || '').trim()) return this.L('机构主要缩写不能为空', 'Institution primary abbreviation is required');
          if (!String(rec.name || '').trim()) return this.L('机构名称不能为空', 'Institution name is required');
        }
        return '';
      },
      createCurationEntry(dataset, record) {
        const rec = clone(record || {});
        rec.id = String(rec.id === null || rec.id === undefined ? '' : rec.id).trim();
        if (dataset === 'taxonomy') {
          delete rec.status;
          if (String(rec.type || '').trim() !== 'new synonym') delete rec.valid_tax_id;
        }
        const error = this.validateCurationRecord(dataset, rec);
        if (error) return { ok: false, error: error };
        if (dataset === 'taxonomy') {
          const rt = String(rec.type || '');
          if (rt === 'new synonym' || rt === 'type species designation') {
            this.curationSanitizeTaxonomyRecord(rec);
          } else {
            if (rt === 'common record' || rt === 're-description') delete rec.name;
            if (!rec.genus && rec.name) {
              if (rec.level === 'Genus') rec.genus = rec.name;
              else if (['Species', 'Subspecies', 'Variety'].indexOf(rec.level) !== -1) rec.genus = String(rec.name).split(/\s+/)[0] || '';
            }
            if (!rec.family && rec.parent_tax_id) {
              const parent = this._curationEntries && this._curationEntries.taxonomy && this._curationEntries.taxonomy.get(String(rec.parent_tax_id));
              if (parent && parent.family) rec.family = parent.family;
            }
            this.curationSanitizeTaxonomyRecord(rec);
          }
        }
        if (rec.authors !== undefined) rec.authors = this.joinAuthorsField(this.parseAuthorsField(rec.authors));
        if (dataset === 'sample') {
          rec.voucher = this.parseVoucherEntries(rec.voucher);
          if (!rec.type_status) rec.type_status = 'non_type';
        }
        if (dataset === 'taxonomist' && !Array.isArray(rec.aliases)) {
          rec.aliases = this.splitListFieldValue({ listSeparator: ';' }, rec.aliases);
        }
        if (dataset === 'institution' && !Array.isArray(rec.aliases)) {
          rec.aliases = this.splitListFieldValue({ listSeparator: ';' }, rec.aliases);
        }
        if (!this.curationOverlay.creations) this.curationOverlay.creations = {};
        const key = this.curationKey(dataset, rec.id);
        this.curationOverlay.creations[key] = {
          dataset: dataset,
          id: rec.id,
          record: clone(rec),
          created_at: nowIso()
        };
        if (!this._curationCanonicalItems) this._curationCanonicalItems = {};
        if (!Object.prototype.hasOwnProperty.call(this._curationCanonicalItems, dataset)) {
          this._curationCanonicalItems[dataset] = [];
        }
        this.refreshCurationDatasetView(dataset);
        if (typeof this.onCurationViewsRefreshed === 'function') this.onCurationViewsRefreshed();
        this.persistCurationOverlayNow();
        return { ok: true, id: rec.id };
      },
      deleteCurationEntry(dataset, id) {
        const key = this.curationKey(dataset, id);
        let changed = false;
        if (this.curationOverlay.creations && this.curationOverlay.creations[key]) {
          delete this.curationOverlay.creations[key];
          changed = true;
        }
        if (this.curationOverlay.edits && this.curationOverlay.edits[key]) {
          delete this.curationOverlay.edits[key];
          changed = true;
        }
        if (this.curationOverlay.reviews && this.curationOverlay.reviews[key]) {
          delete this.curationOverlay.reviews[key];
          changed = true;
        }
        if (this.curationOverlay.verifications && this.curationOverlay.verifications[key]) {
          delete this.curationOverlay.verifications[key];
          changed = true;
        }
        if (this.curationOverlay.deletions && this.curationOverlay.deletions[key]) {
          delete this.curationOverlay.deletions[key];
          changed = true;
        }
        if (changed) {
          this.refreshCurationDatasetView(dataset);
          if (typeof this.onCurationViewsRefreshed === 'function') this.onCurationViewsRefreshed();
          this.persistCurationOverlay();
        }
        return changed;
      },
      normalizeTaxonNameForCompare(value) {
        return String(value || '')
          .normalize('NFD').replace(/[̀-ͯ]/g, '')
          .toLowerCase().replace(/[^a-z0-9一-鿿]+/g, ' ').trim();
      },
      similarTaxaUnderLit(query, litId, excludeId) {
        const q = this.normalizeTaxonNameForCompare(query);
        const lid = String(litId || '').trim();
        if (!lid || q.length < 3) return [];
        const entryMap = this._curationEntries && this._curationEntries.taxonomy;
        if (!entryMap) return [];
        const levenshtein = (a, b) => {
          if (a === b) return 0;
          if (!a.length) return b.length;
          if (!b.length) return a.length;
          let prev = [];
          for (let j = 0; j <= b.length; j += 1) prev[j] = j;
          for (let i = 1; i <= a.length; i += 1) {
            const cur = [i];
            for (let j = 1; j <= b.length; j += 1) {
              const cost = a[i - 1] === b[j - 1] ? 0 : 1;
              cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
            }
            prev = cur;
          }
          return prev[b.length];
        };
        const scored = [];
        entryMap.forEach((t, id) => {
          if (!t || !t.id || String(t.id) === String(excludeId || '')) return;
          const lids = [t.lit_id].concat(t.lit_ids || []).filter(Boolean).map((x) => String(x));
          if (lids.indexOf(lid) === -1) return;
          const name = this.normalizeTaxonNameForCompare(t.name);
          if (!name) return;
          let score = 0;
          if (name === q) score = 100;
          else if (name.indexOf(q) === 0 || q.indexOf(name) === 0) score = 90 - Math.min(Math.abs(name.length - q.length) * 0.05, 10);
          else if (name.indexOf(q) !== -1 || q.indexOf(name) !== -1) score = 80;
          else {
            const maxLen = Math.max(name.length, q.length);
            const sim = maxLen ? 1 - levenshtein(name, q) / maxLen : 0;
            if (sim >= 0.72) score = sim * 70;
          }
          if (score > 0) scored.push({ taxon: t, id: id, score: score });
        });
        scored.sort((a, b) => b.score - a.score || String(a.taxon.name || '').localeCompare(String(b.taxon.name || '')));
        return scored.slice(0, 5).map((x) => x.taxon);
      },
      goToCurationEntry(dataset, id) {
        if (typeof this.openCurationEntry === 'function') {
          this.openCurationEntry(dataset, id);
          return;
        }
        if (this._curationEntries && this._curationEntries[dataset] && this._curationEntries[dataset].get(String(id))) {
          this.notifyCuration(this.L('已定位条目：' + id, 'Located entry: ' + id));
        }
      },

      /* ---------- TSV batch template / preview / validation / import ---------- */

      curationIdPrefix(dataset) { return ID_PREFIXES[dataset] || ''; },
      buildCurationTsvTemplate(dataset) {
        const schema = this.curationFields(dataset) || [];
        const headers = ['id'].concat(schema.map((f) => f.key));
        // Excel ignores the Windows regional list separator for .tsv files and
        // leaves tabs inside column A. A leading "sep=<tab>" directive tells
        // Excel to parse the file as tab-delimited.
        return 'sep=\t\r\n' + headers.join('\t') + '\r\n';
      },
      downloadCurationTsvTemplate(dataset) {
        const text = '﻿' + this.buildCurationTsvTemplate(dataset);
        const blob = new Blob([text], { type: 'text/tab-separated-values;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'dctm-' + dataset + '-template.tsv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.notifyCuration(this.L('已下载模板：' + a.download, 'Template downloaded: ' + a.download));
      },
      parseCurationTsvText(dataset, text) {
        const clean = String(text || '').replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        const rawLines = clean.split('\n');
        if (rawLines.length && /^sep=.$/.test(rawLines[0])) rawLines.shift();
        const lines = rawLines.filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
        if (!lines.length) return { ok: false, error: this.L('TSV 文件为空', 'TSV file is empty') };
        const splitLine = (line) => {
          // Normal TSV; tolerate a comma-separated first line only when no tab is present.
          if (line.indexOf('\t') === -1 && lines.length > 1 && line.indexOf(',') !== -1) return line.split(',');
          return line.split('\t');
        };
        let headers = splitLine(lines[0]).map((h) => h.trim());
        while (headers.length && headers[headers.length - 1] === '') headers.pop();
        if (!headers.length) return { ok: false, error: this.L('TSV 缺少表头', 'TSV header row is missing') };
        const seenHeaders = {};
        headers = headers.map((h, idx) => {
          if (!h) h = 'custom_column_' + (idx + 1);
          if (seenHeaders[h]) h = h + '_' + (idx + 1);
          seenHeaders[h] = true;
          return h;
        });
        if (headers.indexOf('id') === -1) headers.unshift('id');
        const rows = [];
        for (let li = 1; li < lines.length; li += 1) {
          const cells = splitLine(lines[li]);
          const values = {};
          headers.forEach((h, idx) => { values[h] = cells[idx] === undefined ? '' : String(cells[idx]).trim(); });
          if (!headers.some((h) => String(values[h] || '').trim() !== '')) continue;
          rows.push({
            values: values,
            autoId: String(values.id || '').trim() ? '' : this.generateCurationId(dataset)
          });
        }
        return { ok: true, headers: headers, rows: rows };
      },
      parseTsvBoolean(value) {
        const v = String(value || '').trim().toLowerCase();
        if (['true', '1', 'yes', 'y', '是'].indexOf(v) !== -1) return true;
        if (['false', '0', 'no', 'n', '否'].indexOf(v) !== -1) return false;
        return null;
      },
      analyzeCurationTsv(dataset, headers, rows) {
        const schema = this.curationFields(dataset) || [];
        const schemaKeys = new Set(schema.map((f) => f.key));
        const prefix = this.curationIdPrefix(dataset);
        const rawHeaders = Array.isArray(headers) ? headers.slice() : [];
        const columns = rawHeaders.slice();
        if (columns.indexOf('id') === -1) columns.unshift('id');
        const requiredKeys = TSV_REQUIRED_FIELDS[dataset] || [];
        requiredKeys.forEach((k) => { if (k && columns.indexOf(k) === -1) columns.push(k); });
        if (dataset === 'sample' && columns.indexOf('province') === -1) columns.push('province');
        const customColumns = rawHeaders.filter((h) => h && h !== 'id' && !schemaKeys.has(h));
        const existingMap = (this._curationEntries && this._curationEntries[dataset]) || new Map();
        const targetMaps = {};
        const refExists = (targetDataset, value) => {
          if (!targetMaps[targetDataset]) {
            targetMaps[targetDataset] = (this._curationEntries && this._curationEntries[targetDataset]) || new Map();
          }
          return targetMaps[targetDataset].has(String(value));
        };

        const prepared = (rows || []).map((row, index) => {
          const values = row.values || {};
          const rawId = String(values.id === undefined || values.id === null ? '' : values.id).trim();
          let autoId = row.autoId || '';
          if (!rawId && !autoId) autoId = this.generateCurationId(dataset);
          const rowId = rawId || autoId;
          const exists = !!rawId && existingMap.has(rawId);
          return {
            index: index, values: values, rawId: rawId, autoId: autoId, rowId: rowId,
            idValue: rawId, mode: exists ? 'existing' : 'new'
          };
        });
        const idCounts = {};
        prepared.forEach((row) => { idCounts[row.rowId] = (idCounts[row.rowId] || 0) + 1; });
        const batchNewIds = new Set(prepared.filter((r) => r.mode === 'new' && r.rowId).map((r) => r.rowId));
        const batchTypeById = {};
        const batchLevelById = {};
        const batchRowsById = {};
        if (dataset === 'taxonomy') {
          prepared.forEach((row) => {
            const tv = String((row.values && row.values.type) || '').trim();
            if (tv) batchTypeById[row.rowId] = tv;
            batchLevelById[row.rowId] = String((row.values && row.values.level) || '').trim();
            batchRowsById[row.rowId] = row;
          });
        }

        const analyzedRows = prepared.map((row) => {
          const warnings = {};
          const values = row.values;
          const cell = (key) => String(values[key] === undefined || values[key] === null ? '' : values[key]).trim();
          if (idCounts[row.rowId] > 1) {
            warnings.id = this.L('批次内 ID 重复：' + row.rowId, 'Duplicate ID in batch: ' + row.rowId);
          } else if (row.mode === 'new') {
            if (row.rawId && prefix && row.rawId.indexOf(prefix) !== 0) {
              warnings.id = this.L('临时 ID 必须以 ' + prefix + ' 开头', 'Temporary ID must start with ' + prefix);
            }
            if (row.autoId && existingMap.has(row.autoId)) {
              warnings.id = this.L('自动分配的 ID 已存在', 'Auto-generated ID already exists');
            }
          }
          if (row.mode === 'new') {
            const rowTypeForRequired = cell('type');
            requiredKeys.forEach((key) => {
              if (dataset === 'taxonomy' && key === 'name' && (rowTypeForRequired === 'common record' || rowTypeForRequired === 're-description' || rowTypeForRequired === 'new synonym')) return;
              if (dataset === 'taxonomy' && key === 'level' && (rowTypeForRequired === 'new synonym' || rowTypeForRequired === 're-description')) return;
              if (!cell(key)) warnings[key] = this.L('必填字段', 'Required field');
            });
            if (dataset === 'taxonomy' && rowTypeForRequired === 'new synonym') {
              if (!cell('valid_tax_id')) warnings.valid_tax_id = this.L('new synonym 必须指定 new taxon TAXid', 'new synonym requires a designated new taxon TAXid');
              if (!cell('lit_id')) warnings.lit_id = this.L('new synonym 必须填写文献 LITid', 'new synonym requires a literature LITid');
            }
            if (dataset === 'taxonomy' && rowTypeForRequired === 're-description') {
              if (!cell('lit_id')) warnings.lit_id = this.L('re-description 必须填写文献 LITid', 're-description requires a literature LITid');
            }
          }
          for (const field of schema) {
            const key = field.key;
            const val = cell(key);
            if (field.type === 'select' || field.type === 'radio') {
              if (val !== '') {
                if ((field.options || []).indexOf(val) === -1) {
                  warnings[key] = this.L('无效值，可选：' + field.options.join(' / '), 'Invalid value; allowed: ' + field.options.join(' / '));
                }
              } else if (dataset === 'sample' && key === 'province' && cell('country') === 'China' && row.mode === 'new') {
                warnings[key] = this.L('国家为 China 时必须选择省份', 'Province is required when country is China');
              }
            } else if (field.type === 'number') {
              if (val !== '') {
                const num = Number(val);
                if (Number.isNaN(num)) warnings[key] = this.L('必须是数字', 'Must be a number');
                else if (dataset === 'sample' && key === 'latitude' && (num < -90 || num > 90)) warnings[key] = this.L('纬度范围应为 -90 到 90', 'Latitude must be between -90 and 90');
                else if (dataset === 'sample' && key === 'longitude' && (num < -180 || num > 180)) warnings[key] = this.L('经度范围应为 -180 到 180', 'Longitude must be between -180 and 180');
              }
            } else if (field.type === 'boolean') {
              if (val !== '' && this.parseTsvBoolean(val) === null) {
                warnings[key] = this.L('布尔值应为 true/false / yes/no / 1/0', 'Boolean must be true/false, yes/no, or 1/0');
              }
            } else if (field.type === 'authors') {
              const authTokens = this.parseAuthorsField(val);
              for (const tok of authTokens) {
                if (tok.kind !== 'auth') continue;
                const resolved = refExists('taxonomist', tok.raw);
                if (!resolved && row.mode === 'existing') {
                  warnings[key] = this.L('引用的 AUTHid 尚不存在：' + tok.raw, 'Referenced AUTHid does not exist yet: ' + tok.raw);
                  break;
                }
              }
            }
            if (dataset === 'literature' && key === 'pages' && val && !cell('article_number')) {
              if (!this.literaturePageInfo(val, '').valid) {
                warnings[key] = this.L('无法解析为页码范围或单个文章编号；RIS 将原样写入 SP', 'Not a recognizable page range or single article number; RIS will write it to SP as-is');
              }
            }
            if (dataset === 'literature' && key === 'article_number' && val && cell('pages')) {
              warnings[key] = this.L('同时填写了页码范围与文章编号；请只保留一个（RIS 优先使用文章编号）', 'Both pages and article number are filled; keep only one (RIS prefers the article number)');
            }
            if (dataset === 'sample' && key === 'province' && cell('country') !== 'China' && val !== '') {
              warnings[key] = this.L('仅当国家为 China 时可填写省份', 'Province is only allowed when country is China');
            }
            const ref = TSV_REF_FIELDS[dataset] && TSV_REF_FIELDS[dataset][key];
            if (ref) {
              const tokens = field.type === 'list'
                ? this.splitListFieldValue(field, val)
                : (val ? [val] : []);
              for (const token of tokens) {
                if (dataset === 'taxonomy' && (key === 'parent_tax_id' || key === 'inherited_tax_id' || key === 'valid_tax_id') && token === row.rowId) {
                  warnings[key] = key === 'inherited_tax_id'
                    ? this.L('继承 / 旧名 TAXid 不能是条目自身', 'Inherited / old-name TAXid cannot be the record itself')
                    : (key === 'valid_tax_id'
                      ? this.L('指定新分类不能是条目自身', 'Designated new taxon cannot be the record itself')
                      : this.L('上一级分类不能是条目自身', 'Parent TAXid cannot be the record itself'));
                  break;
                }
                const resolved = refExists(ref.dataset, token) || (ref.dataset === dataset && batchNewIds.has(token));
                if (!resolved) {
                  const hasPrefix = token.indexOf(ref.prefix) === 0;
                  if (!hasPrefix) {
                    warnings[key] = this.L('无法解析为已登记 ID，且缺少前缀 ' + ref.prefix, 'Not a registered ID and missing prefix ' + ref.prefix);
                    break;
                  } else if (row.mode === 'existing') {
                    warnings[key] = this.L('引用的临时 ID 尚不存在：' + token, 'Temporary ID does not exist yet: ' + token);
                    break;
                  }
                }
              }
            }
          }
          if (dataset === 'taxonomy') {
            const rowType = cell('type');
            const inheritedId = cell('inherited_tax_id');
            const validId = cell('valid_tax_id');
            const taxInfo = (id) => {
              if (!id) return null;
              if (existingMap.has(id)) return existingMap.get(id);
              if (Object.prototype.hasOwnProperty.call(batchRowsById, id)) {
                return {
                  id: id,
                  type: batchTypeById[id] || '',
                  level: batchLevelById[id] || '',
                  valid_tax_id: String((batchRowsById[id].values && batchRowsById[id].values.valid_tax_id) || '').trim()
                };
              }
              return null;
            };
            if (rowType === 'new synonym') {
              const newInfo = taxInfo(validId);
              if (!validId) {
                warnings.valid_tax_id = this.L('new synonym 必须指定 new taxon TAXid', 'new synonym requires a designated new taxon TAXid');
              } else if (validId === row.rowId) {
                warnings.valid_tax_id = this.L('指定新分类不能是条目自身', 'Designated new taxon cannot be the record itself');
              } else if (newInfo && TAXONOMY_NAME_FORBIDDEN_TYPES.indexOf(String(newInfo.type || '')) !== -1) {
                warnings.valid_tax_id = this.L('指定的新分类不能是 common record / re-description / new synonym / 行为记录', 'Designated new taxon cannot be a common record, re-description, new synonym, or action record');
              } else if (!newInfo && !warnings.valid_tax_id) {
                warnings.valid_tax_id = this.L('指定的新分类 TAXid 尚不存在', 'Designated new taxon TAXid does not exist yet');
              }
              if (inheritedId) {
                const oldInfo = taxInfo(inheritedId);
                if (inheritedId === validId) {
                  warnings.inherited_tax_id = this.L('旧名与新名不能是同一 TAXid', 'Old name and new name cannot be the same TAXid');
                } else if (oldInfo && TAXONOMY_NAME_FORBIDDEN_TYPES.indexOf(String(oldInfo.type || '')) !== -1) {
                  warnings.inherited_tax_id = this.L('旧名不能是 common record / re-description / new synonym / 行为记录', 'Old name cannot be a common record, re-description, new synonym, or action record');
                } else if (!oldInfo) {
                  warnings.inherited_tax_id = this.L('旧名 TAXid 尚不存在', 'Old-name TAXid does not exist yet');
                } else if (newInfo && !synonymLevelsCompatible(oldInfo.level, newInfo.level)) {
                  warnings.inherited_tax_id = this.L('旧名与新名的级别必须相同（Species 与 Subspecies 可互相异名）', 'Old and new names must have the same level (Species and Subspecies may synonymize each other)');
                } else if (oldInfo) {
                  const oldValid = String(oldInfo.valid_tax_id || '').trim();
                  if (oldValid && oldValid !== inheritedId && oldValid !== validId) {
                    warnings.valid_tax_id = this.L('旧名 TAXid 的 valid_tax_id 与指定新分类不一致', 'Old-name TAXid valid_tax_id conflicts with the designated new taxon');
                  }
                }
              }
            }
            if (TAXONOMY_INHERIT_REQUIRED_TYPES.indexOf(rowType) !== -1 && !inheritedId) {
              warnings.inherited_tax_id = this.L('该 Type 必须继承一个 TAXid', 'This Type must inherit a TAXid');
            }
            if (inheritedId && inheritedId !== row.rowId && !warnings.inherited_tax_id) {
              const targetInfo = taxInfo(inheritedId);
              const targetType = targetInfo ? String(targetInfo.type || '') : '';
              if (targetType && rowType === 'new synonym') {
                if (TAXONOMY_NAME_FORBIDDEN_TYPES.indexOf(targetType) !== -1) {
                  warnings.inherited_tax_id = this.L('旧名不能是 common record / re-description / new synonym / 行为记录', 'Old name cannot be a common record, re-description, new synonym, or action record');
                }
              } else if (targetType && TAXONOMY_INHERITABLE_TYPES.indexOf(targetType) === -1) {
                warnings.inherited_tax_id = this.L('被继承的 TAXid 类型必须为 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）', 'Inherited TAXid must be new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)');
              }
            }
          }
          const warningKeys = Object.keys(warnings);
          return Object.assign({}, row, {
            warnings: warnings,
            warningsCount: warningKeys.length,
            valid: warningKeys.length === 0
          });
        });
        return {
          dataset: dataset,
          columns: columns,
          customColumns: customColumns,
          rows: analyzedRows,
          validCount: analyzedRows.filter((r) => r.valid).length,
          warningRowCount: analyzedRows.filter((r) => !r.valid).length
        };
      },
      parseTsvCellForField(field, rawValue) {
        const val = String(rawValue === undefined || rawValue === null ? '' : rawValue).trim();
        if (field.type === 'number') {
          if (val === '') return '';
          const n = Number(val);
          return Number.isNaN(n) ? val : n;
        }
        if (field.type === 'boolean') {
          if (val === '') return false;
          const b = this.parseTsvBoolean(val);
          return b === null ? false : b;
        }
        if (field.type === 'list') {
          return val ? this.splitListFieldValue(field, val) : [];
        }
        if (field.type === 'photos') {
          return normalizePhotoFieldValue(val);
        }
        if (field.type === 'authors') {
          return this.joinAuthorsField(this.parseAuthorsField(val));
        }
        if (field.type === 'voucher') {
          return this.parseVoucherEntries(val);
        }
        if (field.type === 'radio') {
          return val === '' ? (field.defaultValue || '') : val;
        }
        return val;
      },
      importCurationTsvBatch(dataset, analysis) {
        if (!analysis || !analysis.rows) return { ok: false, error: this.L('没有可导入的数据', 'No rows to import') };
        const schema = this.curationFields(dataset) || [];
        const validRows = analysis.rows.filter((r) => r.valid);
        if (!validRows.length) return { ok: false, error: this.L('没有通过校验的有效条目', 'No valid rows to import') };
        const entriesMap = this._curationEntries && this._curationEntries[dataset];
        if (!this.curationOverlay.creations) this.curationOverlay.creations = {};
        const createdIds = [];
        const updatedIds = [];
        const newRows = validRows.filter((r) => r.mode === 'new');
        const existingRows = validRows.filter((r) => r.mode === 'existing');
        if (newRows.length) {
          if (!this._curationCanonicalItems) this._curationCanonicalItems = {};
          if (!Object.prototype.hasOwnProperty.call(this._curationCanonicalItems, dataset)) {
            this._curationCanonicalItems[dataset] = [];
          }
          newRows.forEach((row) => {
            const rec = { id: row.rowId };
            schema.forEach((field) => {
              rec[field.key] = this.parseTsvCellForField(field, row.values[field.key]);
            });
            if (dataset === 'sample' && rec.country !== 'China') rec.province = '';
            if (dataset === 'taxonomy') {
              if (String(rec.type || '') === 'new synonym') {
                this.curationSanitizeTaxonomyRecord(rec);
              } else {
                if (String(rec.type || '') === 'common record' || String(rec.type || '') === 're-description') delete rec.name;
                if (String(rec.type || '') === 're-description') delete rec.level;
                if (!rec.genus && rec.name) {
                  if (rec.level === 'Genus') rec.genus = rec.name;
                  else if (['Species', 'Subspecies', 'Variety'].indexOf(rec.level) !== -1) rec.genus = String(rec.name).split(/\s+/)[0] || '';
                }
                if (!rec.family && rec.parent_tax_id) {
                  const parent = entriesMap && entriesMap.get(String(rec.parent_tax_id));
                  if (parent && parent.family) rec.family = parent.family;
                }
              }
            }
            const custom = {};
            (analysis.customColumns || []).forEach((col) => {
              const raw = row.values[col];
              if (raw !== undefined && raw !== null && String(raw).trim() !== '') custom[col] = String(raw).trim();
            });
            if (Object.keys(custom).length) rec.custom_fields = custom;
            const key = this.curationKey(dataset, rec.id);
            this.curationOverlay.creations[key] = {
              dataset: dataset, id: rec.id, record: clone(rec), created_at: nowIso()
            };
            createdIds.push(rec.id);
          });
          this.refreshCurationDatasetView(dataset);
        }
        existingRows.forEach((row) => {
          const existingRowType = dataset === 'taxonomy'
            ? (String(row.values.type || '').trim() || String(this._curationEffectiveValue(dataset, row.rowId, 'type') || '').trim())
            : '';
          schema.forEach((field) => {
            if (dataset === 'taxonomy' && this.isTaxonomyFieldDisabledForType(existingRowType, field.key)) return;
            const raw = row.values[field.key];
            const valText = String(raw === undefined || raw === null ? '' : raw).trim();
            if (field.type === 'boolean') {
              if (valText === '') return;
              const b = this.parseTsvBoolean(valText);
              if (b === null) return;
              if (normalizeValue(this._curationEffectiveValue(dataset, row.rowId, field.key)) !== normalizeValue(b)) {
                this.setFieldEdit(dataset, row.rowId, field.key, b);
              }
              return;
            }
            if (valText === '') return;
            let value = this.parseTsvCellForField(field, valText);
            if (dataset === 'sample' && field.key === 'country' && value !== 'China') {
              const provCur = String(row.values.province || '').trim();
              if (provCur) this.setFieldEdit(dataset, row.rowId, 'province', '');
            }
            if (normalizeValue(this._curationEffectiveValue(dataset, row.rowId, field.key)) !== normalizeValue(value)) {
              this.setFieldEdit(dataset, row.rowId, field.key, value);
            }
          });
          (analysis.customColumns || []).forEach((col) => {
            const raw = row.values[col];
            if (raw === undefined || raw === null || String(raw).trim() === '') return;
            this.setFieldEdit(dataset, row.rowId, 'custom_fields.' + col, String(raw).trim());
          });
          updatedIds.push(row.rowId);
        });
        if ((newRows.length || existingRows.length) && typeof this.onCurationViewsRefreshed === 'function') {
          this.onCurationViewsRefreshed();
        }
        this.persistCurationOverlayNow();
        return { ok: true, created: createdIds, updated: updatedIds };
      },
      _curationEffectiveValue(dataset, id, field) {
        const entryMap = this._curationEntries && this._curationEntries[dataset];
        const entry = entryMap && entryMap.get(String(id));
        if (!entry) return undefined;
        return entry[field];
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
        if (dataset === 'taxonomy' && filter === 'accepted') {
          return String((entry && entry.status) || '').trim().toLowerCase() === 'accepted';
        }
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
        const creations = [];
        Object.keys(this.curationOverlay.creations || {}).sort().forEach((key) => {
          const sp = splitKey(key);
          const c = this.curationOverlay.creations[key] || {};
          if (!c.record) return;
          creations.push({
            dataset: c.dataset || sp.dataset,
            id: c.id || sp.id,
            record: clone(c.record),
            at: c.created_at || c.at || ''
          });
        });
        const deletions = [];
        Object.keys(this.curationOverlay.deletions || {}).sort().forEach((key) => {
          const sp = splitKey(key);
          const d = this.curationOverlay.deletions[key] || {};
          deletions.push({
            dataset: d.dataset || sp.dataset,
            id: d.id || sp.id,
            at: d.deleted_at || d.at || ''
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
            contact: String((this.curationReviewer && this.curationReviewer.contact) || '').trim(),
            orcid: String((this.curationReviewer && this.curationReviewer.orcid) || '').trim()
          },
          reviews: reviews,
          verifications: verifications,
          edits: edits,
          creations: creations,
          deletions: deletions
        };
      },
      exportCurationOverlay() {
        if (!this.curationOverlayEntryCount) {
          this.notifyCuration(this.L('暂无可导出的审核/修改记录', 'No review or edit records to export'));
          return;
        }
        const payload = this.buildCurationPayload();
        const filename = this.curationExportFilename;
        const jsonText = JSON.stringify(payload, null, 2);
        const offline = window.DctmOffline;
        if (offline && typeof offline.shareJsonFile === 'function') {
          Promise.resolve(offline.shareJsonFile(filename, jsonText)).then((mode) => {
            if (mode === 'cancelled') return;
            if (mode === 'native-share' || mode === 'web-share') {
              this.notifyCuration(this.L('已打开系统分享，可选择 QQ / 微信 / 邮件等发送 overlay JSON', 'System share opened; choose QQ / WeChat / mail to send the overlay JSON'));
            } else {
              this.notifyCuration(this.L('已导出 overlay JSON；请发送至 ' + REVIEW_EMAIL, 'Exported overlay JSON; please email it to ' + REVIEW_EMAIL));
            }
          }).catch(() => {
            this.notifyCuration(this.L('导出失败，请重试或使用“复制 JSON”', 'Export failed; retry or use “Copy JSON”'));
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
            : this.L('复制失败，请使用“分享 / 导出 overlay JSON”', 'Copy failed; use “Share / export overlay JSON” instead'));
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
            const creationsMap = {};
            const deletionsMap = {};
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
            (Array.isArray(parsed.creations) ? parsed.creations : []).forEach((c) => {
              if (!c || !c.dataset || !c.id || !c.record || typeof c.record !== 'object') return;
              const rec = Object.assign({}, c.record);
              const cidValue = String(c.id).trim();
              if (!cidValue) return;
              rec.id = cidValue;
              const key = this.curationKey(c.dataset, cidValue);
              creationsMap[key] = {
                dataset: c.dataset, id: cidValue, record: rec,
                created_at: c.at || c.created_at || nowIso()
              };
              count += 1;
            });
            (Array.isArray(parsed.deletions) ? parsed.deletions : []).forEach((d) => {
              if (!d || !d.dataset || !d.id) return;
              const key = this.curationKey(d.dataset, d.id);
              deletionsMap[key] = { dataset: d.dataset, id: String(d.id), deleted_at: d.at || d.deleted_at || nowIso() };
              count += 1;
            });
            if (!count) throw new Error(this.L('没有可识别的审核/修改记录', 'No review/edit records found'));
            if (this.curationOverlayEntryCount && !window.confirm(this.L('导入将替换当前浏览器中的全部审核/修改草稿，继续？', 'Importing will replace all current review/edit drafts in this browser. Continue?'))) {
              return;
            }
            if (parsed.reviewer && typeof parsed.reviewer === 'object') {
              if (!this.curationReviewer.name && typeof parsed.reviewer.name === 'string') this.curationReviewer.name = parsed.reviewer.name;
              if (!this.curationReviewer.contact && typeof parsed.reviewer.contact === 'string') this.curationReviewer.contact = parsed.reviewer.contact;
              if (!this.curationReviewer.orcid && typeof parsed.reviewer.orcid === 'string') this.curationReviewer.orcid = parsed.reviewer.orcid;
              this.persistCurationProfile();
            }
            this.curationOverlay = { reviews: reviewsMap, verifications: verificationsMap, edits: editsMap, creations: creationsMap, deletions: deletionsMap };
            this.refreshAllCurationViews();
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
        if (!window.confirm(this.L('确定清除当前浏览器中的全部审核、核验、字段修改和本机新建条目草稿？已保存到原数据的修改不受影响。', 'Clear all review, verification, field-edit, and locally created entry drafts stored in this browser? Canonical data is unaffected.'))) return;
        this.curationOverlay = { reviews: {}, verifications: {}, edits: {}, creations: {}, deletions: {} };
        this.refreshAllCurationViews();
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
        <option v-if="dataset === 'taxonomy'" value="accepted">Accepted</option>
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

  const AuthorField = {
    name: 'CurationAuthorField',
    props: { modelValue: { type: String, default: '' } },
    data() {
      return { query: '', pickerOpen: false };
    },
    computed: {
      taxonomists() {
        const list = this.$root.taxonomists;
        return Array.isArray(list) ? list : [];
      },
      taxonomistMap() {
        const map = {};
        this.taxonomists.forEach((t) => { if (t && t.id) map[String(t.id)] = t; });
        return map;
      },
      tokens() {
        const raw = String(this.modelValue || '');
        return raw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((token) => {
          const norm = this.normalizeToken(token);
          const isAuth = /^AUTH-/i.test(norm);
          const who = isAuth ? (this.taxonomistMap[norm] || null) : null;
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
        const q = this.norm(this.query);
        if (!q) return [];
        const terms = q.split(/\s+/).filter(Boolean);
        return this.taxonomists.filter((t) => {
          if (!t || !t.id) return false;
          const hay = this.norm([t.id, t.name, t.full_name, t.orcid, t.zoobank, t.notes]
            .concat(Array.isArray(t.aliases) ? t.aliases : [])
            .filter(Boolean).join(' '));
          return terms.every((term) => hay.indexOf(term) !== -1);
        }).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).slice(0, 20);
      }
    },
    methods: {
      norm(value) {
        return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      },
      normalizeToken(token) {
        return typeof this.$root.normalizeAuthorToken === 'function'
          ? this.$root.normalizeAuthorToken(token)
          : String(token === null || token === undefined ? '' : token).trim();
      },
      emitTokens(list) {
        const out = (list || []).map((t) => {
          if (typeof t === 'string') return t;
          return (t && (t.raw || t.value || t.id)) || '';
        }).map((s) => this.normalizeToken(s)).filter(Boolean);
        this.$emit('update:modelValue', out.join('; '));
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
        const pieces = String(event.target.value || '').split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
        const list = this.tokens.map((t) => t.raw);
        list.splice(idx, 1, ...(pieces.length ? pieces : ['']));
        this.emitTokens(list.filter((s) => String(s).trim() !== ''));
      },
      tokenSuggestions(raw) {
        const n = this.norm(raw);
        if (!n) return [];
        const matches = [];
        for (const t of this.taxonomists) {
          if (!t || !t.id) continue;
          const keys = [t.id, t.name, t.full_name]
            .concat(Array.isArray(t.aliases) ? t.aliases : [])
            .filter(Boolean).map((x) => this.norm(x));
          if (keys.indexOf(n) !== -1) matches.push(t);
          if (matches.length >= 3) break;
        }
        return matches;
      },
      convertToAuth(idx, taxonomist) {
        if (!taxonomist || !taxonomist.id) return;
        const list = this.tokens.map((t) => t.raw);
        list[idx] = String(taxonomist.id);
        this.emitTokens(list);
      },
      pick(taxonomist) {
        if (!taxonomist || !taxonomist.id) return;
        const id = String(taxonomist.id);
        const current = this.tokens.map((t) => t.raw);
        if (current.map((x) => this.norm(x)).indexOf(this.norm(id)) === -1) current.push(id);
        this.emitTokens(current);
        this.query = '';
        this.pickerOpen = false;
      },
      addFreeTokens() {
        const pieces = String(this.query || '').split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
        if (!pieces.length) return;
        this.emitTokens(this.tokens.map((t) => t.raw).concat(pieces));
        this.query = '';
        this.pickerOpen = false;
      },
      onQueryEnter() {
        const q = this.norm(this.query);
        const exact = this.queryMatches.find((t) => {
          const keys = [t.id, t.name, t.full_name]
            .concat(Array.isArray(t.aliases) ? t.aliases : [])
            .filter(Boolean)
            .map((x) => this.norm(x));
          return keys.indexOf(q) !== -1;
        });
        if (exact) this.pick(exact);
        else this.addFreeTokens();
      },
      onBlur() {
        const self = this;
        setTimeout(function () { self.pickerOpen = false; }, 150);
      }
    },
    template: `
      <div class="author-field">
        <div v-if="tokens.length" class="author-field-list">
          <div class="author-token" v-for="(tok, idx) in tokens" :key="idx" :class="tok.kind === 'auth' ? 'is-auth' : 'is-free'">
            <template v-if="tok.kind === 'auth'">
              <span class="author-token-badge auth">AUTHid</span>
              <span v-if="tok.known" class="author-token-name">{{ tok.name }}</span>
              <span v-else class="author-token-unknown">{{ $root.L('未登记 AUTHid（临时）', 'Unregistered AUTHid (temp)') }}</span>
              <span class="author-token-actions">
                <button type="button" class="author-token-move" :disabled="idx === 0" @click="moveToken(idx, -1)" :title="$root.L('上移作者', 'Move author up')" :aria-label="$root.L('上移作者', 'Move author up')">↑</button>
                <button type="button" class="author-token-move" :disabled="idx === tokens.length - 1" @click="moveToken(idx, 1)" :title="$root.L('下移作者', 'Move author down')" :aria-label="$root.L('下移作者', 'Move author down')">↓</button>
                <button type="button" class="author-token-remove" @click="removeToken(idx)" :title="$root.L('移除', 'Remove')">×</button>
              </span>
            </template>
            <template v-else>
              <span class="author-token-badge free">Free</span>
              <input
                class="input author-token-input"
                type="text"
                :value="tok.raw"
                :placeholder="$root.L('直接作者字符串（可用 ; 拆分多个）', 'Plain author string (use ; to split multiple)')"
                @change="onFreeChange(idx, $event)"
                @keydown.enter.prevent="$event.target.blur()"
              >
              <span class="author-token-actions">
                <button type="button" class="author-token-move" :disabled="idx === 0" @click="moveToken(idx, -1)" :title="$root.L('上移作者', 'Move author up')" :aria-label="$root.L('上移作者', 'Move author up')">↑</button>
                <button type="button" class="author-token-move" :disabled="idx === tokens.length - 1" @click="moveToken(idx, 1)" :title="$root.L('下移作者', 'Move author down')" :aria-label="$root.L('下移作者', 'Move author down')">↓</button>
                <button type="button" class="author-token-remove" @click="removeToken(idx)" :title="$root.L('移除', 'Remove')">×</button>
              </span>
              <div v-if="tokenSuggestions(tok.raw).length" class="author-token-suggest">
                <span class="form-hint">{{ $root.L('匹配到标准作者：', 'Matches standard author:') }}</span>
                <button type="button" class="btn btn-ghost btn-sm" v-for="t in tokenSuggestions(tok.raw)" :key="t.id" @click="convertToAuth(idx, t)">{{ t.name }} · {{ t.id }}</button>
              </div>
            </template>
          </div>
        </div>
        <p v-else class="form-hint">{{ $root.L('暂无作者；可输入姓名后按 Enter 添加，多个作者用 ; 分隔，或从 AUTHid 中选择标准作者。', 'No authors yet; type names separated by ; and press Enter, or pick a standard AUTHid.') }}</p>
        <div class="curation-taxon-picker author-add">
          <input
            class="input curation-input"
            type="text"
            v-model="query"
            autocomplete="off"
            @focus="pickerOpen = true"
            @input="pickerOpen = true"
            @keydown.enter.prevent="onQueryEnter"
            @keydown.esc="pickerOpen = false"
            @blur="onBlur"
            :placeholder="$root.L('搜索 AUTHid（姓名 / 别名 / ORCID），或输入作者名（; 分隔）后按 Enter 添加', 'Search AUTHid (name / alias / ORCID), or type author names (; separated) and press Enter')"
          >
          <div v-if="pickerOpen && query.trim()" class="curation-taxon-menu" role="listbox">
            <button type="button" class="curation-taxon-option" v-for="t in queryMatches" :key="t.id" @pointerdown.prevent="pick(t)" @keydown.enter.prevent="pick(t)" @keydown.space.prevent="pick(t)">
              <span class="curation-taxon-name">{{ t.name }}</span><span v-if="t.full_name" class="curation-taxon-zh"> · {{ t.full_name }}</span>
              <span class="curation-taxon-meta">{{ [t.id, (t.aliases || []).join('; ')].filter(Boolean).join(' · ') }}</span>
            </button>
            <button type="button" class="curation-taxon-option" @pointerdown.prevent="addFreeTokens" @keydown.enter.prevent="addFreeTokens" @keydown.space.prevent="addFreeTokens">
              <span class="curation-taxon-name">+ {{ $root.L('作为非标准作者添加', 'Add as free-text author') }}: {{ query.trim() }}</span>
            </button>
          </div>
        </div>
        <p class="form-hint">{{ $root.L('作者字段仍以 ; 分隔保存；标准作者保存 AUTHid，非标准作者保存直接字符串，导出 RIS 时自动解析 AUTHid 为标准姓名。', 'Authors remain semicolon-delimited; standard authors store AUTHid, non-standard authors store plain strings, and RIS export resolves AUTHid to standard names.') }}</p>
      </div>
    `
  };

  const VoucherField = {
    name: 'CurationVoucherField',
    props: { modelValue: { type: [Array, String, Object], default: () => [] } },
    data() {
      return {
        activeIdx: -1,
        instQuery: '',
        newInst: '',
        newNumber: '',
        newPickerOpen: false
      };
    },
    computed: {
      institutions() {
        const list = this.$root.institutions;
        return Array.isArray(list) ? list : [];
      },
      entries() {
        return typeof this.$root.parseVoucherEntries === 'function'
          ? this.$root.parseVoucherEntries(this.modelValue)
          : [];
      },
      newInstMatches() {
        const q = this.norm(this.newInst);
        let list = this.institutions.slice();
        if (q) {
          list = list.filter((inst) => {
            if (!inst) return false;
            const hay = [inst.id, inst.abbreviation, inst.name, inst.name_en]
              .concat(Array.isArray(inst.aliases) ? inst.aliases : [])
              .filter(Boolean).join(' ');
            return this.norm(hay).indexOf(q) !== -1;
          });
        }
        return list.slice().sort((a, b) => String(a.abbreviation || a.name || a.id || '').localeCompare(String(b.abbreviation || b.name || b.id || ''))).slice(0, 30);
      },
      rowInstMatches() {
        if (this.activeIdx < 0) return [];
        const q = this.norm(this.instQuery);
        let list = this.institutions.slice();
        if (q) {
          list = list.filter((inst) => {
            if (!inst) return false;
            const hay = [inst.id, inst.abbreviation, inst.name, inst.name_en]
              .concat(Array.isArray(inst.aliases) ? inst.aliases : [])
              .filter(Boolean).join(' ');
            return this.norm(hay).indexOf(q) !== -1;
          });
        }
        return list.slice().sort((a, b) => String(a.abbreviation || a.name || a.id || '').localeCompare(String(b.abbreviation || b.name || b.id || ''))).slice(0, 30);
      }
    },
    methods: {
      norm(value) {
        return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      },
      instInfo(value) {
        const id = typeof value === 'string' ? value : ((value && (value.institution !== undefined ? value.institution : value.institution_id)) || '');
        return typeof this.$root.voucherInstitutionInfo === 'function'
          ? this.$root.voucherInstitutionInfo(id)
          : { known: false, id: String(id || ''), abbreviation: '', name: '', name_en: '', kind: 'personal' };
      },
      resolveInst(value) {
        if (typeof this.$root.resolveInstitution !== 'function') return null;
        return this.$root.resolveInstitution(value);
      },
      emitEntries(list) {
        const next = (list || []).map((entry) => ({
          institution: String(entry && entry.institution !== undefined && entry.institution !== null ? entry.institution : '').trim(),
          number: String(entry && entry.number !== undefined && entry.number !== null ? entry.number : '').trim()
        })).filter((entry) => entry.institution || entry.number);
        this.$emit('update:modelValue', next);
      },
      copyEntries() {
        return this.entries.map((entry) => ({ institution: entry.institution, number: entry.number }));
      },
      rowInstLabel(entry) {
        if (!entry) return '';
        const info = this.instInfo(entry.institution);
        if (info.known) return info.abbreviation || info.name || info.id;
        return entry.institution || '';
      },
      openRowPicker(idx) {
        const entry = this.entries[idx];
        this.activeIdx = idx;
        this.instQuery = entry ? this.rowInstLabel(entry) : '';
      },
      onRowInstInput(idx, event) {
        this.activeIdx = idx;
        this.instQuery = String(event.target.value === undefined || event.target.value === null ? '' : event.target.value);
      },
      commitRowInstitution(idx, rawValue) {
        const list = this.copyEntries();
        if (!list[idx]) return;
        let val = String(rawValue === undefined || rawValue === null ? '' : rawValue).trim();
        const rec = this.resolveInst(val);
        if (rec && rec.id !== undefined && rec.id !== null) val = String(rec.id).trim();
        list[idx].institution = val;
        this.activeIdx = -1;
        this.instQuery = '';
        this.emitEntries(list);
      },
      onRowInstCommit(idx, event) {
        this.commitRowInstitution(idx, event.target.value);
      },
      pickRowInstitution(idx, inst) {
        if (!inst || inst.id === undefined || inst.id === null) return;
        this.commitRowInstitution(idx, String(inst.id));
      },
      pickRowPersonal(idx) {
        this.commitRowInstitution(idx, this.instQuery);
      },
      onRowInstBlur(idx) {
        const self = this;
        setTimeout(function () {
          if (self.activeIdx !== idx) return;
          self.commitRowInstitution(idx, self.instQuery);
        }, 150);
      },
      onRowNumberChange(idx, event) {
        const list = this.copyEntries();
        if (!list[idx]) return;
        list[idx].number = String(event.target.value === undefined || event.target.value === null ? '' : event.target.value).trim();
        this.emitEntries(list);
      },
      removeEntry(idx) {
        const list = this.copyEntries();
        list.splice(idx, 1);
        if (this.activeIdx === idx) {
          this.activeIdx = -1;
          this.instQuery = '';
        }
        this.emitEntries(list);
      },
      addNewEntry(institutionValue, numberValue) {
        let institution = String(institutionValue === undefined || institutionValue === null ? '' : institutionValue).trim();
        const number = String(numberValue === undefined || numberValue === null ? '' : numberValue).trim();
        if (!institution && !number) return;
        const rec = this.resolveInst(institution);
        if (rec && rec.id !== undefined && rec.id !== null) institution = String(rec.id).trim();
        const list = this.copyEntries();
        list.push({ institution: institution, number: number });
        this.emitEntries(list);
        this.newInst = '';
        this.newNumber = '';
        this.newPickerOpen = false;
      },
      pickNewInstitution(inst) {
        if (!inst || inst.id === undefined || inst.id === null) return;
        this.addNewEntry(String(inst.id), this.newNumber);
      },
      pickNewPersonal() {
        this.addNewEntry(this.newInst, this.newNumber);
      },
      addNewFromInputs() {
        const raw = String(this.newInst || '').trim();
        const num = String(this.newNumber || '').trim();
        if (!raw && !num) return;
        const rec = this.resolveInst(raw);
        this.addNewEntry(rec && rec.id !== undefined && rec.id !== null ? String(rec.id) : raw, num);
      },
      onNewInstFocus() { this.newPickerOpen = true; },
      onNewInstInput() { this.newPickerOpen = true; },
      onNewBlur() {
        const self = this;
        setTimeout(function () { self.newPickerOpen = false; }, 150);
      }
    },
    template: `
      <div class="voucher-field">
        <div v-if="entries.length" class="voucher-entries">
          <div class="voucher-entry-node" v-for="(entry, idx) in entries" :key="idx">
            <button type="button" class="voucher-node-remove voucher-entry-remove" @click="removeEntry(idx)" :title="$root.L('移除', 'Remove')">×</button>
            <div class="voucher-institution-node">
              <div class="curation-taxon-picker voucher-inst-picker">
                <input
                  class="input curation-input voucher-inst-input"
                  type="text"
                  autocomplete="off"
                  :value="activeIdx === idx ? instQuery : rowInstLabel(entry)"
                  :title="entry.institution && instInfo(entry.institution).known ? ('INSTid: ' + instInfo(entry.institution).id) : ''"
                  :placeholder="$root.L('机构缩写或名称（如 IZ CAS），或个人收藏名称', 'Institution abbreviation/name (e.g. IZ CAS) or personal collection label')"
                  @focus="openRowPicker(idx)"
                  @input="onRowInstInput(idx, $event)"
                  @change="onRowInstCommit(idx, $event)"
                  @keydown.enter.prevent="$event.target.blur()"
                  @blur="onRowInstBlur(idx)"
                >
                <div v-if="activeIdx === idx" class="curation-taxon-menu" role="listbox">
                  <button type="button" class="curation-taxon-option" v-for="inst in rowInstMatches" :key="inst.id" @pointerdown.prevent="pickRowInstitution(idx, inst)" @keydown.enter.prevent="pickRowInstitution(idx, inst)" @keydown.space.prevent="pickRowInstitution(idx, inst)">
                    <span class="curation-taxon-name">{{ inst.abbreviation || inst.name || inst.id }}</span><span v-if="inst.name" class="curation-taxon-zh"> · {{ inst.name }}</span>
                    <span class="curation-taxon-meta">{{ [inst.id, inst.name_en, inst.kind === 'personal' ? $root.L('个人收藏', 'Personal collection') : $root.L('正规机构', 'Institution'), (inst.aliases || []).join('; ')].filter(Boolean).join(' · ') }}</span>
                  </button>
                  <button type="button" class="curation-taxon-option" v-if="instQuery.trim()" @pointerdown.prevent="pickRowPersonal(idx)" @keydown.enter.prevent="pickRowPersonal(idx)" @keydown.space.prevent="pickRowPersonal(idx)">
                    <span class="curation-taxon-name">+ {{ $root.L('作为未登记机构 / 个人收藏', 'Use as unregistered institution / personal collection') }}: {{ instQuery.trim() }}</span>
                  </button>
                  <div v-if="rowInstMatches.length === 0 && !instQuery.trim()" class="curation-taxon-empty">{{ $root.L('尚未登记机构；可在「收藏机构」标签页增删机构。', 'No institutions registered yet; manage them in the Institutions tab.') }}</div>
                </div>
              </div>
              <div class="voucher-inst-resolved">
                <template v-if="entry.institution">
                  <template v-if="instInfo(entry.institution).known">
                    <span class="voucher-inst-abbr" :title="'INSTid: ' + instInfo(entry.institution).id">{{ instInfo(entry.institution).abbreviation }}</span>
                    <span class="voucher-inst-name">{{ instInfo(entry.institution).name || instInfo(entry.institution).name_en }}</span>
                    <span class="tag sm">{{ instInfo(entry.institution).kind === 'personal' ? $root.L('个人收藏', 'Personal collection') : $root.L('正规机构', 'Institution') }}</span>
                  </template>
                  <template v-else>
                    <span class="voucher-inst-personal">{{ entry.institution }}</span>
                    <span class="tag sm">{{ $root.L('未登记机构 / 个人收藏', 'Unregistered / personal collection') }}</span>
                  </template>
                </template>
                <span v-else class="form-hint">{{ $root.L('未设置机构（按未登记 / 个人收藏处理）', 'No institution (treated as unregistered / personal collection)') }}</span>
              </div>
              <div class="voucher-number-node">
                <input
                  class="input curation-input voucher-number-input"
                  type="text"
                  :value="entry.number"
                  :placeholder="$root.L('编号 / 标本号，例如 XXXXX', 'Number / catalog no., e.g. XXXXX')"
                  @change="onRowNumberChange(idx, $event)"
                  @keydown.enter.prevent="$event.target.blur()"
                >
              </div>
            </div>
          </div>
        </div>
        <p v-else class="form-hint">{{ $root.L('暂无凭证标本条目；可添加正规机构馆藏或个人收藏。', 'No voucher entries yet; add a formal institution voucher or a personal collection.') }}</p>
        <div class="voucher-add-form">
          <div class="curation-taxon-picker voucher-new-inst-picker">
            <input
              class="input curation-input"
              type="text"
              v-model="newInst"
              autocomplete="off"
              :placeholder="$root.L('搜索/输入机构缩写（如 IZ CAS）或个人收藏名称', 'Search/type institution abbreviation (e.g. IZ CAS) or personal collection label')"
              @focus="onNewInstFocus"
              @input="onNewInstInput"
              @keydown.enter.prevent="addNewFromInputs"
              @keydown.esc="newPickerOpen = false"
              @blur="onNewBlur"
            >
            <div v-if="newPickerOpen" class="curation-taxon-menu" role="listbox">
              <button type="button" class="curation-taxon-option" v-for="inst in newInstMatches" :key="inst.id" @pointerdown.prevent="pickNewInstitution(inst)" @keydown.enter.prevent="pickNewInstitution(inst)" @keydown.space.prevent="pickNewInstitution(inst)">
                <span class="curation-taxon-name">{{ inst.abbreviation || inst.name || inst.id }}</span><span v-if="inst.name" class="curation-taxon-zh"> · {{ inst.name }}</span>
                <span class="curation-taxon-meta">{{ [inst.id, inst.name_en, inst.kind === 'personal' ? $root.L('个人收藏', 'Personal collection') : $root.L('正规机构', 'Institution'), (inst.aliases || []).join('; ')].filter(Boolean).join(' · ') }}</span>
              </button>
              <button type="button" class="curation-taxon-option" v-if="newInst.trim()" @pointerdown.prevent="pickNewPersonal" @keydown.enter.prevent="pickNewPersonal" @keydown.space.prevent="pickNewPersonal">
                <span class="curation-taxon-name">+ {{ $root.L('作为未登记机构 / 个人收藏添加', 'Add as unregistered institution / personal collection') }}: {{ newInst.trim() }}</span>
              </button>
              <div v-if="newInstMatches.length === 0 && !newInst.trim()" class="curation-taxon-empty">{{ $root.L('尚未登记机构；可在「收藏机构」标签页增删机构。', 'No institutions registered yet; manage them in the Institutions tab.') }}</div>
            </div>
          </div>
          <input
            class="input curation-input voucher-new-number"
            type="text"
            v-model="newNumber"
            :placeholder="$root.L('编号 / 标本号', 'Number / catalog no.')"
            @keydown.enter.prevent="addNewFromInputs"
            @focus="newPickerOpen = false"
          >
          <button type="button" class="btn btn-ghost btn-sm voucher-add-btn" @click="addNewFromInputs">+ {{ $root.L('添加凭证条目', 'Add voucher entry') }}</button>
        </div>
        <p class="form-hint">{{ $root.L('每个凭证条目包含机构（主要缩写或未登记的个人收藏）与编号；机构在「收藏机构」标签页登记/增删，未登记名称会作为个人收藏保留。TSV 可写 IZ CAS XXXXX；多个条目用 ; 分隔；个人收藏可写 标签: 编号。', 'Each voucher contains an institution (primary abbreviation or unregistered personal collection) and a number. Manage institutions in the Institutions tab; unregistered labels are kept as personal collections. TSV format: IZ CAS XXXXX; separate entries with ; and use label: number for personal collections.') }}</p>
      </div>
    `
  };

  const VoucherDisplay = {
    name: 'CurationVoucherDisplay',
    props: { value: { type: [Array, String, Object], default: () => [] } },
    computed: {
      entries() {
        return typeof this.$root.parseVoucherEntries === 'function'
          ? this.$root.parseVoucherEntries(this.value)
          : [];
      }
    },
    methods: {
      instInfo(value) {
        return typeof this.$root.voucherInstitutionInfo === 'function'
          ? this.$root.voucherInstitutionInfo(value)
          : { known: false, id: String(value || ''), abbreviation: '', name: '', name_en: '', kind: 'personal' };
      }
    },
    template: `
      <div class="voucher-display-list">
        <div class="voucher-entry-node voucher-entry-display" v-for="(entry, idx) in entries" :key="idx">
          <div class="voucher-institution-node">
            <template v-if="instInfo(entry.institution).known">
              <span class="voucher-inst-abbr" :title="'INSTid: ' + instInfo(entry.institution).id">{{ instInfo(entry.institution).abbreviation }}</span>
              <span class="voucher-inst-name">{{ instInfo(entry.institution).name || instInfo(entry.institution).name_en }}</span>
            </template>
            <template v-else>
              <span v-if="entry.institution" class="voucher-inst-personal">{{ entry.institution }}</span>
              <span v-if="entry.institution" class="tag sm">{{ $root.L('未登记机构 / 个人收藏', 'Unregistered / personal collection') }}</span>
              <span v-else class="voucher-inst-personal">{{ $root.L('未登记机构 / 个人收藏', 'Unregistered / personal collection') }}</span>
            </template>
            <div class="voucher-number-node">
              <span class="voucher-number-value">{{ entry.number || '—' }}</span>
            </div>
          </div>
        </div>
      </div>
    `
  };

  const CreateTrigger = {
    name: 'CurationCreateTrigger',
    props: { defaultDataset: { type: String, default: '' } },
    computed: {
      mode() { return this.$root.curationMode; },
      createdCount() { return Object.keys((this.$root.curationOverlay && this.$root.curationOverlay.creations) || {}).length; }
    },
    methods: {
      open() {
        const tab = this.$root.activeTab;
        let hint = '';
        if (tab === 'taxonomy') hint = 'taxonomy';
        else if (tab === 'samples') hint = 'sample';
        else if (tab === 'taxonomists') hint = 'taxonomist';
        else if (tab === 'institutions') hint = 'institution';
        else if (tab === 'molecular') hint = 'molecular';
        else if (tab === 'literature' || tab === 'links') hint = 'literature';
        else if (this.defaultDataset) hint = this.defaultDataset;
        this.$root.openCurationCreate(hint);
      }
    },
    template: `
      <button v-if="mode === 'maintain'" type="button" class="curation-create-trigger" @click.stop="open">
        <span class="curation-create-icon">+</span>
        <span class="curation-create-text">
          <strong>{{ $root.L('创建全新条目', 'Create new entry') }}</strong>
          <span>{{ $root.L('LITid · TAXid · SMPid · Molecular Resource · AUTHid · INSTid', 'LITid · TAXid · SMPid · Molecular Resource · AUTHid · INSTid') }}</span>
        </span>
        <span v-if="createdCount" class="tag sm accent">{{ createdCount }}</span>
      </button>
    `
  };

  const CreateModal = {
    name: 'CurationCreateModal',
    components: Object.assign({ 'author-field': AuthorField, 'voucher-field': VoucherField, 'dms-coordinate': DmsCoordinate, 'sample-ref-picker': SampleRefPicker, 'sample-copy-field': SampleCopyField, 'insdc-accession-field': InsdcAccessionField }, PhotoField ? { 'photo-field': PhotoField } : {}),
    data() {
      return {
        dataset: 'literature',
        recordId: '',
        form: {},
        error: '',
        taxonQuery: '',
        taxonPickerOpen: false,
        taxonPickerField: '',
        litQuery: '',
        litPickerOpen: false,
        tsvPreview: null,
        tsvImporting: false,
        datasetOptions: [
          { value: 'literature', zh: '文献 LITid', en: 'Literature LITid' },
          { value: 'taxonomy', zh: '分类 TAXid', en: 'Taxonomy TAXid' },
          { value: 'sample', zh: '样本 SMPid', en: 'Specimen SMPid' },
          { value: 'molecular', zh: '分子资源 Molecular Resource', en: 'Molecular Resource' },
          { value: 'taxonomist', zh: '分类学家 AUTHid', en: 'Taxonomist AUTHid' },
          { value: 'institution', zh: '收藏机构 INSTid', en: 'Institution INSTid' }
        ]
      };
    },
    computed: {
      open() { return !!this.$root.curationCreateOpen; },
      fields() {
        const all = this.$root.curationFields(this.dataset) || [];
        return all.filter((field) => this.$root.curationFieldVisible(field, this.form));
      },
      taxonCatalog() {
        if (typeof this.$root.curationTaxonList === 'function') return this.$root.curationTaxonList();
        const list = this.$root.taxonomy;
        return Array.isArray(list) ? list : [];
      },
      litCatalog() {
        const list = this.$root.literature;
        return Array.isArray(list) ? list : [];
      },
      sampleCatalog() {
        if (typeof this.$root.curationSampleList === 'function') return this.$root.curationSampleList();
        return Array.isArray(this.$root.samples) ? this.$root.samples : [];
      },
      institutionCatalog() {
        if (typeof this.$root.curationInstitutionList === 'function') return this.$root.curationInstitutionList();
        return Array.isArray(this.$root.institutions) ? this.$root.institutions : [];
      },
      commonRecordDisplayName() {
        if (!this.form || !isTaxonomyExtensionType(this.form.type)) return '';
        const target = this.$root.curationTaxonById(this.form.inherited_tax_id);
        return target ? this.$root.taxonomyDisplayName(target) : '';
      },
      taxonomyDerivedName() {
        if (!this.form || ['common record', 're-description', 'new synonym'].indexOf(String(this.form.type || '')) === -1) return '';
        return this.$root.taxonomyDisplayName(this.form);
      },
      taxonomyDerivedLevel() {
        if (!this.form || String(this.form.type || '') !== 're-description') return '';
        const target = this.$root.curationTaxonById(this.form.inherited_tax_id);
        return target ? this.$root.taxonomyDisplayLevel(target) : '';
      },
      taxonMatches() {
        const q = String(this.taxonQuery || '').trim().toLowerCase();
        let list = this.taxonCatalog.slice();
        const formType = String((this.form && this.form.type) || '');
        if (this.taxonPickerField === 'inherited_tax_id') {
          list = list.filter((t) => formType === 'new synonym' ? this.$root.isNameBearingTaxon(t) : this.$root.isInheritableTaxon(t));
        } else if (this.taxonPickerField === 'valid_tax_id' && formType === 'new synonym') {
          list = list.filter((t) => this.$root.isNameBearingTaxon(t) && String(t.id) !== String(this.recordId || ''));
        }
        if (q) {
          list = list.filter((t) => this.$root.taxonomyPickerMatchesQuery(t, q));
        }
        list = list.slice().sort((a, b) => String(this.$root.taxonomyDisplayName(a) || '').localeCompare(String(this.$root.taxonomyDisplayName(b) || '')));
        return list.slice(0, 40);
      },
      litMatches() {
        const q = String(this.litQuery || '').trim().toLowerCase();
        let list = this.litCatalog.slice();
        if (q) {
          list = list.filter((l) => [l.id, l.title, this.$root.authorDisplay(l.authors), l.authors, l.journal, l.year, l.doi].join(' ').toLowerCase().includes(q));
        }
        list = list.slice().sort((a, b) => String(b.year || '').localeCompare(String(a.year || '')) || String(a.title || '').localeCompare(String(b.title || '')));
        return list.slice(0, 40);
      },
      dupSuggestions() {
        if (this.dataset !== 'taxonomy' || !this.form.lit_id) return [];
        return this.$root.similarTaxaUnderLit(this.form.name || '', this.form.lit_id, '');
      },
      createdList() {
        return typeof this.$root.curationCreationList === 'function' ? this.$root.curationCreationList() : [];
      },
      tsvAnalysis() {
        if (!this.tsvPreview) return { dataset: '', columns: [], customColumns: [], rows: [], validCount: 0, warningRowCount: 0 };
        const p = this.tsvPreview;
        return this.$root.analyzeCurationTsv(p.dataset, p.headers, p.rows);
      },
      tsvWarningList() {
        const list = [];
        const analysis = this.tsvAnalysis;
        (analysis.rows || []).forEach((row) => {
          Object.keys(row.warnings || {}).forEach((col) => {
            list.push({ key: row.index + ':' + col, row: row.index + 1, col: col, message: row.warnings[col] });
          });
        });
        return list.slice(0, 60);
      }
    },
    watch: {
      open(val) {
        if (val) {
          this.tsvPreview = null;
          this.tsvImporting = false;
          const hint = this.$root.curationCreateDataset || '';
          this.initForm(CREATE_DATASETS.indexOf(hint) !== -1 ? hint : this.hintDataset());
        }
      },
      'form.country'(val) {
        if (this.dataset === 'sample' && val !== 'China' && this.form && this.form.province) {
          this.form.province = '';
        }
      },
      'form.type'(val) {
        if (!this.form) return;
        if (val === 'common record') this.form.name = '';
        if (isTaxonomyExtensionType(val)) this.form.name = '';
        if (val === 're-description') this.form.level = '';
        if (val === 'new synonym') {
          TAXONOMY_NEW_SYNONYM_DISABLED_FIELDS.forEach((key) => { this.form[key] = ''; });
        } else if (this.form.valid_tax_id) {
          this.form.valid_tax_id = '';
        }
      }
    },
    methods: {
      hintDataset() {
        const tab = this.$root.activeTab;
        if (tab === 'taxonomy') return 'taxonomy';
        if (tab === 'samples') return 'sample';
        if (tab === 'taxonomists') return 'taxonomist';
        if (tab === 'institutions') return 'institution';
        if (tab === 'molecular') return 'molecular';
        if (tab === 'literature' || tab === 'links') return 'literature';
        return 'literature';
      },
      initForm(dataset) {
        if (CREATE_DATASETS.indexOf(dataset) === -1) dataset = 'literature';
        this.dataset = dataset;
        this.error = '';
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
        this.taxonPickerField = '';
        this.litQuery = '';
        this.litPickerOpen = false;
        this.recordId = this.$root.generateCurationId(dataset);
        this.form = this.$root.curationBlankRecord(dataset);
        if (typeof this.$root.ensureCurationDatasetReady === 'function') this.$root.ensureCurationDatasetReady(dataset);
        const si = this.$root.selected_item;
        const st = this.$root.selected_item_type;
        if ((dataset === 'taxonomy' || dataset === 'molecular') && st === 'literature' && si && si.id) {
          this.form.lit_id = String(si.id);
        }
        if (dataset === 'sample' && st === 'taxonomy' && si && si.id) {
          this.form.tax_id = String(si.id);
        }
        if (dataset === 'molecular' && st === 'sample' && si && si.id) {
          this.form.smp_ids = [String(si.id)];
        }
      },
      switchDataset(dataset) {
        this.tsvPreview = null;
        this.initForm(dataset);
        this.$root.curationCreateDataset = dataset;
      },
      close() { this.$root.closeCurationCreate(); },
      onFieldPaste(field, event) {
        if (!field || field.key !== 'zoobank' || !window.DctmZoobank) return;
        if (this.$root.curationFieldDisabled(this.dataset, field, this.form)) return;
        const text = event && event.clipboardData ? event.clipboardData.getData('text') : '';
        if (!text || !window.DctmZoobank.isUrlLike(text)) return;
        event.preventDefault();
        this.$root.notifyCuration(this.$root.L('正在从 ZooBank 链接提取 LSID…', 'Resolving ZooBank LSID from URL…'));
        window.DctmZoobank.resolve(text).then((res) => {
          if (!res || !res.lsid) throw new Error('empty LSID');
          this.form[field.key] = res.lsid;
          this.$root.notifyCuration(this.$root.L('已提取 ZooBank LSID：', 'ZooBank LSID extracted: ') + res.lsid);
        }).catch((err) => {
          this.$root.notifyCuration(this.$root.L('ZooBank LSID 解析失败：', 'Failed to resolve ZooBank LSID: ') + (err && err.message ? err.message : String(err)));
        });
      },
      downloadTemplate() {
        this.$root.downloadCurationTsvTemplate(this.dataset);
      },
      triggerTsvUpload() {
        if (this.$refs.tsvFileInput) this.$refs.tsvFileInput.click();
      },
      async onTsvFileChange(event) {
        const input = event.target;
        const file = input.files && input.files[0];
        if (!file) return;
        try {
          await this.$root.ensureCurationDatasetReady(this.dataset);
          const buffer = await file.arrayBuffer();
          let text = '';
          try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
          } catch (e) {
            text = new TextDecoder('gb18030').decode(buffer);
          }
          const parsed = this.$root.parseCurationTsvText(this.dataset, text);
          if (!parsed.ok) {
            this.error = parsed.error;
            this.tsvPreview = null;
            return;
          }
          this.error = '';
          this.tsvPreview = {
            dataset: this.dataset,
            fileName: file.name,
            headers: parsed.headers,
            rows: parsed.rows
          };
        } catch (e) {
          this.error = this.$root.L('读取 TSV 失败：', 'Could not read TSV: ') + (e && e.message ? e.message : e);
          this.tsvPreview = null;
        } finally {
          input.value = '';
        }
      },
      clearTsvPreview() {
        this.tsvPreview = null;
        this.error = '';
      },
      tsvCellValue(row, col) {
        const v = row.values && row.values[col];
        return v === undefined || v === null ? '' : v;
      },
      onTsvCellInput(row, col, event) {
        if (!this.tsvPreview) return;
        const original = this.tsvPreview.rows[row.index];
        if (!original) return;
        if (!original.values) original.values = {};
        original.values[col] = event.target.value;
      },
      warningSummary(row) {
        return Object.keys(row.warnings || {}).map((k) => k + ': ' + row.warnings[k]).join(';\n');
      },
      async importTsv() {
        if (!this.tsvPreview || this.tsvImporting) return;
        const analysis = this.tsvAnalysis;
        if (!analysis.validCount) return;
        this.tsvImporting = true;
        this.error = '';
        try {
          await this.$root.ensureCurationDatasetReady(this.tsvPreview.dataset);
          const result = this.$root.importCurationTsvBatch(this.tsvPreview.dataset, this.tsvAnalysis);
          if (!result || !result.ok) {
            this.error = (result && result.error) || this.$root.L('导入失败', 'Import failed');
            return;
          }
          const remaining = this.tsvPreview.rows.filter((row, idx) => {
            const analyzed = this.tsvAnalysis.rows.find((r) => r.index === idx);
            return analyzed && !analyzed.valid;
          });
          const parts = [];
          if (result.created && result.created.length) parts.push(this.$root.L('新增 ' + result.created.length, 'created ' + result.created.length));
          if (result.updated && result.updated.length) parts.push(this.$root.L('更新 ' + result.updated.length, 'updated ' + result.updated.length));
          this.$root.notifyCuration(this.$root.L('批量导入完成：', 'Batch import complete: ') + parts.join(' / '));
          if (!remaining.length) {
            this.close();
          } else {
            this.tsvPreview.rows = remaining;
          }
        } catch (e) {
          this.error = this.$root.L('导入失败：', 'Import failed: ') + (e && e.message ? e.message : e);
        } finally {
          this.tsvImporting = false;
        }
      },
      listInputValue(field) {
        const v = this.form ? this.form[field.key] : '';
        return this.$root.joinListFieldValue(field, v);
      },
      onListInput(field, event) {
        this.form[field.key] = this.$root.splitListFieldValue(field, event.target.value);
      },
      onAccessionChange(field, value) {
        this.form[field.key] = value;
      },
      onInsdcTitleApply(title) {
        if (!title) return;
        this.form.title = title;
      },
      applySampleCopy(source) {
        if (!source || !source.id || this.dataset !== 'sample') return;
        const values = typeof MolecularTools.sampleCopyValues === 'function'
          ? MolecularTools.sampleCopyValues(source)
          : {};
        const schema = this.$root.curationFields('sample') || [];
        schema.forEach((field) => {
          if (!field || !field.key || !Object.prototype.hasOwnProperty.call(values, field.key)) return;
          let value = clone(values[field.key]);
          if (field.type === 'photos') value = normalizePhotoFieldValue(value);
          else if (field.type === 'voucher') value = this.$root.parseVoucherEntries ? this.$root.parseVoucherEntries(value) : value;
          else if (field.type === 'number') {
            if (value === '' || value === null || value === undefined) value = '';
            else {
              const n = Number(value);
              if (!Number.isNaN(n)) value = n;
            }
          }
          this.form[field.key] = value;
        });
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
        this.taxonPickerField = '';
      },
      formTaxonFor(field) {
        const value = String((this.form && this.form[field.key]) || '').trim();
        if (!value) return null;
        if (typeof this.$root.curationTaxonById === 'function') {
          const hit = this.$root.curationTaxonById(value);
          if (hit) return hit;
        }
        if (this.$root.taxaById && this.$root.taxaById[value]) return this.$root.taxaById[value];
        return this.taxonCatalog.find((t) => String(t.id) === value) || null;
      },
      formLitFor(field) {
        const value = String((this.form && this.form[field.key]) || '').trim();
        if (!value) return null;
        if (this.$root.litById && this.$root.litById[value]) return this.$root.litById[value];
        return this.litCatalog.find((l) => String(l.id) === value) || null;
      },
      openTaxonPicker(field) {
        this.taxonPickerField = field ? field.key : '';
        this.taxonPickerOpen = true;
      },
      onTaxonQueryInput(field) {
        this.taxonPickerField = field ? field.key : '';
        this.taxonPickerOpen = true;
      },
      closeTaxonPicker() { this.taxonPickerOpen = false; this.taxonPickerField = ''; },
      onTaxonBlur() {
        const self = this;
        setTimeout(function () {
          const active = document.activeElement;
          if (active && active.closest && active.closest('.curation-taxon-picker')) return;
          self.taxonPickerOpen = false; self.taxonPickerField = ''; self.taxonQuery = '';
        }, 150);
      },
      selectFormTaxon(field, taxon) {
        if (!field || !taxon || !taxon.id) return;
        const formType = String((this.form && this.form.type) || '');
        if (field.key === 'inherited_tax_id') {
          if (formType === 'new synonym') {
            if (!this.$root.isNameBearingTaxon(taxon)) {
              this.$root.notifyCuration(this.$root.L('旧名 TAXid 不能是 common record / re-description / new synonym / 行为记录', 'Old-name TAXid cannot be a common record, re-description, new synonym, or action record'));
              return;
            }
          } else if (!this.$root.isInheritableTaxon(taxon)) {
            this.$root.notifyCuration(this.$root.L('被继承的 TAXid 类型必须为 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）', 'Inherited TAXid must be new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)'));
            return;
          }
        } else if (field.key === 'valid_tax_id' && formType === 'new synonym' && !this.$root.isNameBearingTaxon(taxon)) {
          this.$root.notifyCuration(this.$root.L('指定的新分类不能是 common record / re-description / new synonym / 行为记录', 'Designated new taxon cannot be a common record, re-description, new synonym, or action record'));
          return;
        }
        this.form[field.key] = taxon.id;
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
        this.taxonPickerField = '';
      },
      openLitPicker() { this.litPickerOpen = true; },
      onLitQueryInput() { this.litPickerOpen = true; },
      closeLitPicker() { this.litPickerOpen = false; },
      onLitBlur() {
        const self = this;
        setTimeout(function () {
          const active = document.activeElement;
          if (active && active.closest && active.closest('.curation-taxon-picker')) return;
          self.litPickerOpen = false; self.litQuery = '';
        }, 150);
      },
      selectFormLit(field, lit) {
        if (!field || !lit || !lit.id) return;
        this.form[field.key] = lit.id;
        this.litQuery = '';
        this.litPickerOpen = false;
      },
      goEditSuggestion(taxon) {
        if (!taxon || !taxon.id) return;
        this.close();
        this.$root.goToCurationEntry('taxonomy', taxon.id);
      },
      async submit() {
        this.error = '';
        if (typeof this.$root.ensureCurationDatasetReady === 'function') {
          await this.$root.ensureCurationDatasetReady(this.dataset);
        }
        const rec = clone(this.form || {});
        rec.id = String(this.recordId || '').trim();
        this.fields.forEach((field) => {
          let val = rec[field.key];
          if (field.type === 'number') {
            if (val === '' || val === null || val === undefined) val = '';
            else {
              const n = Number(val);
              if (!Number.isNaN(n)) val = n;
            }
          } else if (field.type === 'list' && !Array.isArray(val)) {
            val = this.$root.splitListFieldValue(field, val);
          } else if (field.type === 'photos') {
            val = normalizePhotoFieldValue(val);
          } else if (field.type === 'authors') {
            val = this.$root.joinAuthorsField(this.$root.parseAuthorsField(val));
          } else if (field.type === 'voucher') {
            val = this.$root.parseVoucherEntries(val);
          } else if (field.type === 'boolean') {
            val = val === true || val === 'true';
          } else if (typeof val === 'string') {
            val = val.trim();
          }
          rec[field.key] = val;
        });
        const result = this.$root.createCurationEntry(this.dataset, rec);
        if (!result || !result.ok) {
          this.error = (result && result.error) || this.$root.L('创建失败', 'Could not create entry');
          return;
        }
        if (typeof this.$root.persistCurationOverlayNow === 'function') {
          try { await this.$root.persistCurationOverlayNow(); } catch (e) { /* ignore */ }
        }
        this.$root.notifyCuration(this.$root.L('已在本机新建条目：' + result.id, 'Created local entry: ' + result.id));
        this.close();
        this.$nextTick(() => {
          this.$root.goToCurationEntry(this.dataset, result.id);
        });
      },
      openCreated(item) {
        if (!item) return;
        this.close();
        this.$root.goToCurationEntry(item.dataset, item.id);
      },
      removeCreated(item) {
        if (!item) return;
        const ok = window.confirm(this.$root.L('确定删除本机新建条目 ' + item.id + ' 及其本机修改？', 'Delete local new entry ' + item.id + ' and its local edits?'));
        if (!ok) return;
        this.$root.deleteCurationEntry(item.dataset, item.id);
      }
    },
    template: `
      <teleport to="body">
        <div v-if="open" class="modal-backdrop curation-create-backdrop" @click.self="close">
          <div class="modal-panel curation-create-panel" :class="{ 'curation-create-wide': !!tsvPreview }" role="dialog" aria-modal="true">
            <div class="modal-head">
              <h2>{{ $root.L('创建全新条目', 'Create new entry') }}</h2>
              <button type="button" class="modal-close" @click="close" aria-label="Close">×</button>
            </div>
            <div class="modal-body">
              <div class="curation-create-types" role="tablist">
                <button
                  type="button"
                  v-for="opt in datasetOptions"
                  :key="opt.value"
                  class="curation-create-type-btn"
                  :class="{ active: dataset === opt.value }"
                  @click="switchDataset(opt.value)"
                >{{ $root.L(opt.zh, opt.en) }}</button>
              </div>
              <div class="curation-tsv-bar">
                <button type="button" class="btn btn-ghost btn-sm" @click="downloadTemplate">{{ $root.L('下载模板', 'Download template') }} ({{ $root.datasetLabel(dataset) }})</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="triggerTsvUpload">{{ $root.L('上传模板', 'Upload template') }}</button>
                <input ref="tsvFileInput" type="file" accept=".tsv,.txt,.tab,text/tab-separated-values" class="sr-only" @change="onTsvFileChange">
                <span class="form-hint">{{ $root.L('TSV 表头使用字段名；额外列将作为自定义字段。模板首行含 sep=Tab 指令以兼容 Excel，上传时自动忽略', 'TSV headers use field keys; extra columns become custom fields. The template starts with a sep=Tab directive for Excel; uploads ignore it') }}</span>
              </div>
              <p v-if="error" class="curation-add-error">{{ error }}</p>

              <div v-if="tsvPreview" class="curation-tsv-preview">
                <div class="curation-tsv-head">
                  <div class="curation-tsv-file">
                    <strong>{{ tsvPreview.fileName }}</strong>
                    <span class="tag sm">{{ $root.datasetLabel(tsvPreview.dataset) }}</span>
                    <span class="tag sm">{{ tsvAnalysis.rows.length }} {{ $root.L('行', 'rows') }}</span>
                    <span class="tag sm">{{ $root.L('有效', 'Valid') }} {{ tsvAnalysis.validCount }}</span>
                    <span v-if="tsvAnalysis.warningRowCount" class="tag sm accent">{{ $root.L('待修正', 'Needs fixes') }} {{ tsvAnalysis.warningRowCount }}</span>
                  </div>
                  <div class="curation-tsv-head-actions">
                    <button type="button" class="btn btn-ghost btn-sm" @click="triggerTsvUpload">{{ $root.L('重新上传', 'Upload another') }}</button>
                    <button type="button" class="btn btn-ghost btn-sm" @click="clearTsvPreview">{{ $root.L('返回手动填写', 'Back to form') }}</button>
                  </div>
                </div>
                <div class="curation-tsv-table-wrap">
                  <table class="curation-tsv-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th v-for="col in tsvAnalysis.columns" :key="col">{{ col }}<span v-if="col === 'id'" class="curation-tsv-col-hint">{{ $root.L('留空自动分配', 'blank = auto') }}</span></th>
                        <th>{{ $root.L('状态', 'Status') }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="row in tsvAnalysis.rows" :key="row.index" :class="{ 'curation-tsv-row-invalid': !row.valid, 'curation-tsv-row-existing': row.mode === 'existing' }">
                        <td>{{ row.index + 1 }}</td>
                        <td v-for="col in tsvAnalysis.columns" :key="col" :class="{ 'curation-tsv-cell-invalid': !!row.warnings[col] }" :title="row.warnings[col] || ''">
                          <input
                            class="curation-tsv-cell-input"
                            type="text"
                            :value="tsvCellValue(row, col)"
                            :placeholder="col === 'id' ? (row.autoId || '') : ''"
                            @input="onTsvCellInput(row, col, $event)"
                          >
                        </td>
                        <td class="curation-tsv-status">
                          <span v-if="row.warningsCount" class="tag sm curation-tsv-warn-tag" :title="warningSummary(row)">⚠ {{ row.warningsCount }}</span>
                          <span v-else class="tag sm">{{ row.mode === 'existing' ? $root.L('更新', 'Update') : $root.L('新增', 'New') }}</span>
                          <div v-if="row.mode === 'existing'" class="curation-tsv-row-note">{{ $root.L('已有 ID', 'existing ID') }}</div>
                          <div v-else-if="!row.rawId" class="curation-tsv-row-note">{{ $root.L('自动 ID', 'auto ID') }}</div>
                          <div v-else class="curation-tsv-row-note">{{ $root.L('临时 ID', 'temp ID') }}</div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div v-if="tsvWarningList.length" class="curation-tsv-warning-list">
                  <div class="curation-tsv-warning-title">{{ $root.L('校验警告（对应单元格已标黄，可直接在表格中修改）', 'Validation warnings (yellow cells; edit directly in the table)') }}</div>
                  <div class="curation-tsv-warning-row" v-for="w in tsvWarningList" :key="w.key">
                    <span class="curation-tsv-warning-pos">#{{ w.row }} · {{ w.col }}</span>
                    <span>{{ w.message }}</span>
                  </div>
                </div>
                <p class="form-hint">{{ $root.L('ID 可留空自动分配、使用带前缀的临时 ID（如 TAX-0001）或已有登记 ID；临时 ID 可直接用于关联字段，待另一批次创建后即建立关联。', 'ID may be blank (auto-assigned), a prefixed temporary ID (e.g. TAX-0001), or an existing registered ID. Temporary IDs can be used in reference fields and resolve once the target is created.') }}</p>
                <div class="curation-add-actions">
                  <button type="button" class="btn btn-primary" :disabled="tsvAnalysis.validCount === 0 || tsvImporting" @click="importTsv">{{ $root.L('导入有效条目', 'Import valid rows') }} ({{ tsvAnalysis.validCount }})</button>
                  <button type="button" class="btn btn-ghost" @click="clearTsvPreview">{{ $root.L('取消', 'Cancel') }}</button>
                </div>
              </div>

              <template v-else>
                <div v-if="dataset === 'sample'" class="curation-sample-copy-wrap">
                  <sample-copy-field
                    :samples="sampleCatalog"
                    :institutions="institutionCatalog"
                    :taxa="taxonCatalog"
                    :exclude-id="String(recordId || '')"
                    :lang="$root.lang"
                    input-class="input curation-input"
                    @apply="applySampleCopy"></sample-copy-field>
                </div>
                <div class="curation-create-grid">
                  <div class="curation-field full">
                    <div class="curation-field-label"><label>{{ $root.L('条目 ID', 'Entry ID') }}</label></div>
                    <div class="curation-create-id-row">
                      <input class="input curation-input" type="text" v-model="recordId" spellcheck="false" autocomplete="off">
                      <button type="button" class="btn btn-ghost btn-sm" @click="recordId = $root.generateCurationId(dataset)">{{ $root.L('重新生成', 'Regenerate') }}</button>
                    </div>
                  </div>
                  <div class="curation-field" v-for="field in fields" :key="field.key" :class="{ full: field.full, required: $root.curationFieldRequired(dataset, field, form) }">
                    <div class="curation-field-label">
                      <label>{{ $root.L(field.labelZh, field.labelEn) }}<span v-if="$root.curationFieldRequired(dataset, field, form)" class="curation-required-mark" :title="$root.L('必填', 'Required')">*</span></label>
                    </div>
                    <insdc-accession-field
                      v-if="dataset === 'molecular' && field.key === 'accession'"
                      :model-value="String(form[field.key] || '')"
                      :current-title="String(form.title || '')"
                      :lang="$root.lang"
                      :disabled="$root.curationFieldDisabled(dataset, field, form)"
                      input-class="input curation-input"
                      @update:model-value="form[field.key] = $event"
                      @apply-title="form.title = $event"
                    ></insdc-accession-field>
                    <sample-ref-picker
                      v-else-if="dataset === 'molecular' && field.key === 'smp_ids'"
                      :model-value="Array.isArray(form[field.key]) ? form[field.key] : []"
                      :samples="sampleCatalog"
                      :institutions="institutionCatalog"
                      :lang="$root.lang"
                      :disabled="$root.curationFieldDisabled(dataset, field, form)"
                      input-class="input curation-input"
                      @update:model-value="form[field.key] = $event"
                    ></sample-ref-picker>
                    <textarea v-else-if="field.type === 'textarea'" class="input curation-input" rows="2" v-model="form[field.key]" :placeholder="field.placeholder || ''" :disabled="$root.curationFieldDisabled(dataset, field, form)"></textarea>
                    <input v-else-if="dataset === 'taxonomy' && field.key === 'level' && form.type === 're-description'" class="input curation-input" type="text" :value="taxonomyDerivedLevel" disabled :placeholder="$root.L('继承自被继承 TAXid，仅显示', 'Inherited from TAXid (display only)')">
                    <select v-else-if="field.type === 'select'" class="input curation-input" v-model="form[field.key]" :disabled="$root.curationFieldDisabled(dataset, field, form)">
                      <option v-if="field.options.indexOf(form[field.key]) === -1" :value="form[field.key]">{{ form[field.key] ? $root.fieldOptionLabel(field, form[field.key]) + ' (' + $root.L('当前值', 'current') + ')' : $root.L('请选择...', 'Select...') }}</option>
                      <option v-for="opt in field.options" :key="opt" :value="opt">{{ $root.fieldOptionLabel(field, opt) }}</option>
                    </select>
                    <label v-else-if="field.type === 'boolean'" class="curation-create-check">
                      <input type="checkbox" v-model="form[field.key]"> {{ $root.L('是', 'Yes') }}
                    </label>
                    <div v-else-if="field.key === 'name' && dataset === 'taxonomy'" class="curation-name-field">
                      <template v-if="form.type === 'common record' || form.type === 're-description' || form.type === 'new synonym' || form.type === 'type species designation'">
                        <input class="input curation-input" type="text" :value="taxonomyDerivedName" disabled :placeholder="$root.L('从关联 TAXid 自动派生', 'Derived from linked TAXids')">
                        <p v-if="form.type === 'common record'" class="form-hint">{{ $root.L('common record 不保存名称，展示时直接使用继承 TAXid 的学名。', 'common record does not store a name; its displayed name is read from the inherited TAXid.') }}</p>
                        <p v-else-if="form.type === 're-description'" class="form-hint">{{ $root.L('re-description 不保存名称与级别（级别由继承 TAXid 派生并仅显示），必须关联重新描述文献的 LITid；描述可留空。', 're-description stores no name or level (level is display-only from the inherited TAXid), requires the re-description literature LITid; description may be empty.') }}</p>
                        <p v-else-if="form.type === 'new synonym'" class="form-hint">{{ $root.L('new synonym 不保存名称与级别，展示为「旧名 = 新名 (syn)」。', 'new synonym stores no name or level; displayed as old = new (syn).') }}</p>
                        <p v-else class="form-hint">{{ $root.L('type species designation 不保存名称与级别，展示为「属名 — 模式种：种名（后续指定）」。', 'type species designation stores no name or level; displayed as genus — type species (subsequent designation).') }}</p>
                      </template>
                      <template v-else>
                        <input class="input curation-input" type="text" v-model="form[field.key]" autocomplete="off">
                        <div v-if="dupSuggestions.length" class="curation-dup-suggest">
                          <div class="curation-dup-head">{{ $root.L('同一 LITid 下已有相似学名：', 'Similar names already registered under this LITid:') }}</div>
                          <div class="curation-dup-row" v-for="s in dupSuggestions" :key="s.id">
                            <span class="curation-dup-name">{{ s.name }}<span v-if="s.chinese_name"> · {{ s.chinese_name }}</span></span>
                            <button type="button" class="btn btn-ghost btn-sm curation-dup-edit" @click="goEditSuggestion(s)">{{ $root.L('转到 Edit', 'Go to Edit') }}</button>
                          </div>
                        </div>
                      </template>
                    </div>
                    <author-field v-else-if="field.type === 'authors'" :model-value="form[field.key]" @update:model-value="form[field.key] = $event"></author-field>
                    <voucher-field v-else-if="field.type === 'voucher'" :model-value="form[field.key]" @update:model-value="form[field.key] = $event"></voucher-field>
                    <div v-else-if="field.type === 'radio'" class="curation-radio-group" role="radiogroup">
                      <label v-for="opt in field.options" :key="opt" class="curation-radio-option" :class="{ active: form[field.key] === opt }">
                        <input type="radio" :name="'create-' + field.key" :value="opt" v-model="form[field.key]">
                        <span>{{ $root.fieldOptionLabel(field, opt) }}</span>
                      </label>
                    </div>
                    <photo-field v-else-if="field.type === 'photos'" :model-value="form[field.key]" :lang="$root.lang" :disabled="$root.curationFieldDisabled(dataset, field, form)" @update:model-value="form[field.key] = $event"></photo-field>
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
                        <button type="button" class="curation-taxon-option" v-for="l in litMatches" :key="l.id" @pointerdown.prevent="selectFormLit(field, l)" @keydown.enter.prevent="selectFormLit(field, l)" @keydown.space.prevent="selectFormLit(field, l)">
                          <span class="curation-lit-title">{{ l.title || l.id }}</span>
                          <span class="curation-taxon-meta">{{ [$root.authorDisplay(l.authors), l.journal, l.year, l.id].filter(Boolean).join(' · ') }}</span>
                        </button>
                        <div v-if="litMatches.length === 0" class="curation-taxon-empty">{{ $root.L('没有匹配的 LITid', 'No matching LITid') }}</div>
                      </div>
                      <div class="curation-taxon-current">
                        <template v-if="formLitFor(field)"><strong class="curation-lit-current-title">{{ formLitFor(field).title }}</strong> <span class="lit-id-code">{{ formLitFor(field).id }}</span></template>
                        <span v-else-if="form[field.key]" class="lit-id-code">{{ form[field.key] }}</span>
                        <span v-else class="form-hint">{{ $root.L('未设置', 'Not set') }}</span>
                      </div>
                    </div>
                    <div v-else-if="field.type === 'taxon_ref'" class="curation-taxon-picker">
                      <input
                        class="input curation-input"
                        type="text"
                        v-model="taxonQuery"
                        autocomplete="off"
                        @focus="openTaxonPicker(field)"
                        @input="onTaxonQueryInput(field)"
                        @keydown.esc="closeTaxonPicker"
                        @blur="onTaxonBlur"
                        :placeholder="field.key === 'inherited_tax_id' ? (form.type === 'type species designation' ? $root.L('搜索可继承的属级 TAXid（new taxon / new status / new nomen，Genus）...', 'Search inheritable genus-level TAXid (new taxon / new status / new nomen, Genus)...') : (form.type === 'new synonym' ? $root.L('搜索旧名 TAXid（可稍后补）...', 'Search old-name TAXid (can be linked later)...') : $root.L('搜索可继承的 TAXid（new taxon / new combination / new status / new nomen）...', 'Search inheritable TAXid (new taxon / new combination / new status / new nomen)...'))) : (field.key === 'type_species_id' ? $root.L('搜索模式种 TAXid（Species / Subspecies）...', 'Search type species TAXid (Species / Subspecies)...') : (field.key === 'valid_tax_id' && form.type === 'new synonym' ? $root.L('搜索指定的新分类 TAXid（不能是 common record / re-description / new synonym）...', 'Search designated new taxon TAXid (not common record / re-description / new synonym)...') : $root.L('输入学名 / 中文名 / TAXid 搜索并点选...', 'Type name / Chinese name / TAXid to search and select...')))"
                      >
                      <div v-if="taxonPickerOpen && taxonPickerField === field.key" class="curation-taxon-menu" role="listbox">
                        <button type="button" class="curation-taxon-option" v-for="t in taxonMatches" :key="t.id" @pointerdown.prevent="selectFormTaxon(field, t)" @keydown.enter.prevent="selectFormTaxon(field, t)" @keydown.space.prevent="selectFormTaxon(field, t)">
                          <span class="curation-taxon-name">{{ $root.taxonomyDisplayName(t) }}</span><span v-if="t.chinese_name" class="curation-taxon-zh"> · {{ t.chinese_name }}</span>
                          <span class="curation-taxon-meta">{{ t.type || t.level || '' }}<span v-if="t.family"> · {{ t.family }}</span> · {{ t.id }}</span>
                        </button>
                        <div v-if="taxonMatches.length === 0" class="curation-taxon-empty">{{ $root.L('没有匹配的 TAXid', 'No matching TAXid') }}</div>
                      </div>
                      <div class="curation-taxon-current">
                        <template v-if="formTaxonFor(field)"><strong>{{ $root.taxonomyDisplayName(formTaxonFor(field)) }}</strong> <span class="lit-id-code">{{ formTaxonFor(field).id }}</span></template>
                        <span v-else-if="form[field.key]" class="lit-id-code">{{ form[field.key] }}</span>
                        <span v-else class="form-hint">{{ $root.L('未设置', 'Not set') }}</span>
                      </div>
                    </div>
                    <textarea v-else-if="field.type === 'list' && field.multiline" class="input curation-input" rows="3" :value="listInputValue(field)" @input="onListInput(field, $event)" :placeholder="field.placeholder || $root.L('每行一个值', 'One value per line')" :disabled="$root.curationFieldDisabled(dataset, field, form)"></textarea>
                    <input v-else-if="field.type === 'list'" class="input curation-input" type="text" :value="listInputValue(field)" @input="onListInput(field, $event)" :placeholder="field.listSeparator === ';' ? $root.L('多个值用分号分隔', 'Semicolon separated values') : $root.L('多个值用逗号分隔', 'Comma separated values')" :disabled="$root.curationFieldDisabled(dataset, field, form)">
                    <dms-coordinate v-else-if="field.type === 'number' && dataset === 'sample' && (field.key === 'latitude' || field.key === 'longitude')" :model-value="form[field.key]" :coordinate="field.key" input-class="input curation-input" :placeholder="field.placeholder || ''" @update:model-value="form[field.key] = $event"></dms-coordinate>
                    <input v-else class="input curation-input" :type="field.type === 'number' ? 'number' : (field.type === 'url' ? 'url' : 'text')" :step="field.type === 'number' ? 'any' : null" v-model="form[field.key]" :placeholder="field.placeholder || ''" :disabled="$root.curationFieldDisabled(dataset, field, form)" @paste="onFieldPaste(field, $event)">
                    <p v-if="dataset === 'taxonomy' && field.key === 'type' && form.type === 'new synonym'" class="form-hint curation-field-hint">{{ $root.L('new synonym 记录一次异名行为：inherited_tax_id 为旧名 TAXid（可留空待补），valid_tax_id 为指定的新分类 TAXid；旧名 TAXid 补齐前禁止星标为 validated。', 'new synonym records one synonymy act: inherited_tax_id is the old-name TAXid (may be linked later), valid_tax_id is the designated new taxon TAXid; verification is blocked until the old TAXid is linked.') }}</p>
                    <p v-if="dataset === 'taxonomy' && field.key === 'type' && form.type === 'type species designation'" class="form-hint curation-field-hint">{{ $root.L('type species designation 记录后续模式种指定：继承属级 TAXid（new taxon / new status / new nomen，level 必须为 Genus），填写 type_species_id（Species 或 Subspecies）与文献 LITid；学名、中文名、级别、命名人等禁用。', 'type species designation records a subsequent designation: inherit a genus-level TAXid (new taxon / new status / new nomen, level Genus), provide type_species_id (Species or Subspecies) and lit_id; name, Chinese name, level and authority are disabled.') }}</p>
                    <p v-if="field.hintZh || field.hintEn" class="form-hint curation-field-hint">{{ $root.L(field.hintZh || field.hintEn, field.hintEn || field.hintZh) }}</p>
                  </div>
                </div>
                <div class="curation-add-actions">
                  <button type="button" class="btn btn-primary" @click="submit">{{ $root.L('创建条目', 'Create entry') }}</button>
                  <button type="button" class="btn btn-ghost" @click="close">{{ $root.L('取消', 'Cancel') }}</button>
                </div>
              </template>
              <details v-if="createdList.length" class="curation-create-existing">
                <summary>{{ $root.L('本机已创建条目', 'Locally created entries') }} ({{ createdList.length }})</summary>
                <div class="curation-existing-row" v-for="item in createdList" :key="item.key">
                  <span class="curation-existing-meta">{{ $root.datasetLabel(item.dataset) }} · {{ item.id }}</span>
                  <span class="curation-existing-label">{{ item.label }}</span>
                  <div class="curation-existing-actions">
                    <button type="button" class="btn btn-ghost btn-sm" @click="openCreated(item)">Edit</button>
                    <button type="button" class="btn btn-ghost btn-sm" @click="removeCreated(item)">{{ $root.L('删除', 'Delete') }}</button>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>
      </teleport>
    `
  };

  const Panel = {
    name: 'CurationPanel',
    components: Object.assign({ 'author-field': AuthorField, 'voucher-field': VoucherField, 'dms-coordinate': DmsCoordinate, 'sample-ref-picker': SampleRefPicker, 'sample-copy-field': SampleCopyField, 'insdc-accession-field': InsdcAccessionField }, PhotoField ? { 'photo-field': PhotoField } : {}),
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
        taxonPickerField: '',
        litQuery: '',
        litPickerOpen: false,
        nameQuery: ''
      };
    },
    created() {
      this.nameQuery = this.entry && this.entry.name ? String(this.entry.name) : '';
    },
    computed: {
      fields() {
        const all = this.$root.curationFields(this.dataset) || [];
        return all.filter((field) => this.$root.curationFieldVisible(field, this.entry));
      },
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
        if (typeof this.$root.curationTaxonList === 'function') return this.$root.curationTaxonList();
        const list = this.$root.taxonomy;
        return Array.isArray(list) ? list : [];
      },
      sampleCatalog() {
        if (typeof this.$root.curationSampleList === 'function') return this.$root.curationSampleList();
        return Array.isArray(this.$root.samples) ? this.$root.samples : [];
      },
      institutionCatalog() {
        if (typeof this.$root.curationInstitutionList === 'function') return this.$root.curationInstitutionList();
        return Array.isArray(this.$root.institutions) ? this.$root.institutions : [];
      },
      commonRecordDisplayName() {
        if (!this.entry || !isTaxonomyExtensionType(this.entry.type)) return '';
        const target = this.$root.curationTaxonById(this.entry.inherited_tax_id);
        return target ? this.$root.taxonomyDisplayName(target) : '';
      },
      taxonomyDerivedName() {
        if (!this.entry || ['common record', 're-description', 'new synonym'].indexOf(String(this.entry.type || '')) === -1) return '';
        return this.$root.taxonomyDisplayName(this.entry);
      },
      taxonomyDerivedLevel() {
        if (!this.entry || String(this.entry.type || '') !== 're-description') return '';
        const target = this.$root.curationTaxonById(this.entry.inherited_tax_id);
        return target ? this.$root.taxonomyDisplayLevel(target) : '';
      },
      currentParentTaxon() {
        const pid = this.parentId;
        if (!pid) return null;
        if (typeof this.$root.curationTaxonById === 'function') {
          const hit = this.$root.curationTaxonById(pid);
          if (hit) return hit;
        }
        if (this.$root.taxaById && this.$root.taxaById[pid]) return this.$root.taxaById[pid];
        return this.taxonCatalog.find((t) => String(t.id) === pid) || null;
      },
      taxonMatches() {
        const q = String(this.taxonQuery || '').trim().toLowerCase();
        const selfId = this.entry ? String(this.entry.id) : '';
        const entryType = String((this.entry && this.entry.type) || '');
        let list = this.taxonCatalog.filter((t) => t && String(t.id) !== selfId);
        if (this.taxonPickerField === 'inherited_tax_id') {
          list = list.filter((t) => entryType === 'new synonym' ? this.$root.isNameBearingTaxon(t) : this.$root.isInheritableTaxon(t));
        } else if (this.taxonPickerField === 'valid_tax_id' && entryType === 'new synonym') {
          list = list.filter((t) => this.$root.isNameBearingTaxon(t));
        }
        if (q) {
          list = list.filter((t) => this.$root.taxonomyPickerMatchesQuery(t, q));
        }
        list = list.slice().sort((a, b) => String(this.$root.taxonomyDisplayName(a) || '').localeCompare(String(this.$root.taxonomyDisplayName(b) || '')));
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
            const hay = [l.id, l.title, l.authors, this.$root.authorDisplay(l.authors), l.journal, l.year, l.doi, l.zoobank].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        list = list.slice().sort((a, b) => String(b.year || '').localeCompare(String(a.year || '')) || String(a.title || '').localeCompare(String(b.title || '')));
        return list.slice(0, 40);
      },
      nameSuggestions() {
        if (this.dataset !== 'taxonomy' || !this.entry) return [];
        const q = this.nameQuery !== '' ? this.nameQuery : (this.entry.name || '');
        return this.$root.similarTaxaUnderLit(q, this.entry.lit_id, this.entry.id);
      }
    },
    watch: {
      'entry.id'() {
        this.showAddField = false;
        this.addError = '';
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
        this.taxonPickerField = '';
        this.litQuery = '';
        this.litPickerOpen = false;
        this.nameQuery = this.entry && this.entry.name ? String(this.entry.name) : '';
      },
      'entry.name'(val) {
        this.nameQuery = val === null || val === undefined ? '' : String(val);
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
      onFieldPaste(field, event) {
        if (!field || field.key !== 'zoobank' || !window.DctmZoobank) return;
        if (this.$root.curationFieldDisabled(this.dataset, field, this.entry)) return;
        const text = event && event.clipboardData ? event.clipboardData.getData('text') : '';
        if (!text || !window.DctmZoobank.isUrlLike(text)) return;
        event.preventDefault();
        this.$root.notifyCuration(this.$root.L('正在从 ZooBank 链接提取 LSID…', 'Resolving ZooBank LSID from URL…'));
        window.DctmZoobank.resolve(text).then((res) => {
          if (!res || !res.lsid) throw new Error('empty LSID');
          this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, res.lsid);
          this.$root.notifyCuration(this.$root.L('已提取 ZooBank LSID：', 'ZooBank LSID extracted: ') + res.lsid);
        }).catch((err) => {
          this.$root.notifyCuration(this.$root.L('ZooBank LSID 解析失败：', 'Failed to resolve ZooBank LSID: ') + (err && err.message ? err.message : String(err)));
        });
      },
      onDmsInput(field, value) {
        let val = value;
        if (val === '' || val === null || val === undefined) {
          val = '';
        } else {
          const n = Number(val);
          if (!Number.isNaN(n)) val = n;
        }
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, val);
      },
      onBooleanChange(field, event) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, event.target.value === 'true');
      },
      onSelectChange(field, event) {
        const val = event.target.value;
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, val);
        if (this.dataset === 'sample' && field.key === 'country' && val !== 'China') {
          this.$root.setFieldEdit('sample', this.entry.id, 'province', '');
        }
        event.target.value = String(this.fieldValue(field) || '');
      },
      onNameInput(event) { this.nameQuery = event.target.value; },
      onAuthorChange(field, value) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, value);
      },
      onVoucherChange(field, value) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, value);
      },
      applySampleCopy(source) {
        if (this.dataset !== 'sample' || !this.entry || !source || !source.id) return;
        if (String(source.id) === String(this.entry.id)) return;
        const ok = typeof this.$root.applySampleCopyToEntry === 'function'
          ? this.$root.applySampleCopyToEntry(this.entry.id, source)
          : false;
        if (ok) {
          const voucher = typeof MolecularTools.sampleVoucherSummary === 'function'
            ? MolecularTools.sampleVoucherSummary(source, this.institutionCatalog)
            : '';
          const label = [voucher, String(source.id)].filter(Boolean).join(' · ');
          this.$root.notifyCuration(this.$root.L('已复制 SMPid 全部信息：', 'Copied all fields from ') + label);
        }
      },
      onRadioChange(field, value) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, value);
      },
      listInputValue(field) {
        const v = this.fieldValue(field);
        return this.$root.joinListFieldValue(field, v);
      },
      onListChange(field, event) {
        const arr = this.$root.splitListFieldValue(field, event.target.value);
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, arr);
      },
      onFieldValueChange(field, value) {
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, value);
      },
      onInsdcTitleApply(title) {
        if (!title) return;
        this.$root.setFieldEdit(this.dataset, this.entry.id, 'title', title);
        if (typeof this.$root.notifyCuration === 'function') {
          this.$root.notifyCuration(this.$root.L('已填入题名', 'Title filled'));
        }
      },
      currentTaxonFor(field) {
        const value = String(this.fieldValue(field) || '').trim();
        if (!value) return null;
        if (typeof this.$root.curationTaxonById === 'function') {
          const hit = this.$root.curationTaxonById(value);
          if (hit) return hit;
        }
        if (this.$root.taxaById && this.$root.taxaById[value]) return this.$root.taxaById[value];
        return this.taxonCatalog.find((t) => String(t.id) === value) || null;
      },
      currentLitFor(field) {
        const value = String(this.fieldValue(field) || '').trim();
        if (!value) return null;
        if (this.$root.litById && this.$root.litById[value]) return this.$root.litById[value];
        return this.litCatalog.find((l) => String(l.id) === value) || null;
      },
      resetField(field) { this.$root.clearFieldEdit(this.dataset, this.entry.id, field.key); },
      resetEntry() { this.$root.resetEntryEdits(this.dataset, this.entry.id); },
      openTaxonPicker(field) {
        this.taxonPickerField = field ? field.key : '';
        this.taxonPickerOpen = true;
      },
      onTaxonQueryInput(field) {
        this.taxonPickerField = field ? field.key : '';
        this.taxonPickerOpen = true;
      },
      closeTaxonPicker() { this.taxonPickerOpen = false; this.taxonPickerField = ''; },
      onTaxonBlur() {
        const self = this;
        setTimeout(function () {
          const active = document.activeElement;
          if (active && active.closest && active.closest('.curation-taxon-picker')) return;
          self.taxonPickerOpen = false;
          self.taxonPickerField = '';
          self.taxonQuery = '';
        }, 150);
      },
      selectTaxonRef(field, taxon) {
        if (!field || !taxon || !taxon.id) return;
        if (DATASET_LABELS.taxonomy && field.key === 'inherited_tax_id' && this.dataset === 'taxonomy' && String(this.entry.type || '') === 'new synonym' && !this.$root.isNameBearingTaxon(taxon)) {
          this.$root.notifyCuration(this.$root.L('旧名 TAXid 不能是 common record / re-description / new synonym / 行为记录', 'Old-name TAXid cannot be a common record, re-description, new synonym, or action record'));
          return;
        }
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, taxon.id);
        this.taxonQuery = '';
        this.taxonPickerOpen = false;
        this.taxonPickerField = '';
      },
      openLitPicker() { this.litPickerOpen = true; },
      onLitQueryInput() { this.litPickerOpen = true; },
      closeLitPicker() { this.litPickerOpen = false; },
      onLitBlur() {
        const self = this;
        setTimeout(function () {
          const active = document.activeElement;
          if (active && active.closest && active.closest('.curation-taxon-picker')) return;
          self.litPickerOpen = false;
          self.litQuery = '';
        }, 150);
      },
      selectLitRef(field, lit) {
        if (!field || !lit || !lit.id) return;
        this.$root.setFieldEdit(this.dataset, this.entry.id, field.key, lit.id);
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
            <span v-if="$root.isCurationCreation(dataset, entry.id)" class="tag sm accent">{{ $root.L('本机新建', 'New draft') }}</span>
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
          <div v-if="dataset === 'sample'" class="curation-sample-copy-wrap">
            <sample-copy-field
              :samples="sampleCatalog"
              :institutions="institutionCatalog"
              :taxa="taxonCatalog"
              :exclude-id="entry && entry.id ? String(entry.id) : ''"
              :lang="$root.lang"
              input-class="input curation-input"
              @apply="applySampleCopy"></sample-copy-field>
          </div>
          <div class="curation-fields">
            <div class="curation-field" v-for="field in fields" :key="field.key" :class="{ dirty: fieldDirty(field), full: field.full, required: $root.curationFieldRequired(dataset, field, entry) }">
              <div class="curation-field-label">
                <label>{{ $root.L(field.labelZh, field.labelEn) }}<span v-if="$root.curationFieldRequired(dataset, field, entry)" class="curation-required-mark" :title="$root.L('必填', 'Required')">*</span></label>
                <button v-if="fieldDirty(field)" type="button" class="curation-reset-field" @click.stop="resetField(field)">{{ $root.L('还原', 'Reset') }}</button>
                <span v-if="fieldDirty(field)" class="curation-dirty-dot" :title="$root.L('本机已修改', 'Edited locally')"></span>
              </div>
              <insdc-accession-field
                v-if="dataset === 'molecular' && field.key === 'accession'"
                :model-value="String(fieldValue(field) || '')"
                :current-title="entry && entry.title ? String(entry.title) : ''"
                :lang="$root.lang"
                :disabled="$root.curationFieldDisabled(dataset, field, entry)"
                input-class="input curation-input"
                @update:model-value="onFieldValueChange(field, $event)"
                @apply-title="onInsdcTitleApply($event)"
              ></insdc-accession-field>
              <sample-ref-picker
                v-else-if="dataset === 'molecular' && field.key === 'smp_ids'"
                :model-value="Array.isArray(fieldValue(field)) ? fieldValue(field) : []"
                :samples="sampleCatalog"
                :institutions="institutionCatalog"
                :lang="$root.lang"
                :disabled="$root.curationFieldDisabled(dataset, field, entry)"
                input-class="input curation-input"
                @update:model-value="onFieldValueChange(field, $event)"
              ></sample-ref-picker>
              <photo-field v-else-if="field.type === 'photos'" :model-value="fieldValue(field)" :lang="$root.lang" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @update:model-value="onFieldValueChange(field, $event)"></photo-field>
              <textarea v-else-if="field.type === 'textarea'" class="input curation-input" rows="2" :value="fieldValue(field)" :placeholder="field.placeholder || ''" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @change="onFieldChange(field, $event)"></textarea>
              <select v-else-if="field.type === 'boolean'" class="input curation-input" :value="booleanSelectValue(field)" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @change="onBooleanChange(field, $event)">
                <option value="true">{{ $root.L('是', 'Yes') }}</option>
                <option value="false">{{ $root.L('否', 'No') }}</option>
              </select>
              <input v-else-if="dataset === 'taxonomy' && field.key === 'level' && entry.type === 're-description'" class="input curation-input" type="text" :value="taxonomyDerivedLevel" disabled :placeholder="$root.L('继承自被继承 TAXid，仅显示', 'Inherited from TAXid (display only)')">
              <select v-else-if="field.type === 'select'" class="input curation-input" :value="fieldValue(field)" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @change="onSelectChange(field, $event)">
                <option v-if="field.options.indexOf(fieldValue(field)) === -1" :value="fieldValue(field)">{{ fieldValue(field) ? $root.fieldOptionLabel(field, fieldValue(field)) + ' (' + $root.L('当前值', 'current') + ')' : $root.L('请选择...', 'Select...') }}</option>
                <option v-for="opt in field.options" :key="opt" :value="opt">{{ $root.fieldOptionLabel(field, opt) }}</option>
              </select>
              <div v-else-if="field.key === 'name' && dataset === 'taxonomy'" class="curation-name-field">
                <template v-if="entry.type === 'common record' || entry.type === 're-description' || entry.type === 'new synonym' || entry.type === 'type species designation'">
                  <input class="input curation-input" type="text" :value="taxonomyDerivedName" disabled :placeholder="$root.L('从关联 TAXid 自动派生', 'Derived from linked TAXids')">
                  <p v-if="entry.type === 'common record'" class="form-hint">{{ $root.L('common record 不保存名称，展示时直接使用继承 TAXid 的学名。', 'common record does not store a name; its displayed name is read from the inherited TAXid.') }}</p>
                  <p v-else-if="entry.type === 're-description'" class="form-hint">{{ $root.L('re-description 不保存名称与级别（级别由继承 TAXid 派生并仅显示），必须关联重新描述文献的 LITid；描述可留空。', 're-description stores no name or level (level is display-only from the inherited TAXid), requires the re-description literature LITid; description may be empty.') }}</p>
                  <p v-else-if="entry.type === 'new synonym'" class="form-hint">{{ $root.L('new synonym 不保存名称与级别，展示为「旧名 = 新名 (syn)」。', 'new synonym stores no name or level; displayed as old = new (syn).') }}</p>
                  <p v-else class="form-hint">{{ $root.L('type species designation 不保存名称与级别，展示为「属名 — 模式种：种名（后续指定）」。', 'type species designation stores no name or level; displayed as genus — type species (subsequent designation).') }}</p>
                </template>
                <template v-else>
                  <input class="input curation-input" type="text" :value="nameQuery" @input="onNameInput($event)" @change="onFieldChange(field, $event)">
                  <div v-if="nameSuggestions.length" class="curation-dup-suggest">
                    <div class="curation-dup-head">{{ $root.L('同一 LITid 下已有相似学名：', 'Similar names already registered under this LITid:') }}</div>
                    <div class="curation-dup-row" v-for="s in nameSuggestions" :key="s.id">
                      <span class="curation-dup-name">{{ s.name }}<span v-if="s.chinese_name"> · {{ s.chinese_name }}</span></span>
                      <button type="button" class="btn btn-ghost btn-sm curation-dup-edit" @click.prevent.stop="$root.goToCurationEntry('taxonomy', s.id)">{{ $root.L('转到 Edit', 'Go to Edit') }}</button>
                    </div>
                  </div>
                </template>
              </div>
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
                    @pointerdown.prevent="selectLitRef(field, l)" @keydown.enter.prevent="selectLitRef(field, l)" @keydown.space.prevent="selectLitRef(field, l)"
                  >
                    <span class="curation-lit-title">{{ l.title || l.id }}</span>
                    <span class="curation-taxon-meta">{{ [$root.authorDisplay(l.authors), l.journal, l.year, l.id].filter(Boolean).join(' · ') }}</span>
                  </button>
                  <div v-if="litMatches.length === 0" class="curation-taxon-empty">{{ $root.L('没有匹配的 LITid', 'No matching LITid') }}</div>
                </div>
                <div class="curation-taxon-current">
                  <span class="curation-taxon-current-label">{{ dataset === 'taxonomy' ? $root.L('当前母级文献', 'Current mother literature') : $root.L('当前文献', 'Current literature') }}:</span>
                  <template v-if="currentLitFor(field)"><strong class="curation-lit-current-title">{{ currentLitFor(field).title }}</strong> <span class="lit-id-code">{{ currentLitFor(field).id }}</span></template>
                  <span v-else-if="fieldValue(field)" class="lit-id-code">{{ fieldValue(field) }}</span>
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
                  @focus="openTaxonPicker(field)"
                  @input="onTaxonQueryInput(field)"
                  @keydown.esc="closeTaxonPicker"
                  @blur="onTaxonBlur"
                  :placeholder="field.key === 'inherited_tax_id' ? (entry.type === 'type species designation' ? $root.L('搜索可继承的属级 TAXid（new taxon / new status / new nomen，Genus）...', 'Search inheritable genus-level TAXid (new taxon / new status / new nomen, Genus)...') : (entry.type === 'new synonym' ? $root.L('搜索旧名 TAXid（可稍后补）...', 'Search old-name TAXid (can be linked later)...') : $root.L('搜索可继承的 TAXid（new taxon / new combination / new status / new nomen）...', 'Search inheritable TAXid (new taxon / new combination / new status / new nomen)...'))) : (field.key === 'type_species_id' ? $root.L('搜索模式种 TAXid（Species / Subspecies）...', 'Search type species TAXid (Species / Subspecies)...') : (field.key === 'valid_tax_id' && entry.type === 'new synonym' ? $root.L('搜索指定的新分类 TAXid（不能是 common record / re-description / new synonym）...', 'Search designated new taxon TAXid (not common record / re-description / new synonym)...') : $root.L('输入学名 / 中文名 / TAXid 搜索并点选...', 'Type name / Chinese name / TAXid to search and select...')))"
                >
                <div v-if="taxonPickerOpen && taxonPickerField === field.key" class="curation-taxon-menu" role="listbox">
                  <button
                    type="button"
                    class="curation-taxon-option"
                    v-for="t in taxonMatches"
                    :key="t.id"
                    @pointerdown.prevent="selectTaxonRef(field, t)" @keydown.enter.prevent="selectTaxonRef(field, t)" @keydown.space.prevent="selectTaxonRef(field, t)"
                  >
                    <span class="curation-taxon-name">{{ $root.taxonomyDisplayName(t) }}</span><span v-if="t.chinese_name" class="curation-taxon-zh"> · {{ t.chinese_name }}</span>
                    <span class="curation-taxon-meta">{{ t.type || t.level || '' }}<span v-if="t.family"> · {{ t.family }}</span> · {{ t.id }}</span>
                  </button>
                  <div v-if="taxonMatches.length === 0" class="curation-taxon-empty">{{ $root.L('没有匹配的 TAXid', 'No matching TAXid') }}</div>
                </div>
                <div class="curation-taxon-current">
                  <span class="curation-taxon-current-label">{{ field.key === 'parent_tax_id' ? $root.L('当前上级', 'Current parent') : (field.key === 'inherited_tax_id' ? $root.L('当前继承 / 旧名 TAXid', 'Current inherited / old-name TAXid') : (field.key === 'valid_tax_id' ? $root.L('当前有效 / 指定新分类 TAXid', 'Current valid / designated new taxon TAXid') : $root.L('当前 TAXid', 'Current TAXid'))) }}:</span>
                  <template v-if="currentTaxonFor(field)"><strong>{{ $root.taxonomyDisplayName(currentTaxonFor(field)) }}</strong> <span class="lit-id-code">{{ currentTaxonFor(field).id }}</span></template>
                  <span v-else-if="fieldValue(field)" class="lit-id-code">{{ fieldValue(field) }}</span>
                  <span v-else class="form-hint">{{ $root.L('未设置', 'Not set') }}</span>
                </div>
                <p class="form-hint">{{ $root.L('键入仅用于筛选；只有点选带 TAXid 的选项才会保存修改。', 'Typing only filters; changes are saved only when a TAXid option is clicked.') }}</p>
              </div>
              <author-field v-else-if="field.type === 'authors'" :model-value="fieldValue(field)" @update:model-value="onAuthorChange(field, $event)"></author-field>
              <voucher-field v-else-if="field.type === 'voucher'" :model-value="fieldValue(field)" @update:model-value="onVoucherChange(field, $event)"></voucher-field>
              <div v-else-if="field.type === 'radio'" class="curation-radio-group" role="radiogroup">
                <label v-for="opt in field.options" :key="opt" class="curation-radio-option" :class="{ active: fieldValue(field) === opt }">
                  <input type="radio" :name="'panel-' + dataset + '-' + entry.id + '-' + field.key" :value="opt" :checked="fieldValue(field) === opt" @change="onRadioChange(field, opt)">
                  <span>{{ $root.fieldOptionLabel(field, opt) }}</span>
                </label>
              </div>
              <textarea v-else-if="field.type === 'list' && field.multiline" class="input curation-input" rows="3" :value="listInputValue(field)" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @change="onListChange(field, $event)" :placeholder="field.placeholder || $root.L('每行一个值', 'One value per line')"></textarea>
              <input v-else-if="field.type === 'list'" class="input curation-input" type="text" :value="listInputValue(field)" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @change="onListChange(field, $event)" :placeholder="field.listSeparator === ';' ? $root.L('多个值用分号分隔', 'Semicolon separated values') : $root.L('多个值用逗号分隔', 'Comma separated values')">
              <dms-coordinate v-else-if="field.type === 'number' && dataset === 'sample' && (field.key === 'latitude' || field.key === 'longitude')" :model-value="fieldValue(field)" :coordinate="field.key" input-class="input curation-input" :placeholder="field.placeholder || ''" @update:model-value="onDmsInput(field, $event)"></dms-coordinate>
              <input v-else class="input curation-input" :type="field.type === 'number' ? 'number' : (field.type === 'url' ? 'url' : 'text')" :step="field.type === 'number' ? 'any' : null" :value="fieldValue(field)" :disabled="$root.curationFieldDisabled(dataset, field, entry)" @change="onFieldChange(field, $event)" @paste="onFieldPaste(field, $event)" :placeholder="field.placeholder || ''">
              <p v-if="dataset === 'taxonomy' && field.key === 'type' && entry.type === 'new synonym'" class="form-hint curation-field-hint">{{ $root.L('new synonym 记录一次异名行为：inherited_tax_id 为旧名 TAXid（可留空待补），valid_tax_id 为指定的新分类 TAXid；旧名 TAXid 补齐前禁止星标为 validated。', 'new synonym records one synonymy act: inherited_tax_id is the old-name TAXid (may be linked later), valid_tax_id is the designated new taxon TAXid; verification is blocked until the old TAXid is linked.') }}</p>
              <p v-if="dataset === 'taxonomy' && field.key === 'type' && entry.type === 'type species designation'" class="form-hint curation-field-hint">{{ $root.L('type species designation 记录后续模式种指定：继承属级 TAXid（new taxon / new status / new nomen，level 必须为 Genus），填写 type_species_id（Species 或 Subspecies）与文献 LITid；学名、中文名、级别、命名人等禁用。', 'type species designation records a subsequent designation: inherit a genus-level TAXid (new taxon / new status / new nomen, level Genus), provide type_species_id (Species or Subspecies) and lit_id; name, Chinese name, level and authority are disabled.') }}</p>
              <p v-if="field.hintZh || field.hintEn" class="form-hint curation-field-hint">{{ $root.L(field.hintZh || field.hintEn, field.hintEn || field.hintZh) }}</p>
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
    isAuditExcludedField: isAuditExcludedField,
    AUDIT_EXCLUDED_FIELDS: AUDIT_EXCLUDED_FIELDS,
    AUDIT_EXCLUDED_BY_DATASET: AUDIT_EXCLUDED_BY_DATASET,
    mixin: mixin,
    components: {
      'curation-mode-bar': ModeBar,
      'curation-filter-select': FilterSelect,
      'curation-star': Star,
      'curation-card-actions': CardActions,
      'curation-panel': Panel,
      'sample-ref-picker': SampleRefPicker,
      'sample-copy-field': SampleCopyField,
      'insdc-accession-field': InsdcAccessionField,
      'author-field': AuthorField,
      'voucher-field': VoucherField,
      'voucher-display': VoucherDisplay,
      'dms-coordinate': DmsCoordinate,
      'curation-create-trigger': CreateTrigger,
      'curation-create-modal': CreateModal
    }
  };
})();

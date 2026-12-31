DCTM_ADMIN_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DCTM 管理后台</title>
  <link rel="stylesheet" href="/assets/css/tokens.css">
  <link rel="stylesheet" href="/assets/css/base.css">
  <link rel="stylesheet" href="/assets/css/components.css">
  <style>
    .admin-layout {
      display: grid;
      grid-template-columns: minmax(0, 1.15fr) minmax(320px, 0.85fr);
      gap: 18px;
      align-items: start;
    }
    .admin-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 16px;
    }
    .admin-tabs button {
      border: 1px solid var(--glass-border);
      border-radius: 999px;
      padding: 7px 13px;
      background: var(--glass);
      color: var(--text-soft);
      cursor: pointer;
      font: inherit;
      font-size: 13px;
    }
    .admin-tabs button.active {
      background: var(--ink-600);
      border-color: var(--ink-600);
      color: #fff;
      font-weight: 600;
    }
    .admin-tabs .count {
      opacity: .72;
      font-size: 11px;
      margin-left: 3px;
    }
    .admin-table-wrap {
      max-height: 68vh;
      overflow: auto;
    }
    .admin-table tbody tr.selected {
      background: rgba(78, 105, 154, .12);
    }
    .admin-table td.clip {
      max-width: 280px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .admin-toolbar {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .admin-toolbar .input {
      flex: 1;
      min-width: 180px;
    }
    .admin-form .field {
      margin-bottom: 10px;
    }
    .admin-form label {
      display: block;
      margin-bottom: 4px;
      color: var(--ink-800);
      font-size: 12.5px;
      font-weight: 600;
    }
    .admin-form .input,
    .admin-form select,
    .admin-form textarea {
      width: 100%;
      box-sizing: border-box;
    }
    .admin-form textarea {
      resize: vertical;
    }
    .admin-check-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 12px;
      padding: 6px 8px;
      border: 1px solid var(--glass-border);
      border-radius: 8px;
      background: var(--glass);
    }
    .admin-check-list label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin: 0;
      font-weight: 400;
      font-size: 12px;
    }
    .admin-feature-row {
      display: grid;
      grid-template-columns: 1fr 1fr 1.2fr auto;
      gap: 5px;
      margin-bottom: 5px;
    }
    .admin-feature-row input {
      min-width: 0;
    }
    .admin-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 12px;
    }
    .admin-editor-title {
      margin: 0 0 8px;
      color: var(--ink-800);
      font-size: 1rem;
    }
    .admin-taxon-picker {
      position: relative;
    }
    .admin-taxon-menu {
      position: absolute;
      z-index: 40;
      top: 100%;
      left: 0;
      right: 0;
      max-height: 240px;
      margin-top: 4px;
      overflow-y: auto;
      border: 1px solid var(--line-strong);
      border-radius: 9px;
      background: rgba(250, 252, 255, 0.98);
      box-shadow: var(--shadow-2);
    }
    .admin-taxon-option {
      display: block;
      width: 100%;
      padding: 7px 9px;
      border: 0;
      border-bottom: 1px solid var(--line);
      background: transparent;
      color: var(--text-soft);
      font: inherit;
      font-size: 12px;
      line-height: 1.4;
      text-align: left;
      cursor: pointer;
    }
    .admin-taxon-option:hover {
      background: rgba(78, 105, 154, .12);
    }
    .admin-taxon-option .tname {
      color: var(--ink-800);
      font-style: italic;
      font-weight: 600;
    }
    .admin-taxon-option .littitle {
      color: var(--ink-800);
      font-weight: 600;
    }
    .admin-taxon-option .tmeta {
      display: block;
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-size: 10px;
      word-break: break-all;
    }
    .admin-taxon-current {
      margin-top: 4px;
    }
    @media (max-width: 1000px) {
      .admin-layout {
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/">
        <span class="brand-copy">
          <span class="brand-name">徐志杰</span>
          <span class="brand-sub">DCTM Admin · localhost only</span>
        </span>
      </a>
      <nav class="site-nav" style="display: flex; margin-left: auto; gap: 14px; flex-wrap: wrap;">
        <a class="nav-link" href="/dctm/">DCTM</a>
        <a class="nav-link" href="/dctm/merge">Merge</a>
        <a class="nav-link" href="/dctm/#molecular">Molecular</a>
        <a class="nav-link" href="/zjxc/admin">ZJXC Admin</a>
        <a class="nav-link" href="/">Home</a>
      </nav>
    </div>
  </header>

  <main class="container page-shell">
    <header class="page-head">
      <div class="crumbs">
        <a href="/">首页</a><span class="sep">/</span>
        <a href="/dctm/">DCTM</a><span class="sep">/</span>
        <span>管理后台</span>
      </div>
      <div class="page-title-row">
        <div>
          <h1>DCTM 管理后台</h1>
          <p class="page-lede">仅本机 127.0.0.1 可访问。管理 SMPid（含 voucher / BioProject / BioSample）、Taxonomists（AUTHid）、Institutions（INST）、Molecular resources、Orthologs、Literature 与 Taxonomy 的 JSON 数据。</p>
        </div>
        <span class="placeholder-chip">Localhost only</span>
      </div>
    </header>

    <div class="admin-tabs" id="adminTabs"></div>
    <p id="adminMsg" class="state-line"></p>

    <div class="admin-layout">
      <section class="panel acrylic">
        <div class="panel-head">
          <h2 id="listTitle">SMPid</h2>
          <span class="panel-latin" id="listCount"></span>
        </div>
        <div class="admin-toolbar">
          <input id="searchInput" class="input" type="search" placeholder="搜索当前列表...">
          <button type="button" class="btn btn-primary" id="newBtn">+ 新建</button>
        </div>
        <div id="tableWrap" class="table-wrap admin-table-wrap"></div>
      </section>

      <section class="panel acrylic">
        <div class="panel-head">
          <h2 id="editorHead">编辑</h2>
          <span class="panel-latin">JSON editor</span>
        </div>
        <div id="editorWrap"></div>
      </section>
    </div>
    <datalist id="adminTaxList"></datalist>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <p>© 2026 徐志杰 · DCTM Admin</p>
    </div>
  </footer>

  <script>
    (function () {
      const CHINA_PROVINCES = ['北京市', '天津市', '河北省', '山西省', '内蒙古自治区', '辽宁省', '吉林省', '黑龙江省', '上海市', '江苏省', '浙江省', '安徽省', '福建省', '江西省', '山东省', '河南省', '湖北省', '湖南省', '广东省', '广西壮族自治区', '海南省', '重庆市', '四川省', '贵州省', '云南省', '西藏自治区', '陕西省', '甘肃省', '青海省', '宁夏回族自治区', '新疆维吾尔自治区', '台湾省', '香港特别行政区', '澳门特别行政区'];
      const ENTITIES = {
        samples: {
          label: 'SMPid',
          titleField: 'id',
          searchKeys: ['id', 'tax_id', 'type_status', 'country', 'province', 'verbatim_locality', 'collector', 'bioproject', 'biosample', 'description', 'latitude', 'longitude', 'altitude', 'images'],
          columns: [
            { key: 'id', label: 'SMPid' },
            { key: 'tax_id', label: 'TAXid' },
            { key: 'type_status', label: 'Type status' },
            { key: 'country', label: 'Country' },
            { key: 'province', label: 'Province' },
            { key: 'bioproject', label: 'BioProject' },
            { key: 'biosample', label: 'BioSample' },
            { key: 'collector', label: 'Collector' },
            { key: 'description', label: 'Description', clip: true }
          ],
          fields: [
            { key: 'id', label: 'SMPid', hint: '留空自动生成 SMP-UUID' },
            { key: 'tax_id', label: 'TAXid', type: 'taxon-ref', hint: '输入学名/中文名/TAXid 搜索并点选；只有点选有效 TAXid 才会保存' },
            { key: 'country', label: 'Country', type: 'select', options: [['China', 'China'], ['Other', '其他国家 / Other']] },
            { key: 'province', label: 'Province / 直辖市 / 自治区', type: 'select', options: CHINA_PROVINCES.map(function (p) { return [p, p]; }), showIf: { key: 'country', value: 'China' } },
            { key: 'verbatim_locality', label: 'Original locality description', type: 'textarea', hint: '原始采集地点描述；尽量使用源语言（原始文献 / 标本标签语言）记录，可收纳无法核实的地名。' },
            { key: 'bioproject', label: 'BioProject', placeholder: 'PRJNA...' },
            { key: 'biosample', label: 'BioSample', placeholder: 'SAMN...' },
            { key: 'images', label: 'Photo URLs / crop JSON', type: 'lines-list', hint: '外部照片链接，每行一个 http(s) URL；已裁剪条目也可保存为 JSON 数组（{"url":"...","crop":{"x":0,"y":0,"w":1,"h":1}}，0–1 归一化裁剪参数）。会在 SMPid、直接上级 TAXid 与有效 TAXid 页面以懒加载方式展示；推荐在主站 / 沉浸式维护的照片组件中加载预览并裁剪。' },
            { key: 'voucher', label: 'Voucher', type: 'voucher-json', hint: 'JSON 数组：[{"institution":"INST-...","number":"XXXXX"}]；主站维护界面提供嵌套编辑。' },
            { key: 'type_status', label: 'Type status', type: 'select', options: [['holotype', '正模 / Holotype'], ['paratype', '副模 / Paratype'], ['non_type', '非模式标本 / Non-type'], ['lectotype', '选模 / Lectotype']], hint: '不含合模（syntype）：合模在发表时已作为正模处理。' },
            { key: 'collector', label: 'Collector' },
            { key: 'latitude', label: 'Latitude', type: 'number' },
            { key: 'longitude', label: 'Longitude', type: 'number' },
            { key: 'altitude', label: 'Altitude', type: 'number', placeholder: '如 1200（米）', hint: '可选字段；建议填写海拔高度（米），可填负数。' },
            { key: 'description', label: 'Description', type: 'textarea' }
          ]
        },
        taxonomists: {
          label: 'Taxonomists',
          titleField: 'name',
          searchKeys: ['id', 'name', 'full_name', 'aliases', 'orcid', 'zoobank', 'notes'],
          columns: [
            { key: 'id', label: 'AUTHid' },
            { key: 'name', label: 'Standard name' },
            { key: 'full_name', label: 'Full name' },
            { key: 'orcid', label: 'ORCID' },
            { key: 'zoobank', label: 'ZooBank' }
          ],
          fields: [
            { key: 'id', label: 'AUTHid', hint: '留空自动生成 AUTH-UUID' },
            { key: 'name', label: 'Standard name (given name + surname) *', required: true, hint: '名 + 姓形式，例如 Chung-Chi Hwang；导出 RIS 时会转换为 Hwang, Chung-Chi' },
            { key: 'full_name', label: 'Full name / 中文名' },
            { key: 'aliases', label: 'Aliases / variants', type: 'semicolon-list', hint: '分号分隔；例如 Hwang, C.-C.; 黄佳琪; Hwang Chia-Chi' },
            { key: 'orcid', label: 'ORCID' },
            { key: 'zoobank', label: 'ZooBank author LSID', placeholder: 'urn:lsid:zoobank.org:author:...' },
            { key: 'notes', label: 'Notes', type: 'textarea' }
          ]
        },
        institutions: {
          label: 'Institutions',
          titleField: 'abbreviation',
          searchKeys: ['id', 'abbreviation', 'name', 'name_en', 'aliases', 'kind', 'country', 'notes'],
          columns: [
            { key: 'id', label: 'INSTid' },
            { key: 'abbreviation', label: 'Primary abbreviation' },
            { key: 'name', label: 'Name' },
            { key: 'name_en', label: 'English name', clip: true },
            { key: 'kind', label: 'Kind' },
            { key: 'country', label: 'Country' }
          ],
          fields: [
            { key: 'id', label: 'INSTid', hint: '标准随机标识符 INST-UUID（留空自动生成）；不要填机构缩写' },
            { key: 'abbreviation', label: 'Primary abbreviation *', required: true, hint: '主要缩写，例如 IZ CAS' },
            { key: 'name', label: 'Name *', required: true, hint: '例如 中国科学院动物所' },
            { key: 'name_en', label: 'English name' },
            { key: 'aliases', label: 'Aliases / other abbreviations', type: 'semicolon-list', hint: '分号分隔；用于识别其他写法，例如 IZCAS; IZ CA; IOZ; 中国科学院动物研究所' },
            { key: 'kind', label: 'Kind', type: 'select', options: [['institution', 'Institution'], ['personal', 'Personal collection']] },
            { key: 'country', label: 'Country / region' },
            { key: 'notes', label: 'Notes', type: 'textarea' }
          ]
        },
        molecular: {
          label: 'Molecular resources',
          titleField: 'id',
          searchKeys: ['id', 'type', 'database', 'accession', 'title', 'notes', 'smp_ids', 'tags', 'features'],
          columns: [
            { key: 'id', label: 'ID' },
            { key: 'type', label: 'Type' },
            { key: 'database', label: 'Database' },
            { key: 'accession', label: 'Accession' },
            { key: 'smp_ids', label: 'SMPid', format: function (v) { return Array.isArray(v) ? v.join(', ') : (v || ''); } },
            { key: 'title', label: 'Title', clip: true }
          ],
          fields: [
            { key: 'id', label: 'MOLid', hint: '留空自动生成 MOL-UUID' },
            { key: 'type', label: 'Type', type: 'select', options: [['dna_barcode', 'DNA barcode'], ['genome_assembly', 'Genome assembly'], ['sra', 'SRA'], ['bioproject', 'BioProject'], ['biosample', 'BioSample']] },
            { key: 'database', label: 'Database', placeholder: 'INSDC / RefSeq / SRA / BOLD' },
            { key: 'accession', label: 'Accession *', required: true },
            { key: 'title', label: 'Title' },
            { key: 'smp_ids', label: 'Linked SMPid', type: 'comma-list', hint: '多个 SMPid 用逗号分隔，例如 SMP-...,SMP-...' },
            { key: 'tags', label: 'Ortholog tags (entry-level)', type: 'gene-checkboxes' },
            { key: 'features', label: 'Features', type: 'features' },
            { key: 'notes', label: 'Notes', type: 'textarea' }
          ]
        },
        orthologs: {
          label: 'Orthologs',
          titleField: 'id',
          searchKeys: ['id', 'abbreviation', 'full_name', 'aliases', 'type', 'description', 'genetic_compartments'],
          columns: [
            { key: 'id', label: 'ID' },
            { key: 'abbreviation', label: 'Abbreviation' },
            { key: 'full_name', label: 'Full name' },
            { key: 'genetic_compartments', label: 'Compartment', format: function (v) { return Array.isArray(v) ? v.join(', ') : (v || ''); } },
            { key: 'type', label: 'Type' }
          ],
          fields: [
            { key: 'id', label: 'Gene ID', hint: '留空自动生成 GENE-0001' },
            { key: 'abbreviation', label: 'Abbreviation *', required: true },
            { key: 'full_name', label: 'Full name *', required: true },
            { key: 'genetic_compartments', label: 'Genetic compartments', type: 'compartment-checkboxes' },
            { key: 'aliases', label: 'Aliases', type: 'comma-list' },
            { key: 'type', label: 'Type', placeholder: 'protein_coding / rRNA / non_coding' },
            { key: 'description', label: 'Description', type: 'textarea' }
          ]
        },
        literature: {
          label: 'Literature',
          titleField: 'title',
          searchKeys: ['id', 'title', 'authors', 'journal', 'year', 'doi', 'zoobank', 'abstract'],
          columns: [
            { key: 'id', label: 'LITid' },
            { key: 'year', label: 'Year' },
            { key: 'title', label: 'Title', clip: true },
            { key: 'authors', label: 'Authors', clip: true },
            { key: 'zoobank', label: 'ZooBank', clip: true },
            { key: 'is_oa', label: 'OA', format: function (v) { return v ? 'OA' : ''; } }
          ],
          fields: [
            { key: 'id', label: 'LITid', hint: '留空自动生成 LIT-UUID' },
            { key: 'title', label: 'Title *', required: true, type: 'textarea' },
            { key: 'authors', label: 'Authors', hint: '以 ; 分隔作者；AUTHid（如 AUTH-...）可替代或混用普通作者字符串' },
            { key: 'journal', label: 'Journal' },
            { key: 'year', label: 'Year' },
            { key: 'doi', label: 'DOI' },
            { key: 'url', label: 'URL' },
            { key: 'zoobank', label: 'ZooBank LSID', placeholder: 'urn:lsid:zoobank.org:pub:...' },
            { key: 'is_oa', label: 'Open Access', type: 'checkbox' },
            { key: 'abstract', label: 'Abstract', type: 'textarea' }
          ]
        },
        taxonomy: {
          label: 'Taxonomy',
          titleField: 'name',
          searchKeys: ['id', 'name', 'chinese_name', 'level', 'type', 'family', 'genus', 'authority', 'lit_id', 'zoobank', 'description', 'distribution', 'images', 'valid_tax_id', 'inherited_tax_id', 'verbatim_old_name', 'type_species_id', 'type_species_mode'],
          columns: [
            { key: 'id', label: 'TAXid' },
            { key: 'name', label: 'Name' },
            { key: 'chinese_name', label: '中文名' },
            { key: 'level', label: 'Level' },
            { key: 'family', label: 'Family' },
            { key: 'lit_id', label: 'LITid' }
          ],
          fields: [
            { key: 'id', label: 'TAXid', hint: '留空自动生成 TAX-UUID' },
            { key: 'name', label: 'Name *', required: true },
            { key: 'chinese_name', label: '中文名' },
            { key: 'level', label: 'Level', type: 'select', options: [['Species', 'Species'], ['Subspecies', 'Subspecies'], ['Variety', 'Variety'], ['Genus', 'Genus'], ['Subgenus', 'Subgenus'], ['Tribe', 'Tribe'], ['Subfamily', 'Subfamily'], ['Family', 'Family'], ['Superfamily', 'Superfamily'], ['Order', 'Order'], ['Subclass', 'Subclass']] },
            { key: 'type', label: 'Type', type: 'select', options: [['new taxon', 'new taxon'], ['new combination', 'new combination'], ['new status', 'new status'], ['new nomen', 'new nomen'], ['new synonym', 'new synonym'], ['type species designation', 'type species designation'], ['common record', 'common record'], ['re-description', 're-description']] },
            { key: 'type_species_mode', label: 'Type species designation mode', type: 'select', options: [['', '—'], ['monotypy', '单型 / Monotypy'], ['original_designation', '原始指定（人工指定）/ Original designation'], ['tautonymy', '属种同名 / Absolute tautonymy']], hint: '仅 Genus + new taxon 时必填。' },
            { key: 'type_species_id', label: 'Type species TAXid', type: 'taxon-ref', hint: '属级 new taxon 与 type species designation 必填；允许 Species 或 Subspecies。' },
            { key: 'authority', label: 'Authority' },
            { key: 'zoobank', label: 'ZooBank LSID', placeholder: 'urn:lsid:zoobank.org:act:...' },
            { key: 'valid_tax_id', label: 'Designated new taxon TAXid', type: 'taxon-ref', hint: '仅 new synonym 必填：指定的新分类 TAXid（不能是 common record / re-description / new synonym / 行为记录）；其他类型已隐藏禁用。' },
            { key: 'lit_id', label: 'Mother literature LITid', type: 'lit-ref', hint: '输入题名/作者/年份/LITid 搜索并点选；只有点选有效 LITid 才会保存（new synonym / type species designation / re-description 必填）' },
            { key: 'inherited_tax_id', label: 'Inherited / old-name / genus TAXid', type: 'taxon-ref', hint: 'new combination / new status / new nomen / common record / re-description 必填；只能继承 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）。new synonym 时为旧名 TAXid（可留空，但留空时禁止星标为 validated）；type species designation 时继承属级 new taxon / new status / new nomen TAXid（level 必须为 Genus）。re-description 的 level 由继承 TAXid 派生并仅显示。' },
            { key: 'verbatim_old_name', label: 'Verbatim old name (placeholder)', placeholder: '旧名 TAXid 尚未关联时用于占位/搜索' },
            { key: 'parent_tax_id', label: 'Parent TAXid', type: 'taxon-ref', hint: '输入学名/中文名/TAXid 搜索并点选；只有点选有效 TAXid 才会保存' },
            { key: 'description', label: 'Description', type: 'textarea' },
            { key: 'distribution', label: 'Distribution (text only, excluded from audit)', type: 'textarea', hint: '可选字段；仅文字记录，不参与核验哈希 / 审计。' },
            { key: 'images', label: 'Photo URLs (mainly non-voucher ecological photos, excluded from audit)', type: 'lines-list', hint: '可选字段；主要为非 voucher 的生态照 / 活体照片链接（每行一个 URL；裁剪条目可写 JSON 数组 {"url":"...","crop":{"x":0,"y":0,"w":1,"h":1}}）。不参与核验哈希 / 审计；推荐在主站 / 沉浸式维护中加载预览并裁剪。' }
          ]
        }
      };

      const state = {
        entity: 'samples',
        data: { samples: [], taxonomists: [], institutions: [], molecular: [], orthologs: [], literature: [], taxonomy: [] },
        editing: null,
        isNew: false,
        search: ''
      };
      const $ = function (id) { return document.getElementById(id); };

      function esc(value) {
        return String(value === null || value === undefined ? '' : value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function clone(obj) {
        return JSON.parse(JSON.stringify(obj || {}));
      }

      function setMsg(text, isError) {
        const el = $('adminMsg');
        el.textContent = text || '';
        el.style.color = isError ? 'var(--seal-600)' : '';
      }

      function rowText(record, entity) {
        return JSON.stringify(record || {}).toLowerCase();
      }

      function filteredRows() {
        const cfg = ENTITIES[state.entity];
        const q = state.search.trim().toLowerCase();
        const rows = (state.data[state.entity] || []).slice();
        if (!q) return rows;
        return rows.filter(function (r) {
          return cfg.searchKeys.some(function (k) {
            const val = r[k];
            return String(val === null || val === undefined ? '' : val).toLowerCase().includes(q);
          }) || rowText(r, state.entity).includes(q);
        });
      }

      function renderTabs() {
        $('adminTabs').innerHTML = Object.keys(ENTITIES).map(function (key) {
          const count = (state.data[key] || []).length;
          return '<button type="button" data-entity="' + key + '" class="' + (key === state.entity ? 'active' : '') + '">' +
            esc(ENTITIES[key].label) + '<span class="count">' + count + '</span></button>';
        }).join('');
        Array.prototype.forEach.call($('adminTabs').querySelectorAll('button'), function (btn) {
          btn.addEventListener('click', function () {
            state.entity = btn.getAttribute('data-entity');
            state.editing = null;
            state.isNew = false;
            state.search = '';
            $('searchInput').value = '';
            setMsg('');
            renderTabs();
            renderList();
            renderEditor();
          });
        });
      }

      function renderTable() {
        const cfg = ENTITIES[state.entity];
        const rows = filteredRows();
        $('listTitle').textContent = cfg.label;
        $('listCount').textContent = rows.length + ' / ' + (state.data[state.entity] || []).length;
        if (!rows.length) {
          $('tableWrap').innerHTML = '<p class="state-line" style="padding: 14px;">暂无记录</p>';
          return;
        }
        const head = cfg.columns.map(function (c) { return '<th>' + esc(c.label) + '</th>'; }).join('');
        const body = rows.map(function (r) {
          const selected = state.editing && !state.isNew && state.editing.id === r.id ? ' class="selected"' : '';
          const cells = cfg.columns.map(function (c) {
            let val = r[c.key];
            if (c.format) val = c.format(val);
            else if (Array.isArray(val)) val = val.join(', ');
            else if (val === null || val === undefined) val = '';
            return '<td' + (c.clip ? ' class="clip"' : '') + '>' + esc(val) + '</td>';
          }).join('');
          return '<tr data-id="' + esc(r.id || '') + '"' + selected + '>' + cells + '</tr>';
        }).join('');
        $('tableWrap').innerHTML = '<table class="zjxc-table admin-table"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>';
        Array.prototype.forEach.call($('tableWrap').querySelectorAll('tbody tr'), function (tr) {
          tr.style.cursor = 'pointer';
          tr.addEventListener('click', function () {
            const id = tr.getAttribute('data-id');
            const rec = (state.data[state.entity] || []).find(function (x) { return x.id === id; });
            if (rec) {
              state.editing = clone(rec);
              state.isNew = false;
              setMsg('');
              renderList();
              renderEditor();
            }
          });
        });
      }

      function renderList() {
        renderTable();
      }

      function geneMatches(gene, value) {
        const refs = Array.isArray(value) ? value : (value ? [value] : []);
        const wanted = [gene.id, gene.abbreviation].concat(gene.aliases || []).filter(Boolean).map(function (x) { return String(x).toLowerCase(); });
        return refs.some(function (ref) { return wanted.includes(String(ref).toLowerCase()); });
      }

      function featureRowHtml(f) {
        const feat = f || {};
        const refs = feat.gene_ids || feat.ortholog_ids || feat.tags || feat.genes || [];
        return '<div class="admin-feature-row">' +
          '<input class="input feat-name" placeholder="name e.g. COX1" value="' + esc(feat.name || feat.label || '') + '">' +
          '<input class="input feat-location" placeholder="location e.g. 1..650" value="' + esc(feat.location || feat.coordinates || '') + '">' +
          '<input class="input feat-genes" placeholder="gene IDs/abbr (comma separated)" value="' + esc(Array.isArray(refs) ? refs.join(', ') : refs) + '">' +
          '<button type="button" class="btn btn-ghost remove-feature" title="Remove">×</button>' +
          '</div>';
      }

      function fieldHtml(field, record) {
        const value = record[field.key];
        const required = field.required ? ' required' : '';
        const readonly = (!state.isNew && field.key === 'id') ? ' readonly' : '';
        const hint = field.hint ? '<div class="form-hint">' + esc(field.hint) + '</div>' : '';
        if (field.type === 'textarea') {
          return '<div class="field"><label>' + esc(field.label) + '</label><textarea class="input" data-field="' + field.key + '" rows="3"' + required + readonly + '>' + esc(value || '') + '</textarea>' + hint + '</div>';
        }
        if (field.type === 'voucher-json') {
          const jsonText = JSON.stringify(Array.isArray(value) ? value : [], null, 2);
          return '<div class="field"><label>' + esc(field.label) + '</label><textarea class="input" data-field="' + field.key + '" rows="4" spellcheck="false">' + esc(jsonText) + '</textarea>' + hint + '</div>';
        }
        if (field.type === 'select') {
          const currentVal = value === null || value === undefined ? '' : String(value);
          const hasCurrent = field.options.some(function (pair) { return String(pair[0]) === currentVal; });
          const legacyLabel = currentVal === 'higher taxon' ? 'higher taxon（已弃用 / deprecated） (当前值)' : (currentVal ? currentVal + ' (当前值)' : '请选择...');
          const legacy = hasCurrent ? '' : '<option value="' + esc(currentVal) + '" selected>' + esc(legacyLabel) + '</option>';
          const opts = field.options.map(function (pair) {
            return '<option value="' + esc(pair[0]) + '"' + (currentVal === String(pair[0]) ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
          }).join('');
          const showAttr = field.showIf ? ' data-show-if-key="' + esc(field.showIf.key) + '" data-show-if-value="' + esc(field.showIf.value) + '"' : '';
          return '<div class="field"' + showAttr + '><label>' + esc(field.label) + '</label><select class="input" data-field="' + field.key + '">' + legacy + opts + '</select>' + hint + '</div>';
        }
        if (field.type === 'checkbox') {
          return '<div class="field"><label><input type="checkbox" data-field="' + field.key + '"' + (value ? ' checked' : '') + '> ' + esc(field.label) + '</label></div>';
        }
        if (field.type === 'tax-select') {
          return '<div class="field"><label>' + esc(field.label) + '</label><input class="input" list="adminTaxList" data-field="' + field.key + '" value="' + esc(value || '') + '"' + required + '>' + hint + '</div>';
        }
        if (field.type === 'taxon-ref') {
          const selected = (state.data.taxonomy || []).find(function (t) { return String(t.id) === String(value || ''); });
          const currentLabel = selected ? ((selected.name || '') + (selected.chinese_name ? ' · ' + selected.chinese_name : '') + ' · ' + selected.id) : (value || '未设置');
          return '<div class="field"><label>' + esc(field.label) + '</label>' +
            '<div class="admin-taxon-picker">' +
            '<input class="input admin-taxon-search" data-taxon-picker="' + field.key + '" type="text" autocomplete="off" placeholder="输入学名 / 中文名 / TAXid 搜索并点选...">' +
            '<input type="hidden" data-field="' + field.key + '" value="' + esc(value || '') + '">' +
            '<div class="admin-taxon-menu" hidden></div>' +
            '</div>' +
            '<div class="form-hint admin-taxon-current" data-taxon-current="' + field.key + '">当前：' + esc(currentLabel) + '</div>' +
            '<div class="form-hint">键入仅用于筛选；只有点选带 TAXid 的选项才会保存修改。</div>' +
            hint + '</div>';
        }
        if (field.type === 'lit-ref') {
          const selected = (state.data.literature || []).find(function (l) { return String(l.id) === String(value || ''); });
          const currentLabel = selected ? ((selected.title || selected.id) + ' · ' + selected.id) : (value || '未设置');
          return '<div class="field"><label>' + esc(field.label) + '</label>' +
            '<div class="admin-taxon-picker">' +
            '<input class="input admin-lit-search" data-lit-picker="' + field.key + '" type="text" autocomplete="off" placeholder="输入题名 / 作者 / 年份 / LITid 搜索并点选...">' +
            '<input type="hidden" data-field="' + field.key + '" value="' + esc(value || '') + '">' +
            '<div class="admin-taxon-menu" hidden></div>' +
            '</div>' +
            '<div class="form-hint admin-taxon-current" data-lit-current="' + field.key + '">当前：' + esc(currentLabel) + '</div>' +
            '<div class="form-hint">键入仅用于筛选；只有点选带 LITid 的选项才会保存修改。</div>' +
            hint + '</div>';
        }
        if (field.type === 'comma-list') {
          const text = Array.isArray(value) ? value.join(', ') : (value || '');
          return '<div class="field"><label>' + esc(field.label) + '</label><input class="input" data-field="' + field.key + '" value="' + esc(text) + '">' + hint + '</div>';
        }
        if (field.type === 'semicolon-list') {
          const text = Array.isArray(value) ? value.join('; ') : (value || '');
          return '<div class="field"><label>' + esc(field.label) + '</label><input class="input" data-field="' + field.key + '" value="' + esc(text) + '">' + hint + '</div>';
        }
        if (field.type === 'lines-list') {
          let text = '';
          if (Array.isArray(value)) {
            if (value.some(function (v) { return v && typeof v === 'object'; })) {
              text = JSON.stringify(value, null, 2);
            } else {
              text = value.join('\n');
            }
          } else {
            text = value || '';
          }
          return '<div class="field"><label>' + esc(field.label) + '</label><textarea class="input" data-field="' + field.key + '" rows="3" placeholder="https://...">' + esc(text) + '</textarea>' + hint + '</div>';
        }
        if (field.type === 'compartment-checkboxes') {
          const vals = Array.isArray(value) ? value : (value ? [value] : []);
          return '<div class="field"><label>' + esc(field.label) + '</label><div class="admin-check-list">' +
            ['nuclear', 'mitogenomic'].map(function (c) {
              return '<label><input type="checkbox" data-multi="' + field.key + '" value="' + c + '"' + (vals.includes(c) ? ' checked' : '') + '> ' + c + '</label>';
            }).join('') + '</div>' + hint + '</div>';
        }
        if (field.type === 'gene-checkboxes') {
          const genes = state.data.orthologs || [];
          return '<div class="field"><label>' + esc(field.label) + '</label><div class="admin-check-list">' +
            genes.map(function (g) {
              const checked = geneMatches(g, value);
              return '<label><input type="checkbox" data-gene-tag value="' + esc(g.id) + '"' + (checked ? ' checked' : '') + '> ' + esc((g.abbreviation || '') + ' · ' + g.id) + '</label>';
            }).join('') + '</div>' + hint + '</div>';
        }
        if (field.type === 'features') {
          const feats = Array.isArray(value) ? value : [];
          return '<div class="field"><label>' + esc(field.label) + '</label><div id="featureRows">' +
            (feats.length ? feats.map(featureRowHtml).join('') : featureRowHtml({})) +
            '</div><button type="button" class="btn btn-ghost" id="addFeatureBtn">+ Add feature</button>' +
            '<div class="form-hint">每行一个 INSDC / RefSeq feature；gene IDs/abbr 可填 GENE-0001 或 COX1，多个用逗号分隔。</div></div>';
        }
        return '<div class="field"><label>' + esc(field.label) + '</label><input class="input" data-field="' + field.key + '" type="' + (field.type === 'number' ? 'number' : 'text') + '" step="any" value="' + esc(value === null || value === undefined ? '' : value) + '" placeholder="' + esc(field.placeholder || '') + '"' + required + readonly + '>' + hint + '</div>';
      }

      function bindEditorEvents() {
        const addBtn = $('addFeatureBtn');
        if (addBtn) {
          addBtn.addEventListener('click', function () {
            const wrap = $('featureRows');
            if (!wrap) return;
            const tmp = document.createElement('div');
            tmp.innerHTML = featureRowHtml({});
            wrap.appendChild(tmp.firstElementChild);
            bindFeatureRemove();
          });
        }
        bindFeatureRemove();
        bindTaxonRefPickers();
        bindLitRefPickers();
        bindConditionalFields();
      }

      function bindConditionalFields() {
        const form = $('editorForm');
        if (!form) return;
        function applyConditional() {
          Array.prototype.forEach.call(form.querySelectorAll('[data-show-if-key]'), function (wrap) {
            const key = wrap.getAttribute('data-show-if-key');
            const expected = wrap.getAttribute('data-show-if-value');
            const ctrl = form.querySelector('[data-field="' + key + '"]');
            wrap.style.display = ctrl && String(ctrl.value) === expected ? '' : 'none';
          });
          if (state.entity === 'taxonomy') {
            const typeSel = form.querySelector('select[data-field="type"]');
            const levelSel = form.querySelector('select[data-field="level"]');
            if (typeSel) {
              const curType = typeSel.value;
              const curLevel = levelSel ? String(levelSel.value || '').trim().toLowerCase() : '';
              const isCommon = curType === 'common record';
              const isRd = curType === 're-description';
              const isSyn = curType === 'new synonym';
              const isDes = curType === 'type species designation';
              const isGenusNewTaxon = curType === 'new taxon' && curLevel === 'genus';
              const isDerivedDisabled = isCommon || isRd || isSyn || isDes;
              const nameInp = form.querySelector('[data-field="name"]');
              if (nameInp) {
                nameInp.disabled = isDerivedDisabled;
                nameInp.placeholder = isCommon ? '名称从继承 TAXid 自动读取，不保存' : (isRd ? 're-description 名称由继承 TAXid 自动派生' : (isSyn ? 'new synonym 名称由两端 TAXid 自动派生' : (isDes ? 'type species designation 名称由继承属 TAXid 自动派生' : '')));
                if (isDerivedDisabled) nameInp.value = '';
              }
              ['chinese_name', 'authority', 'zoobank', 'parent_tax_id', 'valid_tax_id'].forEach(function (key) {
                const ctrl = form.querySelector('[data-field="' + key + '"]');
                if (ctrl) {
                  if (ctrl.type === 'hidden') return;
                  ctrl.disabled = isDes || (key === 'valid_tax_id' && !isSyn);
                  if ((isDes || (key === 'valid_tax_id' && !isSyn)) && ctrl.tagName !== 'SELECT') ctrl.value = '';
                }
              });
              ['chinese_name', 'authority', 'zoobank'].forEach(function (key) {
                const ctrl = form.querySelector('[data-field="' + key + '"]');
                const wrap = ctrl ? ctrl.closest('.field') : null;
                if (wrap) wrap.style.display = isDes ? 'none' : '';
              });
              const validTaxCtrl = form.querySelector('[data-field="valid_tax_id"]');
              const validTaxWrap = validTaxCtrl ? validTaxCtrl.closest('.field') : null;
              if (validTaxWrap) validTaxWrap.style.display = isSyn ? '' : 'none';
              if (levelSel) {
                if (isDes) levelSel.value = 'Genus';
                if (isRd) {
                  const inhHidden = form.querySelector('input[type="hidden"][data-field="inherited_tax_id"]');
                  const inhId = inhHidden ? String(inhHidden.value || '').trim() : '';
                  const inhTarget = (state.data.taxonomy || []).find(function (t) { return String(t.id) === inhId; });
                  levelSel.value = inhTarget ? String(inhTarget.level || '') : '';
                }
                levelSel.disabled = isSyn || isDes || isRd;
              }
              ['chinese_name', 'authority'].forEach(function (key) {
                const inp = form.querySelector('[data-field="' + key + '"]');
                if (inp && inp.tagName !== 'SELECT' && isSyn) {
                  const wrap = inp.closest('.field');
                  if (wrap) wrap.style.display = 'none';
                }
              });
              if (levelSel) {
                const wrap = levelSel.closest('.field');
                if (wrap) wrap.style.display = isSyn ? 'none' : '';
              }
              const parentHidden = form.querySelector('input[type="hidden"][data-field="parent_tax_id"]');
              const parentField = parentHidden ? parentHidden.closest('.field') : null;
              if (parentField) parentField.style.display = isDes ? 'none' : '';
              function setFieldVisible(key, visible) {
                const el = form.querySelector('[data-field="' + key + '"]') || form.querySelector('[data-taxon-picker="' + key + '"]');
                if (!el) return;
                const wrap = el.closest('.field');
                if (wrap) wrap.style.display = visible ? '' : 'none';
              }
              setFieldVisible('type_species_mode', isGenusNewTaxon);
              setFieldVisible('type_species_id', isGenusNewTaxon || isDes);
              if (isDes) setFieldVisible('type_species_mode', false);
              const oldHint = form.querySelector('.admin-synonym-hint');
              const hintText = isDes
                ? 'type species designation 展示为「属名 — 模式种：种名（后续指定）」。继承属级 new taxon / new status / new nomen TAXid（level 必须为 Genus）；type_species_id 允许 Species 或 Subspecies；lit_id 必填；学名、中文名、级别、命名人禁用。'
                : (isSyn ? 'new synonym 展示为「旧名 = 新名 (syn)」。旧名 TAXid（inherited_tax_id）可留空待补，但留空时禁止星标为 validated；valid_tax_id 为指定的新分类 TAXid；lit_id 必填；旧名与新名级别须一致（Species 与 Subspecies 可互相异名）。' : (isRd ? 're-description 展示为「学名 [RD: 引文]」。不保存学名与级别（级别由继承 TAXid 仅显示派生）；inherited_tax_id 与 lit_id 必填；描述可留空。' : ''));
              if (hintText && !oldHint) {
                const desc = form.querySelector('[data-field="description"]');
                const wrap = desc ? desc.closest('.field') : null;
                if (wrap && wrap.parentNode) {
                  const p = document.createElement('div');
                  p.className = 'form-hint admin-synonym-hint';
                  p.textContent = hintText;
                  wrap.parentNode.insertBefore(p, wrap);
                }
              } else if (hintText && oldHint) {
                oldHint.textContent = hintText;
              } else if (!hintText && oldHint) {
                oldHint.remove();
              }
            }
          }
        }
        applyConditional();
        Array.prototype.forEach.call(form.querySelectorAll('select[data-field]'), function (sel) {
          sel.addEventListener('change', function () {
            if (sel.getAttribute('data-field') === 'country' && sel.value !== 'China') {
              const prov = form.querySelector('select[data-field="province"]');
              if (prov) prov.value = '';
            }
            applyConditional();
          });
        });
      }

      function bindLitRefPickers() {
        Array.prototype.forEach.call(document.querySelectorAll('.admin-lit-search'), function (inp) {
          const key = inp.getAttribute('data-lit-picker');
          const wrap = inp.closest('.admin-taxon-picker');
          const menu = wrap ? wrap.querySelector('.admin-taxon-menu') : null;
          const hidden = wrap ? wrap.querySelector('input[type="hidden"][data-field="' + key + '"]') : null;
          const current = document.querySelector('[data-lit-current="' + key + '"]');
          if (!menu || !hidden) return;
          function renderMenu(q) {
            const query = String(q || '').trim().toLowerCase();
            let list = (state.data.literature || []).filter(function (l) { return l && l.id; });
            if (query) {
              list = list.filter(function (l) {
                return [l.id, l.title, l.authors, l.journal, l.year, l.doi].join(' ').toLowerCase().indexOf(query) !== -1;
              });
            }
            list = list.slice().sort(function (a, b) {
              return String(b.year || '').localeCompare(String(a.year || '')) || String(a.title || '').localeCompare(String(b.title || ''));
            }).slice(0, 40);
            if (!list.length) {
              menu.innerHTML = '<div style="padding:8px 9px;color:var(--text-muted);font-size:12px;">没有匹配的 LITid</div>';
            } else {
              menu.innerHTML = list.map(function (l) {
                const label = l.title || l.id;
                const meta = [l.authors, l.journal, l.year, l.id].filter(Boolean).join(' · ');
                return '<button type="button" class="admin-taxon-option" data-litid="' + esc(l.id) + '" data-litlabel="' + esc(label) + '">' +
                  '<span class="littitle">' + esc(label) + '</span>' +
                  '<span class="tmeta">' + esc(meta) + '</span></button>';
              }).join('');
            }
            menu.hidden = false;
          }
          inp.addEventListener('focus', function () { inp.value = ''; renderMenu(''); });
          inp.addEventListener('input', function () { renderMenu(inp.value); });
          inp.addEventListener('blur', function () {
            setTimeout(function () { menu.hidden = true; inp.value = ''; }, 150);
          });
          menu.addEventListener('mousedown', function (ev) {
            const btn = ev.target.closest('[data-litid]');
            if (!btn) return;
            ev.preventDefault();
            hidden.value = btn.getAttribute('data-litid');
            if (current) current.textContent = '当前：' + btn.getAttribute('data-litlabel') + ' · ' + hidden.value;
            inp.value = '';
            menu.hidden = true;
          });
        });
      }

      function bindTaxonRefPickers() {
        const selfRecord = state.isNew ? null : state.editing;
        Array.prototype.forEach.call(document.querySelectorAll('.admin-taxon-search'), function (inp) {
          const key = inp.getAttribute('data-taxon-picker');
          const wrap = inp.closest('.admin-taxon-picker');
          const menu = wrap ? wrap.querySelector('.admin-taxon-menu') : null;
          const hidden = wrap ? wrap.querySelector('input[type="hidden"][data-field="' + key + '"]') : null;
          const current = document.querySelector('[data-taxon-current="' + key + '"]');
          if (!menu || !hidden) return;
          function renderMenu(q) {
            const query = String(q || '').trim().toLowerCase();
            const formEl = document.getElementById('editorForm');
            const typeSelEl = formEl ? formEl.querySelector('select[data-field="type"]') : null;
            const isSynType = !!(typeSelEl && typeSelEl.value === 'new synonym');
            const isDesType = !!(typeSelEl && typeSelEl.value === 'type species designation');
            let list = (state.data.taxonomy || []).filter(function (t) {
              if (!t || !t.id) return false;
              if (selfRecord && String(t.id) === String(selfRecord.id)) return false;
              const tType = String(t.type || '').trim();
              const forbidden = ['common record', 're-description', 'new synonym', 'type species designation'];
              if (key === 'inherited_tax_id') {
                if (isDesType) {
                  if (String(t.level || '').trim().toLowerCase() !== 'genus') return false;
                  if (['new taxon', 'new status', 'new nomen'].indexOf(tType) === -1) return false;
                } else if (isSynType) {
                  if (forbidden.indexOf(tType) !== -1) return false;
                } else if (['new taxon', 'new combination', 'new status', 'new nomen'].indexOf(tType) === -1) {
                  return false;
                }
              }
              if (key === 'type_species_id') {
                if (forbidden.indexOf(tType) !== -1) return false;
                if (['species', 'subspecies'].indexOf(String(t.level || '').trim().toLowerCase()) === -1) return false;
              }
              if (key === 'valid_tax_id' && forbidden.indexOf(tType) !== -1) return false;
              if (key === 'tax_id' && ['new synonym', 'type species designation'].indexOf(tType) !== -1) return false;
              return true;
            });
            if (query) {
              list = list.filter(function (t) {
                return [t.name, t.chinese_name, t.family, t.genus, t.authority, t.level, t.id].join(' ').toLowerCase().indexOf(query) !== -1;
              });
            }
            list = list.slice().sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); }).slice(0, 40);
            if (!list.length) {
              menu.innerHTML = '<div style="padding:8px 9px;color:var(--text-muted);font-size:12px;">没有匹配的 TAXid</div>';
            } else {
              menu.innerHTML = list.map(function (t) {
                const label = (t.name || '') + (t.chinese_name ? ' · ' + t.chinese_name : '');
                const meta = [t.level, t.family, t.id].filter(Boolean).join(' · ');
                return '<button type="button" class="admin-taxon-option" data-taxid="' + esc(t.id) + '" data-taxlabel="' + esc(label) + '">' +
                  '<span class="tname">' + esc(t.name || '') + '</span>' + (t.chinese_name ? ' · ' + esc(t.chinese_name) : '') +
                  '<span class="tmeta">' + esc(meta) + '</span></button>';
              }).join('');
            }
            menu.hidden = false;
          }
          inp.addEventListener('focus', function () { inp.value = ''; renderMenu(''); });
          inp.addEventListener('input', function () { renderMenu(inp.value); });
          inp.addEventListener('blur', function () {
            setTimeout(function () { menu.hidden = true; inp.value = ''; }, 150);
          });
          menu.addEventListener('mousedown', function (ev) {
            const btn = ev.target.closest('[data-taxid]');
            if (!btn) return;
            ev.preventDefault();
            hidden.value = btn.getAttribute('data-taxid');
            if (current) current.textContent = '当前：' + btn.getAttribute('data-taxlabel') + ' · ' + hidden.value;
            if (key === 'inherited_tax_id') {
              const formEl = document.getElementById('editorForm');
              const typeSel = formEl ? formEl.querySelector('select[data-field="type"]') : null;
              if (typeSel && typeSel.value === 're-description') {
                const levelSel = formEl.querySelector('select[data-field="level"]');
                const target = (state.data.taxonomy || []).find(function (t) { return String(t.id) === hidden.value; });
                if (levelSel) levelSel.value = target ? String(target.level || '') : '';
              }
            }
            inp.value = '';
            menu.hidden = true;
          });
        });
      }

      function bindFeatureRemove() {
        Array.prototype.forEach.call(document.querySelectorAll('#featureRows .remove-feature'), function (btn) {
          if (btn.dataset.bound === '1') return;
          btn.dataset.bound = '1';
          btn.addEventListener('click', function () {
            const rows = document.querySelectorAll('#featureRows .admin-feature-row');
            if (rows.length <= 1) {
              rows.forEach(function (row) {
                Array.prototype.forEach.call(row.querySelectorAll('input'), function (inp) { inp.value = ''; });
              });
            } else {
              btn.closest('.admin-feature-row').remove();
            }
          });
        });
      }

      function renderEditor() {
        const cfg = ENTITIES[state.entity];
        const wrap = $('editorWrap');
        if (!state.editing) {
          $('editorHead').textContent = '编辑';
          wrap.innerHTML = '<p class="panel-desc">点击左侧记录或点击“新建”开始编辑。</p>';
          return;
        }
        const record = state.editing;
        $('editorHead').textContent = state.isNew ? '新建 ' + cfg.label : '编辑 ' + (record[cfg.titleField] || record.id || '');
        const fieldsHtml = cfg.fields.map(function (f) { return fieldHtml(f, record); }).join('');
        wrap.innerHTML = '<form id="editorForm" class="admin-form">' + fieldsHtml +
          '<div class="admin-actions">' +
          '<button type="submit" class="btn btn-primary">保存</button>' +
          (state.isNew ? '' : '<button type="button" class="btn btn-ghost" id="deleteBtn">删除</button>') +
          '</div></form>';
        bindEditorEvents();
        $('editorForm').addEventListener('submit', saveRecord);
        const delBtn = $('deleteBtn');
        if (delBtn) delBtn.addEventListener('click', deleteRecord);
      }

      function readEditorValue() {
        const cfg = ENTITIES[state.entity];
        const original = state.isNew ? {} : clone(state.editing);
        const out = clone(original);
        cfg.fields.forEach(function (field) {
          if (field.type === 'checkbox') {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            out[field.key] = !!(el && el.checked);
          } else if (field.type === 'compartment-checkboxes') {
            out[field.key] = Array.prototype.slice.call(document.querySelectorAll('[data-multi="' + field.key + '"]:checked')).map(function (el) { return el.value; });
          } else if (field.type === 'gene-checkboxes') {
            out[field.key] = Array.prototype.slice.call(document.querySelectorAll('input[data-gene-tag]:checked')).map(function (el) { return el.value; });
          } else if (field.type === 'features') {
            const rows = Array.prototype.slice.call(document.querySelectorAll('#featureRows .admin-feature-row'));
            out[field.key] = rows.map(function (row) {
              const name = row.querySelector('.feat-name').value.trim();
              const location = row.querySelector('.feat-location').value.trim();
              const genes = row.querySelector('.feat-genes').value.trim();
              const geneIds = genes ? genes.split(/[;,]+/).map(function (x) { return x.trim(); }).filter(Boolean) : [];
              if (!name && !location && !geneIds.length) return null;
              const feat = { name: name, location: location, gene_ids: geneIds };
              return feat;
            }).filter(Boolean);
          } else if (field.type === 'comma-list') {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            const raw = el ? el.value.trim() : '';
            out[field.key] = raw ? raw.split(',').map(function (x) { return x.trim(); }).filter(Boolean) : [];
          } else if (field.type === 'semicolon-list') {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            const raw = el ? el.value.trim() : '';
            out[field.key] = raw ? raw.split(/;\s*|\n+/).map(function (x) { return x.trim(); }).filter(Boolean) : [];
          } else if (field.type === 'lines-list') {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            const raw = el ? el.value.trim() : '';
            if (!raw) {
              out[field.key] = [];
            } else if (raw.charAt(0) === '[') {
              let parsed;
              try {
                parsed = JSON.parse(raw);
              } catch (e) {
                throw new Error(field.key + ': invalid JSON list');
              }
              if (!Array.isArray(parsed)) throw new Error(field.key + ': JSON list must be an array');
              out[field.key] = parsed;
            } else {
              out[field.key] = raw.split(/\r?\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
            }
          } else if (field.type === 'voucher-json') {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            const raw = el ? el.value.trim() : '';
            if (!raw) {
              out[field.key] = [];
            } else {
              const parsed = JSON.parse(raw);
              if (!Array.isArray(parsed)) throw new Error('voucher must be a JSON array');
              out[field.key] = parsed;
            }
          } else if (field.type === 'number') {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            const raw = el ? el.value.trim() : '';
            out[field.key] = raw === '' ? null : Number(raw);
          } else {
            const el = document.querySelector('[data-field="' + field.key + '"]');
            if (el) out[field.key] = el.value;
          }
        });
        return out;
      }

      async function saveRecord(event) {
        event.preventDefault();
        setMsg('');
        let payload;
        try {
          payload = readEditorValue();
        } catch (e) {
          setMsg('读取表单失败：' + e.message, true);
          return;
        }
        if (state.entity === 'samples') {
          const taxVal = String(payload.tax_id || '').trim();
          const validTax = taxVal && (state.data.taxonomy || []).some(function (t) { return String(t.id) === taxVal; });
          if (!validTax) {
            setMsg('分类 TAXid 必须从下拉列表点选有效的 TAXid', true);
            return;
          }
        }
        if (state.entity === 'taxonomy') {
          delete payload.source_uses;
          const parentVal = String(payload.parent_tax_id || '').trim();
          const inheritedVal = String(payload.inherited_tax_id || '').trim();
          const validTaxVal = String(payload.valid_tax_id || '').trim();
          const typeSpeciesId = String(payload.type_species_id || '').trim();
          const typeSpeciesMode = String(payload.type_species_mode || '').trim();
          const taxType = String(payload.type || '').trim();
          const isSynonym = taxType === 'new synonym';
          const isDesignation = taxType === 'type species designation';
          const isGenusNewTaxon = taxType === 'new taxon' && String(payload.level || '').trim().toLowerCase() === 'genus';
          const selfId = state.isNew ? '' : String((state.editing && state.editing.id) || payload.id || '');
          const inheritRequired = ['new combination', 'new status', 'new nomen', 'common record', 're-description'];
          const inheritableTypes = ['new taxon', 'new combination', 'new status', 'new nomen'];
          const typeSpeciesHostTypes = ['new taxon', 'new status', 'new nomen'];
          const forbiddenTypes = ['common record', 're-description', 'new synonym', 'type species designation'];
          function levelsCompatible(a, b) {
            const la = String(a || '').trim().toLowerCase();
            const lb = String(b || '').trim().toLowerCase();
            if (!la || !lb) return true;
            if (la === lb) return true;
            return (la === 'species' && lb === 'subspecies') || (la === 'subspecies' && lb === 'species');
          }
          function typeSpeciesError() {
            if (!typeSpeciesId) return '必须填写模式种 TAXid（type_species_id）';
            const sp = (state.data.taxonomy || []).find(function (t) { return String(t.id) === typeSpeciesId; });
            if (!sp || typeSpeciesId === selfId) return '模式种 TAXid 必须从下拉列表点选有效的已有 TAXid，且不能是自身';
            if (forbiddenTypes.indexOf(String(sp.type || '').trim()) !== -1) return '模式种不能是 common record / re-description / new synonym / 行为记录';
            if (['species', 'subspecies'].indexOf(String(sp.level || '').trim().toLowerCase()) === -1) return '模式种级别必须为 Species 或 Subspecies';
            return '';
          }
          if (inheritRequired.indexOf(taxType) !== -1 && !inheritedVal) {
            setMsg('该 Type 必须继承一个 TAXid（inherited_tax_id）', true);
            return;
          }
          if (isDesignation) {
            ['name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id', 'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url', 'valid_tax_id', 'verbatim_old_name'].forEach(function (k) { delete payload[k]; });
            payload.level = 'Genus';
            delete payload.type_species_mode;
            if (!inheritedVal) { setMsg('type species designation 必须继承属级 TAXid', true); return; }
            const host = (state.data.taxonomy || []).find(function (t) { return String(t.id) === inheritedVal; });
            if (!host || inheritedVal === selfId) { setMsg('继承属 TAXid 必须从下拉列表点选有效的已有 TAXid', true); return; }
            if (String(host.level || '').trim().toLowerCase() !== 'genus') { setMsg('被继承的 TAXid 级别必须为 Genus', true); return; }
            if (typeSpeciesHostTypes.indexOf(String(host.type || '').trim()) === -1) { setMsg('后续指定只能继承 new taxon / new status / new nomen 属级 TAXid', true); return; }
            const spErr = typeSpeciesError();
            if (spErr) { setMsg(spErr, true); return; }
            if (!String(payload.lit_id || '').trim()) { setMsg('type species designation 必须填写文献 LITid', true); return; }
          } else if (isGenusNewTaxon) {
            if (['monotypy', 'original_designation', 'tautonymy'].indexOf(typeSpeciesMode) === -1) { setMsg('属级 new taxon 必须选择模式种指定方式（单型 / 原始指定 / 同型）', true); return; }
            const spErr = typeSpeciesError();
            if (spErr) { setMsg(spErr, true); return; }
          } else {
            delete payload.type_species_mode;
            delete payload.type_species_id;
          }
          if (isSynonym) {
            ['name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id', 'valid_aphia_id', 'status', 'parent_tax_id', 'zoobank', 'molluscabase_url'].forEach(function (k) { delete payload[k]; });
            if (!validTaxVal) {
              setMsg('new synonym 必须指定新分类 TAXid（valid_tax_id）', true);
              return;
            }
            const newTarget = (state.data.taxonomy || []).find(function (t) { return String(t.id) === validTaxVal; });
            if (!newTarget || validTaxVal === selfId) {
              setMsg('指定新分类 TAXid 必须从下拉列表点选有效的已有 TAXid，且不能是自身', true);
              return;
            }
            if (forbiddenTypes.indexOf(String(newTarget.type || '').trim()) !== -1) {
              setMsg('指定的新分类不能是 common record / re-description / new synonym / 行为记录', true);
              return;
            }
            if (!String(payload.lit_id || '').trim()) {
              setMsg('new synonym 必须填写建立异名关系的文献 LITid', true);
              return;
            }
            let oldTarget = null;
            if (inheritedVal) {
              oldTarget = (state.data.taxonomy || []).find(function (t) { return String(t.id) === inheritedVal; });
              if (!oldTarget || inheritedVal === selfId || inheritedVal === validTaxVal) {
                setMsg('旧名 TAXid 必须存在且不能与自身或新名相同', true);
                return;
              }
              if (forbiddenTypes.indexOf(String(oldTarget.type || '').trim()) !== -1) {
                setMsg('旧名不能是 common record / re-description / new synonym / 行为记录', true);
                return;
              }
              if (!levelsCompatible(oldTarget.level, newTarget.level)) {
                setMsg('旧名与新名的级别必须相同（Species 与 Subspecies 可互相异名）', true);
                return;
              }
              const oldValid = String(oldTarget.valid_tax_id || '').trim();
              if (oldValid && oldValid !== inheritedVal && oldValid !== validTaxVal) {
                setMsg('旧名 TAXid 的 valid_tax_id 与指定新分类不一致', true);
                return;
              }
            }
          } else if (inheritedVal) {
            const target = (state.data.taxonomy || []).find(function (t) { return String(t.id) === inheritedVal; });
            if (!target || inheritedVal === selfId) {
              setMsg('继承 TAXid 必须从下拉列表点选有效的已有 TAXid', true);
              return;
            }
            if (inheritableTypes.indexOf(String(target.type || '').trim()) === -1) {
              setMsg('被继承的 TAXid 类型必须为 new taxon / new combination / new status / new nomen（不能继承 common record / re-description）', true);
              return;
            }
          }
          if (taxType === 'common record') {
            payload.name = '';
          } else if (taxType === 're-description') {
            payload.name = '';
            delete payload.level;
          } else if (!isSynonym && !isDesignation && !String(payload.name || '').trim()) {
            setMsg('学名不能为空（common record / re-description / new synonym / type species designation 除外）', true);
            return;
          } else if (!isSynonym && !isDesignation && !String(payload.level || '').trim()) {
            setMsg('请选择 Level', true);
            return;
          }
          if (!isSynonym && !isDesignation && parentVal) {
            const valid = parentVal !== selfId && (state.data.taxonomy || []).some(function (t) { return String(t.id) === parentVal; });
            if (!valid) {
              setMsg('上一级分类必须从下拉列表点选有效的 TAXid', true);
              return;
            }
          }
          const litVal = String(payload.lit_id || '').trim();
          if (taxType === 're-description' && !litVal) {
            setMsg('re-description 必须填写重新描述文献的 LITid', true);
            return;
          }
          if (litVal) {
            const validLit = (state.data.literature || []).some(function (l) { return String(l.id) === litVal; });
            if (!validLit) {
              setMsg('母级文献必须从下拉列表点选有效的 LITid', true);
              return;
            }
          }
        }
        try {
          const res = await fetch('/api/dctm/admin/' + state.entity, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            setMsg('保存失败：' + (data.error || ('HTTP ' + res.status)), true);
            return;
          }
          setMsg('已保存：' + (data.id || ''));
          await reloadAll();
          const id = data.id;
          const rec = (state.data[state.entity] || []).find(function (x) { return x.id === id; });
          if (rec) {
            state.editing = clone(rec);
            state.isNew = false;
          }
          renderTabs();
          renderList();
          renderEditor();
        } catch (e) {
          setMsg('保存失败：' + e.message, true);
        }
      }

      async function deleteRecord() {
        if (!state.editing || state.isNew) return;
        const id = state.editing.id;
        if (!confirm('确定删除 ' + id + '？此操作会写入本地 JSON 文件。')) return;
        try {
          const res = await fetch('/api/dctm/admin/' + state.entity + '/' + encodeURIComponent(id), { method: 'DELETE' });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            setMsg('删除失败：' + (data.error || ('HTTP ' + res.status)), true);
            return;
          }
          state.editing = null;
          state.isNew = false;
          setMsg('已删除：' + id);
          await reloadAll();
          renderTabs();
          renderList();
          renderEditor();
        } catch (e) {
          setMsg('删除失败：' + e.message, true);
        }
      }

      function renderTaxDatalist() {
        $('adminTaxList').innerHTML = (state.data.taxonomy || []).map(function (t) {
          return '<option value="' + esc(t.id || '') + '">' + esc((t.name || '') + ' · ' + (t.level || '')) + '</option>';
        }).join('');
      }

      async function reloadAll() {
        const keys = Object.keys(ENTITIES);
        const results = await Promise.all(keys.map(function (k) {
          return fetch('/api/dctm/admin/' + k, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error(k + ' HTTP ' + r.status);
            return r.json();
          });
        }));
        keys.forEach(function (k, i) { state.data[k] = results[i] || []; });
        renderTaxDatalist();
      }

      function startNew() {
        const cfg = ENTITIES[state.entity];
        const blank = {};
        cfg.fields.forEach(function (f) {
          if (f.type === 'compartment-checkboxes' || f.type === 'gene-checkboxes' || f.type === 'features' || f.type === 'comma-list' || f.type === 'semicolon-list' || f.type === 'lines-list' || f.type === 'voucher-json') blank[f.key] = [];
          else if (f.type === 'checkbox') blank[f.key] = false;
          else if (f.type === 'select') blank[f.key] = f.options && f.options.length ? f.options[0][0] : '';
          else blank[f.key] = '';
        });
        if (state.entity === 'samples') {
          blank.country = 'China';
          blank.province = '';
          blank.type_status = 'non_type';
          blank.voucher = [];
          blank.latitude = 0;
          blank.longitude = 0;
          blank.bioproject = '';
          blank.biosample = '';
          blank.images = [];
        }
        if (state.entity === 'molecular') {
          blank.smp_ids = [];
          blank.tags = [];
          blank.features = [{ name: '', location: '', gene_ids: [] }];
        }
        state.editing = blank;
        state.isNew = true;
        setMsg('');
        renderList();
        renderEditor();
      }

      $('searchInput').addEventListener('input', function () {
        state.search = this.value;
        renderList();
      });
      $('newBtn').addEventListener('click', startNew);

      async function init() {
        try {
          await reloadAll();
          renderTabs();
          renderList();
          renderEditor();
        } catch (e) {
          setMsg('加载失败：' + e.message, true);
        }
      }
      init();
    })();
  </script>
</body>
</html>
"""

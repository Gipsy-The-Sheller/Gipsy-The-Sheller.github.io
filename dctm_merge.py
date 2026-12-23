DCTM_MERGE_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>DCTM Merge · Overlay diff</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Crect width=%2764%27 height=%2764%27 rx=%2714%27 fill=%27%234e699a%27/%3E%3Ctext x=%2732%27 y=%2743%27 text-anchor=%27middle%27 font-family=%27Segoe UI,Arial%27 font-size=%2732%27 font-weight=%27700%27 fill=%27white%27%3EM%3C/text%3E%3C/svg%3E">
  <link rel="stylesheet" href="/assets/css/tokens.css?v=20261247">
  <link rel="stylesheet" href="/assets/css/base.css?v=20261247">
  <link rel="stylesheet" href="/assets/css/components.css?v=20261248">
  <link rel="stylesheet" href="/assets/css/dctm-merge.css?v=20261250">
  <script src="/assets/js/vendor/vue.global.prod.js?v=20261217"></script>
  <script src="/assets/js/i18n.js?v=20261217"></script>
  <script src="/assets/js/site.js?v=20261233"></script>
</head>
<body>
  <div id="app" v-cloak>
    <site-header active="dctm"></site-header>

    <main class="container page-shell merge-shell">
      <header class="page-head merge-page-head">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a href="/">{{ L('首页', 'Home') }}</a>
          <span class="sep">/</span>
          <a href="/dctm/">{{ L('中国陆贝数据库', 'DCTM Database') }}</a>
          <span class="sep">/</span>
          <span>{{ L('Overlay 合并', 'Overlay merge') }}</span>
        </nav>
        <div class="page-title-row">
          <div>
            <h1>{{ L('DCTM Overlay 合并 · Web Merge', 'DCTM Overlay Merge · Web') }}</h1>
            <p class="page-lede">{{ L('导入外部 overlay JSON，自动计算其与当前正式数据的全部 diff；每项按类别打标签并按主要类别排序，以 Git 风格左右两列卡片对照当前数据与导入结果，用 + / − 决定纳入或排除。所有数据与操作仅在本机 127.0.0.1 可访问。', 'Import an external overlay JSON to compute all diffs against current canonical data. Every item is tagged by category and sorted by primary category, shown as Git-style side-by-side cards (current vs incoming), with + / − controls to include or exclude each change. Everything is localhost (127.0.0.1) only.') }}</p>
          </div>
          <div class="merge-head-badges">
            <span class="placeholder-chip">{{ L('仅本机 127.0.0.1', 'Localhost only') }}</span>
            <a class="btn btn-ghost btn-sm" href="/dctm/admin">{{ L('管理后台', 'Admin') }}</a>
            <a class="btn btn-ghost btn-sm" href="/dctm/">{{ L('返回 DCTM', 'Back to DCTM') }}</a>
          </div>
        </div>
      </header>

      <section class="panel acrylic merge-import-panel">
        <div class="panel-head">
          <h2>{{ L('1. 导入外部 Overlay JSON', '1. Import external overlay JSON') }}</h2>
          <span class="panel-latin">dctm-overlay</span>
        </div>
        <div class="merge-import-row">
          <div class="merge-dropzone" :class="{ dragging: dragOver, 'is-busy': busy }" @dragover.prevent="dragOver = true" @dragleave.prevent="dragOver = false" @drop.prevent="onDrop">
            <div class="merge-dropzone-icon" aria-hidden="true">⇄</div>
            <div class="merge-dropzone-copy">
              <strong>{{ L('选择或拖入 overlay JSON', 'Choose or drop an overlay JSON') }}</strong>
              <span class="form-hint">{{ L('支持主站 / 沉浸式维护导出的 dctm-overlay JSON', 'Supports dctm-overlay JSON exported from the main site or immersive maintenance') }}</span>
            </div>
            <div class="merge-dropzone-actions">
              <button type="button" class="btn btn-primary" :disabled="busy || loadingCanonical" @click="triggerFileInput">{{ L('选择 JSON 文件', 'Choose JSON file') }}</button>
              <button v-if="overlay" type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="clearOverlay">{{ L('清除当前', 'Clear') }}</button>
            </div>
            <input ref="fileInput" type="file" accept=".json,application/json" class="sr-only" @change="onFileInputChange">
          </div>
          <div class="merge-import-meta" v-if="overlay">
            <div class="merge-meta-file"><strong>{{ overlay.fileName }}</strong></div>
            <div class="merge-meta-line"><span>{{ L('diff 条目', 'Diff items') }}:</span> <strong>{{ items.length }}</strong></div>
            <div class="merge-meta-line" v-if="overlay.reviewer && overlay.reviewer.name"><span>{{ L('提交者', 'Reviewer') }}:</span> {{ overlay.reviewer.name }}<span v-if="overlay.reviewer.contact"> · {{ overlay.reviewer.contact }}</span></div>
            <div class="merge-meta-line" v-if="overlay.created_at"><span>{{ L('导出时间', 'Created') }}:</span> {{ formatDateTime(overlay.created_at) }}</div>
            <div class="merge-meta-line" v-if="overlay.tool"><span>{{ L('来源工具', 'Tool') }}:</span> {{ overlay.tool }}</div>
            <div class="merge-meta-line" v-if="overlay.base && overlay.base.counts"><span>{{ L('基线计数', 'Base counts') }}:</span> {{ baseCountsText }}</div>
            <div class="merge-meta-line" v-if="overlay.context && overlay.context.lit_id"><span>LITid:</span> <code>{{ overlay.context.lit_id }}</code></div>
          </div>
          <div class="merge-import-meta merge-import-hint" v-else>
            <p class="form-hint">{{ L('页面会自动加载当前正式数据，将 overlay 中的新增、字段编辑、删除、审核和核验逐项展开为 diff。', 'Canonical data loads automatically; overlay creations, field edits, deletions, reviews and verifications are expanded into individual diffs.') }}</p>
            <p v-if="loadingCanonical" class="state-line">{{ L('正在加载正式数据...', 'Loading canonical data...') }}</p>
            <p v-else-if="canonicalError" class="merge-alert error">{{ canonicalError }}</p>
            <p v-else class="merge-ready-line"><span class="merge-dot ok"></span>{{ L('正式数据已就绪', 'Canonical data ready') }} · {{ canonicalCountsText }}</p>
          </div>
        </div>
        <p v-if="importError" class="merge-alert error">{{ importError }}</p>
      </section>

      <template v-if="overlay">
        <div class="merge-stats">
          <div class="merge-stat">
            <span class="n">{{ items.length }}</span>
            <span class="l">{{ L('全部 diff', 'All diffs') }}</span>
          </div>
          <div class="merge-stat plus">
            <span class="n">{{ includedCount }}</span>
            <span class="l">{{ L('已纳入 +', 'Included +') }}</span>
          </div>
          <div class="merge-stat minus">
            <span class="n">{{ excludedCount }}</span>
            <span class="l">{{ L('已排除 −', 'Excluded −') }}</span>
          </div>
          <div class="merge-stat warn">
            <span class="n">{{ warningCount }}</span>
            <span class="l">{{ L('提示 / 冲突', 'Warnings') }}</span>
          </div>
        </div>

        <section class="panel acrylic merge-summary-panel">
          <div class="panel-head">
            <h2>{{ L('2. Diff 总结与类别', '2. Diff summary & categories') }}</h2>
            <span class="panel-latin">Summary</span>
          </div>
          <p class="merge-summary-sentence">{{ summarySentence }}</p>
          <div class="merge-summary-group">
            <span class="merge-summary-group-label">{{ L('主要类别（数据集）', 'Primary categories (datasets)') }}</span>
            <div class="merge-summary-chips">
              <button type="button" v-for="row in datasetStats" :key="row.key" class="merge-summary-chip" :class="{ active: filters.dataset === row.key }" @click="toggleFilter('dataset', row.key)">
                <span class="merge-tag" :class="'ds-' + row.key">{{ datasetLabel(row.key) }}</span>
                <strong>{{ row.included }}/{{ row.total }}</strong>
                <small>{{ row.actions }}</small>
              </button>
            </div>
          </div>
          <div class="merge-summary-group">
            <span class="merge-summary-group-label">{{ L('变更类型', 'Change types') }}</span>
            <div class="merge-summary-chips">
              <button type="button" v-for="row in actionStats" :key="row.key" class="merge-summary-chip" :class="{ active: filters.action === row.key }" @click="toggleFilter('action', row.key)">
                <span class="merge-tag" :class="'action-' + row.key">{{ actionLabel(row.key) }}</span>
                <strong>{{ row.included }}/{{ row.total }}</strong>
              </button>
            </div>
          </div>
        </section>

        <section class="panel acrylic merge-controls-panel">
          <div class="panel-head">
            <h2>{{ L('3. 筛选、排序与合并操作', '3. Filter, sort & merge actions') }}</h2>
            <span class="panel-latin">Controls</span>
          </div>
          <div class="merge-toolbar">
            <input class="input merge-search" type="search" v-model="filters.query" :placeholder="L('搜索 ID、学名、字段、值、标签...', 'Search ID, name, field, value, tag...')">
            <select class="input merge-select" v-model="filters.dataset" :aria-label="L('按数据集筛选', 'Filter by dataset')">
              <option value="all">{{ L('全部类别', 'All datasets') }}</option>
              <option v-for="d in datasetKeys" :key="d" :value="d">{{ datasetLabel(d) }}</option>
            </select>
            <select class="input merge-select" v-model="filters.action" :aria-label="L('按变更类型筛选', 'Filter by change type')">
              <option value="all">{{ L('全部变更类型', 'All change types') }}</option>
              <option v-for="a in actionKeys" :key="a" :value="a">{{ actionLabel(a) }}</option>
            </select>
            <select class="input merge-select" v-model="filters.status" :aria-label="L('按选择状态筛选', 'Filter by selection status')">
              <option value="all">{{ L('全部状态', 'All statuses') }}</option>
              <option value="included">{{ L('已纳入 +', 'Included +') }}</option>
              <option value="excluded">{{ L('已排除 −', 'Excluded −') }}</option>
              <option value="warnings">{{ L('仅提示 / 冲突', 'Warnings only') }}</option>
            </select>
            <select class="input merge-select" v-model="sortBy" :aria-label="L('排序方式', 'Sort by')">
              <option value="dataset">{{ L('按主要类别排序（数据集）', 'Sort by primary category (dataset)') }}</option>
              <option value="action">{{ L('按变更类型排序', 'Sort by change type') }}</option>
            </select>
            <button type="button" class="btn btn-ghost btn-sm merge-all-plus" :disabled="busy || !items.length" @click="assignAll(true)">+ {{ L('全部纳入', 'Include all') }}</button>
            <button type="button" class="btn btn-ghost btn-sm merge-all-minus" :disabled="busy || !items.length" @click="assignAll(false)">− {{ L('全部排除', 'Exclude all') }}</button>
          </div>
          <div class="merge-action-row">
            <button type="button" class="btn btn-ghost" :disabled="busy || !overlay" @click="downloadFiltered">{{ L('下载筛选后的 JSON', 'Download filtered JSON') }}</button>
            <button type="button" class="btn btn-ghost" :disabled="busy || includedCount === 0 || applied" @click="runMerge(true)">{{ L('预检（dry-run）', 'Preflight (dry-run)') }}</button>
            <button type="button" class="btn btn-primary" :disabled="busy || includedCount === 0 || applied" @click="runMerge(false)">{{ applied ? L('已应用', 'Applied') : L('应用所选并写入正式数据', 'Apply selected & write canonical data') }}</button>
            <span class="form-hint merge-action-hint" v-if="!applied">{{ L('「+」表示纳入合并，「−」表示排除；写入前建议先预检。', '“+” includes a diff, “−” excludes it. Preflight is recommended before writing.') }}</span>
            <span class="form-hint merge-action-hint" v-else>{{ L('本次合并已写入，请检查 git diff 后提交。', 'Applied to canonical data; review git diff and commit when ready.') }}</span>
          </div>
          <p v-if="reportMessage" class="merge-alert" :class="reportIsError ? 'error' : 'ok'">{{ reportMessage }}</p>
          <div v-if="report" class="merge-report">
            <div class="merge-report-head">
              <strong>{{ reportTitle }}</strong>
              <span class="merge-report-badges">
                <span class="merge-tag">{{ L('编辑', 'Edits') }} {{ report.counts.edits_applied }}</span>
                <span class="merge-tag">{{ L('新增', 'Creations') }} {{ report.counts.creations_applied }}</span>
                <span class="merge-tag">{{ L('删除', 'Deletions') }} {{ report.counts.deletions_applied }}</span>
                <span class="merge-tag">{{ L('审核', 'Reviews') }} {{ report.counts.reviews }}</span>
                <span class="merge-tag">{{ L('核验', 'Verifications') }} {{ report.counts.verifications_applied }}</span>
                <span class="merge-tag" :class="{ 'tag-danger': report.counts.conflicts > 0 }">{{ L('冲突', 'Conflicts') }} {{ report.counts.conflicts }}</span>
                <span class="merge-tag">{{ L('失效核验', 'Stale') }} {{ report.counts.stale_marked }}</span>
              </span>
            </div>
            <div v-if="report.conflicts && report.conflicts.length" class="merge-conflict-list">
              <div class="merge-conflict-row" v-for="(c, i) in report.conflicts" :key="i">
                <span class="merge-tag tag-danger">{{ c.type || 'conflict' }}</span>
                <span>{{ c.dataset || '' }}:{{ c.id || '' }}<span v-if="c.field"> · {{ c.field }}</span></span>
                <span class="form-hint">{{ c.reason }}</span>
              </div>
            </div>
            <p v-if="report.overview_rebuilt" class="form-hint">{{ L('dctm_overview.json 已自动重建。', 'dctm_overview.json rebuilt automatically.') }}</p>
            <p v-if="report.overview_error" class="merge-alert error">{{ report.overview_error }}</p>
          </div>
        </section>

        <div v-if="!groupedItems.length" class="panel acrylic merge-empty-panel">
          <p class="state-line">{{ L('没有匹配当前筛选条件的 diff。', 'No diffs match the current filters.') }}</p>
        </div>

        <div class="merge-groups" v-else>
          <section class="merge-group" v-for="group in groupedItems" :key="group.key">
            <header class="merge-group-head">
              <div class="merge-group-title">
                <span class="merge-tag" :class="group.key === 'taxonomy' || group.key === 'literature' || group.key === 'sample' || group.key === 'molecular' || group.key === 'taxonomist' || group.key === 'institution' || group.key === 'ortholog' || group.key === 'zjxc' ? ('ds-' + group.key) : ('action-' + group.key)">{{ groupLabel(group) }}</span>
                <span class="merge-group-count">{{ group.items.length }} {{ L('项', 'items') }}</span>
                <span class="form-hint">{{ L('已纳入', 'included') }} {{ group.included }}/{{ group.items.length }}</span>
              </div>
              <div class="merge-group-actions">
                <button type="button" class="merge-op-btn plus" :disabled="busy" :title="L('全组纳入 (+)', 'Include whole group (+)')" @click="assignGroup(group, true)">+</button>
                <button type="button" class="merge-op-btn minus" :disabled="busy" :title="L('全组排除 (−)', 'Exclude whole group (−)')" @click="assignGroup(group, false)">−</button>
              </div>
            </header>

            <article class="merge-diff-item" v-for="item in group.items" :key="item.key" :class="{ 'is-excluded': !item.included, 'is-included': item.included, 'has-warning': item.warnings.length }">
              <header class="merge-diff-head">
                <div class="merge-diff-main">
                  <div class="merge-tags">
                    <span class="merge-tag merge-tag-primary" :class="'ds-' + item.dataset">{{ datasetLabel(item.dataset) }}</span>
                    <span class="merge-tag" :class="'action-' + item.action">{{ actionLabel(item.action) }}</span>
                    <span v-if="item.field" class="merge-tag tag-field">{{ fieldLabel(item.field) }} <code>{{ item.field }}</code></span>
                    <span v-if="item.recordType" class="merge-tag tag-subtype">{{ item.recordType }}</span>
                    <span v-for="(w, wi) in item.warnings" :key="wi" class="merge-tag tag-warning" :title="w.message">{{ L(w.zh, w.en) }}</span>
                    <span v-if="!item.included" class="merge-tag tag-excluded">{{ L('已排除', 'Excluded') }}</span>
                  </div>
                  <div class="merge-diff-title">
                    <strong>{{ item.title }}</strong>
                    <code>{{ item.dataset }}:{{ item.recordId }}</code>
                    <span v-if="item.at" class="form-hint">· {{ formatDateTime(item.at) }}</span>
                  </div>
                </div>
                <div class="merge-diff-actions" role="group" :aria-label="L('纳入或排除此项', 'Include or exclude this diff')">
                  <button type="button" class="merge-op-btn plus" :class="{ active: item.included }" :aria-pressed="item.included ? 'true' : 'false'" :title="L('纳入合并 (+)', 'Include in merge (+)')" :aria-label="L('纳入合并', 'Include in merge')" @click="setItemIncluded(item, true)">+</button>
                  <button type="button" class="merge-op-btn minus" :class="{ active: !item.included }" :aria-pressed="!item.included ? 'true' : 'false'" :title="L('排除此项 (−)', 'Exclude from merge (−)')" :aria-label="L('排除此项', 'Exclude from merge')" @click="setItemIncluded(item, false)">−</button>
                </div>
              </header>

              <div class="merge-diff-columns">
                <section class="merge-diff-card old" :class="{ 'is-missing': item.oldCard.missing }">
                  <header class="merge-card-head">
                    <span class="merge-card-side old">− {{ L('当前 / CURRENT', 'CURRENT') }}</span>
                    <span class="merge-card-record-id"><code>{{ item.recordId }}</code></span>
                  </header>
                  <div class="merge-card-body">
                    <p v-if="item.oldCard.missing" class="merge-card-empty">{{ item.oldCard.missingType === 'new' ? L('当前正式数据中不存在该记录（新建）', 'Not present in canonical data (new record)') : L('当前正式数据中不存在该记录', 'Not present in canonical data') }}</p>
                    <template v-else>
                      <div class="merge-card-title" v-if="item.oldCard.title">{{ item.oldCard.title }}</div>
                      <div class="merge-field-row" v-for="f in item.oldCard.fields" :key="f.key" :class="f.kind">
                        <div class="merge-field-label">{{ fieldLabel(f.key) }} <code v-if="!f.synthetic">{{ f.key }}</code></div>
                        <div class="merge-field-value">
                          <pre v-if="f.display">{{ f.display }}</pre>
                          <span v-else class="merge-field-empty">{{ f.emptyLabel || '—' }}</span>
                        </div>
                      </div>
                      <p v-if="!item.oldCard.fields.length" class="merge-card-empty">—</p>
                    </template>
                  </div>
                </section>

                <section class="merge-diff-card new" :class="{ 'is-missing': item.newCard.missing }">
                  <header class="merge-card-head">
                    <span class="merge-card-side new">+ {{ L('导入 / INCOMING', 'INCOMING') }}</span>
                    <span class="merge-card-record-id"><code>{{ item.recordId }}</code></span>
                  </header>
                  <div class="merge-card-body">
                    <p v-if="item.newCard.missing" class="merge-card-empty">{{ item.newCard.missingType === 'deleted' ? L('该记录将被删除', 'This record will be deleted') : L('导入结果中不存在该记录', 'Not present in incoming overlay') }}</p>
                    <template v-else>
                      <div class="merge-card-title" v-if="item.newCard.title">{{ item.newCard.title }}</div>
                      <div class="merge-field-row" v-for="f in item.newCard.fields" :key="f.key" :class="f.kind">
                        <div class="merge-field-label">{{ fieldLabel(f.key) }} <code v-if="!f.synthetic">{{ f.key }}</code></div>
                        <div class="merge-field-value">
                          <pre v-if="f.display">{{ f.display }}</pre>
                          <span v-else class="merge-field-empty">{{ f.emptyLabel || '—' }}</span>
                        </div>
                      </div>
                      <p v-if="!item.newCard.fields.length" class="merge-card-empty">—</p>
                    </template>
                  </div>
                </section>
              </div>
            </article>
          </section>
        </div>
        <section class="panel acrylic merge-controls-panel merge-controls-panel-bottom">
          <div class="panel-head">
            <h2>{{ L('3. 筛选、排序与合并操作', '3. Filter, sort & merge actions') }}</h2>
            <span class="panel-latin">Controls</span>
          </div>
          <div class="merge-toolbar">
            <input class="input merge-search" type="search" v-model="filters.query" :placeholder="L('搜索 ID、学名、字段、值、标签...', 'Search ID, name, field, value, tag...')">
            <select class="input merge-select" v-model="filters.dataset" :aria-label="L('按数据集筛选', 'Filter by dataset')">
              <option value="all">{{ L('全部类别', 'All datasets') }}</option>
              <option v-for="d in datasetKeys" :key="d" :value="d">{{ datasetLabel(d) }}</option>
            </select>
            <select class="input merge-select" v-model="filters.action" :aria-label="L('按变更类型筛选', 'Filter by change type')">
              <option value="all">{{ L('全部变更类型', 'All change types') }}</option>
              <option v-for="a in actionKeys" :key="a" :value="a">{{ actionLabel(a) }}</option>
            </select>
            <select class="input merge-select" v-model="filters.status" :aria-label="L('按选择状态筛选', 'Filter by selection status')">
              <option value="all">{{ L('全部状态', 'All statuses') }}</option>
              <option value="included">{{ L('已纳入 +', 'Included +') }}</option>
              <option value="excluded">{{ L('已排除 −', 'Excluded −') }}</option>
              <option value="warnings">{{ L('仅提示 / 冲突', 'Warnings only') }}</option>
            </select>
            <select class="input merge-select" v-model="sortBy" :aria-label="L('排序方式', 'Sort by')">
              <option value="dataset">{{ L('按主要类别排序（数据集）', 'Sort by primary category (dataset)') }}</option>
              <option value="action">{{ L('按变更类型排序', 'Sort by change type') }}</option>
            </select>
            <button type="button" class="btn btn-ghost btn-sm merge-all-plus" :disabled="busy || !items.length" @click="assignAll(true)">+ {{ L('全部纳入', 'Include all') }}</button>
            <button type="button" class="btn btn-ghost btn-sm merge-all-minus" :disabled="busy || !items.length" @click="assignAll(false)">− {{ L('全部排除', 'Exclude all') }}</button>
          </div>
          <div class="merge-action-row">
            <button type="button" class="btn btn-ghost" :disabled="busy || !overlay" @click="downloadFiltered">{{ L('下载筛选后的 JSON', 'Download filtered JSON') }}</button>
            <button type="button" class="btn btn-ghost" :disabled="busy || includedCount === 0 || applied" @click="runMerge(true)">{{ L('预检（dry-run）', 'Preflight (dry-run)') }}</button>
            <button type="button" class="btn btn-primary" :disabled="busy || includedCount === 0 || applied" @click="runMerge(false)">{{ applied ? L('已应用', 'Applied') : L('应用所选并写入正式数据', 'Apply selected & write canonical data') }}</button>
            <span class="form-hint merge-action-hint" v-if="!applied">{{ L('「+」表示纳入合并，「−」表示排除；写入前建议先预检。', '“+” includes a diff, “−” excludes it. Preflight is recommended before writing.') }}</span>
            <span class="form-hint merge-action-hint" v-else>{{ L('本次合并已写入，请检查 git diff 后提交。', 'Applied to canonical data; review git diff and commit when ready.') }}</span>
          </div>
          <p v-if="reportMessage" class="merge-alert" :class="reportIsError ? 'error' : 'ok'">{{ reportMessage }}</p>
          <div v-if="report" class="merge-report">
            <div class="merge-report-head">
              <strong>{{ reportTitle }}</strong>
              <span class="merge-report-badges">
                <span class="merge-tag">{{ L('编辑', 'Edits') }} {{ report.counts.edits_applied }}</span>
                <span class="merge-tag">{{ L('新增', 'Creations') }} {{ report.counts.creations_applied }}</span>
                <span class="merge-tag">{{ L('删除', 'Deletions') }} {{ report.counts.deletions_applied }}</span>
                <span class="merge-tag">{{ L('审核', 'Reviews') }} {{ report.counts.reviews }}</span>
                <span class="merge-tag">{{ L('核验', 'Verifications') }} {{ report.counts.verifications_applied }}</span>
                <span class="merge-tag" :class="{ 'tag-danger': report.counts.conflicts > 0 }">{{ L('冲突', 'Conflicts') }} {{ report.counts.conflicts }}</span>
                <span class="merge-tag">{{ L('失效核验', 'Stale') }} {{ report.counts.stale_marked }}</span>
              </span>
            </div>
            <div v-if="report.conflicts && report.conflicts.length" class="merge-conflict-list">
              <div class="merge-conflict-row" v-for="(c, i) in report.conflicts" :key="i">
                <span class="merge-tag tag-danger">{{ c.type || 'conflict' }}</span>
                <span>{{ c.dataset || '' }}:{{ c.id || '' }}<span v-if="c.field"> · {{ c.field }}</span></span>
                <span class="form-hint">{{ c.reason }}</span>
              </div>
            </div>
            <p v-if="report.overview_rebuilt" class="form-hint">{{ L('dctm_overview.json 已自动重建。', 'dctm_overview.json rebuilt automatically.') }}</p>
            <p v-if="report.overview_error" class="merge-alert error">{{ report.overview_error }}</p>
          </div>
        </section>

      </template>

      <section v-else-if="loadingCanonical" class="panel acrylic merge-loading-panel">
        <p class="state-line">{{ L('正在加载正式数据...', 'Loading canonical data...') }}</p>
      </section>
    </main>

    <site-footer license="CC BY-SA 4.0" license-url="https://creativecommons.org/licenses/by-sa/4.0/"></site-footer>
  </div>

  <script src="/assets/js/dctm-merge.js?v=20261249"></script>
</body>
</html>
"""

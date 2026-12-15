/* DCTM review clone — read-only viewer for 2019–2024 extracted literature data. */
(function () {
  'use strict';

  const REVIEW_STORAGE_KEY = 'dctm-review-clone-2019-2024-v1';
  const REVIEWER_STORAGE_KEY = 'dctm-review-clone-2019-2024-reviewer-v1';
  const REVIEW_EMAIL = 'zjxmolls@outlook.com';
  const EMPTY_REVIEW = Object.freeze({ status: '', note: '', updated: '' });

  const CHANGE_LABELS = {
    new_species: ['新种', 'new species'],
    new_combination: ['新组合', 'new combination'],
    new_genus: ['新属', 'new genus'],
    new_synonym: ['新异名', 'new synonym'],
    new_subspecies: ['新亚种', 'new subspecies']
  };

  const DESC_FIELD_LABELS = {
    treatment_snippet: ['处理片段', 'treatment snippet'],
    distribution: ['分布', 'distribution'],
    diagnosis: ['鉴别特征', 'diagnosis'],
    description: ['描述', 'description'],
    type_material: ['模式材料', 'type material'],
    remarks: ['备注', 'remarks'],
    etymology: ['词源', 'etymology'],
    type_locality: ['模式产地', 'type locality'],
    material_examined: ['检查材料', 'material examined'],
    measurements: ['测量', 'measurements'],
    discussion: ['讨论', 'discussion'],
    habitat: ['生境', 'habitat'],
    ecology: ['生态', 'ecology'],
    chinese_name: ['中文名', 'Chinese name']
  };

  const VOUCHER_TYPE_LABELS = {
    holotype: ['正模', 'holotype'],
    paratype: ['副模', 'paratype'],
    voucher: ['凭证', 'voucher'],
    lectotype: ['选模', 'lectotype'],
    syntype: ['综模', 'syntype'],
    neotype: ['新模', 'neotype'],
    unmarked: ['未标注', 'unmarked']
  };

  const MOL_KIND_LABELS = {
    nucleotide: ['核酸序列', 'nucleotide'],
    bioproject: ['BioProject', 'BioProject'],
    biosample: ['BioSample', 'BioSample'],
    sra_run: ['SRA Run', 'SRA Run'],
    genome_assembly: ['基因组组装', 'genome assembly'],
    bold: ['BOLD', 'BOLD'],
    unknown: ['未知', 'unknown']
  };

  const REVIEW_STATUSES = ['approved', 'unsure', 'rejected'];
  const CHART_COLORS = ['#4e699a', '#3f577f', '#8ea2c4', '#ba3e45', '#33466b', '#6580ad'];

  function pad(num, len) {
    return String(num).padStart(len, '0');
  }

  function initialLang() {
    try {
      const q = new URLSearchParams(location.search).get('lang');
      if (q === 'zh' || q === 'en') return q;
      const saved = localStorage.getItem('gts-review-lang');
      if (saved === 'zh' || saved === 'en') return saved;
    } catch (e) { /* ignore */ }
    return 'zh';
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  const ReviewBox = {
    name: 'ReviewBox',
    props: {
      rid: { type: String, required: true }
    },
    template: `
      <div class="review-box">
        <div class="review-box-head">
          <span class="review-box-title">{{ $root.L('审核标记', 'Review mark') }}</span>
          <span v-if="$root.getReview(rid).status" class="review-badge" :class="$root.getReview(rid).status">{{ $root.statusLabel($root.getReview(rid).status) }}</span>
        </div>
        <div class="review-actions">
          <button type="button" class="review-btn approve" :class="{ active: $root.getReview(rid).status === 'approved' }" @click="$root.setReviewStatus(rid, 'approved')">{{ $root.L('通过', 'Approve') }}</button>
          <button type="button" class="review-btn unsure" :class="{ active: $root.getReview(rid).status === 'unsure' }" @click="$root.setReviewStatus(rid, 'unsure')">{{ $root.L('存疑', 'Unsure') }}</button>
          <button type="button" class="review-btn reject" :class="{ active: $root.getReview(rid).status === 'rejected' }" @click="$root.setReviewStatus(rid, 'rejected')">{{ $root.L('拒绝', 'Reject') }}</button>
          <button type="button" class="review-btn clear" :disabled="$root.getReview(rid).status === '' && $root.getReview(rid).note === ''" @click="$root.clearReview(rid)">{{ $root.L('清除', 'Clear') }}</button>
        </div>
        <textarea class="review-note" rows="2" :value="$root.getReview(rid).note" @input="$root.setReviewNote(rid, $event.target.value)" :placeholder="$root.L('审核备注（仅保存在当前浏览器）', 'Review note (saved in this browser only)')"></textarea>
      </div>
    `
  };

  const app = Vue.createApp({
    data() {
      return {
        lang: initialLang(),
        loading: true,
        error: '',
        activeTab: 'overview',
        overviewData: null,
        papers: [],
        changes: [],
        molecular: [],
        vouchers: [],
        descriptions: [],
        docMap: {},
        ridInfo: {},
        reviews: {},
        reviewer: { name: '', contact: '' },
        reviewEmail: REVIEW_EMAIL,
        submitOpen: false,
        toast: '',
        selected: { lit: null, tc: null, mol: null, vch: null, desc: null },

        litSearch: '',
        litYear: 'all',
        litPreset: 'all',
        litStatus: 'all',
        litSort: 'year_asc',
        litPage: 1,
        litPageSize: 24,

        tcSearch: '',
        tcType: 'all',
        tcYear: 'all',
        tcStatus: 'all',
        tcPaper: '',
        tcPage: 1,
        tcPageSize: 24,

        molSearch: '',
        molKind: 'all',
        molMarker: 'all',
        molOrigin: 'all',
        molYear: 'all',
        molStatus: 'all',
        molPaper: '',
        molPage: 1,
        molPageSize: 48,

        vchSearch: '',
        vchRepo: 'all',
        vchType: 'all',
        vchYear: 'all',
        vchStatus: 'all',
        vchPaper: '',
        vchPage: 1,
        vchPageSize: 48,

        descSearch: '',
        descField: 'all',
        descYear: 'all',
        descStatus: 'all',
        descPaper: '',
        descPage: 1,
        descPageSize: 36,

        modalItem: null,
        modalKind: '',
        modalReturnPaper: null
      };
    },

    computed: {
      counts() {
        return this.overviewData ? this.overviewData.counts : {};
      },
      changeTypeOptions() {
        const rows = this.overviewData ? this.overviewData.changes_by_type : [];
        return rows.map((row) => ({
          type: row.type,
          label: this.L(row.label_zh, row.label_en),
          count: row.count
        }));
      },
      paperYearOptions() {
        return this.overviewData ? (this.overviewData.papers_by_year || []) : [];
      },
      changeYearOptions() {
        return this.overviewData ? (this.overviewData.changes_by_year || []).filter((r) => r.count > 0) : [];
      },
      perTypeYears() {
        return this.overviewData && this.overviewData.per_type_by_year
          ? this.overviewData.per_type_by_year
          : { papers: [], changes: [], molecular: [], vouchers: [], descriptions: [] };
      },
      markerOptions() {
        return this.overviewData ? (this.overviewData.marker_counts || []) : [];
      },
      molKindOptions() {
        return (this.overviewData ? this.overviewData.molecular_kinds : []).map((row) => ({
          kind: row.kind,
          label: this.kindLabel(row.kind) + ' (' + row.count + ')',
          count: row.count
        }));
      },
      repoOptions() {
        return this.overviewData ? (this.overviewData.voucher_repositories || []) : [];
      },
      vchTypeOptions() {
        return this.overviewData ? (this.overviewData.voucher_types || []) : [];
      },
      descFieldOptions() {
        return this.overviewData ? (this.overviewData.description_fields || []) : [];
      },
      categoryRids() {
        return {
          lit: this.papers.map((p) => p._doc_id),
          tc: this.changes.map((r) => r._rid),
          mol: this.molecular.map((r) => r._rid),
          vch: this.vouchers.map((r) => r._rid),
          desc: this.descriptions.map((r) => r._rid)
        };
      },
      reviewStats() {
        const cats = this.categoryRids;
        const keys = ['lit', 'tc', 'mol', 'vch', 'desc'];
        const out = {};
        for (const key of keys) {
          const stats = { total: 0, approved: 0, unsure: 0, rejected: 0, pending: 0 };
          const rids = cats[key] || [];
          stats.total = rids.length;
          for (const rid of rids) {
            const status = this.statusOf(rid);
            if (status === 'approved') stats.approved += 1;
            else if (status === 'unsure') stats.unsure += 1;
            else if (status === 'rejected') stats.rejected += 1;
            else stats.pending += 1;
          }
          out[key] = stats;
        }
        return out;
      },
      reviewProgressRows() {
        const defs = [
          { key: 'lit', zh: '文献文档', en: 'Papers' },
          { key: 'tc', zh: '分类变更', en: 'Taxonomic changes' },
          { key: 'mol', zh: '分子资源', en: 'Molecular resources' },
          { key: 'vch', zh: '凭证标本', en: 'Voucher specimens' },
          { key: 'desc', zh: '描述字段', en: 'Description fields' }
        ];
        return defs.map((d) => Object.assign({}, d, this.reviewStats[d.key]));
      },
      markedCount() {
        let n = 0;
        for (const row of this.reviewProgressRows) n += row.approved + row.unsure + row.rejected;
        return n;
      },
      totalReviewItems() {
        return Number(this.counts.review_items || 0);
      },
      hasReviewMarks() {
        return Object.keys(this.reviews).length > 0;
      },
      reviewEntryCount() {
        return Object.keys(this.reviews).length;
      },
      reviewOverall() {
        const out = { total: 0, approved: 0, unsure: 0, rejected: 0, pending: 0 };
        for (const row of this.reviewProgressRows) {
          out.total += row.total;
          out.approved += row.approved;
          out.unsure += row.unsure;
          out.rejected += row.rejected;
          out.pending += row.pending;
        }
        return out;
      },
      reviewNoteCount() {
        let n = 0;
        Object.keys(this.reviews).forEach((rid) => {
          const entry = this.reviews[rid];
          if (entry && String(entry.note || '').trim()) n += 1;
        });
        return n;
      },
      mailtoHref() {
        const overall = this.reviewOverall;
        const name = String(this.reviewer.name || '').trim() || this.L('未署名审核者', 'Unnamed reviewer');
        const contact = String(this.reviewer.contact || '').trim();
        const subject = '[DCTM 2019–2024 审核] ' + name + ' · ' + this.markedCount + ' 条标记';
        const lines = [
          '您好，',
          '',
          '我参与了 DCTM 2019–2024 文献提取数据的众包审核，审核结果如下：',
          '- 审核标记：' + this.markedCount + ' 条（通过 ' + overall.approved + ' / 存疑 ' + overall.unsure + ' / 拒绝 ' + overall.rejected + '），含备注 ' + this.reviewNoteCount + ' 条'
        ];
        this.reviewProgressRows.forEach((row) => {
          lines.push('- ' + this.L(row.zh, row.en) + '：通过 ' + row.approved + ' / 存疑 ' + row.unsure + ' / 拒绝 ' + row.rejected + ' / 待审核 ' + row.pending + '（共 ' + row.total + '）');
        });
        lines.push('- 审核者：' + name + (contact ? '（' + contact + '）' : ''));
        lines.push('');
        lines.push('请查收随邮件发送的审核结果 JSON 附件（由审核页面“下载审核结果 JSON”生成）。');
        lines.push('如果无法添加附件，也可在页面“复制 JSON”后粘贴到本邮件正文。');
        lines.push('');
        lines.push('—— 来自 DCTM 2019–2024 审核预览页');
        return 'mailto:' + REVIEW_EMAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(lines.join('\r\n'));
      },
      reviewExportFilename() {
        const now = new Date();
        const stamp = now.getFullYear() + pad(now.getMonth() + 1, 2) + pad(now.getDate(), 2);
        const rawName = String(this.reviewer.name || '').trim();
        const safeName = rawName.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24) || 'review';
        return 'dctm-review-2019-2024-' + safeName + '-' + stamp + '.json';
      },

      filteredPapers() {
        const q = (this.litSearch || '').trim().toLowerCase();
        const year = this.litYear;
        const preset = this.litPreset;
        const status = this.litStatus;
        const list = this.papers.filter((p) => {
          const md = p.metadata || {};
          if (year !== 'all' && String(p.year) !== String(year)) return false;
          if (!this.statusMatch(p._doc_id, status)) return false;
          if (preset !== 'all') {
            if (preset === 'doi' && !md.doi) return false;
            if (preset === 'nodoi' && md.doi) return false;
            if (preset === 'dctm' && !p.dctm_lit_id) return false;
            if (preset === 'supplement' && !p.is_supplement) return false;
            if (preset === 'has_changes' && p._tax.length === 0) return false;
            if (preset === 'has_mol' && p._mol.length === 0) return false;
            if (preset === 'has_vouchers' && p._vch.length === 0) return false;
            if (preset === 'has_desc' && p._desc.length === 0) return false;
            if (preset === 'with_results' && (p._tax.length + p._mol.length + p._vch.length + p._desc.length) === 0) return false;
          }
          if (!q) return true;
          const hay = [
            p._doc_id, p.paper_id, md.title, md.authors, md.journal, md.year, md.doi, md.url,
            p.rel_path, p.dctm_lit_id, (p.markers || []).join(' '), p._searchExtras || ''
          ].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });
        const sorted = list.slice();
        if (this.litSort === 'year_desc') {
          sorted.sort((a, b) => String(b.year).localeCompare(String(a.year)) || String(a.rel_path).localeCompare(String(b.rel_path)));
        } else if (this.litSort === 'path') {
          sorted.sort((a, b) => String(a.rel_path).localeCompare(String(b.rel_path)));
        } else {
          sorted.sort((a, b) => String(a.year).localeCompare(String(b.year)) || String(a.rel_path).localeCompare(String(b.rel_path)));
        }
        return sorted;
      },
      litTotalPages() {
        return Math.max(1, Math.ceil(this.filteredPapers.length / this.litPageSize));
      },
      litCurrentPage() {
        return Math.min(Math.max(1, this.litPage), this.litTotalPages);
      },
      pagedPapers() {
        const start = (this.litCurrentPage - 1) * this.litPageSize;
        return this.filteredPapers.slice(start, start + this.litPageSize);
      },

      filteredChanges() {
        const q = (this.tcSearch || '').trim().toLowerCase();
        const type = this.tcType;
        const year = this.tcYear;
        const status = this.tcStatus;
        const paperId = this.tcPaper;
        const list = this.changes.filter((r) => {
          if (type !== 'all' && r.change_type !== type) return false;
          if (year !== 'all' && String(r.year) !== String(year)) return false;
          if (paperId && r.paper_id !== paperId) return false;
          if (!this.statusMatch(r._rid, status)) return false;
          if (!q) return true;
          const p = r._paper;
          const hay = [
            r._rid, r.taxon_name, r.related_names, r.change_type, r.rank, r.marker,
            r.context, r.rel_path, r.year, r.page, r.dctm_lit_id,
            p ? p._doc_id + ' ' + this.paperTitle(p) : ''
          ].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });
        return list.sort((a, b) => this.compareYearPathPage(a, b));
      },
      tcTotalPages() {
        return Math.max(1, Math.ceil(this.filteredChanges.length / this.tcPageSize));
      },
      tcCurrentPage() {
        return Math.min(Math.max(1, this.tcPage), this.tcTotalPages);
      },
      pagedChanges() {
        const start = (this.tcCurrentPage - 1) * this.tcPageSize;
        return this.filteredChanges.slice(start, start + this.tcPageSize);
      },

      filteredMolecular() {
        const q = (this.molSearch || '').trim().toLowerCase();
        const kind = this.molKind;
        const marker = this.molMarker;
        const origin = this.molOrigin;
        const year = this.molYear;
        const status = this.molStatus;
        const paperId = this.molPaper;
        const list = this.molecular.filter((r) => {
          if (kind !== 'all' && r.kind !== kind) return false;
          if (marker !== 'all' && this.molMarkers(r).indexOf(marker) === -1) return false;
          if (origin !== 'all') {
            const exp = this.isExpanded(r);
            if (origin === 'expanded' && !exp) return false;
            if (origin === 'direct' && exp) return false;
          }
          if (year !== 'all' && String(r.year) !== String(year)) return false;
          if (paperId && r.paper_id !== paperId) return false;
          if (!this.statusMatch(r._rid, status)) return false;
          if (!q) return true;
          const p = r._paper;
          const hay = [
            r._rid, r.accession, r.kind, r.database, r.markers, r.candidate_species,
            r.candidate_voucher, r.notes, r.context, r.rel_path, r.year, r.page, r.dctm_lit_id,
            p ? p._doc_id + ' ' + this.paperTitle(p) : ''
          ].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });
        return list.sort((a, b) => this.compareYearPathPage(a, b));
      },
      molTotalPages() {
        return Math.max(1, Math.ceil(this.filteredMolecular.length / this.molPageSize));
      },
      molCurrentPage() {
        return Math.min(Math.max(1, this.molPage), this.molTotalPages);
      },
      pagedMolecular() {
        const start = (this.molCurrentPage - 1) * this.molPageSize;
        return this.filteredMolecular.slice(start, start + this.molPageSize);
      },

      filteredVouchers() {
        const q = (this.vchSearch || '').trim().toLowerCase();
        const repo = this.vchRepo;
        const type = this.vchType;
        const year = this.vchYear;
        const status = this.vchStatus;
        const paperId = this.vchPaper;
        const list = this.vouchers.filter((r) => {
          if (repo !== 'all' && (r.repository || 'unknown') !== repo) return false;
          if (type !== 'all' && (r.type_status || 'unmarked') !== type) return false;
          if (year !== 'all' && String(r.year) !== String(year)) return false;
          if (paperId && r.paper_id !== paperId) return false;
          if (!this.statusMatch(r._rid, status)) return false;
          if (!q) return true;
          const p = r._paper;
          const hay = [
            r._rid, r.voucher_code, r.repository, r.type_status, r.candidate_species,
            r.context, r.rel_path, r.year, r.page, r.dctm_lit_id,
            p ? p._doc_id + ' ' + this.paperTitle(p) : ''
          ].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });
        return list.sort((a, b) => this.compareYearPathPage(a, b));
      },
      vchTotalPages() {
        return Math.max(1, Math.ceil(this.filteredVouchers.length / this.vchPageSize));
      },
      vchCurrentPage() {
        return Math.min(Math.max(1, this.vchPage), this.vchTotalPages);
      },
      pagedVouchers() {
        const start = (this.vchCurrentPage - 1) * this.vchPageSize;
        return this.filteredVouchers.slice(start, start + this.vchPageSize);
      },

      filteredDescriptions() {
        const q = (this.descSearch || '').trim().toLowerCase();
        const field = this.descField;
        const year = this.descYear;
        const status = this.descStatus;
        const paperId = this.descPaper;
        const list = this.descriptions.filter((r) => {
          if (field !== 'all' && r.field !== field) return false;
          if (year !== 'all' && String(r.year) !== String(year)) return false;
          if (paperId && r.paper_id !== paperId) return false;
          if (!this.statusMatch(r._rid, status)) return false;
          if (!q) return true;
          const p = r._paper;
          const hay = [
            r._rid, r.taxon_name, r.field, r.text, r.rel_path, r.year, r.page,
            p ? p._doc_id + ' ' + this.paperTitle(p) : ''
          ].join(' ').toLowerCase();
          return hay.indexOf(q) !== -1;
        });
        return list.sort((a, b) => this.compareYearPathPage(a, b));
      },
      descTotalPages() {
        return Math.max(1, Math.ceil(this.filteredDescriptions.length / this.descPageSize));
      },
      descCurrentPage() {
        return Math.min(Math.max(1, this.descPage), this.descTotalPages);
      },
      pagedDescriptions() {
        const start = (this.descCurrentPage - 1) * this.descPageSize;
        return this.filteredDescriptions.slice(start, start + this.descPageSize);
      },

      modalTitle() {
        if (this.modalKind === 'doc') return this.L('文献详情 · 全部提取结果', 'Paper details · all extracted records');
        if (this.modalKind === 'tc') return this.L('分类变更详情', 'Taxonomic change details');
        if (this.modalKind === 'mol') return this.L('分子资源详情', 'Molecular resource details');
        if (this.modalKind === 'vch') return this.L('凭证标本详情', 'Voucher specimen details');
        if (this.modalKind === 'desc') return this.L('描述字段详情', 'Description field details');
        return '';
      },
      modalPaperDocId() {
        if (this.modalReturnPaper) return this.modalReturnPaper._doc_id || '';
        return '';
      }
    },

    watch: {
      lang() {
        if (this.activeTab === 'overview') this.scheduleOverviewRender();
      },
      litSearch() { this.litPage = 1; },
      litYear() { this.litPage = 1; },
      litPreset() { this.litPage = 1; },
      litStatus() { this.litPage = 1; },
      litSort() { this.litPage = 1; },
      tcSearch() { this.tcPage = 1; },
      tcType() { this.tcPage = 1; },
      tcYear() { this.tcPage = 1; },
      tcStatus() { this.tcPage = 1; },
      tcPaper() { this.tcPage = 1; },
      molSearch() { this.molPage = 1; },
      molKind() { this.molPage = 1; },
      molMarker() { this.molPage = 1; },
      molOrigin() { this.molPage = 1; },
      molYear() { this.molPage = 1; },
      molStatus() { this.molPage = 1; },
      molPaper() { this.molPage = 1; },
      vchSearch() { this.vchPage = 1; },
      vchRepo() { this.vchPage = 1; },
      vchType() { this.vchPage = 1; },
      vchYear() { this.vchPage = 1; },
      vchStatus() { this.vchPage = 1; },
      vchPaper() { this.vchPage = 1; },
      descSearch() { this.descPage = 1; },
      descField() { this.descPage = 1; },
      descYear() { this.descPage = 1; },
      descStatus() { this.descPage = 1; },
      descPaper() { this.descPage = 1; }
    },

    mounted() {
      document.documentElement.lang = this.lang === 'zh' ? 'zh-CN' : 'en';
      document.title = this.lang === 'en' ? 'DCTM Review Preview · 2019–2024 extracted literature data' : 'DCTM 审核预览 Preview · 2019–2024 文献提取数据';
      const hash = String(location.hash || '').replace('#', '');
      if (['overview', 'literature', 'changes', 'molecular', 'vouchers', 'descriptions'].indexOf(hash) !== -1) {
        this.activeTab = hash;
      }
      this._onKey = (e) => {
        if (e.key !== 'Escape') return;
        if (this.modalItem) this.closeModal();
        else if (this.submitOpen) this.submitOpen = false;
      };
      this._onResize = () => {
        if (this.activeTab !== 'overview') return;
        clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => this.drawOverviewCharts(), 180);
      };
      window.addEventListener('keydown', this._onKey);
      window.addEventListener('resize', this._onResize);
      this.loadReviewer();
      this.loadAll();
    },

    beforeUnmount() {
      window.removeEventListener('keydown', this._onKey);
      window.removeEventListener('resize', this._onResize);
      if (this._persistTimer) clearTimeout(this._persistTimer);
      if (this._toastTimer) clearTimeout(this._toastTimer);
    },

    methods: {
      L(zh, en) {
        return this.lang === 'en' ? en : zh;
      },
      setLang(next) {
        if (next !== 'zh' && next !== 'en') return;
        this.lang = next;
        document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
        document.title = next === 'en' ? 'DCTM Review Preview · 2019–2024 extracted literature data' : 'DCTM 审核预览 Preview · 2019–2024 文献提取数据';
        try { localStorage.setItem('gts-review-lang', next); } catch (e) { /* ignore */ }
      },

      /* ---------- loading & normalization ---------- */

      async loadAll() {
        try {
          const files = ['overview.json', 'papers.json', 'taxonomic_changes.json', 'molecular_resources.json', 'vouchers.json', 'descriptions.json'];
          const responses = await Promise.all(files.map((name) => fetch('data/' + name, { cache: 'no-store' })));
          for (let i = 0; i < responses.length; i += 1) {
            if (!responses[i].ok) throw new Error(files[i] + ' HTTP ' + responses[i].status);
          }
          const payloads = await Promise.all(responses.map((res) => res.json()));
          this.overviewData = Vue.markRaw(payloads[0]);
          this.normalizeData(payloads[1], payloads[2], payloads[3], payloads[4], payloads[5]);
          this.loadReviews();
          this.loading = false;
          this.$nextTick(() => {
            if (this.activeTab === 'overview') this.scheduleOverviewRender();
          });
        } catch (err) {
          this.error = this.L('加载提取数据失败：' + err.message, 'Could not load extracted data: ' + err.message);
          this.loading = false;
        }
      },

      normalizeData(papersRaw, changesRaw, molRaw, vouchersRaw, descRaw) {
        const docMap = {};
        const papers = papersRaw.slice().sort((a, b) => {
          return String(a.year).localeCompare(String(b.year)) || String(a.rel_path).localeCompare(String(b.rel_path));
        });
        papers.forEach((p, index) => {
          p._doc_id = 'DOC-' + pad(index + 1, 3);
          p._rid = p._doc_id;
          p._tax = [];
          p._mol = [];
          p._vch = [];
          p._desc = [];
          docMap[p.paper_id] = p;
        });

        const ridInfo = {};
        papers.forEach((p) => {
          ridInfo[p._doc_id] = { category: 'lit', label: this.paperTitle(p), paper: p };
        });

        const changes = changesRaw.map((r, index) => {
          r._rid = 'TC-' + pad(index + 1, 4);
          r._ord = index;
          r._paper = docMap[r.paper_id] || null;
          if (r._paper) r._paper._tax.push(r);
          ridInfo[r._rid] = { category: 'tc', label: (r.taxon_name || '') + ' · ' + (r.change_type || ''), paper: r._paper };
          return r;
        });

        const molecular = molRaw.map((r, index) => {
          r._rid = 'MOL-' + pad(index + 1, 4);
          r._ord = index;
          r._paper = docMap[r.paper_id] || null;
          if (r._paper) r._paper._mol.push(r);
          ridInfo[r._rid] = { category: 'mol', label: (r.accession || '') + ' · ' + (r.kind || ''), paper: r._paper };
          return r;
        });

        const vouchers = vouchersRaw.map((r, index) => {
          r._rid = 'VCH-' + pad(index + 1, 4);
          r._ord = index;
          r._paper = docMap[r.paper_id] || null;
          if (r._paper) r._paper._vch.push(r);
          ridInfo[r._rid] = { category: 'vch', label: (r.voucher_code || '') + ' · ' + (r.type_status || r.repository || ''), paper: r._paper };
          return r;
        });

        const descriptions = descRaw.map((r, index) => {
          r._rid = 'DESC-' + pad(index + 1, 4);
          r._ord = index;
          r._paper = docMap[r.paper_id] || null;
          if (r._paper) r._paper._desc.push(r);
          ridInfo[r._rid] = { category: 'desc', label: (r.taxon_name || '') + ' · ' + (r.field || ''), paper: r._paper };
          return r;
        });

        papers.forEach((p) => {
          const parts = [];
          p._tax.forEach((r) => { parts.push(r.taxon_name, r.related_names); });
          p._mol.forEach((r) => { parts.push(r.accession, r.candidate_species, r.candidate_voucher); });
          p._vch.forEach((r) => { parts.push(r.voucher_code, r.candidate_species); });
          p._desc.forEach((r) => { parts.push(r.taxon_name); });
          p._searchExtras = parts.filter(Boolean).join(' ');
        });

        this.papers = Vue.markRaw(papers);
        this.changes = Vue.markRaw(changes);
        this.molecular = Vue.markRaw(molecular);
        this.vouchers = Vue.markRaw(vouchers);
        this.descriptions = Vue.markRaw(descriptions);
        this.docMap = Vue.markRaw(docMap);
        this.ridInfo = Vue.markRaw(ridInfo);
      },

      /* ---------- formatting helpers ---------- */

      compareYearPathPage(a, b) {
        return String(a.year).localeCompare(String(b.year))
          || String(a.rel_path).localeCompare(String(b.rel_path))
          || Number(a.page || 0) - Number(b.page || 0)
          || Number(a._ord || 0) - Number(b._ord || 0);
      },
      truncate(text, n) {
        const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (s.length <= n) return s;
        return s.slice(0, n - 1) + '…';
      },
      paperTitle(p) {
        if (!p) return '';
        const md = p.metadata || {};
        if (md.title) return md.title;
        if (p.rel_path) {
          const parts = String(p.rel_path).split('/');
          return parts[parts.length - 1];
        }
        return p.paper_id || '';
      },
      paperAuthors(p) {
        return p && p.metadata && p.metadata.authors ? p.metadata.authors : '';
      },
      paperJournal(p) {
        return p && p.metadata && p.metadata.journal ? p.metadata.journal : '';
      },
      paperYear(p) {
        return p ? (String(p.year || (p.metadata && p.metadata.year) || '')) : '';
      },
      paperDoi(p) {
        if (!p || !p.metadata) return '';
        return String(p.metadata.doi || '').trim();
      },
      paperUrl(p) {
        if (!p || !p.metadata) return '';
        const doi = this.paperDoi(p);
        if (doi) return /^https?:\/\//i.test(doi) ? doi : 'https://doi.org/' + doi;
        return p.metadata.url || '';
      },
      paperDoiLabel(p) {
        const doi = this.paperDoi(p);
        return doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
      },
      paperMarkers(p) {
        return (p && Array.isArray(p.markers)) ? p.markers : [];
      },
      paperDocId(paperId) {
        const p = this.docMap[paperId];
        return p ? p._doc_id : (paperId || '');
      },
      paperSourceLabel(p) {
        if (!p) return '';
        return p._doc_id + ' · ' + p.rel_path;
      },
      miscEntries(p) {
        const out = [];
        if (!p || !p.misc) return out;
        Object.keys(p.misc).forEach((key) => {
          const raw = p.misc[key];
          const text = Array.isArray(raw) ? raw.join(' | ') : String(raw == null ? '' : raw);
          if (text && text.trim()) out.push({ key: key, text: text });
        });
        return out;
      },
      rawBlockText(block) {
        if (block == null) return '';
        if (typeof block === 'string') return block;
        if (typeof block === 'object') return block.text || '';
        return String(block);
      },
      rawBlockPage(block) {
        if (block && typeof block === 'object' && block.page !== undefined) return block.page;
        return '';
      },
      changeLabel(type) {
        const pair = CHANGE_LABELS[type];
        return pair ? this.L(pair[0], pair[1]) : String(type || '');
      },
      descFieldLabel(field) {
        const pair = DESC_FIELD_LABELS[field];
        return pair ? this.L(pair[0], pair[1]) : String(field || '');
      },
      voucherTypeLabel(type) {
        const pair = VOUCHER_TYPE_LABELS[type || 'unmarked'];
        return pair ? this.L(pair[0], pair[1]) : String(type || '');
      },
      kindLabel(kind) {
        const pair = MOL_KIND_LABELS[kind || 'unknown'];
        return pair ? this.L(pair[0], pair[1]) : String(kind || '');
      },
      molMarkers(record) {
        return String((record && record.markers) || '').split(',').map((s) => s.trim()).filter(Boolean);
      },
      isExpanded(record) {
        return /^expanded/i.test(String((record && record.notes) || ''));
      },
      ncbiHref(record) {
        if (!record) return '#';
        const acc = encodeURIComponent(String(record.accession || '').trim());
        if (record.kind === 'bioproject') return 'https://www.ncbi.nlm.nih.gov/bioproject/?term=' + acc;
        if (record.kind === 'biosample') return 'https://www.ncbi.nlm.nih.gov/biosample/?term=' + acc;
        if (record.kind === 'sra_run') return 'https://www.ncbi.nlm.nih.gov/sra/?term=' + acc;
        if (record.kind === 'nucleotide') return 'https://www.ncbi.nlm.nih.gov/nuccore/?term=' + acc;
        return '';
      },
      statusLabel(status) {
        if (status === 'approved') return this.L('通过', 'Approved');
        if (status === 'unsure') return this.L('存疑', 'Unsure');
        if (status === 'rejected') return this.L('拒绝', 'Rejected');
        return '';
      },
      pct(part, total) {
        if (!total) return '0%';
        return (part / total * 100).toFixed(1) + '%';
      },
      highlightContext(text, terms) {
        const safe = escapeHtml(text);
        const cleaned = [];
        (terms || []).forEach((term) => {
          const t = String(term == null ? '' : term).trim();
          if (t.length >= 3 && cleaned.indexOf(t) === -1) cleaned.push(t);
        });
        if (!cleaned.length) return safe;
        cleaned.sort((a, b) => b.length - a.length);
        const pattern = new RegExp('(' + cleaned.map((t) => escapeRegExp(escapeHtml(t))).join('|') + ')', 'gi');
        return safe.replace(pattern, '<mark>$1</mark>');
      },

      /* ---------- review marks (local browser only) ---------- */

      loadReviewer() {
        try {
          const raw = localStorage.getItem(REVIEWER_STORAGE_KEY);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            this.reviewer.name = typeof parsed.name === 'string' ? parsed.name : '';
            this.reviewer.contact = typeof parsed.contact === 'string' ? parsed.contact : '';
          }
        } catch (e) { /* ignore */ }
      },
      persistReviewer() {
        try {
          localStorage.setItem(REVIEWER_STORAGE_KEY, JSON.stringify({ name: String(this.reviewer.name || ''), contact: String(this.reviewer.contact || '') }));
        } catch (e) { /* ignore */ }
      },
      openSubmit() {
        this.submitOpen = true;
      },
      closeSubmit() {
        this.submitOpen = false;
      },
      statusOf(rid) {
        const entry = this.reviews[rid];
        return entry && entry.status ? entry.status : '';
      },
      statusMatch(rid, filter) {
        if (!filter || filter === 'all') return true;
        const status = this.statusOf(rid);
        if (filter === 'none') return !status;
        return status === filter;
      },
      getReview(rid) {
        return this.reviews[rid] || EMPTY_REVIEW;
      },
      loadReviews() {
        try {
          const raw = localStorage.getItem(REVIEW_STORAGE_KEY);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          const source = parsed && parsed.reviews && typeof parsed.reviews === 'object' ? parsed.reviews : parsed;
          if (!source || typeof source !== 'object' || Array.isArray(source)) return;
          const clean = {};
          Object.keys(source).forEach((rid) => {
            const entry = source[rid] || {};
            const status = REVIEW_STATUSES.indexOf(entry.status) !== -1 ? entry.status : '';
            const note = typeof entry.note === 'string' ? entry.note : '';
            if (status || note) clean[rid] = { status: status, note: note, updated: entry.updated || '' };
          });
          this.reviews = clean;
        } catch (e) {
          /* localStorage unavailable or malformed */
        }
      },
      persistReviews() {
        try {
          localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify({ reviews: this.reviews }));
        } catch (e) {
          /* ignore quota / privacy mode */
        }
      },
      setReviewStatus(rid, status) {
        if (!rid || REVIEW_STATUSES.indexOf(status) === -1) return;
        const prev = this.reviews[rid] || { status: '', note: '', updated: '' };
        const nextStatus = prev.status === status ? '' : status;
        const next = { status: nextStatus, note: prev.note || '', updated: new Date().toISOString() };
        if (!next.status && !next.note) delete this.reviews[rid];
        else this.reviews[rid] = next;
        this.persistReviews();
      },
      setReviewNote(rid, note) {
        if (!rid) return;
        const prev = this.reviews[rid] || { status: '', note: '', updated: '' };
        const next = { status: prev.status || '', note: String(note == null ? '' : note), updated: new Date().toISOString() };
        if (!next.status && !next.note) delete this.reviews[rid];
        else this.reviews[rid] = next;
        if (this._persistTimer) clearTimeout(this._persistTimer);
        this._persistTimer = setTimeout(() => this.persistReviews(), 250);
      },
      clearReview(rid) {
        if (!rid) return;
        if (this.reviews[rid]) {
          delete this.reviews[rid];
          this.persistReviews();
        }
      },
      buildReviewPayload() {
        const out = {};
        Object.keys(this.reviews).forEach((rid) => {
          const entry = this.reviews[rid];
          const info = this.ridInfo[rid];
          out[rid] = {
            category: info ? info.category : '',
            label: info ? info.label : '',
            paper_doc_id: info && info.paper ? info.paper._doc_id : '',
            paper_id: info && info.paper ? info.paper.paper_id : '',
            status: entry.status || '',
            note: entry.note || '',
            updated: entry.updated || ''
          };
        });
        return {
          dataset: 'DCTM 2019-2024 literature extraction review',
          dataset_version: 'preview-2019-2024',
          exported_at: new Date().toISOString(),
          reviewer: {
            name: String(this.reviewer.name || '').trim(),
            contact: String(this.reviewer.contact || '').trim()
          },
          count: Object.keys(out).length,
          reviews: out
        };
      },
      exportReviews() {
        const count = Object.keys(this.reviews).length;
        if (!count) {
          this.notify(this.L('暂无审核标记可导出', 'No review marks to export'));
          return;
        }
        const payload = this.buildReviewPayload();
        this.downloadBlob(this.reviewExportFilename, JSON.stringify(payload, null, 2), 'application/json');
        this.notify(this.L('已导出 ' + count + ' 条审核标记；请发送至 ' + REVIEW_EMAIL, 'Exported ' + count + ' review marks; please email them to ' + REVIEW_EMAIL));
      },
      copyText(text) {
        const content = String(text == null ? '' : text);
        if (navigator.clipboard && window.isSecureContext) {
          return navigator.clipboard.writeText(content).then(() => true).catch(() => this.fallbackCopyText(content));
        }
        return Promise.resolve(this.fallbackCopyText(content));
      },
      fallbackCopyText(text) {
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
        } catch (e) {
          return false;
        }
      },
      copyReviewJSON() {
        const count = Object.keys(this.reviews).length;
        if (!count) {
          this.notify(this.L('暂无审核标记可复制', 'No review marks to copy'));
          return;
        }
        const text = JSON.stringify(this.buildReviewPayload(), null, 2);
        this.copyText(text).then((ok) => {
          this.notify(ok
            ? this.L('已复制审核结果 JSON，可粘贴到邮件正文', 'Review JSON copied; paste it into the email body')
            : this.L('复制失败，请改用“下载审核结果 JSON”', 'Copy failed; use Download review JSON instead'));
        });
      },
      copyEmail() {
        this.copyText(REVIEW_EMAIL).then((ok) => {
          this.notify(ok
            ? this.L('已复制邮箱地址：' + REVIEW_EMAIL, 'Email address copied: ' + REVIEW_EMAIL)
            : this.L('复制失败，请手动填写：' + REVIEW_EMAIL, 'Copy failed; please type: ' + REVIEW_EMAIL));
        });
      },
      openMail() {
        if (!this.hasReviewMarks) {
          this.notify(this.L('还没有审核标记。请先标记记录并导出 JSON，或直接联系 ' + REVIEW_EMAIL, 'No review marks yet. Mark some records and export the JSON first, or contact ' + REVIEW_EMAIL + ' directly.'));
          return;
        }
        window.location.href = this.mailtoHref;
      },
      triggerImport() {
        if (this.$refs.importInput) this.$refs.importInput.click();
      },
      importReviews(event) {
        const input = event.target;
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || ''));
            const source = parsed && parsed.reviews && typeof parsed.reviews === 'object' ? parsed.reviews : parsed;
            if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('invalid review file');
            if (parsed && parsed.reviewer && typeof parsed.reviewer === 'object') {
              if (!this.reviewer.name && typeof parsed.reviewer.name === 'string') this.reviewer.name = parsed.reviewer.name;
              if (!this.reviewer.contact && typeof parsed.reviewer.contact === 'string') this.reviewer.contact = parsed.reviewer.contact;
              this.persistReviewer();
            }
            const next = {};
            let count = 0;
            Object.keys(source).forEach((rid) => {
              const entry = source[rid] || {};
              if (!this.ridInfo[rid]) return;
              const status = REVIEW_STATUSES.indexOf(entry.status) !== -1 ? entry.status : '';
              const note = typeof entry.note === 'string' ? entry.note : '';
              if (status || note) {
                next[rid] = { status: status, note: note, updated: entry.updated || new Date().toISOString() };
                count += 1;
              }
            });
            if (this.hasReviewMarks && !window.confirm(this.L('导入将替换当前所有审核标记，继续？', 'Importing will replace all current review marks. Continue?'))) {
              return;
            }
            this.reviews = next;
            this.persistReviews();
            this.notify(this.L('已导入 ' + count + ' 条审核标记', 'Imported ' + count + ' review marks'));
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
      clearAllReviews() {
        if (!this.hasReviewMarks) {
          this.notify(this.L('当前没有审核标记', 'No review marks to clear'));
          return;
        }
        if (!window.confirm(this.L('确定清除当前浏览器中的全部审核标记？', 'Clear all review marks stored in this browser?'))) return;
        this.reviews = {};
        this.persistReviews();
        this.notify(this.L('已清除全部审核标记', 'Cleared all review marks'));
      },
      notify(message) {
        this.toast = message;
        if (this._toastTimer) clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => { this.toast = ''; }, 2800);
      },

      /* ---------- tabs, navigation & selections ---------- */

      tabSelKey(tab) {
        return { literature: 'lit', changes: 'tc', molecular: 'mol', vouchers: 'vch', descriptions: 'desc' }[tab] || '';
      },
      switchTab(tab) {
        this.activeTab = tab;
        if (tab === 'overview') this.scheduleOverviewRender();
        try { history.replaceState(null, '', '#' + tab); } catch (e) { location.hash = tab; }
      },
      select(kind, item) {
        this.selected[kind] = item;
      },
      resetLitFilters() {
        this.litSearch = ''; this.litYear = 'all'; this.litPreset = 'all'; this.litStatus = 'all'; this.litSort = 'year_asc'; this.litPage = 1;
      },
      resetTcFilters() {
        this.tcSearch = ''; this.tcType = 'all'; this.tcYear = 'all'; this.tcStatus = 'all'; this.tcPaper = ''; this.tcPage = 1;
      },
      resetMolFilters() {
        this.molSearch = ''; this.molKind = 'all'; this.molMarker = 'all'; this.molOrigin = 'all'; this.molYear = 'all'; this.molStatus = 'all'; this.molPaper = ''; this.molPage = 1;
      },
      resetVchFilters() {
        this.vchSearch = ''; this.vchRepo = 'all'; this.vchType = 'all'; this.vchYear = 'all'; this.vchStatus = 'all'; this.vchPaper = ''; this.vchPage = 1;
      },
      resetDescFilters() {
        this.descSearch = ''; this.descField = 'all'; this.descYear = 'all'; this.descStatus = 'all'; this.descPaper = ''; this.descPage = 1;
      },
      openLiteratureYear(year) {
        this.resetLitFilters();
        this.litYear = String(year);
        this.selected.lit = null;
        this.switchTab('literature');
        window.scrollTo(0, 0);
      },
      openChangesType(type) {
        this.resetTcFilters();
        this.tcType = type;
        this.selected.tc = null;
        this.switchTab('changes');
        window.scrollTo(0, 0);
      },
      openChangesGenus(genus) {
        this.resetTcFilters();
        this.tcSearch = genus;
        this.selected.tc = null;
        this.switchTab('changes');
        window.scrollTo(0, 0);
      },
      openMolecularMarker(marker) {
        this.resetMolFilters();
        this.molMarker = marker;
        this.selected.mol = null;
        this.switchTab('molecular');
        window.scrollTo(0, 0);
      },
      openVoucherRepo(repo) {
        this.resetVchFilters();
        this.vchRepo = repo;
        this.selected.vch = null;
        this.switchTab('vouchers');
        window.scrollTo(0, 0);
      },
      goRecordTab(tab, paperId) {
        this.closeModal();
        const selKey = this.tabSelKey(tab);
        if (tab === 'changes') { this.resetTcFilters(); this.tcPaper = paperId; }
        else if (tab === 'molecular') { this.resetMolFilters(); this.molPaper = paperId; }
        else if (tab === 'vouchers') { this.resetVchFilters(); this.vchPaper = paperId; }
        else if (tab === 'descriptions') { this.resetDescFilters(); this.descPaper = paperId; }
        if (selKey) this.selected[selKey] = null;
        this.switchTab(tab);
        window.scrollTo(0, 0);
      },
      clearPaperFilter(tab) {
        if (tab === 'changes') this.tcPaper = '';
        else if (tab === 'molecular') this.molPaper = '';
        else if (tab === 'vouchers') this.vchPaper = '';
        else if (tab === 'descriptions') this.descPaper = '';
      },

      /* ---------- modals ---------- */

      openModal(item, kind, fromPaper) {
        if (!item) return;
        this.modalItem = item;
        this.modalKind = kind;
        this.modalReturnPaper = (kind !== 'doc' && fromPaper) ? fromPaper : null;
        this.$nextTick(() => {
          const body = document.querySelector('.modal-body');
          if (body) body.scrollTop = 0;
        });
      },
      openRecordFromPaper(record, kind) {
        const paper = this.modalItem && this.modalKind === 'doc' ? this.modalItem : (record && record._paper) || null;
        this.openModal(record, kind, paper);
      },
      backToPaper() {
        const paper = this.modalReturnPaper;
        this.modalReturnPaper = null;
        if (paper) this.openModal(paper, 'doc');
      },
      closeModal() {
        this.modalItem = null;
        this.modalKind = '';
        this.modalReturnPaper = null;
      },

      /* ---------- RIS export ---------- */

      risAuthors(authors) {
        const raw = String(authors || '').trim();
        if (!raw) return [];
        let parts = raw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
        if (parts.length === 1) {
          const andParts = raw.split(/\s+and\s+/i).map((s) => s.trim()).filter(Boolean);
          if (andParts.length > 1) parts = andParts;
        }
        return parts;
      },
      risRecord(p) {
        const md = p.metadata || {};
        const lines = ['TY  - JOUR'];
        const add = (tag, value) => {
          if (value === undefined || value === null) return;
          const text = String(value).replace(/\s*\r?\n\s*/g, ' ').trim();
          if (!text) return;
          lines.push(tag.padEnd(4, ' ') + '- ' + text);
        };
        add('ID', p._doc_id);
        add('TI', this.paperTitle(p));
        this.risAuthors(md.authors).forEach((a) => add('AU', a));
        add('JO', md.journal);
        add('PY', this.paperYear(p));
        add('DO', this.paperDoiLabel(p));
        const url = this.paperUrl(p);
        if (url) add('UR', url);
        add('AB', md.abstract);
        const notes = [];
        notes.push('DCTM review clone document ' + p._doc_id + ' (paper_id ' + p.paper_id + ')');
        if (p.rel_path) notes.push('Source PDF: ' + p.rel_path);
        if (p.dctm_lit_id) notes.push('Matched DCTM LITid: ' + p.dctm_lit_id);
        notes.forEach((n) => add('N1', n));
        lines.push('ER  - ');
        return lines.join('\r\n');
      },
      exportPaperRIS(p) {
        if (!p) return;
        this.downloadBlob(p._doc_id + '.ris', this.risRecord(p) + '\r\n', 'text/plain;charset=utf-8');
        this.notify(this.L('已导出 RIS：' + p._doc_id, 'Exported RIS: ' + p._doc_id));
      },
      exportPapersRIS(list) {
        const items = (Array.isArray(list) ? list : [list]).filter(Boolean);
        if (!items.length) {
          this.notify(this.L('没有可导出的文献', 'No papers to export'));
          return;
        }
        const text = items.map((p) => this.risRecord(p)).join('\r\n\r\n') + '\r\n';
        this.downloadBlob('dctm-review-papers-' + items.length + '.ris', text, 'text/plain;charset=utf-8');
        this.notify(this.L('已导出 ' + items.length + ' 篇文献 RIS', 'Exported RIS for ' + items.length + ' papers'));
      },
      downloadBlob(filename, content, mime) {
        const blob = new Blob([content], { type: mime || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },

      /* ---------- D3 overview charts ---------- */

      scheduleOverviewRender() {
        this.$nextTick(() => {
          clearTimeout(this._chartTimer);
          this._chartTimer = setTimeout(() => this.drawOverviewCharts(), 60);
        });
      },
      drawOverviewCharts() {
        if (typeof d3 === 'undefined' || !this.overviewData) return;
        this.drawCountsChart();
        this.drawTypesChart();
        this.drawYearsChart();
        this.drawGeneraChart();
        this.drawMarkersChart();
        this.drawReposChart();
      },
      drawCountsChart() {
        const el = document.getElementById('d3-counts');
        if (!el) return;
        el.innerHTML = '';
        const width = Math.max(320, el.clientWidth || 520);
        const height = 250;
        const c = this.overviewData.counts;
        const data = [
          { label: this.L('文献', 'Papers'), value: c.papers, color: '#4e699a', tab: 'literature' },
          { label: this.L('分类变更', 'Tax. changes'), value: c.changes, color: '#3f577f', tab: 'changes' },
          { label: this.L('分子资源', 'Molecular'), value: c.molecular, color: '#8ea2c4', tab: 'molecular' },
          { label: this.L('凭证标本', 'Vouchers'), value: c.vouchers, color: '#33466b', tab: 'vouchers' },
          { label: this.L('描述字段', 'Descriptions'), value: c.descriptions, color: '#ba3e45', tab: 'descriptions' }
        ];
        const margin = { top: 12, right: 58, bottom: 12, left: 112 };
        const svg = d3.select(el).append('svg').attr('viewBox', '0 0 ' + width + ' ' + height).attr('height', height);
        const y = d3.scaleBand().domain(data.map((d) => d.label)).range([margin.top, height - margin.bottom]).padding(0.32);
        const max = d3.max(data, (d) => d.value) || 1;
        const x = d3.scaleLinear().domain([0, max * 1.12]).nice().range([margin.left, width - margin.right]);
        const rows = svg.append('g').selectAll('g').data(data).join('g')
          .style('cursor', 'pointer')
          .on('click', (event, d) => {
            this.switchTab(d.tab);
            window.scrollTo(0, 0);
          });
        rows.append('rect')
          .attr('x', margin.left)
          .attr('y', (d) => y(d.label))
          .attr('height', y.bandwidth())
          .attr('width', (d) => Math.max(2, x(d.value) - margin.left))
          .attr('rx', 4)
          .attr('fill', (d) => d.color);
        rows.append('text')
          .attr('x', margin.left - 9)
          .attr('y', (d) => y(d.label) + y.bandwidth() / 2)
          .attr('dy', '0.35em')
          .attr('text-anchor', 'end')
          .attr('fill', '#4d5d76')
          .attr('font-size', 11.5)
          .text((d) => d.label);
        rows.append('text')
          .attr('x', (d) => x(d.value) + 6)
          .attr('y', (d) => y(d.label) + y.bandwidth() / 2)
          .attr('dy', '0.35em')
          .attr('fill', '#27365a')
          .attr('font-size', 11.5)
          .attr('font-weight', 600)
          .text((d) => d.value.toLocaleString());
        rows.append('title').text((d) => d.label + ': ' + d.value);
      },
      drawTypesChart() {
        const el = document.getElementById('d3-types');
        if (!el) return;
        el.innerHTML = '';
        const width = Math.max(320, el.clientWidth || 520);
        const height = 250;
        const raw = this.overviewData.changes_by_type || [];
        const data = raw.map((row, i) => ({
          type: row.type,
          label: this.L(row.label_zh, row.label_en),
          count: row.count,
          color: CHART_COLORS[i % CHART_COLORS.length]
        }));
        const svg = d3.select(el).append('svg').attr('viewBox', '0 0 ' + width + ' ' + height).attr('height', height);
        const radius = Math.min(76, height * 0.34, width * 0.17);
        const cx = radius + 28;
        const cy = height / 2;
        const g = svg.append('g').attr('transform', 'translate(' + cx + ',' + cy + ')');
        const pie = d3.pie().value((d) => d.count).sort(null)(data);
        const arc = d3.arc().innerRadius(radius * 0.56).outerRadius(radius);
        g.selectAll('path').data(pie).join('path')
          .attr('d', arc)
          .attr('fill', (d) => d.data.color)
          .attr('stroke', '#fff')
          .attr('stroke-width', 2)
          .style('cursor', 'pointer')
          .on('click', (event, d) => this.openChangesType(d.data.type))
          .append('title').text((d) => d.data.label + ': ' + d.data.count);
        const total = data.reduce((s, d) => s + d.count, 0);
        g.append('text')
          .attr('text-anchor', 'middle').attr('dy', '0.35em')
          .attr('font-size', 18).attr('font-weight', 700).attr('fill', '#27365a')
          .text(total);
        const lx = cx + radius + 26;
        const legend = svg.selectAll('g.legend').data(data).join('g').attr('class', 'legend')
          .attr('transform', (d, i) => 'translate(' + lx + ',' + (cy - data.length * 12 + i * 24) + ')')
          .style('cursor', 'pointer')
          .on('click', (event, d) => this.openChangesType(d.type));
        legend.append('rect').attr('width', 10).attr('height', 10).attr('rx', 2).attr('fill', (d) => d.color);
        legend.append('text').attr('x', 16).attr('dy', '0.85em').attr('font-size', 12).attr('fill', '#4d5d76')
          .text((d) => d.label + ' · ' + d.count);
        legend.append('title').text((d) => this.L('点击查看该类型', 'Click to view this type'));
      },
      drawYearsChart() {
        const el = document.getElementById('d3-years');
        if (!el) return;
        el.innerHTML = '';
        const data = this.overviewData.papers_by_year || [];
        const width = Math.max(320, el.clientWidth || 520);
        const height = 250;
        const margin = { top: 18, right: 14, bottom: 36, left: 38 };
        const svg = d3.select(el).append('svg').attr('viewBox', '0 0 ' + width + ' ' + height).attr('height', height);
        const x = d3.scaleBand().domain(data.map((d) => d.year)).range([margin.left, width - margin.right]).padding(0.3);
        const max = d3.max(data, (d) => d.count) || 1;
        const y = d3.scaleLinear().domain([0, max * 1.18]).nice().range([height - margin.bottom, margin.top]);
        svg.append('g').attr('transform', 'translate(' + margin.left + ',0)')
          .call(d3.axisLeft(y).ticks(4).tickSize(-(width - margin.left - margin.right)).tickFormat(d3.format('d')))
          .call((g) => g.select('.domain').remove())
          .call((g) => g.selectAll('line').attr('stroke', 'rgba(78,105,154,.15)'))
          .call((g) => g.selectAll('text').attr('fill', '#78869c').attr('font-size', 10));
        const bars = svg.append('g').selectAll('g').data(data).join('g')
          .style('cursor', 'pointer')
          .on('click', (event, d) => this.openLiteratureYear(d.year));
        bars.append('rect')
          .attr('x', (d) => x(d.year))
          .attr('y', (d) => y(d.count))
          .attr('width', x.bandwidth())
          .attr('height', (d) => height - margin.bottom - y(d.count))
          .attr('rx', 3)
          .attr('fill', '#4e699a');
        bars.append('text')
          .attr('x', (d) => x(d.year) + x.bandwidth() / 2)
          .attr('y', (d) => y(d.count) - 5)
          .attr('text-anchor', 'middle')
          .attr('fill', '#3f577f').attr('font-size', 11).attr('font-weight', 600)
          .text((d) => d.count);
        bars.append('text')
          .attr('x', (d) => x(d.year) + x.bandwidth() / 2)
          .attr('y', height - margin.bottom + 17)
          .attr('text-anchor', 'middle')
          .attr('fill', '#78869c').attr('font-size', 11)
          .text((d) => d.year);
        bars.append('title').text((d) => d.year + ' · ' + d.count + this.L(' 篇文献', ' papers'));
      },
      drawGeneraChart() {
        const el = document.getElementById('d3-genera');
        if (!el) return;
        el.innerHTML = '';
        const data = this.overviewData.top_genera || [];
        const width = Math.max(320, el.clientWidth || 520);
        const height = 300;
        const margin = { top: 10, right: 44, bottom: 10, left: 122 };
        const svg = d3.select(el).append('svg').attr('viewBox', '0 0 ' + width + ' ' + height).attr('height', height);
        const y = d3.scaleBand().domain(data.map((d) => d.name)).range([margin.top, height - margin.bottom]).padding(0.28);
        const max = d3.max(data, (d) => d.count) || 1;
        const x = d3.scaleLinear().domain([0, max * 1.12]).nice().range([margin.left, width - margin.right]);
        const rows = svg.append('g').selectAll('g').data(data).join('g')
          .style('cursor', 'pointer')
          .on('click', (event, d) => this.openChangesGenus(d.name));
        rows.append('rect')
          .attr('x', margin.left).attr('y', (d) => y(d.name)).attr('height', y.bandwidth())
          .attr('width', (d) => Math.max(2, x(d.count) - margin.left)).attr('rx', 3)
          .attr('fill', '#4e699a');
        rows.append('text')
          .attr('x', margin.left - 8).attr('y', (d) => y(d.name) + y.bandwidth() / 2).attr('dy', '0.35em')
          .attr('text-anchor', 'end').attr('fill', '#3f577f').attr('font-size', 11.5)
          .attr('font-style', 'italic').text((d) => d.name);
        rows.append('text')
          .attr('x', (d) => x(d.count) + 6).attr('y', (d) => y(d.name) + y.bandwidth() / 2).attr('dy', '0.35em')
          .attr('fill', '#27365a').attr('font-size', 11).attr('font-weight', 600).text((d) => d.count);
        rows.append('title').text((d) => d.name + ': ' + d.count + this.L(' 条分类变更', ' taxonomic changes'));
      },
      drawMarkersChart() {
        const el = document.getElementById('d3-markers');
        if (!el) return;
        el.innerHTML = '';
        const data = this.overviewData.marker_counts || [];
        const width = Math.max(320, el.clientWidth || 520);
        const height = 250;
        const margin = { top: 12, right: 48, bottom: 12, left: 66 };
        const svg = d3.select(el).append('svg').attr('viewBox', '0 0 ' + width + ' ' + height).attr('height', height);
        const y = d3.scaleBand().domain(data.map((d) => d.marker)).range([margin.top, height - margin.bottom]).padding(0.3);
        const max = d3.max(data, (d) => d.count) || 1;
        const x = d3.scaleLinear().domain([0, max * 1.12]).nice().range([margin.left, width - margin.right]);
        const rows = svg.append('g').selectAll('g').data(data).join('g')
          .style('cursor', 'pointer')
          .on('click', (event, d) => this.openMolecularMarker(d.marker));
        rows.append('rect')
          .attr('x', margin.left).attr('y', (d) => y(d.marker)).attr('height', y.bandwidth())
          .attr('width', (d) => Math.max(2, x(d.count) - margin.left)).attr('rx', 3)
          .attr('fill', '#6580ad');
        rows.append('text')
          .attr('x', margin.left - 8).attr('y', (d) => y(d.marker) + y.bandwidth() / 2).attr('dy', '0.35em')
          .attr('text-anchor', 'end').attr('fill', '#3f577f').attr('font-size', 11)
          .attr('font-family', 'var(--font-mono)').text((d) => d.marker);
        rows.append('text')
          .attr('x', (d) => x(d.count) + 6).attr('y', (d) => y(d.marker) + y.bandwidth() / 2).attr('dy', '0.35em')
          .attr('fill', '#27365a').attr('font-size', 11).attr('font-weight', 600).text((d) => d.count);
        rows.append('title').text((d) => d.marker + ': ' + d.count + this.L(' 条记录带有该标记', ' records tagged'));
      },
      drawReposChart() {
        const el = document.getElementById('d3-repos');
        if (!el) return;
        el.innerHTML = '';
        const data = this.overviewData.top_repositories || [];
        const width = Math.max(320, el.clientWidth || 520);
        const height = 300;
        const margin = { top: 10, right: 44, bottom: 10, left: 80 };
        const svg = d3.select(el).append('svg').attr('viewBox', '0 0 ' + width + ' ' + height).attr('height', height);
        const y = d3.scaleBand().domain(data.map((d) => d.name)).range([margin.top, height - margin.bottom]).padding(0.28);
        const max = d3.max(data, (d) => d.count) || 1;
        const x = d3.scaleLinear().domain([0, max * 1.12]).nice().range([margin.left, width - margin.right]);
        const rows = svg.append('g').selectAll('g').data(data).join('g')
          .style('cursor', 'pointer')
          .on('click', (event, d) => this.openVoucherRepo(d.name));
        rows.append('rect')
          .attr('x', margin.left).attr('y', (d) => y(d.name)).attr('height', y.bandwidth())
          .attr('width', (d) => Math.max(2, x(d.count) - margin.left)).attr('rx', 3)
          .attr('fill', '#4e699a');
        rows.append('text')
          .attr('x', margin.left - 8).attr('y', (d) => y(d.name) + y.bandwidth() / 2).attr('dy', '0.35em')
          .attr('text-anchor', 'end').attr('fill', '#3f577f').attr('font-size', 11)
          .attr('font-family', 'var(--font-mono)').text((d) => d.name);
        rows.append('text')
          .attr('x', (d) => x(d.count) + 6).attr('y', (d) => y(d.name) + y.bandwidth() / 2).attr('dy', '0.35em')
          .attr('fill', '#27365a').attr('font-size', 11).attr('font-weight', 600).text((d) => d.count);
        rows.append('title').text((d) => d.name + ': ' + d.count + this.L(' 条凭证记录', ' voucher records'));
      }
    }
  });

  app.component('review-box', ReviewBox);
  app.mount('#app');
})();

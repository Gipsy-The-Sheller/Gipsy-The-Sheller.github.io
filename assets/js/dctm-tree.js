(function () {
  'use strict';

  function mountTree(root, opts) {
    opts = opts || {};

      /* ---------- i18n ---------- */

      var I18N = {
        zh: {
          pageTitle: 'DCTM 系统发育树 · 实验',
          brandTitle: '中国陆贝数据库',
          brandSub: 'D3 Tree Lab · 系统发育树实验',
          crumbHome: '首页',
          backDctm: '返回 DCTM 主站',
          kicker: 'D3 v7 · 交互式多叉树实验',
          h1: 'Accepted TAXid 交互式系统发育树',
          lede: '基于 taxonomy.json 中 status = accepted 的 TAXid，按 parent_tax_id 组装多叉树。支持滚轮 / 按钮缩放、拖动平移、点击节点展开或折叠并自动聚焦、搜索定位并高亮祖先路径；初始折叠至科并自动聚焦于第一个分叉节点。节点圆点大小按递归计算的 species 数量做对数缩放（log(1 + 物种数)）。',
          chip: 'D3 Tree Lab · 实验性',
          searchPlaceholder: '搜索 accepted TAXid（学名 / 中文名 / 作者 / TAXid）…',
          btnExpandAll: '展开全部',
          btnCollapseFamily: '折叠至科',
          btnCollapseGenus: '折叠至属',
          zoomIn: '放大',
          zoomOut: '缩小',
          fitView: '适应视图',
          focusSelected: '聚焦选中',
          legendTitle: '阶元',
          catHigher: '科及以上',
          catMid: '亚科 / 族',
          catGenus: '属',
          catSpecies: '种 / 亚种',
          legendSize: '大小 ∝ log(1 + 物种数)',
          searchNoResult: '没有匹配的 accepted TAXid',
          emptyDetailTitle: '点击树中的节点查看详情',
          emptyDetail: '点击有子节点的节点会展开 / 折叠并自动聚焦；折叠节点后的 +N 表示被隐藏的后代数量。也可以拖动、滚轮缩放，或在左上方搜索 accepted TAXid。',
          loading: '正在加载 taxonomy.json…',
          loadError: '无法加载 taxonomy.json：',
          detailType: '类型',
          detailAuthor: '命名人',
          detailLitCount: '文献 LITid',
          detailPath: '上级路径',
          detailChildren: '直接子节点',
          detailDesc: '描述',
          detailSynonyms: '异名',
          detailOpen: '详情',
          detailDescCount: '全部后代',
          detailSpeciesCount: '物种数（递归）',
          footNote: '树结构仅由 taxonomy.json 中 accepted TAXid 的 parent_tax_id 组装，反映当前数据中的分类层级，并非时间校准的系统发育树。数据来源：taxonomy.json。',
          statShowing: function (v, total, hidden) { return '显示 ' + v + ' / ' + total + ' 个 accepted TAXid · 隐藏 ' + hidden + ' 个'; },
          yes: '是',
          no: '否'
        },
        en: {
          pageTitle: 'DCTM Phylogeny Tree · Experiment',
          brandTitle: 'DCTM Database',
          brandSub: 'D3 Tree Lab · phylogeny experiment',
          crumbHome: 'Home',
          backDctm: 'Back to DCTM',
          kicker: 'D3 v7 · interactive multi-way tree experiment',
          h1: 'Interactive phylogeny tree of accepted TAXids',
          lede: 'A multi-way tree assembled from parent_tax_id links among status = accepted TAXids in taxonomy.json. Wheel / button zoom, drag to pan, click nodes to expand or collapse with auto-focus, and search to locate a TAXid and highlight its ancestor path. Starts collapsed to family level, auto-focused on the first branching node. Node circle size encodes the log-transformed recursive species count, log(1 + species).',
          chip: 'D3 Tree Lab · experimental',
          searchPlaceholder: 'Search accepted TAXids (name / Chinese name / authority / TAXid)…',
          btnExpandAll: 'Expand all',
          btnCollapseFamily: 'Collapse to family',
          btnCollapseGenus: 'Collapse to genus',
          zoomIn: 'Zoom in',
          zoomOut: 'Zoom out',
          fitView: 'Fit view',
          focusSelected: 'Focus selected',
          legendTitle: 'Rank',
          catHigher: 'Family & above',
          catMid: 'Subfamily / tribe',
          catGenus: 'Genus',
          catSpecies: 'Species / subspecies',
          legendSize: 'Size ∝ log(1 + species)',
          searchNoResult: 'No matching accepted TAXid',
          emptyDetailTitle: 'Click a node to inspect its TAXid',
          emptyDetail: 'Clicking a node with children expands or collapses it and auto-focuses. The +N suffix on a collapsed node counts hidden descendants. You can also drag, scroll to zoom, or search accepted TAXids above.',
          loading: 'Loading taxonomy.json…',
          loadError: 'Could not load taxonomy.json: ',
          detailType: 'Type',
          detailAuthor: 'Authority',
          detailLitCount: 'Literature LITids',
          detailPath: 'Path from root',
          detailChildren: 'Immediate children',
          detailDesc: 'Description',
          detailSynonyms: 'Synonyms',
          detailOpen: 'Details',
          detailDescCount: 'Descendants',
          detailSpeciesCount: 'Species (recursive)',
          footNote: 'The tree is assembled only from parent_tax_id links among accepted TAXids in taxonomy.json. It reflects the classification hierarchy stored in the current data, not a time-calibrated phylogeny. Source: taxonomy.json.',
          statShowing: function (v, total, hidden) { return 'Showing ' + v + ' / ' + total + ' accepted TAXids · ' + hidden + ' hidden'; },
          yes: 'Yes',
          no: 'No'
        }
      };

      var lang = opts.lang === 'en' ? 'en' : 'zh';

      function t(key) {
        return (I18N[lang] && I18N[lang][key]) || I18N.zh[key] || key;
      }

      function esc(value) {
        return String(value == null ? '' : value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      /* ---------- DOM refs ---------- */

      var phyloMain = root.querySelector('.phylo-main');
      var phyloToolbar = root.querySelector('.phylo-toolbar');
      var canvasWrap = root.querySelector('#phylo-canvas');
      var svgEl = root.querySelector('#phylo-svg');
      var statusEl = root.querySelector('#phylo-status');
      var searchWrap = root.querySelector('#phylo-search');
      var searchInput = root.querySelector('#phylo-search-input');
      var searchMenu = root.querySelector('#phylo-search-menu');
      var statEl = root.querySelector('#phylo-stat');
      var detailBody = root.querySelector('#phylo-detail-body');
      var zoomReadout = root.querySelector('#phylo-zoom');

      var svgSel = d3.select(svgEl);
      var viewport = svgSel.select('g.tree-viewport');
      var linksLayer = viewport.select('g.tree-links');
      var nodesLayer = viewport.select('g.tree-nodes');

      /* ---------- Constants ---------- */

      var RANK_ORDER = [
        'Superdomain', 'Domain', 'Kingdom', 'Subkingdom', 'Phylum', 'Subphylum',
        'Class', 'Subclass', 'Infraclass', 'Subterclass', 'Superorder', 'Order',
        'Suborder', 'Infraorder', 'Parvorder', 'Superfamily', 'Family',
        'Subfamily', 'Tribe', 'Subtribe', 'Genus', 'Subgenus', 'Species',
        'Subspecies', 'Variety', 'Form'
      ];
      var RANK_INDEX = {};
      RANK_ORDER.forEach(function (r, i) { RANK_INDEX[r.toLowerCase()] = i; });

      var ROW_H = 24.5;
      var COL_W = 166;
      var MIN_K = 0.06;
      var MAX_K = 4;
      var DURATION = 430;

      // Node radius encodes log(1 + recursive species count).
      var NODE_R_MIN = 3.0;
      var NODE_R_MAX = 8.0;

      var TYPE_LABELS = {
        'new taxon': ['新分类单元', 'new taxon'],
        'new combination': ['新组合', 'new combination'],
        'higher taxon': ['高级阶元', 'higher taxon'],
        'new status': ['新地位', 'new status'],
        'new name': ['新名称', 'new name'],
        'new synonym': ['新异名', 'new synonym'],
        'type species designation': ['模式种指定', 'type species designation'],
        'common record': ['普通记录', 'common record'],
        're-description': ['重新描述', 're-description']
      };

      function rankPriority(level) {
        var idx = RANK_INDEX[String(level || '').toLowerCase()];
        return idx === undefined ? 999 : idx;
      }

      var FAMILY_PRI = rankPriority('Family');
      var GENUS_PRI = rankPriority('Genus');

      function rankCategory(level) {
        var lv = String(level || '').toLowerCase();
        if (['species', 'subspecies', 'variety', 'form'].indexOf(lv) !== -1) return 'species';
        if (['genus', 'subgenus'].indexOf(lv) !== -1) return 'genus';
        if (['subfamily', 'tribe', 'subtribe'].indexOf(lv) !== -1) return 'mid';
        return 'higher';
      }

      function isItalicLevel(level) {
        var lv = String(level || '').toLowerCase();
        return ['genus', 'subgenus', 'species', 'subspecies', 'variety', 'form'].indexOf(lv) !== -1;
      }

      function typeLabel(type) {
        if (!type) return '—';
        var pair = TYPE_LABELS[type];
        if (!pair) return type;
        return lang === 'zh' ? pair[0] : pair[1];
      }

      /* ---------- State ---------- */

      var state = {
        rawRoot: null,
        rawById: new Map(),
        nodes: [],
        totalAccepted: 0,
        maxSpeciesCount: 1,
        collapsed: new Set(),
        presets: { family: new Set(), genus: new Set() },
        selectedId: null,
        positions: new Map(),
        layoutById: new Map(),
        visible: [],
        transform: d3.zoomIdentity,
        nodeSelection: null,
        linkSelection: null,
        searchIndex: [],
        searchResults: [],
        searchActive: -1,
        firstBranchId: null
      };

      var treeLayout = d3.tree()
        .nodeSize([ROW_H, COL_W])
        .separation(function (a, b) { return a.parent === b.parent ? 1 : 1.12; });

      /* ---------- Tree data ---------- */

      function shortZh(node) {
        var z = String(node.chinese_name || '').trim();
        if (!z) return '';
        if (z.length > 18) return z.slice(0, 17) + '…';
        return z;
      }

      function estimateLabelWidth(node, collapsed) {
        var w = 8 + node.name.length * 6.4;
        var zh = shortZh(node);
        if (zh) w += 11 + zh.length * 10.4;
        if (collapsed) w += 8 + String(node._descCount).length * 6.2 + 3;
        return w;
      }

      function nodeRadius(node) {
        var count = Math.max(0, node._speciesCount || 0);
        var max = Math.max(1, state.maxSpeciesCount || 1);
        var t = Math.log1p(count) / Math.log1p(max);
        return NODE_R_MIN + (NODE_R_MAX - NODE_R_MIN) * t;
      }

      function buildTree(records) {
        var allById = new Map();
        records.forEach(function (r) { if (r && r.id) allById.set(r.id, r); });
        var accepted = records.filter(function (r) {
          return r && r.status === 'accepted' && r.id && r.type !== 'new synonym' && r.type !== 'type species designation' && r.type !== 'common record' && r.type !== 're-description';
        });
        var nodes = accepted.map(function (r) {
          var displayName = r.name || '';
          if ((!displayName || r.type === 'common record' || r.type === 're-description') && r.inherited_tax_id) {
            var src = allById.get(r.inherited_tax_id);
            if (src && src.name && src.type !== 'common record' && src.type !== 're-description') displayName = src.name;
          }
          return {
            id: r.id,
            name: displayName || '—',
            chinese_name: r.chinese_name || '',
            level: r.level || r.rank || '',
            type: r.type || '',
            authority: r.authority || '',
            status: r.status,
            aphia_id: r.aphia_id,
            molluscabase_url: r.molluscabase_url || '',
            inherited_tax_id: r.inherited_tax_id || '',
            lit_id: r.lit_id || '',
            lit_ids: Array.isArray(r.lit_ids) ? r.lit_ids : [],
            description: r.description || '',
            distribution: r.distribution || '',
            synonyms: Array.isArray(r.synonyms) ? r.synonyms : [],
            parent_tax_id: r.parent_tax_id || '',
            raw: r,
            _children: [],
            _descCount: 0,
            _speciesCount: 0
          };
        });

        var byId = new Map();
        nodes.forEach(function (n) { byId.set(n.id, n); });

        var roots = [];
        nodes.forEach(function (n) {
          var parent = byId.get(n.parent_tax_id);
          if (!parent || parent === n || n.parent_tax_id === n.id) roots.push(n);
          else parent._children.push(n);
        });

        function sortNode(n) {
          n._children.sort(function (a, b) {
            var d = rankPriority(a.level) - rankPriority(b.level);
            if (d) return d;
            return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
          });
          n._children.forEach(sortNode);
        }

        function countDesc(n) {
          var sum = 0;
          n._children.forEach(function (c) {
            sum += 1 + countDesc(c);
          });
          n._descCount = sum;
          return sum;
        }

        var SPECIES_GROUP_LEVELS = ['species', 'subspecies', 'variety', 'form'];
        function countSpecies(n) {
          var lv = String(n.level || '').toLowerCase();
          var isSpeciesGroup = SPECIES_GROUP_LEVELS.indexOf(lv) !== -1;
          var childSum = 0;
          n._children.forEach(function (c) {
            childSum += countSpecies(c);
          });
          if (isSpeciesGroup) {
            // A species counts once (its subspecies are not counted as extra species);
            // a subspecies / variety / form node itself counts as one terminal unit.
            n._speciesCount = 1;
            return 1;
          }
          n._speciesCount = childSum;
          return childSum;
        }

        var root;
        if (roots.length === 1) {
          root = roots[0];
          sortNode(root);
          countDesc(root);
          countSpecies(root);
        } else {
          root = {
            id: '__accepted_root__',
            name: 'Accepted TAXids',
            chinese_name: '',
            level: '',
            type: '',
            authority: '',
            status: 'accepted',
            id_like: true,
            _virtual: true,
            _children: roots,
            _descCount: 0,
            _speciesCount: 0,
            raw: {}
          };
          sortNode(root);
          countDesc(root);
          countSpecies(root);
        }

        function findFirstBranching(n) {
          var cur = n;
          var guard = 0;
          while (cur && guard++ < 64) {
            if (cur._children.length > 1) return cur;
            if (cur._children.length === 1) cur = cur._children[0];
            else return null;
          }
          return null;
        }

        state.nodes = nodes;
        state.rawById = byId;
        state.rawRoot = root;
        state.totalAccepted = nodes.length;
        state.maxSpeciesCount = Math.max(1, root._speciesCount || 0);
        state.firstBranchId = findFirstBranching(root) ? findFirstBranching(root).id : (root ? root.id : null);
        state.presets.family = computeCollapseAtRank(FAMILY_PRI);
        state.presets.genus = computeCollapseAtRank(GENUS_PRI);
        state.collapsed = new Set(state.presets.family);
        state.searchIndex = nodes.map(function (n) {
          return {
            node: n,
            nameLower: n.name.toLowerCase(),
            text: [n.name, n.chinese_name, n.authority, n.level, n.type, n.id].join(' ').toLowerCase()
          };
        });
      }

      function computeCollapseAtRank(minPri) {
        var set = new Set();
        state.nodes.forEach(function (n) {
          if (n._children.length && rankPriority(n.level) >= minPri) set.add(n.id);
        });
        return set;
      }

      /* ---------- Zoom ---------- */

      var zoom = d3.zoom()
        .scaleExtent([MIN_K, MAX_K])
        .on('zoom', function (event) {
          state.transform = event.transform;
          viewport.attr('transform', event.transform);
          updateZoomUI(event.transform.k);
        });

      function applyTransform(transform, duration) {
        if (duration > 0) {
          svgSel.transition().duration(duration).ease(d3.easeCubicOut).call(zoom.transform, transform);
        } else {
          svgSel.call(zoom.transform, transform);
        }
      }

      function updateZoomUI(k) {
        zoomReadout.textContent = Math.round(k * 100) + '%';
        svgEl.classList.toggle('lod-mid', k < 0.64);
        svgEl.classList.toggle('lod-far', k < 0.34);
      }

      function zoomBy(factor) {
        svgSel.transition().duration(240).ease(d3.easeCubicOut).call(zoom.scaleBy, factor);
      }

      function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

      // Size the canvas against the browser viewport (tab layout scrolls with the page).
      function measureCanvasHeight() {
        if (!phyloMain) return;
        var narrow = (window.innerWidth || 1200) <= 1020;
        var h = narrow
          ? clamp((window.innerHeight || 800) * 0.6, 420, 620)
          : clamp((window.innerHeight || 800) - 230, 500, 820);
        phyloMain.style.setProperty('--phylo-h', Math.round(h) + 'px');
      }

      var heightRaf = null;
      function scheduleCanvasHeight() {
        if (heightRaf) cancelAnimationFrame(heightRaf);
        heightRaf = requestAnimationFrame(function () {
          heightRaf = null;
          measureCanvasHeight();
        });
      }

      function linkPathPts(a, b) {
        var mx = (a.x + b.x) / 2;
        return 'M' + a.x + ',' + a.y + 'C' + mx + ',' + a.y + ' ' + mx + ',' + b.y + ' ' + b.x + ',' + b.y;
      }

      function ptOf(h) {
        return { x: h.y, y: h.x };
      }

      /* ---------- Rendering ---------- */

      function nodeClass(node) {
        var internal = node._children && node._children.length > 0;
        var collapsed = internal && state.collapsed.has(node.id);
        return 'node cat-' + rankCategory(node.level) +
          (internal ? (collapsed ? ' is-collapsed' : ' is-expanded') : ' is-leaf');
      }

      function labelParts(node, isCollapsed) {
        var parts = [{
          cls: 'node-name' + (isItalicLevel(node.level) ? ' italic' : ''),
          text: node.name
        }];
        var zh = shortZh(node);
        if (zh) parts.push({ cls: 'node-zh', text: ' · ' + zh });
        if (isCollapsed) parts.push({ cls: 'node-count', text: ' +' + node._descCount });
        return parts;
      }

      function doRender(options) {
        options = options || {};
        var duration = options.animate === false ? 0 : DURATION;
        var prevPositions = state.positions;

        var hierarchyRoot = d3.hierarchy(state.rawRoot, function (d) {
          if (state.collapsed.has(d.id)) return null;
          return d._children && d._children.length ? d._children : null;
        });

        var laid = treeLayout(hierarchyRoot);
        var visible = laid.descendants();
        var positions = new Map();
        var layoutById = new Map();

        visible.forEach(function (h) {
          positions.set(h.data.id, { x: h.y, y: h.x });
          layoutById.set(h.data.id, h);
        });

        // Keep selected item visible if a preset collapsed its ancestor.
        if (state.selectedId && !positions.has(state.selectedId)) {
          var cur = state.rawById.get(state.selectedId);
          var seen = new Set();
          var replacement = null;
          while (cur && !seen.has(cur.id)) {
            seen.add(cur.id);
            if (positions.has(cur.id)) { replacement = cur.id; break; }
            cur = state.rawById.get(cur.parent_tax_id);
          }
          if (!replacement) {
            var firstReal = visible.find(function (h) { return !h.data._virtual; });
            replacement = firstReal ? firstReal.data.id : (visible.length ? visible[0].data.id : null);
          }
          state.selectedId = replacement;
        }

        state.visible = visible;
        state.positions = positions;
        state.layoutById = layoutById;

        /* ----- Links ----- */

        var linkData = visible.filter(function (h) { return h.parent; }).map(function (h) {
          return { id: h.data.id, source: h.parent, target: h };
        });
        var linkSel = linksLayer.selectAll('path.link').data(linkData, function (l) { return l.id; });

        var linkEnter = linkSel.enter().append('path')
          .attr('class', 'link')
          .attr('d', function (l) {
            var p = prevPositions.get(l.source.data.id) || ptOf(l.source);
            return linkPathPts(p, p);
          })
          .style('opacity', 1);

        linkSel.exit().transition().duration(duration).ease(d3.easeCubicInOut)
          .attr('d', function (l) {
            var p = positions.get(l.source.data.id) || ptOf(l.source);
            return linkPathPts(p, p);
          })
          .style('opacity', 0)
          .remove();

        var linkMerged = linkEnter.merge(linkSel);

        if (duration > 0) {
          linkMerged.transition().duration(duration).ease(d3.easeCubicOut)
            .attr('d', function (l) { return linkPathPts(ptOf(l.source), ptOf(l.target)); })
            .style('opacity', 1);
        } else {
          linkMerged
            .attr('d', function (l) { return linkPathPts(ptOf(l.source), ptOf(l.target)); })
            .style('opacity', 1);
        }

        /* ----- Nodes ----- */

        var nodeSel = nodesLayer.selectAll('g.node').data(visible, function (h) { return h.data.id; });

        var nodeEnter = nodeSel.enter().append('g')
          .attr('class', function (h) { return nodeClass(h.data); })
          .attr('transform', function (h) {
            var p = h.parent ? (prevPositions.get(h.parent.data.id) || ptOf(h.parent)) : ptOf(h);
            return 'translate(' + p.x + ',' + p.y + ')';
          })
          .style('opacity', duration > 0 ? 0 : 1);

        nodeEnter.append('circle').attr('class', 'node-halo');
        nodeEnter.append('circle').attr('class', 'node-dot');
        nodeEnter.append('line').attr('class', 'node-glyph glyph-h');
        nodeEnter.append('line').attr('class', 'node-glyph glyph-v');
        nodeEnter.append('text').attr('class', 'node-label');

        nodeEnter.on('click', function (event, h) {
          event.stopPropagation();
          handleNodeClick(h);
        });

        nodeSel.exit().transition().duration(duration).ease(d3.easeCubicInOut)
          .attr('transform', function (h) {
            var p = h.parent ? (positions.get(h.parent.data.id) || ptOf(h.parent)) : ptOf(h);
            return 'translate(' + p.x + ',' + p.y + ')';
          })
          .style('opacity', 0)
          .remove();

        var nodeMerged = nodeEnter.merge(nodeSel);
        nodeMerged.attr('class', function (h) { return nodeClass(h.data); });

        nodeMerged.each(function (h) {
          var node = h.data;
          var internal = node._children && node._children.length > 0;
          var isCollapsed = internal && state.collapsed.has(node.id);
          var r = nodeRadius(node);
          var g = d3.select(this);

          g.select('circle.node-dot').attr('r', r);
          g.select('circle.node-halo').attr('r', r + 5);
          g.select('line.glyph-h')
            .attr('x1', -r * 0.56).attr('x2', r * 0.56).attr('y1', 0).attr('y2', 0)
            .style('display', internal ? null : 'none');
          g.select('line.glyph-v')
            .attr('x1', 0).attr('x2', 0).attr('y1', -r * 0.56).attr('y2', r * 0.56)
            .style('display', (internal && isCollapsed) ? null : 'none');

          var text = g.select('text.node-label')
            .attr('x', r + 6.5)
            .attr('y', 4.1);
          var parts = labelParts(node, isCollapsed);
          var tspans = text.selectAll('tspan').data(parts);
          tspans.exit().remove();
          tspans.enter().append('tspan')
            .merge(tspans)
            .attr('class', function (p) { return p.cls; })
            .text(function (p) { return p.text; })
            .order();
        });

        if (duration > 0) {
          nodeMerged.transition().duration(duration).ease(d3.easeCubicOut)
            .attr('transform', function (h) { return 'translate(' + h.y + ',' + h.x + ')'; })
            .style('opacity', 1);
        } else {
          nodeMerged
            .attr('transform', function (h) { return 'translate(' + h.y + ',' + h.x + ')'; })
            .style('opacity', 1);
        }

        state.nodeSelection = nodeMerged;
        state.linkSelection = linkMerged;

        applySelection();
        updateDetails();
        updateStats();
        updatePresetButtons();
      }

      function applySelection() {
        if (!state.nodeSelection) return;
        var selId = state.selectedId;
        var pathIds = new Set();
        if (selId && state.layoutById.has(selId)) {
          var h = state.layoutById.get(selId);
          while (h) {
            pathIds.add(h.data.id);
            h = h.parent;
          }
        }
        state.nodeSelection
          .classed('selected', function (h) { return h.data.id === selId; })
          .classed('ancestor', function (h) { return h.data.id !== selId && pathIds.has(h.data.id); });
        state.linkSelection
          .classed('in-path', function (l) { return pathIds.has(l.target.data.id); });
      }

      /* ---------- Focus / fit ---------- */

      function nodeBox(h) {
        var node = h.data;
        var internal = node._children && node._children.length > 0;
        var isCollapsed = internal && state.collapsed.has(node.id);
        var r = nodeRadius(node);
        var lx = h.y, ly = h.x;
        var labelW = estimateLabelWidth(node, isCollapsed);
        return {
          minX: lx - r - 8,
          maxX: lx + r + 9 + labelW,
          minY: ly - 12,
          maxY: ly + 12
        };
      }

      // Layout-space bounding box of a node and all currently visible descendants,
      // including node glyphs and label text — used to frame an expanded subtree
      // with even padding on all sides.
      function subtreeBox(id) {
        var h = state.layoutById.get(id);
        if (!h) return null;
        var box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        (function walk(n) {
          var b = nodeBox(n);
          if (b.minX < box.minX) box.minX = b.minX;
          if (b.maxX > box.maxX) box.maxX = b.maxX;
          if (b.minY < box.minY) box.minY = b.minY;
          if (b.maxY > box.maxY) box.maxY = b.maxY;
          if (n.children) n.children.forEach(walk);
        })(h);
        return box;
      }

      // Fit the newly revealed subtree into the viewport, recomputing padding
      // from the current bounds. Keeps the user's zoom if already closer, but
      // zooms out when needed so nothing in the expanded subtree is clipped.
      function frameSubtree(id, opts) {
        opts = opts || {};
        var box = subtreeBox(id);
        if (!box) return;
        var W = canvasWrap.clientWidth;
        var H = canvasWrap.clientHeight;
        if (!W || !H) return;
        var pad = opts.pad == null ? 42 : opts.pad;
        var bw = Math.max(1, box.maxX - box.minX);
        var bh = Math.max(1, box.maxY - box.minY);
        var availW = Math.max(40, W - pad * 2);
        var availH = Math.max(40, H - pad * 2);
        var fitScale = Math.min(availW / bw, availH / bh);
        var k = clamp(Math.min(fitScale, Math.max(state.transform.k, 1.0)), MIN_K, MAX_K);
        var cx = (box.minX + box.maxX) / 2;
        var cy = (box.minY + box.maxY) / 2;
        var tx = W / 2 - k * cx;
        var ty = H / 2 - k * cy;
        applyTransform(d3.zoomIdentity.translate(tx, ty).scale(k), opts.duration == null ? 560 : opts.duration);
      }

      function focusNode(id, opts) {
        opts = opts || {};
        var pos = state.positions.get(id);
        if (!pos) return;
        var W = canvasWrap.clientWidth;
        var H = canvasWrap.clientHeight;
        if (!W || !H) return;

        var k = clamp(opts.scale == null ? Math.max(state.transform.k, 0.85) : opts.scale, MIN_K, MAX_K);
        var anchorX = opts.anchorX == null ? 0.36 : opts.anchorX;
        var anchorY = opts.anchorY == null ? 0.5 : opts.anchorY;

        var centerY = pos.y;
        if (opts.centerSubtree) {
          var box = subtreeBox(id);
          if (box) centerY = (box.minY + box.maxY) / 2;
        }

        var tx = W * anchorX - k * pos.x;
        var ty = H * anchorY - k * centerY;

        // Keep the clicked node itself inside a comfortable vertical band.
        var nodeScreenY = k * pos.y + ty;
        var margin = 46;
        if (nodeScreenY < margin) ty += margin - nodeScreenY;
        if (nodeScreenY > H - margin) ty -= nodeScreenY - (H - margin);

        applyTransform(d3.zoomIdentity.translate(tx, ty).scale(k), opts.duration == null ? 560 : opts.duration);
      }

      function fitView(animate) {
        var W = canvasWrap.clientWidth;
        var H = canvasWrap.clientHeight;
        if (!W || !H || !state.visible.length) return;

        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        state.visible.forEach(function (h) {
          var b = nodeBox(h);
          if (b.minX < minX) minX = b.minX;
          if (b.maxX > maxX) maxX = b.maxX;
          if (b.minY < minY) minY = b.minY;
          if (b.maxY > maxY) maxY = b.maxY;
        });

        var pad = 26;
        var bw = Math.max(1, maxX - minX);
        var bh = Math.max(1, maxY - minY);
        var k = clamp(Math.min((W - pad * 2) / bw, (H - pad * 2) / bh), MIN_K, MAX_K);
        var tx = W / 2 - k * (minX + maxX) / 2;
        var ty = H / 2 - k * (minY + maxY) / 2;
        applyTransform(d3.zoomIdentity.translate(tx, ty).scale(k), animate === false ? 0 : 540);
      }

      /* ---------- Interaction ---------- */

      function handleNodeClick(h) {
        var node = h.data;
        var internal = node._children && node._children.length > 0;
        if (internal) {
          toggleNode(node.id);
        } else {
          state.selectedId = node.id;
          applySelection();
          updateDetails();
          focusNode(node.id, {
            scale: Math.max(state.transform.k, 0.9),
            anchorX: 0.5,
            anchorY: 0.5
          });
        }
      }

      function toggleNode(id) {
        var node = state.rawById.get(id);
        if (!node || !node._children.length) return;
        var wasCollapsed = state.collapsed.has(id);
        if (wasCollapsed) state.collapsed.delete(id);
        else state.collapsed.add(id);
        state.selectedId = id;

        doRender({ animate: true });

        var k = Math.max(state.transform.k, 0.84);
        if (wasCollapsed) {
          frameSubtree(id);
        } else {
          focusNode(id, { scale: k, anchorX: 0.32, anchorY: 0.5, centerSubtree: false });
        }
      }

      function expandAncestors(node) {
        var chain = [];
        var cur = node;
        var seen = new Set();
        while (cur && !seen.has(cur.id)) {
          seen.add(cur.id);
          chain.push(cur);
          if (!cur.parent_tax_id || cur.parent_tax_id === cur.id) break;
          cur = state.rawById.get(cur.parent_tax_id) || null;
        }
        chain.forEach(function (n) {
          if (n.id !== node.id) state.collapsed.delete(n.id);
        });
      }

      function jumpToNode(id, opts) {
        opts = opts || {};
        var node = state.rawById.get(id);
        if (!node) return;
        expandAncestors(node);
        state.selectedId = id;
        doRender({ animate: true });

        var k = Math.max(state.transform.k, 0.95);
        focusNode(id, {
          scale: Math.min(k, 1.6),
          anchorX: opts.center ? 0.42 : 0.42,
          anchorY: 0.5
        });
        pulseNode(id);
        closeSearchMenu();
        if (opts.fromSearch) {
          searchInput.value = node.name;
          closeSearchMenu();
        }
      }

      var pulseTimer = null;
      function pulseNode(id) {
        if (!state.nodeSelection) return;
        var target = state.nodeSelection.filter(function (h) { return h.data.id === id; });
        if (target.empty()) return;
        var el = target.node();
        target.classed('pulse', false);
        if (el) void el.getBoundingClientRect();
        target.classed('pulse', true);
        clearTimeout(pulseTimer);
        pulseTimer = setTimeout(function () {
          if (state.nodeSelection) {
            state.nodeSelection.filter(function (h) { return h.data.id === id; }).classed('pulse', false);
          }
        }, 1400);
      }

      function setsEqual(a, b) {
        if (a.size !== b.size) return false;
        var same = true;
        a.forEach(function (v) { if (!b.has(v)) same = false; });
        return same;
      }

      function updatePresetButtons() {
        var buttons = root.querySelectorAll('[data-preset]');
        buttons.forEach(function (btn) {
          var key = btn.getAttribute('data-preset');
          var active = false;
          if (key === 'expand-all') active = state.collapsed.size === 0;
          else if (key === 'family') active = setsEqual(state.collapsed, state.presets.family);
          else if (key === 'genus') active = setsEqual(state.collapsed, state.presets.genus);
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }

      function setPreset(kind) {
        if (kind === 'expand-all') state.collapsed = new Set();
        else if (kind === 'family') state.collapsed = new Set(state.presets.family);
        else if (kind === 'genus') state.collapsed = new Set(state.presets.genus);
        else return;
        doRender({ animate: true });
        fitView(true);
      }

      /* ---------- Search ---------- */

      function renderSearchMenu() {
        var q = searchInput.value.trim().toLowerCase();
        if (!q) {
          searchMenu.hidden = true;
          searchMenu.innerHTML = '';
          return;
        }
        searchMenu.hidden = false;
        if (!state.searchResults.length) {
          searchMenu.innerHTML = '<div class="phylo-search-empty">' + esc(t('searchNoResult')) + '</div>';
          return;
        }
        searchMenu.innerHTML = state.searchResults.map(function (item, idx) {
          var n = item.node;
          var zh = n.chinese_name ? '<span class="sug-zh">' + esc(shortZh(n)) + '</span>' : '';
          var nameCls = isItalicLevel(n.level) ? ' class="sug-italic"' : '';
          return '<button type="button" class="phylo-suggestion' + (idx === state.searchActive ? ' active' : '') + '" role="option" data-index="' + idx + '">' +
            '<span class="sug-name"><span' + nameCls + '>' + esc(n.name) + '</span>' + zh + '</span>' +
            '<span class="sug-meta">' + esc(n.level || '—') + ' · ' + esc(n.id) + '</span>' +
            '</button>';
        }).join('');
      }

      function runSearch() {
        var q = searchInput.value.trim().toLowerCase();
        state.searchActive = -1;
        if (!q) {
          state.searchResults = [];
          renderSearchMenu();
          return;
        }
        var terms = q.split(/\s+/).filter(Boolean);
        var matches = state.searchIndex.filter(function (item) {
          return terms.every(function (term) { return item.text.indexOf(term) !== -1; });
        });
        function score(item) {
          if (item.nameLower === q) return 0;
          if (item.nameLower.indexOf(q) === 0) return 1;
          if (String(item.node.chinese_name || '').toLowerCase().indexOf(q) === 0) return 2;
          if (item.nameLower.indexOf(q) !== -1) return 3;
          return 4;
        }
        matches.sort(function (a, b) {
          var d = score(a) - score(b);
          if (d) return d;
          return a.node.name.localeCompare(b.node.name, 'en', { sensitivity: 'base' });
        });
        state.searchResults = matches.slice(0, 10);
        renderSearchMenu();
      }

      function closeSearchMenu() {
        searchMenu.hidden = true;
        state.searchActive = -1;
      }

      function chooseSearchResult(idx) {
        var item = state.searchResults[idx];
        if (!item) return;
        jumpToNode(item.node.id, { fromSearch: true });
      }

      /* ---------- Details ---------- */

      function updateStats() {
        var visibleCount = state.visible.filter(function (h) { return !h.data._virtual; }).length;
        var hidden = Math.max(0, state.totalAccepted - visibleCount);
        var fn = I18N[lang].statShowing || I18N.zh.statShowing;
        statEl.textContent = fn(visibleCount, state.totalAccepted, hidden);
      }

      function updateDetails() {
        var id = state.selectedId;
        var node = id ? state.rawById.get(id) : null;

        if (!node || node._virtual) {
          detailBody.innerHTML =
            '<div class="detail-empty">' +
            '<strong>' + esc(t('emptyDetailTitle')) + '</strong>' +
            '<span>' + esc(t('emptyDetail')) + '</span>' +
            '</div>';
          return;
        }

        var cat = rankCategory(node.level);
        var ancestors = [];
        var cur = node;
        var seen = new Set([cur.id]);
        while (cur.parent_tax_id && cur.parent_tax_id !== cur.id) {
          var p = state.rawById.get(cur.parent_tax_id);
          if (!p || seen.has(p.id)) break;
          seen.add(p.id);
          ancestors.unshift(p);
          cur = p;
        }

        var children = node._children || [];
        var litCount = node.lit_ids.length || (node.lit_id ? 1 : 0);
        var html = '';

        html += '<div class="detail-topline">' +
          '<span class="rank-chip cat-' + cat + '">' + esc(node.level || '—') + '</span>' +
          '<span class="status-chip">' + esc(node.status || 'accepted') + '</span>' +
          '</div>';
        html += '<h2 class="detail-name' + (isItalicLevel(node.level) ? ' is-italic' : '') + '">' + esc(node.name) + '</h2>';
        if (node.chinese_name) {
          html += '<p class="detail-zh">' + esc(node.chinese_name) + '</p>';
        }
        html += '<p class="detail-id">TAXid · ' + esc(node.id) + '</p>';

        html += '<div class="detail-facts">' +
          '<div><span>' + esc(t('detailType')) + '</span><strong>' + esc(typeLabel(node.type)) + '</strong></div>' +
          '<div><span>' + esc(t('detailAuthor')) + '</span><strong>' + esc(node.authority || '—') + '</strong></div>' +
          '<div><span>' + (lang === 'zh' ? 'Aphia ID（已弃用）' : 'Aphia ID (deprecated)') + '</span><strong>' + (node.aphia_id ? esc(node.aphia_id) : '—') + '</strong></div>' +
          '<div><span>' + esc(t('detailLitCount')) + '</span><strong>' + litCount + '</strong></div>' +
          '<div><span>' + esc(t('detailSpeciesCount')) + '</span><strong>' + (node._speciesCount || 0) + '</strong></div>' +
          '<div><span>' + esc(t('detailChildren')) + '</span><strong>' + children.length + '</strong></div>' +
          '<div><span>' + esc(t('detailDescCount')) + '</span><strong>' + (node._descCount || 0) + '</strong></div>' +
          '</div>';

        if (ancestors.length) {
          var pathHtml = ancestors.map(function (a) {
            return '<button type="button" class="path-chip" data-goto="' + esc(a.id) + '">' + esc(a.name) + '</button>' +
              '<span class="path-sep">›</span>';
          }).join('');
          pathHtml += '<span class="path-current">' + esc(node.name) + '</span>';
          html += '<div class="detail-section"><h3>' + esc(t('detailPath')) + '</h3>' +
            '<div class="detail-path">' + pathHtml + '</div></div>';
        }

        if (children.length) {
          html += '<div class="detail-section"><h3>' + esc(t('detailChildren')) +
            ' <small>' + children.length + '</small></h3><div class="detail-chips">' +
            children.map(function (c) {
              var count = c._children.length ? '<span class="chip-count">+' + c._descCount + '</span>' : '';
              return '<button type="button" class="taxon-chip" data-goto="' + esc(c.id) + '">' +
                esc(c.name) + count + '</button>';
            }).join('') +
            '</div></div>';
        }

        if (node.description && String(node.description).trim()) {
          html += '<div class="detail-section"><h3>' + esc(t('detailDesc')) + '</h3>' +
            '<p class="detail-desc">' + esc(node.description) + '</p></div>';
        }

        if (node.distribution && String(node.distribution).trim()) {
          html += '<div class="detail-section"><h3>' + (lang === 'zh' ? '分布（仅文字）' : 'Distribution (text only)') + '</h3>' +
            '<p class="detail-desc">' + esc(node.distribution) + '</p></div>';
        }

        if (node.synonyms.length) {
          html += '<div class="detail-section"><h3>' + esc(t('detailSynonyms')) +
            ' <small>' + node.synonyms.length + '</small></h3><ul class="detail-synonyms">' +
            node.synonyms.map(function (s) {
              if (typeof s === 'string') {
                return '<li><span class="syn-name">' + esc(s) + '</span></li>';
              }
              var name = s.name || s.synonym || '';
              var metaParts = [];
              if (s.authority) metaParts.push(s.authority);
              if (s.status) metaParts.push(s.status);
              var meta = metaParts.length ? '<span class="syn-meta">' + esc(metaParts.join(' · ')) + '</span>' : '';
              return '<li><span class="syn-name">' + esc(name) + '</span>' + meta + '</li>';
            }).join('') +
            '</ul></div>';
        }

        if (node && node.id) {
          html += '<button type="button" class="btn btn-ghost phylo-detail-btn" data-open-details="' +
            esc(node.id) + '">' + esc(t('detailOpen')) + '</button>';
        }

        detailBody.innerHTML = html;
      }

      function openTaxonDetails(id) {
        if (!id || typeof opts.onOpenTaxon !== 'function') return;
        opts.onOpenTaxon(id);
      }

      /* ---------- Language ---------- */

      function applyLanguage() {
        root.querySelectorAll('[data-i18n]').forEach(function (el) {
          el.textContent = t(el.getAttribute('data-i18n'));
        });
        root.querySelectorAll('[data-i18n-title]').forEach(function (el) {
          var text = t(el.getAttribute('data-i18n-title'));
          el.title = text;
          el.setAttribute('aria-label', text);
        });
        searchInput.placeholder = t('searchPlaceholder');
        if (state.nodes.length) {
          updateStats();
          updateDetails();
          if (!searchMenu.hidden) renderSearchMenu();
        }
      }

      /* ---------- Event wiring ---------- */

      searchInput.addEventListener('input', runSearch);
      searchInput.addEventListener('focus', function () {
        if (searchInput.value.trim()) runSearch();
      });
      searchInput.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          if (!state.searchResults.length) return;
          state.searchActive = (state.searchActive + 1) % state.searchResults.length;
          renderSearchMenu();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (!state.searchResults.length) return;
          state.searchActive = state.searchActive <= 0 ? state.searchResults.length - 1 : state.searchActive - 1;
          renderSearchMenu();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          if (!state.searchResults.length) return;
          chooseSearchResult(state.searchActive >= 0 ? state.searchActive : 0);
        } else if (event.key === 'Escape') {
          closeSearchMenu();
          searchInput.blur();
        }
      });
      searchMenu.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-index]');
        if (!btn) return;
        chooseSearchResult(Number(btn.getAttribute('data-index')));
      });
      var docClickHandler = function (event) {
        if (!searchWrap.contains(event.target)) closeSearchMenu();
      };
      document.addEventListener('click', docClickHandler);

      root.querySelectorAll('[data-preset]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          setPreset(btn.getAttribute('data-preset'));
        });
      });

      root.querySelector('#zoom-in').addEventListener('click', function () { zoomBy(1.35); });
      root.querySelector('#zoom-out').addEventListener('click', function () { zoomBy(1 / 1.35); });
      root.querySelector('#zoom-fit').addEventListener('click', function () { fitView(true); });
      root.querySelector('#zoom-focus').addEventListener('click', function () {
        if (!state.selectedId) return;
        var pos = state.positions.get(state.selectedId);
        if (!pos) return;
        focusNode(state.selectedId, {
          scale: Math.max(state.transform.k, 0.95),
          anchorX: 0.42,
          anchorY: 0.5
        });
      });

      detailBody.addEventListener('click', function (event) {
        var openBtn = event.target.closest('[data-open-details]');
        if (openBtn) {
          openTaxonDetails(openBtn.getAttribute('data-open-details'));
          return;
        }
        var btn = event.target.closest('[data-goto]');
        if (!btn) return;
        jumpToNode(btn.getAttribute('data-goto'));
      });

      svgSel.on('click', function () {
        if (!state.selectedId) return;
        state.selectedId = null;
        applySelection();
        updateDetails();
      });

      svgSel.call(zoom).on('dblclick.zoom', null);

      var docKeyHandler = function (event) {
        if (!root.isConnected || root.offsetParent === null) return;
        var tag = event.target && event.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          zoomBy(1.35);
        } else if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          zoomBy(1 / 1.35);
        } else if (event.key === '0') {
          event.preventDefault();
          fitView(true);
        }
      };
      document.addEventListener('keydown', docKeyHandler);

      /* ---------- Boot ---------- */

      applyLanguage();
      updateDetails();
      measureCanvasHeight();

      var resizeHandler = scheduleCanvasHeight;
      window.addEventListener('resize', resizeHandler);
      var heightObserver = null;
      if (typeof ResizeObserver !== 'undefined') {
        heightObserver = new ResizeObserver(scheduleCanvasHeight);
        if (phyloToolbar) heightObserver.observe(phyloToolbar);
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(scheduleCanvasHeight);
      }

      function showError(err) {
        statusEl.classList.remove('is-hidden');
        statusEl.classList.add('is-error');
        statusEl.textContent = t('loadError') + (err && err.message ? err.message : String(err));
      }

      function boot(records) {
        buildTree(records);
        statusEl.classList.add('is-hidden');
        measureCanvasHeight();

        // Initial view: collapsed to family, selected + auto-focused on first branching node.
        state.selectedId = state.firstBranchId || (state.nodes[0] ? state.nodes[0].id : null);
        doRender({ animate: false });

        var targetId = state.selectedId;
        if (targetId) {
          var narrow = (canvasWrap.clientWidth || 1000) < 700;
          focusNode(targetId, {
            scale: narrow ? 0.54 : 0.84,
            anchorX: narrow ? 0.10 : 0.42,
            anchorY: 0.5,
            centerSubtree: true,
            duration: 0
          });
        } else {
          fitView(false);
        }
      }

      fetch(opts.dataUrl || '../taxonomy.json', { cache: 'no-cache' })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(boot)
        .catch(showError);

      return {
        setLang: function (next) {
          if (next !== 'zh' && next !== 'en') return;
          if (lang === next) return;
          lang = next;
          applyLanguage();
        },
        refresh: scheduleCanvasHeight,
        destroy: function () {
          document.removeEventListener('click', docClickHandler);
          document.removeEventListener('keydown', docKeyHandler);
          window.removeEventListener('resize', resizeHandler);
          if (heightObserver) heightObserver.disconnect();
          if (heightRaf) cancelAnimationFrame(heightRaf);
          clearTimeout(pulseTimer);
        }
      };
    
  }

  var component = {
    name: 'DctmTreeTab',
    props: {
      lang: { type: String, default: 'zh' }
    },
    template: '<div class="dctm-tree-root"></div>',
    mounted: function () {
      var tpl = document.getElementById('dctm-tree-template');
      if (tpl) this.$el.appendChild(tpl.content.cloneNode(true));
      this._tree = window.DctmTree.mount(this.$el, {
        lang: this.lang,
        dataUrl: '../taxonomy.json',
        onOpenTaxon: function (id) { this.$emit('open-taxon', id); }.bind(this)
      });
    },
    watch: {
      lang: function (next) {
        if (this._tree) this._tree.setLang(next);
      }
    },
    beforeUnmount: function () {
      if (this._tree) {
        this._tree.destroy();
        this._tree = null;
      }
    }
  };

  window.DctmTree = {
    component: component,
    mount: mountTree
  };
})();

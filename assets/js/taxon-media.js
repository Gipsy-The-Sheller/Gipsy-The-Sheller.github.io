/* Shared specimen media components for DCTM.
 * - SampleGallery: lazy-loaded external image URLs (loading="lazy" + decoding="async").
 * - TaxonSampleMap: local China GeoJSON + D3 map of SMPid coordinates/provinces,
 *   with nearby points merged into clusters and a custom hover tooltip listing SMPids.
 */
(function () {
  'use strict';

  function normalizeImageEntries(value) {
    if (window.DctmPhotoTools && typeof window.DctmPhotoTools.normalizeEntries === 'function') {
      return window.DctmPhotoTools.normalizeEntries(value);
    }
    let list = [];
    if (Array.isArray(value)) {
      list = value.slice();
    } else if (typeof value === 'string') {
      const text = value.trim();
      if (!text) return [];
      if (text.charAt(0) === '[') {
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) list = parsed;
          else list = text.split(/[\r\n,;，；\s]+/);
        } catch (e) {
          list = text.split(/[\r\n,;，；\s]+/);
        }
      } else {
        list = text.split(/[\r\n,;，；\s]+/);
      }
    } else {
      return [];
    }
    const out = [];
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      let raw = list[i];
      if (raw && typeof raw === 'object') raw = raw.url || raw.src || raw.href || '';
      let text = String(raw === null || raw === undefined ? '' : raw).trim();
      if (!text) continue;
      if (text.indexOf('//') === 0) {
        const proto = (typeof location !== 'undefined' && location.protocol) ? location.protocol : 'https:';
        text = proto + text;
      }
      try {
        const u = new URL(text);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
        if (!seen[u.href]) {
          seen[u.href] = true;
          out.push({ url: u.href, crop: null });
        }
      } catch (e) {
        /* ignore non-URL values */
      }
    }
    return out;
  }

  function normalizeImageUrls(value) {
    const entries = normalizeImageEntries(value);
    const out = [];
    const seen = {};
    for (let i = 0; i < entries.length; i++) {
      const url = entries[i] && entries[i].url;
      if (url && !seen[url]) {
        seen[url] = true;
        out.push(url);
      }
    }
    return out;
  }

  const CroppedPhoto = (window.DctmPhotoTools && window.DctmPhotoTools.CroppedPhoto) || null;
  const PhotoLightbox = (window.DctmPhotoTools && window.DctmPhotoTools.PhotoLightbox) || null;
  const sourcePageUrl = (window.DctmPhotoTools && window.DctmPhotoTools.sourcePageUrl) || function (url) { return url || ''; };

  const SampleGallery = {
    name: 'SampleGallery',
    components: Object.assign({}, CroppedPhoto ? { 'cropped-photo': CroppedPhoto } : {}, PhotoLightbox ? { 'photo-lightbox': PhotoLightbox } : {}),
    props: {
      items: { type: Array, default: function () { return []; } },
      compact: { type: Boolean, default: false },
      showSampleId: { type: Boolean, default: false },
      lang: { type: String, default: 'zh' }
    },
    emits: ['open-sample'],
    data() {
      return { lightboxOpen: false, lightboxIndex: 0 };
    },
    computed: {
      useCroppedPhoto() {
        return !!(this.$options.components && this.$options.components['cropped-photo']);
      },
      usePhotoLightbox() {
        return !!(this.$options.components && this.$options.components['photo-lightbox']);
      },
      displayItems() {
        const items = Array.isArray(this.items) ? this.items : [];
        return this.compact ? items.slice(0, 4) : items;
      },
      extraCount() {
        const items = Array.isArray(this.items) ? this.items : [];
        return Math.max(0, items.length - this.displayItems.length);
      }
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      host(url) {
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
      },
      altText(item, idx) {
        const base = item && (item.sampleLabel || item.sampleId) ? (item.sampleLabel || item.sampleId) : this.L('样本图片', 'Specimen image');
        return base + ' #' + (idx + 1);
      },
      pageUrl(url) {
        return sourcePageUrl(url);
      },
      openLightbox(idx) {
        const items = Array.isArray(this.items) ? this.items : [];
        if (!items.length) return;
        this.lightboxIndex = Math.min(Math.max(0, Number(idx) || 0), items.length - 1);
        this.lightboxOpen = true;
      },
      closeLightbox() {
        this.lightboxOpen = false;
      },
      lightboxInfo(idx) {
        const items = Array.isArray(this.items) ? this.items : [];
        const item = items[idx] || {};
        const lines = [];
        if (item.sampleId) lines.push({ label: this.L('SMPid', 'SMPid'), value: item.sampleId });
        if (item.taxonLabel) lines.push({ label: this.L('分类', 'Taxon'), value: item.taxonLabel });
        if (item.voucherLabel && item.voucherLabel !== item.sampleLabel) lines.push({ label: this.L('凭证', 'Voucher'), value: item.voucherLabel });
        if (item.collector) lines.push({ label: this.L('采集者', 'Collector'), value: item.collector });
        if (item.locality) lines.push({ label: this.L('采集地', 'Locality'), value: item.locality });
        let subtitle = String(item.meta || '').trim();
        if (subtitle && item.collector && subtitle === String(item.collector).trim()) subtitle = '';
        const title = item.sampleLabel || item.voucherLabel || item.sampleId || this.L('样本图片', 'Specimen image');
        return {
          title: title,
          subtitle: subtitle,
          lines: lines,
          pageUrl: sourcePageUrl(item.url)
        };
      },
      onImageError(event) {
        const img = event && event.target;
        const fig = img && img.closest ? img.closest('.sample-image-item') : null;
        if (fig) fig.classList.add('is-broken');
      }
    },
    template: `
      <div v-if="items && items.length" class="sample-gallery" :class="{ 'is-compact': compact }" @click.stop>
        <figure v-for="(item, idx) in displayItems" :key="(item.key || item.url) + '-' + idx" class="sample-image-item">
          <button type="button"
                  class="sample-image-link"
                  :title="L('点击查看大图', 'Click to enlarge') + ' · ' + item.url"
                  :aria-label="L('查看大图', 'View larger image') + ': ' + altText(item, idx)"
                  :data-fallback="L('图片加载失败', 'Image failed to load') + ' · ' + host(item.url)"
                  @click.stop="openLightbox(idx)">
            <cropped-photo v-if="useCroppedPhoto"
                           :photo="{ url: item.url, crop: item.crop || null }"
                           :alt="altText(item, idx)"
                           :lang="lang"
                           fit="cover"></cropped-photo>
            <img v-else :src="item.url"
                 :alt="altText(item, idx)"
                 loading="lazy"
                 decoding="async"
                 referrerpolicy="no-referrer"
                 @error="onImageError">
          </button>
          <figcaption v-if="!compact" class="sample-image-caption">
            <button v-if="showSampleId && item.sampleId" type="button" class="sample-image-sample-link" :title="item.sampleId" @click.stop="$emit('open-sample', item.sampleId)">{{ item.sampleLabel || L('样本', 'Specimen') }}</button>
            <span v-if="item.meta" class="sample-image-meta">{{ item.meta }}</span>
            <a class="sample-image-source" :href="pageUrl(item.url)" target="_blank" rel="noopener noreferrer">{{ host(pageUrl(item.url)) }}</a>
          </figcaption>
        </figure>
        <span v-if="compact && extraCount" class="sample-gallery-more">+{{ extraCount }}</span>
        <photo-lightbox v-if="lightboxOpen && usePhotoLightbox"
                        :photos="items"
                        :index="lightboxIndex"
                        :info="lightboxInfo(lightboxIndex)"
                        :lang="lang"
                        @update:index="lightboxIndex = $event"
                        @close="closeLightbox"></photo-lightbox>
      </div>
    `
  };

  const TaxonSampleMap = {
    name: 'TaxonSampleMap',
    props: {
      samples: { type: Array, default: function () { return []; } },
      geo: { type: Object, default: null },
      lang: { type: String, default: 'zh' }
    },
    emits: ['select-sample'],
    data() {
      return { tooltip: null };
    },
    computed: {
      validPoints() {
        const out = [];
        const samples = Array.isArray(this.samples) ? this.samples : [];
        for (let i = 0; i < samples.length; i++) {
          const sample = samples[i];
          if (!sample) continue;
          const latRaw = sample.latitude;
          const lonRaw = sample.longitude;
          if (latRaw === null || latRaw === undefined || latRaw === '' || lonRaw === null || lonRaw === undefined || lonRaw === '') continue;
          const lat = Number(latRaw);
          const lon = Number(lonRaw);
          if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
          if (lat === 0 && lon === 0) continue;
          out.push({ sample: sample, lat: lat, lon: lon });
        }
        return out;
      },
      provinceCounts() {
        const counts = {};
        const samples = Array.isArray(this.samples) ? this.samples : [];
        for (let i = 0; i < samples.length; i++) {
          const sample = samples[i];
          if (!sample || !sample.province) continue;
          if (sample.country && sample.country !== 'China') continue;
          const name = String(sample.province);
          counts[name] = (counts[name] || 0) + 1;
        }
        return counts;
      },
      hasProvinceInfo() {
        return Object.keys(this.provinceCounts).length > 0;
      },
      hasAnyGeo() {
        return this.validPoints.length > 0 || this.hasProvinceInfo;
      },
      hasMapBase() {
        return !!(this.geo && Array.isArray(this.geo.features) && this.geo.features.length);
      },
      pointCount() {
        return this.validPoints.length;
      }
    },
    watch: {
      samples: {
        handler() { this.scheduleDraw(); },
        deep: true
      },
      geo: {
        handler() { this.scheduleDraw(); },
        deep: true
      },
      lang() { this.scheduleDraw(); }
    },
    mounted() {
      this._drawTimer = null;
      this._hideTimer = null;
      this._onResize = () => {
        clearTimeout(this._drawTimer);
        this._drawTimer = setTimeout(() => this.draw(), 120);
      };
      window.addEventListener('resize', this._onResize);
      this.scheduleDraw();
    },
    beforeUnmount() {
      window.removeEventListener('resize', this._onResize);
      clearTimeout(this._drawTimer);
      if (this._hideTimer) clearTimeout(this._hideTimer);
      this._mapSvg = null;
      this._zoomBehavior = null;
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      scheduleDraw() {
        this.$nextTick(() => {
          clearTimeout(this._drawTimer);
          this._drawTimer = setTimeout(() => this.draw(), 0);
        });
      },
      cancelTooltipHide() {
        if (this._hideTimer) {
          clearTimeout(this._hideTimer);
          this._hideTimer = null;
        }
      },
      hideTooltipNow() {
        this.cancelTooltipHide();
        this.tooltip = null;
      },
      scheduleTooltipHide() {
        this.cancelTooltipHide();
        this._hideTimer = setTimeout(() => { this.tooltip = null; }, 180);
      },
      positionTooltip(clientX, clientY) {
        if (!this.tooltip) return;
        const pad = 10;
        const tw = 300;
        const th = Math.min(300, 72 + (this.tooltip.samples.length * 34));
        let left = clientX + 14;
        let top = clientY + 14;
        if (typeof window !== 'undefined') {
          if (left + tw > window.innerWidth - pad) left = Math.max(pad, clientX - tw - 14);
          if (top + th > window.innerHeight - pad) top = Math.max(pad, clientY - th - 14);
        }
        this.tooltip.x = left;
        this.tooltip.y = top;
      },
      showTooltip(event, cluster) {
        if (!event || !cluster) return;
        this.cancelTooltipHide();
        this.tooltip = {
          x: 0,
          y: 0,
          lat: cluster.lat,
          lon: cluster.lon,
          samples: cluster.samples.slice(),
          coords: Number(cluster.lat).toFixed(2) + ', ' + Number(cluster.lon).toFixed(2)
        };
        this.positionTooltip(event.clientX, event.clientY);
      },
      moveTooltip(event) {
        if (!this.tooltip || !event) return;
        this.positionTooltip(event.clientX, event.clientY);
      },
      selectSampleFromTooltip(sampleId) {
        this.hideTooltipNow();
        if (sampleId) this.$emit('select-sample', sampleId);
      },
      zoomBy(factor) {
        if (!this._mapSvg || !this._zoomBehavior || typeof d3 === 'undefined') return;
        this._mapSvg.transition().duration(180).call(this._zoomBehavior.scaleBy, factor);
      },
      resetZoom() {
        if (!this._mapSvg || !this._zoomBehavior || typeof d3 === 'undefined') return;
        this._mapSvg.transition().duration(220).call(this._zoomBehavior.transform, d3.zoomIdentity);
      },
      roundHexAxial(q, r) {
        const x = q;
        const z = r;
        const y = -x - z;
        let rx = Math.round(x);
        let ry = Math.round(y);
        let rz = Math.round(z);
        const dx = Math.abs(rx - x);
        const dy = Math.abs(ry - y);
        const dz = Math.abs(rz - z);
        if (dx > dy && dx > dz) rx = -ry - rz;
        else if (dy > dz) ry = -rx - rz;
        else rz = -rx - ry;
        return { q: rx, r: rz };
      },
      draw() {
        const el = this.$refs.canvas;
        if (!el || typeof d3 === 'undefined') return;
        el.innerHTML = '';
        this._mapSvg = null;
        this._zoomBehavior = null;
        this._mapPointerDown = null;
        this.hideTooltipNow();
        if (!this.geo || !Array.isArray(this.geo.features) || !this.geo.features.length) return;

        const width = Math.max(220, Math.floor(el.clientWidth || 300));
        const height = Math.max(180, Math.min(330, Math.round(width * 0.58)));
        const features = this.geo.features;
        const points = this.validPoints.map((p) => ({ sample: p.sample, lat: p.lat, lon: p.lon }));
        const pointFeatures = points.map((p) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] }
        }));
        const fitObject = { type: 'FeatureCollection', features: features.concat(pointFeatures) };
        let projection;
        try {
          projection = d3.geoMercator().fitExtent([[12, 12], [width - 12, height - 12]], fitObject);
        } catch (e) {
          return;
        }
        const path = d3.geoPath(projection);
        const svg = d3.select(el).append('svg')
          .attr('viewBox', '0 0 ' + width + ' ' + height)
          .attr('width', width)
          .attr('height', height)
          .attr('role', 'img')
          .attr('aria-label', this.L('SMPid 地理分布地图', 'SMPid locality map'));

        const zoomLayer = svg.append('g').attr('class', 'taxon-map-zoom-layer');

        svg.on('mousedown.taxon-map-click', (event) => {
          this._mapPointerDown = { x: event.clientX, y: event.clientY };
        });

        const counts = this.provinceCounts;
        const countValues = Object.keys(counts).map((k) => counts[k]);
        const maxCount = countValues.length ? Math.max.apply(null, countValues) : 1;
        const fillScale = d3.interpolateRgbBasis(['#d9e4f3', '#9db2d2', '#4e699a']);
        const provinceFill = (name) => {
          const n = counts[name] || 0;
          if (!n) return '#eef3fa';
          const t = maxCount <= 1 ? 0.62 : 0.34 + 0.66 * ((n - 1) / (maxCount - 1));
          return fillScale(t);
        };

        zoomLayer.append('g')
          .attr('class', 'taxon-map-provinces')
          .selectAll('path')
          .data(features)
          .join('path')
          .attr('d', path)
          .attr('fill', (d) => provinceFill(d && d.properties ? d.properties.name : ''))
          .attr('stroke', '#a9b8cf')
          .attr('stroke-width', 0.65)
          .attr('vector-effect', 'non-scaling-stroke')
          .append('title')
          .text((d) => {
            const name = (d && d.properties && d.properties.name) || '';
            const n = counts[name] || 0;
            return n ? name + ' · SMPid × ' + n : name;
          });

        // Bin specimens into a regular hexagonal grid in projected map space.
        // Full-map hex side length is one third of the previous base size;
        // at each 2x zoom threshold the grid is re-binned finer (iNaturalist-style).
        const baseHexRadius = Math.max(9, Math.min(13, width / 68)) / 3;
        const sqrt3 = Math.sqrt(3);
        const hexAngles = d3.range(6).map((i) => Math.PI / 6 + i * Math.PI / 3);
        const hexColor = d3.interpolateRgb('#f3cdd0', '#861520');
        let hexLevel = -1;
        const hexZoomLevel = (scale) => {
          const s = Math.max(1, Number(scale) || 1);
          return Math.max(0, Math.floor(Math.log2(s) + 1e-6));
        };

        const renderHexBins = (level, scale) => {
          if (level === hexLevel) return;
          hexLevel = level;
          const oldGroup = zoomLayer.select('g.taxon-map-hexbins');
          if (!oldGroup.empty()) oldGroup.remove();
          const hexRadius = baseHexRadius / Math.pow(2, level);
          const hexBins = [];
          const hexSeen = {};
          points.forEach((p) => {
            const xy = projection([p.lon, p.lat]);
            if (!xy || !isFinite(xy[0]) || !isFinite(xy[1])) return;
            const qf = (sqrt3 / 3 * xy[0] - xy[1] / 3) / hexRadius;
            const rf = (2 / 3 * xy[1]) / hexRadius;
            const cell = this.roundHexAxial(qf, rf);
            const key = cell.q + ',' + cell.r;
            let bin = hexSeen[key];
            if (!bin) {
              bin = { key: key, q: cell.q, r: cell.r, latSum: 0, lonSum: 0, samples: [] };
              hexSeen[key] = bin;
              hexBins.push(bin);
            }
            bin.samples.push(p.sample);
            bin.latSum += p.lat;
            bin.lonSum += p.lon;
          });
          const maxBin = hexBins.reduce((m, b) => Math.max(m, b.samples.length), 1);
          const hexShade = (n) => {
            if (maxBin <= 1) return 0.35;
            return 0.18 + 0.82 * ((Math.max(1, n) - 1) / (maxBin - 1));
          };
          hexBins.forEach((bin) => {
            bin.cx = hexRadius * sqrt3 * (bin.q + bin.r / 2);
            bin.cy = hexRadius * 1.5 * bin.r;
            const n = bin.samples.length || 1;
            bin.lat = bin.latSum / n;
            bin.lon = bin.lonSum / n;
          });
          hexBins.sort((a, b) => a.samples.length - b.samples.length);
          if (!hexBins.length) return;

          const hexPathD = 'M' + hexAngles.map((a) => (Math.cos(a) * hexRadius).toFixed(3) + ',' + (Math.sin(a) * hexRadius).toFixed(3)).join('L') + 'Z';
          const zoomScale = Math.max(1, Number(scale) || 1);
          const nominalScale = Math.pow(2, level);
          const visualRadius = baseHexRadius * (zoomScale / nominalScale);
          const targetFont = Math.max(5, Math.min(9, visualRadius * 0.95));
          const fontSize = targetFont / zoomScale;
          const hexGroups = zoomLayer.append('g')
            .attr('class', 'taxon-map-hexbins')
            .selectAll('g.taxon-map-hexbin')
            .data(hexBins, (d) => d.key)
            .join('g')
            .attr('class', 'taxon-map-hexbin')
            .attr('transform', (d) => 'translate(' + d.cx.toFixed(3) + ',' + d.cy.toFixed(3) + ')')
            .style('cursor', 'pointer')
            .on('mouseenter', (event, d) => this.showTooltip(event, d))
            .on('mousemove', (event) => this.moveTooltip(event))
            .on('mouseleave', () => this.scheduleTooltipHide())
            .on('click', (event, d) => {
              const down = this._mapPointerDown;
              if (down && (Math.abs(event.clientX - down.x) > 5 || Math.abs(event.clientY - down.y) > 5)) return;
              if (d && d.samples && d.samples.length === 1 && d.samples[0] && d.samples[0].id) {
                this.hideTooltipNow();
                this.$emit('select-sample', d.samples[0].id);
              } else if (d) {
                this.showTooltip(event, d);
              }
            });

          hexGroups.append('path')
            .attr('class', 'taxon-map-hex')
            .attr('d', hexPathD)
            .attr('fill', (d) => hexColor(hexShade(d.samples.length)))
            .attr('fill-opacity', 0.5)
            .attr('stroke', '#ffffff')
            .attr('stroke-opacity', 0.8)
            .attr('stroke-width', 0.8)
            .attr('vector-effect', 'non-scaling-stroke')
            .attr('stroke-linejoin', 'round');

          hexGroups.filter((d) => d.samples.length > 1)
            .append('text')
            .attr('class', 'taxon-map-hex-count')
            .attr('text-anchor', 'middle')
            .attr('dy', '0.35em')
            .attr('fill', (d) => hexShade(d.samples.length) > 0.58 ? '#ffffff' : '#5d1118')
            .attr('font-size', fontSize)
            .attr('font-weight', 700)
            .attr('pointer-events', 'none')
            .text((d) => String(d.samples.length));
        };

        renderHexBins(0, 1);

        const zoomBehavior = d3.zoom()
          .scaleExtent([1, 12])
          .extent([[0, 0], [width, height]])
          .translateExtent([[0, 0], [width, height]])
          .on('zoom', (event) => {
            zoomLayer.attr('transform', event.transform);
            const scale = event.transform && event.transform.k ? event.transform.k : 1;
            const level = hexZoomLevel(scale);
            if (level !== hexLevel) renderHexBins(level, scale);
            if (event.sourceEvent) this.hideTooltipNow();
          });
        svg.call(zoomBehavior);
        this._mapSvg = svg;
        this._zoomBehavior = zoomBehavior;
      }
    },
    template: `
      <div class="taxon-sample-map">
        <div v-if="!hasAnyGeo" class="state-line">{{ L('暂无可可视化的 SMPid 坐标或省级地理信息', 'No SMPid coordinates or province-level geography to map yet') }}</div>
        <div v-else-if="!hasMapBase" class="state-line">{{ L('地图边界数据未加载', 'Map boundary data not loaded') }}</div>
        <template v-else>
          <div class="taxon-map-stage">
            <div ref="canvas" class="taxon-map-canvas"></div>
            <div class="taxon-map-zoom-controls" role="group" :aria-label="L('地图缩放控制', 'Map zoom controls')">
              <button type="button" class="taxon-map-zoom-btn" :title="L('放大', 'Zoom in')" :aria-label="L('放大', 'Zoom in')" @click="zoomBy(1.5)">+</button>
              <button type="button" class="taxon-map-zoom-btn" :title="L('缩小', 'Zoom out')" :aria-label="L('缩小', 'Zoom out')" @click="zoomBy(1 / 1.5)">−</button>
              <button type="button" class="taxon-map-zoom-btn" :title="L('重置缩放', 'Reset zoom')" :aria-label="L('重置缩放', 'Reset zoom')" @click="resetZoom">⟲</button>
            </div>
          </div>
          <div class="taxon-map-legend">
            <span><i class="taxon-map-swatch province"></i>{{ L('省份：按 SMPid 数量着色', 'Provinces: shaded by SMPid count') }}</span>
            <span v-if="pointCount"><i class="taxon-map-swatch hex"></i>{{ L('六边形：SMPid 坐标格（50% 透明；颜色越深数量越多；放大后自动重新分割）', 'Hexagons: SMPid coordinate bins (50% opacity; darker = more specimens; re-binned as you zoom in)') }}</span>
            <span v-else>{{ L('仅展示省级分布（暂无可用坐标）', 'Province-level distribution only (no valid coordinates yet)') }}</span>
            <span class="taxon-map-zoom-hint">{{ L('滚轮缩放 · 拖拽平移', 'Scroll to zoom · drag to pan') }}</span>
          </div>
        </template>
        <teleport to="body">
          <div v-if="tooltip"
               class="taxon-map-tooltip"
               :style="{ left: tooltip.x + 'px', top: tooltip.y + 'px' }"
               @mouseenter="cancelTooltipHide"
               @mouseleave="scheduleTooltipHide">
            <div class="taxon-map-tooltip-head">
              <strong>{{ L('SMPid ×', 'SMPid ×') }} {{ tooltip.samples.length }}</strong>
              <span>{{ tooltip.coords }}</span>
            </div>
            <div class="taxon-map-tooltip-list">
              <button v-for="s in tooltip.samples"
                      :key="s.id"
                      type="button"
                      class="taxon-map-tooltip-item"
                      :title="s.id"
                      @click="selectSampleFromTooltip(s.id)">
                <span class="taxon-map-tooltip-id">{{ s.id }}</span>
                <span v-if="s.collector || s.province" class="taxon-map-tooltip-meta">{{ [s.collector, s.province].filter(Boolean).join(' · ') }}</span>
              </button>
            </div>
            <div class="taxon-map-tooltip-hint">{{ L('点击 SMPid 打开样本预览', 'Click an SMPid to open specimen preview') }}</div>
          </div>
        </teleport>
      </div>
    `
  };

  window.TaxonMedia = {
    normalizeImageUrls: normalizeImageUrls,
    normalizeImageEntries: normalizeImageEntries,
    SampleGallery: SampleGallery,
    TaxonSampleMap: TaxonSampleMap
  };
})();

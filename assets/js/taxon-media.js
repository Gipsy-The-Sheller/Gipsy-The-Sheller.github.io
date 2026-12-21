/* Shared specimen media components for DCTM.
 * - SampleGallery: lazy-loaded external image URLs (loading="lazy" + decoding="async").
 * - TaxonSampleMap: local China GeoJSON + D3 map of SMPid coordinates/provinces,
 *   with nearby points merged into clusters and a custom hover tooltip listing SMPids.
 */
(function () {
  'use strict';

  function normalizeImageUrls(value) {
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
          out.push(u.href);
        }
      } catch (e) {
        /* ignore non-URL values */
      }
    }
    return out;
  }

  const SampleGallery = {
    name: 'SampleGallery',
    props: {
      items: { type: Array, default: function () { return []; } },
      compact: { type: Boolean, default: false },
      showSampleId: { type: Boolean, default: false },
      lang: { type: String, default: 'zh' }
    },
    emits: ['open-sample'],
    computed: {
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
      onImageError(event) {
        const img = event && event.target;
        const fig = img && img.closest ? img.closest('.sample-image-item') : null;
        if (fig) fig.classList.add('is-broken');
      }
    },
    template: `
      <div v-if="items && items.length" class="sample-gallery" :class="{ 'is-compact': compact }" @click.stop>
        <figure v-for="(item, idx) in displayItems" :key="(item.key || item.url) + '-' + idx" class="sample-image-item">
          <a class="sample-image-link"
             :href="item.url"
             target="_blank"
             rel="noopener noreferrer"
             :title="item.url"
             :data-fallback="L('图片加载失败', 'Image failed to load') + ' · ' + host(item.url)">
            <img :src="item.url"
                 :alt="altText(item, idx)"
                 loading="lazy"
                 decoding="async"
                 referrerpolicy="no-referrer"
                 @error="onImageError">
          </a>
          <figcaption v-if="!compact" class="sample-image-caption">
            <button v-if="showSampleId && item.sampleId" type="button" class="sample-image-sample-link" :title="item.sampleId" @click.stop="$emit('open-sample', item.sampleId)">{{ item.sampleLabel || L('样本', 'Specimen') }}</button>
            <span v-if="item.meta" class="sample-image-meta">{{ item.meta }}</span>
            <a class="sample-image-source" :href="item.url" target="_blank" rel="noopener noreferrer">{{ host(item.url) }}</a>
          </figcaption>
        </figure>
        <span v-if="compact && extraCount" class="sample-gallery-more">+{{ extraCount }}</span>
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
      draw() {
        const el = this.$refs.canvas;
        if (!el || typeof d3 === 'undefined') return;
        el.innerHTML = '';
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

        svg.append('g')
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

        // Merge nearby specimens into a 0.1° geographic grid cell; average cell coordinates.
        const grid = {};
        points.forEach((p) => {
          const latCell = Math.floor((p.lat + 90) * 10);
          const lonCell = Math.floor((p.lon + 180) * 10);
          const key = lonCell + ',' + latCell;
          if (!grid[key]) grid[key] = { key: key, lat: 0, lon: 0, samples: [] };
          grid[key].samples.push(p.sample);
          grid[key].lat += p.lat;
          grid[key].lon += p.lon;
        });
        const clusters = Object.keys(grid).map((key) => {
          const c = grid[key];
          const n = c.samples.length || 1;
          return { key: c.key, lat: c.lat / n, lon: c.lon / n, samples: c.samples };
        });

        if (clusters.length) {
          const groups = svg.append('g')
            .attr('class', 'taxon-map-points')
            .selectAll('g.taxon-map-cluster')
            .data(clusters)
            .join('g')
            .attr('class', 'taxon-map-cluster')
            .attr('transform', (d) => {
              const xy = projection([d.lon, d.lat]);
              return xy ? 'translate(' + xy[0] + ',' + xy[1] + ')' : 'translate(-999,-999)';
            })
            .style('cursor', 'pointer')
            .on('mouseenter', (event, d) => this.showTooltip(event, d))
            .on('mousemove', (event) => this.moveTooltip(event))
            .on('mouseleave', () => this.scheduleTooltipHide())
            .on('click', (event, d) => {
              if (d && d.samples && d.samples.length === 1 && d.samples[0] && d.samples[0].id) {
                this.hideTooltipNow();
                this.$emit('select-sample', d.samples[0].id);
              } else if (d) {
                this.showTooltip(event, d);
              }
            });

          groups.append('circle')
            .attr('r', (d) => 4.2 + Math.min(4.6, Math.log2(Math.max(1, d.samples.length)) * 1.7))
            .attr('fill', '#ba3e45')
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 1.4);

          groups.filter((d) => d.samples.length > 1)
            .append('text')
            .attr('text-anchor', 'middle')
            .attr('dy', '0.35em')
            .attr('fill', '#ffffff')
            .attr('font-size', 8)
            .attr('font-weight', 700)
            .attr('pointer-events', 'none')
            .text((d) => String(d.samples.length));
        }
      }
    },
    template: `
      <div class="taxon-sample-map">
        <div v-if="!hasAnyGeo" class="state-line">{{ L('暂无可可视化的 SMPid 坐标或省级地理信息', 'No SMPid coordinates or province-level geography to map yet') }}</div>
        <div v-else-if="!hasMapBase" class="state-line">{{ L('地图边界数据未加载', 'Map boundary data not loaded') }}</div>
        <template v-else>
          <div ref="canvas" class="taxon-map-canvas"></div>
          <div class="taxon-map-legend">
            <span><i class="taxon-map-swatch province"></i>{{ L('省份：按 SMPid 数量着色', 'Provinces: shaded by SMPid count') }}</span>
            <span v-if="pointCount"><i class="taxon-map-swatch point"></i>{{ L('红点：SMPid 坐标（约 0.1° 网格合并，悬停查看 SMPid）', 'Red dots: SMPid coordinates (merged on a ~0.1° grid; hover for SMPids)') }}</span>
            <span v-else>{{ L('仅展示省级分布（暂无可用坐标）', 'Province-level distribution only (no valid coordinates yet)') }}</span>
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
    SampleGallery: SampleGallery,
    TaxonSampleMap: TaxonSampleMap
  };
})();

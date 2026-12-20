/* Shared specimen media components for DCTM.
 * - SampleGallery: lazy-loaded external image URLs (loading="lazy" + decoding="async").
 * - TaxonSampleMap: local China GeoJSON + D3 map of SMPid coordinates/provinces.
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
        const base = item && item.sampleId ? item.sampleId : this.L('样本图片', 'Specimen image');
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
            <button v-if="showSampleId && item.sampleId" type="button" class="sample-image-sample-link" @click.stop="$emit('open-sample', item.sampleId)">{{ item.sampleId }}</button>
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
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      scheduleDraw() {
        this.$nextTick(() => {
          clearTimeout(this._drawTimer);
          this._drawTimer = setTimeout(() => this.draw(), 0);
        });
      },
      draw() {
        const el = this.$refs.canvas;
        if (!el || typeof d3 === 'undefined') return;
        el.innerHTML = '';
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

        const projected = [];
        const jitterSeen = {};
        points.forEach((p) => {
          const xy = projection([p.lon, p.lat]);
          if (!xy) return;
          const key = p.lon.toFixed(4) + ',' + p.lat.toFixed(4);
          const idx = jitterSeen[key] || 0;
          jitterSeen[key] = idx + 1;
          let x = xy[0];
          let y = xy[1];
          if (idx > 0) {
            const angle = idx * 2.399963229728653;
            const radius = 3.4 * Math.sqrt(idx);
            x += Math.cos(angle) * radius;
            y += Math.sin(angle) * radius;
          }
          projected.push({ sample: p.sample, lat: p.lat, lon: p.lon, x: x, y: y });
        });

        if (projected.length) {
          svg.append('g')
            .attr('class', 'taxon-map-points')
            .selectAll('circle')
            .data(projected)
            .join('circle')
            .attr('cx', (d) => d.x)
            .attr('cy', (d) => d.y)
            .attr('r', 4.2)
            .attr('fill', '#ba3e45')
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 1.4)
            .style('cursor', 'pointer')
            .on('click', (event, d) => {
              if (d && d.sample && d.sample.id) this.$emit('select-sample', d.sample.id);
            })
            .append('title')
            .text((d) => {
              const s = d.sample || {};
              const parts = [s.id, s.collector, s.province, s.verbatim_locality].filter(Boolean);
              const coords = Number(d.lat).toFixed(4) + ', ' + Number(d.lon).toFixed(4);
              return parts.join(' · ') + '\n' + coords + '\n' + this.L('点击查看样本', 'Click to open specimen');
            });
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
            <span v-if="pointCount"><i class="taxon-map-swatch point"></i>{{ L('红点：SMPid 坐标（可点击）', 'Red dots: SMPid coordinates (clickable)') }}</span>
            <span v-else>{{ L('仅展示省级分布（暂无可用坐标）', 'Province-level distribution only (no valid coordinates yet)') }}</span>
          </div>
        </template>
      </div>
    `
  };

  window.TaxonMedia = {
    normalizeImageUrls: normalizeImageUrls,
    SampleGallery: SampleGallery,
    TaxonSampleMap: TaxonSampleMap
  };
})();

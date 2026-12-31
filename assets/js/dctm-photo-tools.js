/* Shared DCTM photo tools.
 *
 * Data format for `images` arrays:
 *   - plain URL string for an uncropped image
 *   - { url, crop: { x, y, w, h } } for a cropped image; crop values are
 *     normalized fractions (0..1) of the natural image width / height.
 * Existing string-only arrays remain fully supported.
 *
 * Components:
 *   - CroppedPhoto: display a URL (with optional crop) using SVG viewBox cropping.
 *   - PhotoGallery: accepted TAXid gallery (loads first photo only, "Load all"
 *     button, < > arrows, thumbnails after loading all, swipe on touch devices).
 *   - PhotoCropEditor: manual crop dialog with drag / resize selection.
 *   - PhotoField: general purpose photo URL editor (load preview -> crop -> save),
 *     shared by main curation panel, create modal and immersive maintenance.
 */
(function () {
  'use strict';
  if (window.DctmPhotoTools && window.DctmPhotoTools.__ready) return;

  const CROP_CACHE_KEY = 'dctm-photo-crops-v1';
  const MIN_CROP = 0.02;
  let photoClipSeq = 0;

  function clamp(value, min, max) {
    const n = Number(value);
    if (!isFinite(n)) return min;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function round4(value) {
    return Math.round(Number(value || 0) * 10000) / 10000;
  }

  function normalizeCrop(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const xRaw = raw.x !== undefined ? raw.x : raw.left;
    const yRaw = raw.y !== undefined ? raw.y : raw.top;
    const wRaw = raw.w !== undefined ? raw.w : (raw.width !== undefined ? raw.width : raw.cw);
    const hRaw = raw.h !== undefined ? raw.h : (raw.height !== undefined ? raw.height : raw.ch);
    let x = Number(xRaw);
    let y = Number(yRaw);
    let w = Number(wRaw);
    let h = Number(hRaw);
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return null;
    x = clamp(x, 0, 1);
    y = clamp(y, 0, 1);
    w = clamp(w, 0, 1);
    h = clamp(h, 0, 1);
    if (w <= 0 || h <= 0) return null;
    if (x + w > 1) w = Math.max(0, 1 - x);
    if (y + h > 1) h = Math.max(0, 1 - y);
    if (w < 0.001 || h < 0.001) return null;
    x = round4(x);
    y = round4(y);
    w = round4(w);
    h = round4(h);
    if (x + w > 1) w = round4(Math.max(0, 1 - x));
    if (y + h > 1) h = round4(Math.max(0, 1 - y));
    if (w <= 0 || h <= 0) return null;
    if (x <= 0.0001 && y <= 0.0001 && w >= 0.9998 && h >= 0.9998) return null;
    return { x: x, y: y, w: w, h: h };
  }

  function parseRawList(value) {
    if (Array.isArray(value)) return value.slice();
    if (typeof value !== 'string') return [];
    const text = value.trim();
    if (!text) return [];
    if (text.charAt(0) === '[') {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) { /* fall through to line splitting */ }
    }
    return text.split(/[\r\n,;，；\s]+/);
  }

  function normalizeUrlText(raw) {
    let text = String(raw === null || raw === undefined ? '' : raw).trim();
    if (!text) return '';
    if (text.indexOf('//') === 0) {
      const proto = (typeof location !== 'undefined' && location.protocol) ? location.protocol : 'https:';
      text = proto + text;
    }
    try {
      const u = new URL(text);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.href;
    } catch (e) {
      return '';
    }
  }

  function sourcePageUrl(rawUrl) {
    const url = normalizeUrlText(rawUrl);
    if (!url) return '';
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      if (/(^|\.)gbif\.org$/.test(host)) {
        const m = u.pathname.match(/\/occurrence\/(\d+)(?:\/|$)/);
        if (m) return 'https://www.gbif.org/occurrence/' + m[1];
      }
      if (/(^|\.)researchgate\.net$/.test(host)) {
        const m = u.pathname.match(/\/publication\/(\d+)(?:\/|$)/);
        if (m) return 'https://www.researchgate.net/publication/' + m[1];
      }
      return url;
    } catch (e) {
      return url;
    }
  }

  function cropSignature(crop) {
    return crop ? [crop.x, crop.y, crop.w, crop.h].join(',') : '';
  }

  function normalizeEntries(value) {
    const list = parseRawList(value);
    const out = [];
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const raw = list[i];
      let urlRaw = raw;
      let crop = null;
      if (raw && typeof raw === 'object') {
        urlRaw = raw.url || raw.src || raw.href || '';
        const cropRaw = raw.crop ? raw.crop : ((raw.w !== undefined || raw.width !== undefined) && (raw.h !== undefined || raw.height !== undefined) ? raw : null);
        crop = normalizeCrop(cropRaw);
      }
      const url = normalizeUrlText(urlRaw);
      if (!url) continue;
      const key = url + '|' + cropSignature(crop);
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ url: url, crop: crop });
    }
    return out;
  }

  function entriesToValue(entries) {
    return normalizeEntries(entries).map(function (entry) {
      if (!entry.crop) return entry.url;
      return {
        url: entry.url,
        crop: { x: entry.crop.x, y: entry.crop.y, w: entry.crop.w, h: entry.crop.h }
      };
    });
  }

  function normalizeImageUrls(value) {
    const out = [];
    const seen = {};
    normalizeEntries(value).forEach(function (entry) {
      if (!seen[entry.url]) {
        seen[entry.url] = true;
        out.push(entry.url);
      }
    });
    return out;
  }

  function loadCropCache() {
    try {
      const raw = window.localStorage ? window.localStorage.getItem(CROP_CACHE_KEY) : '';
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveCropCache(cache) {
    try {
      if (window.localStorage) window.localStorage.setItem(CROP_CACHE_KEY, JSON.stringify(cache || {}));
    } catch (e) { /* ignore quota / privacy errors */ }
  }

  function getCachedCrop(url) {
    const key = normalizeUrlText(url) || String(url || '');
    if (!key) return null;
    const cache = loadCropCache();
    return normalizeCrop(cache[key]);
  }

  function setCachedCrop(url, crop) {
    const key = normalizeUrlText(url) || String(url || '');
    if (!key) return;
    const cache = loadCropCache();
    const norm = normalizeCrop(crop);
    if (norm) cache[key] = norm;
    else delete cache[key];
    saveCropCache(cache);
  }

  function clearCachedCrop(url) {
    setCachedCrop(url, null);
  }

  /* ---------- display a photo (optionally cropped) ---------- */

  const CroppedPhoto = {
    name: 'CroppedPhoto',
    props: {
      photo: { type: [Object, String], required: true },
      alt: { type: String, default: '' },
      lang: { type: String, default: 'zh' },
      fit: { type: String, default: 'meet' },
      eager: { type: Boolean, default: false }
    },
    data() {
      photoClipSeq += 1;
      return { natW: 0, natH: 0, failed: false, imgLoaded: false, clipId: 'cropped-photo-clip-' + photoClipSeq };
    },
    computed: {
      normalized() {
        const list = normalizeEntries([this.photo]);
        return list[0] || { url: '', crop: null };
      },
      url() { return this.normalized.url; },
      crop() { return this.normalized.crop; },
      hasCrop() { return !!this.crop; },
      photoKey() { return this.url + '|' + cropSignature(this.crop); },
      cropBox() {
        if (!this.crop || !this.natW || !this.natH) return null;
        return {
          x: round4(this.crop.x * this.natW),
          y: round4(this.crop.y * this.natH),
          w: round4(this.crop.w * this.natW),
          h: round4(this.crop.h * this.natH)
        };
      },
      viewBox() {
        const box = this.cropBox;
        if (!box) return '';
        return [box.x, box.y, box.w, box.h].map(function (v) { return String(v); }).join(' ');
      },
      clipUrl() { return 'url(#' + this.clipId + ')'; },
      preserve() {
        return this.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
      }
    },
    watch: {
      photoKey() { this.refresh(); }
    },
    mounted() {
      this._destroyed = false;
      this.refresh();
    },
    beforeUnmount() {
      this._destroyed = true;
      if (this._measure) {
        this._measure.onload = null;
        this._measure.onerror = null;
        this._measure = null;
      }
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      refresh() {
        this.failed = false;
        this.imgLoaded = false;
        this.natW = 0;
        this.natH = 0;
        if (this.hasCrop) this.measure();
      },
      measure() {
        const url = this.url;
        if (!url) {
          this.failed = true;
          return;
        }
        if (this._measure) {
          this._measure.onload = null;
          this._measure.onerror = null;
        }
        const img = new Image();
        this._measure = img;
        img.referrerPolicy = 'no-referrer';
        img.onload = () => {
          if (this._destroyed || this.url !== url) return;
          this.natW = img.naturalWidth || 1;
          this.natH = img.naturalHeight || 1;
        };
        img.onerror = () => {
          if (this._destroyed || this.url !== url) return;
          this.failed = true;
        };
        img.src = url;
      },
      onImgLoad() {
        this.imgLoaded = true;
        this.failed = false;
      },
      onImgError() {
        this.failed = true;
      }
    },
    template: `
      <div class="cropped-photo" :class="{ 'is-cropped': hasCrop, 'is-loaded': imgLoaded || (hasCrop && natW > 0), 'is-failed': failed }">
        <svg v-if="hasCrop && natW && natH"
             class="cropped-photo-svg"
             :viewBox="viewBox"
             :preserveAspectRatio="preserve"
             role="img"
             :aria-label="alt || L('照片', 'Photo')">
          <defs v-if="cropBox">
            <clipPath :id="clipId">
              <rect :x="cropBox.x" :y="cropBox.y" :width="cropBox.w" :height="cropBox.h"></rect>
            </clipPath>
          </defs>
          <image :href="url" x="0" y="0" :width="natW" :height="natH" preserveAspectRatio="none" :clip-path="clipUrl"></image>
        </svg>
        <img v-else-if="!hasCrop"
             :src="url"
             :alt="alt || L('照片', 'Photo')"
             :loading="eager ? 'eager' : 'lazy'"
             decoding="async"
             referrerpolicy="no-referrer"
             draggable="false"
             @load="onImgLoad"
             @error="onImgError">
        <div v-else-if="!failed" class="cropped-photo-loading">{{ L('加载裁剪预览…', 'Loading cropped preview…') }}</div>
        <div v-if="failed" class="cropped-photo-fallback">{{ L('图片加载失败', 'Image failed to load') }}</div>
      </div>
    `
  };

  /* ---------- photo lightbox (large preview + info + source link) ---------- */

  const PhotoLightbox = {
    name: 'PhotoLightbox',
    components: { 'cropped-photo': CroppedPhoto },
    props: {
      photos: { type: [Array, String], default: function () { return []; } },
      index: { type: Number, default: 0 },
      info: { type: Object, default: function () { return {}; } },
      lang: { type: String, default: 'zh' }
    },
    emits: ['close', 'update:index'],
    data() {
      return { _touchStartX: 0, _touchStartY: 0 };
    },
    computed: {
      entries() { return normalizeEntries(this.photos); },
      safeIndex() {
        if (!this.entries.length) return 0;
        const n = Number(this.index);
        if (!isFinite(n) || n < 0) return 0;
        return Math.min(Math.floor(n), this.entries.length - 1);
      },
      current() { return this.entries[this.safeIndex] || null; },
      subtitleText() {
        const info = this.info || {};
        return String(info.subtitle || info.caption || '').trim();
      },
      infoLines() {
        const info = this.info || {};
        const lines = Array.isArray(info.lines) ? info.lines.slice() : [];
        lines.push({ label: this.L('图片', 'Image'), value: (this.safeIndex + 1) + ' / ' + (this.entries.length || 1) });
        return lines.filter((line) => line && String(line.value === undefined || line.value === null ? '' : line.value).trim() !== '');
      },
      sourceUrl() {
        const info = this.info || {};
        if (info.pageUrl) return normalizeUrlText(info.pageUrl) || String(info.pageUrl);
        return this.current ? sourcePageUrl(this.current.url) : '';
      },
      sourceLabel() {
        const url = this.sourceUrl;
        if (!url) return '';
        try {
          const u = new URL(url);
          const path = u.pathname && u.pathname !== '/' ? u.pathname : '';
          return u.hostname.replace(/^www\./, '') + (path.length > 72 ? path.slice(0, 69) + '…' : path);
        } catch (e) {
          return url;
        }
      }
    },
    mounted() {
      this._onKeyDown = (ev) => this.onKeyDown(ev);
      window.addEventListener('keydown', this._onKeyDown, true);
    },
    beforeUnmount() {
      window.removeEventListener('keydown', this._onKeyDown, true);
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      altText() {
        const info = this.info || {};
        return info.title || this.L('图片预览', 'Image preview');
      },
      close() {
        this.$emit('close');
      },
      prev() {
        if (this.entries.length <= 1) return;
        this.$emit('update:index', (this.safeIndex - 1 + this.entries.length) % this.entries.length);
      },
      next() {
        if (this.entries.length <= 1) return;
        this.$emit('update:index', (this.safeIndex + 1) % this.entries.length);
      },
      onKeyDown(ev) {
        if (!ev) return;
        const target = ev.target;
        const tag = target && target.tagName ? String(target.tagName).toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable)) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          this.close();
        } else if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          this.prev();
        } else if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          this.next();
        }
      },
      onTouchStart(ev) {
        const t = ev && ev.touches && ev.touches[0];
        if (!t) return;
        this._touchStartX = t.clientX;
        this._touchStartY = t.clientY;
      },
      onTouchEnd(ev) {
        const t = ev && ev.changedTouches && ev.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - this._touchStartX;
        const dy = t.clientY - this._touchStartY;
        if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        if (dx > 0) this.prev();
        else this.next();
      }
    },
    template: `
      <teleport to="body">
        <div v-if="current" class="photo-lightbox-backdrop" @click.self="close">
          <div class="photo-lightbox-panel" role="dialog" aria-modal="true" :aria-label="L('图片预览', 'Image preview')">
            <div class="photo-lightbox-head">
              <button type="button" class="photo-lightbox-back" @click="close">{{ L('← 返回主条目', '← Back to entry') }}</button>
              <div class="photo-lightbox-head-title">{{ L('图片预览', 'Image preview') }}</div>
              <button type="button" class="photo-lightbox-close" :aria-label="L('关闭', 'Close')" :title="L('关闭', 'Close')" @click="close">×</button>
            </div>
            <div class="photo-lightbox-stage"
                 @touchstart.passive="onTouchStart"
                 @touchend.passive="onTouchEnd">
              <div class="photo-lightbox-media">
                <cropped-photo :photo="current" :lang="lang" :alt="altText()" fit="meet" :eager="true"></cropped-photo>
              </div>
              <template v-if="entries.length > 1">
                <button type="button" class="photo-lightbox-nav is-prev" :aria-label="L('上一张', 'Previous photo')" :title="L('上一张', 'Previous photo')" @click.stop="prev">‹</button>
                <button type="button" class="photo-lightbox-nav is-next" :aria-label="L('下一张', 'Next photo')" :title="L('下一张', 'Next photo')" @click.stop="next">›</button>
                <span class="photo-lightbox-counter">{{ safeIndex + 1 }} / {{ entries.length }}</span>
              </template>
            </div>
            <div class="photo-lightbox-info">
              <div v-if="(info && info.title) || subtitleText" class="photo-lightbox-summary">
                <div v-if="info && info.title" class="photo-lightbox-title">{{ info.title }}</div>
                <div v-if="subtitleText" class="photo-lightbox-subtitle">{{ subtitleText }}</div>
              </div>
              <dl v-if="infoLines.length" class="photo-lightbox-lines">
                <div class="photo-lightbox-line" v-for="(line, li) in infoLines" :key="'photo-info-' + li">
                  <dt>{{ line.label }}</dt>
                  <dd>{{ line.value }}</dd>
                </div>
              </dl>
              <div v-if="sourceUrl" class="photo-lightbox-source">
                <span class="photo-lightbox-source-label">{{ L('原始发布页', 'Original source page') }}</span>
                <a :href="sourceUrl" target="_blank" rel="noopener noreferrer">{{ sourceLabel }}</a>
                <a v-if="current && sourceUrl !== current.url" :href="current.url" target="_blank" rel="noopener noreferrer" class="photo-lightbox-raw-link">{{ L('原始图片链接', 'Original image URL') }}</a>
              </div>
            </div>
          </div>
        </div>
      </teleport>
    `
  };

  /* ---------- accepted TAXid gallery ---------- */

  const PhotoGallery = {
    name: 'PhotoGallery',
    components: { 'cropped-photo': CroppedPhoto, 'photo-lightbox': PhotoLightbox },
    props: {
      photos: { type: [Array, String], default: function () { return []; } },
      lang: { type: String, default: 'zh' },
      infoTitle: { type: String, default: '' },
      infoId: { type: String, default: '' },
      infoIdLabel: { type: String, default: 'TAXid' }
    },
    data() {
      return { activeIndex: 0, allLoaded: false, lightboxOpen: false, lightboxIndex: 0, _touchStartX: 0, _touchStartY: 0, _swiped: false };
    },
    computed: {
      entries() { return normalizeEntries(this.photos); },
      signature() {
        return this.entries.map(function (e) { return e.url + '|' + cropSignature(e.crop); }).join('\n');
      },
      loadedCount() {
        if (!this.entries.length) return 0;
        return this.allLoaded ? this.entries.length : 1;
      },
      current() {
        if (!this.entries.length) return null;
        const idx = this.activeIndex < this.loadedCount ? this.activeIndex : 0;
        return this.entries[idx] || this.entries[0];
      },
      hasMore() { return !this.allLoaded && this.entries.length > 1; },
      lightboxInfo() {
        const lines = [];
        if (this.infoId) lines.push({ label: this.infoIdLabel || 'TAXid', value: this.infoId });
        return {
          title: this.infoTitle || this.L('照片', 'Photo'),
          lines: lines
        };
      }
    },
    watch: {
      signature() {
        this.activeIndex = 0;
        this.allLoaded = false;
      }
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      host(url) {
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
      },
      altText(entry, idx) {
        const base = this.L('照片', 'Photo');
        return base + ' #' + ((idx === undefined ? this.activeIndex : idx) + 1);
      },
      loadAll() {
        this.allLoaded = true;
      },
      pageUrl(url) {
        return sourcePageUrl(url);
      },
      openLightbox(index) {
        this.lightboxIndex = index === undefined ? this.activeIndex : index;
        this.lightboxOpen = true;
      },
      closeLightbox() {
        this.lightboxOpen = false;
      },
      onStageClick() {
        if (this._swiped) {
          this._swiped = false;
          return;
        }
        this.openLightbox(this.activeIndex);
      },
      prev() {
        if (this.loadedCount <= 1) return;
        this.activeIndex = (this.activeIndex - 1 + this.loadedCount) % this.loadedCount;
      },
      next() {
        if (this.loadedCount <= 1) return;
        this.activeIndex = (this.activeIndex + 1) % this.loadedCount;
      },
      onTouchStart(ev) {
        const t = ev && ev.touches && ev.touches[0];
        if (!t) return;
        this._swiped = false;
        this._touchStartX = t.clientX;
        this._touchStartY = t.clientY;
      },
      onTouchEnd(ev) {
        const t = ev && ev.changedTouches && ev.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - this._touchStartX;
        const dy = t.clientY - this._touchStartY;
        if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        this._swiped = true;
        if (dx > 0) this.prev();
        else this.next();
      }
    },
    template: `
      <div v-if="entries.length" class="photo-gallery" @click.stop>
        <div class="photo-gallery-stage"
             @touchstart.passive="onTouchStart"
             @touchend.passive="onTouchEnd">
          <button v-if="current"
                  type="button"
                  class="photo-gallery-open"
                  :title="L('点击查看大图', 'Click to enlarge')"
                  :aria-label="L('查看大图', 'View larger image')"
                  @click.stop="onStageClick">
            <cropped-photo :photo="current"
                           :lang="lang"
                           :alt="altText(current)"
                           :eager="true"></cropped-photo>
          </button>
          <template v-if="loadedCount > 1">
            <button type="button" class="photo-gallery-nav is-prev" :aria-label="L('上一张', 'Previous photo')" :title="L('上一张', 'Previous photo')" @click.stop="prev">‹</button>
            <button type="button" class="photo-gallery-nav is-next" :aria-label="L('下一张', 'Next photo')" :title="L('下一张', 'Next photo')" @click.stop="next">›</button>
            <span class="photo-gallery-counter">{{ activeIndex + 1 }} / {{ entries.length }}</span>
          </template>
          <button v-if="hasMore" type="button" class="photo-gallery-load-all" @click.stop="loadAll">
            {{ L('全部加载', 'Load all') }} <span>({{ entries.length - 1 }})</span>
          </button>
        </div>
        <div v-if="entries.length > 1" class="photo-gallery-meta">
          <p v-if="hasMore" class="photo-gallery-hint">{{ L('当前仅显示第一张照片；点击“全部加载”查看其余 ' + (entries.length - 1) + ' 张，随后可用 ‹ › 或左右滑动切换。', 'Only the first photo is shown; click “Load all” for the remaining ' + (entries.length - 1) + ', then browse with ‹ › or swipe.') }}</p>
          <p v-else class="photo-gallery-hint">{{ L('使用 ‹ › 或左右滑动切换照片。', 'Use ‹ › or swipe to browse photos.') }}</p>
        </div>
        <div v-if="allLoaded && entries.length > 1" class="photo-gallery-thumbs">
          <button v-for="(p, i) in entries"
                  :key="'photo-thumb-' + i"
                  type="button"
                  class="photo-gallery-thumb"
                  :class="{ active: i === activeIndex }"
                  :aria-label="L('查看第', 'View photo') + ' ' + (i + 1)"
                  @click.stop="activeIndex = i">
            <cropped-photo :photo="p" :lang="lang" :alt="altText(p, i)" fit="cover" :eager="true"></cropped-photo>
          </button>
        </div>
        <div v-if="current" class="photo-gallery-source">
          <a :href="pageUrl(current.url)" target="_blank" rel="noopener noreferrer">{{ L('原始发布页', 'Original source page') }} · {{ host(pageUrl(current.url)) }}</a>
        </div>
        <photo-lightbox v-if="lightboxOpen"
                        :photos="entries"
                        :index="lightboxIndex"
                        :info="lightboxInfo"
                        :lang="lang"
                        @update:index="lightboxIndex = $event"
                        @close="closeLightbox"></photo-lightbox>
      </div>
    `
  };

  /* ---------- crop editor dialog ---------- */

  const PhotoCropEditor = {
    name: 'PhotoCropEditor',
    props: {
      src: { type: String, required: true },
      initialCrop: { type: Object, default: null },
      lang: { type: String, default: 'zh' }
    },
    emits: ['save', 'cancel'],
    data() {
      const init = normalizeCrop(this.initialCrop);
      return {
        ready: false,
        failed: false,
        sel: init ? { x: init.x, y: init.y, w: init.w, h: init.h } : { x: 0, y: 0, w: 1, h: 1 }
      };
    },
    computed: {
      selStyle() {
        return {
          left: (this.sel.x * 100).toFixed(3) + '%',
          top: (this.sel.y * 100).toFixed(3) + '%',
          width: (this.sel.w * 100).toFixed(3) + '%',
          height: (this.sel.h * 100).toFixed(3) + '%'
        };
      }
    },
    mounted() {
      this._onKeyDown = (ev) => {
        if (ev && ev.key === 'Escape') {
          ev.preventDefault();
          this.cancel();
        }
      };
      window.addEventListener('keydown', this._onKeyDown);
    },
    beforeUnmount() {
      window.removeEventListener('keydown', this._onKeyDown);
      this.endWindowDrag();
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      pct(v) { return Math.round(Number(v || 0) * 100); },
      pointFromEvent(ev) {
        const img = this.$refs.img;
        if (!img) return null;
        const rect = img.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        return {
          x: clamp((ev.clientX - rect.left) / rect.width, 0, 1),
          y: clamp((ev.clientY - rect.top) / rect.height, 0, 1)
        };
      },
      onImgLoad() {
        this.ready = true;
        this.failed = false;
      },
      onImgError() {
        this.failed = true;
      },
      startWindowDrag(mode, handle, pt, previousSel) {
        this.endWindowDrag();
        this._drag = {
          mode: mode,
          handle: handle || '',
          startPt: { x: pt.x, y: pt.y },
          startSel: Object.assign({}, this.sel),
          previousSel: previousSel ? Object.assign({}, previousSel) : null
        };
        this._moveHandler = (ev) => this.onDragMove(ev);
        this._upHandler = (ev) => this.onDragEnd(ev);
        window.addEventListener('pointermove', this._moveHandler, { passive: false });
        window.addEventListener('pointerup', this._upHandler);
        window.addEventListener('pointercancel', this._upHandler);
      },
      endWindowDrag() {
        if (this._moveHandler) window.removeEventListener('pointermove', this._moveHandler);
        if (this._upHandler) {
          window.removeEventListener('pointerup', this._upHandler);
          window.removeEventListener('pointercancel', this._upHandler);
        }
        this._moveHandler = null;
        this._upHandler = null;
      },
      onStageDown(ev) {
        if (!this.ready || this.failed) return;
        if (ev.button !== undefined && ev.button !== 0) return;
        const pt = this.pointFromEvent(ev);
        if (!pt) return;
        ev.preventDefault();
        const previous = Object.assign({}, this.sel);
        this.sel = { x: pt.x, y: pt.y, w: 0, h: 0 };
        this.startWindowDrag('draw', '', pt, previous);
      },
      onSelDown(ev) {
        if (!this.ready || this.failed) return;
        if (ev.button !== undefined && ev.button !== 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        const pt = this.pointFromEvent(ev);
        if (!pt) return;
        const cur = this.sel;
        // When the selection still covers the whole image, dragging on the
        // image should draw a fresh crop box rather than trying to move it.
        if (cur.w >= 0.995 && cur.h >= 0.995) {
          this.sel = { x: pt.x, y: pt.y, w: 0, h: 0 };
          this.startWindowDrag('draw', '', pt, { x: 0, y: 0, w: 1, h: 1 });
          return;
        }
        this.startWindowDrag('move', '', pt, null);
      },
      onHandleDown(ev, handle) {
        if (!this.ready || this.failed) return;
        if (ev.button !== undefined && ev.button !== 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        const pt = this.pointFromEvent(ev);
        if (!pt) return;
        this.startWindowDrag('resize', handle, pt, null);
      },
      onDragMove(ev) {
        const drag = this._drag;
        if (!drag) return;
        const pt = this.pointFromEvent(ev);
        if (!pt) return;
        ev.preventDefault();
        const dx = pt.x - drag.startPt.x;
        const dy = pt.y - drag.startPt.y;
        if (drag.mode === 'draw') {
          const x1 = Math.min(drag.startPt.x, pt.x);
          const x2 = Math.max(drag.startPt.x, pt.x);
          const y1 = Math.min(drag.startPt.y, pt.y);
          const y2 = Math.max(drag.startPt.y, pt.y);
          this.sel = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
        } else if (drag.mode === 'move') {
          const nx = clamp(drag.startSel.x + dx, 0, 1 - drag.startSel.w);
          const ny = clamp(drag.startSel.y + dy, 0, 1 - drag.startSel.h);
          this.sel = { x: nx, y: ny, w: drag.startSel.w, h: drag.startSel.h };
        } else if (drag.mode === 'resize') {
          let left = drag.startSel.x;
          let top = drag.startSel.y;
          let right = drag.startSel.x + drag.startSel.w;
          let bottom = drag.startSel.y + drag.startSel.h;
          const h = drag.handle;
          if (h.indexOf('w') !== -1) left = clamp(pt.x, 0, right - MIN_CROP);
          if (h.indexOf('e') !== -1) right = clamp(pt.x, left + MIN_CROP, 1);
          if (h.indexOf('n') !== -1) top = clamp(pt.y, 0, bottom - MIN_CROP);
          if (h.indexOf('s') !== -1) bottom = clamp(pt.y, top + MIN_CROP, 1);
          this.sel = { x: left, y: top, w: Math.max(MIN_CROP, right - left), h: Math.max(MIN_CROP, bottom - top) };
        }
      },
      onDragEnd() {
        const drag = this._drag;
        this.endWindowDrag();
        this._drag = null;
        if (!drag) return;
        if (drag.mode === 'draw' && (this.sel.w < MIN_CROP || this.sel.h < MIN_CROP)) {
          this.sel = drag.previousSel || { x: 0, y: 0, w: 1, h: 1 };
          return;
        }
        const norm = normalizeCrop(this.sel);
        this.sel = norm ? { x: norm.x, y: norm.y, w: norm.w, h: norm.h } : { x: 0, y: 0, w: 1, h: 1 };
      },
      resetFull() {
        this.sel = { x: 0, y: 0, w: 1, h: 1 };
      },
      cancel() {
        this.$emit('cancel');
      },
      save() {
        const norm = normalizeCrop(this.sel);
        this.$emit('save', norm);
      }
    },
    template: `
      <teleport to="body">
        <div class="photo-crop-backdrop" @click.self="cancel">
          <div class="photo-crop-modal" role="dialog" aria-modal="true" :aria-label="L('裁剪照片', 'Crop photo')">
            <div class="photo-crop-head">
              <h3>{{ L('裁剪照片', 'Crop photo') }}</h3>
              <button type="button" class="photo-crop-close" :aria-label="L('关闭', 'Close')" @click="cancel">×</button>
            </div>
            <div class="photo-crop-stage">
              <div class="photo-crop-canvas">
                <img ref="img"
                     :src="src"
                     :alt="L('待裁剪照片', 'Photo to crop')"
                     draggable="false"
                     referrerpolicy="no-referrer"
                     @load="onImgLoad"
                     @error="onImgError"
                     @dragstart.prevent
                     @pointerdown="onStageDown">
                <div v-if="ready && !failed" class="photo-crop-selection" :style="selStyle" @pointerdown="onSelDown">
                  <span class="photo-crop-handle nw" @pointerdown="onHandleDown($event, 'nw')"></span>
                  <span class="photo-crop-handle n" @pointerdown="onHandleDown($event, 'n')"></span>
                  <span class="photo-crop-handle ne" @pointerdown="onHandleDown($event, 'ne')"></span>
                  <span class="photo-crop-handle e" @pointerdown="onHandleDown($event, 'e')"></span>
                  <span class="photo-crop-handle se" @pointerdown="onHandleDown($event, 'se')"></span>
                  <span class="photo-crop-handle s" @pointerdown="onHandleDown($event, 's')"></span>
                  <span class="photo-crop-handle sw" @pointerdown="onHandleDown($event, 'sw')"></span>
                  <span class="photo-crop-handle w" @pointerdown="onHandleDown($event, 'w')"></span>
                </div>
                <div v-if="!ready && !failed" class="photo-crop-status">{{ L('正在抓取照片预览…', 'Loading photo preview…') }}</div>
                <div v-if="failed" class="photo-crop-status is-error">{{ L('无法加载图片预览，请检查链接是否可公开访问。', 'Could not load image preview; check that the URL is publicly accessible.') }}</div>
              </div>
            </div>
            <div class="photo-crop-foot">
              <p class="photo-crop-hint">{{ L('拖动或调整选框确定保留区域；多物种合一的图版可只保留单一物种。裁剪参数将随照片保存，下次展示自动裁剪。', 'Drag or resize the selection to choose the kept area; crop one species from a multi-species plate. Crop parameters are saved with the photo and applied automatically next time.') }}</p>
              <div v-if="ready" class="photo-crop-readout">
                {{ L('选区', 'Selection') }}: {{ pct(sel.w) }}% × {{ pct(sel.h) }}% · X {{ pct(sel.x) }}% · Y {{ pct(sel.y) }}%
              </div>
              <div class="photo-crop-actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="!ready || failed" @click="resetFull">{{ L('重置为整图', 'Reset to full') }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="cancel">{{ L('取消', 'Cancel') }}</button>
                <button type="button" class="btn btn-primary btn-sm" :disabled="!ready || failed" @click="save">{{ L('保存裁剪', 'Save crop') }}</button>
              </div>
            </div>
          </div>
        </div>
      </teleport>
    `
  };

  /* ---------- general photo URL field with preview + crop ---------- */

  const PhotoField = {
    name: 'PhotoField',
    components: { 'cropped-photo': CroppedPhoto, 'photo-crop-editor': PhotoCropEditor },
    props: {
      modelValue: { type: [Array, String], default: function () { return []; } },
      lang: { type: String, default: 'zh' },
      disabled: { type: Boolean, default: false }
    },
    emits: ['update:modelValue'],
    data() {
      return {
        urlInput: '',
        loadingPreview: false,
        error: '',
        editorOpen: false,
        editorSrc: '',
        editorIndex: -1,
        editorInitial: null
      };
    },
    computed: {
      entries() { return normalizeEntries(this.modelValue); }
    },
    beforeUnmount() {
      if (this._previewTimer) clearTimeout(this._previewTimer);
      if (this._previewImg) {
        this._previewImg.onload = null;
        this._previewImg.onerror = null;
        this._previewImg = null;
      }
    },
    methods: {
      L(zh, en) { return this.lang === 'en' ? en : zh; },
      host(url) {
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
      },
      cropMeta(crop) {
        if (!crop) return '';
        return Math.round(crop.w * 100) + '% × ' + Math.round(crop.h * 100) + '%';
      },
      normalizedInputUrl() {
        const text = String(this.urlInput || '').trim();
        if (!text) return '';
        return normalizeUrlText(text);
      },
      emitEntries(entries) {
        this.$emit('update:modelValue', entriesToValue(entries));
      },
      openEditorForUrl(url, index, initialCrop) {
        this.editorSrc = url;
        this.editorIndex = index;
        this.editorInitial = normalizeCrop(initialCrop);
        this.editorOpen = true;
      },
      loadPreview() {
        if (this.disabled || this.loadingPreview) return;
        const url = this.normalizedInputUrl();
        if (!url) {
          this.error = this.L('请输入有效的 http(s) 图片链接', 'Enter a valid http(s) image URL');
          return;
        }
        this.error = '';
        this.loadingPreview = true;
        if (this._previewTimer) clearTimeout(this._previewTimer);
        if (this._previewImg) {
          this._previewImg.onload = null;
          this._previewImg.onerror = null;
        }
        const img = new Image();
        this._previewImg = img;
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          if (this._previewTimer) clearTimeout(this._previewTimer);
          this._previewTimer = null;
          this.loadingPreview = false;
          if (ok) {
            const cached = getCachedCrop(url);
            this.openEditorForUrl(url, -1, cached);
          } else {
            this.error = this.L('无法加载照片预览；请检查链接是否可公开访问（部分站点禁止外链）。', 'Could not load photo preview; check that the URL is publicly accessible (some sites block hotlinking).');
          }
        };
        img.referrerPolicy = 'no-referrer';
        img.onload = () => finish(true);
        img.onerror = () => finish(false);
        this._previewTimer = setTimeout(() => finish(false), 15000);
        img.src = url;
      },
      openEditorForEntry(entry, idx) {
        if (this.disabled) return;
        this.openEditorForUrl(entry.url, idx, entry.crop);
      },
      onCropSave(crop) {
        const url = this.editorSrc;
        const idx = this.editorIndex;
        const norm = normalizeCrop(crop);
        setCachedCrop(url, norm);
        const next = this.entries.map(function (entry) {
          return { url: entry.url, crop: entry.crop ? Object.assign({}, entry.crop) : null };
        });
        if (idx >= 0 && next[idx]) {
          next[idx].crop = norm;
        } else {
          next.push({ url: url, crop: norm });
          this.urlInput = '';
        }
        this.editorOpen = false;
        this.editorSrc = '';
        this.editorIndex = -1;
        this.editorInitial = null;
        this.error = '';
        this.emitEntries(next);
      },
      onCropCancel() {
        this.editorOpen = false;
        this.editorSrc = '';
        this.editorIndex = -1;
        this.editorInitial = null;
      },
      removeEntry(idx) {
        if (this.disabled) return;
        const next = this.entries.filter(function (_entry, i) { return i !== idx; });
        this.emitEntries(next);
      }
    },
    template: `
      <div class="photo-field" :class="{ 'is-disabled': disabled }" @click.stop>
        <div v-if="entries.length" class="photo-field-list">
          <div class="photo-field-card" v-for="(entry, idx) in entries" :key="entry.url + '|' + idx">
            <div class="photo-field-thumb">
              <cropped-photo :photo="entry" :lang="lang" :alt="L('照片预览', 'Photo preview') + ' ' + (idx + 1)" :eager="true"></cropped-photo>
            </div>
            <div class="photo-field-info">
              <div class="photo-field-url" :title="entry.url">{{ entry.url }}</div>
              <div class="photo-field-tags">
                <span class="tag sm" :class="{ accent: !!entry.crop }">{{ entry.crop ? L('已裁剪', 'Cropped') : L('整图', 'Full image') }}</span>
                <span v-if="entry.crop" class="photo-field-crop-meta">{{ cropMeta(entry.crop) }}</span>
                <span class="photo-field-host">{{ host(entry.url) }}</span>
              </div>
              <div v-if="!disabled" class="photo-field-actions">
                <button type="button" class="btn btn-ghost btn-sm" @click="openEditorForEntry(entry, idx)">{{ L('裁剪 / 调整', 'Crop / adjust') }}</button>
                <button type="button" class="btn btn-ghost btn-sm photo-field-remove" @click="removeEntry(idx)">{{ L('移除', 'Remove') }}</button>
              </div>
            </div>
          </div>
        </div>
        <p v-else class="photo-field-empty">{{ L('暂无照片；在下方粘贴图片 URL 并加载预览。', 'No photos yet; paste an image URL below and load preview.') }}</p>
        <div v-if="!disabled" class="photo-field-add">
          <input class="input photo-field-url-input"
                 type="url"
                 v-model="urlInput"
                 inputmode="url"
                 autocomplete="off"
                 spellcheck="false"
                 :placeholder="L('粘贴照片 URL（http/https）…', 'Paste photo URL (http/https)…')"
                 @keydown.enter.prevent="loadPreview">
          <button type="button"
                  class="btn btn-primary btn-sm photo-field-add-btn"
                  :disabled="loadingPreview || !urlInput.trim()"
                  @click="loadPreview">
            {{ loadingPreview ? L('抓取中…', 'Fetching…') : L('加载预览', 'Load preview') }}
          </button>
        </div>
        <p v-if="error" class="photo-field-error">{{ error }}</p>
        <photo-crop-editor v-if="editorOpen"
                           :key="editorSrc + '-' + editorIndex"
                           :src="editorSrc"
                           :initial-crop="editorInitial"
                           :lang="lang"
                           @save="onCropSave"
                           @cancel="onCropCancel"></photo-crop-editor>
      </div>
    `
  };

  window.DctmPhotoTools = {
    __ready: true,
    __CROP_CACHE_KEY: CROP_CACHE_KEY,
    normalizeCrop: normalizeCrop,
    normalizeEntries: normalizeEntries,
    normalizeImageEntries: normalizeEntries,
    normalizeImageUrls: normalizeImageUrls,
    entriesToValue: entriesToValue,
    getCachedCrop: getCachedCrop,
    setCachedCrop: setCachedCrop,
    clearCachedCrop: clearCachedCrop,
    sourcePageUrl: sourcePageUrl,
    CroppedPhoto: CroppedPhoto,
    PhotoLightbox: PhotoLightbox,
    PhotoGallery: PhotoGallery,
    PhotoCropEditor: PhotoCropEditor,
    PhotoField: PhotoField
  };
})();

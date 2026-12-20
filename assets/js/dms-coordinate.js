/* Shared DMS coordinate editor with a live-converting popover.
 *
 * Usage:
 *   <dms-coordinate :model-value="value" coordinate="latitude"
 *                   input-class="input curation-input"
 *                   @update:model-value="value = $event"></dms-coordinate>
 *
 * The popover floats above the decimal input, accepts degrees / minutes /
 * seconds with a configurable number of decimal places on seconds (0–6),
 * a hemisphere selector (N/S or E/W), and keeps the decimal input in sync.
 */
(function () {
  'use strict';

  function toFiniteNumber(value) {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }

  function formatDecimal(value) {
    if (value === null || value === undefined || value === '') return '';
    const n = toFiniteNumber(value);
    if (n === null) return String(value);
    return String(Math.round(n * 1e10) / 1e10);
  }

  function toDms(value, coordinate, precision) {
    const n = toFiniteNumber(value);
    if (n === null) return null;
    const max = coordinate === 'longitude' ? 180 : 90;
    if (Math.abs(n) > max + 1e-9) return null;
    const negative = n < 0;
    const abs = Math.min(Math.abs(n), max);
    const factor = Math.pow(10, precision);
    let totalSeconds = Math.round(abs * 3600 * factor) / factor;
    let deg = Math.floor(totalSeconds / 3600);
    let rem = totalSeconds - deg * 3600;
    let min = Math.floor(rem / 60);
    let sec = Math.round((rem - min * 60) * factor) / factor;
    if (sec >= 60) { sec = 0; min += 1; }
    if (min >= 60) { min = 0; deg += 1; }
    const dir = coordinate === 'longitude'
      ? (negative ? 'W' : 'E')
      : (negative ? 'S' : 'N');
    return { deg: deg, min: min, sec: sec, dir: dir };
  }

  const DmsCoordinate = {
    name: 'DmsCoordinate',
    props: {
      modelValue: { type: [String, Number], default: '' },
      coordinate: { type: String, default: 'latitude' },
      inputClass: { type: String, default: '' },
      placeholder: { type: String, default: '' },
      disabled: { type: Boolean, default: false }
    },
    emits: ['update:modelValue', 'focus', 'blur'],
    data() {
      return {
        open: false,
        popReady: false,
        decimalText: formatDecimal(this.modelValue),
        precision: 2,
        degText: '',
        minText: '',
        secText: '',
        dir: this.coordinate === 'longitude' ? 'E' : 'N',
        error: '',
        popLeft: 0,
        popTop: 0,
        popPlacement: 'top',
        popArrow: 24,
        _fromSelf: false
      };
    },
    computed: {
      isLongitude() {
        return this.coordinate === 'longitude';
      },
      maxDegrees() {
        return this.isLongitude ? 180 : 90;
      },
      precisionOptions() {
        return [0, 1, 2, 3, 4, 5, 6];
      },
      dirOptions() {
        return this.isLongitude ? ['E', 'W'] : ['N', 'S'];
      },
      secStep() {
        return Math.pow(10, -this.precision);
      }
    },
    watch: {
      modelValue(nextValue) {
        if (this._fromSelf) {
          this._fromSelf = false;
          return;
        }
        this.decimalText = formatDecimal(nextValue);
        this.syncDmsFromDecimal(nextValue);
        if (this.open) this.$nextTick(() => this.positionPopover());
      },
      coordinate() {
        const allowed = this.isLongitude ? ['E', 'W'] : ['N', 'S'];
        if (allowed.indexOf(this.dir) === -1) this.dir = allowed[0];
        this.syncDmsFromDecimal(this.modelValue);
      }
    },
    mounted() {
      this.syncDmsFromDecimal(this.modelValue);
      this._onDocDown = (ev) => {
        if (!this.open) return;
        const target = ev.target;
        if (this.$el && this.$el.contains(target)) return;
        if (this.$refs.popover && this.$refs.popover.contains(target)) return;
        this.closePopover();
      };
      this._onDocKey = (ev) => {
        if (!this.open || ev.key !== 'Escape') return;
        ev.stopPropagation();
        ev.preventDefault();
        this.closePopover();
      };
      this._onReposition = () => {
        if (this.open) this.positionPopover();
      };
      document.addEventListener('mousedown', this._onDocDown, true);
      document.addEventListener('keydown', this._onDocKey, true);
      window.addEventListener('resize', this._onReposition);
      window.addEventListener('scroll', this._onReposition, true);
    },
    beforeUnmount() {
      document.removeEventListener('mousedown', this._onDocDown, true);
      document.removeEventListener('keydown', this._onDocKey, true);
      window.removeEventListener('resize', this._onReposition);
      window.removeEventListener('scroll', this._onReposition, true);
    },
    methods: {
      L(zh, en) {
        if (this.$root && typeof this.$root.L === 'function') return this.$root.L(zh, en);
        return zh || en || '';
      },
      emitValue(value) {
        this._fromSelf = true;
        this.$emit('update:modelValue', value);
        this.$nextTick(() => { this._fromSelf = false; });
      },
      dirLabel(opt) {
        if (opt === 'N') return this.L('北纬 N', 'N (north)');
        if (opt === 'S') return this.L('南纬 S', 'S (south)');
        if (opt === 'E') return this.L('东经 E', 'E (east)');
        if (opt === 'W') return this.L('西经 W', 'W (west)');
        return opt;
      },
      syncDmsFromDecimal(value) {
        const n = toFiniteNumber(value);
        if (n === null) {
          this.degText = '';
          this.minText = '';
          this.secText = '';
          this.dir = this.isLongitude ? 'E' : 'N';
          return;
        }
        const dms = toDms(n, this.coordinate, this.precision);
        if (!dms) {
          this.degText = '';
          this.minText = '';
          this.secText = '';
          this.dir = this.isLongitude ? 'E' : 'N';
          return;
        }
        this.degText = String(dms.deg);
        this.minText = String(dms.min);
        this.secText = this.precision > 0 ? dms.sec.toFixed(this.precision) : String(Math.round(dms.sec));
        this.dir = dms.dir;
      },
      onMainFocus() {
        if (this.disabled) return;
        this.$emit('focus');
        if (this.open) return;
        this.error = '';
        this.syncDmsFromDecimal(this.modelValue);
        this.decimalText = formatDecimal(this.modelValue);
        this.popReady = false;
        this.open = true;
        this.$nextTick(() => this.positionPopover());
      },
      onMainBlur() {
        this.$emit('blur');
      },
      onMainInput(ev) {
        const raw = String(ev.target.value === null || ev.target.value === undefined ? '' : ev.target.value);
        this.decimalText = raw;
        this.error = '';
        if (!raw.trim()) {
          this.syncDmsFromDecimal('');
          this.emitValue('');
          if (this.open) this.$nextTick(() => this.positionPopover());
          return;
        }
        const n = toFiniteNumber(raw);
        if (n === null) return;
        if (Math.abs(n) > this.maxDegrees) {
          this.error = this.L(
            (this.isLongitude ? '经度' : '纬度') + '范围应为 -' + this.maxDegrees + ' 到 ' + this.maxDegrees,
            (this.isLongitude ? 'Longitude' : 'Latitude') + ' must be between -' + this.maxDegrees + ' and ' + this.maxDegrees
          );
          return;
        }
        this.syncDmsFromDecimal(n);
        this.emitValue(n);
        if (this.open) this.$nextTick(() => this.positionPopover());
      },
      onDmsInput(part, ev) {
        const raw = String(ev.target.value === null || ev.target.value === undefined ? '' : ev.target.value);
        if (part === 'deg') this.degText = raw;
        else if (part === 'min') this.minText = raw;
        else if (part === 'sec') this.secText = raw;
        this.computeFromDms();
      },
      onDirChange(ev) {
        this.dir = String(ev.target.value || '');
        this.computeFromDms();
      },
      onPrecisionChange(ev) {
        const next = Math.max(0, Math.min(6, Number(ev.target.value) || 0));
        this.precision = next;
        const dRaw = String(this.degText || '').trim();
        const mRaw = String(this.minText || '').trim();
        const sRaw = String(this.secText || '').trim();
        if (dRaw || mRaw || sRaw) {
          const d = Number(dRaw || 0);
          const m = Number(mRaw || 0);
          const s = Number(sRaw || 0);
          if (Number.isFinite(d) && Number.isFinite(m) && Number.isFinite(s)) {
            const factor = Math.pow(10, next);
            let sec = Math.round(s * factor) / factor;
            let min = m;
            let deg = d;
            if (sec >= 60) { sec = 0; min += 1; }
            if (min >= 60) { min = 0; deg += 1; }
            this.degText = String(deg);
            this.minText = String(min);
            this.secText = next > 0 ? sec.toFixed(next) : String(Math.round(sec));
          }
          this.computeFromDms();
        } else {
          this.syncDmsFromDecimal(this.modelValue);
        }
        this.$nextTick(() => this.positionPopover());
      },
      roundSecOnBlur() {
        const raw = String(this.secText || '').trim();
        if (!raw) return;
        const s = Number(raw);
        if (!Number.isFinite(s)) return;
        const factor = Math.pow(10, this.precision);
        let sec = Math.round(s * factor) / factor;
        let min = Number(this.minText || 0);
        let deg = Number(this.degText || 0);
        if (Number.isFinite(min) && Number.isFinite(deg)) {
          if (sec >= 60) { sec = 0; min += 1; }
          if (min >= 60) { min = 0; deg += 1; }
          this.degText = String(deg);
          this.minText = String(min);
        }
        this.secText = this.precision > 0 ? sec.toFixed(this.precision) : String(Math.round(sec));
        this.computeFromDms();
      },
      computeFromDms() {
        const dRaw = String(this.degText || '').trim();
        const mRaw = String(this.minText || '').trim();
        const sRaw = String(this.secText || '').trim();
        if (!dRaw && !mRaw && !sRaw) {
          this.error = '';
          this.decimalText = '';
          this.emitValue('');
          if (this.open) this.$nextTick(() => this.positionPopover());
          return;
        }
        const d = Number(dRaw || 0);
        const m = Number(mRaw || 0);
        const sRawNum = Number(sRaw || 0);
        if (!dRaw || !Number.isFinite(d) || d < 0 || d > this.maxDegrees) {
          this.error = this.L('度需在 0–' + this.maxDegrees + ' 之间', 'Degrees must be between 0 and ' + this.maxDegrees);
          return;
        }
        if (!Number.isFinite(m) || m < 0 || m >= 60) {
          this.error = this.L('分需在 0–59 之间', 'Minutes must be between 0 and 59');
          return;
        }
        if (!Number.isFinite(sRawNum) || sRawNum < 0 || sRawNum >= 60) {
          this.error = this.L('秒需在 0–59 之间', 'Seconds must be between 0 and 59');
          return;
        }
        const factor = Math.pow(10, this.precision);
        let sec = Math.round(sRawNum * factor) / factor;
        let min = m;
        let deg = d;
        if (sec >= 60) { sec = 0; min += 1; }
        if (min >= 60) { min = 0; deg += 1; }
        if (deg > this.maxDegrees || (deg === this.maxDegrees && (min > 0 || sec > 0))) {
          this.error = this.L('度分秒合计超出范围（最大 ' + this.maxDegrees + '°）', 'DMS value exceeds the maximum of ' + this.maxDegrees + '°');
          return;
        }
        const total = deg + min / 60 + sec / 3600;
        const sign = (this.dir === 'S' || this.dir === 'W') ? -1 : 1;
        const value = Math.round(sign * total * 1e10) / 1e10;
        this.error = '';
        this.decimalText = String(value);
        this.emitValue(value);
        if (this.open) this.$nextTick(() => this.positionPopover());
      },
      clearAll() {
        this.degText = '';
        this.minText = '';
        this.secText = '';
        this.dir = this.isLongitude ? 'E' : 'N';
        this.error = '';
        this.decimalText = '';
        this.emitValue('');
        this.$nextTick(() => {
          if (this.open) this.positionPopover();
          if (this.$refs.degInput) this.$refs.degInput.focus();
        });
      },
      closePopover() {
        this.open = false;
        this.popReady = false;
        this.error = '';
      },
      positionPopover() {
        const input = this.$refs.mainInput;
        const pop = this.$refs.popover;
        if (!input || !pop) return;
        const rect = input.getBoundingClientRect();
        const popRect = pop.getBoundingClientRect();
        const width = popRect.width || 318;
        const height = popRect.height || 190;
        let left = rect.left;
        if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
        if (left < 8) left = 8;
        let top = rect.top - height - 8;
        let placement = 'top';
        if (top < 8) {
          top = rect.bottom + 8;
          placement = 'bottom';
        }
        this.popLeft = Math.round(left);
        this.popTop = Math.round(top);
        this.popPlacement = placement;
        this.popArrow = Math.max(14, Math.min(width - 14, Math.round(rect.left + rect.width / 2 - left)));
        this.popReady = true;
      }
    },
    template: `
      <div class="dms-coordinate" :class="{ 'is-open': open, 'is-disabled': disabled }">
        <input
          ref="mainInput"
          class="dms-main-input"
          :class="inputClass"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          :value="decimalText"
          :disabled="disabled"
          :placeholder="placeholder"
          @focus="onMainFocus"
          @blur="onMainBlur"
          @input="onMainInput"
        >
        <teleport to="body">
          <div
            v-if="open"
            ref="popover"
            class="dms-popover"
            :class="'is-' + popPlacement"
            :style="{ left: popLeft + 'px', top: popTop + 'px', visibility: popReady ? 'visible' : 'hidden', '--dms-arrow-left': popArrow + 'px' }"
            role="dialog"
            :aria-label="L('度分秒经纬度输入', 'DMS coordinate input')"
            @mousedown.stop
          >
            <div class="dms-popover-head">
              <strong>{{ L('度分秒输入', 'DMS input') }}</strong>
              <span class="dms-axis">{{ isLongitude ? L('经度', 'Longitude') : L('纬度', 'Latitude') }}</span>
              <button type="button" class="dms-close" :aria-label="L('关闭', 'Close')" @click="closePopover">×</button>
            </div>
            <div class="dms-grid">
              <div class="dms-field">
                <label>{{ L('度 (°)', 'Degrees (°)') }}</label>
                <input
                  ref="degInput"
                  type="number"
                  min="0"
                  :max="maxDegrees"
                  step="1"
                  inputmode="numeric"
                  :value="degText"
                  :aria-label="L('度', 'Degrees')"
                  @input="onDmsInput('deg', $event)"
                >
              </div>
              <div class="dms-field">
                <label>{{ L('分 (′)', 'Minutes (′)') }}</label>
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="1"
                  inputmode="numeric"
                  :value="minText"
                  :aria-label="L('分', 'Minutes')"
                  @input="onDmsInput('min', $event)"
                >
              </div>
              <div class="dms-field">
                <label>{{ L('秒 (″)', 'Seconds (″)') }}</label>
                <input
                  type="number"
                  min="0"
                  max="59"
                  :step="secStep"
                  inputmode="decimal"
                  :value="secText"
                  :aria-label="L('秒', 'Seconds')"
                  @input="onDmsInput('sec', $event)"
                  @blur="roundSecOnBlur"
                >
              </div>
              <div class="dms-field">
                <label>{{ L('方向', 'Hemisphere') }}</label>
                <select :value="dir" :aria-label="L('方向', 'Hemisphere')" @change="onDirChange">
                  <option v-for="opt in dirOptions" :key="opt" :value="opt">{{ dirLabel(opt) }}</option>
                </select>
              </div>
            </div>
            <div class="dms-precision-row">
              <label>{{ L('秒小数位', 'Seconds decimals') }}</label>
              <select :value="precision" :aria-label="L('秒小数位', 'Seconds decimal places')" @change="onPrecisionChange">
                <option v-for="n in precisionOptions" :key="n" :value="n">{{ n }}</option>
              </select>
              <span class="dms-precision-hint">{{ L('度分秒按所选小数位换算', 'DMS converted at the selected precision') }}</span>
            </div>
            <div class="dms-result" :class="{ 'is-error': !!error }">
              <template v-if="error">{{ error }}</template>
              <template v-else>
                <span>{{ L('十进制度', 'Decimal degrees') }}</span>
                <strong>{{ decimalText === '' ? '—' : decimalText + '°' }}</strong>
              </template>
            </div>
            <div class="dms-popover-foot">
              <span>{{ L('下方浮点输入框实时同步', 'Decimal field updates live') }}</span>
              <button type="button" class="dms-clear" @click="clearAll">{{ L('清空', 'Clear') }}</button>
            </div>
          </div>
        </teleport>
      </div>
    `
  };

  window.DmsCoordinate = {
    component: DmsCoordinate,
    toDms: toDms,
    formatDecimal: formatDecimal
  };
})();

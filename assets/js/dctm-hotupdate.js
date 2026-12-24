/* DCTM native app web hot-update bridge + UI (Android WebView / iOS WKWebView).
 *
 * The native shell owns downloading, SHA-256 verification, safe zip extraction
 * and atomic activation. This script only talks to the DctmAndroid bridge,
 * polls progress, and shows a reload banner / Me panel.
 * In a normal browser it is a harmless no-op (native app only).
 */
(function () {
  'use strict';
  if (window.DctmHotUpdate && window.DctmHotUpdate.__ready) return;

  const LS_SETTINGS = 'dctm-hotupdate-settings-v1';
  const LS_LAST_AUTO = 'dctm-hotupdate-last-auto-v1';
  const AUTO_INTERVAL_MS = 10 * 60 * 1000;
  const POLL_INTERVAL_MS = 550;
  const POLL_TIMEOUT_MS = 150000;

  function isEn() {
    try { return localStorage.getItem('gts-site-lang') === 'en'; } catch (e) { return false; }
  }
  function L(zh, en) { return isEn() ? en : zh; }
  function bridge() {
    try { return window.DctmAndroid || null; } catch (e) { return null; }
  }
  function hasNativeBridge() {
    const b = bridge();
    return !!(b && typeof b.getHotUpdateStatus === 'function' && typeof b.startHotUpdateCheck === 'function');
  }

  function loadSettings() {
    const out = { autoCheck: true };
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.autoCheck === 'boolean') out.autoCheck = parsed.autoCheck;
      }
    } catch (e) { /* ignore */ }
    return out;
  }
  function saveSettings() {
    try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }
  let settings = loadSettings();

  const state = {
    status: null,
    needsReload: false,
    pollTimer: null,
    polling: false,
    bannerDismissedVersion: '',
    lastError: ''
  };
  let bannerEl = null;

  function baseStatus() {
    return {
      supported: hasNativeBridge(),
      appVersion: '',
      appVersionCode: 0,
      bundledVersion: '',
      activeVersion: '',
      remoteVersion: '',
      previousVersion: '',
      state: hasNativeBridge() ? 'idle' : 'unsupported',
      busy: false,
      error: '',
      requiresAppUpdate: false,
      lastCheckAt: '',
      updatedAt: '',
      downloadPercent: -1,
      manifestUrl: ''
    };
  }

  function normalizeStatus(raw) {
    const out = Object.assign(baseStatus(), raw && typeof raw === 'object' ? raw : {});
    out.supported = hasNativeBridge();
    if (!out.supported) {
      out.state = 'unsupported';
      out.busy = false;
    }
    if (!out.busy) {
      out.busy = out.state === 'checking' || out.state === 'downloading' ||
        out.state === 'extracting' || out.state === 'applying';
    }
    out.webVersion = out.activeVersion || out.bundledVersion || '';
    out.hotActive = !!out.activeVersion;
    out.needsReload = !!state.needsReload;
    out.error = out.error || '';
    return out;
  }

  function readNativeStatus() {
    if (!hasNativeBridge()) return null;
    try {
      const raw = bridge().getHotUpdateStatus();
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function refreshFromNative(silent) {
    const native = readNativeStatus();
    state.status = normalizeStatus(native || state.status || {});
    if (!silent) emitChange();
    return state.status;
  }

  function getStatus() {
    if (!state.status) state.status = normalizeStatus(readNativeStatus() || {});
    state.status.supported = hasNativeBridge();
    state.status.webVersion = state.status.activeVersion || state.status.bundledVersion || '';
    state.status.hotActive = !!state.status.activeVersion;
    state.status.needsReload = !!state.needsReload;
    return Object.assign({}, state.status);
  }

  function emitChange() {
    renderBanner();
    try {
      window.dispatchEvent(new CustomEvent('dctm-hotupdate:change', { detail: getStatus() }));
    } catch (e) { /* ignore */ }
  }

  function stopPoll() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
    state.polling = false;
  }

  function isBusyState(s) {
    return s.state === 'checking' || s.state === 'downloading' ||
      s.state === 'extracting' || s.state === 'applying' || s.busy === true;
  }

  async function check() {
    if (!hasNativeBridge()) {
      state.status = normalizeStatus({ state: 'unsupported' });
      emitChange();
      return Promise.resolve({ ok: false, unsupported: true, status: getStatus() });
    }
    if (state.polling) {
      return Promise.resolve({ ok: false, busy: true, status: getStatus() });
    }
    let started = true;
    try {
      started = !!(await Promise.resolve(bridge().startHotUpdateCheck()));
    } catch (e) {
      state.lastError = e && e.message ? e.message : String(e);
      state.status = normalizeStatus({ state: 'error', error: state.lastError });
      emitChange();
      return Promise.resolve({ ok: false, error: state.lastError, status: getStatus() });
    }
    state.lastError = '';
    state.needsReload = false;
    renderBanner();
    refreshFromNative(true);
    if (!started && !isBusyState(getStatus())) {
      emitChange();
      return Promise.resolve({ ok: false, status: getStatus() });
    }
    refreshFromNative(false);

    return new Promise(function (resolve) {
      state.polling = true;
      const startedAt = Date.now();
      function finish() {
        stopPoll();
        const s = refreshFromNative(true);
        emitChange();
        resolve({
          ok: s.state === 'updated' || s.state === 'up-to-date',
          status: s
        });
      }
      function tick() {
        const s = refreshFromNative(true);
        if (s.state === 'updated') {
          state.needsReload = true;
        }
        emitChange();
        if (!isBusyState(s)) {
          finish();
          return;
        }
        if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
          stopPoll();
          state.lastError = 'Hot update check timed out';
          state.status = Object.assign({}, s, { state: 'error', busy: false, error: state.lastError });
          emitChange();
          resolve({ ok: false, error: state.lastError, status: getStatus() });
          return;
        }
        state.pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
      }
      tick();
    });
  }

  async function reset() {
    if (!hasNativeBridge() || typeof bridge().resetHotUpdate !== 'function') {
      return Promise.resolve({ ok: false, unsupported: true, status: getStatus() });
    }
    try {
      const ok = !!(await Promise.resolve(bridge().resetHotUpdate()));
      if (ok) {
        state.needsReload = false;
        stopPoll();
        refreshFromNative(true);
        emitChange();
      }
      return Promise.resolve({ ok: ok, status: getStatus() });
    } catch (e) {
      return Promise.resolve({ ok: false, error: e && e.message ? e.message : String(e), status: getStatus() });
    }
  }

  function reloadPage() {
    try { location.reload(); } catch (e) { /* ignore */ }
  }

  function stateText(s, lang) {
    const status = s || getStatus();
    const en = lang === 'en' || (lang == null && isEn());
    function T(zh, enText) { return en ? enText : zh; }
    switch (status.state) {
      case 'unsupported':
        return T('热更新仅在 DCTM 应用内可用；浏览器端始终加载服务器最新前端。',
          'Hot updates are available in the DCTM app only; the browser always loads the latest front-end from the server.');
      case 'checking':
        return T('正在检查热更新…', 'Checking for web updates…');
      case 'downloading': {
        const pct = typeof status.downloadPercent === 'number' && status.downloadPercent >= 0
          ? ' ' + status.downloadPercent + '%' : '';
        return T('正在下载热更新' + pct + '…', 'Downloading web update' + pct + '…');
      }
      case 'extracting':
      case 'applying':
        return T('正在校验并解压热更新…', 'Verifying and extracting the web update…');
      case 'up-to-date':
        return T('已是最新 Web 版本', 'Web front-end is up to date');
      case 'updated':
        return status.needsReload
          ? T('热更新已下载，刷新页面后生效', 'Web update downloaded; reload to apply')
          : T('热更新已就绪', 'Web update is ready');
      case 'skipped':
        if (status.requiresAppUpdate) {
          const min = status.minAppVersionCode || '';
          return T('此热更新需要更新 APK' + (min ? '（最低 versionCode ' + min + '）' : '') + '。请从 GitHub / Gitee Releases 下载新版。',
            'This web update requires a newer APK' + (min ? ' (min versionCode ' + min + ')' : '') + '. Download it from GitHub / Gitee Releases.');
        }
        return T('已跳过自动检查（仅 WLAN / 以太网自动检查）', 'Automatic check skipped (Wi-Fi / Ethernet only)');
      case 'offline':
        return T('当前离线，稍后再检查热更新', 'Offline; try checking for web updates later');
      case 'error':
        return T('热更新失败：', 'Hot update failed: ') + (status.error || T('未知错误', 'unknown error'));
      default:
        return status.lastCheckAt
          ? T('上次检查：' + formatTime(status.lastCheckAt), 'Last checked: ' + formatTime(status.lastCheckAt))
          : T('尚未检查热更新', 'Not checked yet');
    }
  }

  function formatTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      return d.toLocaleString(isEn() ? 'en-US' : 'zh-CN', { hour12: false });
    } catch (e) {
      return d.toISOString();
    }
  }

  /* ---------- update-ready banner ---------- */

  function ensureBanner() {
    if (bannerEl || !document.body) return bannerEl;
    const el = document.createElement('div');
    el.id = 'dctm-hot-banner';
    el.className = 'dctm-hot-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    el.innerHTML = '' +
      '<div class="dctm-hot-banner-text">' +
        '<strong></strong>' +
        '<span></span>' +
      '</div>' +
      '<div class="dctm-hot-banner-actions">' +
        '<button type="button" class="dctm-hot-banner-btn primary" data-hot-action="reload"></button>' +
        '<button type="button" class="dctm-hot-banner-btn" data-hot-action="dismiss" aria-label="关闭">×</button>' +
      '</div>';
    el.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-hot-action]') : null;
      if (!btn) return;
      const action = btn.getAttribute('data-hot-action');
      if (action === 'reload') {
        reloadPage();
      } else if (action === 'dismiss') {
        const s = getStatus();
        state.bannerDismissedVersion = s.activeVersion || 'dismissed';
        renderBanner();
      }
    });
    document.body.appendChild(el);
    bannerEl = el;
    return el;
  }

  function renderBanner() {
    if (!document.body) return;
    const s = getStatus();
    if (!s.supported || !state.needsReload || state.bannerDismissedVersion === (s.activeVersion || 'dismissed')) {
      if (bannerEl) bannerEl.hidden = true;
      return;
    }
    const el = ensureBanner();
    if (!el) return;
    const title = el.querySelector('strong');
    const sub = el.querySelector('span');
    const reloadBtn = el.querySelector('[data-hot-action="reload"]');
    const dismissBtn = el.querySelector('[data-hot-action="dismiss"]');
    if (title) title.textContent = L('热更新已就绪', 'Web update ready');
    if (sub) sub.textContent = (s.activeVersion || '') + ' · ' + L('刷新页面后生效', 'Reload to apply');
    if (reloadBtn) reloadBtn.textContent = L('刷新', 'Reload');
    if (dismissBtn) dismissBtn.setAttribute('aria-label', L('稍后提醒', 'Dismiss'));
    el.hidden = false;
  }

  /* ---------- automatic checks ---------- */

  function networkAllowsAuto() {
    const b = bridge();
    if (!b || typeof b.getNetworkType !== 'function') {
      return typeof navigator.onLine !== 'boolean' || navigator.onLine;
    }
    let t = '';
    try { t = String(b.getNetworkType() || ''); } catch (e) { t = ''; }
    if (t === 'none') return false;
    if (t === 'cellular') return false;
    return t === 'wifi' || t === 'ethernet' || t === 'unknown' || t === '';
  }

  function maybeAutoCheck(force) {
    if (!hasNativeBridge() || !settings.autoCheck) return;
    if (state.polling || isBusyState(getStatus())) return;
    if (!force && !networkAllowsAuto()) return;
    let last = 0;
    try { last = Number(localStorage.getItem(LS_LAST_AUTO) || 0) || 0; } catch (e) { last = 0; }
    if (!force && Date.now() - last < AUTO_INTERVAL_MS) return;
    try { localStorage.setItem(LS_LAST_AUTO, String(Date.now())); } catch (e) { /* ignore */ }
    check();
  }

  function onForeground() {
    refreshFromNative(true);
    renderBanner();
    maybeAutoCheck(false);
  }

  function onNetworkChange() {
    maybeAutoCheck(false);
  }

  function setAutoCheck(value) {
    settings.autoCheck = !!value;
    saveSettings();
    emitChange();
    return settings.autoCheck;
  }

  function getAutoCheck() {
    return !!settings.autoCheck;
  }

  function initUi() {
    if (!document.body) return;
    ensureBanner();
    renderBanner();
    refreshFromNative(true);
    if (hasNativeBridge()) {
      setTimeout(function () { maybeAutoCheck(false); }, 1800);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') onForeground();
    });
    window.addEventListener('online', function () { maybeAutoCheck(false); });
  }

  // Initial synchronous read so Vue components can render immediately.
  state.status = normalizeStatus(readNativeStatus() || {});

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUi, { once: true });
  } else {
    setTimeout(initUi, 0);
  }

  window.DctmHotUpdate = {
    __ready: true,
    isSupported: hasNativeBridge,
    getStatus: getStatus,
    refresh: function () { return refreshFromNative(false); },
    check: check,
    reset: reset,
    reload: reloadPage,
    onForeground: onForeground,
    onNetworkChange: onNetworkChange,
    setAutoCheck: setAutoCheck,
    getAutoCheck: getAutoCheck,
    stateText: stateText,
    formatTime: formatTime
  };
})();

/* DCTM runtime platform detection.
 *
 * Loaded synchronously in <head> before the page body so app-only styles can
 * be enabled before first paint. The mobile app interface and offline Sync
 * layer are native app features (Android WebView / iOS WKWebView expose the
 * DctmAndroid bridge): browser pages (including phone browsers in portrait)
 * keep the normal website layout and fetch data directly.
 */
(function () {
  'use strict';
  if (window.DctmPlatform && window.DctmPlatform.__ready) return;

  function detectNativeApp() {
    try {
      const bridge = window.DctmAndroid;
      if (!bridge || typeof bridge.isNativeApp !== 'function') return false;
      const value = bridge.isNativeApp();
      return value === true || value === 'true' || value === 1 || value === '1';
    } catch (e) {
      return false;
    }
  }

  const native = detectNativeApp();
  window.__DCTM_NATIVE_APP__ = native;
  try {
    if (native) document.documentElement.classList.add('dctm-native-app');
  } catch (e) { /* ignore */ }

  window.DctmPlatform = {
    __ready: true,
    isNativeApp: function () { return native; },
    isMobilePortrait: function (maxWidth) {
      if (!native) return false;
      const limit = Number(maxWidth) > 0 ? Number(maxWidth) : 820;
      try {
        return !!(window.matchMedia && window.matchMedia('(max-width: ' + limit + 'px)').matches);
      } catch (e) {
        return false;
      }
    }
  };
})();

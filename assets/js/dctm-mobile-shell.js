/* DCTM mobile app shell (Android WebView app only): center "+" action button
 * in the bottom tab bar.
 *
 * Clicking the center circle opens an animated menu with:
 *   - 添加条目 (open the create-entry modal; navigates to the main page if needed)
 *   - 添加文献 (pick PDF(s) and copy them into the local PDF library)
 */
(function () {
  'use strict';
  if (window.DctmMobileShell && window.DctmMobileShell.__ready) return;

  const ROOT_URL = (function () {
    try {
      return new URL('../../', (document.currentScript && document.currentScript.src) || location.href).href;
    } catch (e) {
      return location.origin + '/';
    }
  })();

  function isNativeApp() {
    try {
      if (window.DctmPlatform && typeof window.DctmPlatform.isNativeApp === 'function') {
        return !!window.DctmPlatform.isNativeApp();
      }
      const bridge = window.DctmAndroid;
      if (!bridge || typeof bridge.isNativeApp !== 'function') return false;
      const value = bridge.isNativeApp();
      return value === true || value === 'true';
    } catch (e) {
      return false;
    }
  }

  function isEn() {
    try { return localStorage.getItem('gts-site-lang') === 'en'; } catch (e) { return false; }
  }
  function L(zh, en) { return isEn() ? en : zh; }
  function isMePage() {
    try { return /\/dctm\/me\/(index\.html)?$/.test(location.pathname); } catch (e) { return false; }
  }
  function mainUrl(query) {
    return new URL('dctm/index.html' + (query || ''), ROOT_URL).href;
  }
  function meUrl(query) {
    return new URL('dctm/me/index.html' + (query || ''), ROOT_URL).href;
  }

  let sheet = null;
  let plusBtn = null;
  let open = false;
  let closeTimer = null;
  let toastEl = null;
  let toastTimer = null;

  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'dctm-shell-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      toastEl.hidden = true;
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.hidden = false;
    requestAnimationFrame(function () { if (toastEl) toastEl.classList.add('is-visible'); });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (!toastEl) return;
      toastEl.classList.remove('is-visible');
      setTimeout(function () { if (toastEl) toastEl.hidden = true; }, 220);
    }, 2800);
  }

  function setOpen(next) {
    if (!sheet || !plusBtn) return;
    if (next === open) return;
    open = next;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    plusBtn.classList.toggle('is-open', open);
    plusBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    plusBtn.setAttribute('aria-label', open ? L('关闭添加菜单', 'Close add menu') : L('添加', 'Add'));
    if (open) {
      sheet.hidden = false;
      document.body.classList.add('dctm-sheet-open');
      requestAnimationFrame(function () {
        if (sheet) sheet.classList.add('is-open');
      });
    } else {
      sheet.classList.remove('is-open');
      document.body.classList.remove('dctm-sheet-open');
      closeTimer = setTimeout(function () {
        if (sheet && !open) sheet.hidden = true;
      }, 240);
    }
  }

  function buildSheet() {
    const el = document.createElement('div');
    el.id = 'dctm-tab-sheet';
    el.className = 'dctm-tab-sheet';
    el.hidden = true;
    el.innerHTML = '' +
      '<div class="dctm-tab-sheet-backdrop" data-shell-close></div>' +
      '<div class="dctm-tab-sheet-actions" role="menu" aria-label="' + (isEn() ? 'Add' : '添加') + '">' +
        '<button type="button" class="dctm-tab-action" data-action="entry" role="menuitem">' +
          '<span class="dctm-tab-action-icon" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>' +
          '</span>' +
          '<span class="dctm-tab-action-text"><strong>' + L('添加条目', 'Add entry') + '</strong><small>' + L('新建 LITid / TAXid / SMPid / MOLid 等条目', 'New LITid / TAXid / SMPid / MOLid record') + '</small></span>' +
        '</button>' +
        '<button type="button" class="dctm-tab-action" data-action="pdf" role="menuitem">' +
          '<span class="dctm-tab-action-icon pdf" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.8h7l4.2 4.2v12.2H7z"/><path d="M14 3.8V8h4.2"/><path d="M10 14.5h5M10 17.2h3.4"/></svg>' +
          '</span>' +
          '<span class="dctm-tab-action-text"><strong>' + L('添加文献', 'Add PDF literature') + '</strong><small>' + L('选择 PDF 文件并复制到本机文献库', 'Pick PDF file(s) into local PDF library') + '</small></span>' +
        '</button>' +
      '</div>';
    el.addEventListener('click', function (ev) {
      const target = ev.target && ev.target.closest ? ev.target.closest('[data-shell-close],[data-action]') : null;
      if (!target) return;
      if (target.hasAttribute('data-shell-close')) {
        setOpen(false);
        return;
      }
      const action = target.getAttribute('data-action');
      if (action === 'entry') {
        setOpen(false);
        setTimeout(triggerAddEntry, 180);
      } else if (action === 'pdf') {
        setOpen(false);
        setTimeout(triggerAddPdf, 180);
      }
    });
    return el;
  }

  function triggerAddEntry() {
    if (typeof window.dctmOpenCreateEntry === 'function') {
      window.dctmOpenCreateEntry();
      return;
    }
    location.href = mainUrl('?create=1');
  }

  function triggerAddPdf() {
    if (!window.DctmPdfLibrary) {
      toast(L('PDF 文献库不可用', 'PDF library unavailable'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.multiple = true;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      const files = input.files ? Array.from(input.files) : [];
      try { input.remove(); } catch (e) { /* ignore */ }
      if (!files.length) return;
      (async function () {
        const errors = [];
        let firstId = '';
        let created = 0;
        for (let i = 0; i < files.length; i += 1) {
          try {
            const rec = await window.DctmPdfLibrary.importFile(files[i]);
            if (rec && rec.id) {
              if (!firstId) firstId = rec.id;
              if (rec.created !== false) created += 1;
            }
          } catch (err) {
            errors.push(files[i].name + ': ' + (err && err.message ? err.message : String(err)));
          }
        }
        if (!firstId) {
          toast(L('PDF 添加失败：', 'Failed to add PDF: ') + (errors[0] || 'unknown error'));
          return;
        }
        if (isMePage()) {
          try {
            window.dispatchEvent(new CustomEvent('dctm-pdf-library-change', { detail: { opened: { id: firstId } } }));
          } catch (e) { /* ignore */ }
          if (errors.length) toast(L('部分 PDF 添加失败：', 'Some PDFs failed: ') + errors[0]);
        } else {
          location.href = meUrl('?focus=' + encodeURIComponent(firstId));
        }
      })();
    });
    input.click();
  }

  function init() {
    // The mobile app shell (bottom tab bar, center "+" action sheet) is only
    // for the Android WebView app, not browser visitors in portrait.
    if (!isNativeApp()) return;
    const tabbar = document.querySelector('.dctm-mobile-tabbar');
    if (!tabbar || tabbar.querySelector('.dctm-tab-plus-wrap')) return;
    const links = tabbar.querySelectorAll('a');
    const wrap = document.createElement('div');
    wrap.className = 'dctm-tab-plus-wrap';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'dctm-tab-plus';
    btn.className = 'dctm-tab-plus';
    btn.setAttribute('aria-label', L('添加', 'Add'));
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'dctm-tab-sheet');
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    wrap.appendChild(btn);
    if (links.length >= 2) tabbar.insertBefore(wrap, links[1]);
    else tabbar.appendChild(wrap);
    plusBtn = btn;
    sheet = buildSheet();
    document.body.appendChild(sheet);
    plusBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setOpen(!open);
    });
    document.addEventListener('keydown', function (ev) {
      if (open && ev.key === 'Escape') setOpen(false);
    });
    window.addEventListener('resize', function () {
      if (open && window.innerWidth > 820) setOpen(false);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else setTimeout(init, 0);

  window.DctmMobileShell = {
    __ready: true,
    open: function () { setOpen(true); },
    close: function () { setOpen(false); },
    toast: toast
  };
})();

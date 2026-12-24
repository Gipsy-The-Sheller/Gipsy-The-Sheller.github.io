/* ZooBank LSID helper: when a ZooBank URL is pasted into a zoobank field,
 * resolve it to the corresponding LSID (`urn:lsid:zoobank.org:<type>:<uuid>`).
 *
 * Direct URL forms are parsed locally:
 *   https://zoobank.org/References/<uuid>         -> urn:lsid:zoobank.org:pub:<uuid>
 *   https://zoobank.org/NomenclaturalActs/<uuid>  -> urn:lsid:zoobank.org:act:<uuid>
 *   https://zoobank.org/Authors/<uuid>            -> urn:lsid:zoobank.org:author:<uuid>
 *   https://zoobank.org/urn:lsid:zoobank.org:...  -> extracted directly
 * Other URLs are fetched (with CORS proxy fallbacks) and scanned for an LSID.
 */
(function () {
  'use strict';
  if (window.DctmZoobank && window.DctmZoobank.__ready) return;

  const LSID_RE = /urn:lsid:zoobank\.org:([a-z]+):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
  const UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
  const CORS_PROXIES = [
    function (u) { return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u); },
    function (u) { return 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u); },
    function (u) { return 'https://corsproxy.io/?url=' + encodeURIComponent(u); }
  ];

  function safeDecode(text) {
    let s = String(text === null || text === undefined ? '' : text);
    try { s = decodeURIComponent(s); } catch (e) { /* keep raw */ }
    return s;
  }

  function lsisFromMatch(m) {
    return 'urn:lsid:zoobank.org:' + String(m[1]).toLowerCase() + ':' + String(m[2]).toUpperCase();
  }

  function normalizeLsid(value) {
    const s = safeDecode(value).trim();
    const m = s.match(LSID_RE);
    return m ? lsisFromMatch(m) : '';
  }

  function extractLsidFromText(text) {
    const decoded = safeDecode(text);
    const m = decoded.match(LSID_RE);
    return m ? lsisFromMatch(m) : '';
  }

  function looksLikeUrl(value) {
    const s = String(value === null || value === undefined ? '' : value).trim();
    if (!s || /\s/.test(s) && !/^https?:\/\//i.test(s)) return false;
    if (LSID_RE.test(safeDecode(s))) return true;
    return /^https?:\/\//i.test(s) || /^(?:www\.)?zoobank\.org\//i.test(s);
  }

  /** Parse a URL synchronously. Returns {lsid} | {needsFetch:true,url} | null */
  function parseDirect(value) {
    const raw = String(value === null || value === undefined ? '' : value).trim();
    if (!raw) return null;
    const decoded = safeDecode(raw);
    const direct = extractLsidFromText(decoded);
    if (direct) return { lsid: direct };
    if (!looksLikeUrl(raw)) return null;
    let candidate = raw;
    if (!/^https?:\/\//i.test(candidate)) candidate = 'https://' + candidate.replace(/^\/+/, '');
    let url;
    try { url = new URL(candidate); } catch (e) { return null; }
    const host = String(url.hostname || '').toLowerCase();
    const path = safeDecode(url.pathname || '');
    const search = safeDecode(url.search || '');
    const hash = safeDecode(url.hash || '');
    const fromUrl = extractLsidFromText(path + search + hash);
    if (fromUrl) return { lsid: fromUrl };
    if (host.endsWith('zoobank.org')) {
      const uuidMatch = path.match(UUID_RE);
      if (uuidMatch) {
        const uuid = uuidMatch[1].toUpperCase();
        const lower = path.toLowerCase();
        if (lower.indexOf('reference') !== -1) return { lsid: 'urn:lsid:zoobank.org:pub:' + uuid };
        if (lower.indexOf('nomenclaturalact') !== -1) return { lsid: 'urn:lsid:zoobank.org:act:' + uuid };
        if (lower.indexOf('author') !== -1) return { lsid: 'urn:lsid:zoobank.org:author:' + uuid };
      }
      return { needsFetch: true, url: url.href };
    }
    return { needsFetch: true, url: url.href };
  }

  function isUrlLike(value) {
    const raw = String(value === null || value === undefined ? '' : value).trim();
    if (!raw) return false;
    const hasUrlForm = /^https?:\/\//i.test(raw) || /^(?:www\.)?zoobank\.org\//i.test(raw);
    if (!hasUrlForm) return false;
    const p = parseDirect(raw);
    return !!(p && (p.lsid || p.needsFetch));
  }

  function fetchWithTimeout(url, timeoutMs) {
    const ms = timeoutMs || 9000;
    return new Promise(function (resolve, reject) {
      let done = false;
      let timer = null;
      let controller = null;
      try { if (typeof AbortController !== 'undefined') controller = new AbortController(); } catch (e) { /* ignore */ }
      const finish = function (fn, val) {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        fn(val);
      };
      timer = setTimeout(function () {
        try { if (controller) controller.abort(); } catch (e) { /* ignore */ }
        finish(reject, new Error('timeout'));
      }, ms);
      const opts = { cache: 'no-store' };
      if (controller) opts.signal = controller.signal;
      fetch(url, opts).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text().then(function (text) {
          finish(resolve, { text: text, url: res.url || url });
        });
      }).catch(function (err) {
        finish(reject, err);
      });
    });
  }

  async function fetchTextWithFallbacks(target) {
    const errors = [];
    try {
      const direct = await fetchWithTimeout(target, 7000);
      if (extractLsidFromText(direct.text) || extractLsidFromText(direct.url)) return direct;
      errors.push('no LSID in response');
    } catch (e) {
      errors.push(e && e.message ? e.message : String(e));
    }
    for (let i = 0; i < CORS_PROXIES.length; i += 1) {
      try {
        const res = await fetchWithTimeout(CORS_PROXIES[i](target), 9000);
        if (extractLsidFromText(res.text) || extractLsidFromText(res.url)) return res;
        errors.push('proxy ' + (i + 1) + ': no LSID');
      } catch (e) {
        errors.push('proxy ' + (i + 1) + ': ' + (e && e.message ? e.message : String(e)));
      }
    }
    throw new Error(errors[errors.length - 1] || 'fetch failed');
  }

  async function resolve(value) {
    const raw = String(value === null || value === undefined ? '' : value).trim();
    if (!raw) return { lsid: '', source: 'empty' };
    const parsed = parseDirect(raw);
    if (parsed && parsed.lsid) return { lsid: parsed.lsid, source: 'parsed' };
    if (!parsed || !parsed.needsFetch) {
      throw new Error('Not a ZooBank URL');
    }
    const fetched = await fetchTextWithFallbacks(parsed.url);
    const lsid = extractLsidFromText(fetched.text) || extractLsidFromText(fetched.url);
    if (!lsid) throw new Error('No ZooBank LSID found in URL');
    return { lsid: lsid, source: 'fetched' };
  }

  window.DctmZoobank = {
    __ready: true,
    normalizeLsid: normalizeLsid,
    extractLsidFromText: extractLsidFromText,
    parseDirect: parseDirect,
    looksLikeUrl: looksLikeUrl,
    isUrlLike: isUrlLike,
    resolve: resolve
  };
})();

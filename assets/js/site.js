/* Shared Vue 3 shell: language state, header, footer, mount helper. */
(function () {
  const STORAGE_KEY = 'gts-site-lang';
  const { ref, createApp, watchEffect } = Vue;

  function detectLang() {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'zh' || q === 'en') return q;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch (e) {
      /* storage unavailable */
    }
    return 'zh';
  }

  const lang = ref(detectLang());

  function applyLang(l) {
    document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch (e) {
      /* storage unavailable */
    }
  }

  applyLang(lang.value);

  function lookup(obj, path) {
    return path.split('.').reduce(function (acc, key) {
      return acc && acc[key] !== undefined ? acc[key] : undefined;
    }, obj);
  }

  function t(key) {
    const dict = window.SITE_I18N || {};
    const value = lookup(dict[lang.value], key);
    if (value !== undefined) return value;
    const fallback = lookup(dict.zh, key);
    return fallback !== undefined ? fallback : key;
  }

  function L(zh, en) {
    return lang.value === 'en' ? en : zh;
  }

  function pick(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    return value[lang.value] !== undefined ? value[lang.value] : value.zh || '';
  }

  function setLang(next) {
    if (next !== 'zh' && next !== 'en') return;
    lang.value = next;
    applyLang(next);
  }

  const sharedMixin = {
    computed: {
      lang() {
        return lang.value;
      }
    },
    methods: {
      t: t,
      L: L,
      pick: pick,
      setLang: setLang
    }
  };

  const SiteHeader = {
    name: 'SiteHeader',
    props: {
      active: { type: String, default: '' }
    },
    data() {
      return {
        mobileOpen: false,
        scrolled: false
      };
    },
    computed: {
      worksActive() {
        return ['works', 'articles', 'software', 'projects'].indexOf(this.active) !== -1;
      }
    },
    mounted() {
      this.onScroll = () => {
        this.scrolled = window.scrollY > 8;
      };
      this.onScroll();
      window.addEventListener('scroll', this.onScroll, { passive: true });
    },
    beforeUnmount() {
      window.removeEventListener('scroll', this.onScroll);
    },
    template: `
      <header class="site-header" :class="{ 'is-scrolled': scrolled, 'is-dctm': active === 'dctm' }">
        <div class="container header-inner">
          <a class="brand" :href="active === 'dctm' ? '/dctm/index.html' : '/'" @click="mobileOpen = false">
            <span class="brand-copy">
              <span class="brand-name">{{ t('brand.name') }}</span>
              <span class="brand-sub">{{ t('brand.sub') }}</span>
            </span>
            <span class="brand-mobile-title">{{ L('中国陆贝数据库', 'China Land Mollusc Database') }}</span>
          </a>

          <nav class="site-nav" :class="{ open: mobileOpen }" aria-label="Primary navigation">
            <a class="nav-link" :class="{ active: active === 'home' }" href="/" @click="mobileOpen = false">{{ t('nav.home') }}</a>
            <a class="nav-link" :class="{ active: active === 'cv' }" href="/cv/" @click="mobileOpen = false">{{ t('nav.cv') }}</a>

            <div class="nav-drop">
              <a class="nav-link nav-parent" :class="{ active: worksActive }" href="/works/" @click="mobileOpen = false">
                {{ t('nav.works') }}
                <svg class="caret" viewBox="0 0 10 6" aria-hidden="true">
                  <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </a>
              <div class="nav-drop-panel">
                <a :class="{ active: active === 'articles' }" href="/works/articles/" @click="mobileOpen = false">{{ t('nav.articles') }}</a>
                <a :class="{ active: active === 'software' }" href="/works/software/" @click="mobileOpen = false">{{ t('nav.software') }}</a>
                <a :class="{ active: active === 'projects' }" href="/works/projects/" @click="mobileOpen = false">{{ t('nav.projects') }}</a>
              </div>
            </div>

            <a class="nav-link" :class="{ active: active === 'dctm' }" href="/dctm/" @click="mobileOpen = false">{{ t('nav.dctm') }}</a>
            <a class="nav-link" :class="{ active: active === 'zjxc' }" href="/zjxc/" @click="mobileOpen = false">{{ t('nav.zjxc') }}</a>
            <a class="nav-link" :class="{ active: active === 'biowasm' }" href="/biowasm/" @click="mobileOpen = false">{{ t('nav.biowasm') }}</a>
            <a class="nav-link" :class="{ active: active === 'yrplot' }" href="/yrplot/" @click="mobileOpen = false">{{ t('nav.yrplot') }}</a>
          </nav>

          <div class="header-tools">
            <div class="lang-switch" role="group" :aria-label="t('lang.label')">
              <button type="button" :class="{ active: lang === 'zh' }" @click="setLang('zh')" aria-label="中文">ZH</button>
              <button type="button" :class="{ active: lang === 'en' }" @click="setLang('en')" aria-label="English">EN</button>
            </div>
            <button type="button" class="menu-btn" :class="{ open: mobileOpen }" :aria-expanded="mobileOpen ? 'true' : 'false'" aria-label="Menu" @click="mobileOpen = !mobileOpen">
              <span></span>
              <span></span>
              <span></span>
            </button>
          </div>
        </div>
      </header>
    `
  };

  const SiteFooter = {
    name: 'SiteFooter',
    props: {
      license: { type: String, default: '' },
      licenseUrl: { type: String, default: '' }
    },
    template: `
      <footer class="site-footer">
        <div class="container footer-inner">
          <p v-if="license">
            © 2026 {{ t('brand.name') }} ·
            {{ L('内容采用', 'Content licensed under') }}
            <a v-if="licenseUrl" class="footer-license-link" :href="licenseUrl" target="_blank" rel="license noopener">{{ license }}</a>
            <span v-else>{{ license }}</span>
            {{ L('许可', '') }}
          </p>
          <p v-else>© 2026 {{ t('brand.name') }} · {{ t('footer.rights') }}</p>
          <p class="footer-links">
            <a class="footer-icon-link" href="https://github.com/Gipsy-The-Sheller" target="_blank" rel="noopener" aria-label="GitHub" title="GitHub">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
              <span class="sr-only">GitHub</span>
            </a>
            <a class="footer-icon-link" href="https://orcid.org/0009-0003-3855-0921" target="_blank" rel="noopener" aria-label="ORCID" title="ORCID">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C5.372 0 0 5.372 0 12s5.372 12 12 12 12-5.372 12-12S18.628 0 12 0zM7.369 4.378c.525 0 .947.431.947.947s-.422.947-.947.947a.95.95 0 0 1-.947-.947c0-.525.422-.947.947-.947zm-.722 3.038h1.444v10.041H6.647V7.416zm3.562 0h3.9c3.712 0 5.344 2.653 5.344 5.025 0 2.578-2.016 5.025-5.325 5.025h-3.92V7.416zm1.444 1.303v7.444h2.297c3.272 0 4.022-2.484 4.022-3.722 0-2.016-1.284-3.722-4.097-3.722h-2.222z"/></svg>
              <span class="sr-only">ORCID</span>
            </a>
            <span>{{ t('footer.note') }}</span>
          </p>
        </div>
      </footer>
    `
  };

  function mount(options) {
    const app = createApp(options || {});
    app.mixin(sharedMixin);
    app.component('site-header', SiteHeader);
    app.component('site-footer', SiteFooter);

    if (options && options.pageTitle) {
      const titles = options.pageTitle;
      watchEffect(() => {
        if (titles[lang.value]) document.title = titles[lang.value];
      });
    }

    app.mount('#app');
    return app;
  }

  window.Site = {
    mount: mount,
    lang: lang,
    t: t,
    L: L,
    pick: pick,
    setLang: setLang
  };
})();

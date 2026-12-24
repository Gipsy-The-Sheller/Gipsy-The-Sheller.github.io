# DCTM Android WebView app

A minimal native Android WebView shell around the existing DCTM static site.
It is **not** a rewrite: Vue 3, D3, PDF.js, the local overlay store, the
offline data layer, and the mobile portrait layout are the same web code that
runs on GitHub Pages.

## What the app does

- **Bundled offline baseline** — `scripts/build_android_assets.py` copies the
  static site (`dctm/`, `assets/`, `curation/`, canonical JSON files,
  `dctm-offline-manifest.json`, and the small auxiliary pages) into
  `app/src/main/assets/`; Gradle runs this script automatically before every
  build. The files are served through `WebViewAssetLoader` at
  `https://appassets.androidplatform.net/`, mirroring GitHub Pages paths, so
  the app opens fully offline even on first launch.
- **Local JSON + sync** — `assets/js/dctm-offline.js` stores synced datasets in
  IndexedDB (`dctm-offline/datasets`) and intercepts `fetch()` for canonical
  JSON files. The cloud source is GitHub Pages
  (`https://gipsy-the-sheller.github.io/`), driven by
  `dctm-offline-manifest.json` (per-file SHA-256 + size). Only changed files
  are downloaded; every file is verified before the snapshot is swapped.
  Sync runs on app foreground (`onResume`), when the network changes while in
  the foreground, and manually from the floating “同步” panel. The panel has
  “auto-check in foreground” and “Wi-Fi only auto-sync” options (default on;
  manual sync works on any network). A service worker is unnecessary because
  the app shell and baseline data are bundled in the APK.
- **Maintenance** — `/dctm/maintain/` is adapted for phone portrait with bottom
  tabs (`阅读 / 文献 / 分类 / 样本 / 分子`), a selection dock, large field
  `+ / r` actions, and a file picker for local PDF/XML upload. Drafts are saved
  in the shared local overlay store, exactly like on the web.
- **Share overlay JSON** — the “分享 / 导出 overlay JSON” buttons in the main
  curation UI and immersive maintenance call `DctmAndroid.shareJson(...)`.
  The bridge writes the JSON to `cache/share/`, exposes it through
  `FileProvider`, and opens Android's system share chooser (`ACTION_SEND`,
  `*/*`) so QQ, WeChat, email, or any installed app can send it. Without the
  bridge, the web falls back to the Web Share API / normal download.
- **External links** — links to other hosts (MolluscaBase, DOI, ZooBank, mailto
  etc.) open in the system browser / mail app; local app links stay in the
  WebView. Hardware Back navigates WebView history first.

## Build

Requirements: JDK 17+ (tested with JDK 24), Android SDK with
`platforms;android-36` and `build-tools;36.0.0`, Python 3 on `PATH`.

```bash
cd android
./gradlew assembleDebug          # Windows: gradlew.bat assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk` (~5–6 MB). The
`syncWebAssets` Gradle task runs `python scripts/build_android_assets.py` first.

If the SDK is not in `ANDROID_HOME`, create `android/local.properties`
(ignored by git):

```properties
sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk
```

Install on a phone (USB debugging) or copy the APK to the phone:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The debug APK is signed with the standard Android debug key and is fine for
personal sideloading. For a release build, configure your own
`signingConfigs` keystore in `android/app/build.gradle` (not committed).

## Notes

- `minSdk 26`, `targetSdk 34`, `compileSdk 36`. Programmatic UI; no XML layouts.
- App origin is `https://appassets.androidplatform.net/`; IndexedDB/localStorage
  persist under that origin in the app's WebView data directory.
- The JS bridge is added before page load:
  `DctmAndroid.isNativeApp()`, `getNetworkType()` (`wifi` / `cellular` /
  `ethernet` / `none` / `other`), `getAppVersion()`, and
  `shareJson(filename, json)`.
- Updating UI code requires rebuilding the APK (static assets are bundled).
  Updating canonical data only requires a sync from GitHub Pages once the
  `Update DCTM overview` workflow has refreshed `dctm-offline-manifest.json`.
- External images and PDF URLs still require network or a locally picked file;
  they are not part of the offline JSON snapshot.

## App UI shell — top bar, bottom navigation, Me page & PDF library

- **Top bar (mobile portrait)** — DCTM pages show only `中国陆贝数据库` (or
  `China Land Mollusc Database` in EN) and the `ZH / EN` language switch; the
  hamburger menu and personal-site navigation are hidden on phones. Immersive
  maintenance shows the same title + language switch (plus a back arrow); the
  overlay share action lives in the “我的” page.
- **Bottom navigation** — `浏览` (main DCTM database page) and `我的`
  (`/dctm/me/`) appear as a fixed bottom tab bar on phone portrait.
- **我的 → 本机更改** — reads the shared local overlay store
  (`dctm-overlay-store.js`) and renders a mobile merge-diff view: one card per
  changed record, and for each changed item the old value on top with a red
  `−` line and the new value below with a green `+` line (field edits, review
  decisions/notes, verification state, new-record fields, deletions). Filter
  chips by change type and a “分享 / 导出 JSON” button are included.
- **我的 → PDF 文献** — local PDF library stored in the app's private data
  directory (`filesDir/pdfs/`, metadata in `index.json`, accessed through the
  `DctmAndroid` bridge: `listPdfs`, `importPdfBase64`, `readPdfBase64`,
  `deletePdf`, `renamePdf`, `consumePendingOpenPdf`). The page supports adding
  PDFs via the system file picker, renaming (custom dialog), removing, and
  opening a PDF directly in immersive maintenance (`?pdf=<id>`, which loads the
  viewer on mobile and selects the PDF in the reader library picker).
- **Opening PDFs with the app** — the activity accepts `ACTION_VIEW`
  (`content://` / `file://` `application/pdf`) and `ACTION_SEND` with
  `application/pdf`. The incoming file is copied into `filesDir/pdfs/` and the
  app opens “我的” focused on the new PDF. PDFs uploaded in immersive
  maintenance are also copied into the library (deduplicated by filename +
  size).
- **Browser fallback** — without the native bridge, `dctm-pdf-library.js`
  stores PDFs in IndexedDB (`dctm-pdf-library`), so the same UI works in a
  desktop/mobile browser during development.
- **App icon** — the launcher icon uses the DCTM circular logo with the outer
  white background removed (interior white kept): adaptive icon foreground
  `res/drawable-xxxhdpi/ic_launcher_foreground.png` with transparent
  background, plus transparent legacy `res/mipmap-xxxhdpi/ic_launcher*.png`.

## Updates: sync fallback, sorting, center “+”, shared profile & ZooBank helper

- **Sync when manifest is missing** — if GitHub Pages returns 404 for
  `dctm-offline-manifest.json` (e.g. before the workflow/push publishes it),
  `dctm-offline.js` falls back to directly downloading the fixed canonical
  dataset list from GitHub Pages, comparing SHA-256 hashes locally, and
  atomically updating the IndexedDB snapshot. Once the manifest is available
  the normal hash-verified manifest path is used again.
- **Sorting** — the main DCTM literature / taxonomy tabs and the immersive
  maintenance literature selector / taxonomy list can be sorted by time
  (newest/oldest) or lexicographically (A→Z / Z→A). Literature uses publication
  year/title; taxonomy uses its linked literature year/display name.
- **Center “+” button** — the mobile bottom bar has a raised circular `+`
  button with a rotating icon and staggered action sheet animation:
  `添加条目` opens the create-entry modal (works from browse/search/me pages) and
  `添加文献` picks PDF file(s), copies them into the local PDF library, and opens
  “我的” focused on the new item.
- **“我的” profile & collapsible panels** — both panels (“本机更改”, “PDF 文献”)
  can be collapsed/expanded and remember their state. A top personal-info panel
  stores nickname and ORCID in the shared local profile (`dctm-profile.js`,
  IndexedDB `dctm-curation/kv/profile` + localStorage mirror), bidirectionally
  synced with the main curation submit modal and used for `reviewer` fields
  (`name`, `contact`, `orcid`) in exported overlay JSON from all pages.
- **ZooBank URL → LSID** — pasting a ZooBank URL into `zoobank` fields (main
  create/edit forms and immersive maintenance) resolves it to
  `urn:lsid:zoobank.org:<type>:<uuid>` automatically
  (`assets/js/dctm-zoobank.js`). `References/<uuid>` → `pub`,
  `NomenclaturalActs/<uuid>` → `act`, `Authors/<uuid>` → `author`, and generic
  links are fetched (with CORS-proxy fallbacks) to extract the LSID.
- **Roadmap TODO** — semantic versioning, GitHub Releases, and automatic push
  mirroring to Gitee are not implemented yet.

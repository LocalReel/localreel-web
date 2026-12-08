# localreel-web

The LocalReel web UI: React 18 + TypeScript + Vite, served by the
`localreel-core` server under `/api/v1`.

Component version: **0.5.8** (release preparation). This update repairs player
lifecycle and cross-item resume, fences stale cache responses, and improves
keyboard/focus and playback-error handling. Release checks include lint,
application/test type checking, and isolated Watch/HLS browser regressions.

## What it is

The same build serves two surfaces. **Consumer web** is Home, Library, Show,
Watch, Reels and device settings. **Admin console** is `/admin` and its sub-pages
plus the top-level plugin manager (`/plugins`); it is role-gated on the server
and opens by default in the desktop shell. Both are embedded into the server as
one static `dist/`; the product route table is documented in the LocalReel
product repository (`docs/surfaces.md`).

- **Home** (`/`) — continue watching, shows, recently added.
- **Library** (`/library`) — every file, searchable and filterable, plus a
  **Series** view: a poster grid of shows with episode counts and built-in
  *All / Watching / Finished* categories. A category plugin can append its
  collections to the same chip row.
- **Show** (`/show/:id`) — the episodes the scanner grouped under one folder,
  with a single "continue" action.
- **Watch** (`/watch/:id`) — the player, with audio tracks, HLS repackaging,
  progress-bar previews, resume, and the share dialog.
- **Reels** (`/reels`) — a vertical, snap-scrolling feed ranked by the server.
- **Settings** (`/settings`) — playback, appearance and the account for this
  browser, in a mobile-first list; includes an HLS-compatible playback mode for
  phone browsers that take over the native video player.
- **Plugins** (`/plugins`, `/plugins/:id`) — a top-level **administrator**
  module, not a console tab: installed packages with the icon their manifest
  declares, capabilities per version (requested / granted / forbidden), secret
  handles, host-owned schedules with revoke, logs, storage usage, the package
  audit and the verification chain with its signed chain head. Enabling or
  disabling persists to `localreel.toml`. **Uninstall** stops the plugin,
  removes its config entry and deletes the package the server installed (a
  package outside the install root is left on disk). Viewers never see this
  module.
- **Shared item** (`/s/:token`) — the one page rendered **outside** the sign-in
  gate, because the people opening a share link do not have an account here. It
  talks to one endpoint and plays one file.
- **Console** (`/admin` and nine sub-pages) — health, sources, accounts and
  sessions, jobs, scans, cache, backup, audit and settings.
- **First run / sign-in** — a gate in front of every page except `/s/:token`.

Routing is a small history router (`src/app/match.ts` + `router.tsx`); the
server answers any unmatched HTML path with the shell, so every URL survives a
reload and can be shared.

## Two runtime dependencies, on purpose

`react`, `react-dom` and a lazily imported `hls.js`. There is no router
package, no query library and no component framework: the router is ~150 lines
of pure matching code, the query cache is ~180 lines with dedupe and prefix
invalidation, and the component primitives are in `src/ui/`. Everything that is
a pure function has a `node --test` suite, which keeps the tests free of a DOM.

## Design system

The palette, the type scale and the themes are **not defined in this
repository**. They live in `localreel-design` (DTCG JSON → generated CSS), and
this repo vendors the generator's output:

```
vendor/design/
  css/tokens.css      the palette: primitives → semantic names → themes
  css/tailwind.css    @theme inline: those tokens under shadcn's names
  css/fonts.css       the @font-face declarations
  css/*.woff2         the faces themselves (SIL OFL 1.1)
  native/tokens.ts    the same values as data, for the phone
  manifest.json       sha256 per file, plus the token hash
```

To update it — after any change in `localreel-design`:

```powershell
cd ..\localreel-design; node build.mjs
cd ..\localreel-web
Copy-Item ..\localreel-design\dist\* vendor\design\ -Recurse -Force
npm run check:design   # proves every file matches the manifest
```

`npm run check:design` runs in CI, and it also resolves every `url()` in
`fonts.css` and fails on a missing or truncated face — a missing font would
otherwise fail silently, as the wordmark falling back to a sans face.

- Components never contain a hex colour, a pixel font size or a magic radius;
  they read `var(--token)` or a Tailwind class mapped onto one.
- **Default theme** is dark ("screening room", tungsten accent). A light theme
  and three alternative accents exist as token overrides; the console's
  Settings page switches between them and the choice is stored in this browser
  (`localStorage["localreel.ui"]`).
- **Type**: Newsreader for Latin display, IBM Plex Sans for UI, IBM Plex Mono
  for server-owned strings. All three are self-hosted (SIL OFL 1.1) because the
  server's CSP is `font-src 'self'`. CJK glyphs fall through to an explicit
  `Noto Sans SC / PingFang SC / Microsoft YaHei` stack.
- **Density** is a data attribute (`comfortable` / `compact`); the console uses
  it to tighten tables without changing the browsing surfaces.
- **Layer order** is declared once in `src/styles/tailwind.css`
  (`@layer theme, base, components, utilities`). Preflight is off: this UI
  brings its own base rules, and a reset would fight them.

## Bilingual

Every string lives in `src/i18n/dict.en.ts` (the source of truth) and
`src/i18n/dict.zh.ts`. `TranslationKey` is derived from the English dictionary,
so a missing key fails `tsc`; `src/i18n/i18n.test.ts` additionally checks key
sets, placeholder sets and empty values at runtime.

## Develop

Start the API server first (isolated from an installed release: port 3101, data
in `.dev-data/`):

```powershell
cd ..\localreel-core
.\scripts\dev.ps1
```

Then:

```powershell
npm install
npm run dev
```

Vite proxies `/api`, `/thumbnails`, `/transcodes`, `/previews`, `/posters` and
`/hls` to the server on 3101. Set `VITE_API_TARGET` to point elsewhere.

## Build and test

Use Node.js 22.13+ on the 22.x line, or Node.js 24+. See
[isolated test setup and dependency-audit notes](scripts/TESTING.md).

```powershell
npm run lint
npm run typecheck
npm run typecheck:test
npm run build          # tsc (strict) + vite build -> dist/
npm test               # router, cache, i18n, feed, format, preview, resume, text
npm run check:design   # vendored tokens and faces match localreel-design's manifest
npm run test:browser   # headless Chrome resume smoke against a mock API
npm run test:watch     # conditional mount, progress, media switch, focus and errors
npm run test:hls       # isolated hls.js/MSE fixture; requires ffmpeg
npm run test:a11y      # axe on five surfaces, keyboard traversal, reduced motion
```

`dist/` is the build-time input the server embeds into its binary, so it must
exist before `cargo build` in `localreel-core`.

## Accessibility

Every control is a real button or link, the focus ring is one global
`:focus-visible` treatment, dialogs trap focus and return it, the console has a
skip link, dialogs use `aria-modal`, tabs implement the arrow-key contract, and
every colour pair in the default and light themes was measured against WCAG AA
(text ≥ 4.5:1, large text ≥ 3:1).

## Where this fits

This repository is a **component**: it produces static assets. Installers,
downloads and the composed product live in the
[`LocalReel`](https://github.com/LocalReel/LocalReel) product repository.

## License

Apache-2.0 — see [LICENSE](LICENSE). Copyright 2026 LocalReel contributors.
Bundled typefaces are licensed under the SIL Open Font License; the licence files
travel with the faces in `localreel-design/fonts/OFL-*.txt`.

---

## 简体中文

LocalReel 的 Web 界面：React 18 + TypeScript + Vite，由 `localreel-core` 服务器
在 `/api/v1` 上提供。

组件版本：**0.5.8**（发布准备中）。本次修复播放器生命周期与跨集续播、缓存旧请求
覆盖、键盘与焦点交互及播放错误反馈；发布门禁包含 lint、应用与测试类型检查，以及
隔离的 Watch/HLS 浏览器回归。

- **首页**（`/`）：接着看、作品、最近入库。
- **媒体库**（`/library`）：按文件列出全部条目，可搜索、可筛选；新增**短剧**视图，
  以海报网格列出剧集、集数与观看进度，内置「全部 / 在追 / 已看完」分类。分类插件
  可以把它的集合追加到同一排分类标签里。
- **作品**（`/show/:id`）：同一目录下被归并的剧集，附一个"继续播放"动作。
- **播放**（`/watch/:id`）：音轨、HLS 重封装、进度条预览、续播，以及分享对话框。
- **短视频**（`/reels`）：服务端排好序的竖向流。
- **插件**（`/plugins`、`/plugins/:id`）：一级**管理员**模块，不再是控制台的一个标签页；
  列出已安装的包与清单声明的图标、按版本授权的能力（申请 / 已授予 / 禁止）、密钥句柄、
  由宿主维护的定时任务（可撤销）、日志、插件存储用量、包审计，以及验证链与其签名链头。
  启用/停用会写回 `localreel.toml`，重启后仍然生效。观看者看不到这个模块。
- **分享页**（`/s/:token`）：唯一渲染在登录门**之外**的页面——打开分享链接的人
  在这台服务器上没有账户。它只问一个接口、只播一个文件。
- **管理**（`/admin` 及九个子页）：运行状态、来源、账户与会话、任务、扫描、缓存、
  备份、审计与设置。
- **首次设置 / 登录**：除 `/s/:token` 之外所有页面之前的一道门。

导航使用自带的 history 路由；服务端对任何未匹配的 HTML 路径返回同一个壳，
因此每个地址都能刷新、能分享。

## 只有两个运行时依赖

`react`、`react-dom`，以及按需 `import()` 的 `hls.js`。没有路由库、没有查询库、
没有组件框架：路由是约 150 行纯匹配函数，查询缓存约 180 行（去重 + 前缀失效），
组件原语在 `src/ui/`。所有纯函数都有 `node --test` 用例，测试不依赖 DOM。

## 设计系统

调色板、字号与主题**不在本仓库定义**。它们在 `localreel-design`（DTCG JSON →
生成的 CSS），本仓库只 vendor 生成物：

```
vendor/design/
  css/tokens.css      调色板：原始层 → 语义层 → 主题层
  css/tailwind.css    @theme inline：这些令牌在 shadcn 名下的别名
  css/fonts.css       @font-face 声明
  css/*.woff2         字体文件（SIL OFL 1.1）
  native/tokens.ts    同样的值，给手机端用
  manifest.json       逐文件 sha256 + 令牌哈希
```

`localreel-design` 改动之后的更新方式：

```powershell
cd ..\localreel-design; node build.mjs
cd ..\localreel-web
Copy-Item ..\localreel-design\dist\* vendor\design\ -Recurse -Force
npm run check:design   # 逐文件比对 manifest
```

`npm run check:design` 在 CI 里跑，并且会解析 `fonts.css` 里每个 `url()`——
缺字体不会让构建失败，只会让字标悄悄回退成无衬线，所以这里显式检查。

- 组件里不出现色值、像素字号或随手写的圆角，只读 `var(--token)` 或映射到它的
  Tailwind 类。
- 默认是深色（"放映室"，钨丝强调色）；另有浅色主题与三种备选强调色，都是令牌
  覆盖。控制台「设置 → 外观」可切换，选择存在本浏览器。
- 字体：拉丁标题 Newsreader、界面 IBM Plex Sans、服务端字符串 IBM Plex Mono，
  全部自托管（SIL OFL 1.1），因为服务端 CSP 是 `font-src 'self'`。中日韩字形
  落到显式的 `Noto Sans SC / PingFang SC / Microsoft YaHei` 栈。
- 密度是 data 属性（舒适 / 紧凑），只影响控制台的表格。
- 层级顺序只在 `src/styles/tailwind.css` 声明一次
  （`@layer theme, base, components, utilities`）。Preflight 关闭：这套界面自带
  base 规则，重置会和它打架。

## 双语

所有文案在 `src/i18n/dict.en.ts`（事实来源）与 `dict.zh.ts`。`TranslationKey` 由
英文字典推导，缺键直接编译失败；`i18n.test.ts` 另外校验键集、占位符集合与空值。

## 开发与构建

使用 Node.js 22.13+（22.x）或 24+；执行 `npm run lint`、`npm run typecheck`、
`npm run typecheck:test` 检查代码与测试。浏览器回归和依赖审计注意事项见
[测试说明](scripts/TESTING.md)。

先在 `localreel-core` 运行 `.\scripts\dev.ps1`（端口 3101），再在本仓库执行
`npm install` 与 `npm run dev`。构建与测试：`npm run build`、`npm test`、
`npm run test:browser`。

`dist/` 是服务端编译期嵌入的输入，因此必须在 `cargo build` 之前生成。

## 无障碍

控件都是真实的 button / link；焦点样式统一为全局 `:focus-visible`；对话框会锁住
焦点并在关闭后归还；控制台有跳转链接；标签页实现方向键约定；默认主题与浅色主题
的配色都按 WCAG AA 实测（正文 ≥ 4.5:1，大字 ≥ 3:1）。

本仓库是组件，产物（安装包、下载）在产品仓库
[`LocalReel`](https://github.com/LocalReel/LocalReel)。

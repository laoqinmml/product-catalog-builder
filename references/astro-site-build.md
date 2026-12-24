# 静态站用 Astro 构建：从字符串模板迁到真正的组件站

图册站做到网站阶段，常见有两种做法：拿一个 `render.mjs` 里的大模板字符串拼出整页 HTML，再用 `node build.mjs` 写成 `dist/`；或者用 Astro 这样的静态站框架。这一篇讲后者——而且讲的是**真迁**，不是给旧渲染器套一层 Astro 壳。

## 一、先分清："套壳" 不是重构

把旧的 `renderXxx()` 原样塞进 `.astro`：

```astro
---
import { getRenderer } from "../lib/site-renderer.mjs";
const html = getRenderer().home();
---
<Fragment set:html={html} />
```

这确实能 `astro build`、能出 dist，但页面模板还是字符串，和 Astro 没有关系。判断标准很简单：

- `.astro` 文件里是不是真的写了 HTML 标记和表达式（`{products.map(p => <ProductCard p={p} />)}`）？
- 有没有 `src/layouts/Layout.astro`、`src/components/*.astro` 这样可复用的结构？
- 构建产物里有没有 Astro 自己的东西（`/_astro/` 资源、`data-astro-cid-*`）？

只是 `set:html` 整个文档的话，输出的 HTML 和旧版逐字节相同——这时候 "是不是 Astro" 在外表上完全看不出来。

## 二、真正的目录结构

```
src/
  layouts/Layout.astro       <html>/<head>/JSON-LD/nav/footer/consent + <slot/>
  components/                Nav Footer Hero QuoteForm ProductCard ProductImage Img Pic Arrow …
  pages/index.astro          首页：<Layout><Hero /><RangeSection />…</Layout>
  pages/products/index.astro
  pages/products/[slug].astro   getStaticPaths() 生成 21 个产品页
  pages/about.astro contact.astro privacy.astro terms.astro thank-you.astro 404.astro
  pages/sitemap.xml.ts  llms.txt.ts   端点（Return new Response(...)）
  lib/site.mjs               数据 + 图片 srcset 计算
  lib/sanity-content.mjs     构建时 CMS 覆盖（可选）
  styles/site.css  styles/fonts.css
  scripts/app.js
astro.config.mjs
```

`astro.config.mjs` 要点（静态站）：

```js
export default defineConfig({
  site: "https://example.com",
  output: "static",
  outDir: "./dist",
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "never" },
  compressHTML: false,        // 想和旧输出对比时关掉
  devToolbar: { enabled: false },
});
```

## 三、CSS 和 JS 要交给 Astro/Vite 管线

### 错误做法（内联，留不下任何 Astro 指纹）

```astro
<style set:html={fs.readFileSync("public/styles.css", "utf8")}></style>
<script is:inline src="/app.js?v=hash" defer></script>
```

每页 HTML 都带一份完整 CSS，只有手写的 generator meta 一条痕迹，Cloudflare/第三方检测（BuiltWith）看不出是 Astro。

### 正确做法

**Layout.astro 的 frontmatter 直接 import：**

```astro
---
import "../styles/fonts.css";
import "../styles/site.css";
---
```

**脚本用相对路径的 `<script src>`（Astro 会打包成 module）：**

```astro
<script src="../scripts/app.js"></script>
```

`astro build` 的输出会自动出现：

```
dist/_astro/Layout.<hash>.css      合并 + 压缩后的 CSS
dist/_astro/Layout...<hash>.js     type="module" 的打包脚本
```

页面 HTML 里只留 `<link rel="stylesheet" href="/_astro/Layout.<hash>.css">`。**注意：** 全局 import 的 CSS 不会产生 `data-astro-cid-*`，那是 `.astro` 里写 `<style>` 才有的 scoped 样式标记。

**给 `/_astro/*` 设长缓存（`public/_headers`）：**

```
/_astro/*
  Cache-Control: public, max-age=31536000, immutable
```

文件名带内容哈希，所以可 immutable；HTML 保持 `max-age=0, must-revalidate`。改 `app.js`、`styles.css` 后哈希变化，URL 自动失效旧缓存。

### 内联 vs 外链：实测怎么选

一个 34 页的 B2B 站（首页）实测：

| | 内联 CSS | Astro 外链 CSS |
|---|---|---|
| HTML 原始 | 102.4 KB | 57.7 KB |
| HTML Brotli | 16.1 KB（CSS 占 6.7 KB） | 9.5 KB |
| CSS 文件 | — | 34 KB 原始 / ~5.8 KB Brotli（Vite 压缩 + 合并） |
| 首次访问 | 少一个阻塞请求 | 多一个 `<link>` 往返（约 100–300ms） |
| 翻第二页 | 再传 16 KB HTML | 9.5 KB HTML，CSS 命中缓存 |
| CSS 能否跨页共享 | 不能 | 能（`immutable`） |

结论：**多页站 / 有回访 → 外链更好**；只有单页落地页才值得内联。真实站上 CSS 只占首页总传输（168 KB）的 4%——字体 83 KB、图片 60 KB 才是大头，先优化它们。首次访问多出的 RTT 可用 `<link rel="preload" as="style">` 缓解。

### 检测器怎么认出 Astro

- `/ _astro/` 资源路径（有 CSS/JS 管线才有）
- `data-astro-cid-*` 属性（用了 scoped `<style>` 才有）
- `<astro-island>`（用了客户端 islands 才有）
- `<meta name="generator" content="Astro vX.Y.Z">`

前三个不是手加的。手写 `<head>` 的 Layout 不会自动有 generator meta，想留就手动加一行。第三方报告（BuiltWith 等）是定时快照：报告页会写 `Last technology detected on …`，先看日期再判断，别拿旧数据当证据。

## 四、迁移步骤（可以照着做）

1. **备份** `src/`、`public/styles.css`、`public/app.js`、`public/_headers` → `backups/before-astro-YYYYMMDD/`
2. `npm i -D astro`
3. 建 `Layout.astro`（head/JSON-LD/nav/footer/consent/analytics），把旧 `layout()` 的 `<head>` 逐项搬过来
4. 建 `components/`：Nav、Footer、Hero、QuoteForm、ProductCard、图片组件（`Img.astro` 负责 srcset/sizes，`Pic.astro` 包一层）
5. `src/pages/` 建路由；产品页 `[slug].astro` 用 `getStaticPaths()`；`sitemap.xml.ts`、`llms.txt.ts` 用端点
6. 删掉 `public/` 里的 `styles.css`、`fonts.css`、`app.js`；把 CSS/JS 放进 `src/styles/`、`src/scripts/`，按上一节 import
7. 旧 `src/build.mjs` / `src/render.mjs` 归档到 `backups/`，删掉 `build:legacy` 脚本
8. `package.json`：`"build": "astro build && node tools/astro-postbuild.mjs"`（postbuild 写 `_worker.js`、复制 `/cms`）
9. 跑验证（下一节）再部署

## 五、迁移后必须做的验证

```powershell
npm run build
npm run check                     # 链接 / alt / h1 / title
node tools/compare-astro-components.mjs "$env:TEMP\legacy-dist"   # 文字 + 链接对比
node tools/diff-structural.mjs "$env:TEMP\legacy-dist"           # 结构对比
```

- **文字对比**：去掉标签后逐页比较（34/34 应 0 差异）
- **结构对比**：归一化 `/>` vs `>...</>`, `&quot;`, 空白后再比（应 34/34 相同）
- **线上 equals dist**：`fetch(live) === fs.readFileSync(dist/…)` 证明线上就是 Astro 产物
- **运行时**：同意条能出现/点 Accept 生效、WhatsApp 文案被 JS 改写、hover 产品菜单能弹出、表单 label 正确、无 pageerror

## 六、踩过的坑

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `Cannot read properties of undefined (reading 'cwd')` | content 里导出了名为 `process` 的数组，解构后遮蔽了 Node 的全局 `process` | 改名 `processSteps` |
| `ENOENT ... supplier-dimensions.json` | Vite 把 `new URL('./x.json', import.meta.url)` 当静态资源重写 | 改成 `path.join(process.cwd(), 'src', 'x.json')` |
| 检测器看不到 Astro | CSS 用 `<style set:html>` 内联、JS 用 `is:inline` | 走 Astro 的 CSS/JS 管线（见上） |
| 渲染输出和旧版一字不差 | 只做了 `<Fragment set:html={renderer.home()} />` | 重写为真正的组件（见第一节） |
| 线上响应还带旧的 `x-vorlix-content` | worker 仍在做运行时 CMS 重渲染 | 去掉 worker 里的 CMS 分支，改为构建时读取 CMS |

## 七、CMS 从运行时改到构建时

旧的 `_worker.js` 会在每个请求里用 `render.mjs` + Sanity 数据重新渲染页面（响应头 `x-vorlix-content: sanity`）。页面变成 Astro 静态文件后，改成构建时拉一次：

- `src/lib/sanity-content.mjs`：`loadContent(base)` → fetch published 文档 → 按字段校验覆盖 `content.mjs`；失败就退回本地内容
- `site.mjs` 顶层 `const content = await loadContent(baseContent)`（ESM 顶层 await，Vite 支持）
- worker 只留 `/api/rfq` 和 `/admin/*`；其它交给 `env.ASSETS.fetch(request)`
- 代价：CMS 里发布后要重新 `npm run build` 才生效（也可以接 Sanity webhook → Pages deploy hook 自动重建）
- 本地 build 如果在国内网络，`fetch` 需要 `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY=http://127.0.0.1:10808`（Node 22 支持）

## 八、验收清单

- [ ] `src/pages/*.astro` 里是真正的 Astro 标记，没有 `<Fragment set:html={整页HTML}>`
- [ ] `dist/_astro/` 有 CSS 和 JS，页面用 `<link rel=stylesheet>` + `<script type=module>`
- [ ] HTML 里没有大段 `<style>` 内联（`<style` 计数 = 0）
- [ ] `_headers` 里 `/_astro/*` 是 `max-age=31536000, immutable`
- [ ] `<meta name="generator" content="Astro v…">` 存在（手写 head 时要自己加）
- [ ] 文字对比 0 差异、结构对比 34/34、`npm run check` all clean
- [ ] 线上 HTML === `dist` 里的文件
- [ ] 运行时：同意条、WhatsApp 文案改写、hover 菜单、表单字段都正常，无 console error
- [ ] 不再有 `x-vorlix-content: sanity`（如果 CMS 已迁到构建时）

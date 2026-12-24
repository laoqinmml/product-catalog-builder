# 步骤 6：质检

目标：在交付之前，用脚本 + 肉眼双重确认「页数、页码、素材引用、PDF 图片体积」都对得上。产物是一份照得出的验收结论。

## 输入是什么

完整的 `root/`：`pages/`、`assets/`、`assets-print/`、合并 HTML、`输出/<名称>.pdf`。

## 脚本自检

```powershell
# 一致性：页数、页码、素材引用、合并 HTML
python "$skill\scripts\check_pages.py" --root $root

# PDF 内嵌图片体积表
python "$skill\scripts\inspect_pdf_images.py" "$root\输出\<名称>.pdf"
```

`check_pages.py` 查这些，任何一条不过就打印 `PROBLEMS:` 并以退出码 1 结束：

- `pages/` 文件名编号连续，无缺号无重号
- 每页 `<span class="pn">N</span>` 与文件名前两位一致（跳过 `01-cover.html` 与 `*back-cover.html`）
- 页面里 `src="../assets/..."` 的每个文件真实存在
- `render.cjs` 清单、`LABELS` 与 `pages/` 目录三处一致
- 合并 HTML 的 `<section class="sheet">` 数 = 页数
- 合并 HTML 里 `src="assets/..."` 的每个文件真实存在

期望输出：`pages: N  sheets: M` 然后 `all consistent`。

`inspect_pdf_images.py` 打印 `unique images: N   streams total: X MB` 和体积前 20 的图。正常单图几百 KB 级；出现几 MB 的说明那张图没走 `assets-print/`。

## 肉眼验收

脚本查不出「好不好看」，这部分必须人看：

- 逐页 PNG 或直接在 PDF 里翻，看错位、糊图、裁切、空白页。
- PDF 里搜一个正文词，能搜到 = 文字是矢量不是截图。
- 封面、章节页的黑色渐变没有条带。
- 产品图的底色统一（白 / 藏青），抠图边缘没有白边或灰边。

## 验收清单（交付前必须全过）

- [ ] `check_pages.py` 输出 `all consistent`。
- [ ] PDF 文字可以选中、可以搜索。
- [ ] `inspect_pdf_images.py` 里没有异常大图（没有几 MB 的单图）。
- [ ] 合并 HTML 的 `<section class="sheet">` 数量 = 页数 = 最后页码。
- [ ] 全文没有禁忌词：`FDA approved`、`cheapest`、`best in the world`；ISO 9001 没被写成产品认证。
- [ ] 逐页肉眼过一遍，无错位、糊图、裁切、多余空白页。
- [ ] 页脚联系方式、品牌名正确。
- [ ] 硬事实（成立日期、证书编号、产能、认证）与来源一致。

## 素材要上网页时，额外过这几条

- [ ] `public/images` 里没有 `.png` / `.jpg` 漏网（`og:image` 与 `apple-touch-icon` 除外）。
- [ ] 单张产品图 < 120 KB，首页图片合计 < 1 MB。
- [ ] 透明底的图仍然保留 alpha（转成了 WebP，没有硬压成白底 JPG）。
- [ ] 页面上引用的图片路径全部返回 200，没有 404 的旧文件名。
- [ ] 换图后链接带内容哈希或改过文件名，长缓存不会让访客看到旧图。

## 上线后（GA4 与收录）

- [ ] GA4 的 `gcs` 参数自查过：未同意 `G100`、同意后 `G101`，不是一开始就 granted。
- [ ] `grep -r "G-" dist | wc -l` 等于页面数，没有漏埋的页面。
- [ ] 同意条点了「接受」会写 `_ga`，点「拒绝」不上报，刷新后不再弹。
- [ ] sitemap 里的域名是正式域名，不是模板占位。
- [ ] Search Console 显示「已成功验证」，站点地图状态为「成功」。
- [ ] `site:域名` 24–48 小时后能搜到自己。

## 表单与后台

- [ ] 表单不是纯 `mailto:`：提交后 `POST /api/rfq` 返回 200，且 D1 里能查到这一条。
- [ ] `mail_status` 是 `sent`；出现 `skipped` 说明 Resend key 或收件人没读到，`error:4xx` 去看 Resend 报错。
- [ ] 域名有 MX，`sales@` 真能收信（Resend 只负责发，不负责收）。
- [ ] 蜜罐字段填了内容会返回 200 但不落库；同 IP 一小时内超限返回 429。
- [ ] 接口故意打挂时，前端会退回 `mailto:` 并提示，线索不丢。
- [ ] `/admin/leads` 未登录只出密码页，错密码有提示，对密码能出列表。
- [ ] 后台页面带完整 HTML 外壳（不是裸 `<table>`），`noindex` 生效，robots 有 `Disallow: /admin`。
- [ ] CSV 导出行数 = 线索数 + 1，表头字段齐全。
- [ ] 测试线索已从 D1 删除，真实数据里没有 `@example.com`。

## 广告归因与联系方式

- [ ] 带 `?utm_source=…&fbclid=…` 打开落地页，再走到别的页面提交，D1 里 `utm_source / utm_medium / utm_campaign / click_id` 都有值。
- [ ] 后台 Source 列能看到页面路径和 `facebook / cpc / 系列名`，CSV 里五列都在。
- [ ] WhatsApp 预填文案带当前页地址；换了页面（含不在导航里的页面）地址跟着变。
- [ ] 静态 HTML 里的 `wa.me` 链接是干净地址，没把 `?text=` 写死进去。
- [ ] `tel:` 链接无空格，`wa.me` 与 `tel:` 用同一串号码，页面上没有残留旧号码。

## 邮件送达

- [ ] 根域有 MX，且真的收到测试信（`bounced` 时看 `diagnosticCode`，`550 User not found` = 邮箱没建）
- [ ] 根域 SPF 只有一条、`-all` 结尾；发信服务商的 DKIM 解析出来是完整公钥
- [ ] `_dmarc` 存在，`p=none` 起步，`rua` 指向真实存在的邮箱
- [ ] 提交一次后，库里 `mail_status` 和 `receipt_status` 都是 `sent`
- [ ] 通知邮件 `reply_to` = 访客邮箱；回执 `reply_to` = 销售邮箱
- [ ] 用真实邮箱走一遍：两封都收到，点「回复」指向正确的人

## 转化页（thank-you）

- [ ] 表单提交成功后地址变成 `/thank-you/?ref=<id>`，页面上显示的编号和后台一致
- [ ] 转化页有 `noindex`，不在 sitemap 里，导航和页脚没有任何入口链接
- [ ] 直接打开 `/thank-you/`（不带参数）也正常显示，不是空白或报错
- [ ] 转化事件只在这个页面触发，刷新不会重复计数（GA4 里 `generate_lead` 数量 = 提交数）
- [ ] `grep -r 'href="/thank-you/"' dist --include=*.html` 只在转化页自身命中 canonical / og:url
- [ ] 隐私政策里关于表单的段落和实际实现一致（是否落库、是否发信、保留多久）
- [ ] 转化页在描述下方有一句「想更快联系就用这两个」，并给出可点的邮箱和 WhatsApp（带 ↗ 样式）

## 表单字段

- [ ] 只有姓名 / 工作邮箱 / 公司 / 留言，没有"数量分级"之类的多余下拉
- [ ] 邮箱和留言的标签右上角有星号，留言的提示写在括号里
- [ ] 留言留空也能提交成功（前端不拦、后端不报 422），回执里对应那行自动省略
- [ ] 页面上没有"公司详情见报价单"这类占位话术，也没有只留标题的空区块

- [ ] 发一封带 SEO 话术的测试提交：接口返回 200、status=spam、不发邮件，后台默认列表看不到，?spam=1 能看到判断依据

## Astro 站点

- [ ] `src/pages/*.astro` 是真 Astro 标记，不是 `<Fragment set:html={整页字符串}>`
- [ ] `dist/_astro/` 有带 hash 的 CSS 和 JS；页面通过 `<link rel="stylesheet">` + `<script type="module">` 引用
- [ ] HTML 里没有内联 `<style>` 了（`<style` 计数 = 0）
- [ ] `_headers` 里 `/_astro/*` 是 `public, max-age=31536000, immutable`
- [ ] `<meta name="generator" content="Astro v…">` 在（手写 head 要手动加）
- [ ] 文字逐页对比旧版 0 差异、结构归一化对比全同、`npm run check` all clean
- [ ] 线上 HTML 与 `dist` 里的文件逐字节相同
- [ ] 运行时：同意条、WhatsApp 文案改写、hover 菜单、表单字段正常，无 console error
- [ ] 若 CMS 已迁构建时：响应头不再有 `x-vorlix-content: sanity`

## 常见坑

- **只看脚本绿了就交付。** 脚本查一致性，查不出排版难看。肉眼看一遍是硬要求。
- **PDF 体积大就上 Ghostscript。** 会压坏黑色渐变，正确做法是回步骤 5 从图片源头减。
- **搜不到文字以为是字体问题。** 多半是整页被当成图片贴进去了，回步骤 5 检查渲染参数。

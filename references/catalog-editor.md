# 本地 A4 图册编辑器

用合并后的 A4 竖版 HTML 生成编辑器。每页使用一个 `<section class="sheet">`，正向页序按这些区块在文档中出现的顺序计算。Python 脚本只依赖标准库，生成的编辑器可以离线打开。

~~~powershell
python "$skill\scripts\build_catalog_editor.py" --html "$root\产品图册.html"
~~~

默认在合并版旁生成 `产品图册-Editor.html`。可以用 `--out` 指定同目录的其他文件名。生成编辑器不会改写合并版。

选项 `--margins-mm TOP RIGHT BOTTOM LEFT` 按上、右、下、左设置全局参考线，默认是 20、15、22、18 mm，与页面工程参考值一致。

## 在 Edge 或 Chrome 中操作

- 在图册区滚动浏览，页码自动跟随。也可以输入页码或点前后页。
- 选择图片后，在右侧「图片宽度 px」输入目标宽度并回车。可输入小数，宽度以页面 100% 缩放下图片框的 CSS 像素计。高度等比调整，源图分辨率、现有显示模式和裁切规则保持不变。
- 拖动图片和文字。按住 Ctrl 或 Shift 点击多选，或用「框选」选择同页内多个元素。右侧可编辑所选文字。需要锁定的区域可以在输入 HTML 中标记 `data-editor-ignore`，页脚及 `.pn` 页码默认不可编辑。
- 「自动吸附」会对齐纸边、页中心、显示中的参考线或同页其他元素。拖动时按住 Alt 可跳过吸附。
- 「参考线」控制全册显示。右侧「全局参考线设置」可用百分比添加横线或竖线，每页使用同一位置。
- 支持撤销和重做。使用同一浏览器、同一编辑器文件路径和同一输入版本时，可恢复该版本的本机草稿。正式交付前请导出。

## 导出与验收

点击「导出新 HTML」，把下载的 `产品图册-Edited.html` 放回合并版所在的目录，保留相对素材路径。导出文件会保留图片尺寸和位置及文字修改。编辑器界面和参考线不进入导出版。单页源文件不会被回写。

继续印刷时，把导出版传给 `measure_assets.cjs --html` 和 `build_print_sources.py --html`，以便用实际修改后的版面测量和生成打印 HTML。保留源文件及导出版，避免下次重跑合并脚本时丢失手动调整。

回归测试使用无品牌的合成图册，覆盖像素宽度、缩放、等比、拖动、全局参考线、草稿恢复和导出。

~~~powershell
$env:NODE_PATH = "<包含 playwright-core 的 node_modules 目录>"
node "$skill\scripts\qa_catalog_editor.cjs" --browser "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
~~~

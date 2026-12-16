# 视觉基线字体（FE-5b）

只给 `e2e/visual` 的像素基线用，测试里经 `page.route('/__visual-fonts/*')` 注入，不进应用产物。

- `inter-latin-{400,500,600,700}.woff2`：Inter（DESIGN_SYSTEM / font.css 指定的正文字体），来源 fontsource `inter@5.2.5` latin 子集，SIL Open Font License 1.1。
- `jetbrains-mono-latin-{400,500}.woff2`：等宽占位，固定 `font-mono` 的渲染（系统默认等宽字体因机器而异），来源 fontsource `jetbrains-mono@5.2.5` latin 子集，SIL Open Font License 1.1。

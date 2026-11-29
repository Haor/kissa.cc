# kissa.cc · Personal Folio

个人主页 v3：桌面上一本两张特种纸对折、骑马线装的轻薄手帖。

- 外页是燕麦色棉卡（`#EFEAE0`）：封面、Page 01、Page 04、封底。
- 内页是雪花纸（`#FAF8F4`）：Page 02、Page 03。
- 桌面端共 4 个状态：封面 → Spread I（01 Profile & Contact | 02 Works & Friends）→
  Spread II（03 Machinery | 04 Elsewhere）→ 封底。
- 窄屏（`< 768px`）切换为单叶翻页：封面 → 01 → 02 → 03 → 04 → 封底。

## 技术栈

- Next.js 15 + React 19 + TypeScript，`output: "export"` 输出纯静态 `out/`（Cloudflare Pages）。
- 手写 WebGL2（GLSL ES 3.00），无第三方 3D 或翻页库，无 CSS 框架。
- 字体全部子集化自托管（约 60 KB）：Inter（Kissa Sans）、IBM Plex Mono（Kissa Mono）、
  Zen Old Mincho（Kissa Mincho）。

## 本地开发

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # prebuild（gen-fonts）→ next build → out/
npx tsc --noEmit   # 类型检查
```

`npm run gen-fonts` 需要本地 `pyftsubset` 和 `scripts/font-sources/` 下的源字体（已 gitignore）：

```bash
python3 -m venv /tmp/fontvenv
/tmp/fontvenv/bin/pip install fonttools brotli
# scripts/font-sources/: Inter-Regular.ttf, Inter-Medium.ttf（rsms/inter v4 extras/ttf）,
#   IBMPlexMono-Regular.ttf, IBMPlexMono-Medium.ttf, ZenOldMincho-Regular.ttf, ZenOldMincho-Medium.ttf
```

没有 `pyftsubset` 时脚本直接跳过，构建使用已提交的 `public/fonts/*.woff2`。
在 `site.json` 里加入新的非 ASCII 字符后，需要在本地重新运行一次 `gen-fonts` 并提交生成的字体。

## 修改内容

全部文案和链接都在 [`src/content/site.json`](src/content/site.json)，字段说明见
[`src/content/README.md`](src/content/README.md)。

## 渲染结构

```
page → Folio
        ├─ canvas[data-under]  WebGL2，DOM 之下：台面、晨光百叶光斑、纸张肌理、投影、中缝与装订线
        ├─ .stage              六个原生 DOM 页面（背景透明），文字、链接、选择、焦点全部是原生的
        └─ canvas[data-over]   WebGL2，DOM 之上：只在纸页被掀起时绘制卷曲部分和它的投影
```

- 静止时，可见页面全部是原生 DOM，纸张由下层 canvas 绘制。
- 掀角或翻页时，正在翻动的纸叶仍贴平的部分保持原生 DOM（用 `clip-path` 沿折线裁切），
  下方露出的页面同样是 DOM；只有卷起的部分由上层 canvas 的圆柱卷曲网格绘制。
  它的纹理在 `document.fonts.ready` 之后按 DOM 的真实字形位置（`Range.getClientRects()`）用 Canvas2D 逐字绘制。
- `prefers-reduced-motion: reduce` 或没有 WebGL2 时，翻页改为淡入淡出；没有 WebGL2 时纸张由 CSS 绘制。
- 没有 JavaScript 时，六个页面按纸本顺序静态排列，所有链接可用。

| 路径 | 作用 |
|---|---|
| [`src/components/Faces.tsx`](src/components/Faces.tsx) | 六个页面的版式 |
| [`src/app/globals.css`](src/app/globals.css) | 字体、色彩、页面排版（全部以 `--u` 为单位） |
| [`src/lib/folio/controller.ts`](src/lib/folio/controller.ts) | 状态、输入（拖拽 / 点击 / 滚轮 / 键盘 / 触摸）、弹簧、DOM 与 WebGL 的交接 |
| [`src/lib/folio/curl.ts`](src/lib/folio/curl.ts) | 圆柱卷页几何、自动翻页路径、裁切多边形 |
| [`src/lib/folio/shaders.ts`](src/lib/folio/shaders.ts) | 全部 GLSL |
| [`src/lib/folio/under.ts`](src/lib/folio/under.ts) · [`over.ts`](src/lib/folio/over.ts) | 两个 WebGL2 渲染器 |
| [`src/lib/folio/painter.ts`](src/lib/folio/painter.ts) | DOM 页面 → Canvas2D 纹理 |
| [`src/lib/folio/model.ts`](src/lib/folio/model.ts) | 纸叶与页面的对应关系 |

## 交互

| 输入 | 行为 |
|---|---|
| 鼠标靠近页角 / 悬停翻页按钮 | 纸角微微掀起 |
| 拖动页角或外缘 | 纸页跟手卷起；过半或快速甩动松手即翻过，否则落回 |
| 点击页面外缘、`OPEN →`、`Next →`、`← Prev`、`← Cover`、`Close ↺` | 翻一页 |
| `↺ Open from start` | 连续翻回封面 |
| 滚轮 / 触控板 | 一次手势翻一页 |
| `→` `←` `Space` `PageUp/PageDown` `Home` `End` | 翻页 / 跳到首尾 |
| 触屏左右滑动、轻点左右边缘 | 翻页 |

## 部署

推送 `master` 后由 Cloudflare Pages 构建并发布到 kissa.cc。v2 存档在 `redesign/v2` 分支，
更早的版本在 `legacy/v0/`。

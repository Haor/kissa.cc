# kissa.cc · Personal Folio

个人主页 v3：午后阳光里的浅橡木咖啡桌上，一本两张纸对折的轻薄手帖。

- 封面与封底是浅拿铁棉卡（`#D9CCB9`），封面贴一枚米白纸贴签（`#F7F3EB`）。
- Page 01、Page 04 在封面卡的内侧，是燕麦奶白棉纸（`#F4EDE2`）。
- Page 02、Page 03 是暖象牙棉纸（`#FAF6EE`）。
- 桌面端共 4 个状态：封面 → Spread I（01 Profile & Contact | 02 Works & Friends）→
  Spread II（03 Machinery | 04 Elsewhere）→ 封底。
- 窄屏（`< 768px`）切换为单叶翻页：封面 → 01 → 02 → 03 → 04 → 封底。

## 技术栈

- Next.js 15 + React 19 + TypeScript，`output: "export"` 输出纯静态 `out/`（Cloudflare Pages）。
- 手写 WebGL2（GLSL ES 3.00），无第三方 3D 或翻页库，无 CSS 框架。
- 字体全部子集化自托管（8 个 woff2，约 60 KB），均为 SIL OFL：
  Courier Prime（Kissa Type：标签、编号、句柄、斜体注脚）、Cutive（Kissa Display：`KISSA`、姓名、小标题）、
  Lora（Kissa Book：正文、标题、参数值，只用正体）、Zen Old Mincho（Kissa Mincho：`喫茶`、`椎名晴樹`）。
  这几款字体都没有箭头和对勾，`→ ← ↗ ↺ ✓` 由 `scripts/gen-marks.py` 按 Courier Prime 的字宽与笔画绘制（Kissa Marks）。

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
# scripts/font-sources/（均来自 Google Fonts）:
#   CourierPrime-Regular.ttf, CourierPrime-Bold.ttf, CourierPrime-Italic.ttf, Cutive-Regular.ttf,
#   Lora-Regular.ttf, Lora-Medium.ttf, ZenOldMincho-Regular.ttf
# Lora 只发布可变字体，两个静态字重用 fontTools 取实例：
#   /tmp/fontvenv/bin/fonttools varLib.instancer "Lora[wght].ttf" wght=400 -o Lora-Regular.ttf
#   /tmp/fontvenv/bin/fonttools varLib.instancer "Lora[wght].ttf" wght=500 -o Lora-Medium.ttf
```

没有 `pyftsubset` 时脚本直接跳过，构建使用已提交的 `public/fonts/*.woff2`。
在 `site.json` 里加入新的非 ASCII 字符后，需要在本地重新运行一次 `gen-fonts` 并提交生成的字体。

## 修改内容

全部文案和链接都在 [`src/content/site.json`](src/content/site.json)，字段说明见
[`src/content/README.md`](src/content/README.md)。

## 渲染结构

```
page → Folio
        ├─ canvas[data-under]  WebGL2，DOM 之下：程序化浅橡木桌面、纸张肌理、投影、中缝折痕（全部按受光状态绘制）
        ├─ .stage              六个原生 DOM 页面（背景透明），文字、链接、选择、焦点全部是原生的
        └─ canvas[data-over]   WebGL2，DOM 之上：纸页被掀起时的卷曲部分和它的投影；始终叠在最上的午后光影
```

- 静止时，可见页面全部是原生 DOM，纸张由下层 canvas 绘制。
- 掀角或翻页时，正在翻动的纸叶仍贴平的部分保持原生 DOM（用 `clip-path` 沿折线裁切），
  下方露出的页面同样是 DOM；只有卷起的部分由上层 canvas 的圆柱卷曲网格绘制。
  它的纹理在 `document.fonts.ready` 之后按 DOM 的真实字形位置（`Range.getClientRects()`）用 Canvas2D 逐字绘制。
- 光影是盖在所有内容之上的一层：室内影区与窗外树影（低分辨率绘制后放大），以及画外一只玻璃杯的淡影与焦散
  （只在桌面宽屏、手帖右侧桌面足够宽时出现）。桌面、纸、文字、封面贴签和翻动中的纸页因此落在同一片树影里。
  被掀起的纸页自己计算这层光影，光影层用深度把它让开。
- `prefers-reduced-motion: reduce` 时光影定格、翻页只做纸面文字的快速淡换，纸本始终留在桌上；
  没有 WebGL2 时同样淡换，纸张与桌面由 CSS 绘制。
- 没有 JavaScript 时，六个页面按纸本顺序静态排列，所有链接可用。

| 路径 | 作用 |
|---|---|
| [`src/components/Faces.tsx`](src/components/Faces.tsx) | 六个页面的版式 |
| [`src/app/globals.css`](src/app/globals.css) | 字体、色彩、页面排版（全部以 `--u` 为单位） |
| [`src/lib/folio/controller.ts`](src/lib/folio/controller.ts) | 状态、输入（拖拽 / 点击 / 滚轮 / 键盘 / 触摸）、弹簧、DOM 与 WebGL 的交接 |
| [`src/lib/folio/curl.ts`](src/lib/folio/curl.ts) | 圆柱卷页几何、自动翻页路径、裁切多边形 |
| [`src/lib/folio/shaders.ts`](src/lib/folio/shaders.ts) | 全部 GLSL |
| [`src/lib/folio/under.ts`](src/lib/folio/under.ts) · [`over.ts`](src/lib/folio/over.ts) | 两个 WebGL2 渲染器 |
| [`src/lib/folio/painter.ts`](src/lib/folio/painter.ts) | DOM 页面 → Canvas2D 纹理（文字、纯色背景、实线与点线边框、外投影；不绘制伪元素） |
| [`src/lib/folio/model.ts`](src/lib/folio/model.ts) | 纸叶与页面的对应关系 |

## 交互

| 输入 | 行为 |
|---|---|
| 鼠标靠近页角 / 悬停翻页按钮 | 纸角微微掀起 |
| 拖动页角或外缘 | 纸页跟手卷起；过半或快速甩动松手即翻过，否则落回 |
| 点击页面外缘、`Open →`、`Next →`、`← Prev`、`← Cover`、`Close ↺` | 翻一页（单叶模式下每页同时有向前和向后的按钮） |
| `↺ Open from start` | 连续翻回封面 |
| 滚轮 / 触控板 | 一次手势翻一页 |
| `→` `←` `Space` `PageUp/PageDown` `Home` `End` | 翻页 / 跳到首尾 |
| 触屏左右滑动、轻点左右边缘 | 翻页 |

## 部署

推送 `master` 后由 Cloudflare Pages 构建并发布到 kissa.cc。v2 存档在 `redesign/v2` 分支，
更早的版本在 `legacy/v0/`。

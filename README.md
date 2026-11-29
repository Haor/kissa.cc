# kissa.cc · Personal Folio

个人主页 v3：午后阳光里的浅橡木咖啡桌上，一本六张纸叶、十个内页的手工小册。

- 封面与封底是浅拿铁棉卡（`#D9CCB9`），封面贴一枚米白纸贴签（`#F7F3EB`）。
- Page 01、Page 10 在封面卡的内侧，是燕麦奶白棉纸（`#F4EDE2`）；Page 02–09 是暖象牙棉纸（`#FAF6EE`）。
- 桌面端共 7 个状态：封面 → Spread I（01 Profile | 02 X）→ Spread II（03 Instagram | 04 GitHub）→
  Spread III（05 Hugging Face | 06 Steam）→ Spread IV（07 Works | 08 Machinery）→
  Spread V（09 Notes | 10 Contact）→ 封底。
- 窄屏（`< 768px`）切换为单叶翻页：封面 → 01 → … → 10 → 封底，共 12 个状态。
- 全站只用暖中性色：浅橡木、拿铁卡、燕麦与象牙纸、炭褐墨、香槟黄铜、杏白花瓣。没有绿色。
- 视口四角没有悬浮界面。声音默认关闭，开关是 Page 01 页脚里的一行小字。

## 页面

| 页 | 内容 | 纸上的小图（`<canvas>`，随纸页一起卷曲） |
|---|---|---|
| 01 Profile | 简介、目录（点击连翻到对应页）、声音开关 | 硫酸纸与纸胶带下的一枚压花 |
| 02 X | `@haor233_re` | 电报纸带：短句逐条打出、缓缓上移；悬停暂停，点击打出下一条 |
| 03 Instagram | `@haor233` | 35mm 接触印相条：五帧程序绘制的网点画面，每 3 秒过一帧；点击或 `next frame →` 按快门 |
| 04 GitHub | `@Haor` | 52 周 × 7 天的炭褐墨点（分两行各 26 周）；悬停读出当天，点击盖一枚新墨点（存入 `localStorage`） |
| 05 Hugging Face | `@haor` | 六层网络的前向传播线图；悬停输入节点、点击或 `run pass →` 触发一轮并打出结果 |
| 06 Steam | `haor233` | 纸上的小射击游戏：无人时自动演示，指针移入（或手指触碰）即接管，翻走自动暂停 |
| 07 Works | 四个项目与两行附注 | — |
| 08 Machinery | 设备清单 | — |
| 09 Notes | 点阵涂鸦页 | 可用鼠标或手指作画，笔速决定粗细；`Undo` / `Clear`；本次访问期间保留 |
| 10 Contact | 联络方式与落款 | — |

## 桌面上的物件

只在桌面宽屏、打开的手帖两侧各留出至少 150px 桌面时出现，窄屏与移动端不显示。
它们位于桌面之上、光影之下，和纸页落在同一片树影里。

- **咖啡杯与亚麻杯垫**（右上）：点击荡开涟漪、升起一缕蒸汽并显示一行风味注；按住可在右侧桌面上推动，不会进入手帖范围。
- **黄铜笔**（左下）：可拖动、甩动，轻点两端会旋转，带平动与转动的惯性和桌边的回弹；
  双击笔身或点击悬停时出现的 `sketch ↗`，翻到 Page 09。
- **三片花瓣**（左上、右下）：指针从旁边掠过时被带起的风推动，滑行、打转后停下。
- **小票**：夹在右侧书页下，露出一小截；悬停再探出一点，点击或向右轻拉抽出整张，再点或翻页时收回。

## 声音

没有音频文件，全部用 Web Audio 现场合成，音量很低：翻页、点杯、拨笔、盖章、打字、抽小票、快门、作画。
`AudioContext` 在第一次打开开关时才创建。

## 技术栈

- Next.js 15 + React 19 + TypeScript，`output: "export"` 输出纯静态 `out/`（Cloudflare Pages）。
- 手写 WebGL2（GLSL ES 3.00），无第三方 3D 或翻页库，无 CSS 框架。
- 字体全部子集化自托管（8 个 woff2，约 60 KB），均为 SIL OFL：
  Courier Prime（Kissa Type：标签、编号、句柄、斜体注脚）、Cutive（Kissa Display：`AS I DREAMED`、姓名、平台名、小标题）、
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
        ├─ canvas[data-under]  WebGL2，DOM 之下：程序化浅橡木桌面、纸张肌理、纸叠切口、投影、中缝（全部按受光状态绘制）
        ├─ .stage              十二个原生 DOM 页面（背景透明），文字、链接、选择、焦点全部是原生的；页内小图是 <canvas>
        ├─ .desk               桌面物件：每件一张小 canvas，小票是 DOM
        └─ canvas[data-over]   WebGL2，DOM 之上：纸页被掀起时的卷曲部分和它的投影；始终叠在最上的午后光影
```

- 静止时，可见页面全部是原生 DOM，纸张由下层 canvas 绘制。
- 掀角或翻页时，正在翻动的纸叶仍贴平的部分保持原生 DOM（用 `clip-path` 沿折线裁切），
  下方露出的页面同样是 DOM；只有卷起的部分由上层 canvas 的圆柱卷曲网格（96 × 128）绘制。
  正反面由三角形朝向（`gl_FrontFacing`）决定，法线按片元到折线的距离解析计算，分背面、正面两遍绘制。
- 卷起部分的纹理按 DOM 的真实字形位置（`Range.getClientRects()`）用 Canvas2D 逐字绘制，页内的 `<canvas>` 原样拷入。
  页面内容变化后只做标记，在纸叶离开桌面前的那一刻重新印一次；翻页期间页内小图暂停，所以平贴部分和卷起部分是同一帧。
- 手帖的厚度只画在外切口：每张纸比上一张多露出 1.45 个逻辑单位，封面卡再多露出 1 个单位，
  上下边与顶页齐平。切口层数随两侧的纸叶数变化，翻动中的纸叶离开一侧、落到另一侧时连续增减。
- 光影是盖在所有内容之上的一层：室内影区与窗外树影（低分辨率绘制后放大），以及咖啡杯聚起的一小片暖金光。
  桌面、纸、文字、封面贴签、桌面物件和翻动中的纸页因此落在同一片树影里。
  被掀起的纸页自己计算这层光影，光影层用深度把它让开。
- `prefers-reduced-motion: reduce` 时光影定格、蒸汽与自动动画停止、翻页只做纸面文字的快速淡换，纸本始终留在桌上；
  没有 WebGL2 时同样淡换，纸张与桌面由 CSS 绘制，桌面物件不显示。
- 没有 JavaScript 时，十二个页面按纸本顺序静态排列，所有链接可用，小图不显示。

| 路径 | 作用 |
|---|---|
| [`src/components/Faces.tsx`](src/components/Faces.tsx) | 十二个页面的版式 |
| [`src/components/Widget.tsx`](src/components/Widget.tsx) | 页内小图的 `<canvas>` 挂载点 |
| [`src/app/globals.css`](src/app/globals.css) | 字体、色彩、页面排版（全部以 `--u` 为单位）、桌面物件 |
| [`src/lib/folio/controller.ts`](src/lib/folio/controller.ts) | 状态、输入（拖拽 / 点击 / 滚轮 / 键盘 / 触摸）、弹簧、DOM 与 WebGL 的交接 |
| [`src/lib/folio/curl.ts`](src/lib/folio/curl.ts) | 圆柱卷页几何、自动翻页路径、裁切多边形 |
| [`src/lib/folio/shaders.ts`](src/lib/folio/shaders.ts) | 全部 GLSL |
| [`src/lib/folio/under.ts`](src/lib/folio/under.ts) · [`over.ts`](src/lib/folio/over.ts) | 两个 WebGL2 渲染器 |
| [`src/lib/folio/painter.ts`](src/lib/folio/painter.ts) | DOM 页面 → Canvas2D 纹理（文字、纯色背景、实线与点线边框、外投影、`<canvas>`；不绘制伪元素） |
| [`src/lib/folio/model.ts`](src/lib/folio/model.ts) | 纸叶与页面的对应关系、切口宽度 |
| [`src/lib/folio/bus.ts`](src/lib/folio/bus.ts) | 手帖、页内小图、桌面物件之间的几个事件 |
| [`src/lib/widgets/`](src/lib/widgets/) | 页内小图：`runtime.ts` 是共用的尺寸、时钟与指针换算，其余每个文件一幅 |
| [`src/lib/desk/desk.ts`](src/lib/desk/desk.ts) | 咖啡杯、黄铜笔、花瓣、小票 |
| [`src/lib/sound.ts`](src/lib/sound.ts) | Web Audio 合成音效 |

## 交互

| 输入 | 行为 |
|---|---|
| 鼠标靠近页角 / 悬停翻页按钮 | 纸角微微掀起 |
| 拖动页角或外缘 | 纸页跟手卷起；过半或快速甩动松手即翻过，否则落回 |
| 点击页面外缘、`Open →`、`Next →`、`← Prev`、`← Cover`、`Close ↺` | 翻一页（单叶模式下每页同时有向前和向后的按钮） |
| Page 01 的目录 | 连续快翻到对应页（每张纸叶约 0.24 秒） |
| `↺ Open from start` | 连续翻回封面 |
| 滚轮 / 触控板 | 一次手势翻一页 |
| `→` `←` `Space` `PageUp/PageDown` `Home` `End` | 翻页 / 跳到首尾 |
| 触屏左右滑动、轻点左右边缘 | 翻页（Page 06 的游戏和 Page 09 的画纸占用自己范围内的触摸，从页边或页脚翻页） |

## 部署

推送 `master` 后由 Cloudflare Pages 构建并发布到 kissa.cc。v2 存档在 `redesign/v2` 分支，
更早的版本在 `legacy/v0/`。

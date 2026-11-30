# kissa.cc · Personal Folio

个人主页 v3：午后阳光里的浅橡木咖啡桌上，一本六张纸叶、十个内页的手工小册。

- 封面与封底是浅拿铁棉卡（`#D9CCB9`），封面贴一枚米白纸贴签（`#F7F3EB`）。
- Page 01、Page 10 在封面卡的内侧，是燕麦奶白棉纸（`#F4EDE2`）；Page 02–09 是暖象牙棉纸（`#FAF6EE`）。
- 桌面端共 7 个状态：封面 → Spread I（01 Profile | 02 X）→ Spread II（03 Instagram | 04 GitHub）→
  Spread III（05 Hugging Face | 06 Steam）→ Spread IV（07 Works | 08 Gear）→
  Spread V（09 Notes | 10 Contact）→ 封底。
- 窄屏（`< 768px`）是同一本六叶双面的书，只是凑近了看：一次取一页（封面 → 01 → … → 10 → 封底，共 12 个取景位置），
  页面几乎占满屏幕，另一侧留出书脊和对页的一条边。同一跨页的两页之间是横向平移越过书脊，跨到下一张纸叶时才翻页，
  向前、向后都是真实的卷页。
- 全站只用暖中性色：浅橡木、拿铁卡、燕麦与象牙纸、炭褐墨、香槟黄铜、杏白花瓣。没有绿色。
- 视口四角没有悬浮界面。声音默认关闭，开关是 Page 01 页脚里的一行小字。

## 页面

| 页 | 内容 | 纸上的小图（`<canvas>`，随纸页一起卷曲） |
|---|---|---|
| 01 Profile | 简介、目录（点击连翻到对应页）、声音开关 | 硫酸纸与纸胶带下的一枚压花；点一下，花轻轻晃动，两三片花瓣飘落后淡去，角上的散瓣换个位置，小字换一句，桌上的花瓣也跟着动一动 |
| 02 X | `@haor233_re` | 电报纸带：短句逐条打出、缓缓上移；悬停暂停，点击打出下一条 |
| 03 Instagram | `@haor233` | 35mm 接触印相条：五帧程序绘制的网点画面，每 3 秒过一帧；点击或 `next frame →` 按快门 |
| 04 GitHub | `@Haor` | 52 周 × 7 天的炭褐墨点（分两行各 26 周）；悬停读出当天，点击盖一枚新墨点（存入 `localStorage`） |
| 05 Hugging Face | `@haor` | 六层网络的前向传播线图；悬停输入节点、点击或 `run pass →` 触发一轮并打出结果 |
| 06 Steam | `haor233` | 纸上的小射击游戏：无人时自动演示，指针移入（或手指触碰）即接管，翻走自动暂停 |
| 07 Works | 四个项目与两行附注 | 一张不透明素色样张贴片，左缘用纸胶带粘在页上；指针靠近右下角，纸角微微翘起；点一下把它折翻过去，露出纸下隐藏的一行铅笔小注（四句轮换），再点一下放平 |
| 08 Gear | 设备清单 | 右上角一枚系棉绳的双面牛皮纸器材吊牌（正面 `GEAR · DAILY KIT · NO. 08`）；指针扫过会绕绳结摆动；点一下绕绳翻转 180° 露出背面的 `KISSA · HANDLE WITH CARE · KEEP DRY` 器材养护标（存入 `localStorage`） |
| 09 Notes | 点阵涂鸦页 | 右下角已有一只钢笔速写的咖啡馆小猫，用的是同一支笔尖；可用鼠标或手指在旁边作画，也可把桌上的黄铜笔立起来用笔尖画；笔速决定粗细；`Undo` 先逐笔撤回访客的线，撤完后把猫整只拿掉，`Save` 导出 3× 纸片明信片 PNG（`Shift + 点击` 导出矢量 SVG），`Clear` 清成白纸；本次访问期间保留 |
| 10 Contact | 联络方式与落款 | 一枚齿孔邮票（细线咖啡杯）；指针移上去，右下角卷起；点一下手盖邮戳：带当天日期的圆戳和四道波浪线，从邮票压到纸上，每次角度不同（存入 `localStorage`） |

## 桌面上的物件

只在桌面宽屏、打开的手帖两侧各留出至少 150px 桌面时出现，窄屏与移动端不显示。
它们位于桌面之上、光影之下，和纸页落在同一片树影里。

物件按书页的比例取实物大小（页宽 420 个单位约合 A5 的 148 mm）。

书占多大地方按它当下的样子算：合上时只有一页宽，杯子、笔和花瓣可以放到封面旁边；
翻开时，书页的边缘把挡在路上的物件推到摊开的页外，合上后它们留在原地。

- **咖啡杯与亚麻杯垫**（右上）：杯口约 106 个单位、杯垫约 156 个单位；桌面不够宽时等比缩小，最小到六成。
  点击荡开涟漪、升起一缕蒸汽并显示两行风味注；按住可在书右侧的整片桌面上推动，从窗口顶到窗口底：
  离书至少 16 个单位，杯垫最多探出窗口右缘 20 个单位，小票抽出来时杯子可以压在小票上。
  风味注默认在杯垫下方；下方放不下（靠近窗口底边，或会压到小票）时改到杯垫上方。
- **黄铜笔**（左下）：约 270 个单位长，缎面拉丝的香槟黄铜笔身、胡桃木握位、钢笔尖。可拖动、甩动，轻点两端会转动，
  带平动与转动的惯性和桌边的回弹；双击笔身或点击悬停时出现的 `sketch ↗`，翻到 Page 09。
  按住把它拖到书上，笔会被提起、转到写字的角度，笔尖跟着指针：Page 09 摊开时，笔尖划过点阵页就留下墨迹；
  没摊开时在书上松手，手帖翻到 Page 09。松手后笔回到左侧桌面拿起它的地方。
  这样一路拖进来时，笔尖进到页内一小段、手慢下来才落下，起笔由细到粗，不在页边留下划痕。
  Page 09 摊开时单击笔，笔立起约 55° 拿到手里（带俯视透视缩短、可见黄铜笔尾端面与从笔尖发散的锥形软影）：不按键时笔尖悬在纸上不留墨，在点阵页上按下才落笔贴纸，
  松开抬笔，可以接着写下一笔；按 `Esc`、点一下书外的桌面或翻离 Page 09，笔平滑放倒回到原处。
- **八片花瓣**（散落在桌面左右）：除指针掠过带起的局部微风外，还与窗外摇曳的树影、杯口淡热气共享同一阵午后窗风，阵风拂过时微微打转、轻滑几毫米再停稳。
- **小票**：夹在右侧书页下，露出一小截；悬停再探出一点，点击或向右轻拉抽出整张，再点或翻页时收回。

## 声音

翻页、抽小票与手写作画采用 4 条 CC0 / 公有领域真实棚录素材（`public/sounds/`，合计约 36 KB，仅在打开声音后懒加载），
其余刚性接触（陶杯、黄铜笔、木章、机械键与布帘快门）用 Web Audio 物理建模现场合成，并共享 165ms 暖木桌早期反射与模拟柔化母带；
同一种声音有最短间隔防连响。`AudioContext` 与音频资源在第一次打开开关时才创建与加载。

## 技术栈

- Next.js 15 + React 19 + TypeScript，`output: "export"` 输出纯静态 `out/`（Cloudflare Pages）。
- 手写 WebGL2（GLSL ES 3.00），无第三方 3D 或翻页库，无 CSS 框架。
- 字体全部子集化自托管（4 个 woff2，约 15 KB）。全站拉丁文字只用一款等宽标签体，常规与粗体两个字重，没有斜体；
  层级只靠粗细、字号、字距、大小写和四级墨色区分：
  - Kissa Type（400 / 700）：FF Magda Clean Mono OT。这是商业字体，源文件由站点所有者提供，不随仓库分发；
    在网页上使用需要所有者自己持有相应的网页字体授权。
  - Kissa Mincho：Zen Old Mincho（SIL OFL），只含 `喫茶椎名晴樹`。
  - Kissa Marks：Magda 没有的 `↗ ↺ ✓`，由 `scripts/gen-marks.py` 按 Magda 的字宽（550）与笔画（70）绘制。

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
# scripts/font-sources/:
#   FFMagdaCleanMono-Regular.ttf, FFMagdaCleanMono-Bold.ttf   所有者提供的授权字体
#   ZenOldMincho-Regular.ttf                                  Google Fonts
```

拿到的两个 Magda 文件内部名称是乱码，而且都声明自己是 400 字重。`scripts/normalize-font.py` 会先写出一份
名称表干净（`Kissa Type` / `Regular`、`Bold`）、字重与样式标志正确的副本，再从副本切子集；连字特性不保留。

没有 `pyftsubset` 时脚本直接跳过，构建使用已提交的 `public/fonts/*.woff2`。
在 `site.json` 里加入新的非 ASCII 字符后，需要在本地重新运行一次 `gen-fonts` 并提交生成的字体。

## 修改内容

全部文案和链接都在 [`src/content/site.json`](src/content/site.json)，字段说明见
[`src/content/README.md`](src/content/README.md)。

## 渲染结构

```
page → Folio
        ├─ canvas[data-under]  WebGL2，DOM 之下：程序化浅橡木桌面、纸张肌理、布面书脊、封面卡外檐、投影、中缝（全部按受光状态绘制）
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
- 正俯视看不到书口，所以手帖的厚度不画在外切口，而是从书脊和投影读出来：
  - 合上时，封面卡沿书脊包一条约 15 个单位宽的书布，按圆柱面对着窗光着色，旁边是一道压出的铰链槽；
    纸本整体的投影分四层（贴地、近影、沿光线投出的本体影、大范围柔影），随纸叠高度加深、拉远。
  - 摊开时，左右两页从中缝拱起的高度和中缝的暗部各自跟随那一侧的纸叶数，书脊上下两端在桌面上各有一小片影子；
    页面外缘只露出下面那张封面卡多出的 2.25 个单位（内侧约 1 个单位是纸叠的脚，在阴影里），不会有白纸伸到封面外面。
  - 上下边始终与顶页齐平。两侧的纸叶数在翻动中连续增减，所以拱起、投影和外檐都不会跳变。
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
| [`src/lib/folio/model.ts`](src/lib/folio/model.ts) | 纸叶与页面的对应关系、窄屏的取景页、封面卡外檐的宽度 |
| [`src/lib/folio/bus.ts`](src/lib/folio/bus.ts) | 手帖、页内小图、桌面物件之间的几个事件 |
| [`src/lib/widgets/`](src/lib/widgets/) | 页内小图：`runtime.ts` 是共用的尺寸、时钟与指针换算，`paper.ts` 是 07 / 08 / 10 三张纸片共用的折痕、投影、弹簧与印泥磨损，`cat.ts` 是 Page 09 那只猫的笔画，其余每个文件一幅 |
| [`src/lib/desk/desk.ts`](src/lib/desk/desk.ts) | 咖啡杯、黄铜笔、花瓣、小票 |
| [`src/lib/sound.ts`](src/lib/sound.ts) | Web Audio 合成音效 |

## 交互

| 输入 | 行为 |
|---|---|
| 鼠标靠近页角 / 悬停翻页按钮 | 纸角微微掀起 |
| 拖动页角或外缘 | 纸页跟手卷起；过半或快速甩动松手即翻过，否则落回 |
| 点击页面外缘、`Open →`、`Next →`、`← Prev`、`← Cover`、`Close ↺` | 前进或后退一步（窄屏每页同时有向前和向后的按钮） |
| Page 01 的目录 | 连续快翻到对应页（每张纸叶约 0.24 秒） |
| `↺ Open from start` | 连续翻回封面 |
| 滚轮 / 触控板 | 一次手势翻一页 |
| `→` `←` `Space` `PageUp/PageDown` `Home` `End` | 翻页 / 跳到首尾 |
| 窄屏左右滑动 | 同一跨页内：书跟着手指横向平移越过书脊，过半或带速度松手就换到对页；跨纸叶：纸页跟手卷起，向前从右下角、向后从左下角 |
| 窄屏轻点页面外侧 22% 或露出的对页边 | 前进或后退一步（Page 06 的游戏和 Page 09 的画纸占用自己范围内的触摸，从页边或页脚换页） |

## 部署

推送 `master` 后由 Cloudflare Pages 构建并发布到 kissa.cc。v2 存档在 `redesign/v2` 分支，
更早的版本在 `legacy/v0/`。

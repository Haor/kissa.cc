# kissa.cc · Personal Folio

个人主页 v4：午后阳光里的浅橡木咖啡桌上，一本六张纸叶、十个内页的手工小册。

- 封面与封底是浅拿铁棉卡（`#D9CCB9`），封面贴一枚米白纸贴签（`#F7F3EB`）。
- Page 01、Page 10 在封面卡的内侧，是燕麦奶白棉纸（`#F4EDE2`）；Page 02–09 是暖象牙棉纸（`#FAF6EE`）。
- 桌面端共 7 个状态：封面 → Spread I（01 Profile | 02 X）→ Spread II（03 Instagram | 04 GitHub）→
  Spread III（05 Hugging Face | 06 Steam）→ Spread IV（07 Projects | 08 Gear）→
  Spread V（09 Notes | 10 Contact）→ 封底。
- 窄屏（`< 768px`）是同一本六叶双面的书，只是凑近了看：一次取一页（封面 → 01 → … → 10 → 封底，共 12 个取景位置），
  页面几乎占满屏幕，另一侧留出书脊和对页的一条边。同一跨页的两页之间是横向平移越过书脊，跨到下一张纸叶时才翻页，
  向前、向后都是真实的卷页。
- 全站只用暖中性色与炭褐墨（严格 `R > G`）：浅橡木、拿铁卡、燕麦与象牙纸、炭褐墨、红陶印泥/蜡笔、香槟黄铜、杏白花瓣。零绿色像素。
- 视口四角没有悬浮界面。声音默认开启（遵循浏览器自动播放策略，在首次点击/按键/触摸手势时静默解锁）：桌面宽屏开关是桌上左上角的 AirPods Pro 耳机盒，窄屏开关在 Page 01 页脚。

## 页面

| 页 | 内容 | 纸上的小图（`<canvas>`，随纸页一起 3D 卷曲） |
|---|---|---|
| 01 Profile | 简介、目录（点击连翻到对应页）、声音开关（仅窄屏） | 硫酸纸与纸胶带下的一枚压花；点一下，花轻轻晃动，两三片花瓣飘落后淡去，散瓣换位、小字轮换，桌上的花瓣也随同一阵微风拂动 |
| 02 X | `@haor233_re` | 电报纸带：短句逐条打出、缓缓上移；悬停暂停，点击打出下一条 |
| 03 Instagram | `@haor233` | 35mm Tri-X 接触印相条：11 帧真实胶片照片（`public/film/26a.jpg`–`36a.jpg`，首帧为毛豆与二毛合照），经暖银盐调色与 ISO 400 颗粒处理，每 3 秒过一帧；点左右邻帧或 `next frame →` 按快门过片，点居中画幅可用红陶蜡笔手绘/擦除玛格南式选片框（存入 `localStorage`） |
| 04 GitHub | `@Haor` | 52 周 × 7 天的炭褐墨点（分两行各 26 周）；悬停读出当天，点击盖一枚新墨点（存入 `localStorage`） |
| 05 Hugging Face | `@haor` | 横向 `4 · 5 · 6 · 5 · 4 · 3` 贝塞尔神经网络与右侧实时 Softmax 候选柱（如 `daydream` / `hand_drip` / `gin_tonic`）；墨丝拖尾脉冲加节点涟漪，悬停节点高亮上下游感受野，点击输入节点切换高低激活，点击隐藏层节点打 `×` 剪枝（Dropout），点击右侧输出词触发真·单步反向传播（右→左虚线空心波，真实更新权重并显示 `loss` 下降） |
| 06 Steam | `haor233` | 纸上的单色炭墨街机彩蛋：无人时安静 `AUTO` 演示（翻入前静默预热，回翻时 3D 背面实时贴图）；指针移入或触碰即接管为 3 命对局，带 `HI` 持久化、3 座可破坏掩体、两段长按蓄力（`0.35s` 墨弧 / `0.95s` 全屏清弹墨幕）、小鱼 UFO 三种道具瓶（Spread / Pierce / Slow），以及差异化双猫 Boss 与半血二阶段：Wave 03 **毛豆 `maodou`**（布偶：旋转花瓣螺旋、歪头连狙 + 纸边反弹壁球、云团悬停延迟绽放）、Wave 05 **二毛 `mao2nd`**（缅因：双爪弧形交叉斩、竖向虚线瞄准 + 猎手俯冲震波、耳簇双列封锁）、Wave 07+ **双猫同台**（`CROSS STITCH` / `PINCHER POUNCE` / `TWIN ORBIT` / `TWIN FINALE` 四套组合技，击败后 `^ ^ ♥` 退场并回复 `+1 NIB`）；Wave 04+ 与返场关卡自动组合对称像素阵型、护甲/回响精英怪、波次规则词条（`SPLIT MARCH` 错行对走 / `CROSSWIND` 侧风 / `RICOCHET` 弹墙 / `VOLLEY` 安全廊齐射 / `SWOOP` 连俯冲 / `ARMORED`），Wave 10+ 返场 Boss 叠加专属词条（`ESCORT` 护卫 / `OVERDRIVE` 提速回墨等），并引入无伤连击倍率（最高 `x2.0`） |
| 07 Projects | 四个项目与两行附注 | 一张不透明素色样张贴片，左缘用纸胶带粘在页上；指针靠近右下角微微翘起，点击折翻露出纸下隐藏铅笔小注（四句轮换） |
| 08 Gear | 设备清单 | 右上角系棉绳的双面牛皮纸器材吊牌（正面 `GEAR · DAILY KIT · NO. 08`）；指针扫过绕绳结摆动，点击翻转 180° 露出背面 `KISSA · HANDLE WITH CARE · KEEP DRY · SZ` 养护标（存入 `localStorage`） |
| 09 Notes | 点阵涂鸦页 | 右下角已有一只钢笔速写的咖啡馆小猫；可用鼠标、触屏或立起桌上黄铜笔作画，笔速决定粗细；`Undo` 逐笔撤回（撤完再拿掉小猫），`Save` 导出 3× 明信片 PNG（`Shift + 点击` 导出矢量 SVG），`Clear` 清空 |
| 10 Contact | 联络方式与落款 | 齿孔邮票（细线咖啡杯）；悬停右下角卷起，点击手盖红陶邮戳：带访问者本地当天日期与实时时段（`MORNING` / `AFTERNOON` / `EVENING` / `NIGHT`）及四道波浪线，每次角度与印泥磨损不同（存入 `localStorage`） |

## 桌面上的物件

只在桌面宽屏、打开的手帖两侧各留出至少 150px 桌面时出现，窄屏与移动端不显示。
它们位于桌面之上、午后光影之下，和纸页落在同一片树影里，按书页比例取实物大小（页宽 420 单位约合 A5 的 148 mm）。

书占多大地方按它当下的样子算：合上时物件可摆到封面旁边；翻开时书页边缘会把挡路的物件推到摊开的页外。

- **咖啡杯与亚麻杯垫**（右上，含**泼洒彩蛋**）：
  - 常规交互：点击荡开涟漪、升起热气并显示两行风味注；按住可在书右侧的橡木桌上平稳推动杯与杯垫（可压在抽出的小票上）。
  - **泼洒到笔记本上的彩蛋**：按住咖啡杯继续向左拖过书本右缘时，亚麻杯垫会留在木桌上（露出浅浅的温热杯底印），陶瓷杯本体会被拎起到书页上方，杯内液面接入 2D 物理晃动（`slosh`）。在书页上快速拖动、急停或轻晃会甩出深焙咖啡水滴，按抛物线落地并毛细扩散成水彩渍；直接松手放在页面上会印下一圈带自然缺口的陶杯咖啡环再礼貌滑回杯垫。咖啡渍以 `multiply` 渗入对应 `.face` 纸面，文字依然清晰可读，**翻页时随 3D 纸页一起卷曲保留，并在该页背面透出极淡的镜像「透墨」残影**（刷新恢复新纸）。
- **黄铜笔**（左下）：香槟黄铜笔身、胡桃木握位、钢笔尖。可拖动、甩动、轻点旋转；双击或点 `sketch ↗` 翻到 Page 09。拖到书上会提起并按真实针孔透视立起；Page 09 摊开时单击可立笔在点阵页上书写，`Esc`、点桌面或翻离即平滑放回原处。
- **AirPods Pro 声音开关**（左上）：哑光暖象牙耳机盒，默认开盖亮起暖琥珀针孔灯；点击开关声音并平滑翻转盒盖 90°；按住可在书左侧桌面上推动。
- **八片花瓣**（散落在桌面左右）：除指针微风外，还与窗外树影、杯口热气共享同一阵午后窗风。
- **小票**：夹在右侧书页下，悬停探出，点击或向右拉抽出整张，再点或翻页收回。

## 声音

- 全站交互按材质拆分 13 条真实采样 / 棚录塑形音频（`public/sounds/*.mp3`，共约 53 KB：`page-1` 翻页与抽小票、`nib` 钢笔走纸、`shutter` 机械布帘快门、`cup` 陶杯落垫、`pen` 黄铜胡桃木笔、`stamp` 重木邮戳、`mark` 轻点干墨点、`lid` 磁吸耳机盒盖、`card` 卡纸/吊牌翻转、`petal` 干花与蜡笔、`key` 机械键、`pop` 软触反馈、`drip` 咖啡水滴），Page 08 吊牌仅点击翻面发声、悬停摆动静音。
- 所有采样经统一 Web Audio 暖木桌早期反射总线播放并带最短防连响间隔，素材未就绪时无缝回退至轻量物理建模合成；`AudioContext` 在首次用户手势时静默解锁（兼容 iOS Safari `touchend` + 1-sample 静音脉冲与切后台自动重挂），避免控制台自动播放警告。

## 技术栈

- Next.js 15 + React 19 + TypeScript，`output: "export"` 输出纯静态 `out/`（Cloudflare Pages）。
- 手写 WebGL2（GLSL ES 3.00），无第三方 3D 或翻页库，无 CSS 框架。
- 字体全子集自托管（`public/fonts/`，4 个 woff2 共约 15.2 KB）。全站拉丁文字只用一款等宽标签体（常规 / 粗体，无斜体）：
  - Kissa Type（400 / 700）：FF Magda Clean Mono OT（商业字体，源文件不随仓库分发，需持有对应授权）。
  - Kissa Mincho：Zen Old Mincho（SIL OFL），仅含 `喫茶椎名晴樹`。
  - Kissa Marks：Magda 缺失的 `↗ ↺ ✓`，由 `scripts/gen-marks.py` 按同等字宽（550）与笔画（70）绘制。
- 胶片原图位于 `public/film/`（11 张压缩灰度图，合计约 228 KB；首屏仅加载并调色可见的 3 帧，其余帧在空闲时段错峰加载）。
- 窗外树影使用 `public/textures/canopy.png`（1024×1024 无损三通道植物剪影图版，约 98.5 KB，`<head>` 预加载）：R/G/B 分别对应窗外 `~1.4 m / 2.6 m / 4.5 m` 三层独立景深枝叶，在 `SHADE_FS` 中以刚体摆动视差与太阳圆盘半影卷积渲染，配合 `LIGHT_FS` / `LEAF_FS` 共用的 35mm 老胶片暖调柔光（halation），桌面光影无平铺重复、无流体噪点、翻合页零跳变。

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

没有 `pyftsubset` 时脚本自动跳过，直接使用已提交的 `public/fonts/*.woff2`。仅当在 `site.json` 中引入新的非 ASCII 字符时，才需在本地重跑 `gen-fonts` 并提交字体变化。

## 修改内容

全部文案和链接都在 [`src/content/site.json`](src/content/site.json)，字段说明见 [`src/content/README.md`](src/content/README.md)。

## 渲染与性能架构

```
page → Folio
        ├─ canvas[data-under]  WebGL2，DOM 之下：预烘焙 RG16UI 橡木桌面、纸张肌理、布面书脊、封面卡外檐、投影、无缝中缝
        ├─ .stage              十二个原生 DOM 页面（背景透明）；页内小图是 <canvas>，咖啡渍以 multiply 叠在对应 .face 上
        ├─ .desk               桌面物件：预烘焙静物与阴影的小 canvas、飞溅水滴层与小票 DOM
        └─ canvas[data-over]   WebGL2，DOM 之上：按卷页包围盒动态裁切的局部 4× MSAA 卷曲纸叶 + 均匀 30 fps 午后光影
```

- **原生 DOM + 局部 3D 卷页**：静止时可见页面全是原生 DOM（文字、链接、选择、无障碍完整保留）；翻页时贴平部分仍由 DOM 沿折线 `clip-path` 裁切，仅卷起部分由 `over.ts` 的局部 4× MSAA `LeafTarget` 圆柱网格（96 × 128）绘制。
- **实时贴图与同步**：页面 DOM 通过 `painter.ts` 按真实字形位置（`Range.getClientRects()`）印成纹理，并支持 `multiply` 咖啡渍叠印；Page 06 在翻入前静默预热，回翻时通过 `over.patchInk`（`gl.texSubImage2D`）实时同步动画帧到 3D 背面。
- **渲染降本**：静态橡木桌面预烘焙至 `RG16UI` 纹理（静止翻页时 `under` 零重绘）；GL uniform 位置与值缓存；切后台自动暂停时钟；花瓣、平放笔、AirPods、咖啡杯与咖啡渍均采用预烘焙或渐变替代逐帧 `shadowBlur`；`Widget.still()` 支持静止页内小图跳过清屏与重绘。
- **无障碍与降级**：`prefers-reduced-motion: reduce` 下定格光影与自动动画、改为轻量淡换；无 WebGL2 或无 JS 时优雅降级为可读的静态/淡换版面；Pages 06 / 09 已抑制 iOS Safari 长按选中与系统菜单。

| 路径 | 作用 |
|---|---|
| [`src/components/Faces.tsx`](src/components/Faces.tsx) | 十二个页面的版式与内容绑定 |
| [`src/components/Widget.tsx`](src/components/Widget.tsx) | 页内 `<canvas>` 小图挂载点 |
| [`src/app/globals.css`](src/app/globals.css) | 字体、色彩、以 `--u` 为基准的响应式排版、桌面物件与 `.face-stain` |
| [`src/lib/folio/controller.ts`](src/lib/folio/controller.ts) | 状态机、多端输入、弹簧、DOM 与 WebGL 交接、分帧印面与实时贴图同步 |
| [`src/lib/folio/curl.ts`](src/lib/folio/curl.ts) | 圆柱卷页几何、自动翻页路径、包围盒与裁切多边形 |
| [`src/lib/folio/shaders.ts`](src/lib/folio/shaders.ts) | 全部 GLSL ES 3.00 着色器 |
| [`src/lib/folio/under.ts`](src/lib/folio/under.ts) · [`over.ts`](src/lib/folio/over.ts) · [`gl.ts`](src/lib/folio/gl.ts) | 两个 WebGL2 渲染器与状态/uniform 缓存封装 |
| [`src/lib/folio/painter.ts`](src/lib/folio/painter.ts) | DOM 页面 → Canvas2D 纹理（含 `multiply` 咖啡渍合成） |
| [`src/lib/folio/model.ts`](src/lib/folio/model.ts) | 纸叶与页面正反面映射、窄屏取景页、封面外檐宽度 |
| [`src/lib/folio/bus.ts`](src/lib/folio/bus.ts) | 手帖、页内小图与桌面物件之间的事件总线与 `stale` 脏页标记 |
| [`src/lib/widgets/`](src/lib/widgets/) | 页内小图：`runtime.ts`（尺寸/时钟/指针）、`paper.ts`（07/08/10 折痕/弹簧/磨损）、`cat.ts`（Page 09 小猫笔画），其余一页一文件 |
| [`src/lib/desk/desk.ts`](src/lib/desk/desk.ts) · [`spill.ts`](src/lib/desk/spill.ts) | 桌面物件物理与绘制、咖啡杯离垫晃动、飞溅水滴与纸面水彩渍/背面透墨 |
| [`src/lib/sound.ts`](src/lib/sound.ts) | 13 路分材质棚录采样 + Web Audio 回退总线与移动端首触解锁 |

## 交互

| 输入 | 行为 |
|---|---|
| 鼠标靠近页角 / 悬停翻页按钮 | 纸角微微掀起 |
| 拖动页角或外缘 | 纸页跟手卷起；过半或快速甩动松手即翻过，否则落回 |
| 点击页缘、`Open →`、`Next →`、`← Prev`、`← Cover`、`Close ↺` | 前进或后退一步 |
| Page 01 目录 / 封底 `↺ Start over` | 连续快翻到对应页或合回封面 |
| 滚轮 / 触控板 | 一次手势翻一页，自动过滤触控板惯性滚动长尾 |
| `→` `←` `Space` `PageUp/PageDown` `Home` `End` | 翻页 / 跳到首尾 |
| 窄屏左右滑动 / 轻点页边 22% | 跨页内平滑横移越过书脊，跨纸叶真实卷页（Page 06 / 09 触摸区域优先归交互画布） |

## 部署

推送 `master` 后由 Cloudflare Pages 构建并发布到 kissa.cc。v2 存档在 `redesign/v2` 分支，更早的版本在 `legacy/v0/`。

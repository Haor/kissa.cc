# `src/content/` · 文案与链接

站点上出现的所有文字和链接都在 [`site.json`](./site.json)，包括桌面上的咖啡风味注和书缝里的小票。
编辑器会按 [`site.schema.json`](./site.schema.json) 自动校验字段。

## 修改流程

1. 编辑 `site.json`。
2. `npm run dev` 查看效果（热重载）。
3. 如果加入了新的非 ASCII 字符（汉字、符号），在本地运行 `npm run gen-fonts` 并提交 `public/fonts/` 的变化，
   否则线上会用系统字体回退显示这些字符。
4. 推送到 `master`，Cloudflare Pages 自动构建。

站点按原样显示每个字符串，不会改变大小写。全站拉丁文字只用一款等宽字体（Kissa Type，常规与粗体两个字重，没有斜体），
它自带 `→ ←`；`↗ ↺ ✓` 由 `scripts/gen-marks.py` 按同样的字宽和笔画补画。用到其他符号前先确认字体里有。日文字符由 Zen Old Mincho 子集提供，
目前只含 `喫茶椎名晴樹`。

## 结构

```jsonc
{
  "meta":     { "title", "description", "site" },     // <title>、描述
  "identity": { "name", "nameJa", "role" },           // Kissa / 椎名晴樹 / engineer · daydreamer

  "cover": {                                          // 封面：浅拿铁卡 + 米白纸贴签
    "label": {
      "title",                                        // 主标 AS I DREAMED，贴签上最大的一行，不换行
      "subtitle",                                     // 副标 personal folio · Kissa
      "vertical",                                     // 右侧竖排日文
      "formula": [{ "key", "value" }],                // 配方表，固定三行，key 自带冒号
      "site", "mark"                                  // 贴签底行：KISSA.CC … NO. 03 · 2026
    },
    "open"                                            // 封面右下的 Open →
  },

  "profile": {                                        // Page 01
    "folio", "bio", "location",
    "email": { "value", "href" },                     // 跟在所在地后面的邮箱链接
    "petal", "petalLabel",                            // 压花标本上的小字、无障碍说明
    "petalNotes": [],                                 // 点一下标本，小字依次换成这几句，再回到 petal；长度别超过 petal
    "indexLabel",
    "index": [{ "page", "title", "face" }],           // 目录，face 是 p2 … p10；两列，每列 5 行
    "sound": { "off", "on" },                         // 声音开关的两种文字（窄屏页脚的开关、宽屏桌上开关旁的提示），访问时总是 off
    "prev", "page", "next"
  },

  // Page 02–06 结构相同：一幅会回应读者的小图 + 平台信息
  "x" | "instagram" | "github" | "huggingface" | "steam": {
    "folio", "title", "handle", "note",
    "link": { "label", "href" },                      // label 后自动加 ↗
    "label",                                          // 小图的无障碍说明
    …                                                 // 各页小图里的文字，见下
    "prev", "page", "next"
  },
  //   x            wire / clock / held、feed: [{ "time", "text" }]（循环打出，每条不超过 30 个字符）
  //   instagram    action（next frame →）、head / stock / edge、frames: [{ "no", "caption", "keep" }]（固定 5 帧）
  //   github       head / hint、total（{n} 会替换成墨点数）、quiet / stamped、legend: [两端文字]
  //   huggingface  action（run pass →）、head / shape、guess / thinking / pass、guesses: [...]
  //   steam        score / wave / auto / playing / cleared

  "works": {                                          // Page 07
    "folio", "intro",
    "projects": [{ "title", "note", "links": [{ "label", "href" }] }],   // 最多 4 个，label 后自动加 ↗
    "vellumLabel",                                    // 硫酸纸样张片的无障碍说明
    "vellum": { "print", "count", "notes": [] },      // 片上的小字、小注下的编号（{n} / {of} 会被替换）、纸下轮换的铅笔小注（每句不超过 26 个字符）
    "moreLabel",
    "more": [{ "title", "by", "byIsHandle", "href" }],                   // 最多 2 行；byIsHandle 为 false 时 by 用更浅的墨色
    "prev", "page", "next"
  },

  "gear": {                                           // Page 08
    "folio", "intro",
    "tagLabel",                                       // 检定吊牌的无障碍说明
    "tag": { "head", "line", "stamp" },               // 吊牌上的大字、小字，签核框里盖的章（OK ✓）
    "groups": [{ "label", "rows": [{ "key", "value" }] }],
    "prev", "page", "next"
  },

  "notes": { "folio", "intro", "label", "undo", "clear", "prev", "page", "next" },   // Page 09 涂鸦页

  "contact": {                                        // Page 10
    "folio", "intro",
    "postmarkLabel",                                  // 邮票的无障碍说明
    "postmark": { "head", "foot", "hint", "ring", "ringFoot" },   // 邮票的票头、票脚，盖戳前的提示小字，圆戳上下两行弧形字
    "contactLabel",
    "contacts": [{ "key", "value", "href", "copy" }], // href 非空：整行是链接；href 为空：行尾是 Copy 按钮，复制 copy
    "copyLabel", "copiedLabel",
    "closing",                                        // 页尾一行落款
    "prev", "page", "next"
  },

  "back": { "mark", "site", "restart" },              // 封底

  "desk": {                                           // 桌面上的物件（只在宽屏出现）
    "cup":  { "notes": [...] },                       // 点击咖啡杯时轮流出现的风味注；每条两行，用 \n 断行
    "pen":  { "hint", "face" },                       // 笔旁的小字；双击笔翻到 face 所在的页，在那一页上单击则把笔拿起来写
    "audio": { "default", "models": { "player", "airpods" }, "between", "label" },
                                                      // 桌上的声音开关：default 是初次访问时放在桌上的那一件；models 是物件下方
                                                      // 那行小字里两件的名字，between 是夹在中间的分隔；label 是随身听面板上的丝印。
                                                      // 点它时显示的 sound: on / off 用 profile.sound
    "slip": { "tab", "title", "arrived", "items": [...], "lines": [...], "total" }   // 小票；lines 每次访问随机取一句
  }
}
```

每页都有 `prev` 和 `next`：宽屏展示整个跨页时只显示外侧的那一个，窄屏一次只看一页时两个都显示。

每页的空间是固定的（宽屏逻辑尺寸 420 × 588；窄屏每页约 340 个单位宽，等宽字体每个字符占字号的 0.55 倍，
加长文案前按这个宽度估一下会不会折行）。增加条目前先确认页面还放得下：
Page 07 保持 4 个项目和 2 行附注；封面主标只有一行；小票的 `title` 不超过 22 个字符、`total` 不超过 25 个字符、随身听的 `label` 不超过 12 个字符。

Page 03 的五幅画面、Page 04 的墨点分布、Page 05 的网络和 Page 06 的游戏是程序绘制的，
不在 `site.json` 里，对应文件在 [`src/lib/widgets/`](../lib/widgets/)。

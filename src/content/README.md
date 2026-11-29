# `src/content/` · 文案与链接

站点上出现的所有文字和链接都在 [`site.json`](./site.json)。编辑器会按
[`site.schema.json`](./site.schema.json) 自动校验字段。

## 修改流程

1. 编辑 `site.json`。
2. `npm run dev` 查看效果（热重载）。
3. 如果加入了新的非 ASCII 字符（汉字、符号），在本地运行 `npm run gen-fonts` 并提交 `public/fonts/` 的变化，
   否则线上会用系统字体回退显示这些字符。
4. 推送到 `master`，Cloudflare Pages 自动构建。

站点按原样显示每个字符串，不会改变大小写。箭头和对勾只有 `→ ← ↗ ↺ ✓` 这五个可用
（由 `scripts/gen-marks.py` 绘制），用到其他符号前先确认字体里有。

## 结构

```jsonc
{
  "meta":     { "title", "description", "site" },     // <title>、描述
  "identity": { "name", "nameJa", "role" },           // Kissa / 椎名晴樹 / engineer · daydreamer

  "cover": {                                          // 封面：浅拿铁卡 + 米白纸贴签
    "label": {
      "site", "number",                               // 贴签顶行：KISSA.CC … NO. 03
      "title", "subtitle",                            // 主标 KISSA 与斜体副标
      "vertical",                                     // 右侧竖排日文，全角空格用 U+3000
      "formula": [{ "key", "value" }],                // 配方表四行，key 自带冒号
      "foot", "mark"                                  // 贴签底行
    },
    "open"                                            // 封面右下的 Open →
  },

  "profile": {                                        // Page 01（Spread I 左页）
    "folio", "bio", "location", "contactLabel",
    "contacts": [
      { "key", "value", "href" },                     // 整行是链接
      { "key", "value", "copy" }                      // 行尾是 Copy 按钮，复制 copy 的内容
    ],
    "copyLabel", "copiedLabel",
    "prev", "page", "next"
  },

  "works": {                                          // Page 02（Spread I 右页）
    "folio", "intro",
    "projects": [{ "title", "note", "links": [{ "label", "href" }] }],   // 最多 4 个，label 后自动加 ↗
    "moreLabel",
    "more": [{ "title", "by", "byIsHandle"?, "href" }],                  // 最多 2 行
    "prev", "page", "next"
  },

  "machinery": {                                      // Page 03（Spread II 左页）
    "folio", "intro",
    "groups": [{ "label", "rows": [{ "key", "value" }] }],
    "prev", "page", "next"
  },

  "elsewhere": {                                      // Page 04（Spread II 右页）
    "folio", "intro",
    "links": [{ "platform", "note", "handle", "href" }],                 // handle 后自动加 ↗，note 排在第二行
    "closing",                                        // 页尾一行斜体结语
    "prev", "page", "next"
  },

  "back": { "mark", "site", "restart" }               // 封底
}
```

每页都有 `prev` 和 `next`：桌面双页模式只显示外侧的那一个，窄屏单叶模式两个都显示。

每页的空间是固定的（逻辑尺寸 420 × 588）。增加条目前先确认页面还放得下，
Page 02 保持 4 个项目和 2 行附注。

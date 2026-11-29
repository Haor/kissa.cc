# `src/content/` · 文案与链接

站点上出现的所有文字和链接都在 [`site.json`](./site.json)。编辑器会按
[`site.schema.json`](./site.schema.json) 自动校验字段。

## 修改流程

1. 编辑 `site.json`。
2. `npm run dev` 查看效果（热重载）。
3. 如果加入了新的非 ASCII 字符（汉字、符号），在本地运行 `npm run gen-fonts` 并提交 `public/fonts/` 的变化，
   否则线上会用系统字体回退显示这些字符。
4. 推送到 `master`，Cloudflare Pages 自动构建。

小标签（`label`、`key`、`folio`、`mark` 等）使用 Kissa Mono，站点不会自动转大写，请直接写成大写。

## 结构

```jsonc
{
  "meta":     { "title", "description", "site" },     // <title>、描述、栏眉里的 KISSA.CC
  "identity": { "name", "nameJa", "role" },           // Kissa / 椎名晴樹 / ENGINEER · DAYDREAMER

  "cover": {                                          // 封面（外卡纸）
    "label",                                          // 顶栏右侧：PERSONAL FOLIO
    "specimen": [{ "key", "value" }],                 // 左上三行标签
    "vertical",                                       // 右上竖排日文，全角空格用 U+3000
    "title", "subtitle", "foot", "open"
  },

  "profile": {                                        // Page 01（Spread I 左页）
    "folio", "mark", "bio", "location", "contactLabel",
    "contacts": [
      { "key", "value", "href" },                     // 整行是链接
      { "key", "value", "copy" }                      // 行尾是 Copy 按钮，复制 copy 的内容
    ],
    "copyLabel", "copiedLabel", "back", "page"
  },

  "works": {                                          // Page 02（Spread I 右页）
    "folio", "mark", "intro",
    "projects": [{ "title", "note", "links": [{ "label", "href" }] }],   // 最多 4 个，label 后自动加 ↗
    "moreLabel",
    "more": [{ "title", "by", "strong"?, "byIsHandle"?, "action", "href" }],  // 最多 2 行
    "page", "next"
  },

  "machinery": {                                      // Page 03（Spread II 左页）
    "folio", "mark", "intro",
    "groups": [{ "label", "rows": [{ "key", "value" }] }],
    "prev", "page"
  },

  "elsewhere": {                                      // Page 04（Spread II 右页）
    "folio", "mark", "intro",
    "links": [{ "platform", "note", "handle", "href" }],                 // handle 后自动加 ↗
    "signoff": ["…", "…"],                            // 页尾两行小字
    "page", "close"
  },

  "back": { "mark", "site", "restart" }               // 封底
}
```

每页的空间是固定的（逻辑尺寸 420 × 588）。增加条目前先确认页面还放得下，
Page 02 保持 4 个项目和 2 行附注。

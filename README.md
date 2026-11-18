# Just Text · 只要文字

> 选中网页文章，一键只保留纯文本。
> 一个标准 Chromium 扩展，适用于 **搜狗高速浏览器 / Microsoft Edge / Google Chrome / 360 / Brave / Vivaldi** 等 Chromium 内核浏览器。

网页里拖选一段文章，字体、颜色、加粗、链接、图片、表格边框、导航页脚、广告、脚本与样式会被全部剥掉，只留下干净的文字和正常的段落换行。**文本处理全程本地、不上传、不需要账号**；唯一的联网行为是面板里可选的「检查更新」（只读 GitHub 公开 Releases API，可以完全不用）。

仓库：<https://github.com/hexoblog-web-site/just-text>

---

## 一眼看懂：不用去找按钮

装好之后有两个常驻入口，默认都开着：

| 入口 | 怎么用 | 效果 |
| --- | --- | --- |
| **网页右下角的浮动图标**（蓝紫色圆形 `T`） | 选中文字 → 点它一下 | 剪贴板里已经是纯文本，页面顶端弹出「已复制 · N 字」 |
| **浏览器工具栏图标** | 选中文字 → 点一下 | 打开面板时**自动完成复制**，面板里还能继续改字、下载、调选项 |

> 工具栏图标第一次可能被收进「拼图 / 扩展」菜单里：点右上角拼图图标 → 找到「只要文字」→ 点图钉固定，之后就一直显示在地址栏旁边。
> 这两个入口为**固定默认行为**，面板里不再提供开关；浮动图标右上角的 `×` 只隐藏当前页面，刷新网页即恢复。面板采用 400×500（4:5）的舒展比例，文本框宽约 372px、高在 180–280px 间随内容向下展开（约 1.6:1），超出后改为框内滚动，外层不出现滚动条。

其他等价用法：右键「只保留文本」子菜单、`Alt+Shift+C` 复制、`Alt+Shift+V` 打开面板，以及面板里的「在页面原位净化」（把选中区域直接替换成纯文本段落，刷新网页即还原）。

---

## 自动检查更新

面板最底部有 **「检查更新」**：打开面板时会自动查一次，也可以点按钮立刻强制检查。

- 数据源：GitHub 公开接口 `api.github.com/repos/hexoblog-web-site/just-text/releases/latest`；若仓库没发正式 Release，会自动改查 `/tags`，只读取，不上传任何本机信息。
- 版本比较：把 Release 的 `tag_name`（如 `v1.2.0`）与已安装版本逐段比较；发现新版本时显示红字和发布页链接，点一下即可打开下载。
- 频率：成功结果缓存 6 小时，失败缓存 10 分钟，避免反复请求；手动点按钮可跳过缓存。
- 离线 / 被限流 / 还没有发 Release：只显示「暂时无法检查更新」，**不影响复制、下载、净化等任何本地功能**。
- 想彻底不联网：不用这个功能即可，扩展不会在后台自动轮询，也不会发送遥测。

> 要让它生效，仓库至少要有 **一个 Release 或一个 Git 标签**（标签名建议 `v1.2.0` 这种格式）。两者都没有时面板会显示「仓库还没有发布版本」并给出「去创建版本」链接——这是正常的，不代表扩展坏了。

**一键更新**

发现新版本后，面板底部的按钮会从「检查更新」变成 **「一键更新」**：

- 点击后自动下载新版 `just-text-<版本>.crx`，并尝试直接调起浏览器的安装确认；
- 浏览器的安全策略不允许扩展静默替换自身，所以最后一步需要在「添加扩展程序」弹窗点一次确认；
- 如果没弹出提示，去下载文件夹把刚下载的 CRX 拖进扩展页即可；
- 安装完成后回扩展页点「重新加载」，版本号即更新。

> **建议统一用 CRX 安装**：解压版（加载已解压的扩展程序）的扩展 ID 由文件夹路径生成，和 CRX 的签名 ID 不同，一键更新会把它当成一个新扩展再装一份，出现两个「只要文字」。先移除解压版、用 `just-text.crx` 装一次，之后就能原地更新。

**浏览器自带的「更新」按钮**

两份清单都写了 `update_url`，指向仓库根目录的 `updates.xml`。仓库推送后，支持自托管更新的内核（部分 Chrome / Edge / 搜狗版本）在扩展页点「更新」或后台定时检查时，会读取该清单并下载 `updates/just-text.crx`。

- `updates.xml` 和 `updates/just-text.crx` 由 `npm run pack` 自动生成，版本号与 `manifest.json` 保持一致；
- `updates/just-text.crx` 已在 `.gitignore` 中单独放行，**必须提交并推送**，否则远端会 404；
- 非商店扩展的自托管更新受内核策略限制，若浏览器忽略 `update_url`，用面板里的「一键更新」即可。

**发新版本的标准流程**

```bash
# 1. 改 manifest.json / manifest-v2.json / package.json 的版本号
npm run pack          # 打包 + 刷新 updates.xml 与 updates/just-text.crx
git add -A && git commit -m "release: vX.Y.Z"
git tag -f vX.Y.Z && git push && git push -f origin vX.Y.Z
```

**排查「检查不出来」**

1. 先在仓库目录运行 `node tools/check-update.js`：它会直接打印后台拿到的结果，区分「网络不通」和「仓库没版本」。
2. 若输出 `no-tags` / `仓库还没有发布版本`，说明远端还没有版本。Windows 双击父目录的 **`push-to-github.bat`**，它会推送代码并打上 `v1.2.0` 标签；也可以手动执行：

   ```bash
   git push -u origin main
   git tag -f v1.2.0
   git push -f origin v1.2.0
   ```

3. 推送完成后回扩展页点「重新加载」，再打开面板点「检查更新」，应显示「已是最新版本 v1.2.0」。版本比较用的是公开接口，GitHub 有缓存，强制点按钮可跳过本地 6 小时缓存。
4. 若 `check-update.js` 输出 `network` / `http403`，是网络或接口限流问题，与仓库内容无关，稍后重试即可。

---

## 安装（一次配置，长期可用）

**通用四步**

1. 打开扩展管理页（各浏览器入口见下表），打开右上角的 **开发者模式**。
2. 点 **加载已解压的扩展程序**，选中**本仓库根目录**（直接含有 `manifest.json` 的那一层），确认卡片开关为启用。
3. 把图标固定到工具栏（拼图 → 图钉）。
4. 验证：打开任意新闻网页，选中一段文字，点右下角浮动图标，粘到记事本；或在本目录运行 `python -m http.server 8000`，访问 `http://localhost:8000/demo.html`（直接双击 `file://` 打开时，需先在扩展详情里开启「允许访问文件网址」，否则内容脚本不会注入）。

| 浏览器 | 扩展页地址 | 备注 |
| --- | --- | --- |
| 搜狗高速浏览器 | `chrome://extensions` 或 `sogou://extensions` | 必须切到 **高速模式**（地址栏左侧闪电图标）；兼容模式是 IE 内核，不加载扩展 |
| Microsoft Edge | `edge://extensions` | 若提示需开启「允许来自其他应用商店的扩展」，打开后重试 |
| Google Chrome | `chrome://extensions` | 直接用 MV3 清单 |
| 360 / Brave / Vivaldi / Opera | 各自的 `chrome://extensions` / `opera://extensions` | 同为 Chromium 内核 |
| Windows 本机 | 双击 `install.bat` | 自动打开扩展页，并把扩展目录路径放进剪贴板（在「选择文件夹」窗口按 `Ctrl+V` 即可） |

**也可以装 CRX**：用 `npm run pack` 生成 `just-text.crx`（CRX3），在开发者模式下把它拖进扩展页。旧内核不认 CRX3 时，回到「加载已解压的扩展程序」。

**旧内核回退**：Chromium < 88 或提示「不支持 Manifest V3」时，把 `manifest.json` 改名为 `manifest-v3.json` 备份，把 **`manifest-v2.json` 改名为 `manifest.json`**，回扩展页点「重新加载」。两份清单共用同一套业务代码。

**搜狗浏览器两个坑**

- 扩展卡片变灰 / 被自动禁用：菜单 → 选项 → 安全设置 → 临时关闭 **扩展防护**，再回扩展页启用。
- 用 `file://` 打开 `demo.html` 做测试时，需在扩展详情打开 **允许访问文件网址**；用本地 HTTP 服务打开则不需要。

> `Alt+Shift+C` / `Alt+Shift+V` 若与浏览器快捷键冲突，可在 `chrome://extensions/shortcuts`（Edge 为 `edge://extensions/shortcuts`）里改。

---

## 清洗规则与选项

**默认清除**：`script` / `style` / `noscript` / `svg` / `canvas` / `iframe` / 音视频 / 表单控件、`nav` / `header` / `footer` / `aside`、`hidden` / `aria-hidden` / `display:none` 元素、带 `ad` 类名的广告容器；图片默认完全忽略，链接只保留锚文本；块级元素还原为段落分隔，`<br>` 还原为单换行，表格单元格用空格隔开。

**只要文章正文（默认强制，不提供开关）**：

- `pre` / `code` / `kbd` / `samp` / `var` 等代码片段整体丢弃，正文里的代码不会混进来；
- `figure` / `figcaption` / `caption` 整块丢弃，`class`/`id` 含 `caption`、`description`、`credit`、`alt` 等图片说明容器一并剔除——**不复制图片介绍、图注、alt 或 `art` 之类杂项**；
- 文本里残留的 `<div class="x">`、`&lt;p&gt;`、HTML 注释、实体字符会被剥成干净文字；
- 只剩标记残片的整行（如 `art`、`src`、`png`、裸 URL）直接删掉，不进入剪贴板。

**后处理**：`&nbsp;` 转普通空格、去掉零宽字符和软连字符、去行首尾空白、合并连续空格、合并多余空行。

面板里的选项实时生效并自动保存，右键菜单、快捷键、浮动图标同样使用这些设置：

| 选项 | 默认 | 作用 |
| --- | :---: | --- |
| 保留段落换行 | 开 | 关掉后全文合并成一行 |
| 段间保留空行 | 关 | 段落之间多留一个空行 |
| 去行首尾空白 | 开 | 清掉缩进和行尾空格 |
| 合并连续空格 | 开 | `A   B` → `A B` |
| 去零宽字符 | 开 | 清除网页里藏的 `\u200B` 等不可见字符 |
| 去广告 / 隐藏区块 | 开 | 按保守关键词剔除广告容器 |
| 图片保留占位 | 关 | `[图片：alt 说明]` |
| 链接附加网址 | 关 | 锚文本后面补上完整 URL |
| 合并硬换行断句 | 关 | 把被 `<br>` 拦腰截断的中文句子接回去 |
| 点图标自动复制 | 开 | 打开面板即完成复制（一键直达） |
| 页面浮动图标 | 开 | 网页右下角常驻 `T` 按钮 |

---

## 目录结构

```
just-text/
├── manifest.json             MV3 清单（默认，Chromium 88+）
├── manifest-v2.json          MV2 清单（旧内核时改名为 manifest.json）
├── background.js             右键菜单 + 快捷键 + 指令转发（双版本兼容）
├── purify.js                 核心：选区克隆 → 去格式 → 段落还原 → 空白归一化
├── content.js                选区缓存、剪贴板、常驻浮动图标、页面浮层、原位净化
├── popup.html / popup.css / popup.js    工具栏面板
├── icons/                    16 / 48 / 128 PNG 图标
├── demo.html                 富文本自测页（加粗、彩色、链接、图片、表格、广告、脚本……）
├── install.bat               Windows 一键打开扩展页 + 复制目录路径
├── LICENSE                   MIT
├── test/
│   ├── normalize.test.js     字符串归一化单测
│   └── dom-test.html         真实浏览器里的 DOM 清洗测试页
└── tools/
    ├── make_icons.py         重新生成图标（纯标准库）
    ├── check-extension.js    校验两份清单完整性
    ├── run-dom-test.js       调用 Chromium 无头浏览器跑 DOM 测试
    └── pack.js               用本机 Chromium 打包 .crx
```

---

## 开发与测试

只需要 Node.js（无第三方依赖）和一个 Chromium 内核浏览器：

```bash
npm test          # 字符串归一化单测 10/10 + 两份清单校验
npm run test:dom  # 真实 Chromium 内核里的 DOM 清洗测试 19/19
npm run test:all  # 以上全部
npm run pack      # 生成 just-text.crx（首次同时生成 just-text.pem），均在父目录
```

`tools/run-dom-test.js` 会自动寻找本机 Edge / Chrome / 搜狗浏览器；也可以 `PT_BROWSER="浏览器exe路径" npm run test:dom` 指定。

**验证现状**：JS 语法检查、MV2/MV3 清单完整性、字符串单测 10/10、Edge Chromium 无头 DOM 测试 19/19 全部通过；`--pack-extension` 打包出合法 CRX3，说明清单被内核正式接受。另外用 `--headless=new --load-extension` 加载本扩展访问本地页面，确认内容脚本成功注入并生成 `#pt-fab-host` 浮动图标。DOM 测试覆盖段落换行、内联格式剥离、链接与图片取舍、脚本/样式/隐藏元素清除、代码片段与 HTML 碎片剔除、图注/图片说明整块丢弃、`<br>`、列表、表格、导航页脚、广告容器、`&nbsp;` 与零宽字符、段间空行、统计信息、Selection API。

> 如实说明：搜狗浏览器本体不响应 `--headless`，无法自动驱动测试（实测启动超时），因此没有声称「在搜狗里自动测过」。安装后请用 `demo.html` 手动走一遍完整流程。

---

## 隐私与实现说明

- **不联网、不上传**：代码里没有任何 `fetch` / `XMLHttpRequest` / 远程脚本，也没有账号体系。
- 只在本地 `chrome.storage.local` 保存清洗选项、两个一键直达开关、最近一次提取的文本（用于选区丢失时回显）。
- 浮动图标与页面浮层都放在 Shadow DOM 里，不污染宿主页面样式；清洗只操作 `Range.cloneContents()` 的副本，除非点「原位净化」，否则**绝不修改原网页**。
- 剪贴板使用 `navigator.clipboard.writeText`，失败时回退到 `document.execCommand('copy')`。
- `*.pem` 是 CRX 打包私钥，`*.crx` / `*.zip` 是构建产物，均已在 `.gitignore` 中排除，**请勿把私钥提交到仓库**。

---

## 已知限制

1. 浏览器内部页面（`chrome://`、`edge://`、`sogou://`、扩展商店页）不允许注入内容脚本，插件在这些页面上不工作。
2. 选区落在 `input` / `textarea` / `contenteditable` 里时，「原位净化」会拒绝执行。
3. 右键菜单 / 快捷键触发的复制在极少数站点可能被剪贴板策略拦截，此时点浮动图标或工具栏图标（有真实用户手势）最稳。
4. 「原位净化」是实验功能：跨多个不规则节点的大选区可能改变局部 DOM 结构，刷新页面即完全恢复。
5. 只能读取 DOM 里的文字，不做 OCR；Shadow DOM 内的文本取决于页面实现。
6. 极少数禁用 Shadow DOM 或拒绝挂载节点的页面，浮动图标会自动降级为不显示（不会报错），工具栏图标、右键菜单与快捷键仍然可用。

---

## 许可

[MIT](LICENSE) © 2026 hexoblog-web-site

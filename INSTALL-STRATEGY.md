# Just Text · 安装简化与多浏览器兼容策略

## 问题本质

不是 `install.bat` 写得不够好，而是**「浏览器扩展」这个形态本身就要求用户进入开发者模式**。
连开发者都要折腾目录名、重启、清缓存才能升级，普通用户第一步就放弃。

现状门槛：打开扩展页 → 开开发者模式 → 选「加载已解压」→ 找对文件夹 → 关搜狗扩展防护 →
切高速模式 → 固定工具栏。任何一步卡住就失败。

## 核心策略：算法与分发形态解耦

`purify.js` 已经是 UMD 模块，`normalizeText` / `standardize` 是纯函数，不依赖浏览器 API。
把清洗能力拆成三层，一份核心代码喂给多种入口：

```
purify.js 核心引擎（零第三方依赖，Node 可测）
   ├─ 书签小工具 bookmarklet   → 零安装，全浏览器，1 步
   ├─ 浏览器扩展（现有）        → 功能完整，需安装
   └─ 在线网页 / 复制粘贴页     → 无需安装，需手动粘贴
```

## 方案清单（按推荐度排序）

### 方案 A：书签小工具（bookmarklet）— ✅ 已实现

**实现产物**：
- `bookmarklet.html` — 安装落地页，拖拽链接装到书签栏
- `bookmarklet.src.js` — 远程脚本模板（源码）
- `bookmarklet.js` — 构建产物，自包含 purify 引擎（23.4KB），托管到 CDN
- `bookmarklet-loader.txt` — 瘦 loader（书签里存的那句），含内联兜底
- `tools/build-bookmarklet.js` — 一键构建
- `tools/test-bookmarklet-e2e.js` — 端到端测试

**发布新版流程**：
```bash
# 1. 改代码（purify.js 或 bookmarklet.src.js）
npm run build:bookmarklet      # 重新生成 bookmarklet.js 和落地页
npm run test:bookmarklet       # 端到端验证
git add -A && git commit -m "feat: 更新书签版" && git push
# 完事。用户点书签就是新版（jsDelivr @main 缓存最长 12 小时，
# 但 loader 里的 ?t=时间戳 会绕过缓存）
```

**设计要点**：
- 瘦 loader 极简且稳定（含内联兜底），用户书签存的就是它，尽量不改
- 所有可变逻辑放远程 `bookmarklet.js`，更新它 = 全用户升级
- 内联兜底：网络失败或网站 CSP 拦截外部脚本时，用简化版逻辑保底

**原方案描述（供参考）**：

**用户操作**：把一个链接拖进书签栏 → 在任意网页选中文字 → 点书签 → 纯文本进剪贴板。

- 门槛：1 步，零安装、无需开发者模式、无需商店审核
- 兼容：Chrome / Edge / 搜狗 / 360 / Firefox / Safari 全通吃，桌面移动都行
- 代价：拿不到右键菜单、全局快捷键、面板 UI（这些是扩展专属）
- 体积：`purify.js` 约 19KB，压缩后 bookmarklet URL 可接受
- 工作量：**低（半天）** — 核心逻辑已有，只需写一个 `javascript:` URL 生成脚本 + 落地页

### 方案 B：智能安装页 install.html

**用户操作**：打开一个网页 → 自动检测浏览器类型和内核版本 → 给出对应的「一键安装」按钮和图文指引。

- 检测：UA + `navigator.userAgentData` 判断 Chrome/Edge/Firefox/搜狗/360/QQ
- 分发：Chromium 系给 CRX 下载；Firefox 给 XPI 或 AMO 链接；国产套壳给加载目录指引 + 自动复制路径
- 兼容层：用 `webextension-polyfill` 抹平 `chrome.*` / `browser.*` API 差异
- 清单：按内核版本自动选 MV2 / MV3 manifest（已有 `manifest-v2.json` 基础）
- 工作量：**中（1-2 天）**

### 方案 C：官方商店上架 — 长期正解

**用户操作**：商店搜索「只要文字」→ 点「添加到浏览器」→ 完事，还自动更新。

- Chrome Web Store / Edge Add-ons / Firefox Add-ons / 360 / 搜狗应用市场
- 每家商店单独提交、单独审核，有的要开发者账号费用（Chrome $5 一次性）
- 国内商店对国产套壳浏览器覆盖最好
- 工作量：**高（数天 + 审核等待）**

### 方案 D：升级机制改造

今天手动折腾的根源：本扩展是「加载已解压」安装的，这类扩展**永远不会自动更新**。
- `updates.xml` + jsDelivr 的自托管更新只对 CRX 安装的扩展生效
- 要根治，必须走 CRX 或商店分发，让浏览器原生更新生效
- 或提供一个「一键升级脚本」：关闭浏览器 → 替换文件 → 改目录名 → 重启，全自动

## 建议执行顺序

1. **立刻做方案 A**：bookmarklet 覆盖 80% 只是想「复制纯文本」的用户，零门槛
2. **并行做方案 B**：智能安装页兜住想要完整功能的用户
3. **长期做方案 C**：商店上架，一劳永逸解决安装 + 自动更新
4. **方案 D 作为补丁**：给存量用户一键升级工具

## 兼容性技术要点

- **API 差异**：`chrome.*` (回调) vs `browser.*` (Promise) → `webextension-polyfill` 统一
- **manifest 差异**：MV2 用 `background.scripts`，MV3 用 `service_worker`；已有两份清单
- **国产套壳**：搜狗/360/QQ 内核版本参差，检测 `minimum_chrome_version` 自动选清单
- **剪贴板**：`navigator.clipboard.writeText` 需 HTTPS 或扩展环境，本地文件降级用 `document.execCommand('copy')`
- **升级**：CRX 分发才能用 `update_url` 自动更新；加载目录方式需脚本辅助

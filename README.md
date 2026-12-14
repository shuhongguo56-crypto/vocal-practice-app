# 练声平台 · 每日练习与作业导出

一个**免费、零后端、本地优先**的练声平台：管理 8 首练习曲，每天录/传音频，自动规范命名，一键导出可直接发给老师的 ZIP，完整备份与还原。

> **现在它跑在你自己的 GitHub 账号下，并且能装进手机主屏。**
> 在线地址：https://shuhongguo56-crypto.github.io/vocal-practice-app/
> 仓库：https://github.com/shuhongguo56-crypto/vocal-practice-app
>
> 三层保障，任一层失效都不影响使用：
> 1. **GitHub Pages**（云端，你自己的账号）——电脑关机、WorkBuddy 会话结束都无关；
> 2. **PWA 装到主屏** —— 装一次后 Service Worker 把整个应用缓存到手机，**断网、GitHub 打不开照样用**；
> 3. **单文件离线版** `docs/standalone.html` —— CSS/JS/图标全内联，存进手机「文件」App 直接打开，零网络请求。
>
> 伴奏、录音、练习记录只存在**手机浏览器本机**的 IndexedDB，可导出成普通 ZIP + JSON，不锁定在任何平台。

---

## 1. 手机安装（最关键，先做这一步）

**iPhone（iOS Safari）**
1. 用 **Safari** 打开 `https://shuhongguo56-crypto.github.io/vocal-practice-app/`（微信里先点右上角「···」→「在 Safari 中打开」）。
2. 点底部**分享按钮**（方框向上箭头）→ 下滑选「**添加到主屏幕**」→ 右上角「添加」。
3. 主屏出现蓝色声波图标「练声平台」，点开是**全屏独立 App**，没有浏览器地址栏。
4. 首次打开后联网随便点一下（例如切到「曲目管理」），让 Service Worker 把资源缓存完；之后飞行模式也能用。

**安卓（Chrome / Edge / 夸克等 Chromium 内核）**
1. Chrome 打开同一地址 → 右上角「⋮」→「**安装应用**」或「添加到主屏幕」→ 确认。
2. 若没出现安装提示：菜单里找「添加到主屏幕」，效果等同。
3. 首次联网加载一次后，断网可用。

> 装完就是本地 App：**电脑关机、没网、GitHub Pages 偶发打不开，都不影响练声和导出 ZIP**。
> 只有在「换新手机 / 清浏览器数据 / 重装」时才需要重新装；数据请按第 5 节导出备份。

**备用（连 GitHub 都打不开时）**：把 `docs/standalone.html` 这一个文件传到手机（微信文件传输助手 / 数据线 / 网盘均可），在手机「文件」App 里点开用浏览器打开即可。注意该方式下 Service Worker 不生效，部分手机浏览器会限制麦克风权限，录音建议走上面的 PWA 版。

---

## 2. 快速开始（电脑）

| 方式 | 操作 | 适用 |
| --- | --- | --- |
| **A. 本地双击** | 双击 `index.html` | 100% 免费、断网可用；麦克风权限视浏览器而定 |
| **B. 本地服务器** | `node tools/serve.mjs` → `http://localhost:8080` | 麦克风权限最可靠，可安装为 PWA |
| **C. 在线地址** | 上面的 GitHub Pages 链接 | 手机安装、换设备临时使用 |

首次打开是空的 8 首曲目（名称沿用原有练习顺序），伴奏在「曲目管理 → 批量导入伴奏」里从本机选择；**伴奏不会上传到任何服务器**。练习要求/说明是占位文本，请按老师当前要求填写。

---

## 3. 需求对照

| 你的要求 | 实现位置 |
| --- | --- |
| 管理 8 首练习曲，可灵活调整**名称 / 顺序 / 练习要求 / 说明 / 音频** | 「曲目管理」页：表格直接编辑、↑↓ 调整顺序、单首更换/移除/下载伴奏、可增删曲目；「批量导入伴奏」按选择顺序一次填 8 首 |
| **每日练习记录** | 顶部日期选择（默认北京时间今天），记录按日期归档；「练习记录」页可按日期筛选、勾选、单条下载或删除 |
| **上传或录制音频** | 每首曲目卡片：`● 开始录音`（`getUserMedia` + `MediaRecorder`）与 `⬆ 上传音频`（mp3/m4a/wav/webm/ogg/flac 等） |
| **自动规范命名** | 默认 `YYYY-MM-DD_两位编号_曲目名称.扩展名`，如 `2026-12-14_01_闭合.webm`；同名自动加 `-2`；模板可在「设置与帮助」自定义 |
| **一键导出含全部录音、命名文件、必要说明的压缩包** | 「今日练习 / 导出与备份」→ `📦 一键导出今日作业 ZIP`，也可导出全部日期或选中条目 |
| **下载后直接发给老师** | 标准 STORE 格式 ZIP，UTF-8 中文名 + CRC32，已用 Python `zipfile` 交叉验证；支持系统「保存或分享文件」面板，不支持时自动回退浏览器下载 |
| **音频、练习记录、数据都能保存/备份/下载到本地，不锁定** | 「导出完整备份 ZIP」（全部伴奏字节 + 全部录音字节 + `manifest.json`）→ 任意设备「导入备份」完整还原；另有单条下载、曲目音频 ZIP、练习记录 CSV、曲目清单 Markdown |
| **免费 + 大陆可访问 + 长期使用** | 见第 7 节：GitHub Pages（自己账号）+ PWA 离线安装 + 单文件兜底；代码无框架、无后端、无数据库、**零外部请求** |

### 导出 ZIP 的内容

```
练声作业_2026-12-14_231200.zip
├── 录音/
│   ├── 2026-12-14_01_闭合.webm
│   ├── 2026-12-14_01_闭合-2.webm
│   └── 2026-12-14_02_真假声.webm
├── 曲目音频/                 （可在设置里关闭）
│   ├── 01_闭合.mp3 … 08_律动练习曲.m4a
├── 练习记录.csv              （带 BOM，Excel 直接打开）
├── 练习记录.json             （机器可读）
├── 曲目清单.md               （顺序、练习要求、说明、伴奏文件名）
└── 说明.txt                  （命名规则、曲目顺序与要求、录音清单、数据保存提示）
```

完整备份 ZIP 另含 `manifest.json` 与 `tracks/*.bin`、`records/*.bin`（原始字节），普通 ZIP + JSON，任意解压软件都能打开。

---

## 4. 录制行为（与既有练声流程一致）

- 伴奏**监听支路增益 100%**（实际响度受设备系统音量影响）。
- 成品里的**数字伴奏支路按 0.5 线性增益**与麦克风混入（`MediaStreamDestination`），可在「设置与帮助」改为 0 / 0.25 / 0.5 / 0.75 / 1。
- **1.5× 原调变速**：`playbackRate` + `preservesPitch = true`，只变速不变调；每首曲目可单独设 0.25× ~ 1.5×。
- 麦克风信号只进成品、不进扬声器，避免啸叫；外放伴奏被麦克风拾取时成品会保留少量串音，程度取决于 AEC、音量与房间声学。
- 旧录音一律按原样保留，不会被重新混音或改名。

---

## 5. 数据在哪里 / 怎么不丢

- 存储：浏览器 **IndexedDB**（库 `liansheng-platform`，表 `tracks` / `records` / `settings`），音频以 `Blob` 原样保存。
- 页面明确提示：**换设备、清浏览器数据、重装系统都会丢失本地数据**；提供「申请持久化存储」按钮（`navigator.storage.persist()`）。
- 建议节奏：每天练完点一次「一键导出今日作业」，每周点一次「导出完整备份」，两个 ZIP 存到电脑或网盘。
- 已在另一台设备/新浏览器上下文验证：导入备份后曲目、名称、顺序、伴奏、录音**逐字节还原**。

---

## 6. 目录结构

```
liansheng-platform/
├── index.html                 页面结构（classic script，file:// 可用）
├── styles.css                 样式（含深色模式）
├── app.js                     主逻辑：IndexedDB、录音、上传、命名、导出、备份还原
├── lib/core.js                UMD 纯逻辑：CRC32、ZIP 读写、命名、CSV/说明、备份清单
├── sw.js                      Service Worker（缓存优先 + 后台更新，仅 http(s) 注册）
├── manifest.webmanifest        PWA 清单（standalone + 192/512 PNG + maskable）
├── icon.svg / icon-192.png / icon-512.png / apple-touch-icon.png
├── dist/                       构建产物（npm run build 生成）
├── docs/                       ★ GitHub Pages 发布目录（= dist 的副本）
│   └── standalone.html         ★ 单文件离线版（CSS/JS/图标全内联）
├── tools/
│   ├── build.mjs               生成 dist/
│   ├── make-icons.py           生成 PNG 图标（Pillow）
│   ├── make-standalone.mjs     蒸馏单文件离线版
│   ├── sync-docs.mjs           同步 dist/ → docs/
│   └── serve.mjs               零依赖本地静态服务器
├── deploy/
│   ├── _headers / nginx.conf / README.md
├── netlify.toml
├── qa/
│   ├── core.test.mjs           17 项核心单元测试
│   ├── e2e.mjs                 11 项浏览器端到端验证
│   ├── pwa.mjs                 9 项 PWA / 离线专项验证
│   ├── verification-results.json / pwa-results.json
└── README.md
```

---

## 7. 中国大陆访问与「长期使用」的真实情况

> 2026 年 12 月核对，刻意写清楚的现实约束：

| 方案 | 大陆默认域名 | 备案/实名 | 长期性 |
| --- | --- | --- | --- |
| **PWA 装到主屏 / 单文件离线版** | ✅ 完全不依赖网络 | 不需要 | ✅ 永久、0 元、不受任何平台影响 |
| GitHub Pages (`*.github.io`) | ⚠️ 基本可用，但每年有几次「时通时不通、一坏好几天」 | 不需要 | ✅ 条款多年稳定（1 GB/站、100 GB/月软限）；免费版只能公开仓库 |
| Gitee Pages / CODING Pages | ❌ **已下线** | — | ❌ 已停服 |
| Vercel / Netlify / Cloudflare 默认域名 | ❌ 基本被阻断 | 不需要 | 免费额度与境内可达性都不稳 |
| 国内云国内节点（OSS / COS / CloudBase） | ✅ 快且稳 | **必须 ICP 备案 + 实名** | ❌ 免费是限时体验 |

**为什么这次能说「长期可用」**：不是因为 GitHub Pages 永远不挂，而是**装到主屏后应用本体已经完整缓存在手机里**（Service Worker 缓存优先 + 后台更新）。GitHub 只是「首次安装」和「自动升级」的入口，即使它哪天在大陆打不开，已安装的 App 照样练声、录音、导出 ZIP。极端情况下还能用 `standalone.html` 单文件版重装。

配置文件仍提供 Netlify、Nginx、Cloudflare Pages 说明；`dist/` 内容完全一致，随时可换平台，代码不用改。`docs/` 里没有任何伴奏、录音或个人数据；伴奏请通过页面导入到本机浏览器，**不要**放进公开仓库。

---

## 8. 为什么没做微信小程序 / 手机安装包

| 方案 | 判断 |
| --- | --- |
| **微信小程序** | ❌ 不作主线。需要 AppID + 微信开发者工具 + 上传审核；网络请求域名必须**已备案**；录音、文件系统、下载分享全是另一套 API，现有 Web 代码要重写大半；数据落在微信沙盒里，与「不锁定、能完整导出到本地」冲突；且小程序同样依赖微信服务器。若确实需要，可另立项目用 `mini-program-development` 流程做，但不会比 PWA 更自由。 |
| **Android APK** | ⚠️ 技术上可用 Capacitor / Trusted Web Activity 把同一份 `dist/` 包一层，但本机没有 Android SDK / Gradle（需额外下载数百 MB），且产出物与 PWA「安装到主屏」在体验上几乎等价，收益低。 |
| **iOS 原生 App** | ❌ 本机做不到。需要 macOS + Xcode + Apple 开发者账号（¥688/年，或每 7 天重签），Windows 环境无法产出可安装的 `.ipa`。 |
| **PWA（已采用）** | ✅ iOS / 安卓**双平台通吃**，能装成独立图标、全屏、离线运行，且完全免费、无需审核、无需开发者账号、数据仍在本机可导出。这是上述诉求的交集。 |

---

## 9. 验证记录（2026-12-14）

| 项目 | 环境 | 结果 |
| --- | --- | --- |
| 核心单元测试 | Node.js（纯逻辑） | ✅ **17/17**：CRC32、ZIP 往返/外部 deflate/CRC 损坏检出、命名、北京时间、CSV/Markdown/说明、备份清单 |
| 浏览器端到端 | **模拟浏览器**（本机 Chrome + Playwright）+ 合成 WAV + fake 麦克风 | ✅ **11/11**：曲目编辑排序、批量导入 8 首伴奏、上传命名、同名 `-2`、浏览器录音、一键导出 ZIP、Python `zipfile` 交叉校验、完整备份、全新上下文逐字节还原、无 JS 错误 |
| PWA / 离线专项 | **模拟浏览器**（390×844 手机视口） | ✅ **9/9**：零外部请求、manifest 可安装条件 + iOS meta、SW 注册接管与 10 项预缓存、**完全断网后重载秒开**、断网下曲目管理、**断网下导出 ZIP**、无 JS 错误、单文件版 `file://` 可用且零网络请求 |
| 线上资源 | 实际 HTTPS 请求 | ✅ `/`、`manifest.webmanifest`、`sw.js`、192/512/apple-touch PNG、`app.js`、`lib/core.js`、`standalone.html` 全部 HTTP 200 |
| **微信真机 / 手机真机** | — | ❌ **本轮 0 项实测**。iOS Safari「添加到主屏幕」、安卓「安装应用」、真机麦克风授权、1.5× 边播边录、耳机 vs 外放差异、系统分享面板均**未在本轮真机验证**，请按第 1 节自行装一次确认 |

`npm install` → `npm run check`（= 17 + 11 + 9 = 37 项）。结果另存 `qa/verification-results.json`、`qa/pwa-results.json`。

---

## 10. 已知限制与注意事项

- **微信内置浏览器**：建议「在浏览器打开」再录音；系统文件分享面板机型差异待真机确认，不出面板时用普通下载。
- **麦克风权限**：需要 HTTPS / localhost / 本地文件；被拒时改用「上传音频」导入手机里已录好的文件。
- **浏览器存储上限**：IndexedDB 容量因设备而异；页面显示已用/配额，紧张前请导出备份并清理旧录音。
- **Service Worker**：修改前端文件后请把 `sw.js` 的 `CACHE` 版本号 +1，否则已安装 PWA 可能看到旧版。
- 单个 ZIP 条目上限 4 GB（ZIP32）；日常练声远达不到，超过会明确报错并提示分批导出。
- 本项目与工作区原有的云端「练声日记」项目（含新老私人入口、老师作业链接、72 小时保留规则）**相互独立**，原有项目未被改动。

---

## 11. 发布状态与后续更新

- **在线地址**：https://shuhongguo56-crypto.github.io/vocal-practice-app/
- **仓库**：`shuhongguo56-crypto/vocal-practice-app`（public，main 分支），Pages 部署方式为 **Deploy from a branch → main /docs**（`build_type=legacy`）。
- 为什么不用 GitHub Actions：本机 `gh` 的 OAuth token 没有 `workflow` scope，提交 `.github/workflows/*.yml` 会被 GitHub 拒绝；分支部署不需要任何 workflow 文件与额外权限，对免费账户更稳。
- **改代码后如何发布**：
  ```bash
  npm run build          # 生成 dist/、单文件版、并同步到 docs/
  npm run check          # 37 项验证
  git add -A && git commit -m "说明" && git push
  ```
  push 后 GitHub Pages 自动从 `docs/` 重新构建（约 20 秒）。已安装的 PWA 会在下次打开时后台自动更新。
- 若以后想换托管：直接用同一份 `dist/`（或 `docs/`）按 `deploy/README.md` 部署，代码无需改动。

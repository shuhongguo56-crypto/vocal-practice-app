# 部署配置说明

所有方案发布的都是同一份静态产物 `dist/`（由 `npm run build` 生成），**目录里没有任何用户数据**——伴奏、录音、练习记录都存在使用者本机浏览器的 IndexedDB 里。

| 文件 | 用途 |
| --- | --- |
| `../docs/` | ★ 当前实际使用：GitHub Pages「Deploy from a branch → main /docs」，由 `tools/sync-docs.mjs` 从 `dist/` 同步 |
| `../netlify.toml` | Netlify：build = `npm run build`，publish = `dist` |
| `_headers` | 静态托管通用响应头（构建时拷进 `dist/`） |
| `nginx.conf` | 自有服务器 / 国内云主机 / NAS 的 Nginx 配置示例 |

## 当前线上部署

- 站点：https://shuhongguo56-crypto.github.io/vocal-practice-app/
- 仓库：`shuhongguo56-crypto/vocal-practice-app`（public，main 分支）
- 方式：`build_type=legacy`，`source = { branch: main, path: /docs }`
- 不用 GitHub Actions：本机 `gh` 的 OAuth token 无 `workflow` scope，提交 `.github/workflows/*.yml` 会被 GitHub 拒绝；分支部署无需额外权限，且对免费账户更稳定。
- 更新：`npm run build && npm run check && git add -A && git commit -m "..." && git push`，约 20 秒后 Pages 自动重构。

## 通用：Cloudflare Pages / Netlify / 其他静态托管

- Build command：`npm run build`
- Output directory：`dist`（或 `docs`）
- Node 版本：20+
- 不需要环境变量、不需要数据库、不需要密钥
- `docs/`、`dist/` 里都含一个 `standalone.html`（CSS/JS/图标全内联的单文件离线版），可直接下载到手机本地打开

## 中国大陆访问提示（重要）

- **免费托管的默认域名都不保证大陆可访问**：`*.vercel.app` / `*.netlify.app` / `*.pages.dev` 基本被阻断；`*.github.io` 日常能用但会周期性白屏；Gitee Pages、CODING Pages 已下线。
- 国内云（阿里云 OSS、腾讯云 COS / CloudBase / EdgeOne）国内节点快，但**绑定自定义域名必须完成 ICP 备案**，且免费额度是限时体验。
- **因此可用性不押在任何托管上**：`manifest.webmanifest` + `sw.js` 让应用能被「添加到主屏幕」装成独立 App，装一次后整个程序缓存到手机，断网与 GitHub 打不开都能继续用；`standalone.html` 是零网络的最后兜底。详见根目录 `README.md` 与 `手机安装与方案说明.md`。

## 安全与隐私

`dist/` / `docs/` 是纯静态代码，没有后端、没有数据库、没有账号、**零外部请求**（无 CDN、无统计脚本、无第三方域名）。`qa/pwa.mjs` 会监听并断言页面不发起任何外部网络请求。

请勿把私人伴奏音频放进 `dist/`、`docs/` 或提交到公开仓库；伴奏应通过页面「导入伴奏」存进使用者本机浏览器。

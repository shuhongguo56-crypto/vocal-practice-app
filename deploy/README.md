# 部署配置说明

所有方案发布的都是同一个 `dist/` 目录（由 `node tools/build.mjs` 生成），**目录里没有任何用户数据**——伴奏、录音、练习记录都存在使用者本机浏览器的 IndexedDB 里。

| 文件 | 用途 |
| --- | --- |
| `../netlify.toml` | Netlify：build = `node tools/build.mjs`，publish = `dist` |
| `../.github/workflows/pages.yml` | GitHub Pages（GitHub Actions 方式） |
| `_headers` | 静态托管通用的响应头（被 build 脚本拷进 `dist/`） |
| `nginx.conf` | 自有服务器 / 国内云主机 / NAS 的 Nginx 配置示例 |

## 通用：Cloudflare Pages / 其他静态托管

- Build command：`node tools/build.mjs`
- Output directory：`dist`
- Node 版本：20
- 不需要环境变量、不需要数据库、不需要密钥

## 中国大陆访问提示（重要）

- **免费托管的默认域名都不保证大陆可访问**：`*.vercel.app` / `*.netlify.app` / `*.pages.dev` / `*.workers.dev` 基本被阻断；`*.github.io` 日常能用但会周期性白屏；Gitee Pages、CODING Pages 已下线。
- 国内云（阿里云 OSS、腾讯云 COS / CloudBase / EdgeOne）国内节点快，但**绑定自定义域名必须完成 ICP 备案**，且免费额度是限时体验、不是长期免费。
- 因此本项目的长期可用性不押在任何一家托管上：**本地运行是主方案，在线地址只是便利**。详见根目录 `README.md`。

## 安全与隐私

`dist/` 是纯静态代码，没有后端、没有数据库、没有任何用户数据。页面里只有一行**异步、非阻塞的匿名访问统计脚本**（WorkBuddy 应用自带的浏览计数）；离线运行或该 CDN 在中国大陆被拦截时会静默失败，不影响练声、录音、导出等任何功能。如需「完全零外部请求」的纯离线版，删掉 `index.html` 中 `workbuddy-analytics` 那一行即可。

请勿把私人伴奏音频放进 `dist/` 或提交到公开仓库；伴奏应通过页面「导入伴奏」存进使用者本机浏览器。

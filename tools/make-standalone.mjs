/*
 * 蒸馏：把整个平台压成一个可独立运行的 HTML 文件。
 * 用法：node tools/make-standalone.mjs
 * 产物：dist/standalone.html
 *
 * 所有 CSS / JS / 图标内联，零外部请求、零托管、零网络依赖。
 * 可直接发给手机、存进「文件」App、放 U 盘、双击打开。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const read = (f) => readFile(join(root, f), 'utf8');

let html = await read('index.html');
const css = await read('styles.css');
const core = await read('lib/core.js');
const app = await read('app.js');
const icon = (await readFile(join(root, 'icon-192.png'))).toString('base64');
const touch = (await readFile(join(root, 'apple-touch-icon.png'))).toString('base64');

// 防止源码里出现 </script> 提前闭合内联脚本
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');

html = html
  .replace(/<link rel="manifest"[^>]*>\s*/i, '')
  .replace(/<link rel="stylesheet" href="\.\/styles\.css">/i,
    `<style>\n${css}\n</style>`)
  .replace(/<link rel="icon" href="\.\/icon\.svg"[^>]*>/i,
    `<link rel="icon" href="data:image/png;base64,${icon}" type="image/png">`)
  .replace(/<link rel="icon" href="\.\/icon-192\.png"[^>]*>/i, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>/i,
    `<link rel="apple-touch-icon" href="data:image/png;base64,${touch}">`)
  // 必须用函数式 replacer：替换串里若含 $$ / $& 等，String.replace 会做特殊替换，
  // 曾把 app.js 的 `const $$` 变成 `const $` 导致重复声明。
  .replace(/<script src="\.\/lib\/core\.js"><\/script>/i,
    () => `<script>\n${safe(core)}\n</script>`)
  .replace(/<script src="\.\/app\.js"><\/script>/i,
    () => `<script>\n${safe(app)}\n</script>`);

// 开头加一段离线版说明（只在查看源码时可见，不影响界面）
const banner = `<!-- 练声平台 · 单文件离线版（蒸馏版）
  由 node tools/make-standalone.mjs 生成，请勿手工编辑。
  CSS / JS / 图标全部内联；无 CDN、无后端、无网络请求。
  双击或手机「文件」App 打开即可用；伴奏、录音、记录仍存在本机浏览器 IndexedDB，
  请用「导出与备份 → 导出完整备份」定期存成 ZIP。
  注意：file:// 下无法注册 Service Worker，且部分手机浏览器会限制麦克风权限；
  需要录音与「添加到主屏幕」请用 https 托管的 PWA 版。
-->\n`;
html = banner + html;

const out = join(dist, 'standalone.html');
await writeFile(out, html, 'utf8');
console.log(`standalone.html 已生成：${Buffer.byteLength(html)} 字节，零外部请求`);

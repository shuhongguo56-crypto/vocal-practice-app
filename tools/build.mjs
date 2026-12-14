/*
 * 生成纯静态发布目录 dist/ —— 只包含运行所需文件，不含测试、文档和任何用户数据。
 * 用法：node tools/build.mjs
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const files = [
  'index.html', 'styles.css', 'app.js', 'sw.js',
  'manifest.webmanifest', 'icon.svg', 'lib/core.js',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
];
for (const f of files) {
  await cp(join(root, f), join(dist, f));
}
await cp(join(root, 'deploy', '_headers'), join(dist, '_headers'));
await writeFile(join(dist, '.nojekyll'), '', 'utf8');
await writeFile(join(dist, 'README.txt'), [
  '练声平台 · 静态发布目录',
  '',
  '这个目录里没有任何用户数据：伴奏、录音和练习记录都保存在使用者本机浏览器的 IndexedDB。',
  '把本目录整个放到任意静态托管（或直接用本地服务器打开）即可运行。',
  '手机浏览器打开后「添加到主屏幕」，即安装为独立 App，之后可完全离线使用。',
  '',
  '文件清单：index.html / styles.css / app.js / lib/core.js / sw.js /',
  '          manifest.webmanifest / icon.svg / icon-192.png / icon-512.png /',
  '          apple-touch-icon.png / _headers / .nojekyll',
].join('\r\n'), 'utf8');

console.log('dist/ 已生成：' + files.length + ' 个运行文件 + 部署辅助文件');

/*
 * 零依赖本地静态服务器（推荐在中国大陆长期使用的运行方式）
 *   node tools/serve.mjs [端口]       默认 8080
 *   node tools/serve.mjs 8080 --dist 发布 dist/ 而非源码根目录
 * 打开 http://localhost:8080 即可。localhost 是安全上下文，可用麦克风录音。
 */
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const port = Number(args.find((a) => /^\d+$/.test(a)) || 8080);
const base = args.includes('--dist') ? join(root, 'dist') : root;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
  '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.zip': 'application/zip',
};

createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let rel = normalize(pathname.replace(/^\/+/, '')).replace(/^(\.\.[/\\])+/, '');
    if (rel === '.' || rel === '' || rel.endsWith(sep)) rel = join(rel, 'index.html');
    const file = join(base, rel);
    if (!file.startsWith(base)) { res.writeHead(403).end('Forbidden'); return; }
    const info = await stat(file);
    if (info.isDirectory()) { res.writeHead(302, { Location: pathname + '/' }).end(); return; }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      // 允许 PWA / 录音在 localhost 正常工作
      'Permissions-Policy': 'microphone=(self)',
    });
    createReadStream(file).pipe(res);
  } catch (_) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`练声平台已启动： http://localhost:${port}`);
  console.log(`服务目录： ${base}`);
});

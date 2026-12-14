/*
 * PWA / 离线专项验证（模拟浏览器，非微信真机）
 * 覆盖：零外部请求、manifest 可安装条件、Service Worker 注册与缓存清单、
 *       断网后重新打开仍能秒开并继续导出、单文件离线版 file:// 可运行。
 * 用法：node qa/pwa.mjs   （需先 npm run build，且本机装有 Chrome）
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as netServer } from 'node:net';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const results = [];
const check = (name, detail = '') => {
  results.push({ name, status: 'PASS', detail });
  console.log('  PASS  ' + name + (detail ? '  — ' + detail : ''));
};

const freePort = () => new Promise((res, rej) => {
  const s = netServer();
  s.on('error', rej);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});

async function main() {
  const port = await freePort();
  const base = `http://localhost:${port}/`;
  const srv = spawn(process.execPath, ['tools/serve.mjs', String(port), '--dist'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('静态服务器启动超时')), 12000);
    srv.stdout.on('data', (d) => { if (String(d).includes('http://localhost')) { clearTimeout(t); res(); } });
    srv.on('error', rej);
  });

  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  try {
    const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    const external = [];
    const pageErrors = [];
    page.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u);
    });
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__LS__ && window.__LS__.state.tracks.length === 8, null, { timeout: 20000 });
    check('PWA 首屏加载，8 首曲目就位');
    assert.deepEqual(external, [], '页面不得发起任何外部请求，实际：' + external.join(', '));
    check('零外部请求（无 CDN、无统计、无第三方域名）');

    // manifest 可安装条件
    const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './');
    assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.type === 'image/png'));
    assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png'));
    assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
    for (const i of manifest.icons.filter((x) => x.type === 'image/png')) {
      const r = await page.evaluate(async (src) => (await fetch(src)).status, i.src);
      assert.equal(r, 200, '图标可访问: ' + i.src);
    }
    const iosMeta = await page.evaluate(() => ({
      capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content,
      touch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
    }));
    assert.equal(iosMeta.capable, 'yes');
    assert.ok(iosMeta.touch, 'iOS 主屏图标存在');
    check('manifest 满足可安装条件 + iOS 全屏/触摸图标 meta 齐备',
      '192/512 PNG + maskable + standalone');

    // Service Worker 注册、接管、缓存清单
    await page.waitForFunction(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return !!(r && r.active);
    }, null, { timeout: 20000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys[0]);
      return { name: keys[0], urls: (await c.keys()).map((r) => new URL(r.url).pathname) };
    });
    assert.equal(cached.name, 'liansheng-v2');
    assert.ok(cached.urls.some((u) => u.endsWith('/index.html')));
    assert.ok(cached.urls.some((u) => u.endsWith('/app.js')));
    assert.ok(cached.urls.some((u) => u.endsWith('/icon-512.png')));
    check('Service Worker 已注册并接管，应用外壳全部预缓存', cached.urls.length + ' 项');

    // 断网重载
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LS__ && window.__LS__.state.tracks.length === 8, null, { timeout: 20000 });
    assert.ok((await page.title()).includes('练声平台'));
    check('完全断网后重新打开仍能秒开（SW 缓存优先）');

    await page.click('#tabs button[data-tab="tracks"]');
    const rows = await page.locator('#tracks-tbody tr').count();
    assert.equal(rows, 8, '离线状态下曲目管理应仍显示 8 行');
    check('断网下曲目管理可用', rows + ' 行');

    // 断网下导出完整备份
    await page.click('#tabs button[data-tab="export"]');
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.click('[data-action="export-backup"]'),
    ]);
    const bytes = await readFile(await dl.path());
    assert.equal(bytes.subarray(0, 2).toString(), 'PK', '离线导出的应是合法 ZIP');
    check('断网下仍可导出完整备份 ZIP', bytes.length + ' 字节');

    await ctx.setOffline(false);
    assert.deepEqual(pageErrors, [], '不应有 JS 错误');
    check('无 JS 运行时错误');
    await ctx.close();

    // 单文件离线版：file:// 打开，零网络请求
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await ctx2.newPage();
    const ext2 = [];
    p2.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:')) ext2.push(u);
    });
    const errs2 = [];
    p2.on('pageerror', (e) => errs2.push(String(e)));
    const fileUrl = pathToFileURL(join(root, 'dist', 'standalone.html')).href;
    await p2.goto(fileUrl, { waitUntil: 'load' });
    await p2.waitForFunction(() => window.__LS__ && window.__LS__.state.tracks.length === 8, null, { timeout: 20000 });
    assert.deepEqual(ext2, [], '单文件离线版不得发起网络请求');
    assert.deepEqual(errs2, [], '单文件离线版不应有 JS 错误');
    assert.ok((await p2.title()).includes('练声平台'));
    check('单文件离线版 file:// 直接打开可用且零网络请求', '8 首曲目就位');
    await ctx2.close();

    const summary = { environment: '模拟浏览器（本机 Chrome + Playwright）', checks: results.length, passed: results.filter((r) => r.status === 'PASS').length, results };
    await writeFile(join(here, 'pwa-results.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`\nPWA 离线专项：${summary.passed}/${summary.checks} PASS`);
  } finally {
    await browser.close();
    srv.kill();
  }
}

main().catch((e) => { console.error('PWA 验证失败：', e); process.exitCode = 1; });

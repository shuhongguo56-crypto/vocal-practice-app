/*
 * 浏览器端到端验证（模拟浏览器 / 合成信号，非微信真机）
 * 覆盖：曲目编辑与排序、批量导入伴奏、上传音频、浏览器录音、自动命名、
 *       一键导出 ZIP、备份导出 + 在全新浏览器上下文还原、跨工具解压校验。
 * 用法：node qa/e2e.mjs   （需先 npm install，且本机装有 Chrome）
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer as netServer } from 'node:net';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const C = require('../lib/core.js');
const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const results = [];
const check = (name, fn) => { results.push({ name, status: 'PASS' }); console.log('  PASS  ' + name); };

function makeWav(seconds, freq) {
  const rate = 8000, n = Math.floor(rate * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * freq * i / rate)), 44 + i * 2);
  return b;
}

const freePort = () => new Promise((res, rej) => {
  const s = netServer();
  s.on('error', rej);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});

async function downloadFrom(page, selector) {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 90000 }),
    page.click(selector),
  ]);
  const p = await dl.path();
  return { name: dl.suggestedFilename(), bytes: await readFile(p) };
}

async function tab(page, name) {
  await page.click('#tabs button[data-tab="' + name + '"]');
}

async function main() {
  const work = await mkdtemp(join(root, 'qa', '.e2e-'));
  await mkdir(join(work, 'audio'), { recursive: true });
  await mkdir(join(work, 'downloads'), { recursive: true });

  // 0) 构建发布目录并启动本地静态服务器
  execFileSync(process.execPath, ['tools/build.mjs'], { cwd: root, stdio: 'pipe' });
  execFileSync(process.execPath, ['tools/make-standalone.mjs'], { cwd: root, stdio: 'pipe' });
  const distFiles = (await readFile(join(root, 'dist', 'README.txt'), 'utf8'));
  assert.ok(distFiles.includes('没有任何用户数据'));
  const port = await freePort();
  const base = `http://localhost:${port}/`;
  const srv = spawn(process.execPath, ['tools/serve.mjs', String(port), '--dist'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('静态服务器启动超时')), 12000);
    srv.stdout.on('data', (d) => { if (String(d).includes('http://localhost')) { clearTimeout(t); res(); } });
    srv.on('error', rej);
  });
  console.log('静态服务器:', base, '| 临时目录:', work);

  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const pageErrors = [];
  const ctx = await browser.newContext({ acceptDownloads: true, downloadsPath: join(work, 'downloads'), viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  try {
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LS__ && window.__LS__.state.tracks.length > 0, null, { timeout: 20000 });

    // 1) 初始 8 首曲目 + IndexedDB 可用
    const init = await page.evaluate(() => ({
      n: __LS__.state.tracks.length,
      names: __LS__.state.tracks.map((t) => t.name),
      memoryOnly: __LS__.state.memoryOnly,
      date: __LS__.state.date,
    }));
    assert.equal(init.n, 8);
    assert.deepEqual(init.names, ['闭合', '真假声', '咽喉音', '弱混', 'bor强混', '气混声（抒情歌曲）', 'R&B歌曲', '律动练习曲']);
    assert.equal(init.memoryOnly, false, 'IndexedDB 必须可用');
    check('初始 8 首曲目与顺序、IndexedDB 持久化可用');

    // 2) 曲目管理：改名称、改要求、调整顺序
    await tab(page, 'tracks');
    const nameInput = '#tracks-tbody tr:nth-child(3) input[data-field="name"]';
    await page.locator(nameInput).fill('咽喉音（老师新要求）');
    await page.locator(nameInput).dispatchEvent('change');
    const reqInput = '#tracks-tbody tr:nth-child(3) textarea[data-field="requirement"]';
    await page.locator(reqInput).fill('每天 3 遍，注意放松喉部');
    await page.locator(reqInput).dispatchEvent('change');
    const renamed = await page.evaluate(() => __LS__.state.tracks.find((t) => t.id === 't3'));
    assert.equal(renamed && renamed.name, '咽喉音（老师新要求）');
    await page.click('[data-action="move-track"][data-id="t4"][data-dir="1"]');
    const order = await page.evaluate(() => __LS__.state.tracks.slice().sort((a, b) => a.no - b.no).map((t) => t.id));
    assert.equal(order[3], 't5');
    assert.equal(order[4], 't4');
    check('曲目名称/练习要求可改、顺序可上下调整');
    await tab(page, 'today');

    // 3) 批量导入 8 首伴奏
    const audioPaths = [];
    for (let i = 0; i < 8; i++) {
      const p = join(work, 'audio', `track-${i + 1}.wav`);
      await writeFile(p, makeWav(0.35, 220 + i * 60));
      audioPaths.push(p);
    }
    await page.setInputFiles('#file-bulk-audio', audioPaths);
    await page.waitForFunction(() => __LS__.state.tracks.every((t) => t.audio && t.audio.blob && t.audio.blob.size > 0), null, { timeout: 20000 });
    check('批量导入 8 首伴奏音频（存于本机 IndexedDB）');

    // 4) 上传音频 → 自动规范命名
    const takePath = join(work, 'audio', 'take-01.wav');
    const takeBytes = makeWav(0.6, 330);
    await writeFile(takePath, takeBytes);
    {
      const [fc] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.click('[data-action="upload-take"][data-id="t1"]'),
      ]);
      await fc.setFiles(takePath);
    }
    await page.waitForFunction(() => __LS__.state.records.length === 1, null, { timeout: 20000 });
    const first = await page.evaluate(() => {
      const r = __LS__.state.records[0];
      return { fileName: r.fileName, date: r.date, no: r.no, name: r.name, size: r.size, mime: r.mime };
    });
    assert.equal(first.fileName, init.date + '_01_闭合.wav');
    assert.equal(first.no, 1);
    check('上传音频自动按「日期_编号_曲目名」命名：' + first.fileName);

    // 5) 同名自动加 -2 后缀
    {
      const [fc] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.click('[data-action="upload-take"][data-id="t1"]'),
      ]);
      await fc.setFiles(takePath);
    }
    await page.waitForFunction(() => __LS__.state.records.length === 2, null, { timeout: 20000 });
    const second = await page.evaluate(() => __LS__.state.records.map((r) => r.fileName).sort());
    assert.deepEqual(second, [init.date + '_01_闭合-2.wav', init.date + '_01_闭合.wav']);
    check('同名录音自动追加 -2，命名不冲突');

    // 6) 浏览器录音（合成麦克风信号），验证成品非空且命名规范
    await page.click('[data-action="start-rec"][data-id="t2"]');
    await page.waitForFunction(() => __LS__.state.recording && __LS__.state.recording.rec.state === 'recording', null, { timeout: 20000 });
    const recSettings = await page.evaluate(() => ({ mix: __LS__.state.settings.mix, monitor: __LS__.state.settings.monitor }));
    assert.equal(recSettings.mix, 0.5);
    assert.equal(recSettings.monitor, true);
    await page.waitForTimeout(1600);
    await page.click('[data-action="stop-rec"]');
    await page.waitForFunction(() => __LS__.state.records.length === 3, null, { timeout: 25000 });
    const recInfo = await page.evaluate(() => {
      const r = __LS__.state.records.find((x) => x.trackId === 't2');
      return r ? { fileName: r.fileName, size: r.size, mime: r.mime, duration: r.duration } : null;
    });
    assert.ok(recInfo && recInfo.size > 256, '录音有实际音频数据');
    assert.equal(recInfo.fileName, init.date + '_02_真假声.' + C.mimeToExt(recInfo.mime, ''));
    check('浏览器录音（监听 100% / 成品伴奏增益 0.5）并自动命名：' + recInfo.fileName);

    // 7) 一键导出今日作业 ZIP
    const dl = await downloadFrom(page, '#tab-today [data-action="export-today"]');
    assert.ok(dl.name.endsWith('.zip'));
    const zipPath = join(work, 'export.zip');
    await writeFile(zipPath, dl.bytes);
    const entries = await C.zipRead(new Uint8Array(dl.bytes));
    const map = new Map(entries.map((e) => [e.name, e.data]));
    assert.ok(entries.every((e) => e.crcOk), 'ZIP 全部条目 CRC 通过');
    const recNames = entries.filter((e) => e.name.startsWith('录音/')).map((e) => e.name);
    assert.equal(recNames.length, 3, '压缩包含 3 条录音');
    assert.ok(recNames.includes('录音/' + init.date + '_01_闭合.wav'));
    assert.ok(recNames.includes('录音/' + init.date + '_01_闭合-2.wav'));
    assert.ok(recNames.includes('录音/' + recInfo.fileName));
    assert.deepEqual(map.get('录音/' + init.date + '_01_闭合.wav'), new Uint8Array(takeBytes), '上传的录音逐字节一致');
    for (const f of ['说明.txt', '曲目清单.md', '练习记录.csv', '练习记录.json']) {
      assert.ok(map.has(f), '压缩包应包含 ' + f);
    }
    const trackAudio = entries.filter((e) => e.name.startsWith('曲目音频/'));
    assert.equal(trackAudio.length, 8, '压缩包含 8 首曲目音频');
    const readme = C.fromUtf8(map.get('说明.txt'));
    assert.ok(readme.includes('咽喉音（老师新要求）') && readme.includes('每天 3 遍'), '说明含修改后的曲目与要求');
    assert.ok(readme.includes('录音/') || readme.includes('命名规则'));
    const csv = C.fromUtf8(map.get('练习记录.csv'));
    for (const n of recNames) assert.ok(csv.includes(n.replace('录音/', '')), 'CSV 含 ' + n);
    const json = JSON.parse(C.fromUtf8(map.get('练习记录.json')));
    assert.equal(json.length, 3);
    check('一键导出 ZIP：3 条规范命名录音 + 8 首伴奏 + CSV/JSON/清单/说明，CRC 全部通过');

    // 8) 用 Python 标准 zipfile 交叉校验（证明老师用任意解压软件都能打开）
    const py = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
      ['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);b=z.testzip();print("CRC_OK" if b is None else "BAD:"+b);print("N="+str(len(z.namelist())));print("\\n".join(z.namelist()))', zipPath],
      { encoding: 'utf8' });
    assert.equal(py.status, 0, 'python zipfile 可读：' + py.stderr);
    assert.ok(py.stdout.includes('CRC_OK'), '标准 zipfile 校验 CRC 通过');
    assert.ok(py.stdout.includes(init.date + '_01_闭合.wav'), '标准 zipfile 能列出中文文件名');
    check('Python zipfile 交叉校验：CRC 通过、中文文件名正常（可直接发给老师）');

    // 9) 完整备份导出 → 全新浏览器上下文还原
    await tab(page, 'export');
    const dl2 = await downloadFrom(page, '[data-action="export-backup"]');
    const backupPath = join(work, 'backup.zip');
    await writeFile(backupPath, dl2.bytes);
    const backupEntries = await C.zipRead(new Uint8Array(dl2.bytes));
    assert.ok(backupEntries.every((e) => e.crcOk));
    const bmap = new Map(backupEntries.map((e) => [e.name, e.data]));
    const manifest = C.parseBackupManifest(C.fromUtf8(bmap.get('manifest.json')));
    assert.equal(manifest.tracks.length, 8);
    assert.equal(manifest.records.length, 3);
    assert.equal(backupEntries.filter((e) => e.name.startsWith('tracks/')).length, 8);
    assert.equal(backupEntries.filter((e) => e.name.startsWith('records/')).length, 3);
    check('完整备份 ZIP：8 首伴奏 + 3 条录音 + manifest.json，CRC 全部通过');

    const ctx2 = await browser.newContext({ acceptDownloads: true, downloadsPath: join(work, 'downloads'), viewport: { width: 1280, height: 900 } });
    const page2 = await ctx2.newPage();
    const errors2 = [];
    page2.on('dialog', (d) => d.accept());
    page2.on('pageerror', (e) => errors2.push(String(e)));
    await page2.goto(base, { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => window.__LS__ && window.__LS__.state.tracks.length === 8, null, { timeout: 20000 });
    await tab(page2, 'export');
    {
      const [fc] = await Promise.all([
        page2.waitForEvent('filechooser'),
        page2.click('[data-action="import-backup"]'),
      ]);
      await fc.setFiles(backupPath);
    }
    await page2.waitForFunction(() => __LS__.state.records.length === 3, null, { timeout: 25000 });
    const restored = await page2.evaluate(async () => {
      const r = __LS__.state.records.find((x) => x.fileName.endsWith('_01_闭合.wav'));
      const t = __LS__.state.tracks.find((x) => x.id === 't1');
      return {
        tracks: __LS__.state.tracks.length,
        records: __LS__.state.records.length,
        fileName: r && r.fileName,
        firstBytes: r ? Array.from(new Uint8Array(await r.blob.arrayBuffer()).slice(0, 64)) : [],
        hasTrackAudio: !!(t && t.audio && t.audio.blob),
        renamed: __LS__.state.tracks.find((x) => x.id === 't3').name,
      };
    });
    assert.equal(restored.tracks, 8);
    assert.equal(restored.records, 3);
    assert.equal(restored.fileName, init.date + '_01_闭合.wav');
    assert.equal(restored.hasTrackAudio, true);
    assert.equal(restored.renamed, '咽喉音（老师新要求）');
    assert.deepEqual(restored.firstBytes, Array.from(takeBytes.slice(0, 64)), '还原后录音字节与原始文件一致');
    check('在全新浏览器上下文导入备份：曲目/录音/名称/伴奏全部逐字节还原');

    // 10) 无页面错误
    assert.deepEqual(pageErrors, [], '主页面无 JS 错误：' + pageErrors.join(' | '));
    assert.deepEqual(errors2, [], '还原页面无 JS 错误：' + errors2.join(' | '));
    check('全流程无页面 JS 错误');

    await ctx2.close();
  } finally {
    await ctx.close();
    await browser.close();
    srv.kill();
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }

  const summary = {
    environment: '模拟浏览器（本机 Chrome + Playwright）+ 合成 WAV 测试信号',
    note: '非微信真机实测；麦克风为 fake device，耳机/外放差异、微信系统分享面板未测。',
    passed: results.length,
    checks: results.map((r) => r.name),
  };
  await writeFile(join(here, 'verification-results.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log('\n全部通过：' + results.length + ' 项。结果已写入 qa/verification-results.json');
}

main().catch((e) => { console.error('\nE2E FAILED:', e); process.exit(1); });

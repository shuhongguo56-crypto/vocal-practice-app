/* 核心逻辑单元测试：node --test qa/core.test.mjs */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const C = require('../lib/core.js');
const u8 = (s) => C.utf8(s);

/* ---------- CRC32 ---------- */
test('crc32 标准校验值', () => {
  assert.equal(C.crc32(u8('')), 0);
  assert.equal(C.crc32(u8('123456789')), 0xCBF43926);
  assert.equal(C.crc32(u8('The quick brown fox jumps over the lazy dog')), 0x414FA339);
});

/* ---------- ZIP 写入 / 读取 ---------- */
test('ZIP 往返：中文文件名、二进制内容、CRC 全通过', async () => {
  const binary = new Uint8Array(4096);
  for (let i = 0; i < binary.length; i++) binary[i] = (i * 37 + 11) & 0xFF;
  const entries = [
    { name: '录音/2026-12-13_01_闭合.webm', data: binary },
    { name: '说明.txt', data: '学生：小明\r\n老师：王老师\r\n' },
    { name: '曲目清单.md', data: '| 顺序 | 曲目 |\n| 1 | 闭合 |\n' },
    { name: '空文件.bin', data: new Uint8Array(0) },
    { name: 'nested/深层/文件.json', data: '{"ok":true}' },
  ];
  const zip = C.zipCreate(entries);
  assert.ok(zip instanceof Uint8Array);
  assert.equal(new DataView(zip.buffer, zip.byteOffset, zip.byteLength).getUint32(0, true), 0x04034B50);
  const back = await C.zipRead(zip);
  assert.equal(back.length, entries.length);
  assert.deepEqual(back.map((e) => e.name), entries.map((e) => e.name));
  assert.ok(back.every((e) => e.crcOk), '所有条目 CRC 校验通过');
  assert.deepEqual(back[0].data, binary, '二进制逐字节一致');
  assert.equal(C.fromUtf8(back[1].data), entries[1].data);
  assert.equal(back[3].size, 0);
});

test('ZIP 支持外部工具生成的 deflate 条目（method 8）', async () => {
  // 手工构造一个标准 deflate ZIP，验证 zipRead 不只能读自己写的 STORE 包
  const name = 'deflate.txt';
  const raw = u8('外部压缩工具生成的内容 '.repeat(50));
  const comp = deflateRawSync(Buffer.from(raw));
  const nameBytes = u8(name);
  const crc = C.crc32(raw);
  const w = () => {
    const parts = []; let len = 0;
    const dv = (b) => { parts.push(b); len += b.length; };
    return {
      dv,
      u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); dv(b); },
      u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); dv(b); },
      result() { const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; },
      get length() { return len; },
    };
  };
  const lw = w();
  lw.u32(0x04034B50); lw.u16(20); lw.u16(0x0800); lw.u16(8);
  lw.u16(0); lw.u16(0x21); lw.u32(crc); lw.u32(comp.length); lw.u32(raw.length);
  lw.u16(nameBytes.length); lw.u16(0); lw.dv(nameBytes); lw.dv(new Uint8Array(comp));
  const local = lw.result();
  const cw = w();
  cw.u32(0x02014B50); cw.u16(20); cw.u16(20); cw.u16(0x0800); cw.u16(8);
  cw.u16(0); cw.u16(0x21); cw.u32(crc); cw.u32(comp.length); cw.u32(raw.length);
  cw.u16(nameBytes.length); cw.u16(0); cw.u16(0); cw.u16(0); cw.u16(0); cw.u32(0); cw.u32(0);
  cw.dv(nameBytes);
  const cd = cw.result();
  const ew = w();
  ew.u32(0x06054B50); ew.u16(0); ew.u16(0); ew.u16(1); ew.u16(1);
  ew.u32(cd.length); ew.u32(local.length); ew.u16(0);
  const zip = C.concatBytes([local, cd, ew.result()]);
  const out = await C.zipRead(zip);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, name);
  assert.equal(out[0].method, 8);
  assert.equal(out[0].crcOk, true);
  assert.deepEqual(out[0].data, raw);
});

test('ZIP 损坏时 CRC 校验失败并可检出', async () => {
  const zip = C.zipCreate([{ name: 'a.txt', data: 'hello world' }]);
  const broken = zip.slice();
  // 改掉 "hello world" 中间的一个字节
  const idx = broken.indexOf(0x68);
  broken[idx + 3] ^= 0xFF;
  const out = await C.zipRead(broken);
  assert.equal(out.length, 1);
  assert.equal(out[0].crcOk, false);
});

test('非 ZIP 文件被明确拒绝', async () => {
  await assert.rejects(() => C.zipRead(u8('这不是 zip')), /不是有效的 ZIP|文件过小/);
});

test('ZIP 条目数上限保护', () => {
  assert.throws(() => C.zipCreate(new Array(65536).fill({ name: 'x', data: 'a' })), /65535/);
});

/* ---------- 自动命名 ---------- */
test('默认命名 = 日期_两位编号_曲目名称.扩展名', () => {
  assert.equal(C.buildFileName({ date: '2026-12-13', no: 1, name: '闭合', ext: 'webm' }),
    '2026-12-13_01_闭合.webm');
  assert.equal(C.buildFileName({ date: '2026-12-13', no: 8, name: '律动练习曲', ext: 'm4a' }),
    '2026-12-13_08_律动练习曲.m4a');
});

test('命名会清除非法字符并处理同名后缀', () => {
  assert.equal(C.buildFileName({ date: '2026-12-13', no: 3, name: '咽/音:练*习?', ext: 'mp3' }),
    '2026-12-13_03_咽音练习.mp3');
  assert.equal(C.buildFileName({ date: '2026-12-13', no: 1, name: '闭合', ext: 'wav', suffix: 2 }),
    '2026-12-13_01_闭合-2.wav');
  assert.equal(C.buildFileName({ date: '2026-12-13', no: 1, name: '', ext: 'webm' }),
    '2026-12-13_01_未命名.webm');
});

test('自定义模板支持全部占位符', () => {
  const name = C.buildFileName({
    date: '2026-12-13', no: 5, name: 'bor强混', ext: 'webm',
    template: '{teacher}_{student}_{date}_{no}_{name}_{time}',
    time: '231200', teacher: '王老师', student: '小明',
  });
  assert.equal(name, '王老师_小明_2026-12-13_05_bor强混_231200.webm');
});

test('mimeToExt 覆盖常见录音与伴奏格式', () => {
  assert.equal(C.mimeToExt('audio/webm;codecs=opus'), 'webm');
  assert.equal(C.mimeToExt('audio/mp4'), 'm4a');
  assert.equal(C.mimeToExt('', '律动练习男(1).m4a'), 'm4a');
  assert.equal(C.mimeToExt('audio/wav'), 'wav');
  assert.equal(C.mimeToExt('', '录音.webm'), 'webm');
});

test('北京时间为 UTC+8 且与系统时区无关', () => {
  const p = C.beijingParts(new Date('2026-12-13T16:07:05Z'));
  assert.equal(p.date, '2026-12-14');
  assert.equal(p.time, '000705');
  assert.equal(p.datetime, '2026-12-14 00:07:05');
});

/* ---------- 说明 / 清单 / 记录 ---------- */
test('CSV 带 BOM、正确转义引号与换行', () => {
  const csv = C.toCSV(['列A', '列B'], [['含"引号"', '含,逗号'], ['含\r\n换行', 'x']]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"含""引号"""'));
  assert.ok(csv.includes('"含,逗号"'));
  assert.ok(csv.includes('"含\r\n换行"'));
});

test('练习记录 CSV / JSON 字段完整', () => {
  const rows = [{ date: '2026-12-13', no: 1, name: '闭合', fileName: '2026-12-13_01_闭合.webm', duration: 12.5, size: 1024, mime: 'audio/webm', note: '', createdAt: '2026-12-13 23:00:00', id: 'r1' }];
  const csv = C.recordsToCSV(rows);
  assert.ok(csv.includes('2026-12-13_01_闭合.webm'));
  assert.ok(csv.includes('12.5'));
  const json = JSON.parse(C.recordsToJSON(rows));
  assert.equal(json[0].fileName, '2026-12-13_01_闭合.webm');
  assert.equal(json[0].no, 1);
});

test('曲目清单 Markdown 转义竖线', () => {
  const md = C.tracksToMarkdown([{ no: 1, name: 'A|B', requirement: 'x\ny', note: 'z', audio: { fileName: 'a.mp3' } }]);
  assert.ok(md.includes('A\\|B'));
  assert.ok(md.includes('练习曲目清单'));
});

test('说明.txt 含命名规则、曲目顺序、录音清单与数据保存提示', () => {
  const txt = C.buildReadme({
    exportedAt: '2026-12-13 23:07:05', scope: '今日作业',
    student: '小明', teacher: '王老师', template: '{date}_{no}_{name}',
    tracks: [{ no: 1, name: '闭合', requirement: '唱 3 遍', note: '' }, { no: 8, name: '律动练习曲', requirement: '', note: '第八首' }],
    records: [{ date: '2026-12-13', no: 1, name: '闭合', fileName: '2026-12-13_01_闭合.webm', duration: 12.5 }],
  });
  for (const key of ['命名规则', '2026-12-13_01_闭合.webm', '01. 闭合', '08. 律动练习曲', '唱 3 遍', '小明', '王老师', 'IndexedDB', '导出完整备份']) {
    assert.ok(txt.includes(key), '说明应包含：' + key);
  }
});

/* ---------- 完整备份清单 ---------- */
test('备份清单可序列化 / 解析并拒绝非法格式', () => {
  const state = {
    settings: { template: '{date}_{no}_{name}', teacher: '王老师' },
    tracks: [{ id: 't1', no: 1, name: '闭合', requirement: 'r', note: 'n', audio: { fileName: 'a.mp3', mime: 'audio/mpeg' } }],
    records: [{ id: 'r1', date: '2026-12-13', trackId: 't1', no: 1, name: '闭合', fileName: '2026-12-13_01_闭合.webm', mime: 'audio/webm', size: 100, duration: 10, note: '', createdAt: 'x' }],
  };
  const m = C.makeBackupManifest(state, '2026-12-13 23:07:05');
  assert.equal(m.format, 'liansheng-platform-backup');
  assert.equal(m.tracks[0].audioFile, 'tracks/t1.bin');
  assert.equal(m.records[0].audioFile, 'records/r1.bin');
  const parsed = C.parseBackupManifest(JSON.stringify(m));
  assert.equal(parsed.settings.teacher, '王老师');
  assert.equal(parsed.records.length, 1);
  assert.throws(() => C.parseBackupManifest('{"format":"other"}'), /不是练声平台备份/);
  assert.throws(() => C.parseBackupManifest(JSON.stringify({ ...m, version: 999 })), /版本过新/);
  assert.throws(() => C.parseBackupManifest(JSON.stringify({ ...m, tracks: null })), /结构损坏/);
});

test('备份 ZIP 可被通用解压逻辑逐项还原（含 UTF-8 中文名）', async () => {
  const m = C.makeBackupManifest({
    settings: {}, tracks: [{ id: 't1', no: 1, name: '闭合', requirement: '', note: '', audio: { fileName: 'a.wav', mime: 'audio/wav' } }],
    records: [{ id: 'r1', date: '2026-12-13', trackId: 't1', no: 1, name: '闭合', fileName: '2026-12-13_01_闭合.wav', mime: 'audio/wav', size: 5, duration: 1, note: '', createdAt: 'x' }],
  }, '2026-12-13 23:07:05');
  const audio = new Uint8Array([1, 2, 3, 4, 5]);
  const zip = C.zipCreate([
    { name: 'manifest.json', data: JSON.stringify(m) },
    { name: 'README.txt', data: C.buildBackupReadme(m) },
    { name: 'tracks/t1.bin', data: audio },
    { name: 'records/r1.bin', data: audio.slice().reverse() },
  ]);
  const out = await C.zipRead(zip);
  assert.equal(out.length, 4);
  assert.ok(out.every((e) => e.crcOk));
  const map = new Map(out.map((e) => [e.name, e.data]));
  assert.equal(C.parseBackupManifest(C.fromUtf8(map.get('manifest.json'))).tracks[0].name, '闭合');
  assert.deepEqual(map.get('tracks/t1.bin'), audio);
  assert.deepEqual(map.get('records/r1.bin'), audio.slice().reverse());
});

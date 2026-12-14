/*
 * LSCore — 练声平台纯逻辑核心
 * 无依赖、无 DOM、无网络。既可作为浏览器普通脚本 (window.LSCore)，
 * 也可在 Node 里 require() 做单元测试。
 *
 * 提供：CRC32、ZIP 写入(STORE) / 读取(STORE + deflate)、文件名规范化、
 *       自动命名、北京时间、CSV / Markdown / 说明文本、完整备份清单。
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LSCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8');
  const utf8 = (s) => encoder.encode(String(s == null ? '' : s));
  const fromUtf8 = (b) => decoder.decode(b);

  /* ---------------- CRC32 ---------------- */
  const CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[n] = c >>> 0;
  }
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function concatBytes(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  class ByteWriter {
    constructor() { this.parts = []; this.length = 0; }
    push(b) { this.parts.push(b); this.length += b.length; }
    u8(v) { this.push(new Uint8Array([v & 0xFF])); }
    u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v & 0xFFFF, true); this.push(b); }
    u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); this.push(b); }
    bytes(b) { this.push(b instanceof Uint8Array ? b : new Uint8Array(b)); }
    result() { return concatBytes(this.parts); }
  }

  function dosDateTime(d) {
    const year = Math.max(1980, d.getFullYear());
    return {
      time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31),
      date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
    };
  }

  /* ---------------- ZIP 写入（STORE，不压缩） ----------------
   * 音频本身已是压缩格式，STORE 可避免引入 JSZip 等外部库，
   * 保证离线 / file:// / 无 CDN 环境都能运行，且 CRC 可逐项校验。
   */
  function zipCreate(entries) {
    if (!Array.isArray(entries)) throw new TypeError('zipCreate 需要条目数组');
    if (entries.length > 0xFFFF) throw new RangeError('ZIP 条目超过 65535 个');
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const entry of entries) {
      const nameBytes = utf8(entry.name);
      const data = typeof entry.data === 'string' ? utf8(entry.data) : new Uint8Array(entry.data);
      if (nameBytes.length > 0xFFFF) throw new RangeError('ZIP 文件名过长');
      if (data.length > 0xFFFFFFFF) throw new RangeError('单个文件超过 4 GB，请分批导出');
      const crc = crc32(data);
      const { time, date } = dosDateTime(entry.date instanceof Date ? entry.date : new Date());
      const flag = 0x0800; // bit 11: 文件名为 UTF-8

      const lw = new ByteWriter();
      lw.u32(0x04034B50); lw.u16(20); lw.u16(flag); lw.u16(0);
      lw.u16(time); lw.u16(date); lw.u32(crc); lw.u32(data.length); lw.u32(data.length);
      lw.u16(nameBytes.length); lw.u16(0);
      lw.bytes(nameBytes); lw.bytes(data);
      const local = lw.result();
      locals.push(local);

      const cw = new ByteWriter();
      cw.u32(0x02014B50); cw.u16(20); cw.u16(20); cw.u16(flag); cw.u16(0);
      cw.u16(time); cw.u16(date); cw.u32(crc); cw.u32(data.length); cw.u32(data.length);
      cw.u16(nameBytes.length); cw.u16(0); cw.u16(0);
      cw.u16(0); cw.u16(0); cw.u32(0); cw.u32(offset);
      cw.bytes(nameBytes);
      centrals.push(cw.result());
      offset += local.length;
    }
    const cd = concatBytes(centrals);
    const end = new ByteWriter();
    end.u32(0x06054B50); end.u16(0); end.u16(0);
    end.u16(entries.length); end.u16(entries.length);
    end.u32(cd.length); end.u32(offset); end.u16(0);
    return concatBytes([...locals, cd, end.result()]);
  }

  /* ---------------- ZIP 读取 ---------------- */
  async function zipRead(input) {
    const b = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (b.length < 22) throw new Error('不是有效的 ZIP 文件（文件过小）');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    const min = Math.max(0, b.length - 65557);
    for (let i = b.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === 0x06054B50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 ZIP 文件（未找到结束记录）');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let i = 0; i < count; i++) {
      if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014B50) throw new Error('ZIP 中央目录损坏');
      const method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true);
      const csize = dv.getUint32(p + 20, true);
      const fnlen = dv.getUint16(p + 28, true);
      const exlen = dv.getUint16(p + 30, true);
      const comlen = dv.getUint16(p + 32, true);
      const loff = dv.getUint32(p + 42, true);
      const name = fromUtf8(b.subarray(p + 46, p + 46 + fnlen));
      const lfn = dv.getUint16(loff + 26, true);
      const lex = dv.getUint16(loff + 28, true);
      const start = loff + 30 + lfn + lex;
      if (start + csize > b.length) throw new Error('ZIP 数据区越界：' + name);
      const raw = b.subarray(start, start + csize);
      let data;
      if (method === 0) {
        data = raw.slice();
      } else if (method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('当前环境不支持解压 deflate 条目');
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([raw]).stream().pipeThrough(ds);
        data = new Uint8Array(await new Response(stream).arrayBuffer());
      } else {
        throw new Error('不支持的 ZIP 压缩方式：' + method);
      }
      out.push({ name, data, crcOk: crc32(data) === crc, size: data.length, method });
      p += 46 + fnlen + exlen + comlen;
    }
    return out;
  }

  /* ---------------- 文件名 / 命名规范 ---------------- */
  function safeName(s, fallback) {
    let v = String(s == null ? '' : s)
      .replace(/[\\/:*?"<>|\x00-\x1F\x7F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .trim();
    if (!v) v = fallback || '未命名';
    return v.slice(0, 80);
  }

  const MIME_EXT = {
    'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav',
    'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/3gpp': '3gp',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  };
  function mimeToExt(mime, fileName) {
    const m = String(mime || '').toLowerCase().split(';')[0].trim();
    if (MIME_EXT[m]) return MIME_EXT[m];
    const hit = String(fileName || '').match(/\.([a-z0-9]{1,5})$/i);
    if (hit) return hit[1].toLowerCase();
    if (m.startsWith('audio/') || m.startsWith('video/')) return 'webm';
    return 'bin';
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function beijingParts(d) {
    const d0 = d instanceof Date ? d : new Date();
    const fmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const parts = {};
    for (const p of fmt.formatToParts(d0)) parts[p.type] = p.value;
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      time: `${parts.hour}${parts.minute}${parts.second}`,
      datetime: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
    };
  }

  function buildFileName(opt) {
    const tpl = String(opt.template || '{date}_{no}_{name}');
    const base = tpl
      .replace(/\{date\}/g, safeName(opt.date, '0000-00-00'))
      .replace(/\{no\}/g, pad2(opt.no))
      .replace(/\{name\}/g, safeName(opt.name, '未命名'))
      .replace(/\{time\}/g, safeName(opt.time, ''))
      .replace(/\{teacher\}/g, safeName(opt.teacher, ''))
      .replace(/\{student\}/g, safeName(opt.student, ''));
    const ext = String(opt.ext || 'webm').replace(/^\./, '');
    return safeName(base, '录音') + (opt.suffix ? '-' + safeName(opt.suffix, '2') : '') + '.' + ext;
  }

  /* ---------------- 说明 / 清单 / 记录 ---------------- */
  function toCSV(headers, rows) {
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    return '\uFEFF' + [headers.map(q).join(','), ...rows.map((r) => r.map(q).join(','))].join('\r\n') + '\r\n';
  }

  const RECORD_HEADERS = ['日期', '曲目编号', '曲目名称', '文件名', '时长(秒)', '大小(字节)', '格式', '备注', '录制时间(北京时间)'];
  function recordsToCSV(records) {
    return toCSV(RECORD_HEADERS, records.map((r) => [
      r.date, r.no, r.name, r.fileName, r.duration == null ? '' : Number(r.duration).toFixed(1),
      r.size, r.mime || '', r.note || '', r.createdAt || '',
    ]));
  }

  function recordsToJSON(records) {
    return JSON.stringify(records.map((r) => ({
      date: r.date, no: r.no, trackId: r.trackId, name: r.name, fileName: r.fileName,
      duration: r.duration, size: r.size, mime: r.mime, note: r.note || '',
      createdAt: r.createdAt || '', id: r.id,
    })), null, 2);
  }

  function tracksToMarkdown(tracks) {
    const lines = [
      '# 练习曲目清单', '',
      '| 顺序 | 曲目名称 | 练习要求 | 说明 | 伴奏文件 |',
      '| --- | --- | --- | --- | --- |',
    ];
    for (const t of tracks) {
      const cell = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      lines.push(`| ${t.no} | ${cell(t.name)} | ${cell(t.requirement)} | ${cell(t.note)} | ${cell(t.audio ? t.audio.fileName : '（未导入）')} |`);
    }
    return lines.join('\r\n') + '\r\n';
  }

  function buildReadme(opt) {
    const tracks = opt.tracks || [];
    const records = opt.records || [];
    const L = [];
    L.push('练声作业说明');
    L.push('========================================');
    L.push('导出时间（北京时间）：' + (opt.exportedAt || ''));
    L.push('导出范围：' + (opt.scope || '全部录音'));
    L.push('学生：' + (opt.student || '（未填写）'));
    L.push('老师：' + (opt.teacher || '（未填写）'));
    L.push('');
    L.push('一、文件命名规则');
    L.push('  模板：' + (opt.template || '{date}_{no}_{name}'));
    L.push('  默认形如 2026-12-13_01_闭合.webm，即「日期_曲目编号_曲目名称.扩展名」。');
    L.push('  可用占位符：{date} 日期、{no} 两位曲目编号、{name} 曲目名称、');
    L.push('              {time} 时分秒、{teacher} 老师、{student} 学生。');
    L.push('  名称中的非法字符（\\ / : * ? " < > |）会自动去除，同名自动加 -2、-3 后缀。');
    L.push('');
    L.push('二、压缩包内容');
    L.push('  录音/            全部录音，按规范命名，可直接逐个播放');
    L.push('  曲目音频/        8 首练习曲伴奏（若在「设置」中勾选包含）');
    L.push('  练习记录.csv     可用 Excel 打开的录音清单（含日期/编号/名称/时长/文件名）');
    L.push('  练习记录.json    同上，机器可读');
    L.push('  曲目清单.md      曲目顺序、练习要求、说明');
    L.push('  说明.txt         本文件');
    L.push('');
    L.push('三、曲目顺序与要求');
    for (const t of tracks) {
      L.push(`  ${pad2(t.no)}. ${t.name}`);
      if (t.requirement) L.push('     练习要求：' + String(t.requirement).replace(/\r?\n/g, ' '));
      if (t.note) L.push('     说明：' + String(t.note).replace(/\r?\n/g, ' '));
    }
    L.push('');
    L.push('四、本次录音清单（共 ' + records.length + ' 条）');
    if (!records.length) L.push('  （无录音）');
    for (const r of records) {
      L.push(`  ${r.date}  ${pad2(r.no)} ${r.name}  ${r.fileName}` +
        (r.duration != null ? `  ${Number(r.duration).toFixed(1)} 秒` : ''));
    }
    L.push('');
    L.push('五、关于数据保存');
    L.push('  本平台没有服务器、没有账号。所有伴奏、录音和练习记录都保存在');
    L.push('  使用者本机浏览器的 IndexedDB 中，不会上传到任何平台。');
    L.push('  清除浏览器数据、更换设备或重装系统会丢失本地数据，请定期使用');
    L.push('  「导出与备份 → 导出完整备份」把 ZIP 存到电脑 / 网盘，可随时「导入备份」还原。');
    L.push('  已导出的 ZIP 是独立文件，不受浏览器数据清理影响，可直接发送给老师。');
    L.push('');
    return L.join('\r\n');
  }

  /* ---------------- 完整备份清单 ---------------- */
  const BACKUP_FORMAT = 'liansheng-platform-backup';
  const BACKUP_VERSION = 1;

  function makeBackupManifest(state, exportedAt) {
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt,
      settings: state.settings || {},
      tracks: (state.tracks || []).map((t) => ({
        id: t.id, no: t.no, name: t.name, requirement: t.requirement || '',
        note: t.note || '', updatedAt: t.updatedAt || '',
        audioFile: t.audio ? `tracks/${t.id}.bin` : null,
        audioFileName: t.audio ? t.audio.fileName : null,
        audioMime: t.audio ? t.audio.mime : null,
      })),
      records: (state.records || []).map((r) => ({
        id: r.id, date: r.date, trackId: r.trackId, no: r.no, name: r.name,
        fileName: r.fileName, mime: r.mime, size: r.size, duration: r.duration,
        note: r.note || '', createdAt: r.createdAt || '',
        audioFile: `records/${r.id}.bin`,
      })),
    };
  }

  function parseBackupManifest(text) {
    const m = JSON.parse(text);
    if (m.format !== BACKUP_FORMAT) throw new Error('不是练声平台备份文件');
    if (m.version > BACKUP_VERSION) throw new Error('备份版本过新，请使用更新的平台版本导入');
    if (!Array.isArray(m.tracks) || !Array.isArray(m.records)) throw new Error('备份清单结构损坏');
    return m;
  }

  function buildBackupReadme(manifest) {
    return [
      '练声平台 · 完整备份',
      '========================================',
      '备份时间（北京时间）：' + manifest.exportedAt,
      '格式版本：' + manifest.version,
      '曲目：' + manifest.tracks.length + ' 首',
      '练习记录：' + manifest.records.length + ' 条',
      '',
      '内容：',
      '  manifest.json   设置、曲目元数据、练习记录元数据',
      '  tracks/*.bin    8 首练习曲伴奏原始字节',
      '  records/*.bin   每条录音的原始字节',
      '',
      '还原方法：打开练声平台 →「导出与备份」→「导入备份」→ 选择本 ZIP。',
      '导入会覆盖当前浏览器中的同名数据，请先确认。',
      '',
      '本备份是普通 ZIP + JSON，可用任意解压软件打开，不依赖本平台。',
    ].join('\r\n');
  }

  return {
    utf8, fromUtf8, concatBytes, crc32, zipCreate, zipRead,
    safeName, mimeToExt, pad2, beijingParts, buildFileName,
    toCSV, recordsToCSV, recordsToJSON, tracksToMarkdown, buildReadme,
    BACKUP_FORMAT, BACKUP_VERSION, makeBackupManifest, parseBackupManifest, buildBackupReadme,
  };
});

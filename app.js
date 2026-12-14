/*
 * 练声平台 · 主程序
 * 纯浏览器、无后端、无框架、无运行时外部依赖。所有数据存于 IndexedDB，可完整导出为 ZIP。
 * 依赖：lib/core.js (window.LSCore)
 */
(function () {
  'use strict';

  const C = window.LSCore;
  const APP_VERSION = '1.0.0';
  const DB_NAME = 'liansheng-platform';
  const DB_VERSION = 1;

  const DEFAULT_SETTINGS = {
    student: '', teacher: '', template: '{date}_{no}_{name}',
    rate: 1, mix: 0.5, monitor: true, includeTrackAudio: true,
    noticeDismissed: false,
  };

  // 初始 8 首曲目沿用原有练习顺序与名称；练习要求/说明为占位，请按老师当前要求修改。
  const DEFAULT_TRACKS = [
    { id: 't1', no: 1, name: '闭合',         requirement: '（待填写老师当前要求：次数、音域、时长等）', note: '', rate: 1 },
    { id: 't2', no: 2, name: '真假声',       requirement: '（待填写老师当前要求）', note: '', rate: 1 },
    { id: 't3', no: 3, name: '咽喉音',       requirement: '（待填写老师当前要求）', note: '', rate: 1 },
    { id: 't4', no: 4, name: '弱混',         requirement: '（待填写老师当前要求）', note: '', rate: 1 },
    { id: 't5', no: 5, name: 'bor强混',      requirement: '（待填写老师当前要求）', note: '', rate: 1 },
    { id: 't6', no: 6, name: '气混声（抒情歌曲）', requirement: '（待填写老师当前要求）', note: '', rate: 1 },
    { id: 't7', no: 7, name: 'R&B歌曲',      requirement: '（待填写老师当前要求）', note: '', rate: 1 },
    { id: 't8', no: 8, name: '律动练习曲',   requirement: '（待填写老师当前要求）', note: '', rate: 1 },
  ];

  const state = {
    tracks: [], records: [], settings: { ...DEFAULT_SETTINGS },
    date: C.beijingParts().date,
    filterDate: '',
    selected: new Set(),
    trackRate: {},
    recording: null,
    playingEl: null,
    memoryOnly: false,
    busy: false,
  };

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const urls = new Set();
  const objUrl = (blob) => { const u = URL.createObjectURL(blob); urls.add(u); return u; };
  const revokeUrls = () => { for (const u of urls) URL.revokeObjectURL(u); urls.clear(); };
  const uid = () => (globalThis.crypto && crypto.randomUUID)
    ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  const fmtDur = (s) => (s == null ? '—' : (Number(s) < 60 ? Number(s).toFixed(1) + ' s' : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0')));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- IndexedDB ---------------- */
  let db = null;
  function openDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in globalThis)) { reject(new Error('此浏览器不支持 IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('records')) d.createObjectStore('records', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => reject(req.error || new Error('无法打开本地数据库'));
      req.onblocked = () => reject(new Error('数据库被其他标签页占用，请关闭其他页面后重试'));
    });
  }
  function idb(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      let result;
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('事务中止'));
    });
  }
  function idbMulti(stores, fn) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      fn(tx);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('事务中止'));
    });
  }
  const dbGetAll = (s) => db ? idb(s, 'readonly', (o) => o.getAll()) : Promise.resolve([]);
  const dbPut = (s, v) => db ? idb(s, 'readwrite', (o) => o.put(v)) : Promise.resolve();
  const dbDelete = (s, k) => db ? idb(s, 'readwrite', (o) => o.delete(k)) : Promise.resolve();
  const dbClear = (s) => db ? idb(s, 'readwrite', (o) => o.clear()) : Promise.resolve();
  const saveSettings = () => dbPut('settings', { key: 'main', value: state.settings });

  async function loadState() {
    const [tracks, records, settingsRows] = await Promise.all([
      dbGetAll('tracks'), dbGetAll('records'), dbGetAll('settings'),
    ]);
    const saved = settingsRows.find((r) => r.key === 'main');
    state.settings = { ...DEFAULT_SETTINGS, ...(saved ? saved.value : {}) };
    state.tracks = tracks.length ? tracks.sort((a, b) => a.no - b.no) : DEFAULT_TRACKS.map((t) => ({ ...t }));
    state.records = records;
    if (!tracks.length && db) {
      await idbMulti(['tracks'], (tx) => { for (const t of state.tracks) tx.objectStore('tracks').put(t); });
    }
    if (!saved && db) await saveSettings();
  }

  /* ---------------- 小工具 ---------------- */
  let toastTimer = null;
  function toast(msg, kind) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'sr'; }, 4200);
  }
  function setProgress(id, text) { const el = $(id); if (el) el.textContent = text || ''; }
  function withBusy(fn) {
    return async function (...args) {
      if (state.busy) { toast('正在处理上一项，请稍候', 'err'); return; }
      state.busy = true;
      try { await fn(...args); }
      catch (e) { console.error(e); toast('操作失败：' + (e && e.message ? e.message : e), 'err'); }
      finally { state.busy = false; }
    };
  }

  async function deliver(blob, filename, wantShare) {
    const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
    if (wantShare !== false && navigator.canShare && navigator.share) {
      try {
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          toast('已打开系统「保存或分享文件」面板', 'ok');
          return 'shared';
        }
      } catch (e) {
        if (e && e.name === 'AbortError') { toast('已取消分享'); return 'cancelled'; }
      }
    }
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
    toast('已开始下载：' + filename, 'ok');
    return 'downloaded';
  }

  function uniquePath(name, used) {
    if (!used.has(name)) { used.add(name); return name; }
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let i = 2;
    while (used.has(base + '-' + i + ext)) i++;
    const n = base + '-' + i + ext;
    used.add(n);
    return n;
  }

  function sortedTracks() { return [...state.tracks].sort((a, b) => a.no - b.no); }
  function sortedRecords(list) {
    return [...list].sort((a, b) => String(a.date).localeCompare(String(b.date))
      || (a.no - b.no) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  function selectedRecords() { return sortedRecords(state.records.filter((r) => state.selected.has(r.id) && r.blob)); }

  /* ---------------- 渲染 ---------------- */
  function renderAll() {
    revokeUrls();
    renderHeader();
    renderToday();
    renderTracksTable();
    renderRecords();
    renderSettings();
    updateStorage();
  }

  function renderHeader() {
    $('#global-date').value = state.date;
    $('#global-student').value = state.settings.student || '';
    $('#global-teacher').value = state.settings.teacher || '';
    $('#today-date-label').textContent = state.date;
    $('#filter-date').value = state.filterDate || '';
    $('#notice').style.display = state.settings.noticeDismissed ? 'none' : 'flex';
    const todays = state.records.filter((r) => r.date === state.date);
    $('#today-count').textContent = todays.length;
    $('#all-count').textContent = state.records.length;
    $('#about-version').textContent = '练声平台 v' + APP_VERSION + ' · 本地优先静态版 · 数据存于本机 IndexedDB'
      + (state.memoryOnly ? '（当前为内存模式：刷新即丢失，请立刻导出备份）' : '');
  }

  const RATE_OPTIONS = [0.25, 0.5, 0.8, 1, 1.25, 1.5];
  function rateSelect(id, value) {
    return '<select class="rate-sel" data-rate-id="' + esc(id) + '" aria-label="伴奏速度">'
      + RATE_OPTIONS.map((r) => '<option value="' + r + '"' + (Number(value || 1) === r ? ' selected' : '') + '>' + r + '×</option>').join('')
      + '</select>';
  }

  function renderToday() {
    const box = $('#track-cards');
    box.innerHTML = sortedTracks().map((t) => {
      const takes = state.records.filter((r) => r.date === state.date && r.trackId === t.id);
      const isRec = state.recording && state.recording.trackId === t.id;
      const audioTag = t.audio && t.audio.blob
        ? '<span class="badge">伴奏：' + esc(t.audio.fileName) + '</span>'
        : '<span class="badge">未导入伴奏（可只录人声）</span>';
      return '<div class="track-card" data-track="' + esc(t.id) + '">'
        + '<div class="track-head"><span class="track-no">' + C.pad2(t.no) + '</span>'
        + '<span class="track-name">' + esc(t.name) + '</span>' + audioTag + '</div>'
        + '<p class="track-meta"><b>练习要求：</b>' + (esc(t.requirement) || '—') + '</p>'
        + (t.note ? '<p class="track-meta"><b>说明：</b>' + esc(t.note) + '</p>' : '')
        + '<div class="track-actions">'
        + '<button class="btn small" data-action="play-backing" data-id="' + esc(t.id) + '"' + (t.audio && t.audio.blob ? '' : ' disabled') + '>▶ 播放伴奏</button>'
        + '<button class="btn small" data-action="stop-backing">■ 停止</button>'
        + '<label class="field">速度 ' + rateSelect(t.id, t.rate || state.settings.rate) + '</label>'
        + '<button class="btn small" data-action="change-track-audio" data-id="' + esc(t.id) + '">' + (t.audio && t.audio.blob ? '更换伴奏' : '导入伴奏') + '</button>'
        + '<span class="spacer"></span>'
        + (isRec
          ? '<button class="btn small rec stop" data-action="stop-rec">⏹ 停止并保存 <span id="rec-timer"></span></button>'
          : '<button class="btn small rec" data-action="start-rec" data-id="' + esc(t.id) + '">● 开始录音</button>')
        + '<button class="btn small" data-action="upload-take" data-id="' + esc(t.id) + '">⬆ 上传音频</button>'
        + '</div>'
        + (takes.length
          ? takes.map((r) => '<div class="take">'
            + '<span class="fname">' + esc(r.fileName) + '</span>'
            + '<span class="badge">' + fmtDur(r.duration) + ' · ' + (r.size / 1024 / 1024).toFixed(2) + ' MB</span>'
            + '<audio controls preload="none" src="' + objUrl(r.blob) + '"></audio>'
            + '<button class="btn small" data-action="download-record" data-rid="' + esc(r.id) + '">⬇ 下载</button>'
            + '<button class="btn small danger" data-action="delete-record" data-rid="' + esc(r.id) + '">删除</button>'
            + '</div>').join('')
          : '<p class="track-meta" style="margin-top:12px">今日暂无录音。</p>')
        + '</div>';
    }).join('');
    if (state.recording) updateRecTimer();
  }

  function renderTracksTable() {
    $('#tracks-tbody').innerHTML = sortedTracks().map((t, i, arr) => {
      const audioCell = t.audio && t.audio.blob
        ? esc(t.audio.fileName) + '<br><button class="btn small" data-action="download-track-audio" data-id="' + esc(t.id) + '">⬇ 下载</button>'
          + ' <button class="btn small danger" data-action="remove-track-audio" data-id="' + esc(t.id) + '">移除</button>'
        : '<button class="btn small" data-action="change-track-audio" data-id="' + esc(t.id) + '">导入音频</button>';
      return '<tr>'
        + '<td class="narrow"><b>' + C.pad2(t.no) + '</b><br>'
        + '<button class="btn small" data-action="move-track" data-id="' + esc(t.id) + '" data-dir="-1" ' + (i === 0 ? 'disabled' : '') + '>↑</button> '
        + '<button class="btn small" data-action="move-track" data-id="' + esc(t.id) + '" data-dir="1" ' + (i === arr.length - 1 ? 'disabled' : '') + '>↓</button></td>'
        + '<td><input type="text" data-field="name" data-id="' + esc(t.id) + '" value="' + esc(t.name) + '"></td>'
        + '<td><textarea data-field="requirement" data-id="' + esc(t.id) + '">' + esc(t.requirement) + '</textarea></td>'
        + '<td><textarea data-field="note" data-id="' + esc(t.id) + '">' + esc(t.note) + '</textarea></td>'
        + '<td>' + audioCell + '</td>'
        + '<td><button class="btn small danger" data-action="delete-track" data-id="' + esc(t.id) + '">删除曲目</button></td>'
        + '</tr>';
    }).join('') || '<tr><td colspan="6">还没有曲目，点「＋ 新增曲目」。</td></tr>';
  }

  function renderRecords() {
    const list = sortedRecords(state.records.filter((r) => !state.filterDate || r.date === state.filterDate));
    $('#records-tbody').innerHTML = list.map((r) => '<tr>'
      + '<td><input type="checkbox" data-sel="' + esc(r.id) + '"' + (state.selected.has(r.id) ? ' checked' : '') + '></td>'
      + '<td>' + esc(r.date) + '</td><td>' + C.pad2(r.no) + '</td><td>' + esc(r.name) + '</td>'
      + '<td><span class="fname">' + esc(r.fileName) + '</span></td>'
      + '<td>' + fmtDur(r.duration) + '</td>'
      + '<td><button class="btn small" data-action="download-record" data-rid="' + esc(r.id) + '">⬇</button> '
      + '<button class="btn small danger" data-action="delete-record" data-rid="' + esc(r.id) + '">删</button></td>'
      + '</tr>').join('') || '<tr><td colspan="7">没有练习记录。先在「今日练习」录一条或上传音频。</td></tr>';
    setProgress('#records-progress', '显示 ' + list.length + ' 条，已选 ' + selectedRecords().length + ' 条');
  }

  function renderSettings() {
    $('#set-template').value = state.settings.template;
    $('#set-rate').value = String(state.settings.rate);
    $('#set-mix').value = String(state.settings.mix);
    $('#set-monitor').checked = !!state.settings.monitor;
    $('#set-include-track-audio').checked = !!state.settings.includeTrackAudio;
    const first = sortedTracks()[0];
    $('#name-preview').textContent = C.buildFileName({
      date: state.date, no: first ? first.no : 1, name: first ? first.name : '闭合',
      ext: 'webm', template: state.settings.template,
      time: C.beijingParts().time, teacher: state.settings.teacher, student: state.settings.student,
    });
  }

  async function updateStorage() {
    if (!navigator.storage || !navigator.storage.estimate) { $('#storage-used').textContent = '不可用'; return; }
    try {
      const e = await navigator.storage.estimate();
      const mb = (n) => (n / 1024 / 1024).toFixed(1) + ' MB';
      $('#storage-used').textContent = mb(e.usage || 0);
      $('#storage-quota').textContent = mb(e.quota || 0);
    } catch (_) { $('#storage-used').textContent = '不可用'; }
  }

  /* ---------------- 录音 ---------------- */
  function pickRecorderMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    const list = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/mpeg'];
    for (const m of list) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (_) { } }
    return '';
  }

  function updateRecTimer() {
    const el = $('#rec-timer');
    if (el && state.recording) el.textContent = Math.floor((Date.now() - state.recording.startedAt) / 1000) + 's';
  }

  async function startRecording(trackId) {
    if (state.recording) { toast('请先停止当前录音', 'err'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('当前环境不支持浏览器录音，请改用「上传音频」导入已录好的文件。', 'err'); return;
    }
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track) return;
    let mic;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      toast('无法访问麦克风：' + (e && e.message ? e.message : e) + '。可改用「上传音频」。', 'err'); return;
    }
    let ctx, audioEl = null, audioUrl = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      const dest = ctx.createMediaStreamDestination();
      ctx.createMediaStreamSource(mic).connect(dest); // 麦克风 → 成品（增益 1.0）

      if (track.audio && track.audio.blob && state.settings.monitor) {
        audioUrl = URL.createObjectURL(track.audio.blob);
        audioEl = new Audio();
        audioEl.src = audioUrl;
        audioEl.preload = 'auto';
        audioEl.playbackRate = Number(track.rate || state.settings.rate || 1);
        audioEl.preservesPitch = true;
        const src = ctx.createMediaElementSource(audioEl);
        const mon = ctx.createGain(); mon.gain.value = 1;   // 监听支路 100%
        src.connect(mon); mon.connect(ctx.destination);
        const mix = Number(state.settings.mix || 0);
        if (mix > 0) { const g = ctx.createGain(); g.gain.value = mix; src.connect(g); g.connect(dest); }
      }
      const mime = pickRecorderMime();
      const rec = new MediaRecorder(dest.stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onerror = (e) => toast('录音出错：' + (e.error ? e.error.message : '未知'), 'err');
      rec.onstop = () => finalizeRecording();
      state.recording = { trackId, startedAt: Date.now(), mic, ctx, audioEl, audioUrl, rec, chunks, timer: null };
      rec.start(250);
      try { await ctx.resume(); if (audioEl) await audioEl.play(); } catch (_) { /* 自动播放被拦截，仍可录人声 */ }
      state.recording.timer = setInterval(updateRecTimer, 500);
      renderToday();
      toast('录音中：伴奏监听 100%，成品伴奏增益 ' + state.settings.mix, 'ok');
    } catch (e) {
      try { mic.getTracks().forEach((t) => t.stop()); } catch (_) { }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      if (ctx) try { ctx.close(); } catch (_) { }
      state.recording = null;
      toast('录音初始化失败：' + (e && e.message ? e.message : e) + '。可改用「上传音频」。', 'err');
    }
  }

  async function finalizeRecording() {
    const r = state.recording;
    state.recording = null;
    if (!r) return;
    if (r.timer) clearInterval(r.timer);
    try { if (r.audioEl) r.audioEl.pause(); } catch (_) { }
    try { r.ctx.close(); } catch (_) { }
    try { r.mic.getTracks().forEach((t) => t.stop()); } catch (_) { }
    if (r.audioUrl) URL.revokeObjectURL(r.audioUrl);
    const blob = new Blob(r.chunks, { type: r.rec.mimeType || 'audio/webm' });
    if (blob.size < 256) { toast('录音过短或为空，未保存', 'err'); renderAll(); return; }
    try {
      await saveRecord({ blob, sourceFileName: '', duration: (Date.now() - r.startedAt) / 1000, trackId: r.trackId });
      toast('已保存并按规范命名', 'ok');
    } catch (e) { toast('保存失败：' + e.message, 'err'); }
    renderAll();
  }

  function stopRecording() {
    if (!state.recording) return;
    try { state.recording.rec.stop(); } catch (_) { finalizeRecording(); }
  }

  /* ---------------- 记录 ---------------- */
  async function saveRecord(opt) {
    const track = state.tracks.find((t) => t.id === opt.trackId);
    if (!track) throw new Error('曲目不存在');
    const now = C.beijingParts();
    const ext = C.mimeToExt(opt.blob.type, opt.sourceFileName);
    const common = {
      date: state.date, no: track.no, name: track.name, ext,
      template: state.settings.template, time: now.time,
      teacher: state.settings.teacher, student: state.settings.student,
    };
    let fileName = C.buildFileName(common);
    if (state.records.some((r) => r.fileName === fileName)) {
      let i = 2;
      while (state.records.some((r) => r.fileName === C.buildFileName({ ...common, suffix: i }))) i++;
      fileName = C.buildFileName({ ...common, suffix: i });
    }
    const rec = {
      id: uid(), date: state.date, trackId: track.id, no: track.no, name: track.name,
      fileName, mime: opt.blob.type || 'application/octet-stream', size: opt.blob.size,
      duration: opt.duration == null ? null : Number(opt.duration),
      note: '', createdAt: now.datetime, blob: opt.blob,
    };
    state.records.push(rec);
    await dbPut('records', rec);
    return rec;
  }

  /* ---------------- 导出 ---------------- */
  async function buildExportZip(records, scopeLabel) {
    const usable = records.filter((r) => r && r.blob);
    const sorted = sortedRecords(usable);
    const entries = [];
    const used = new Set();
    let done = 0;
    for (const r of sorted) {
      entries.push({ name: uniquePath('录音/' + r.fileName, used), data: new Uint8Array(await r.blob.arrayBuffer()) });
      done++;
      if (done % 4 === 0) setProgress('#export-progress', '正在打包录音 ' + done + '/' + sorted.length);
    }
    if (state.settings.includeTrackAudio) {
      for (const t of sortedTracks()) {
        if (!t.audio || !t.audio.blob) continue;
        const nm = '曲目音频/' + C.pad2(t.no) + '_' + C.safeName(t.name) + '.' + C.mimeToExt(t.audio.mime, t.audio.fileName);
        entries.push({ name: uniquePath(nm, used), data: new Uint8Array(await t.audio.blob.arrayBuffer()) });
      }
    }
    const exportedAt = C.beijingParts().datetime;
    entries.push({ name: '练习记录.csv', data: C.recordsToCSV(sorted) });
    entries.push({ name: '练习记录.json', data: C.recordsToJSON(sorted) });
    entries.push({ name: '曲目清单.md', data: C.tracksToMarkdown(sortedTracks()) });
    entries.push({
      name: '说明.txt',
      data: C.buildReadme({
        exportedAt, scope: scopeLabel, template: state.settings.template,
        student: state.settings.student, teacher: state.settings.teacher,
        tracks: sortedTracks(), records: sorted,
      }),
    });
    setProgress('#export-progress', '正在生成 ZIP（' + entries.length + ' 个文件）…');
    return new Blob([C.zipCreate(entries)], { type: 'application/zip' });
  }

  async function exportRecords(records, scopeLabel, tag) {
    if (!records.length) { toast('没有可导出的录音', 'err'); return; }
    const zip = await buildExportZip(records, scopeLabel);
    setProgress('#export-progress', '');
    setProgress('#today-progress', '');
    const t = C.beijingParts().time;
    await deliver(zip, '练声作业_' + tag + '_' + t + '.zip');
    toast('作业包已生成：' + records.length + ' 条录音，' + (zip.size / 1024 / 1024).toFixed(2) + ' MB', 'ok');
  }

  /* ---------------- 备份 / 还原 ---------------- */
  async function exportBackup() {
    const exportedAt = C.beijingParts().datetime;
    const tracks = state.tracks.filter((t) => !t.audio || t.audio.blob);
    const records = state.records.filter((r) => r.blob);
    const manifest = C.makeBackupManifest({ settings: state.settings, tracks, records }, exportedAt);
    const entries = [
      { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
      { name: 'README.txt', data: C.buildBackupReadme(manifest) },
    ];
    let n = 0;
    for (const t of tracks) {
      if (!t.audio || !t.audio.blob) continue;
      entries.push({ name: 'tracks/' + t.id + '.bin', data: new Uint8Array(await t.audio.blob.arrayBuffer()) });
      n++;
      if (n % 3 === 0) setProgress('#backup-progress', '正在备份伴奏 ' + n + '/' + tracks.filter((x) => x.audio && x.audio.blob).length);
    }
    n = 0;
    for (const r of records) {
      entries.push({ name: 'records/' + r.id + '.bin', data: new Uint8Array(await r.blob.arrayBuffer()) });
      n++;
      if (n % 5 === 0) setProgress('#backup-progress', '正在备份录音 ' + n + '/' + records.length);
    }
    setProgress('#backup-progress', '正在生成备份 ZIP…');
    const zip = new Blob([C.zipCreate(entries)], { type: 'application/zip' });
    setProgress('#backup-progress', '');
    await deliver(zip, '练声平台备份_' + state.date + '_' + C.beijingParts().time + '.zip');
    toast('完整备份已导出：' + tracks.length + ' 首曲目、' + records.length + ' 条录音', 'ok');
  }

  async function importBackup(file) {
    setProgress('#backup-progress', '正在读取备份…');
    const entries = await C.zipRead(new Uint8Array(await file.arrayBuffer()));
    const map = new Map(entries.map((e) => [e.name, e]));
    const bad = entries.filter((e) => !e.crcOk);
    if (bad.length) throw new Error('备份中有 ' + bad.length + ' 个文件 CRC 校验失败，可能已损坏');
    const mj = map.get('manifest.json');
    if (!mj) throw new Error('备份缺少 manifest.json');
    const manifest = C.parseBackupManifest(C.fromUtf8(mj.data));

    const tracks = manifest.tracks.map((m) => {
      const f = m.audioFile ? map.get(m.audioFile) : null;
      return {
        id: m.id, no: m.no, name: m.name, requirement: m.requirement || '',
        note: m.note || '', rate: 1, updatedAt: m.updatedAt || '',
        audio: f ? {
          blob: new Blob([f.data], { type: m.audioMime || 'application/octet-stream' }),
          fileName: m.audioFileName || '伴奏', mime: m.audioMime || 'application/octet-stream', size: f.data.length,
        } : null,
      };
    });
    const records = [];
    for (const m of manifest.records) {
      const f = map.get(m.audioFile);
      if (!f) continue;
      records.push({
        id: m.id, date: m.date, trackId: m.trackId, no: m.no, name: m.name,
        fileName: m.fileName, mime: m.mime || 'application/octet-stream', size: m.size,
        duration: m.duration, note: m.note || '', createdAt: m.createdAt || '',
        blob: new Blob([f.data], { type: m.mime || 'application/octet-stream' }),
      });
    }
    const settings = { ...DEFAULT_SETTINGS, ...(manifest.settings || {}) };
    if (db) {
      await idbMulti(['tracks', 'records', 'settings'], (tx) => {
        tx.objectStore('tracks').clear(); tx.objectStore('records').clear(); tx.objectStore('settings').clear();
        for (const t of tracks) tx.objectStore('tracks').put(t);
        for (const r of records) tx.objectStore('records').put(r);
        tx.objectStore('settings').put({ key: 'main', value: settings });
      });
    }
    state.tracks = tracks; state.records = records; state.settings = settings;
    state.selected.clear();
    setProgress('#backup-progress', '');
    renderAll();
    toast('备份已还原：' + tracks.length + ' 首曲目、' + records.length + ' 条录音', 'ok');
  }

  /* ---------------- 动作 ---------------- */
  let pendingTrackAudioId = null;
  let pendingUploadTrackId = null;

  const actions = {
    'dismiss-notice': async () => { state.settings.noticeDismissed = true; await saveSettings(); renderHeader(); },
    'export-today': withBusy(async () => {
      const list = state.records.filter((r) => r.date === state.date && r.blob);
      await exportRecords(list, '今日作业（' + state.date + '）', state.date);
    }),
    'export-all': withBusy(async () => {
      await exportRecords(state.records.filter((r) => r.blob), '全部日期录音', '全部日期');
    }),
    'export-selected': withBusy(async () => {
      await exportRecords(selectedRecords(), '选中的录音', '选中');
    }),
    'bulk-audio': () => { $('#file-bulk-audio').click(); },
    'add-track': withBusy(async () => {
      const no = state.tracks.length ? Math.max(...state.tracks.map((t) => t.no)) + 1 : 1;
      const t = { id: uid(), no, name: '新曲目 ' + no, requirement: '', note: '', rate: 1 };
      state.tracks.push(t); await dbPut('tracks', t); renderAll();
      toast('已新增曲目，请在表格里修改名称与要求', 'ok');
    }),
    'move-track': withBusy(async (el) => {
      const id = el.dataset.id, dir = Number(el.dataset.dir);
      const arr = sortedTracks();
      const i = arr.findIndex((t) => t.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return;
      const a = arr[i], b = arr[j];
      const tmp = a.no; a.no = b.no; b.no = tmp;
      await idbMulti(['tracks'], (tx) => { tx.objectStore('tracks').put(a); tx.objectStore('tracks').put(b); });
      renderAll();
    }),
    'delete-track': withBusy(async (el) => {
      const t = state.tracks.find((x) => x.id === el.dataset.id);
      if (!t) return;
      const linked = state.records.filter((r) => r.trackId === t.id).length;
      if (!confirm('删除曲目「' + t.name + '」？' + (linked ? '其下 ' + linked + ' 条练习记录会保留，但不再关联曲目。' : ''))) return;
      state.tracks = state.tracks.filter((x) => x.id !== t.id);
      await dbDelete('tracks', t.id); renderAll();
    }),
    'change-track-audio': (el) => { pendingTrackAudioId = el.dataset.id; $('#file-track-audio').click(); },
    'remove-track-audio': withBusy(async (el) => {
      const t = state.tracks.find((x) => x.id === el.dataset.id); if (!t) return;
      t.audio = null; await dbPut('tracks', t); renderAll();
    }),
    'download-track-audio': (el) => {
      const t = state.tracks.find((x) => x.id === el.dataset.id);
      if (t && t.audio && t.audio.blob) deliver(t.audio.blob, t.audio.fileName);
    },
    'play-backing': (el) => {
      const t = state.tracks.find((x) => x.id === el.dataset.id);
      if (!t || !t.audio || !t.audio.blob) { toast('这首还没有伴奏，请先导入', 'err'); return; }
      if (state.playingEl) { try { state.playingEl.pause(); } catch (_) { } }
      const a = new Audio(objUrl(t.audio.blob));
      a.playbackRate = Number(t.rate || state.settings.rate || 1);
      a.preservesPitch = true;
      a.play().catch((e) => toast('播放失败：' + e.message, 'err'));
      state.playingEl = a;
    },
    'stop-backing': () => { if (state.playingEl) { try { state.playingEl.pause(); } catch (_) { } state.playingEl = null; } },
    'start-rec': (el) => startRecording(el.dataset.id),
    'stop-rec': () => stopRecording(),
    'upload-take': (el) => { pendingUploadTrackId = el.dataset.id; $('#file-upload-take').click(); },
    'download-record': (el) => {
      const r = state.records.find((x) => x.id === el.dataset.rid);
      if (r && r.blob) deliver(r.blob, r.fileName);
    },
    'delete-record': withBusy(async (el) => {
      const r = state.records.find((x) => x.id === el.dataset.rid); if (!r) return;
      if (!confirm('删除录音「' + r.fileName + '」？此操作不可撤销（建议先导出备份）。')) return;
      state.records = state.records.filter((x) => x.id !== r.id);
      state.selected.delete(r.id);
      await dbDelete('records', r.id); renderAll();
    }),
    'filter-clear': () => { state.filterDate = ''; renderHeader(); renderRecords(); },
    'select-all': () => {
      state.records.filter((r) => !state.filterDate || r.date === state.filterDate).forEach((r) => state.selected.add(r.id));
      renderRecords();
    },
    'select-none': () => { state.selected.clear(); renderRecords(); },
    'export-records-csv': withBusy(async () => {
      const list = sortedRecords(state.records.filter((r) => !state.filterDate || r.date === state.filterDate));
      await deliver(new Blob([C.recordsToCSV(list)], { type: 'text/csv;charset=utf-8' }), '练习记录_' + state.date + '.csv', false);
    }),
    'export-tracks-md': withBusy(async () => {
      await deliver(new Blob([C.tracksToMarkdown(sortedTracks())], { type: 'text/markdown;charset=utf-8' }), '曲目清单_' + state.date + '.md', false);
    }),
    'export-tracks-zip': withBusy(async () => {
      const entries = [], used = new Set();
      for (const t of sortedTracks()) {
        if (!t.audio || !t.audio.blob) continue;
        entries.push({
          name: uniquePath(C.pad2(t.no) + '_' + C.safeName(t.name) + '.' + C.mimeToExt(t.audio.mime, t.audio.fileName), used),
          data: new Uint8Array(await t.audio.blob.arrayBuffer()),
        });
      }
      if (!entries.length) { toast('还没有导入任何伴奏音频', 'err'); return; }
      entries.push({ name: '曲目清单.md', data: C.tracksToMarkdown(sortedTracks()) });
      await deliver(new Blob([C.zipCreate(entries)], { type: 'application/zip' }), '曲目音频_' + state.date + '.zip');
    }),
    'export-backup': withBusy(exportBackup),
    'import-backup': () => { $('#file-backup').click(); },
    'request-persist': async () => {
      if (!navigator.storage || !navigator.storage.persist) { toast('此浏览器不支持持久化存储申请', 'err'); return; }
      const ok = await navigator.storage.persist();
      toast(ok ? '已获得持久化存储许可' : '浏览器未授予持久化许可，请更频繁地导出备份', ok ? 'ok' : 'err');
    },
    'clear-all': withBusy(async () => {
      if (!confirm('⚠️ 将清空本机全部曲目、伴奏、录音和设置，且不可撤销。\n\n强烈建议先点「导出完整备份 ZIP」。确定继续？')) return;
      if (!confirm('请再次确认：真的要清空全部本地数据吗？')) return;
      if (db) await idbMulti(['tracks', 'records', 'settings'], (tx) => {
        tx.objectStore('tracks').clear(); tx.objectStore('records').clear(); tx.objectStore('settings').clear();
      });
      state.tracks = DEFAULT_TRACKS.map((t) => ({ ...t }));
      state.records = []; state.settings = { ...DEFAULT_SETTINGS }; state.selected.clear();
      await saveSettings();
      renderAll(); toast('已清空并恢复为 8 首默认曲目', 'ok');
    }),
  };

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]'); if (!b) return;
      $$('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
      $$('section.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + b.dataset.tab));
    });

    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]'); if (!el) return;
      const fn = actions[el.dataset.action];
      if (fn) { e.preventDefault(); Promise.resolve(fn(el)).catch((err) => { console.error(err); toast('操作失败：' + err.message, 'err'); }); }
    });

    $('#global-date').addEventListener('change', (e) => { state.date = e.target.value || C.beijingParts().date; renderAll(); });
    $('#global-student').addEventListener('change', async (e) => { state.settings.student = e.target.value; await saveSettings(); renderSettings(); });
    $('#global-teacher').addEventListener('change', async (e) => { state.settings.teacher = e.target.value; await saveSettings(); renderSettings(); });
    $('#filter-date').addEventListener('change', (e) => { state.filterDate = e.target.value; renderRecords(); });

    $('#tracks-tbody').addEventListener('change', async (e) => {
      const el = e.target.closest('[data-field]'); if (!el) return;
      const t = state.tracks.find((x) => x.id === el.dataset.id); if (!t) return;
      t[el.dataset.field] = el.value;
      await dbPut('tracks', t);
      renderHeader(); renderToday();
    });

    document.addEventListener('change', async (e) => {
      const sel = e.target.closest('.rate-sel');
      if (sel) {
        const t = state.tracks.find((x) => x.id === sel.dataset.rateId);
        if (t) { t.rate = Number(sel.value); await dbPut('tracks', t); if (state.playingEl) state.playingEl.playbackRate = t.rate; }
        return;
      }
      const cb = e.target.closest('[data-sel]');
      if (cb) { cb.checked ? state.selected.add(cb.dataset.sel) : state.selected.delete(cb.dataset.sel); renderRecords(); }
    });

    $('#set-template').addEventListener('input', async (e) => { state.settings.template = e.target.value || '{date}_{no}_{name}'; await saveSettings(); renderSettings(); });
    $('#set-rate').addEventListener('change', async (e) => { state.settings.rate = Number(e.target.value); await saveSettings(); });
    $('#set-mix').addEventListener('change', async (e) => { state.settings.mix = Number(e.target.value); await saveSettings(); });
    $('#set-monitor').addEventListener('change', async (e) => { state.settings.monitor = e.target.checked; await saveSettings(); });
    $('#set-include-track-audio').addEventListener('change', async (e) => { state.settings.includeTrackAudio = e.target.checked; await saveSettings(); });

    $('#file-track-audio').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0]; e.target.value = '';
      if (!file || !pendingTrackAudioId) return;
      const t = state.tracks.find((x) => x.id === pendingTrackAudioId); pendingTrackAudioId = null;
      if (!t) return;
      t.audio = { blob: file, fileName: file.name, mime: file.type || 'application/octet-stream', size: file.size };
      await dbPut('tracks', t); renderAll();
      toast('已为「' + t.name + '」导入伴奏：' + file.name, 'ok');
    });

    $('#file-bulk-audio').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []); e.target.value = '';
      if (!files.length) return;
      const arr = sortedTracks();
      const n = Math.min(files.length, arr.length);
      for (let i = 0; i < n; i++) {
        const f = files[i];
        arr[i].audio = { blob: f, fileName: f.name, mime: f.type || 'application/octet-stream', size: f.size };
        await dbPut('tracks', arr[i]);
      }
      renderAll();
      toast('已按顺序为前 ' + n + ' 首曲目导入伴奏' + (files.length > arr.length ? '（多余 ' + (files.length - arr.length) + ' 个文件未使用）' : ''), 'ok');
    });

    $('#file-upload-take').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0]; e.target.value = '';
      if (!file || !pendingUploadTrackId) return;
      const trackId = pendingUploadTrackId; pendingUploadTrackId = null;
      let duration = null;
      try {
        const buf = await file.arrayBuffer();
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) { const ctx = new AC(); const audio = await ctx.decodeAudioData(buf.slice(0)); duration = audio.duration; await ctx.close(); }
      } catch (_) { /* 浏览器无法解码时留空，不影响保存 */ }
      await saveRecord({ blob: file, sourceFileName: file.name, duration, trackId });
      renderAll(); toast('已上传并按规范命名保存：' + file.name, 'ok');
    });

    $('#file-backup').addEventListener('change', withBusy(async (e) => {
      const file = e.target.files && e.target.files[0]; e.target.value = '';
      if (!file) return;
      if (!confirm('导入备份会覆盖当前浏览器中的全部曲目、录音与设置。\n\n建议先「导出完整备份」。确定继续？')) return;
      await importBackup(file);
    }));

    window.addEventListener('beforeunload', () => { revokeUrls(); if (state.recording) stopRecording(); });

    // Service Worker 只在 http(s) 下注册；file:// 直接双击也能用。
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* 离线缓存不可用不影响主功能 */ });
    }
  }

  /* ---------------- 启动 ---------------- */
  (async function init() {
    try { await openDB(); }
    catch (e) {
      state.memoryOnly = true;
      console.warn('IndexedDB 不可用，进入内存模式：', e);
    }
    await loadState();
    bind();
    renderAll();
    if (state.memoryOnly) toast('本地数据库不可用（当前为内存模式，刷新会丢失）。请用本地服务器或 HTTPS 打开，并及时导出备份。', 'err');
  })();

  // 暴露给自动化验证使用（只读状态 + 少量动作）
  window.__LS__ = { state, actions, renderAll, exportRecords, buildExportZip, importBackup, saveRecord, C };
})();

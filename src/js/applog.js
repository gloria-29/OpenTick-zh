/* OpenTick diagnostic log (0.10.1).

   An optional log for finding out what went wrong, written to a plain .log file in the app's data folder (desktop and Android: <app data>/logs/opentick.log, with the
   previous part in opentick.1.log). A browser has no folder to write to, so there the same lines are kept inside the browser (capped the same way) and "Export log"
   saves them as a .log file.

   What is promised (and tested):
   • Device-local. Nothing is synced, backed up, exported with the data or uploaded; the setting itself lives in localStorage ("opentick.log.v1"), so it works before any data is loaded.
   • Levels: Off, Errors, Warnings, Information, Debug, Trace. The default is Errors: a line is written only when something went wrong, so a normal session writes nothing at all.
     Below the chosen level a call costs one comparison.
   • No content, no secrets. A log line carries the area, a message written by the program, and numbers, ids and error names. Anything under a key that can hold a person's
     text (title, body, notes, name, …) is replaced by its length; anything that looks like a secret (passphrase, token, key, code, authorization, a long opaque string, a JWT,
     the query part of a URL, an e-mail address, a home folder) is replaced by [redacted]; error messages lose their quoted text. This holds at EVERY level, Trace included.
   • Cheap: lines are queued and written together (errors within half a second, the rest every few seconds, at once when the queue is long or the window is hidden);
     repeated lines are folded into one; a flood is capped; the file is bounded (the chosen size, 1–10 MB, split over the current and the previous part).

   Contract every other file may rely on (all of these are safe to call at any time and never throw):
     otLog(level, area, message, ctx)    level: 'error' | 'warn' | 'info' | 'debug' | 'trace';  ctx: an object, or a function returning one (only called when the line will be written)
     logE / logW / logI / logD / logT (area, message, ctx)    shorthands.   ctx.err may be an Error: its name, message (redacted) and stack (paths removed) are written.
   Areas used: app, storage, sync, crypto, backup, cloud, packs, import, render, files, bridge, bg. */
const LG_KEY = 'opentick.log.v1', LG_LV = ['off', 'error', 'warn', 'info', 'debug', 'trace'], LG_MB = [1, 2, 5, 10];
const LG_NAME = { off: '关闭', error: '错误', warn: '警告', info: '信息', debug: '调试', trace: '跟踪' };
const LG_DESC = { off: '不写入任何内容。', error: '仅在出现问题时写入（默认：正常会话不写入任何内容）。', warn: '问题，以及被跳过或重试的事项。', info: '还包括应用的活动：启动、同步、备份、打包和导入结果。', debug: '还包括上述活动内部的步骤，用于追踪问题。', trace: '应用能记录的全部内容。体积大且较慢：仅用于短时间测试。' };
const LG = { c: null, q: [], t: 0, busy: false, sink: null, session: false, rep: null, win: { at: 0, n: 0, drop: 0 }, err: '' };
const LG_FLOOD = 300; // lines per minute, then they are counted instead of written

function lgCfg() {
  if (LG.c) return LG.c;
  let o = null; try { o = JSON.parse(localStorage.getItem(LG_KEY) || 'null'); } catch (e) { o = null; }
  return (LG.c = { level: o && LG_LV.includes(o.level) ? o.level : 'error', mb: o && LG_MB.includes(o.mb) ? o.mb : 2, logcat: !!(o && o.logcat) });
}
function lgSetCfg(patch) {
  const c = { ...lgCfg(), ...patch }; if (!LG_LV.includes(c.level)) c.level = 'error'; if (!LG_MB.includes(c.mb)) c.mb = 2; c.logcat = !!c.logcat;
  LG.c = c; try { localStorage.setItem(LG_KEY, JSON.stringify(c)); } catch (e) { /* storage off: it lasts until the app is closed */ }
  return c;
}
const lgOn = lv => { const i = LG_LV.indexOf(lv); return i > 0 && i <= LG_LV.indexOf(lgCfg().level); };

/* ---------- keeping secrets and content out ---------- */
const LG_SECRET = /pass(word|phrase)?|secret|token|auth|cred|cookie|bearer|api.?key|private|verifier|challenge|client.?id|recovery|(^|[^a-z])(key|code|pin|pw|salt|iv|nonce|sig|jwt)([^a-z]|$)/i;
const LG_CONTENT = /^(title|name|body|text|notes?|desc(ription)?|content|value|vals?|label|subject|teacher|room|loc(ation)?|email|phone|address|tags?|q|query|search|url|href|path|dir|folder|file(name)?|user(name)?|host|html|md|markdown|comment|message|msg|summary|answer|prompt)$/i;
function lgText(v, max = 300) {
  let s = String(v == null ? '' : v).slice(0, Math.max(max * 3, 600)); // (cut first: the patterns below must never run over a megabyte)
  s = s.replace(/(\w+:\/\/)[^\s/@]*:[^\s/@]*@/g, '$1[redacted]@')                                                 // user:password@ in a URL
    .replace(/(\w[\w+.-]*:\/\/[^\s/?#"'<>]+)(?:\/[^\s?#"'<>]*)?(?:[?#][^\s"'<>]*)?/g, (m, o) => o + (m.length > o.length ? '/…' : '')) // a URL keeps its scheme and host only
    .replace(/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+\/=-]{6,}/gi, '$1 [redacted]')
    .replace(/\b(access_token|refresh_token|id_token|token|client_secret|code_verifier|code|password|passphrase|pass|secret|api[_-]?key|authorization|key)(["']?\s*[:=]\s*["']?)[^\s"'&,;})]+/gi, '$1$2[redacted]')
    .replace(/\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*/g, '[jwt]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b[A-Za-z0-9+\/_-]{32,}={0,2}/g, '[opaque]')                                                           // keys, hashes, envelopes, tokens
    .replace(/(\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[^\/\\\s]+/g, '$1~');                                           // the person's folder name
  return s.length > max ? s.slice(0, max) + '…' : s;
}
// an error message without the text it quotes (a parse error can quote the start of a note), keeping short identifiers such as 'title'
const lgErrMsg = m => lgText(String(m == null ? '' : m).replace(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g, q => /^["'`][A-Za-z_$][\w$.]{1,23}["'`]$/.test(q) ? q : '"…"'), 240);
// A stack is only its frames. Chrome and Node start it with "Name: message" (the message may run over several lines and hold the person's words), so that header is cut off by
// what it is, and what is left must still look like a frame: V8 "at … (place:line:col)" or Firefox/Safari "name@place:line:col" (no spaces before the @), never a line of prose.
function lgStack(st, err) {
  let s = String(st || ''); if (err && typeof err === 'object') { const n = String(err.name || 'Error'), m = String(err.message || ''); for (const h of [m ? n + ': ' + m : n, m, n]) if (h && s.startsWith(h)) { s = s.slice(h.length); break; } }
  return s.split('\n').slice(0, 9).map(l => l.trim()).filter(l => (/^at\s/.test(l) && /:\d+|<anonymous>|native/.test(l)) || /^[^\s"'`]*@/.test(l))
    .map(l => lgText(l.replace(/\(?(?:file|https?|tauri|asset|blob|app):\/\/[^\s)]*?([^\/\s):]+)(:\d+:\d+)\)?/g, '($1$2)').replace(/(\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[^\/\\\s]+/g, '$1~'), 140)).slice(0, 8);
}
function lgErr(e) {
  if (e && typeof e === 'object') return { name: lgText(e.name || 'Error', 40), message: lgErrMsg(e.message), ...(e.stack ? { stack: lgStack(e.stack, e) } : {}) };
  return { name: typeof e, message: lgErrMsg(e) };
}
function lgVal(k, v, depth) {
  if (v == null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return isFinite(v) ? v : String(v);
  if (typeof v === 'function' || typeof v === 'symbol') return '[' + typeof v + ']';
  if (typeof v === 'string') { if (LG_SECRET.test(k)) return '[redacted]'; if (LG_CONTENT.test(k)) return `[omitted:${v.length}]`; return lgText(v, 120); }
  if (v instanceof Error) return lgErr(v);
  if (Array.isArray(v)) return v.length <= 12 && v.every(x => typeof x === 'number') ? v : `[${v.length} items]`;
  if (typeof v === 'object') {
    if (depth >= 2) return '[object]'; if (LG_SECRET.test(k)) return '[redacted]';
    const o = {}; let n = 0; for (const kk of Object.keys(v)) { if (++n > 20) { o['…'] = Object.keys(v).length - 20; break; } o[kk.slice(0, 40)] = lgVal(kk, v[kk], depth + 1); } return o;
  }
  return String(v).slice(0, 40);
}
function lgCtx(ctx) {
  if (typeof ctx === 'function') { try { ctx = ctx(); } catch (e) { return { ctxError: lgErr(e).name }; } }
  if (ctx == null) return null;
  if (ctx instanceof Error) return { err: lgErr(ctx) };
  if (typeof ctx !== 'object') return { v: lgVal('v', ctx, 0) };
  const o = {}; for (const k of Object.keys(ctx).slice(0, 24)) { if (k === 'err' && ctx[k] == null) continue; o[k.slice(0, 40)] = k === 'err' ? lgErr(ctx[k]) : lgVal(k, ctx[k], 0); } // (err: null means "no error object": nothing to write)
  return o;
}

/* ---------- writing ---------- */
function otLog(level, area, message, ctx) {
  try {
    if (!lgOn(level)) return;
    const now = Date.now(), w = LG.win;
    if (now - w.at > 60000) { if (w.drop) LG.q.push(lgLine(now, 'warn', 'app', `${w.drop} 行日志已被丢弃（一分钟内过多）`, null)); w.at = now; w.n = 0; w.drop = 0; }
    const c = lgCtx(ctx), key = level + '|' + area + '|' + message + '|' + JSON.stringify(c || null); // folded only when the whole line would be the same, so two events that differ in what they say are both kept
    if (LG.rep && LG.rep.key === key && now - LG.rep.at < 2000) { LG.rep.n++; LG.rep.at = now; return lgPlan(false); } // the same line again: counted, written once
    lgFoldRepeat();
    if (++w.n > LG_FLOOD) { w.drop++; return; }
    let stack = '';
    if (c && c.err && c.err.stack) { stack = '\n' + c.err.stack.map(l => '    ' + l).join('\n'); c.err = { name: c.err.name, message: c.err.message }; }
    LG.q.push(lgLine(now, level, area, message, c) + stack); LG.rep = { key, n: 0, at: now, line: null };
    lgPlan(level === 'error');
  } catch (e) { /* logging must never be the thing that fails */ }
}
const lgPad = l => (l.toUpperCase() + '    ').slice(0, 5);
function lgLine(t, level, area, message, c) {
  let ctxs = ''; if (c && Object.keys(c).length) { try { ctxs = ' ' + JSON.stringify(c); } catch (e) { ctxs = ''; } if (ctxs.length > 900) ctxs = ctxs.slice(0, 900) + '…}'; }
  return `${new Date(t).toISOString()} ${lgPad(level)} [${String(area).replace(/[^\w.-]/g, '').slice(0, 16) || 'app'}] ${lgText(message, 300).replace(/\s*\n\s*/g, ' ')}${ctxs}`;
}
function lgFoldRepeat() { if (LG.rep && LG.rep.n > 0) LG.q.push(`${new Date(LG.rep.at).toISOString()} ${lgPad('info')} [log] （上一行又重复了 ${LG.rep.n} 次)`); LG.rep = null; }
function lgPlan(urgent) {
  if (LG.q.length >= 200) return lgFlush();
  const ms = urgent ? 400 : 3000;
  if (LG.t && !urgent) return; clearTimeout(LG.t); LG.t = setTimeout(() => { LG.t = 0; lgFlush(); }, ms);
}
/* Android's system log (logcat). With the setting on, every line that is written to the log file is also handed to the app shell, which prints it with the tag the Rust side
   uses (so `adb logcat -s RustStdoutStderr:V` shows it, one line each, "OpenTick LEVEL [area] message"). The lines are the already-redacted ones: nothing more is revealed than the log file holds.
   Off by default (a line in logcat can be read by anyone holding the phone with USB debugging on). An older shell without the command gets the browser console instead (what `adb logcat -s chromium:V` shows). */
function lgMirror(text) {
  try {
    if (!lgCfg().logcat || typeof isAndroidApp !== 'function' || !isAndroidApp()) return;
    const lines = text.split('\n').filter(l => /^\d{4}-\d\d-\d\dT/.test(l)).map(l => l.slice(25)); if (!lines.length) return;
    const T = typeof TAURI === 'function' ? TAURI() : null;
    const viaConsole = () => { for (const l of lines) { const lv = l.slice(0, 5).trim(); (lv === 'ERROR' ? console.error : lv === 'WARN' ? console.warn : console.log)('OpenTick ' + l); } };
    if (T && T.core && T.core.invoke) T.core.invoke('diag_log', { lines }).catch(viaConsole); else viaConsole();
  } catch (e) { /* mirroring is a courtesy, never a failure */ }
}
async function lgFlush() {
  clearTimeout(LG.t); LG.t = 0; lgFoldRepeat();
  if (LG.busy) { LG.t = setTimeout(() => { LG.t = 0; lgFlush(); }, 500); return; }
  if (!LG.q.length) return;
  let text = LG.q.join('\n') + '\n'; LG.q = []; lgMirror(text);
  if (!LG.session) { LG.session = true; text = lgHeader() + '\n' + text; }
  LG.busy = true;
  try { const s = await lgOpen(); await s.write(text, lgCfg().mb * 1048576); LG.err = ''; }
  catch (e) { LG.err = lgErrMsg(e && e.message || e); LG.q.unshift(...text.split('\n').filter(Boolean).slice(-100)); LG.q.length > 400 && (LG.q.length = 400); }
  finally { LG.busy = false; }
}
const lgHeader = () => `--- OpenTick ${typeof APP_VERSION === 'string' ? 'v' + APP_VERSION : ''} · ${lgPlatform()} · 日志级别 ${lgCfg().level} · ${new Date().toISOString()} ---`;
function lgPlatform() { const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '', T = typeof TAURI === 'function' ? TAURI() : null; return (T ? (/Android/i.test(ua) ? 'Android 应用' : '桌面应用') : '浏览器') + (/Windows/i.test(ua) ? ' (Windows)' : /Mac OS/i.test(ua) ? ' (macOS)' : /Android/i.test(ua) ? '' : /Linux/i.test(ua) ? ' (Linux)' : ''); }
const lgBytes = s => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length);

/* ---------- where it goes ---------- */
async function lgOpen() {
  if (LG.sink) return LG.sink;
  const T = typeof TAURI === 'function' ? TAURI() : null; let s = null;
  if (T && T.path && T.fs && !(typeof WIDGET !== 'undefined' && WIDGET)) { try { s = await lgFileSink(T); } catch (e) { s = null; } }
  return (LG.sink = s || lgIdbSink());
}
async function lgFileSink(T) {
  const base = String(await T.path.appDataDir()).replace(/[\\/]+$/, ''), sep = /\\/.test(base) && !/\//.test(base) ? '\\' : '/', dir = base + sep + 'logs';
  try { await T.fs.mkdir(dir, { recursive: true }); } catch (e) { /* it exists */ }
  const cur = dir + sep + 'opentick.log', old = dir + sep + 'opentick.1.log';
  const size = async f => { try { const st = await T.fs.stat(f); return Number(st && st.size) || 0; } catch (e) { return 0; } };
  const read = async f => { try { return await T.fs.readTextFile(f); } catch (e) { return ''; } };
  let n = await size(cur);
  return {
    kind: 'file', where: dir, file: cur,
    // rotation without rename/remove (so it needs nothing beyond reading and writing): when the part is full it is copied over the previous one and starts again
    async write(text, cap) {
      const b = lgBytes(text); if (n + b > cap / 2 && n > 0) { await T.fs.writeTextFile(old, await read(cur)); await T.fs.writeTextFile(cur, ''); n = 0; }
      await T.fs.writeTextFile(cur, text, { append: true }); n += b;
    },
    async read() { return (await read(old)) + (await read(cur)); },
    async size() { return (await size(old)) + (await size(cur)); },
    async clear() { await T.fs.writeTextFile(old, ''); await T.fs.writeTextFile(cur, ''); n = 0; },
    async reveal() { if (!T.opener || !T.opener.revealItemInDir) return false; await T.opener.revealItemInDir(cur); return true; },
  };
}
function lgIdbSink() {
  const META = 'log:meta', get = k => idb('readonly', s => s.get(k)), meta = async () => (await get(META)) || { seq: 0, chunks: [] };
  return {
    kind: 'browser', where: '在此浏览器内（“导出日志”可将其保存为文件）',
    async write(text, cap) {
      const m = await meta(), len = text.length, last = m.chunks[m.chunks.length - 1];
      if (last && last[1] < 16384) { const prev = (await get(last[0])) || ''; await idb('readwrite', s => s.put(prev + text, last[0])); last[1] += len; }
      else { m.seq++; const k = 'log:' + String(m.seq).padStart(8, '0'); await idb('readwrite', s => s.put(text, k)); m.chunks.push([k, len]); }
      let total = m.chunks.reduce((a, c) => a + c[1], 0); const drop = [];
      while (total > cap && m.chunks.length > 1) { const c = m.chunks.shift(); total -= c[1]; drop.push(c[0]); }
      for (const k of drop) await idb('readwrite', s => s.delete(k));
      await idb('readwrite', s => s.put(m, META));
    },
    async read() { const m = await meta(); let out = ''; for (const c of m.chunks) out += (await get(c[0])) || ''; return out; },
    async size() { return (await meta()).chunks.reduce((a, c) => a + c[1], 0); },
    async clear() { const m = await meta(); for (const c of m.chunks) await idb('readwrite', s => s.delete(c[0])); await idb('readwrite', s => s.put({ seq: m.seq, chunks: [] }, META)); },
    async reveal() { return false; },
  };
}
async function lgReadAll() { await lgFlush(); const s = await lgOpen(); return s.read(); }
async function lgClear() { LG.q = []; LG.rep = null; LG.session = false; const s = await lgOpen(); await s.clear(); }
async function lgExport() {
  const body = await lgReadAll(); let rep = ''; try { rep = diagText(await diagCollect({ identifiers: false })) + '\n'; } catch (e) { rep = `（无法生成设备报告：${lgErrMsg(e && e.message || e)})\n\n`; }
  const head = `OpenTick 诊断日志\n导出于 ${new Date().toISOString()} · ${lgPlatform()} · 级别 ${lgCfg().level}\n它不包含笔记、任务或其他记录的文本，也不包含口令、令牌或密钥（见“设置 → 诊断日志”），但分享前请先阅读。\n\n${rep}--- 日志 ---\n`;
  const name = `opentick-${new Date().toISOString().slice(0, 10)}.log`;
  return saveBlob(name, new Blob([head + (body || '（日志为空）\n')], { type: 'text/plain' }));
}

/* ---------- the program's own failures ---------- */
function lgInstall() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.addEventListener('error', e => { if (e && (e.error || e.message)) logE('app', '未捕获的错误', { err: e.error || e.message, at: e.filename ? String(e.filename).split('/').pop() + ':' + e.lineno : '' }); });
  window.addEventListener('unhandledrejection', e => logE('app', '未处理的 Promise 拒绝', { err: e && e.reason }));
  const bye = () => { lgFlush(); }; window.addEventListener('pagehide', bye);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') bye(); });
}
lgInstall();
function logE(area, msg, ctx) { otLog('error', area, msg, ctx); }
function logW(area, msg, ctx) { otLog('warn', area, msg, ctx); }
function logI(area, msg, ctx) { otLog('info', area, msg, ctx); }
function logD(area, msg, ctx) { otLog('debug', area, msg, ctx); }
function logT(area, msg, ctx) { otLog('trace', area, msg, ctx); }

/* ---------- Settings ---------- */
function logSettingsHtml() {
  const c = lgCfg(), T = typeof TAURI === 'function' ? TAURI() : null;
  return `<h4 class="mh">诊断日志</h4><div class="lgp" id="lgp">
<p class="hint">用于查明问题原因的日志文件。${T ? '它保存在此设备上 OpenTick 的数据文件夹中。' : '此浏览器将其保存在浏览器内部；“导出日志”可将其保存为文件。'} 无论级别如何，它绝不包含你的笔记、任务或其他记录的文本，也绝不包含口令、令牌或密钥。它保留在此设备上：不会同步或发送到任何地方。</p>
<div class="row"><label for="lg-lv">详细程度</label><select id="lg-lv" data-lg="level">${LG_LV.map(l => `<option value="${l}"${c.level === l ? ' selected' : ''}>${LG_NAME[l]}</option>`).join('')}</select></div>
<p class="hint" id="lg-desc">${esc(LG_DESC[c.level])}</p>
<div class="row"><label for="lg-mb">最大大小</label><select id="lg-mb" data-lg="mb">${LG_MB.map(n => `<option value="${n}"${c.mb === n ? ' selected' : ''}>${n} MB</option>`).join('')}</select></div>
<p class="hint">日志写满时，较旧的一半会被删除，因此日志不会超过此大小。 <span id="lg-st"></span></p>
${typeof isAndroidApp === 'function' && isAndroidApp() ? `<label class="chkl"><input type="checkbox" data-lg="logcat"${c.logcat ? ' checked' : ''}> <span>同时将日志写入 Android 系统日志（logcat）</span></label><p class="hint">让开发者可以使用 <code>adb logcat -s RustStdoutStderr:V</code> 实时跟踪应用（或在下方保存）。内容与文件相同，均已脱敏；默认关闭。</p>` : ''}
<div class="dgrid"><button data-m="lg-export">${ic('download', 18)}<span><b>导出日志…</b><small>将日志保存为 .log 文件以便查看或发送</small></span></button>
${T ? `<button data-m="lg-show">${ic('folder', 18)}<span><b>显示日志文件</b><small>打开存放它的文件夹</small></span></button>` : ''}
<button data-m="lg-clear">${ic('trash', 18)}<span><b>清除日志</b><small>删除迄今已写入的内容</small></span></button>
${typeof isAndroidApp === 'function' && isAndroidApp() ? `<button data-m="lg-logcat">${ic('download', 18)}<span><b>保存 logcat…</b><small>此应用自身最近的系统日志行，已脱敏</small></span></button>` : ''}</div>
<details class="diag-d" id="diag-d"><summary>用于错误报告的设备信息</summary><p class="hint">与“关于”中的报告相同：版本、设备、操作系统、功能、同步与备份状态以及最近的问题。将其粘贴到 GitHub issue 中会很有帮助。除非你开启“显示标识符”，否则它不包含名称、账号、服务器、路径或内容。</p>${diagPanelHtml()}</details></div>`;
}
async function lgStatus(m) {
  const dd = $('#diag-d', m || document); if (dd && !dd.__bound) { dd.__bound = true; dd.addEventListener('toggle', () => { if (dd.open) diagPanelBind(dd); }); }
  const el = $('#lg-st', m || document); if (!el) return;
  try { const s = await lgOpen(), n = await s.size(); el.textContent = `当前 ${n < 1024 ? n + ' 字节' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB'} · ${s.kind === 'file' ? s.where : s.where}` + (LG.err ? ` · 上次写入失败：${LG.err}` : ''); }
  catch (e) { el.textContent = '无法打开日志：' + lgErrMsg(e && e.message || e); }
}
function logSettingsChange(el, m) {
  const k = el.dataset && el.dataset.lg; if (!k) return false;
  if (k === 'level') { const was = lgCfg().level; lgSetCfg({ level: el.value }); const d = $('#lg-desc', m || document); if (d) d.textContent = LG_DESC[lgCfg().level]; if (was !== lgCfg().level) logI('app', '日志级别已更改', { from: was, to: lgCfg().level }); }
  else if (k === 'mb') lgSetCfg({ mb: +el.value });
  else if (k === 'logcat') { lgSetCfg({ logcat: !!el.checked }); logI('app', 'logcat 镜像' + (el.checked ? 'on' : 'off')); }
  lgStatus(m); return true;
}
function logSettingsAct(a, b, m) {
  if (a === 'lg-export') { lgExport().then(ok => { if (ok) toast('日志已保存'); }).catch(e => toast('无法保存日志：' + lgErrMsg(e && e.message || e))); return true; }
  if (a === 'lg-show') { lgFlush().then(() => lgOpen()).then(s => s.reveal()).then(ok => { if (!ok) toast('此版本无法打开该文件夹'); }).catch(e => toast('无法打开文件夹：' + lgErrMsg(e && e.message || e))); return true; }
  if (a === 'lg-logcat') {
    (async () => { const raw = await diagLogcat(1500); if (raw == null) { toast('此版本无法使用 logcat（需要 0.12.0 起的 Android 应用外壳）'); return; }
      const body = raw.split('\n').map(l => diagTxt(l, 400)).join('\n'), day = new Date().toISOString().slice(0, 10);
      await saveBlob(`opentick-logcat-${day}.txt`, new Blob([`OpenTick logcat · 保存于 ${new Date().toISOString()} · ${lgPlatform()}\n仅包含此应用自身的日志行（其进程），每一行都经过日志脱敏处理。分享前请先阅读。\n\n${body}\n`], { type: 'text/plain' })); })().catch(e => toast('无法保存 logcat：' + lgErrMsg(e && e.message || e)));
    return true;
  }
  if (a === 'lg-clear') { askConfirm('清除诊断日志？迄今写入的全部内容都会被删除。', '清除').then(ok => { if (ok) lgClear().then(() => { toast('日志已清除'); lgStatus(m); }).catch(e => toast('无法清除日志：' + lgErrMsg(e && e.message || e))); }); return true; }
  return false;
}

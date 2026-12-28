/* Diagnostics report (0.12.0).

   ONE builder for everything that shows or copies "diagnostics": Settings → About, Settings → Diagnostic log, and the head of an exported log. It is meant to be pasted into a
   public GitHub issue, so what it leaves out matters as much as what it holds:

   • Always left out: tasks, notes and any other text a person wrote; names, e-mail addresses, accounts, user names; passphrases, tokens, keys, codes; server addresses and
     folder or file paths; device serial numbers and other hardware IDs; the advertising or install ID; the exact time zone name and location; the contents of the log's quoted text.
   • Held by default (technical, shared by every device of that kind): version, build, platform, OS and WebView/browser version, device model and CPU architecture, screen,
     language tag, UTC offset, storage totals, which features this device supports and why not, counts of things (not what they say), the kind of sync/backup in use and how
     the last run ended, which integrations are connected (yes/no), the last few problem lines of the diagnostic log (already redacted by the log).
   • "Show identifiers" (off, and the person is warned): also the full user-agent text, the time zone name, the language list, the host name (never the path or login) of the
     sync and backup servers, and the text of the last backup error. Even then every free-text value goes through the log's own scrubber (tokens, e-mail addresses, home folders).

   A report is generated when asked for, never stored, never sent: the person copies or saves it. Its shape is versioned (DIAG_SCHEMA) so an issue can say which one it is.
   Rows are [key, label, value]; the text and the JSON forms are made from the same rows. A section that cannot be read says so instead of failing the whole report. */
const DIAG_SCHEMA = 1;
const DIAG_API = { 26: '8.0', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16' };

const diagMb = b => (b == null || !isFinite(b) ? '?' : b < 1024 ? Math.round(b) + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB' : (b / 1073741824).toFixed(1) + ' GB');
const diagAge = t => { if (!t) return '从未'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? '刚刚' : m < 90 ? m + ' 分钟前' : m < 2880 ? Math.round(m / 60) + ' 小时前' : Math.round(m / 1440) + ' 天前'; };
const diagOff = () => { const o = -new Date().getTimezoneOffset(), a = Math.abs(o); return 'UTC' + (o < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); };
const diagHost = u => { try { return new URL(String(u)).host; } catch (e) { return ''; } };
// a value taken from free text (an error, the user agent): the log's scrubber removes tokens, e-mail addresses and home folders, and cuts it short
const diagTxt = (v, max = 200) => (typeof lgText === 'function' ? lgText(v, max) : String(v == null ? '' : v).slice(0, max)).replace(/\s*\n\s*/g, ' ');

/* what the user-agent text says (it is all a plain web page can know). A modern browser freezes parts of it, so the high-entropy hints and, in the apps, the shell fill the gaps. */
function diagParseUA(ua) {
  ua = String(ua || ''); const o = { os: '未知', osVersion: '', browser: '未知', engine: '', model: '', webview: false };
  let m;
  if ((m = /Android (\d+(?:\.\d+)*)/.exec(ua))) { o.os = 'Android'; o.osVersion = m[1]; const mm = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua); if (mm && !/^(K|Mobile|wv)$/.test(mm[1].trim())) o.model = mm[1].trim(); }
  else if (/iPhone|iPad|iPod/.test(ua) && (m = /OS (\d+)[_.](\d+)(?:[_.](\d+))?/.exec(ua))) { o.os = /iPad/.test(ua) ? 'iPadOS' : 'iOS'; o.osVersion = m[1] + '.' + m[2] + (m[3] ? '.' + m[3] : ''); }
  else if ((m = /Windows NT (\d+\.\d+)/.exec(ua))) { o.os = 'Windows'; o.osVersion = m[1] === '10.0' ? '10 或 11' : m[1]; }
  else if ((m = /Mac OS X (\d+)[_.](\d+)(?:[_.](\d+))?/.exec(ua))) { o.os = 'macOS'; o.osVersion = m[1] + '.' + m[2] + (m[3] ? '.' + m[3] : ''); }
  else if (/CrOS/.test(ua)) o.os = 'ChromeOS'; else if (/Linux/.test(ua)) o.os = 'Linux';
  o.webview = /; wv\)|Version\/[\d.]+ Chrome\/[\d.]+ (?:Mobile )?Safari/.test(ua) && /Android/.test(ua);
  if ((m = /Edg(?:e|A|iOS)?\/(\d+)/.exec(ua))) { o.browser = 'Edge/WebView2'; o.engine = 'Chromium ' + m[1]; }
  else if ((m = /(?:Firefox|FxiOS)\/(\d+)/.exec(ua))) { o.browser = 'Firefox'; o.engine = 'Gecko ' + m[1]; }
  else if ((m = /(?:Chrome|CriOS)\/(\d+)/.exec(ua))) { o.browser = o.webview ? 'Android 系统 WebView' : 'Chrome/Chromium'; o.engine = 'Chromium ' + m[1]; }
  else if ((m = /Version\/(\d+(?:\.\d+)?).*Safari/.exec(ua))) { o.browser = 'Safari/WebKit'; o.engine = 'WebKit ' + m[1]; }
  else if ((m = /AppleWebKit\/(\d+(?:\.\d+)*)/.exec(ua))) { o.browser = 'WebKit 视图'; o.engine = 'WebKit ' + m[1]; }
  return o;
}

async function diagHints() { // navigator.userAgentData: Chromium only, and only what is not personal
  const d = typeof navigator !== 'undefined' && navigator.userAgentData; if (!d) return null;
  const out = { mobile: !!d.mobile, platform: d.platform || '' };
  try { const h = await d.getHighEntropyValues(['platformVersion', 'model', 'architecture', 'bitness', 'fullVersionList']); out.platformVersion = h.platformVersion || ''; out.model = h.model || ''; out.arch = (h.architecture || '') + (h.bitness ? '-' + h.bitness : ''); out.full = (h.fullVersionList || []).filter(b => !/not.?a.?brand/i.test(b.brand)).map(b => b.brand + ' ' + b.version).slice(0, 3).join(', '); } catch (e) { /* refused: the low-entropy part stands */ }
  return out;
}
// the app's own shell (Rust): device facts a web page cannot read. Null in a browser and in an older shell. Read-only; see src-tauri/src/diag.rs for what it will and will not say.
async function diagNative() {
  const T = typeof TAURI === 'function' ? TAURI() : null; if (!T || !T.core || !T.core.invoke) return null;
  try { return await T.core.invoke('diag_native'); } catch (e) { return null; }
}
async function diagLogcat(lines) {
  const T = typeof TAURI === 'function' ? TAURI() : null; if (!T || !T.core || !T.core.invoke || !isAndroidApp()) return null;
  try { return String(await T.core.invoke('diag_logcat', { lines: lines || 300 })); } catch (e) { return null; }
}
const diagSafeInsets = () => { try { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'; document.body.appendChild(d); const c = getComputedStyle(d), v = [c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft].map(x => Math.round(parseFloat(x) || 0)); d.remove(); return v.join('/'); } catch (e) { return '?'; } };
const diagMq = q => { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } };

// the log's last problems: area and message only, never the structured part (it has already been through the log's redaction, and this is a second pass)
async function diagProblems(n) {
  try {
    const all = typeof lgReadAll === 'function' ? await lgReadAll() : ''; const out = [];
    for (const l of String(all || '').slice(-300000).split('\n')) { const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (ERROR|WARN ) \[([\w.-]*)\] (.*)$/.exec(l); if (m) out.push(`${m[1].slice(0, 19)}Z ${m[2].trim()} [${m[3]}] ${diagTxt(m[4].replace(/ \{.*$/, ''), 160)}`); }
    return out.slice(-n);
  } catch (e) { return null; }
}

async function diagCollect(opts) {
  opts = opts || {}; const ids = !!opts.identifiers, sections = [];
  const sec = (id, title, fn) => { const rows = []; const add = (k, l, v) => { if (v !== undefined && v !== '') rows.push([k, l, v]); }; return Promise.resolve().then(() => fn(add)).catch(e => add('error', '无法读取', diagTxt(e && e.message || e, 80))).then(() => sections.push({ id, title, rows })); };
  const n = typeof navigator !== 'undefined' ? navigator : {}, ua = n.userAgent || '', p = diagParseUA(ua), hints = await diagHints(), nat = await diagNative(), T = typeof TAURI === 'function' ? TAURI() : null;
  const android = typeof isAndroidApp === 'function' && isAndroidApp(), s = (typeof S !== 'undefined' && S.settings) || {};

  await sec('app', 'OpenTick', add => {
    add('version', '版本', typeof APP_VERSION === 'string' ? APP_VERSION : '未知'); add('built', '构建日期', OTMETA.built || '');
    add('commit', '提交', /^[0-9a-f]{7,40}$/.test(OTMETA.commit || '') ? OTMETA.commit : ''); add('channel', '渠道', OTMETA.channel || '');
    add('runsAs', '运行方式', typeof runsAs === 'function' ? runsAs() : '?'); if (android) add('versionCode', 'Android 版本代码', versionCode(APP_VERSION));
    add('variant', '构建变体', OTMETA.eink ? '电子墨水屏' : OTMETA.watch ? '手表' : '标准');
    add('reportSchema', '报告格式', DIAG_SCHEMA);
  });
  await sec('system', '系统', add => {
    let os = p.os, ver = p.osVersion, src = '用户代理';
    if (hints && hints.platformVersion) { if (/Windows/i.test(hints.platform)) { os = 'Windows'; ver = (parseInt(hints.platformVersion, 10) >= 13 ? '11' : '10') + '（构建 ' + hints.platformVersion + ')'; src = '浏览器提示'; } else if (/Android/i.test(hints.platform)) { ver = hints.platformVersion; src = '浏览器提示'; } else if (/mac/i.test(hints.platform)) { ver = hints.platformVersion; src = '浏览器提示'; } }
    if (nat && nat.osVersion) { ver = nat.osVersion + (nat.sdk ? ` (API ${nat.sdk})` : ''); src = '应用外壳'; if (nat.os === 'linux' && nat.osName) os = nat.osName; }
    else if (os === 'Android' && ver) { const api = Object.keys(DIAG_API).find(k => DIAG_API[k] === ver.split('.')[0] || DIAG_API[k] === ver); if (api) ver += ` (API ${api})`; }
    add('os', '操作系统', os); add('osVersion', '操作系统版本', ver ? ver + ' [' + src + ']' : '此浏览器未提供');
    if (nat && nat.securityPatch) add('securityPatch', '安全补丁级别', nat.securityPatch);
    add('arch', 'CPU 架构', (nat && (nat.abi || nat.arch)) || (hints && hints.arch) || '');
    if (nat && nat.cores) add('cores', 'CPU 核心数', nat.cores); else if (n.hardwareConcurrency) add('cores', 'CPU 核心数', n.hardwareConcurrency);
    if (n.deviceMemory) add('memory', '内存（浏览器取整）', '≥ ' + n.deviceMemory + ' GB');
    add('browser', T ? 'Web 视图' : '浏览器', p.engine ? `${p.browser} (${hints && hints.full ? hints.full : p.engine})` : p.browser);
    if (nat && nat.desktop) add('desktop', '桌面环境', nat.desktop);
    if (ids) add('userAgent', '用户代理（完整）', diagTxt(ua, 320));
  });
  await sec('device', '设备', add => {
    const mfr = nat && nat.manufacturer, model = (nat && nat.model) || (hints && hints.model) || p.model;
    add('manufacturer', '制造商', mfr || ''); add('model', '型号', model || (android ? '未提供（Web 视图将其隐藏；应用外壳可能会补充）' : ''));
    if (nat && nat.buildType) add('buildType', '操作系统构建类型', nat.buildType);
    add('form', '设备形态', (hints ? hints.mobile : /Mobi|Android|iPhone/.test(ua)) ? '手机或平板' : '电脑');
    add('touch', '触摸点数', n.maxTouchPoints || 0); add('pointer', '主要指针', diagMq('(pointer: coarse)') ? '触摸' : diagMq('(pointer: fine)') ? '鼠标或笔' : '未知');
    add('hover', '悬停', diagMq('(hover: hover)') ? '是' : '否');
    add('online', '网络', n.onLine === false ? '离线' : '在线');
    add('haptics', '触觉反馈', typeof tactileNative === 'function' && tactileNative() ? '应用自身的触觉反馈' : typeof n.vibrate === 'function' ? '网页振动' : '无（电脑、iPhone 或 iPad 上的网页无法振动）');
    add('tactile', '触觉反馈设置', (s.a11y && s.a11y.tactile) ? '开启，' + (typeof tactileLevel === 'function' ? tactileLevel() : '?') : '关闭');
  });
  await sec('display', '显示', add => {
    add('screen', '屏幕', typeof screen !== 'undefined' ? `${screen.width}×${screen.height} @${devicePixelRatio || 1}x` : '?'); add('window', '窗口', `${innerWidth}×${innerHeight}`);
    add('orientation', '方向', (screen.orientation && screen.orientation.type) || (innerWidth > innerHeight ? '横向' : '纵向')); add('safeAreas', '安全区域边距 上/右/下/左', diagSafeInsets());
    add('dark', '系统深色模式', diagMq('(prefers-color-scheme: dark)') ? '开启' : '关闭'); add('motion', '减弱动态效果', diagMq('(prefers-reduced-motion: reduce)') ? '开启' : '关闭');
    add('contrast', '增强对比度', diagMq('(prefers-contrast: more)') ? '开启' : '关闭'); add('layout', '布局', innerWidth <= 820 ? (innerWidth > innerHeight ? '手机，横向' : '手机') : '宽屏');
    add('interfaceSize', '界面大小', zPct(s.ui && s.ui.scale) + '%'); add('theme', '主题', s.theme || '默认'); add('clock', '时钟', s.clock && s.clock.h24 ? '24 小时制' : '12 小时制');
    const bg = typeof bgNorm === 'function' ? bgNorm(s.bg) : {}; add('background', '背景效果', bg.on ? `${bg.style}/${bg.shape}, ${bg.intensity}%, ${bg.animate ? '动态' : '静态'}` : '关闭');
  });
  await sec('locale', '语言与时间', add => {
    add('language', '语言', n.language || '未知'); add('utcOffset', '时区', diagOff());
    if (ids) { add('languages', '语言（全部）', (n.languages || []).slice(0, 6).join(', ')); try { add('timeZone', '时区名称', Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) { /* none */ } }
  });
  await sec('storage', '存储', async add => {
    add('indexedDb', 'IndexedDB', typeof indexedDB !== 'undefined' ? '可用' : '不可用'); add('secureContext', '安全上下文', typeof isSecureContext !== 'undefined' && isSecureContext ? '是' : '否');
    try { if (n.storage && n.storage.estimate) { const e = await n.storage.estimate(); add('quota', '此应用可使用的空间', diagMb(e.quota)); add('used', '已使用空间', diagMb(e.usage)); } } catch (e) { /* not offered */ }
    try { if (n.storage && n.storage.persisted) add('persisted', '存储受保护、免于清理', (await n.storage.persisted()) ? '是' : '否'); } catch (e) { /* not offered */ }
    if (nat && nat.dataFree != null) { add('diskFree', '设备上的可用空间', diagMb(nat.dataFree)); add('diskTotal', '设备总空间', diagMb(nat.dataTotal)); }
    try { add('dataSize', '你的数据大小（JSON）', diagMb(JSON.stringify(S).length)); } catch (e) { /* too big to measure */ }
    const e2 = vaultScope('local'); add('encLocal', '此设备上的数据已加密', e2 ? '是' : '否'); add('vaultLocked', '保险库当前已锁定', Vault.locked ? '是' : '否');
  });
  await sec('features', '此设备的功能', add => {
    const yes = (k, l, ok, why) => add(k, l, ok ? '是' : '否' + (why ? ' — ' + why : ''));
    yes('webCrypto', 'Web Crypto（加密）', !!(typeof crypto !== 'undefined' && crypto.subtle), '没有它，同步加密和备份将无法工作');
    yes('fsAccess', '从网页选择文件夹', typeof window.showDirectoryPicker === 'function', T ? '应用改用其自身的文件访问' : '仅 Chromium 浏览器支持');
    yes('opfs', '应用私有文件存储（OPFS）', !!(n.storage && n.storage.getDirectory), '浏览器版本较旧');
    yes('clipboard', '复制到剪贴板', !!(n.clipboard && n.clipboard.writeText), '此处被阻止或未提供');
    yes('share', '系统分享面板', typeof n.share === 'function', '此处未提供');
    yes('serviceWorker', '离线（service worker）', !!(n.serviceWorker), T ? '应用内不使用' : '此上下文中不可用');
    yes('wakeLock', '保持屏幕常亮', !!(n.wakeLock));
    add('notifications', '通知权限', typeof Notification !== 'undefined' ? Notification.permission : '未提供');
    if (T) { for (const k of ['fs', 'dialog', 'notification', 'http', 'opener', 'path']) add('tauri_' + k, '应用外壳：' + k, T[k] ? '可用' : '缺失'); add('tauriInvoke', '应用外壳：命令', T.core && T.core.invoke ? '可用' : '缺失'); add('diagShell', '应用外壳：设备信息', nat ? '可用' : '不可用（外壳版本较旧）'); }
    if (android) add('logcat', '日志已镜像到 Android logcat', (typeof lgCfg === 'function' && lgCfg().logcat) ? '开启' : '关闭');
  });
  await sec('data', '你的数据（仅计数）', add => {
    const c = dataCounts(); for (const k of ['tasks', 'lists', 'projects', 'notes', 'habits', 'templates', 'countdowns', 'boards', 'contacts', 'slots', 'files']) if (c[k]) add(k, ({ tasks: '任务', lists: '清单', projects: '项目', notes: '笔记', habits: '习惯', templates: '模板', countdowns: '倒计时', boards: '看板', contacts: '联系人', slots: '时间段', files: '文件' })[k] || k, c[k]);
    add('drawings', '绘图', (S.drawings || []).length); add('packs', '已安装的扩展包', (S.packs || []).length);
    add('permissionScope', '权限跟随范围', (typeof pkpScope === 'function' ? pkpScope() : 'device') === 'sync' ? '所有设备（已同步）' : '仅此设备');
    if (typeof pkpWaiting === 'function') add('permissionsWaiting', '在此等待确认的扩展包权限', pkpWaiting().length);
  });
  await sec('sync', '同步', add => {
    const c = Sync.cfg, kind = c.provider || 'off'; add('provider', '同步服务类型', kind); if (!c.provider) return;
    add('state', '状态', Sync.state); add('auto', '自动同步', c.auto ? '开启' : '关闭'); add('last', '上次成功同步', diagAge(c.last)); add('encrypted', '上传前加密', vaultScope('sync') ? '是' : '否');
    if (Sync.state === 'error' && Sync.msg) add('problem', '上次的问题', ids ? diagTxt(Sync.msg, 160) : diagTxt(Sync.msg, 160).replace(/https?:\/\/\S+/g, '[server]'));
    if (ids) { const h = c.provider === 'webdav' ? diagHost(c.webdav && c.webdav.url) : c.provider === 's3' ? diagHost(c.s3 && c.s3.endpoint) : c.provider === 'git' ? diagHost(c.git && c.git.base) : ''; add('host', '服务器主机', h); }
  });
  await sec('backup', '备份', add => {
    const b = typeof bkCfg === 'function' ? bkCfg() : {}; add('on', '自动备份', b.on ? '开启' : '关闭'); add('dest', '目标类型', b.dest || '无'); if (!b.on && b.dest === 'none') return;
    add('every', '频率', b.freq || ''); add('last', '上次成功备份', diagAge(b.last)); add('encrypted', '备份已加密', b.sealed ? '是' : '否'); add('lastSize', '上次备份的大小', b.size ? diagMb(b.size) : '');
    if (b.errKind) add('errorKind', '上次的问题（类型）', b.errKind); if (b.fails) add('fails', '连续失败次数', b.fails); if (ids && b.err) add('error', '上次的问题（文本）', diagTxt(b.err, 160));
    if (typeof backupSupport === 'function') { const sp = backupSupport(); add('supported', '此处的文件夹备份', sp.ok ? '支持' : '不支持——' + (sp.why || '')); }
    if (typeof bpDiag === 'function') for (const r of bpDiag(ids)) rowsPush(add, r);
  });
  await sec('integrations', '集成（是否已连接）', add => {
    for (const id of ['gdrive', 'onedrive', 'dropbox']) add('cloud_' + id, '云账号：' + ({ gdrive: 'Google Drive', onedrive: 'OneDrive', dropbox: 'Dropbox' })[id] || id, (typeof CL !== 'undefined' && CL.tok && CL.tok[id]) ? '已连接' : '未连接');
    add('bridge', 'OpenTick Bridge', typeof brOn === 'function' && brOn() ? '开启' : '关闭');
    if (typeof nfDiag === 'function') for (const r of nfDiag(ids)) rowsPush(add, r);
    if (typeof icDiag === 'function') for (const r of icDiag(ids)) rowsPush(add, r);
  });
  await sec('log', '诊断日志', async add => {
    const c = lgCfg(); add('level', '详细程度', c.level); add('size', '最大大小', c.mb + ' MB');
    const pr = await diagProblems(8); if (pr === null) add('problems', '最近的问题', '无法读取日志'); else if (!pr.length) add('problems', '最近的问题', '未记录任何问题'); else pr.forEach((l, i) => add('problem' + (i + 1), '问题 ' + (i + 1), l));
  });
  return { schema: DIAG_SCHEMA, generated: new Date().toISOString().slice(0, 19) + 'Z', identifiers: ids, sections };
}
const rowsPush = (add, r) => add(r[0], r[1], r[2]);

function diagText(rep) {
  const out = [`OpenTick 诊断 · 报告格式 ${rep.schema} · ${rep.generated}`, rep.identifiers ? '标识符：已显示（公开张贴前请检查）' : '标识符：已隐藏（无名称、账号、服务器、路径、序列号或内容）', ''];
  for (const s of rep.sections) { out.push(`[${s.title}]`); for (const [, l, v] of s.rows) out.push(`${l}: ${v}`); out.push(''); }
  return out.join('\n').replace(/\n+$/, '\n');
}
function diagJson(rep) {
  const o = { schema: rep.schema, generated: rep.generated, identifiers: rep.identifiers };
  for (const s of rep.sections) { o[s.id] = {}; for (const [k, , v] of s.rows) o[s.id][k] = v; }
  return JSON.stringify(o, null, 2);
}
const diagGithub = rep => '<details><summary>OpenTick 诊断</summary>\n\n```\n' + diagText(rep) + '```\n\n</details>\n';

/* ---------- the person's side: one block used by About and by the Log screen ---------- */
const DIAG_UI = { ids: false };
function diagPanelHtml() {
  return `<div class="diag" id="diag-p"><pre class="about-d" id="diag-pre" tabindex="0" aria-live="polite">正在读取此设备…</pre>
<label class="chkl diag-id"><input type="checkbox" id="diag-ids"${DIAG_UI.ids ? ' checked' : ''}> 显示标识符</label>
<p class="hint diag-w" id="diag-w">关闭时：报告不包含名称、账号、服务器、文件夹路径、序列号或内容，因此可安全粘贴到公开的 GitHub issue 中。开启时：还会添加完整的用户代理文本、时区名称、语言列表、同步与备份服务器的主机名，以及上次备份错误的文本。张贴前请检查。</p>
<div class="mact" style="justify-content:flex-start;flex-wrap:wrap"><button data-m="diag-copy">${ic('copy', 15)} 复制报告</button><button data-m="diag-gh">${ic('copy', 15)} 复制为 GitHub 格式</button><button data-m="diag-save-txt">${ic('download', 15)} 保存 .txt</button><button data-m="diag-save-json">${ic('download', 15)} 保存 .json</button></div></div>`;
}
async function diagPanelFill(m) {
  const pre = $('#diag-pre', m); if (!pre) return; const seq = (diagPanelFill.n = (diagPanelFill.n || 0) + 1);
  const rep = await diagCollect({ identifiers: DIAG_UI.ids }); if (seq !== diagPanelFill.n) return; diagPanelFill.rep = rep; pre.textContent = diagText(rep);
  const w = $('#diag-w', m); if (w) w.classList.toggle('on', DIAG_UI.ids);
}
// returns true when the click belonged to the diagnostics block
function diagPanelAct(a, m) {
  if (a === 'diag-copy' || a === 'diag-gh') {
    (async () => { const rep = diagPanelFill.rep || await diagCollect({ identifiers: DIAG_UI.ids }), txt = a === 'diag-gh' ? diagGithub(rep) : diagText(rep);
      try { await navigator.clipboard.writeText(txt); toast(a === 'diag-gh' ? '已复制：请粘贴到 issue 中' : '诊断报告已复制'); }
      catch (err) { const d = $('#diag-pre', m); if (d) { const r = document.createRange(); r.selectNodeContents(d); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } toast('此处复制被阻止：文本已选中，请按 Ctrl+C 或长按 → 复制'); } })();
    return true;
  }
  if (a === 'diag-save-txt' || a === 'diag-save-json') {
    (async () => { const rep = diagPanelFill.rep || await diagCollect({ identifiers: DIAG_UI.ids }), day = new Date().toISOString().slice(0, 10), json = a === 'diag-save-json';
      await saveBlob(`opentick-diagnostics-${day}.${json ? 'json' : 'txt'}`, new Blob([json ? diagJson(rep) : diagText(rep)], { type: json ? 'application/json' : 'text/plain' })); })().catch(e => toast('无法保存：' + diagTxt(e && e.message || e, 80)));
    return true;
  }
  return false;
}
function diagPanelBind(m) {
  const c = $('#diag-ids', m); if (c && !c.__bound) { c.__bound = true; c.addEventListener('change', () => { DIAG_UI.ids = c.checked; diagPanelFill(m); }); }
  diagPanelFill(m);
}

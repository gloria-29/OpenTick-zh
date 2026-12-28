/* OpenTick pack usage counts (0.9.1): the opt-in, anonymous "this pack was really used" count that the pack library's website shows ("Used 1,245 times").

   OFF until the person turns it on, in Settings > Sections & packs. While it is off nothing here makes a token or makes a request, and nothing is remembered except, if it was on before, the list of packs this device has already counted (`done`, device-only), kept so that turning it back on does not count them twice.

   What counts as "used": after a pack that came from the LIBRARY (not a file or pasted text: a changed copy of a pack must never be counted as the original) has
   been added, the first time the person on this device
     • saves or ticks off an entry in one of its sections,
     • runs one of its actions, or
     • picks one of its colour themes.
   Adding the pack, browsing the library and downloading a pack file are never counted AS USE: this is a count of use, not of downloads, and the website says so.
   (0.10.1) The same switch also counts INSTALLS: once per pack per device, when a pack from the library is added, OpenTick sends POST <service>/v1/install { pack, version, token }: the pack's
   id, its version and a random code, nothing else. A pack added from a file is never counted. The website shows the number of installs and can sort by it.

   What is sent, once per pack per device, when that first use happens:
     POST <usage service>/use      { "pack": "<the pack's id>", "token": "<32 random hex characters>" }
   and nothing else: no entry, note, task, field value, book title or name; no account, device or user identifier; no version, no time zone, no language. The token is
   random, made for that ONE pack on that ONE device, kept only until the service has said it has the count, and then deleted. It exists only so that a repeated
   request (a retry after the answer was lost) is not counted twice; it is not shared by two packs and it is never sent with anything else. The service keeps a hash
   of pack + token and one running total per pack. Like any web request, the request itself carries the device's IP address; the service does not store it.

   Where it goes: the address is published by the library itself, in its index.json ("usage"), checked here (https only, no login, no query) and remembered on this
   device (only while counting is on; turning it on asks for that public index file, which carries nothing about the person). If the library publishes none, or the
   service cannot be reached, nothing is shown to the person: the count stays queued on this device and is tried again later, and is dropped for good, with the
   address, when the person turns the setting off.

   Stored on this device only (settings.packStats is not in PREF_SYNC, so it is never uploaded by sync):
     { on, url, done: { <pack id>: <time> }, pend: { <pack id>: { t: <token>, at, next } } }
   A second device of the same person is a second installation: it counts once more, after that person turned the setting on there too. */
const PKST = { timeout: 8000, backoff: [60e3, 5 * 60e3, 30 * 60e3, 6 * 3600e3], max: 40, busy: false, timer: 0 };

const pkstBox = () => { const o = S.settings.packStats; return o && typeof o === 'object' && !Array.isArray(o) ? o : null; };
const pkstOn = () => { const o = pkstBox(); return !!(o && o.on === true); };
function pkstState() { // the stored state, made safe to read (a damaged value never breaks anything)
  let o = pkstBox(); if (!o) o = S.settings.packStats = { on: false };
  if (!o.done || typeof o.done !== 'object' || Array.isArray(o.done)) o.done = {};
  if (!o.pend || typeof o.pend !== 'object' || Array.isArray(o.pend)) o.pend = {};
  if (!o.idone || typeof o.idone !== 'object' || Array.isArray(o.idone)) o.idone = {}; // installs (0.10.1): the same, for "this pack from the library was added on this device"
  if (!o.ipend || typeof o.ipend !== 'object' || Array.isArray(o.ipend)) o.ipend = {};
  if (typeof o.url !== 'string') o.url = '';
  return o;
}

// an address the library published: https, no login, no query, no fragment; '' when it is anything else
function pkstUrlOk(u) {
  if (typeof u !== 'string' || u.length > 200) return '';
  let x; try { x = new URL(u); } catch (e) { return ''; }
  if (x.protocol !== 'https:' || x.username || x.password || x.search || x.hash || !/\./.test(x.hostname)) return '';
  return (x.origin + x.pathname).replace(/\/+$/, '');
}
// called with every index the library sends (packlib.js), and only while counting is on: remembers its usage address, or forgets it when the library no longer publishes one
function pkstLearn(raw) {
  if (!pkstOn()) return; // off: not even the library's address is kept
  const o = pkstState(), u = pkstUrlOk(raw);
  if (o.url !== u) { o.url = u; if (typeof save === 'function') save(); pkstSchedule(); }
}

// the packs this device may count: installed from the library and still installed
function pkstEligible(packId) {
  const r = typeof pksRec === 'function' ? pksRec(packId) : null;
  return !!(r && r.source && r.source.kind === 'library' && r.state === 'installed');
}
function pkstToken() {
  try { const a = new Uint8Array(16); crypto.getRandomValues(a); return Array.from(a, v => v.toString(16).padStart(2, '0')).join(''); } catch (e) { return ''; } // no random source: no count (never a weak token)
}

// a pack from the library was just ADDED on this device (0.10.1): the opt-in install count, once per pack per device. Sends the pack's id, its version and a random code (POST /v1/install), nothing else.
function pkstInstalled(packId, version) {
  try {
    if (!pkstOn() || typeof packId !== 'string' || !packId || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(version || ''))) return;
    const o = pkstState(); if (o.idone[packId] || o.ipend[packId] || !pkstEligible(packId)) return;
    if (Object.keys(o.ipend).length >= PKST.max) return;
    const t = pkstToken(); if (!t) return;
    o.ipend[packId] = { t, v: String(version), at: Date.now(), next: 0, n: 0 };
    save(); pkstFlush();
  } catch (e) { /* a count must never get in the way of what the person is doing */ }
}
// THE entry point: this pack was just used by the person. Cheap when off, and never throws.
function pkstUse(packId) {
  try {
    if (!pkstOn() || typeof packId !== 'string' || !packId) return;
    const o = pkstState(); if (o.done[packId] || o.pend[packId] || !pkstEligible(packId)) return;
    if (Object.keys(o.pend).length >= PKST.max) return;
    const t = pkstToken(); if (!t) return;
    o.pend[packId] = { t, at: Date.now(), next: 0, n: 0 };
    save(); pkstFlush();
  } catch (e) { /* a count must never get in the way of what the person is doing */ }
}
// the section of an entry, and the colour theme that was picked, to the pack that made them
function pkstSection(s) { if (s && s.packId) pkstUse(s.packId); }
function pkstTheme(themeId) {
  try {
    if (!pkstOn()) return;
    const c = typeof customTheme === 'function' ? customTheme(themeId) : null; if (!c) return; // only a custom theme can come from a pack
    const r = (S.packs || []).find(x => x.state === 'installed' && x.source && x.source.kind === 'library' && Array.isArray(x.themes) && x.themes.includes(c.name));
    if (r) pkstUse(r.packId);
  } catch (e) { /* see above */ }
}

// sends what is waiting. 2xx: counted (or already counted), forget the token. 400/404/413/422: the service will never take it, forget it too. Anything else (429, 5xx, offline): keep it and try later.
async function pkstFlush(tried) {
  if (PKST.busy || !pkstOn()) return;
  const o = pkstState(), url = pkstUrlOk(o.url); if (!url) return;
  tried = tried || new Set(); // (0.10.1) a count queued while another one was on its way is sent in the next round, not on the next timer
  const now = Date.now(), due = [...Object.keys(o.pend).filter(id => (o.pend[id].next || 0) <= now).map(id => ['use', id]), ...Object.keys(o.ipend).filter(id => (o.ipend[id].next || 0) <= now).map(id => ['install', id])].filter(d => !tried.has(d.join(':'))); if (!due.length) return;
  PKST.busy = true;
  try {
    for (const [what, id] of due) {
      tried.add(what + ':' + id);
      const box = what === 'use' ? o.pend : o.ipend, p = box[id]; if (!p || !pkstOn()) continue;
      const route = what === 'use' ? '/use' : '/v1/install', body = what === 'use' ? { pack: id, token: p.t } : { pack: id, version: p.v, token: p.t };
      let status = 0, timer;
      try {
        const r = await Promise.race([httpx('POST', url + route, { 'Content-Type': 'application/json' }, JSON.stringify(body)), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timed out')), PKST.timeout); })]);
        status = r && r.status || 0;
      } catch (e) { status = 0; } finally { clearTimeout(timer); }
      if (!pkstOn() || !box[id]) continue; // turned off while the request was out: nothing more is kept
      if ((status >= 200 && status < 300) || [400, 404, 413, 422].includes(status)) { delete box[id]; (what === 'use' ? o.done : o.idone)[id] = Date.now(); }
      else { p.n = (p.n || 0) + 1; p.next = Date.now() + PKST.backoff[Math.min(p.n - 1, PKST.backoff.length - 1)]; }
    }
    save();
  } finally { PKST.busy = false; }
  if (tried.size < 2 * PKST.max && pkstOn()) { const o2 = pkstBox(); if (o2 && (Object.keys(o2.pend || {}).some(id => !tried.has('use:' + id) && (o2.pend[id].next || 0) <= Date.now()) || Object.keys(o2.ipend || {}).some(id => !tried.has('install:' + id) && (o2.ipend[id].next || 0) <= Date.now()))) return pkstFlush(tried); }
  pkstSchedule();
}
// one timer, for the soonest waiting count; not running when nothing waits or the setting is off
function pkstSchedule() {
  if (typeof setTimeout !== 'function') return;
  clearTimeout(PKST.timer); PKST.timer = 0;
  const o = pkstBox(); if (!o || !o.on || !o.pend || !pkstUrlOk(o.url)) return;
  const next = Math.min(...Object.values(o.pend).concat(Object.values(o.ipend || {})).map(p => (p && p.next) || 0), Infinity); if (next === Infinity) return;
  PKST.timer = setTimeout(() => { PKST.timer = 0; pkstFlush(); }, Math.max(5000, Math.min(next - Date.now(), 6 * 3600e3)));
  if (PKST.timer && PKST.timer.unref) PKST.timer.unref();
}

// ---------- Settings ----------
function pkstSetOn(on) {
  const o = pkstState(); on = !!on; if (o.on === on) return;
  o.on = on;
  if (!on) { o.pend = {}; o.ipend = {}; o.url = ''; clearTimeout(PKST.timer); PKST.timer = 0; } // off: whatever was waiting is dropped, not sent later, and the address is forgotten
  save();
  if (on && typeof pkIndex === 'function') pkIndex().then(ix => { pkstLearn(ix.service || ix.usage); pkstFlush(); }, () => { /* offline: it is learned the next time the library is opened */ }); // the library publishes the address: this asks for that public file, nothing about you
}
function pkstSettingsHtml() {
  const on = pkstOn(), o = pkstBox() || {}, url = pkstUrlOk(o.url), waiting = on ? Object.keys(o.pend || {}).length + Object.keys(o.ipend || {}).length : 0, counted = o.done ? Object.keys(o.done).length : 0;
  return `<h4 class="mh">扩展包使用计数</h4><p class="hint" style="margin-top:0">扩展包库网站可以显示每个扩展包被安装和使用的次数。这仅在人们选择告知时才有效。它默认<b>关闭</b>，除非你开启；关闭时它完全不做任何事。</p>`
    + `<div class="pk-r pkst-r"><span class="pk-ic">${ic('activity', 18)}</span><span class="pk-n"><b>${on ? '计数已开启' : '计数已关闭'}</b><small>${on ? '当你从扩展包库添加扩展包，以及首次在此设备上真正使用它时，会为该扩展包的计数加一。' : '不会发送任何内容。你使用的扩展包不会被计数。'}${on && waiting ? ' ' + waiting + ' 个计数等待发送。' : ''}${counted ? ' 已从此设备计数 ' + counted + ' 个扩展包。' : ''}</small></span>`
    + `<button type="button" class="btn sm${on ? '' : ' pri'}" data-m="pkstog" aria-pressed="${on}">${on ? '关闭' : '开启'}</button></div>`
    + `<details class="pkst-d"><summary>具体发送什么</summary><div class="hint"><p style="margin-top:6px"><b>安装：</b>每个扩展包库扩展包在你添加时发送一次。<b>使用：</b>每个扩展包库扩展包在你首次真正使用时发送一次：保存或勾选完成其条目、运行其操作，或选择其配色主题。查看扩展包库不属于任何一种，来自文件的扩展包永不计数。</p>`
    + `<p><b>发送内容：</b>扩展包的 id（例如 <code>reading-tracker</code>）；安装时还发送扩展包版本号，以及仅为此设备上的该扩展包生成的随机代码，以免重试时重复计数。计数一经接收，该代码即被删除。</p>`
    + `<p><b>永不发送：</b>你的条目、任务或笔记内容，标题、名称、字段值，你的账号，设备或用户标识符，你的 OpenTick 版本，或任何其他关于你的信息。它与你的同步或其他设备无关；如果你在另一台设备上也开启此功能，该设备会再计数一次。（向网站显示你拥有的扩展包是另一个单独选择，位于<i>扩展包库账号</i>下，默认关闭，除非你开启。）</p>`
    + `<p>${url ? '计数发送到 <code>' + esc(url) + '</code>，即扩展包库公布的地址。' : '计数发送到扩展包库公布的地址。它尚未公布地址，因此现在无法发送任何内容。'} 与任何网络请求一样，该请求会携带你的 IP 地址；该服务不会保留它。如果无法连接该服务，计数会在此设备上等待并稍后重试。关闭此功能会丢弃仍在等待的内容。</p></div></details>`;
}
function pkstAct(a, b, m, back) {
  if (a !== 'pkstog') return false;
  const turnOn = !pkstOn(); pkstSetOn(turnOn);
  if (turnOn) toast('扩展包使用计数已开启。谢谢！'); else toast('扩展包使用计数已关闭。不会发送任何内容。');
  if (typeof back === 'function') back();
  return true;
}
// after a restart: a count that was waiting is tried again (only when the person turned counting on)
if (typeof setTimeout === 'function' && typeof document !== 'undefined') { const t = setTimeout(() => { try { if (pkstOn()) { pkstFlush(); pkstSchedule(); } } catch (e) { /* later */ } }, 20000); if (t && t.unref) t.unref(); }

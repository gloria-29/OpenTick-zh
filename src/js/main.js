/* OpenTick main: modals, platform bridges, timers, events, startup */
const TAURI = () => window.__TAURI__ || null;
let toastTimer;
// act = { label, fn }: a button in the message (for Undo)
function toast(m, act) {
  const el = $('#toast'); if (!el) return; el.textContent = m;
  if (act && el.append && document.createElement) { const b = document.createElement('button'); b.type = 'button'; b.textContent = act.label; b.onclick = () => { el.classList.remove('on', 'act'); act.fn(); }; el.append(' ', b); }
  const hold = (S.settings.a11y || {}).toast; // seconds; 0 = stays until it is clicked
  el.classList.toggle('act', !!act); el.classList.add('on'); clearTimeout(toastTimer); el.onclick = hold === 0 && !act ? () => el.classList.remove('on', 'act') : null;
  if (!(hold === 0 && !act)) toastTimer = setTimeout(() => el.classList.remove('on', 'act'), act ? 7000 : Math.max(2600, (hold || 3) * 1000 - (hold === 3 ? 400 : 0)));
}
function applyTheme() {
  const th = THEMES.some(t => t[0] === S.settings.theme) || customTheme(S.settings.theme) ? S.settings.theme : DEFAULT_THEME;
  document.documentElement.dataset.theme = THEMES.some(t => t[0] === th) ? th : DEFAULT_THEME;
  themeApplyCustom(); // an imported theme sits on top of its base theme
  if (typeof lookApply === 'function') lookApply(); // fonts, line spacing and CSS snippets
  if (typeof icoSync === 'function') icoSync(); // the chosen icon set: also after a sync brought other settings in
  try { if (typeof qbPaint === 'function') qbPaint(); } catch (e) { /* the page is not up yet */ } // the quick buttons: also after a sync or a lock brought other settings in
  if (typeof bgApply === 'function') bgApply();
  if (typeof glassApply === 'function') glassApply(); // the Glass theme's blur, tint and shine (glass.js)
  if (typeof plookApply === 'function') plookApply(); // a theme's row spacing, corner radius and panel sides (packlook.js)
  if (typeof pkjTheme === 'function') pkjTheme(); // the colours the panels with code were given (packjs.js)
  if (typeof kwPaint === 'function') kwPaint(); // the person's own keyword colours (kwords.js)
  if (typeof dwRefreshAll === 'function' && typeof S !== 'undefined' && S.settings && S.settings.draw && S.settings.draw.view === 'follow') dwRefreshAll(); // drawings follow the theme (draw.js: drLook)
  try { const c = getComputedStyle(document.documentElement).getPropertyValue('--side').trim(), m = document.querySelector('meta[name=theme-color]'); if (c && m) m.setAttribute('content', c); } catch (e) { /* cosmetic only */ }
}
const refresh = () => { renderSide(); renderMain(); renderDetail(); };

/* ---------- small animations ----------
   Rendering rebuilds the DOM, so an animation is queued with fx(selector, name) and played on the fresh elements by
   fxFlush() at the end of renderMain / renderDetail. Everything is switched off by prefers-reduced-motion. */
const motionOK = () => !(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) && (!S || !S.settings || S.settings.motion !== 'off') && !(typeof einkOn === 'function' && einkOn()) && !(typeof watchOn === 'function' && watchOn());
// Settings → Animations: the whole interface reads data-motion (normal / calm / off) from the page root
function motionApply() { if (typeof document !== 'undefined' && document.documentElement && document.documentElement.setAttribute) document.documentElement.setAttribute('data-motion', ((typeof einkOn === 'function' && einkOn()) || (typeof watchOn === 'function' && watchOn())) ? 'off' : (S.settings && S.settings.motion) || 'normal'); }
const rowSel = id => ['.task', '.card', '.tri', '.chip', '.blk', '.gt-r'].map(c => `${c}[data-id="${id}"]`).join(',');
function fx(sel, name = 'pop') { if (motionOK()) U.fx.push({ sel, name, at: Date.now() }); }
function fxPlay(el, name) {
  const c = 'fx-' + name; el.classList.remove(c); void el.offsetWidth; el.classList.add(c);
  const off = ev => { if (ev.target !== el) return; el.classList.remove(c); el.removeEventListener('animationend', off); };
  el.addEventListener('animationend', off);
}
function fxFlush() {
  if (!U.fx.length) return;
  const now = Date.now(); U.fx = U.fx.filter(f => now - f.at < 150);
  for (const f of U.fx) $$(f.sel).forEach(el => { if (el.dataset.fxd !== String(f.at) + f.name) { el.dataset.fxd = String(f.at) + f.name; fxPlay(el, f.name); } });
}
// tick a checkbox with a short animation, give it a moment to be seen, then carry on (the data change has already happened)
function tickThen(el, leave, fn) {
  if (!el || !el.closest || !el.classList || !motionOK()) { fn(); return; }
  el.classList.add('on'); el.innerHTML = ic('check', el.classList.contains('sm') ? 11 : 13); fxPlay(el, 'tick');
  const row = leave && el.closest('.task,.card'); if (row) row.classList.add('fx-leave');
  setTimeout(fn, row ? 400 : 330);
}
// let rows fade out before they are removed from the list
function leaveThen(id, fn) {
  const rows = motionOK() ? $$(rowSel(id)) : [];
  if (!rows.length) { fn(); return; }
  rows.forEach(r => r.classList.add('fx-leave')); setTimeout(fn, 230);
}
// the flame that plays over a habit card when a check-in extends its streak
function fireBurst(id, n, per) {
  const card = $(`.habit[data-id="${id}"]`); if (!card || !card.appendChild || !motionOK()) return;
  const o = document.createElement('div'); o.className = 'fire'; o.setAttribute('aria-hidden', 'true');
  o.innerHTML = `<div class="fl"><svg class="flame" viewBox="0 0 48 64"><path class="f1" d="M24 2c2 12 18 20 18 38 0 13-8 22-18 22S6 53 6 40c0-8 4-13 8-18 1 7 4 9 7 10-2-12 0-22 3-30z"/><path class="f2" d="M24 22c1 8 11 13 11 24 0 8-5 14-11 14S13 54 13 46c0-5 3-8 5-11 1 4 2 6 4 6-1-8 0-14 2-19z"/><path class="f3" d="M24 42c1 4 6 7 6 12 0 4-3 7-6 7s-6-3-6-7c0-3 2-5 3-6 1 2 1 3 2 3-1-4 0-7 1-9z"/></svg><b>${n}</b></div><small>连续 ${n} ${{ day: '天', week: '周', month: '个月' }[per] || esc(per)}！</small>`
    + [-22, -9, 6, 20, 30, -30].map((x, i) => `<i class="ember" style="--x:${x}px;--d:${(i * 0.07).toFixed(2)}s"></i>`).join('');
  card.appendChild(o); setTimeout(() => o.remove(), 1900);
}

/* ---------- modals ---------- */
function openModal(html, ready, cls = '') {
  const m = $('#modal');
  // a page opened from Settings remembers where it came from, so cancelling or closing it goes back to Settings (see setBackWatch)
  if (m.classList.contains('on') && m.querySelector('.set-n') && !/class="set-h"/.test(html)) { const c = m.querySelector('#setc'); U.setBack = { tab: U.setTab, top: c ? c.scrollTop : 0 }; }
  m.onclick = m.onchange = m.onkeydown = m.oninput = null; m.innerHTML = `<div class="mback ${cls}"><div class="mbox ${cls}">${html}</div></div>`; m.classList.add('on'); if (ready) ready(m); }
function closeModal() { const m = $('#modal'); m.classList.remove('on'); m.innerHTML = ''; m.onclick = m.onchange = m.onkeydown = m.oninput = null; }
/* Back to Settings. Every page that Settings opens (Background effects, a pack's permissions, a confirmation, Encryption …) replaces the Settings window, and
   most of them close with a plain closeModal(), which used to drop you all the way out. Now a click or Escape inside such a page that leaves no window open and
   went nowhere else puts you back in Settings, on the same tab and at the same place. Done / Escape in Settings itself still closes it. */
function setBackCheck(before) {
  const b = U.setBack; if (!b) return;
  const m = $('#modal'); if (m && m.classList.contains('on')) return; // another page is open: it will come back from there
  U.setBack = null;
  if (U.page !== before.page || U.sel !== before.sel || U.nav !== before.nav || U.q !== before.q) return; // it went somewhere on purpose: leave it there
  openSettings(b.tab); const c = $('#setc'); if (c && b.top) c.scrollTop = b.top;
}
for (const t of ['click', 'keydown']) document.addEventListener(t, e => {
  if (!U.setBack) return;
  if (t === 'keydown' && e.key !== 'Escape' && e.key !== 'Enter') return;
  const m = $('#modal'); if (!(m && m.classList.contains('on'))) { U.setBack = null; return; } // a click in the app itself ends the trip
  const before = { page: U.page, sel: U.sel, nav: U.nav, q: U.q };
  setTimeout(() => setBackCheck(before), 60); // after the page's own handler has run
}, true);
const askText = (title, val = '', ph = '') => new Promise(res => {
  openModal(`<h3>${esc(title)}</h3><input id="mt" value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off"><div class="mact"><button data-m="no">取消</button><button class="pri" data-m="ok">确定</button></div>`, m => {
    const i = $('#mt', m), done = v => { closeModal(); res(v); };
    i.focus(); i.select();
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b) done(b.dataset.m === 'ok' ? i.value.trim() : null); else if (e.target.classList.contains('mback')) done(null); };
    i.onkeydown = e => { if (e.key === 'Enter') done(i.value.trim()); };
  });
});
const askConfirm = (msg, ok = '删除') => new Promise(res => {
  openModal(`<p>${esc(msg)}</p><div class="mact"><button data-m="no">取消</button><button class="pri" data-m="ok">${esc(ok)}</button></div>`, m => {
    const done = v => { closeModal(); res(v); };
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b) done(b.dataset.m === 'ok'); else if (e.target.classList.contains('mback')) done(false); };
  });
});
const askMenu = (title, items) => new Promise(res => {
  openModal(`<h3>${esc(title)}</h3><div class="menu">${items.map((it, i) => `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.color ? `<i style="background:${it.color}"></i>` : ''}${esc(it.label)}</button>`).join('')}</div>`, m => {
    const done = v => { closeModal(); res(v); };
    m.onclick = e => { const b = e.target.closest('[data-i]'); if (b) done(+b.dataset.i); else if (e.target.classList.contains('mback')) done(null); };
  });
});
const pickColor = (cur = '', allowNone = false) => new Promise(res => {
  const done = v => { closeModal(); res(v); };
  openModal(`<h3>颜色</h3><div class="sw big">${COLORS.map(([c, n]) => `<button style="--c:${c}" class="${c === cur ? 'on' : ''}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div><div class="mrow"><label class="inl">自定义 <input type="color" id="pc-cust" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#4772fa'}"></label>${allowNone ? '<button data-n="1">无颜色</button>' : ''}</div><div class="mact"><button data-m="no">取消</button></div>`, m => {
    m.onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.c) done(b.dataset.c); else if (b && b.dataset.n) done(''); else if (b || e.target.classList.contains('mback')) done(null); };
    m.onchange = e => { if (e.target.id === 'pc-cust') done(e.target.value); };
  });
});
async function tagMenu(name) {
  const col = tagColor(name), items = [{ label: '更改颜色', color: col || undefined }, ...(col ? [{ label: '移除颜色' }] : []), { label: '重命名标签' }];
  const i = await askMenu('#' + name, items); if (i == null) return;
  if (i === 0) { const c = await pickColor(col || '', false); if (!c) return; setTagColor(name, c); }
  else if (col && i === 1) setTagColor(name, null);
  else {
    const n = await askText('重命名标签', name), nn = n && n.toLowerCase().replace(/^#/, '').replace(/[\s,#]+/g, '-').replace(/^-+|-+$/g, '');
    if (!nn || nn === name) return;
    renameTag(name, nn); if (U.nav === 'tag:' + name) U.nav = 'tag:' + nn;
  }
  refresh();
}

/* ---------- links ---------- */
function openExternal(url) {
  const T = TAURI();
  if (T && T.opener && T.opener.openUrl) { T.opener.openUrl(url).catch(() => {}); return; }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/* ---------- files (Tauri dialog+fs, File System Access, or classic download) ---------- */
const pathOf = p => (p && typeof p === 'object' ? p.path : p);
async function saveText(name, text, mime = 'application/json') {
  const T = TAURI();
  if (T && T.dialog && T.fs) { const p = pathOf(await T.dialog.save({ defaultPath: name })); if (!p) return false; await T.fs.writeTextFile(p, text); return true; }
  if (window.showSaveFilePicker) {
    try { const h = await window.showSaveFilePicker({ suggestedName: name }); const w = await h.createWritable(); await w.write(text); await w.close(); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); return true;
}
// named = true returns { text, name } so the caller can use the file name; otherwise just the text
async function pickText(exts = ['json'], label = 'JSON', named = false) {
  const T = TAURI();
  if (T && T.dialog && T.fs) { const p = pathOf(await T.dialog.open({ multiple: false, filters: [{ name: label, extensions: exts }] })); if (!p) return null; const text = await T.fs.readTextFile(p); return named ? { text, name: String(p).split(/[\\/]/).pop() } : text; }
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = exts.map(x => '.' + x).join(','); i.onchange = async () => res(i.files[0] ? (named ? { text: await i.files[0].text(), name: i.files[0].name } : await i.files[0].text()) : null); i.click(); });
}
// With "Backups" encryption on the file is sealed (and carries the wrapped key, so the passphrase opens it on any device)
// the text of a backup file, before any encryption: what "Export backup" saves and what the automatic backups (backup.js) save, so the two are the same format
const exportBody = () => JSON.stringify({ ...S, _app: { name: 'OpenTick', version: APP_VERSION, schema: syncSchemaFor(S), exported: new Date().toISOString() } }, null, 1);
async function exportData() {
  try {
    const body = exportBody(), sealed = vaultScope('backup');
    if (sealed && !(await vaultEnsureKey(true))) return;
    if (await saveText(`opentick-${todayStr()}${sealed ? '-encrypted' : ''}.json`, sealed ? await vFile(body, 'backup', syncSchemaFor(S)) : body)) toast(sealed ? '已导出（加密）' : '已导出');
  } catch (e) { toast('导出失败：' + (e.message || e)); }
}

/* ---------- notifications, sound, reminders ---------- */
async function ensureNotify() {
  try {
    const T = TAURI();
    if (T && T.notification) { let ok = await T.notification.isPermissionGranted(); if (!ok) ok = (await T.notification.requestPermission()) === 'granted'; return ok; }
    if ('Notification' in window) { if (Notification.permission === 'default') await Notification.requestPermission(); return Notification.permission === 'granted'; }
  } catch (e) { /* ignore */ }
  return false;
}
function notify(title, body) {
  try {
    const T = TAURI();
    if (T && T.notification) {
      // Android draws the small notification icon from a monochrome drawable of its own (src-tauri/android-widgets/res/drawable/ic_stat_opentick.xml);
      // without this it falls back to the launcher icon, which Android flattens into a white square. Desktop systems ignore / don't have this.
      const o = { title, body }; if (/Android/i.test(navigator.userAgent || '')) { o.icon = 'ic_stat_opentick'; o.iconColor = '#E09B00'; }
      T.notification.sendNotification(o); return;
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      // installed web apps on phones only allow notifications through the service worker
      if (navigator.serviceWorker && navigator.serviceWorker.ready && location.protocol.startsWith('http')) { navigator.serviceWorker.ready.then(r => r.showNotification(title, { body, icon: APP_LOGO, badge: APP_LOGO })).catch(() => { try { new Notification(title, { body, icon: APP_LOGO }); } catch (e) { /* no notifications here */ } }); return; }
      new Notification(title, { body, icon: APP_LOGO }); return;
    }
  } catch (e) { /* fall through */ }
  toast(`${title}${body ? ' — ' + body : ''}`);
}
const beep = () => sfx('chime');
// checkReminders lives in remind.js

/* ---------- pomodoro ----------
   P.run means "started"; time only passes while pActive(). Normally that is the same thing, but in face-down mode
   (Settings of the Focus page, meant for phones) time only passes while the phone lies face down: pick it up and the
   timer pauses by itself, put it down and it carries on. Time is counted tick by tick rather than against an end time,
   which is what lets it pause and resume. */
const P = { mode: 'focus', total: 25 * 60, left: 25 * 60, run: false, last: 0, task: '', down: null, act: false };
const pActive = () => P.run && (!S.settings.pomo.faceDown || P.down === true);
function pSet(mode) { P.mode = mode; P.total = P.left = S.settings.pomo[mode] * 60; P.run = false; P.last = Date.now(); paintClock(); wlSync(); }
function pToggle() {
  if (P.run) { P.run = false; }
  else { if (P.left <= 0) P.left = P.total; P.run = true; P.last = Date.now(); ensureNotify(); sfx('start'); if (S.settings.pomo.faceDown) fdEnable(); }
  P.act = pActive(); paintClock(); wlSync();
}
// "45", "1h30", "1.5h", "90s", "25:00" (mm:ss) or "1:30:00" (h:mm:ss) -> seconds, or null
function parseDur(str) {
  const s = String(str || '').trim().toLowerCase(); if (!s) return null;
  let m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (m) return m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  // tokens like "1h", "30m", "45s"; a bare number counts as minutes (or as the minutes after an hour: "1h30")
  const unit = { h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, s: 1, sec: 1, secs: 1, second: 1, seconds: 1, '小时': 3600, '时': 3600, '分钟': 60, '分': 60, '秒': 1 };
  let total = 0, any = false; const re = /(\d+(?:\.\d+)?)\s*([a-z小时分钟分秒]*)\s*/y; let t;
  while (re.lastIndex < s.length && (t = re.exec(s))) {
    if (t[2] && !(t[2] in unit)) return null;
    if (!t[2] && (re.lastIndex < s.length)) return null; // a bare number may only come last
    total += +t[1] * (t[2] ? unit[t[2]] : 60); any = true;
  }
  return any && re.lastIndex >= s.length ? Math.round(total) : null;
}
function pCustom(str) {
  const sec = parseDur(str);
  if (!sec || sec < 1 || sec > 86400) { toast('试试 45、1h30、90s、25:00 或 1小时30分钟（最多 24 小时）'); return false; }
  P.total = P.left = sec; P.run = false; P.act = false; wlSync(); sfx('tick'); return true;
}
// add or take away time, running or not
function pAdd(min) {
  const d = min * 60; P.left = Math.max(1, Math.min(86400, P.left + d)); P.total = Math.max(P.left, Math.min(86400, P.total + d));
  paintClock();
}
function pDone() {
  const wasFocus = P.mode === 'focus';
  if (wasFocus) { const fm = Math.max(1, Math.round(P.total / 60)); S.pomo.push({ ts: Date.now(), min: fm, task: P.task || null }); actFocus(fm, P.task); save(); }
  beep(); notify(wasFocus ? '专注完成 🎉' : '休息结束', wasFocus ? '该休息一下了。' : '准备好再次专注了吗？');
  const n = S.pomo.filter(p => ymd(new Date(p.ts)) === todayStr()).length;
  const po = S.settings.pomo, next = wasFocus ? (n % (po.rounds || 4) === 0 ? 'long' : 'short') : 'focus';
  pSet(next); if (po.auto === 'all' || (po.auto === 'break' && next !== 'focus')) pToggle(); // (Settings → Sound & focus: the next period can start by itself)
  if (U.page === 'focus') renderMain();
}
function pTick() {
  const now = Date.now(), dt = Math.max(0, (now - P.last) / 1000); P.last = now;
  if (!P.run) return;
  const act = pActive();
  if (act !== P.act) { P.act = act; if (S.settings.pomo.faceDown) { sfx(act ? 'start' : 'undo'); paintClock(); } } // picked up / put down
  if (!act) return;
  P.left = Math.max(0, P.left - dt);
  if (P.left <= 0) pDone(); else paintClock();
}
setInterval(pTick, 250);

/* face-down detection: the motion sensor reports tilt; "up" is how much the screen points at the sky (+1 face up, -1 face down) */
const FD = { on: false };
function fdHandler(e) {
  if (e.beta == null || e.gamma == null) return;
  const up = Math.cos(e.beta * Math.PI / 180) * Math.cos(e.gamma * Math.PI / 180), was = P.down;
  if (up < -0.75) P.down = true; else if (up > -0.4 || P.down == null) P.down = false; // in between: keep the last state, so a tilt does not flicker
  if (P.down !== was) { P.act = pActive(); paintClock(); }
}
async function fdEnable() { // true, 'denied' or 'nosensor'
  if (typeof DeviceOrientationEvent === 'undefined') return 'nosensor';
  try { if (typeof DeviceOrientationEvent.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') return 'denied'; } catch (e) { return 'denied'; }
  if (!FD.on) { window.addEventListener('deviceorientation', fdHandler); FD.on = true; }
  if (P.down == null) await new Promise(r => setTimeout(r, 1200)); // a desktop reports empty readings: no sensor
  return P.down == null ? 'nosensor' : true;
}
function fdDisable() { if (FD.on) { window.removeEventListener('deviceorientation', fdHandler); FD.on = false; } P.down = null; P.act = pActive(); wlSync(); paintClock(); }
const fdStatus = () => {
  if (!S.settings.pomo.faceDown) return '';
  if (P.down == null) return ['wait', '正在等待运动传感器…'];
  if (!P.run) return P.down ? ['ok', '已翻面 — 按“开始”即可开始'] : ['off', '按“开始”，然后将手机屏幕朝下放置'];
  return P.down ? ['ok', '已翻面 — 正在计时'] : ['off', '屏幕朝上 — 已暂停。翻转手机以继续'];
};
// keep the screen awake while a face-down session runs (the sensor stops reporting on a locked phone)
const WL = { lock: null };
function wlSync() {
  if (typeof widgetPush === 'function') widgetPush(true); // the Focus widget shows whether a session is running
  try {
    const want = P.run && S.settings.pomo.faceDown && navigator.wakeLock;
    if (want && !WL.lock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(l => { WL.lock = l; l.addEventListener('release', () => { if (WL.lock === l) WL.lock = null; }); }).catch(() => {});
    else if (!want && WL.lock) { WL.lock.release().catch(() => {}); WL.lock = null; }
  } catch (e) { /* optional nicety */ }
}

/* ---------- settings ---------- */
// a play button shows a pause icon for as long as its sound lasts
function playBtn(b) {
  const pi = $('.pi', b); if (!pi) return;
  b.classList.add('playing'); pi.innerHTML = ic('pause', 13); clearTimeout(b._t);
  b._t = setTimeout(() => { b.classList.remove('playing'); pi.innerHTML = ic('play', 13); }, sfxDuration(b.dataset.play) * 1000);
}
async function loadSnaps(m) {
  const box = $('#snaps', m); if (!box) return;
  const list = await snapList(), fmt = t => fmtStamp(t, { weekday: true });
  box.innerHTML = (list.length ? list.map(x => `<div class="snap"><span><b>${esc(fmt(x.at))}</b><small>${x.tag ? '删除全部数据前 · ' : ''}${x.tasks < 0 ? '已加密' : `${x.tasks} 个任务${x.sealed ? ' · 已加密' : ''}`}</small></span><button data-snaprs="${esc(x.key)}">恢复</button><button class="ib" data-snapdl="${esc(x.key)}" title="下载此备份" aria-label="下载此备份">${ic('download', 15)}</button></div>`).join('') : '<p class="hint">首次自动备份会在打开应用几秒后创建。</p>')
    + `<div class="snapfoot"><button data-m="snapnow">${ic('refresh', 14)} 立即备份</button><span class="hint">每天一份，保留最近 ${SNAP_KEEP} 份，仅保存在这台设备上。</span></div>`;
}
const SET_TABS = [['general', '通用', 'sliders'], ['appearance', '外观', 'sparkles'], ['input', '任务与输入', 'check-circle'], ['notes', '笔记与绘图', 'notes'], ['notifications', '通知', 'bell'], ['sound', '声音与专注', 'volume'], ['access', '无障碍', 'eye'], ['keys', '键盘', 'code'], ['sections', '分区与扩展包', 'package'], ['data', '同步与加密', 'cloud'], ['backups', '备份与恢复', 'download'], ['integrity', '数据完整性', 'shield'], ['widgets', '小部件与集成', 'layers'], ['about', '关于与隐私', 'info']];
const SET_MOVED = { buttons: 'input', integrations: 'widgets', layout: 'appearance', sidebar: 'appearance', pins: 'appearance' }; // an old tab id still opens the page its settings moved to
/* Settings pages are built from their own settings plus PANELS: any module can add a block to a page with setPanel({ tab, id, order, title, html, onClick, onChange, ready }).
     tab      one of the ids in SET_TABS            id     a unique name (setPanelRefresh(id) repaints just that block)
     order    where it sits among the page's panels (lower first; the page's own settings come before every panel)
     html()   the block's markup (called every time Settings opens or the panel is repainted)
     onClick(e, modal) / onChange(e, modal)  optional: return true when the event was yours       ready(modal)  optional: called when Settings has opened */
const SET_PANELS = [];
function setPanel(p) { const i = SET_PANELS.findIndex(x => x.id === p.id); if (i >= 0) SET_PANELS[i] = p; else SET_PANELS.push(p); return p; }
// the modules that add a page or panel to Settings push a function onto SET_REG (core.js) as they load; each runs here, now that SET_PANELS exists (those files are read before this one)
for (const f of SET_REG) { try { f(); } catch (e) { console.warn('settings panel', e); } }
const setPanelHtml = p => { let h = ''; try { h = p.html(); } catch (e) { logE('settings', 'a settings block failed to draw', { id: p.id, err: e }); } return `<div class="spanel" data-panel="${esc(p.id)}">${p.title ? `<h4 class="mh">${esc(p.title)}</h4>` : ''}${h}</div>`; };
const setPanelsHtml = tab => SET_PANELS.filter(p => p.tab === tab).sort((a, b) => (a.order || 50) - (b.order || 50)).map(setPanelHtml).join('');
function setPanelRefresh(id) { const p = SET_PANELS.find(x => x.id === id), box = p && $(`#modal .spanel[data-panel="${CSS.escape(id)}"]`); if (box) box.outerHTML = setPanelHtml(p); }
function openSettings(tab) {
  const s = S.settings; if (typeof tab === 'string') U.setTab = SET_MOVED[tab] || tab; if (!SET_TABS.some(t => t[0] === U.setTab)) U.setTab = 'general';
  U.setBack = null; // Settings itself is on screen: there is nothing to go back to
  const sec = (id, html) => `<section class="stab" data-tab="${id}" role="tabpanel"${U.setTab === id ? '' : ' hidden'}>${html}${setPanelsHtml(id)}</section>`;
  openModal(`<div class="set-h"><h3>设置</h3><label class="set-q">${ic('search', 15)}<input type="search" id="setq" placeholder="搜索设置" aria-label="搜索设置" autocomplete="off" spellcheck="false"></label></div><div class="set-b"><nav class="set-n" role="tablist" aria-label="设置分区">${SET_TABS.map(([k, n, i]) => `<button role="tab" class="stb${U.setTab === k ? ' on' : ''}" data-stab="${k}" aria-selected="${U.setTab === k}">${ic(i, 15)}<span>${n}</span></button>`).join('')}</nav><div class="set-c" id="setc"><div id="setres" class="set-res" hidden></div>`
    + sec('general', `<div class="form"><label>起始界面${homeSelectHtml()}</label><label>一周开始于<select data-s="weekStart">${opts([[1, '周一'], [0, '周日'], [6, '周六']], s.weekStart)}</select></label><label>日期格式<select data-pf="dateFmt">${opts([['mdy', (new Date().getFullYear() + 1) + '年3月5日'], ['dmy', '5日3月 ' + (new Date().getFullYear() + 1) + '年'], ['iso', (new Date().getFullYear() + 1) + '-03-05']], s.dateFmt)}</select></label><label>时间格式<select data-timefmt>${opts([['12', '12 小时制（晚上 9:30）'], ['24', '24 小时制（21:30）']], s.clock.h24 ? '24' : '12')}</select></label></div><p class="hint">时间格式在应用各处通用：任务、日历、课程、提醒、时钟，以及每个表单中的时间输入框。</p>
<h4 class="mh">时钟</h4><div class="mrow tight"><label class="chkl"><input type="checkbox" data-ck="on"${s.clock.on !== false ? ' checked' : ''}> 显示日期与时间</label><label class="chkl"><input type="checkbox" data-ck="sec"${s.clock.sec ? ' checked' : ''}> 显示秒</label></div><p class="hint">显示在侧边栏底部；侧边栏隐藏时显示为角落小标签。</p>
<div class="mrow tight" style="margin-top:10px"><label class="chkl"><input type="checkbox" data-bnr="on"${s.banners !== false ? ' checked' : ''}> 在清单和项目上显示横幅</label></div>
`)
  + sec('appearance', `<div id="thsec">${themeSectionHtml()}</div>${scaleSetting()}${densitySetting()}${lookSettingsHtml()}${typeof icoSettingsHtml === 'function' ? icoSettingsHtml() : ''}${typeof einkSettingsHtml === 'function' ? einkSettingsHtml() : ''}${typeof watchSettingsHtml === 'function' ? watchSettingsHtml() : ''}<div class="dgrid" style="margin-top:10px"><button data-m="bgfx">${ic('sparkles', 18)}<span><b>背景效果</b><small>${bgNorm(s.bg).on ? '开 · ' + (BG_STYLES.find(x => x[0] === bgNorm(s.bg).style) || [])[1] : '关'} — 应用背景后柔和流动的图形</small></span></button></div><div class="form" style="margin-top:10px"><label>动画<select data-sx="motion">${opts([['normal', '正常'], ['calm', '柔和（细微）'], ['off', '关闭']], s.motion || 'normal')}</select></label></div>
<h4 class="mh">侧边栏与分区</h4><div id="sbv">${uiSidebarSettings()}</div>`)
  + sec('input', `${tasksSettingsHtml()}${qbSettingsHtml()}`)
  + sec('notes', `${typeof undoSettingsHtml === 'function' ? undoSettingsHtml() : ''}`)
  + sec('notifications', notifSettingsHtml())
  + sec('sound', `<h4 class="mh">声音</h4><div class="snd"><div class="mrow tight"><label class="chkl"><input type="checkbox" data-snd="on"${s.sound.on !== false ? ' checked' : ''}> 音效</label><label class="chkl"><input type="checkbox" data-snd="haptic"${s.sound.haptic !== false ? ' checked' : ''}> 手机震动</label></div><label class="vol">${ic('volume', 16)}<input type="range" min="0" max="1" step="0.05" data-snd="vol" value="${s.sound.vol}" aria-label="音量"></label><div class="mrow tight">${Object.entries(SOUNDS).map(([k, v]) => `<button class="sbtn" data-play="${k}" title="播放此声音"><span class="pi">${ic('play', 13)}</span>${esc(v.label)}</button>`).join('')}</div></div>${csoundSettingsHtml()}
<h4 class="mh">专注计时器</h4><div class="form"><label>专注（分钟）<input type="number" min="1" max="180" data-p="focus" value="${s.pomo.focus}"></label>
<label>短休息（分钟）<input type="number" min="1" max="60" data-p="short" value="${s.pomo.short}"></label>
<label>长休息（分钟）<input type="number" min="1" max="120" data-p="long" value="${s.pomo.long}"></label></div>
<div class="form"><label>每多少次后长休息<select data-pf="pomo.rounds" data-pfn="1">${opts([2, 3, 4, 5, 6, 8].map(n => [n, n + ' 次专注']), s.pomo.rounds)}</select></label>
<label>下一时段<select data-pf="pomo.auto">${opts([['off', '等待你按“开始”'], ['break', '休息自动开始'], ['all', '休息和专注都自动开始']], s.pomo.auto)}</select></label></div>`)
  + sec('access', a11ySettingsHtml())
  + sec('keys', keysSettingsHtml())
  + sec('sections', packsSettingsHtml())
  + sec('data', `<h4 class="mh">加密与同步</h4><div class="dgrid">
<button data-m="vault">${ic(vaultOn() ? 'lock' : 'shield', 18)}<span><b>加密</b><small>${!vaultAvail() ? '需要 https 或应用版' : vaultOn() ? '开 · ' + esc(vScopeLine(Vault.cfg)) + (Vault.key ? '' : ' · 已锁定') : '关 — 用口令保护你的数据'}</small></span></button>
<button data-m="sync">${ic('cloud', 18)}<span><b>同步</b><small>${Sync.on ? '开 · ' + esc((PROVIDERS[Sync.cfg.provider] || {}).label || '') : '关 — WebDAV、Git、S3 或文件'}</small></span></button>
</div><p class="hint">加密让数据在没有口令时不可读——无论在这台设备上、备份中还是云端副本里。同步让你的设备保持一致。两者可以同时使用。</p>`)
  + sec('backups', `<h4 class="mh">备份文件</h4><div class="dgrid">
<button data-m="export">${ic('download', 18)}<span><b>导出备份</b><small>全部数据存为一个 JSON 文件</small></span></button>
<button data-m="import">${ic('upload', 18)}<span><b>导入备份</b><small>合并或替换 · OpenTick JSON 文件</small></span></button>
<button data-m="impapps">${ic('upload', 18)}<span><b>从其他应用导入</b><small>TickTick、Todoist、Anytype、Trello…</small></span></button>
</div>
<h4 class="mh">这台设备上的恢复点</h4><p class="hint">OpenTick 每天在应用内保留一份副本。备份到文件夹或云账号在下方设置。</p><div id="snaps" class="snaps"><p class="hint">加载中…</p></div>
${typeof backupSettingsHtml === 'function' ? backupSettingsHtml() : ''}`)
  + sec('integrity', '')
  + sec('widgets', `${isAndroidApp() ? `<div class="dgrid"><button data-m="widget">${ic('layers', 18)}<span><b>主屏幕小部件</b><small>长按主屏幕 → 小部件 → OpenTick。任务、清单、项目、笔记、日历、时间表、矩阵、习惯和专注都有对应的小部件。</small></span></button></div>` : `<div class="dgrid">${WG_KINDS.map(k => `<button data-m="widget" data-w="${k[0]}">${ic(k[2], 18)}<span><b>${k[1]}</b><small>${esc(k[3])}</small></span></button>`).join('')}</div><p class="hint">始终置顶、外观与应用一致的小窗口，会随你的操作实时更新。</p><div class="dgrid"><button data-m="widget-close">${ic('x', 18)}<span><b>关闭全部小部件</b><small>关闭所有打开的小部件窗口，包括已无响应的。</small></span></button></div>`}
${bridgeSettingsHtml()}`)
  + sec('about', `<h4 class="mh">帮助与关于</h4><div class="dgrid"><button data-m="help">${ic('book-open', 18)}<span><b>帮助与使用指南</b><small>各项功能说明 · 可打印</small></span></button><button data-m="aboutdlg">${ic('info', 18)}<span><b>关于 OpenTick</b><small>v${esc(APP_VERSION)} · 源码、许可证与致谢</small></span></button></div>
<div class="about">${logoHtml(40)}<div><b>OpenTick</b> <span class="ver">v${esc(APP_VERSION)}</span><br><span class="hint">${OTMETA.built ? '构建于 ' + esc(OTMETA.built) + ' · ' : ''}你的数据保存在这台设备上。开启同步可在设备间共享，或导出 JSON 备份。主题、声音和视图设置按设备分别保存。</span></div></div>
${updSettingsHtml()}
${privacySettingsHtml()}${typeof logSettingsHtml === 'function' ? logSettingsHtml() : ''}`)
  + `</div></div><div class="mact"><button class="pri" data-m="ok">完成</button></div>`, m => { if (typeof prefTabShow === 'function') prefTabShow(m); if (!narrow(820) && $('#setq', m)) $('#setq', m).focus();
    loadSnaps(m); scaleBind(m); if (typeof lgStatus === 'function') lgStatus(m);
    for (const p of SET_PANELS) if (p.ready) { try { p.ready(m); } catch (err) { logE('settings', 'a settings block failed to start', { id: p.id, err }); } }
    m.onchange = e => {
      const el = e.target;
      if (SET_PANELS.some(p => p.onChange && p.onChange(e, m) === true)) return;
      if (el.dataset.timefmt != null) { timeFmtSet(el.value === '24'); return; }
      if (typeof backupSettingsChange === 'function' && backupSettingsChange(el, m)) return;
      if (typeof logSettingsChange === 'function' && logSettingsChange(el, m)) return;
      if (typeof lacctChange === 'function' && lacctChange(el, m)) return;
      if (el.dataset.bnr) { S.settings.banners = el.checked; save(); return; }
      if (el.dataset.ck) { S.settings.clock[el.dataset.ck] = el.checked; save(); clockPaint(); return; }
      if (el.dataset.upd === 'auto') { updToggle(el.checked); return; }
      if (el.dataset.snd) { const k = el.dataset.snd; S.settings.sound[k] = el.type === 'checkbox' ? el.checked : +el.value; save(); if (k === 'vol' || (k === 'on' && el.checked)) sfx('done', true); return; }
      if (el.dataset.showsec) { const s = secsAll().find(x => x[0] === el.dataset.showsec); if (s) { S.settings.ui.hidePages = S.settings.ui.hidePages.filter(x => !s[3].includes(x) && !(s[0] === 'calendar' && x === 'timetable')); save(); renderSide(); renderTabbar(); const b = $('#sbv', m); if (b) b.innerHTML = uiSidebarSettings(); } return; }
      if (el.dataset.pg) { const h = S.settings.ui.hidePages, ks = el.dataset.pg === 'calendar' ? ['calendar', 'timetable'] : [el.dataset.pg]; /* the Calendar's week and day are part of it */ for (const k of ks) { if (el.checked) S.settings.ui.hidePages = S.settings.ui.hidePages.filter(x => x !== k); else if (!S.settings.ui.hidePages.includes(k)) S.settings.ui.hidePages.push(k); } save(); renderSide(); renderTabbar(); const b = $('#sbv', m); if (b) b.innerHTML = uiSidebarSettings(); return; }
      if (el.dataset.sx) { S.settings[el.dataset.sx] = el.value; if (el.dataset.sx === 'motion') motionApply(); save(); return; }
      if (el.dataset.s) { S.settings[el.dataset.s] = +el.value; }
      if (el.dataset.p) { S.settings.pomo[el.dataset.p] = Math.max(1, Math.min(180, +el.value || 25)); if (!P.run) pSet(P.mode); }
      save();
    };
    m.onclick = async e => {
      if (SET_PANELS.some(p => p.onClick && p.onClick(e, m) === true)) return;
      const pl = e.target.closest('[data-play]'); if (pl) { sfx(pl.dataset.play, true); playBtn(pl); return; }
      const cs = e.target.closest('[data-csnd]'); if (cs) { csoundAction(cs); return; }
      const up = e.target.closest('[data-updact]'); if (up) { e.preventDefault(); updAction(up); return; }
      const rs = e.target.closest('[data-snaprs]'), sd = e.target.closest('[data-snapdl]');
      if (rs) { if (await askConfirm('恢复此备份？当前数据会先备份，你可以随时回来。', '恢复')) { try { await snapRestore(rs.dataset.snaprs); closeModal(); U.nav = 'today'; render(); toast('备份已恢复'); } catch (err) { toast(err.message); } } return; }
      if (sd) { snapDownload(sd.dataset.snapdl); return; }
      const nmv = e.target.closest('[data-navmv]'), smv = e.target.closest('[data-secmv]'); // the arrows beside a section or a pinned view: one list, one order
      if (nmv || smv) { if (nmv) navMove(nmv.dataset.navmv, +nmv.dataset.d); else uiMoveSection(smv.dataset.secmv, +smv.dataset.d); renderSide(); renderTabbar(); const b = $('#sbv', m); if (b) b.innerHTML = uiSidebarSettings(); return; }
      const pmv = e.target.closest('[data-pinmv]'), prm = e.target.closest('[data-pinrm]');
      if (pmv) { pinMove(pmv.dataset.pinmv, +pmv.dataset.d); return; }
      if (prm) { pinToggle(prm.dataset.pinrm); return; }
      const mvb = e.target.closest('[data-pgmv]');
      if (mvb) { uiMovePage(mvb.dataset.pgmv, +mvb.dataset.d); const b = $('#sbv', m); if (b) b.innerHTML = uiSidebarSettings(); return; }
      const th = e.target.closest('[data-th]');
      if (th) { S.settings.theme = th.dataset.th; applyTheme(); save(); pkstTheme(th.dataset.th); const sec = $('#thsec', m); if (sec) sec.innerHTML = themeSectionHtml(); if (typeof setPanelRefresh === 'function') { setPanelRefresh('plook'); setPanelRefresh('glass'); } return; }
      const b = e.target.closest('[data-m]');
      if (!b) { if (e.target.classList.contains('mback')) { closeModal(); render(); } return; }
      const a = b.dataset.m;
      if (typeof packsSettingsAct === 'function' && packsSettingsAct(a, b, m)) return;
      if (typeof backupSettingsAct === 'function' && backupSettingsAct(a, b, m)) return;
      if (typeof logSettingsAct === 'function' && logSettingsAct(a, b, m)) return;
      if (typeof diagPanelAct === 'function' && diagPanelAct(a, m)) return;
      if (lookSettingsAct(a, b, m)) return;
      if (qbSettingsAct(a, b)) return;
      if (statsSettingsAct(a)) return;
      if (a === 'ok') { closeModal(); render(); }
      else if (a === 'vault') { closeModal(); openVault(); }
      else if (a === 'export') exportData();
      else if (a === 'import') { closeModal(); importData(); }
      else if (a === 'widget') { if (isAndroidApp()) { widgetPush(true); toast('长按主屏幕，选择小部件，再选择 OpenTick'); } else openMiniWidget(b.dataset.w || 'tasks'); }
      else if (a === 'widget-close') closeAllWidgets().then(n => toast(n ? `已关闭 ${n} 个小部件` : '没有打开的小部件'));
      else if (a === 'bgfx') { closeModal(); openBgSettings(); }
      else if (a === 'help') { closeModal(); openHelp(); }
      else if (a === 'aboutdlg') { closeModal(); openAbout(); }
      else if (a === 'wipe') { closeModal(); if (!(await deleteEverything())) openSettings(); }
      else if (a === 'impapps') { closeModal(); openImport(); }
      else if (a === 'sync') { closeModal(); openSync(); }
      else if (a === 'about') { try { await navigator.clipboard.writeText(`OpenTick v${APP_VERSION}${OTMETA.built ? '（构建于 ' + OTMETA.built + '）' : ''} · ${navigator.userAgent}`); toast('版本信息已复制'); } catch (err) { toast('OpenTick v' + APP_VERSION); } }
      else if (a === 'snapnow') { await snapSave(true); loadSnaps(m); toast('备份已保存'); }
      else if (a === 'notif') toast((await ensureNotify()) ? '通知已开启' : '通知已被阻止');
      else if (a === 'themeimp') {
        try { const f = await pickText(['css', 'json', 'txt'], '主题', true); if (!f) return; const r = themeImport(f.text, f.name); const sec = $('#thsec', m); if (sec) sec.innerHTML = themeSectionHtml(); toast(r.replaced ? `已更新“${r.rec.name}”` : `已添加“${r.rec.name}”`); } catch (err) { toast(err.message || '无法读取该主题'); }
      } else if (a === 'themepaste') { closeModal(); themePasteDialog(openSettings); }
      else if (a === 'themetpl') { try { if (await saveText('opentick-theme-template.css', themeTemplate(), 'text/css')) toast('模板已保存'); } catch (err) { toast('无法保存：' + (err.message || err)); } }
      else if (a === 'themeexp') { const c = customTheme(b.dataset.id); if (c) try { if (await saveText(themeSlug(c.name) + '.css', themeFile(c), 'text/css')) toast('主题已保存'); } catch (err) { toast('无法保存：' + (err.message || err)); } }
      else if (a === 'themedel') { const c = customTheme(b.dataset.id); if (c && await askConfirm(`移除主题“${c.name}”？`, '移除')) { themeRemove(c.id); closeModal(); openSettings(); } else if (c) openSettings(); }
    };
  }, 'set');
}

/* ---------- actions ---------- */
function addCtx() {
  const n = U.nav;
  if (n.startsWith('list:')) return { listId: n.slice(5) };
  if (n.startsWith('project:')) { const p = projectOf(n.slice(8)); if (!p) return {}; const own = (p.listIds || []).filter(id => S.lists.some(l => l.id === id)), pick = projectListIds(p).includes(U.projList[p.id]) ? U.projList[p.id] : own[0]; return pick ? { listId: pick } : {}; }
  if (n === 'today' || n === 'week') return { due: todayStr() };
  if (n === 'tomorrow') return { due: ymd(addDays(new Date(), 1)) };
  if (n.startsWith('tag:')) return { tags: [n.slice(4)] };
  return {};
}
function quickAdd(text, ctx = {}) {
  const p = parseQuick(text, S.lists, new Date(), { subjects: scOf('subject'), contacts: S.contacts }), kind = p.kind || ctx.kind || '', sj = p.subjectId || ctx.subjectId || '', cids = [...new Set([...(ctx.contactIds || []), ...p.contactIds])];
  const dur = p.dur || ctx.dur || (kind === 'exam' && p.time ? 60 : 0);
  const t = newTask({ title: p.title, ...(p.notes ? { notes: p.notes } : {}), due: p.due || ctx.due || null, time: p.time, ...(dur ? { dur } : {}), priority: p.priority || ctx.priority || 0, tags: [...new Set([...(ctx.tags || []), ...p.tags])], listId: p.listId || ctx.listId || (kind ? scWorkList() : (S.settings.tasks.defList && S.lists.some(l => l.id === S.settings.tasks.defList) ? S.settings.tasks.defList : 'inbox')), repeat: p.repeat, ...(p.repeat && p.until ? { until: p.until } : {}), section: ctx.section || null, ...(kind ? { kind } : {}), ...(sj ? { subjectId: sj } : {}), ...(ctx.lessonId ? { lessonId: ctx.lessonId } : {}), ...(cids.length ? { contactIds: cids } : {}) });
  prefNewTask(t, p); kwExtras(t, p); S.tasks.push(t); save(); sfx('add'); fx(rowSel(t.id), 'enter'); return t;
}
function reorder(dragId, beforeId) {
  if (dragId === beforeId) return;
  const eff = U.nav, ids = sortTasks(scopeTasks(eff).filter(t => t.status === 'open')).map(t => t.id).filter(i => i !== dragId);
  const idx = ids.indexOf(beforeId); ids.splice(idx < 0 ? ids.length : idx, 0, dragId);
  ids.forEach((id, i) => { getT(id).order = i * 1000; });
  save(); renderMain();
}
const closeDetail = () => { U.sel = null; $$('.sel').forEach(x => x.classList.remove('sel')); renderDetail(); };
const setNav = nav => { if (U.bsel) { U.bsel = null; document.body.classList.remove('batch'); } U.page = 'tasks'; U.nav = nav; U.q = ''; U.sel = null; document.body.classList.remove('drawer'); fx('#main > *:not(.top)', 'fade'); render(); };

/* ---------- timetable: slot editor, settings, drag & resize ---------- */
function slotClashes(d) {
  const a = toMin(d.start), b = toMin(d.end), out = [];
  for (const o of S.slots) {
    if (o.id === d.id) continue;
    const shared = o.days.filter(x => d.days.includes(x));
    if (shared.length && a < toMin(o.end) && toMin(o.start) < b) out.push(`${o.title || '未命名'}（${shared.map(x => DAYS[x]).join('、')}）`);
  }
  return out;
}
function openSlot(s, pre = {}) {
  const isNew = !s, ws = +S.settings.weekStart, order = Array.from({ length: 7 }, (_, i) => (ws + i) % 7);
  const d = s ? { ...s, days: [...s.days] } : { id: uid(), title: pre.title || '', days: pre.days || [new Date().getDay()], start: pre.start || '09:00', end: pre.end || '10:00', color: pre.color || COLORS[S.slots.length % COLORS.length][0], loc: '', notes: '', remind: null, created: Date.now() };
  const linked = () => { const ts = S.tasks.filter(t => !t.deleted && t.slotId === d.id); return ts.length ? ts.map(t => `<div class="lt${t.status !== 'open' ? ' fin' : ''}" data-act="open" data-id="${t.id}"><span>${titleHtml(t)}</span><small>${t.due ? esc(dueLabel(t)) : '无日期'}</small></div>`).join('') : '<p class="hint">尚未关联任务。</p>'; };
  const snap = () => JSON.stringify([d.title, d.days, d.start, d.end, d.color, d.loc, d.notes, d.remind, d.icon || '']); let orig = snap(), armed = false;
  const read = () => { d.title = $('#sl-title').value.trim(); d.start = $('#sl-start').value || d.start; d.end = $('#sl-end').value || d.end; d.loc = $('#sl-loc').value.trim(); d.notes = $('#sl-notes').value; d.remind = remRead($('[data-rem=sl]')); };
  const warn = () => { read(); const bad = toMin(d.end) <= toMin(d.start) ? '结束时间必须晚于开始时间。' : '', cl = bad ? [] : slotClashes(d); $('#sl-warn').innerHTML = bad ? `<span class="bad">${bad}</span>` : cl.length ? `<span class="bad">${ic('alert', 13)} 与 ${esc(cl.join('、'))} 重叠</span>` : ''; };
  openModal(`<h3>${isNew ? '新建时间表时段' : '编辑时段'} <span class="dirty" id="sl-dirty" hidden>${ic('alert', 12)} 有未保存的更改</span></h3><div class="form one">
<label>标题<input id="sl-title" value="${esc(d.title)}" placeholder="例如：数学、健身、深度工作" autocomplete="off"></label>
<div class="lbl">每周重复于<div class="dayp">${order.map(n => `<button type="button" class="dp${d.days.includes(n) ? ' on' : ''}" data-d="${n}">${DAYS[n]}</button>`).join('')}</div></div>
<div class="two"><label>开始<input type="time" id="sl-start" value="${d.start}"></label><label>结束<input type="time" id="sl-end" value="${d.end}"></label></div>
<div id="sl-warn" class="hint"></div>
<details class="hb-more"${d.icon ? ' open' : ''}><summary>图标</summary><input type="search" id="sl-isearch" placeholder="搜索图标" autocomplete="off" aria-label="搜索图标"><div class="ic-scroll" id="sl-ig">${iconGridHtml(d.icon, d.color)}<p class="hint ic-none" hidden>没有匹配的图标。</p></div></details>
<div class="lbl">颜色<div class="sw">${COLORS.map(([c, n]) => `<button type="button" style="--c:${c}" class="${c === d.color ? 'on' : ''}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}<input type="color" id="sl-cust" value="${/^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#4772fa'}" title="自定义颜色"></div></div>
<label>地点<input id="sl-loc" value="${esc(d.loc)}" placeholder="教室、地址或链接" autocomplete="off"></label>
<div class="lbl">提醒${remHtml('sl', d.remind)}</div>
<label>备注<textarea id="sl-notes" placeholder="需要记住的内容">${esc(d.notes)}</textarea></label></div>
${isNew ? '' : filesHtml('slot', d.id)}
${isNew ? '<p class="hint">先保存时段，然后就可以为它关联任务。</p>' : `<div class="lbl tl">此时间段的任务<div id="sl-tasks">${linked()}</div><input id="sl-tadd" placeholder="+ 添加任务（安排在下个${esc(DAYS[nextSlotDate(d).getDay()])}）" autocomplete="off"></div>`}
<div class="mact">${isNew ? '' : '<button class="danger" data-m="del">删除</button><button data-m="dup">复制</button>'}<span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="save">保存</button></div>`, m => {
    warn(); orig = snap(); if (isNew) $('#sl-title').focus();
    const dirty = () => { read(); const dd = snap() !== orig; $('#sl-dirty').hidden = !dd; if (!dd && armed) { armed = false; const c = $('[data-m=no]', m); c.textContent = '取消'; c.classList.remove('danger'); } return dd; };
    const leave = () => { // a second press discards; the first only warns
      if (!dirty() || armed) { closeModal(); return; }
      armed = true; const c = $('[data-m=no]', m); c.textContent = '放弃更改'; c.classList.add('danger'); toast('有未保存的更改 — 再按一次放弃');
    };
    m.oninput = e => { if (e.target.id === 'sl-isearch') { iconFilter($('#sl-ig', m), e.target.value); return; } dirty(); };
    m.onchange = e => { if (e.target.id === 'sl-cust') { d.color = e.target.value; $$('.sw button', m).forEach(x => x.classList.remove('on')); } else if (/^sl-(start|end)$/.test(e.target.id)) warn(); else if (e.target.closest && e.target.closest('[data-rem]')) remSync($('[data-rem=sl]', m)); dirty(); };
    m.onkeydown = e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (e.target.id === 'sl-tadd' && e.target.value.trim()) { const t = quickAdd(e.target.value.trim(), { due: ymd(nextSlotDate(d)) }); t.slotId = d.id; save(); e.target.value = ''; $('#sl-tasks').innerHTML = linked(); renderSide(); }
      else if (e.target.id === 'sl-title') $('[data-m=save]', m).click();
    };
    m.onclick = async e => {
      const fa = e.target.closest('[data-fa]'); if (fa) { fileAction(fa).then(() => { const sec = $('.fsec', m); if (sec) { sec.outerHTML = filesHtml('slot', d.id); filesHydrate(m); } }); return; }
      const b = e.target.closest('button');
      if (!b) { if (e.target.classList.contains('mback')) leave(); return; }
      if (b.dataset.d != null) { const n = +b.dataset.d; d.days = d.days.includes(n) ? d.days.filter(x => x !== n) : [...d.days, n].sort((x, y) => x - y); b.classList.toggle('on', d.days.includes(n)); warn(); dirty(); }
      else if (b.dataset.c) { d.color = b.dataset.c; $$('.sw button', m).forEach(x => x.classList.toggle('on', x === b)); dirty(); }
      else if (b.dataset.i != null) { d.icon = d.icon === b.dataset.i ? '' : b.dataset.i; $$('#sl-ig button', m).forEach(x => x.classList.toggle('on', x.dataset.i === d.icon)); dirty(); }
      else if (b.dataset.m === 'no') leave();
      else if (b.dataset.m === 'save') {
        read();
        if (!d.title) { toast('请填写时段标题'); $('#sl-title').focus(); return; }
        if (!d.days.length) { toast('至少选择一天'); return; }
        if (toMin(d.end) <= toMin(d.start)) { toast('结束时间必须晚于开始时间'); return; }
        if (isNew) S.slots.push(d); else Object.assign(s, d);
        save(); closeModal(); refresh();
      } else if (b.dataset.m === 'dup') {
        read(); S.slots.push({ ...d, id: uid(), title: (d.title || '时段') + '（副本）', days: [...d.days], files: (d.files || []).map(f => ({ ...f })), created: Date.now() }); save(); closeModal(); refresh(); toast('已复制');
      } else if (b.dataset.m === 'del') {
        closeModal();
        if (await askConfirm(`删除“${s.title}”？关联的任务会保留，只是取消关联。`)) { S.tasks.forEach(t => { if (t.slotId === s.id) t.slotId = null; }); S.slots = S.slots.filter(x => x !== s); save(); refresh(); } else openSlot(s);
      }
    };
  }, 'wide');
}
function openTTSettings() {
  const tt = S.settings.tt, hrs = n => Array.from({ length: n }, (_, i) => [i, fmtMin(i * 60)]);
  openModal(`<h3>时间表设置</h3><div class="form"><label class="inl"><input type="checkbox" data-t="auto"${tt.auto ? ' checked' : ''}> 隐藏安静时段（显示 6:00–22:00 以及安排在此之外的所有内容）</label><label>小时旁显示第二时区<select data-t="tz2">${opts([['', '无'], ...S.zones.filter(z => tzValid(z.tz)).map(z => [z.tz, `${tzLabel(z)} (${tzCity(z.tz)})`])], tt.tz2 || '')}</select></label><label>一天开始于<select data-t="from"${tt.auto ? ' disabled' : ''}>${opts(hrs(23), tt.from)}</select></label><label>一天结束于<select data-t="to"${tt.auto ? ' disabled' : ''}>${opts(hrs(25).slice(1), tt.to)}</select></label><label class="inl"><input type="checkbox" data-t="fit"${tt.fit !== false ? ' checked' : ''}> 将一天适配到屏幕（无需滚动即可看到更多）</label><label class="inl"><input type="checkbox" data-t="weekends"${tt.weekends ? ' checked' : ''}> 显示周末</label></div><p class="hint">如果有内容安排在显示时段之外，网格会自动扩展。时间格式遵循“设置 → 时钟”中的 12 / 24 小时制选择。</p><div class="mact"><button class="pri" data-m="ok">完成</button></div>`, m => {
    m.onchange = e => {
      const k = e.target.dataset.t; if (!k) return;
      if (k === 'tz2') { tt.tz2 = e.target.value; save(); return; }
      if (k === 'weekends' || k === 'fit' || k === 'auto') tt[k] = e.target.checked; else tt[k] = +e.target.value;
      if (k === 'auto' || k === 'fit') { U.ttAvail = null; save(); closeModal(); openTTSettings(); return; }
      let fix = false;
      if (tt.to <= tt.from) { if (k === 'from') tt.to = Math.min(24, tt.from + 1); else tt.from = Math.max(0, tt.to - 1); fix = true; }
      save(); if (fix) { closeModal(); openTTSettings(); }
    };
    m.onclick = e => { if (e.target.closest('[data-m]') || e.target.classList.contains('mback')) { closeModal(); renderMain(); } };
  });
}
function calShift(n) {
  const d = U.calD, v = calView();
  if (v === 'month') { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); U.calD = x; }
  else U.calD = addDays(d, n * CAL_STEP[v]);
  fx('#main > *:not(.top)', 'fade'); renderMain();
}
const ttShift = n => { U.ttDate = addDays(U.ttDate || new Date(), n * ttStep()); renderMain(); };
// dropping a task or slot block on the grid: set its day and (snapped to 15 min) time
function ttDrop(e, el) {
  const date = el.dataset.d, isAd = el.classList.contains('tt-ad');
  let m = 0;
  if (!isAd) m = Math.max(0, Math.min(1439, +el.dataset.from + Math.round((zy(e.clientY, el.getBoundingClientRect().top) - (U.dragOff || 0)) / (TT_HH / 60) / 15) * 15));
  if (String(U.drag).startsWith('slot:')) {
    if (isAd) return;
    const [, sid, day] = U.drag.split(':'), sl = slotById(sid); if (!sl) return;
    const len = toMin(sl.end) - toMin(sl.start), st = Math.min(m, 1424), nd = pYmd(date).getDay();
    sl.start = fromMin(st); sl.end = fromMin(Math.min(1439, st + len));
    sl.days = sl.days.length === 1 ? [nd] : [...new Set(sl.days.map(x => (x === +day ? nd : x)))].sort((a, b) => a - b);
  } else {
    const t = getT(U.drag); if (!t) return;
    t.due = date; t.slotId = null; t.lessonId = null;
    if (isAd) t.time = null; else { t.time = fromMin(m); t.dur = t.dur || 30; }
  }
  save(); sfx('sched'); const dropped = String(U.drag).startsWith('slot:') ? `.blk[data-sid="${U.drag.split(':')[1]}"]` : rowSel(U.drag); fx(dropped, 'enter'); renderSide(); renderMain(); renderDetail();
}

// "Add to timetable": one small form for a task (on a date) or a weekly slot, opened by clicking / dragging the grid or by the + buttons
function openTTCreate(pre = {}) {
  const ws = +S.settings.weekStart, order = Array.from({ length: 7 }, (_, i) => (ws + i) % 7), date = pre.date || ymd(U.ttDate || new Date());
  const st = { kind: U.ttKind || 'task', title: '', date, days: [pYmd(date).getDay()], start: pre.start || '09:00', end: pre.end || '10:00', color: COLORS[S.slots.length % COLORS.length][0] };
  openModal(`<h3>添加到时间表</h3><div class="seg full" id="tc-kind"><button type="button" data-k="task">任务</button><button type="button" data-k="exam">考试</button><button type="button" data-k="slot">每周时段</button>${scPeriods().some(p => !p.brk) && scOf('subject').length ? `<button type="button" data-k="lesson">${esc(scName())}课时</button>` : ''}</div>
<div class="form one tc" id="tc"><label>标题<input id="tc-title" autocomplete="off"></label>
<label class="only-task">日期<input type="date" id="tc-date" value="${st.date}"></label>
${scOf('subject').length ? `<label class="only-task">课程（可选）<select id="tc-subj">${opts(scSubjOpts(), '')}</select></label>` : ''}<label class="only-exam">教室或地点<input id="tc-room" autocomplete="off"></label>
<div class="lbl only-slot">每周重复于<div class="dayp">${order.map(n => `<button type="button" class="dp${st.days.includes(n) ? ' on' : ''}" data-d="${n}">${DAYS[n]}</button>`).join('')}</div></div>
<div class="two"><label>开始<input type="time" id="tc-start" value="${st.start}"></label><label>结束<input type="time" id="tc-end" value="${st.end}"></label></div>
<div class="chips tc-dur">${[15, 30, 45, 60, 90, 120].map(m => `<button type="button" class="btn sm" data-dur="${m}">${fmtDur(m)}</button>`).join('')}</div>
<div class="lbl only-slot">颜色<div class="sw">${COLORS.map(([c, n]) => `<button type="button" style="--c:${c}" class="${c === st.color ? 'on' : ''}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div></div>
<div id="tc-warn" class="hint"></div></div>
<div class="mact"><button data-m="more">更多选项…</button><span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="add">添加</button></div>`, m => {
    const read = () => { st.title = $('#tc-title').value.trim(); st.start = $('#tc-start').value || st.start; st.end = $('#tc-end').value || st.end; st.date = $('#tc-date').value || st.date; };
    const kind = k => {
      if (k === 'lesson') { read(); closeModal(); scLessonDlg(pYmd(st.date).getDay(), null, { pick: true }); return; } // lessons sit in the lesson times, so they have their own form
      st.kind = U.ttKind = k; $('#tc').className = 'form one tc k-' + k;
      $$('#tc-kind button', m).forEach(b => b.classList.toggle('on', b.dataset.k === k));
      $('#tc-title').placeholder = k === 'task' ? '例如：写论文 !高 #大学' : k === 'exam' ? '例如：第 4 章测验 @数学' : '例如：数学、健身、深度工作';
    };
    const warn = () => { read(); $('#tc-warn').innerHTML = toMin(st.end) <= toMin(st.start) ? '<span class="bad">结束时间必须晚于开始时间。</span>' : ''; };
    const make = more => {
      read();
      if (toMin(st.end) <= toMin(st.start)) { toast('结束时间必须晚于开始时间'); return; }
      if (more && st.kind === 'slot') { closeModal(); openSlot(null, { title: st.title, days: st.days, start: st.start, end: st.end, color: st.color }); return; }
      if (!st.title) { toast('请填写标题'); $('#tc-title').focus(); return; }
      if (st.kind === 'task' || st.kind === 'exam') {
        const exam = st.kind === 'exam', p = parseQuick(st.title, S.lists, new Date(), { subjects: scOf('subject'), contacts: S.contacts }), sj = p.subjectId || ($('#tc-subj') || {}).value || '', room = exam ? $('#tc-room').value.trim() : '';
        const t = newTask({ title: p.title, due: st.date, time: st.start, dur: toMin(st.end) - toMin(st.start), priority: p.priority, tags: p.tags, listId: p.listId || (exam || p.kind ? scWorkList() : 'inbox'), ...(exam || p.kind ? { kind: exam ? 'exam' : p.kind } : {}), ...(sj ? { subjectId: sj } : {}), ...(room ? { room } : {}), ...(p.contactIds.length ? { contactIds: p.contactIds } : {}) });
        S.tasks.push(t); if (more) U.sel = t.id; save(); closeModal(); sfx('add'); U.ttDate = pYmd(st.date); refresh();
      } else {
        if (!st.days.length) { toast('至少选择一天'); return; }
        S.slots.push({ id: uid(), title: st.title, days: [...st.days], start: st.start, end: st.end, color: st.color, loc: '', notes: '', remind: null, created: Date.now() });
        save(); closeModal(); sfx('add'); refresh();
      }
    };
    kind(st.kind); $('#tc-title').focus();
    m.onchange = warn;
    m.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.target.id === 'tc-title') { e.preventDefault(); make(false); } };
    m.onclick = e => {
      const b = e.target.closest('button');
      if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.k) kind(b.dataset.k);
      else if (b.dataset.d != null) { const n = +b.dataset.d; st.days = st.days.includes(n) ? st.days.filter(x => x !== n) : [...st.days, n].sort((x, y) => x - y); b.classList.toggle('on', st.days.includes(n)); }
      else if (b.dataset.c) { st.color = b.dataset.c; $$('.sw button', m).forEach(x => x.classList.toggle('on', x === b)); }
      else if (b.dataset.dur) { read(); $('#tc-end').value = fromMin(Math.min(1439, toMin(st.start) + +b.dataset.dur)); warn(); }
      else if (b.dataset.m === 'no') closeModal();
      else if (b.dataset.m === 'add') make(false);
      else if (b.dataset.m === 'more') make(true);
    };
  }, 'wide');
}
// put an existing task on a day and time without dragging (works on a phone)
function openTTSchedule(id) {
  const t = getT(id); if (!t) return;
  const n = new Date(), nm = Math.min(1380, (n.getHours() + (n.getMinutes() > 30 ? 1 : 0)) * 60 + (n.getMinutes() > 30 ? 0 : 30));
  openModal(`<h3>安排任务</h3><p class="ttl-p">${titleHtml(t)}</p><div class="form one"><div class="two"><label>日期<input type="date" id="ts-date" value="${t.due || ymd(U.ttDate || n)}"></label><label>开始<input type="time" id="ts-time" value="${t.time || fromMin(nm)}"></label></div><div class="lbl">时长${durHtml('ts', t.dur || 30)}</div></div>
<div class="mact">${t.time ? '<button class="danger" data-m="clear">移除时间</button>' : ''}<span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="ok">安排</button></div>`, m => {
    const box = $('[data-dur=ts]', m);
    m.oninput = e => { if (e.target.closest && e.target.closest('[data-dur]')) durMark(box, durRead(box) || 0); };
    m.onchange = e => { if (e.target.closest && e.target.closest('[data-dur]')) durSet(box, durRead(box) || 0); };
    m.onclick = e => {
      const dp = e.target.closest('[data-dp]'); if (dp) { durSet(box, +dp.dataset.dp || 0); return; }
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'ok') { t.due = $('#ts-date').value || t.due || todayStr(); t.time = $('#ts-time').value || '09:00'; t.dur = durRead(box) || 30; t.slotId = null; t.lessonId = null; U.ttDate = pYmd(t.due); sfx('sched'); }
      else if (b.dataset.m === 'clear') { t.time = null; t.dur = null; }
      closeModal(); if (b.dataset.m !== 'no') { save(); refresh(); }
    };
  }, 'wide');
}
// phone: the unscheduled tasks as a sheet instead of a side panel
function openTTTasks() {
  const list = () => ttUnscheduled().slice(0, 60).map(ttTrayItem).join('') || '<p class="hint">没有待安排的任务，很好。</p>';
  openModal(`<h3>未安排时间的任务</h3><input id="tt-sheet-add" placeholder="+ 新建任务（试试“学习 90分钟”）" autocomplete="off"><div class="trl sheet" id="tt-sheet-l">${list()}</div><div class="mact"><button class="pri" data-m="ok">完成</button></div>`, m => {
    m.onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'tt-sheet-add' && e.target.value.trim()) { quickAdd(e.target.value.trim(), {}); e.target.value = ''; $('#tt-sheet-l').innerHTML = list(); renderSide(); } };
    m.onclick = e => {
      const sc = e.target.closest('[data-act=ttsched]'); if (sc) { closeModal(); openTTSchedule(sc.dataset.id); return; }
      const op = e.target.closest('[data-act=open]'); if (op) { closeModal(); ACT.open(op); return; }
      if (e.target.closest('[data-m=ok]') || e.target.classList.contains('mback')) closeModal();
    };
  });
}

// one form for a new or an existing habit: name, icon, colour and goal (every day by default)
function openHabit(h) {
  const isNew = !h, d = h ? { name: h.name, icon: h.icon || '✓', color: h.color, goal: habitGoal(h) }
    : { name: '', icon: HABIT_ICONS[S.habits.length % 8], color: COLORS[(S.habits.length + 5) % COLORS.length][0], goal: { per: 'day', n: 1 } };
  const nOpts = () => { const max = d.goal.per === 'week' ? 7 : 31; return Array.from({ length: max }, (_, i) => `<option value="${i + 1}"${d.goal.n === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join(''); };
  openModal(`<h3>${isNew ? '新建习惯' : '编辑习惯'}</h3><div class="form one">
<label>名称<input id="hb-name" value="${esc(d.name)}" placeholder="例如：读 20 页书" autocomplete="off"></label>
<div class="lbl">图标<div class="hb-icons" id="hb-icons">${[...new Set([d.icon, ...HABIT_ICONS])].filter(i => !IC[i]).map(i => `<button type="button" data-i="${esc(i)}" class="${i === d.icon ? 'on' : ''}">${esc(i)}</button>`).join('')}</div><details class="hb-more"${IC[d.icon] ? ' open' : ''}><summary>更多图标</summary><input id="hb-isearch" type="search" placeholder="搜索图标" autocomplete="off" aria-label="搜索图标"><div class="ic-scroll" id="hb-ig">${iconGridHtml(d.icon, d.color)}<p class="hint ic-none" hidden>没有匹配的图标。</p></div></details><label class="hb-own">或输入你自己的 <input id="hb-icon" value="${esc(d.icon)}" maxlength="8" autocomplete="off"></label></div>
<div class="lbl">颜色<div class="sw">${COLORS.map(([c, n]) => `<button type="button" style="--c:${c}" class="${c === d.color ? 'on' : ''}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}<input type="color" id="hb-cust" value="${/^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#4772fa'}" title="自定义颜色"></div></div>
<div class="lbl">目标<div class="seg full" id="hb-per">${HABIT_PER.map(([k, n]) => `<button type="button" data-per="${k}" class="${d.goal.per === k ? 'on' : ''}">${n}</button>`).join('')}</div><div class="hb-n" id="hb-n"></div></div></div>
<div class="mact">${isNew ? '' : '<button class="danger" data-m="del">删除</button>'}<span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="save">保存</button></div>`, m => {
    const paintGoal = () => {
      const g = d.goal, box = $('#hb-n', m);
      box.innerHTML = g.per === 'day' ? '<span class="hint">每天打卡一次即可延续连续记录。</span>' : `<span>目标：每${g.per === 'week' ? '周' : '月'}</span><select id="hb-nsel">${nOpts()}</select><span>次</span><span class="hint">达到目标后，该${g.per === 'week' ? '周' : '月'}计入连续记录。</span>`;
      $$('#hb-per button', m).forEach(b => b.classList.toggle('on', b.dataset.per === g.per));
    };
    paintGoal(); $('#hb-name', m).focus();
    const pickIcon = i => { d.icon = i; $('#hb-icon', m).value = i; $$('#hb-icons button, #hb-ig button', m).forEach(b => b.classList.toggle('on', b.dataset.i === i)); };
    m.oninput = e => { if (e.target.id === 'hb-isearch') iconFilter($('#hb-ig', m), e.target.value); else if (e.target.id === 'hb-icon') { const v = e.target.value.trim(); if (v) pickIcon(v); } };
    m.onchange = e => {
      if (e.target.id === 'hb-cust') { d.color = e.target.value; $$('.sw button', m).forEach(x => x.classList.remove('on')); }
      else if (e.target.id === 'hb-nsel') { d.goal.n = +e.target.value; paintGoal(); }
    };
    m.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.target.id === 'hb-name') { e.preventDefault(); $('[data-m=save]', m).click(); } };
    m.onclick = async e => {
      const b = e.target.closest('button');
      if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.i != null) pickIcon(b.dataset.i);
      else if (b.dataset.c) { d.color = b.dataset.c; $$('.sw button', m).forEach(x => x.classList.toggle('on', x === b)); }
      else if (b.dataset.per) { d.goal.per = b.dataset.per; d.goal.n = d.goal.per === 'day' ? 1 : Math.min(d.goal.n, d.goal.per === 'week' ? 7 : 31); paintGoal(); }
      else if (b.dataset.m === 'no') closeModal();
      else if (b.dataset.m === 'save') {
        d.name = $('#hb-name', m).value.trim(); d.icon = ($('#hb-icon', m).value.trim() || d.icon || '✓');
        if (!d.name) { toast('请填写习惯名称'); $('#hb-name', m).focus(); return; }
        const goal = { per: d.goal.per, n: d.goal.per === 'day' ? 1 : d.goal.n };
        if (isNew) S.habits.push({ id: uid(), name: d.name, icon: d.icon, color: d.color, goal, created: todayStr(), log: {} });
        else Object.assign(h, { name: d.name, icon: d.icon, color: d.color, goal });
        save(); closeModal(); sfx('add'); renderMain();
      } else if (b.dataset.m === 'del') {
        closeModal();
        if (await askConfirm(`删除“${h.name}”及其历史记录？`)) { S.habits = S.habits.filter(x => x !== h); save(); renderMain(); } else openHabit(h);
      }
    };
  }, 'wide');
}

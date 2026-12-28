/* OpenTick layout: resizable + hideable panels, folding sidebar sections, reorderable lists and view tabs.
   Everything here is per device (S.settings.ui / S.settings.gantt) and never synced. */

// One entry per drag handle (`data-rs="<key>"`). `dir` is +1 when the handle sits on the right edge of the thing it resizes.
const UIC = {
  side: { store: () => S.settings.ui, key: 'sideW', cssv: '--sw-u', min: 220, max: 520, dir: 1, def: 300, target: () => document.documentElement, limit: () => zvw() - (S.settings.ui.detail ? S.settings.ui.detailW : 0) - 360 },
  detail: { store: () => S.settings.ui, key: 'detailW', cssv: '--dw-u', min: 300, max: 760, dir: -1, def: 380, target: () => document.documentElement, limit: () => zvw() - (S.settings.ui.side ? S.settings.ui.sideW : 0) - 360 },
  tray: { store: () => S.settings.ui, key: 'trayW', cssv: '--trw', min: 170, max: 460, dir: -1, def: 236, target: () => document.documentElement },
  gtray: { store: () => S.settings.gantt, key: 'trayW', cssv: '--gtw', min: 170, max: 460, dir: -1, def: 220, target: () => document.documentElement },
  gname: { store: () => S.settings.gantt, key: 'nameW', cssv: '--gn', min: 170, max: 760, dir: 1, def: 290, target: () => $('.gt-wrap') || document.documentElement, live: w => { const i = $('.gt-in'); if (i && i.dataset.w) i.style.width = `calc(${w}px + ${i.dataset.w}px)`; } },
};
const narrow = n => (typeof window !== 'undefined' ? window.innerWidth / (typeof Z !== 'undefined' ? Z.z : 1) : 1800) <= n;

// a phone turned sideways whose screen is wider than the phone layout's 820 px (844, 915, 932 px …) but only 320-430 px high: the sidebar would take a third of it, so it becomes the drawer
// (the menu button, as when it is hidden) and the navigation is the rail at the left (landscape.css). A touch screen only: a short computer window keeps its sidebar.
function phoneLandscapeWide() {
  try { return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width:821px) and (max-width:1100px) and (max-height:520px) and (orientation:landscape) and (pointer:coarse)').matches; } catch (e) { return false; }
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  let plw = null;
  const plwCheck = () => { try { const now = phoneLandscapeWide(); if (plw !== null && now !== plw && typeof S !== 'undefined' && S && S.settings && S.settings.ui && typeof uiApply === 'function') { uiApply(); if (typeof renderSide === 'function') renderSide(); } plw = now; } catch (e) { /* the page is not ready yet */ } };
  window.addEventListener('resize', plwCheck); window.addEventListener('orientationchange', () => setTimeout(plwCheck, 150)); setTimeout(() => { plw = phoneLandscapeWide(); }, 0);
}
function uiApply() {
  const u = S.settings.ui, g = S.settings.gantt, st = document.documentElement.style, b = document.body.classList;
  if (st && st.setProperty) {
    st.setProperty('--sw-u', u.sideW + 'px'); st.setProperty('--dw-u', u.detailW + 'px'); st.setProperty('--trw', u.trayW + 'px'); st.setProperty('--gtw', g.trayW + 'px');
  }
  b.toggle('shide', !u.side || phoneLandscapeWide()); b.toggle('dhide', !u.detail); b.toggle('compact', u.density === 'compact'); b.toggle('roomy', u.density === 'roomy'); b.toggle('dauto', !!(u.autoDetail && !U.sel));
  if (typeof plookApply === 'function') plookApply(); // a theme's panel widths only while the person has not resized them
}
function uiInit() {
  const app = $('#app'); if (!app || !app.appendChild) return; // (the test harness has no real DOM)
  for (const [id, k, label] of [['rs-side', 'side', '侧边栏'], ['rs-detail', 'detail', '详情面板']]) {
    const d = document.createElement('div');
    d.className = 'rs'; d.id = id; d.dataset.rs = k; d.tabIndex = 0; d.title = '拖动调整大小 · 双击重置';
    d.setAttribute('role', 'separator'); d.setAttribute('aria-orientation', 'vertical'); d.setAttribute('aria-label', '调整' + label + '大小');
    app.appendChild(d);
  }
  const dk = document.createElement('div'); dk.id = 'dock'; dk.innerHTML = '<div id="clock" role="button" tabindex="0" data-act="page" data-page="zones"></div><div id="dsync"></div>'; document.body.appendChild(dk);
  uiApply(); clockPaint(); paintDock();
}

/* ---------- status dock: sync cloud + "Saved" note + clock ----------
   One small strip in the least intrusive spot: the foot of the sidebar, or a faint corner pill when the sidebar is hidden
   or on a phone. The cloud shows whether sync is off / idle / working / has a problem, and a quick "Saved" appears
   whenever a change has been written. Click the cloud to sync now (or to set sync up when it is off). */
const DOCK = { saved: 0, timer: 0, pending: false };
// the small "Saving… / Saved" note: in the dock, and beside the title of the task or note being edited ([data-sv])
function svPaint(txt, ok) { $$('[data-sv]').forEach(el => { el.textContent = txt; el.classList.toggle('ok', !!ok); el.classList.toggle('pend', txt === '保存中…'); }); }
function savePending() { DOCK.pending = true; paintDock(); svPaint('保存中…'); }
function dockSaved(quiet) {
  DOCK.pending = false; if (!quiet) DOCK.saved = Date.now(); paintDock(); svPaint(quiet ? '' : '✓ 已保存', true);
  clearTimeout(DOCK.timer); DOCK.timer = setTimeout(() => { paintDock(); svPaint(''); editedLabels(); }, 1800);
}
// recently edited records get an "Edited" marker for a couple of minutes (rows, cards, blocks, chips, notes); labels say how long ago
function editedPaint() {
  const now = Date.now();
  for (const [id, ts] of EDITED) {
    if (now - ts >= EDIT_SHOW) { EDITED.delete(id); continue; }
    $$(`${['.task', '.card', '.blk', '.chip', '.tri', '.nti'].map(c => `${c}[data-id="${id}"]`).join(',')},.blk[data-sid="${id}"]`).forEach(el => { if (!el.classList.contains('edited')) { el.classList.add('edited'); } });
  }
  editedLabels();
}
function editedSweep() { for (const [id, ts] of EDITED) if (Date.now() - ts >= EDIT_SHOW) { EDITED.delete(id); $$(`[data-id="${id}"].edited,[data-sid="${id}"].edited`).forEach(el => el.classList.remove('edited')); } editedLabels(); }
function editedLabels() {
  const t = getT(U.sel), el = $('#d-ed'); if (el && t) el.innerHTML = editedText(t);
  const n = noteById(U.noteSel), ne = $('#n-when'); if (ne && n) ne.innerHTML = editedText(n, true);
}
const editedText = (o, note) => { const mine = EDITED.has(o.id) && Date.now() - EDITED.get(o.id) < EDIT_SHOW, at = note ? o.updated : o.u; return at ? `<span class="edtag${mine ? ' now' : ''}">${mine ? ic('check', 11) + ' ' : ''}已编辑 ${esc(ago(at))}</span>` : ''; };
function paintDock() {
  const el = document.getElementById ? document.getElementById('dsync') : null; if (!el) return;
  const s = Sync.state, saved = Date.now() - DOCK.saved < 1750; let icon, cls, tip, txt = '';
  if (!Sync.on) { icon = 'cloud'; cls = 'off'; tip = vaultScope('local') ? '同步已关闭 — 全部数据都加密保存在这台设备上。点击设置同步。' : '同步已关闭 — 全部数据都保存在这台设备上。点击设置同步。'; }
  else if (s === 'busy') { icon = 'refresh'; cls = 'busy'; tip = '同步中…'; txt = '同步中…'; }
  else if (s === 'error' || s === 'offline') { icon = 'cloud-off'; cls = 'err'; tip = Sync.msg || '离线'; txt = s === 'offline' ? '离线' : '同步出错'; }
  else { icon = 'cloud-check'; cls = 'ok'; tip = Sync.cfg.last ? '已同步 ' + ago(Sync.cfg.last) + ' — 点击立即同步' : '同步已开启 — 点击立即同步'; }
  if (DOCK.pending && !txt) txt = '保存中…';
  else if (saved && !txt) txt = '已保存';
  if (Sync.on) tip += encTip(); // "· Encrypted end to end"
  const html = `<span class="dtxt${txt ? ' show' : ''}${txt === '已保存' ? ' saved' : ''}${txt === '保存中…' ? ' saving' : ''}" aria-live="polite">${txt === '已保存' ? ic('check', 12) : ''}${esc(txt)}</span><button class="ib dsb ${cls}${vaultOn() ? ' enc' : ''}" data-act="syncdock" title="${esc(tip)}" aria-label="${esc(tip)}">${ic(icon, 18)}${encMark()}</button>`;
  if (el._h !== html) { el._h = html; el.innerHTML = html; }
}

/* ---------- date & time readout ----------
   A small, click-through readout. With the sidebar docked it sits at the foot of the sidebar (where nothing else lives);
   with the sidebar hidden, or on a phone, it becomes a faint pill in the bottom-left corner. Settings -> Clock. */
function clockParts(d = new Date()) {
  const c = S.settings.clock, h = d.getHours();
  const time = (c.h24 ? pad(h) : String(h % 12 || 12)) + ':' + pad(d.getMinutes()) + (c.sec ? ':' + pad(d.getSeconds()) : '');
  return { time, ap: c.h24 ? '' : h < 12 ? '上午' : '下午', date: `${d.getFullYear()}年${MONTHS[d.getMonth()]}${d.getDate()}日 ${FULLDAYS[d.getDay()]}`, short: `${MONTHS[d.getMonth()]}${d.getDate()}日 ${DAYS[d.getDay()]}` };
}
function clockPaint() {
  const el = document.getElementById ? document.getElementById('clock') : null; if (!el) return;
  const on = S.settings.clock.on !== false; el.hidden = !on; if (!on) return;
  const p = clockParts(), html = `<b>${p.time}${p.ap ? `<span>${p.ap}</span>` : ''}</b><small class="cd-l">${p.date}</small><small class="cd-s">${p.short}</small>`;
  if (el._h !== html) { el._h = html; el.innerHTML = html; }
  // the clock is the way in to Time zones: its tip lists the saved places and what time it is there
  let tip = '时区'; try { const z = (S.zones || []).filter(x => tzValid(x.tz)).slice(0, 5); if (z.length) tip += ': ' + z.map(x => `${tzLabel(x)} ${tzFmt(Date.now(), x.tz)}`).join(' · '); } catch (e) { /* the plain tip */ }
  if (el._t !== tip) { el._t = tip; el.title = tip; el.setAttribute('aria-label', tip + '。' + p.time + (p.ap || '') + '，' + p.date); }
}

/* ---------- hide / show ---------- */
function uiToggle(k) {
  const u = S.settings.ui;
  if (k === 'side') {
    if (narrow(820)) { document.body.classList.add('drawer'); return; }
    u.side = !u.side; document.body.classList.remove('drawer');
  } else if (k === 'detail') {
    if (narrow(1100)) { if (U.sel) closeDetail(); return; }
    u.detail = !u.detail;
  } else if (k === 'tray') { U.ttTray = !ttTrayOn(); renderMain(); return; }
  else if (k === 'gtray') { if (narrow(820)) U.gTrayM = !U.gTrayM; else { S.settings.gantt.tray = !S.settings.gantt.tray; save(); } renderMain(); return; }
  save(); uiApply();
  if (!u.detail && U.sel) closeDetail(); // hiding the panel must not pop it back up as an overlay
}
// focus mode: hide both panels, press again to bring back what was visible before
function uiFocus() {
  const u = S.settings.ui;
  if (u.side || u.detail) { U.focusBack = { side: u.side, detail: u.detail }; u.side = false; u.detail = false; }
  else { const b = U.focusBack || { side: true, detail: true }; u.side = b.side; u.detail = b.detail; }
  save(); uiApply();
  if (!u.detail && U.sel) closeDetail();
}

/* ---------- drag handles ---------- */
function uiSetWidth(c, w) {
  const lim = Math.min(c.max, c.limit ? c.limit() : c.max);
  w = Math.round(Math.max(c.min, Math.min(Math.max(c.min, lim), w)));
  const t = c.target(); if (t && t.style && t.style.setProperty) t.style.setProperty(c.cssv, w + 'px');
  if (c.live) c.live(w);
  return w;
}
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('[data-rs]'); if (!h) return;
  const c = UIC[h.dataset.rs]; if (!c) return;
  e.preventDefault(); e.stopPropagation();
  const st = c.store(), x0 = e.clientX, w0 = st[c.key] || c.def; let w = w0;
  h.classList.add('on'); document.body.classList.add('rsing');
  if (h.setPointerCapture) { try { h.setPointerCapture(e.pointerId); } catch (_) { /* synthetic event */ } }
  const mv = ev => { w = uiSetWidth(c, w0 + c.dir * zd(ev.clientX - x0)); };
  const up = () => {
    h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
    h.classList.remove('on'); document.body.classList.remove('rsing');
    if (w !== w0) { st[c.key] = w; save(); }
    U.suppress = Date.now();
  };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
});
document.addEventListener('dblclick', e => {
  const h = e.target.closest && e.target.closest('[data-rs]'); if (!h || !UIC[h.dataset.rs]) return;
  const c = UIC[h.dataset.rs]; c.store()[c.key] = c.def; uiSetWidth(c, c.def); save();
});
document.addEventListener('keydown', e => {
  const h = e.target.closest && e.target.closest('[data-rs]'); if (!h || !UIC[h.dataset.rs]) return;
  const c = UIC[h.dataset.rs], st = c.store();
  const step = (e.shiftKey ? 64 : 16) * (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * c.dir;
  if (e.key === 'Home') { e.preventDefault(); st[c.key] = c.def; uiSetWidth(c, c.def); save(); }
  else if (step) { e.preventDefault(); st[c.key] = uiSetWidth(c, (st[c.key] || c.def) + step); save(); }
});

/* ---------- sidebar: folding sections, view tabs ---------- */
const folded = k => !!S.settings.ui.fold[k];
const pageOrder = () => { const u = S.settings.ui; return u.pageOrder.filter(k => PAGES.some(p => p[0] === k)).concat(PAGES.map(p => p[0]).filter(k => !u.pageOrder.includes(k))); };
function pagesShown() {
  const u = S.settings.ui, order = pageOrder();
  return order.map(k => PAGES.find(p => p[0] === k)).filter(p => !u.hidePages.includes(p[0]) || p[0] === U.page);
}
/* Sections: the groups the sidebar and tab bar show. A view is hidden with its checkbox in Settings → Layout; a section shows while any of its
   views does (and always while you are in it). The built-in sections are SECTIONS; the ones a person (or a pack) made are in S.csections and
   look the same here: [id, name, icon, [id]] with the section's own id as its one page (xsections.js). */
const secsAll = () => (typeof csecEntries === 'function' ? SECTIONS.concat(csecEntries()) : SECTIONS).map(secLooked); // (secedit.js puts the person's own name, icon and colour over each)
const secOf = page => { const s = secsAll().find(x => x[3].includes(page)); return s ? s[0] : null; };
// the name and icon of a view, built in or not: [label, icon]
const viewTab = k => VIEW_TAB[k] || (typeof csecEntries === 'function' ? (csecEntries().find(s => s[0] === k) || []).slice(1, 3) : []);

/* ---------- the order of the buttons ----------
   Everything in the sidebar's button grid and the phone's tab bar is one ordered list of "nav keys": 'sec:<id>' for a section (a built-in one
   or a custom one) and 'pin:<key>' for a pinned view (pins.js). They are mixed freely, so a pin can sit between two sections. The order is a
   layout choice, kept per device in S.settings.ui.navOrder. Until it is first changed (and for anyone coming from an older version) the
   sections follow the old saved page order, with the pins after them. Whatever is missing from the saved list is added, whatever no longer
   exists is dropped: a new section joins after the last section, a new pin goes to the end. */
function navSectionsDefault() {
  const order = pageOrder(), at = s => { const i = Math.min(...s[3].map(k => order.indexOf(k))); return i < 0 ? 1e6 : i; };
  return secsAll().slice().sort((a, b) => at(a) - at(b)); // (stable: sections made later stay in the order they were made)
}
function navKeys() {
  const u = S.settings.ui, secs = navSectionsDefault().map(s => 'sec:' + s[0]), pins = (typeof pinList === 'function' ? pinList() : []).filter(k => typeof pinInfo !== 'function' || pinInfo(k)).map(k => 'pin:' + k);
  const valid = new Set([...secs, ...pins]), out = [], have = new Set();
  for (const k of Array.isArray(u.navOrder) ? u.navOrder : []) if (typeof k === 'string' && valid.has(k) && !have.has(k)) { have.add(k); out.push(k); }
  if (!out.length) return [...secs, ...pins];
  const lastSec = out.map(k => k.startsWith('sec:')).lastIndexOf(true), newSecs = secs.filter(k => !have.has(k));
  out.splice(lastSec + 1, 0, ...newSecs);
  return [...out, ...pins.filter(k => !have.has(k))];
}
const navSecOf = k => (k.startsWith('sec:') ? secsAll().find(s => s[0] === k.slice(4)) || null : null);
function navSave(keys) {
  const u = S.settings.ui; u.navOrder = keys;
  // the old page order is kept in step (it is what older saved layouts and the sections' own order are read from)
  u.pageOrder = keys.filter(k => k.startsWith('sec:')).flatMap(k => (SECTIONS.find(s => s[0] === k.slice(4)) || [, , , []])[3]);
  // and the pinned views keep their own order too (relative to each other), which is what ui.pins holds
  if (Array.isArray(u.pins)) { const po = keys.filter(k => k.startsWith('pin:')).map(k => k.slice(4)); u.pins = [...po.filter(k => u.pins.includes(k)), ...u.pins.filter(k => !po.includes(k))]; }
  save();
}
// is this button showing? a section with every view hidden is not, not even while you are on one of its views (0.11: opening a pinned view of a hidden section used to bring the whole section
// into the sidebar until you went elsewhere); a pin shows while it still means something
const navVisible = k => (k.startsWith('sec:') ? !!navSecOf(k) && viewsOf(k.slice(4), true).length > 0 : typeof pinInfo === 'function' && !!pinInfo(k.slice(4)));
const navShown = () => navKeys().filter(navVisible);
function sectionsAll() { return navKeys().filter(k => k.startsWith('sec:')).map(navSecOf).filter(Boolean); }
// strict: the views the person has not hidden. Without it the page you are on counts too (so its tab does not vanish under you); the sidebar always asks strictly
const viewsOf = (sec, strict) => {
  const s = secsAll().find(x => x[0] === sec), hid = S.settings.ui.hidePages; if (!s) return [];
  const out = s[3].filter(k => !hid.includes(k) || (!strict && k === U.page));
  // the Calendar is one view whose week and day are the old Timetable: it shows unless both of those were hidden (older saved layouts have two switches)
  if (sec === 'calendar') { const rest = out.filter(k => k !== 'timetable'); if (!rest.includes('calendar') && out.includes('timetable')) rest.unshift('calendar'); return rest; }
  return out;
};
const sectionsShown = () => sectionsAll().filter(s => viewsOf(s[0], true).length);
// the view a section opens on: the one you used last in it, else its first
function sectionTarget(sec) {
  const vs = viewsOf(sec), last = (U.secLast || {})[sec];
  return vs.includes(last) || (last === 'timetable' && vs.includes('calendar')) ? last : vs[0] || (secsAll().find(x => x[0] === sec) || [, , , ['tasks']])[3][0];
}
// move one button up (d = -1) or down (d = 1) among the ones that show: hidden sections are stepped over, so a press always changes something you can see
function navMove(key, d) {
  const all = navKeys(), i = all.indexOf(key); if (i < 0) return false;
  let j = i + d; if (j < 0 || j >= all.length) return false;
  if (Math.abs(d) === 1) { while (j >= 0 && j < all.length && !navVisible(all[j])) j += d; if (j < 0 || j >= all.length) return false; }
  all.splice(i, 1); all.splice(j, 0, key); navSave(all); return true;
}
// put `key` where `to` is (drag and drop: it takes the place of the one it lands on)
function navReorder(key, to) {
  const all = navKeys(), i = all.indexOf(key), j = all.indexOf(to); if (i < 0 || j < 0 || i === j) return false;
  all.splice(i, 1); all.splice(j, 0, key); navSave(all); return true;
}
const uiMoveSection = (sec, d) => navMove('sec:' + sec, d);
// Settings → Appearance: how much space the interface leaves around things, and whether the details panel waits for a task
function densitySetting() {
  const u = S.settings.ui;
  return `<div class="a11y-r"><span><b>间距</b><small>宽松让清单、菜单和面板更有呼吸感；紧凑能在屏幕上显示更多内容。</small></span><select data-pf="ui.density">${opts([['roomy', '宽松'], ['standard', '标准'], ['compact', '紧凑']], u.density)}</select></div>`
    + `<label class="a11y-r tg"><span><b>仅在选中任务时显示详情面板</b><small>其余时间让主视图占满整个宽度。</small></span><input type="checkbox" data-pf="ui.autoDetail"${u.autoDetail ? ' checked' : ''}></label>`;
}
// the page grid shows two rows of four; the rest sit behind "More" (the page you are on is always shown)
const pagesMoreBtn = () => '';
// one button of the grid or the tab bar: a section or a pinned view (where = 'side' or 'bar')
function navButtonHtml(key, where) {
  if (key.startsWith('pin:')) { const p = pinInfo(key.slice(4)); return p ? pinButtonHtml(p, where) : ''; }
  const s = navSecOf(key); if (!s) return '';
  const [k, n, i] = s, on = secOf(U.page) === k && !pinActive(), ico = (typeof iconAny === 'function' ? iconAny : (x, z) => ic(x, z));
  const col = s.color ? ` style="--sc:${s.color}"` : '', sc = s.color ? ' sc' : ''; // a colour the person gave the section's icon
  return where === 'bar'
    ? `<button class="${on ? 'on' : ''}${sc}"${col} data-act="page" data-page="${esc(sectionTarget(k))}" data-sec="${esc(k)}" data-nk="${esc(key)}">${ico(i, 22)}<small>${esc(n)}</small></button>`
    : `<button class="pg${on ? ' on' : ''}${sc}"${col} data-act="page" data-page="${esc(sectionTarget(k))}" data-sec="${esc(k)}" data-nk="${esc(key)}" title="${esc(n)} — 拖动重新排序" draggable="true">${ico(i, 20)}<small>${esc(n)}</small></button>`;
}
// The phone's tab bar has room for six sections and More. Statistics (the seventh) is opened from More (the full menu) and More lights up while you are in it: nothing
// slides into or out of the bar as you move around (0.11). Pin Statistics (right-click / press and hold its tab) to keep it in the bar.
const navBarSkips = k => k === 'sec:stats';
const navMoreOn = () => ['stats', 'history'].includes(U.page) && !pinActive();
const navHtml = where => navShown().filter(k => where !== 'bar' || !navBarSkips(k)).map(k => navButtonHtml(k, where)).join('');
// Settings → Layout: every button in the order it has, each with the arrows that move it; sections also list their views
function uiSidebarSettings() {
  const u = S.settings.ui, keys = navKeys().filter(navVisible), arrows = (k, label, i) => `<span><button class="ib sm" data-navmv="${esc(k)}" data-d="-1"${i ? '' : ' disabled'} title="上移" aria-label="将${esc(label)}上移">${ic('up', 14)}</button><button class="ib sm" data-navmv="${esc(k)}" data-d="1"${i < keys.length - 1 ? '' : ' disabled'} title="下移" aria-label="将${esc(label)}下移">${ic('down', 14)}</button></span>`;
  const ico = (x, z) => (typeof iconAny === 'function' ? iconAny(x, z) : ic(x, z));
  const row = (k, i) => {
    if (k.startsWith('pin:')) { const p = pinInfo(k.slice(4)); return `<div class="vsec pinsec"><div class="vrow vsh"><b class="pinrow">${ic('pin', 14)} ${ico(p.icon, 15)} ${esc(p.tip)}</b><span class="pinact">${arrows(k, p.label, i)}<button class="ib sm" data-pinrm="${esc(k.slice(4))}" title="取消固定" aria-label="取消固定${esc(p.label)}">${ic('x', 14)}</button></span></div></div>`; }
    const s = navSecOf(k), id = s[0];
    return `<div class="vsec"><div class="vrow vsh"><b${s.color ? ` style="--sc:${s.color}" class="sc"` : ''}>${ico(s[2], 16)} ${esc(s[1])}</b><span><button class="ib sm${U.secEdit === id ? ' on' : ''}" data-seclook="${esc(id)}" title="重命名、图标和颜色" aria-label="重命名或调整${esc(s[1])}的样式">${ic('pencil', 14)}</button>${arrows(k, s[1], i)}</span></div>${U.secEdit === id ? secLookHtml(s) : ''}${s[3].length > 1 || s[3][0] !== id ? s[3].filter(v => v !== 'timetable').map(v => `<div class="vrow vsub"><label><input type="checkbox" data-pg="${esc(v)}"${(v === 'calendar' ? u.hidePages.includes('calendar') && u.hidePages.includes('timetable') : u.hidePages.includes(v)) ? '' : ' checked'}> ${ico(viewTab(v)[1], 15)} ${esc(viewTab(v)[0])}</label></div>`).join('') : `<div class="vrow vsub"><label><input type="checkbox" data-pg="${esc(s[3][0])}"${u.hidePages.includes(s[3][0]) ? '' : ' checked'}> 在侧边栏中显示</label></div>`}</div>`;
  };
  // a section that is hidden is not in the list above, so it is offered here to be brought back
  const hidden = navKeys().filter(k => k.startsWith('sec:') && !navVisible(k)).map(navSecOf).filter(Boolean);
  return `<div class="vlist navlist pinlist">${keys.map(row).join('')}</div>${hidden.length ? `<div class="vlist"><div class="vsec"><div class="vrow vsh"><b>已隐藏</b></div>${hidden.map(s => `<div class="vrow vsub"><label><input type="checkbox" data-showsec="${esc(s[0])}"> ${ico(s[2], 15)} ${esc(s[1])}</label></div>`).join('')}</div></div>` : ''}<p class="hint">相关视图共用一个入口：任务包含清单、看板、矩阵和时间线；日历包含月、周、3天、日和议程，以及倒计时和时区。取消勾选即可隐藏某个视图的标签。用箭头移动按钮，或在侧边栏中拖动：固定视图和分区可以任意混合排序。</p>${typeof xsNew === 'function' ? `<div class="vadd"><button type="button" class="btn sm" data-m="xsnew">${ic('plus', 13)} 添加分区…</button><small class="hint">创建你自己的分区：书籍、食谱、支出……或添加别人分享的分区（设置 → 分区与扩展包）。</small></div>` : ''}${typeof pinSettingsHtml === 'function' ? pinSettingsHtml() : ''}`;
}
function uiMovePage(k, d) {
  const u = S.settings.ui, order = pageOrder();
  const i = order.indexOf(k), j = i + d; if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]]; u.pageOrder = order; u.navOrder = []; save(); // a page order set by hand wins over a saved button order
}

/* ---------- reorder: lists in the sidebar, view tabs, and dropping a task on a sidebar entry ---------- */
document.addEventListener('dragstart', e => {
  const l = e.target.closest && e.target.closest('.navrow[data-lid]');
  if (l) { U.ldrag = l.dataset.lid; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'list:' + U.ldrag); l.classList.add('drag'); return; }
  const p = e.target.closest && e.target.closest('.pg[data-nk]'); // a section or a pinned view: they are reordered together
  if (p) { U.pdrag = p.dataset.nk; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'nav:' + U.pdrag); p.classList.add('drag'); }
});
document.addEventListener('dragover', e => {
  const t = e.target.closest && e.target.closest('.navrow[data-lid],.pg[data-nk],.sech[data-k="lists"]');
  if (U.ldrag && t && (t.dataset.lid || t.dataset.k)) { // a list over a list: top / bottom edge = reorder next to it, middle = move inside it
    const bad = new Set([U.ldrag, ...listDescendants(U.ldrag)]); if (t.dataset.lid && bad.has(t.dataset.lid)) return;
    e.preventDefault(); $$('.over,.dz-b,.dz-a,.dz-in').forEach(x => x.classList.remove('over', 'dz-b', 'dz-a', 'dz-in'));
    if (t.dataset.lid) { const r = t.getBoundingClientRect(), y = (zc(e.clientY) - r.top) / r.height; t.classList.add(y < 0.28 ? 'dz-b' : y > 0.72 ? 'dz-a' : 'dz-in'); } else t.classList.add('over');
  } else if (t && U.pdrag && t.dataset.nk) { e.preventDefault(); $$('.over').forEach(x => x.classList.remove('over')); t.classList.add('over'); }
});
document.addEventListener('drop', e => {
  if (U.ldrag) {
    const t = e.target.closest('.navrow[data-lid],.sech[data-k="lists"]'), src = S.lists.find(l => l.id === U.ldrag);
    if (t && src) {
      e.preventDefault();
      const bad = new Set([src.id, ...listDescendants(src.id)]);
      if (t.dataset.lid) {
        if (bad.has(t.dataset.lid)) return;
        const dst = S.lists.find(l => l.id === t.dataset.lid), r = t.getBoundingClientRect(), y = (zc(e.clientY) - r.top) / r.height;
        S.lists.splice(S.lists.indexOf(src), 1);
        if (y >= 0.28 && y <= 0.72) { src.parent = dst.id; S.lists.push(src); S.settings.ui.fold['l:' + dst.id] = false; } // inside: last sublist
        else { src.parent = dst.parent || null; S.lists.splice(S.lists.indexOf(dst) + (y > 0.72 ? 1 : 0), 0, src); } // next to it, sharing its parent
      } else { src.parent = null; S.lists.splice(S.lists.indexOf(src), 1); S.lists.push(src); } // dropped on the "Lists" heading: top level
      save(); renderSide();
    }
  } else if (U.pdrag) {
    const t = e.target.closest('.pg[data-nk]');
    if (t && t.dataset.nk !== U.pdrag) { e.preventDefault(); if (navReorder(U.pdrag, t.dataset.nk)) { renderSide(); if (typeof renderTabbar === 'function') renderTabbar(); const b = $('#sbv'); if (b) b.innerHTML = uiSidebarSettings(); } }
  }
});
document.addEventListener('dragend', () => { U.ldrag = U.pdrag = null; });

// a task dropped on the sidebar: onto a list (move it), Inbox, Today, Tomorrow, Completed or Trash
function uiNavDrop(el) {
  const t = getT(U.drag); if (!t) return false;
  const nav = el.dataset.nav;
  if (nav.startsWith('list:')) { if (!S.lists.some(l => l.id === nav.slice(5))) return false; t.listId = nav.slice(5); t.section = null; toast('已移动到“' + listOf(t.listId).name + '”'); }
  else if (nav === 'inbox') { t.listId = 'inbox'; t.section = null; toast('已移动到收件箱'); }
  else if (nav === 'today') { t.due = todayStr(); toast('截止日期已设为今天'); }
  else if (nav === 'tomorrow') { t.due = ymd(addDays(new Date(), 1)); toast('截止日期已设为明天'); }
  else if (nav === 'trash') { t.deleted = Date.now(); if (U.sel === t.id) U.sel = null; toast('已移动到回收站'); }
  else if (nav === 'done') { if (t.status === 'open') toggleDone(t); }
  else return false;
  save(); refresh(); return true;
}

/* ---------- command palette (Ctrl+Shift+P), shortcut help (?), compact density, print ---------- */
function uiCompact(on) { const u = S.settings.ui; u.density = (on == null ? u.density !== 'compact' : on) ? 'compact' : 'roomy'; u.compact = u.density === 'compact'; save(); uiApply(); }
function paletteItems(q, all) {
  const go = (label, hint, run) => ({ label, hint, run });
  const out = [
    ...PAGES.map(([k, n]) => go('前往' + n, 'View', () => { U.page = k; U.sel = null; render(); })),
    ...(typeof csecEntries === 'function' ? csecEntries().map(([k, n]) => go('前往' + n, 'Section', () => { U.page = k; U.sel = null; render(); })) : []),
    ...(typeof pinHere === 'function' && pinHere() ? [go(pinList().includes(pinHere()) ? '从' + pinWhere() + '取消固定此视图' : '将此视图固定到' + pinWhere(), 'View', () => pinToggle(pinHere()))] : []),
    ...SMART.map(([k, n]) => go('打开' + n, 'List', () => setNav(k))),
    ...S.lists.filter(l => l.id !== 'inbox').map(l => go('打开清单：' + listLabel(l.id), 'List', () => setNav('list:' + l.id))),
    ...S.projects.map(p => go('打开项目：' + p.name, 'Project', () => setNav('project:' + p.id))),
    go('从其他应用导入…', 'Action', () => openImport()), go('用代码添加扩展包…', 'Packs', () => packCodeOpen('')), go('浏览扩展包库…', 'Packs', () => packLibraryOpen()), go('从文本批量添加…', 'Action', () => tbOpen()), go('新建清单…', 'Action', () => openListForm(null, '')), go('新建项目…', 'Action', () => openProjectForm(null)),
    go('打开已完成', 'List', () => setNav('done')), go('打开回收站', 'List', () => setNav('trash')),
    go('显示/隐藏侧边栏', '[', () => uiToggle('side')), go('显示/隐藏任务详情', ']', () => uiToggle('detail')),
    go('专注模式：隐藏两个面板', '\\', uiFocus),
    go('切换紧凑间距', 'Layout', () => { uiCompact(); render(); }),
    ...(typeof xsNew === 'function' ? [go('新建分区…', 'Action', () => { xsNew(); }), go('新建联系人…', 'Action', () => { U.page = 'contacts'; U.sel = null; render(); ctEditForm(null); })] : []),
    go('新建清单…', 'Action', () => ACT.addlist()), go('新建模板…', 'Action', () => TPL_ACT.tpladd()), go('新建笔记', 'Action', () => { U.page = 'notes'; U.sel = null; render(); ACT.noteadd(); }), go('设置…', 'Action', openSettings),
    go('键盘快捷键', '?', openShortcuts), go('帮助与使用指南', 'Help', () => openHelp()), go('关于 OpenTick：版本、许可证、致谢', 'Help', () => openAbout()),
    go('界面大小…', 'Appearance', openSettings), go('背景效果…', 'Appearance', openBgSettings),
    go('时间线：放大', 'Timeline', () => { U.page = 'gantt'; render(); gtZoom(1); }), go('时间线：缩小', 'Timeline', () => { U.page = 'gantt'; render(); gtZoom(-1); }),
    go('时间线：选择表格列…', 'Timeline', () => { U.page = 'gantt'; render(); openGtCols(); }),
    go('时间线：打印 / 保存为 PDF', 'Timeline', () => { U.page = 'gantt'; render(); setTimeout(gtPrint, 100); }), go('时间线：导出…', 'Timeline', () => { U.page = 'gantt'; render(); openGtExport(); }),
    ...themeList().map(t => go('主题：' + t[1], 'Theme', () => { S.settings.theme = t[0]; applyTheme(); save(); })),
  ];
  if (all === true) return out; // every command, unfiltered (a quick button runs one by its name: qbtn.js)
  q = q.toLowerCase().trim();
  const hit = out.filter(i => !q || i.label.toLowerCase().includes(q));
  const tpls = q.length > 0 ? S.templates.filter(x => (x.name + ' ' + x.tags.join(' ')).toLowerCase().includes(q)).slice(0, 6).map(x => go('使用模板：' + (x.name || '未命名'), 'Template', () => tplFill(x.id))) : [];
  const notes = q.length > 1 ? S.notes.filter(n => (noteTitle(n) + ' ' + n.body).toLowerCase().includes(q)).slice(0, 5).map(n => go(noteTitle(n), 'Note', () => openNoteById(n.id))) : [];
  const tasks = q.length > 1 ? S.tasks.filter(t => !t.deleted && !t.log && (t.title || '').toLowerCase().includes(q)).slice(0, 8).map(t => go(t.title, 'Task', () => { setNav(t.listId === 'inbox' ? 'inbox' : 'list:' + t.listId); U.sel = t.id; renderMain(); renderDetail(); })) : [];
  const people = q.length > 1 && typeof ctMatch === 'function' ? S.contacts.filter(c => ctMatch(c, q)).slice(0, 5).map(c => go(c.name, 'Contact', () => { U.page = 'contacts'; U.sel = null; render(); ctProfile(c.id); })) : [];
  return [...hit, ...tpls, ...notes, ...people, ...tasks].slice(0, 14);
}
function openPalette() {
  let sel = 0, items = paletteItems('');
  const HINT_ZH = { View: '视图', Section: '分区', List: '清单', Project: '项目', Action: '操作', Packs: '扩展包', Layout: '布局', Help: '帮助', Appearance: '外观', Timeline: '时间线', Theme: '主题', Template: '模板', Note: '笔记', Task: '任务', Contact: '联系人' };
  const list = () => items.map((i, n) => `<div class="pal-i${n === sel ? ' on' : ''}" data-n="${n}"><span>${esc(i.label)}</span><small>${esc(HINT_ZH[i.hint] || i.hint)}</small></div>`).join('') || '<p class="hint">没有匹配项。</p>';
  const run = n => { const it = items[n]; if (!it) return; closeModal(); it.run(); };
  openModal(`<input id="pal-q" class="pal-q" placeholder="输入命令、视图、清单或任务…" autocomplete="off"><div id="pal-l" class="pal-l">${list()}</div>`, m => {
    const q = $('#pal-q', m), l = $('#pal-l', m), paint = () => { l.innerHTML = list(); const on = $('.pal-i.on', m); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' }); };
    q.focus();
    m.oninput = () => { items = paletteItems(q.value); sel = 0; paint(); };
    m.onkeydown = e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    };
    m.onclick = e => { const i = e.target.closest('.pal-i'); if (i) run(+i.dataset.n); else if (e.target.classList.contains('mback')) closeModal(); };
  }, 'pal');
}
// openShortcuts lives in keys.js
// the command palette (Ctrl/Cmd+Shift+P) and the shortcut list (?) are shortcut-registry actions (keys.js)

// the clock is a button: Enter or Space opens Time zones from the keyboard
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.id === 'clock') { e.preventDefault(); e.target.click(); } });

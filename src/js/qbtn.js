/* Quick buttons (0.10): round buttons that float over every page and do one thing with one tap.
     what they do   add a task (a small box that understands "call mum tomorrow 5pm #home !high", with a list, date, priority and tags preset), start a note, add an entry to one of your
                    sections, start or pause the focus timer, open a section, or run any command from the command palette by its name (so a button can do anything OpenTick can do)
     where          STICKY: stays at a corner of the screen at the distance chosen in Settings → Quick buttons.  FREE: drag it anywhere, any time (Alt + the arrow keys moves it when it
                    has focus); where you left it is remembered on this device only (S.settings.qbPos, which is not synced: screens differ).
     keys           every button is also an action in Settings → Keyboard ("Quick button: …"), so each can have its own key; a hidden button still answers to its key
     off            one switch turns them all off (and their keys), another hides a single button; "Add task" is the one button a new install starts with, and it can be removed
     packs          a pack may declare "buttons" (at most 6; add a task, a note, an entry in ITS OWN sections, the timer, or open a section; never "run a command"). They need one permission,
                    buttons.add_buttons, and live on the pack's record (S.packs[].btn), so they leave with the pack. The person can hide or move each one (S.settings.qb.po).
   S.settings.qb = { on, list: [button], po: { '<packId>:<key>': { on, mode, anchor, ox, oy } } } is synced whole (PREF_SYNC); a button is
     { id, name, icon (one of ours, or an emoji), color ('#rrggbb' or '' = the theme's accent), act, arg, mode: 'sticky' | 'free', anchor: br|bl|tr|tl|bc|tc, ox, oy (px), size: sm|md|lg, on }
   It is only data, and everything arriving from another device or a pack goes through qbClean.
   Function declarations only where migrate() reaches them while core.js is loading (qbNorm and what it calls): they use literals, never the constants below. */

/* ---------- cleaning ---------- */
function qbStr(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
function qbActs(pack) { return pack ? ['task', 'note', 'entry', 'timer', 'go'] : ['task', 'note', 'entry', 'timer', 'go', 'cmd']; }
function qbActName(act) { return ({ task: '添加任务', note: '新笔记', entry: '新条目', timer: '专注计时器', go: '打开分区', cmd: '运行命令' })[act] || '按钮'; }
function qbIcon(v) { const x = String(v == null ? '' : v).trim(); if (/^[a-z][a-z0-9-]{0,23}$/.test(x)) return x; return x && x.length <= 8 && /[^\u0000-\u007f]/.test(x) && !/[<>&"'`]/.test(x) ? x : ''; }
function qbArg(act, a) {
  a = a && typeof a === 'object' && !Array.isArray(a) ? a : {}; const o = {};
  if (act === 'task') {
    if (typeof a.list === 'string' && /^[\w-]{1,40}$/.test(a.list)) o.list = a.list;
    if (a.due === 'today' || a.due === 'tomorrow') o.due = a.due;
    const p = Math.round(Number(a.priority)); if (p >= 1 && p <= 3) o.priority = p;
    const tags = (Array.isArray(a.tags) ? a.tags : []).map(x => String(x == null ? '' : x).toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 30)).filter(Boolean);
    if (tags.length) o.tags = [...new Set(tags)].slice(0, 5);
  } else if (act === 'entry' || act === 'go') { if (typeof a.sec === 'string' && /^[\w-]{1,60}$/.test(a.sec)) o.sec = a.sec; }
  else if (act === 'cmd') { const l = qbStr(a.label, 90); if (l) o.label = l; }
  return o;
}
// one button, or null when it is not usable. pack = true: it comes from a pack (no "run a command", no "on": the person's switch lives in qb.po)
function qbClean(b, pack) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || !qbActs(pack).includes(b.act)) return null;
  const arg = qbArg(b.act, b.arg); if (((b.act === 'entry' || b.act === 'go') && !arg.sec) || (b.act === 'cmd' && !arg.label)) return null;
  const num = (v, d, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const o = {
    id: String(b.id == null ? '' : b.id).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24), name: qbStr(b.name, 40) || qbActName(b.act), icon: qbIcon(b.icon),
    color: typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color.toLowerCase() : '', act: b.act, arg,
    mode: b.mode === 'free' ? 'free' : 'sticky', anchor: ['br', 'bl', 'tr', 'tl', 'bc', 'tc'].includes(b.anchor) ? b.anchor : 'br', ox: num(b.ox, 18, 0, 600), oy: num(b.oy, 18, 0, 600), size: ['sm', 'md', 'lg'].includes(b.size) ? b.size : 'md',
  };
  if (!pack) o.on = b.on !== false;
  return o;
}
function qbDefault() { return { on: true, list: [{ id: 'add', name: '添加任务', icon: 'plus', color: '', act: 'task', arg: {}, mode: 'sticky', anchor: 'br', ox: 18, oy: 18, size: 'md', on: true }], po: {} }; }
// the person's choices about the buttons of packs: { '<packId>:<key>': { on: false, mode, anchor, ox, oy } }
function qbPoNorm(po) {
  const out = {}; if (!po || typeof po !== 'object' || Array.isArray(po)) return out;
  for (const k of Object.keys(po).slice(0, 60)) {
    const x = po[k]; if (!/^[a-z0-9-]{1,40}:[a-z0-9-]{1,24}$/.test(k) || !x || typeof x !== 'object' || Array.isArray(x)) continue; const o = {};
    if (x.on === false) o.on = false;
    if (x.mode === 'free' || x.mode === 'sticky') o.mode = x.mode;
    if (['br', 'bl', 'tr', 'tl', 'bc', 'tc'].includes(x.anchor)) o.anchor = x.anchor;
    for (const n of ['ox', 'oy']) { const v = Math.round(Number(x[n])); if (Number.isFinite(v)) o[n] = Math.min(600, Math.max(0, v)); }
    if (Object.keys(o).length) out[k] = o;
  }
  return out;
}
// the whole setting. Anything that is not an object gives the factory one (the "Add task" button); an object with an empty list means "none" and stays so.
function qbNorm(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) return qbDefault();
  const list = [], used = {};
  for (const b of (Array.isArray(q.list) ? q.list : qbDefault().list).slice(0, 12)) {
    const c = qbClean(b, false); if (!c) continue;
    let id = c.id || 'b' + (list.length + 1); while (used[id]) id = id.slice(0, 20) + '-' + (list.length + 1); used[id] = 1; c.id = id; list.push(c);
  }
  return { on: q.on !== false, list, po: qbPoNorm(q.po) };
}
// where free buttons were left on THIS device, as fractions of the room they can move in (so a resized window keeps them on screen)
function qbPosNorm(p) {
  const out = {}; if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  for (const k of Object.keys(p).slice(0, 60)) {
    const v = p[k]; if (!/^(?:[a-z0-9-]{1,24}|[a-z0-9-]{1,40}:[a-z0-9-]{1,24})$/.test(k) || !v || typeof v !== 'object') continue;
    const x = Number(v.x), y = Number(v.y); if (Number.isFinite(x) && Number.isFinite(y)) out[k] = { x: Math.round(Math.min(1, Math.max(0, x)) * 10000) / 10000, y: Math.round(Math.min(1, Math.max(0, y)) * 10000) / 10000 };
  }
  return out;
}

/* ---------- the buttons of a pack (packs.js and packstate.js call these) ---------- */
function qbPackRead(raw, pack, warn) {
  const out = []; if (raw == null) return out;
  if (!Array.isArray(raw)) { warn.push('“buttons”应为列表，因此已被忽略。'); return out; }
  if (raw.length > 6) warn.push('仅读取了前 6 个按钮。');
  const secKeys = (pack.sections || []).map(s => s.key), used = {};
  for (const x of raw.slice(0, 6)) {
    if (!x || typeof x !== 'object') continue; const nm = pkS(x.name, 30) || '一个按钮';
    if (x.act === 'cmd') { warn.push(`按钮“${nm}”请求按名称运行命令。只有你能设置它，因此已被排除。`); continue; }
    const c = qbClean({ ...x, id: x.key }, true);
    if (!c) { warn.push(`按钮“${nm}”不可用（它需要一个操作：${qbActs(true).join(', ')}；“entry”和“go”还需要指定分区），因此已被排除。`); continue; }
    if (!c.id) c.id = 'b' + (out.length + 1); if (used[c.id]) { warn.push(`两个按钮都名为“${c.id}”；第二个已被排除。`); continue; } used[c.id] = 1;
    if (c.act === 'entry' && !secKeys.includes(c.arg.sec)) { warn.push(`按钮“${nm}”要添加到此扩展包没有的分区（“${c.arg.sec}”），因此已被排除。`); continue; }
    out.push(c);
  }
  if (out.length) { // the install screen asks for the one permission it needs, whether or not the pack wrote that request itself
    const p = pack.permissions || { sections: [] };
    let sec = p.sections.find(s => s.id === 'buttons'); if (!sec) { sec = { id: 'buttons', reason: '', capabilities: [] }; p.sections.push(sec); }
    if (!sec.capabilities.some(c => c.id === 'add_buttons')) sec.capabilities.push({ id: 'add_buttons', scope: {}, required: false, reason: '显示此扩展包添加的快捷按钮。' });
    pack.permissions = p;
  }
  return out;
}
function qbPackNorm(list) {
  const out = [], used = {};
  for (const x of (Array.isArray(list) ? list : []).slice(0, 6)) { const c = qbClean(x, true); if (!c || !c.id || used[c.id]) continue; used[c.id] = 1; out.push(c); }
  return out;
}
const qbPackExt = pack => qbPackNorm(pack.buttons);
const qbInstall = pack => ((pack.buttons || []).length ? { extra: [`${pack.buttons.length} 个快捷按钮`] } : {});
function qbRows(pack) {
  return (pack.buttons || []).map(b => `<div class="pk-i" style="--c:var(--acc)"><span>${qbIconHtml(b, 18)}</span><b>${esc(b.name)}</b><small>${b.mode === 'free' ? '自由' : '固定'}快捷按钮：${esc(qbActName(b.act))}</small></div>`).join('');
}
function qbPlan(pack) {
  const old = (typeof pksRec === 'function' && (pksRec(pack.id) || {}).btn) || [], now = pack.buttons || [], out = [];
  for (const b of now) if (!old.some(o => o.id === b.id)) out.push(`新快捷按钮：“${b.name}”`);
  for (const o of old) if (!now.some(b => b.id === o.id)) out.push(`快捷按钮“${o.name}”已不在此版本中`);
  return out;
}
// "Remove and delete its data" also forgets what the person chose about its buttons
function qbPurge(packId) {
  const q = qbNorm(S.settings.qb), p = qbPosNorm(S.settings.qbPos); let hit = false;
  for (const k of Object.keys(q.po)) if (k.startsWith(packId + ':')) { delete q.po[k]; hit = true; }
  for (const k of Object.keys(p)) if (k.startsWith(packId + ':')) { delete p[k]; hit = true; }
  if (hit) { S.settings.qb = q; S.settings.qbPos = p; }
}
if (typeof pkRegisterTarget === 'function' && typeof pkaCap === 'function') pkRegisterTarget({ id: 'buttons', name: '快捷按钮', caps: {
  add_buttons: pkaCap('modify', '添加快捷按钮', () => '在你的屏幕上显示它自己的圆形按钮。按钮只做其标签所说的事情（添加任务、新建笔记或在扩展包自己的某个分区中新建条目、启动专注计时器、打开分区），且仅在你按下时执行。你可以在“设置 → 快捷按钮”中隐藏或移动每个按钮。'),
} });

/* ---------- what is on show ---------- */
const QB_PX = { sm: 40, md: 52, lg: 64 }, QB_ANCHORS = [['br', '右下'], ['bl', '左下'], ['bc', '底部中央'], ['tr', '右上'], ['tl', '左上'], ['tc', '顶部中央']];
const QB_ICON = { task: 'plus', note: 'notes', entry: 'plus', timer: 'timer', go: 'layers', cmd: 'terminal' };
const QB = { sig: '', drag: 0 };
// every button that could be drawn: the person's own, then those of each installed pack (withDenied: also those whose permission is not given, for the settings list)
function qbItems(withDenied) {
  const q = qbNorm(S.settings && S.settings.qb), out = q.list.map(b => ({ b, key: b.id, owner: null }));
  for (const r of S.packs || []) {
    if (!Array.isArray(r.btn) || !r.btn.length || r.state !== 'installed') continue;
    const ok = typeof pkCan === 'function' && pkCan(r.packId, 'buttons', 'add_buttons').ok; if (!ok && !withDenied) continue;
    for (const b of r.btn) { const key = r.packId + ':' + b.id, o = q.po[key] || {}; out.push({ b: { ...b, ...o, on: o.on !== false }, key, owner: { packId: r.packId, name: r.name }, denied: !ok }); }
  }
  return out;
}
function qbSection(it, id) {
  const s = it.owner ? (S.csections || []).find(x => x.packId === it.owner.packId && x.pk === id) : (S.csections || []).find(x => x.id === id);
  return s && !(typeof pksHidden === 'function' && pksHidden(s)) ? s : null;
}
const qbBuiltin = id => (typeof secsAll === 'function' ? secsAll() : []).find(x => x[0] === id) || null;
const qbInk = hex => { if (!/^#[0-9a-f]{6}$/i.test(hex)) return ''; const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150 ? '#111111' : '#ffffff'; };
const qbIconHtml = (b, n) => (b.icon && typeof IC === 'object' && IC[b.icon] ? ic(b.icon, n) : b.icon && /[^\u0000-\u007f]/.test(b.icon) ? `<span class="emo" style="font-size:${Math.round(n * 0.9)}px">${esc(b.icon)}</span>` : ic(QB_ICON[b.act] || 'plus', n));
function qbWhat(i) {
  const b = i.b, a = b.arg || {};
  if (b.act === 'task') {
    const bits = []; if (a.list) { const l = (S.lists || []).find(x => x.id === a.list); if (l) bits.push(typeof listLabel === 'function' ? listLabel(l.id) : l.name); }
    if (a.due) bits.push(a.due === 'today' ? '今天截止' : '明天截止'); if (a.priority) bits.push(['', '低', '中', '高'][a.priority] + '优先级'); if (a.tags) bits.push(a.tags.map(t => '#' + t).join(' '));
    return '添加任务' + (bits.length ? ' · ' + bits.join('，') : '');
  }
  if (b.act === 'note') return '新建一篇笔记';
  if (b.act === 'timer') return '开始或暂停专注计时器';
  if (b.act === 'entry') { const s = qbSection(i, a.sec); return s ? '在' + s.name + '中新建条目' : '新条目（该分区不在这里）'; }
  if (b.act === 'go') { const s = qbSection(i, a.sec), n = s ? s.name : (qbBuiltin(a.sec) || [])[1]; return n ? '打开' + n : '打开（该分区不在这里）'; }
  return '运行“' + (a.label || '') + '”';
}
const qbWhere = b => `${b.mode === 'free' ? '自由，可拖动' : '固定'} · ${(QB_ANCHORS.find(x => x[0] === b.anchor) || QB_ANCHORS[0])[1]}`;
function qbPlace(b, p, sz) {
  if (p) return `left:calc((100% - ${sz}px) * ${p.x});top:calc((100% - ${sz}px) * ${p.y})`;
  const a = b.anchor;
  if (a === 'bc' || a === 'tc') return `left:calc(50% - ${sz / 2}px);${a === 'bc' ? 'bottom' : 'top'}:${b.oy}px`;
  return `${a[1] === 'l' ? 'left' : 'right'}:${b.ox}px;${a[0] === 'b' ? 'bottom' : 'top'}:${b.oy}px`;
}
function qbHtml(i, pos) {
  const b = i.b, sz = QB_PX[b.size] || 52, p = b.mode === 'free' ? pos : null, ink = qbInk(b.color), k = typeof skHintKey === 'function' ? skHintKey('qb.' + i.key) : '', title = b.name + (k && typeof skText === 'function' ? ' (' + skText(k) + ')' : '');
  return `<button type="button" class="qbn" data-qb="${esc(i.key)}" data-qm="${b.mode}" data-a="${b.anchor}" data-s="${b.size}"${p ? ' data-fp="1"' : ''} style="${qbPlace(b, p, sz)}${b.color ? `;--qbc:${b.color}${ink ? ';--qbt:' + ink : ''}` : ''}" aria-label="${esc(b.name)}" title="${esc(title)}">${qbIconHtml(b, Math.round(sz * 0.46))}</button>`;
}
// draws the buttons (render() calls this after every page; it does nothing when nothing changed)
function qbPaint() {
  const host = typeof $ === 'function' ? $('#qb') : null; if (!host) return;
  const q = qbNorm(S.settings && S.settings.qb), pos = qbPosNorm(S.settings && S.settings.qbPos), items = q.on ? qbItems().filter(i => i.b.on) : [];
  const html = items.map(i => qbHtml(i, pos[i.key])).join(''), sig = U.page + '|' + html; if (sig === QB.sig) return; QB.sig = sig;
  host.innerHTML = html; if (host.setAttribute) host.setAttribute('data-pg', U.page);
}
function qbSet(q) { // the one way the setting changes
  const n = qbNorm(q), keep = new Set([...n.list.map(b => b.id)]), pos = qbPosNorm(S.settings.qbPos);
  for (const k of Object.keys(pos)) if (!k.includes(':') && !keep.has(k)) delete pos[k];
  S.settings.qb = n; S.settings.qbPos = pos; save(); QB.sig = ''; qbPaint();
}
function qbSetPos(key, x, y) { const p = qbPosNorm(S.settings.qbPos); p[key] = { x, y }; S.settings.qbPos = qbPosNorm(p); save(); }

/* ---------- doing it ---------- */
function qbCtx(a) {
  const base = typeof addCtx === 'function' ? addCtx() : {}, o = { ...base };
  if (a.list && (S.lists || []).some(l => l.id === a.list)) { o.listId = a.list; delete o.due; delete o.tags; }
  if (a.due) o.due = a.due === 'today' ? todayStr() : ymd(addDays(new Date(), 1));
  if (a.priority) o.priority = a.priority;
  if (a.tags) o.tags = [...new Set([...(o.tags || []), ...a.tags])];
  return o;
}
function qbChips(ctx) {
  const c = [];
  if (ctx.listId && ctx.listId !== 'inbox') c.push(ic('list', 12) + ' ' + esc(typeof listLabel === 'function' ? listLabel(ctx.listId) : ctx.listId));
  if (ctx.due) c.push(ic('calendar', 12) + ' ' + esc(ctx.due === todayStr() ? '今天' : ctx.due === ymd(addDays(new Date(), 1)) ? '明天' : ctx.due));
  if (ctx.priority) c.push(ic('flag', 12) + ' ' + ['', '低', '中', '高'][ctx.priority]);
  for (const t of ctx.tags || []) c.push('#' + esc(t));
  return c.map(x => `<span class="qbp-c">${x}</span>`).join('');
}
function qbTask(it) {
  const ctx = qbCtx(it.b.arg || {});
  openModal(`<h3>${esc(it.b.name)}</h3><input id="qb-t" class="qbp-in" type="text" placeholder="需要做什么？例如 Call mum tomorrow 5pm #family !high" autocomplete="off" aria-label="任务"><div class="qbp-ch">${qbChips(ctx)}</div><p class="hint">Enter 添加。Shift + Enter 添加并保持此框打开以便添加下一个。</p><div class="mact"><button data-m="no">关闭</button><button class="pri" data-m="ok">添加</button></div>`, m => {
    const inp = $('#qb-t', m); if (inp && inp.focus) inp.focus();
    const add = keep => {
      const v = inp.value.trim(); if (!v) return; const t = quickAdd(v, ctx); renderSide(); renderMain(); toast('已添加“' + t.title + '”');
      if (keep) { inp.value = ''; inp.focus(); } else closeModal();
    };
    m.onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'qb-t') { e.preventDefault(); add(e.shiftKey); } };
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b) { if (b.dataset.m === 'ok') add(false); else closeModal(); } else if (e.target.classList.contains('mback')) closeModal(); };
  }, 'qbp');
}
// a command of the command palette, found by its name (not a task, note or person the palette also finds)
function qbCommand(label) { return (typeof paletteItems === 'function' ? paletteItems(label, true) : []).find(i => i.label === label && !['Task', 'Note', 'Contact', 'Template', '任务', '笔记', '联系人', '模板'].includes(i.hint)) || null; }
function qbRun(it) {
  const b = it.b, a = b.arg || {}, no = m => toast(m);
  if (b.act === 'task') return qbTask(it);
  if (b.act === 'note') { U.page = 'notes'; U.sel = null; render(); ACT.noteadd(); return; }
  if (b.act === 'timer') { pToggle(); if (U.page === 'focus') renderMain(); toast(P.run ? '专注计时器已开始' : '专注计时器已暂停'); return; }
  if (b.act === 'entry') { const s = qbSection(it, a.sec); if (!s) return no('该分区已不在这里。'); skGoSec(s.id); xsEditEntry(S.csections.find(x => x.id === s.id) || s, null); return; }
  if (b.act === 'go') { const s = qbSection(it, a.sec); if (s) return skGoSec(s.id); if (!qbBuiltin(a.sec)) return no('该分区已不在这里。'); return skGoSec(a.sec); }
  if (b.act === 'cmd') { const c = qbCommand(a.label); if (!c) return no('没有名为“' + a.label + '”的命令。'); if ($('#modal.on')) closeModal(); c.run(); }
}
// the actions Settings → Keyboard lists ("Quick button: …"), one per button
function qbDyn() {
  const q = qbNorm(S.settings && S.settings.qb); if (!q.on) return [];
  return qbItems().map(i => ({ id: 'qb.' + i.key, keys: [], label: '快捷按钮：' + i.b.name + (i.owner ? '（' + i.owner.name + '）' : ''), cat: '快捷按钮', group: '创建', desc: qbWhat(i), run: () => { const n = qbItems().find(x => x.key === i.key); if (n) qbRun(n); } }));
}

/* ---------- dragging a free button ---------- */
let QBD = null;
function qbDown(e) {
  const b = e.target && e.target.closest ? e.target.closest('.qbn[data-qm=free]') : null; if (!b || (e.button || 0) > 0) return;
  const r = b.getBoundingClientRect(); QBD = { el: b, key: b.dataset.qb, sx: e.clientX, sy: e.clientY, l: r.left, t: r.top, w: r.width, h: r.height, moved: false, id: e.pointerId, x: 0, y: 0 };
  try { if (b.setPointerCapture) b.setPointerCapture(e.pointerId); } catch (err) { /* not supported: moving still works */ }
}
function qbMove(e) {
  const d = QBD; if (!d || e.pointerId !== d.id) return; const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
  if (!d.moved) { if (Math.hypot(dx, dy) < 6) return; d.moved = true; d.el.classList.add('drag'); }
  e.preventDefault && e.preventDefault();
  const W = Math.max(0, window.innerWidth - d.w), H = Math.max(0, window.innerHeight - d.h), x = Math.min(W, Math.max(0, d.l + dx)), y = Math.min(H, Math.max(0, d.t + dy));
  d.x = W ? x / W : 0; d.y = H ? y / H : 0; const st = d.el.style; st.left = x + 'px'; st.top = y + 'px'; st.right = 'auto'; st.bottom = 'auto'; st.margin = '0';
}
function qbUp(e) {
  const d = QBD; if (!d || (e && e.pointerId !== d.id)) return; QBD = null;
  try { if (d.el.releasePointerCapture) d.el.releasePointerCapture(d.id); } catch (err) { /* already released */ }
  if (!d.moved) return; QB.drag = Date.now(); d.el.classList.remove('drag'); qbSetPos(d.key, d.x, d.y); QB.sig = ''; qbPaint(); // (the click that ends a drag is ignored)
}
function qbNudge(e) { // Alt + arrows on a focused free button: the keyboard's way of moving it
  const b = e.target && e.target.closest ? e.target.closest('.qbn[data-qm=free]') : null; if (!b || !e.altKey || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return false;
  e.preventDefault(); const r = b.getBoundingClientRect(), st = e.shiftKey ? 48 : 12, W = Math.max(0, window.innerWidth - r.width), H = Math.max(0, window.innerHeight - r.height);
  const x = Math.min(W, Math.max(0, r.left + (e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0))), y = Math.min(H, Math.max(0, r.top + (e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0)));
  const key = b.dataset.qb; qbSetPos(key, W ? x / W : 0, H ? y / H : 0); QB.sig = ''; qbPaint(); const n = $$('#qb .qbn').find(z => z.dataset.qb === key); if (n && n.focus) n.focus(); return true;
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', qbDown); document.addEventListener('pointermove', qbMove); document.addEventListener('pointerup', qbUp); document.addEventListener('pointercancel', qbUp);
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('.qbn[data-qb]') : null; if (!b) return;
    if (Date.now() - QB.drag < 400) { e.preventDefault(); return; }
    const it = qbItems().find(i => i.key === b.dataset.qb); if (it) qbRun(it);
  });
  document.addEventListener('keydown', qbNudge);
  document.addEventListener('change', e => {
    const el = e.target; if (!el || !el.dataset) return;
    if (el.dataset.qbglobal !== undefined) { const q = qbNorm(S.settings.qb); q.on = !!el.checked; qbSet(q); qbRefresh(); return; }
    if (el.dataset.qbon) qbShow(el.dataset.qbon, !!el.checked);
  });
}
function qbShow(key, on) {
  const q = qbNorm(S.settings.qb), b = q.list.find(x => x.id === key);
  if (b) b.on = on; else if (/^[a-z0-9-]+:[a-z0-9-]+$/.test(key)) { const o = { ...(q.po[key] || {}) }; if (on) delete o.on; else o.on = false; if (Object.keys(o).length) q.po[key] = o; else delete q.po[key]; } else return;
  qbSet(q); qbRefresh();
}

/* ---------- Settings → Quick buttons ---------- */
function qbSettingsHtml() {
  const q = qbNorm(S.settings.qb), items = qbItems(true), mine = items.filter(i => !i.owner), theirs = items.filter(i => i.owner);
  const row = i => {
    const b = i.b, k = typeof skHintKey === 'function' ? skHintKey('qb.' + i.key) : '', c = b.color ? ` style="--qbc:${b.color};--qbt:${qbInk(b.color) || '#fff'}"` : '';
    return `<div class="ct-row qb-r${i.denied ? ' qb-off' : ''}"><label class="qb-sw"><input type="checkbox" data-qbon="${esc(i.key)}"${b.on ? ' checked' : ''} aria-label="在屏幕上显示“${esc(b.name)}”"></label><span class="qb-i"${c}>${qbIconHtml(b, 16)}</span>`
      + `<span class="qb-t"><b>${esc(b.name)}</b><small>${esc(qbWhat(i))} · ${esc(qbWhere(b))}${k && typeof skText === 'function' ? ' · 按键 ' + esc(skText(k)) : ''}${i.owner ? ' · 来自 ' + esc(i.owner.name) : ''}${i.denied ? ' · 需要你的许可（分区与扩展包）' : ''}</small></span>`
      + `<button type="button" class="ib" data-m="qbedit" data-id="${esc(i.key)}" aria-label="编辑“${esc(b.name)}”" title="编辑">${ic('pencil', 14)}</button>${i.owner ? '' : `<button type="button" class="ib" data-m="qbdel" data-id="${esc(i.key)}" aria-label="移除“${esc(b.name)}”" title="移除">${ic('trash', 14)}</button>`}</div>`;
  };
  return `<div id="qbsec"><h4 class="mh">快捷按钮</h4><p class="hint">漂浮在每个页面上、轻点一次即可做一件事的圆形按钮：添加任务、新建笔记、添加到你的某个分区、启动计时器，或运行任意命令。<b>固定</b>按钮停留在此处选择的角落；<b>自由</b>按钮可随时拖到任何位置（当它获得焦点时，Alt + 方向键可移动它）。每个按钮都可以在“键盘”中拥有自己的按键。</p>`
    + `<label class="a11y-r tg"><span><b>显示快捷按钮</b><small>关闭此项会隐藏每个按钮并关闭它们的按键。你的按钮会被保留。</small></span><input type="checkbox" data-qbglobal${q.on ? ' checked' : ''}></label>`
    + (mine.length ? `<div class="ct-list">${mine.map(row).join('')}</div>` : '<p class="hint">你没有自己的按钮。</p>')
    + `<div class="ct-acts"><button type="button" class="btn sm" data-m="qbadd"${mine.length >= 12 ? ' disabled' : ''}>${ic('plus', 14)} 添加按钮…</button><button type="button" class="btn sm" data-m="qbreset">恢复默认</button><button type="button" class="btn sm" data-m="qbkeys">${ic('code', 14)} 选择按键…</button></div>`
    + (theirs.length ? `<h4 class="mh">来自扩展包</h4><p class="hint">你安装的扩展包添加的按钮。隐藏或移动其中任何一个；扩展包只能在你允许时显示按钮。</p><div class="ct-list">${theirs.map(row).join('')}</div>` : '') + `</div>`;
}
const qbRefresh = () => { const el = typeof $ === 'function' ? $('#qbsec') : null; if (el && el.parentNode) { const t = document.createElement('div'); t.innerHTML = qbSettingsHtml(); if (t.firstElementChild) el.replaceWith(t.firstElementChild); } };
function qbArgsHtml(act, a, own) {
  if (act === 'task') {
    return `<div class="two"><label>清单<select id="qbe-list">${opts([['', '你所在的清单'], ...(S.lists || []).map(l => [l.id, typeof listLabel === 'function' ? listLabel(l.id) : l.name])], a.list || '')}</select></label>`
      + `<label>截止日期<select id="qbe-due">${opts([['', '按页面所示'], ['today', '今天'], ['tomorrow', '明天']], a.due || '')}</select></label></div>`
      + `<div class="two"><label>优先级<select id="qbe-prio">${opts([[0, '无'], [1, '低'], [2, '中'], [3, '高']], a.priority || 0)}</select></label><label>标签<input id="qbe-tags" value="${esc((a.tags || []).map(t => '#' + t).join(' '))}" placeholder="#家庭 #跑腿" autocomplete="off"></label></div>`;
  }
  if (act === 'entry' || act === 'go') {
    const mine = (S.csections || []).filter(s => !(typeof pksHidden === 'function' && pksHidden(s))).map(s => [s.id, s.name]);
    const all = act === 'go' ? [...(typeof secsAll === 'function' ? secsAll() : []).filter(x => !mine.some(m => m[0] === x[0])).map(x => [x[0], x[1]]), ...mine] : mine;
    return all.length ? `<label>${act === 'entry' ? '分区' : '打开'}<select id="qbe-sec">${opts([['', '选择…'], ...all], a.sec || '')}</select></label>` : '<p class="hint">你还没有分区。请先创建一个（分区与扩展包，或命令面板中的“新分区”）。</p>';
  }
  if (act === 'cmd') {
    const cmds = (typeof paletteItems === 'function' ? paletteItems('', true) : []).filter(i => !['Task', 'Note', 'Contact', 'Template', '任务', '笔记', '联系人', '模板'].includes(i.hint)).map(i => i.label);
    return `<label>命令<input id="qbe-label" list="qbe-cmds" value="${esc(a.label || '')}" placeholder="开始输入命令…" autocomplete="off" spellcheck="false"></label><datalist id="qbe-cmds">${cmds.map(c => `<option value="${esc(c)}">`).join('')}</datalist><p class="hint">命令面板（Ctrl + Shift + P）中的任意条目：其名称与那里列出的完全一致。</p>`;
  }
  return `<p class="hint">${act === 'note' ? '新建一篇笔记并将光标放入其标题。' : '开始或暂停专注计时器。'}</p>`;
}
function qbEditOpen(key, draft) {
  const items = qbItems(true), it = key ? items.find(i => i.key === key) : null; if (key && !it) { openSettings('buttons'); return; }
  const owner = it && it.owner, mine = items.filter(i => !i.owner);
  const d = draft || (it ? { ...it.b, arg: { ...(it.b.arg || {}) } } : { id: '', name: '添加任务', icon: '', color: '', act: 'task', arg: {}, mode: 'sticky', anchor: 'br', ox: 18, oy: Math.min(600, 18 + 62 * mine.filter(i => i.b.anchor === 'br' && i.b.mode === 'sticky').length), size: 'md', on: true });
  const pos = qbPosNorm(S.settings.qbPos)[key || ''], back = () => { closeModal(); openSettings('buttons'); };
  const place = `<div class="two"><label>行为<select id="qbe-mode">${opts([['sticky', '固定：停留在你设置的位置'], ['free', '自由：拖到任何位置']], d.mode)}</select></label><label>角落<select id="qbe-anchor">${opts(QB_ANCHORS, d.anchor)}</select></label></div>`
    + `<div class="two"><label>距侧边 (px)<input id="qbe-ox" type="number" min="0" max="600" value="${d.ox}"></label><label>距边缘 (px)<input id="qbe-oy" type="number" min="0" max="600" value="${d.oy}"></label></div>`
    + `<p class="hint">自由按钮从这里开始，之后可以拖动${pos ? '；它已在此设备上被移动过。' : '。'}</p>${pos ? `<div class="mrow tight"><button type="button" class="btn sm" data-m="qbhome">放回这里</button></div>` : ''}`;
  const own = owner ? `<p class="hint">${ic('package', 13)} 此按钮来自扩展包“${esc(owner.name)}”。你可以隐藏或移动它；扩展包决定它的作用。</p><b>${esc(d.name)}</b> <small>${esc(qbWhat({ b: d, owner }))}</small>`
    : `<label>名称<input id="qbe-name" maxlength="40" value="${esc(d.name)}" autocomplete="off"></label>`
    + `<div class="two"><div class="lbl">图标<div class="mrow tight"><button type="button" class="btn sm" data-m="qbicon" aria-label="选择图标"><span class="qb-i">${qbIconHtml(d, 16)}</span> 选择…</button></div></div>`
    + `<div class="lbl">颜色<div class="mrow tight"><input type="color" id="qbe-col" value="${d.color || '#3b82f6'}" aria-label="颜色"><label class="chkl"><input type="checkbox" id="qbe-colauto"${d.color ? '' : ' checked'}> 与主题匹配</label></div></div></div>`
    + `<label>它的作用<select id="qbe-act">${opts(qbActs(false).map(a => [a, ({ task: '添加任务', note: '新建一篇笔记', entry: '向分区添加条目', timer: '开始或暂停专注计时器', go: '打开分区', cmd: '运行命令（命令面板中的任何内容）' })[a]]), d.act)}</select></label><div id="qbe-args">${qbArgsHtml(d.act, d.arg || {})}</div>`
    + `<label>大小<select id="qbe-size">${opts([['sm', '小'], ['md', '中'], ['lg', '大']], d.size)}</select></label>`;
  const read = () => {
    const g = id => { const e = $('#' + id); return e ? e.value : ''; }, o = { ...d, arg: { ...(d.arg || {}) } };
    o.mode = g('qbe-mode') === 'free' ? 'free' : 'sticky'; o.anchor = g('qbe-anchor') || d.anchor; o.ox = +g('qbe-ox'); o.oy = +g('qbe-oy'); const on = $('#qbe-on'); o.on = on ? !!on.checked : d.on;
    if (owner) return o;
    o.name = g('qbe-name'); o.act = g('qbe-act') || d.act; o.size = g('qbe-size') || d.size; const au = $('#qbe-colauto'); o.color = au && !au.checked ? g('qbe-col') : '';
    if (o.act === 'task') { o.arg = { list: g('qbe-list'), due: g('qbe-due'), priority: +g('qbe-prio'), tags: g('qbe-tags').split(/[\s,]+/).filter(Boolean) }; }
    else if (o.act === 'entry' || o.act === 'go') o.arg = { sec: g('qbe-sec') };
    else if (o.act === 'cmd') o.arg = { label: g('qbe-label').trim() }; else o.arg = {};
    return o;
  };
  openModal(`<h3>${it ? '编辑按钮' : '新按钮'}</h3><div class="form one">${own}<h4 class="mh">位置</h4>${place}<label class="chkl"><input type="checkbox" id="qbe-on"${d.on !== false ? ' checked' : ''}> 在屏幕上显示它</label><p class="hint">它的按键在“设置 → 键盘”（“快捷按钮：…”）中选择。隐藏的按钮仍会响应其按键。</p></div><div class="mact">${owner && ((S.settings.qb && S.settings.qb.po && S.settings.qb.po[key]) || pos) ? '<button data-m="qbpackreset">使用扩展包的选择</button>' : ''}<button data-m="no">取消</button><button class="pri" data-m="ok">保存</button></div>`, m => {
    m.onchange = e => { if (e.target.id === 'qbe-act') { const cur = read(); cur.arg = {}; const a = $('#qbe-args', m); if (a) a.innerHTML = qbArgsHtml(cur.act, cur.arg); } };
    m.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) back(); return; } const a = b.dataset.m;
      if (a === 'no') return back();
      if (a === 'qbicon') { const cur = read(); pickIcon(cur.icon || '', cur.color || 'var(--acc)', '选择图标').then(v => { if (v !== null) cur.icon = v; qbEditOpen(key, cur); }); return; }
      if (a === 'qbhome') { const p = qbPosNorm(S.settings.qbPos); delete p[key]; S.settings.qbPos = p; save(); QB.sig = ''; qbPaint(); return qbEditOpen(key, read()); }
      if (a === 'qbpackreset') { const q = qbNorm(S.settings.qb); delete q.po[key]; const p = qbPosNorm(S.settings.qbPos); delete p[key]; S.settings.qbPos = p; qbSet(q); return back(); }
      if (a === 'ok') {
        const o = read(), q = qbNorm(S.settings.qb);
        if (owner) { const po = { ...(q.po[key] || {}) }; po.mode = o.mode; po.anchor = o.anchor; po.ox = o.ox; po.oy = o.oy; if (o.on) delete po.on; else po.on = false; q.po[key] = po; qbSet(q); return back(); }
        if ((o.act === 'entry' || o.act === 'go') && !o.arg.sec) return toast(o.act === 'entry' ? '选择它应添加到的分区。' : '选择它应打开的分区。');
        if (o.act === 'cmd' && !o.arg.label) return toast('输入命令的名称。');
        if (o.act === 'cmd' && !qbCommand(o.arg.label)) return toast('没有名为“' + o.arg.label + '”的命令。请从列表中选择一个。');
        const c = qbClean(o, false); if (!c) return toast('该按钮不完整。');
        const i = q.list.findIndex(x => x.id === d.id); if (!d.id) c.id = 'b' + Date.now().toString(36).slice(-8); else c.id = d.id;
        if (i < 0) { if (q.list.length >= 12) return toast('按钮上限为 12 个。请先移除一个。'); q.list.push(c); } else q.list[i] = c;
        qbSet(q); return back();
      }
    };
  }, 'qbe');
}
// the Settings window's own clicks (main.js calls this before its own list)
function qbSettingsAct(a, b) {
  if (a === 'qbadd') { closeModal(); qbEditOpen(null); return true; }
  if (a === 'qbedit') { closeModal(); qbEditOpen(b.dataset.id); return true; }
  if (a === 'qbdel') {
    const q = qbNorm(S.settings.qb), i = q.list.findIndex(x => x.id === b.dataset.id); if (i < 0) return true; const gone = q.list[i], was = JSON.parse(JSON.stringify(q));
    q.list.splice(i, 1); qbSet(q); qbRefresh();
    toast(`已移除“${gone.name}”`, { label: '撤销', fn: () => { qbSet(was); qbRefresh(); } }); return true;
  }
  if (a === 'qbreset') { const was = JSON.parse(JSON.stringify(qbNorm(S.settings.qb))); qbSet(qbDefault()); qbRefresh(); toast('已恢复默认按钮', { label: '撤销', fn: () => { qbSet(was); qbRefresh(); } }); return true; }
  if (a === 'qbkeys') { if (typeof prefTab === 'function') { prefTab('keys'); const sq = $('#sk-find'); if (sq) { sq.value = '快捷按钮'; const el = $('#sk-ed'); if (el && typeof skEditorHtml === 'function') el.innerHTML = skEditorHtml('快捷按钮'); } } return true; }
  return false;
}

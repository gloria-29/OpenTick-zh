/* OpenTick more sections for packs (0.11.0, pack format 6): the sections of the app that secnative.js did not offer, in the same table and by the same rules.
     focus      the Focus timer (running or not, mode, time left, the task it is for) and the sessions that were logged: read; start, pause, reset, skip, change the
                lengths, log a session
     calendar   what is on the calendar for the next month, merged from tasks, weekly slots, lessons and countdowns: read only (a calendar event IS one of those, so
                to change it a pack changes the task, slot, lesson or countdown itself)
     stats      numbers for today, the last 7 days, the last 30 days and all time (tasks done, focus minutes, habit check-ins): read only, numbers and nothing else
     history    what happened on this device (the kind of record, what was done, its title and when), newest first: read only; never the contents of a record
     boards     kanban boards: the name, the columns and how many cards each holds; rename a board and move a card to another column
     daysoff    the days off and the cancelled lessons of Classes: read, add, change, remove
     drawings   the drawings made in notes: their name, size and paper; with "read in full" also the picture (SVG) and the strokes; a pack can make and change them
     files      the names, kinds and sizes of attached files and what they are attached to: read only, never the bytes
     tags       the tags in use and their colours: read, add a coloured tag, rename, recolour
     settings   a SHORT allow-list of preferences (theme, time format, week start, date style, spacing, effects, sound, volume): read, change. Never keys, passwords, tokens,
                sync, backup, encryption, library account or diagnostics: those have no adapter, so nothing can name them
   Every field of every section below is a getter (and, where OpenTick really implements it, a setter), exactly like secnative.js: the capabilities a pack can ask
   for are made from that table, so what can be asked for and what really happens cannot drift apart. A section whose records are the app's own state (the timer, the
   settings) has no "records a pack made", so what it lets a pack change is always "any of your records" and is shown as wide.
   Nothing here is a permission: pkApi asks pkCan first, whatever called it. */
const smDay = d => ymd(d);
const smAddDays = (iso, n) => ymd(addDays(new Date(iso + 'T12:00:00'), n));
const smMins = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);

/* ---------- Focus ---------- */
const FOCUS_TIMER = { id: 'timer' };
const fcSessions = () => (Array.isArray(S.pomo) ? S.pomo : []).slice(-200).reverse().map(p => ({ id: 's-' + p.ts, p }));
const fcToday = () => { const td = todayStr(), mine = (Array.isArray(S.pomo) ? S.pomo : []).filter(p => ymd(new Date(p.ts)) === td); return { n: mine.length, min: mine.reduce((a, p) => a + smMins(p.min), 0) }; };
const fcIsTimer = r => r === FOCUS_TIMER;
const fcRefreshPage = () => { if (typeof paintClock === 'function') paintClock(); if (typeof U !== 'undefined' && U.page === 'focus' && typeof renderMain === 'function') renderMain(); };
const fcDur = key => snF(key + '-minutes', key === 'focus' ? '专注时长（分钟）' : key === 'short' ? '短休息（分钟）' : '长休息（分钟）', 'number', r => (fcIsTimer(r) ? S.settings.pomo[key] : undefined),
  { set: (r, v) => { const n = snInt(v, 1, 180); if (!fcIsTimer(r) || n == null) return false; S.settings.pomo[key] = n; if (!P.run && P.mode === key) pSet(key); else fcRefreshPage(); return true; } });
snDef({ id: 'focus', name: '专注计时器', noun: '专注计时器或专注记录', plural: '专注记录', icon: 'timer', page: 'focus', allOnly: true, noDelete: true,
  list: () => [FOCUS_TIMER, ...fcSessions()], label: r => (fcIsTimer(r) ? '专注计时器' : (r.p.min || 0) + ' 分钟 · ' + ymd(new Date(r.p.ts))),
  fields: [
    snF('title', '名称', 'text', r => (fcIsTimer(r) ? '专注计时器' : '专注记录'), { ro: true }),
    snF('state', '计时器状态（ready、running、paused 或 waiting）', 'choice', r => (fcIsTimer(r) ? (P.run ? (pActive() ? 'running' : 'waiting') : P.left < P.total ? 'paused' : 'ready') : undefined), { ro: true }),
    snF('mode', '计时器模式（focus、short 或 long）', 'choice', r => (fcIsTimer(r) ? P.mode : undefined), { set: (r, v) => { if (!fcIsTimer(r) || !['focus', 'short', 'long'].includes(v)) return false; pSet(v); return true; } }),
    snF('seconds-left', '剩余秒数', 'number', r => (fcIsTimer(r) ? Math.max(0, Math.round(P.left)) : undefined), { ro: true }),
    snF('total-seconds', '本阶段时长（秒）', 'number', r => (fcIsTimer(r) ? Math.round(P.total) : undefined), { ro: true }),
    snF('running', '是否运行（是则启动计时器，否则暂停）', 'yes/no', r => (fcIsTimer(r) ? !!P.run : undefined), { set: (r, v) => { if (!fcIsTimer(r) || typeof v !== 'boolean') return false; if (v !== !!P.run) pToggle(); return true; } }),
    snF('command', '命令（reset 或 skip）', 'choice', r => (fcIsTimer(r) ? '' : undefined), { set: (r, v) => { if (!fcIsTimer(r)) return false; if (v === 'reset') { pSet(P.mode); return true; } if (v === 'skip') { pSet(P.mode === 'focus' ? 'short' : 'focus'); return true; } return false; } }),
    snF('task', '所属任务', 'reference', r => { const id = fcIsTimer(r) ? P.task : r.p.task; return id ? 'tasks/' + id : null; }, { set: (r, v) => { if (!fcIsTimer(r)) return false; if (v == null || v === '') { P.task = ''; fcRefreshPage(); return true; } const id = snRefId(v, 'tasks'); if (!id || !getT(id)) return false; P.task = id; fcRefreshPage(); return true; } }),
    fcDur('focus'), fcDur('short'), fcDur('long'),
    snF('sessions-today', '今日专注次数', 'number', r => (fcIsTimer(r) ? fcToday().n : undefined), { ro: true }),
    snF('minutes-today', '今日专注分钟数', 'number', r => (fcIsTimer(r) ? fcToday().min : undefined), { ro: true }),
    snF('minutes', '分钟数（记录一次专注时）', 'number', r => (fcIsTimer(r) ? undefined : smMins(r.p.min)), { set: () => false }), // (given when a session is logged, never changed afterwards: set refuses)
    snF('date', '日期（记录一次专注时）', 'date', r => (fcIsTimer(r) ? undefined : ymd(new Date(r.p.ts))), { set: () => false }),
  ],
  make: d => {
    const min = snInt(d.minutes, 1, 600); if (min == null) snFail('专注记录需要分钟数（1 到 600）。');
    const date = d.date == null || d.date === '' ? todayStr() : snDate(d.date); if (!date) snFail('日期须为 2027-06-30 这样的格式。');
    const task = d.task ? snRefId(d.task, 'tasks') : ''; if (d.task && !(task && getT(task))) snFail('该任务不存在。');
    const ts = date === todayStr() ? Date.now() : new Date(date + 'T12:00:00').getTime(); S.pomo.push({ ts, min, task: task || null, src: 'pack' }); actFocus(min, task || null, ts); fcRefreshPage();
    return { id: 's-' + ts, p: S.pomo[S.pomo.length - 1] };
  },
  remove: r => { if (fcIsTimer(r)) snFail('计时器本身不能移除。'); S.pomo = S.pomo.filter(p => p !== r.p); }, // (used only to take back a session a pack logged)
});

/* ---------- Calendar (read only) ---------- */
// what is on the calendar between two dates (inclusive): tasks that are due, weekly slots, lessons (not the cancelled ones) and countdowns
function cmEvents(from, to) {
  const out = [], cap = 62; let n = 0; const add = (date, code, rec, kind, title, start, end, ref) => out.push({ id: date + '_' + code + '_' + rec.id, date, kind, title: String(title || '').slice(0, 200), start: start || '', end: end || '', ref });
  for (let d = from; d <= to && n < cap; d = smAddDays(d, 1), n++) {
    const dow = new Date(d + 'T12:00:00').getDay();
    for (const t of S.tasks) if (!t.deleted && !t.log && t.status === 'open' && t.due === d) add(d, 't', t, 'task', t.title, validHM(t.time || '') ? t.time : '', '', 'tasks/' + t.id);
    for (const s of S.slots) if ((s.days || []).includes(dow)) add(d, 's', s, 'slot', s.title, s.start, s.end, 'slots/' + s.id);
    if (typeof scDayLessons === 'function') for (const x of scDayLessons(new Date(d + 'T12:00:00'))) { const sub = S.school.find(r => r.k === 'subject' && r.id === x.l.subjectId); add(d, 'l', x.l, 'lesson', sub ? sub.name : '课时', x.p.start, x.p.end, 'lessons/' + x.l.id); }
    for (const c of S.countdowns) if (!c.archived && c.date === d) add(d, 'c', c, 'countdown', c.name, c.time || '', '', 'countdowns/' + c.id);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.start).localeCompare(String(b.start)) || a.title.localeCompare(b.title)).slice(0, 400);
}
snDef({ id: 'calendar', name: '日历', noun: '日历事项', plural: '日历事项', icon: 'calendar', page: 'calendar',
  list: () => { const t = todayStr(); return cmEvents(t, smAddDays(t, 30)); },
  find: id => { const m = /^(\d{4}-\d\d-\d\d)_[tslc]_[\w-]{1,40}$/.exec(String(id || '')); return m ? cmEvents(m[1], m[1]).find(e => e.id === id) || null : null; },
  label: e => e.title + ' · ' + e.date,
  fields: [
    snF('title', '标题', 'text', e => e.title, { ro: true }), snF('date', '日期', 'date', e => e.date, { ro: true }),
    snF('start', '开始时间', 'time', e => e.start, { ro: true }), snF('end', '结束时间', 'time', e => e.end, { ro: true }),
    snF('kind', '类型（task、slot、lesson 或 countdown）', 'choice', e => e.kind, { ro: true }),
    snF('source', '来源', 'reference', e => e.ref, { ro: true }),
  ],
});

/* ---------- Statistics (read only) ---------- */
const stRange = days => { const t = todayStr(), from = days == null ? '' : smAddDays(t, -days); return d => (!from || d >= from) && d <= t; };
function stRec(id) {
  const spans = { today: [0, '今天'], week: [6, '最近 7 天'], month: [29, '最近 30 天'], all: [null, '全部时间'] }, sp = spans[id]; if (!sp) return null;
  const inR = stRange(sp[0]), at = ts => ymd(new Date(ts));
  const live = S.tasks.filter(t => !t.deleted && !t.log), done = live.filter(t => t.status === 'done' && t.doneAt && inR(at(t.doneAt))), td = todayStr();
  const pomo = (Array.isArray(S.pomo) ? S.pomo : []).filter(p => inR(at(p.ts)));
  let checks = 0; for (const h of S.habits) for (const k of Object.keys(h.log || {})) if (inR(k)) checks++;
  return { id, label: sp[1], done: done.length, focusMin: pomo.reduce((a, p) => a + smMins(p.min), 0), focusN: pomo.length, checks, open: live.filter(t => t.status === 'open').length, overdue: live.filter(t => t.status === 'open' && t.due && t.due < td).length };
}
snDef({ id: 'stats', name: '统计', noun: '统计摘要', plural: '统计摘要', icon: 'chart', page: 'stats', allOnly: true, noDelete: true,
  list: () => ['today', 'week', 'month', 'all'].map(stRec), find: id => stRec(String(id)), label: r => r.label,
  fields: [
    snF('title', '时间段', 'text', r => r.label, { ro: true }), snF('tasks-done', '已完成任务数', 'number', r => r.done, { ro: true }),
    snF('tasks-open', '未完成任务数', 'number', r => r.open, { ro: true }), snF('tasks-overdue', '已过期任务数', 'number', r => r.overdue, { ro: true }),
    snF('focus-minutes', '专注分钟数', 'number', r => r.focusMin, { ro: true }), snF('focus-sessions', '专注次数', 'number', r => r.focusN, { ro: true }),
    snF('habit-check-ins', '习惯打卡次数', 'number', r => r.checks, { ro: true }),
  ],
});

/* ---------- History (read only) ---------- */
const hxRecs = () => (Array.isArray(S.history) ? S.history : []).slice(-300).reverse().map((e, i) => ({ id: 'h-' + e.t + '-' + i, e }));
snDef({ id: 'history', name: '历史记录', noun: '历史记录条目', plural: '历史记录条目', icon: 'history', page: 'history', allOnly: true, noDelete: true,
  list: hxRecs, label: r => String(r.e.n || r.e.a || '条目'),
  fields: [
    snF('title', '内容', 'text', r => String(r.e.n || '').slice(0, 160), { ro: true }), snF('action', '操作', 'choice', r => String(r.e.a || ''), { ro: true }),
    snF('kind', '记录类型', 'choice', r => String(r.e.k || ''), { ro: true }), snF('date', '日期', 'date', r => ymd(new Date(r.e.t)), { ro: true }),
    snF('time', '时间', 'time', r => { const d = new Date(r.e.t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }, { ro: true }),
  ],
});

/* ---------- Boards ---------- */
const bdCards = b => S.tasks.filter(t => !t.deleted && !t.log && t.kb && t.kb[b.id] !== undefined).length;
// "<task id>|<column name or id>": the card to move and where
function bdMove(b, v) {
  const m = /^([\w-]{1,40})\|(.{1,60})$/.exec(String(v == null ? '' : v)); if (!m) return false; const t = S.tasks.find(x => x.id === m[1] && !x.deleted && !x.log), col = b.cols.find(c => c.id === m[2] || c.name.toLowerCase() === m[2].trim().toLowerCase());
  if (!t || !col || !t.kb || t.kb[b.id] === undefined) return false; return kbMove(b, t, col.id) !== false;
}
snDef({ id: 'boards', name: '看板', noun: '看板', plural: '看板', icon: 'kanban', page: 'tasks', allOnly: true, noDelete: true,
  list: () => S.boards.slice(), label: b => b.name || '看板',
  fields: [
    snF('title', '名称', 'text', b => b.name || '', { set: (b, v) => { const t = snTxt(v, 80); if (!t) return false; b.name = t; return true; } }),
    snF('columns', '列', 'list', b => b.cols.map(c => c.name), { ro: true }), snF('cards', '看板上的卡片数', 'number', b => bdCards(b), { ro: true }),
    snF('move-card', '将卡片移到另一列（任务 id | 列名；移到已完成列的卡片会被勾选完成）', 'text', () => '', { set: (b, v) => bdMove(b, v) }),
  ],
});

/* ---------- Days off and cancelled lessons ---------- */
const doRecs = () => S.school.filter(r => r.k === 'off' || r.k === 'skip');
const doTitle = r => (r.k === 'off' ? r.label || '休息日' : (() => { const l = S.school.find(x => x.k === 'lesson' && x.id === r.lessonId), s = l && S.school.find(x => x.k === 'subject' && x.id === l.subjectId); return (s ? s.name : '课时') + '已取消'; })());
snDef({ id: 'daysoff', name: '休息日与取消的课时', noun: '休息日或取消的课时', plural: '休息日与取消的课时', icon: 'calendar', page: 'calendar',
  list: doRecs, label: doTitle,
  fields: [
    snF('title', '标签', 'text', r => (r.k === 'off' ? r.label || '' : doTitle(r)), { set: (r, v) => { if (r.k !== 'off') return false; r.label = snTxt(v, 60); return true; } }),
    snF('kind', '类型（day-off 或 cancelled-lesson）', 'choice', r => (r.k === 'off' ? 'day-off' : 'cancelled-lesson'), { ro: true }),
    snF('from', '起始日', 'date', r => (r.k === 'off' ? r.from : undefined), { set: (r, v) => { const d = snDate(v); if (r.k !== 'off' || !d || (r.to && d > r.to)) return false; r.from = d; return true; } }),
    snF('to', '结束日（空表示仅一天）', 'date', r => (r.k === 'off' ? r.to || '' : undefined), { set: (r, v) => { if (r.k !== 'off') return false; if (v == null || v === '') { r.to = ''; return true; } const d = snDate(v); if (!d || d < r.from) return false; r.to = d === r.from ? '' : d; return true; } }),
    snF('lesson', '课时（取消课时时）', 'reference', r => (r.k === 'skip' ? 'lessons/' + r.lessonId : undefined), { set: () => false }), snF('date', '取消课时的日期', 'date', r => (r.k === 'skip' ? r.date : undefined), { set: () => false }),
    snF('color', '颜色', 'color', r => (r.k === 'off' ? r.color || '' : undefined), { set: (r, v) => { if (r.k !== 'off') return false; const c = snColor(v); if (!c) return false; r.color = c; return true; } }),
  ],
  make: d => {
    if (d.lesson) { const id = snRefId(d.lesson, 'lessons'), date = snDate(d.date); if (!id || !S.school.some(x => x.k === 'lesson' && x.id === id)) snFail('该课时不存在。'); if (!date) snFail('取消课时需要日期，例如 2027-06-30。'); const old = S.school.find(x => x.k === 'skip' && x.lessonId === id && x.date === date); if (old) return old; const r = { id: uid(), k: 'skip', lessonId: id, date }; S.school.push(r); return r; }
    const from = snDate(d.from), to = d.to ? snDate(d.to) : ''; if (!from) snFail('休息日需要起始日，例如 2027-06-30。'); if (d.to && (!to || to < from)) snFail('结束日不能早于起始日。');
    const r = { id: uid(), k: 'off', from, to: to && to !== from ? to : '', label: snTxt(d.title, 60), color: snColor(d.color) || '' }; S.school.push(r); return r;
  },
  remove: r => { S.school = S.school.filter(x => x !== r); },
});

/* ---------- Files (read only, metadata) ---------- */
const flAll = () => { const out = []; for (const [t, list] of [['tasks', S.tasks.filter(x => !x.deleted)], ['notes', S.notes], ['slots', S.slots]]) for (const o of list) for (const f of (o.files || [])) if (f && /^[\w-]{1,40}$/.test(f.id || '')) out.push({ id: f.id, f, ref: t + '/' + o.id }); return out; };
snDef({ id: 'files', name: '附件', noun: '文件', plural: '文件', icon: 'paperclip', page: 'tasks', allOnly: true, noDelete: true,
  list: flAll, label: r => r.f.name || '文件',
  fields: [
    snF('title', '文件名', 'text', r => String(r.f.name || '').slice(0, 200), { ro: true }), snF('type', '类型（PDF、图片、文档…）', 'choice', r => (typeof fileKind === 'function' ? (FILE_KINDS[fileKind(r.f)] || FILE_KINDS.other)[0] : ''), { ro: true }),
    snF('size', '大小（字节）', 'number', r => smMins(r.f.size), { ro: true }), snF('added', '添加日期', 'date', r => (r.f.added ? ymd(new Date(r.f.added)) : null), { ro: true }),
    snF('attached-to', '所属记录', 'reference', r => r.ref, { ro: true }),
  ],
});

/* ---------- Tags ---------- */
const tgName = v => String(v == null ? '' : v).trim().toLowerCase().replace(/^#+/, '').replace(/[\s,#]+/g, '-');
const tgOk = n => /^[\w-]{1,40}$/.test(n);
function tgAll() {
  const uses = new Map(), bump = n => { if (tgOk(n)) uses.set(n, (uses.get(n) || 0) + 1); };
  for (const o of [...S.tasks.filter(t => !t.deleted && !t.log), ...S.notes, ...S.contacts, ...S.templates]) for (const g of (o.tags || [])) bump(String(g));
  for (const r of S.tags) if (tgOk(r.name) && !uses.has(r.name)) uses.set(r.name, 0);
  return [...uses.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, n]) => ({ id: 'tag-' + name, name, n }));
}
snDef({ id: 'tags', name: '标签', noun: '标签', plural: '标签', icon: 'tag', page: 'tasks', allOnly: true,
  list: tgAll, find: id => tgAll().find(r => r.id === id) || null, label: r => '#' + r.name,
  fields: [
    snF('title', '名称', 'text', r => r.name, { set: (r, v) => { const to = tgName(v); if (!tgOk(to) || (to !== r.name && tgAll().some(x => x.name === to))) return false; if (to !== r.name) { renameTag(r.name, to); r.name = to; r.id = 'tag-' + to; } return true; } }),
    snF('color', '颜色', 'color', r => tagColor(r.name) || '', { set: (r, v) => { if (v == null || v === '') { setTagColor(r.name, ''); return true; } const c = snColor(v); if (!c) return false; setTagColor(r.name, c); return true; } }),
    snF('uses', '使用次数', 'number', r => r.n, { ro: true }),
  ],
  make: d => { const n = tgName(d.title), c = snColor(d.color); if (!tgOk(n)) snFail('标签名称须由字母、数字、- 或 _ 组成（最多 40 个字符）。'); if (!c) snFail('新标签需要颜色，例如 #4772fa（无颜色的标签只在被使用时存在）。'); if (tgAll().some(x => x.name === n)) snFail('该标签已存在。'); setTagColor(n, c); return { id: 'tag-' + n, name: n, n: 0 }; },
  remove: r => { setTagColor(r.name, ''); }, // (only the colour: the tag stays on whatever carries it; used to take back a tag a pack added)
});

/* ---------- Drawings ---------- */
// What a pack sees of a drawing: its name, size and paper (the summary), and, only with "read in full", the picture itself (SVG) and the strokes. It can make drawings from strokes or an SVG, and a note can show one by
// holding the line ![name](ot-drawing:<id>) (the "markdown" field has it ready). A drawing a pack makes is marked as the pack's, so it is not offered for clean-up as "unused".
const drNoteOf = d => { const n = S.notes.find(x => drRefs(x.body).includes(d.id)); return n ? 'notes/' + n.id : ''; };
const drLimit = () => drC();
snDef({ id: 'drawings', name: '绘图', noun: '绘图', plural: '绘图', icon: 'dw-pen', page: 'notes',
  list: () => S.drawings.slice(), label: d => d.name || '绘图',
  fields: [
    snF('title', '名称', 'text', d => d.name || '', { set: (d, v) => { d.name = snTxt(v, 80); d.updated = Date.now(); return true; } }),
    snF('width', '页面宽度（16 到 8000）', 'number', d => d.w, { set: (d, v) => { const n = snInt(v, 16, 8000); if (n == null) return false; d.w = n; d.updated = Date.now(); return true; } }),
    snF('height', '页面高度（16 到 8000）', 'number', d => d.h, { set: (d, v) => { const n = snInt(v, 16, 8000); if (n == null) return false; d.h = n; d.updated = Date.now(); return true; } }),
    snF('paper', '纸张颜色（空表示无）', 'color', d => d.paper || '', { set: (d, v) => { if (v == null || v === '') { d.paper = ''; d.updated = Date.now(); return true; } const c = snColor(v); if (!c) return false; d.paper = c; d.updated = Date.now(); return true; } }),
    snF('background', '纸张底纹（plain、grid、lines 或 dots）', 'choice', d => d.bg, { set: (d, v) => { if (!drC().BGS.includes(v)) return false; d.bg = v; d.updated = Date.now(); return true; } }),
    snF('strokes', '笔画数', 'number', d => d.strokes.length, { ro: true }),
    snF('updated', '最后修改日期', 'date', d => (d.updated ? ymd(new Date(d.updated)) : null), { ro: true }),
    snF('shown-in', '显示它的笔记', 'reference', d => drNoteOf(d) || undefined, { ro: true }),
    snF('markdown', '在笔记中显示它的那一行', 'text', d => '![' + (d.name || '绘图').replace(/[\[\]\n]/g, ' ') + '](ot-drawing:' + d.id + ')', { ro: true }),
    snF('svg', 'SVG 格式的图片', 'text', d => drToSvg(d), { detail: true, set: (d, v) => { const n = drFromSvg(String(v == null ? '' : v).slice(0, 900000), d.name); if (!n) return false; d.strokes = n.strokes; d.w = n.w; d.h = n.h; d.bg = n.bg; d.paper = n.paper; if (n.img) { d.img = n.img; d.lock = true; } else { delete d.img; delete d.lock; } d.updated = Date.now(); return true; } }),
    snF('strokes-json', '笔画的 JSON（画笔、形状和文字；扩展包最多 400 笔）', 'text', d => JSON.stringify(d.strokes), { detail: true, set: (d, v) => { let a; try { a = JSON.parse(String(v == null ? '' : v)); } catch (e) { return false; } if (!Array.isArray(a)) return false; const L = drLimit(), s = drClean(a, { strokes: L.PACK_STROKES, nums: L.PACK_NUMS }); if (!s || (a.length && !s.length)) return false; d.strokes = s; d.updated = Date.now(); return true; } }),
  ],
  make: d => {
    const L = drLimit(), w = d.width == null ? 1200 : snInt(d.width, 16, 8000), h = d.height == null ? 800 : snInt(d.height, 16, 8000); if (w == null || h == null) snFail('绘图的宽高须在 16 到 8000 之间。');
    const bg = d.background == null ? 'plain' : d.background; if (!L.BGS.includes(bg)) snFail('纸张底纹须为 plain、grid、lines 或 dots。');
    let paper = '#ffffff'; if (d.paper === '') paper = ''; else if (d.paper != null) { paper = snColor(d.paper); if (!paper) snFail('纸张颜色须为 #fffbe6 这样的颜色（或留空表示无）。'); }
    let rec;
    if (d.svg) { rec = drFromSvg(String(d.svg).slice(0, 900000), snTxt(d.title, 80)); if (!rec) snFail('这不是 OpenTick 能使用的 SVG 图片。'); if (d.width != null) rec.w = w; if (d.height != null) rec.h = h; if (d.paper != null) rec.paper = paper; if (d.background != null) rec.bg = bg; }
    else { let strokes = []; if (d['strokes-json']) { let a; try { a = JSON.parse(String(d['strokes-json'])); } catch (e) { snFail('笔画不是有效的 JSON。'); } strokes = Array.isArray(a) ? drClean(a, { strokes: L.PACK_STROKES, nums: L.PACK_NUMS }) : null; if (!strokes) snFail('笔画必须是一个列表。'); } rec = drNew({ name: snTxt(d.title, 80), w, h, bg, paper, strokes }); }
    if (d.title) rec.name = snTxt(d.title, 80); rec.from = { t: 'pack', id: '' }; drAdd(rec); return rec;
  },
  remove: d => { drRemove(d.id); },
});

/* ---------- Settings: a short allow-list ---------- */
// key -> { name, type, get, set(v) -> bool }. Nothing else about the app's settings has a name here, so nothing else can be asked for.
const STG = {};
const stgDef = (key, name, type, get, set) => { STG[key] = { key, name, type, get, set }; };
const stgChoice = (path, list) => v => list.includes(v) && (prefSet(path, v), true);
stgDef('theme', '颜色主题（内置主题的名称）', 'choice', () => S.settings.theme, v => { if (!THEMES.some(t => t[0] === v)) return false; prefSet('theme', v); applyTheme(); if (typeof pkstTheme === 'function') pkstTheme(v); return true; });
stgDef('time-format', '时间格式（12 或 24）', 'choice', () => (S.settings.clock.h24 ? '24' : '12'), v => { if (v !== '12' && v !== '24') return false; timeFmtSet(v === '24'); return true; });
stgDef('week-start', '一周起始日（monday、sunday 或 saturday）', 'choice', () => ({ 1: 'monday', 0: 'sunday', 6: 'saturday' })[+S.settings.weekStart] || 'monday', v => { const n = { monday: 1, sunday: 0, saturday: 6 }[v]; if (n == null) return false; prefSet('weekStart', n); if (typeof render === 'function') render(); return true; });
stgDef('date-style', '日期样式（mdy、dmy 或 iso）', 'choice', () => S.settings.dateFmt, stgChoice('dateFmt', ['mdy', 'dmy', 'iso']));
stgDef('spacing', '间距（roomy、standard 或 compact）', 'choice', () => S.settings.ui.density, stgChoice('ui.density', ['roomy', 'standard', 'compact']));
stgDef('reduce-effects', '减少透明与背景效果', 'yes/no', () => !!S.settings.a11y.notrans, v => { if (typeof v !== 'boolean') return false; prefSet('a11y.notrans', v); return true; });
stgDef('sound', '开启声音', 'yes/no', () => !!S.settings.sound.on, v => { if (typeof v !== 'boolean') return false; prefSet('sound.on', v); return true; });
stgDef('volume', '音量（0 到 100）', 'number', () => Math.round((S.settings.sound.vol == null ? 0.7 : S.settings.sound.vol) * 100), v => { const n = snInt(v, 0, 100); if (n == null) return false; prefSet('sound.vol', n / 100); return true; });
const STG_REC = { id: 'app' };
// a copy of the allow-listed values, and putting them back (what Undo does for a settings change)
const stgSnap = () => Object.fromEntries(Object.values(STG).map(s => [s.key, s.get()]));
function stgRestore(snap, after) { let n = 0; for (const s of Object.values(STG)) if (snap[s.key] !== undefined && after && after[s.key] === s.get() && snap[s.key] !== after[s.key]) { try { if (s.set(snap[s.key])) n++; } catch (e) { /* leave it */ } } if (n && typeof save === 'function') save(); return n; } // (returns how many it put back)
snDef({ id: 'settings', name: '设置', noun: '设置', plural: '设置', icon: 'settings', page: 'settings', allOnly: true, noDelete: true,
  list: () => [STG_REC], label: () => '外观、时间和声音', find: id => (id === 'app' ? STG_REC : null),
  fields: [snF('title', '名称', 'text', () => '设置', { ro: true }), ...Object.values(STG).map(s => snF(s.key, s.name, s.type, () => s.get(), { set: (r, v) => !!s.set(v) }))],
});

/* ---------- which packs need format 6 because of these sections ---------- */
// A pack that names one of the sections above (in a permission, an action, a related panel, a reference field or a keep-in-step rule) is format 6: an OpenTick from before 0.11
// does not know them, and would otherwise add the pack and quietly leave that part out. (A function declaration: packFormatNeeded can be asked while core.js is loading.)
function sm6Uses(pack) {
  const re = /^(focus|calendar|stats|history|boards|daysoff|drawings|files|tags|settings)$/, hit = t => re.test(String(t == null ? '' : t));
  if (!pack) return false;
  if (pack.permissions && Array.isArray(pack.permissions.sections) && pack.permissions.sections.some(x => hit(x && x.id))) return true;
  return (pack.sections || []).some(s => (s.fields || []).some(f => f && f.type === 'reference' && f.ref && hit(f.ref.to)) || (s.actions || []).some(a => a && hit(a.target)) || (s.related || []).some(r => r && hit(r.target)) || (s.sync || []).some(y => y && hit(y.from)));
}
// (registered in packjs.js, after the list of format 6 parts exists)

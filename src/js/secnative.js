/* OpenTick built-in sections for packs (0.10.2): one table that says, for every built-in section that is not tasks or notes, what a record is made of, how to
   read it and, where OpenTick really implements it, how to create, change, tick off and remove one. From that table come
     (1) the adapters (secaccess.js: saNative) that every pack call goes through, and
     (2) the capabilities a pack can ask for on each section (packapi.js registers them),
   so "what can be asked for" and "what really happens" can never drift apart: a capability exists only because a field below has a getter or a setter.
   Nothing here is a permission. A pack still has to ask and the person has to allow it (packperm.js), and it is never the screen that guards a write: pkApi
   asks pkCan first, whatever called it.
   Sections: habits · projects · contacts · countdowns · classes (the subjects of the Classes timetable) · lessons · periods (lesson times) · timezones ·
   templates · lists (task lists) · slots (weekly slots of the timetable). Tasks and notes keep their own code in packapi.js.
   Not offered, on purpose: settings, keys, credentials, sync and backup state, the vault, Statistics and History (they only summarise), the days off and cancelled
   lessons of Classes, saved boards (layouts, not records), and deleting a task list (OpenTick asks what to do with what is in it).
   Writing is cut by the same rules a person's own entry goes through (length, type, valid dates and times, a time zone that exists) and refuses rather than guesses:
   a value that does not fit is an error, and a change that fails half way is put back. Personal details of a contact (everything but the name) are marked `sens`:
   they can be asked for only by naming them, are never the default and are shown with their own warning.
   Function declarations only where migrate() could reach them; the table itself is built lazily from S, so it is safe to load early. */
const snTxt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
const snColor = v => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(v == null ? '' : v).trim()) ? String(v).trim() : '');
const snDate = v => { const s = String(v == null ? '' : v); if (!/^\d{4}-\d\d-\d\d$/.test(s)) return ''; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s ? s : ''; };
const snTime = v => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v == null ? '' : v).trim()); return m ? (m[1].length === 1 ? '0' : '') + m[1] + ':' + m[2] : ''; };
const snMin = t => { const m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : -1; };
const snInt = (v, lo, hi) => { const n = typeof v === 'number' ? v : /^-?\d{1,6}$/.test(String(v == null ? '' : v).trim()) ? Number(v) : NaN; return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const snFail = why => { throw new Error(why); }; // (a make() that cannot go ahead says why; the API turns it into a refusal)
// a reference value 'classes/<id>' (or a bare id) -> the id, when it names a record of that section
function snRefId(v, target) { const s = String(v == null ? '' : v), p = typeof saRefParse === 'function' ? saRefParse(s) : null; return p ? (p.target === target ? p.id : '') : /^[\w-]{1,60}$/.test(s) ? s : ''; }
const snSchool = () => S.school;
const snSubj = id => S.school.find(r => r.k === 'subject' && r.id === id) || null;
const snPer = id => S.school.find(r => r.k === 'period' && r.id === id) || null;
const snDayOk = v => snInt(v, 0, 6);
// the nth free colour, so a record made by a pack looks like one the person made
const snNextColor = list => COLORS[(list.length + 3) % COLORS.length][0];

const SN = {};
const snDef = sp => { SN[sp.id] = sp; return sp; };
const snF = (key, name, type, get, o = {}) => ({ key, name, type, get, ...o });

snDef({ id: 'habits', name: '习惯', noun: '习惯', plural: '习惯', icon: 'activity', page: 'habits', list: () => S.habits.slice(), label: h => h.name,
  fields: [
    snF('title', '名称', 'text', h => h.name, { set: (h, v) => { const t = snTxt(v, 120); if (!t) return false; h.name = t; return true; } }),
    snF('color', '颜色', 'color', h => h.color || '', { set: (h, v) => { const c = snColor(v); if (!c) return false; h.color = c; return true; } }),
    snF('period', '频率', 'choice', h => (h.goal && h.goal.per) || 'day', { set: (h, v) => { if (!['day', 'week', 'month'].includes(v)) return false; h.goal = { per: v, n: v === 'day' ? 1 : Math.min((h.goal && h.goal.n) || 1, v === 'week' ? 7 : 31) }; return true; } }),
    snF('goal', '每周期次数', 'number', h => (h.goal && h.goal.n) || 1, { set: (h, v) => { const per = (h.goal && h.goal.per) || 'day', n = snInt(v, 1, per === 'day' ? 1 : per === 'week' ? 7 : 31); if (n == null) return false; h.goal = { per, n }; return true; } }),
    snF('done-today', '今日已完成', 'yes/no', h => !!(h.log && h.log[todayStr()]), { ro: true }),
  ],
  done: { get: h => !!(h.log && h.log[todayStr()]), set: (h, on) => { h.log = h.log || {}; if (on) h.log[todayStr()] = 1; else delete h.log[todayStr()]; } },
  make: d => { const t = snTxt(d.title, 120); if (!t) snFail('习惯需要名称。'); const per = ['day', 'week', 'month'].includes(d.period) ? d.period : 'day', n = per === 'day' ? 1 : (snInt(d.goal, 1, per === 'week' ? 7 : 31) || 1);
    const h = { id: uid(), name: t, icon: '✓', color: snColor(d.color) || snNextColor(S.habits), goal: { per, n }, created: todayStr(), log: {} }; S.habits.push(h); return h; },
  remove: h => { S.habits = S.habits.filter(x => x !== h); },
});

snDef({ id: 'projects', name: '项目', noun: '项目', plural: '项目', icon: 'dashboard', page: 'home', list: () => S.projects.slice(), label: p => p.name,
  fields: [
    snF('title', '名称', 'text', p => p.name, { set: (p, v) => { const t = snTxt(v, 120); if (!t) return false; p.name = t; return true; } }),
    snF('color', '颜色', 'color', p => p.color || '', { set: (p, v) => { const c = snColor(v); if (!c) return false; p.color = c; return true; } }),
  ],
  make: d => { const t = snTxt(d.title, 120); if (!t) snFail('项目需要名称。'); const p = { id: uid(), name: t, color: snColor(d.color) || snNextColor(S.projects), listIds: [], created: Date.now() }; S.projects.push(p); return p; },
  remove: p => { if (typeof notesDetach === 'function') notesDetach('project', p.id); S.projects = S.projects.filter(x => x !== p); }, // (its lists, tasks and notes stay, as when you delete a project yourself)
});

// the first value of a labelled list ({ l, v }): a contact can have several e-mail addresses and phone numbers; a pack sees and changes the first one and never loses the others
const snFirst = (c, k) => { const a = Array.isArray(c[k]) ? c[k] : []; return a.length ? a[0].v : ''; };
const snSetFirst = (c, k, v, n) => { const t = snTxt(v, n), a = Array.isArray(c[k]) ? c[k].slice() : []; if (t) { if (a.length) a[0] = { ...a[0], v: t }; else a.unshift({ l: '', v: t }); } else a.shift(); c[k] = a; return true; };
const snCt = (key, name, prop, n, o = {}) => snF(key, name, 'text', c => c[prop] || '', { sens: true, set: (c, v) => { c[prop] = snTxt(v, n); return true; }, ...o });
snDef({ id: 'contacts', name: '联系人', noun: '联系人', plural: '联系人', icon: 'contact', page: 'contacts', list: () => S.contacts.slice(), label: c => c.name, sensitive: true,
  fields: [
    snF('title', '名称', 'text', c => c.name, { set: (c, v) => { const t = snTxt(v, 120).replace(/[[\]]/g, ''); if (!t) return false; c.name = t; return true; } }),
    snCt('organisation', '组织', 'org', 80), snCt('role', '职位', 'role', 80),
    snF('email', '电子邮箱', 'text', c => snFirst(c, 'emails'), { sens: true, set: (c, v) => snSetFirst(c, 'emails', v, 200) }),
    snF('phone', '电话号码', 'text', c => snFirst(c, 'phones'), { sens: true, set: (c, v) => snSetFirst(c, 'phones', v, 200) }),
    snF('birthday', '生日', 'date', c => c.bday || '', { sens: true, set: (c, v) => { if (v == null || v === '') { c.bday = ''; return true; } const d = snDate(v); if (!d) return false; c.bday = d; return true; } }),
    snCt('address', '地址', 'addr', 300), snCt('website', '网址', 'web', 300),
    snF('tags', '标签', 'tags', c => (c.tags || []).slice(), { sens: true, set: (c, v) => { c.tags = (Array.isArray(v) ? v : []).map(x => snTxt(x, 40).toLowerCase().replace(/^#/, '').replace(/[\s,#]+/g, '-')).filter(Boolean).slice(0, 20); return true; } }),
    snF('notes', '笔记', 'text', c => c.notes || '', { sens: true, detail: true, set: (c, v) => { c.notes = snTxt(v, 5000); return true; } }),
  ],
  make: d => { const t = snTxt(d.title, 120).replace(/[[\]]/g, ''); if (!t) snFail('联系人需要名称。'); const c = ctNormalise({ id: uid(), name: t, created: Date.now() }); for (const f of SN.contacts.fields) if (f.key !== 'title' && f.set && d[f.key] != null) f.set(c, d[f.key]); ctNormalise(c); S.contacts.push(c); return c; },
  after: c => { ctNormalise(c); },
  remove: c => { S.contacts = S.contacts.filter(x => x !== c); if (typeof ctCleanRefs === 'function') ctCleanRefs(c.id); },
});

snDef({ id: 'countdowns', name: '倒计时', noun: '倒计时', plural: '倒计时', icon: 'timer', page: 'calendar', list: () => S.countdowns.filter(c => !c.archived), label: c => c.name,
  fields: [
    snF('title', '名称', 'text', c => c.name, { set: (c, v) => { const t = snTxt(v, 120); if (!t) return false; c.name = t; return true; } }),
    snF('date', '日期', 'date', c => c.date || null, { set: (c, v) => { const d = snDate(v); if (!d) return false; c.date = d; return true; } }),
    snF('time', '时间', 'time', c => c.time || '', { set: (c, v) => { if (v == null || v === '') { c.time = ''; return true; } const t = snTime(v); if (!t) return false; c.time = t; return true; } }),
    snF('color', '颜色', 'color', c => c.color || '', { set: (c, v) => { const k = snColor(v); if (!k) return false; c.color = k; return true; } }),
    snF('note', '备注', 'text', c => c.note || '', { detail: true, set: (c, v) => { c.note = snTxt(v, 2000); return true; } }),
  ],
  make: d => { const t = snTxt(d.title, 120), date = snDate(d.date); if (!t) snFail('倒计时需要名称。'); if (!date) snFail('倒计时需要日期，例如 2027-06-30。'); const time = d.time ? snTime(d.time) : '';
    if (d.time && !time) snFail('时间须为 09:30 这样的格式。'); const c = cdNormalise({ id: uid(), name: t, date, time, color: snColor(d.color) || '', note: snTxt(d.note, 2000), created: Date.now() }); S.countdowns.push(c); return c; },
  after: c => { cdNormalise(c); },
  remove: c => { S.countdowns = S.countdowns.filter(x => x !== c); },
});

/* ---------- Classes: subjects, lessons and lesson times (all kept in S.school, told apart by `k`) ---------- */
const snTeacherName = (l, s) => { const t = S.school.find(r => r.k === 'teacher' && r.id === ((l && l.teacherId) || (s && s.teacherId) || '')); return t ? t.name : ''; };
snDef({ id: 'classes', name: '课程', noun: '课程', plural: '课程', icon: 'book', page: 'calendar', list: () => S.school.filter(r => r.k === 'subject'), label: s => s.name,
  fields: [
    snF('title', '名称', 'text', s => s.name, { set: (s, v) => { const t = snTxt(v, 80); if (!t) return false; s.name = t; return true; } }),
    snF('short', '简称', 'text', s => s.short || '', { set: (s, v) => { s.short = snTxt(v, 5); return true; } }),
    snF('room', '常用教室', 'text', s => s.room || '', { set: (s, v) => { s.room = snTxt(v, 40); return true; } }),
    snF('color', '颜色', 'color', s => s.color || '', { set: (s, v) => { const c = snColor(v); if (!c) return false; s.color = c; return true; } }),
    snF('teacher', '教师', 'text', s => snTeacherName(null, s), { ro: true }),
  ],
  make: d => { const t = snTxt(d.title, 80); if (!t) snFail('课程需要名称。'); const s = { id: uid(), k: 'subject', name: t, short: snTxt(d.short, 5), room: snTxt(d.room, 40), teacherId: '', color: snColor(d.color) || snNextColor(S.school.filter(r => r.k === 'subject')), icon: '' }; S.school.push(s); return s; },
  remove: s => { if (typeof scRemove === 'function') scRemove(s); else S.school = S.school.filter(x => x !== s); }, // (its lessons go with it and tasks keep existing, unlinked: what deleting a class does for a person)
});

// is the cell (day, period, week) taken by another lesson? (a lesson for week A and one for week B may share a cell; "every week" may not share with either)
const snCellTaken = (day, pid, week, self) => S.school.some(x => x.k === 'lesson' && x !== self && x.day === day && x.periodId === pid && (!week || !x.week || x.week === week));
snDef({ id: 'lessons', name: '课时', noun: '课时', plural: '课时', icon: 'calendar', page: 'calendar', list: () => S.school.filter(r => r.k === 'lesson'),
  label: l => { const s = snSubj(l.subjectId); return (s ? s.name : '课时') + ' · ' + (typeof FULLDAYS !== 'undefined' ? FULLDAYS[l.day] : l.day); },
  fields: [
    snF('title', '课程名称', 'text', l => { const s = snSubj(l.subjectId); return s ? s.name : ''; }, { ro: true }),
    snF('class', '课程', 'reference', l => (l.subjectId ? 'classes/' + l.subjectId : null), { set: (l, v) => { const id = snRefId(v, 'classes'); if (!id || !snSubj(id)) return false; l.subjectId = id; return true; } }),
    snF('day', '星期几（0 = 星期日 … 6 = 星期六）', 'number', l => l.day, { set: (l, v) => { const d = snDayOk(v); if (d == null || snCellTaken(d, l.periodId, l.week || 0, l)) return false; l.day = d; return true; } }),
    snF('period', '上课时间', 'reference', l => (l.periodId ? 'periods/' + l.periodId : null), { set: (l, v) => { const id = snRefId(v, 'periods'), p = id && snPer(id); if (!p || p.brk || snCellTaken(l.day, id, l.week || 0, l)) return false; l.periodId = id; return true; } }),
    snF('start', '开始时间', 'time', l => { const p = snPer(l.periodId); return p ? p.start : ''; }, { ro: true }),
    snF('end', '结束时间', 'time', l => { const p = snPer(l.periodId); return p ? p.end : ''; }, { ro: true }),
    snF('room', '教室', 'text', l => l.room || '', { set: (l, v) => { l.room = snTxt(v, 40); return true; } }),
    snF('week', '周次（0 = 每周，1 = A 周，2 = B 周）', 'number', l => l.week || 0, { set: (l, v) => { const w = snInt(v, 0, 2); if (w == null || snCellTaken(l.day, l.periodId, w, l)) return false; l.week = w; return true; } }),
    snF('teacher', '教师', 'text', l => snTeacherName(l, snSubj(l.subjectId)), { ro: true }),
  ],
  make: d => {
    const sid = snRefId(d.class, 'classes'), pid = snRefId(d.period, 'periods'), day = snDayOk(d.day), week = d.week == null || d.week === '' ? 0 : snInt(d.week, 0, 2);
    if (!sid || !snSubj(sid)) snFail('课时需要指定一门课程（课程的 id）。'); const p = pid && snPer(pid); if (!p || p.brk) snFail('课时需要指定一个上课时间（非休息时段的 id）。');
    if (day == null) snFail('课时需要 0（星期日）到 6（星期六）的星期值。'); if (week == null) snFail('周次必须是 0、1 或 2。');
    if (snCellTaken(day, pid, week, null)) snFail('那天该时段已有课时，不会替换。');
    const l = { id: uid(), k: 'lesson', day, periodId: pid, subjectId: sid, room: snTxt(d.room, 40), teacherId: '', week }; S.school.push(l); return l; },
  remove: l => { if (typeof scRemove === 'function') scRemove(l); else S.school = S.school.filter(x => x !== l); },
});

snDef({ id: 'periods', name: '上课时间', noun: '上课时间', plural: '上课时间', icon: 'clock', page: 'calendar', list: () => S.school.filter(r => r.k === 'period').sort((a, b) => a.start.localeCompare(b.start)), label: p => p.label || (p.start + ' – ' + p.end),
  fields: [
    snF('title', '标签', 'text', p => p.label || '', { set: (p, v) => { p.label = snTxt(v, 30); return true; } }),
    snF('start', '开始时间', 'time', p => p.start, { set: (p, v) => { const t = snTime(v); if (!t || snMin(t) >= snMin(p.end)) return false; p.start = t; return true; } }),
    snF('end', '结束时间', 'time', p => p.end, { set: (p, v) => { const t = snTime(v); if (!t || snMin(t) <= snMin(p.start)) return false; p.end = t; return true; } }),
    snF('break', '是否为休息时段', 'yes/no', p => !!p.brk, { set: (p, v) => { p.brk = v === true; return true; } }),
  ],
  make: d => { const a = snTime(d.start), b = snTime(d.end); if (!a || !b || snMin(a) >= snMin(b)) snFail('上课时间需要开始时间和更晚的结束时间，例如 08:00 和 08:45。'); const p = { id: uid(), k: 'period', start: a, end: b, brk: d.break === true, label: snTxt(d.title, 30) }; S.school.push(p); return p; },
  remove: p => { const gone = new Set(S.school.filter(x => x.k === 'lesson' && x.periodId === p.id).map(x => x.id)); S.school = S.school.filter(x => x !== p && !gone.has(x.id) && !(x.k === 'skip' && gone.has(x.lessonId))); S.tasks.forEach(t => { if (t.lessonId && gone.has(t.lessonId)) t.lessonId = null; }); },
});

snDef({ id: 'timezones', name: '时区', noun: '时区', plural: '时区', icon: 'globe', page: 'calendar', list: () => S.zones.slice(), label: z => z.name,
  fields: [
    snF('title', '名称', 'text', z => z.name, { set: (z, v) => { const t = snTxt(v, 60); if (!t) return false; z.name = t; return true; } }),
    snF('zone', '时区（例如 Europe/London）', 'text', z => z.tz, { set: (z, v) => { const t = snTxt(v, 60); if (!t || !tzValid(t)) return false; z.tz = t; return true; } }),
  ],
  make: d => { const t = snTxt(d.title, 60), z = snTxt(d.zone, 60); if (!t) snFail('时区需要名称。'); if (!z || !tzValid(z)) snFail('OpenTick 不认识这个时区（应为 Europe/London 这样的格式）。'); const r = tzNormalise({ id: uid(), name: t, tz: z, tags: [] }); S.zones.push(r); return r; },
  remove: z => { S.zones = S.zones.filter(x => x !== z); },
});

snDef({ id: 'templates', name: '模板', noun: '模板', plural: '模板', icon: 'layers', page: 'templates', list: () => S.templates.slice(), label: t => t.name || '无标题模板',
  fields: [
    snF('title', '名称', 'text', t => t.name || '', { set: (t, v) => { t.name = snTxt(v, 120); t.updated = Date.now(); return true; } }),
    snF('tags', '标签', 'tags', t => (t.tags || []).slice(), { set: (t, v) => { t.tags = (Array.isArray(v) ? v : []).map(x => snTxt(x, 40).toLowerCase().replace(/^#/, '')).filter(Boolean).slice(0, 12); t.updated = Date.now(); return true; } }),
    snF('body', '正文', 'text', t => t.body || '', { detail: true, set: (t, v) => { t.body = snTxt(v, 20000); t.updated = Date.now(); return true; } }),
  ],
  make: d => { const n = snTxt(d.title, 120); if (!n && !snTxt(d.body, 5)) snFail('模板需要名称或一些正文。'); const t = newTemplate({ name: n, body: snTxt(d.body, 20000), tags: (Array.isArray(d.tags) ? d.tags : []).map(x => snTxt(x, 40).toLowerCase().replace(/^#/, '')).filter(Boolean).slice(0, 12) }); S.templates.push(t); return t; },
  remove: t => { S.templates = S.templates.filter(x => x !== t); },
});

snDef({ id: 'lists', name: '任务清单', noun: '清单', plural: '清单', icon: 'list', page: 'tasks', list: () => S.lists.filter(l => l.id !== 'inbox'), label: l => l.name,
  fields: [
    snF('title', '名称', 'text', l => l.name, { set: (l, v) => { const t = snTxt(v, 80); if (!t) return false; l.name = t; return true; } }),
    snF('color', '颜色', 'color', l => l.color || '', { set: (l, v) => { const c = snColor(v); if (!c) return false; l.color = c; return true; } }),
  ],
  make: d => { const t = snTxt(d.title, 80); if (!t) snFail('清单需要名称。'); const l = { id: uid(), name: t, color: snColor(d.color) || snNextColor(S.lists), sections: [], created: Date.now(), parent: null }; S.lists.push(l); return l; },
  // no remove: deleting a list means deciding what happens to its tasks, which only the person does
});

snDef({ id: 'slots', name: '每周时段', noun: '每周时段', plural: '每周时段', icon: 'repeat', page: 'calendar', list: () => S.slots.slice(), label: s => s.title || '时段',
  fields: [
    snF('title', '标题', 'text', s => s.title || '', { set: (s, v) => { const t = snTxt(v, 120); if (!t) return false; s.title = t; return true; } }),
    snF('days', '星期几（0 = 星期日 … 6 = 星期六）', 'list', s => (s.days || []).slice(), { set: (s, v) => { const l = [...new Set((Array.isArray(v) ? v : [v]).map(x => snDayOk(x)).filter(x => x != null))].sort(); if (!l.length) return false; s.days = l; return true; } }),
    snF('start', '开始时间', 'time', s => s.start || '', { set: (s, v) => { const t = snTime(v); if (!t || snMin(t) >= snMin(s.end)) return false; s.start = t; return true; } }),
    snF('end', '结束时间', 'time', s => s.end || '', { set: (s, v) => { const t = snTime(v); if (!t || snMin(t) <= snMin(s.start)) return false; s.end = t; return true; } }),
    snF('location', '地点', 'text', s => s.loc || '', { set: (s, v) => { s.loc = snTxt(v, 120); return true; } }),
    snF('color', '颜色', 'color', s => s.color || '', { set: (s, v) => { const c = snColor(v); if (!c) return false; s.color = c; return true; } }),
    snF('notes', '笔记', 'text', s => s.notes || '', { detail: true, set: (s, v) => { s.notes = snTxt(v, 5000); return true; } }),
  ],
  make: d => { const t = snTxt(d.title, 120), a = snTime(d.start), b = snTime(d.end), days = [...new Set((Array.isArray(d.days) ? d.days : d.days == null ? [] : [d.days]).map(x => snDayOk(x)).filter(x => x != null))].sort();
    if (!t) snFail('每周时段需要标题。'); if (!days.length) snFail('每周时段至少需要一个星期值（0 = 星期日 … 6 = 星期六）。'); if (!a || !b || snMin(a) >= snMin(b)) snFail('每周时段需要开始时间和更晚的结束时间，例如 18:00 和 19:30。');
    const s = { id: uid(), title: t, days, start: a, end: b, color: snColor(d.color) || snNextColor(S.slots), loc: snTxt(d.location, 120), notes: snTxt(d.notes, 5000), remind: null, created: Date.now() }; S.slots.push(s); return s; },
  remove: s => { S.tasks.forEach(t => { if (t.slotId === s.id) t.slotId = null; }); S.slots = S.slots.filter(x => x !== s); },
});

const snIds = () => Object.keys(SN);
// the adapters (the shape secaccess.js documents) for every section in the table
function snAdapters() {
  const out = {};
  for (const sp of Object.values(SN)) {
    const f1 = k => sp.fields.find(f => f.key === k) || null;
    out[sp.id] = {
      target: sp.id, name: sp.name, icon: sp.icon, kind: 'native', page: sp.page, native: sp,
      fields: () => sp.fields.map(f => ({ key: f.key, name: f.name, type: f.type, ...(f.detail ? { detail: true } : {}), ...(f.ro || !f.set ? { ro: true } : {}), ...(f.sens ? { sens: true } : {}) })),
      list: sp.list, find: sp.find || (id => sp.list().find(r => r.id === id) || null), label: sp.label,
      get: (r, k) => { const f = f1(k); return f ? f.get(r) : undefined; },
      set: (r, k, v) => { const f = f1(k); if (!f || !f.set || f.ro) return false; const ok = f.set(r, v) !== false; if (ok && sp.after) sp.after(r); return ok; },
      ...(sp.make ? { make: sp.make } : {}), ...(sp.remove ? { remove: sp.remove } : {}),
      ...(sp.done ? { setDone: (r, on) => { sp.done.set(r, on); return true; } } : {}),
    };
  }
  return out;
}
// the keys of a section that may be written, by name (for checking a pack's declared actions before they ever run)
const snWritable = target => { const sp = SN[target]; return sp ? sp.fields.filter(f => f.set && !f.ro).map(f => f.key) : null; };

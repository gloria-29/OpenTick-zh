/* OpenTick "Add from text" (0.9): type or paste many things at once, in a plain-text format that is quick to write by hand
   and easy to ask an AI for.

   Seven kinds, one box:   tasks · calendar (dated events) · timeline (start → end) · timetable (weekly slots) · notes · habits · countdowns

   • tbParse(text, kind, ctx)   pure: text → { items, warns, newLists }. Nothing is changed, so the preview can run on every key.
   • tbCommit(parsed, ctx)      writes the items (in the order they were typed) and returns what it made, so it can be undone.
   • tbPrompt(kind)             the "copy syntax for AI" text: the format, an example, today's date and the user's list names.

   The task kinds reuse the quick-add parser (parseQuick), so everything quick add understands works on a line here: #tag ~List +person
   !high every week until … for 90m, dates like "tomorrow", "fri", "Nov 20". On top of that: time ranges (9:00-10:30), "remind 30m",
   subtasks by indentation, "> note" lines, "# List" / "## Section" headings, "[x]" for done. Nothing here is synced or stored beyond
   what is created: the box only remembers its text while the app is open. */

const TB_KINDS = [['tasks', '任务', 'check-circle'], ['calendar', '日历', 'calendar'], ['timeline', '时间线', 'gantt'], ['timetable', '时间表', 'table'], ['notes', '笔记', 'notes'], ['habits', '习惯', 'activity'], ['countdowns', '倒计时', 'hourglass']];
const TB_NOUN = { tasks: ['任务', '任务'], calendar: ['日程', '日程'], timeline: ['事项', '事项'], timetable: ['时段', '时段'], notes: ['笔记', '笔记'], habits: ['习惯', '习惯'], countdowns: ['倒计时', '倒计时'] };
const TB_PAGE = { tasks: 'tasks', kanban: 'tasks', matrix: 'tasks', calendar: 'calendar', gantt: 'timeline', notes: 'notes', habits: 'habits', countdowns: 'countdowns' };
const tbKindHere = () => (U.page === 'timetable' ? (typeof schoolOn === 'function' && schoolOn() ? 'calendar' : 'timetable') : TB_PAGE[U.page] || 'tasks');
const TB_MAX = 500; // items in one go
const TB_UNIT = { m: 1, min: 1, mins: 1, minute: 1, minutes: 1, h: 60, hr: 60, hrs: 60, hour: 60, hours: 60, d: 1440, day: 1440, days: 1440, w: 10080, wk: 10080, wks: 10080, week: 10080, weeks: 10080 };
const TB_COLOURS = { ...Object.fromEntries(COLORS.map(([c, n]) => [n.toLowerCase(), c])),
  blue: '#4772fa', red: '#e5484d', orange: '#f4a62a', green: '#34b36b', purple: '#8e5cf7', teal: '#12a9c7', pink: '#e255a1', gray: '#7c828d', grey: '#7c828d', yellow: '#d79921', olive: '#98971a', plum: '#b16286', steel: '#458588',
  '蓝': '#4772fa', '蓝色': '#4772fa', '红': '#e5484d', '红色': '#e5484d', '橙': '#f4a62a', '橙色': '#f4a62a', '绿': '#34b36b', '绿色': '#34b36b', '紫': '#8e5cf7', '紫色': '#8e5cf7', '青': '#12a9c7', '青色': '#12a9c7', '粉': '#e255a1', '粉色': '#e255a1', '灰': '#7c828d', '灰色': '#7c828d', '黄': '#d79921', '黄色': '#d79921', '橄榄': '#98971a', '梅': '#b16286', '钢蓝': '#458588', '黑': '#1d2021', '黑色': '#1d2021', '白': '#ffffff', '白色': '#ffffff', '棕': '#8b5a2b', '棕色': '#8b5a2b' };
const TB_WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const TB_W = '(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*';
const TB_BULLET = /^(?:[-*•–]\s+|\d{1,3}[.)]\s+)/;
const TB_END = '(?=[\\s,.;:)]|$)';

/* ---------- small readers ---------- */
const tbClean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim();
const tbHM = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
function tbClock(h, mi, ap) { // → minutes since midnight, or null
  h = +h; mi = mi == null || mi === '' ? 0 : +mi;
  if (ap) { ap = String(ap).toLowerCase(); if (h < 1 || h > 12) return null; if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; }
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
// "9:00-10:30", "9am-5pm", "11-1pm" (an am/pm on one side is shared), "9-10" only where `bare` (a timetable); returns { start, end, bad, rest }
const TB_RANGE = /(^|\s)(?:from\s+|at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to|到)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?=[\s,.;)]|$)/i;
// Chinese clock words -> HH:MM, so the range / time readers above work on them: 下午3点 -> 15:00, 9点半 -> 09:30, 上午9:30 -> 09:30
function tbZhClock(s) {
  const num = x => (typeof kwZhNum === 'function' ? kwZhNum(x) : parseFloat(x));
  const conv = (period, h, mi) => {
    if (period) { if (h < 1 || h > 12) return null; if ((period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里' || period === '中午') && h < 12) h += 12; else if ((period === '凌晨' || period === '清晨') && h === 12) h = 0; }
    return h > 23 || mi > 59 ? null : tbHM(h * 60 + mi);
  };
  s = s.replace(/(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里)\s*(\d{1,2}):(\d{2})/g, (m, p, h, mi) => conv(p, +h, +mi) || m);
  s = s.replace(/(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里)\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})(?:点|时)(半|(\d{1,2})分?)?(?:钟)?/g, (m, p, h, half, mi) => conv(p, num(h), half === '半' ? 30 : +(mi || 0)) || m);
  s = s.replace(/(?<![\d.第])(\d{1,2})点(半|(\d{1,2})分?)?(?:钟)?(?!\d)/g, (m, h, half, mi) => conv('', +h, half === '半' ? 30 : +(mi || 0)) || m);
  s = s.replace(/(?<![\p{L}\d])([一二两三四五六七八九十]{1,3})点(半|(\d{1,2})分|钟)/gu, (m, h, half, mi) => conv('', num(h), half === '半' ? 30 : +(mi || 0)) || m);
  return s.replace(/([\u4e00-\u9fff])(\d{1,2}:\d{2})/g, '$1 $2').replace(/(\d{1,2}:\d{2})([\u4e00-\u9fff])/g, '$1 $2');
}
function tbRange(s, bare) {
  s = tbZhClock(s);
  const m = s.match(TB_RANGE); if (!m) return null;
  const [all, pre, h1, m1, a1, h2, m2, a2] = m;
  if (!bare && m1 == null && m2 == null && !a1 && !a2) return null; // "2-3" is not a time without a colon or am/pm
  const H1 = +h1, H2 = +h2; let A1 = a1 ? a1.toLowerCase() : null, A2 = a2 ? a2.toLowerCase() : null, a, b;
  if (A2 && !A1) A1 = (H1 % 12) > (H2 % 12) ? (A2 === 'am' ? 'pm' : 'am') : A2; // 11-1pm starts in the morning
  a = tbClock(H1, m1, A1);
  if (A1 && !A2) { b = tbClock(H2, m2, A1); if (a != null && b != null && b <= a) b = tbClock(H2, m2, A1 === 'am' ? 'pm' : 'am'); } // 9am-5
  else if (!A1 && !A2) { b = tbClock(H2, m2, null); if (a != null && b != null && b <= a && H2 <= 12) b += 720; } // 9:00-5:00
  else b = tbClock(H2, m2, A2);
  if (a == null || b == null) return null;
  const bad = b <= a || b > 1439;
  return { start: tbHM(a), end: bad ? null : tbHM(b), bad, rest: s.replace(all, pre || ' ') };
}
// one time: "9am", "at 2:30 pm", "14:00"
function tbTime(s) {
  s = tbZhClock(s);
  let r = null;
  let rest = s.replace(/(^|\s)(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=[\s,.;)]|$)/i, (m, pre, h, mi, ap) => { const v = tbClock(+h, mi, ap); if (v == null) return m; r = v; return pre || ' '; });
  if (r == null) rest = s.replace(/(^|\s)(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=[\s,.;)]|$)/i, (m, pre, h, mi) => { r = +h * 60 + +mi; return pre || ' '; });
  return r == null ? null : { time: tbHM(r), rest };
}
// "remind 30m", "remind 1 day before", "remind on time": minutes before; any number of them
function tbRemind(s) {
  const list = [];
  let rest = s.replace(/(^|\s)remind(?:er)?s?\s+(?:me\s+)?(?:(\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)?|(on\s*time|now))(?:\s+before)?(?=\s|$)/gi, (m, pre, n, u, z) => { list.push(z ? 0 : Math.round(parseFloat(n) * TB_UNIT[(u || 'm').toLowerCase()])); return pre; });
  const zhUnit = { '分钟': 1, '分': 1, '小时': 60, '天': 1440, '周': 10080, '星期': 10080 };
  const zhNum = x => (x === '半' ? 0.5 : typeof kwZhNum === 'function' ? kwZhNum(x) : parseFloat(x));
  rest = rest.replace(/(?:提前\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+|半)\s*(分钟|小时|星期|天|周|分)\s*提醒|提醒\s*提前\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+|半)\s*(分钟|小时|星期|天|周|分))/g,
    (m, n1, u1, n2, u2) => { list.push(Math.round(zhNum(n1 || n2) * zhUnit[u1 || u2])); return ' '; });
  rest = rest.replace(/(?:准时提醒|到时提醒)/g, () => { list.push(0); return ' '; });
  return { rest, list: [...new Set(list)] };
}
// dates the quick-add parser does not read on its own: "20 Nov", "20th of November", "Nov 20 2026" (→ 2026-11-20); a weekday beside a date is dropped ("Mon 16 Nov")
function tbDates(s) {
  const iso = (mo, d, y) => `${y}-${pad(MO[mo.slice(0, 3).toLowerCase()] + 1)}-${pad(+d)}`;
  s = s.replace(new RegExp('(^|\\s)' + WDRE + '\\.?,?\\s+(?=(?:\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?\\s+)?' + MORE + '\\b|\\d{4}-\\d{2}-\\d{2})', 'gi'), '$1');
  s = s.replace(new RegExp('(^|\\s)(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+' + MORE + '\\.?,?\\s+(\\d{4})(?=[\\s,.;:)]|$)', 'gi'), (m, pre, d, mo, y) => ` ${iso(mo, d, y)} `);
  s = s.replace(new RegExp('(^|\\s)' + MORE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?=[\\s,.;:)]|$)', 'gi'), (m, pre, mo, d, y) => ` ${iso(mo, d, y)} `);
  return s.replace(new RegExp('(^|\\s)(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+' + MORE + '\\b\\.?', 'gi'), (m, pre, d, mo) => `${pre}${mo} ${d}`);
}
// a line that is only a date ("Friday", "Nov 24", "2026-11-24", "Mon 16 Nov:") → 'YYYY-MM-DD', else null
function tbHeaderDate(text, ctx) {
  const t = tbDates(' ' + String(text).replace(/^#{1,6}\s+/, '').replace(/[:：]\s*$/, '') + ' ').replace(/\s+/g, ' ').trim();
  if (!t || /\d{1,2}:\d{2}|\b(?:am|pm)\b/i.test(t)) return null;
  const p = parseQuick(t, ctx.lists, ctx.base, {});
  return p.due && !p.repeat && p.title === t ? p.due : null;
}
function tbColourName(v) { v = String(v).toLowerCase().replace(/^#/, ''); return /^[0-9a-f]{6}$/.test(v) ? '#' + v : TB_COLOURS[v] || ''; }
function tbColour(s, hash) { // "colour:red" anywhere; "#red" / "#34b36b" too where tags do not exist (timetable, habits)
  let color = '';
  s = s.replace(/(^|\s)(?:colou?r\s*[:=]|颜色\s*[:：=])\s*(#?[0-9a-f]{6}|[a-z]+|[\u4e00-\u9fff]{1,3})(?=\s|$)/i, (m, pre, v) => { color = tbColourName(v); return color ? pre : m; });
  if (!color && hash) s = s.replace(/(^|\s)#([0-9a-f]{6}|[a-z]+|[\u4e00-\u9fff]{1,3})(?=\s|$)/gi, (m, pre, v) => { const c = tbColourName(v); if (!c || color) return m; color = c; return pre; });
  return { color, rest: s };
}
function tbDayIdx(w) {
  w = String(w).toLowerCase(); if (w.length < 3) return -1;
  let i = TB_WD.findIndex(f => f.startsWith(w)); if (i < 0 && w.endsWith('s')) i = TB_WD.findIndex(f => f.startsWith(w.slice(0, -1)));
  return i;
}
// days of the week in a line: "Mon", "Mon, Wed & Fri", "Mon-Fri", "weekdays", "weekends", "daily" → { days: [0-6], rest }
function tbDays(s) {
  const days = new Set(), all = () => [0, 1, 2, 3, 4, 5, 6].forEach(d => days.add(d));
  s = s.replace(/(^|\s)(?:every|each|on)\s+(?=(?:sun|mon|tue|wed|thu|fri|sat|week|day))/gi, '$1');
  s = s.replace(new RegExp('(^|[\\s,])(?:weekdays?|every\\s*weekday)' + TB_END, 'gi'), (m, pre) => { [1, 2, 3, 4, 5].forEach(d => days.add(d)); return pre + '\u0001'; });
  s = s.replace(new RegExp('(^|[\\s,])weekends?' + TB_END, 'gi'), (m, pre) => { days.add(6); days.add(0); return pre + '\u0001'; });
  s = s.replace(new RegExp('(^|[\\s,])(?:every\\s*day|everyday|daily|all\\s+week)' + TB_END, 'gi'), (m, pre) => { all(); return pre + '\u0001'; });
  s = s.replace(new RegExp('(^|[\\s,])(' + TB_W + ')\\s*(?:-|–|—|to|through|thru)\\s*(' + TB_W + ')' + TB_END, 'gi'), (m, pre, a, b) => {
    const i = tbDayIdx(a), j = tbDayIdx(b); if (i < 0 || j < 0) return m;
    for (let d = i; ; d = (d + 1) % 7) { days.add(d); if (d === j) break; }
    return pre + '\u0001';
  });
  s = s.replace(new RegExp('(^|[\\s,&+(])(' + TB_W + ')' + TB_END, 'gi'), (m, pre, w) => { const i = tbDayIdx(w); if (i < 0) return m; days.add(i); return pre + '\u0001'; });
  // Chinese weekdays: 周一 / 星期三 / 周一至周五 / 工作日 / 周末 / 每天 (每 in 每周一 is not part of the title)
  const zwd = c => ({ '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 }[c]);
  s = s.replace(/每(?=(?:周|星期|礼拜)[一二三四五六日天])/g, '');
  s = s.replace(/(?:每个)?工作日/g, () => { [1, 2, 3, 4, 5].forEach(d => days.add(d)); return '\u0001'; });
  s = s.replace(/(?:每个)?周末/g, () => { days.add(6); days.add(0); return '\u0001'; });
  s = s.replace(/(?:每天|每日)/g, () => { all(); return '\u0001'; });
  s = s.replace(/(?:周|星期|礼拜)([一二三四五六日天])\s*(?:-|–|—|至|到)\s*(?:周|星期|礼拜)?([一二三四五六日天])/g, (m, a, b) => {
    for (let d = zwd(a); ; d = (d + 1) % 7) { days.add(d); if (d === zwd(b)) break; }
    return '\u0001';
  });
  s = s.replace(/(?:周|星期|礼拜)([一二三四五六日天])/g, (m, a) => { days.add(zwd(a)); return '\u0001'; });
  s = s.replace(/\u0001(?:\s*(?:,|，|、|&|\+|and|和)\s*\u0001)*/g, ' ');
  return { days: [...days].sort((a, b) => a - b), rest: s };
}
const TB_ZWD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const tbDayNames = days => { const o = [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)); return o.length === 7 ? '每天' : o.length === 5 && !days.includes(0) && !days.includes(6) ? '周一至周五' : o.map(d => TB_ZWD[d]).join('、'); };
const tbRep = r => (!r ? '' : r.days && r.days.length ? (r.days.join() === '1,2,3,4,5' ? '每工作日' : '每' + [1, 2, 3, 4, 5, 6, 0].filter(d => r.days.includes(d)).map(d => TB_ZWD[d]).join('、')) : r.every > 1 ? `每 ${r.every} ${{ day: '天', week: '周', month: '月', year: '年' }[r.unit] || r.unit}` : '每' + ({ day: '天', week: '周', month: '月', year: '年' }[r.unit] || r.unit));
// the leading emoji of a line (a habit's or a countdown's icon)
function tbIcon(s) { const m = s.trim().match(/^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u); return m ? { icon: m[1], rest: s.trim().slice(m[0].length) } : { icon: '', rest: s }; }

// the lines of a text: blank lines and "// comments" dropped, indentation measured (a tab counts as two spaces)
function tbLines(text) {
  const out = [];
  String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    if (!raw.trim() || /^\s*(?:\/\/|<!--)/.test(raw)) return;
    const s = raw.trim(); if (/^(?:```|~~~)/.test(s)) return; // an AI often wraps its answer in a code block
    out.push({ n: i + 1, indent: raw.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length, s });
  });
  return out;
}
// where a "Work > Website" path lives now: the id of the last list, or null when something on the way is missing
function tbFindList(path, lists) {
  let parent = '', id = null;
  for (const name of path) {
    const k = name.toLowerCase(), l = lists.find(x => (x.parent || '') === parent && String(x.name).toLowerCase() === k) || (!parent && (k === 'inbox' || k === '收件箱') ? lists.find(x => x.id === 'inbox') : null);
    if (!l) return null; id = l.id; parent = l.id;
  }
  return id;
}

/* ---------- tasks, calendar, timeline ---------- */
function tbTask(line, mode, st, ctx, W) {
  let s = line.s, status = 'open';
  const mk = s.match(/^\[([ xX-])\]\s*/); if (mk) { status = /x/i.test(mk[1]) ? 'done' : mk[1] === '-' ? 'wontdo' : 'open'; s = s.slice(mk[0].length); }
  s = ' ' + s + ' ';
  const rm = tbRemind(s); s = tbDates(rm.rest);
  const pq = x => parseQuick(x.trim(), ctx.lists, ctx.base, { subjects: ctx.subjects, contacts: ctx.contacts });
  let p, start = null, due = null, time = null, dur = 0, title = '';
  if (mode === 'timeline') {
    const fr = s.replace(/(^|\s)from\s+(.+?)\s+(?:to|through|thru)\s+(.+?)\s*$/i, (m, pre, a, b) => `${pre} ${a} -> ${b} `).replace(/(^|\s)从\s*(.+?)\s*到\s*(.+?)\s*$/, (m, pre, a, b) => `${pre} ${a} -> ${b} `);
    s = (tbTime(fr) || { rest: fr }).rest;
    const parts = s.split(/\s*(?:->|→|=>|\.\.)\s*/);
    if (parts.length > 1) {
      const left = parts[0], right = parts.slice(1).join(' '), pl = pq(left), pr = pq(right);
      const lOnly = !!pl.due && pl.title === left.trim(), rOnly = !!pr.due && pr.title === right.trim();
      p = { ...pl, tags: [...new Set([...pl.tags, ...pr.tags])], priority: Math.max(pl.priority, pr.priority), listId: pl.listId || pr.listId, repeat: pl.repeat || pr.repeat, until: pl.until || pr.until, subjectId: pl.subjectId || pr.subjectId, kind: pl.kind || pr.kind, contactIds: [...new Set([...pl.contactIds, ...pr.contactIds])] };
      title = lOnly ? (rOnly ? '' : pr.title) : pl.title;
      start = pl.due; due = pr.due;
      if (!start && due) start = due;
      else if (start && !due) { W.warn(line.n, '箭头后无法读取结束日期，因此只使用了开始日期。'); due = start; }
    } else {
      let n = 0; s = s.replace(/(^|\s)for\s+(\d+)\s*(d|days?|w|wks?|weeks?)(?=\s)/i, (m, pre, k, u) => { n = +k * (/^w/i.test(u) ? 7 : 1); return pre; }).replace(/(?:持续|为期)\s*(\d+)\s*(天|周|星期)/, (m, k, u) => { n = +k * (u === '天' ? 1 : 7); return ' '; });
      p = pq(s); title = p.title; start = p.due; due = p.due;
      if (n > 0 && start) due = ymd(addDays(pYmd(start), n - 1));
    }
    if (start && due && start > due) { [start, due] = [due, start]; W.warn(line.n, '结束日期在开始日期之前，因此两个日期已交换。'); }
    if (!start) W.warn(line.n, '未找到日期，因此它不会显示在时间线上。');
  } else {
    const r = tbRange(s, false);
    if (r) { s = r.rest; time = r.start; if (r.end) dur = toMin(r.end) - toMin(r.start); else W.warn(line.n, '时间范围的结束不晚于开始，因此只使用了开始时间。'); }
    else { const c = tbTime(s); if (c) { s = c.rest; time = c.time; } }
    p = pq(s); title = p.title; due = p.due || st.date || (time ? ymd(ctx.base) : null);
    if (mode === 'calendar' && !due) W.warn(line.n, '未找到日期（请在其上方放一行日期），因此添加时没有日期。');
  }
  title = tbClean(title);
  if (!title) { W.skip(line.n, '需要标题。'); return null; }
  if (rm.list.length && !due) W.warn(line.n, '提醒需要日期，因此已忽略。');
  return { k: 'task', n: line.n, title, due, start: mode === 'timeline' ? start : null, time, dur: dur || p.dur || 0, priority: p.priority, tags: p.tags, listPath: st.path, listId: p.listId, section: st.section, repeat: p.repeat, until: p.until, status, notes: p.notes || '', cf: p.cf || null, rems: due ? rm.list : [], subs: [], contactIds: p.contactIds, kind: p.kind, subjectId: p.subjectId };
}
function tbParseTasks(text, mode, ctx, W) {
  const items = [], newLists = [], seen = new Set(), st = { date: null, path: null, section: null };
  let parent = null;
  for (const line of tbLines(text)) {
    if (items.length >= TB_MAX) { W.warn(line.n, `只读取了前 ${TB_MAX} 行。`); break; }
    let s = line.s;
    if (s.startsWith('>')) { if (!parent) { W.warn(line.n, '“>”笔记行上方需要有任务。'); continue; } parent.notes += (parent.notes ? '\n' : '') + s.replace(/^>\s?/, ''); continue; }
    const h = s.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const name = h[2].trim().replace(/[:：]$/, ''); parent = null;
      if (mode === 'calendar') { const d = tbHeaderDate(name, ctx); if (d) st.date = d; else W.warn(line.n, `标题“${name}”已忽略：在日历格式中，标题是日期。`); continue; }
      if (h[1].length === 1) {
        const path = name.split(/\s*[>›»]\s*/).map(x => x.trim()).filter(Boolean); st.path = path.length ? path : null; st.section = null;
        if (path.length && tbFindList(path, ctx.lists) == null && !seen.has(path.join('\u0001').toLowerCase())) { seen.add(path.join('\u0001').toLowerCase()); newLists.push(path); }
      } else st.section = name || null;
      continue;
    }
    s = s.replace(TB_BULLET, '');
    if (mode === 'calendar') { const d = tbHeaderDate(s, ctx); if (d) { st.date = d; parent = null; continue; } }
    if (parent && line.indent > parent.indent) { // a subtask: plain text
      const m = s.match(/^\[([ xX-])\]\s*/); const done = !!m && /x/i.test(m[1]); if (m) s = s.slice(m[0].length);
      if (s.trim()) parent.subs.push({ title: s.trim(), done }); continue;
    }
    const it = tbTask({ ...line, s }, mode, st, ctx, W); if (!it) { parent = null; continue; }
    it.indent = line.indent; items.push(it); parent = it;
  }
  return { items, newLists };
}

/* ---------- timetable slots ---------- */
function tbParseSlots(text, ctx, W) {
  const items = [], st = { days: null };
  for (const line of tbLines(text)) {
    if (items.length >= TB_MAX) { W.warn(line.n, `只读取了前 ${TB_MAX} 行。`); break; }
    let s = line.s;
    if (s.startsWith('>')) { const last = items[items.length - 1]; if (!last) W.warn(line.n, '“>”笔记行上方需要有时段。'); else last.notes += (last.notes ? '\n' : '') + s.replace(/^>\s?/, ''); continue; }
    s = s.replace(/^#{1,6}\s+/, '').replace(TB_BULLET, '');
    const hd = tbDays(' ' + s.replace(/[:：]\s*$/, '') + ' '); if (hd.days.length && !tbClean(hd.rest)) { st.days = hd.days; continue; } // a line of only days: the slots below use them
    s = ' ' + s + ' ';
    let loc = ''; s = s.replace(/\(([^()]*)\)|（([^（）]*)）/, (m, a, b) => { loc = (a || b).trim().slice(0, 60); return ' '; });
    const rm = tbRemind(s); s = rm.rest;
    const cl = tbColour(s, true); s = cl.rest.replace(/(^|\s)#([\w\u4e00-\u9fff-]+)(?=\s)/g, (m, pre, g) => { W.warn(line.n, `“#${g}”不是颜色名称，因此已忽略。`); return pre; });
    const dy = tbDays(s); s = dy.rest; const days = dy.days.length ? dy.days : st.days || [];
    let t0 = null, t1 = null; const r = tbRange(s, true);
    if (r) { s = r.rest; t0 = r.start; t1 = r.end; if (r.bad) W.warn(line.n, '结束时间不晚于开始时间，因此使用了一小时时段。'); }
    else { const c = tbTime(s); if (c) { s = c.rest; t0 = c.time; } }
    let dur = 0; s = s.replace(/(^|\s)for\s+(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)(?=\s)/i, (m, pre, n, u) => { dur = Math.round(parseFloat(n) * (/^h/i.test(u) ? 60 : 1)); return pre; }).replace(/(?:持续|时长|用时)\s*(半小时|(\d+(?:\.\d+)?)\s*(小时|分钟|分))/, (m, all, n, u) => { dur = all === '半小时' ? 30 : Math.round(parseFloat(n) * (u === '小时' ? 60 : 1)); return ' '; });
    if (t0 && !t1) t1 = tbHM(Math.min(toMin(t0) + (dur || 60), 1439));
    const title = tbClean(s).replace(/^(?:(?:from|at|on|every)\s+)+/i, '').replace(/(?:\s+(?:from|at|on|every))+$/i, '');
    if (!days.length) { W.skip(line.n, '需要星期，例如周一、周一至周五或工作日（英文 Mon、weekdays 亦可）。'); continue; }
    if (!t0) { W.skip(line.n, '需要时间，例如 9:00-10:30 或上午9点-10点半。'); continue; }
    if (!title) { W.skip(line.n, '需要标题。'); continue; }
    items.push({ k: 'slot', n: line.n, title: title.slice(0, 80), days, start: t0, end: t1, color: cl.color, loc, notes: '', remind: rm.list.length ? rm.list[0] : null });
  }
  // overlaps with what is already there, or with each other (a warning only: two things at once is allowed)
  items.forEach((it, i) => {
    const hit = [...S.slots.filter(o => o.days.some(d => it.days.includes(d)) && toMin(it.start) < toMin(o.end) && toMin(it.end) > toMin(o.start)).map(o => o.title), ...items.slice(0, i).filter(o => o.days.some(d => it.days.includes(d)) && toMin(it.start) < toMin(o.end) && toMin(it.end) > toMin(o.start)).map(o => o.title)];
    if (hit.length) W.warn(it.n, `与 ${[...new Set(hit)].join('、')} 重叠。`);
  });
  return { items, newLists: [] };
}

/* ---------- notes ---------- */
function tbParseNotes(text, ctx, W) {
  const items = []; let cur = null, fence = false;
  String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach((l, i) => {
    if (/^\s*(?:```|~~~)/.test(l)) fence = !fence;
    const h = !fence && l.match(/^#\s+(.+?)\s*$/);
    if (h) {
      const tags = [], title = h[1].replace(/(^|\s)#([\w\u4e00-\u9fff-]+)(?=\s|$)/g, (m, pre, g) => { tags.push(g.toLowerCase()); return pre; }).trim();
      cur = { k: 'note', n: i + 1, title: title.slice(0, 200), tags: [...new Set(tags)], lines: [] }; items.push(cur); return;
    }
    if (!cur) { if (!l.trim()) return; cur = { k: 'note', n: i + 1, title: '', tags: [], lines: [] }; items.push(cur); }
    cur.lines.push(l);
  });
  const out = [];
  for (const it of items) { it.body = it.lines.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, ''); delete it.lines; if (it.title || it.body) out.push(it); }
  if (out.length > TB_MAX) { W.warn(0, `只读取了前 ${TB_MAX} 篇笔记。`); out.length = TB_MAX; }
  if (out.length && !out.some(n => n.title)) W.warn(out[0].n, '未找到“# 标题”行，因此这是一篇笔记，标题取自第一行。');
  return { items: out, newLists: [] };
}

/* ---------- habits and countdowns ---------- */
function tbParseHabits(text, ctx, W) {
  const items = [];
  for (const line of tbLines(text)) {
    if (items.length >= TB_MAX) { W.warn(line.n, `只读取了前 ${TB_MAX} 行。`); break; }
    let s = line.s; if (s.startsWith('>')) { W.warn(line.n, '习惯没有笔记，因此此行已忽略。'); continue; }
    s = s.replace(/^#{1,6}\s+/, '').replace(TB_BULLET, '');
    const ic0 = tbIcon(s); s = ' ' + ic0.rest + ' ';
    const cl = tbColour(s, true); s = cl.rest.replace(/(^|\s)#([\w\u4e00-\u9fff-]+)(?=\s)/g, (m, pre, g) => { W.warn(line.n, `“#${g}”不是颜色名称，因此已忽略。`); return pre; });
    let per = 'day', n = 1, found = false;
    s = s.replace(/(?:每(周|星期|月|天|日)|一(周|星期|月))\s*(\d{1,2}|[一二两三四五六七八九十]+)\s*次/, (m, a, b, k) => { n = typeof kwZhNum === 'function' ? kwZhNum(k) : +k; per = (a || b) === '月' ? 'month' : (a === '天' || a === '日') ? 'day' : 'week'; found = true; return ' '; })
      .replace(/(\d{1,2})\s*次\s*(?:\/|每)\s*(周|星期|月)/, (m, k, u) => { n = +k; per = u === '月' ? 'month' : 'week'; found = true; return ' '; });
    if (!found) s = s.replace(/(^|\s)(\d{1,2})\s*(?:(?:x|×|times?|days?)\s*(?:(?:\/|a|per|each|every)\s*)?|\/\s*)(week|month|day)(?=\s|$)/i, (m, pre, k, u) => { n = +k; per = u.toLowerCase(); found = true; return pre; });
    if (!found) s = s.replace(/(?:每天|每日)/, () => { found = true; return ' '; })
      .replace(/(?:每周|每星期)/, () => { per = 'week'; found = true; return ' '; })
      .replace(/每月/, () => { per = 'month'; found = true; return ' '; });
    if (!found) s = s.replace(/(^|\s)(?:every\s*day|everyday|daily|each\s+day)(?=\s|$)/i, (m, pre) => { found = true; return pre; })
      .replace(/(^|\s)(?:weekly|every\s+week|once\s+a\s+week)(?=\s|$)/i, (m, pre) => { per = 'week'; found = true; return pre; })
      .replace(/(^|\s)(?:monthly|every\s+month|once\s+a\s+month)(?=\s|$)/i, (m, pre) => { per = 'month'; found = true; return pre; });
    const max = per === 'day' ? 1 : per === 'week' ? 7 : 31;
    if (n < 1) n = 1; if (n > max) { W.warn(line.n, `每${{ day: '天', week: '周', month: '月' }[per]}最多 ${max} 次，因此目标已降为 ${max}。`); n = max; }
    const name = tbClean(s);
    if (!name) { W.skip(line.n, '需要名称。'); continue; }
    items.push({ k: 'habit', n: line.n, name: name.slice(0, 80), icon: ic0.icon, color: cl.color, goal: { per, n } });
  }
  items.forEach(it => { if (S.habits.some(h => h.name.toLowerCase() === it.name.toLowerCase())) W.warn(it.n, `你已经有一个名为“${it.name}”的习惯；这会再添加一个。`); });
  return { items, newLists: [] };
}
function tbParseCountdowns(text, ctx, W) {
  const items = [];
  for (const line of tbLines(text)) {
    if (items.length >= TB_MAX) { W.warn(line.n, `只读取了前 ${TB_MAX} 行。`); break; }
    let s = line.s;
    if (s.startsWith('>')) { const last = items[items.length - 1]; if (!last) W.warn(line.n, '“>”笔记行上方需要有倒计时。'); else last.note += (last.note ? '\n' : '') + s.replace(/^>\s?/, ''); continue; }
    s = s.replace(/^#{1,6}\s+/, '').replace(TB_BULLET, '');
    const ic0 = tbIcon(s); s = ' ' + ic0.rest + ' ';
    const cl = tbColour(s, false); s = cl.rest;
    const rm = tbRemind(s); s = rm.rest;
    let repeat = ''; s = s.replace(/(^|\s)(?:every\s+year|each\s+year|yearly|annual(?:ly)?)(?=\s)/i, (m, pre) => { repeat = 'year'; return pre; }).replace(/每年(?:一次)?/, () => { repeat = 'year'; return ' '; });
    s = tbDates(s); let time = ''; const c = tbTime(s); if (c) { s = c.rest; time = c.time; }
    const p = parseQuick(s.trim(), ctx.lists, ctx.base, {}), name = tbClean(p.due && p.title === s.trim() ? '' : p.title);
    if (!name) { W.skip(line.n, '需要名称。'); continue; }
    if (!p.due) { W.skip(line.n, `“${name}”需要日期，例如 12月25日或 2026-12-25。`); continue; }
    items.push({ k: 'countdown', n: line.n, name: name.slice(0, 120), date: p.due, time, repeat, remind: rm.list, tags: p.tags, listId: p.listId || '', icon: ic0.icon, color: cl.color, note: '' });
  }
  return { items, newLists: [] };
}

/* ---------- the entry point of the parser ---------- */
function tbParse(text, kind, ctx = {}) {
  ctx = { base: ctx.base || new Date(), lists: ctx.lists || S.lists, contacts: ctx.contacts || S.contacts, subjects: ctx.subjects || (typeof scOf === 'function' ? scOf('subject') : []), listId: ctx.listId || '', home: ctx.home || '' };
  const warns = [], W = { warn: (n, msg) => warns.push({ n, msg, skip: false }), skip: (n, msg) => warns.push({ n, msg, skip: true }) };
  const r = kind === 'timetable' ? tbParseSlots(text, ctx, W) : kind === 'notes' ? tbParseNotes(text, ctx, W) : kind === 'habits' ? tbParseHabits(text, ctx, W) : kind === 'countdowns' ? tbParseCountdowns(text, ctx, W)
    : tbParseTasks(text, kind === 'calendar' || kind === 'timeline' ? kind : 'tasks', ctx, W);
  warns.sort((a, b) => a.n - b.n);
  return { kind, items: r.items, newLists: r.newLists, warns, count: r.items.length, subs: r.items.reduce((n, x) => n + (x.subs ? x.subs.length : 0), 0), skipped: warns.filter(x => x.skip).length };
}

/* ---------- writing ---------- */
function tbEnsure(path, made) { // the list at the end of a path, creating what is missing (parent first)
  let parent = '', id = null;
  for (const name of path) {
    let l = S.lists.find(x => (x.parent || '') === parent && String(x.name).toLowerCase() === name.toLowerCase());
    if (!l) { l = { id: uid(), name: name.slice(0, 80), color: COLORS[S.lists.length % COLORS.length][0], sections: [], created: Date.now(), parent: parent || null }; S.lists.push(l); made.lists.push(l.id); }
    id = l.id; parent = l.id;
  }
  return id;
}
function tbSection(listId, name, made) {
  const l = S.lists.find(x => x.id === listId); if (!l) return;
  if (!Array.isArray(l.sections)) l.sections = [];
  if (!l.sections.includes(name)) { l.sections.push(name); made.sections.push([listId, name]); }
}
function tbCommit(P, ctx = {}) {
  const made = { kind: P.kind, tasks: [], slots: [], notes: [], habits: [], countdowns: [], lists: [], sections: [] }, now = Date.now(), N = P.items.length;
  if (!N) return made;
  if (P.kind === 'timetable') {
    const colourOf = new Map(S.slots.map(x => [x.title.toLowerCase(), x.color]));
    P.items.forEach((it, i) => {
      const color = it.color || colourOf.get(it.title.toLowerCase()) || COLORS[(S.slots.length + i) % COLORS.length][0]; colourOf.set(it.title.toLowerCase(), color);
      const d = { id: uid(), title: it.title, days: [...it.days], start: it.start, end: it.end, color, loc: it.loc || '', notes: it.notes || '', remind: it.remind, created: now };
      S.slots.push(d); made.slots.push(d.id);
    });
  } else if (P.kind === 'notes') {
    P.items.forEach((it, i) => {
      const n = newNote({ title: it.title, body: it.body, tags: [...it.tags], created: now - i, updated: now - i }); if (ctx.home) { noteSetHome(n, ctx.home); n.updated = now - i; }
      S.notes.push(n); made.notes.push(n.id);
    });
  } else if (P.kind === 'habits') {
    P.items.forEach((it, i) => {
      const h = { id: uid(), name: it.name, icon: it.icon || HABIT_ICONS[(S.habits.length) % 8], color: it.color || COLORS[(S.habits.length + 5) % COLORS.length][0], goal: { ...it.goal }, created: todayStr(), log: {} };
      S.habits.push(h); made.habits.push(h.id);
    });
  } else if (P.kind === 'countdowns') {
    P.items.forEach(it => {
      const c = cdNormalise({ id: uid(), name: it.name, date: it.date, time: it.time, tz: '', icon: it.icon, color: it.color, note: it.note || '', listId: it.listId, projectId: '', tags: [...it.tags], taskId: '', repeat: it.repeat, remind: [...it.remind], archived: false, created: now });
      S.countdowns.push(c); made.countdowns.push(c.id);
    });
  } else {
    const all = S.tasks.map(x => x.order || 0), lo = Math.min(0, ...all), hi = Math.max(0, ...all), bottom = (S.settings.tasks || {}).addPos === 'bottom';
    const defList = S.settings.tasks && S.settings.tasks.defList && S.lists.some(l => l.id === S.settings.tasks.defList) ? S.settings.tasks.defList : 'inbox';
    P.items.forEach((it, i) => {
      const listId = it.listPath ? tbEnsure(it.listPath, made) : it.listId || (ctx.listId && S.lists.some(l => l.id === ctx.listId) ? ctx.listId : '') || (it.kind && typeof scWorkList === 'function' ? scWorkList() : defList);
      const t = newTask({ title: it.title, notes: it.notes || '', listId, due: it.due || null, time: it.time || null, ...(it.dur ? { dur: it.dur } : {}), priority: it.priority || 0, tags: [...it.tags], subtasks: it.subs.map(x => ({ id: uid(), title: x.title, done: x.done })), repeat: it.repeat || null, ...(it.repeat && it.until ? { until: it.until } : {}), section: it.section || null, ...(it.start ? { start: it.start } : {}), ...(it.kind ? { kind: it.kind } : {}), ...(it.subjectId ? { subjectId: it.subjectId } : {}), ...(it.contactIds.length ? { contactIds: [...it.contactIds] } : {}) });
      if (it.status === 'done') { t.status = 'done'; t.doneAt = now; } else if (it.status === 'wontdo') t.status = 'wontdo';
      if (it.rems.length && t.due) remsSet(t, it.rems);
      prefNewTask(t, null); if (it.cf) kwExtras(t, { cf: it.cf });
      t.order = bottom ? hi + 1000 * (i + 1) : lo - 1000 * (N - i); // the text's own order: the first line ends up on top (or, if new tasks go to the bottom, first of the new ones)
      if (it.section) tbSection(listId, it.section, made);
      S.tasks.push(t); made.tasks.push(t.id);
    });
  }
  save(); return made;
}
function tbUndo(made) {
  const gone = id => made.tasks.includes(id) || made.slots.includes(id) || made.notes.includes(id) || made.habits.includes(id) || made.countdowns.includes(id);
  S.tasks = S.tasks.filter(x => !gone(x.id)); S.slots = S.slots.filter(x => !gone(x.id)); S.notes = S.notes.filter(x => !gone(x.id)); S.habits = S.habits.filter(x => !gone(x.id)); S.countdowns = S.countdowns.filter(x => !gone(x.id));
  for (const [lid, name] of made.sections) { const l = S.lists.find(x => x.id === lid); if (l && Array.isArray(l.sections) && !S.tasks.some(t => t.listId === lid && t.section === name)) l.sections = l.sections.filter(x => x !== name); }
  for (const id of [...made.lists].reverse()) if (!S.tasks.some(t => t.listId === id) && !S.lists.some(l => l.parent === id)) S.lists = S.lists.filter(l => l.id !== id); // only lists nobody has used since
  save();
}
const tbCountLabel = P => { const [one, many] = TB_NOUN[P.kind]; return `${P.count} 个${P.count === 1 ? one : many}`; };

/* ---------- the "copy syntax for AI" text ---------- */
const TB_DOC = {
  tasks: `每行一个任务。关键词可以直接写在行内，中文和英文都可以（例如「明天」「每周五」「紧急」「提前1小时提醒」，或 tomorrow、every Friday、!high）：
- 日期：今天、明天、后天、大后天、周五、下周五、本周五、12月1日、2026-12-01、3天后、月底、周末；英文 today、tomorrow、fri、next fri、Dec 1、2026-12-01、in 3 days、end of month
- 时间：9:00、下午3点、9点半、上午9:30；英文 9:00、3pm、9.30am、at 15:00
- 时间范围：9:00-10:30、下午3点到4点半；英文 9:00-10:30、3-4.30pm
- 时长：持续45分钟、持续1.5小时；英文 for 45m、for 1.5h
- 优先级：!高、!中、!低（或 !high、!medium、!low；独立写「紧急」或「重要」也是高优先级）
- 标签：#标签，多个标签写多个 #；标签：工作、紧急；提醒：提前30分钟提醒、提前1小时提醒、提前1天提醒、准时提醒（英文 remind 30m before）
- 重复：每天、每周、每周一三五、每工作日、每月、每月1日、每年、每2周、直到2026-12-31；英文 every day、every week、every Mon, Wed、weekdays、every month、every year、every 2 weeks、until 2026-12-31
- 已完成：以 [x] 开头；不做：以 [-] 开头
结构：
- 以 # 清单名 开头的行开始一个清单；# 清单名 > 项目名 表示清单中的项目（清单和项目不存在时会自动创建；没有 # 行的任务进入收件箱）
- ## 分区名 把其后的任务放入看板分区
- 缩进一行（两个空格）表示子任务
- 以 > 开头的缩进一行是其上方任务的笔记
示例：
# 工作 > 网站改版
## 设计
设计首页草图 周五 10:00-12:00 !高 #设计 提前1小时提醒
  收集品牌素材
  [x] 选字体
  > 先向 Anna 要标志文件
交房租 每月1日 !高`,
  calendar: `每行一个日程。日期有两种写法：
- 单独一行日期（周五、11月24日、2026-11-24），其后的日程都在这一天；或
- 把日期写在日程行内（牙医 周五 下午2点）
关键词可以直接写在行内，中文和英文都可以：
- 时间：9:00、下午2点、9点半；英文 9:00、3pm、at 15:00；时间范围：9:00-10:30、上午10点-11点
- 时长：持续1小时、持续45分钟（英文 for 1h、for 45m），没有结束时间时使用
- 优先级：!高、!中、!低（!high、!medium、!low）；标签：#工作；提醒：提前1天提醒、提前30分钟提醒（英文 remind 1d before）
- 重复：每周五、每工作日、每天、每月1日（英文 every Friday、weekdays、every day、every month）
- 缩进一行是子任务；以 > 开头的缩进一行是笔记
- [x] 表示已完成，[-] 表示不做
示例：
周五
9:00-10:30 团队站会 #工作
牙医 下午2点 提前1天提醒
11月24日
项目评审 上午10点-11点 !高
  准备幻灯片`,
  timeline: `每行一个事项。开始日期写在行内，结束日期有四种写法：
- 箭头：设计阶段 11月2日 -> 11月20日（英文日期亦可：2 Nov -> 20 Nov）
- 从…到…：开发 从3月23日到4月15日
- 持续天数：测试 4月18日 持续5天（英文 for 5 days、for 2 weeks）
- 只有开始日期：发布 4月25日
中文和英文关键词都可以：优先级 !高 / !中 / !低（!high、!medium、!low），标签 #设计，提醒 提前1天提醒（remind 1d before），[x] 已完成，[-] 不做。
结构与任务相同：# 清单名 开始一个清单（# 清单名 > 项目名 表示项目），## 分区名，缩进一行是子任务，以 > 开头的缩进一行是笔记。
没有日期的事项不会显示在时间线上。`,
  timetable: `每行一个每周重复的时段，包含星期、时间和标题：
- 星期：周一、周一 周三、周一至周五、工作日、周末、每天；英文 Mon、Mon Wed、Mon-Fri、weekdays、weekends、daily
- 时间范围：9:00-10:30、上午9点-10点半、下午2点-3点半；或开始时间加时长：9:00 持续1.5小时（英文 9:00 for 1.5h）
- 地点写在括号里：（4号教室）或 (Room 4)
- 颜色：颜色：蓝、#蓝；英文 colour: blue、#blue、#4772fa
- 提醒：提前10分钟提醒（英文 remind 10m before）
结构：单独一行星期（周四）其后的时段都在这一天；# 清单名 开始一个清单；以 > 开头的缩进一行是其上方时段的笔记。
示例：
周一 周三 9:00-10:30 数学（4号教室） 颜色：蓝
周一至周五 8:15-8:30 点名
周二 14:00-15:30 化学实验（2号实验室） #绿 提前10分钟提醒`,
  notes: `每篇笔记以 # 标题 开头；其后的每一行都是笔记正文，直到下一篇 # 标题。支持 Markdown。
- 标题行末尾的 #标签 会成为笔记的标签：# 会议记录 #工作 #项目
- 以 ## 开头的行是笔记内的小标题
- 没有 # 标题 时，整段文本是一篇笔记，标题取自第一行
示例：
# 读书笔记 #阅读
## 第一章
这一章主要讲……`,
  habits: `每行一个习惯，包含名称和目标频率，中文和英文都可以：
- 每天、每周、每月；英文 daily、weekly、monthly
- 每周3次、每周五次、每月4次、3次/周；英文 3x/week、5 times a week、4 a month
- 颜色：颜色：绿、#绿；英文 colour: green、#green
- 名称开头的表情符号会成为习惯图标
示例：
💧 喝水 每天
🏃 跑步 每周3次 #绿
📚 读20页 每周5次`,
  countdowns: `每行一个倒计时，包含名称和日期，中文和英文都可以：
- 日期：3月12日、2026-12-01、12月1日 上午9点；英文 Dec 25、2026-12-25、12 Dec 9:00
- 每年重复：每年（英文 every year、yearly）
- 标签：#生日；提醒：提前1天提醒、提前1周提醒（英文 remind 1d before）
- 名称开头的表情符号会成为图标
- 以 > 开头的缩进一行是其上方倒计时的笔记
示例：
🎂 Anna 的生日 3月12日 每年 #生日 提前1天提醒
产品发布 2026-12-01 9:00 提前1周提醒`,
};
const TB_EX = {
  tasks: `# 工作 > 网站改版
## 设计
设计首页草图 周五 10:00-12:00 !高 #设计 提前1小时提醒
  收集品牌素材
  [x] 选字体
  > 先向 Anna 要标志文件
审阅文案 明天下午3点 持续45分钟 #审阅
## 发布
在社交媒体发布 12月1日 上午9点 #营销
发送状态邮件 每周五 下午4点 直到2026-12-31 !低
# 个人
交房租 每月1日 !高`,
  calendar: `周五
9:00-10:30 团队站会 #工作
12:30 和团队吃午饭 持续1小时
牙医 下午2点 提前1天提醒
11月24日
项目评审 上午10点-11点 !高
  准备幻灯片
  > 带打印好的报告`,
  timeline: `# 网站改版
设计阶段 11月2日 -> 11月20日 #设计
开发 从3月23日到4月15日 !高
  建仓库
  做页面
测试 4月18日 持续5天
发布 4月25日`,
  timetable: `周一 周三 9:00-10:30 数学（4号教室） 颜色：蓝
周一至周五 8:15-8:30 点名
周二 14:00-15:30 化学实验（2号实验室） #绿 提前10分钟提醒
周四
11:00-12:00 英语（7号教室）
> 带阅读书`,
  notes: `# 读书笔记 #阅读
## 第一章
这一章主要讲……

# 会议记录 #工作
- 决定：先做移动版
- 待办：下周一前确认预算`,
  habits: `💧 喝水 每天
🏃 跑步 每周3次 #绿
📚 读20页 每周5次
给家人打电话 每周`,
  countdowns: `🎂 Anna 的生日 3月12日 每年 #生日 提前1天提醒
产品发布 2026-12-01 9:00 提前1周提醒
暑假 8月3日 #旅行
> 机票已订好`,
};
function tbPrompt(kind) {
  const now = new Date(), [one, many] = TB_NOUN[kind];
  const names = [...new Set([...(S.lists || []), ...(S.projects || [])].filter(x => x.id !== 'inbox').map(x => x.name))];
  return `我使用 OpenTick 应用。把我的请求转换成 OpenTick「从文本添加」格式的${many}。只回复要粘贴的文本，不要代码块，不要解释。
今天是${TB_ZWD[now.getDay()]} ${ymd(now)}。优先使用真实日期（12月1日），相对说法（明天、下周五）也可以。中文和英文关键词都可用。
我的清单：收件箱${names.length ? '、' + names.join('、') : ''}。

${many}的格式：
${TB_DOC[kind]}

示例：
${TB_EX[kind]}

我的请求：（在此描述你想要的内容）`;
}
function tbItemHtml(it) {
  const c = (t, cls) => `<span class="atx-c${cls ? ' ' + cls : ''}">${esc(t)}</span>`;
  const when = d => fmtDate(d);
  let title = '', chips = [];
  if (it.k === 'task') {
    title = it.title;
    if (it.start && it.due && it.start !== it.due) chips.push(c(`${when(it.start)} → ${when(it.due)}`, 'd')); else if (it.due) chips.push(c(when(it.due) + (it.time ? ' ' + fmtTime(it.time) : '') + (it.dur ? ' · ' + fmtDur(it.dur) : ''), 'd'));
    if (it.priority) chips.push(c(['', '低', '中', '高'][it.priority] + '优先级', 'p' + it.priority));
    it.tags.forEach(g => chips.push(c('#' + g)));
    if (it.listPath) chips.push(c(it.listPath.join(' › '), 'l')); else if (it.listId) chips.push(c(listLabel(it.listId), 'l'));
    if (it.section) chips.push(c(it.section));
    if (it.repeat) chips.push(c('↻ ' + tbRep(it.repeat)));
    if (it.rems.length) chips.push(c('⏰ ' + it.rems.map(m => remLabel(m).replace(' before', '') + '提醒').join('、')));;
    it.contactIds.forEach(id => { const p = S.contacts.find(x => x.id === id); if (p) chips.push(c('+' + p.name)); });
    if (it.notes) chips.push(c('笔记')); if (it.status === 'done') chips.push(c('已完成', 'ok')); if (it.status === 'wontdo') chips.push(c('不做'));
  } else if (it.k === 'slot') {
    title = it.title; chips.push(c(tbDayNames(it.days), 'd'), c(`${fmtTime(it.start)}–${fmtTime(it.end)}`, 'd')); if (it.loc) chips.push(c(it.loc, 'l')); if (it.notes) chips.push(c('笔记')); if (it.remind != null) chips.push(c('⏰ ' + remLabel(it.remind).replace(' before', '') + '提醒'));;
  } else if (it.k === 'note') {
    title = it.title || noteTitle({ title: '', body: it.body }); chips.push(c(`${it.body ? it.body.split('\n').length : 0} 行`)); it.tags.forEach(g => chips.push(c('#' + g)));
  } else if (it.k === 'habit') {
    title = (it.icon ? it.icon + ' ' : '') + it.name; chips.push(c(habitGoalLabel(it.goal), 'd'));
  } else {
    title = (it.icon ? it.icon + ' ' : '') + it.name; chips.push(c(fmtDate(it.date) + (it.time ? ' ' + fmtTime(it.time) : ''), 'd')); if (it.repeat) chips.push(c('↻ 每年')); it.tags.forEach(g => chips.push(c('#' + g)));
    if (it.remind.length) chips.push(c('⏰ ' + it.remind.map(m => (m === 0 ? '准时提醒' : remLabel(m).replace(' before', '') + '提醒')).join(', '))); if (it.listId) chips.push(c(listLabel(it.listId), 'l'));
  }
  const dot = it.color ? `<i class="atx-dot" style="background:${esc(it.color)}"></i>` : '';
  return `<div class="atx-r"><span class="atx-t">${dot}${esc(title)}</span><span class="atx-m">${chips.join('')}</span></div>${(it.subs || []).map(x => `<div class="atx-r atx-s"><span class="atx-t">↳ ${x.done ? '✓ ' : ''}${esc(x.title)}</span></div>`).join('')}`;
}
function tbPreviewHtml(P) {
  if (!P.count && !P.warns.length) return '<p class="hint">还没有内容。每行输入或粘贴一项，或按<b>示例</b>查看格式。</p>';
  const bits = [tbCountLabel(P)]; if (P.subs) bits.push(`${P.subs} 个子任务`); if (P.newLists.length) bits.push(`${P.newLists.length} 个新清单`);
  const rows = P.items.slice(0, 60).map(tbItemHtml).join('') + (P.items.length > 60 ? `<p class="hint">…还有 ${P.items.length - 60} 项。</p>` : '');
  const lists = P.newLists.length ? `<p class="hint atx-nl">${ic('plus', 13)} 新增：${P.newLists.map(p => esc(p.join(' › '))).join('、')}</p>` : '';
  const warns = P.warns.length ? `<ul class="atx-w">${P.warns.slice(0, 30).map(w => `<li class="${w.skip ? 'skip' : ''}"><b>${w.n ? '第 ' + w.n + ' 行' : '提示'}${w.skip ? '（已跳过）' : ''}：</b> ${esc(w.msg)}</li>`).join('')}${P.warns.length > 30 ? `<li>…还有 ${P.warns.length - 30} 条。</li>` : ''}</ul>` : '';
  return `${P.count ? `<div class="atx-sum">${esc(bits.join(' · '))}</div>` : ''}${rows}${lists}${warns}`;
}
function tbHere() { // where the box starts: the list you are looking at, the notes folder you are in
  const st = U.tb; st.listId = U.page === 'tasks' && /^list:/.test(U.nav || '') && S.lists.some(l => l.id === U.nav.slice(5)) ? U.nav.slice(5) : '';
  const sc = typeof noteScope === 'function' ? noteScope() : ''; st.home = sc.startsWith('list:') ? 'l:' + sc.slice(5) : sc.startsWith('project:') ? 'p:' + sc.slice(8) : '';
}
function tbOpen(kind, text) {
  U.tb = U.tb || { kind: 'tasks', text: {}, listId: '', home: '' };
  U.tb.kind = TB_KINDS.some(k => k[0] === kind) ? kind : tbKindHere(); if (text != null) U.tb.text[U.tb.kind] = text;
  tbHere(); tbShow();
}
function tbShow() {
  const st = U.tb, k = st.kind, [one, many] = TB_NOUN[k], isNote = k === 'notes', hasDest = ['tasks', 'calendar', 'timeline'].includes(k) || isNote;
  const defList = S.settings.tasks && S.settings.tasks.defList && S.lists.some(l => l.id === S.settings.tasks.defList) ? S.settings.tasks.defList : 'inbox';
  const destSel = !hasDest ? '' : isNote
    ? `<label class="atx-dest">添加到 <select id="atx-dest" aria-label="笔记添加到的位置">${opts([['', '不在清单或项目中'], ...listOpts().filter(([v]) => v !== 'inbox').map(([v, n]) => ['l:' + v, n]), ...S.projects.map(p => ['p:' + p.id, '项目：' + p.name])], st.home)}</select></label>`
    : `<label class="atx-dest">添加到 <select id="atx-dest" aria-label="哪个清单">${opts([['', '默认清单（' + listLabel(defList) + '）'], ...listOpts()], st.listId)}</select></label>`;
  const hint = { tasks: '每行一个任务。日期、#标签、!高、子任务（缩进）和「# 清单」标题都可以，例如「给妈妈打电话 明天下午5点 !高 #家人」。', calendar: '单独一行日期，其后是当天的日程及时间。', timeline: '标题，然后开始 -> 结束。', timetable: '星期、时间范围和标题：周一 周三 9:00-10:30 数学。', notes: '每篇笔记以「# 标题」开头，其余是正文。', habits: '每行一个：跑步 每周3次、喝水 每天。', countdowns: '名称和日期：暑假 8月3日、生日 3月12日 每年。' }[k];
  openModal(`<h3>${ic('clipboard', 18)} 从文本添加</h3>
<div class="seg atx-seg" role="tablist" aria-label="添加内容类型">${TB_KINDS.map(([id, n, i]) => `<button type="button" role="tab" data-tbk="${id}" class="${id === k ? 'on' : ''}" aria-selected="${id === k}">${ic(i, 14)}<span>${n}</span></button>`).join('')}</div>
<p class="hint atx-hint">${esc(hint)}</p>
<textarea id="atx-ta" class="atx-ta${k === 'tasks' ? ' kw-ta' : ''}" rows="7" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="要添加的文本" placeholder="${esc(TB_EX[k].split('\n').slice(0, 3).join('\n'))}">${esc(st.text[k] || '')}</textarea>
${destSel ? `<div class="atx-row">${destSel}</div>` : ''}
<div class="atx-prev" id="atx-prev" aria-live="polite"></div>
<details class="atx-help"><summary>${many}的语法</summary><pre>${esc(TB_DOC[k])}</pre></details>
<div class="mact"><button type="button" data-m="ex" title="把示例放入输入框">示例</button><button type="button" data-m="ai" title="复制一段可粘贴到 AI 对话的提示词，包含格式、今天的日期${['tasks', 'calendar', 'timeline', 'countdowns'].includes(k) ? '和你的清单名称' : ''}。">为 AI 复制语法</button><span class="sp"></span><button type="button" data-m="no">取消</button><button type="button" class="pri" id="atx-ok" data-m="ok" disabled>添加</button></div>`, m => {
    const ta = $('#atx-ta', m), ok = $('#atx-ok', m), prev = $('#atx-prev', m), ctx = () => ({ listId: st.listId || '', home: st.home || '' });
    let timer = 0;
    const paint = () => { st.text[k] = ta.value; const P = tbParse(ta.value, k, ctx()); prev.innerHTML = tbPreviewHtml(P); ok.disabled = !P.count; ok.textContent = P.count ? '添加 ' + tbCountLabel(P) : '添加'; return P; };
    ta.oninput = () => { clearTimeout(timer); timer = setTimeout(paint, 120); };
    m.onchange = e => { if (e.target.id === 'atx-dest') { if (isNote) st.home = e.target.value; else st.listId = e.target.value; paint(); } };
    m.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target === ta) { e.preventDefault(); ok.click(); } };
    m.onclick = async e => {
      const tab = e.target.closest('[data-tbk]'), b = e.target.closest('[data-m]');
      if (tab) { st.text[k] = ta.value; st.kind = tab.dataset.tbk; tbShow(); return; }
      if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      const a = b.dataset.m;
      if (a === 'no') closeModal();
      else if (a === 'ex') { ta.value = ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n\n' + TB_EX[k] : TB_EX[k]; paint(); ta.focus(); }
      else if (a === 'ai') {
        const txt = tbPrompt(k);
        try { await navigator.clipboard.writeText(txt); toast('已复制。粘贴到 AI 对话中，再把回答粘贴回这里。'); }
        catch (x) { ta.value = txt; ta.select(); toast('请选择并复制输入框中的文本'); }
      } else if (a === 'ok') {
        const P = tbParse(ta.value, k, ctx()); if (!P.count) return;
        const made = tbCommit(P, ctx()); st.text[k] = ''; closeModal(); sfx('add'); refresh();
        toast(`已添加 ${tbCountLabel(P)}${P.skipped ? `（${P.skipped} 行已跳过）` : ''}`, { label: '撤销', fn: () => { tbUndo(made); refresh(); toast('已撤销'); } });
      }
    };
    paint(); ta.focus();
  }, 'atx');
}
function tbTool() { // the button in a page's header
  if (!(U.page in TB_PAGE) && U.page !== 'timetable') return '';
  return `<button class="ib" data-act="tbopen" title="从文本添加多项…（Shift+A）" aria-label="从文本添加多项">${ic('clipboard')}</button>`;
}
const TB_ACT = { tbopen: () => tbOpen() };
// pasting several lines into the quick-add box offers them to this box instead of squashing them into one task
if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
  document.addEventListener('paste', e => {
    const t = e.target; if (!t || t.id !== 'add') return;
    const txt = (e.clipboardData && e.clipboardData.getData && e.clipboardData.getData('text')) || '';
    if (txt.split(/\r?\n/).filter(l => l.trim()).length < 2) return;
    e.preventDefault(); tbOpen('tasks', txt);
  });
}

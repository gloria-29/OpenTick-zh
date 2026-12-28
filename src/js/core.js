'use strict';
/* OpenTick core: helpers, dates, repeat rules, quick-add parser, store */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const todayStr = () => ymd(new Date());
const dayDiff = (a, b) => Math.round((pYmd(a) - pYmd(b)) / 864e5);
const DAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const PRIO = ['无', '低', '中', '高'];
const COLORS = [['#4772fa', '蓝色'], ['#e5484d', '红色'], ['#f4a62a', '橙色'], ['#34b36b', '绿色'], ['#8e5cf7', '紫色'], ['#12a9c7', '青色'], ['#e255a1', '粉色'], ['#7c828d', '灰色'], ['#d79921', '黄色'], ['#98971a', '橄榄绿'], ['#b16286', '梅子色'], ['#458588', '钢蓝色']];
// [id, name, preview background, preview text, preview accent]; the real palettes live in styles.css
const THEMES = [
  ['gruvbox-dark', 'Gruvbox 深色', '#282828', '#ebdbb2', '#fabd2f'], ['gruvbox-light', 'Gruvbox 浅色', '#fbf1c7', '#3c3836', '#b57614'],
  ['light', '浅色', '#ffffff', '#202328', '#4772fa'], ['dark', '深色', '#1b1d21', '#e8eaee', '#4772fa'],
  ['nord', 'Nord', '#2e3440', '#eceff4', '#88c0d0'], ['solarized-dark', 'Solarized 深色', '#002b36', '#93a1a1', '#268bd2'],
  ['dracula', 'Dracula', '#282a36', '#f8f8f2', '#bd93f9'], ['glass', '玻璃', 'linear-gradient(135deg,#a8c8ff,#f1b9ff 55%,#8df0d6)', '#14171f', '#2e5be0'], ['glass-dark', '深色玻璃', 'linear-gradient(135deg,#3a56c8,#8a3fbf 55%,#117c78)', '#eef1fb', '#8fb0ff'],
  ['auto', '跟随系统', 'linear-gradient(135deg,#fbf1c7 50%,#282828 50%)', '#3c3836', '#b57614'],
];
const DEFAULT_THEME = 'gruvbox-dark';
// build metadata injected by build-app.mjs (window.OT); a raw, unbuilt src/index.html still works
const OTMETA = (typeof window !== 'undefined' && window.OT) || {};
const APP_VERSION = OTMETA.version || 'dev';
const APP_LOGO = OTMETA.logo || 'icon.svg';

/* ---------- dates & repeat ---------- */
function fmtDate(s) {
  const d = pYmd(s), diff = dayDiff(s, todayStr());
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === -1) return '昨天';
  if (diff > 1 && diff < 7) return DAYS[d.getDay()];
  const fm = typeof S !== 'undefined' && S && S.settings && S.settings.dateFmt, yr = d.getFullYear() !== new Date().getFullYear();
  if (fm === 'iso') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (fm === 'dmy') return `${d.getDate()}日${MONTHS[d.getMonth()]}` + (yr ? ` ${d.getFullYear()}年` : '');
  return (yr ? `${d.getFullYear()}年` : '') + `${MONTHS[d.getMonth()]}${d.getDate()}日`;
}
/* A repeating task is one record whose `due` moves forward. Two optional extras belong to it:
     task.until  'YYYY-MM-DD'  the last day it may happen on (after it, finishing the task finishes it for good)
     task.exc    { 'YYYY-MM-DD': { time, dur, skip } }  exceptions: on that one date it happens at another time (and/or for another
                 length), or not at all. The usual time (task.time) is untouched, so every other date is as before. */
const excOf = (t, k) => { const d = k == null ? t && t.due : k; return t && t.exc && d && t.exc[d] && typeof t.exc[d] === 'object' ? t.exc[d] : null; };
// the time (and length) a task has on one date: an exception for that date wins over the usual time
const tmEff = (t, k) => { const e = excOf(t, k); return (e && validHM(e.time) ? e.time : t.time) || null; };
const durEff = (t, k) => { const e = excOf(t, k); return (e && e.dur > 0 ? e.dur : t.dur) || null; };
const dueLabel = t => (t.due ? fmtDate(t.due) + (validHM(tmEff(t)) ? ' ' + fmtTime(tmEff(t)) : '') : '');
function isOverdue(t) {
  if (!t.due || t.status !== 'open') return false;
  const td = todayStr(), tm = tmEff(t);
  if (t.due < td) return true;
  if (t.due === td && tm) { const n = new Date(); return tm < `${pad(n.getHours())}:${pad(n.getMinutes())}`; }
  return false;
}
const REPS = {
  daily: { every: 1, unit: 'day' },
  weekdays: { every: 1, unit: 'week', days: [1, 2, 3, 4, 5] },
  weekly: { every: 1, unit: 'week' },
  monthly: { every: 1, unit: 'month' },
  yearly: { every: 1, unit: 'year' },
};
function repeatKey(r) {
  if (!r) return 'none';
  for (const [k, v] of Object.entries(REPS)) if (JSON.stringify(v) === JSON.stringify(r)) return k;
  return 'custom';
}
function repeatLabel(r) {
  if (!r) return '';
  if (r.unit === 'week' && r.days && r.days.length) return '每周' + r.days.map(d => DAYS[d]).join('、');
  return r.every === 1 ? { day: '每天', week: '每周', month: '每月', year: '每年' }[r.unit] : `每 ${r.every} ${{ day: '天', week: '周', month: '个月', year: '年' }[r.unit] || r.unit}`;
}
function nextDue(t) {
  const r = t.repeat; let d = pYmd(t.due);
  if (r.unit === 'day') d = addDays(d, r.every);
  else if (r.unit === 'week') {
    if (r.days && r.days.length) { do { d = addDays(d, 1); } while (!r.days.includes(d.getDay())); }
    else d = addDays(d, 7 * r.every);
  } else if (r.unit === 'month') {
    const day = d.getDate();
    d = new Date(d.getFullYear(), d.getMonth() + r.every, 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  } else d = new Date(d.getFullYear() + r.every, d.getMonth(), d.getDate());
  return ymd(d);
}
// the date a repeating task really happens on next: past the end date there is none, and a day marked "skip" is passed over. null = it is over.
function nextOcc(t) {
  let n = nextDue(t);
  for (let i = 0; i < 400; i++) {
    if (t.until && n > t.until) return null;
    if (!(t.exc && t.exc[n] && t.exc[n].skip)) return n;
    const m = nextDue({ repeat: t.repeat, due: n });
    if (!(m > n)) return null; // a rule that does not move forward would loop for ever
    n = m;
  }
  return null;
}
/* A repeating task's `due` is the date it really happens on next. When that very date is marked "skip" (the person skipped it here, or another
   device did, or the due date was moved onto a skipped day), `due` moves on to the first later date that is not skipped, so the task view, the lists and
   the calendar all show the real next date (skip 22 Dec and 29 Dec and the task says 5 Jan). The skipped dates stay in task.exc until a later one is
   finished, so "Changes" still lists them. Returns true when the date moved, false when nothing had to change, and null when nothing is left to move to
   (the end date comes first): the date is then left alone. A function declaration on purpose: migrate() calls it while core.js is still loading. */
function occSettle(t) {
  const sk = k => !!(t.exc && t.exc[k] && typeof t.exc[k] === 'object' && t.exc[k].skip);
  if (!t || !t.repeat || typeof t.repeat !== 'object' || !/^\d{4}-\d\d-\d\d$/.test(t.due || '') || t.status !== 'open' || !sk(t.due)) return false;
  let n = t.due;
  try { // (data that came from elsewhere may hold a rule that makes no sense: that must never stop the app from loading)
    for (let i = 0; i < 400; i++) {
      const m = nextDue({ repeat: t.repeat, due: n });
      if (!/^\d{4}-\d\d-\d\d$/.test(m) || !(m > n) || (t.until && m > t.until)) return null; // a rule that does not move forward would loop for ever
      n = m;
      if (!sk(n)) { t.due = n; return true; }
    }
  } catch (e) { /* leave the date as it is */ }
  return null;
}
// "Weekly on Mon, Wed until 31 Dec"
const repeatFull = t => (t && t.repeat ? repeatLabel(t.repeat) + (t.until ? '，截至 ' + fmtDate(t.until) : '') : '');
const excList = t => Object.keys((t && t.exc) || {}).filter(k => /^\d{4}-\d\d-\d\d$/.test(k) && t.exc[k] && typeof t.exc[k] === 'object').sort();
// a short description of one exception: "Mon 2 Nov: 10:30" / "…: skipped"
function excText(t, k) { const e = (t.exc || {})[k] || {}, d = pYmd(k); return `${DAYS[d.getDay()]} ${d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '年' : ''}${MONTHS[d.getMonth()]}${d.getDate()}日：` + (e.skip ? '已跳过' : [validHM(e.time) ? fmtTime(e.time) : '', e.dur > 0 ? fmtDur(e.dur) : ''].filter(Boolean).join(' · ') || '无变化'); }

/* ---------- quick-add parser: "Pay rent every month 9am !high #bills ~Personal" ---------- */
const WD = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const MO = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const WDRE = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const MORE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
// a class named in a quick-add (@maths): the exact name or short code, else the one class whose name starts with what was typed
const classKey = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function classByToken(subjects, tok) {
  const k = classKey(tok); if (!k) return null;
  const by = (subjects || []).filter(x => x && x.name);
  return by.find(x => classKey(x.name) === k) || by.find(x => x.short && classKey(x.short) === k) || (by.filter(x => classKey(x.name).startsWith(k)).length === 1 ? by.find(x => classKey(x.name).startsWith(k)) : null);
}
/* Reads one sentence. Besides the fields it also reports `spans` ([{ s, e, kind }]: where in `text` each recognised word sits and what it was read as), which is how the add boxes colour them.
   `kwWords` (optional) replaces the person's own keywords, for trying a set out before it is saved. */
function parseQuick(text, lists, base = new Date(), ctx = {}, kwWords) {
  const o = { title: '', due: null, time: null, dur: null, priority: 0, tags: [], listId: null, repeat: null, until: null, subjectId: null, kind: null, contactIds: [], spans: [] };
  let s = ' ' + text + ' ';
  const bd = ymd(base);
  // a word that is understood is blanked out with spaces of the same length, so the offsets stay true and the spans can point into the original text
  const take = (re, fn, kind) => {
    s = s.replace(re, (...m) => {
      if (fn(m) === false) return m[0];
      const off = m.find((x, i) => i > 0 && typeof x === 'number'), lead = m[0].length - m[0].trimStart().length, end = m[0].trimEnd().length;
      if (kind && typeof off === 'number' && end > lead) o.spans.push({ s: off + lead - 1, e: off + end - 1, kind });
      return ' '.repeat(m[0].length);
    });
  };
  const setD = d => { o.due = ymd(d); };
  if (typeof kwTake === 'function') kwTake(take, o, base, ctx, lists, kwWords); // the person's own keywords first, so they win over a built-in word they overlap
  take(/\s#([\p{L}\p{N}_-]+)(?=\s|$)/gu, m => { o.tags.push(m[1].toLowerCase()); }, 'tag');
  take(/\s~(\S+)(?=\s)/g, m => {
    const k = m[1].toLowerCase(), l = lists.find(x => x.name.toLowerCase().replace(/\s+/g, '') === k);
    if (!l) return false; o.listId = l.id;
  }, 'list');
  // +anna: a person from Contacts (taken out of the title only when it names one person)
  take(/\s\+([^\s+]+)(?=\s)/g, m => { const c = typeof ctByToken === 'function' ? ctByToken(ctx.contacts, m[1]) : null; if (!c) return false; if (!o.contactIds.includes(c.id)) o.contactIds.push(c.id); }, 'contact');
  take(/\s@([^\s@]+)(?=\s)/g, m => { const c = classByToken(ctx.subjects, m[1]); if (!c) return false; o.subjectId = c.id; }, 'class');
  take(/\s\/(exam|test|homework|hw|考试|测验|作业)(?=\s|$)/gi, m => { o.kind = /^(exam|test|考试|测验)$/i.test(m[1]) ? 'exam' : 'homework'; }, 'kind');
  take(/\s!(high|medium|med|low|高|中|低)(?=\s|$)/gi, m => { o.priority = { low: 1, med: 2, medium: 2, high: 3, '低': 1, '中': 2, '高': 3 }[m[1].toLowerCase()]; }, 'prio');
  take(/\sfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)(?=\s)/i, m => {
    const n = Math.round(parseFloat(m[1]) * (/^h/i.test(m[2]) ? 60 : 1)); if (n < 1 || n > 1440) return false; o.dur = n;
  }, 'dur');
  // "until 2026-12-31", "until dec 31", "until dec 31 2027": the last day of a repeat (read before the dates, so it is not taken for the due date)
  take(new RegExp('\\s(?:until|till|ending|ends)\\s+(?:(\\d{4}-\\d{2}-\\d{2})|' + MORE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?)(?=\\s)', 'i'), m => {
    if (m[1]) { o.until = m[1]; return; }
    const day = +m[3]; if (day < 1 || day > 31) return false;
    let d = new Date(m[4] ? +m[4] : base.getFullYear(), MO[m[2].slice(0, 3).toLowerCase()], day);
    if (!m[4] && ymd(d) < bd) d = new Date(base.getFullYear() + 1, d.getMonth(), day);
    o.until = ymd(d);
  }, 'repeat');
  take(new RegExp('\\s(?:until|till|ending|ends)\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s+' + MORE + '\\.?(?:,?\\s+(\\d{4}))?(?=\\s)', 'i'), m => {
    const day = +m[1]; if (day < 1 || day > 31) return false;
    let d = new Date(m[3] ? +m[3] : base.getFullYear(), MO[m[2].slice(0, 3).toLowerCase()], day);
    if (!m[3] && ymd(d) < bd) d = new Date(base.getFullYear() + 1, d.getMonth(), day);
    o.until = ymd(d);
  }, 'repeat');

  // Chinese quick-add words (in addition to the English ones above and below; no spaces needed around them)
  const ZWD = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
  take(/(?:截至|截止到|到)\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/, m => {
    const day = +m[3], mo = +m[2]; if (mo < 1 || mo > 12 || day < 1 || day > 31) return false;
    let d = new Date(m[1] ? +m[1] : base.getFullYear(), mo - 1, day);
    if (!m[1] && ymd(d) < bd) d = new Date(base.getFullYear() + 1, mo - 1, day);
    o.until = ymd(d);
  }, 'repeat');
  take(/(?:每个工作日|工作日)/, () => { o.repeat = { every: 1, unit: 'week', days: [1, 2, 3, 4, 5] }; }, 'repeat');
  take(/每周([一二三四五六日天](?:[、,，和\s]*[一二三四五六日天])*)/, m => {
    const d = [...new Set([...m[1]].filter(c => c in ZWD).map(c => ZWD[c]))].sort();
    if (!d.length) return false; o.repeat = { every: 1, unit: 'week', days: d };
  }, 'repeat');
  take(/每(\d+)\s*(天|周|个月|月|年)/, m => { o.repeat = { every: +m[1], unit: { '天': 'day', '周': 'week', '个月': 'month', '月': 'month', '年': 'year' }[m[2]] }; }, 'repeat');
  take(/每年(\d{1,2})月(\d{1,2})日/, m => {
    const mo = +m[1], day = +m[2]; if (mo < 1 || mo > 12 || day < 1 || day > 31) return false;
    o.repeat = { every: 1, unit: 'year' };
    let d = new Date(base.getFullYear(), mo - 1, day); if (ymd(d) < bd) d = new Date(base.getFullYear() + 1, mo - 1, day);
    setD(d);
  }, 'repeat');
  take(/每月(\d{1,2})日/, m => {
    const day = +m[1]; if (day < 1 || day > 31) return false;
    o.repeat = { every: 1, unit: 'month' };
    let d = new Date(base.getFullYear(), base.getMonth(), day); if (ymd(d) < bd) d = new Date(base.getFullYear(), base.getMonth() + 1, day);
    setD(d);
  }, 'repeat');
  take(/每(天|周|月|年)/, m => { o.repeat = { every: 1, unit: { '天': 'day', '周': 'week', '月': 'month', '年': 'year' }[m[1]] }; }, 'repeat');
  take(/(\d+(?:\.\d+)?)\s*(小时|分钟)/, m => {
    const n = Math.round(parseFloat(m[1]) * (m[2] === '小时' ? 60 : 1)); if (n < 1 || n > 1440) return false; o.dur = n;
  }, 'dur');
  take(/(?<!第)(上午|早上|中午|下午|晚上|夜里|凌晨)?\s*(\d{1,2})点钟?(半|(\d{1,2})分?)?/, m => {
    let h = +m[2]; const mi = m[3] === '半' ? 30 : m[4] != null ? +m[4] : 0; if (mi > 59) return false;
    if (m[1] === '下午' || m[1] === '晚上' || m[1] === '夜里') { if (h < 12) h += 12; }
    else if (m[1] === '中午') { if (h < 11) h += 12; }
    else if ((m[1] === '上午' || m[1] === '早上' || m[1] === '凌晨') && h === 12) h = 0;
    if (h > 23) return false;
    o.time = `${pad(h)}:${pad(mi)}`;
  }, 'time');
  take(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/, m => {
    const day = +m[3], mo = +m[2]; if (mo < 1 || mo > 12 || day < 1 || day > 31) return false;
    let d = new Date(m[1] ? +m[1] : base.getFullYear(), mo - 1, day);
    if (!m[1] && ymd(d) < bd) d = new Date(base.getFullYear() + 1, mo - 1, day);
    setD(d);
  }, 'date');
  take(/后天(?![的])/, () => setD(addDays(base, 2)), 'date');
  take(/明天(?![的])/, () => setD(addDays(base, 1)), 'date');
  take(/今天(?![的])/, () => setD(base), 'date');
  take(/下(?:周|星期|礼拜)([一二三四五六日天])/, m => {
    setD(addDays(base, ((ZWD[m[1]] - base.getDay() + 7) % 7) + 7));
  }, 'date');
  take(/下(?:周|星期|礼拜)/, () => setD(addDays(base, ((8 - base.getDay()) % 7) || 7)), 'date');
  take(/(?:本|这|下)?(?:周|星期|礼拜)([一二三四五六日天])/, m => {
    let n = (ZWD[m[1]] - base.getDay() + 7) % 7; if (n === 0) n = 7;
    setD(addDays(base, n));
  }, 'date');
  // repeats
  take(/\s(?:every\s+weekday|weekdays)(?=\s)/i, () => { o.repeat = { every: 1, unit: 'week', days: [1, 2, 3, 4, 5] }; }, 'repeat');
  take(new RegExp('\\severy\\s+((?:' + WDRE + '(?:\\s*(?:,|and|&)\\s*)?)+)(?=\\s)', 'i'), m => {
    const d = [...new Set((m[1].match(/sun|mon|tue|wed|thu|fri|sat/gi) || []).map(x => WD[x.toLowerCase()]))].sort();
    o.repeat = { every: 1, unit: 'week', days: d };
  }, 'repeat');
  take(/\severy\s+(\d+)\s*(day|week|month|year)s?(?=\s)/i, m => { o.repeat = { every: +m[1], unit: m[2].toLowerCase() }; }, 'repeat');
  take(/\severy\s+(day|week|month|year)(?=\s)/i, m => { o.repeat = { every: 1, unit: m[1].toLowerCase() }; }, 'repeat');
  take(/\s(daily|weekly|monthly|yearly)(?=\s)/i, m => { o.repeat = { every: 1, unit: { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[m[1].toLowerCase()] }; }, 'repeat');
  // time
  take(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s)/i, m => {
    let h = +m[1]; if (h < 1 || h > 12) return false;
    const ap = m[3].toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    o.time = `${pad(h)}:${m[2] || '00'}`;
  }, 'time');
  if (!o.time) take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i, m => { o.time = `${pad(+m[1])}:${m[2]}`; }, 'time');
  // dates
  take(/\s(\d{4}-\d{2}-\d{2})(?=\s)/, m => { setD(pYmd(m[1])); }, 'date');
  take(/\sin\s+(\d+)\s*(day|week|month)s?(?=\s)/i, m => {
    const n = +m[1], b = new Date(base);
    if (/week/i.test(m[2])) setD(addDays(b, 7 * n)); else if (/month/i.test(m[2])) { b.setMonth(b.getMonth() + n); setD(b); } else setD(addDays(b, n));
  }, 'date');
  take(/\s(?:today|tod)(?=\s)/i, () => setD(base), 'date');
  take(/\s(?:tomorrow|tmrw|tmr)(?=\s)/i, () => setD(addDays(base, 1)), 'date');
  take(/\snext\s+week(?=\s)/i, () => setD(addDays(base, ((8 - base.getDay()) % 7) || 7)), 'date');
  take(new RegExp('\\s' + MORE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?=\\s)', 'i'), m => {
    const day = +m[2]; if (day < 1 || day > 31) return false;
    let d = new Date(base.getFullYear(), MO[m[1].slice(0, 3).toLowerCase()], day);
    if (ymd(d) < bd) d = new Date(base.getFullYear() + 1, d.getMonth(), day);
    setD(d);
  }, 'date');
  take(new RegExp('\\s(?:(?:next|this|on)\\s+)?(' + WDRE + ')(?=\\s)', 'i'), m => {
    let n = (WD[m[1].slice(0, 3).toLowerCase()] - base.getDay() + 7) % 7; if (n === 0) n = 7;
    setD(addDays(base, n));
  }, 'date');
  if (o.repeat && !o.due) {
    if (o.repeat.days && o.repeat.days.length) { let d = new Date(base); while (!o.repeat.days.includes(d.getDay())) d = addDays(d, 1); setD(d); }
    else o.due = bd;
  }
  if (o.time && !o.due) o.due = bd;
  if (!o.repeat) o.until = null;
  s = s.replace(/\s+(?:on|at|by|due|for)\s*$/i, ' ');
  o.title = s.replace(/\s+/g, ' ').trim() || text.trim();
  return o;
}

/* ---------- store ---------- */
const KEY = 'opentick.v1';
function localWeekStart() {
  try { const l = new Intl.Locale('zh-CN'), w = l.getWeekInfo ? l.getWeekInfo() : l.weekInfo; return w.firstDay % 7; } catch (e) { return 1; }
}
/* Exams and homework used to be records of their own inside the classes timetable. They are ordinary tasks now, so a list, a project, the
   calendar and the matrix all see them. Each old record becomes the task "sx-<id>" exactly once: the record is dropped and its id is
   tombstoned, so a device that still has it (or syncs it back) cannot make a second copy, and a task you delete stays deleted.
   It has to be a plain function: load() runs before the later scripts are defined. */
function migrateClasses(r) {
  const old = r.school.filter(x => x.k === 'exam' || x.k === 'homework');
  if (!old.length) return;
  const now = Date.now(), td = ymd(new Date()), have = new Set(r.tasks.map(t => t.id)), cfg = r.school.find(x => x.k === 'cfg');
  let listId = 'inbox', top = Math.min(0, ...r.tasks.map(x => x.order || 0));
  const mkList = () => {
    if (r.tomb['list-classes'] && !r.lists.some(l => l.id === 'list-classes')) return 'inbox'; // it was deleted on purpose
    if (!r.lists.some(l => l.id === 'list-classes')) r.lists.push({ id: 'list-classes', name: (cfg && cfg.name) || '课程', color: '#8e5cf7', sections: [], u: now });
    return 'list-classes';
  };
  for (const x of old) {
    const id = 'sx-' + x.id;
    if (!have.has(id) && !r.tomb[id]) {
      if (listId === 'inbox') listId = mkList();
      const exam = x.k === 'exam', due = (exam ? x.date : x.due) || null, done = exam ? !!(due && due < td) : !!x.done;
      const t = { id, title: x.title || (exam ? '考试' : '作业'), notes: x.notes || '', listId, due, time: exam && x.time ? x.time : null, ...(exam && x.time ? { dur: 60 } : {}), priority: 0, tags: [], subtasks: [], repeat: null, reminder: null, status: done ? 'done' : 'open', ...(done ? { doneAt: now } : {}), section: null, created: now, order: (top -= 1000), kind: x.k, ...(x.subjectId ? { subjectId: x.subjectId } : {}), ...(exam && x.room ? { room: x.room } : {}), u: now };
      r.tasks.push(t); have.add(id);
    }
    r.tomb[x.id] = Math.max(r.tomb[x.id] || 0, now);
  }
  r.school = r.school.filter(x => x.k !== 'exam' && x.k !== 'homework');
}
/* settings added in 0.5 (all per device): defaults for new tasks, quiet hours, the daily digest, accessibility, keyboard hints and the background service */
const PREF_DEF = {
  tasks: { defList: '', defPrio: 0, defDur: 0, defRem: null, addPos: 'top', confirmDel: false },
  quiet: { on: false, from: '22:00', to: '07:00' },
  digest: { on: false, at: '08:00' },
  keys: { hints: true },
  a11y: { contrast: false, bold: false, dys: false, spacing: 'normal', links: false, nocol: false, gray: false, cursor: 'normal', tap: false, focus: false, labels: false, notrans: false, toast: 3, tactile: false, tacLevel: 'medium' },
  svc: { on: true, tray: true, autostart: false, persist: true, keep: true },
  tips: { on: true },
  look: { ui: 'default', uiName: '', text: 'same', textName: '', code: 'default', codeName: '', lh: 100, snip: [] }, // fonts, line spacing and CSS snippets (looks.js)
  eink: { mode: 'auto', pager: true },
  watch: { mode: 'auto', shape: 'auto' }, // the smartwatch layout (watch.js)
  cd: { sort: 'soon', show: 'upcoming', list: '', project: '', tag: '' },
  tz: { start: 8, end: 18, base: '' },
  bridge: { on: false, apps: {}, openUrl: '' },
  ct: { sort: 'name', filter: 'all' }, // the Contacts page (contacts.js)
  history: { on: false }, // 0.9: the change log and Statistics are opt-in, per device (Settings → General → History)
  stats: { range: '90', from: '', to: '', kinds: [], acts: [], scope: '', hide: [] }, // the Statistics page's filters (stats.js); `hide` = panels switched off
};
function migrate(r) {
  r.lists = r.lists || [];
  if (!r.lists.some(l => l.id === 'inbox')) r.lists.unshift({ id: 'inbox', name: '收件箱', color: '#4772fa', sections: [] });
  r.lists.forEach(l => { if (l.id === 'inbox' && l.name === 'Inbox') l.name = '收件箱'; });
  r.lists.forEach(l => { l.sections = l.sections || []; });
  r.tasks.forEach(t => { t.tags = t.tags || []; t.subtasks = t.subtasks || []; t.notes = t.notes || ''; t.status = t.status || 'open'; if (t.links && !Array.isArray(t.links)) t.links = []; });
  r.habits = r.habits || []; r.pomo = r.pomo || []; r.fired = r.fired || {}; r.tomb = r.tomb || {};
  r.tags = r.tags || []; r.slots = r.slots || []; r.templates = Array.isArray(r.templates) ? r.templates.filter(x => x && x.id) : []; r.school = Array.isArray(r.school) ? r.school.filter(x => x && x.id && x.k) : []; r.notes = Array.isArray(r.notes) ? r.notes : [];
  // the three newer collections (their normalisers are function declarations in countdown.js, zones.js and kanban.js, so they exist when this first runs)
  r.countdowns = Array.isArray(r.countdowns) ? r.countdowns.filter(x => x && x.id) : []; r.zones = Array.isArray(r.zones) ? r.zones.filter(x => x && x.id) : []; r.boards = Array.isArray(r.boards) ? r.boards.filter(x => x && x.id) : [];
  r.countdowns.forEach(cdNormalise); r.zones.forEach(tzNormalise); r.boards.forEach(kbNormalise);
  // 0.8: contacts, and the sections (and their entries) a person or a pack made; their normalisers are function declarations in contacts.js and xsections.js
  r.contacts = Array.isArray(r.contacts) ? r.contacts.filter(x => x && x.id) : []; r.csections = Array.isArray(r.csections) ? r.csections.filter(x => x && x.id) : []; r.centries = Array.isArray(r.centries) ? r.centries.filter(x => x && x.id) : [];
  r.contacts.forEach(ctNormalise); r.csections.forEach(xsNormalise); r.centries.forEach(xeNormalise);
  // 0.11: drawings (vector sketches drawn in notes, kept in their own synced collection; drNormalise is a function declaration in draw.js)
  r.drawings = Array.isArray(r.drawings) ? r.drawings.filter(x => x && x.id) : []; if (typeof drNormalise === 'function') r.drawings.forEach(drNormalise);
  // 0.9.1: pack installs, permission decisions, pack activity, pack reminders and shortcuts (pkMigrate, when present, is a function declaration in the pack files)
  for (const c of ['packs', 'pkperms', 'pkact', 'pkrem', 'shortcuts']) r[c] = Array.isArray(r[c]) ? r[c].filter(x => x && x.id) : [];
  r.acts = (Array.isArray(r.acts) ? r.acts : []).filter(x => x && typeof x.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.day) && x.k && typeof x.k === 'object'); r.acts.forEach(x => { x.dev = String(x.dev || '').slice(0, 60); x.k = actKeys(x.k); });
  r.prefs = prefClean(r.prefs);
  if (typeof pkMigrate === 'function') pkMigrate(r);
  if (typeof skMigrate === 'function') skMigrate(r);
  r.tasks.forEach(t => { if (t.repeat && t.exc) occSettle(t); }); // (a due date that sits on a skipped day moves to the next real one, e.g. after a sync from a device that skipped it)
  r.tasks.forEach(t => { if (t.contactIds != null) t.contactIds = ctIds(t.contactIds); if (t.pf != null) { const c = pkxCleanPf(t.pf); if (c) t.pf = c; else delete t.pf; } }); // (pf: the values of the fields a pack added: packext.js)
  r.notes.forEach(n => { if (n.contactIds != null) n.contactIds = ctIds(n.contactIds); if (n.pf != null) { const c = pkxCleanPf(n.pf); if (c) n.pf = c; else delete n.pf; } });
  migrateClasses(r);
  r.school.forEach(x => { if (x.k === 'subject' && x.contactIds != null) x.contactIds = ctIds(x.contactIds); });
  ctMigrateTeachers(r); // every teacher of the Classes timetable is also a contact (contacts.js)
  r.notes.forEach(n => { n.title = n.title || ''; n.body = n.body || ''; n.tags = n.tags || []; n.created = n.created || Date.now(); n.updated = n.updated || n.created; });
  r.slots.forEach(x => { x.days = x.days || []; });
  r.settings = { theme: DEFAULT_THEME, sort: 'manual', group: 'none', weekStart: localWeekStart(), ...(r.settings || {}) };
  // 'auto' used to be the default; the default is now Gruvbox Dark (an explicit light/dark choice is kept)
  if (r.settings.themeV !== 2) { if (r.settings.theme === 'auto') r.settings.theme = DEFAULT_THEME; r.settings.themeV = 2; }
  r.settings.customThemes = Array.isArray(r.settings.customThemes) ? r.settings.customThemes.filter(c => c && c.id && typeof c.css === 'string').map(c => { const o = themeOptClean(c.opts); if (o.length) c.opts = o; else delete c.opts; const lk = plookClean(c.look); if (lk) c.look = lk; else delete c.look; return c; }) : [];
  r.settings.themeOpts = themeOptsNorm(r.settings.themeOpts); // the value of each option of a theme (looks.js)
  if (!THEMES.some(t => t[0] === r.settings.theme) && !r.settings.customThemes.some(c => c.id === r.settings.theme)) r.settings.theme = DEFAULT_THEME;
  r.settings.gantt = { scale: 'week', mode: 'both', zoom: 1, nameW: 290, cols: ['plan', 'actual'], hatch: true, progress: true, tray: true, trayW: 220, lanes: true, ...(r.settings.gantt || {}) };
  // layout is per device: panel widths, which panels are hidden, folded sidebar sections, sidebar views
  for (const k of Object.keys(PREF_DEF)) r.settings[k] = { ...PREF_DEF[k], ...(r.settings[k] && typeof r.settings[k] === 'object' ? r.settings[k] : {}) };
  r.settings.look = lookNorm(r.settings.look);
  r.settings.iconSet = icoSetNorm(r.settings.iconSet); // the chosen icon set of an icon pack (icopack.js)
  r.settings.qb = qbNorm(r.settings.qb); r.settings.qbPos = qbPosNorm(r.settings.qbPos); // the quick buttons (qbtn.js); where free ones were left is this device's own
  r.settings.secLook = typeof secLookNorm === 'function' ? secLookNorm(r.settings.secLook) : {}; // a section's own name, icon and colour (secedit.js)
  r.settings.glass = typeof glassNorm === 'function' ? glassNorm(r.settings.glass) : r.settings.glass; // the Glass theme's numbers (glass.js)
  r.settings.pnRun = typeof pkjRunNorm === 'function' ? pkjRunNorm(r.settings.pnRun) : {}; // which panels with code were turned on, on this device (packjs.js)
  r.settings.draw = typeof drCfgNorm === 'function' ? drCfgNorm(r.settings.draw) : r.settings.draw; // how the pen, eraser and paper behave in drawings (draw.js)
  r.settings.cf = typeof cfNorm === 'function' ? cfNorm(r.settings.cf) : { defs: [] }; // the person's own custom fields (cfields.js)
  r.settings.kw = typeof kwNorm === 'function' ? kwNorm(r.settings.kw) : { on: true, legend: true, colors: {}, words: [] }; // keyword colours and the person's own keywords (kwords.js)
  r.settings.ui = { sideW: 300, detailW: 380, side: true, detail: true, trayW: 236, tray: true, fold: {}, hidePages: [], pageOrder: [], scale: 1, schoolOpen: false, density: 'roomy', autoDetail: true, pins: [], navOrder: [], ...(r.settings.ui || {}) };
  // pinned views (pins.js): short keys, kept in order, each once; anything else is dropped. A layout choice, so per device and never synced.
  r.settings.ui.pins = Array.isArray(r.settings.ui.pins) ? [...new Set(r.settings.ui.pins.filter(k => typeof k === 'string' && /^(page:[a-z]{2,12}|cal:[a-z0-9]{2,8}|school(:[a-z]{2,8})?)$/.test(k)))].slice(0, 10) : [];
  // the order of the sidebar's buttons (ui.js: navKeys): 'sec:<id>' for a section, 'pin:<key>' for a pinned view; unknown ones are dropped where they are used
  r.settings.ui.navOrder = Array.isArray(r.settings.ui.navOrder) ? [...new Set(r.settings.ui.navOrder.filter(k => typeof k === 'string' && /^(sec|pin):[\w:.-]{1,48}$/.test(k)))].slice(0, 80) : [];
  if (r.settings.ui.compact && !(r.settings.ui.densityV >= 1)) r.settings.ui.density = 'compact'; r.settings.ui.densityV = 1; // the old "compact" switch became the density choice
  if (!r.settings.bg || typeof r.settings.bg !== 'object') r.settings.bg = { on: !/Android/i.test(typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''), animate: true, style: 'accent', shape: 'blobs', intensity: 60, speed: 100 };
  { const sc = r.settings.ui.scale == null || r.settings.ui.scale === '' ? NaN : Number(r.settings.ui.scale); r.settings.ui.scale = Number.isFinite(sc) ? Math.min(1.5, Math.max(0.8, Math.round(sc * 20) / 20)) : 1; }
  { const t0 = r.settings.tt || {}; // `auto` hides the quiet hours; anyone who had already narrowed the range keeps their own hours
    r.settings.tt = { from: 0, to: 24, view: 'week', weekends: true, fit: true, adOpen: true, classes: true, ...t0 };
    if (typeof t0.auto !== 'boolean') r.settings.tt.auto = !(t0.from > 0 || (t0.to != null && t0.to < 24)); }
  // the grid used to default to 07:00–21:00; the whole day is now shown unless the range was chosen deliberately after that change
  if (r.settings.tt.v !== 2) { if (r.settings.tt.from === 7 && r.settings.tt.to === 21) { r.settings.tt.from = 0; r.settings.tt.to = 24; } r.settings.tt.v = 2; }
  r.projects = Array.isArray(r.projects) ? r.projects : []; // projects link lists (and, with them, their sublists) together
  r.history = Array.isArray(r.history) ? r.history : []; // this device's log of changes (never synced)
  r.activity = actNormalise(r.activity); // and its per-day tally for Statistics (never synced either)
  r.settings.cal = { view: 'month', ...(r.settings.cal || {}) };
  r.settings.clock = { on: true, h24: true, sec: false, ...(r.settings.clock || {}) };
  r.settings.sound = { on: true, vol: 0.7, haptic: true, custom: null, ...(r.settings.sound || {}) };
  { const c = r.settings.sound.custom; r.settings.sound.custom = c && typeof c === 'object' && typeof c.name === 'string' && c.name ? { name: c.name.slice(0, 120), type: String(c.type || '').slice(0, 60), size: Math.max(0, +c.size || 0), at: +c.at || 0 } : null; } // the chosen reminder sound: a name and a size here, the audio itself only in this device's IndexedDB (csound.js)
  { const u = r.settings.upd && typeof r.settings.upd === 'object' ? r.settings.upd : {}, ver = v => (typeof v === 'string' && /^[0-9A-Za-z.+-]{1,30}$/.test(v) ? v : ''); // the update check (update.js): off unless the person turned it on
    r.settings.upd = { auto: u.auto === true, last: Number.isFinite(+u.last) && +u.last > 0 ? +u.last : 0, ok: u.ok === true, seen: ver(u.seen), found: ver(u.found) }; }
  r.settings.backup = backupNorm(r.settings.backup); // automatic backups (backup.js); a function declaration, so it exists while core.js loads
  r.settings.pkUpd = pkuNorm(r.settings.pkUpd); // pack update checks: off unless the person turned them on (packupd.js), this device only
  { const w = r.settings.watch && typeof r.settings.watch === 'object' ? r.settings.watch : {}; r.settings.watch = { mode: ['auto', 'on', 'off'].includes(w.mode) ? w.mode : 'auto', shape: ['auto', 'round', 'square'].includes(w.shape) ? w.shape : 'auto' }; }
  if (r.settings.banners == null) r.settings.banners = true;
  r.settings.notes = { view: 'auto', scope: '', group: false, undoBtns: true, undoDepth: 200, autoList: true, spell: true, ...(r.settings.notes || {}) };
  r.settings.notes.autoList = r.settings.notes.autoList !== false; r.settings.notes.spell = r.settings.notes.spell !== false; // (continue lists on Enter, check spelling: undo.js)
  r.settings.notes.undoBtns = r.settings.notes.undoBtns !== false; r.settings.notes.undoDepth = [50, 200, 500, 1000].includes(r.settings.notes.undoDepth) ? r.settings.notes.undoDepth : 200; // (undo.js)
  r.settings.pomo = { focus: 25, short: 5, long: 15, rounds: 4, auto: 'off', faceDown: false, ...(r.settings.pomo || {}) };
  r.settings.pomo.rounds = Number.isInteger(r.settings.pomo.rounds) && r.settings.pomo.rounds >= 2 && r.settings.pomo.rounds <= 8 ? r.settings.pomo.rounds : 4; r.settings.pomo.auto = ['off', 'break', 'all'].includes(r.settings.pomo.auto) ? r.settings.pomo.auto : 'off'; // (a long break after this many focus sessions in a day; starting the next period by itself)
  r.settings.dateFmt = ['mdy', 'dmy', 'iso'].includes(r.settings.dateFmt) ? r.settings.dateFmt : 'mdy'; // how fmtDate writes a date that is not today, tomorrow or this week
  return r;
}
function seed() {
  // fixed ids: two fresh devices that sync with each other end up with ONE set of welcome tasks, not two
  const td = todayStr(), tm = ymd(addDays(new Date(), 1)), pid = 'personal', wid = 'work';
  const mk = (id, title, o = {}) => ({ id: 'seed-' + id, title, notes: '', listId: 'inbox', due: null, time: null, priority: 0, tags: [], subtasks: [], repeat: null, reminder: null, status: 'open', section: null, created: Date.now(), order: 0, ...o });
  const tasks = [
    mk('welcome', '欢迎使用 OpenTick 👋 点按任务即可编辑', { due: td, priority: 2, notes: '**你的数据保存在这台设备上。** 使用*设置 → 同步*让多台设备保持一致，或用*导出*做备份。\n\n笔记支持 **Markdown**：`代码`、[链接](https://example.com)、列表和清单。\n\n- [ ] 点按复选框即可勾选完成\n- [ ] 切换到*编辑*来修改这条笔记' }),
    mk('quick', '快速添加能看懂文字：“明天17点给妈妈打电话 !高 #家人”', { due: td }),
    mk('tabs', '试试日历、矩阵、习惯和专注标签页', { due: tm }),
    mk('plants', '每3天给植物浇水', { due: td, listId: pid, repeat: { every: 3, unit: 'day' } }),
    mk('sprint', '规划本轮迭代', { listId: wid, section: '待办', priority: 3, subtasks: [{ id: 'seed-s1', title: '收集工单', done: true }, { id: 'seed-s2', title: '估算工作量', done: false }] }),
    mk('prs', '审查拉取请求', { listId: wid, section: '进行中', due: tm }),
  ];
  tasks.forEach((t, i) => { t.order = i * 1000; });
  return migrate({
    v: 1, tasks,
    lists: [{ id: 'inbox', name: '收件箱', color: '#4772fa', sections: [] }, { id: pid, name: '个人', color: '#f4a62a', sections: [] }, { id: wid, name: '工作', color: '#34b36b', sections: ['待办', '进行中', '已完成'], view: 'kanban' }],
    habits: [{ id: 'seed-water', name: '喝水', icon: '💧', color: '#12a9c7', log: {} }],
    notes: [{ id: 'seed-note-md', title: '笔记：Markdown 速查表', pinned: true, tags: ['欢迎'], created: Date.now(), updated: Date.now(), body: [
      '# 欢迎使用笔记', '', '这里的一切都是 **Markdown**。可以用工具栏，也可以直接输入。在上方切换*编辑*、*分屏*和*预览*。', '',
      '## 文本', '', '**粗体**、*斜体*、~~删除线~~、==高亮==、`行内代码`、H~2~O 和 x^2^ —— 还有一个[链接](https://example.com)。', '',
      '## 列表', '', '- [x] 清单可以在预览中勾选', '- [ ] 就像这一项', '  - 嵌套项也可以', '', '1. 编号', '2. 列表', '',
      '## 引用、代码和表格', '', '> 一句送给路上的话。', '', '```js', 'const answer = 42; // 代码块，带语法着色', '```', '',
      '| 功能 | 支持 |', '|---|:-:|', '| 表格 | 是 |', '| 脚注 | 是[^1] |', '',
      '## 链接', '', '用双括号把笔记连起来：[[笔记：Markdown 速查表]]。图片用 `![说明](https://…)`。', '',
      '[^1]: 脚注会出现在笔记底部。'].join('\n') }],
  });
}
function load() {
  if (Vault.locked) return vaultPlaceholder(); // encrypted and not unlocked yet: an empty stand-in that is never written anywhere
  try {
    const raw = localStorage.getItem(KEY), r = JSON.parse(raw);
    if (r && r.v && Array.isArray(r.tasks) && !r.enc) { logD('storage', '数据已加载', { version: r.v, tasks: r.tasks.length, notes: (r.notes || []).length }); return migrate(r); }
    if (raw && raw !== VAULT_STUB) logW('storage', '已保存的数据格式无法识别；将从示例数据开始', { bytes: raw.length });
  } catch (e) { logE('storage', '无法读取已保存的数据；将从示例数据开始', { err: e }); }
  return seed();
}
/* ---------- change tracking for sync ----------
   Every record (task, list, habit) carries `u`, the time it last changed. Instead of touching every mutation site,
   save() compares each record with a snapshot (SEEN) and stamps the ones that differ. Records that disappeared get a
   tombstone in S.tomb so a deletion can be told apart from "this device has never seen it". */
// countdowns, zones (saved time zones) and boards (kanban boards) are synced collections like the rest; a task's place on a board is task.kb.
// 0.8 adds contacts, csections (sections made by a person or a pack) and centries (what is filled in inside them); a task or note links people with task.contactIds / note.contactIds
// 0.9.1: five more synced collections, all made of ordinary { id, u, … } records, so they take part in sync, encryption, backups, tombstones and the
// Sync fingerprint exactly like the others (pack and shortcut files fill them; the rules for each are written where it is used):
//   packs      installed packs: { id 'pk-<packId>', packId, name, version, source, state 'installed' | 'disabled' | 'removed', config, … }          (packstate.js)
//   pkperms    permission decisions of one pack: { id 'pp-<packId>', packId, caps { <capability key>: { state, scope, at, ver, dev } } }       (packperm.js)
//   pkact      what packs did: append-only events with a stable id, so a synced event is never replayed                                       (packperm.js)
//   pkrem      reminders made by packs: the definition plus its done / dismissed / snoozed state                                              (packrem.js)
//   shortcuts  custom keyboard shortcuts: { id 'sc-<action>', keys, … }                                                                       (keys.js)
// A collection whose records must not be merged by "newest wins" registers its own rule in COLL_MERGE (see mergeData): permissions, for example, never
// widen when two devices disagree.
//   prefs      the user's preferences that follow them between devices: { id 'pf-<key>', key, value } (see "preferences" below; the rest of S.settings is about THIS device)
//   acts       the Statistics tally, one record per device per day: { id 'ac-<device>-<day>', dev, day, k { 'task.done|<list id>|14': 3 } } (see "activity tally")
const COLL_PK = ['packs', 'pkperms', 'pkact', 'pkrem', 'shortcuts'];
const COLL = ['tasks', 'lists', 'habits', 'tags', 'slots', 'notes', 'projects', 'school', 'templates', 'countdowns', 'zones', 'boards', 'contacts', 'csections', 'centries', 'drawings', ...COLL_PK, 'acts', 'prefs'];
const COLL_MERGE = {}; // collection -> (x, y, winner) => merged record, for records that need more than "newest wins"

/* ---------- preferences (0.9.1) ----------
   S.settings used to be wholly per device and never synced, so a theme, quiet hours, accessibility options or the clock format had to be set again on every
   device. The choices that describe the PERSON now travel as records of the `prefs` collection (sealed with everything else); what describes a DEVICE stays
   here: window layout and sizes, background services, the system bridge, update checks, the e-ink / watch layouts, sounds, the background picture, the
   recording switch of History, vibration, and view state (calendar view, notes scope, filters, zoom). PREF_SYNC is the allow-list: a key that is not in
   it is never uploaded, and nothing a remote record says can reach a key (or a sub-key) outside it.
     null            the whole value of S.settings[key] is synced
     { only: [..] }  only those sub-keys          { not: [..] }  every sub-key except those (they stay on this device)
   One record per top-level key; two devices that change the SAME key at once keep the newer change (the other sub-keys of that key go with it). A key still at
   its factory value has no record until somebody changes it, so a new device never overwrites what you chose elsewhere with its defaults. */
var SET_REG = []; // functions that register panels in Settings (setPanel, main.js); a module pushes its own while the app loads and main.js runs them once the panel list exists (a `var`, so it is usable before main.js is read)
const PREF_SYNC = {
  theme: null, customThemes: null, themeOpts: null, look: null, iconSet: null, dateFmt: null, qb: null, sort: null, group: null, weekStart: null,
  tasks: null, quiet: null, digest: null, tips: null, keys: null, clock: null, tz: null, secLook: null, kw: null, cf: null, glass: null,
  draw: { not: ['view', 'adapt'] }, // how a page LOOKS (light / dark, outline) is a choice of each screen
  a11y: { not: ['tactile', 'tacLevel'] }, pomo: { not: ['faceDown'] }, gantt: { not: ['zoom', 'nameW', 'trayW'] },
  tt: { only: ['from', 'to', 'auto', 'weekends', 'fit', 'classes'] }, notes: { only: ['group'] },
  backup: { only: ['freq', 'keep', 'encrypt'] }, // 0.10.1: how often and how many; WHERE (folder, cloud account, tokens) and whether it is switched on stay on this device (backup.js)
};
let PREF_PRISTINE = null; // the settings of a brand-new install (what "never changed" means), built once from migrate()
const SEEN = Object.fromEntries(COLL.map(c => [c, new Map()]));
// (due and time of a task planned in another zone are worked out per device from its anchor, so they are not part of what counts as an edit: zones.js)
const hashOf = o => JSON.stringify(o, function (k, v) { return k === 'u' || ((k === 'due' || k === 'time') && this === o && o.tz && o.zd && o.zt) ? undefined : v; });
// "edited just now" markers: which records this device changed in the last couple of minutes (never synced, never saved)
const EDITED = new Map(), EDIT_SHOW = 120000;
const editedCls = id => (EDITED.has(id) && Date.now() - EDITED.get(id) < EDIT_SHOW ? ' edited' : '');
function initSeen() { for (const c of COLL) { SEEN[c].clear(); for (const o of S[c]) SEEN[c].set(o.id, hashOf(o)); } }
function stamp() {
  const now = Date.now(); let changed = false; const seen = [];
  actAdopt(); // a tally kept by an older version moves into this device's records (once)
  prefMirror(); // a changed preference becomes a change of its record, which is what syncs
  if (typeof pksAdopt === 'function') pksAdopt(); // sections a pack made before it had a record of its own (packstate.js)
  if (typeof tzTaskSync === 'function') for (const t of S.tasks) if (t.tz || t.zd) { try { tzTaskSync(t); } catch (e) { /* a bad zone must never stop saving */ } }
  for (const c of COLL) {
    const live = new Set();
    for (const o of S[c]) {
      live.add(o.id);
      const h = hashOf(o), prev = SEEN[c].get(o.id);
      if (prev !== h) { o.u = Math.max(now, (o.u || 0) + 1, (S.tomb[o.id] || 0) + 1); SEEN[c].set(o.id, h); changed = true; seen.push([c, prev, o]); if (prev && c !== 'habits') EDITED.set(o.id, now); }
    }
    for (const id of [...SEEN[c].keys()]) if (!live.has(id)) { seen.push([c, SEEN[c].get(id), null]); SEEN[c].delete(id); S.tomb[id] = Math.max(now, (S.tomb[id] || 0) + 1); changed = true; }
  }
  if (seen.length && histOn()) { try { histRecord(seen, now); } catch (e) { /* the log is a convenience: never let it break saving */ } }
  if (actStamp(now)) changed = true; // the counts histRecord has just added to this device's records (they are not in `seen`: stamped here so they sync with this very save)
  return changed;
}

/* ---------- history ----------
   A per-device log of what you changed: stamp() already compares every record with its previous state, so the log is
   built from those differences (nothing has to be remembered at each call site). Changes that arrive through sync are
   not logged. Quick successive edits of one record (typing a title) are folded into one entry. */
const HIST_MAX = 2000, HIST_MERGE = 90000;
const HIST_KIND = { tasks: 'task', lists: 'list', habits: 'habit', notes: 'note', slots: 'slot', projects: 'project', templates: 'template', countdowns: 'countdown', zones: 'zone', boards: 'board', contacts: 'contact', csections: 'section', centries: 'entry', drawings: 'drawing' };
const HIST_ACT = { add: '已添加', edit: '已编辑', done: '已完成', reopen: '已重新打开', wontdo: '不做', expired: '已过期', delete: '已删除', restore: '已恢复', purge: '已永久删除', import: '已导入' };
const HIST_IGN = new Set(['u', 'id', 'order', 'updated', 'created', 'doneAt', 'logU', 'deleted', 'log', 'pinned', 'expired']);
const HIST_FLAG = new Set(['notes', 'body', 'subtasks', 'log', 'banner', 'exc', 'rems', 'vars']); // changes shown as "edited", without values
const histName = (k, o) => String((k === 'task' ? o.title : k === 'list' || k === 'habit' || k === 'project' || k === 'template' || k === 'countdown' || k === 'zone' || k === 'board' || k === 'contact' || k === 'section' || k === 'drawing' ? o.name : k === 'note' ? noteTitle(o) : o.title) || '').trim().slice(0, 90) || '未命名';
function histChange(k, o, n) {
  if (k === 'task') {
    if (!o.deleted && n.deleted) return { a: 'delete' };
    if (o.deleted && !n.deleted) return { a: 'restore' };
    if (o.status !== n.status) return { a: n.status === 'done' ? 'done' : n.status === 'wontdo' ? (n.expired ? 'expired' : 'wontdo') : 'reopen' };
    if (n.status === 'wontdo' && !o.expired !== !n.expired) return { a: n.expired ? 'expired' : 'wontdo' }; // (switched from one to the other)
  }
  if (k === 'note' && !o.pinned !== !n.pinned) return { a: 'edit', f: { pinned: [!!o.pinned, !!n.pinned] } };
  if (k === 'habit') { // check-ins: which days were ticked or unticked
    const on = [], off = [];
    for (const d of Object.keys(n.log || {})) if (n.log[d] && !(o.log || {})[d]) on.push(d);
    for (const d of Object.keys(o.log || {})) if (o.log[d] && !(n.log || {})[d]) off.push(d);
    if (on.length || off.length) { const e = { a: on.length ? 'done' : 'reopen', d: (on.length ? '已打卡 ' : '取消打卡 ') + (on.length ? on : off).sort().join(', ') }; if ((on.length || off.length) > 1) e.c = on.length || off.length; return e; }
  }
  const f = {};
  for (const key of new Set([...Object.keys(o), ...Object.keys(n)])) {
    if (HIST_IGN.has(key)) continue;
    const a = o[key], b = n[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) f[key] = HIST_FLAG.has(key) ? [null, null] : [typeof a === 'string' ? a.slice(0, 120) : a ?? null, typeof b === 'string' ? b.slice(0, 120) : b ?? null];
  }
  return Object.keys(f).length ? { a: 'edit', f } : null;
}
function histRecord(seen, now) {
  const out = [], clones = new Set();
  for (const [c, prev, cur] of seen) if (c === 'tasks' && !prev && cur && cur.log && cur.status === 'done') clones.add(cur.title);
  for (const [c, prevJson, cur] of seen) {
    const k = HIST_KIND[c]; if (!k) continue;
    const o = prevJson ? JSON.parse(prevJson) : null, s = actScope(c, cur || o); // s: where it is filed, for the Statistics tally (dropped before the entry is stored)
    if (!o && cur) { out.push(cur.log && cur.status === 'done' ? { k, a: 'done', id: cur.id, n: histName(k, cur), d: '重复任务：本次', s } : { k, a: 'add', id: cur.id, n: histName(k, cur), s }); continue; }
    if (o && !cur) { out.push({ k, a: k === 'task' ? 'purge' : 'delete', id: o.id, n: histName(k, o), s }); continue; }
    if (!o || !cur) continue;
    const ch = histChange(k, o, JSON.parse(hashOf(cur)));
    if (!ch) continue;
    // the next-date change of a repeating task that was just ticked is already told by its "completed" entry
    if (k === 'task' && ch.f && clones.has(cur.title) && cur.repeat && Object.keys(ch.f).every(x => x === 'due' || x === 'subtasks' || x === 'time')) continue;
    out.push({ k, ...ch, id: cur.id, n: histName(k, cur), s });
  }
  const H = S.history;
  for (const e of out) {
    e.t = now; actTally(e, now); delete e.s;
    if (e.a === 'edit' && e.f) { // fold into a recent edit of the same record
      const prev = H.slice(-25).reverse().find(x => x.id === e.id && x.a === 'edit' && x.f && now - x.t < HIST_MERGE);
      if (prev) {
        for (const [key, [from, to]] of Object.entries(e.f)) prev.f[key] = prev.f[key] ? [prev.f[key][0], to] : [from, to];
        for (const key of Object.keys(prev.f)) if (!HIST_FLAG.has(key) && JSON.stringify(prev.f[key][0]) === JSON.stringify(prev.f[key][1])) delete prev.f[key];
        prev.t = now; prev.n = e.n;
        if (!Object.keys(prev.f).length) H.splice(H.indexOf(prev), 1);
        continue;
      }
    }
    H.push(e);
  }
  if (H.length > HIST_MAX) H.splice(0, H.length - HIST_MAX);
  actPrune();
}
// a line in the History list that is about the app rather than one record: histNote('import', 'Imported 12 notes'), histNote('edit', 'Theme: Nord', 'settings').
// a = an action of HIST_ACT, k = what it concerns ('app' by default; 'settings', 'pack', 'theme', 'section', 'import' have their own filter chip)
function histNote(a, text, k = 'app') { if (!histOn()) return; S.history.push({ t: Date.now(), k, a, id: '', n: String(text || '').slice(0, 160) }); if (S.history.length > HIST_MAX) S.history.splice(0, S.history.length - HIST_MAX); }

/* ---------- activity tally (what Statistics reads) ----------
   The log above keeps the last 2000 entries; Statistics wants far more than that, so each entry is also counted per day:
   S.activity.days['2026-11-17']['task.done|<list id>|14'] = 3  (kind.action | where it is filed | hour of the day, '' when unknown).
   Only while history is on on the device that does the action.
   0.9.1: the tally is SYNCED, as one record per device per day in S.acts: { id 'ac-<device>-<day>', dev, day, k: { <key above>: count } }. A device only ever
   writes its own records, and two copies of one record merge by taking the larger count of every key (a counter only grows), so merging is commutative and
   idempotent and can neither double-count nor lose a device's counts, however often or in whatever order devices sync. What Statistics shows is the sum of
   every device's records (actDays): two devices holding the same synced data show the same numbers. Records ride in the sealed sync file like everything else.
   What stays on the device: the History list (S.history, a log of what happened HERE) and whether this device records (settings.history.on).
   The day and the hour are those of the device that did the action, fixed when it is counted (so they never move when someone travels or syncs).
   Reset / delete: the records are removed, which syncs as deletions (a device that is offline and keeps counting can bring its own older counts back once). */
const ACT_KEEP = 800, ACT_EDIT = new Map();
const histOn = () => !!(S.settings && S.settings.history && S.settings.history.on);
const actNew = () => ({ v: 1, on: 0, filled: 0, days: {} }); // .days is only what an older version kept: actAdopt moves it into S.acts
function actKeys(k) { const r = {}; if (k && typeof k === 'object') for (const [key, n] of Object.entries(k)) if (key.length <= 90 && Number.isFinite(n) && n > 0) r[key] = Math.round(n); return r; }
function actNormalise(a) {
  const o = actNew(); if (!a || typeof a !== 'object') return o;
  o.on = +a.on || 0; o.filled = +a.filled || 0;
  if (a.days && typeof a.days === 'object') for (const [d, m] of Object.entries(a.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !m || typeof m !== 'object') continue;
    const r = actKeys(m); if (Object.keys(r).length) o.days[d] = r;
  }
  return o;
}
function actScope(c, o) {
  if (!o) return '';
  if (c === 'tasks') return o.listId || 'inbox';
  if (c === 'lists') return o.id;
  if (c === 'notes') return o.listId || (o.projectId ? 'p:' + o.projectId : '');
  if (c === 'projects') return 'p:' + o.id;
  return '';
}
// this device's id for its records (the sync configuration's; it is not part of the synced data)
function actDev() { try { return String(Sync.cfg.device || 'local').replace(/[^\w-]/g, '').slice(0, 40) || 'local'; } catch (e) { return 'local'; } }
// an older version's per-device tally (S.activity.days) becomes this device's records; max() makes doing it twice harmless
function actAdopt() {
  const A = S.activity; if (!A || !A.days) return; const ds = Object.keys(A.days); if (!ds.length) return;
  const dev = actDev();
  for (const day of ds) {
    const id = 'ac-' + dev + '-' + day; let r = S.acts.find(x => x.id === id); if (!r) S.acts.push(r = { id, dev, day, k: {} });
    for (const [key, n] of Object.entries(A.days[day])) r.k[key] = Math.max(r.k[key] || 0, n);
  }
  A.days = {};
}
// the sum of every device's counts: { 'YYYY-MM-DD': { key: count } }. Pure function of the synced records.
function actDays() {
  actAdopt(); const out = {};
  for (const r of S.acts) { const day = out[r.day] || (out[r.day] = {}); for (const [k, n] of Object.entries(r.k || {})) day[k] = (day[k] || 0) + n; }
  return out;
}
// two copies of one record: the larger count of every key. If that differs from the newer copy it must propagate: u above both sides.
COLL_MERGE.acts = (x, y, w) => {
  const k = {}; for (const key of new Set([...Object.keys(x.k || {}), ...Object.keys(y.k || {})])) k[key] = Math.max((x.k || {})[key] || 0, (y.k || {})[key] || 0);
  const m = { ...w, k }; if (canon(k) !== canon(w.k)) m.u = Math.max(x.u || 0, y.u || 0) + 1; return m;
};
// stamps this device's changed or new records after histRecord has counted (see stamp); removed ones become tombstones
function actStamp(now) {
  let ch = false; const live = new Set();
  for (const o of S.acts) {
    live.add(o.id); const h = hashOf(o), prev = SEEN.acts.get(o.id);
    if (prev !== h) { o.u = Math.max(now, (o.u || 0) + 1, (S.tomb[o.id] || 0) + 1); SEEN.acts.set(o.id, h); ch = true; }
  }
  for (const id of [...SEEN.acts.keys()]) if (!live.has(id)) { SEEN.acts.delete(id); S.tomb[id] = Math.max(now, (S.tomb[id] || 0) + 1); ch = true; }
  return ch;
}
// dev: 'bf' for the counts made from what already existed (backfill): one shared record per day whose content depends only on the data, so two devices doing it agree
function actCount(kind, act, scope, n, t, noHour, dev) {
  if (!S.activity || !(n > 0)) return;
  actAdopt(); const d = new Date(t), day = ymd(d), who = dev || actDev(), id = 'ac-' + who + '-' + day;
  let r = S.acts.find(x => x.id === id); if (!r) S.acts.push(r = { id, dev: who, day, k: {} });
  const key = `${kind}.${act}|${String(scope || '').replace(/\|/g, '').slice(0, 40)}|${noHour ? '' : d.getHours()}`;
  r.k[key] = (r.k[key] || 0) + Math.round(n);
}
function actTally(e, now) {
  if (!histOn() || e.k === 'app') return;
  if (e.a === 'edit') { // typing in one record is one edit, not one per pause (the same fold as the log's)
    const last = ACT_EDIT.get(e.id); ACT_EDIT.set(e.id, now);
    if (ACT_EDIT.size > 500) ACT_EDIT.clear();
    if (last && now - last < HIST_MERGE) return;
  }
  actCount(e.k, e.a, e.s, e.c || 1, now);
}
// a focus session (the timer, or another app through the bridge): counted as a "completed" focus entry plus its minutes
function actFocus(min, taskId, ts) {
  if (!histOn()) return;
  const t = taskId ? getT(taskId) : null, sc = t ? t.listId || 'inbox' : '';
  actCount('focus', 'done', sc, 1, ts || Date.now()); actCount('focus', 'min', sc, Math.max(1, Math.round(min || 0)), ts || Date.now());
}
function actPrune() { // only this device's own records: another device prunes its own
  actAdopt(); const dev = actDev(), days = S.acts.filter(r => r.dev === dev).map(r => r.day).sort(); if (days.length <= ACT_KEEP + 30) return;
  const cut = new Set(days.slice(0, days.length - ACT_KEEP)); S.acts = S.acts.filter(r => !(r.dev === dev && cut.has(r.day)));
}
// Reset / delete the tally everywhere: the records are removed now (flush), so the removal syncs as deletions
function actClear() { S.acts = []; S.activity.days = {}; flush(); }
// turning history on starts Statistics from what is already stored: when each task, note and habit check-in was made (done once)
function actBackfill() {
  const A = S.activity; if (A.filled) return 0; let n = 0;
  if (S.acts.length) { A.filled = Date.now(); return 0; } // Statistics already started on a device of yours: counting what exists again would count it twice
  const at = (kind, act, scope, t, noHour) => { if (t > 0 && t <= Date.now()) { actCount(kind, act, scope, 1, t, noHour, 'bf'); n++; } };
  for (const t of S.tasks) { if (t.created) at('task', 'add', actScope('tasks', t), t.created); if (t.status === 'done' && t.doneAt) at('task', 'done', actScope('tasks', t), t.doneAt); }
  for (const x of S.notes) { at('note', 'add', actScope('notes', x), x.created); if (x.updated && x.updated - x.created > 120000) at('note', 'edit', actScope('notes', x), x.updated); }
  for (const h of S.habits) for (const d of Object.keys(h.log || {})) if (h.log[d]) { at('habit', 'done', '', pYmd(d).getTime(), true); }
  for (const p of S.pomo || []) { const tk = p.task ? getT(p.task) : null, sc = tk ? tk.listId || 'inbox' : ''; actCount('focus', 'done', sc, 1, p.ts, false, 'bf'); actCount('focus', 'min', sc, Math.max(1, p.min || 1), p.ts, false, 'bf'); n++; }
  A.filled = Date.now(); actPrune(); return n;
}

let S = load();
initSeen();
let saveTimer;
const hooks = { change() {} }; // sync.js hooks in here
/* ---- preferences: S.settings <-> S.prefs (the allow-list is PREF_SYNC, above) ---- */
const prefCanon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(i => [i, x[i]])) : x));
const prefIn = (key, k) => { const sp = PREF_SYNC[key]; return !sp || (sp.only ? sp.only.includes(k) : !(sp.not || []).includes(k)); };
// the part of a value that this device is allowed to sync (undefined when the key is not synced at all)
function prefPick(src, key) {
  if (!(key in PREF_SYNC) || !src || src[key] === undefined) return undefined;
  const v = JSON.parse(JSON.stringify(src[key]));
  return PREF_SYNC[key] && v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => prefIn(key, k))) : v;
}
const prefPristine = () => PREF_PRISTINE || (PREF_PRISTINE = migrate({ ...EMPTY_DATA(), settings: {} }).settings);
function prefClean(list) { // (structure only: types are checked where a value is applied)
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter(r => r && typeof r.id === 'string' && r.key in PREF_SYNC && r.id === 'pf-' + r.key && r.value !== undefined && !seen.has(r.id) && seen.add(r.id));
}
// keep what another version of the app stored in a sub-key this one does not own
const prefJoin = (key, old, mine) => (mine && typeof mine === 'object' && !Array.isArray(mine) && old && typeof old === 'object' && !Array.isArray(old) ? { ...Object.fromEntries(Object.entries(old).filter(([k]) => !prefIn(key, k))), ...mine } : mine);
function prefMirror() {
  if (!S.settings) return;
  const pri = prefPristine(), byId = new Map(S.prefs.map(r => [r.id, r]));
  for (const key of Object.keys(PREF_SYNC)) {
    const cur = prefPick(S.settings, key); if (cur === undefined) continue;
    const rec = byId.get('pf-' + key);
    if (rec) { if (prefCanon(prefPick({ [key]: rec.value }, key)) !== prefCanon(cur)) rec.value = prefJoin(key, rec.value, cur); }
    else if (prefCanon(cur) !== prefCanon(prefPick(pri, key))) S.prefs.push({ id: 'pf-' + key, key, value: cur }); // only what somebody changed has a record
  }
}
// records -> S.settings (a record of the wrong shape, or reaching a sub-key outside the allow-list, is ignored); `gone`: keys whose record was deleted -> default
function prefApply(gone = []) {
  const pri = prefPristine(); let changed = false;
  const put = (key, v) => {
    if (prefCanon(prefPick(S.settings, key)) === prefCanon(v)) return;
    const cur = S.settings[key], obj = v && typeof v === 'object' && !Array.isArray(v);
    S.settings[key] = obj && cur && typeof cur === 'object' && !Array.isArray(cur) ? { ...cur, ...v } : v; changed = true;
  };
  for (const r of S.prefs) {
    const p = prefPick(pri, r.key), v = prefPick({ [r.key]: r.value }, r.key);
    if (p === undefined || v === undefined || typeof v !== typeof p || Array.isArray(v) !== Array.isArray(p) || (v === null) !== (p === null)) continue;
    put(r.key, v);
  }
  for (const key of gone) { const p = prefPick(pri, key); if (p !== undefined) put(key, p); }
  return changed;
}
function prefEffects() { // what the screen needs after preferences arrived from another device
  try { if (typeof applyTheme === 'function') applyTheme(); if (typeof a11yApply === 'function') a11yApply(); if (typeof skHintsRefresh === 'function') skHintsRefresh(); if (typeof bgSync === 'function') bgSync(true); } catch (e) { /* the screen catches up on the next render */ }
}

function flush() {
  clearTimeout(saveTimer);
  if (Vault.locked) return; // locked: S is only a placeholder, so nothing is stamped, saved or synced
  for (const t of S.tasks) if (t.exc && t.repeat && t.due) occSettle(t); // a due date that has landed on a skipped day moves to the next real one, whichever screen set it
  const changed = stamp();
  if (typeof histSettings === 'function') { try { histSettings(); } catch (e) { /* History is a convenience: it never stops a save */ } } // settings changes become History lines (histx.js)
  persist();
  if (changed) { hooks.change(); if (typeof dockSaved === 'function') dockSaved(); if (typeof editedPaint === 'function') editedPaint(); if (typeof widgetPush === 'function') widgetPush(); if (typeof bgSync === 'function') bgSync(); }
  else if (typeof dockSaved === 'function') dockSaved(true);
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 120); if (typeof savePending === 'function') savePending(); if (typeof pksyTouch === 'function') pksyTouch(); }

/* ---------- merge (pure): last-writer-wins per record, deletions via tombstones ---------- */
const TOMB_TTL = 180 * 864e5;
const canon = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k]]));
const cyrb53 = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
const snapshot = () => ({ ...Object.fromEntries(COLL.map(c => [c, S[c]])), pomo: S.pomo, tomb: S.tomb });
function fingerprint(d) {
  const p = [];
  for (const c of COLL) for (const o of (d[c] || [])) p.push(c[0] + o.id + ':' + (o.u || 0));
  p.sort();
  for (const id of Object.keys(d.tomb || {}).sort()) p.push('x' + id + ':' + d.tomb[id]);
  p.push('p' + (d.pomo || []).length);
  return cyrb53(p.join('|'));
}
function pickNewer(x, y) {
  const a = x.u || 0, b = y.u || 0;
  if (a !== b) return a > b ? x : y;
  return JSON.stringify(x) >= JSON.stringify(y) ? x : y; // same clock tick: any deterministic rule, so both devices agree
}
// habits: the winner supplies name/icon/colour; check-ins are merged per day so two devices ticking different days both survive
function mergeHabit(x, y, w) {
  const lx = x.log || {}, ly = y.log || {}, ux = x.logU || {}, uy = y.logU || {};
  const log = {}, logU = {};
  for (const d of [...new Set([...Object.keys(lx), ...Object.keys(ly), ...Object.keys(ux), ...Object.keys(uy)])].sort()) {
    const tx = ux[d] || 0, ty = uy[d] || 0;
    if (tx > ty ? lx[d] : ty > tx ? ly[d] : lx[d] || ly[d]) log[d] = 1;
    if (tx || ty) logU[d] = Math.max(tx, ty);
  }
  const m = { ...w, log, logU };
  if (canon(log) !== canon(w.log) || canon(logU) !== canon(w.logU)) m.u = Math.max(x.u || 0, y.u || 0) + 1; // differs from both sides → must propagate
  return m;
}
function mergeData(L, R) {
  const out = { tomb: {} }, tombs = new Map(), now = Date.now();
  for (const t of [L.tomb || {}, R.tomb || {}]) for (const [id, ts] of Object.entries(t)) tombs.set(id, Math.max(tombs.get(id) || 0, ts));
  for (const c of COLL) {
    const a = new Map((L[c] || []).map(o => [o.id, o])), b = new Map((R[c] || []).map(o => [o.id, o])), res = [];
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      let x = a.get(id), y = b.get(id);
      // a copy that was deleted at least as recently as it was last edited takes no part in a custom merge (a stale copy must not bring a reset or revoked record back)
      if (COLL_MERGE[c] && tombs.has(id)) { const tb = tombs.get(id); if (x && tb >= (x.u || 0)) x = undefined; if (y && tb >= (y.u || 0)) y = undefined; if (!x && !y) continue; }
      let w = x && y ? pickNewer(x, y) : x || y;
      if (c === 'habits' && x && y) w = mergeHabit(x, y, w);
      else if (COLL_MERGE[c] && x && y) w = COLL_MERGE[c](x, y, w);
      if ((tombs.get(id) || 0) >= (w.u || 0) && tombs.has(id)) continue; // deleted at least as recently as it was last edited
      tombs.delete(id); // an edit newer than the deletion resurrects the record
      res.push(w);
    }
    out[c] = res;
  }
  for (const [id, ts] of tombs) if (now - ts < TOMB_TTL) out.tomb[id] = ts;
  const seen = new Set(), pomo = [];
  for (const p of [...(L.pomo || []), ...(R.pomo || [])]) { const k = p.ts + '|' + p.min + '|' + (p.task || ''); if (!seen.has(k)) { seen.add(k); pomo.push(p); } }
  out.pomo = pomo.sort((p, q) => p.ts - q.ts);
  return out;
}
function applyMerged(m) {
  const hadPrefs = S.prefs.map(r => r.key), hadPerms = S.pkperms.length > 0;
  for (const c of COLL) S[c] = m[c] || []; S.pomo = m.pomo; S.tomb = m.tomb;
  S.prefs = prefClean(S.prefs); // (before it is applied: only a record that really is a preference may touch the settings)
  const prefsMoved = prefApply(hadPrefs.filter(k => !S.prefs.some(r => r.key === k))); // (a preference record that was deleted elsewhere puts that preference back to its default here too)
  migrate(S); if (typeof tzReflow === 'function') { try { tzReflow(); } catch (e) { /* later */ } } initSeen();
  if (typeof pkpArrived === 'function') pkpArrived(hadPerms); // permissions this device never saw wait for the person's OK here
  persist(true); // if storage is full the copy in memory is still right
  if (prefsMoved) prefEffects();
}
// Replace everything (import / undo) in a way that sync treats as a deliberate edit: gone records become tombstones, kept ones are re-stamped
function replaceAll(d, o = {}) {
  const old = {}; for (const c of COLL) old[c] = S[c].map(x => x.id);
  const tomb = { ...S.tomb }, now = Date.now(), hist = S.history, act = S.activity, acts = S.acts;
  S = migrate({ ...d, tomb: {} }); S.history = hist; S.activity = act;
  if (!o.wipeActs) S.acts = acts; // what you did stays counted when data is restored or imported (o.wipeActs: Delete everything)
  for (const c of COLL) {
    if (c === 'acts' && !o.wipeActs) continue;
    const ids = new Set(S[c].map(o => o.id));
    for (const id of old[c]) if (!ids.has(id)) tomb[id] = now;
    S[c].forEach(o => { o.u = now; delete tomb[o.id]; });
  }
  S.tomb = tomb; initSeen(); flush(); hooks.change();
}
const getT = id => S.tasks.find(t => t.id === id);
/* ---------- tag colours, timetable helpers ---------- */
const tagColor = name => { const r = S.tags.find(x => x.id === 'tag-' + name); return r ? r.color : null; };
function setTagColor(name, color) {
  const id = 'tag-' + name, i = S.tags.findIndex(x => x.id === id);
  if (!color) { if (i >= 0) S.tags.splice(i, 1); } else if (i >= 0) S.tags[i].color = color; else S.tags.push({ id, name, color });
  save();
}
function renameTag(from, to) {
  const c = tagColor(from);
  S.tasks.forEach(t => { if (t.tags.includes(from)) t.tags = [...new Set(t.tags.map(g => (g === from ? to : g)))]; });
  setTagColor(from, null);
  if (c && !tagColor(to)) setTagColor(to, c);
  save();
}
const toMin = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const fromMin = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const slotById = id => S.slots.find(x => x.id === id);
function nextSlotDate(s, from = new Date()) { for (let i = 0; i < 7; i++) { const d = addDays(from, i); if ((s.days || []).includes(d.getDay())) return d; } return from; }
/* Times are stored as 24-hour "HH:MM" and drawn the way Settings -> Clock says (12-hour with AM / PM unless "24-hour" is on).
   Anything that is not a real time shows as nothing rather than "NaN:NaN". */
const validHM = x => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(x || ''));
const clock24 = () => !!(S && S.settings && S.settings.clock && S.settings.clock.h24);
function fmtMin(min, o) { // minutes after midnight (1440 = the end of the day)
  if (!Number.isFinite(min)) return '';
  const m = ((Math.round(min) % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60;
  if (clock24()) return pad(h) + ':' + pad(mm);
  return (h % 12 || 12) + ':' + pad(mm) + (o && o.noAp ? '' : '\u00a0' + (h < 12 ? '上午' : '下午'));
}
const fmtTime = hm => (validHM(hm) ? fmtMin(toMin(hm)) : '');
// "9:00–10:30 AM" when both ends are on the same side of noon, "11:30 AM–1:00 PM" otherwise; a missing or backwards end shows just the start
function fmtRange(a, b) {
  a = typeof a === 'string' ? (validHM(a) ? toMin(a) : NaN) : a; b = typeof b === 'string' ? (validHM(b) ? toMin(b) : NaN) : b;
  if (!Number.isFinite(a)) return '';
  if (!Number.isFinite(b) || b <= a) return fmtMin(a);
  const same = !clock24() && Math.floor((a % 1440) / 720) === Math.floor((b % 1440) / 720);
  return fmtMin(a, { noAp: same }) + '–' + fmtMin(b);
}
const fmtHour = h => (clock24() ? pad(h % 24) + ':00' : ((h % 12) || 12) + '\u00a0' + (h % 24 < 12 ? '上午' : '下午'));
const fmtDur = m => (m % 60 === 0 ? `${m / 60}小时` : m > 60 ? `${Math.floor(m / 60)}小时${m % 60}分钟` : `${m}分钟`);
const listOf = id => S.lists.find(l => l.id === id) || S.lists[0];
/* ---------- sublists and projects ----------
   A list may sit inside another (list.parent) to any depth; a list's view includes its sublists. A project links any
   number of lists (and so their sublists) so they can be looked at together. A missing or cyclic parent is treated as top level. */
function listTree() {
  const ids = new Set(S.lists.map(l => l.id)), by = new Map(), out = [], seen = new Set();
  for (const l of S.lists) { if (l.id === 'inbox') continue; const p = l.parent && ids.has(l.parent) && l.parent !== l.id && l.parent !== 'inbox' ? l.parent : ''; if (!by.has(p)) by.set(p, []); by.get(p).push(l); }
  const walk = (p, d) => { for (const l of by.get(p) || []) { if (seen.has(l.id)) continue; seen.add(l.id); out.push({ l, depth: d, kids: (by.get(l.id) || []).length }); walk(l.id, d + 1); } };
  walk('', 0);
  for (const l of S.lists) if (l.id !== 'inbox' && !seen.has(l.id)) { seen.add(l.id); out.push({ l, depth: 0, kids: 0 }); } // only reachable through a cycle
  return out;
}
function listDescendants(id) {
  const out = [], seen = new Set([id]); let frontier = [id];
  while (frontier.length) { const next = []; for (const l of S.lists) if (l.parent && frontier.includes(l.parent) && !seen.has(l.id)) { seen.add(l.id); out.push(l.id); next.push(l.id); } frontier = next; }
  return out;
}
function listPath(id) { const out = [], seen = new Set(); let l = S.lists.find(x => x.id === id); while (l && !seen.has(l.id)) { seen.add(l.id); out.unshift(l.name); l = l.parent ? S.lists.find(x => x.id === l.parent) : null; } return out; }
const listLabel = id => listPath(id).join(' › ');
const listIds = id => [id, ...listDescendants(id)];
const projectOf = id => S.projects.find(p => p.id === id);
const projectListIds = p => [...new Set((p.listIds || []).filter(id => S.lists.some(l => l.id === id)).flatMap(listIds))];
function newTask(o = {}) {
  const top = Math.min(0, ...S.tasks.map(x => x.order || 0)) - 1000;
  return { id: uid(), title: '', notes: '', listId: 'inbox', due: null, time: null, priority: 0, tags: [], subtasks: [], repeat: null, reminder: null, status: 'open', section: null, created: Date.now(), order: top, ...o };
}
function toggleDone(t) {
  const wasOpen = t.status === 'open';
  if (t.status === 'open') {
    if (t.repeat && t.due) {
      const nx = nextOcc(t);
      if (nx) {
        // the finished occurrence is kept as a record with its own copy of the notes, links and files; the live task carries
        // all of them into the next occurrence (ticked checklist items in its notes start again, like subtasks).
        // The record keeps the time and length that occurrence really had (an exception, if there was one).
        const copy = { ...t, id: uid(), status: 'done', doneAt: Date.now(), log: 1, of: t.id, repeat: null, reminder: null, subtasks: t.subtasks.map(s => ({ ...s })), tags: [...t.tags], links: [...(t.links || [])], files: (t.files || []).map(f => ({ ...f })), time: tmEff(t), dur: durEff(t) };
        delete copy.until; delete copy.exc; delete copy.rems; if (!copy.dur) delete copy.dur;
        S.tasks.push(copy);
        t.due = nx; t.subtasks.forEach(s => { s.done = false; });
        if (t.exc) { for (const k of Object.keys(t.exc)) if (k < nx) delete t.exc[k]; if (!Object.keys(t.exc).length) delete t.exc; } // exceptions that are behind us are done with
        if (Array.isArray(t.rems)) t.rems = t.rems.filter(r => typeof r === 'number'); // a one-off reminder at a fixed time does not come round again
        if (t.notes) t.notes = t.notes.replace(/^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)[xX](\])/gm, '$1 $2');
        toast('已完成 — 下一次：' + dueLabel(t)); sfx('done');
      } else { t.status = 'done'; t.doneAt = Date.now(); toast('已完成 — 这是最后一次'); sfx('done'); } // the end date has passed: it is finished for good
    } else { t.status = 'done'; t.doneAt = Date.now(); sfx('done'); }
  } else { t.status = 'open'; delete t.doneAt; sfx('undo'); }
  save();
  if (typeof brEvent === 'function') brEvent(wasOpen ? 'task.completed' : 'task.reopened', t); // other apps that are connected hear about it
}

/* ---------- ending a task without doing it: "Won't do" and "Expired" (0.12.0) ----------
   Both leave the task finished-but-not-done (status 'wontdo', so every list, count and sync rule that already knows Won't do keeps working). The difference is the
   reason: Won't do is a choice ("I decided not to"); Expired is a fact ("it can no longer be done": the bin day went by, the event is over). An expired task also carries
   expired: true, which is what the Expired view, the label, the icon and the History entry go by. A task that repeats can be ended for this time only (the occurrence is
   kept as a record, like a completed one, and the series carries on with its next date) or all of it. Reopening clears both. */
const taskEnded = t => t.status === 'wontdo';
const endKind = t => t.status === 'wontdo' ? (t.expired ? 'expired' : 'wontdo') : '';
const END_NAME = { wontdo: '不做', expired: '已过期' };
function endTask(t, kind, scope) {
  if (kind !== 'wontdo' && kind !== 'expired') return false;
  const expired = kind === 'expired';
  if (scope === 'once' && t.status === 'open' && t.repeat && t.due) {
    const nx = nextOcc(t);
    if (nx) { // this occurrence is kept as a record of its own; the live task moves on exactly as when it is completed
      const copy = { ...t, id: uid(), status: 'wontdo', log: 1, of: t.id, repeat: null, reminder: null, subtasks: t.subtasks.map(s => ({ ...s })), tags: [...t.tags], links: [...(t.links || [])], files: (t.files || []).map(f => ({ ...f })) };
      if (expired) copy.expired = true; else delete copy.expired;
      delete copy.until; delete copy.exc; delete copy.rems; delete copy.doneAt; if (!copy.dur) delete copy.dur;
      S.tasks.push(copy);
      t.due = nx; t.subtasks.forEach(s => { s.done = false; });
      if (t.exc) { for (const k of Object.keys(t.exc)) if (k < nx) delete t.exc[k]; if (!Object.keys(t.exc).length) delete t.exc; }
      if (Array.isArray(t.rems)) t.rems = t.rems.filter(r => typeof r === 'number');
      if (t.notes) t.notes = t.notes.replace(/^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)[xX](\])/gm, '$1 $2');
      save(); toast(`${END_NAME[kind]}（本次）— 下一次：${dueLabel(t)}`); sfx('undo');
      return true;
    }
  }
  t.status = 'wontdo'; if (expired) t.expired = true; else delete t.expired; delete t.doneAt;
  save(); toast(`已标记为${END_NAME[kind]}${t.repeat ? '（整个系列）' : ''}`); sfx('undo');
  return true;
}
function reopenTask(t) { t.status = 'open'; delete t.expired; delete t.doneAt; save(); sfx('undo'); }
// asks "just this time, or the whole series?" for a task that repeats (any other task is ended straight away); resolves to 'once' | 'all' | null
const askEndScope = (t, kind) => new Promise(res => {
  if (!(t.repeat && t.due)) return res('all');
  openModal(`<h3>${esc(END_NAME[kind])}：${esc(t.title || '此任务')}</h3><p>这是一个重复任务。${kind === 'expired' ? '是仅本次已过期，还是整个系列都已过期？' : '是仅跳过本次，还是停止整个系列？'}</p>
<div class="mact" style="flex-wrap:wrap"><button data-m="no">取消</button><button data-m="all">整个系列</button><button class="pri" data-m="once">仅本次</button></div>`, m => {
    const done = v => { closeModal(); res(v); };
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b) done(b.dataset.m === 'no' ? null : b.dataset.m); else if (e.target.classList.contains('mback')) done(null); };
  });
});

/* ---------- standalone notes ---------- */
const noteById = id => S.notes.find(n => n.id === id);
// A note's title as it is written (markdown and all): the title field, else the first line of the text without its block marker.
// Only the marker is removed (#, >, -, 1., [ ]), so **bold** or `code` at the start of a line survives and can be rendered.
const NOTE_MARK = /^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+|\[[ xX]\]\s+)+/;
const noteTitleSrc = n => (n.title && n.title.trim()) || (String(n.body || '').split('\n').map(l => l.trim().replace(NOTE_MARK, '').replace(/\s+#+\s*$/, '').trim()).find(Boolean) || '未命名笔记');
// The same title as plain text (for menus, history, wiki links): the markup is rendered and then the tags are dropped.
const mdPlain = s => String(mdInline(String(s || ''), true)).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const noteTitle = n => mdPlain(noteTitleSrc(n)).trim().slice(0, 80) || '未命名笔记';
const noteTitleHtml = n => mdInline(noteTitleSrc(n), true) || esc(noteTitle(n));
function newNote(o = {}) { const now = Date.now(); return { id: uid(), title: '', body: '', tags: [], pinned: false, created: now, updated: now, ...o }; }
const noteByTitle = name => { const k = String(name || '').trim().toLowerCase(); return k ? S.notes.find(n => noteTitle(n).toLowerCase() === k || noteTitleSrc(n).toLowerCase() === k) || null : null; };
const wordCount = txt => (String(txt || '').replace(/!\[[^\]\n]*\]\(ot-(?:drawing|file):[\w-]+\)/g, '').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

/* ---------- where a note lives: a list or a project ----------
   note.listId / note.projectId say where a note is filed (at most one of them; neither = unfiled). A list's notes include those of its
   sublists, and a project's notes include those filed in any of its lists. A list or project that was deleted simply means "unfiled". */
function noteHomeOf(n) {
  if (n.projectId && S.projects.some(p => p.id === n.projectId)) return { kind: 'project', id: n.projectId };
  if (n.listId && n.listId !== 'inbox' && S.lists.some(l => l.id === n.listId)) return { kind: 'list', id: n.listId };
  return { kind: '', id: '' };
}
// scope: '' = every note, 'none' = unfiled, 'list:ID', 'project:ID'
function noteInScope(n, scope) {
  if (!scope) return true;
  const h = noteHomeOf(n);
  if (scope === 'none') return !h.kind;
  if (scope.startsWith('list:')) return h.kind === 'list' && listIds(scope.slice(5)).includes(h.id);
  if (scope.startsWith('project:')) { const p = projectOf(scope.slice(8)); return !!p && (h.kind === 'project' ? h.id === p.id : h.kind === 'list' && projectListIds(p).includes(h.id)); }
  return true;
}
const noteScopeValid = scope => !scope || scope === 'none' || (scope.startsWith('list:') && S.lists.some(l => l.id === scope.slice(5))) || (scope.startsWith('project:') && !!projectOf(scope.slice(8)));
const noteScope = () => { const sc = (S.settings.notes || {}).scope || ''; return noteScopeValid(sc) ? sc : ''; };
const noteHomePatch = scope => (scope.startsWith('list:') ? { listId: scope.slice(5) } : scope.startsWith('project:') ? { projectId: scope.slice(8) } : {});
// the dropdown value of a note's home: '', 'l:ID' or 'p:ID'
const noteHomeValue = n => { const h = noteHomeOf(n); return h.kind === 'project' ? 'p:' + h.id : h.kind === 'list' ? 'l:' + h.id : ''; };
function noteSetHome(n, v) {
  delete n.listId; delete n.projectId;
  if (v.startsWith('p:')) n.projectId = v.slice(2); else if (v.startsWith('l:')) n.listId = v.slice(2);
  n.updated = Date.now();
}
// when a list or project goes away its notes become unfiled
const notesDetach = (kind, id) => S.notes.forEach(n => { if (kind === 'list' && n.listId === id) { delete n.listId; } else if (kind === 'project' && n.projectId === id) { delete n.projectId; } });

/* ---------- links between tasks and notes ----------
   A task keeps the ids of the notes it is linked to (task.links). The other direction is worked out, never stored, so a link
   is one fact in one record: it syncs with the task, and cannot disagree with itself. A deleted note simply drops out. */
const linkedNotes = t => (t.links || []).map(id => noteById(id)).filter(Boolean);
const linkedTasks = n => S.tasks.filter(t => !t.deleted && !t.log && (t.links || []).includes(n.id));
function setLink(t, noteId, on) {
  const cur = t.links || [], has = cur.includes(noteId);
  if (on && !has) t.links = [...cur, noteId]; else if (!on && has) t.links = cur.filter(x => x !== noteId);
  save();
}

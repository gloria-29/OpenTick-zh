/* OpenTick habits: reaching any date, and the history graph.
   Dates are always handled as local calendar days (a "YYYY-MM-DD" key, or a Date at local midnight moved with setDate), never as
   24-hour millisecond steps, so month ends, leap days and daylight-saving changes cannot shift a check-in onto the wrong day.

   What the history graph colours (one habit, or all habits together), for each day up to today:
     done   the habit was checked in that day
     open   it still needed a check-in: a daily habit, or a weekly / monthly goal not yet met earlier in that week / month
     met    a weekly / monthly goal that was already met earlier in its period: it is not asking for more, so it is not counted
     na     before the habit existed (its created date, or its first check-in if that is older)
   A day's level is  done / (done + open)  with  0 = none, 1 = up to a third, 2 = up to two thirds, 3 = more than that but not all,
   4 = all of them.  A day where nothing was due (no habit existed yet, or every goal was already met) is "no data", which is drawn
   differently from a day on which something was due and nothing was checked in.  Future days are never filled in. */
const HM_MIN = '1970-01-01', HM_MAX = '2100-12-31', HM_WEEKS = 53;
const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const validKey = k => /^\d{4}-\d{2}-\d{2}$/.test(String(k || '')) && ymd(pYmd(k)) === k; // rejects 2026-02-30 and the like
const hmClamp = d => { const lo = pYmd(HM_MIN), hi = pYmd(HM_MAX), x = dayOnly(d); return x < lo ? lo : x > hi ? hi : x; };
// the same day of the month n months away, held to that month's last day (31 Jan + 1 month = 28 / 29 Feb)
function hmAddMonths(d, n) { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; }

function habitStartKey(h) {
  const ks = Object.keys((h && h.log) || {}).filter(k => h.log[k] && validKey(k)).sort(), c = h && validKey(h.created) ? h.created : null, f = ks[0] || null;
  return c && f ? (c < f ? c : f) : c || f;
}
function habitDayStatus(h, key, today = todayStr()) {
  if (key > today) return 'future';
  const st = habitStartKey(h); if (!st || key < st) return 'na';
  if (h.log && h.log[key]) return 'done';
  const g = habitGoal(h); if (g.per === 'day') return 'open';
  let n = 0; for (let d = hStart(pYmd(key), g.per); ymd(d) < key; d = addDays(d, 1)) if (h.log && h.log[ymd(d)]) n++;
  return n >= g.n ? 'met' : 'open';
}
const hmLevel = f => (!(f > 0) ? 0 : f >= 1 ? 4 : f <= 1 / 3 ? 1 : f <= 2 / 3 ? 2 : 3);
function hmDay(habits, key, today = todayStr()) {
  const items = habits.map(h => ({ h, s: habitDayStatus(h, key, today) }));
  if (key > today) return { key, kind: 'future', done: 0, due: 0, level: -1, items };
  const done = items.filter(i => i.s === 'done').length, due = done + items.filter(i => i.s === 'open').length;
  if (!due) return { key, kind: 'na', done: 0, due: 0, level: -1, items, why: items.some(i => i.s === 'met') ? 'met' : 'none' };
  return { key, kind: 'data', done, due, level: hmLevel(done / due), items };
}
// weeks as columns of 7 date keys, oldest first, aligned to the chosen first day of the week; the last column holds `end`
function hmGrid(end, ws, weeks = HM_WEEKS) {
  const e = dayOnly(end), last = addDays(e, -((e.getDay() - ws + 7) % 7)), first = addDays(last, -(weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, c) => Array.from({ length: 7 }, (_, r) => ymd(addDays(first, c * 7 + r))));
}
// a month name over the column that holds the 1st, skipped when it would crowd the previous name
function hmMonthLabels(cols) {
  const out = []; let lastC = -9;
  cols.forEach((col, c) => {
    const i = col.findIndex(k => k.endsWith('-01')); if (i < 0 && c) return;
    const m = pYmd(col[i < 0 ? 0 : i]).getMonth(), y = pYmd(col[i < 0 ? 0 : i]).getFullYear();
    if (c - lastC < 3) return; lastC = c; out.push({ c, text: MONTHS[m].slice(0, 3) + (m === 0 ? ' ' + y : '') });
  });
  return out;
}
function hmSummary(habits, cols, today = todayStr()) {
  let done = 0, due = 0, active = 0, tracked = 0;
  for (const col of cols) for (const k of col) {
    if (k > today) continue; const d = hmDay(habits, k, today);
    if (d.kind === 'data') { tracked++; done += d.done; due += d.due; if (d.done) active++; }
  }
  return { checkins: done, activeDays: active, trackedDays: tracked, rate: due ? Math.round((done / due) * 100) : null };
}
const hmWords = d => (d.kind === 'future' ? '即将到来' : d.kind === 'na' ? (d.why === 'met' ? '无待打卡，目标已达成' : '尚未开始记录习惯') : `应打卡 ${d.due} 个，已打卡 ${d.done} 个`);
const hmLong = k => `${pYmd(k).getFullYear()}年${MONTHS[pYmd(k).getMonth()]}${pYmd(k).getDate()}日 ${FULLDAYS[pYmd(k).getDay()]}`;

/* ---------- state ---------- */
const hAnchor = () => hmClamp(U.hDate ? U.hDate : new Date());
const hmEnd = () => hmClamp(U.hMapEnd ? U.hMapEnd : new Date());
function hmHabits() { const id = U.hMapHabit; const one = id && id !== 'all' && S.habits.find(h => h.id === id); return one ? [one] : S.habits; }
function hmEarliest() { return S.habits.map(habitStartKey).filter(Boolean).sort()[0] || null; }

/* ---------- views ---------- */
const hSeg = () => `<div class="seg" role="tablist" aria-label="习惯视图">${[['track', '打卡', 'check'], ['map', '历史', 'activity']].map(([v, n]) => `<button role="tab" aria-selected="${(U.hView || 'track') === v}" class="${(U.hView || 'track') === v ? 'on' : ''}" data-act="hview" data-v="${v}">${n}</button>`).join('')}</div>`;
function hmRangeLabel(days) {
  const a = days[0], b = days[days.length - 1], same = a.getFullYear() === b.getFullYear();
  return `${same ? '' : a.getFullYear() + '年'}${MONTHS[a.getMonth()].slice(0, 3)}${a.getDate()}日 – ${b.getFullYear()}年${MONTHS[b.getMonth()].slice(0, 3)}${b.getDate()}日`;
}
function hNavHtml(anchor, days) {
  const tk = todayStr(), ak = ymd(anchor), isToday = ak === tk;
  return `<div class="hnav" role="group" aria-label="选择要显示的日期">
<button class="ib" data-act="hnav" data-n="-7" title="上一周" aria-label="上一周">${ic('left')}</button>
<div class="hrange" aria-live="polite"><b>${esc(hmRangeLabel(days))}</b><small>${isToday ? '截至今天' : `截至 ${esc(hmLong(ak))}`}</small></div>
<button class="ib" data-act="hnav" data-n="7" title="下一周" aria-label="下一周">${ic('right')}</button>
<label class="hjump"><span class="vh">跳转到某日期</span><input type="date" data-hjump min="${HM_MIN}" max="${HM_MAX}" value="${ak}"></label>
<button class="btn${isToday ? '' : ' pri'}" data-act="htoday"${isToday ? ' disabled' : ''}>今天</button></div>`;
}
function renderHabits() {
  if ((U.hView || 'track') === 'map') return renderHabitMap();
  const anchor = hAnchor(), tk = todayStr(), ak = ymd(anchor), days = Array.from({ length: 7 }, (_, i) => addDays(anchor, i - 6));
  const cards = S.habits.map(h => {
    const g = habitGoal(h), sk = streak(h), full0 = habitProgress(h), full = g.per !== 'day' && full0.done >= g.n;
    const pa = { ...g, done: habitCounts(h, g.per)[hKey(anchor, g.per)] || 0 }, isNow = hKey(anchor, g.per) === hKey(new Date(), g.per), done = pa.done >= g.n && g.per !== 'day';
    const when = isNow ? (g.per === 'week' ? '本周' : g.per === 'month' ? '本月' : '今天') : g.per === 'week' ? `${fmtDate(hKey(anchor, 'week'))} 那一周` : hStart(anchor, 'month').getFullYear() + '年' + MONTHS[hStart(anchor, 'month').getMonth()];
    const future = ak > tk;
    return `<div class="habit" data-id="${h.id}" style="--c:${h.color}"><div class="hh"><span class="hi" data-act="hmenu" data-id="${h.id}" title="编辑习惯和图标">${iconAny(h.icon || '✓', 22)}</span><div class="hn" data-act="hmenu" data-id="${h.id}"><b>${esc(h.name)}</b><small><span class="sk${sk >= FIRE_MIN ? ' hot' : ''}">${sk >= FIRE_MIN ? ic('flame', 12) : ''}连续 ${sk} ${g.per === 'day' ? '天' : g.per === 'week' ? '周' : '个月'}</span> · ${esc(habitGoalLabel(g))} · 共打卡 ${Object.keys(h.log).length} 次</small></div><button class="hcheck${h.log[ak] ? ' on' : ''}" data-act="hday" data-id="${h.id}" data-d="${ak}" aria-pressed="${!!h.log[ak]}" aria-label="${future ? '不能为未来日期打卡' : esc(hmLong(ak)) + (h.log[ak] ? ' 已打卡' : ' 打卡')}" title="${ak === tk ? '今日打卡' : esc(hmLong(ak))}"${future ? ' disabled' : ''}>${ic('check', 20)}</button></div>${g.per === 'day' ? '' : `<div class="hprog${done ? ' full' : ''}" title="${when} ${pa.done}/${g.n}"><div><i style="width:${Math.min(100, Math.round(pa.done / g.n * 100))}%"></i></div><small>${pa.done}/${g.n} ${when}${done ? ' ✓' : ''}</small></div>`}<div class="hstrip">${days.map(d => { const k = ymd(d), fut = k > tk; return `<button class="hd${h.log[k] ? ' on' : ''}${k === ak ? ' cur' : ''}${k === tk ? ' today' : ''}${fut ? ' fut' : ''}" data-act="hday" data-id="${h.id}" data-d="${k}" aria-pressed="${!!h.log[k]}" aria-label="${esc(hmLong(k))}${h.log[k] ? '，已打卡' : fut ? '，即将到来' : '，未打卡'}"${fut ? ' disabled' : ''}><small>${DAYS[d.getDay()]}</small>${d.getDate()}</button>`; }).join('')}</div></div>`;
  }).join('');
  $('#main').innerHTML = topHtml('习惯', hSeg() + `<button class="btn pri" data-act="haddlg" aria-label="新建习惯">${ic('plus', 16)}<span class="hide-m"> 新建习惯</span></button>`)
    + `<div class="body habits">${S.habits.length ? hNavHtml(anchor, days) : ''}${cards || `<div class="empty">${ic('activity', 44)}<p>开始连续打卡吧——添加你的第一个习惯</p></div>`}</div>`;
  if (U.hFocus) { const b = $(U.hFocus); U.hFocus = null; if (b && b.focus) b.focus(); }
}

function hmCellsHtml(habits, cols, today, sel) {
  const one = habits.length === 1;
  return cols.map(col => col.map(k => {
    const d = hmDay(habits, k, today), cls = d.kind === 'future' ? 'fut' : d.kind === 'na' ? 'na' : 'l' + (one ? (d.level ? 4 : 0) : d.level);
    return `<button class="hm-cell ${cls}${k === sel ? ' sel' : ''}" data-act="hmsel" data-d="${k}" tabindex="${k === sel ? 0 : -1}" aria-pressed="${k === sel}" aria-label="${esc(hmLong(k))}: ${hmWords(d)}" title="${esc(hmLong(k))} — ${hmWords(d)}"></button>`;
  }).join('')).join('');
}
function hmDetailHtml(habits, key, today) {
  if (!key) return `<p class="hint">选择一天，查看当天哪些习惯已打卡。</p>`;
  const d = hmDay(habits, key, today), st = { done: ['check', '已打卡'], open: ['circle', '未打卡'], met: ['minus', '本周期目标已达成'], na: ['minus', '尚未开始记录'], future: ['calendar', '即将到来'] };
  return `<div class="hm-dh"><b>${esc(hmLong(key))}</b><button class="btn sm" data-act="hmopen" data-d="${key}">${ic('right', 14)} 打开这一天</button></div><p class="hm-dsum">${d.kind === 'data' ? `应打卡 ${d.due} 个习惯，已打卡 ${d.done} 个（${Math.round(d.done / d.due * 100)}%）` : d.kind === 'future' ? '这一天还没到，所以没有任何记录。' : d.why === 'met' ? '当天无待打卡：所有每周/每月目标都已达成。' : '当时尚未开始记录任何习惯。'}</p>`
    + `<ul class="hm-dl">${d.items.map(i => `<li class="s-${i.s}"><span class="hm-di" style="--c:${i.h.color}">${iconAny(i.h.icon || '✓', 16)}</span><span class="hm-dn">${esc(i.h.name)}</span><span class="hm-ds">${ic(st[i.s][0], 13)} ${st[i.s][1]}</span></li>`).join('')}</ul>`;
}
function renderHabitMap() {
  const today = todayStr(), end = hmEnd(), cols = hmGrid(end, +S.settings.weekStart), habits = hmHabits(), one = habits.length === 1;
  const first = pYmd(cols[0][0]), lastD = pYmd(cols[cols.length - 1][6]), earliest = hmEarliest(), y0 = earliest ? +earliest.slice(0, 4) : new Date().getFullYear(), y1 = new Date().getFullYear() + 1;
  const sel = U.hSel && cols.some(c => c.includes(U.hSel)) ? U.hSel : (today >= cols[0][0] && today <= cols[cols.length - 1][6] ? today : cols[cols.length - 1][0]);
  U.hSel = sel;
  const sum = hmSummary(habits, cols, today), wsOrder = Array.from({ length: 7 }, (_, r) => (+S.settings.weekStart + r) % 7);
  const canPrev = !earliest || ymd(first) > earliest, canNext = ymd(lastD) < ymd(addDays(new Date(), 365));
  const color = one ? habits[0].color : 'var(--acc)';
  const body = !S.habits.length ? `<div class="empty">${ic('activity', 44)}<p>添加一个习惯后，这里会显示它的历史记录</p></div>` : `
<div class="hnav" role="group" aria-label="选择时间段">
<button class="ib" data-act="hmnav" data-n="-1" title="更早" aria-label="更早的年份"${canPrev ? '' : ' disabled'}>${ic('left')}</button>
<div class="hrange" aria-live="polite"><b>${esc(hmRangeLabel([first, lastD]))}</b><small>${HM_WEEKS} 周</small></div>
<button class="ib" data-act="hmnav" data-n="1" title="更晚" aria-label="更晚的年份"${canNext ? '' : ' disabled'}>${ic('right')}</button>
<label class="hjump"><span class="vh">年份</span><select data-hmyear aria-label="跳转到某年">${Array.from({ length: y1 - Math.min(y0, y1) + 1 }, (_, i) => y1 - i).map(y => `<option value="${y}"${y === end.getFullYear() ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
<button class="btn${U.hMapEnd ? ' pri' : ''}" data-act="htoday"${U.hMapEnd ? '' : ' disabled'}>最近</button></div>
<label class="hm-pick">显示 <select data-hmhabit aria-label="选择习惯">${opts([['all', '全部习惯汇总'], ...S.habits.map(h => [h.id, (IC[h.icon] ? '' : (h.icon || '✓') + ' ') + h.name])], U.hMapHabit || 'all')}</select></label>
<div class="hm-sum" role="group" aria-label="本时间段汇总"><div><b>${sum.checkins}</b><small>打卡次数</small></div><div><b>${sum.activeDays}</b><small>活跃天数</small></div><div><b>${sum.rate == null ? '–' : sum.rate + '%'}</b><small>完成率</small></div></div>
<div class="hm" style="--hc:${color}">
<div class="hm-scroll" tabindex="-1"><div class="hm-in" style="--wk:${cols.length}">
<div class="hm-months" aria-hidden="true">${hmMonthLabels(cols).map(m => `<span style="grid-column:${m.c + 1} / span 4">${m.text}</span>`).join('')}</div>
<div class="hm-wd" aria-hidden="true">${wsOrder.map((d, r) => `<span>${r % 2 === 0 && r < 5 ? DAYS[d] : ''}</span>`).join('')}</div>
<div class="hm-cells" role="group" aria-label="习惯历史，${esc(hmRangeLabel([first, lastD]))}">${hmCellsHtml(habits, cols, today, sel)}</div></div></div>
<div class="hm-legend" aria-label="图例">${one ? `<span><i class="hm-cell l0"></i>未打卡</span><span><i class="hm-cell l4"></i>已打卡</span>` : `<span class="hm-sc">少 <i class="hm-cell l0"></i><i class="hm-cell l1"></i><i class="hm-cell l2"></i><i class="hm-cell l3"></i><i class="hm-cell l4"></i> 多</span>`}<span><i class="hm-cell na"></i>未记录 / 无待打卡</span><span><i class="hm-cell fut"></i>即将到来</span></div>
<details class="hm-how"><summary>这是如何计算的？</summary><p>每个方格代表一天。颜色深浅表示当天应打卡习惯中已打卡的比例：无、不超过三分之一、不超过三分之二、超过三分之二、全部${one ? '（只有一个习惯时，当天要么已打卡要么未打卡）' : ''}。每周或每月目标一旦在该周/该月达成，就不再计为待打卡；习惯创建之前的日期不计入，因此不会出现你还没开始做某事却“漏打卡”的日子。斜纹方格表示当天无待打卡，虚线方格表示未来日期。图表不会往你的记录里添加任何数据。</p></details></div>
<div class="hm-detail" aria-live="polite">${hmDetailHtml(habits, sel, today)}</div>`;
  const sc = $('.hm-scroll'), keepX = sc ? sc.scrollLeft : null;
  $('#main').innerHTML = topHtml('习惯', hSeg() + `<button class="btn pri" data-act="haddlg" aria-label="新建习惯">${ic('plus', 16)}<span class="hide-m"> 新建习惯</span></button>`) + `<div class="body habits hmv">${body}</div>`;
  const n = $('.hm-scroll'); if (n) n.scrollLeft = keepX != null && !U.hScrollEnd ? keepX : n.scrollWidth; U.hScrollEnd = false;
  if (U.hFocus) { const b = $(U.hFocus); U.hFocus = null; if (b && b.focus) b.focus(); }
}
function hmSelect(key, focus) {
  U.hSel = key; const habits = hmHabits(), today = todayStr();
  $$('.hm-cell.sel').forEach(c => { c.classList.remove('sel'); c.tabIndex = -1; c.setAttribute('aria-pressed', 'false'); });
  const c = $(`.hm-cell[data-d="${key}"]`); if (c) { c.classList.add('sel'); c.tabIndex = 0; c.setAttribute('aria-pressed', 'true'); if (focus && c.focus) c.focus({ preventScroll: false }); }
  const d = $('.hm-detail'); if (d) d.innerHTML = hmDetailHtml(habits, key, today);
}

const HABIT_ACT = {
  hnav(el) { U.hDate = hmClamp(addDays(hAnchor(), +el.dataset.n)); U.hFocus = `[data-act="hnav"][data-n="${el.dataset.n}"]`; renderMain(); },
  htoday() { if ((U.hView || 'track') === 'map') { U.hMapEnd = null; U.hScrollEnd = true; U.hSel = todayStr(); } else U.hDate = null; U.hFocus = '[data-act="htoday"]'; renderMain(); },
  hview(el) { U.hView = el.dataset.v === 'map' ? 'map' : 'track'; U.hScrollEnd = true; U.hFocus = `[data-act="hview"][data-v="${U.hView}"]`; renderMain(); },
  hmnav(el) { U.hMapEnd = hmClamp(addDays(hmEnd(), 364 * +el.dataset.n)); if (ymd(U.hMapEnd) >= todayStr()) U.hMapEnd = null; U.hScrollEnd = true; U.hFocus = `[data-act="hmnav"][data-n="${el.dataset.n}"]`; renderMain(); },
  hmsel(el) { hmSelect(el.dataset.d, true); },
  hmopen(el) { if (!validKey(el.dataset.d)) return; U.hDate = hmClamp(pYmd(el.dataset.d)); U.hView = 'track'; renderMain(); window.scrollTo && window.scrollTo(0, 0); },
};
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.matches) return;
  if (t.matches('[data-hjump]')) { if (validKey(t.value)) { U.hDate = hmClamp(pYmd(t.value)); U.hFocus = '[data-hjump]'; renderMain(); } else toast('这个日期无法显示——请从日历中选择。'); }
  else if (t.matches('[data-hmhabit]')) { U.hMapHabit = t.value; U.hFocus = '[data-hmhabit]'; renderMain(); }
  else if (t.matches('[data-hmyear]')) { const y = +t.value, cur = new Date().getFullYear(); U.hMapEnd = y >= cur ? null : new Date(y, 11, 31); U.hScrollEnd = true; U.hFocus = '[data-hmyear]'; renderMain(); }
});
// arrow keys move between the squares of the graph (left / right = a week, up / down = a day), Home / End = first / last day shown
document.addEventListener('keydown', e => {
  const c = e.target && e.target.classList && e.target.classList.contains('hm-cell') && e.target.dataset.d ? e.target : null; if (!c) return;
  const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1, PageUp: -28, PageDown: 28 }[e.key];
  const keys = $$('.hm-cell[data-d]').map(x => x.dataset.d);
  let to = step ? addDays(pYmd(c.dataset.d), step) : null, k = to ? ymd(to) : e.key === 'Home' ? keys[0] : e.key === 'End' ? keys[keys.length - 1] : null;
  if (!k) return; e.preventDefault(); if (k < keys[0]) k = keys[0]; if (k > keys[keys.length - 1]) k = keys[keys.length - 1]; hmSelect(k, true);
});

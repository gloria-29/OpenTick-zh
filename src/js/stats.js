/* OpenTick Statistics (0.9).
   What you did and when, read from the per-day tally core.js keeps in S.activity (see "activity tally" there). Nothing is counted, and
   nothing is shown, unless History is on (Settings → Data & sync → History & statistics) or other devices of yours have counted. Since 0.9.1 the tally is a synced collection (S.acts) and
   the page is a pure function of it, so every device shows the same numbers; the History LIST stays on the device that made the changes.
   A tally key is `kind.action|where it is filed|hour`; a filter is (range, kinds, actions, scope), and every number, chart and the
   heatmap on the page and in the shared image is worked out from the same filtered rows (stEach), so they always agree.
   The shared image is an SVG drawn from the same numbers (stSvg), turned into a PNG with a canvas. */

const ST_KINDS = [['task', '任务'], ['note', '笔记'], ['habit', '习惯'], ['focus', '专注时段'], ['list', '清单'], ['project', '项目'], ['slot', '时间表'], ['countdown', '倒计时'], ['contact', '联系人'], ['board', '看板'], ['template', '模板'], ['zone', '时区'], ['section', '分区'], ['entry', '条目']];
const ST_ACTS = ['add', 'edit', 'done', 'reopen', 'wontdo', 'expired', 'delete', 'restore', 'purge'];
const ST_RANGES = [['7', '最近 7 天'], ['30', '最近 30 天'], ['90', '最近 3 个月'], ['180', '最近 6 个月'], ['365', '最近一年'], ['all', '全部时间'], ['custom', '自定义日期…']];
const ST_PANELS = [['cards', '关键数字'], ['heat', '热力图'], ['trend', '随时间变化'], ['kinds', '按类型'], ['acts', '按操作'], ['week', '按星期'], ['hour', '按时段'], ['lists', '按清单']];
const ST_KIND_NAME = Object.fromEntries(ST_KINDS);
const ST_DATE = /^\d{4}-\d{2}-\d{2}$/;
const stNum = n => Number(n).toLocaleString('zh-CN');
const stDays = (a, b) => Math.round((pYmd(b) - pYmd(a)) / 864e5);

/* ---------- the filter ---------- */
function stFilter() {
  const st = S.settings.stats, today = todayStr(); let from, to = today;
  if (st.range === 'custom') { from = ST_DATE.test(st.from) ? st.from : today; to = ST_DATE.test(st.to) ? st.to : today; if (from > to) [from, to] = [to, from]; }
  else if (st.range === 'all') { from = Object.keys(actDays()).sort()[0] || today; }
  else { const n = Math.max(1, Math.min(800, +st.range || 90)); from = ymd(addDays(new Date(), 1 - n)); }
  return { from, to, kinds: new Set(st.kinds || []), acts: new Set(st.acts || []), scope: st.scope || '', sub: st.sub !== false, hide: new Set(st.hide || []) };
}
// the filed-under values a scope stands for: a list (with its sublists unless asked not to), a project (its lists), or null for everything
function stScopeSet(scope, sub) {
  if (scope.startsWith('p:')) { const p = projectOf(scope.slice(2)); return new Set(p ? [...(sub ? projectListIds(p) : (p.listIds || [])), 'p:' + p.id] : [scope]); }
  if (scope.startsWith('l:')) { const id = scope.slice(2); return new Set(sub ? listIds(id) : [id]); }
  return null;
}
function stScopeName(scope) {
  if (scope.startsWith('p:')) { const p = projectOf(scope.slice(2)); return p ? p.name : '已删除的项目'; }
  if (scope.startsWith('l:')) { const id = scope.slice(2); return id === 'inbox' ? '收件箱' : S.lists.some(l => l.id === id) ? listLabel(id) : '已删除的清单'; }
  return '';
}
// every counted row inside the filter: fn(day, kind, action, scope, hour (-1 = unknown), count, isFocusMinutes)
function stEach(f, fn) {
  const sc = f.scope ? stScopeSet(f.scope, f.sub) : null, days = actDays();
  for (const day of Object.keys(days)) {
    if (day < f.from || day > f.to) continue;
    for (const [key, n] of Object.entries(days[day])) {
      const [ka, scope = '', hr = ''] = key.split('|'), dot = ka.indexOf('.'), kind = ka.slice(0, dot), raw = ka.slice(dot + 1), min = raw === 'min', act = min ? 'done' : raw;
      if (f.kinds.size && !f.kinds.has(kind)) continue;
      if (f.acts.size && !f.acts.has(act)) continue;
      if (sc && !sc.has(scope)) continue;
      fn(day, kind, act, scope, hr === '' ? -1 : +hr, n, min);
    }
  }
}

/* ---------- the numbers ---------- */
function stCompute(f) {
  const r = { total: 0, byDay: {}, kinds: {}, acts: {}, wd: [0, 0, 0, 0, 0, 0, 0], hr: Array(24).fill(0), lists: {}, focusMin: 0, sessions: 0, taskAdd: 0, taskDone: 0, noteAdd: 0, noteEdit: 0, habit: 0 };
  const wdOf = {}, add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
  stEach(f, (day, kind, act, scope, hr, n, min) => {
    if (min) { r.focusMin += n; return; }
    r.total += n; add(r.byDay, day, n); add(r.kinds, kind, n); add(r.acts, act, n); add(r.lists, scope, n);
    r.wd[wdOf[day] != null ? wdOf[day] : (wdOf[day] = pYmd(day).getDay())] += n;
    if (hr >= 0) r.hr[hr] += n;
    if (kind === 'task') { if (act === 'add') r.taskAdd += n; else if (act === 'done') r.taskDone += n; }
    else if (kind === 'note') { if (act === 'add') r.noteAdd += n; else if (act === 'edit') r.noteEdit += n; }
    else if (kind === 'habit' && act === 'done') r.habit += n;
    else if (kind === 'focus' && act === 'done') r.sessions += n;
  });
  r.span = Math.max(1, stDays(f.from, f.to) + 1);
  const ds = Object.keys(r.byDay); r.activeDays = ds.length; r.avg = ds.length ? r.total / ds.length : 0;
  r.busiest = ds.reduce((b, d) => (!b || r.byDay[d] > r.byDay[b] ? d : b), null);
  let run = 0, best = 0;
  for (let d = pYmd(f.from), i = 0; i < r.span; d = addDays(d, 1), i++) { if (r.byDay[ymd(d)]) { run++; best = Math.max(best, run); } else run = 0; }
  r.bestStreak = best;
  let cur = 0, d = pYmd(f.to); if (!r.byDay[ymd(d)] && f.to === todayStr()) d = addDays(d, -1); // today is not over yet: an empty today does not break the streak
  while (ymd(d) >= f.from && r.byDay[ymd(d)]) { cur++; d = addDays(d, -1); }
  r.curStreak = cur;
  return r;
}
// the bars of "over time": a day each for a month or so, a week each for up to ~6 months, else a month each; empty stretches stay in
function stTrend(f, r) {
  const step = r.span <= 45 ? 'day' : r.span <= 200 ? 'week' : 'month', ws = +S.settings.weekStart || 0, out = [], at = new Map();
  const keyOf = d => (step === 'day' ? ymd(d) : step === 'week' ? ymd(addDays(d, -((d.getDay() - ws + 7) % 7))) : ymd(d).slice(0, 7));
  const labelOf = k => { const d = pYmd(step === 'month' ? k + '-01' : k); return step === 'month' ? (d.getMonth() + 1) + '月' + (d.getMonth() === 0 || !out.length ? ' ’' + String(d.getFullYear()).slice(2) : '') : (d.getMonth() + 1) + '月' + d.getDate() + '日'; };
  for (let d = pYmd(f.from), i = 0; i < r.span; d = addDays(d, 1), i++) { const k = keyOf(d); if (!at.has(k)) { const b = { k, n: 0, label: '', title: '' }; at.set(k, b); out.push(b); b.label = labelOf(k); } at.get(k).n += r.byDay[ymd(d)] || 0; }
  out.forEach(b => { b.title = (step === 'week' ? b.label + '当周' : b.label) + '：' + stNum(b.n); });
  return { step, bars: out };
}
// the heatmap: up to 53 weeks ending at the last day, one column per week, a row per weekday (in the week-start order); level 0-4 by quartile of the busy days
function stHeat(f, r) {
  const ws = +S.settings.weekStart || 0, end = pYmd(f.to), lim = addDays(end, -(53 * 7 - 1));
  let s0 = pYmd(f.from); if (s0 < lim) s0 = lim; s0 = addDays(s0, -((s0.getDay() - ws + 7) % 7));
  const vals = Object.values(r.byDay).filter(v => v > 0).sort((a, b) => a - b), q = p => vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] || 0, q1 = q(0.25), q2 = q(0.5), q3 = q(0.75);
  const cols = Math.ceil((stDays(ymd(s0), f.to) + 1) / 7), cells = [], months = [];
  for (let c = 0; c < cols; c++) {
    const col = []; for (let rw = 0; rw < 7; rw++) {
      const d = addDays(s0, c * 7 + rw), k = ymd(d);
      if (k < f.from || k > f.to) { col.push(null); continue; }
      const n = r.byDay[k] || 0; col.push({ k, n, level: n ? 1 + (n > q1) + (n > q2) + (n > q3) : 0 });
    }
    cells.push(col);
    const first = col.find(Boolean); if (first) { const m = first.k.slice(0, 7); if (!months.length || months[months.length - 1].m !== m) months.push({ c, m, label: (+m.slice(5)) + '月' }); }
  }
  return { cols, cells, months, ws };
}
const stWdNames = () => { const ws = +S.settings.weekStart || 0; return Array.from({ length: 7 }, (_, i) => (ws + i) % 7); };
const ST_WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const stDayText = (k, year) => { const d = pYmd(k); return `${year === false || d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日 ${ST_WD[d.getDay()]}`; };
// the key numbers; each belongs to a kind (and maybe an action) so a filter that excludes it hides it instead of showing a misleading 0
function stCards(f, r) {
  const all = [
    ['活动量', stNum(r.total), null, null], ['活跃天数', `${stNum(r.activeDays)} / ${stNum(r.span)}`, null, null],
    ['当前连续天数', r.curStreak + ' 天', null, null], ['最长连续天数', r.bestStreak + ' 天', null, null],
    ['已完成任务', stNum(r.taskDone), 'task', 'done'], ['新增任务', stNum(r.taskAdd), 'task', 'add'],
    ['新建笔记', stNum(r.noteAdd), 'note', 'add'], ['编辑笔记', stNum(r.noteEdit), 'note', 'edit'],
    ['习惯打卡', stNum(r.habit), 'habit', 'done'], ['专注时长', r.focusMin ? fmtDur(r.focusMin) : '0 分钟', 'focus', 'done'],
    ['每个活跃日平均', r.avg ? (Math.round(r.avg * 10) / 10).toLocaleString('zh-CN') : '0', null, null], ['最忙的一天', r.busiest ? `${stDayText(r.busiest)} · ${stNum(r.byDay[r.busiest])}` : '–', null, null],
  ];
  return all.filter(([, , k, a]) => (!k || !f.kinds.size || f.kinds.has(k)) && (!a || !f.acts.size || f.acts.has(a)));
}
function stListRows(r, names) {
  const rows = Object.entries(r.lists).filter(([k]) => k !== '').map(([k, n]) => [k, n]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return rows.map(([k, n], i) => [!names ? '清单 ' + (i + 1) : k.startsWith('p:') ? (projectOf(k.slice(2)) || { name: '已删除的项目' }).name : S.lists.some(l => l.id === k) ? listLabel(k) : '已删除的清单', n]);
}
const stBarRows = (obj, names, order) => Object.entries(obj).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0])).map(([k, n]) => [names[k] || k, n]);

/* ---------- the page ---------- */
function stOffHtml(what) {
  const name = what === 'History' || what === '历史记录' ? '历史记录' : '统计';
  return `<div class="stoff">${ic('history', 44)}<h2>${name}需要开启历史记录</h2><p>${name === '统计' ? '统计在历史记录开启时计数，而你的所有设备上它都是关闭的，所以暂时没有可显示的内容。' : '历史记录已关闭，OpenTick 不会保留你的更改列表。'}开启后即可开始。更改列表只保存在此设备上；计数会加密后与你的其他设备共享。你可以随时再次关闭并清除。</p><button class="btn pri" data-act="histon">开启历史记录</button></div>`;
}
const stBars = (rows, cls = '') => { const mx = Math.max(1, ...rows.map(x => x[1])); return `<div class="stbars ${cls}">${rows.map(([l, n]) => `<div class="stbar"><span class="stl" title="${esc(l)}">${esc(l)}</span><span class="stbw"><span class="stfill" style="width:${Math.max(2, Math.round(n / mx * 100))}%"></span></span><b>${stNum(n)}</b></div>`).join('') || '<p class="hint">这些筛选条件下没有内容。</p>'}</div>`; };
function stCols(vals, labels, titles) {
  const mx = Math.max(1, ...vals);
  return `<div class="stcols" style="--n:${vals.length}">${vals.map((v, i) => `<div class="stcol" title="${esc(titles[i])}"><span class="stcb"><span style="height:${v ? Math.max(3, Math.round(v / mx * 100)) : 0}%"></span></span><small>${esc(labels[i])}</small></div>`).join('')}</div>`;
}
function stHeatHtml(f, r) {
  const h = stHeat(f, r);
  const head = `<div class="sthm-m" style="--c:${h.cols}">${h.months.map(m => `<span style="grid-column:${m.c + 1}">${m.label}</span>`).join('')}</div>`;
  const cells = `<div class="sthm" style="--c:${h.cols}">${h.cells.map(col => col.map(c => (c ? `<span class="stcell l${c.level}" title="${esc(stDayText(c.k) + '：' + stNum(c.n))}"></span>` : '<span class="stcell none"></span>')).join('')).join('')}</div>`;
  return `<div class="stheat" role="img" aria-label="活动热力图，${r.activeDays} 个活跃日${r.busiest ? '，最忙的一天 ' + esc(stDayText(r.busiest)) : ''}">${head}${cells}<div class="sthm-k"><span>少</span>${[0, 1, 2, 3, 4].map(l => `<span class="stcell l${l}"></span>`).join('')}<span>多</span></div></div>`;
}
const stPanel = (id, title, body, f) => (f.hide.has(id) ? '' : `<section class="stp stp-${id}"><h3>${title}</h3>${body}</section>`);
function stScopeOptions(cur) {
  const o = (v, n) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(n)}</option>`;
  let h = o('', '全部');
  if (S.projects.length) h += `<optgroup label="项目">${S.projects.map(p => o('p:' + p.id, p.name)).join('')}</optgroup>`;
  h += `<optgroup label="清单">${o('l:inbox', '收件箱')}${listTree().map(({ l, depth }) => o('l:' + l.id, '  '.repeat(depth) + (depth ? '↳ ' : '') + l.name)).join('')}</optgroup>`;
  if (cur && !h.includes(` selected`)) h += o(cur, stScopeName(cur));
  return h;
}
function stFilterSummary(f, names = true) {
  const bits = [f.from === f.to ? stDayText(f.from) : `${stDayText(f.from)} – ${stDayText(f.to)}`];
  if (f.scope) bits.push(names ? stScopeName(f.scope) + (f.sub && !f.scope.startsWith('p:') && S.lists.some(l => l.parent === f.scope.slice(2)) ? '及子清单' : '') : '一个' + (f.scope.startsWith('p:') ? '项目' : '清单'));
  if (f.kinds.size) bits.push([...f.kinds].map(k => ST_KIND_NAME[k] || k).join('、'));
  if (f.acts.size) bits.push([...f.acts].map(a => HIST_ACT[a] || a).join('、'));
  return bits.join(' · ');
}
function renderStats() {
  if (!histOn() && !S.acts.length) { $('#main').innerHTML = topHtml('统计') + `<div class="body stpage">${stOffHtml('Statistics')}</div>`; return; } // counts made on another device are shown even where this one does not record
  const AD = actDays(), f = stFilter(), r = stCompute(f), st = S.settings.stats, has = Object.keys(AD).length > 0;
  const kindsPresent = ST_KINDS.filter(([k]) => Object.keys(AD).some(d => Object.keys(AD[d]).some(key => key.startsWith(k + '.')))), kinds = kindsPresent.length ? kindsPresent : ST_KINDS.slice(0, 4);
  const chip = (act, attr, on, label) => `<button class="tfc${on ? ' on' : ''}" data-act="${act}" ${attr} aria-pressed="${on}">${esc(label)}</button>`;
  const names = { ...Object.fromEntries(ST_KINDS), ...HIST_ACT };
  const wdn = stWdNames(), tr = stTrend(f, r);
  const body = [
    stPanel('cards', '关键数字', `<div class="stcards">${stCards(f, r).map(([l, v]) => `<div class="stc"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>`, f),
    stPanel('heat', '活动热力图', stHeatHtml(f, r), f),
    stPanel('trend', '随时间变化' + `<small> · 按${{ day: '天', week: '周', month: '月' }[tr.step]}</small>`, stCols(tr.bars.map(b => b.n), tr.bars.map((b, i) => (tr.bars.length <= 14 || i % Math.ceil(tr.bars.length / 8) === 0 ? b.label : '')), tr.bars.map(b => b.title)), f),
    stPanel('kinds', '按类型', stBars(stBarRows(r.kinds, ST_KIND_NAME, ST_KINDS.map(x => x[0])), names), f),
    stPanel('acts', '按操作', stBars(stBarRows(r.acts, HIST_ACT, ST_ACTS), names), f),
    stPanel('week', '按星期', stCols(wdn.map(d => r.wd[d]), wdn.map(d => '日一二三四五六'[d]), wdn.map(d => ST_WD[d] + '：' + stNum(r.wd[d]))), f),
    stPanel('hour', '按时段', stCols(r.hr, r.hr.map((_, h) => (h % 6 === 0 ? String(h) : '')), r.hr.map((n, h) => fmtHour(h) + '：' + stNum(n))), f),
    stPanel('lists', '按清单', stBars(stListRows(r, true), {}), f),
  ].join('');
  $('#main').innerHTML = topHtml('统计', `<button class="btn" data-act="stshare" title="生成可分享的图片">${ic('upload', 15)} 分享</button>`)
    + `<div class="stfilters"><div class="strow"><select data-stf="range" aria-label="时间范围">${opts(ST_RANGES, st.range)}</select>${st.range === 'custom' ? `<input type="date" data-stf="from" value="${esc(f.from)}" aria-label="开始日期"><input type="date" data-stf="to" value="${esc(f.to)}" aria-label="结束日期">` : ''}<select data-stf="scope" aria-label="项目或清单">${stScopeOptions(f.scope)}</select>${f.scope && !f.scope.startsWith('p:') && S.lists.some(l => l.parent === f.scope.slice(2)) || (f.scope.startsWith('p:')) ? `<label class="chkl"><input type="checkbox" data-stf="sub"${f.sub ? ' checked' : ''}> 包含子清单</label>` : ''}</div>`
    + `<div class="hchips"><span class="stlab">类型</span>${kinds.map(([k, n]) => chip('stkind', `data-k="${k}"`, f.kinds.has(k), n)).join('')}</div>`
    + `<div class="hchips"><span class="stlab">操作</span>${ST_ACTS.map(a => chip('stact', `data-a="${a}"`, f.acts.has(a), HIST_ACT[a])).join('')}</div>`
    + `<div class="hchips"><span class="stlab">显示</span>${ST_PANELS.map(([k, n]) => chip('stpanel', `data-p="${k}"`, !f.hide.has(k), n)).join('')}${f.kinds.size || f.acts.size || f.scope ? '<button class="btn sm" data-act="stclear">清除筛选</button>' : ''}</div></div>`
    + `<div class="body stpage">${histOn() ? '' : `<p class="hint pad">此设备上的历史记录已关闭，因此不会记录。以下计数来自你的其他设备，以及关闭之前的数据。</p>`}${has ? '' : `<p class="hint pad">尚未计数。添加、编辑和完成事项后，它们会出现在这里。</p>`}${body}<p class="hint pad">在你开启历史记录的每台设备上计数，并在设备间共享（使用加密时会一并加密），因此每台设备显示的数字相同${S.activity.on ? '；此设备自 ' + esc(new Date(S.activity.on).toLocaleDateString('zh-CN')) + ' 起' : ''}${S.activity.filled ? '，起点为你现有任务、笔记和习惯打卡的创建时间' : ''}。对同一事项的快速编辑只计一次。历史记录关闭的设备不会计数。<button class="lnk" data-act="strst">重置统计</button></p></div>`;
}
const stSet = (k, v) => { S.settings.stats[k] = v; save(); renderMain(); };
const stToggle = (k, v) => { const a = new Set(S.settings.stats[k] || []); if (a.has(v)) a.delete(v); else a.add(v); stSet(k, [...a]); };
const ST_ACT = {
  stkind: el => stToggle('kinds', el.dataset.k), stact: el => stToggle('acts', el.dataset.a), stpanel: el => stToggle('hide', el.dataset.p),
  stclear: () => { Object.assign(S.settings.stats, { kinds: [], acts: [], scope: '' }); save(); renderMain(); },
  strst: async () => { if (await askConfirm('重置统计？同步后，所有设备上的计数都会被移除。你的任务、笔记和历史记录列表不受影响。', '重置')) { actClear(); S.activity = actNew(); S.activity.on = Date.now(); S.activity.filled = Date.now(); save(); renderMain(); toast('统计已重置'); } },
  histon: () => { prefSet('history.on', true); },
  stshare: () => stShareOpen(),
};
function stChange(el) {
  const k = el.dataset.stf, st = S.settings.stats;
  if (k === 'sub') st.sub = el.checked; else if (k === 'from' || k === 'to') { if (!ST_DATE.test(el.value)) return; st[k] = el.value; } else st[k] = el.value;
  if (k === 'range' && el.value === 'custom') { const f = stFilter(); st.from = st.from || f.from; st.to = st.to || f.to; }
  save(); renderMain();
}
// turning History on or off (Settings → Data & sync): on starts the tally from what is already stored
function histToggled() {
  if (histOn()) { S.activity.on = Date.now(); const n = actBackfill(); save(); toast(n ? `历史记录已开启。统计将从 OpenTick 中已有的 ${stNum(n)} 个事项开始。` : '历史记录已开启。'); }
  else { save(); toast('历史记录已关闭。不会再记录新内容；已记录的内容会保留，直到你清除。'); }
  if (U.page === 'stats' || U.page === 'history') renderMain();
  const d = typeof $ === 'function' ? $('#histset') : null; if (d) d.innerHTML = historySettingsInner();
}
function historySettingsInner() {
  const days = Object.keys(actDays()).length;
  return `<label class="a11y-r tg"><span><b>保留更改历史</b><small>在历史记录页面列出你添加、编辑、完成和删除的内容，并为统计计数。默认关闭，按设备设置。历史记录列表只保存在此设备上。统计计数会在你的设备间共享，因此每台设备显示的数字相同；使用加密时会一并加密。</small></span><input type="checkbox" data-pf="history.on"${histOn() ? ' checked' : ''}></label>
<p class="hint">${histOn() ? '已开启' : '已关闭'} · 历史记录中有 ${stNum(S.history.length)} 条 · ${stNum(days)} 天的统计数据</p>
<div class="dgrid"><button data-m="statsopen">${ic('activity', 18)}<span><b>打开统计</b><small>热力图、图表和筛选</small></span></button><button class="dz" data-m="histwipe">${ic('trash', 18)}<span><b>删除历史记录和统计…</b><small>仅这两项 · 你的任务和笔记会保留</small></span></button></div>`;
}
const historySettingsHtml = () => `<h4 class="mh">历史记录与统计</h4><div id="histset">${historySettingsInner()}</div>`;
function statsSettingsAct(a) {
  if (a === 'statsopen') { closeModal(); U.page = 'stats'; U.sel = null; render(); return true; }
  if (a === 'histwipe') {
    askConfirm('从此设备删除历史记录列表，并从所有设备删除统计计数（同步后生效）？你的任务、笔记和其他所有内容都会保留。', '删除').then(ok => {
      if (ok) { S.history = []; actClear(); S.activity = actNew(); S.activity.on = histOn() ? Date.now() : 0; S.activity.filled = Date.now(); save(); toast('历史记录和统计已删除'); }
      openSettings('integrity');
    });
    return true;
  }
  return false;
}

/* ---------- sharing as an image ---------- */
function stColors() {
  const c = { bg: '#282828', card: '#32302f', text: '#ebdbb2', muted: '#a89984', line: '#3c3836', acc: '#fabd2f', onacc: '#282828' };
  try { const cs = getComputedStyle(document.documentElement); for (const [k, v] of Object.entries({ bg: '--bg', card: '--card', text: '--text', muted: '--muted', line: '--line', acc: '--acc', onacc: '--on-acc' })) { const x = (cs.getPropertyValue(v) || '').trim(); if (x) c[k] = x; } } catch (e) { /* the defaults are a theme of their own */ }
  return c;
}
// the picture as one self-contained SVG (no scripts, fonts or links), drawn from the same numbers as the page
function stSvg(f, r, o = {}) {
  const C = o.colors || stColors(), W = 960, P = 36, IW = W - 2 * P, names = !!o.names, out = [];
  let y = P;
  const t = (x, yy, s, a = {}) => out.push(`<text x="${x}" y="${yy}" font-size="${a.size || 14}" font-weight="${a.weight || 400}" fill="${a.fill || C.text}" text-anchor="${a.anchor || 'start'}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">${esc(s)}</text>`);
  const rect = (x, yy, w, h, fill, rx = 0, op = 1) => out.push(`<rect x="${x}" y="${yy}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${op < 1 ? ` fill-opacity="${op}"` : ''}/>`);
  const head = (s) => { t(P, y + 14, s, { size: 15, weight: 700 }); y += 28; };
  const bars = (rows, x, w, label) => { const mx = Math.max(1, ...rows.map(q => q[1])); rows.slice(0, 8).forEach(([l, n], i) => { const yy = y + i * 24; t(x, yy + 14, l.length > 22 ? l.slice(0, 21) + '…' : l, { size: 12, fill: C.muted }); const bw = Math.max(3, Math.round((w - 200) * n / mx)); rect(x + 150, yy + 2, bw, 14, C.acc, 4); t(x + 156 + bw, yy + 14, stNum(n), { size: 12, weight: 700 }); }); y += Math.max(1, Math.min(8, rows.length)) * 24 + 10; };
  const cols = (vals, labels, x, w, h) => { const mx = Math.max(1, ...vals), g = 3, bw = Math.max(2, (w - g * (vals.length - 1)) / vals.length); vals.forEach((v, i) => { const bh = v ? Math.max(3, Math.round(h * v / mx)) : 0; rect(x + i * (bw + g), y + h - bh, bw, bh, C.acc, Math.min(3, bw / 2)); if (labels[i]) t(x + i * (bw + g) + bw / 2, y + h + 14, labels[i], { size: 10, fill: C.muted, anchor: 'middle' }); }); };
  t(P, y + 22, '我的 OpenTick 统计', { size: 26, weight: 800 }); y += 34;
  t(P, y + 14, stFilterSummary(f, names).slice(0, 120), { size: 13, fill: C.muted }); y += 34;
  if (!f.hide.has('cards')) {
    const cards = stCards(f, r), cw = (IW - 36) / 4;
    cards.forEach(([l, v], i) => { const cx = P + (i % 4) * (cw + 12), cy = y + Math.floor(i / 4) * 80; rect(cx, cy, cw, 68, C.card, 12); t(cx + 14, cy + 32, v.length > 16 ? v.slice(0, 15) + '…' : v, { size: v.length > 12 ? 17 : 24, weight: 800, fill: C.acc }); t(cx + 14, cy + 54, l, { size: 12, fill: C.muted }); });
    y += Math.ceil(cards.length / 4) * 80 + 14;
  }
  if (!f.hide.has('heat')) {
    const h = stHeat(f, r), cell = Math.min(15, Math.floor((IW - (h.cols - 1) * 3) / h.cols)), step = cell + 3;
    head('活动'); const top = y + 14; h.months.forEach(m => t(P + m.c * step, y + 8, m.label, { size: 10, fill: C.muted }));
    h.cells.forEach((col, ci) => col.forEach((c, ri) => { if (c) rect(P + ci * step, top + ri * step, cell, cell, c.level ? C.acc : C.line, 3, c.level ? [0, 0.3, 0.52, 0.76, 1][c.level] : 0.55); }));
    y = top + 7 * step + 22;
  }
  if (!f.hide.has('trend')) { const tr = stTrend(f, r); head('随时间变化 · 按' + ({ day: '天', week: '周', month: '月' }[tr.step] || tr.step)); cols(tr.bars.map(b => b.n), tr.bars.map((b, i) => (tr.bars.length <= 12 || i % Math.ceil(tr.bars.length / 8) === 0 ? b.label : '')), P, IW, 90); y += 90 + 30; }
  const pair = [['kinds', '按类型', stBarRows(r.kinds, ST_KIND_NAME, ST_KINDS.map(x => x[0]))], ['acts', '按操作', stBarRows(r.acts, HIST_ACT, ST_ACTS)]].filter(p => !f.hide.has(p[0]));
  if (pair.length) { const y0 = y; let used = 0; pair.forEach(([, title, rows], i) => { y = y0; const x = P + i * (IW / pair.length); t(x, y + 14, title, { size: 15, weight: 700 }); y += 28; bars(rows, x, IW / pair.length - 20); used = Math.max(used, y - y0); }); y = y0 + used + 8; }
  if (!f.hide.has('lists') && Object.keys(r.lists).some(k => k)) { head(names ? '按清单' : '按清单（隐藏名称）'); bars(stListRows(r, names), P, IW); }
  const wk = !f.hide.has('week'), hr = !f.hide.has('hour');
  if (wk || hr) {
    const y0 = y, wdn = stWdNames();
    if (wk) { t(P, y + 14, '按星期', { size: 15, weight: 700 }); y += 28; cols(wdn.map(d => r.wd[d]), wdn.map(d => '日一二三四五六'[d]), P, hr ? 300 : IW, 80); y = y0; }
    if (hr) { const x = wk ? P + 330 : P; t(x, y + 14, '按时段', { size: 15, weight: 700 }); y += 28; cols(r.hr, r.hr.map((_, h) => (h % 6 === 0 ? String(h) : '')), x, wk ? IW - 330 : IW, 80); }
    y = y0 + 28 + 80 + 30;
  }
  t(P, y + 10, '由 OpenTick 生成', { size: 12, fill: C.muted }); t(W - P, y + 10, new Date().toLocaleDateString('zh-CN'), { size: 12, fill: C.muted, anchor: 'end' }); y += 10 + P;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}"><rect width="${W}" height="${y}" fill="${C.bg}"/>${out.join('')}</svg>`, w: W, h: y };
}
function stPng(pic, scale = 2) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { try { const c = document.createElement('canvas'); c.width = pic.w * scale; c.height = pic.h * scale; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.toBlob(b => (b ? res(b) : rej(new Error('无法生成图片'))), 'image/png'); } catch (e) { rej(e); } };
    img.onerror = () => rej(new Error('此处无法绘制图片'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pic.svg);
  });
}
function stShareOpen() {
  const f = stFilter(), r = stCompute(f), o = { names: false }, draw = () => stSvg(f, r, o);
  const paint = m => { const pic = draw(); m.querySelector('.stprev').innerHTML = pic.svg.replace(/ width="\d+" height="\d+"/, ' style="width:100%;height:auto"'); return pic; };
  openModal(`<h3>分享你的统计</h3><p class="hint">一张包含当前页面内容（含筛选条件）的图片。它在此设备上生成，不会上传任何内容。</p><div class="stprev" aria-label="预览"></div><label class="chkl"><input type="checkbox" id="stnames"> 包含清单和项目名称</label><div class="mrow"><button class="btn pri" data-m="share">分享…</button><button class="btn" data-m="png">保存 PNG</button><button class="btn" data-m="copy">复制图片</button><button class="btn" data-m="svg">保存 SVG</button><button class="btn" data-m="ok">关闭</button></div>`, m => {
    paint(m);
    m.onchange = e => { if (e.target.id === 'stnames') { o.names = e.target.checked; paint(m); } };
    m.onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      const a = b.dataset.m, pic = draw(), stamp = ymd(new Date());
      try {
        if (a === 'ok') closeModal();
        else if (a === 'svg') { if (await saveBlob(`opentick-statistics-${stamp}.svg`, new Blob([pic.svg], { type: 'image/svg+xml' }))) toast('图片已保存'); }
        else {
          const png = await stPng(pic), file = new File([png], `opentick-statistics-${stamp}.png`, { type: 'image/png' });
          if (a === 'png') { if (await saveBlob(file.name, png)) toast('图片已保存'); }
          else if (a === 'copy') { if (navigator.clipboard && window.ClipboardItem) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); toast('图片已复制'); } else toast('此设备无法复制图片——请使用「保存 PNG」'); }
          else if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: '我的 OpenTick 统计' }); } catch (err) { if (err && err.name !== 'AbortError') throw err; } }
          else if (await saveBlob(file.name, png)) toast('图片已保存——在你想分享的地方附上它');
        }
      } catch (err) { toast('无法生成图片：' + (err.message || err)); }
    };
  }, 'stshare');
}

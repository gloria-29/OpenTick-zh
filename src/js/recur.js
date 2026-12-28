/* OpenTick repeats, the extra part of the task panel: a custom rule, an end date, and exceptions (one date at a different time, or skipped).
   task.until  last day it may happen on          task.exc  { 'YYYY-MM-DD': { time?, dur?, skip? } }
   Both are plain fields on the task, so they sync and are encrypted with everything else. */

// the rows under the "repeat" select: when it ends, and the exceptions
function repeatMoreHtml(t) {
  if (!t.repeat) return '';
  const ex = excList(t), ends = t.until ? 'date' : 'never';
  return `<div class="dr sub"><span class="dlab">结束</span><select data-f="endmode" aria-label="重复何时结束">${opts([['never', '永不'], ['date', '在某日期']], ends)}</select>${t.until ? `<input type="date" data-f="until" value="${esc(t.until)}" min="${esc(t.due || '')}" aria-label="最后一天">` : ''}</div>
<div class="dr al sub"><span class="dlab">例外日期</span><div class="exl">${ex.map(k => `<button type="button" class="remchip exc${(t.exc[k] || {}).skip ? ' skip' : ''}" data-act="excedit" data-d="${esc(k)}" title="编辑这个例外日期">${ic('clock', 12)} ${esc(excText(t, k))}</button>`).join('')}${t.due && t.status === 'open' ? `<button type="button" class="btn sm" data-act="excskip" title="这一天不发生：任务顺延到下一次">${ic('x', 12)} 跳过 ${esc(calDayLabel(t.due))}</button>` : ''}<button type="button" class="btn sm" data-act="excadd">${ic('plus', 12)} 调整某一天…</button></div></div>`;
}

// every N days / weeks / months / years, or on chosen weekdays
function repeatDlg(t) {
  const r = t.repeat || { every: 1, unit: 'week' }, ws = +S.settings.weekStart || 0, order = Array.from({ length: 7 }, (_, i) => (ws + i) % 7);
  openModal(`<h3>重复</h3><div class="form one">
<div class="lbl">每<div class="rep-row"><input type="number" id="rp-n" min="1" max="999" step="1" value="${r.every || 1}" aria-label="间隔数"><select id="rp-u" aria-label="单位">${opts([['day', '天'], ['week', '周'], ['month', '个月'], ['year', '年']], r.unit)}</select></div></div>
<div class="lbl" id="rp-dw"${r.unit === 'week' ? '' : ' hidden'}>在这些星期几<div class="dayp">${order.map(n => `<button type="button" class="dp${(r.days || []).includes(n) ? ' on' : ''}" data-d="${n}">${DAYS[n]}</button>`).join('')}</div><p class="hint">选择星期几，任务将每周在这些天重复。</p></div></div>
<div class="mact"><button data-m="no">取消</button><button class="pri" data-m="ok">保存</button></div>`, m => {
    const sync = () => { $('#rp-dw', m).hidden = $('#rp-u', m).value !== 'week'; };
    m.onchange = e => { if (e.target.id === 'rp-u') sync(); };
    m.onclick = e => {
      const d = e.target.closest('.dp'); if (d) { d.classList.toggle('on'); return; }
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'no') { closeModal(); return; }
      const unit = $('#rp-u', m).value, every = Math.max(1, Math.min(999, Math.round(+$('#rp-n', m).value || 1))), days = unit === 'week' ? $$('.dp.on', m).map(x => +x.dataset.d).sort((a, c) => a - c) : [];
      t.repeat = days.length ? { every: 1, unit: 'week', days } : { every, unit };
      if (!t.due) t.due = todayStr();
      closeModal(); save(); refresh();
    };
  });
}

// Skip one date of a repeating task (it does not happen). Skipping the date it is due on now moves the task on to the next date that is not skipped,
// so the due date always shows the real next one. Returns true when it was skipped; the last date before the end date cannot be skipped (nothing would be left).
function occSkip(t, d) {
  if (!t || !t.repeat || !t.due || t.status !== 'open') return false;
  d = d || t.due;
  const prev = t.exc ? JSON.parse(JSON.stringify(t.exc)) : null, was = t.due;
  t.exc = t.exc || {}; t.exc[d] = { skip: true };
  if (occSettle(t) === null) { if (prev) t.exc = prev; else delete t.exc; toast('这是它最后一次发生的日期，无法跳过。请修改“结束”设置，或改为完成/删除该任务。'); return false; }
  save(); refresh(); renderMain();
  toast(t.due !== was ? `已跳过 ${calDayLabel(d)}。下一次：${dueLabel(t)}` : `已跳过 ${calDayLabel(d)}`, { label: '撤销', fn() { t.due = was; if (prev) t.exc = prev; else delete t.exc; save(); refresh(); renderMain(); } });
  return true;
}

// Un-skipping date d, which the due date moved past: when every date between d and the due date is still skipped, the task is due on d again (it undoes the move).
function occReturn(t, d) {
  if (!t || !t.repeat || !t.due || t.status !== 'open' || !(d < t.due) || (t.exc && t.exc[d] && t.exc[d].skip)) return false;
  let n = d;
  try {
    for (let i = 0; i < 400; i++) {
      n = nextDue({ repeat: t.repeat, due: n });
      if (n === t.due) { t.due = d; return true; }
      if (!(n > d) || n > t.due || !(t.exc && t.exc[n] && t.exc[n].skip)) return false;
    }
  } catch (e) { /* leave it */ }
  return false;
}

// add or edit one exception. k = the date being edited, or null for a new one
function excDlg(t, k) {
  const old = k ? (t.exc || {})[k] || {} : null;
  const dates = k ? [k] : [t.due, ...repeatDates(t, t.due, ymd(addDays(pYmd(t.due), 400)))].filter(d => !(t.exc && t.exc[d])).slice(0, 24);
  if (!dates.length) { toast('没有更多可调整的日期了'); return; }
  const first = dates[0], base = validHM(tmEff(t, first)) ? tmEff(t, first) : (t.time || '09:00');
  openModal(`<h3>${k ? '编辑这一天' : '改时间，或跳过某一天'}</h3><div class="form one">
<label>日期<select id="ex-d" ${k ? 'disabled' : ''}>${opts(dates.map(d => [d, `${calDayLabel(d)}${validHM(tmEff(t, d)) ? ' · ' + fmtTime(tmEff(t, d)) : ''}`]), k || first)}</select></label>
<label class="chkl"><input type="checkbox" id="ex-skip"${old && old.skip ? ' checked' : ''}> 跳过这一天（不发生）</label>
<div id="ex-f"${old && old.skip ? ' hidden' : ''}><label>时间<input type="time" id="ex-t" value="${old && validHM(old.time) ? old.time : base}"></label><div class="lbl">时长${durHtml('exc', old && old.dur ? old.dur : durEff(t, first))}</div></div></div>
<div class="mact">${k ? '<button class="danger" data-m="del">移除</button>' : ''}<span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="ok">保存</button></div>`, m => {
    m.onchange = e => { if (e.target.id === 'ex-skip') $('#ex-f', m).hidden = e.target.checked; };
    m.oninput = e => { const box = e.target.closest && e.target.closest('[data-dur=exc]'); if (box) durMark(box, durRead(box) || 0); };
    m.onclick = e => {
      const dp = e.target.closest('[data-dp]'); if (dp) { durSet($('[data-dur=exc]', m), +dp.dataset.dp); return; }
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'no') { closeModal(); return; }
      const d = k || $('#ex-d', m).value;
      if (b.dataset.m !== 'del' && $('#ex-skip', m).checked) { if (occSkip(t, d)) closeModal(); return; } // (a skip that is today's date moves the task on to the next one)
      if (b.dataset.m === 'del') { if (t.exc) { delete t.exc[d]; if (!Object.keys(t.exc).length) delete t.exc; } }
      else {
        const e1 = {}; { const tm = $('#ex-t', m).value, du = durRead($('[data-dur=exc]', m)); if (validHM(tm)) e1.time = tm; if (du) e1.dur = du; }
        if (!Object.keys(e1).length) { if (t.exc) { delete t.exc[d]; if (!Object.keys(t.exc).length) delete t.exc; } } else { t.exc = t.exc || {}; t.exc[d] = e1; }
      }
      const back = old && old.skip && occReturn(t, d); // (un-skipping a date the task had moved past brings the due date back to it)
      closeModal(); save(); refresh(); renderMain(); if (back) toast(`截止日期已恢复为 ${calDayLabel(t.due)}`);
    };
  });
}

const RECUR_ACT = {
  excskip: () => { const t = getT(U.sel); if (t) occSkip(t); },
  excadd: () => { const t = getT(U.sel); if (t && t.repeat && t.due) excDlg(t, null); },
  excedit: el => { const t = getT(U.sel); if (t) excDlg(t, el.dataset.d); },
};

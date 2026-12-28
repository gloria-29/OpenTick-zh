/* main.js 的后半部分（清单/项目表单起）：与 main.js 按顺序拼接，见 build-app.mjs 的 JS_ORDER。拆分是为了让单个文件保持可维护大小。 */
// one form for a new or an existing list: name, icon (or any emoji), colour and the list it sits inside
const isEmojiIcon = i => !!i && !IC[i] && !icoLost(i);
function iconColourFields(d, what) {
  return `<div class="lbl">图标<input id="pk-isearch" type="search" placeholder="搜索图标" autocomplete="off" aria-label="搜索图标"><div class="ic-scroll" id="pk-icons">${iconGridHtml(d.icon, d.color)}<p class="hint ic-none" hidden>没有匹配的图标。</p></div><label class="hb-own">或使用表情符号 <input id="pk-emoji" maxlength="8" value="${isEmojiIcon(d.icon) ? esc(d.icon) : ''}" placeholder="🙂" autocomplete="off"></label></div>
<div class="lbl">颜色<div class="sw">${COLORS.map(([c, n]) => `<button type="button" style="--c:${c}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}<input type="color" id="pk-cust" value="${/^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#4772fa'}" title="自定义颜色"></div></div>`;
}
// keeps the preview, the icon grid and the swatches in step with d
function iconColourWire(m, d) {
  const paint = () => {
    $$('#pk-icons button', m).forEach(b => { b.classList.toggle('on', b.dataset.i === d.icon || (!d.icon && b.dataset.i === 'list')); b.style.color = d.color; });
    $$('.sw button', m).forEach(b => b.classList.toggle('on', b.dataset.c === d.color));
    const pv = $('#pk-prev', m); if (pv) pv.innerHTML = `<span class="ni" style="color:${d.color}">${listIcon(d, 22)}</span><b>${esc(d.name || '未命名')}</b>`;
  };
  m.oninput = e => {
    if (e.target.id === 'pk-isearch') { iconFilter(m, e.target.value); return; }
    if (e.target.id === 'pk-name') d.name = e.target.value;
    else if (e.target.id === 'pk-emoji') { const v = e.target.value.trim(); d.icon = v || ''; }
    paint();
  };
  m.onchange = e => { if (e.target.id === 'pk-cust') { d.color = e.target.value; paint(); } };
  const click = e => {
    const b = e.target.closest('button'); if (!b) return false;
    if (b.dataset.i) { d.icon = b.dataset.i === 'list' ? '' : b.dataset.i; const em = $('#pk-emoji', m); if (em) em.value = ''; paint(); return true; }
    if (b.dataset.c) { d.color = b.dataset.c; paint(); return true; }
    return false;
  };
  paint(); return click;
}
function openListForm(l, parent = '') {
  const isNew = !l, d = l ? { name: l.name, icon: l.icon || '', color: l.color, parent: l.parent || '', banner: bannerDraft(l.banner) } : { name: '', icon: '', color: COLORS[S.lists.length % COLORS.length][0], parent, banner: bannerDraft(null) };
  const bad = l ? new Set([l.id, ...listDescendants(l.id)]) : new Set();
  const parents = () => '<option value="">— 顶层 —</option>' + listTree().filter(x => !bad.has(x.l.id)).map(x => `<option value="${esc(x.l.id)}"${x.l.id === d.parent ? ' selected' : ''}>${'\u2003'.repeat(x.depth)}${x.depth ? '↳ ' : ''}${esc(x.l.name)}</option>`).join('');
  openModal(`<h3>${isNew ? (parent ? '新建子清单' : '新建清单') : '编辑清单'}</h3><div class="pk-prev" id="pk-prev"></div><div class="form one">
<label>名称<input id="pk-name" value="${esc(d.name)}" placeholder="例如：购物" autocomplete="off"></label>
${iconColourFields(d)}
<label>位于<select id="pk-parent">${parents()}</select></label>
<label>标签<input id="pk-tags" value="${esc(tlTags(l).map(g => '#' + g).join(' '))}" placeholder="#家人 #网站" autocomplete="off"></label>${l ? tlFormHint(l) : '<p class="hint">所有带相同标签的内容都会关联到此清单：任务、笔记、项目、联系人。</p>'}
${bannerFields(d, d.color)}</div>
<div class="mact">${isNew ? '' : '<button class="danger" data-m="del">删除</button>'}<span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="save">保存</button></div>`, m => {
    const click = iconColourWire(m, d); $('#pk-name', m).focus();
    const bw = bannerWire(m, d, () => d.color), oi = m.oninput; m.oninput = e => { if (!bw.input(e)) oi(e); };
    m.onchange = e => { if (bw.change(e)) return; if (e.target.id === 'pk-parent') d.parent = e.target.value; else if (e.target.id === 'pk-cust') { d.color = e.target.value; oi({ target: { id: '' } }); } };
    m.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.target.id === 'pk-name') { e.preventDefault(); $('[data-m=save]', m).click(); } };
    m.onclick = async e => {
      if (bw.click(e)) return;
      if (click(e)) return;
      const b = e.target.closest('button');
      if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'no') closeModal();
      else if (b.dataset.m === 'save') {
        d.name = $('#pk-name', m).value.trim(); if (!d.name) { toast('请填写清单名称'); $('#pk-name', m).focus(); return; }
        const em = $('#pk-emoji', m).value.trim(); if (em) d.icon = em;
        const tg = tlParse($('#pk-tags', m).value);
        if (isNew) { const nl = { id: uid(), name: d.name, color: d.color, sections: [], created: Date.now(), parent: d.parent || null }; if (d.icon) nl.icon = d.icon; if (tg.length) nl.tags = tg; bannerSet(nl, d.banner); S.lists.push(nl); if (d.parent) S.settings.ui.fold['l:' + d.parent] = false; save(); closeModal(); sfx('add'); setNav('list:' + nl.id); }
        else { l.name = d.name; l.color = d.color; l.parent = d.parent || null; if (d.icon) l.icon = d.icon; else delete l.icon; if (tg.length) l.tags = tg; else delete l.tags; bannerSet(l, d.banner); save(); closeModal(); refresh(); }
      } else if (b.dataset.m === 'del') { closeModal(); U.nav = 'list:' + l.id; ACT.listmenu({ dataset: { lid: l.id } }); }
    };
  }, 'wide');
}
// projects: a named set of lists (each brings its sublists), viewed together
function openProjectForm(p) {
  const isNew = !p, d = p ? { name: p.name, icon: p.icon || '', color: p.color, ids: new Set(p.listIds || []), banner: bannerDraft(p.banner) } : { name: '', icon: 'layers', color: COLORS[(S.projects.length + 3) % COLORS.length][0], ids: new Set(), banner: bannerDraft(null) };
  if (d.icon === 'layers') d.icon = '';
  const tree = listTree(), pickers = () => tree.length ? tree.map(({ l, depth }) => `<label class="pk-l" style="--d:${depth}"><input type="checkbox" data-lid="${esc(l.id)}"${d.ids.has(l.id) ? ' checked' : ''}><span class="ni" style="color:${l.color}">${listIcon(l, 16)}</span><span>${esc(l.name)}</span></label>`).join('') : '<p class="hint">先创建一个清单，再在这里关联。</p>';
  openModal(`<h3>${isNew ? '新建项目' : '编辑项目'}</h3><div class="pk-prev" id="pk-prev"></div><div class="form one">
<label>名称<input id="pk-name" value="${esc(d.name)}" placeholder="例如：网站改版" autocomplete="off"></label>
<label>标签<input id="pk-tags" value="${esc(tlTags(p).map(g => '#' + g).join(' '))}" placeholder="#家人 #网站" autocomplete="off"></label>${p ? tlFormHint(p) : '<p class="hint">所有带相同标签的内容都会关联到此项目：任务、笔记、清单、联系人。</p>'}
<div class="lbl">此项目中的清单<div class="pk-lists">${pickers()}</div><p class="hint">勾选清单会连同其子清单一起包含。一个清单可以属于多个项目。</p></div>
${iconColourFields(d)}
${bannerFields(d, d.color)}</div>
<div class="mact">${isNew ? '' : '<button class="danger" data-m="del">删除</button>'}<span class="sp"></span><button data-m="no">取消</button><button class="pri" data-m="save">保存</button></div>`, m => {
    const click = iconColourWire(m, d); $('#pk-name', m).focus(); const bw = bannerWire(m, d, () => d.color), oi = m.oninput; m.oninput = e => { if (!bw.input(e)) oi(e); };
    m.onchange = e => { if (bw.change(e)) return; if (e.target.id === 'pk-cust') { d.color = e.target.value; oi({ target: { id: '' } }); } else if (e.target.dataset.lid) { if (e.target.checked) d.ids.add(e.target.dataset.lid); else d.ids.delete(e.target.dataset.lid); } };
    m.onclick = async e => {
      if (bw.click(e)) return;
      if (click(e)) return;
      const b = e.target.closest('button');
      if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'no') closeModal();
      else if (b.dataset.m === 'save') {
        d.name = $('#pk-name', m).value.trim(); if (!d.name) { toast('请填写项目名称'); $('#pk-name', m).focus(); return; }
        const em = $('#pk-emoji', m).value.trim(); if (em) d.icon = em;
        const ids = tree.map(x => x.l.id).filter(id => d.ids.has(id)), tg = tlParse($('#pk-tags', m).value);
        if (isNew) { const np = { id: uid(), name: d.name, color: d.color, listIds: ids, created: Date.now() }; if (d.icon) np.icon = d.icon; if (tg.length) np.tags = tg; bannerSet(np, d.banner); S.projects.push(np); save(); closeModal(); sfx('add'); setNav('project:' + np.id); }
        else { Object.assign(p, { name: d.name, color: d.color, listIds: ids }); if (tg.length) p.tags = tg; else delete p.tags; if (d.icon) p.icon = d.icon; else delete p.icon; bannerSet(p, d.banner); save(); closeModal(); refresh(); }
      } else if (b.dataset.m === 'del') {
        closeModal();
        if (await askConfirm(`删除项目“${p.name}”？其清单、任务和笔记不受影响。`)) { notesDetach('project', p.id); S.projects = S.projects.filter(x => x !== p); save(); if (U.nav === 'project:' + p.id) setNav('today'); else refresh(); } else openProjectForm(p);
      }
    };
  }, 'wide');
}
const gantt_parents = () => [...S.tasks.filter(t => t.listId && !t.deleted && t.subtasks && t.subtasks.length).map(t => t.id), ...S.tasks.flatMap(t => { const out = []; const walk = a => (a || []).forEach(x => { if (x.children && x.children.length) { out.push(x.id); walk(x.children); } }); walk(t.subtasks); return out; })];
const ACT = {
  remdel(el) { const t = getT(U.sel); if (!t) return; const rs = remsOf(t); rs.splice(+el.dataset.i, 1); remsSet(t, rs); save(); refresh(); },
  remcustom(el) {
    const t = getT(U.sel), box = el.closest('[data-rl=add]'); if (!t || !box) return;
    const n = Math.max(0, Math.min(Math.round((+$('.rn', box).value || 0) * +$('.ru', box).value), 525600));
    remsSet(t, [...remsOf(t), n]); if (!t.due) t.due = todayStr(); ensureNotify(); save(); refresh();
  },
  remabs(el) {
    const t = getT(U.sel), box = el.closest('[data-rl=add]'); if (!t || !box) return;
    const d = $('.rad', box).value, tm = $('.rat', box).value; if (!d || !validHM(tm)) { toast('请选择日期和时间'); return; }
    remsSet(t, [...remsOf(t), `${d}T${tm}`]); ensureNotify(); save(); refresh();
  },
  async taskicon() { const t = getT(U.sel); if (!t) return; const v = await pickIcon(t.icon || '', listOf(t.listId).color, '任务图标'); if (v == null) return; if (v) t.icon = v; else delete t.icon; save(); render(); },
  taskiconx() { const t = getT(U.sel); if (!t) return; delete t.icon; save(); render(); },
  nav: (el, e) => {
    const nav = el.dataset.nav;
    if (nav.startsWith('tag:') && e && (e.ctrlKey || e.metaKey || e.shiftKey)) { // Ctrl / Shift + click a sidebar tag: add it to the tag filter
      const g = nav.slice(4); U.tagSel = U.tagSel.includes(g) ? U.tagSel.filter(x => x !== g) : [...U.tagSel, g];
      if (U.page !== 'tasks' || U.nav.startsWith('tag:')) setNav('all'); else render();
      return;
    }
    setNav(nav);
  },
  sortdir: () => { S.settings.sortDir = sortDir() === 'asc' ? 'desc' : 'asc'; save(); renderMain(); },
  tagtoggle: el => { const g = el.dataset.tag; U.tagSel = U.tagSel.includes(g) ? U.tagSel.filter(x => x !== g) : [...U.tagSel, g]; sfx('tick'); renderSide(); renderMain(); },
  tagmode: el => { U.tagMode = el.dataset.v; renderMain(); },
  tagclear: () => { U.tagSel = []; renderSide(); renderMain(); },
  // Calendar's own pages. The week grid and Classes share the page 'timetable' (the setting tt.mode says which one shows), so going to that page by a
  // section button, a view tab or a key always means the grid: Classes is reached by its own tab or pin (scmode), never by pressing Calendar.
  page: el => { if (U.bsel) { U.bsel = null; document.body.classList.remove('batch'); } if (!el.keepPin) U.pinKey = null; U.page = el.dataset.page; if ((U.page === 'timetable' || el.dataset.sec === 'calendar' /* pressing Calendar leaves Classes, whichever Calendar view it lands on */) && typeof schoolOn === 'function' && schoolOn()) S.settings.tt.mode = 'plan'; U.sel = null; document.body.classList.remove('drawer'); fx('#main > *:not(.top):not(.vtabs)', 'fade'); render(); },
  burger: () => document.body.classList.add('drawer'),
  scrim: () => { document.body.classList.remove('drawer'); closeDetail(); },
  open: el => { U.sel = el.dataset.id; $$('.sel').forEach(x => x.classList.remove('sel')); $$(`[data-act="open"][data-id="${U.sel}"]`).forEach(x => x.classList.add('sel')); renderDetail(); },
  closedetail: closeDetail,
  toggle: el => {
    const t = getT(el.dataset.id); if (!t) return;
    const wasOpen = t.status === 'open', rep = !!(t.repeat && t.due), eff = U.q ? 'search' : U.nav;
    toggleDone(t);
    if (!wasOpen) { refresh(); return; }
    // a finished task leaves open-only lists; a repeating one stays, with its next date
    const leaves = rep ? U.page === 'tasks' && !scopeTasks(eff).some(x => x.id === t.id) : (U.page === 'matrix' || (U.page === 'tasks' && !FLAT.includes(eff) && !U.showDone[eff]));
    tickThen(el, leaves, refresh);
  },
  settings: openSettings,
  addlist: () => openListForm(null, ''),
  async listmenu(el) {
    const l = S.lists.find(x => x.id === ((el && el.dataset && el.dataset.lid) || U.nav.slice(5))); if (!l || l.id === 'inbox') return;
    const i = el && el.dataset && el.dataset.pick != null ? +el.dataset.pick : await askMenu(l.name, [{ label: '编辑清单（名称、图标、颜色、上级）…' }, { label: '添加子清单…' }, { label: '横幅…' }, { label: '删除清单', danger: true }]);
    if (i === 0) openListForm(l);
    else if (i === 1) openListForm(null, l.id);
    else if (i === 2) openBannerDialog('list', l.id);
    else if (i === 3) {
      const kids = S.lists.filter(x => x.parent === l.id).length;
      if (!await askConfirm(`删除“${l.name}”并将其任务移到回收站？${kids ? `其 ${kids} 个子清单将上移一级。` : ''}`)) return;
      S.tasks.filter(t => t.listId === l.id).forEach(t => { t.deleted = Date.now(); });
      S.lists.forEach(x => { if (x.parent === l.id) x.parent = l.parent || null; });
      S.projects.forEach(p => { p.listIds = (p.listIds || []).filter(id => id !== l.id); });
      notesDetach('list', l.id);
      S.lists = S.lists.filter(x => x.id !== l.id); save();
      if (U.nav === 'list:' + l.id) setNav('today'); else refresh();
    }
  },
  addproject: () => openProjectForm(null),
  bannedit: el => openBannerDialog(el.dataset.kind, el.dataset.id),
  projmenu: el => { const p = projectOf(el.dataset.pid); if (p) openProjectForm(p); },
  view: el => { listOf(U.nav.slice(5)).view = el.dataset.v; save(); renderMain(); },
  async secadd() { const n = await askText('新建分组'); if (!n) return; const l = listOf(U.nav.slice(5)); if (!l.sections.includes(n)) l.sections.push(n); save(); renderMain(); },
  async secdel(el) {
    const l = listOf(U.nav.slice(5)), s = el.dataset.sec;
    if (!await askConfirm(`删除分组“${s}”？其中的任务仍保留在清单中。`)) return;
    l.sections = l.sections.filter(x => x !== s); S.tasks.forEach(t => { if (t.listId === l.id && t.section === s) t.section = null; }); save(); renderMain();
  },
  qclear: () => { U.q = ''; U.sel = null; renderSide(); renderMain(); renderDetail(); },
  showdone: () => { const k = U.q ? 'search' : U.nav; U.showDone[k] = !U.showDone[k]; renderMain(); },
  emptytrash: async () => { if (await askConfirm('永久删除回收站中的全部内容？')) { S.tasks = S.tasks.filter(t => !t.deleted); U.sel = null; save(); refresh(); } },
  cleardone: async () => { if (await askConfirm('将所有已完成任务移到回收站？', '清除')) { S.tasks.forEach(t => { if (!t.deleted && t.status === 'done') t.deleted = Date.now(); }); save(); refresh(); } },
  // detail actions
  prio: el => { getT(U.sel).priority = +el.dataset.p; save(); refresh(); },
  qdate: el => {
    const t = getT(U.sel), w = el.dataset.w, d = new Date();
    t.due = w === 'today' ? ymd(d) : w === 'tomorrow' ? ymd(addDays(d, 1)) : w === 'next' ? ymd(addDays(d, ((8 - d.getDay()) % 7) || 7)) : null;
    if (!t.due) { t.time = null; t.repeat = null; }
    save(); refresh();
  },
  subtog: el => { const s = getT(U.sel).subtasks.find(x => x.id === el.dataset.sid); s.done = !s.done; sfx(s.done ? 'tick' : 'undo'); if (s.done) fx(`.sub .chk[data-sid="${s.id}"]`, 'tick'); save(); refresh(); },
  subdel: el => { const t = getT(U.sel); t.subtasks = t.subtasks.filter(x => x.id !== el.dataset.sid); save(); refresh(); },
  async del() { const t = getT(U.sel); if (!t) return; if (S.settings.tasks.confirmDel && !(await askConfirm('将“' + (t.title || '此任务') + '”移到回收站？', '移到回收站'))) return; t.deleted = Date.now(); toast('已移到回收站'); sfx('trash'); save(); leaveThen(t.id, () => { closeDetail(); renderSide(); renderMain(); }); },
  restore: () => { delete getT(U.sel).deleted; save(); closeDetail(); renderSide(); renderMain(); },
  purge: () => { S.tasks = S.tasks.filter(t => t.id !== U.sel); save(); closeDetail(); renderSide(); renderMain(); },
  async wontdo() { const t = getT(U.sel); if (!t) return; if (t.status === 'wontdo') reopenTask(t); else { const sc = await askEndScope(t, 'wontdo'); if (!sc) return; endTask(t, 'wontdo', sc); } refresh(); },
  async expired() { const t = getT(U.sel); if (!t || t.status === 'wontdo') return; const sc = await askEndScope(t, 'expired'); if (!sc) return; endTask(t, 'expired', sc); refresh(); },
  dup: () => { const t = getT(U.sel), c = newTask({ ...t, id: uid(), title: t.title + '（副本）', status: 'open', created: Date.now(), subtasks: t.subtasks.map(s => ({ ...s, id: uid(), done: false })), tags: [...t.tags], links: [...(t.links || [])], files: (t.files || []).map(f => ({ ...f })) }); delete c.doneAt; delete c.deleted; S.tasks.push(c); U.sel = c.id; fx(rowSel(c.id), 'enter'); save(); refresh(); },
  // calendar
  calprev: () => calShift(-1), calnext: () => calShift(1),
  caltoday: () => { U.calD = new Date(); fx('#main > *:not(.top)', 'fade'); renderMain(); },
  calview: el => calGo(el.dataset.v),
  calgo: (el, e) => { if (e) e.stopPropagation(); calGo('day', pYmd(el.dataset.d)); },
  // the one Add button: a task on the day shown (month, agenda) or a task / lesson slot on the grid
  caladd: () => { if (U.page === 'timetable') ACT.ttadd(); else { const t = new Date(), d = U.calD && U.calD.getMonth() === t.getMonth() && U.calD.getFullYear() === t.getFullYear() ? t : U.calD; ACT.calday({ dataset: { d: ymd(d) } }); } },
  calmore: el => { const r = el.getBoundingClientRect(); ctxOpen(Math.max(8, r.right - 250), r.bottom + 4, calMoreItems()); },
  async calday(el) {
    const d = el.dataset.d, txt = await askText('在' + fmtDate(d) + '添加任务', '', '例如：看牙医 下午3点 !高');
    if (!txt) return;
    quickAdd(txt, { due: d }); renderSide(); renderMain();
  },
  // habits
  haddlg: () => openHabit(null),
  hday(el) {
    const h = S.habits.find(x => x.id === el.dataset.id), d = el.dataset.d; if (!h) return;
    if (!validKey(d) || d > todayStr()) { toast('只能为今天或更早的日期打卡 — 不能为未来日期打卡。'); return; }
    const before = streak(h), on = !h.log[d];
    if (on) h.log[d] = 1; else delete h.log[d];
    (h.logU = h.logU || {})[d] = Date.now(); save(); // logU lets sync merge check-ins day by day
    const after = streak(h), hot = on && after > before && after >= FIRE_MIN;
    sfx(hot ? 'streak' : on ? 'done' : 'undo');
    if (on) fx(`.habit[data-id="${h.id}"] [data-d="${d}"]`, 'tick');
    renderMain();
    if (hot) fireBurst(h.id, after, habitGoal(h).per);
  },
  hmenu: el => { const h = S.habits.find(x => x.id === el.dataset.id); if (h) openHabit(h); },
  // notes + sync
  nmode: el => { U.nMode = el.dataset.m; renderDetail(); if (U.nMode === 'write') { const ta = $('textarea[data-f="notes"]'); if (ta) ta.focus(); } },
  nedit: (el, e) => {
    if (e.target.closest('a,input')) return; // links and checkboxes act on their own
    U.nMode = 'write'; renderDetail(); const ta = $('textarea[data-f="notes"]'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  },
  nundo: el => undoPress(el, false), nredo: el => undoPress(el, true), // the undo and redo buttons of the editors (undo.js)
  nfmt: el => { const f = el.dataset.for; if (f && /^#[nx]-ta$/.test(f) && BE.cur && BE.cur.o.pre === f[1] && $(`#${f[1]}-ed`) && $(`#${f[1]}-ed`).classList.contains('ed-blocks') && bedFormat(el.dataset.k)) return; mdFormat(el.dataset.k, f ? $(f) : null); },
  ...NOTE_ACT,
  ...RECUR_ACT,
  ...SUB_ACT, ...DW_ACT, ...PN_ACT,
  ...TPL_ACT,
  ...BR_ACT,
  ...CD_ACT,
  ...CT_ACT,
  ...XS_ACT,
  ...TZ_ACT,
  ...KB_ACT,
  ...HOL_ACT,
  ...SC_ACT,
  ...PIN_ACT,
  ...WATCH_ACT,
  ...BATCH_ACT,
  ...HABIT_ACT,
  ...HELP_ACT,
  ...GT_ACT,
  // Gantt dates in the task panel
  gxstart: () => { const t = getT(U.sel); if (!t) return; t.astart = todayStr(); sfx('tick'); save(); refresh(); },
  gxend: () => { const t = getT(U.sel); if (!t || t.status === 'done') return; t.status = 'done'; t.doneAt = Date.now(); if (t.astart && t.astart > todayStr()) t.astart = todayStr(); sfx('done'); save(); refresh(); },
  gxclear: () => { const t = getT(U.sel); if (!t) return; t.astart = null; if (t.status === 'done') { t.status = 'open'; delete t.doneAt; } sfx('undo'); save(); refresh(); },
  syncnow: () => syncNow(true),
  syncdock: () => { if (Sync.on) syncNow(true); else openSync(); },
  // history
  hact: el => { const a = el.dataset.a, l = U.hist.acts; U.hist.acts = l.includes(a) ? l.filter(x => x !== a) : [...l, a]; U.hist.shown = 150; renderMain(); },
  hkind: el => { const k = el.dataset.k, l = U.hist.kinds; U.hist.kinds = l.includes(k) ? l.filter(x => x !== k) : [...l, k]; U.hist.shown = 150; renderMain(); },
  hreset: () => { U.hist.acts = []; U.hist.kinds = []; U.hist.q = ''; U.hist.shown = 150; renderMain(); },
  hmore: () => { U.hist.shown += 150; $('#hlist').innerHTML = histListHtml(); },
  hclear: async () => { if (await askConfirm('清除整个历史记录列表？你的任务和笔记不受影响，统计数据也会保留。', '清除')) { S.history = []; save(); renderMain(); } },
  hopen: el => {
    const k = el.dataset.k, id = el.dataset.id;
    if (k === 'task') {
      const t = getT(id); if (!t) { toast('该任务已被永久删除'); return; }
      setNav(t.deleted ? 'trash' : t.status === 'done' ? 'done' : t.status === 'wontdo' ? (t.expired ? 'expired' : 'wontdo') : t.listId === 'inbox' ? 'inbox' : 'list:' + t.listId); U.sel = id; renderMain(); renderDetail();
    } else if (k === 'note') { if (noteById(id)) openNoteById(id); else toast('该笔记已被删除'); }
    else if (k === 'settings') histOpenSettings(id);
    else if (k === 'habit') { U.page = 'habits'; render(); }
    else if (k === 'slot') { U.page = 'timetable'; render(); }
    else if (k === 'list') { if (S.lists.some(l => l.id === id)) setNav('list:' + id); else toast('该清单已被删除'); }
  },
  // tags
  tagmenu: el => tagMenu(el.dataset.tag),
  tagcolor: el => tagMenu(el.dataset.tag),
  // timetable
  ttprev: () => ttShift(-1), ttnext: () => ttShift(1),
  tttoday: () => { U.ttDate = new Date(); renderMain(); },
  ttview: el => calGo(el.dataset.v),
  ttday: el => { U.ttDate = pYmd(el.dataset.d); U.ttV = 'day'; S.settings.tt.view = 'day'; save(); renderMain(); },
  ttjump: el => { U.ttDate = pYmd(el.dataset.d); renderMain(); },
  tttray: () => { if (narrow(820)) openTTTasks(); else { U.ttTray = !ttTrayOn(); renderMain(); } },
  ttsched: (el, e) => { e.stopPropagation(); openTTSchedule(el.dataset.id); },
  ttset: openTTSettings,
  ttad() { S.settings.tt.adOpen = S.settings.tt.adOpen === false; save(); U.ttAvail = null; renderMain(); },
  ttadd: () => { const n = new Date(), m = Math.min(1380, Math.max(S.settings.tt.from * 60, n.getMinutes() > 30 ? (n.getHours() + 1) * 60 : n.getHours() * 60)); openTTCreate({ date: ymd(U.ttDate || n), start: fromMin(m), end: fromMin(m + 60) }); },
  ttslot: el => openSlot(slotById(el.dataset.sid)),
  ttcell: (el, e) => {
    const y = zy(e.clientY, el.getBoundingClientRect().top), m = Math.min(1380, +el.dataset.from + Math.floor(y / (TT_HH / 60) / 30) * 30);
    openTTCreate({ date: el.dataset.d, start: fromMin(m), end: fromMin(Math.min(1439, m + 60)) });
  },
  gtog: (el, e) => { e.stopPropagation(); const k = el.dataset.key; if (U.gcol.has(k)) U.gcol.delete(k); else U.gcol.add(k); renderMain(); },
  gfold: el => { const k = el.dataset.k, f = S.settings.ui.fold; f[k] = !f[k]; save(); el.classList.toggle('closed', !!f[k]); el.setAttribute('aria-expanded', String(!f[k])); const b = el.nextElementSibling; if (b && b.classList.contains('gbody')) b.classList.toggle('closed', !!f[k]); },
  gfoldall: () => { const hs = $$('#main .gtog'); if (!hs.length) return; const shut = hs.some(h => !h.classList.contains('closed')), f = S.settings.ui.fold; hs.forEach(h => { f[h.dataset.k] = shut; h.classList.toggle('closed', shut); h.setAttribute('aria-expanded', String(!shut)); const b = h.nextElementSibling; if (b && b.classList.contains('gbody')) b.classList.toggle('closed', shut); }); save(); },
  pexp: el => { const f = S.settings.ui.fold, k = 'pe:' + el.dataset.pid; f[k] = !f[k]; save(); renderSide(); },
  fold: el => { const f = S.settings.ui.fold; f[el.dataset.k] = !f[el.dataset.k]; save(); renderSide(); },
  uitoggle: el => uiToggle(el.dataset.k),
  gzoom: el => gtZoom(+el.dataset.d),
  gfit: gtFit,
  gtable: () => { const g = S.settings.gantt; g.table = g.table === false; save(); renderMain(); },
  gcols: openGtCols,
  gexp: el => {
    if (el.dataset.v === '0') U.gcol.clear();
    else gantt_parents().forEach(id => U.gcol.add(id));
    renderMain();
  },
  gtoday: () => { const w = $('.gt-wrap'), u = $('.gt-h .gt-ht u'); if (w && u) w.scrollLeft = Math.max(0, parseFloat(u.style.left) - 220); },
  // focus
  pmode: el => { pSet(el.dataset.m); renderMain(); },
  ptoggle: () => { pToggle(); renderMain(); },
  preset: () => { P.left = P.total; P.run = false; P.act = false; wlSync(); renderMain(); },
  padd: el => pAdd(+el.dataset.m),
  pcustom: () => { const i = $('#pcus'); if (i && pCustom(i.value)) renderMain(); },
  pskip: () => { pSet(P.mode === 'focus' ? 'short' : 'focus'); renderMain(); },
};
Object.assign(ACT, ST_ACT, B2_ACT, TB_ACT, PR_ACT); // Statistics' (stats.js) and the batch bar's (batch2.js) buttons
document.addEventListener('click', e => {
  if (U.suppress && Date.now() - U.suppress < 80) { U.suppress = 0; e.preventDefault(); return; } // the click that ends a block resize
  const a = e.target.closest('a[href]');
  if (a && a.closest('.md')) { e.preventDefault(); openExternal(a.href); return; }
  const wl = e.target.closest('.wl[data-note]'); if (wl) { e.preventDefault(); openNoteById(wl.dataset.note); return; }
  if (e.target.closest('#modal')) return;
  if (U.bsel) { const r = e.target.closest('#main [data-act="open"][data-id],#main [data-act="toggle"][data-id]'); if (r) { batchToggle(r.dataset.id, e); return; } }
  const dp = e.target.closest('[data-dp]');
  if (dp && dp.closest('#detail [data-dur=task]')) { const t = getT(U.sel); if (t) { t.dur = +dp.dataset.dp || null; save(); sfx('tick'); refresh(); } return; }
  const fa = e.target.closest('[data-fa]');
  if (fa && !(e.target.closest('.frow') && e.target.closest('button[data-fa]') && e.target.closest('button[data-fa]') !== fa)) { fileAction(fa); return; }
  const fl = e.target.closest('.fl[data-file]'); if (fl) { e.preventDefault(); const own = [['task', U.sel], ['note', U.noteSel]].find(([k, id]) => id && filesOf(fileOwner(k, id)).some(f => f.id === fl.dataset.file)); if (own) fileView(own[0], own[1], fl.dataset.file); else toast('此处未附加该文件'); return; }
  const eb = e.target.closest('[data-ed]'); if (eb) { edSetMode(eb.dataset.ed, eb.dataset.mode); return; } // Write / Split / Preview on the Notes page
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.dataset.act !== 'pingo') U.pinKey = null; // any other way of going somewhere makes the section, not a pin, the lit button
  const fn = ACT[el.dataset.act]; if (fn) fn(el, e);
});

/* ---------- inputs ---------- */
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'nq') { U.nq = el.value; renderNoteList(); return; }
  if (el.id === 'hq') { U.hist.q = el.value; U.hist.shown = 150; const l = $('#hlist'); if (l) l.innerHTML = histListHtml(); return; }
  if (el.dataset.f === 'ntitle') { noteInput('title', el.value); return; }
  if (el.dataset.f === 'nbody') { noteInput('body', el.value); return; }
  if (el.id === 'q') { U.q = el.value.trim(); if (U.q) U.page = 'tasks'; U.sel = null; renderSide(); renderMain(); renderDetail(); $('#q').focus(); return; }
  const t = getT(U.sel);
  const dbox = el.closest && el.closest('#detail [data-dur=task]');
  if (dbox && t) { t.dur = durRead(dbox); durMark(dbox, t.dur || 0); save(); clearTimeout(U._dr); U._dr = setTimeout(() => { renderMain(); renderSide(); }, 250); return; } // typing: store as you go, tidy the boxes on blur
  if (el.dataset.f === 'title' && t) { t.title = el.value; save(); $$(`.task[data-id="${t.id}"] .ttl, .card[data-id="${t.id}"] .ttl`).forEach(x => { x.innerHTML = titleHtml(t); }); }
  else if (el.dataset.f === 'notes' && t) { t.notes = el.value; U.nMode = 'write'; save(); fitTa(el); }
  else if (el.dataset.sf && t) { const s = t.subtasks.find(x => x.id === el.dataset.sf); if (s) { s.title = el.value; save(); } }
});
// the School block of the task panel remembers, per task, when it was opened or closed against the default
document.addEventListener('toggle', e => {
  const d = e.target; if (!d || !d.dataset || d.dataset.sch === undefined) return;
  U.schOpen = U.schOpen || {}; if (d.open !== !!S.settings.ui.schoolOpen) U.schOpen[d.dataset.sch] = d.open; else delete U.schOpen[d.dataset.sch];
}, true);
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.closest('#modal')) return;
  if (el.classList && el.classList.contains('mdchk') && el.closest && el.closest('#n-pv')) { // a checklist ticked in a note's preview
    const n = noteById(U.noteSel); if (!n) return;
    n.body = mdToggleLine(n.body, +el.dataset.mdl); n.updated = Date.now(); const ta = $('#n-ta'); if (ta) ta.value = n.body; save(); sfx(el.checked ? 'done' : 'undo'); notePaint(); return;
  }
  if (el.dataset.f === 'ntags') { noteInput('tags', el.value); return; }
  if (el.dataset.f === 'nhome') { const n = noteById(U.noteSel); if (!n) return; noteSetHome(n, el.value); save(); renderNoteList(); const sc = noteScope(); if (sc && !noteInScope(n, sc)) toast('已归入另一个清单 — 它已移出当前视图'); return; }
  if (el.classList && el.classList.contains('mdchk')) {
    const t = getT(U.sel); if (!t) return;
    t.notes = mdToggleLine(t.notes, +el.dataset.mdl); sfx(el.checked ? 'tick' : 'undo'); save();
    const pv = $('#nprev'); if (pv) pv.innerHTML = md(t.notes);
    renderMain(); return;
  }
  if (el.dataset.fd !== undefined) {
    if (el.checked) {
      const r = await fdEnable();
      if (r !== true) { el.checked = false; toast(r === 'denied' ? '运动传感器访问被拒绝 — 请在' + (TAURI() ? '设备' : '浏览器') + '设置中允许' : '未找到运动传感器，翻面模式需要手机或平板电脑'); S.settings.pomo.faceDown = false; fdDisable(); save(); renderMain(); return; }
      S.settings.pomo.faceDown = true; sfx('tick');
    } else { S.settings.pomo.faceDown = false; fdDisable(); }
    save(); P.act = pActive(); wlSync(); renderMain(); return;
  }
  if (el.dataset.hsel) { U.hist[el.dataset.hsel] = el.value; renderMain(); return; }
  if (el.dataset.stf !== undefined) { stChange(el); return; }
  if (el.dataset.gs) { if (el.dataset.gs === 'list') U.gList = el.value; else { S.settings.gantt[el.dataset.gs] = el.value; save(); } U.gScrollReset = true; renderMain(); return; }
  if (el.dataset.sel) {
    if (el.dataset.sel === 'ptask') P.task = el.value; else if (el.dataset.sel === 'projlist') { U.projList[el.dataset.pid] = el.value; renderMain(); } else { S.settings[el.dataset.sel] = el.value; if (el.dataset.sel === 'sort') S.settings.sortDir = null; /* each sort starts in its natural direction */ save(); renderMain(); }
    return;
  }
  const dbox = el.closest && el.closest('#detail [data-dur=task]');
  if (dbox) { const t = getT(U.sel); if (t) { t.dur = durRead(dbox); durSet(dbox, t.dur || 0); save(); renderMain(); renderSide(); } return; }
  const rbox = el.closest && el.closest('#detail [data-rl=add]');
  if (rbox) { // add a reminder: a preset right away; "custom" and "exact time" open their fields first
    const t = getT(U.sel); if (!t || !el.classList.contains('rsel')) return;
    const v = el.value; $('.remc', rbox).hidden = v !== 'custom'; $('.rema', rbox).hidden = v !== 'abs';
    if (v !== '' && v !== 'custom' && v !== 'abs') { remsSet(t, [...remsOf(t), +v]); if (!t.due) t.due = todayStr(); ensureNotify(); save(); refresh(); }
    return;
  }
  const f = el.dataset.f, t = getT(U.sel); if (!f || !t) return;
  const v = el.value;
  if (f === 'due') { t.due = v || null; if (!v) { t.time = null; t.repeat = null; delete t.until; delete t.exc; } else if (t.start && v < t.start) t.start = v; if (t.due && t.repeat) { const was = t.due; if (occSettle(t) === true) toast(`${fmtDate(was)}是跳过的日期，任务已顺延到${fmtDate(t.due)}`); } }
  else if (f === 'time') t.time = v || null;
  else if (f === 'tz') { if (v === '__more') { tzPickTask(t).then(z => { if (z) { t.tz = z; save(); } refresh(); }); return; } if (v) t.tz = v; else { delete t.tz; delete t.zd; delete t.zt; } }
  else if (f === 'list') { t.listId = v; t.section = null; }
  else if (f === 'section') t.section = v || null;
  else if (f === 'endmode') { if (v === 'never') delete t.until; else t.until = t.until || ymd(addDays(pYmd(t.due || todayStr()), 90)); }
  else if (f === 'until') { if (v && t.due && v < t.due) { toast('最后一天不能早于截止日期'); refresh(); return; } if (v) t.until = v; else delete t.until; }
  else if (f === 'repeat') { if (v === 'edit') { refresh(); repeatDlg(t); return; } if (v === 'none') { t.repeat = null; delete t.until; delete t.exc; } else if (REPS[v]) { t.repeat = JSON.parse(JSON.stringify(REPS[v])); if (!t.due) t.due = todayStr(); } }
  else if (f === 'start') { t.start = v || null; if (t.start && t.due && t.start > t.due) t.due = t.start; }
  else if (f === 'astart') { t.astart = v || null; if (t.astart && t.status === 'done' && t.doneAt && ymd(new Date(t.doneAt)) < t.astart) t.doneAt = gtNoon(t.astart); }
  else if (f === 'aend') { // an actual end date means the task finished that day; clearing it reopens the task
    if (v) { if (t.status !== 'done') { t.status = 'done'; sfx('done'); } t.doneAt = gtNoon(v); if (t.astart && t.astart > v) t.astart = v; }
    else if (t.status === 'done') { t.status = 'open'; delete t.doneAt; sfx('undo'); }
  }
  else if (f === 'slot') { t.slotId = v || null; const sl = v && slotById(v); if (sl && !t.due) t.due = ymd(nextSlotDate(sl)); }
  else if (f === 'kind') { if (v) t.kind = v; else delete t.kind; if (v === 'exam' && t.time && !t.dur) t.dur = 60; }
  else if (f === 'subject') { t.subjectId = v || null; const l = t.lessonId && scGet(t.lessonId); if (l && l.subjectId !== v) t.lessonId = null; }
  else if (f === 'lesson') { if (!v) t.lessonId = null; else { const [lid, date] = v.split('|'), l = scGet(lid); if (l) { t.lessonId = lid; t.due = date; if (!t.subjectId) t.subjectId = l.subjectId; t.slotId = null; } } }
  else if (f === 'room') { if (v.trim()) t.room = v.trim(); else delete t.room; }
  else if (f === 'tags') t.tags = [...new Set(v.split(/[\s,]+/).map(x => x.replace(/^#/, '').toLowerCase()).filter(Boolean))];
  else return;
  save(); refresh();
});
document.addEventListener('keydown', e => {
  const el = e.target;
  if (e.key === 'Enter' && !e.isComposing) {
    if (el.id === 'pcus') { if (pCustom(el.value)) renderMain(); return; }
    if (el.id === 'add' && el.value.trim()) { const t = quickAdd(el.value.trim(), addCtx()); el.value = ''; renderSide(); renderMain(); $('#add').focus(); toast('已添加“' + t.title + '”'); }
    else if (el.classList.contains('kadd') && el.value.trim()) { const sec = el.dataset.sec; quickAdd(el.value.trim(), { listId: U.nav.slice(5), section: sec || null }); renderSide(); renderMain(); const n = $$('.kadd').find(x => x.dataset.sec === sec); if (n) n.focus(); }
    else if (el.classList.contains('tradd') && el.value.trim()) { quickAdd(el.value.trim(), {}); renderSide(); renderMain(); const n = $('.tradd'); if (n) n.focus(); }
    else if (el.classList.contains('caladd') && el.value.trim()) { quickAdd(el.value.trim(), { due: el.dataset.d }); renderSide(); renderMain(); const n = $('.caladd'); if (n) n.focus(); }
    else if (el.classList.contains('qadd') && el.value.trim()) { const i = el.dataset.q; quickAdd(el.value.trim(), U.matrixCtx[i]); renderSide(); renderMain(); $$('.qadd')[i].focus(); }
    else if (el.dataset.md !== undefined) mdEnter(el, e);
    else if (el.id === 'd-subnew' && el.value.trim()) { getT(U.sel).subtasks.push({ id: uid(), title: el.value.trim(), done: false }); save(); renderDetail(); renderMain(); $('#d-subnew').focus(); }
    return;
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  if (el.dataset && el.dataset.md !== undefined) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) { const k = { b: 'bold', i: 'italic', k: 'link' }[e.key.toLowerCase()]; if (k) { e.preventDefault(); mdFormat(k, el); return; } }
    if (e.key === 'Tab') { mdTab(el, e); return; }
  }
  if (e.key === 'Escape') { if (U.nFull && !$('#modal.on') && !$('.bed-pop')) { noteFull(false); return; } if ($('#modal.on')) { const b = $('.mback'); if (b) b.click(); } else if (U.sel) closeDetail(); else document.body.classList.remove('drawer'); return; }
  // Search, the side panels, New task, the palette and the shortcut list are in the shortcut registry now (keys.js), so the person can choose their keys
});

/* ---------- notes editing helpers ---------- */
function mdFormat(kind, ta) {
  ta = ta || $('textarea[data-f="notes"]'); if (!ta) return;
  if (typeof undoMark === 'function') undoMark(ta); // so Ctrl+Z can take this back, with the caret where it was (undo.js)
  let a = ta.selectionStart, b = ta.selectionEnd, v = ta.value;
  const sel = v.slice(a, b);
  const wrap = (l, r, ph) => { const inner = sel || ph; v = v.slice(0, a) + l + inner + r + v.slice(b); a += l.length; b = a + inner.length; };
  // add `pre` to every selected line, or strip it again if all of them already have it (`add` may be a function of the line number)
  const lines = (has, add, strip) => {
    const s0 = v.lastIndexOf('\n', a - 1) + 1; let e0 = v.indexOf('\n', b); if (e0 < 0) e0 = v.length;
    const ls = v.slice(s0, e0).split('\n'), blk = (ls.every(l => has.test(l)) ? ls.map(l => l.replace(strip, '')) : ls.map((l, i) => (typeof add === 'function' ? add(i) : add) + l.replace(strip, ''))).join('\n');
    v = v.slice(0, s0) + blk + v.slice(e0); a = b = s0 + blk.length; // caret after the block, so typing continues the line instead of replacing it
  };
  const insert = (txt, selFrom, selLen) => { const pre = a > 0 && v[a - 1] !== '\n' ? '\n\n' : a > 0 && v[a - 2] !== '\n' && v[a - 1] === '\n' ? '\n' : ''; v = v.slice(0, a) + pre + txt + v.slice(b); a += pre.length + selFrom; b = a + selLen; };
  const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
  if (kind === 'bold') wrap('**', '**', '粗体');
  else if (kind === 'italic') wrap('*', '*', '斜体');
  else if (kind === 'strike') wrap('~~', '~~', '文本');
  else if (kind === 'mark') wrap('==', '==', '文本');
  else if (kind === 'code') { if (sel.includes('\n')) wrap('```\n', '\n```', ''); else wrap('`', '`', '代码'); }
  else if (kind === 'link') { const txt = sel || '链接'; v = v.slice(0, a) + '[' + txt + '](https://)' + v.slice(b); a += txt.length + 3; b = a + 8; }
  else if (kind === 'img') { const txt = sel || '图片说明'; v = v.slice(0, a) + '![' + txt + '](https://)' + v.slice(b); a += txt.length + 4; b = a + 8; }
  else if (kind === 'embed') insert('![](https://)\n', 4, 8);
  else if (kind === 'nembed') insert('![[笔记标题]]\n', 3, 4);
  else if (kind === 'ul') lines(/^\s*[-*+]\s+(?!\[[ xX]\])/, '- ', ITEM);
  else if (kind === 'ol') lines(/^\s*\d+[.)]\s+/, i => `${i + 1}. `, ITEM);
  else if (kind === 'task') lines(/^\s*[-*+]\s+\[[ xX]\]\s/, '- [ ] ', ITEM);
  else if (kind === 'quote') lines(/^>\s?/, '> ', /^>\s?/);
  else if (kind === 'h') lines(/^#{1,6}\s/, '## ', /^#{1,6}\s+/);
  else if (kind === 'hr') insert('---\n', 4, 0);
  else if (kind === 'table') insert('| 列 | 列 |\n|---|---|\n|  |  |\n', 2, 1);
  else if (kind === 'tref') { taskRefInsert(ta); return; }
  else if (kind === 'tgref') { tagRefInsert(ta); return; }
  else if (kind === 'mention') { ctMentionPick(ta); return; } // pick a person from Contacts; @[Name] goes in at the caret
  ta.value = v; ta.setSelectionRange(a, b); ta.focus();
  ta.dispatchEvent(new Event('input', { bubbles: true })); // the editor's own input handler stores the text, so every editor behaves the same
}
// Tab / Shift+Tab indent or outdent list items and selected lines; on an ordinary line Tab keeps its normal job (moving focus)
function mdTab(ta, e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd, s0 = v.lastIndexOf('\n', a - 1) + 1; let e0 = v.indexOf('\n', b); if (e0 < 0) e0 = v.length;
  const ls = v.slice(s0, e0).split('\n');
  if (!(ls.length > 1 || /^\s*(?:[-*+]|\d+[.)])\s/.test(ls[0]))) return;
  e.preventDefault();
  const out = ls.map(l => (e.shiftKey ? l.replace(/^( {1,2}|\t)/, '') : '  ' + l));
  const d0 = out[0].length - ls[0].length, total = out.join('\n').length - (e0 - s0);
  ta.setRangeText(out.join('\n'), s0, e0, 'preserve'); ta.setSelectionRange(Math.max(s0, a + d0), b + total);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}
// Enter at the end of a list item continues the list (an empty item ends it)
function mdEnter(ta, e) {
  if (e.shiftKey || ta.selectionStart !== ta.selectionEnd || (S.settings.notes || {}).autoList === false) return;
  const v = ta.value, p = ta.selectionStart, eol = v.indexOf('\n', p);
  if (eol !== -1 && eol !== p) return;
  const s0 = v.lastIndexOf('\n', p - 1) + 1, m = v.slice(s0, p).match(/^(\s*)([-*+]|(\d+)([.)]))\s+(\[[ xX]\]\s+)?(.*)$/);
  if (!m) return;
  e.preventDefault();
  if (!m[6].trim()) ta.setRangeText('', s0, p, 'end'); // empty item: drop the marker and leave the list
  else ta.setRangeText('\n' + m[1] + (m[3] ? (+m[3] + 1) + m[4] : m[2]) + ' ' + (m[5] ? '[ ] ' : ''), p, p, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ---------- drag & drop (reorder rows, move cards between board columns, matrix boxes) ---------- */
// dropping a task in a matrix box changes its priority / due date to fit the box, and places it before the row it landed on
function matrixDrop(e, quad) {
  const t = getT(U.drag); if (!t) return;
  const qi = +quad.dataset.qi, from = mxOf(t), row = e.target.closest('.task[data-id]'), before = row && row.dataset.id !== t.id ? getT(row.dataset.id) : null;
  if (qi === from && !before && !quad.contains(e.target.closest('.qb'))) return;
  if (qi !== from) { mxMove(t, qi); toast(`已移动到“${MQ[qi].n}”`); sfx('sched'); } else sfx('tick');
  if (S.settings.sort === 'manual') {
    if (before) t.order = (before.order || 0) - 0.5;
    else t.order = Math.max(0, ...S.tasks.filter(x => !x.deleted && x.status === 'open' && x.id !== t.id && mxOf(x) === qi).map(x => x.order || 0)) + 1000;
  }
  save(); fx(rowSel(t.id), 'flash'); refresh();
}
document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.fmt,.rz')) e.preventDefault(); });
document.addEventListener('dragstart', e => {
  if (U.tdrag) { e.preventDefault(); return; } // a touch drag is already under way
  const r = e.target.closest('[data-id][draggable],[data-sid][draggable]'); if (!r) return;
  if (e.target.closest('.rz')) { e.preventDefault(); return; }
  U.drag = r.dataset.sid ? `slot:${r.dataset.sid}:${r.dataset.day}` : r.dataset.id;
  U.dragOff = r.classList.contains('blk') ? zy(e.clientY, r.getBoundingClientRect().top) : 0; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', U.drag); r.classList.add('drag');
});
document.addEventListener('dragend', () => { U.drag = null; $$('.drag,.over').forEach(x => x.classList.remove('drag', 'over')); });
document.addEventListener('dragover', e => {
  if (!U.drag) return;
  const quad = U.page === 'matrix' && e.target.closest('.quad');
  if (quad && getT(U.drag)) { e.preventDefault(); $$('.over').forEach(x => x.classList.remove('over')); quad.classList.add('over'); const r = e.target.closest('.task'); if (r && r.dataset.id !== U.drag) r.classList.add('over'); return; }
  const tgt = e.target.closest('.task[draggable],.col[data-sec],.tt-col,.tt-ad,.nav[data-nav],.gt-t');
  if (tgt) { e.preventDefault(); $$('.over').forEach(x => x.classList.remove('over')); tgt.classList.add('over'); }
});
document.addEventListener('drop', e => {
  if (!U.drag) return;
  const quad = U.page === 'matrix' && e.target.closest('.quad');
  if (quad && getT(U.drag)) { e.preventDefault(); matrixDrop(e, quad); return; }
  const tt = e.target.closest('.tt-col,.tt-ad');
  if (tt) { e.preventDefault(); ttDrop(e, tt); return; }
  const nv = e.target.closest('.nav[data-nav]');
  if (nv && getT(U.drag)) { e.preventDefault(); uiNavDrop(nv); return; }
  const gt = e.target.closest('.gt-t');
  if (gt && getT(U.drag)) { e.preventDefault(); gtDrop(e, gt); return; }
  const col = e.target.closest('.col[data-sec]'), row = e.target.closest('.task[draggable]');
  if (col) { e.preventDefault(); const t = getT(U.drag); t.section = col.dataset.sec || null; save(); renderMain(); }
  else if (row) { e.preventDefault(); reorder(U.drag, row.dataset.id); }
});

// resize a timetable block by its top or bottom edge (slot start / end time, task start / duration), 15-minute steps
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('.rz'); if (!h) return;
  e.preventDefault(); e.stopPropagation();
  const blk = h.parentElement, top = h.dataset.e === 'top', a = +blk.dataset.a, b = +blk.dataset.b, ppm = TT_HH / 60, y0 = e.clientY;
  const col = blk.parentElement, from = col && col.dataset.from ? +col.dataset.from : 0;
  let na = a, nb = b;
  if (h.setPointerCapture) h.setPointerCapture(e.pointerId);
  const mv = ev => {
    const dm = Math.round(zd(ev.clientY - y0) / ppm / 15) * 15;
    if (top) na = Math.max(from, Math.min(b - 15, a + dm)); else nb = Math.max(a + 15, Math.min(1439, b + dm));
    blk.style.top = (na - from) * ppm + 'px'; blk.style.height = Math.max(TT_MINH(), (nb - na) * ppm - 2) + 'px';
  };
  const up = () => {
    h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
    U.suppress = Date.now();
    if (h.dataset.k === 'slot') { const sl = slotById(h.dataset.id); if (sl) { if (top) sl.start = fromMin(na); else sl.end = fromMin(nb); } }
    else { const t = getT(h.dataset.id); if (t) { if (top) t.time = fromMin(na); t.dur = nb - na; } }
    save(); renderMain(); renderSide();
  };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
});

// timetable: drag down an empty column (mouse) to pick a time range, then a small form opens; a plain click or tap adds a one-hour block
document.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'mouse' || e.button > 0 || U.page !== 'timetable') return;
  const col = e.target.closest && e.target.closest('.tt-col'); if (!col || e.target.closest('.blk')) return;
  const rect = col.getBoundingClientRect(), ppm = TT_HH / 60, from = +col.dataset.from, y0 = e.clientY;
  const at = y => Math.max(0, Math.min(1439, from + Math.round(zy(y, rect.top) / ppm / 15) * 15)), a0 = at(y0);
  let on = false, box = null, a = a0, b = a0;
  const mv = ev => {
    if (!on && Math.abs(ev.clientY - y0) < 6) return;
    if (!on) { on = true; box = document.createElement('div'); box.className = 'tt-sel'; col.appendChild(box); document.body.classList.add('ttdrag'); }
    const m = at(ev.clientY); a = Math.min(a0, m); b = Math.max(a0, m); if (b - a < 15) b = Math.min(1439, a + 15);
    box.style.top = (a - from) * ppm + 'px'; box.style.height = (b - a) * ppm + 'px'; box.textContent = `${fromMin(a)} – ${fromMin(b)}`;
  };
  const up = () => {
    document.removeEventListener('pointermove', mv); document.body.classList.remove('ttdrag');
    if (!on) return;
    box.remove(); U.suppress = Date.now(); // the click that follows the drag must not also open the form
    openTTCreate({ date: col.dataset.d, start: fromMin(a), end: fromMin(b) });
  };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up, { once: true });
});
// timetable on a phone: swipe sideways to go to the next / previous day
let swipe = null;
document.addEventListener('touchstart', e => { const sc = e.target.closest && e.target.closest('.tt-scroll'); swipe = sc && e.touches.length === 1 && U.page === 'timetable' && ttView() !== 'week' ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
document.addEventListener('touchend', e => { if (!swipe) return; const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y; swipe = null; if (Math.abs(dx) > 70 && Math.abs(dy) < 45) ttShift(dx < 0 ? 1 : -1); }, { passive: true });

/* ---------- timetable on a touch screen: press and hold, then slide ----------
   Phones have no HTML5 drag-and-drop, so a task or slot is picked up with a half-second press (a short buzz confirms it),
   follows the finger, and is dropped on a day column (to set its time) or the all-day row (to clear it). The grid scrolls by
   itself when the finger nears an edge. A finger that moves before the press is a scroll and does nothing. */
(() => {
  let g = null;
  const SEL = '.blk[data-id],.blk[data-sid],.tt-ad .chip[data-id],.tri[data-id]';
  const zoneAt = (x, y) => { const el = document.elementFromPoint ? document.elementFromPoint(x, y) : null; return el && el.closest ? el.closest('.tt-col,.tt-ad') : null; };
  const finish = () => {
    if (!g) return;
    clearTimeout(g.timer); clearInterval(g.tick); if (g.ghost) g.ghost.remove();
    if (g.el && g.el.classList) g.el.classList.remove('drag');
    document.body.classList.remove('tdrag'); $$('.over').forEach(x => x.classList.remove('over'));
    if (g.on) { U.drag = null; U.tdrag = false; U.suppress = Date.now(); }
    g = null;
  };
  const place = (x, y) => {
    const gh = g.ghost; gh.style.left = Math.round(x / Z.z - g.gw / 2) + 'px'; gh.style.top = Math.round(y / Z.z - (U.dragOff || g.gh / 2)) + 'px'; // the ghost lives in the scaled page
    gh.style.display = 'none'; const z = zoneAt(x, y); gh.style.display = '';
    $$('.over').forEach(el => { if (el !== z) el.classList.remove('over'); }); if (z) z.classList.add('over');
  };
  document.addEventListener('touchstart', e => {
    if (U.page !== 'timetable' || e.touches.length !== 1) return;
    const el = e.target.closest && e.target.closest(SEL); if (!el || e.target.closest('.rz,.chk,button,input,select')) return;
    const t = e.touches[0]; finish(); g = { el, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, on: false };
    g.timer = setTimeout(() => {
      if (!g) return;
      const r = g.el.getBoundingClientRect(); g.on = true; swipe = null;
      U.drag = g.el.dataset.sid ? `slot:${g.el.dataset.sid}:${g.el.dataset.day}` : g.el.dataset.id; U.tdrag = true;
      U.dragOff = g.el.classList.contains('blk') ? zy(g.y0, r.top) : 0;
      g.gw = Math.min(r.width / Z.r, 230); g.gh = Math.min(r.height / Z.r, 90);
      const gh = g.ghost = g.el.cloneNode(true); gh.classList.add('tghost'); gh.removeAttribute('data-act'); gh.removeAttribute('draggable');
      for (const [k, v] of Object.entries({ position: 'fixed', margin: '0', width: g.gw + 'px', height: g.gh + 'px', zIndex: '300', pointerEvents: 'none', right: 'auto', bottom: 'auto' })) gh.style[k] = v;
      document.body.appendChild(gh); g.el.classList.add('drag'); document.body.classList.add('tdrag');
      buzz(18);
      place(g.x, g.y);
      g.tick = setInterval(() => { // scroll the grid while the finger sits near an edge
        const sc = $('.tt-scroll'); if (!sc || !g) return; const b = sc.getBoundingClientRect();
        const gy = zc(g.y), gx = zc(g.x), k = Z.r;
        if (gy < b.top + 80 * k) sc.scrollTop -= 12; else if (gy > b.bottom - 80 * k) sc.scrollTop += 12;
        if (gx < b.left + 36 * k) sc.scrollLeft -= 10; else if (gx > b.right - 36 * k) sc.scrollLeft += 10;
        place(g.x, g.y);
      }, 16);
    }, 480);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return; const t = e.touches[0];
    if (!g.on) { if (Math.hypot(t.clientX - g.x0, t.clientY - g.y0) > 10) finish(); return; } // moved before the press counted: it is a scroll
    e.preventDefault(); g.x = t.clientX; g.y = t.clientY; place(g.x, g.y);
  }, { passive: false });
  document.addEventListener('touchend', e => {
    if (!g) return;
    if (g.on) { const t = e.changedTouches[0], gh = g.ghost; if (gh) gh.style.display = 'none'; const z = zoneAt(t.clientX, t.clientY); if (z) ttDrop({ clientY: t.clientY }, z); }
    finish();
  });
  document.addEventListener('touchcancel', finish);
})();

/* ---------- startup ----------
   Everything that needs the data runs in appStart(): straight away, or (when the data is encrypted) right after the unlock, so nothing
   is drawn, scheduled or synced from the empty stand-in that is shown while locked. appResume() picks the screen up again after a re-lock. */
let APP_STARTED = false;
function appStart() {
  APP_STARTED = true;
  logI('app', WIDGET ? '小部件窗口已启动' : '已启动', { version: APP_VERSION, platform: lgPlatform(), tasks: S.tasks.length, notes: S.notes.length, encrypted: !!(Vault.cfg && Vault.cfg.scopes && (Vault.cfg.scopes.local || Vault.cfg.scopes.sync)) }); // counts only, never what is in them
  if (!WIDGET) homeApply();
  motionApply(); a11yApply();
  applyTheme();
  applyScale(null, { quiet: true });
  bgApply();
  uiInit();
  render();
  const startAfterFirstPaint = () => {
    mqStart();
    checkReminders(); setTimeout(csoundLoad, 1200); // the reminder sound the person chose is decoded ahead of time
    setInterval(checkReminders, 20000);
    skHintsStart();
    setInterval(clockPaint, 1000); setInterval(editedSweep, 20000); setTimeout(filesGC, 25000);
    setTimeout(() => snapSave(), 8000); setInterval(() => snapSave(), 30 * 60000); // one automatic local backup a day
    if (!WIDGET) setTimeout(integrityAuto, 60000); // the daily data check (quiet unless something needs a look)
    // keep the timetable's "now" line moving (not while typing, in a dialog, or mid-drag)
    setInterval(() => { if (!Vault.locked && U.page === 'timetable' && !U.drag && !$('#modal.on') && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) renderMain(); }, 60000);
    if (S.settings.pomo.faceDown) { try { if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function') fdEnable(); else if (typeof DeviceOrientationEvent !== 'undefined') { window.addEventListener('deviceorientation', fdHandler); FD.on = true; } } catch (e) { /* no sensor */ } }
    // 0.12.0: where the OS has a secure store, the sync and cloud logins come from it BEFORE the first sync; logins still in OpenTick's own storage are moved into it
    if (!WIDGET && typeof secretInit === 'function') secretInit().then(async () => { if (!secretOs()) return; if (syncOsMarked()) await syncOsLoad(); if (typeof cloudSecretsLoad === 'function') await cloudSecretsLoad(); saveSyncCfg(); }).catch(() => { /* the logins stay where they were */ }).then(() => startSync());
    else startSync();
    if (!WIDGET) setTimeout(() => { try { tzWatch(); } catch (e) { /* later */ } }, 600); // did the device change zone while OpenTick was closed?
    if (!WIDGET) updStart(); // does nothing unless the person turned the update check on
    if (!WIDGET && typeof ciStart === 'function') ciStart(); // a timer, only when a calendar was switched on (Settings → Widgets & integrations → Calendars)
    if (!WIDGET && typeof nfBoot === 'function') nfBoot(); // sends what could not be sent last time (only if notifications are on)
    if (!WIDGET && typeof backupStart === 'function') backupStart(); // does nothing unless the person chose where backups go (Settings → Backups)
    if (!WIDGET) { setTimeout(widgetPull, 900); window.addEventListener('focus', widgetPull); widgetPush(); bgStart(); }
  };
  // Give Android/WebView a chance to display the first screen before starting background work.
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(startAfterFirstPaint, 0));
  else setTimeout(startAfterFirstPaint, 0);
}
// the data is open again (unlocked after a lock, or switched to another vault): show it, and bring the reminders and sync back
function appResume() {
  if (!WIDGET) homeApply();
  motionApply(); a11yApply(); applyTheme(); applyScale(null, { quiet: true }); bgApply(); uiApply(); clockPaint(); paintDock();
  render(); checkReminders(); csoundLoad(true); widgetPush(true); bgSync(true);
  if (Sync.on) setTimeout(() => syncNow(), 400);
  if (!WIDGET && typeof backupTick === 'function') setTimeout(backupTick, 3000); // a backup that waited for the unlock
}
// a change made in another window of the app (a mini widget, a second tab) arrives through storage; encrypted data is opened first
async function storageReload() {
  try {
    if (Vault.cfg && Vault.cfg.scopes.local) { if (Vault.locked || !Vault.key) return; S = migrate(await vaultLoadLocal()); }
    else S = load();
    initSeen(); applyTheme(); render();
  } catch (e) { /* the other window is mid-write: the next change brings us up to date */ }
}
window.addEventListener('storage', e => {
  if (e.key === WCMD && e.newValue) { wgRunCommand(e.newValue); return; }
  if (Vault.locked) return;
  if (e.key === VAULT_ENC && e.newValue) storageReload();
  else if (e.key === KEY && !(Vault.cfg && Vault.cfg.scopes.local)) storageReload();
});
window.addEventListener('pagehide', flush);
widgetWire();
watchWire();
exWire(); // leaving never skips a sync (exitsync.js)
document.addEventListener('visibilitychange', () => { if (Vault.locked) return; if (document.hidden) widgetPush(true); else widgetPull(); if (!document.hidden) { wlSync(); checkReminders(); if (!document.activeElement || !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) render(); } });
vaultStart(appStart); // no encryption: straight in. Encrypted: the lock screen first (or a quiet unlock), then appStart().
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.__TAURI__) navigator.serviceWorker.register('sw.js').catch(() => {});

/* timetable blocks are real controls: Enter / Space opens one, and a changed window (rotation, split screen, resizing) refits the hours */
document.addEventListener('keydown', e => {
  const b = e.target && e.target.classList && e.target.classList.contains('blk') ? e.target : null;
  if (b && (e.key === 'Enter' || e.key === ' ') && !$('#modal.on')) { e.preventDefault(); b.click(); }
});
{
  let rt = 0, lastW = window.innerWidth, lastH = window.innerHeight;
  const refit = () => { clearTimeout(rt); rt = setTimeout(() => { if (window.innerWidth === lastW && window.innerHeight === lastH) return; lastW = window.innerWidth; lastH = window.innerHeight; if (U.page === 'timetable' && !$('#modal.on')) { U.ttAvail = null; renderMain(); } }, 160); };
  window.addEventListener('resize', refit); window.addEventListener('orientationchange', refit);
}

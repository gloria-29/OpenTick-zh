/* OpenTick custom sections: a person (or a pack from someone else) makes a new section with its own fields, and it sits in the sidebar and the
   tab bar next to the built-in ones: reading lists, recipes, expenses, gift ideas, anything that is a list of things with details.
   Two synced collections (merged by newest edit, tombstoned on delete, encrypted with everything else):
     S.csections  { id 'x-…', name, icon, color, title (what the name field is called), fields [{ id, name, type, opts, … }], view 'list' | 'cards' | 'table',
                    checkable (each entry has a tick box), sort { f, dir }, group (a select field's id), pack (the pack it came from),
                    fgroups [{ id, name, desc }] (groups of fields), tpls [templates for a new entry], created, u }
     S.centries   { id, sid (the section), title, vals { fieldId: value }, notes (Markdown), done, contactIds, created, u }
   Field types: text · note (long text) · number · date · check · select (opts) · rating (1-5) · url · tags · multiselect (several opts) · calculated (a formula).
   A field can also carry rules and looks (description, placeholder, default, required, limits, format, group, shown-when): xfields.js.
   A section is data only: it cannot run anything. That is what makes sharing one safe (packs.js). Its id is its one page, so the existing
   navigation (ui.js: secsAll / navKeys) lists it, orders it, pins and hides it like any other section.
   The normalisers are function declarations on purpose: migrate() calls them while core.js is still loading, so they only use function declarations. */
function xsStr(v, n) { return String(v == null ? '' : v).trim().slice(0, n); }
function xsFid() { return 'f' + Math.random().toString(36).slice(2, 7); }
function xsNormalise(s) {
  s.name = xsStr(s.name, 40) || '分区'; s.icon = typeof s.icon === 'string' ? s.icon.slice(0, 40) : ''; s.color = typeof s.color === 'string' && s.color ? s.color.slice(0, 20) : '#4772fa';
  s.title = xsStr(s.title, 30) || '名称';
  const seen = {}, types = ['text', 'note', 'number', 'date', 'check', 'select', 'rating', 'url', 'tags', 'multiselect', 'calculated', 'reference'];
  const raw = (Array.isArray(s.fields) ? s.fields : []).filter(f => f && typeof f === 'object').slice(0, 24);
  s.fields = raw.map(f => {
    let id = /^[\w-]{1,24}$/.test(f.id || '') ? f.id : xsFid(); while (seen[id]) id = xsFid(); seen[id] = 1;
    const type = types.includes(f.type) ? f.type : 'text', o = { id, name: xsStr(f.name, 40) || '字段', type };
    if (type === 'select' || type === 'multiselect') o.opts = [...new Set((Array.isArray(f.opts) ? f.opts : []).map(x => xsStr(x, 40)).filter(Boolean))].slice(0, 30);
    if (type === 'calculated') o.formula = xfdFormula(f.formula);
    if (type === 'reference') o.ref = saRefCfg(f.ref, s.id); // which section it points at, one record or several (secaccess.js, secref.js)
    if (typeof f.pk === 'string' && /^[\w-]{1,24}$/.test(f.pk)) o.pk = f.pk; // the pack's key for this field: how an update finds it again (packupd.js)
    return Object.assign(o, xfdExtras(f, type, o.opts));
  });
  const fgs = xfdGroups(s.fgroups), ids = s.fields.map(f => f.id);
  raw.forEach((r, i) => { const f = s.fields[i]; if (typeof r.fg === 'string' && fgs.some(g => g.id === r.fg)) f.fg = r.fg; const w = xfdCond(r.when, ids.filter(x => x !== f.id), 0); if (w) f.when = w; });
  xfdBreakLoops(s.fields); if (fgs.length) s.fgroups = fgs; else delete s.fgroups;
  const tps = xfdTemplates(s.tpls, s.fields); if (tps.length) s.tpls = tps; else delete s.tpls;
  s.view = ['list', 'cards', 'table', 'board'].includes(s.view) ? s.view : 'list'; s.checkable = !!s.checkable;
  const so = s.sort && typeof s.sort === 'object' ? s.sort : {}; s.sort = { f: typeof so.f === 'string' && so.f ? so.f.slice(0, 24) : 'created', dir: so.dir === 'asc' ? 'asc' : 'desc' };
  s.group = typeof s.group === 'string' && s.fields.some(f => f.id === s.group && (f.type === 'select' || f.type === 'check')) ? s.group : '';
  s.actions = pkaKeepActions(s.actions); s.related = pkaKeepRelated(s.related); if (!s.actions.length) delete s.actions; if (!s.related.length) delete s.related; // what a pack's section may do (packapi.js)
  s.sync = pksyKeep(s.sync, s); s.syx = pksyKeepSeen(s.syx, s.sync); if (!s.sync.length) { delete s.sync; delete s.syx; } // keep in step (packsync.js)
  s.reminders = pkrKeepDefs(s.reminders); if (!s.reminders.length) delete s.reminders; // the reminders it declares (packrem.js)
  if (typeof pkuNormSection === 'function') pkuNormSection(s); // pk, pkd and the pack's own look (packupd.js, packui.js)
  if (s.view === 'board' && !(s.ui && s.ui.board)) s.view = 'list'; // (a Board needs the pack's board field)
  s.pack = typeof s.pack === 'string' ? s.pack.slice(0, 60) : ''; s.packId = typeof s.packId === 'string' && /^[a-z0-9-]{1,40}$/.test(s.packId) ? s.packId : ''; s.packVer = typeof s.packVer === 'string' ? s.packVer.slice(0, 20) : ''; s.created = s.created || Date.now();
  return s;
}
function xeNormalise(e) {
  e.sid = typeof e.sid === 'string' ? e.sid : ''; e.title = xsStr(e.title, 200); e.notes = typeof e.notes === 'string' ? e.notes.slice(0, 20000) : '';
  const v = e.vals && typeof e.vals === 'object' && !Array.isArray(e.vals) ? e.vals : {}, out = {};
  for (const k of Object.keys(v).slice(0, 40)) { const x = v[k]; if (typeof x === 'string') out[k] = x.slice(0, 5000); else if (typeof x === 'number' && isFinite(x)) out[k] = x; else if (typeof x === 'boolean') out[k] = x; else if (Array.isArray(x)) out[k] = x.map(y => (saRefParse(y) || /^@[\w-]{1,40}(\/[\w-]{1,40})?$/.test(y) ? y : xsStr(y, 40))).filter(Boolean).slice(0, 30); } // (a list of record references keeps its whole text: secaccess.js)
  if (typeof e.pk === 'string' && /^[\w-]{1,40}$/.test(e.pk)) e.pk = e.pk; else delete e.pk; // the pack's key for this entry (packupd.js)
  e.vals = out; e.done = !!e.done; e.contactIds = ctIds(e.contactIds); e.created = e.created || Date.now();
  e.links = (Array.isArray(e.links) ? e.links : []).filter(l => l && typeof l.t === 'string' && saRefParse(l.t + '/x') && typeof l.id === 'string' && l.id.length <= 60).map(l => ({ t: l.t, id: l.id })).slice(0, 20); // links to tasks / notes (what "pack-linked" means: packapi.js)
  if (!e.links.length) delete e.links;
  return e;
}

const XS_TYPES = [['text', '文本', '一行短文字'], ['note', '长文本', '多行文字'], ['number', '数字', '金额、数量、价格'], ['date', '日期', '某一天'], ['check', '勾选框', '是或否'], ['select', '单选', '从自定义选项中选一个'], ['multiselect', '多选', '从自定义选项中任意选'], ['rating', '评分', '一到五星'], ['url', '链接', '网址'], ['tags', '标签', '多个词'], ['reference', '引用', '指向另一分区中的记录'], ['calculated', '计算字段', '由其他字段算出']];
const csecEntries = () => S.csections.filter(s => !pksHidden(s)).map(s => [s.id, s.name, s.icon || 'layers', [s.id]]); // what ui.js adds to SECTIONS (a switched-off pack's sections are put away: packstate.js)
const csecOn = page => S.csections.some(s => s.id === page && !pksHidden(s));
const xsById = id => S.csections.find(s => s.id === id) || null;
const xsEntries = s => S.centries.filter(e => e.sid === s.id);
const xsEntryById = id => S.centries.find(e => e.id === id) || null;
const xsField = (s, id) => s.fields.find(f => f.id === id) || null;

/* ---------- templates: the quick way to start ---------- */
const XS_TEMPLATES = [
  { id: 'blank', name: '空白', icon: 'layers', color: '#4772fa', desc: '从零开始，添加你想要的字段。', title: '名称', fields: [] },
  { id: 'reading', name: '阅读清单', icon: 'book-open', color: '#8e5cf7', desc: '书籍和文章，带状态与评分。', title: '标题', view: 'cards', group: '状态', fields: [{ name: '作者', type: 'text' }, { name: '状态', type: 'select', opts: ['待读', '在读', '已读完'] }, { name: '评分', type: 'rating' }, { name: '链接', type: 'url' }] },
  { id: 'watch', name: '观影清单', icon: 'film', color: '#e5484d', desc: '想看的电影和剧集，以及你的评价。', title: '标题', view: 'list', checkable: true, fields: [{ name: '类型', type: 'select', opts: ['电影', '剧集', '纪录片'] }, { name: '在哪看', type: 'text' }, { name: '评分', type: 'rating' }] },
  { id: 'gifts', name: '礼物想法', icon: 'gift', color: '#e255a1', desc: '送给谁、多少钱、买了没有。', title: '想法', view: 'table', fields: [{ name: '送给', type: 'text' }, { name: '价格', type: 'number' }, { name: '链接', type: 'url' }, { name: '已购买', type: 'check' }] },
  { id: 'recipes', name: '食谱', icon: 'utensils', color: '#f4a62a', desc: '要做的菜，带耗时、份量和出处。', title: '菜名', view: 'cards', fields: [{ name: '分钟', type: 'number' }, { name: '份量', type: 'number' }, { name: '出处', type: 'url' }, { name: '食材', type: 'note' }] },
  { id: 'expenses', name: '支出', icon: 'wallet', color: '#34b36b', desc: '花掉的钱，按日期和类别记录。', title: '用途', view: 'table', sort: { f: '日期', dir: 'desc' }, fields: [{ name: '金额', type: 'number' }, { name: '日期', type: 'date' }, { name: '类别', type: 'select', opts: ['餐饮', '出行', '账单', '娱乐', '其他'] }] },
  { id: 'workouts', name: '运动记录', icon: 'dumbbell', color: '#12a9c7', desc: '每次运动的时长和感受。', title: '运动', view: 'list', sort: { f: '日期', dir: 'desc' }, fields: [{ name: '日期', type: 'date' }, { name: '类型', type: 'select', opts: ['跑步', '健身房', '游泳', '散步', '瑜伽'] }, { name: '分钟', type: 'number' }, { name: '感受', type: 'rating' }] },
  { id: 'places', name: '想去的地方', icon: 'map', color: '#458588', desc: '将来想去的地方，去过就勾掉。', title: '地点', view: 'list', checkable: true, fields: [{ name: '在哪', type: 'text' }, { name: '链接', type: 'url' }] },
];
// a template (or a pack's section) as a section record: field names stand in for ids until here, so group and sort can name a field
function xsFromTemplate(t) {
  const fields = (t.fields || []).map(f => ({ ...f, id: xsFid() })), byName = n => (fields.find(f => f.name === n) || {}).id || '';
  return xsNormalise({ id: 'x-' + uid(), name: t.id === 'blank' ? '我的分区' : t.name, icon: t.icon, color: t.color, title: t.title, fields, view: t.view || 'list', checkable: !!t.checkable, group: t.group ? byName(t.group) : '', sort: t.sort && t.sort.f && t.sort.f !== 'created' && t.sort.f !== 'title' ? { f: byName(t.sort.f), dir: t.sort.dir } : t.sort || {}, created: Date.now() });
}

/* ---------- values ---------- */
const xsStars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
const xsHost = u => { try { return new URL(/^[a-z]+:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
// a note as one line of plain text (for a card): Markdown marks and @[mention] brackets are taken out
const xsNoteLine = t => String(t || '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/@\[([^\]]+)\]/g, '@$1').replace(/[*_`~>#]+/g, '').replace(/\s+/g, ' ').trim();
const xsHref = u => { const x = /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u; return /^https?:\/\//i.test(x) ? x : ''; };
function xsShow(f, v, live) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
  if (f.type === 'reference') return srefShow(v, live); // the records' titles as they are now; clickable only where it is not inside a button (secref.js)
  if (f.type === 'check') return v ? `<span class="xs-ok">${ic('check', 14)}</span>` : '';
  if (f.type === 'rating') return `<span class="xs-st" role="img" aria-label="5 星中的 ${+v} 星">${xsStars(Math.max(0, Math.min(5, +v || 0)))}</span>`;
  if (f.type === 'date') return /^\d{4}-\d\d-\d\d$/.test(v) ? esc(xfdText(f, v)) : esc(v);
  if (f.type === 'url') { const h = xsHref(String(v)); return h ? `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(xsHost(String(v)))}</a>` : esc(v); }
  if (f.type === 'select') return `<span class="xs-chip">${esc(v)}</span>`;
  if (f.type === 'multiselect') return (Array.isArray(v) ? v : []).map(g => `<span class="xs-chip">${esc(g)}</span>`).join(' ');
  if (f.type === 'tags') return (Array.isArray(v) ? v : []).map(g => `<span class="tag">#${esc(g)}</span>`).join(' ');
  if (f.type === 'number' || f.type === 'calculated') {
    const txt = xfdText(f, v), bar = xfdBar(f, typeof v === 'number' ? v : xfdNum(v)); if (!txt) return '';
    return bar === null ? esc(txt) : `<span class="xs-pb" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(bar)}" aria-label="${esc(f.name)}"><i style="width:${bar.toFixed(1)}%"></i></span> ${esc(txt)}`;
  }
  if (f.type === 'note') return esc(String(v).replace(/\s+/g, ' ').slice(0, 140));
  return esc(v);
}
// one cell of an entry as the screen shows it: what the field is worth now (hidden: nothing; calculated: the result, or a flag when its formula does not work)
function xsCell(s, e, f, st, live) {
  if (f.type === 'calculated') { const c = st && st.calc[f.id]; if (c && c.err && st.vis[f.id]) return `<span class="xs-cerr" title="${esc(c.err)}" aria-label="公式有问题：${esc(c.err)}">${ic('alert', 13)}</span>`; }
  return xsShow(f, xfdShown(s, e, f, st), live);
}
const xsPlain = (f, v) => (f.type === 'check' ? (v ? '是' : '') : f.type === 'reference' ? xfdText(f, v) : Array.isArray(v) ? v.join(' ') : v == null ? '' : String(v));
// compare two entries on a field (empty values always sort last). `val(e, id)` reads a field the way the screen sees it (a calculated field, a hidden one).
function xsCmp(s, a, b, val) {
  const k = s.sort.f, dir = s.sort.dir === 'asc' ? 1 : -1, rd = val || ((e, id) => e.vals[id]);
  let x, y, empty;
  if (k === 'created') { x = a.created; y = b.created; } else if (k === 'title') { x = a.title.toLowerCase(); y = b.title.toLowerCase(); } else {
    const f = xsField(s, k); if (!f) return 0; x = rd(a, k); y = rd(b, k); empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
    if (empty(x) !== empty(y)) return empty(x) ? 1 : -1; if (empty(x)) return 0;
    if (f.type === 'select') { x = f.opts.indexOf(x); y = f.opts.indexOf(y); } else if (f.type === 'check') { x = x ? 1 : 0; y = y ? 1 : 0; } else if (f.type === 'reference') { x = xfdText(f, x).toLowerCase(); y = xfdText(f, y).toLowerCase(); } else if (Array.isArray(x)) { x = x.join(' '); y = (Array.isArray(y) ? y : [y]).join(' '); } else if (typeof x === 'string') { x = x.toLowerCase(); y = String(y).toLowerCase(); }
  }
  return x < y ? -dir : x > y ? dir : 0;
}
// one entry's values as the screen sees them, worked out once per entry for a sort or a search
function xsViewVals(s, l) { const m = new Map(), adv = xfdAdvanced(s); for (const e of l) { const st = adv ? xfdState(s, e.vals) : null; m.set(e, st); } return m; }
function xsVisible(s) {
  const q = ((U.xsQ || {})[s.id] || '').trim().toLowerCase(), adv = xfdAdvanced(s);
  let l = xsEntries(s); if (q) l = l.filter(e => (e.title + ' ' + e.notes + ' ' + xfdSearchText(s, e) + ' ' + ctOf(e).map(c => c.name).join(' ')).toLowerCase().includes(q));
  if ((U.xsAttn || {})[s.id]) l = l.filter(e => xfdProblems(s, e.vals).length);
  const sts = adv ? xsViewVals(s, l) : null, f = xsField(s, s.sort.f), val = sts && f ? (e, id) => xfdShown(s, e, f, sts.get(e)) : null;
  return l.sort((a, b) => (s.checkable && a.done !== b.done ? (a.done ? 1 : -1) : 0) || xsCmp(s, a, b, val) || a.created - b.created);
}
// how many entries break their section's rules (a required field left empty, a value out of range): shown as a flag, never changed
function xsAttention(s) { return xsEntries(s).filter(e => xfdProblems(s, e.vals).length).length; }

/* ---------- the page ---------- */
const xsPeople = e => { const ps = ctOf(e); return ps.length ? `<span class="xs-pp">${ps.slice(0, 3).map(c => `<span title="${esc(c.name)}">${ctAvatar(c, 18)}</span>`).join('')}${ps.length > 3 ? `<small>+${ps.length - 3}</small>` : ''}</span>` : ''; };
const xsFlag = (s, e, st) => { const p = xfdProblems(s, e.vals, st || undefined); return p.length ? `<span class="xs-warn" title="${esc(p.slice(0, 3).map(x => x.msg).join(' '))}" role="img" aria-label="需要注意：${esc(p.slice(0, 3).map(x => x.msg).join(' '))}">${ic('alert', 14)}</span>` : ''; };
const xsView = s => (typeof pkuView === 'function' ? pkuView(s) : s.view); // the view in use (a pack may offer only some)
function xsEntryHtml(s, e, board) {
  const tick = s.checkable ? `<button type="button" class="chk${e.done ? ' on' : ''}" data-act="xsdone" data-id="${esc(e.id)}" aria-label="${e.done ? '标为未完成' : '标为已完成'}" aria-pressed="${!!e.done}">${e.done ? ic('check', 13) : ''}</button>` : '';
  const st = xfdStateOf(s, e), flag = xfdRules(s) ? xsFlag(s, e, st) : '', vals = s.fields.map(f => [f, xsCell(s, e, f, st)]).filter(x => x[1]);
  if (typeof pkuCard === 'function' && s.ui && (board || (xsView(s) === 'cards' && s.ui.card))) return pkuCard(s, e, tick, flag, board); // the pack's own card (packui.js)
  if (xsView(s) === 'cards') return `<article class="xs-card${e.done ? ' fin' : ''}" style="--c:${esc(s.color)}" data-eid="${esc(e.id)}"><div class="xs-ch">${tick}<button type="button" class="xs-t" data-act="xsedit" data-id="${esc(e.id)}"><b>${esc(e.title || '无标题')}</b></button>${flag}${xsPeople(e)}</div>${vals.length ? `<dl class="xs-dl">${vals.map(([f, h]) => `<div><dt>${esc(f.name)}</dt><dd>${f.type === 'reference' ? xsCell(s, e, f, st, true) : h}</dd></div>`).join('')}</dl>` : ''}${e.notes ? `<p class="xs-n">${esc(xsNoteLine(e.notes).slice(0, 160))}</p>` : ''}</article>`;
  return `<div class="xs-row${e.done ? ' fin' : ''}" data-eid="${esc(e.id)}">${tick}<button type="button" class="xs-t" data-act="xsedit" data-id="${esc(e.id)}"><b>${esc(e.title || '无标题')}</b><span class="xs-v">${vals.slice(0, 4).map(([f, h]) => `<span title="${esc(f.name)}">${h}</span>`).join('')}</span></button>${flag}${xsPeople(e)}</div>`;
}
function xsTableHtml(s, l) {
  const rules = xfdRules(s);
  return `<div class="xs-tw"><table class="xs-tb"><thead><tr>${s.checkable ? '<th class="xs-c"></th>' : ''}<th>${esc(s.title)}</th>${s.fields.map(f => `<th>${esc(f.name)}</th>`).join('')}<th class="xs-c"></th></tr></thead><tbody>${l.map(e => { const st = xfdStateOf(s, e); return `<tr class="${e.done ? 'fin' : ''}" data-eid="${esc(e.id)}">${s.checkable ? `<td class="xs-c"><button type="button" class="chk${e.done ? ' on' : ''}" data-act="xsdone" data-id="${esc(e.id)}" aria-label="${e.done ? '标为未完成' : '标为已完成'}" aria-pressed="${!!e.done}">${e.done ? ic('check', 13) : ''}</button></td>` : ''}<td><button type="button" class="xs-t" data-act="xsedit" data-id="${esc(e.id)}"><b>${esc(e.title || '无标题')}</b></button>${rules ? xsFlag(s, e, st) : ''}</td>${s.fields.map(f => `<td>${xsCell(s, e, f, st, true)}</td>`).join('')}<td class="xs-c">${xsPeople(e)}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function xsBodyHtml(s) {
  const l = xsVisible(s), all = xsEntries(s).length, v = xsView(s), top = all && typeof pkuSummary === 'function' ? pkuSummary(s) : '';
  if (!l.length) return `${top}<div class="empty">${iconAny(s.icon, 40, 'layers')}<p>${(U.xsAttn || {})[s.id] ? '没有需要处理的内容了。' : all ? '没有符合此搜索的内容。' : s.ui && s.ui.empty ? esc(s.ui.empty) : `${esc(s.name)} 中尚无内容。`}</p>${all ? '' : `<button class="btn pri" data-act="xsadd">${ic('plus', 15)} 添加第一条</button>`}</div>`;
  const wrap = a => (v === 'table' ? xsTableHtml(s, a) : `<div class="${v === 'cards' ? 'xs-grid' : 'xs-list'}">${a.map(e => xsEntryHtml(s, e)).join('')}</div>`), g = xsField(s, s.group);
  if (v === 'board') return top + pkuBoard(s, l); // one column per choice (packui.js)
  if (!g) return top + wrap(l);
  const keys = g.type === 'check' ? [true, false] : [...g.opts, ''], lab = k => (g.type === 'check' ? (k ? g.name : '非' + g.name) : k || '无' + g.name);
  const gv = xfdAdvanced(s) ? e => xfdShown(s, e, g, xfdState(s, e.vals)) : e => e.vals[g.id], mine = l.map(e => [e, gv(e)]);
  return top + keys.map(k => { const part = mine.filter(([, v]) => (g.type === 'check' ? !!v === k : (v || '') === k)).map(x => x[0]); return part.length ? `<h3 class="hh xs-h">${esc(lab(k))}<span class="fcnt">${part.length}</span></h3>${wrap(part)}` : ''; }).join('');
}
function renderCustomSection() {
  const s = xsById(U.page); if (!s) { U.page = 'tasks'; renderMain(); return; }
  const views = typeof pkuViews === 'function' ? pkuViews(s) : [['list', '列表', 'list'], ['cards', '卡片', 'grid'], ['table', '表格', 'table']], cur = xsView(s), sorts = [['created', '最近添加'], ['title', s.title], ...s.fields.filter(f => f.type !== 'note').map(f => [f.id, f.name])];
  const groups = [['', '不分组'], ...s.fields.filter(f => f.type === 'select' || f.type === 'check').map(f => [f.id, '按' + f.name + '分组'])];
  const bad = xfdRules(s) ? xsAttention(s) : 0, attnOn = !!(U.xsAttn || {})[s.id], attn = bad || attnOn ? `<button type="button" class="btn sm xs-attn${attnOn ? ' on' : ''}" data-act="xsattn" aria-pressed="${attnOn}">${ic('alert', 14)} ${bad} 项需要注意</button>` : '';
  const tools = (views.length > 1 ? `<div class="seg" role="group" aria-label="视图">${views.map(([k, n, i]) => `<button type="button" class="${cur === k ? 'on' : ''}" data-act="xsview" data-v="${k}" title="${n}" aria-label="${n}" aria-pressed="${cur === k}">${ic(i, 15)}</button>`).join('')}</div>` : '')
    + `<select data-xsf="sort" title="排序方式" aria-label="排序方式">${opts(sorts, s.sort.f)}</select><button class="ib" data-act="xsdir" title="${s.sort.dir === 'asc' ? '升序' : '降序'}" aria-label="反转顺序">${ic(s.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down', 16)}</button>`
    + `<button class="ib" data-act="xsset" title="编辑此分区" aria-label="编辑此分区">${ic('sliders', 18)}</button><button class="btn pri" data-act="xsadd">${ic('plus', 16)}<span class="hide-m"> 添加</span></button>`;
  $('#main').innerHTML = topHtml(esc(s.name), tools)
    + `<div class="body xs-body"${typeof pkuLookAttr === 'function' ? pkuLookAttr(s) : ''}>${typeof pkuHeader === 'function' ? pkuHeader(s) : ''}${typeof pksyBar === 'function' ? pksyBar(s) : ''}<div class="pe-filters"><div class="search hs">${ic('search', 16)}<input id="xs-q" placeholder="搜索${esc(s.name)}" autocomplete="off" value="${esc((U.xsQ || {})[s.id] || '')}"></div>${groups.length > 1 ? `<select data-xsf="group" aria-label="分组">${opts(groups, s.group)}</select>` : ''}${attn}</div><div id="xs-list">${xsBodyHtml(s)}</div></div>`;
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'xs-q') { const s = xsById(U.page); if (!s) return; (U.xsQ = U.xsQ || {})[s.id] = e.target.value; const l = $('#xs-list'); if (l) l.innerHTML = xsBodyHtml(s); } });
document.addEventListener('change', e => {
  const el = e.target; if (!el || !el.dataset || el.dataset.xsf === undefined) return; const s = xsById(U.page); if (!s) return;
  if (el.dataset.xsf === 'sort') s.sort = { ...s.sort, f: el.value }; else if (el.dataset.xsf === 'group') s.group = el.value;
  save(); renderMain();
});

/* ---------- an entry ---------- */
function xsReadEntry(m, s, st) {
  st.title = $('[data-k=title]', m).value; st.notes = $('[data-k=notes]', m).value; st.vals = xfuReadVals(m, s);
  st.contactIds = $$('[data-cp]:checked', m).map(x => x.dataset.cp); st.done = $('[data-k=done]', m) ? $('[data-k=done]', m).checked : st.done;
  return st;
}
function xsEditEntry(s, e, preset = {}) {
  const isNew = !e, st = JSON.parse(JSON.stringify(e || xeNormalise({ id: uid(), sid: s.id, title: '', ...preset, vals: { ...xfdStart(s), ...(preset.vals || {}) } }))); let ctl = null;
  const people = S.contacts.length ? `<details class="pe-pp"${st.contactIds.length ? ' open' : ''}><summary>${ic('contact', 14)} 相关人员${st.contactIds.length ? ` <span class="fcnt">${st.contactIds.length}</span>` : ''}</summary><div class="pe-pl">${S.contacts.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => `<label class="chkl"><input type="checkbox" data-cp="${esc(c.id)}"${st.contactIds.includes(c.id) ? ' checked' : ''}> ${ctAvatar(c, 18)} ${esc(c.name)}</label>`).join('')}</div></details>` : '';
  openModal(`<h3>${isNew ? '新建条目' : '编辑条目'} · ${esc(s.name)}</h3><div class="form one xs-form">${xfuTemplatePicker(s)}<div id="xs-core" class="xs-core">${xfuCoreHtml(s, st)}</div>${people}${isNew || typeof pkpEntryBlock !== 'function' ? '' : pkpEntryBlock(s, e)}${isNew || !s.packId || typeof pkrEntryBlock !== 'function' ? '' : pkrEntryBlock(s, e)}</div><div class="mact">${isNew ? '' : '<button type="button" class="danger" data-m="del">删除</button>'}<span class="sp"></span><button type="button" data-m="no">取消</button><button type="button" class="pri" data-m="save">${isNew ? '添加' : '保存'}</button></div>`, m => {
    const first = $('[data-k=title]', m); if (first && !narrow(700)) first.focus();
    ctl = xfuInit(m, s, st); // live fields: what is shown, what the formulas give, what is wrong (xfform.js)
    if (!isNew && s.packId && typeof pkrEntryChange === 'function') m.onchange = e2 => { pkrEntryChange(e2, m, s, e); }; // reminders of this entry (packrem.js)
    m.onkeydown = e2 => { if (e2.key === 'Enter' && e2.target.tagName === 'INPUT' && e2.target.type !== 'checkbox' && e2.target.type !== 'date' && e2.target.type !== 'time' && !e2.target.hasAttribute('data-tf') && e2.target.type !== 'search' && !e2.target.hasAttribute('data-pkran')) { e2.preventDefault(); $('[data-m=save]', m).click(); } };
    m.onclick = async e2 => {
      if (!isNew && typeof pkpEntryClick === 'function' && pkpEntryClick(e2, m, s, st, e)) return; // a pack's action buttons, related panel and link picker (packpermui.js)
      if (!isNew && s.packId && typeof pkrEntryClick === 'function' && pkrEntryClick(e2, m, s, e)) return; // its reminders (packrem.js)
      const star = e2.target.closest('[data-star]'); if (star) { const r = star.closest('[data-xr]'), n = +star.dataset.star; r.dataset.v = n; $$('[data-star]', r).forEach(b => { const i = +b.dataset.star; if (i) { b.classList.toggle('on', i <= n); b.setAttribute('aria-checked', String(i === n)); } }); return; }
      const b = e2.target.closest('[data-m]'); if (!b) { if (e2.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'no') closeModal();
      else if (b.dataset.m === 'del') { if (await askConfirm('删除此条目？' + (srefIncoming('sec:' + s.id, e.id) ? `另有 ${srefIncoming('sec:' + s.id, e.id)} 处引用指向它，删除后将显示为“已删除的条目”。` : ''))) { S.centries = S.centries.filter(x => x !== e); save(); closeModal(); sfx('undo'); renderMain(); } }
      else if (b.dataset.m === 'save') {
        xsReadEntry(m, s, st); if (!st.title.trim() && !s.fields.some(f => st.vals[f.id] !== undefined && !xfdIsDefault(f, st.vals[f.id])) && !st.notes.trim()) { toast('请至少填写' + s.title); return; }
        if (!xfuCheck(m, s, st, ctl)) return; // a shown field that breaks a rule: say which, and stay here
        st.title = st.title.trim(); xeNormalise(st);
        if (isNew) { S.centries.push(st); sfx('add'); } else Object.assign(e, st);
        save(); closeModal(); renderMain(); pkstSection(s); // (a pack's section: the first real use of it counts, when the person has turned that on: packstats.js)
      }
    };
  }, 'wide');
}

/* ---------- making and changing a section ---------- */
function xsNew() { // step one: pick a starting point
  openModal(`<h3>新建分区</h3><p class="hint">分区是一个清单，其中的条目带有你选定的详情。先选一个起点，之后一切都可以修改。</p><div class="xs-tpls">${XS_TEMPLATES.map(t => `<button type="button" class="xs-tpl" style="--c:${t.color}" data-tpl="${t.id}"><span>${iconAny(t.icon, 22)}</span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join('')}</div>${typeof packsImportHtml === 'function' ? packsImportHtml() : ''}<div class="mact"><span class="sp"></span><button type="button" data-m="no">取消</button></div>`, m => {
    m.onclick = e => {
      const t = e.target.closest('[data-tpl]'); if (t) { closeModal(); xsEditSection(null, xsFromTemplate(XS_TEMPLATES.find(x => x.id === t.dataset.tpl))); return; }
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      if (b.dataset.m === 'no') closeModal(); else if (typeof packsHandle === 'function') packsHandle(b, m);
    };
  }, 'wide xs-modal');
}
function xsFieldRows(st, s) {
  return st.fields.map((f, i) => { const x = xfeFieldExtras(st, f, i, s); return `<div class="xs-fr" data-fr="${i}"><input data-fn value="${esc(f.name)}" placeholder="字段名称" maxlength="40" aria-label="字段名称"><select data-ft aria-label="字段类型">${opts(XS_TYPES.map(t => [t[0], t[1]]), f.type)}</select><span class="xs-fb">${x.btn}<button type="button" class="ib sm" data-m="fup" data-i="${i}"${i ? '' : ' disabled'} title="上移" aria-label="上移">${ic('up', 14)}</button><button type="button" class="ib sm" data-m="fdn" data-i="${i}"${i < st.fields.length - 1 ? '' : ' disabled'} title="下移" aria-label="下移">${ic('down', 14)}</button><button type="button" class="ib sm" data-m="frm" data-i="${i}" title="移除此字段" aria-label="移除字段">${ic('x', 14)}</button></span>${f.type === 'select' || f.type === 'multiselect' ? `<input class="xs-fo" data-fo value="${esc((f.opts || []).join(', '))}" placeholder="选项（以逗号分隔）" aria-label="选项">` : ''}${x.tail}</div>`; }).join('');
}
function xsSectionBody(st, isNew, s) {
  return `<div class="form one"><label><span>名称</span><input data-k="name" value="${esc(st.name)}" maxlength="40" autocomplete="off"></label>`
    + `<div class="lbl"><span>图标</span><button type="button" class="btn fd-ic" data-m="icon">${iconAny(st.icon, 18, 'layers')}<span>${st.icon ? '更换图标' : '选择图标'}</span></button></div>`
    + `<div class="lbl"><span>颜色</span><div class="sw" data-sw>${COLORS.map(([c, n]) => `<button type="button" style="--c:${c}" class="${c === st.color ? 'on' : ''}" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div></div>`
    + `<label><span>每条条目的称呼</span><input data-k="title" value="${esc(st.title)}" maxlength="30" placeholder="标题、名称、菜名…"></label>`
    + `<div class="pe-sec"><b>字段</b><small class="hint">每条条目可以有的详情。滑杆按钮可打开字段的说明、规则、显示方式和条件。</small><div id="xs-fields">${xsFieldRows(st, s)}</div><button type="button" class="btn sm" data-m="fadd">${ic('plus', 13)} 添加字段</button></div>`
    + xfeGroupsHtml(st) + xfeTemplatesHtml(st)
    + `<label class="chkl"><input type="checkbox" data-k="checkable"${st.checkable ? ' checked' : ''}> 每条条目都有勾选框（类似待办事项）</label>`
    + `<label><span>条目显示方式</span><select data-k="view">${opts([['list', '列表'], ['cards', '卡片'], ['table', '表格']], st.view)}</select></label>${st.pack ? `<p class="hint">来自扩展包“${esc(st.pack)}”。</p>` : ''}</div>`;
}
function xsReadSection(m, st) {
  st.name = $('[data-k=name]', m).value; st.title = $('[data-k=title]', m).value; st.checkable = $('[data-k=checkable]', m).checked; st.view = $('[data-k=view]', m).value;
  st.fields = $$('[data-fr]', m).map((r, i) => {
    const old = st.fields[i] || {}, type = $('[data-ft]', r).value, o = $('[data-fo]', r), f = { ...old, name: $('[data-fn]', r).value, type };
    if (type === 'select' || type === 'multiselect') f.opts = o ? o.value.split(',').map(x => x.trim()).filter(Boolean) : old.opts || []; else delete f.opts;
    xfeReadPanel(r, f); if (type === 'reference') srefReadField(r, f); return f; // (an open details panel is read back into the field)
  });
  for (const f of st.fields) if (f.formula) f.formula = xfeFormulaStore(f.formula, st.fields); // names → ids
  xfeReadGroups(m, st); xfeReadTemplates(m, st);
  return st;
}
// step two: the section itself. `draft` carries what was typed across the icon picker.
function xsEditSection(s, draft) {
  const isNew = !s, st = draft || JSON.parse(JSON.stringify(s)); if (!draft) { xfeOpen.f.clear(); xfeOpen.t.clear(); }
  const paint = m => { $('#xs-body', m).innerHTML = xsSectionBody(st, isNew, s); };
  openModal(`<h3>${isNew ? '新建分区' : '编辑分区'}</h3><div id="xs-body">${xsSectionBody(st, isNew, s)}</div><div class="mact">${isNew ? '' : '<button type="button" class="danger" data-m="del">删除</button><button type="button" data-m="export">导出…</button>'}<span class="sp"></span><button type="button" data-m="no">取消</button><button type="button" class="pri" data-m="save">${isNew ? '创建' : '保存'}</button></div>`, m => {
    const first = $('[data-k=name]', m); if (first && !narrow(700)) { first.focus(); if (isNew) first.select(); }
    m.onchange = e => { if (xfeInput(e, m, st, s)) return; if (e.target.matches && (e.target.matches('[data-ft]') || xfeRepaintOn(e.target))) { xsReadSection(m, st); paint(m); } }; // a field turned into a Choice gets its options box; a condition's field or operator redraws its value
    m.oninput = e => { xfeInput(e, m, st, s); }; // the formula preview follows the typing
    m.onclick = async e => {
      const sw = e.target.closest('[data-sw] [data-c]'); if (sw) { st.color = sw.dataset.c; $$('[data-sw] [data-c]', m).forEach(x => x.classList.toggle('on', x === sw)); return; }
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
      const k = b.dataset.m; if (k === 'no') { closeModal(); return; }
      xsReadSection(m, st);
      if (xfeClick(b, m, st, paint, s)) return; // details, conditions, groups, templates (xfedit.js)
      if (k === 'icon') { const p = await pickIcon(st.icon || '', st.color); if (p !== null) st.icon = p; xsEditSection(s, st); }
      else if (k === 'fadd') { if (st.fields.length >= 24) { toast('已达到一个分区可有的字段上限'); return; } st.fields.push({ id: xsFid(), name: '', type: 'text' }); paint(m); const r = $$('[data-fn]', m); r[r.length - 1].focus(); }
      else if (k === 'frm') { const f = st.fields[+b.dataset.i], used = s && xsEntries(s).filter(en => f && en.vals[f.id] != null).length; if (used && !(await askConfirm(`有 ${used} 条条目在“${f.name || '此字段'}”中有值。移除此字段及其值吗？`, '移除'))) { xsEditSection(s, st); return; } if (f) xfeOpen.f.delete(f.id); st.fields.splice(+b.dataset.i, 1); paint(m); }
      else if (k === 'fup' || k === 'fdn') { const i = +b.dataset.i, j = i + (k === 'fup' ? -1 : 1); if (j >= 0 && j < st.fields.length) { [st.fields[i], st.fields[j]] = [st.fields[j], st.fields[i]]; paint(m); } }
      else if (k === 'export') { closeModal(); if (typeof packsExportSection === 'function') packsExportSection(s); }
      else if (k === 'del') { const n = xsEntries(s).length; if (await askConfirm(`删除“${s.name}”${n ? `及其 ${n} 条条目` : ''}吗？此操作无法撤销。${srefIncoming('sec:' + s.id) ? `另有 ${srefIncoming('sec:' + s.id)} 处引用指向它，删除后将显示为“分区已不存在”。` : ''}`, '删除')) { xsDelete(s); closeModal(); } }
      else if (k === 'save') {
        if (!st.name.trim()) { toast('请给分区起个名称'); return; }
        if (st.fields.some(f => !f.name.trim())) { toast('请给每个字段起名称，或将其移除'); return; }
        const noRef = st.fields.find(f => f.type === 'reference' && !(f.ref && f.ref.to)); if (noRef) { toast(`请选择“${noRef.name}”指向的分区`); return; }
        const bad = xfeProblem(st); if (bad) { xfeOpen.f.add(bad.fid); paint(m); toast(bad.msg); const x = $(`[data-fx="${bad.fid}"]`, m); if (x && x.scrollIntoView) x.scrollIntoView({ block: 'center' }); return; } // a formula that does not work, a condition that loops
        const toCalc = s ? st.fields.filter(f => f.type === 'calculated' && (s.fields.find(x => x.id === f.id) || {}).type !== 'calculated') : [], lost = toCalc.length ? xsEntries(s).filter(en => toCalc.some(f => en.vals[f.id] != null)).length : 0;
        if (lost && !(await askConfirm(`有 ${lost} 条条目在现已改为计算字段的字段中有值。这些值将被移除，改由公式算出结果。`, '继续'))) { xsEditSection(s, st); return; }
        st.name = st.name.trim(); xsNormalise(st);
        if (isNew) { S.csections.push(st); U.page = st.id; U.pinKey = null; }
        else { // a field taken out takes its values with it
          const gone = s.fields.map(f => f.id).filter(id => !st.fields.some(f => f.id === id)); if (gone.length) for (const en of xsEntries(s)) for (const id of gone) delete en.vals[id];
          Object.assign(s, st); for (const key of ['fgroups', 'tpls']) if (!(key in st)) delete s[key]; xsRevalidate(s);
        }
        save(); closeModal(); sfx(isNew ? 'add' : 'tick'); render(); if (isNew) toast('分区已添加');
      }
    };
  }, 'wide xs-modal');
}
function xsDelete(s) {
  S.centries = S.centries.filter(e => e.sid !== s.id); S.csections = S.csections.filter(x => x !== s);
  const u = S.settings.ui; u.navOrder = (u.navOrder || []).filter(k => k !== 'sec:' + s.id); u.hidePages = (u.hidePages || []).filter(k => k !== s.id);
  if (U.page === s.id) { U.page = 'tasks'; U.nav = 'today'; } save(); sfx('undo'); toast('分区已删除'); render();
}

const XS_ACT = {
  xsnew: () => xsNew(),
  xsadd: () => { const s = xsById(U.page); if (s) xsEditEntry(s, null); },
  srefopen: el => srefOpen(el.dataset.ref),
  xsedit: el => { const e = xsEntryById(el.dataset.id), s = e && xsById(e.sid); if (s) xsEditEntry(s, e); },
  xsdone: el => { const e = xsEntryById(el.dataset.id); if (e) { e.done = !e.done; save(); sfx(e.done ? 'done' : 'tick'); renderMain(); pkstSection(xsById(e.sid)); } },
  xsset: () => { const s = xsById(U.page); if (s) xsEditSection(s); },
  xsview: el => { const s = xsById(U.page); if (s && (typeof pkuViews === 'function' ? pkuViews(s) : [['list'], ['cards'], ['table']]).some(v => v[0] === el.dataset.v)) { s.view = el.dataset.v; save(); renderMain(); } },
  xsattn: () => { const s = xsById(U.page); if (s) { (U.xsAttn = U.xsAttn || {})[s.id] = !(U.xsAttn || {})[s.id]; renderMain(); } },
  xsdir: () => { const s = xsById(U.page); if (s) { s.sort = { ...s.sort, dir: s.sort.dir === 'asc' ? 'desc' : 'asc' }; save(); renderMain(); } },
};

/* OpenTick pack API (0.9.1): the ONLY way a pack's declared actions touch the rest of the app. A pack is data: it cannot run anything, so what it "does" is
   something OpenTick does FOR it when the person presses an action button on an entry, opens an entry's related panel, or a pack reminder comes due.
   This file defines (1) which targets and capabilities exist, with the plain sentence that is shown to the person for each; (2) the API, where every call
   starts with pkCan() (packperm.js), returns copies of data cut down to the granted fields (never a live record, never the whole record), and writes one
   audit event; (3) the declarative actions and the related panel a section can carry, and the code that runs them.
   There is no target for settings, credentials, keys, files or other packs' private state, so nothing here can reach them. What the API does not implement
   has no capability, and a manifest that asks for it is refused (packPermsClean).
   Records a pack made are recorded by the app (an audit event with op 'create'): that, never a claim in the pack, is what "pack-created" means. Links
   (entry.links = [{ t, id }]) live on the pack's own entries and are what "pack-linked" means.
   Function declarations are used for what core.js's migrate() reaches while the bundle loads; the rest may use consts. */

/* ---------- what is in a record, as far as the API is concerned ---------- */
const PKA_FIELDS = {
  tasks: { title: t => t.title, status: t => t.status, 'due-date': t => t.due || null, priority: t => t.priority || 0, tags: t => (t.tags || []).slice(), kind: t => t.kind || '', class: t => (t.subjectId ? 'classes/' + t.subjectId : null) }, // 0.10.2: kind ('exam', 'homework' or '') and the class (Classes) a task belongs to
  notes: { title: n => n.title, tags: n => (n.tags || []).slice(), updated: n => n.updated || 0 },
  habits: { title: h => h.name },
  projects: { title: p => p.name },
  contacts: { title: c => c.name }, // (the name only: never phone numbers, addresses or e-mail)
  countdowns: { title: c => c.name, date: c => c.date || null },
  pack: { title: e => e.title, done: e => !!e.done },
};
const PKA_DETAIL = { tasks: { notes: t => t.notes || '', subtasks: t => (t.subtasks || []).map(s => ({ title: s.title, done: !!s.done })) }, notes: { body: n => n.body || '' } };
const PKA_FIELD_ZH = { title: '标题', status: '状态', 'due-date': '截止日期', priority: '优先级', tags: '标签', kind: '类型', class: '班级', notes: '笔记', body: '正文', updated: '更新时间', done: '已完成' };
const pkaFieldWords = (f, d = '无') => { const l = (f || []).map(x => PKA_FIELD_ZH[x] || x.replace('-', ' ')); return l.length ? (l.length === 1 ? l[0] : l.slice(0, -1).join('、') + '和' + l[l.length - 1]) : d; };
const pkaZh = w => ({ habit: '习惯', habits: '习惯', Habits: '习惯', project: '项目', projects: '项目', Projects: '项目', contact: '联系人', contacts: '联系人', Contacts: '联系人', countdown: '倒计时', countdowns: '倒计时', Countdowns: '倒计时', class: '班级', classes: '班级', Classes: '班级', lesson: '课程', lessons: '课程', Lessons: '课程', 'lesson time': '上课时间', 'lesson times': '上课时间', 'Lesson times': '上课时间', 'time zone': '时区', 'time zones': '时区', 'Time zones': '时区', template: '模板', templates: '模板', Templates: '模板', list: '清单', lists: '清单', 'Task lists': '任务清单', 'weekly slot': '每周时段', 'weekly slots': '每周时段', 'Weekly slots': '每周时段' })[w] || w;
const pkaFieldNameZh = w => ({ birthday: '生日', text: '文本', 'is a break': '是否为休息', class: '班级', colour: '颜色', date: '日期', 'weekday (0 = Sunday … 6 = Saturday)': '星期（0 = 周日 … 6 = 周六）', 'weekdays (0 = Sunday … 6 = Saturday)': '星期（0 = 周日 … 6 = 周六）', 'done today': '今日已完成', 'e-mail address': '电子邮件地址', ends: '结束', 'times per period': '每周期次数', note: '备注', notes: '笔记', 'how often': '频率', 'lesson time': '上课时间', 'phone number': '电话号码', room: '教室', 'usual room': '常用教室', 'short name': '简称', starts: '开始', tags: '标签', teacher: '教师', time: '时间', 'class name': '班级名称', label: '标签', name: '名称', title: '标题', 'week (0 = every week, 1 = week A, 2 = week B)': '周次（0 = 每周，1 = A 周，2 = B 周）', 'time zone (like Europe/London)': '时区（例如 Europe/London）' })[w] || w;
const pkaRecWords = s => (s && s.records === 'all' ? '（其中任意一个，不限于此扩展包创建的）' : s && s.records === 'pack-linked' ? '（此扩展包创建或关联的）' : '（此扩展包创建的）');
const PKA_ALL = ['pack-created', 'pack-linked', 'all']; // 0.10.2: "all" = any of your records, a scope the pack has to ask for and you have to allow (it is never pre-ticked and is shown as wide)
const pkaCap = (kind, title, describe, x = {}) => ({ kind, title, describe, ...x }); // (one capability: what kind of thing it is, its title, the sentence the person reads, and its limits)

function pkaStd(noun, plural, o = {}) { // the capabilities that sections share, with the words of each (o.words names a field for a person; a custom section's fields have names of their own)
  const W = o.words || pkaFieldWords;
  return {
    discover_section: pkaCap('discover', `确认${plural}存在`, () => `查看${plural}分区是否存在及其名称。不查看其中内容。`),
    discover_fields: pkaCap('discover', `查看${noun}的构成`, () => `查看${noun}所含字段的名称和类型（例如“标题”或“截止日期”）。不查看${noun}本身。`),
    list_records: pkaCap('read', `统计你的${plural}`, () => `获取你的${plural}的 id 列表，不获取其中内容的任何信息。`),
    search_records: pkaCap('read', `搜索${plural}`, s => `按${W(s.fields)}查找${plural}。它会得到哪些匹配及其${W(s.fields)}，除此之外别无其他。`, { fields: o.search, defFields: ['title'] }),
    view_record_summary: pkaCap('read', `查看${noun}的部分详情`, s => `读取它找到或关联的${plural}的${W(s.fields)}。不读取其余内容。`, { fields: o.summary, defFields: o.summaryDef }),
    ...(o.detail ? { view_record_details: pkaCap('read', `完整读取${noun}`, () => `读取${noun}中的全部内容：${o.detail}。`) } : {}),
    create_record: pkaCap('create', `添加${plural}`, () => `为你创建新的${plural}。它不能读取或更改你已有的${plural}。`),
    update_specific_fields: pkaCap('modify', `更改其${plural}的部分字段`, s => s.records === 'all' ? `更改你的任意${plural}的${W(s.fields)}，不限于此扩展包创建的。每次更改仅在你按下其按钮时发生，并且会先征求你的同意。` : `仅更改${plural}${pkaRecWords(s)}的${W(s.fields)}。不更改你的其他${plural}。`, { fields: o.update, defFields: o.updateDef, records: PKA_ALL, titleFor: s => (s && s.records === 'all' ? `更改你已有的${plural}` : `更改其${plural}的部分字段`) }),
    delete_own_records: pkaCap('delete', `删除它创建的${plural}`, () => `将此扩展包创建的${plural}移到回收站。它不能删除其他任何内容，且永不永久删除。`, { records: ['pack-created'] }),
    delete_records: pkaCap('delete', `删除${plural}`, s => s.records === 'all' ? `删除你的任意${plural}，不限于此扩展包创建的。每次删除仅在你按下其按钮时发生，会先向你显示是哪个${noun}并征求同意，之后你可以立即撤销。` : s.records === 'pack-linked' ? `在你确认后，删除此扩展包创建或关联的${plural}。之后你可以立即撤销。` : `在你确认后，删除此扩展包创建的${plural}。之后你可以立即撤销。`, { records: PKA_ALL, titleFor: s => (s && s.records === 'all' ? `删除你的任意${plural}` : `删除它创建或关联的${plural}`) }),
    link_records: pkaCap('link', `将条目关联到${plural}`, () => `将它自己的条目与你选择或找到的${plural}连接。除非你另行允许，否则它不能读取它们。`),
    view_relationships: pkaCap('link', `查看它与${plural}的链接`, () => `查看它自己的条目关联到哪些${plural}（仅链接）。`),
    unlink_own_records: pkaCap('link', `移除它自己的链接`, () => `移除其条目与${plural}之间的链接。不会触碰${plural}。`),
    ...(o.complete ? {
      complete_record: pkaCap('modify', `将${plural}标记为已完成`, s => `将${plural}${pkaRecWords(s)}标记为已完成。不更改其其他内容。`, { records: PKA_ALL }),
      reopen_record: pkaCap('modify', `重新打开${plural}`, s => `将${plural}${pkaRecWords(s)}重新标记为未完成。`, { records: PKA_ALL }),
    } : {}),
  };
}
pkRegisterTarget({ id: 'tasks', name: '任务', caps: pkaStd('任务', '任务', { search: ['title', 'tags'], summary: ['title', 'status', 'due-date', 'priority', 'tags', 'kind', 'class'], summaryDef: ['title', 'status', 'due-date'], detail: '笔记和清单', update: ['title', 'due-date', 'priority', 'tags', 'notes', 'kind', 'class'], updateDef: ['title', 'due-date'], complete: true }) });
pkRegisterTarget({ id: 'notes', name: '笔记', caps: pkaStd('笔记', '笔记', { search: ['title', 'tags'], summary: ['title', 'tags', 'updated'], summaryDef: ['title', 'tags'], detail: '全文', update: ['title', 'body', 'tags'], updateDef: ['title', 'body'] }) });
// the capabilities of one built-in section of secnative.js, made from the same table the adapter is made from: a capability exists only if the field it needs can really be read or written
function pkaNativeCaps(sp) {
  const name = k => { const f = sp.fields.find(x => x.key === k); return f ? pkaFieldNameZh(f.name) : (PKA_FIELD_ZH[k] || k.replace('-', ' ')); }, words = (l, d = '无') => { const n = (l || []).map(name); return n.length ? (n.length === 1 ? n[0] : n.slice(0, -1).join('、') + '和' + n[n.length - 1]) : d; };
  const writable = sp.fields.filter(f => f.set && !f.ro).map(f => f.key), search = sp.fields.filter(f => !f.detail && !f.sens && (f.key === 'title' || ['text', 'choice', 'choices', 'tags'].includes(f.type))).map(f => f.key), summary = sp.fields.filter(f => !f.detail).map(f => f.key);
  const detailed = sp.fields.some(f => f.detail), sens = sp.fields.filter(f => f.sens).map(f => f.key);
  const std = pkaStd(pkaZh(sp.noun), pkaZh(sp.plural), { words, search, summary, summaryDef: ['title'], detail: detailed ? (sens.length ? '全部详情，包括个人详情（' + words(sens) + '）' : '每个字段和笔记') : '', update: writable, updateDef: [writable.includes('title') ? 'title' : writable[0]].filter(Boolean), complete: !!sp.done });
  if (!sp.make) delete std.create_record; if (!sp.remove) { delete std.delete_own_records; delete std.delete_records; } if (!writable.length) delete std.update_specific_fields;
  if (sp.noDelete) { delete std.delete_own_records; delete std.delete_records; } // (0.11.0: the app's own state is never deleted by a pack)
  if (sp.allOnly) for (const k of ['update_specific_fields', 'complete_record', 'reopen_record']) if (std[k]) std[k] = { ...std[k], records: ['all'], titleFor: undefined }; // (a section of the app's own state has no "records a pack made": a change is always "any of your records")
  for (const c of Object.values(std)) c.fieldName = name;
  if (sp.id === 'habits') {
    std.discover_section = pkaCap('discover', '确认习惯存在', () => '查看习惯分区是否存在。不查看其中内容。');
    std.list_records = pkaCap('read', '列出你的习惯', s => `获取你的习惯的 id 列表${(s.fields || []).length ? '及其名称' : ''}。不获取其历史记录。`, { fields: ['title'], defFields: ['title'] });
    std.read_statistics = pkaCap('read', '读取习惯统计', () => '读取习惯的当前连续天数以及本周期完成的频率（仅数字，不显示具体日期）。');
    std.complete_record = pkaCap('modify', '为习惯打卡今日完成', s => `为习惯${pkaRecWords(s)}勾选今日完成。不更改其其他内容。`, { records: PKA_ALL }); std.reopen_record = pkaCap('modify', '撤销今日打卡', s => `撤销习惯${pkaRecWords(s)}的今日打卡。`, { records: PKA_ALL });
  }
  if (sp.id === 'projects') { std.discover_section = pkaCap('discover', '确认项目存在', () => '查看项目分区是否存在。不查看其中内容。'); std.list_records = pkaCap('read', '列出你的项目', s => `获取你的项目的 id 列表${(s.fields || []).length ? '及其名称' : ''}。`, { fields: ['title'], defFields: ['title'] }); }
  return std;
}
for (const sp of Object.values(SN)) pkRegisterTarget({ id: sp.id, name: pkaZh(sp.name), caps: pkaNativeCaps(sp), sensFields: sp.fields.filter(f => f.sens).map(f => f.key) });
pkRegisterTarget({ id: 'pack:*', name: '另一个扩展包', caps: { // the sections of one other installed pack: 'pack:<its id>'
  discover_section: pkaCap('discover', '确认另一个扩展包已安装', () => '查看另一个扩展包是否已安装及其名称。不查看其中内容。'),
  list_records: pkaCap('read', '列出其条目', () => '获取另一个扩展包条目的 id 列表。'),
  search_records: pkaCap('read', '搜索其条目', () => '按标题查找另一个扩展包的条目，并得到哪些匹配。', { fields: ['title'], defFields: ['title'] }),
  view_record_summary: pkaCap('read', '查看其条目的部分详情', s => `读取另一个扩展包条目的${pkaFieldWords(s.fields)}。`, { fields: ['title', 'done'], defFields: ['title'] }),
} });

// a custom section or a section a pack made, as described by its adapter (secaccess.js): its fields have names of their own and are named by their stable ids
function pkaSecCaps(ad) {
  const fs = ad.fields(), name = k => { const f = fs.find(x => x.key === k); return f ? f.name : k.replace('-', ' '); }, words = (l, d = '无') => { const n = (l || []).map(name); return n.length ? (n.length === 1 ? n[0] : n.slice(0, -1).join('、') + '和' + n[n.length - 1]) : d; };
  const plain = fs.filter(f => !f.detail).map(f => f.key), search = fs.filter(f => !f.detail && (f.key === 'title' || ['text', 'choice', 'choices', 'tags'].includes(f.type))).map(f => f.key), write = fs.filter(f => !f.ro && f.key !== 'done' || (f.key === 'done' && ad.section && ad.section.checkable)).map(f => f.key);
  const std = pkaStd('条目', '条目', { words, search, summary: plain, summaryDef: ['title'], detail: '每个字段和笔记', update: write, updateDef: ['title'], complete: !!(ad.section && ad.section.checkable) });
  std.delete_own_records = pkaCap('delete', '移除它创建的条目', () => '从此分区移除此扩展包创建的条目。它不能移除其他任何内容。（你可以在扩展包的活动列表中撤销。）', { records: ['pack-created'] });
  for (const c of Object.values(std)) c.fieldName = name; return std;
}
pkRegisterTarget({ id: 'slot:*', name: '你选择的分区', caps: (() => { // what a pack may ask for on a slot, before anybody has chosen the section (the choice narrows it: the section's own capabilities and fields apply)
  const std = pkaStd('条目', '条目', { search: ['title'], summary: ['title', 'done'], summaryDef: ['title'], detail: '每个字段和笔记', update: ['title', 'done', 'notes'], updateDef: ['title'], complete: true });
  std.delete_own_records = pkaCap('delete', '移除它创建的条目', () => '从你选择的分区移除此扩展包创建的条目。它不能移除其他任何内容。', { records: ['pack-created'] }); return std; })() });

// a copy of a record, and putting it back (for a change that fails half way, and for the "Undo" after a pack changed or removed something)
const pkaClone = r => JSON.parse(JSON.stringify(r));
function pkaRestore(r, snap) { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, pkaClone(snap)); }

/* ---------- the API: one object per pack, every call asks pkCan first and leaves one audit event ---------- */
// `target` is what the pack's permission is about ('tasks', 'pack:<id>', or 'slot:<name>'); the section it MEANS right now is `real(target)` (a slot is the section the person chose).
// Data is reached through the section's adapter (secaccess.js), so every kind of section (built-in, custom, a pack's, one added later) goes through the same gate.
// The audit records the real section, so "a record this pack made" still holds after a slot is pointed somewhere else.
function pkApi(packId) {
  const real = target => saConcrete(packId, target) || '', tgt = target => real(target) || target, adp = target => saAdapter(real(target));
  const refuse = (op, target, cap, r, rec) => { if (typeof nfEmit === 'function') nfEmit('permission-denied', { key: packId + ':' + (r.missing || pkpKey(target, cap)) }); pkAudit({ packId, op, target: tgt(target), rec, ok: false, cap: r.missing || pkpKey(target, cap), why: r.why }); return { ok: false, missing: r.missing, why: r.why }; };
  const gate = (op, target, cap, ctx, rec) => { const r = pkCan(packId, target, cap, ctx); return r.ok ? r : { fail: refuse(op, target, cap, r, rec) }; };
  const done = (op, target, cap, rec, extra = {}) => { pkAudit({ packId, op, target: tgt(target), rec, ok: true, cap: pkpKey(target, cap) }); return { ok: true, ...extra }; };
  const myEntry = id => { const e = S.centries.find(x => x.id === id), s = e && S.csections.find(x => x.id === e.sid); return e && s && s.packId === packId ? e : null; }; // (a pack can only link its own entries)
  const gone = (op, target, cap, id, why) => refuse(op, target, cap, { missing: pkpKey(target, cap), why }, id);
  const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n), tagList = a => (Array.isArray(a) ? a : []).map(x => text(x, 40).toLowerCase().replace(/^#/, '')).filter(Boolean).slice(0, 12);
  const api = {
    discover(target) {
      const g = gate('discover', target, 'discover_section', {}, ''); if (g.fail) return g.fail; const t = pkpTarget(target), ad = adp(target);
      return done('discover', target, 'discover_section', '', { name: ad ? ad.name : t.name, exists: !!ad });
    },
    fields(target) {
      const g = gate('discover_fields', target, 'discover_fields', {}, ''); if (g.fail) return g.fail; const ad = adp(target);
      return done('discover_fields', target, 'discover_fields', '', { fields: ad ? ad.fields().map(f => ({ key: f.key, name: f.name, type: f.type })) : [] });
    },
    list(target, o = {}) {
      const g = gate('list', target, 'list_records', {}, ''); if (g.fail) return g.fail; const ad = adp(target);
      const lim = Math.max(1, Math.min(200, o.limit | 0 || 100)); return done('list', target, 'list_records', '', { records: ad ? ad.list().slice(0, lim).map(r => ({ id: r.id })) : [] });
    },
    search(target, query, o = {}) {
      const g = gate('search', target, 'search_records', {}, ''); if (g.fail) return g.fail; const ad = adp(target); if (!ad) return done('search', target, 'search_records', '', { records: [] });
      const fields = (g.scope.fields || ['title']), words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6), lim = Math.max(1, Math.min(20, o.limit | 0 || 10));
      const hay = r => fields.map(f => { const v = ad.get(r, f); return Array.isArray(v) ? v.join(' ') : v == null || typeof v === 'object' ? '' : String(v); }).join(' ').toLowerCase();
      const hits = words.length ? ad.list().filter(r => words.every(w => hay(r).includes(w))).slice(0, lim) : [];
      return done('search', target, 'search_records', '', { records: hits.map(r => saGet(ad, r, fields)) });
    },
    // 0.11: the records of a section WITH the fields the pack asked for, in one read (what "keep in step" uses: packsync.js). It needs both list_records and view_record_summary for those fields,
    // and it is written down once, not once per record.
    table(target, fields, o = {}) {
      const want = [...new Set((Array.isArray(fields) ? fields : []).filter(f => typeof f === 'string'))].slice(0, 12), g1 = gate('table', target, 'list_records', {}, ''); if (g1.fail) return g1.fail;
      const g2 = gate('table', target, 'view_record_summary', { fields: want }, ''); if (g2.fail) return g2.fail; const ad = adp(target);
      const lim = Math.max(1, Math.min(200, o.limit | 0 || 200)), recs = ad ? ad.list().slice(0, lim).map(r => saGet(ad, r, want)) : [];
      if (o.quiet) return { ok: true, records: recs }; return done('table', target, 'view_record_summary', '', { records: recs });
    },
    summary(target, id, fields) {
      const first = pkpCap(packId, pkpKey(target, 'view_record_summary')), want = fields && fields.length ? fields : (first && first.scope.fields) || ['title'];
      const g = gate('summary', target, 'view_record_summary', { fields: want, recordId: id }, id); if (g.fail) return g.fail;
      const ad = adp(target), r = ad && ad.find(id); if (!r) return done('summary', target, 'view_record_summary', id, { record: null });
      return done('summary', target, 'view_record_summary', id, { record: saGet(ad, r, want) });
    },
    details(target, id) {
      const g = gate('details', target, 'view_record_details', { recordId: id }, id); if (g.fail) return g.fail;
      const ad = adp(target), r = ad && ad.find(id); if (!r) return done('details', target, 'view_record_details', id, { record: null });
      return done('details', target, 'view_record_details', id, { record: saGet(ad, r, ad.fields().map(f => f.key)) });
    },
    stats(target, id) {
      const g = gate('stats', target, 'read_statistics', {}, id); if (g.fail) return g.fail; const h = real(target) === 'habits' ? saAdapter('habits').find(id) : null;
      return done('stats', target, 'read_statistics', id, { stats: h ? { streak: streak(h), doneThisPeriod: habitProgress(h).done, goal: habitProgress(h).n, per: habitProgress(h).per } : null });
    },
    create(target, data = {}) {
      const g = gate('create', target, 'create_record', {}, ''); if (g.fail) return g.fail; const d = data && typeof data === 'object' ? data : {}, now = Date.now(), rt = real(target), ad = adp(target), bad = why => gone('create', target, 'create_record', '', why);
      let rec;
      if (rt === 'tasks') {
        const title = text(d.title, 200); if (!title) return bad('任务需要标题。');
        const cls = d.class ? snRefId(d.class, 'classes') : '', kind = d.kind === 'exam' || d.kind === 'homework' ? d.kind : null; if (d.class && !(cls && saAdapter('classes').find(cls))) return bad('该班级不存在。');
        rec = newTask({ title, notes: text(d.notes, 5000), due: /^\d{4}-\d\d-\d\d$/.test(d.due || d['due-date'] || '') ? (d.due || d['due-date']) : null, priority: [0, 1, 2, 3].includes(+d.priority) ? +d.priority : 0, tags: tagList(d.tags), ...(cls ? { subjectId: cls } : {}), ...(kind ? { kind } : {}) }); S.tasks.push(rec);
      } else if (rt === 'notes') {
        const title = text(d.title, 200); if (!title && !text(d.body, 5)) return bad('笔记需要标题或一些文本。');
        rec = newNote({ title, body: text(d.body, 20000), tags: tagList(d.tags) }); S.notes.push(rec);
      } else if (ad && ad.make && /^sec:/.test(rt)) { // an entry of a custom section: its fields are named 'f:<field id>'; what does not fit its field is left out
        if (!text(d.title, 200)) return bad('条目需要标题。'); const ok = new Set(ad.fields().filter(f => !f.ro).map(f => f.key)), clean = {}; for (const k of Object.keys(d).slice(0, 40)) if (ok.has(k)) clean[k] = d[k];
        rec = ad.make(clean); void now;
      } else if (ad && ad.make) { // 0.10.2: any other built-in section (secnative.js). A value that does not fit is refused with the reason; nothing is half made.
        const ok = new Set(ad.fields().filter(f => !f.ro).map(f => f.key)), clean = {}, nope = Object.keys(d).filter(k => !ok.has(k)); if (nope.length) return bad('创建时不能设置这些字段：' + nope.slice(0, 4).join(', ') + '。'); for (const k of Object.keys(d).slice(0, 40)) clean[k] = d[k];
        try { rec = ad.make(clean); } catch (x) { return bad(String(x && x.message || '无法创建该内容。')); }
      } else return bad('OpenTick 无法创建该内容。');
      return done('create', target, 'create_record', rec.id, { id: rec.id });
    },
    update(target, id, data = {}) {
      const keys = Object.keys(data || {}), g = gate('update', target, 'update_specific_fields', { fields: keys, recordId: id }, id); if (g.fail) return g.fail;
      const ad = adp(target), r = ad && ad.find(id), rt = real(target), no = why => gone('update', target, 'update_specific_fields', id, why); if (!r) return no('该记录已不存在。');
      if (rt !== 'tasks' && rt !== 'notes' && ad.set) {
        const ok = new Set(ad.fields().filter(f => !f.ro).map(f => f.key)), nope = keys.filter(k => !ok.has(k)); if (nope.length) return no('不能更改这些字段：' + nope.slice(0, 4).join(', ') + '。');
        const before = pkaClone(r), bad = []; for (const k of keys) { try { if (ad.set(r, k, data[k]) === false && !(data[k] == null || data[k] === '')) bad.push(k); } catch (x) { bad.push(k); } }
        if (bad.length && ad.native) { pkaRestore(r, before); return no('这些值不符合要求，未更改任何内容：' + bad.slice(0, 4).join(', ') + '。'); } // (a built-in section is all or nothing; a custom section keeps what fits, as it always did)
        save(); return done('update', target, 'update_specific_fields', id);
      }
      const tx = (v, n) => String(v == null ? '' : v).trim().slice(0, n), before = pkaClone(r);
      for (const k of keys) {
        if (rt === 'tasks') { if (k === 'kind') r.kind = data[k] === 'exam' || data[k] === 'homework' ? data[k] : null; else if (k === 'class') { const c = data[k] ? snRefId(data[k], 'classes') : ''; if (data[k] && !(c && saAdapter('classes').find(c))) { pkaRestore(r, before); return no('该班级不存在。'); } r.subjectId = c || null; } else if (k === 'title') r.title = tx(data[k], 200) || r.title; else if (k === 'notes') r.notes = tx(data[k], 5000); else if (k === 'due-date') r.due = /^\d{4}-\d\d-\d\d$/.test(data[k] || '') ? data[k] : null; else if (k === 'priority') r.priority = [0, 1, 2, 3].includes(+data[k]) ? +data[k] : r.priority; else if (k === 'tags') r.tags = (Array.isArray(data[k]) ? data[k] : []).map(x => tx(x, 40).toLowerCase()).filter(Boolean).slice(0, 12); }
        else if (rt === 'notes') { if (k === 'title') r.title = tx(data[k], 200); else if (k === 'body') r.body = tx(data[k], 20000); else if (k === 'tags') r.tags = (Array.isArray(data[k]) ? data[k] : []).map(x => tx(x, 40).toLowerCase()).filter(Boolean).slice(0, 12); r.updated = Date.now(); }
      }
      save(); return done('update', target, 'update_specific_fields', id);
    },
    complete(target, id) {
      const g = gate('complete', target, 'complete_record', { recordId: id }, id); if (g.fail) return g.fail; const rt = real(target), ad = adp(target), t = ad && ad.find(id);
      if (!t) return gone('complete', target, 'complete_record', id, '该记录已不存在。');
      if (rt === 'tasks') { if (t.status === 'open') toggleDone(t); } else if (ad.setDone) ad.setDone(t, true); else if (/^sec:/.test(rt) && ad.set) ad.set(t, 'done', true); else return gone('complete', target, 'complete_record', id, '无法将其标记为已完成。');
      save(); return done('complete', target, 'complete_record', id);
    },
    reopen(target, id) {
      const g = gate('reopen', target, 'reopen_record', { recordId: id }, id); if (g.fail) return g.fail; const rt = real(target), ad = adp(target), t = ad && ad.find(id);
      if (!t) return gone('reopen', target, 'reopen_record', id, '该记录已不存在。');
      if (rt === 'tasks') { if (t.status === 'done') toggleDone(t); } else if (ad.setDone) ad.setDone(t, false); else if (/^sec:/.test(rt) && ad.set) ad.set(t, 'done', false); else return gone('reopen', target, 'reopen_record', id, '无法重新打开它。');
      save(); return done('reopen', target, 'reopen_record', id);
    },
    remove(target, id) { // to the trash (tasks) or away (everything else; the person is asked first and can undo: pkaRun). 'delete_own_records' covers what the pack made; 'delete_records' (0.10.2) can also cover what it is linked to, or any record
      const own = pkCan(packId, target, 'delete_own_records', { recordId: id }), any = own.ok ? own : pkCan(packId, target, 'delete_records', { recordId: id }), cap = own.ok ? 'delete_own_records' : 'delete_records';
      if (!any.ok) { const asked = !!pkpCap(packId, pkpKey(target, 'delete_records')); const r = asked || !pkpCap(packId, pkpKey(target, 'delete_own_records')) ? any : own; return refuse('delete', target, asked ? 'delete_records' : 'delete_own_records', r, id); }
      const rt = real(target), ad = adp(target), r = ad && ad.find(id); if (!r) return gone('delete', target, cap, id, '该记录已不存在。');
      if (rt === 'tasks') { r.deleted = Date.now(); save(); } else if (rt === 'notes') { S.notes = S.notes.filter(n => n.id !== id); save(); }
      else if (ad.remove) { ad.remove(r); save(); } else return gone('delete', target, cap, id, '无法删除它。');
      return done('delete', target, cap, id);
    },
    browse(target, o = {}) { // a short list of what is in a section (0.10.2: a "related" panel that shows a whole section), cut to the fields the permission names
      const g = gate('browse', target, 'view_record_summary', {}, ''); if (g.fail) return g.fail; const l = gate('browse', target, 'list_records', {}, ''); if (l.fail) return l.fail; const ad = adp(target); if (!ad) return done('browse', target, 'view_record_summary', '', { records: [] });
      const fields = g.scope.fields || ['title'], want = Array.isArray(o.fields) && o.fields.length ? o.fields.filter(f => fields.includes(f)) : fields, lim = Math.max(1, Math.min(50, o.limit | 0 || 20));
      const rows = ad.list().map(r => ({ r, l: String(ad.label(r) || '') })).sort((a, b) => a.l.localeCompare(b.l)).slice(0, lim);
      return done('browse', target, 'view_record_summary', '', { records: rows.map(x => saGet(ad, x.r, want.length ? want : ['title'])) });
    },
    link(entryId, target, id) {
      const g = gate('link', target, 'link_records', {}, id); if (g.fail) return g.fail; const e = myEntry(entryId), rt = real(target), ad = adp(target);
      if (!e) return gone('link', target, 'link_records', id, '扩展包只能关联它自己的条目。');
      if (!saRefParse(saRefMake(rt, id)) || !ad || !ad.find(id)) return gone('link', target, 'link_records', id, ad && !saRefParse(saRefMake(rt, id)) ? '该类型的分区无法被关联。' : '该记录已不存在。');
      e.links = e.links || []; if (!e.links.some(l => l.t === rt && l.id === id) && e.links.length < 20) e.links.push({ t: rt, id }); save(); return done('link', target, 'link_records', id);
    },
    unlink(entryId, target, id) {
      const g = gate('unlink', target, 'unlink_own_records', {}, id); if (g.fail) return g.fail; const e = myEntry(entryId), rt = real(target); if (!e) return gone('unlink', target, 'unlink_own_records', id, '扩展包只能更改它自己的条目。');
      e.links = (e.links || []).filter(l => !(l.t === rt && l.id === id)); save(); return done('unlink', target, 'unlink_own_records', id);
    },
    links(entryId, target) {
      const g = gate('links', target, 'view_relationships', { relationship: 'linked' }, ''); if (g.fail) return g.fail; const e = myEntry(entryId), rt = real(target), ad = adp(target); if (!e || !ad) return done('links', target, 'view_relationships', '', { ids: [] });
      return done('links', target, 'view_relationships', '', { ids: (e.links || []).filter(l => l.t === rt && ad.find(l.id)).map(l => l.id) });
    },
  };
  if (typeof pkrMethods === 'function') Object.assign(api, pkrMethods(packId, { gate, refuse, done })); // reminders (packrem.js)
  return api;
}
// who linked a record: the pack's own entries say so
const pkpLinked = (packId, target, id) => { const ids = new Set(S.csections.filter(s => s.packId === packId).map(s => s.id)); return S.centries.some(e => ids.has(e.sid) && (e.links || []).some(l => l.t === target && l.id === id)); };
// undo: only what the app can put back without guessing. A record a pack created is moved away again (tasks to the trash); the event is marked, once, on every device
function pkpUndo(eventId) {
  const ev = S.pkact.find(e => e.id === eventId); if (!ev || ev.undone || !ev.ok || ev.op !== 'create') return { ok: false, why: '无法撤销该操作。' };
  if (ev.target === 'tasks') { const t = S.tasks.find(x => x.id === ev.rec); if (t && !t.deleted) t.deleted = Date.now(); } else if (ev.target === 'notes') S.notes = S.notes.filter(n => n.id !== ev.rec); else if (/^sec:/.test(ev.target)) S.centries = S.centries.filter(x => x.id !== ev.rec); else { const ad = saAdapter(ev.target), r = ad && ad.remove && ad.find(ev.rec); if (!r) return { ok: false, why: '无法撤销该操作。' }; ad.remove(r); } // (0.10.2: a record made in any other built-in section is removed the way deleting it would)
  ev.undone = true; pkAudit({ packId: ev.packId, op: 'undo', target: ev.target, rec: ev.rec, ok: true, cap: ev.cap, undoOf: ev.id }); save(); return { ok: true };
}

/* ---------- declarative actions and the related panel (what a section may carry) ---------- */
// the name of a field a declared action fills (checked again, against the real section, when it runs). A function declaration, never a const: pkaKeepActions
// reaches it through migrate() while core.js is still loading, before any const of this file exists.
function pkaMapKeyOk(k) { return /^(?:[a-z][a-z0-9-]{0,29}|f:[\w-]{1,24})$/.test(k); }
function pkaOps() { // op -> what it needs; `link`: the action may also link what it made; `maps`: which of its fields can be filled from the entry
  return {
    create_task: { target: 'tasks', caps: ['create_record'], link: true, maps: ['title', 'due', 'notes', 'priority', 'tags'], name: '创建任务' },
    create_note: { target: 'notes', caps: ['create_record'], link: true, maps: ['title', 'body', 'tags'], name: '创建笔记' },
    link_task: { target: 'tasks', caps: ['search_records', 'link_records', 'view_record_summary'], maps: [], name: '关联任务' },
    link_note: { target: 'notes', caps: ['search_records', 'link_records', 'view_record_summary'], maps: [], name: '关联笔记' },
    complete_linked: { target: 'tasks', retarget: true, caps: ['view_relationships', 'complete_record'], maps: [], name: '将关联任务标记为已完成' }, // (0.10.2: "target" may name another section, like habits)
    reopen_linked: { target: 'tasks', retarget: true, caps: ['view_relationships', 'reopen_record'], maps: [], name: '重新打开关联任务' },
    link_record: { target: '', dynamic: true, caps: ['search_records', 'link_records', 'view_record_summary'], maps: [], name: '关联记录' }, // 0.10.1: to any section the pack has a slot for (or a built-in one)
    // 0.10.2 (pack format 5): write to any section. Each runs only when the person presses the button; the ones that change or delete something existing show what will happen and ask first.
    create_record: { target: '', dynamic: true, caps: ['create_record'], link: true, maps: null, name: '创建记录' },
    edit_record: { target: '', dynamic: true, caps: ['search_records', 'view_record_summary', 'update_specific_fields'], maps: null, name: '更改记录', pick: true },
    update_linked: { target: '', dynamic: true, caps: ['view_relationships', 'update_specific_fields'], maps: null, name: '更改关联记录' },
    delete_record: { target: '', dynamic: true, caps: ['search_records', 'view_record_summary', 'delete_records'], maps: [], name: '删除记录', pick: true },
  };
}
function pkaKeepActions(list) {
  const ops = pkaOps(), seen = {}, out = [];
  for (const a of (Array.isArray(list) ? list : []).slice(0, 8)) {
    if (!a || typeof a !== 'object' || !ops[a.op]) continue; const id = /^[\w-]{1,24}$/.test(a.id || '') ? a.id : ''; if (!id || seen[id]) continue;
    const tg = ops[a.op].dynamic || (ops[a.op].retarget && a.target) ? (typeof a.target === 'string' && saTargetOk(a.target) ? a.target : '') : ''; if ((ops[a.op].dynamic || (ops[a.op].retarget && a.target)) && !tg) continue; seen[id] = 1;
    const map = {}; if (ops[a.op].maps === null) { for (const k of Object.keys(a.map && typeof a.map === 'object' ? a.map : {}).slice(0, 12)) if (pkaMapKeyOk(k) && typeof a.map[k] === 'string') map[k] = a.map[k].slice(0, 300); } else for (const k of ops[a.op].maps) if (a.map && typeof a.map[k] === 'string') map[k] = a.map[k].slice(0, 300);
    out.push({ id, name: String(a.name || '').trim().slice(0, 40) || ops[a.op].name, icon: typeof a.icon === 'string' ? a.icon.slice(0, 16) : '', op: a.op, ...(tg ? { target: tg } : {}), map, link: ops[a.op].link ? a.link === true : false });
  }
  return out;
}
// the fields a panel may show for a section: whatever the section really has, apart from long text (the person's own words stay behind "read in full")
// (a function declaration, never a const: migrate() reaches this through xsNormalise while core.js is still loading, when neither this const nor SN exist yet.
//  Until the registry exists it answers null, meaning "cannot narrow yet": the fields stored with the section were already cleaned when it was saved)
function pkaRelOk(t) {
  if (t === 'tasks') return ['title', 'status', 'due-date', 'priority', 'tags', 'kind', 'class'];
  if (t === 'notes') return ['title', 'tags', 'updated'];
  let sn; try { sn = SN[t]; } catch (e) { return null; } // SN is a const of a later file: reading it while the app is starting throws (temporal dead zone)
  return sn ? sn.fields.filter(f => !f.detail).map(f => f.key) : ['title'];
}
function pkaKeepRelated(list) {
  const seen = {}, out = [];
  for (const r of (Array.isArray(list) ? list : []).slice(0, 4)) {
    const show = r && r.show === 'all' ? 'all' : 'linked'; // 0.10.2: "all" shows the first records of the whole section (it needs list_records, not links); "linked" (the default) only what this entry is linked to
    if (!r || typeof r !== 'object' || typeof r.target !== 'string' || !saTargetOk(r.target) || seen[r.target + show]) continue; seen[r.target + show] = 1; // a built-in section, or a slot of the pack (the section is the person's choice)
    const ok = pkaRelOk(r.target), f = (Array.isArray(r.fields) ? r.fields : []).filter(x => typeof x === 'string' && (!ok || ok.includes(x)));
    out.push({ target: r.target, fields: [...new Set(f.length ? f : ['title'])].sort(), title: String(r.title || '').trim().slice(0, 40), ...(show === 'all' ? { show, limit: Math.max(1, Math.min(20, r.limit | 0 || 10)) } : {}) });
  }
  return out;
}
// the permissions an action needs: [[target, cap], …]
const pkaNeeds = a => { const o = pkaOps()[a.op], t = o && ((o.dynamic || o.retarget) && a.target ? a.target : o.target); return o && t ? o.caps.map(c => [t, c]).concat(a.link && o.link ? [[t, 'link_records']] : []) : []; };
const pkaRelNeeds = r => (r.show === 'all' ? [[r.target, 'list_records'], [r.target, 'view_record_summary']] : [[r.target, 'view_relationships'], [r.target, 'view_record_summary']]);
// packClean hooks: the actions / related of a raw section, checked against what OpenTick can do AND against what the pack asks permission for (an action whose
// permissions are not in the manifest could never run, so it is reported and left out instead of failing later)
function packActionsClean(raw, section, warn, perms) {
  if (raw == null) return []; if (!Array.isArray(raw)) { warn.push(`“${section.name}”的操作格式不是 OpenTick 能理解的形式，因此已略过。`); return []; }
  const ops = pkaOps(), keep = pkaKeepActions(raw), asked = new Set(perms ? perms.sections.flatMap(s => s.capabilities.map(c => pkpKey(s.id, c.id))) : []);
  raw.forEach(a => { if (a && typeof a === 'object' && !ops[a.op]) warn.push(`“${section.name}”的操作“${pkS(a.name || a.id, 40) || '?'}”执行的是 OpenTick 无法执行的操作，因此已略过。`); });
  return keep.filter(a => {
    const miss = pkaNeeds(a).map(([t, c]) => pkpKey(t, c)).filter(k => !asked.has(k)); if (miss.length) { warn.push(`“${section.name}”的操作“${a.name}”需要扩展包未请求的权限（${miss.join(', ')}），因此已略过。`); return false; }
    if (pkaOps()[a.op].maps === null) { // which fields it fills: a built-in section can be checked now (a slot or a section of its own cannot: that is checked when the action runs)
      const w = a.target === 'tasks' ? ['title', 'notes', 'due', 'due-date', 'priority', 'tags', 'kind', 'class'] : typeof snWritable === 'function' ? snWritable(a.target) : null, bad = w ? Object.keys(a.map).filter(k => !w.includes(k)) : [];
      for (const k of bad) { warn.push(`“${section.name}”的操作“${a.name}”填充“${k}”，但该字段无法写入 ${a.target}，因此该部分已略过。`); delete a.map[k]; }
      if (!Object.keys(a.map).length && a.op !== 'delete_record') { warn.push(`“${section.name}”的操作“${a.name}”不填充任何内容，因此已略过。`); return false; }
    }
    return true; });
}
function packRelatedClean(raw, section, warn, perms) {
  if (raw == null) return []; if (!Array.isArray(raw)) { warn.push(`“${section.name}”的关联面板格式不是 OpenTick 能理解的形式，因此已略过。`); return []; }
  const asked = new Set(perms ? perms.sections.flatMap(s => s.capabilities.map(c => pkpKey(s.id, c.id))) : []);
  return pkaKeepRelated(raw).filter(r => { const miss = pkaRelNeeds(r).map(([t, c]) => pkpKey(t, c)).filter(k => !asked.has(k)); if (miss.length) warn.push(`“${section.name}”中针对 ${r.target} 的关联面板需要扩展包未请求的权限（${miss.join(', ')}），因此已略过。`); return !miss.length; });
}
// the manifest a set of sections needs for its own actions and panels (used when sections are exported as a pack)
function pkaPermsFor(sections) {
  const by = {};
  for (const sec of sections) {
    for (const a of sec.actions || []) for (const [t, c] of pkaNeeds(a)) { const sc = (by[t] = by[t] || {})[c] = by[t][c] || pkpDefaultScope(t, c); if (c === 'update_specific_fields' && pkaOps()[a.op].maps === null && sc && Object.keys(a.map || {}).length) sc.fields = pkpSort([...(sc.fields || []), ...Object.keys(a.map)]); } // (an action that fills fields needs those fields in its permission; never wider records than the default)
    for (const r of sec.sync || []) for (const [t, c] of pksyNeeds(r)) { const sc = (by[t] = by[t] || {})[c] = by[t][c] || pkpDefaultScope(t, c); if (c === 'view_record_summary') sc.fields = pkpSort([...(sc.fields || []), ...pksyFieldsOf(r)]); }
    if ((sec.reminders || []).length) (by.reminders = by.reminders || {}).create_reminder = by.reminders.create_reminder || pkpDefaultScope('reminders', 'create_reminder');
    for (const r of sec.related || []) for (const [t, c] of pkaRelNeeds(r)) { const sc = (by[r.target] = by[r.target] || {})[c] = by[r.target][c] || pkpDefaultScope(t, c); if (c === 'view_record_summary') sc.fields = pkpSort([...(sc.fields || []), ...r.fields]); }
  }
  const ids = Object.keys(by); if (!ids.length) return null;
  return { sections: ids.map(t => ({ id: t, reason: '供这些分区的操作和面板使用。', capabilities: Object.keys(by[t]).map(c => ({ id: c, scope: by[t][c], required: false })) })) };
}
// {fieldKey} in a map → the entry's value (the pack's keys were turned into the section's field ids when it was installed); {fieldKey.ref} → the raw reference of a reference field (to fill a field that points at a record)
const pkaFill = (tpl, sec, e) => String(tpl || '').replace(/\{([\w-]{1,24})(\.ref)?\}/g, (m, k, raw) => { if (k === 'title') return e.title || ''; const f = sec.fields.find(x => x.id === k); if (!f) return ''; if (raw) { if (f.type !== 'reference') return ''; const v = e.vals[f.id]; return String(Array.isArray(v) ? v[0] || '' : v || ''); } return xfdFill(sec, e, f); }).trim();
// what an action's map says, as data for the API: a field of a list type is split at spaces and commas, a yes/no is read as words, empty values are left out (an action never clears what it has nothing for)
function pkaData(action, sec, e) {
  const ad = saAdapter(saConcrete(sec.packId, action.target)), ty = {}; if (ad) for (const f of ad.fields()) ty[f.key] = f.type; const out = {};
  for (const [k, t] of Object.entries(action.map || {})) { const v = pkaFill(t, sec, e); if (v === '') continue; out[k] = ty[k] === 'tags' || ty[k] === 'list' ? v.split(/[\s,]+/).filter(Boolean) : ty[k] === 'yes/no' ? /^(true|yes|1|done|y)$/i.test(v) : v; }
  return out;
}
/* undo of what a button changed or removed: the records the action may touch are copied first; Undo puts back each one that is still exactly as the action left it
   (anything you or a sync changed in the meantime is left alone, so Undo can never overwrite newer work). Memory only: nothing is stored, and it ends with the toast. */
const PKA_COLL = { focus: [], calendar: [], stats: [], history: [], files: [], boards: ['boards', 'tasks'], daysoff: ['school'], tags: ['tags', 'tasks', 'notes', 'contacts', 'templates'], settings: [], drawings: ['drawings'], tasks: ['tasks'], notes: ['notes'], habits: ['habits'], projects: ['projects', 'notes'], contacts: ['contacts', 'tasks', 'notes', 'school', 'centries'], countdowns: ['countdowns'], classes: ['school', 'tasks'], lessons: ['school', 'tasks'], periods: ['school', 'tasks'], timezones: ['zones'], templates: ['templates'], lists: ['lists'], slots: ['slots', 'tasks'] };
const pkaColls = rt => (/^sec:/.test(rt) ? ['centries'] : PKA_COLL[rt] || []);
const pkaSame = r => canon({ ...r, u: 0 });
function pkaPlan(rt) {
  if (rt === 'settings' && typeof stgSnap === 'function') { const snap = stgSnap(); return { done() { const after = stgSnap(); return () => stgRestore(snap, after); } }; } // the allow-listed settings are put back one by one, and only the ones still as the pack left them
  const cs = pkaColls(rt), before = {};
  if (!cs.length) return { done() { return null; } }; // (nothing the app could put back, so no Undo is offered)
  for (const c of cs) before[c] = new Map((S[c] || []).map(r => [r.id, pkaClone(r)]));
  return { done() {
    const after = {}; for (const c of cs) after[c] = new Map((S[c] || []).map(r => [r.id, pkaSame(r)]));
    return () => { let n = 0; for (const c of cs) for (const [id, snap] of before[c]) { const cur = (S[c] || []).find(r => r.id === id); if (!cur) { S[c].push(pkaClone(snap)); n++; } else if (after[c].get(id) === pkaSame(cur) && pkaSame(cur) !== pkaSame(snap)) { pkaRestore(cur, snap); n++; } } if (n) save(); return n; };
  } };
}
const pkaWord = (sec, action) => { const ad = saAdapter(saConcrete(sec.packId, action.target)); return ad ? pkaZh(ad.name) : action.target; };
// the sentence the person is asked to confirm before an action changes or removes something that already exists
function pkaConfirmText(sec, e, action, id) {
  const ad = saAdapter(saConcrete(sec.packId, action.target)), sect = ad ? pkaZh(ad.name) : '此分区', who = sec.pack || '扩展包', rec = id && ad && ad.find(id), label = rec ? (ad.label(rec) || '无标题') : '';
  const sets = () => { const d = pkaData(action, sec, e), nm = k => { const f = ad && ad.fields().find(x => x.key === k); return f ? f.name : k; }; return Object.keys(d).map(k => `${nm(k)}: ${String(Array.isArray(d[k]) ? d[k].join(' ') : d[k]).slice(0, 60)}`).join('; '); };
  if (action.op === 'delete_record') return `从${sect}删除“${label}”？${who}请求了此操作。${saAdapter(saConcrete(sec.packId, action.target)) && action.target === 'tasks' ? '它会移到回收站。' : '之后你可以立即撤销。'}`;
  if (action.op === 'edit_record') return `更改${sect}中的“${label}”？${who}将设置：${sets() || '无'}。`;
  const n = (e.links || []).filter(l => l.t === saConcrete(sec.packId, action.target)).length; return `更改与此条目关联的 ${n} 个${sect}？${who}将设置：${sets() || '无'}。`;
}
const pkaAsksFirst = a => a.op === 'edit_record' || a.op === 'update_linked' || a.op === 'delete_record';
// the record the person chose in the picker (edit_record, delete_record): the permission is checked again for THAT record, so "records it made" or "linked to it" still holds
function pkaRunPicked(sec, e, action, id) {
  const packId = sec.packId, api = pkApi(packId), rt = saConcrete(packId, action.target) || action.target, plan = pkaPlan(rt);
  const r = action.op === 'delete_record' ? api.remove(action.target, id) : api.update(action.target, id, pkaData(action, sec, e)); if (!r.ok) return r; return { ok: true, changed: 1, undo: plan.done() };
}
function pkaRun(sec, e, action) {
  const packId = sec.packId, api = pkApi(packId), need = pkaNeeds(action), miss = need.map(([t, c]) => pkCan(packId, t, c)).filter(r => !r.ok);
  if (miss.length) { for (const m of miss) pkAudit({ packId, op: action.op, target: sec.id, rec: e.id, ok: false, cap: m.missing, why: m.why }); return { ok: false, missing: miss.map(m => m.missing), why: miss[0].why }; }
  const o = pkaOps()[action.op], map = k => pkaFill(action.map[k], sec, e), tgt = action.target || o.target;
  if (action.op === 'create_task' || action.op === 'create_note') {
    const data = action.op === 'create_task' ? { title: map('title') || e.title, due: map('due'), notes: map('notes'), priority: +map('priority') || 0, tags: map('tags').split(/[\s,]+/).filter(Boolean) } : { title: map('title') || e.title, body: map('body'), tags: map('tags').split(/[\s,]+/).filter(Boolean) };
    const r = api.create(o.target, data); if (!r.ok) return r; if (action.link) { const l = api.link(e.id, o.target, r.id); if (!l.ok) return { ...l, created: r.id }; } save(); return { ok: true, made: r.id };
  }
  if (action.op === 'create_record') {
    const data = pkaData(action, sec, e); if (!Object.keys(data).length) return { ok: false, why: '新记录没有可填写的内容。' };
    const r = api.create(tgt, data); if (!r.ok) return r; if (action.link) { const l = api.link(e.id, tgt, r.id); if (!l.ok) return { ...l, created: r.id }; } save(); return { ok: true, made: r.id };
  }
  if (action.op === 'complete_linked' || action.op === 'reopen_linked') {
    const ids = api.links(e.id, tgt); if (!ids.ok) return ids; let n = 0, fail = null; const plan = pkaPlan(saConcrete(packId, tgt) || tgt);
    for (const id of ids.ids) { const r = action.op === 'complete_linked' ? api.complete(tgt, id) : api.reopen(tgt, id); if (r.ok) n++; else fail = fail || r; }
    return { ok: n > 0 || !fail, changed: n, why: fail ? fail.why : '', missing: fail ? [fail.missing] : [], ...(n ? { undo: plan.done() } : {}) };
  }
  if (action.op === 'update_linked') {
    const ids = api.links(e.id, tgt); if (!ids.ok) return ids; const data = pkaData(action, sec, e); if (!Object.keys(data).length) return { ok: false, why: '没有可更改的内容。' };
    let n = 0, fail = null; const plan = pkaPlan(saConcrete(packId, tgt) || tgt);
    for (const id of ids.ids) { const r = api.update(tgt, id, data); if (r.ok) n++; else fail = fail || r; }
    return { ok: n > 0 || !fail, changed: n, why: fail ? fail.why : '', missing: fail ? [fail.missing] : [], ...(n ? { undo: plan.done() } : {}) };
  }
  return { ok: false, why: '该操作需要你先选择内容。' }; // link_*, edit_record, delete_record: the picker (packpermui.js) searches, shows titles, and acts on the one chosen
}

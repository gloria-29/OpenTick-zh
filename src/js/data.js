/* OpenTick data: deleting everything, and imports that replace what is there.
   Both go through one confirmation dialog and one function (wipeAll). Before anything is deleted a restore point is written
   (a tagged automatic backup the daily copy cannot overwrite), and the toast that follows offers Undo. */

// what a person would call their data, counted the way they see it (no Inbox, no trash, no finished repeats)
function dataCounts() {
  const t = S.tasks.filter(x => !x.deleted && !x.log).length;
  return { tasks: t, lists: S.lists.filter(l => l.id !== 'inbox').length, notes: S.notes.length, templates: (S.templates || []).length, countdowns: (S.countdowns || []).length, zones: (S.zones || []).length, boards: (S.boards || []).length, contacts: (S.contacts || []).length, sections: (S.csections || []).length, entries: (S.centries || []).length, habits: S.habits.length, projects: S.projects.length, slots: S.slots.length, school: S.school.filter(r => r.k !== 'cfg' && r.k !== 'period').length, classes: S.school.filter(r => r.k === 'subject').length, lessons: S.school.filter(r => r.k === 'lesson').length,
    files: [...S.tasks, ...S.notes, ...S.slots].reduce((n, o) => n + ((o.files || []).length), 0) };
}
const PLURAL_ZH = { task: '个任务', 'new task': '个新任务', list: '个清单', project: '个项目', note: '篇笔记', 'new note': '篇新笔记', template: '个模板', countdown: '个倒计时', board: '个看板', contact: '位联系人', 'custom section': '个自定义分区', 'custom entry': '个自定义条目', 'time zone': '个时区', habit: '个习惯', 'timetable slot': '个时间表时段', class: '门课程', lesson: '节课时', 'other class item': '个其他课程项', 'attached file': '个附件', section: '个分区', entry: '个条目', record: '条记录', icon: '个图标', 'icon set': '套图标', pack: '个扩展包', 'pack update': '个扩展包更新', permission: '项权限', warning: '条警告', day: '天', hour: '小时', minute: '分钟', session: '次专注', 'restore point': '个恢复点', 'empty or broken entry': '个空条目或损坏条目', 'broken entry': '个损坏条目', 'task field': '个任务字段', 'quick button': '个快捷按钮', 'new field': '个新字段', 'new entry': '个新条目', reference: '条引用', problem: '个问题', thing: '项', count: '次计数', button: '个按钮', theme: '个主题', item: '个项目' };
const plural = (n, w) => `${n} ${PLURAL_ZH[w] || w}`;
function dataCountsText(c = dataCounts()) {
  const out = [];
  if (c.tasks) out.push(plural(c.tasks, 'task')); if (c.lists) out.push(plural(c.lists, 'list')); if (c.projects) out.push(plural(c.projects, 'project'));
  if (c.notes) out.push(plural(c.notes, 'note')); if (c.templates) out.push(plural(c.templates, 'template')); if (c.countdowns) out.push(plural(c.countdowns, 'countdown')); if (c.boards) out.push(plural(c.boards, 'board')); if (c.contacts) out.push(plural(c.contacts, 'contact')); if (c.sections) out.push(plural(c.sections, 'custom section')); if (c.entries) out.push(plural(c.entries, 'custom entry').replace('entrys', 'entries')); if (c.zones) out.push(plural(c.zones, 'time zone')); if (c.habits) out.push(plural(c.habits, 'habit')); if (c.slots) out.push(plural(c.slots, 'timetable slot')); if (c.classes) out.push(plural(c.classes, 'class')); if (c.lessons) out.push(plural(c.lessons, 'lesson'));
  { const rest = (c.school || 0) - (c.classes || 0) - (c.lessons || 0); if (rest > 0) out.push(plural(rest, 'other class item')); } if (c.files) out.push(plural(c.files, 'attached file'));
  return out.length ? out.join('、') : '暂无数据';
}
// the bytes of attachments live in IndexedDB; this drops every one of them
async function filesWipe() {
  try {
    const keys = (await idb('readonly', s => s.getAllKeys())) || [];
    for (const k of keys) if (/^file:/.test(k)) await idb('readwrite', s => s.delete(k));
    if (typeof FILE_URL !== 'undefined') { for (const u of FILE_URL.values()) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } } FILE_URL.clear(); }
  } catch (e) { /* storage is optional */ }
}
const EMPTY_DATA = () => ({ v: 1, pomo: [], ...Object.fromEntries(COLL.map(c => [c, []])) });
// Delete everything: tasks, lists, projects, notes, habits, timetable, tags, focus log and history. Sync sees it as a deliberate deletion.
//   o.settings  also reset the settings (theme, layout, sounds)       o.files  also delete the attachments' bytes (default yes)
// Resolves to the key of the restore point (or '' when none could be written).
async function wipeAll(o = {}) {
  let key = ''; try { key = (await snapSave(true, 'before-delete')) || ''; } catch (e) { key = ''; }
  if (typeof lacctForget === 'function') lacctForget(); // this device is unlinked from the library account too
  const d = EMPTY_DATA(); if (!o.settings) d.settings = S.settings;
  S.history = []; S.activity = actNew(); // the log and the Statistics tally go with the data
  replaceAll(d, { wipeActs: true });
  if (o.files !== false) await filesWipe();
  if (o.settings && typeof csoundWipe === 'function') await csoundWipe(); // the settings go back to their defaults, and so does the sound
  S.fired = {}; histNote('delete', '已删除全部数据'); if (typeof integReset === 'function') integReset(); save(); flush(); // (a deliberate wipe is not "data went missing")
  U.nav = 'today'; U.page = 'tasks'; U.sel = null; U.noteSel = null; U.q = ''; U.tagSel = []; U.bsel = null;
  if (typeof nsClear === 'function') nsClear(); // where the person was in their notes goes with the notes
  if (typeof applyTheme === 'function') applyTheme();
  return key;
}

/* ---------- the confirmation dialog ----------
   askWipe({ title, lead, ok, typed, settings }) -> null (cancelled) or { settings, files }.
   typed: the button stays off until DELETE is typed. */
function askWipe(o = {}) {
  const c = dataCounts();
  return new Promise(res => {
    const done = v => { closeModal(); res(v); };
    openModal(`<h3 class="wipe-h">${ic('alert', 20)} ${esc(o.title || '删除全部数据？')}</h3>
<p>${o.lead || '这将永久删除这台设备上的全部数据。'}</p>
<div class="wipe-now"><small>你目前有</small><b>${esc(dataCountsText(c))}</b></div>
${Sync.on ? `<p class="wipe-warn">${ic('cloud', 14)} 同步已开启，此次删除也会同步到你的其他设备。</p>` : ''}
<div class="wipe-opts">${c.files ? '<label class="chkl"><input type="checkbox" data-w="files" checked> 同时删除这台设备上的附件</label>' : ''}${o.settings ? '<label class="chkl"><input type="checkbox" data-w="settings"> 同时重置设置（主题、布局、声音）</label>' : ''}</div>
<p class="hint">会先保存一个恢复点：<b>设置 → 自动备份</b>，也可以在删除后立即点「撤销」。</p>
${o.typed ? '<label class="wipe-type"><span>输入<b>删除</b>以确认</span><input id="wipe-t" autocomplete="off" spellcheck="false" placeholder="删除"></label>' : ''}
<div class="mact"><button data-m="no" autofocus>取消</button><button class="danger" data-m="ok"${o.typed ? ' disabled' : ''}>${esc(o.ok || '删除全部数据')}</button></div>`, m => {
      const ok = $('[data-m=ok]', m), t = $('#wipe-t', m), no = $('[data-m=no]', m); if (no && no.focus) no.focus();
      const read = () => ({ settings: !!(($('[data-w=settings]', m) || {}).checked), files: !$('[data-w=files]', m) || $('[data-w=files]', m).checked });
      if (t) t.oninput = () => { ok.disabled = t.value.trim() !== '删除'; };
      m.onclick = e => { const b = e.target.closest('[data-m]'); if (b) { if (b.dataset.m === 'ok' && !b.disabled) done(read()); else if (b.dataset.m === 'no') done(null); } else if (e.target.classList.contains('mback')) done(null); };
    }, 'wipe');
  });
}
const afterWipe = (key, what) => { sfx('trash'); refresh(); toast(what, key ? { label: '撤销', fn: async () => { try { await snapRestore(key); U.nav = 'today'; U.page = 'tasks'; render(); toast('已恢复'); } catch (e) { toast('无法撤销：' + (e.message || e)); } } } : undefined); };
async function deleteEverything() {
  const o = await askWipe({ title: '删除全部数据？', lead: '这台设备上的全部任务、清单、项目、笔记、习惯和时间表时段都会被删除。恢复点过期后将无法撤销。', ok: '删除全部数据', typed: true, settings: true });
  if (!o) return false;
  const key = await wipeAll(o); afterWipe(key, '已删除全部数据'); return true;
}

/* ---------- importing a backup: merge or replace ---------- */
// merge: records from the file are combined with yours (the more recently edited copy of the same item wins); nothing is deleted
function backupMerge(d) {
  const before = dataCounts(); applyMerged(mergeData(snapshot(), d)); save(); flush();
  const after = dataCounts(); return { tasks: Math.max(0, after.tasks - before.tasks), notes: Math.max(0, after.notes - before.notes) };
}
// a backup file's text -> the data (null when the person cancels the passphrase). An encrypted backup is opened with this vault's key, or the passphrase / recovery key typed for it.
async function backupParse(txt) {
  let d; try { d = JSON.parse(txt); } catch (e) { throw new Error('这不是 OpenTick 备份文件'); }
  if (d && d.app === 'opentick' && d.enc) {
    if (!vIsEnv(d)) throw new Error('这个加密备份已损坏');
    if (!vaultAvail()) throw new Error('这个备份已加密，而当前浏览器无法解密（需要 https）');
    const plain = await vaultOpenFile(d, 'backup'); if (plain == null) return null;
    d = JSON.parse(plain);
  }
  return d;
}
async function importData(given) { // given: the text of a backup that was already read (restoring one from the backup folder); otherwise the person picks a file
  try {
    const txt = typeof given === 'string' ? given : await pickText(); if (!txt) return;
    const d = await backupParse(txt); if (d === null) return;
    if (d) delete d._app;
    if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.lists)) throw new Error('这不是 OpenTick 备份文件');
    const n = d.tasks.filter(t => !t.deleted && !t.log).length, nn = (d.notes || []).length;
    const how = await new Promise(res => {
      const done = v => { closeModal(); res(v); };
      openModal(`<h3>导入此备份</h3><p>文件中包含 <b>${plural(n, 'task')}</b>${nn ? ` 和 <b>${plural(nn, 'note')}</b>` : ''}。你目前有 <b>${esc(dataCountsText())}</b>。</p>
<div class="imp-how2" role="radiogroup"><label class="opt on"><input type="radio" name="bk" value="merge" checked><span><b>合并到现有数据</b><small>添加新内容。如果同一项目两边都有，以最近编辑的版本为准。不会删除任何数据。</small></span></label>
<label class="opt rep"><input type="radio" name="bk" value="replace"><span><b>替换全部数据</b><small>先删除全部现有数据，再导入文件，最终只保留文件中的内容。</small></span></label></div>
<div class="mact"><button data-m="no">取消</button><button class="pri" data-m="ok">合并</button></div>`, m => {
        const ok = $('[data-m=ok]', m), sel = () => ($('input[name=bk]:checked', m) || {}).value || 'merge';
        m.onchange = e => { if (e.target.name !== 'bk') return; $$('.opt', m).forEach(l => l.classList.toggle('on', l.contains(e.target))); const r = sel() === 'replace'; ok.textContent = r ? '替换全部数据…' : '合并'; ok.classList.toggle('danger', r); ok.classList.toggle('pri', !r); };
        m.onclick = e => { const b = e.target.closest('[data-m]'); if (b) done(b.dataset.m === 'ok' ? sel() : null); else if (e.target.classList.contains('mback')) done(null); };
      });
    });
    if (!how) return;
    if (how === 'merge') { const r = backupMerge(d); histNote('import', `已合并备份（${plural(r.tasks, 'new task')}）`, 'import'); save(); applyTheme(); sfx('done'); refresh(); toast(`已合并：${plural(r.tasks, 'new task')}${r.notes ? `、${plural(r.notes, 'new note')}` : ''}`); return; }
    const o = await askWipe({ title: '用此备份替换全部数据？', lead: `会先删除你现有的全部数据，再导入备份（${esc(plural(n, 'task'))}）。`, ok: '替换全部数据' });
    if (!o) return;
    const key = await wipeAll({ settings: false, files: o.files });
    replaceAll(d); histNote('import', `已导入备份（${plural(n, 'task')}）`, 'import'); save(); applyTheme(); U.nav = 'today'; U.page = 'tasks'; U.sel = null; render(); afterWipe(key, `已替换为备份内容（${plural(n, 'task')}）`);
  } catch (e) { toast('导入失败：' + (e.message || e)); }
}

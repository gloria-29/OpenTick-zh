/* OpenTick packs: a pack is one small JSON file that carries sections (xsections.js), themes (themes.js), icon sets (icopack.js), extra fields for tasks and
   notes (packext.js) and/or quick buttons (qbtn.js) from one person to another. Bundles (packbundle.js) list packs to install with one code; updating a pack
   in place is packupd.js. Packs come from a file, from pasted text, or from the pack library (packlib.js: browse it, or type a code). All of them go through the
   same checks and the same install step, which live here.
   A pack is DATA, and from format 6 the ONE place it can carry code is a panel with code (packjs.js): off until the person turns it on, for that exact code, on that
   device, in a sandbox with no network (docs/PACKS.md, Panels). It cannot contain scripts anywhere else, or remote files: a section is fields and entries (and a look chosen from a few options, packui.js),
   a theme is colour variables plus optional CSS that is cleaned and scoped to that theme (themes.js), an icon set is drawings rebuilt from an allow-list of
   SVG shapes. Everything in it is checked and cut down to size before anything is kept (packClean); nothing in a file is ever run (except such a panel) or inserted as HTML.
   Installing only adds, and never reads anything from the person's data; what a pack may DO (buttons, extra fields, tasks, reminders) it has to ask for
   (packperm.js) and nothing is allowed until the person says so. An update of a pack that is already installed changes its own parts in place, matched by
   their stable keys, and keeps what the person typed (packupd.js).
   The format is documented for authors in the library (JebbyCodes/OpenTick-Packs, docs/) and in summary in docs/PACKS.md.
     { opentick: 'pack', format: 1 | 2 | 3 | 4 | 5, id, name, version, author, description, license, homepage, requires { app },
       permissions: { sections: [{ id, reason, capabilities: [{ id, scope, required, reason }] }] }   (format 2: what the pack asks to be allowed; packperm.js)
       sections: [{ key, name, icon, color, title, view, checkable, sort { f, dir }, group, fields: [{ key, name, type, opts }],
                    entries: [{ key, title, vals { key: value }, notes, done }], ui { … } (format 3: packui.js),
                    actions: [{ id, name, icon, op, map, link }], related: [{ target, fields, title }] }],   (format 2: packapi.js)
       format 2 also: a field can have formula (type calculated), description, placeholder, default, required, min, max, minLength, maxLength, integer, format { … },
                    group and visibleWhen; a section can have groups and templates, and the type multiselect (packfields.js)
       themes: [{ name, base, vars { '--bg': '#…' }, css, options [{ id, type, … }] }],
       format 3 also: extends [{ target, key, name, fields }], buttons [{ id, name, icon, act, … }], icons [{ key, name, style, weight, replace, add }] } */
const PACK_FORMAT = 6, PACK_MAX_BYTES = 2 * 1024 * 1024, PACK_LIMIT = { sections: 12, fields: 24, entries: 500, themes: 6 };
const pkS = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
const PK_TYPES = ['text', 'note', 'number', 'date', 'check', 'select', 'rating', 'url', 'tags', 'multiselect', 'calculated', 'reference'];
const pkColor = v => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(v || '').trim()) ? String(v).trim() : '');
const pkHttp = v => { const u = pkS(v, 300); return /^https?:\/\/[^\s<>"']+$/i.test(u) ? u : ''; };
// a theme value is a colour or a shadow: letters, digits, # ( ) , . % / - and spaces; never anything that could load or run something
// (a value that is too long is refused, not cut: a cut shadow or colour could leave a bracket open and swallow the rules after it)
function pkThemeVal(v) {
  const x = typeof v === 'string' ? v.trim() : ''; if (!/^[#\w\s().,%/-]{1,80}$/.test(x) || /url|expression|javascript|import|var\(/i.test(x)) return '';
  let depth = 0; for (const ch of x) { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) return ''; }
  return depth === 0 ? x : '';
}
const pkSlug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
function pkValue(f, v) { // one entry value cut to its field's type; null = drop it (whether it is one of the choices, in range, a web address: pkfCheck)
  if (v == null || v === '' || f.type === 'calculated') return null;
  if (f.type === 'multiselect') return Array.isArray(v) ? v.map(x => pkS(x, 40)).filter(Boolean).slice(0, 30) : null;
  if (f.type === 'reference') { // in a pack file a reference names an entry of the pack itself: '@<entry key>' (same section) or '@<section key>/<entry key>'; a live record reference (an installed section) is kept as it is
    const ok = x => typeof x === 'string' && (/^@[\w-]{1,40}(\/[\w-]{1,40})?$/.test(x) || saRefParse(x)), l = (Array.isArray(v) ? v : [v]).filter(ok).slice(0, 30); return l.length ? (f.ref && f.ref.multi ? l : l[0]) : null; }
  if (f.type === 'number') { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : null; }
  if (f.type === 'check') return v === true || v === 'true' ? true : null;
  if (f.type === 'rating') { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : null; }
  if (f.type === 'date') return /^\d{4}-\d\d-\d\d$/.test(String(v)) ? String(v) : null;
  if (f.type === 'tags') return Array.isArray(v) ? v.map(x => pkS(x, 40).toLowerCase().replace(/^#/, '')).filter(Boolean).slice(0, 20) : null;
  if (typeof v === 'object') return null;
  return pkS(v, f.type === 'note' ? 5000 : 500) || null;
}
// raw parsed JSON -> { pack, warnings } (a clean copy that holds only what the format knows) or an Error saying what is wrong
/* Format 6 (0.11): each part of it is read by the module that owns it, registered here with pk6Register({ id, read(raw, pack, warn), need(pack), has(pack), install(pack, src) }):
     read     takes what the file says (raw) and adds the cleaned parts to the pack (never trusts raw), adding a sentence to `warn` for anything it leaves out
     need     true when the pack uses something only format 6 has (packFormatNeeded then answers 6)       has   true when the pack holds something of this module's own (so a pack with nothing else in it is not empty)
     install  called by packInstall after the sections are made (optional)
   The modules are packsync.js, packdraw.js, packjs.js, packembed.js and packlook.js; they load after this file. */
const PK6 = [];
function pk6Register(m) { const i = PK6.findIndex(x => x.id === m.id); if (i >= 0) PK6[i] = m; else PK6.push(m); return m; }
function pk6Each(fn, label, warn) { for (const m of PK6) { try { fn(m); } catch (e) { if (warn) warn.push(`此扩展包的一部分（${m.id}）无法读取，已略过。`); if (typeof logW === 'function') logW('packs', label + ' failed', { id: m.id, err: e }); } } }
function packClean(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.opentick !== 'pack') throw new Error('这不是 OpenTick 扩展包。扩展包文件以 "opentick": "pack" 开头。');
  const fmt = Number(raw.format); if (!Number.isInteger(fmt) || fmt < 1) throw new Error('此扩展包未说明所用格式。');
  const warn = [], arr = v => (Array.isArray(v) ? v : []);
  // a pack made for a newer OpenTick is read as far as this one understands it and the person is told: never an error (0.10)
  if (fmt > PACK_FORMAT) warn.push(`此扩展包使用格式 ${fmt}，比此 OpenTick 能理解的格式（${PACK_FORMAT}）更新。仍会打开 OpenTick 能识别的部分；其余部分请更新 OpenTick 后查看。`);
  const req = raw.requires && typeof raw.requires === 'object' ? raw.requires : {}, need = pkS(req.app, 20).replace(/^[>=~^\s]+/, '');
  if (/^\d+\.\d+\.\d+/.test(need) && typeof APP_VERSION === 'string' && typeof updNewer === 'function' && updNewer(need, APP_VERSION)) warn.push(`此扩展包适用于 OpenTick ${need} 或更高版本，当前版本为 ${APP_VERSION}。应该仍可使用，但部分内容可能缺失或显示不同。更新 OpenTick 可获得完整体验。`);
  const pack = { id: pkSlug(raw.id || raw.name) || 'pack', name: pkS(raw.name, 60) || '未命名扩展包', version: pkS(raw.version, 20), author: pkS(raw.author, 60), description: pkS(raw.description, 300), license: pkS(raw.license, 40), homepage: pkHttp(raw.homepage), ...(/^\d+\.\d+\.\d+/.test(need) ? { requires: need } : {}), sections: [], themes: [] };
  if (arr(raw.sections).length > PACK_LIMIT.sections) warn.push(`仅读取了前 ${PACK_LIMIT.sections} 个分区。`);
  const perms = typeof packPermsClean === 'function' ? packPermsClean(raw.permissions, pack, warn) : null; if (perms) pack.permissions = perms;
  const XM = {}, shells = typeof pkxShells === 'function' ? pkxShells(raw.extends, warn, XM) : []; // (fields for tasks and notes are read like a section's, then taken out again: packext.js)
  for (const rs of [...arr(raw.sections).slice(0, PACK_LIMIT.sections), ...shells]) {
    if (!rs || typeof rs !== 'object') continue;
    const name = pkS(rs.name, 40); if (!name) { warn.push('已跳过一个没有名称的分区。'); continue; }
    const keys = new Set(), fields = [], rawFields = [];
    for (const rf of arr(rs.fields).slice(0, PACK_LIMIT.fields)) {
      if (!rf || typeof rf !== 'object') continue;
      let key = /^[\w-]{1,24}$/.test(String(rf.key || '')) ? String(rf.key) : 'f' + (fields.length + 1); while (keys.has(key)) key += 'x'; keys.add(key);
      const type = PK_TYPES.includes(rf.type) ? rf.type : (warn.push(`“${name}”的一个字段类型未知，已改为文本。`), 'text'), fname = pkS(rf.name, 40) || '字段';
      if (type === 'reference' && fmt < 4) warn.push(`“${name}”中的“${fname}”是引用字段，需要扩展包格式 4（此扩展包声明为格式 ${fmt}）。旧版 OpenTick 会将其显示为文本。`);
      const opts = type === 'select' || type === 'multiselect' ? [...new Set(arr(rf.opts).map(o => pkS(o, 40)).filter(Boolean))].slice(0, 30) : [];
      fields.push({ key, name: fname, type, opts, ...(type === 'calculated' ? { formula: xfdFormula(rf.formula) } : {}), ...(type === 'reference' ? { ref: pkRefIn(rf.ref) } : {}), ...pkfExtras(rf, type, opts, `“${fname}” in “${name}”`, warn) }); rawFields.push(rf);
    }
    const adv = pkfSection(rs, name, fields, rawFields, warn); // groups, templates, visibleWhen and formulas: they need every key to be known
    const sorts = rs.sort && typeof rs.sort === 'object' ? rs.sort : {}, entries = [], ekeys = new Set(); let dropped = 0, calcSkipped = 0;
    if (arr(rs.entries).length > PACK_LIMIT.entries) warn.push(`仅读取了“${name}”的前 ${PACK_LIMIT.entries} 个条目。`);
    for (const re of arr(rs.entries).slice(0, PACK_LIMIT.entries)) {
      if (!re || typeof re !== 'object') continue;
      const vals = {}, rv = re.vals && typeof re.vals === 'object' && !Array.isArray(re.vals) ? re.vals : {};
      for (const k of Object.keys(rv)) if (!keys.has(k)) dropped++;
      for (const f of fields) {
        const given = rv[f.key] != null && rv[f.key] !== '' && rv[f.key] !== false;
        if (f.type === 'calculated') { if (given) calcSkipped++; continue; } // (a calculated value is worked out, not kept)
        const v = pkValue(f, rv[f.key]); if (v != null && (f.type === 'reference' || !xfdTypeBreak(f, v)) && !xfdBreaks(f, v)) vals[f.key] = v; else if (given) dropped++;
      }
      let ek = pkSlug(re.key).slice(0, 40); if (ek && ekeys.has(ek)) { warn.push(`“${name}”中有两个条目共用键“${ek}”；第二个条目没有键。`); ek = ''; } if (ek) ekeys.add(ek); // (a key is what lets an update add new entries without touching the ones you already have)
      entries.push({ ...(ek ? { key: ek } : {}), title: pkS(re.title, 200), vals, notes: pkS(re.notes, 5000), done: re.done === true });
    }
    if (calcSkipped) warn.push(`已忽略“${name}”中计算字段的 ${calcSkipped} 个值：计算字段会自行算出值。`);
    const needs = entries.filter(en => xfdProblems({ fields: fields.filter(f => f.type !== 'reference').map(f => ({ ...f, id: f.key })) }, en.vals).length).length; // (a reference in a file names entries of the pack: it is settled when the pack goes in)
    if (needs) warn.push(`“${name}”中有 ${needs} 个条目缺少必填值，将标记为需要处理。`);
    if (rs.group && !fields.some(f => f.key === rs.group && (f.type === 'select' || f.type === 'check'))) warn.push(`“${name}”按“${pkS(rs.group, 24)}”分组，但该字段不是其选择字段或勾选字段，因此不分组。`);
    if (sorts.f && sorts.f !== 'title' && sorts.f !== 'created' && !keys.has(sorts.f)) warn.push(`“${name}”按“${pkS(sorts.f, 24)}”排序，但该字段不在其字段中，因此按添加日期排序。`);
    if (dropped) warn.push(`“${name}”中有 ${dropped} 个值不符合其字段，已略过。`);
    let skey = pkSlug(rs.key || name).slice(0, 24) || 's' + (pack.sections.length + 1); while (pack.sections.some(x => x.key === skey)) skey = skey.slice(0, 22) + 'x' + pack.sections.length; // (the section's stable identity across versions of the pack)
    const ui = typeof pkuClean === 'function' ? pkuClean(rs.ui, fields, name, warn) : null; // the section's own look (packui.js)
    pack.sections.push({ ...packSecExtras(rs, name, warn, perms, fields), ...(rs.__x === XM ? { x: { target: rs.__t, row: rs.__r } } : {}), key: skey, ...(ui ? { ui } : {}), name, icon: pkS(rs.icon, 16), color: pkColor(rs.color), title: pkS(rs.title, 30) || '名称', view: ['list', 'cards', 'table'].includes(rs.view) || (rs.view === 'board' && ui && ui.board) ? rs.view : 'list', checkable: rs.checkable === true, sort: { f: keys.has(sorts.f) || sorts.f === 'title' ? sorts.f : 'created', dir: sorts.dir === 'asc' ? 'asc' : 'desc' }, group: keys.has(rs.group) && fields.find(f => f.key === rs.group && (f.type === 'select' || f.type === 'check')) ? rs.group : '', fields, entries, ...(adv.groups.length ? { groups: adv.groups } : {}), ...(adv.templates.length ? { templates: adv.templates } : {}) });
  }
  pkRefPass(pack, perms, warn); // reference fields: the sections and slots they name must exist in this pack
  if (fmt < 2 && pack.sections.some(pkfSectionAdvanced)) warn.push('此扩展包使用了扩展包格式 2 的功能，但声明为格式 1。旧版 OpenTick 会显示错误。');
  const allowed = new Set(typeof THEME_VARS !== 'undefined' ? THEME_VARS.map(v => v[0]) : []);
  if (arr(raw.themes).length > PACK_LIMIT.themes) warn.push(`仅读取了前 ${PACK_LIMIT.themes} 个主题。`);
  for (const rt of arr(raw.themes).slice(0, PACK_LIMIT.themes)) {
    if (!rt || typeof rt !== 'object') continue; const name = pkS(rt.name, 40), vars = {};
    if (!name) { warn.push('已跳过一个没有名称的主题。'); continue; }
    for (const [k, v] of Object.entries(rt.vars && typeof rt.vars === 'object' ? rt.vars : {})) { const kk = String(k).startsWith('--') ? String(k) : '--' + k, val = pkThemeVal(v); if (!allowed.has(kk)) warn.push(`主题“${name}”包含“${kk}”，这不是主题颜色；已略过。`); else if (!val) warn.push(`主题“${name}”中“${kk}”的值不是纯色或阴影；已略过。`); else vars[kk] = val; }
    if (!vars['--bg'] || !vars['--text'] || !vars['--acc']) { warn.push(`主题“${name}”至少需要 --bg、--text 和 --acc，因此已跳过。`); continue; }
    const css = typeof rt.css === 'string' ? themeClean(rt.css).replace(/\/\*[\s\S]*?\*\//g, '').trim() : '', rawCss = typeof rt.css === 'string' ? rt.css.trim() : '';
    if (rawCss && !css) warn.push(`主题“${name}”的额外 CSS 中没有 OpenTick 可用的内容，已略过。`);
    else if (css.length > 100000) { warn.push(`主题“${name}”的额外 CSS 超过 100 KB，已略过。`); }
    else if (/url\(\s*['"]?\s*(?!data:(?:image|font)\/|#|\))/i.test(rawCss)) warn.push(`主题“${name}”的 CSS 请求了网络资源（图片和字体必须以数据形式嵌入）；这些部分已移除。`);
    const options = themeOptClean(rt.options); if (arr(rt.options).length > options.length) warn.push(`主题“${name}”的部分选项无效（需要 id、range / toggle / choice / color 类型之一，以及至少两个选项），已略过。`);
    const look = typeof plookClean === 'function' ? plookClean(rt, warn, name) : null; // font, sounds, layout, glass, keyword and drawing colours (packlook.js)
    pack.themes.push({ name, base: pkS(rt.base, 24).toLowerCase(), vars, ...(css && css.length <= 100000 ? { css } : {}), ...(options.length ? { options } : {}), ...(look ? { look } : {}) });
  }
  if (typeof pkxCollect === 'function') pkxCollect(pack, warn);
  if (typeof qbPackRead === 'function') { const bt = qbPackRead(raw.buttons, pack, warn); if (bt.length) pack.buttons = bt; } // quick buttons (qbtn.js)
  if (typeof icoPackRead === 'function') { const ics = icoPackRead(raw.icons, pack, warn); if (ics.length) pack.icons = ics; } // icon sets (icopack.js)
  pk6Each(m => { if (m.read) m.read(raw, pack, warn); }, '读取格式 6 部分', warn);
  if (!PK6.some(m => m.has && m.has(pack)) && !pack.sections.length && !pack.themes.length && !(pack.extends && pack.extends.length) && !(pack.buttons && pack.buttons.length) && !(pack.icons && pack.icons.length)) throw new Error('此扩展包中没有 OpenTick 可用的内容：没有分区、主题、图标、字段或按钮。');
  return { pack, warnings: warn };
}
// a reference field's choice as a pack file says it: 'self' (this section), 'section:<key>' (another section of the pack), 'slot:<name>' (a section the person chooses: declared in the permissions) or a built-in section
function pkRefIn(raw) { const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, to = pkS(r.to, 40); return { to: /^(self|section:[\w-]{1,24}|slot:[a-z0-9-]{1,24}|tasks|notes|habits|projects|contacts|countdowns|classes|lessons|periods|timezones|templates|lists|slots)$/.test(to) ? to : '', multi: r.multi === true }; } // (0.10.2: the sections added in format 5 too)
function pkRefPass(pack, perms, warn) {
  const keys = new Set(pack.sections.map(s => s.key)), slots = new Set(((perms && perms.slots) || []).map(x => 'slot:' + x.id));
  for (const s of pack.sections) for (const f of s.fields) if (f.type === 'reference') {
    const to = f.ref.to; let why = '';
    if (!to) why = '它未说明指向哪个分区'; else if (to.startsWith('section:') && !keys.has(to.slice(8))) why = `分区“${to.slice(8, 30)}”不在此扩展包中`; else if (to.startsWith('slot:') && !slots.has(to)) why = `槽位“${to.slice(5, 30)}”未在此扩展包的权限中声明`;
    if (why) { warn.push(`“${s.name}”中的引用字段“${f.name}”已改为文本字段，因为${why}。`); f.type = 'text'; delete f.ref; for (const e of s.entries) delete e.vals[f.key]; }
  }
}
function packParse(text) {
  const t = String(text || '').replace(/^﻿/, '').trim();
  if (!t) throw new Error('扩展包为空。');
  if (t.length > PACK_MAX_BYTES) throw new Error('该扩展包过大（上限为 2 MB）。');
  let j; try { j = JSON.parse(t); } catch (e) { throw new Error('这不是扩展包文件：' + e.message); }
  return packClean(j);
}
// the 0.9.1 parts of a section: actions and the related panel, checked against the pack's own permission manifest
function packSecExtras(rs, name, warn, perms, fields) {
  const o = {}; if (typeof packActionsClean !== 'function') return o;
  const a = packActionsClean(rs.actions, { name }, warn, perms), r = packRelatedClean(rs.related, { name }, warn, perms), rem = packRemindersClean(rs.reminders, { name }, fields || [], warn, perms); if (a.length) o.actions = a; if (r.length) o.related = r; if (rem.length) o.reminders = rem;
  if (typeof pksyClean === 'function' && rs.sync != null) { const y = pksyClean(rs.sync, { name }, fields || [], warn, perms); if (y.length) o.sync = y; } // format 6: keep in step (packsync.js)
  return o;
}
// the lowest format that can hold everything this pack uses: 1 for a pack that uses nothing new (it keeps working in 0.9.0), 2 otherwise
// what a pack adds beyond sections and themes, in the words of the "added" message (each part has its own file: packext.js, qbtn.js)
function packExtras(pack) { const e = []; if (typeof pkxInstall === 'function') e.push(...(pkxInstall(pack).extra || [])); if (typeof qbInstall === 'function') e.push(...(qbInstall(pack).extra || [])); if (typeof icoInstall === 'function') e.push(...(icoInstall(pack).extra || [])); return e.length ? { extra: e } : {}; }
function packFormatNeeded(pack) { if (PK6.some(m => m.need && m.need(pack))) return 6; if (pkFormat5(pack)) return 5; if (pkFormat4(pack)) return 4; if ((pack.extends && pack.extends.length) || (pack.icons && pack.icons.length) || (pack.buttons && pack.buttons.length) || pack.sections.some(x => x.ui) || (pack.themes || []).some(t => t.css || t.options)) return 3; return pack.permissions || pack.sections.some(s => (s.actions && s.actions.length) || (s.related && s.related.length) || (s.reminders && s.reminders.length) || pkfSectionAdvanced(s)) ? 2 : 1; }
// format 5 (0.10.2): permissions and actions across every section. Writing to any built-in section (create, change, tick off, delete), the scope "all", the sections added
// in 0.10.2 (classes, lessons, periods, timezones, templates, lists, slots, and contacts as a target), panels that show a whole section, and the fields kind and class of a task.
// A pack that uses none of it keeps the format it had, so every pack published before still opens in the OpenTick it was made for.
const PK5_TARGETS = /^(classes|lessons|periods|timezones|templates|lists|slots|contacts)$/, PK5_OPS = ['create_record', 'edit_record', 'update_linked', 'delete_record'], PK5_WRITE = ['create_record', 'update_specific_fields', 'delete_records', 'complete_record', 'reopen_record'];
const PK5_REFTO = /^(classes|lessons|periods|timezones|templates|lists|slots)$/;
const pkFormat5 = pack => pack.sections.some(s => s.fields.some(f => f.type === 'reference' && f.ref && PK5_REFTO.test(f.ref.to)) || (s.actions || []).some(a => PK5_OPS.includes(a.op) || ((a.op === 'complete_linked' || a.op === 'reopen_linked') && a.target && a.target !== 'tasks') || PK5_TARGETS.test(a.target || '')) || (s.related || []).some(r => r.show === 'all' || PK5_TARGETS.test(r.target)))
  || !!(pack.permissions && pack.permissions.sections.some(x => PK5_TARGETS.test(x.id) || x.capabilities.some(c => c.id === 'delete_records' || (c.scope && (c.scope.records === 'all' || (c.scope.fields || []).some(f => f === 'kind' || f === 'class'))) || (/^(habits|projects|countdowns)$/.test(x.id) && PK5_WRITE.includes(c.id)))));
// format 4 (0.10.1): reference fields, slots, actions and panels that link to any section, and permissions on the built-in sections added in 0.10.1
const pkFormat4 = pack => pack.sections.some(s => s.fields.some(f => f.type === 'reference') || (s.actions || []).some(a => a.op === 'link_record') || (s.related || []).some(r => /^slot:|^(habits|projects|contacts|countdowns)$/.test(r.target))) || !!(pack.permissions && ((pack.permissions.slots || []).length || pack.permissions.sections.some(x => /^slot:|^countdowns$/.test(x.id))));
const packTok = (t, ids) => String(t).replace(/\{([\w-]{1,24})(\.ref)?\}/g, (m, k, r) => (k === 'title' ? m : ids[k] ? `{${ids[k]}${r || ''}}` : '')); // the pack's field keys → this section's field ids
const packMapTok = (list, ids) => list.map(a => ({ ...a, map: Object.fromEntries(Object.entries(a.map || {}).map(([k, v]) => [k, packTok(v, ids)])) }));
// what may appear in the diagnostic log about a pack: the id of a library pack is public; a pack from a file or pasted text is named by the person, so only counts are logged
const pkLogId = (pack, src) => src && src.kind === 'library' ? String(pack.id).slice(0, 40) : '(local pack)';
const packCounts = p => ({ sections: p.sections.length, fields: p.sections.reduce((n, s) => n + s.fields.length, 0), entries: p.sections.reduce((n, s) => n + s.entries.length, 0), themes: p.themes.length });
// adds what the pack holds, or UPDATES it when this pack is already here (packupd.js): one pack, one copy
function packInstall(pack, src = {}) {
  if (typeof pkuPk === 'function' && pkuPk(pack.id) && (pksRec(pack.id) || pksSections(pack.id).length)) return packUpdate(pack, src);
  const now = Date.now(); let entries = 0; const made = [], secIds = pkuSecIds(pack, []); PKU_FRESH = [];
  try { for (const ps of pack.sections) { const r = pkuAddSection(pack, ps, now, secIds); made.push(r.s); entries += r.entries; } } finally { pkuResolveRefs(pack); }
  const themes = pkuThemes(pack), extra = packExtras(pack);
  (S.settings.packsDone = S.settings.packsDone && typeof S.settings.packsDone === 'object' ? S.settings.packsDone : {})[pack.id] = { v: pack.version, at: now }; // this device, so "Installed" also shows for theme packs
  pksRecordInstall(pack, made, src); // the synced record of this pack (packstate.js): other devices see it, with the person's later choices about it
  pk6Each(m => { if (m.install) m.install(pack, src); }, '安装格式 6 部分');
  if (typeof icoSync === 'function') icoSync(true);
  save(); logI('packs', 'pack added', { pack: pkLogId(pack, src), version: pack.version, source: src.kind || 'file', sections: made.length, entries, themes });
  if (src.kind === 'library' && typeof pkstInstalled === 'function') pkstInstalled(pack.id, pack.version); // the opt-in install count
  if (typeof lacctChanged === 'function') lacctChanged();
  histNote('import', `已添加扩展包“${pack.name}”${pack.version ? '（v' + pack.version + '）' : ''}：` + [made.length && `${made.length} 个分区`, themes && `${themes} 个主题`, entries && `${entries} 个条目`].filter(Boolean).join('、') + (src.kind === 'library' ? ' · 来自扩展包库' : src.kind ? '' : ' · 来自文件'), 'pack');
  return { sections: made, updated: [], entries, themes, ...extra };
}
// one or more sections as a pack
// Reference fields (0.10.1): a field that points at another section of the same export becomes 'section:<key>' (or 'self'), one that points at a built-in section stays, and one that points at a
// section that is NOT part of the export becomes a SLOT the person who installs it fills with one of their own sections. Entry values that point at exported entries become '@<key>' / '@<section>/<key>'; the rest is left out.
function packFromSections(list, meta = {}, withEntries = true) {
  const skeys = []; for (const s of list) { const b = pkSlug(s.pk || s.name).slice(0, 24) || 'section'; let k = b, n = 2; while (skeys.includes(k)) k = b.slice(0, 20) + '-' + n++; skeys.push(k); }
  const ents = list.map(s => (withEntries ? xsEntries(s).sort((a, b) => b.created - a.created) : [])), emap = new Map();
  ents.forEach((l, n) => { const seen = new Set(); l.forEach((e, i) => { let k = pkSlug(e.pk || '').slice(0, 40) || 'e' + (i + 1); while (seen.has(k)) k = k.slice(0, 38) + 'x' + seen.size; seen.add(k); emap.set(e.id, { sk: skeys[n], k }); }); });
  const slots = [], slot = (id, name) => { id = pkSlug(id).slice(0, 24); if (!id) return ''; if (!slots.some(x => x.id === id)) { if (slots.length >= 4) return ''; slots.push({ id, name: pkS(name || id, 40), reason: '你存放这些内容的分区' }); } return 'slot:' + id; };
  const refTo = (s, to) => { if (to === 'sec:' + s.id) return 'self'; const j = list.findIndex(x => 'sec:' + x.id === to); if (j >= 0) return 'section:' + skeys[j]; if (saNativeIds().includes(to)) return to;
    if (/^slot:/.test(to)) { const sl = s.packId ? saSlotsOf(s.packId).find(x => x.id === to.slice(5)) : null; return slot(to.slice(5), sl ? sl.name : to.slice(5)); }
    const ad = /^sec:/.test(to) ? saAdapter(to) : null; return ad ? slot(ad.name, ad.name) : ''; };
  const out = {
    opentick: 'pack', format: 1, id: pkSlug(meta.id || meta.name || (list[0] && list[0].name)) || 'pack', name: pkS(meta.name || (list.length === 1 ? list[0].name : '我的分区'), 60), version: pkS(meta.version || '1.0.0', 20), author: pkS(meta.author, 60), description: pkS(meta.description, 300), license: pkS(meta.license, 40),
    sections: list.map((s, n) => ({ key: skeys[n], name: s.name, icon: s.icon, color: s.color, title: s.title, view: s.view, checkable: s.checkable, sort: { ...s.sort }, group: s.group,
      fields: s.fields.map(f => { const o = pkfFieldOut(f); if (f.type === 'reference') { const to = refTo(s, f.ref && f.ref.to); if (to) o.ref = { to, ...(f.ref && f.ref.multi ? { multi: true } : {}) }; else { o.type = 'text'; delete o.ref; } } return o; }),
      entries: ents[n].map(e => { const vals = {}; for (const [k, v] of Object.entries(e.vals)) { const f = s.fields.find(x => x.id === k); if (f && f.type === 'reference') { const l = saRefList(v).map(r => { const p = saRefParse(r), m = p && emap.get(p.id); return m && p.target === 'sec:' + list[skeys.indexOf(m.sk)].id ? (m.sk === skeys[n] ? '@' + m.k : '@' + m.sk + '/' + m.k) : ''; }).filter(Boolean); if (l.length) vals[k] = f.ref && f.ref.multi ? l : l[0]; } else vals[k] = v; }
        return { key: emap.get(e.id).k, title: e.title, vals, ...(e.notes ? { notes: e.notes } : {}), ...(e.done ? { done: true } : {}) }; }) })),
  };
  out.sections.forEach((os, n) => { const src = list[n]; pkfSectionOut(src, os); if (src.actions && src.actions.length) os.actions = src.actions; if (src.related && src.related.length) os.related = src.related; if (src.reminders && src.reminders.length) os.reminders = src.reminders; if (src.sync && src.sync.length && typeof pksyMapKeys === 'function') { const y = pksyMapKeys(src.sync, src.fields); if (y.length) os.sync = y; }
    for (const t of [...(os.related || []).map(r => r.target), ...(os.actions || []).map(a => a.target)]) if (/^slot:/.test(t || '')) { const sl = src.packId ? saSlotsOf(src.packId).find(x => x.id === t.slice(5)) : null; slot(t.slice(5), sl ? sl.name : t.slice(5)); } });
  const pm = pkaPermsFor(out.sections); if (pm || slots.length) out.permissions = { sections: pm ? pm.sections : [], ...(slots.length ? { slots } : {}) }; // an exported pack asks for exactly what its own actions and panels need, and declares the slots it uses
  out.format = packFormatNeeded(out); return out;
}
async function packsExport(list, name) {
  if (!list.length) { toast('没有可导出的分区'); return; }
  const v = await formDialog({ title: '导出为扩展包', ok: '导出', fields: [
    { k: 'name', label: '扩展包名称', type: 'text', v: name || (list.length === 1 ? list[0].name : '我的分区') }, { k: 'author', label: '作者（可选）', type: 'text', v: '' }, { k: 'description', label: '说明（可选）', type: 'textarea', v: '', rows: 2 },
    { k: 'entries', label: '包含条目（关闭则仅分享空分区）', type: 'check', v: false },
    { k: 'hint', type: 'hint', label: '扩展包仅包含分区：绝不包含你的联系人、任务或设置。与条目关联的人物会被略过。' }], check: x => (!x.name.trim() ? '请为扩展包命名' : '') });
  if (!v) return;
  const pack = packFromSections(list, { name: v.name.trim(), author: v.author, description: v.description }, !!v.entries);
  try { if (await saveText(`opentick-pack-${pack.id}.json`, JSON.stringify(pack, null, 2))) toast('扩展包已保存'); } catch (e) { toast('无法保存：' + (e.message || e)); }
}
const packsExportSection = s => packsExport([s], s.name);

/* ---------- looking at a pack before it is added ---------- */
function packPreview(pack, warnings, again, entry, opts = {}) { // entry: the library's row for it (it adds the code line), or nothing for a file or pasted text. opts: { done(result) after it went in, label }
  const plan = typeof pkuPlan === 'function' ? pkuPlan(pack) : { mode: 'new', changes: [] }, mode = plan.mode, isNew = mode === 'new';
  const verLine = !isNew && plan.from && pack.version && plan.from !== pack.version ? `版本 ${esc(plan.from)} → ${esc(pack.version)}` : pack.version ? '版本 ' + esc(pack.version) : '';
  const rows = pack.sections.map(s => `<div class="pk-i" style="--c:${esc(s.color || 'var(--acc)')}"><span>${iconAny(s.icon, 18, 'layers')}</span><b>${esc(s.name)}</b><small>${s.fields.length} 个字段${s.entries.length ? ` · ${s.entries.length} 个条目` : ''}${s.ui ? ' · 自有外观' : ''}</small></div>`).join('')
    + pack.themes.map(t => `<div class="pk-i" style="--c:${esc(t.vars['--acc'])}"><span><i class="pk-sw" style="background:${esc(t.vars['--bg'])}"><u style="background:${esc(t.vars['--acc'])}"></u></i></span><b>${esc(t.name)}</b><small>主题${t.css ? ' · 含样式' : ''}${t.options ? ' · ' + t.options.length + ' 项设置' : ''}</small></div>`).join('')
    + (typeof pkxRows === 'function' ? pkxRows(pack) : '') + (typeof qbRows === 'function' ? qbRows(pack) : '') + (typeof icoRows === 'function' ? icoRows(pack) : '') + (typeof pkjRows === 'function' ? pkjRows(pack) : '') + (typeof pkdRows === 'function' ? pkdRows(pack) : ''); // extra task fields, buttons, icon sets, panels and drawing kits (packext.js, qbtn.js, icopack.js, packjs.js, packdraw.js)
  const note = isNew ? '' : mode === 'older' ? `<p class="pk-warn">${ic('alert', 13)} 你已有版本 ${esc(plan.from)}，而这是较旧版本（${esc(pack.version)}）。安装后会用旧定义替换扩展包的定义。你的条目会保留。</p>`
    : mode === 'same' ? '<p class="hint">你已有此版本。再次应用会刷新扩展包自身的布局和字段；你添加的内容会保留。</p>'
    : `<div class="pk-chg"><b>变更内容</b><ul>${plan.changes.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="hint">你的条目、你自己的字段和你所做的每个选择都会保留。这会更新你已有的扩展包；不会添加第二份副本。</p></div>`;
  const other = plan.otherAuthor ? `<p class="pk-warn">${ic('alert', 13)} 此扩展包与你已有的一个扩展包同名，但作者不同。仅在你信任它时继续。</p>` : '';
  openModal(`<h3>${isNew ? '' : '更新 '}${esc(pack.name)}</h3>${opts.label ? `<p class="hint">${esc(opts.label)}</p>` : ''}<p class="hint">${[verLine, pack.author ? '作者：' + esc(pack.author) : '', pack.license ? esc(pack.license) : '', entry ? '代码 <code class="pkl-cc">' + esc(entry.code) + '</code>' : ''].filter(Boolean).join(' · ')}</p>${pack.description ? `<p>${esc(pack.description)}</p>` : ''}`
    + (typeof pkshotBlock === 'function' ? pkshotBlock(entry) : '') + `<div class="pk-list">${rows}</div>${note}${other}` + (warnings.length ? `<p class="hint">${ic('alert', 12)} ${warnings.map(esc).join('<br>')}</p>` : '')
    + (pack.permissions ? pkpInstallBlock(pack, opts.suggest) : '')
    + `<p class="hint">${ic('shield', 13)} ${typeof pkjHasCode === 'function' && pkjHasCode(pack) ? '扩展包是数据。唯一例外是面板代码：它默认关闭，直到你开启；开启后在无网络的沙盒中运行，除了你在上方允许的内容外，无法访问你的数据。它不会触碰你已有的内容' : '扩展包仅是数据。它不能运行代码，也不会触碰你已有的内容'}${pack.permissions ? '，但你在上方允许的权限除外' : ''}.${pack.homepage ? ` <a href="${esc(pack.homepage)}" target="_blank" rel="noopener noreferrer">${esc(pack.homepage.replace(/^https?:\/\//, '').slice(0, 50))}</a>` : ''}</p>`
    + (typeof lacctLinksHtml === 'function' ? lacctLinksHtml(entry) : '')
    + `<div class="mact"><span class="sp"></span><button type="button" data-m="no" >取消</button><button type="button" class="pri" data-m="ok">${isNew ? '添加到 OpenTick' : mode === 'older' ? '安装旧版本' : mode === 'same' ? '再次应用' : '更新'}</button></div>`, m => {
    if (typeof pkshotWire === 'function') pkshotWire(m, entry);
    m.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (again) again(); } return; }
      if (typeof lacctLinkClick === 'function' && lacctLinkClick(b, entry, { kind: 'pack', id: pack.id, version: pack.version, name: pack.name, format: pack.format, warnings }, () => packPreview(pack, warnings, again, entry, opts))) return;
      if (b.dataset.m === 'ok') { const dec = pkpReadDecisions(m, pack); const go = () => { const r = packInstall(pack, entry ? { kind: 'library', code: entry.code, sha256: entry.sha, size: entry.size } : { kind: 'file' }); pkpApplySlots(pack, dec); pkpApplyDecisions(pack, dec); closeModal(); sfx('add'); if (r.sections[0]) { U.page = r.sections[0].id; U.pinKey = null; } render();
          const bits = [r.sections.length ? r.sections.length + ' 个分区' : '', r.themes ? r.themes + ' 个主题' : '', ...(r.extra || [])].filter(Boolean);
          toast(isNew ? `已添加 ${bits.join('和') || pack.name}` : `已更新 ${pack.name}${r.sections.length ? ' · ' + r.sections.length + ' 个新分区' : ''}`); if (opts.done) opts.done(r); }; // (added or updated: the window is finished, it does not open its caller again)
        if (pksState(pack.id) === 'removed' && !pksSections(pack.id).length) pksConfirmReinstall(pack).then(yes => { if (yes) go(); else if (again) again(); }); else go(); } // (a pack the person removed is added again only when they say so)
      else { closeModal(); if (again) again(); }
    };
  }, 'wide xs-modal');
}
function packOpenText(text, again) { if (typeof pkCode === 'function' && !/[{\[]/.test(text) && pkCode(text)) { packCodeOpen(text, again); return; } if (typeof bundleSniff === 'function' && bundleSniff(text)) { bundleOpenText(text, again); return; } try { const r = packParse(text); packPreview(r.pack, r.warnings, again); } catch (e) { toast(e.message || '那不是扩展包'); if (again) again(); } }
async function packFromFile(again) { try { const f = await pickText(['json', 'txt'], 'OpenTick 扩展包', true); if (f) packOpenText(f.text, again); else if (again) again(); } catch (e) { toast('无法读取该文件'); if (again) again(); } }
function packPaste(again) {
  openModal(`<h3>粘贴扩展包</h3><p class="hint">粘贴扩展包文件的文本，或扩展包代码。</p><textarea id="pk-ta" class="th-ta" spellcheck="false" placeholder='{ "opentick": "pack", "format": 1, … }'></textarea><div class="mact"><span class="sp"></span><button type="button" data-m="no" >取消</button><button type="button" class="pri" data-m="ok">继续</button></div>`, m => {
    const ta = $('#pk-ta', m); ta.focus();
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (again) again(); } return; } if (b.dataset.m === 'ok') { const t = ta.value; closeModal(); packOpenText(t, again); } else { closeModal(); if (again) again(); } };
  }, 'wide');
}
// the small block on the "新建分区" dialog
const packsImportHtml = () => `<div class="pk-imp"><span>${ic('package', 15)} 有来自他人的扩展包？</span><button type="button" class="btn sm" data-m="packcode">${ic('hash', 13)} 通过代码…</button><button type="button" class="btn sm" data-m="packfile">${ic('upload', 13)} 从文件…</button><button type="button" class="btn sm" data-m="packpaste">${ic('file-text', 13)} Paste…</button></div>`;
function packsHandle(b) { // clicks in the 新建分区 dialog
  const a = b.dataset.m; closeModal();
  if (a === 'packfile') packFromFile(xsNew); else if (a === 'packpaste') packPaste(xsNew); else if (a === 'packcode') packCodeOpen('', xsNew);
}

/* ---------- Settings: Sections & packs ---------- */
function packsSettingsHtml() {
  const rows = S.csections.map(s => `<div class="pk-r" style="--c:${esc(s.color)}"><span class="pk-ic">${iconAny(s.icon, 18, 'layers')}</span><span class="pk-n"><b>${esc(s.name)}</b><small>${xsEntries(s).length} 个条目 · ${s.fields.length} 个字段${s.pack ? ' · 来自 ' + esc(s.pack) : ''}</small></span><button type="button" class="btn sm" data-m="xsgo" data-id="${esc(s.id)}">打开</button><button type="button" class="btn sm" data-m="xsexp" data-id="${esc(s.id)}">导出</button></div>`).join('');
  return pksSettingsHtml() + pkuSettingsHtml() + `<h4 class="mh">你的分区</h4><p class="hint">为你需要列清单的任何事物创建一个分区：书籍、食谱、支出、礼物想法。它会出现在侧边栏中任务和笔记旁，你可以像其他项目一样在布局中排序、置顶或隐藏它。</p>`
    + (rows ? `<div class="pk-rows">${rows}</div>` : '<p class="hint">你还没有创建分区。</p>')
    + `<div class="ct-acts"><button type="button" class="btn pri" data-m="xsnew">${ic('plus', 14)} 新建分区</button><button type="button" class="btn" data-m="packfile">${ic('upload', 14)} 添加扩展包…</button><button type="button" class="btn" data-m="packpaste">${ic('file-text', 14)} 粘贴扩展包…</button>${S.csections.length ? `<button type="button" class="btn" data-m="packall">${ic('download', 14)} 全部导出…</button>` : ''}</div>`
    + packLibHtml() + pkstSettingsHtml() + (typeof lacctSettingsHtml === 'function' ? lacctSettingsHtml() : '');
}
// Settings clicks that belong here; returns true when handled
function packsSettingsAct(a, b, m) {
  const back = () => openSettings('sections');
  if (typeof pksAct === 'function' && pksAct(a, b, m, back)) return true;
  if (typeof pkpAct === 'function' && pkpAct(a, b, m, back)) return true;
  if (pkuSettingsAct(a, b, m, back)) return true;
  if (a === 'xsnew') { closeModal(); xsNew(); return true; }
  if (a === 'packfile') { closeModal(); packFromFile(back); return true; }
  if (a === 'packpaste') { closeModal(); packPaste(back); return true; }
  if (typeof packLibAct === 'function' && packLibAct(a, b, m, back)) return true;
  if (pkstAct(a, b, m, back)) return true;
  if (typeof lacctAct === 'function' && lacctAct(a, b, m, back)) return true;
  if (a === 'packall') { closeModal(); packsExport(S.csections.slice()).then(back); return true; }
  if (a === 'xsexp') { const s = xsById(b.dataset.id); if (s) { closeModal(); packsExport([s], s.name).then(back); } return true; }
  if (a === 'xsgo') { const s = xsById(b.dataset.id); if (s) { closeModal(); U.page = s.id; U.pinKey = null; render(); } return true; }
  return false;
}

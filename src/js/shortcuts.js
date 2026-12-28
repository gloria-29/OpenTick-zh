/* OpenTick custom keyboard shortcuts (0.9.1): the person chooses the keys; the app keeps them safe.
   keys.js has the registry (SK: what every action is and its default key) and the key handler. This file adds:
     · the person's choices, S.shortcuts: one small record per action (the keys for every computer, and optionally keys only for macOS / Windows / Linux),
       synced like the rest (a record is deleted to go back to the default); records merge per part so a Mac choice and a Windows choice made on two devices both survive
     · skEffective(): the keys an action answers to on THIS computer; skBindings(): what the key handler matches (conflicts and things not allowed here are left out, never silently re-assigned)
     · skIssues(): the six kinds of conflict, before a key is taken – another action, the same key in another context, keys the app needs, keys the browser keeps, keys the
       operating system keeps, and things that differ between keyboards and computers (Option on a Mac, AltGr on Windows, layouts)
     · the editor in Settings → Keyboard: record a key (or type it), sequences ('g' then 't'), add several keys to one action, restore defaults, export / import
   A key is 'Mod+Shift+P' (Mod = Ctrl, Cmd on a Mac); a sequence is its steps with a space ('g t'). */

/* ---------- reading and writing a key (function declarations only: S.shortcuts is checked by migrate() while core.js is still loading) ---------- */
function skSteps(combo) { const c = String(combo == null ? '' : combo); return c === ' ' ? [' '] : c.trim().split(/\s+/).filter(Boolean); }
function skCanonStep(step) {
  step = String(step == null ? '' : step); if (step === ' ') return 'Space';
  if (step.length > 1 && step.endsWith('+') && !step.endsWith('++')) return ''; // ("Mod+" is not a key: the + key is written Mod++)
  const parts = step === '+' ? ['+'] : step.length > 1 && step.endsWith('+') ? [...step.slice(0, -1).split('+').filter(Boolean), '+'] : step.split('+').filter(Boolean), key = parts.pop();
  if (!key) return ''; const mods = new Set(parts); for (const m of mods) if (m !== 'Mod' && m !== 'Shift' && m !== 'Alt') return '';
  let k = key; if (/^[a-z]$/.test(k)) k = k.toUpperCase();
  const named = /^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown|Delete|Insert|Backspace|Enter|Tab|Space|Escape|F([1-9]|1[0-2]))$/.test(k), sym = k.length === 1 && /[!-\/:-@\[-`{-~]/.test(k);
  if (!(/^[A-Z0-9]$/.test(k) || named || sym)) return '';
  return [mods.has('Mod') ? 'Mod' : '', mods.has('Shift') ? 'Shift' : '', mods.has('Alt') ? 'Alt' : '', k].filter(Boolean).join('+');
}
function skCanon(combo) { const st = skSteps(combo); if (!st.length || st.length > 3) return ''; const c = st.map(skCanonStep); return c.every(Boolean) ? c.join(' ') : ''; }
// one step reduced to what a key press can tell apart (Shift is ignored for symbols such as ? and /, as skMatch does)
function skStepId(step) { const c = skParse(step), alnum = /^[a-z0-9]$/i.test(c.key), sh = alnum || c.key.length > 1 ? c.shift : false; return `${c.mod ? 'M' : ''}${c.alt ? 'A' : ''}${sh ? 'S' : ''}+${c.key.toLowerCase()}`; }
const skSame = (a, b) => { const x = skSteps(a).map(skStepId), y = skSteps(b).map(skStepId); return x.length === y.length && x.every((v, i) => v === y[i]); };
const skPrefix = (a, b) => { const x = skSteps(a).map(skStepId), y = skSteps(b).map(skStepId); return x.length < y.length && x.every((v, i) => v === y[i]); }; // a is the start of b
// what a person types → a key: "Ctrl+Shift+K", "cmd k", "g then t", "Option+P"
function skFromText(text) {
  const MODS = 'ctrl|control|cmd|command|meta|mod|option|opt|alt|shift|⌘|⌥|⇧';
  let t = String(text || '').trim().replace(new RegExp('(' + MODS + ')\\s*\\+\\s*', 'gi'), '$1+').replace(/\s*(?:,|>|\bthen\b|然后)\s*/gi, ' ').replace(/\s+/g, ' '); if (!t) return '';
  const NAMED = { space: 'Space', esc: 'Escape', del: 'Delete', return: 'Enter', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', plus: '+', comma: ',', period: '.', slash: '/', '空格': 'Space', '回车': 'Enter', '删除': 'Delete', '上': 'ArrowUp', '下': 'ArrowDown', '左': 'ArrowLeft', '右': 'ArrowRight' };
  const MAP = { ctrl: 'Mod', control: 'Mod', cmd: 'Mod', command: 'Mod', '⌘': 'Mod', meta: 'Mod', mod: 'Mod', option: 'Alt', opt: 'Alt', alt: 'Alt', '⌥': 'Alt', shift: 'Shift', '⇧': 'Shift' };
  const step = s => { const parts = s.endsWith('++') ? [...s.slice(0, -2).split('+'), '+'] : s.split('+'); const key = parts.pop(); if (!key) return ''; const mods = parts.filter(Boolean).map(p => MAP[p.toLowerCase()] || p); return skCanonStep([...mods, NAMED[key.toLowerCase()] || key].join('+')); };
  const c = t.split(' ').filter(Boolean).map(step); return c.length && c.every(Boolean) && c.length <= 3 ? c.join(' ') : '';
}

/* ---------- the record ---------- */
function skClean(list) { const out = []; for (const k of Array.isArray(list) ? list : []) { const s = typeof k === 'string' ? k.trim().slice(0, 40) : ''; if (!s) continue; const c = skCanon(s) || s; if (!out.includes(c)) out.push(c); if (out.length >= 6) break; } return out; } // (a key this version does not understand is KEPT, so a newer app's choice is not lost; it just does not run here)
function skNormalise(r) {
  if (!r || typeof r !== 'object' || !/^[\w.:-]{1,90}$/.test(r.action || '')) return null;
  const n = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0), pf = {};
  // (a platform part with k: null means "no choice just for this kind of computer": it is kept, so that taking a choice back reaches the other devices too)
  for (const p of ['mac', 'win', 'linux']) { const v = r.pf && r.pf[p]; if (v && typeof v === 'object' && (Array.isArray(v.k) || v.k === null)) pf[p] = { k: v.k === null ? null : skClean(v.k), u: n(v.u) }; }
  const keys = Array.isArray(r.keys) ? skClean(r.keys) : null; if (keys === null && !Object.keys(pf).length) return null;
  return { id: 'sc-' + pkrHash(r.action), action: r.action, keys, ku: n(r.ku), pf, u: n(r.u) };
}
// run by migrate(): every record is cleaned, and an action has one record (the newest)
function skMigrate(r) {
  const by = new Map(); for (const x of r.shortcuts) { const n = skNormalise(x); if (!n) continue; const o = by.get(n.id); if (!o || n.u > o.u) by.set(n.id, n); }
  r.shortcuts = [...by.values()];
}
COLL_MERGE.shortcuts = (x, y, w) => {
  const a = skNormalise({ ...x }), b = skNormalise({ ...y }), nw = skNormalise({ ...w }); if (!a || !b || !nw) return w;
  const pick = (p, q) => (p.u !== q.u ? (p.u > q.u ? p : q) : (prefCanon(p) <= prefCanon(q) ? p : q)), top = a.ku !== b.ku ? (a.ku > b.ku ? a : b) : prefCanon(a.keys) <= prefCanon(b.keys) ? a : b, pf = {};
  for (const p of ['mac', 'win', 'linux']) pf[p] = !a.pf[p] ? b.pf[p] : !b.pf[p] ? a.pf[p] : pick(a.pf[p], b.pf[p]);
  for (const p of Object.keys(pf)) if (!pf[p]) delete pf[p];
  const m = skNormalise({ ...w, keys: top.keys, ku: top.ku, pf }) || nw; m.u = w.u;
  if (prefCanon({ ...m, u: 0 }) !== prefCanon({ ...nw, u: 0 })) m.u = Math.max(x.u || 0, y.u || 0) + 1; // differs from the winner → it has to travel
  return m;
};
const skPlat = () => { const n = typeof navigator !== 'undefined' ? (navigator.platform || '') + ' ' + (navigator.userAgent || '') : ''; return /Mac|iPhone|iPad/i.test(n) ? 'mac' : /Win/i.test(n) ? 'win' : 'linux'; };
const skPlatName = p => ({ mac: 'macOS', win: 'Windows', linux: 'Linux' }[p] || p);
const skEnv = () => (typeof TAURI === 'function' && TAURI() ? 'app' : 'browser');
const skRecOf = id => (S.shortcuts || []).find(r => r.action === id) || null;
// the keys of an action here: this kind of computer's own choice, else the choice for all of them, else the default
function skEffective(s) { const r = skRecOf(s.id); if (!r) return s.keys; const p = r.pf && r.pf[skPlat()]; return p && p.k !== null ? p.k : r.keys !== null ? r.keys : s.keys; }
const skCustomOf = id => { const r = skRecOf(id), p = r && r.pf && r.pf[skPlat()]; return r && ((p && p.k !== null) || r.keys !== null) ? r : null; };
const skPlatOnly = id => { const r = skRecOf(id), p = r && r.pf && r.pf[skPlat()]; return !!(p && p.k !== null); };
const skDirty = () => { SKB.sig = ''; };

/* ---------- Go to / New entry in each section of your own or a pack ---------- */
function skDyn() {
  const out = [];
  for (const s of S.csections) {
    if (pksHidden(s)) continue; const tag = s.packId ? ' (' + ((typeof pksRec === 'function' && pksRec(s.packId) || {}).name || '扩展包') + ')' : '';
    out.push({ id: 'sec.go.' + s.id, keys: [], label: '前往' + s.name + tag, cat: '扩展包与自定义分区', group: '分区', run: () => skGoSec(s.id) },
      { id: 'sec.new.' + s.id, keys: [], label: '在' + s.name + '中新建条目' + tag, cat: '扩展包与自定义分区', group: '分区', run: () => { const q = S.csections.find(x => x.id === s.id); if (!q) return; skGoSec(q.id); xsEditEntry(q, null); } });
  }
  if (typeof qbDyn === 'function') out.push(...qbDyn()); // one action per quick button (qbtn.js)
  return out;
}

/* ---------- what is meant, in words, and where each action works ---------- */
const SK_DESC = { viewnext: '依次切换你所在分区的视图', viewprev: '反向切换视图', gotasks: '打开任务分区', gonotes: '打开笔记分区', gocal: '打开日历分区', gohabits: '打开习惯分区', goprojects: '打开项目总览', gocontacts: '打开联系人', gostats: '打开统计',
  newtask: '将光标放入新任务输入框', newnote: '新建一篇笔记', newtpl: '新建一个模板', newlist: '为项目添加清单', addtext: '一次粘贴或输入多个条目', search: '查找任务、笔记等', palette: '按名称运行任意命令', settings: '打开设置',
  complete: '勾选或取消勾选所选任务', trash: '将所选任务放入回收站', duetoday: '将所选任务的截止日期设为今天', duetom: '将所选任务的截止日期设为明天', rename: '编辑所选任务的标题', next: '在清单中向下移动', prev: '在清单中向上移动',
  prevp: '在日历或课程表中后退', nextp: '在日历或课程表中前进', today: '跳到今天', timer: '开始或暂停专注计时器', newproject: '新建一个项目', side: '显示或隐藏侧边栏', detail: '显示或隐藏详情面板', focus: '隐藏两个面板', help: '显示快捷键列表',
  esc: '关闭窗口和详情面板（固定）', bold: '笔记中加粗（固定）', italic: '笔记中斜体（固定）', link: '在笔记中插入链接（固定）', indent: '笔记中缩进（固定）' };
// where an action works: 'global' anywhere; the others only on some pages. Two actions with the same key clash only where both work.
const SK_CTX = { complete: 'task', trash: 'task', duetoday: 'task', duetom: 'task', rename: 'task', next: 'list', prev: 'list', prevp: 'cal', nextp: 'cal', today: 'cal', timer: 'focus' };
const SK_PAGES = { task: ['tasks', 'calendar', 'timetable', 'matrix', 'home'], list: ['tasks', 'matrix'], cal: ['calendar', 'timetable'], focus: ['focus'] };
const skCtxOf = s => SK_CTX[s.id] || 'global';
const skCtxName = c => ({ task: '在选中任务时', list: '在任务清单中', cal: '在日历和课程表中', focus: '在专注页面上', global: '在任何地方' }[c] || c);
const skOverlap = (a, b) => a === 'global' || b === 'global' || (SK_PAGES[a] || []).some(p => (SK_PAGES[b] || []).includes(p));

/* ---------- keys that belong to something else ---------- */
// the app itself (fixed: the editor, the windows, the way a keyboard moves around)
const SK_APP = [['Escape', '关闭窗口和面板'], ['Enter', '激活按钮并确认'], ['Tab', '在字段间移动并在笔记中缩进'], ['Shift+Tab', '在字段间向后移动'], ['Backspace', '在输入时删除'],
  ['Mod+B', '在笔记中是粗体'], ['Mod+I', '在笔记中是斜体'], ['Mod+K', '在笔记中是链接'], ['Mod+Z', '是撤销'], ['Mod+Shift+Z', '是重做'], ['Mod+Y', '是重做'], ['Mod+A', '全选'], ['Mod+C', '复制'], ['Mod+X', '剪切'], ['Mod+V', '粘贴']];
// a web page cannot take these from a browser at all
const SK_BROWSER_HARD = ['Mod+T', 'Mod+W', 'Mod+N', 'Mod+Shift+N', 'Mod+Shift+T', 'Mod+Shift+W', 'Mod+Tab', 'Mod+Shift+Tab', 'Mod+PageUp', 'Mod+PageDown', 'Mod+1', 'Mod+2', 'Mod+3', 'Mod+4', 'Mod+5', 'Mod+6', 'Mod+7', 'Mod+8', 'Mod+9', 'Alt+ArrowLeft', 'Alt+ArrowRight'];
// a page can take these, but then the browser's own feature stops working
const SK_BROWSER_SOFT = ['Mod+P', 'Mod+S', 'Mod+F', 'Mod+G', 'Mod+D', 'Mod+L', 'Mod+R', 'Mod+Shift+R', 'Mod+U', 'Mod+O', 'Mod+J', 'Mod+H', 'Mod+E', 'Mod+Shift+I', 'Mod+Shift+J', 'Mod+Shift+C', 'Mod+Shift+Delete', 'Mod+=', 'Mod+-', 'Mod+0', 'Mod++', 'F1', 'F3', 'F5', 'F6', 'F7', 'F11', 'F12', 'Alt+D', 'Alt+Home'];
// the operating system keeps these whatever the app does
const SK_OS = { win: [['Alt+Tab', '切换窗口'], ['Alt+F4', '关闭窗口'], ['Alt+Escape', '切换窗口'], ['Alt+Space', '打开窗口菜单'], ['Mod+Escape', '打开开始菜单'], ['Mod+Shift+Escape', '打开任务管理器'], ['Mod+Alt+Delete', '显示安全屏幕']],
  mac: [['Mod+Space', '打开 Spotlight'], ['Mod+Alt+Space', '打开 Finder 搜索'], ['Mod+Tab', '切换应用'], ['Mod+Shift+Tab', '切换应用'], ['Mod+Q', '退出应用'], ['Mod+H', '隐藏应用'], ['Mod+Alt+H', '隐藏其他应用'], ['Mod+M', '最小化窗口'], ['Mod+Shift+3', '截屏'], ['Mod+Shift+4', '截屏'], ['Mod+Shift+5', '打开截屏工具'], ['Mod+Alt+Escape', '打开强制退出'], ['Mod+Shift+Q', '注销登录'], ['Mod+`', '切换应用的窗口']],
  linux: [['Alt+Tab', '切换窗口'], ['Alt+F4', '关闭窗口'], ['Alt+F2', '在许多桌面上打开运行提示'], ['Alt+Space', '在许多桌面上打开窗口菜单'], ['Mod+Alt+T', '在许多桌面上打开终端'], ['Mod+Alt+Delete', '在许多桌面上打开会话菜单'], ['Mod+Alt+L', '在许多桌面上锁屏'], ['Mod+Alt+ArrowLeft', '在许多桌面上切换工作区'], ['Mod+Alt+ArrowRight', '在许多桌面上切换工作区'], ['Mod+Alt+ArrowUp', '在许多桌面上切换工作区'], ['Mod+Alt+ArrowDown', '在许多桌面上切换工作区']] };
const SK_HARD_OS = { win: ['Alt+Tab', 'Alt+F4', 'Mod+Alt+Delete'], mac: ['Mod+Space', 'Mod+Tab', 'Mod+Q', 'Mod+H', 'Mod+M'], linux: ['Alt+Tab', 'Alt+F4'] }; // (what a program never sees: blocked; the rest are only warned about, desktops differ)
const SK_AWKWARD = '[]\\`~|@#{}^'; // keys that need Shift or AltGr on many keyboard layouts

/* ---------- is this key a good idea? → [{ kind, level, text, with }]; level: block (not allowed) · conflict (another action has it) · warn · info ---------- */
// `others`: the bindings to compare with, [{ s, canon, off }]
function skIssues(s, canon, o) {
  const out = [], plat = o.plat || skPlat(), env = o.env || skEnv(), steps = skSteps(canon), add = (kind, level, text, w) => out.push({ kind, level, text, with: w ? w.id : '' });
  const first = skParse(steps[0]), id0 = skStepId(steps[0]), hasStep = k => steps.some(st => skStepId(st) === skStepId(k));
  // 3. the app's own keys
  for (const [k, why] of SK_APP) if (steps.length === 1 && skStepId(k) === id0) add('app', 'block', `OpenTick 将 ${skText(k)} 留作自用：它用于${why}。`);
  if (steps.length > 1 && skStepId('Escape') === id0) add('app', 'block', '序列不能以 Esc 开头：它会关闭窗口。');
  // typing and sequences
  if (steps.length > 1) add('platform', 'info', '这是一个序列：依次按下各键，每键间隔在一秒半内。在字段中输入时它不起作用。');
  else if (!first.mod && !first.alt && !/^F([1-9]|1[0-2])$/.test(first.key)) add('platform', 'info', '在文本字段中输入时此键不起作用，因此输入永远不会被打断。');
  if (steps.length === 1 && !first.mod && !first.alt && /^(ArrowUp|ArrowDown|Home|End|PageUp|PageDown| )$/.test(first.key)) add('app', 'warn', `${skText(steps[0])} 也用于滚动和在清单中移动；将其用于某个操作会失去该功能。`);
  // 4. the browser
  const hard = SK_BROWSER_HARD.find(hasStep), soft = SK_BROWSER_SOFT.find(hasStep);
  if (hard) add('browser', env === 'browser' ? 'block' : 'info', env === 'browser' ? `浏览器保留 ${skText(hard)}（标签页和窗口）；网页永远不会收到它。` : `浏览器保留 ${skText(hard)}。它可以在 OpenTick 应用中工作，但不能在网页浏览器中工作，因此无法在你使用 OpenTick 的所有地方工作。`);
  else if (soft) add('browser', env === 'browser' ? 'warn' : 'info', `浏览器将 ${skText(soft)} 用于自身功能；在此占用它会在 OpenTick 打开期间关闭该功能。`);
  // 5. the operating system
  for (const [k, why] of SK_OS[plat] || []) if (hasStep(k)) add('os', (SK_HARD_OS[plat] || []).includes(k) ? 'block' : 'warn', `${skPlatName(plat)} 保留 ${skText(k)}：它用于${why}。`);
  // 6. differences between computers and keyboards
  if (steps.some(st => { const c = skParse(st); return plat === 'mac' && c.alt && !c.mod && /^[a-z0-9]$/i.test(c.key); })) add('platform', 'warn', '在 Mac 上，Option+字母会在文本字段中输入特殊字符。OpenTick 读取物理键，因此它可以工作，但输入时可能感觉奇怪。');
  if (plat === 'win' && steps.some(st => { const c = skParse(st); return c.mod && c.alt; })) add('platform', 'warn', '在许多 Windows 键盘布局上，Ctrl+Alt 与 AltGr 相同，用于输入符号。建议优先使用 Ctrl+Shift 或 Alt+Shift。');
  if (steps.some(st => { const c = skParse(st); return !c.mod && !c.alt && c.key.length === 1 && SK_AWKWARD.includes(c.key); })) add('platform', 'warn', '此键在许多键盘布局上需要 Shift 或 AltGr，因此在不同键盘上它可能不在你预期的位置。');
  if (steps.some(st => /^F([1-9]|1[0-2])$/.test(skParse(st).key))) add('platform', 'info', '功能键在许多笔记本电脑上需要 Fn，在某些电脑上默认为媒体键。');
  // 1 and 2. the other actions, and the same key in another place
  const ctx = skCtxOf(s);
  for (const b of o.others || []) {
    if (b.s.id === s.id || !b.canon) continue; const bctx = skCtxOf(b.s), over = skOverlap(ctx, bctx), name = skLabel(b.s);
    if (skSame(canon, b.canon)) { if (over) add('action', 'conflict', `${skText(canon)} 已用于“${name}”。`, b.s); else add('context', 'info', `${skText(canon)} 也是“${name}”，但它${skCtxName(bctx)}；两者永远不会同时工作，所以没有问题。`, b.s); }
    else if (over && skPrefix(b.canon, canon)) add('prefix', 'conflict', `“${name}”本身是 ${skText(b.canon)}，因此 ${skText(canon)} 永远无法触发：第一个键会立即执行。`, b.s);
    else if (over && skPrefix(canon, b.canon)) add('prefix', 'conflict', `${skText(canon)} 是“${name}”的开头（${skText(b.canon)}）；单独按下它会等待下一个键，而不是执行。`, b.s);
  }
  const rank = { block: 0, conflict: 1, warn: 2, info: 3 }; return out.sort((p, q) => rank[p.level] - rank[q.level]);
}

/* ---------- what the key handler matches ---------- */
const SKB = { sig: '', all: [], on: [] };
function skBuild() {
  const plat = skPlat(), env = skEnv(), rows = skAll().filter(s => s.run && !skFixed(s)), all = [];
  for (const s of rows) { const custom = !!skCustomOf(s.id); for (const k of skKeysOf(s)) { const canon = skCanon(k); all.push({ s, key: k, canon, steps: canon ? skSteps(canon) : [], custom, off: '', clash: '' }); } }
  for (const b of all) { // a choice that is not valid here is kept but does not run, and the editor says why
    if (!b.canon) { b.off = '此版本的 OpenTick 不理解该键。'; continue; }
    if (!b.custom) continue;
    const blk = skIssues(b.s, b.canon, { plat, env, others: [] }).find(x => x.level === 'block'); if (blk) b.off = blk.text;
  }
  // clashes. A default keeps its key; a choice of the person's that meets a default is put on hold; two choices that meet are BOTH put on hold until they decide.
  // (judged against the same starting list for everybody, so the order of the actions never decides who wins)
  const live = all.filter(b => !b.off), meet = (b, c) => c.s.id !== b.s.id && skOverlap(skCtxOf(b.s), skCtxOf(c.s)) && (skSame(b.canon, c.canon) || skPrefix(b.canon, c.canon) || skPrefix(c.canon, b.canon));
  for (const b of live) { if (!b.custom) continue; const c = live.find(x => meet(b, x)); if (c) { b.clash = c.s.id; b.off = `与“${skLabel(c.s)}”冲突（${skText(c.canon)}）。`; } }
  SKB.all = all; SKB.on = all.filter(b => !b.off);
}
function skBindings() {
  const sig = JSON.stringify(S.shortcuts || []) + '|' + S.csections.map(s => s.id).join(',') + '|' + skPlat() + '|' + skEnv() + '|' + (typeof qbDyn === 'function' ? qbDyn().map(d => d.id + ':' + d.label).join(',') : ''); // (the quick buttons are actions too)
  if (SKB.sig !== sig) { skBuild(); SKB.sig = sig; } return SKB.on;
}
const skAnalysis = () => { skBindings(); return SKB.all; };
const skProblem = id => skAnalysis().find(b => b.s.id === id && b.off) || null;

/* ---------- changing a key ---------- */
const skTick = prev => Math.max(Date.now(), (prev || 0) + 1);
// write the key list of one action. `only`: true → this kind of computer only; else every computer (and a choice made just for this kind of computer gives way)
const skSameKeys = (a, b) => a.length === b.length && a.every(k => b.some(j => skSame(k, j)));
function skSetKeys(id, keys, only) {
  const s = skById(id); if (!s) return false; keys = skClean(keys); const plat = skPlat();
  let r = skRecOf(id); const fresh = !r; if (fresh) r = { id: 'sc-' + pkrHash(id), action: id, keys: null, ku: 0, pf: {}, u: 0 };
  if (only) r.pf[plat] = { k: keys, u: skTick((r.pf[plat] || {}).u) };
  else { r.keys = keys; r.ku = skTick(r.ku); if (r.pf[plat]) r.pf[plat] = { k: null, u: skTick(r.pf[plat].u) }; }
  r.u = skTick(r.u);
  if (fresh) S.shortcuts.push(r);
  skPrune(r, s); skDirty(); save(); return true;
}
// a record that says nothing different from the default is removed (a deletion syncs like any other, and wins over older copies)
function skPrune(r, s) {
  const mine = Object.values(r.pf).some(p => p.k !== null);
  if (!mine && (r.keys === null || skSameKeys(r.keys, s.keys))) S.shortcuts = S.shortcuts.filter(x => x !== r);
}
const skAddKey = (id, canon, only, at) => { const s = skById(id); if (!s) return false; const cur = skKeysOf(s).slice(); if (at != null && at >= 0 && at < cur.length) cur[at] = canon; else cur.push(canon); return skSetKeys(id, cur, only); };
const skRemoveKey = (id, i, only) => { const s = skById(id); if (!s) return false; const cur = skKeysOf(s).slice(); cur.splice(i, 1); return skSetKeys(id, cur, only); };
function skReset(id, onlyThisPlatform) {
  const r = skRecOf(id), s = skById(id); if (!r || !s) return;
  if (onlyThisPlatform) { const plat = skPlat(); if (r.pf[plat] && r.pf[plat].k !== null) { r.pf[plat] = { k: null, u: skTick(r.pf[plat].u) }; r.u = skTick(r.u); skPrune(r, s); } }
  else S.shortcuts = S.shortcuts.filter(x => x !== r);
  skDirty(); save();
}
function skResetAll() { S.shortcuts = []; skDirty(); save(); }
// take a key away from the action that has it (the person said "replace"), then give it to this one
function skReplace(id, canon, owners, only, at) { for (const w of owners) { const o = skById(w); if (!o) continue; const keep = skKeysOf(o).filter(k => !(skSame(k, canon) || skPrefix(k, canon) || skPrefix(canon, k))); skSetKeys(w, keep, only); } return skAddKey(id, canon, only, at); }
// a few free alternatives to suggest next to a refused key
function skSuggest(id, canon) {
  const s = skById(id), steps = skSteps(canon), last = steps[steps.length - 1], c = skParse(last), others = skAnalysis().filter(b => !b.off), base = steps.slice(0, -1), out = [];
  const tries = [{ ...c, shift: true }, { ...c, mod: true, shift: true }, { ...c, alt: true }, { ...c, mod: true, alt: false, shift: false }].map(t => skCanonStep([t.mod ? 'Mod' : '', t.shift ? 'Shift' : '', t.alt ? 'Alt' : '', t.key === ' ' ? 'Space' : t.key].filter(Boolean).join('+')));
  for (const t of tries) { if (!t) continue; const cand = [...base, t].join(' '); if (cand === canon || out.includes(cand)) continue; if (!skIssues(s, cand, { others }).some(x => x.level === 'block' || x.level === 'conflict')) out.push(cand); if (out.length >= 3) break; }
  return out;
}

/* ---------- export and import ---------- */
function skExport() { return JSON.stringify({ opentick: 'shortcuts', version: 1, from: skPlat(), shortcuts: S.shortcuts.map(r => ({ action: r.action, keys: r.keys, pf: Object.fromEntries(Object.entries(r.pf).filter(([, v]) => v.k !== null).map(([p, v]) => [p, { k: v.k }])) })).filter(x => x.keys !== null || Object.keys(x.pf).length) }, null, 2); } // (no times: an import is a new choice, made now)
// → { added, skipped, warnings }. Choices that clash or are not allowed here are KEPT and marked in the editor, never dropped.
function skImport(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return { ok: false, error: '这不是快捷键文件。' }; }
  if (!j || j.opentick !== 'shortcuts' || !Array.isArray(j.shortcuts)) return { ok: false, error: '这不是快捷键文件。' };
  let added = 0, skipped = 0; const now = Date.now();
  for (const x of j.shortcuts.slice(0, 400)) {
    const n = skNormalise({ action: x && x.action, keys: x && x.keys, ku: now, pf: Object.fromEntries(Object.entries((x && x.pf) || {}).map(([p, v]) => [p, { k: v && v.k, u: now }])), u: now }); if (!n) { skipped++; continue; }
    const cur = skRecOf(n.action); if (cur) S.shortcuts = S.shortcuts.filter(r => r !== cur); S.shortcuts.push(n); added++;
  }
  skDirty(); save(); const bad = skAnalysis().filter(b => b.off && b.custom).length;
  return { ok: true, added, skipped, needAttention: bad };
}

/* ---------- Settings → Keyboard ---------- */
const SKR = { on: false, listen: false, id: '', at: -1, only: false, steps: [], timer: 0, held: null, res: null };
const skLive = msg => { const el = $('#sk-live'); if (el) el.textContent = msg || ''; };
function skEditorHtml(q) {
  q = (q || '').toLowerCase().trim(); const plat = skPlat(), all = skAll(), probs = skAnalysis().filter(b => b.off && b.custom).length;
  const row = s => {
    const ks = skKeysOf(s), fixed = skFixed(s), prob = skProblem(s.id), custom = !!skCustomOf(s.id), rec = skRecOf(s.id), platOnly = skPlatOnly(s.id);
    const def = s.keys.length ? s.keys.map(skKbd).join('<em>或</em>') : '<span class="sk-t">无</span>', name = esc(skLabel(s));
    const chips = ks.map((k, i) => `<span class="sk-ch${skAnalysis().some(b => b.s.id === s.id && b.key === k && b.off) ? ' bad' : ''}">${skKbd(k)}${fixed ? '' : `<button type="button" class="sk-x" data-ska="del" data-id="${esc(s.id)}" data-i="${i}" aria-label="从 ${name} 中移除 ${esc(skText(k))}" title="移除">${ic('x', 11)}</button>`}</span>`).join('') || '<span class="sk-t">无快捷键</span>';
    const act = fixed ? '<span class="sk-fx">固定</span>' : `<button type="button" class="btn sm" data-ska="rec" data-id="${esc(s.id)}" data-i="-1" aria-label="${ks.length ? '为' : '为'} ${name} ${ks.length ? '添加另一个快捷键' : '设置快捷键'}">${ic('plus', 12)} ${ks.length ? '添加' : '设置'}</button>${custom ? `<button type="button" class="btn sm" data-ska="reset" data-id="${esc(s.id)}" aria-label="${platOnly && rec.keys !== null ? '为' : '为'} ${name} ${platOnly && rec.keys !== null ? '使用共享选择' : '恢复默认'}">${platOnly && rec.keys !== null ? '共享' : '默认'}</button>` : ''}`;
    const note = prob ? `<div class="sk-bad" role="note">${ic('alert', 13)} 需要处理：${esc(prob.off)} 在你选择另一个键之前它处于关闭状态。<button type="button" class="btn sm" data-ska="rec" data-id="${esc(s.id)}" data-i="${skKeysOf(s).indexOf(prob.key)}">更改</button></div>` : '';
    return `<div class="sk-er" role="group" aria-label="${name}" data-skrow="${esc(s.id)}"><div class="sk-en"><b>${name}</b><small>${esc(SK_DESC[s.id] || s.desc || (s.id.startsWith('sec.') ? (s.id.startsWith('sec.go.') ? '打开该分区' : '在那里新建条目') : ''))}</small></div><div class="sk-ek">${chips}${act}</div><div class="sk-df">${custom ? `默认：${def}${platOnly ? ` · 仅为 ${skPlatName(plat)} 设置` : ''}` : ''}</div>${note}<div class="sk-rec" data-skrec="${esc(s.id)}"></div></div>`;
  };
  let h = '';
  for (const g of SK_CATS) { const rows = all.filter(s => skCat(s) === g && (!q || (skLabel(s) + ' ' + (SK_DESC[s.id] || '') + ' ' + skKeysOf(s).map(skText).join(' ')).toLowerCase().includes(q))); if (rows.length) h += `<h4 class="sk-g">${esc(g)}</h4>` + rows.map(row).join(''); }
  return (probs ? `<p class="sk-bad" role="status">${ic('alert', 14)} ${probs} 个快捷键需要处理（在下方标出）。它们已关闭，并未丢失。</p>` : '') + (h || '<p class="hint">没有匹配的快捷键。</p>');
}
function skSettingsHtml() {
  return `<h4 class="mh">${ic('code', 15)} 选择你自己的按键</h4>
  <p class="hint">快捷键可以是一个键、一个组合键（Ctrl+Shift+K）或一个序列（先按 <kbd>g</kbd> 再按 <kbd>t</kbd>）。你的选择会同步到其他设备。OpenTick 在占用一个键之前会先检查，如果其他东西需要它（另一个快捷键、应用、浏览器或操作系统）会告诉你，并且永远不会在不告知你的情况下更改快捷键。</p>
  <div class="sk-tools"><input type="search" id="sk-find" placeholder="查找操作或按键" aria-label="查找操作或按键" autocomplete="off"><button type="button" class="btn sm" data-ska="export">${ic('download', 12)} 导出</button><button type="button" class="btn sm" data-ska="import">${ic('upload', 12)} 导入</button><button type="button" class="btn sm" data-ska="resetall">恢复全部默认</button></div>
  <div id="sk-live" class="sr-only" role="status" aria-live="polite"></div>
  <div id="sk-ed" class="sk-ed">${skEditorHtml('')}</div>`;
}
const skRepaint = () => { const el = $('#sk-ed'); if (el) el.innerHTML = skEditorHtml(($('#sk-find') || {}).value || ''); if (typeof skHintsRefresh === 'function') skHintsRefresh(); };
// recording. With the mouse, the next keys pressed become the shortcut (a sequence if you press several one after the other). With the keyboard, nothing is captured until
// "Record keys" is pressed, so Tab can still walk to the text box and the buttons; Esc always leaves the recorder (and only the recorder).
function skRecStart(id, at, byKeyboard) {
  skRecStop(); const slot = $(`[data-skrec="${CSS.escape ? CSS.escape(id) : id}"]`); if (!slot) return;
  SKR.on = true; SKR.id = id; SKR.at = at; SKR.steps = []; SKR.only = false; SKR.res = null; SKR.listen = !byKeyboard;
  slot.innerHTML = `<div class="sk-recbox" role="group" tabindex="-1" aria-label="为 ${esc(skLabel(skById(id)))} 选择快捷键"><p><b>按下你想要的键</b>，或依次按下多个键组成序列。<kbd>Esc</kbd> 取消。浏览器保留了少数键（如 Ctrl+T）；输入那些键可查看原因。</p>
    <div class="sk-pre" aria-live="polite">…</div>
    <div class="sk-ra"><button type="button" class="btn sm" data-ska="listen" aria-pressed="${SKR.listen}">记录按键</button></div>
    <label>或输入：<input data-sktype maxlength="40" placeholder="Ctrl+Shift+K  或  g 然后 t" autocomplete="off" spellcheck="false" aria-label="输入快捷键"></label>
    <label class="chk"><input type="checkbox" data-skonly> 仅在 ${esc(skPlatName(skPlat()))} 上</label>
    <div class="sk-ra"><button type="button" class="btn sm pri" data-ska="use">使用此键</button><button type="button" class="btn sm" data-ska="cancel">取消</button></div><div class="sk-ver" data-skver></div></div>`;
  const box = $('.sk-recbox', slot), t = $('[data-sktype]', slot); if (SKR.listen) { if (box) box.focus(); skLive('正在监听：按下你想要的键。'); } else if (t) t.focus();
}
function skRecStop() { SKR.on = false; SKR.listen = false; SKR.steps = []; clearTimeout(SKR.timer); $$('.sk-rec').forEach(e => { e.innerHTML = ''; }); }
const skRecBtn = id => $(`[data-skrow="${CSS.escape ? CSS.escape(id) : id}"] [data-ska="rec"]`);
const skPreview = () => { const el = $('.sk-pre'); if (el) el.innerHTML = SKR.steps.length ? SKR.steps.map(skKbd).join('<em>然后</em>') : '…'; };
// the verdict for the key being chosen, with what to do about it
function skVerdict(canon) {
  const s = skById(SKR.id), issues = skIssues(s, canon, { others: skAnalysis().filter(b => !b.off) }), el = $('[data-skver]'); if (!el) return issues;
  const block = issues.filter(x => x.level === 'block'), conf = issues.filter(x => x.level === 'conflict'), warn = issues.filter(x => x.level === 'warn'), info = issues.filter(x => x.level === 'info'), sug = block.length || conf.length ? skSuggest(s.id, canon) : [];
  SKR.res = { canon, block: block.length, conf: conf.map(x => x.with), warn: warn.length };
  el.innerHTML = `<p class="sk-vk">${skKbd(canon)}</p>` + [...block, ...conf].map(x => `<p class="sk-bad" role="alert">${ic('alert', 13)} ${esc(x.text)}</p>`).join('') + warn.map(x => `<p class="sk-warn">${ic('info', 13)} ${esc(x.text)}</p>`).join('') + info.map(x => `<p class="hint">${esc(x.text)}</p>`).join('')
    + (conf.length && !block.length ? `<div class="sk-ra"><button type="button" class="btn sm pri" data-ska="replace">从以下操作夺取：${esc(conf.map(x => '“' + skLabel(skById(x.with)) + '”').filter((v, i, a) => a.indexOf(v) === i).join(', '))}</button></div>` : '')
    + (sug.length ? `<div class="sk-ra"><span class="hint">改为尝试：</span>${sug.map(k => `<button type="button" class="btn sm" data-ska="try" data-k="${esc(k)}">${skKbd(k)}</button>`).join('')}</div>` : '');
  skLive((block[0] || conf[0] || warn[0] || { text: '可自由使用。' }).text);
  return issues;
}
function skCommit(canon, replace) {
  const only = !!($('[data-skonly]') || {}).checked, id = SKR.id, at = SKR.at;
  if (replace) skReplace(id, canon, (SKR.res ? SKR.res.conf : []).filter(Boolean), only, at); else skAddKey(id, canon, only, at);
  skRecStop(); skRepaint(); const nb = skRecBtn(id); if (nb) nb.focus(); skLive(`${skLabel(skById(id))}: ${skText(canon)}`); toast('快捷键已保存'); if (typeof sfx === 'function') sfx('add');
}
// the key pressed while recording (capture phase: nothing else sees it)
function skRecKey(e) {
  if (!SKR.on) return; const t = e.target || {};
  if (!$('.sk-recbox')) { SKR.on = false; SKR.listen = false; return; } // (the window was closed or redrawn: stop listening, never hold the keyboard)
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const id = SKR.id; skRecStop(); skRepaint(); const b = id && skRecBtn(id); if (b) b.focus(); return; }
  if (t.hasAttribute && t.hasAttribute('data-sktype')) { if (e.key === 'Enter') { e.preventDefault(); const c = skFromText(t.value); if (c) { SKR.steps = skSteps(c); skPreview(); skVerdict(c); } else { const v = $('[data-skver]'); if (v) v.innerHTML = '<p class="sk-bad" role="alert">这不是 OpenTick 理解的键。请尝试 Ctrl+Shift+K，或 g 然后 t。</p>'; skLive('这不是 OpenTick 理解的键。'); } } return; }
  if (!SKR.listen) return; // (not recording: the keyboard works as usual)
  e.preventDefault(); e.stopPropagation();
  if (/^(Shift|Control|Alt|Meta|AltGraph|CapsLock|Dead)$/.test(e.key) || e.repeat) return;
  const k = skKeyOf(e), mods = [e.ctrlKey || e.metaKey ? 'Mod' : '', e.shiftKey ? 'Shift' : '', e.altKey ? 'Alt' : ''].filter(Boolean), step = skCanonStep([...mods, k === ' ' ? 'Space' : k].join('+'));
  if (!step) { skLive('该键无法使用。'); return; } if (SKR.steps.length >= 3) SKR.steps = [];
  SKR.steps.push(step); skPreview(); skLive(SKR.steps.map(skText).join(' 然后 ')); clearTimeout(SKR.timer); SKR.timer = setTimeout(() => { if (SKR.on && SKR.steps.length) skVerdict(SKR.steps.join(' ')); }, 900);
}
document.addEventListener('keydown', skRecKey, true);
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-ska]'); if (!b || !b.closest('#sk-ed, .sk-tools')) return; const a = b.dataset.ska, id = b.dataset.id;
  if (a === 'rec') skRecStart(id, +b.dataset.i, e.detail === 0); // (detail 0: pressed with the keyboard)
  else if (a === 'listen') { SKR.listen = !SKR.listen; b.setAttribute('aria-pressed', SKR.listen); if (SKR.listen) { SKR.steps = []; skPreview(); const box = $('.sk-recbox'); if (box) box.focus(); skLive('正在监听：按下你想要的键。Esc 停止。'); } else skLive('未在监听。'); }
  else if (a === 'cancel') { const rid = SKR.id; skRecStop(); skRepaint(); const nb = rid && skRecBtn(rid); if (nb) nb.focus(); }
  else if (a === 'use') { const c = SKR.steps.length ? SKR.steps.join(' ') : ''; if (!c) { skLive('请先按下按键，或输入它们。'); return; } const iss = skVerdict(c); if (!iss.some(x => x.level === 'block' || x.level === 'conflict')) skCommit(c, false); }
  else if (a === 'try') { SKR.steps = skSteps(b.dataset.k); skPreview(); skVerdict(b.dataset.k); }
  else if (a === 'replace') { if (SKR.res) skCommit(SKR.res.canon, true); }
  else if (a === 'del') { skRemoveKey(id, +b.dataset.i, !!(skRecOf(id) && skRecOf(id).pf && skRecOf(id).pf[skPlat()])); skRepaint(); toast('快捷键已移除'); }
  else if (a === 'reset') { skReset(id, skPlatOnly(id)); skRepaint(); toast('已恢复默认'); }
  else if (a === 'resetall') askConfirm('将每个快捷键恢复为默认？你在所有设备上的自选设置都会被移除。', '恢复').then(ok => { if (ok) { skResetAll(); toast('所有快捷键已恢复'); } openSettings('keys'); }); // (the question replaces the Settings window, so Settings is opened again)
  else if (a === 'export') saveText('opentick-shortcuts.json', skExport()).then(ok => { if (ok) toast('快捷键已保存'); });
  else if (a === 'import') pickText(['json', 'txt'], 'OpenTick 快捷键').then(f => { if (!f) return; const r = skImport(f); if (!r.ok) { toast(r.error); return; } skRepaint(); toast(`已导入 ${r.added} 个快捷键${r.needAttention ? `；${r.needAttention} 个需要处理` : ''}`); }).catch(() => toast('无法读取该文件'));
});
document.addEventListener('input', e => { const t = e.target; if (t && t.id === 'sk-find') { const el = $('#sk-ed'); if (el) el.innerHTML = skEditorHtml(t.value); } });

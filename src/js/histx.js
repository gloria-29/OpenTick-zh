/* OpenTick histx: History also records what changed in Settings, and what was imported or installed (packs, themes, sections, data).
   Settings: after every save the settings are compared with how they were; a change to one of the options the person sets (not to where a panel
   was dragged or what was scrolled) becomes one line: "Sound: volume 70 → 40". Changes made within a minute to the same group fold into one
   line, so dragging a slider is one entry. Anything that looks like a secret (token, password, key) is noted as "changed" without its value.
   Imports and installs call histNote() where they happen (packs.js, themes.js, import.js, data.js); this file only adds the filter names, the
   icons, the settings comparison and the page each line opens.
   Everything here is read by flush() through function declarations only (flush can run while the app is still loading). */
var HX_READY = false, HX_PREV = null;
function hxGroups() { // top-level setting -> [label, Settings page]
  return {
    theme: ['主题', 'appearance'], customThemes: ['自定义主题', 'appearance'], themeOpts: ['主题选项', 'appearance'], look: ['字体与文本', 'appearance'], iconSet: ['图标集', 'appearance'], bg: ['背景', 'appearance'], eink: ['电子墨水模式', 'appearance'],
    banners: ['横幅', 'general'], secLook: ['分区名称、图标与颜色', 'appearance'], layout: ['布局', 'appearance'], glass: ['玻璃效果', 'appearance'],
    weekStart: ['一周从哪天开始', 'general'], dateFmt: ['日期格式', 'general'], clock: ['时钟与时间格式', 'general'], tz: ['时区', 'general'], tt: ['计划表时段', 'general'], tips: ['提示', 'general'],
    tasks: ['任务默认值', 'input'], qb: ['快捷按钮', 'input'], kw: ['关键词', 'input'], cf: ['自定义字段', 'input'], draw: ['绘图', 'notes'], notes: ['笔记', 'notes'],
    quiet: ['免打扰时段', 'notifications'], digest: ['每日摘要', 'notifications'], sound: ['声音', 'sound'], pomo: ['专注计时', 'sound'], a11y: ['无障碍', 'access'], keys: ['键盘快捷键', 'keys'],
    backup: ['自动备份', 'backups'], upd: ['更新', 'about'], pkUpd: ['扩展包更新', 'sections'], svc: ['后台服务', 'about'], bridge: ['已连接应用', 'widgets'], history: ['历史记录', 'integrity'], watch: ['手表表盘', 'widgets'], cd: ['倒计时', 'general'], ct: ['联系人', 'general'],
  };
}
const hxUiPaths = () => ({ 'ui.hidePages': '隐藏的视图', 'ui.pins': '置顶视图', 'ui.navOrder': '分区顺序', 'ui.density': '密度', 'ui.autoDetail': '自动打开任务面板' });
const hxSecret = p => /(token|secret|password|passphrase|credential|apikey|api_key|auth)/i.test(p);
function hxFlat(s) { // { 'group.sub': value }, two levels deep (deeper values are kept whole)
  const out = {}, G = hxGroups(), U2 = hxUiPaths();
  for (const k of Object.keys(s || {})) {
    const v = s[k];
    if (k === 'ui') { for (const p of Object.keys(U2)) { const sub = p.slice(3); if (v && sub in v) out[p] = v[sub]; } continue; }
    if (!G[k]) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) { for (const sub of Object.keys(v)) out[k + '.' + sub] = v[sub]; }
    else out[k] = v;
  }
  return out;
}
const HX_SUB = { on: '开启', off: '关闭', vol: '音量', volume: '音量', view: '视图', mode: '模式', sort: '排序', group: '分组', scope: '范围', filter: '筛选', color: '颜色', colors: '颜色', words: '关键词', legend: '图例', hints: '提示', spell: '拼写检查', autoList: '自动列表', undoBtns: '撤销按钮', undoDepth: '撤销步数', defList: '默认清单', defPrio: '默认优先级', defDur: '默认时长', defRem: '默认提醒', addPos: '添加位置', confirmDel: '删除确认', rounds: '轮次', auto: '自动', faceDown: '扣放手机', from: '开始', to: '结束', classes: '课程', adOpen: '自动打开', density: '密度', scale: '缩放', sideW: '侧边栏宽度', detailW: '详情面板宽度', side: '侧边栏', detail: '详情面板', fold: '折叠', hidePages: '隐藏的视图', pageOrder: '页面顺序', pins: '置顶视图', navOrder: '分区顺序', compact: '紧凑', schoolOpen: '课程展开', autoDetail: '自动打开任务面板', theme: '主题', weekStart: '一周从哪天开始', dateFmt: '日期格式', h24: '时间格式', sec: '秒', base: '基准', start: '开始', end: '结束', range: '范围', kinds: '类型', acts: '操作', hide: '隐藏的面板', sub: '包含子清单', contrast: '对比度', bold: '粗体', dys: '易读字体', spacing: '间距', links: '链接', nocol: '无颜色', gray: '灰度', cursor: '光标', tap: '点按目标', focus: '焦点', labels: '标签', notrans: '减少动态效果', toast: '提示时长', tactile: '触觉反馈', tacLevel: '触觉强度', persist: '保持运行', keep: '保留', tray: '托盘', autostart: '开机自启', custom: '自定义', name: '名称', ui: '界面', text: '文本', code: '代码', lh: '行高', snip: '片段', style: '样式', intensity: '强度', speed: '速度', animate: '动画', enabled: '已启用', reminder: '提醒', sound: '声音', time: '时间', date: '日期', title: '标题', width: '宽度', height: '高度', opacity: '不透明度', pressure: '压力', smooth: '平滑', eraser: '橡皮擦', fill: '填充', snap: '吸附', straighten: '拉直', barrel: '笔身按钮', recent: '最近使用', bg: '背景', paper: '纸张', adapt: '保持可见', stylus: '仅手写笔', palm: '防误触' };
const hxHuman = t => HX_SUB[t] || String(t).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
// what a History line may keep of a value: short, never a secret, never a whole object
function hxKeep(path, v) {
  if (hxSecret(path)) return '•••';
  if (path === 'customThemes') return (Array.isArray(v) ? v : []).map(x => String((x && x.name) || '').slice(0, 60));
  if (Array.isArray(v)) return v.slice(0, 30).map(x => (x && typeof x === 'object' ? JSON.stringify(x) : String(x)).slice(0, 60));
  if (v && typeof v === 'object') return JSON.stringify(v).slice(0, 120);
  return typeof v === 'string' ? v.slice(0, 120) : v;
}
function hxVal(path, v) {
  if (hxSecret(path)) return '•••';
  if (path === 'clock.h24') return v ? '24 小时制' : '12 小时制';
  if (v === true) return '开'; if (v === false) return '关'; if (v === undefined) return '默认'; if (v === null || v === '') return '无';
  if (path === 'theme') { const t = (typeof THEMES !== 'undefined' ? THEMES : []).find(x => x[0] === v) || (typeof customTheme === 'function' ? (customTheme(v) ? [v, customTheme(v).name] : null) : null); return t ? t[1] : String(v); }
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v.length > 40 ? v.slice(0, 39) + '…' : v;
  return null; // a list or an object: told by hxDelta
}
function hxDelta(path, a, b) {
  const label = hxUiPaths()[path] || (path === 'clock.h24' ? '时间格式' : hxHuman(path.includes('.') ? path.slice(path.indexOf('.') + 1) : path));
  if (path === 'customThemes') { const A = (a || []).map(x => x && x.name), B = (b || []).map(x => x && x.name), add = B.filter(x => !A.includes(x)), rem = A.filter(x => !B.includes(x)); return [add.length && '新增 ' + add.join('、'), rem.length && '移除 ' + rem.join('、')].filter(Boolean).join('；') || '已编辑'; }
  if (Array.isArray(a) || Array.isArray(b)) { const A = (a || []).map(String), B = (b || []).map(String), add = B.filter(x => !A.includes(x)), rem = A.filter(x => !B.includes(x)); return label + ': ' + ([add.length && '+' + add.slice(0, 4).join('、+'), rem.length && '−' + rem.slice(0, 4).join('、−')].filter(Boolean).join(' ') || '已重新排序'); }
  const x = hxVal(path, a), y = hxVal(path, b); if (x == null || y == null) return label + ' 已更改';
  return path.includes('.') || hxUiPaths()[path] ? `${label}: ${x} → ${y}` : `${x} → ${y}`;
}
// called by flush() after the records were stamped
function histSettings() {
  if (!HX_READY || typeof histOn !== 'function' || !S.settings) return;
  let cur; try { cur = hxFlat(S.settings); } catch (e) { return; }
  const prev = HX_PREV; HX_PREV = JSON.parse(JSON.stringify(cur)); if (!prev || !histOn()) return;
  const G = hxGroups(), groups = {};
  for (const p of new Set([...Object.keys(prev), ...Object.keys(cur)])) {
    if (JSON.stringify(prev[p]) === JSON.stringify(cur[p])) continue;
    const top = p === 'ui' || p.startsWith('ui.') ? 'ui' : p.split('.')[0]; (groups[top] ||= []).push(p);
  }
  const now = Date.now();
  for (const top of Object.keys(groups)) {
    const g = top === 'ui' ? ['侧边栏与分区', 'appearance'] : G[top]; if (!g) continue;
    const e = S.history.slice(-12).reverse().find(x => x.k === 'settings' && x.sg === top && now - x.t < 60000), f = e ? e.sf : {};
    for (const p of groups[top]) f[p] = f[p] ? [f[p][0], hxKeep(p, cur[p])] : [hxKeep(p, prev[p]), hxKeep(p, cur[p])];
    for (const p of Object.keys(f)) if (JSON.stringify(f[p][0]) === JSON.stringify(f[p][1])) delete f[p];
    const ps = Object.keys(f), d = ps.slice(0, 3).map(p => hxDelta(p, f[p][0], f[p][1])).join(' · ') + (ps.length > 3 ? ` · 另有 ${ps.length - 3} 项` : '');
    if (e) { if (!ps.length) S.history.splice(S.history.indexOf(e), 1); else { e.t = now; e.sf = f; e.d = d; } }
    else if (ps.length) { S.history.push({ t: now, k: 'settings', a: 'edit', id: 'tab:' + g[1], n: g[0], d, sg: top, sf: f }); if (S.history.length > HIST_MAX) S.history.splice(0, S.history.length - HIST_MAX); }
  }
}
// the page a settings line opens
function histOpenSettings(id) { const tab = String(id || '').replace(/^tab:/, ''); openSettings(SET_TABS.some(t => t[0] === tab) ? tab : 'general'); }
HX_READY = true;

/* OpenTick preferences added in 0.5: the settings tabs' content for new tasks, notifications, accessibility, keyboard and privacy, and
   the accessibility options themselves (applied as attributes on <html>, styled in styles.css). The values live in S.settings; the ones that describe the person
   (theme, quiet hours, accessibility, clock...) also travel as the synced `prefs` records, the ones that describe the device do not (PREF_SYNC in core.js). A field is bound with data-pf="group.key" (checkbox -> true/false, number inputs and data-pfn -> number, else text). */

const prefGet = path => path.split('.').reduce((o, k) => (o == null ? o : o[k]), S.settings);
function prefSet(path, v) {
  const ks = path.split('.'), last = ks.pop(); let o = S.settings; for (const k of ks) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  o[last] = v; save(); prefApplied(path);
}
function prefApplied(path) {
  if (path === 'history.on') histToggled();
  if (path === 'bridge.on' && typeof bridgeNative === 'function') bridgeNative(); // register (or remove) the opentick:// scheme with the system
  if (path.startsWith('ui.')) { uiApply(); if (path === 'ui.density' || path === 'ui.autoDetail') { S.settings.ui.compact = S.settings.ui.density === 'compact'; renderDetail(); } }
  else if (path.startsWith('a11y.')) { a11yApply(); if ((path === 'a11y.tactile' && S.settings.a11y.tactile || path === 'a11y.tacLevel') && typeof tactile === 'function') { if (!tactile('done', true)) toast('此设备无法通过网页振动，所以这里感觉不到什么。（iPhone/iPad 和 Android 应用可以。）'); } }
  else if (path.startsWith('notes.')) { if (typeof undoApply === 'function') undoApply(); }
  else if (path === 'dateFmt') render();
  else if (path === 'iconSet') { if (typeof icoChanged === 'function') icoChanged(); }
  else if (path.startsWith('look.')) { lookApply(); if (/^look\.(ui|text|code)$/.test(path)) lookRefresh(); }
  else if (path.startsWith('eink.')) { motionApply(); a11yApply(); }
  else if (path.startsWith('watch.')) watchApply();
  else if (path.startsWith('keys.')) skHintsRefresh();
  else if (path.startsWith('svc.') && typeof bgSync === 'function') bgSync(true);
  else if ((path.startsWith('quiet.') || path.startsWith('digest.')) && typeof bgSync === 'function') bgSync(true);
}

/* ---- accessibility ---- */
const A11Y_FLAGS = { contrast: 'hc', bold: 'bold', dys: 'dys', links: 'links', nocol: 'nocol', gray: 'gray', tap: 'tap', focus: 'focus', labels: 'labels', notrans: 'notrans' };
function a11yApply() {
  if (typeof document === 'undefined' || !document.documentElement || !document.documentElement.setAttribute) return;
  const r = document.documentElement, a = (S.settings && S.settings.a11y) || {};
  const set = (k, on, v = '') => { if (on) r.setAttribute('data-' + k, v); else if (r.removeAttribute) r.removeAttribute('data-' + k); };
  const ek = typeof einkOn === 'function' && einkOn(); // e-ink mode turns on what e-paper needs: strong contrast, marks instead of colour, no transparency, big targets
  const eff = ek ? { ...a, contrast: true, nocol: true, notrans: true, tap: true } : a;
  for (const [k, attr] of Object.entries(A11Y_FLAGS)) set(attr, !!eff[k]);
  const pg = ek && ((S.settings.eink || {}).pager !== false); set('eink', ek, 'on'); set('pager', pg, 'on'); if (typeof einkPager === 'function') einkPager(pg);
  set('spc', a.spacing && a.spacing !== 'normal', a.spacing); set('cursor', a.cursor && a.cursor !== 'normal', a.cursor);
}
const A11Y_GROUPS = [
  ['视觉', [
    ['contrast', 'check', '高对比度', '更强的文字、边框和焦点。也会遵循你系统的“增强对比度”设置。'],
    ['bold', 'check', '粗体文字', '各处文字都更粗。'],
    ['dys', 'check', '更易读的字体', '宽敞开放的字体栈（如已安装 Atkinson Hyperlegible、Lexend 或 OpenDyslexic，否则使用 Verdana 或 Tahoma），字距更大。字体未随附，以保持应用小巧且可离线使用。'],
    ['spacing', 'select', '文字间距', '', [['normal', '正常'], ['relaxed', '宽松'], ['loose', '很宽松']]],
    ['links', 'check', '链接下划线', '链接始终带下划线，而不仅仅是悬停时。'],
    ['nocol', 'check', '不依赖颜色', '为优先级（!、!!、!!!）、已过期日期和已完成任务添加标记，使其无需颜色也能辨认。'],
    ['gray', 'check', '灰度', '移除应用中的所有颜色。'],
    ['cursor', 'select', '鼠标指针', '', [['normal', '正常'], ['large', '大']]],
    ['labels', 'check', '图标按钮的文字标签', '在每个仅有图标的按钮旁显示名称。'],
    ['notrans', 'check', '减少透明度和背景效果', '实心面板，无移动的背景形状。'],
  ]],
  ['移动与点按', [
    ['tap', 'check', '更大的点按目标', '按钮、行和字段至少 44 px 高。'],
    ['tactile', 'check', '触觉反馈', '按下按钮时轻微振动，完成、删除或出错时振动更明显。在 Android 和 iPhone/iPad 应用中，它使用手机自身的触觉反馈；在浏览器中仅适用于 Android 手机和平板（iPhone、iPad 和电脑无法让网页振动）。'],
    ['tacLevel', 'select', '触觉强度', '如果感觉不到反馈，请调高它；有些手机需要比其他手机更长或更强的脉冲。选择后你会立即感受到新的强度。', [['light', '轻'], ['medium', '中'], ['strong', '强']]],
    ['focus', 'check', '强焦点轮廓', '在键盘当前所在位置周围显示粗而明亮的轮廓。'],
    ['tips', 'check', '按钮工具提示', '将鼠标悬停在按钮上，或在触摸屏上长按它，即可查看其作用。'],
  ]],
  ['思考与专注', [
    ['motion', 'check', '减少动态效果', '关闭动画（与“外观 → 动画”相同）。'],
    ['confirm', 'check', '将任务移到回收站前询问', '删除前进行确认。'],
    ['toast', 'select', '消息停留时间', '小弹出消息在屏幕上停留的时长。', [[3, '3 秒'], [6, '6 秒'], [12, '12 秒'], [0, '直到我关闭它们']]],
  ]],
  ['屏幕阅读器与键盘', [
    ['info', 'note', '', '消息会被播报（实时区域），按钮都有名称，对话框会锁定焦点，一切都可通过键盘完成。按 ? 查看快捷键。日期和时间会按你设备的语言和时钟读出。'],
  ]],
];
function a11ySettingsHtml() {
  const a = S.settings.a11y, mv = S.settings.motion === 'off';
  return `<p class="hint">这些选项保存在此设备上。界面大小（缩放）位于<button class="linkb" data-stab="appearance">外观</button>中。</p>`
    + A11Y_GROUPS.map(([g, rows]) => `<h4 class="mh${g === '视觉' ? ' first' : ''}">${g}</h4>` + rows.map(([k, type, label, hint, optsx]) => {
      if (type === 'note') return `<p class="hint">${esc(hint)}</p>`;
      if (type === 'select') return `<label class="a11y-r"><span><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span><select data-pf="a11y.${k}"${k === 'toast' ? ' data-pfn="1"' : ''}>${opts(optsx, a[k])}</select></label>`;
      const on = k === 'motion' ? mv : k === 'confirm' ? !!S.settings.tasks.confirmDel : k === 'tips' ? S.settings.tips.on !== false : !!a[k], path = k === 'motion' ? '' : k === 'confirm' ? 'tasks.confirmDel' : k === 'tips' ? 'tips.on' : 'a11y.' + k;
      return `<label class="a11y-r tg"><span><b>${esc(label)}</b><small>${esc(hint)}</small></span><input type="checkbox" ${k === 'motion' ? 'data-pfa="motion"' : `data-pf="${path}"`}${on ? ' checked' : ''}></label>`;
    }).join('')).join('');
}

/* ---- the other settings tabs ---- */
function tasksSettingsHtml() {
  const t = S.settings.tasks;
  return `<h4 class="mh">新任务</h4><div class="form">
<label>默认清单<select data-pf="tasks.defList">${opts([['', '收件箱'], ...S.lists.filter(l => l.id !== 'inbox').map(l => [l.id, listLabel(l.id)])], t.defList)}</select></label>
<label>默认优先级<select data-pf="tasks.defPrio" data-pfn="1">${opts([[0, '无'], [1, '低'], [2, '中'], [3, '高']], t.defPrio)}</select></label>
<label>默认时长（适用于有时间的任务）<select data-pf="tasks.defDur" data-pfn="1">${opts([[0, '无时长'], [15, '15 分钟'], [30, '30 分钟'], [45, '45 分钟'], [60, '1 小时'], [90, '1 小时 30 分钟'], [120, '2 小时']], t.defDur)}</select></label>
<label>新任务添加到<select data-pf="tasks.addPos">${opts([['top', '清单顶部'], ['bottom', '清单底部']], t.addPos)}</select></label></div>
<div class="lbl" style="margin-top:8px">有日期任务的默认提醒${remHtml('defrem', t.defRem)}</div>
<div class="mrow tight" style="margin-top:10px"><label class="chkl"><input type="checkbox" data-pf="tasks.confirmDel"${t.confirmDel ? ' checked' : ''}> 将任务移到回收站前询问</label><label class="chkl"><input type="checkbox" data-pf="ui.schoolOpen"${S.settings.ui.schoolOpen ? ' checked' : ''}> 在任务面板中保持学校选项展开</label></div>
<p class="hint">学校区块（课程、作业、考试）在任务详情中默认折叠，除非你打开它。勾选最后一个复选框可使其默认展开。</p>`;
}
function notifSettingsHtml() {
  const q = S.settings.quiet, d = S.settings.digest;
  return `<div class="dgrid"><button data-m="notif">${ic('bell', 18)}<span><b>允许通知</b><small>向系统请求权限</small></span></button><button data-pfa="testnotif">${ic('send', 18)}<span><b>发送测试</b><small>查看提醒的样子</small></span></button></div>
${typeof svcSettingsHtml === 'function' ? svcSettingsHtml() : ''}
<h4 class="mh">勿扰时段</h4>
<div class="mrow tight"><label class="chkl"><input type="checkbox" data-pf="quiet.on"${q.on ? ' checked' : ''}> 在以下时段暂缓提醒</label><input type="time" data-pf="quiet.from" value="${esc(q.from)}" aria-label="从"> 至 <input type="time" data-pf="quiet.to" value="${esc(q.to)}" aria-label="到"></div>
<p class="hint">落在此期间的提醒会在勿扰时段结束时送达。</p>
<h4 class="mh">晨间摘要</h4>
<div class="mrow tight"><label class="chkl"><input type="checkbox" data-pf="digest.on"${d.on ? ' checked' : ''}> 每日在以下时间发送任务和课程摘要</label><input type="time" data-pf="digest.at" value="${esc(d.at)}" aria-label="时间"></div>
<p class="hint">课程提醒在课程设置中设置（可提前任意时长）。任务的提醒在其详情中：可随意添加多个，设为提前一段时间或确切的日期和时间。</p>`;
}
function keysSettingsHtml() {
  return `<p class="hint">${skOn() ? '键盘快捷键适用于电脑。在手机和平板上不使用。' : '键盘快捷键适用于电脑；在手机和平板上已关闭。'}</p>
<label class="a11y-r tg"><span><b>在按钮上显示按键</b><small>在侧边栏的页面、搜索框和带文字的按钮上显示小键帽。图标按钮会在其工具提示中标明快捷键。</small></span><input type="checkbox" data-pf="keys.hints"${S.settings.keys.hints !== false ? ' checked' : ''}></label>
<div class="dgrid"><button data-pfa="shortcuts">${ic('code', 18)}<span><b>查看所有快捷键</b><small>可搜索 · 或在任意处按 ?</small></span></button></div>
${typeof skSettingsHtml === 'function' ? skSettingsHtml() : ''}
<p class="hint">右键点击任务、清单、笔记、模板、日历日期或课程表块，可获得与其 ⋯ 按钮相同的选项。右键点击时按住 Shift 可打开浏览器自身的菜单。</p>`;
}
function privacySettingsHtml() {
  return `<h4 class="mh">隐私</h4><p class="hint">OpenTick 没有账号、没有分析、没有跟踪。除非你开启同步，否则你的数据只留在此设备上，并且可以加密。</p>
<div class="dgrid"><button data-pfa="privacy">${ic('shield', 18)}<span><b>隐私政策</b><small>OpenTick 对你的数据会做什么、不会做什么</small></span></button></div>`;
}
function openPrivacy() {
  openModal(`<h3>${ic('shield', 18)} 隐私政策</h3><div class="md priv">${md(PRIVACY_MD)}</div><div class="mact"><button class="pri" data-m="ok">关闭</button></div>`, m => { m.onclick = e => { if (e.target.closest('[data-m=ok]') || e.target.classList.contains('mback')) closeModal(); }; }, 'wide');
}

/* ---- wiring: the settings window's sections, its search, and the fields above ----
   On a computer the sections are a list down the left; on a phone a strip across the top that stays where it is when you tap (it sits outside the
   part that scrolls, and is only moved when the section you tapped is partly out of view). */
function prefTab(k) {
  U.setTab = k; const m = $('#modal'); if (!m) return;
  const q = $('#setq', m); if (q && q.value) { q.value = ''; setSearchRun(m); } // picking a section ends a search
  $$('.stb', m).forEach(b => { const on = b.dataset.stab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  $$('.stab', m).forEach(s => { s.hidden = s.dataset.tab !== k; });
  const c = $('#setc', m); if (c) c.scrollTop = 0;
  prefTabShow(m, true);
}
// keep the chosen section visible in the phone strip: only when it is partly out of view, and without the page jumping
function prefTabShow(m, tapped) {
  const on = $('.stb.on', m), strip = $('.set-n', m); if (!on || !strip || strip.scrollWidth <= strip.clientWidth + 2) return;
  const l = on.offsetLeft, r = l + on.offsetWidth, v0 = strip.scrollLeft, v1 = v0 + strip.clientWidth;
  if (tapped && l >= v0 && r <= v1) return;
  try { strip.scrollLeft = l < v0 || !tapped ? Math.max(0, l - 12) : r - strip.clientWidth + 12; } catch (e) { /* no layout */ }
}
/* search: every setting is an entry (its label, the small print under it and its section's name and keywords); a result switches to the
   section and flashes the setting. The entries are read from the page each time, so they always match what is there. */
const SET_ALIAS = {
  general: '通用 开始 主页 时钟 时间 日期格式 横幅 start screen home week monday sunday clock time 12-hour 24-hour am pm time format date format style day month iso banners seconds',
  appearance: '外观 图标 主题 深色 浅色 玻璃 颜色 字体 行距 尺寸 缩放 密度 动画 背景效果 墨水屏 侧边栏 布局 固定 icons icon set icon pack theme dark light glass liquid glass colours colors font fonts typeface line spacing css snippet snippets options size zoom scale density spacing animation motion background effects e-ink eink smartwatch watch wear os round square wrist sidebar sections views order pinned pins rename section icon colour layout hide',
  input: '输入 任务 默认清单 优先级 提醒 快速添加 关键词 自定义字段 快捷按钮 悬浮按钮 快捷键 计时器 笔记 tasks default list priority reminder quick add keywords keyword highlight custom keywords fields custom fields buttons quick buttons floating button fab plus sticky free drag move corner position shortcut key custom action command timer note entry section pack text parsing',
  notes: '笔记 写作 拼写检查 自动更正 撤销 重做 历史 绘图 手写 notes writing spelling spellcheck autocorrect list continue enter undo redo history steps ctrl z drawing draw pen stylus ink sketch handwriting',
  notifications: '通知 提醒 警报 推送 reminders alerts notify notifications push banner',
  sound: '声音 音量 振动 触觉 专注 番茄钟 休息 铃声 音频 sound volume vibrate haptic focus pomodoro timer break long break sessions rounds automatic auto start next chime custom notification sound ringtone reminder tone audio file mp3',
  access: '无障碍 对比度 减少动态效果 大文字 点按目标 屏幕阅读器 阅读障碍 触觉 振动 accessibility contrast reduce motion large text tap targets screen reader dyslexia tactile haptic vibration vibrate feedback buzz touch',
  keys: '键盘 快捷键 按键 提示 键帽 keyboard shortcuts keys hotkeys hints key caps',
  data: '数据 同步 加密 保险库 密码短语 云 锁定 恢复密钥 sync encryption vault passphrase webdav git s3 cloud lock recovery key',
  backups: '备份 导出 导入 恢复 快照 自动备份 文件夹 backup backups export import restore snapshot restore point automatic backup folder google drive onedrive dropbox ticktick todoist trello',
  integrity: '完整性 检查 验证 健康 损坏 缺失 修复 历史 统计 热力图 删除 data integrity check verify health corrupt damaged missing lost loss repair history statistics stats activity log changes heatmap delete wipe danger',
  widgets: '小部件 主屏幕 悬浮窗口 集成 桥接 链接 工具 连接 widgets home screen android floating window integrations bridge api link tools connect',
  about: '关于 隐私政策 帮助 指南 版本 许可证 致谢 更新 诊断 日志 about privacy policy help guide version licence license credits update updates upgrade new version release check for updates automatically diagnostic log',
};
const SET_ITEM = 'h4.mh, label, .a11y-r, .dgrid > button, details > summary, .vrow.vsh, .about';
const SET_OUTER = 'label, .a11y-r, .dgrid > button, summary';
function setLabelOf(el) {
  const b = el.querySelector('b,strong'); if (b && !el.matches('h4,summary')) return b.textContent.replace(/\s+/g, ' ').trim();
  if (el.matches('h4,summary,.about')) return el.textContent.replace(/\s+/g, ' ').trim().slice(0, 60);
  let t = ''; el.childNodes.forEach(n => { if (n.nodeType === 3) t += n.textContent; else if (n.nodeType === 1 && !/^(SELECT|INPUT|TEXTAREA|BUTTON|SVG)$/i.test(n.tagName) && !n.querySelector('select,input,textarea')) t += ' ' + n.textContent; });
  t = t.replace(/\s+/g, ' ').trim();
  return t || el.textContent.replace(/\s+/g, ' ').trim().slice(0, 60);
}
function setIndex(m) {
  const out = [];
  for (const [k, name] of SET_TABS.map(t => [t[0], t[1]])) {
    out.push({ tab: k, tabName: name, label: name, hint: '分区', hay: (name + ' ' + (SET_ALIAS[k] || '')).toLowerCase(), el: null });
    const sec = $(`.stab[data-tab="${k}"]`, m); if (!sec) continue;
    for (const el of sec.querySelectorAll(SET_ITEM)) {
      if (el.parentElement && el.parentElement.closest(SET_OUTER) && !el.matches('h4.mh')) continue; // only the outermost block of a setting
      const label = setLabelOf(el); if (!label) continue;
      const sm = el.querySelector('small'), hint = sm ? sm.textContent.replace(/\s+/g, ' ').trim() : '';
      out.push({ tab: k, tabName: name, label, hint, hay: (label + ' ' + hint).toLowerCase(), el });
    }
  }
  return out;
}
function setSearchRun(m) {
  const q = $('#setq', m), box = $('#setres', m); if (!q || !box) return;
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean), tabs = $$('.stab', m);
  if (!words.length) { box.hidden = true; box.innerHTML = ''; tabs.forEach(s => { s.hidden = s.dataset.tab !== U.setTab; }); return; }
  tabs.forEach(s => { s.hidden = true; });
  const hits = setIndex(m).filter(e => words.every(w => e.hay.includes(w))), seen = new Set(), list = [];
  for (const e of hits) { const key = e.tab + '|' + e.label; if (seen.has(key)) continue; seen.add(key); list.push(e); }
  // a section's own entry comes first only when nothing inside it matched better
  box._hits = list.slice(0, 40); box.hidden = false;
  box.innerHTML = box._hits.length ? box._hits.map((e, i) => `<button class="sr-i" data-sres="${i}"><span class="sr-t">${esc(e.label)}</span><small>${e.hint === '分区' ? '设置分区' : esc(e.tabName) + (e.hint ? ' · ' + esc(e.hint.slice(0, 90)) : '')}</small></button>`).join('')
    : `<p class="hint sr-none">没有与“${esc(q.value.trim())}”匹配的设置。请尝试其他词，如“同步”、“深色”或“提醒”。</p>`;
}
function setSearchGo(m, i) {
  const box = $('#setres', m), e = box && box._hits && box._hits[i]; if (!e) return;
  prefTab(e.tab); // ends the search and shows the section
  const el = e.el; if (!el || !el.isConnected) return;
  const d = el.closest('details'); if (d) d.open = true;
  try { el.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (err) { /* no layout */ }
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1800);
}
document.addEventListener('input', e => { const t = e.target; if (t && t.id === 'setq') { const m = $('#modal'); if (m) setSearchRun(m); } });
document.addEventListener('keydown', e => {
  const t = e.target; if (!t || t.id !== 'setq') return; const m = $('#modal');
  if (e.key === 'Enter') { e.preventDefault(); setSearchGo(m, 0); }
  else if (e.key === 'Escape' && t.value) { e.preventDefault(); e.stopPropagation(); t.value = ''; setSearchRun(m); }
}, true);
function prefRead(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.dataset.pfn || el.type === 'number') return +el.value || 0;
  return el.value;
}
document.addEventListener('click', async e => {
  const t = e.target; if (!t || !t.closest || !$('#modal .set-n')) return;
  const tab = t.closest('[data-stab]'); if (tab) { prefTab(tab.dataset.stab); return; }
  const sr = t.closest('[data-sres]'); if (sr) { setSearchGo($('#modal'), +sr.dataset.sres); return; }
  const a = t.closest('[data-pfa]'); if (!a) return;
  const k = a.dataset.pfa;
  if (k === 'testnotif') { await ensureNotify(); notify('OpenTick', '这就是提醒的样子。'); sfx('chime'); }
  else if (k === 'shortcuts') { closeModal(); openShortcuts(); }
  else if (k === 'privacy') { closeModal(); openPrivacy(); }
});
document.addEventListener('change', e => {
  const el = e.target; if (!el || !el.dataset || !$('#modal .set-n')) return;
  if (el.dataset.pfa === 'motion') { S.settings.motion = el.checked ? 'off' : 'normal'; motionApply(); save(); return; }
  if (el.dataset.pf) {
    prefSet(el.dataset.pf, prefRead(el));
    if (el.dataset.pf === 'tasks.confirmDel') { const o = $$('[data-pf="tasks.confirmDel"]').find(x => x !== el); if (o) o.checked = el.checked; }
    return;
  }
  const rb = el.closest && el.closest('[data-rem=defrem]');
  if (rb) { remSync(rb); prefSet('tasks.defRem', remRead(rb)); }
});

// what new tasks start with (quick add and the + buttons)
function prefNewTask(t, parsed) {
  const p = S.settings.tasks; if (!p) return t;
  if (!t.priority && p.defPrio) t.priority = p.defPrio;
  if (t.time && !t.dur && p.defDur) t.dur = p.defDur;
  if (t.due && p.defRem != null && !remsOf(t).length) remsSet(t, [p.defRem]);
  if (p.addPos === 'bottom') t.order = Math.max(0, ...S.tasks.map(x => x.order || 0)) + 1000;
  return t;
}

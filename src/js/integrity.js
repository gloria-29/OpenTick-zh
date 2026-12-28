/* OpenTick integrity: Settings -> Data integrity. "Check my data" answers, in plain words, whether everything you made is still here and still safe:
     saved copy     what is stored on this device is the same as what you see (and how full the storage is)
     structure      every record is complete, nothing is listed twice
     links          tasks point at lists, timetable slots and classes that still exist
     attachments    every attached file is still in the device's file store
     counts         nothing has quietly shrunk: today's counts against the highest this device has seen and against the newest restore point
     backups        a restore point exists, how old it is, and that the ones kept can be read
     encryption     whether device / sync / backup encryption is on and working (a sealed round trip is tried)
     sync           whether sync is connected and the last time it worked
     storage        the room left for this app (and, on the web, whether the browser promised to keep it)
     clock          no record is dated in the future (that would let it win every sync)
   Checks only read (apart from a harmless probe key). A repair takes a restore point first, changes only what is plainly broken, and is written to
   History. The results, the highest counts seen and the last 20 runs are kept on this device only (localStorage "opentick.integrity.v1": never synced,
   never part of the data, so a check can not change what sync or a backup carries). */
const INTEG_KEY = 'opentick.integrity.v1';
const INTEG_COLLS = [['tasks', '任务'], ['lists', '清单'], ['notes', '笔记'], ['habits', '习惯'], ['projects', '项目'], ['school', '课程项目'], ['contacts', '联系人'], ['templates', '模板'], ['countdowns', '倒计时'], ['boards', '看板'], ['slots', '课程表时间段'], ['tags', '标签'], ['centries', '章节条目'], ['drawings', '绘图']];
function integLoad() { try { const o = JSON.parse(localStorage.getItem(INTEG_KEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function integStore(o) { try { localStorage.setItem(INTEG_KEY, JSON.stringify(o)); } catch (e) { /* storage full: the check still ran */ } }
function integCount(c) { const a = S[c] || []; return c === 'tasks' ? a.filter(t => !t.deleted && !t.log).length : a.length; }
function integReset() { const o = integLoad(); o.peak = {}; integStore(o); } // after a deliberate "delete everything"
const integKB = n => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

async function integChecks() {
  const R = [], add = (id, level, title, detail, fix) => R.push({ id, level, title, detail, fix: fix || null });
  try { flush(); } catch (e) { /* locked */ }
  const o = integLoad(), now = Date.now(), peak = o.peak || {}; let size = 0;
  // ---- the saved copy ----
  try {
    const probe = 'opentick.integrity.probe'; localStorage.setItem(probe, String(now)); const back = localStorage.getItem(probe) === String(now); localStorage.removeItem(probe);
    if (!back) add('storage', 'bad', '此设备无法保留写入的数据', '无法读回测试值。请立即备份，并从“设置 → 备份与恢复”导出你的数据。', { id: 'backup', label: '创建恢复点' });
    else if (Vault.locked) add('storage', 'warn', '你的数据已锁定', '请解锁 OpenTick 以检查已保存的副本。');
    else if (vaultOn() && vaultScope('local')) {
      const raw = localStorage.getItem(VAULT_ENC); size = raw ? raw.length : 0;
      if (!raw) add('storage', 'bad', '此设备上缺少加密副本', '加密已开启，但未找到加密数据。请从备份或同步中恢复。', { id: 'backup', label: '创建恢复点' });
      else {
        let same = null; try { if (Vault.key) { const d = await vaultLoadLocal(); same = fingerprint(d) === fingerprint(snapshot()); } } catch (e) { same = false; }
        if (same === false) add('storage', 'bad', '此设备上的加密副本与你所见内容不一致', '通常重新保存即可修复。', { id: 'resave', label: '重新保存' });
        else add('storage', 'ok', '已加密保存在此设备上', integKB(size) + ' 已加密封存' + (same ? ' · 读回内容与显示完全一致' : ''));
      }
    } else {
      const raw = localStorage.getItem(KEY); size = raw ? raw.length : 0; let parsed = null; try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
      if (!parsed) add('storage', 'bad', '无法读取此设备上已保存的副本', '请重新保存；如果仍无帮助，请恢复最新的恢复点。', { id: 'resave', label: '重新保存' });
      else if (fingerprint(parsed) !== fingerprint(snapshot())) add('storage', 'bad', '已保存的副本与你所见内容不一致', '有些更改未被写入。通常重新保存即可修复。', { id: 'resave', label: '重新保存' });
      else add('storage', 'ok', '已保存在此设备上', integKB(size) + ' · 读回内容与显示完全一致');
    }
  } catch (e) { add('storage', 'bad', '无法检查此设备的存储', String((e && e.message) || e)); }
  if (size > 4.2e6) add('size', 'bad', '此设备的存储空间即将用完', 'OpenTick 在此设备上使用的存储区域约为 5 MB。请导出备份，然后删除不再需要的内容，或将大型笔记移入附件。', null);
  else if (size > 3e6) add('size', 'warn', '此设备的存储空间正在变满', integKB(size) + ' / 约 5 MB 已被你的数据占用。请尽快备份。', { id: 'backup', label: '创建恢复点' });
  // ---- structure ----
  const dupes = [], noId = [], junk = [], odd = [];
  for (const c of COLL) {
    const a = S[c]; if (a === undefined) continue;
    if (!Array.isArray(a)) { odd.push(c); continue; }
    const seen = new Set();
    a.forEach((r, i) => { if (!r || typeof r !== 'object' || Array.isArray(r)) junk.push([c, i]); else if (typeof r.id !== 'string' || !r.id) noId.push([c, i]); else if (seen.has(r.id)) dupes.push([c, r.id]); else seen.add(r.id); });
  }
  const badTask = S.tasks.filter(t => t && typeof t === 'object' && (typeof t.title !== 'string' || (t.tags != null && !Array.isArray(t.tags)) || (t.subtasks != null && !Array.isArray(t.subtasks)) || (t.due && !/^\d{4}-\d\d-\d\d$/.test(String(t.due))) || (t.time && !validHM(t.time)))).length;
  if (odd.length || junk.length || noId.length || dupes.length || badTask) {
    const parts = [odd.length && `${odd.length} 组记录已损坏`, junk.length && `${junk.length} 个空条目或损坏条目`, noId.length && `${noId.length} 条记录没有 id`, dupes.length && `${dupes.length} 条记录被重复列出`, badTask && `${badTask} 个任务有类型错误的字段`].filter(Boolean);
    add('structure', 'warn', '部分记录不完全正常', parts.join(' · ') + '。修复会保留每条记录，只修复明显错误的内容。', { id: 'structure', label: '安全修复' });
  } else add('structure', 'ok', '每条记录都完整', `已检查 ${COLL.reduce((n, c) => n + (Array.isArray(S[c]) ? S[c].length : 0), 0)} 条记录，无一重复列出`);
  // ---- links ----
  const listIds = new Set(S.lists.map(l => l.id)), slotIds = new Set(S.slots.map(s => s.id)), schoolIds = new Set((S.school || []).map(s => s.id));
  const lostList = S.tasks.filter(t => t && t.listId && !listIds.has(t.listId)), lostSlot = S.tasks.filter(t => t && t.slotId && !slotIds.has(t.slotId)), lostClass = S.tasks.filter(t => t && t.subjectId && !schoolIds.has(t.subjectId));
  if (lostList.length || lostSlot.length || lostClass.length) add('links', 'warn', '部分任务指向已不存在的内容', [lostList.length && `${lostList.length} 个任务位于已不存在的清单中（它们将移至你的收件箱）`, lostSlot.length && `${lostSlot.length} 个任务位于已不存在的课程表时间段上`, lostClass.length && `${lostClass.length} 个任务属于已不存在的课程`].filter(Boolean).join(' · '), { id: 'links', label: '重新连接' });
  else add('links', 'ok', '所有内容都已连接', '任务、清单、课程表时间段和课程都指向存在的内容');
  // ---- attachments ----
  try {
    const refs = [...S.tasks, ...S.notes, ...S.slots].flatMap(x => (x && Array.isArray(x.files) ? x.files : []).map(f => f && f.id).filter(Boolean));
    if (!refs.length) add('files', 'ok', '没有附件文件', '无需检查');
    else {
      const keys = new Set(((await idb('readonly', s => s.getAllKeys())) || []).map(String)), lost = refs.filter(id => !keys.has('file:' + id));
      add('files', lost.length ? 'bad' : 'ok', lost.length ? `${lost.length} 个附件文件在此设备上找不到` : `全部 ${refs.length} 个附件文件都在此处`, lost.length ? '笔记或任务中仍列有这些文件，但其内容未存储在此设备上（可能是不同的浏览器配置文件，或存储已被清除）。请同步，或从在文件所在处制作的备份中恢复，或重新添加附件。' : '列出的每个附件都存储在此设备上');
    }
  } catch (e) { add('files', 'warn', '无法检查附件', '文件存储目前不可用。'); }
  // ---- counts ----
  const cur = {}; INTEG_COLLS.forEach(([c]) => { cur[c] = integCount(c); });
  const drops = INTEG_COLLS.filter(([c]) => (peak[c] || 0) >= 10 && cur[c] < (peak[c] || 0) * 0.6 && (peak[c] || 0) - cur[c] >= 5);
  let snaps = []; try { snaps = await snapList(); } catch (e) { snaps = []; }
  let snapDrop = [], snapWhen = 0;
  try {
    const s0 = snaps.find(x => x.at > (o.ackAt || 0) && (!x.sealed || Vault.key)); /* (restore points older than "that was on purpose" are not compared) */
    if (s0) { const v = await idb('readonly', s => s.get(s0.key)), u = await snapUnpack(v, true), d = u && u.data ? JSON.parse(u.data) : null; snapWhen = s0.at; if (d) snapDrop = INTEG_COLLS.filter(([c]) => { const was = c === 'tasks' ? (d.tasks || []).filter(t => !t.deleted && !t.log).length : (d[c] || []).length; return was >= 10 && cur[c] < was * 0.6 && was - cur[c] >= 5; }).map(([c, n]) => [c, n, c === 'tasks' ? d.tasks.filter(t => !t.deleted && !t.log).length : d[c].length]); }
  } catch (e) { /* a sealed or damaged copy: the backups check says so */ }
  if (drops.length || snapDrop.length) add('counts', 'warn', '部分内容数量大幅减少', [...drops.map(([c, n]) => `${n}：最多曾有 ${peak[c]}，现在为 ${cur[c]}`), ...snapDrop.map(([c, n, was]) => `${n}：在 ${new Date(snapWhen).toLocaleDateString()} 的恢复点中有 ${was}，现在为 ${cur[c]}`)].join(' · ') + '。如果你是故意删除的，请确认。如果不是，请打开“备份与恢复”查看恢复点。', { id: 'ack', label: '这是我故意删除的' });
  else add('counts', 'ok', '没有任何内容丢失', INTEG_COLLS.filter(([c]) => cur[c]).map(([c, n]) => `${cur[c]} ${n}`).join(' · ') || '尚无数据');
  // ---- backups ----
  const age = snaps.length ? now - snaps[0].at : Infinity, items = (cur.tasks || 0) + (cur.notes || 0);
  if (!snaps.length) add('backup', items >= 5 ? 'warn' : 'ok', '尚无恢复点', '恢复点是保存在此设备上的完整副本，你可以随时回到该状态。', { id: 'backup', label: '创建恢复点' });
  else {
    let unreadable = 0; for (const s of snaps.slice(0, 10)) { if (s.sealed && !Vault.key) unreadable++; else if (s.tasks == null || s.tasks < 0) unreadable++; }
    add('backup', age > 7 * 864e5 && items >= 5 ? 'warn' : unreadable ? 'warn' : 'ok', `${snaps.length} 个恢复点，最新一个为 ${ago(snaps[0].at)}`, (age > 7 * 864e5 ? '那已是一周多以前。' : '') + (unreadable ? `${unreadable} 个恢复点目前无法读取（已加密封存且 OpenTick 已锁定，或已损坏）。` : '全部可读。') + '恢复点保存在此设备上；如需在其他地方保留一份，请导出文件或开启云备份。', age > 7 * 864e5 || !snaps.length ? { id: 'backup', label: '创建恢复点' } : null);
  }
  // ---- encryption ----
  if (!vaultOn()) add('enc', 'ok', '加密已关闭', '你的数据以可读形式存储在此设备上。请在“设置 → 同步与加密”中设置密码以将其加密封存。');
  else {
    const sc = ['local', 'sync', 'backup'].filter(vaultScope).map(x => ({ local: '此设备', sync: '同步', backup: '备份' }[x])); let rt = null;
    if (Vault.key && !Vault.locked) { try { const t = 'probe ' + now; rt = (await vOpen(await vSeal(t, 'local'), 'local')) === t; } catch (e) { rt = false; } }
    add('enc', Vault.locked ? 'warn' : rt === false ? 'bad' : 'ok', Vault.locked ? '加密已开启，OpenTick 已锁定' : rt === false ? '加密已开启，但无法打开测试封存数据' : '加密工作正常', `已加密封存：${sc.join(', ') || '尚无'}${rt ? ' · 加密封存的测试值已正确重新打开' : ''}`);
  }
  // ---- sync ----
  if (!Sync.on) add('sync', 'ok', '同步未连接', '你的数据保存在此设备上（以及恢复点中）。请在“设置 → 同步与加密”中连接服务提供方以保留第二份副本。');
  else {
    const bad = Sync.state === 'error' || Sync.state === 'offline', stale = Sync.cfg.last && now - Sync.cfg.last > 3 * 864e5;
    add('sync', bad ? 'warn' : stale ? 'warn' : 'ok', bad ? '同步目前无法工作' : stale ? '同步已有一段时间未运行' : '同步已连接', `${PROVIDERS[Sync.cfg.provider] ? PROVIDERS[Sync.cfg.provider].name : Sync.cfg.provider}${Sync.cfg.last ? ' · 上次同步 ' + ago(Sync.cfg.last) : ' · 尚未同步'}${bad && Sync.msg ? ' · ' + Sync.msg : ''}${vaultScope('sync') ? ' · 已加密' : ''}`, bad || stale ? { id: 'sync', label: '立即同步' } : null);
  }
  // ---- storage room (wording follows where OpenTick runs: a browser may clear its data when space runs low, an installed app keeps its own) ----
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate(), app = !!TAURI(), persisted = !app && navigator.storage.persisted ? await navigator.storage.persisted() : null, pct = e.quota ? Math.round(100 * e.usage / e.quota) : 0;
      const title = app ? (pct > 85 ? '此设备为 OpenTick 预留的空间不足' : 'OpenTick 有足够空间存放你的数据') : persisted === false ? '空间不足时，浏览器可能会清除此应用的数据' : '浏览器有足够空间存放你的数据';
      const tail = app ? ' · 保存在应用自身的存储中（卸载应用或清除其数据时会被删除）' : persisted ? ' · 受保护，不会被自动清除' : persisted === false ? ' · 未受保护' : '';
      add('quota', pct > 85 ? 'bad' : pct > 60 || persisted === false ? 'warn' : 'ok', title, `已使用 ${integKB(e.usage || 0)} / ${integKB(e.quota || 0)} (${pct}%)${tail}`, persisted === false && navigator.storage.persist ? { id: 'persist', label: '请浏览器保护它' } : null);
    }
  } catch (e) { /* not available here */ }
  // ---- clock ----
  let maxU = 0; for (const c of COLL) for (const r of (Array.isArray(S[c]) ? S[c] : [])) if (r && typeof r.u === 'number' && r.u > maxU) maxU = r.u;
  if (maxU > now + 10 * 60 * 1000) add('clock', 'warn', '一条记录的日期在未来', `最新更改的时间戳为 ${new Date(maxU).toLocaleString()}。如果此设备的时钟有误，该更改在同步中将优先于在此之前的所有真实更改。请检查此设备的日期和时间。`, { id: 'clock', label: '将时间戳重置为现在' });
  else add('clock', 'ok', '时钟与你的数据一致', '没有记录的日期在未来');
  // remember the highest counts, and this run
  INTEG_COLLS.forEach(([c]) => { if (cur[c] > (peak[c] || 0)) peak[c] = cur[c]; });
  const bad = R.filter(r => r.level === 'bad').length, warn = R.filter(r => r.level === 'warn').length;
  o.peak = peak; o.at = now; o.results = R.map(r => ({ id: r.id, level: r.level, title: r.title, detail: r.detail, fix: r.fix })); o.runs = [{ at: now, bad, warn, ok: R.length - bad - warn, size }, ...(o.runs || [])].slice(0, 20); integStore(o);
  return R;
}

// ---- repairs: each takes a restore point first (when it changes data), changes only what is plainly broken and says what it did ----
const INTEG_FIX = {
  async backup() { const k = await snapSave(true); return k ? '已创建恢复点。' : '无法创建恢复点（OpenTick 是否已锁定，或存储空间已满？）。'; },
  async resave() { flush(); persist(); return '已重新保存。'; },
  async persist() { if (TAURI() || !navigator.storage || !navigator.storage.persist) return '这仅适用于网页版；应用将其数据保存在自身的存储中。'; const ok = await navigator.storage.persist(); return ok ? '浏览器已承诺保留此应用的数据。' : '浏览器未同意。将 OpenTick 安装为应用，或经常使用它，通常会使浏览器同意。'; },
  async sync() { await syncNow(); return '已同步。'; },
  async ack() { const o = integLoad(); o.ackAt = Date.now(); o.peak = {}; INTEG_COLLS.forEach(([c]) => { o.peak[c] = integCount(c); }); integStore(o); return '已记录：这些计数现在即为正常值。'; },
  async clock() { const now = Date.now(); let n = 0; for (const c of COLL) for (const r of (Array.isArray(S[c]) ? S[c] : [])) if (r && typeof r.u === 'number' && r.u > now + 10 * 60 * 1000) { r.u = now; n++; } save(); return `${n} 条记录的时间戳已重置为现在。`;; },
  async structure() {
    await snapSave(true, 'before-repair'); const done = [];
    let n = 0; for (const c of COLL) { if (S[c] === undefined) continue; if (!Array.isArray(S[c])) { S[c] = []; n++; continue; } const keep = S[c].filter(r => r && typeof r === 'object' && !Array.isArray(r)); if (keep.length !== S[c].length) { n += S[c].length - keep.length; S[c] = keep; } } if (n) done.push(`已移除 ${n} 个损坏条目`);
    n = 0; for (const c of COLL) { const seen = new Set(); for (const r of S[c] || []) { if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) { r.id = uid(); n++; } seen.add(r.id); } } if (n) done.push(`已为 ${n} 条记录分配各自的 id`);
    n = 0; for (const t of S.tasks) { if (typeof t.title !== 'string') { t.title = String(t.title == null ? '' : t.title); n++; } if (t.tags != null && !Array.isArray(t.tags)) { t.tags = []; n++; } if (t.subtasks != null && !Array.isArray(t.subtasks)) { t.subtasks = []; n++; } if (t.due && !/^\d{4}-\d\d-\d\d$/.test(String(t.due))) { t.due = null; t.time = null; n++; } if (t.time && !validHM(t.time)) { t.time = null; n++; } } if (n) done.push(`已修复 ${n} 个任务字段`);
    save(); flush(); return done.length ? done.join(', ') + '。已先创建恢复点。' : '无需更改任何内容。';
  },
  async links() {
    await snapSave(true, 'before-repair'); const listIds = new Set(S.lists.map(l => l.id)), slotIds = new Set(S.slots.map(s => s.id)), sc = new Set((S.school || []).map(s => s.id)); let a = 0, b = 0, c = 0;
    for (const t of S.tasks) { if (t.listId && !listIds.has(t.listId)) { t.listId = 'inbox'; t.section = null; a++; } if (t.slotId && !slotIds.has(t.slotId)) { t.slotId = null; b++; } if (t.subjectId && !sc.has(t.subjectId)) { t.subjectId = null; c++; } }
    save(); flush(); return [a && `${a} 个任务已移至收件箱`, b && `${b} 个任务已从缺失的时间段上移除`, c && `${c} 个任务已从缺失的课程中移除`].filter(Boolean).join(', ') + '。已先创建恢复点。';
  },
};

// ---- the page ----
const INTEG_ICON = { ok: 'check-circle', warn: 'alert', bad: 'alert' };
function integRowHtml(r) {
  return `<div class="ig-r ig-${r.level}" data-ig-id="${esc(r.id)}"><span class="ig-i" aria-hidden="true">${ic(r.level === 'ok' ? 'check-circle' : 'alert', 18)}</span><div class="ig-t"><b>${esc(r.title)}</b><small>${esc(r.detail || '')}</small></div>${r.fix ? `<button class="btn sm" data-ig-fix="${esc(r.fix.id)}">${esc(r.fix.label)}</button>` : ''}</div>`;
}
function integrityHtml() {
  const o = integLoad(), res = Array.isArray(o.results) ? o.results : null, bad = res ? res.filter(r => r.level === 'bad').length : 0, warn = res ? res.filter(r => r.level === 'warn').length : 0;
  const head = !res ? '尚未检查' : bad ? `${bad} 项需要关注` : warn ? `${warn} 项需要查看` : '一切检查正常', lvl = !res ? 'idle' : bad ? 'bad' : warn ? 'warn' : 'ok';
  const cnt = typeof dataCountsText === 'function' ? dataCountsText() : '', runs = (o.runs || []).slice(0, 6);
  return `<div class="ig"><div class="ig-top ig-${lvl}"><span class="ig-i" aria-hidden="true">${ic(lvl === 'ok' ? 'check-circle' : lvl === 'idle' ? 'shield' : 'alert', 26)}</span><div><b>${esc(head)}</b><small>${o.at ? '上次检查 ' + esc(ago(o.at)) : '运行检查，查看你的数据是否完整安全。'}</small></div><button class="btn pri" data-ig-run>${ic('refresh', 15)} 立即检查我的数据</button></div>`
    + `<div class="ig-list" id="ig-list" aria-live="polite">${res ? res.map(integRowHtml).join('') : ''}</div>`
    + `<div class="mrow tight"><label class="chkl"><input type="checkbox" data-ig-auto${o.auto === false ? '' : ' checked'}> 每天自动检查我的数据一次（仅在有内容需要查看时提示）</label></div>`
    + `<div class="ig-act"><button class="btn sm" data-ig-fix="backup">${ic('shield', 14)} 创建恢复点</button><button class="btn sm" data-ig-report>${ic('download', 14)} 下载报告</button><button class="btn sm" data-ig-open="backups">备份与恢复…</button></div>`
    + `<h4 class="mh">此处的内容</h4><p class="hint">${esc(cnt)}。版本 ${esc(APP_VERSION)}。此报告不包含你的任务或笔记文本。</p>`
    + (runs.length ? `<details class="ig-runs"><summary>最近的检查</summary>${runs.map(r => `<div class="ig-run"><span>${esc(new Date(r.at).toLocaleString())}</span><span>${r.bad ? `${r.bad} 个问题` : r.warn ? `${r.warn} 项需要查看` : '一切正常'}</span></div>`).join('')}</details>` : '')
    + `<details class="ig-runs"><summary>检查内容</summary><p class="hint">此设备上已保存的副本与你所见内容是否一致 · 每条记录完整且只列出一次 · 任务指向存在的清单、时间段和课程 · 附件文件存在 · 计数与此设备见过的最高值及最新恢复点对比 · 恢复点存在、较新且可读 · 加密工作正常（加密封存的测试值可重新打开）· 同步已连接 · 浏览器的空间及其保留数据的承诺 · 没有记录的日期在未来。检查仅读取数据；修复会先创建恢复点。</p></details></div>`;
}
async function integRun(m) {
  const list = $('#ig-list', m), btn = $('[data-ig-run]', m); if (btn) { btn.disabled = true; btn.classList.add('busy'); }
  let R = []; try { R = await integChecks(); } catch (e) { logE('integrity', '检查失败', { err: e }); toast('检查无法完成：' + (e.message || e)); }
  if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
  setPanelRefresh('integrity'); return R;
}
async function integReport() {
  const o = integLoad(); if (!o.results) await integChecks(); const o2 = integLoad();
  const rep = { app: 'OpenTick', version: APP_VERSION, at: new Date().toISOString(), counts: dataCounts(), collections: Object.fromEntries(INTEG_COLLS.map(([c]) => [c, integCount(c)])), highest: o2.peak || {}, fingerprint: String(fingerprint(snapshot())), encryption: { on: vaultOn(), locked: !!Vault.locked, scopes: Vault.cfg ? Object.keys(Vault.cfg.scopes || {}).filter(vaultScope) : [] }, sync: { connected: !!Sync.on, provider: Sync.on ? Sync.cfg.provider : null, last: Sync.cfg.last || null, state: Sync.state }, checks: (o2.results || []).map(r => ({ id: r.id, level: r.level, title: r.title, detail: r.detail })), runs: o2.runs || [] };
  await saveBlob('opentick-integrity-report.json', new Blob([JSON.stringify(rep, null, 2)], { type: 'application/json' }));
}
// once a day, a minute or so after start: quiet unless something needs a look
async function integrityAuto() {
  try {
    if (typeof WIDGET !== 'undefined' && WIDGET) return; if (Vault.locked) return;
    const o = integLoad(); if (o.auto === false || (o.at && Date.now() - o.at < 20 * 36e5)) return;
    const R = await integChecks(), attention = R.filter(r => r.level !== 'ok');
    if (attention.length) toast(attention.some(r => r.level === 'bad') ? '你的数据检查发现了问题' : '你的数据检查有内容需要查看', { label: '打开', fn: () => openSettings('integrity') });
  } catch (e) { /* a check never gets in the way */ }
}
function integrityPanel() {
  // what used to be this page's own content: History's settings and the Danger zone, below the check
  setPanel({ tab: 'integrity', id: 'integ-hist', order: 20, title: '', html: () => (typeof historySettingsHtml === 'function' ? historySettingsHtml() : '') });
  setPanel({ tab: 'integrity', id: 'integ-danger', order: 30, title: '危险区域', html: () => `<div class="dgrid"><button class="dz" data-m="wipe">${ic('trash', 18)}<span><b>删除全部内容…</b><small>任务、清单、笔记、习惯等 · 会先询问</small></span></button></div>` });
  setPanel({
    tab: 'integrity', id: 'integrity', order: 1, title: '', html: integrityHtml,
    onClick(e, m) {
      if (e.target.closest('[data-ig-run]')) { integRun(m); return true; }
      const f = e.target.closest('[data-ig-fix]');
      if (f) { const id = f.dataset.igFix, fn = INTEG_FIX[id]; if (!fn) return true; f.disabled = true; fn().then(async msg => { toast(msg); if (typeof histNote === 'function' && ['structure', 'links', 'clock'].includes(id)) histNote('edit', '数据已修复：' + msg.replace(/\s*已先创建恢复点。/, ''), 'app'); await integRun(m); }).catch(err => { f.disabled = false; toast('操作失败：' + (err.message || err)); }); return true; }
      if (e.target.closest('[data-ig-report]')) { integReport().catch(err => toast('无法生成报告：' + (err.message || err))); return true; }
      const op = e.target.closest('[data-ig-open]'); if (op) { const tab = op.dataset.igOpen; const t = $(`.set-n [data-tab="${tab}"], .set-n [data-t="${tab}"]`, m); if (t) t.click(); else openSettings(tab); return true; }
      return false;
    },
    onChange(e) { if (e.target.matches && e.target.matches('[data-ig-auto]')) { const o = integLoad(); o.auto = e.target.checked; integStore(o); return true; } return false; },
  });
}
SET_REG.push(integrityPanel);

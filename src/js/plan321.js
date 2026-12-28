/* The 3-2-1 plan (0.12.0): more than one place for your backups, and a check that the places are really independent.
   The rule (US-CERT / CISA, NIST SP 800-209, BSI 200-4): 3 copies of your data, on 2 kinds of storage, with 1 of them somewhere else (and, against ransomware, at least one
   that cannot be changed or deleted from the device). OpenTick's automatic backup (backup.js) makes one file on a schedule and puts it in a MAIN place. This file adds EXTRA places:
   after the main backup has been written and checked, the very same file (same bytes, same SHA-256) is copied to every extra place, read back from there and checked again.

   What each extra place is for (its ROLE):
   • Backup   keeps its own versions: the newest N (与主位置相同数量, or 10 / 30 / 50 / 100), and only OpenTick's own backup files are ever deleted there.
   • Mirror   keeps the same newest files as the main place, as a sync would. It is NOT counted as a backup: a bad edit or a deletion that reaches the main place reaches it too.
   • Archive  adds at most one copy a month and never deletes any. For "I can go back a year".
   "Backup of a backup" and "backup that is synced to another provider" are these: every file goes to every place, and "Copy newest now" fills a new place from the main one.

   The check (planCheck) is plain arithmetic over what this device knows, and says so:
   • copies: the live data + every place that really holds a recent, error-free backup or archive (a mirror does not count) → needs 3
   • kinds of storage: this device / a drive or NAS / a cloud or remote server (declared per place, with a sensible default) → needs 2
   • off-site: at least one such copy is at a cloud or remote server → needs 1
   and it warns about: a mirror standing in for a backup; a place that shares an account with your sync (one stolen login reaches both); unencrypted copies that leave the device;
   a place that failed or has not received a copy for a long time; a place that has never been restore-tested (or not for 30 days); no copy marked immutable.
   "Immutable" is something YOU declare (object lock / WORM bucket, a drive that is unplugged): OpenTick cannot see it, so it never claims it.

   Everything about the plan is this device's own (localStorage 'opentick.plan.v1', no secrets): never in S, an export, a sync file or a backup. A failed extra place never fails the main backup
   or deletes anything; it is retried later with growing waits (15 min, 30, 60, then hourly). Honest limits: one connection per kind of place (one WebDAV server, one S3 bucket, one folder,
   one Google / Microsoft / Dropbox account); a copy is made only while OpenTick runs; no bandwidth limit or resumable upload (backup files are small and are sent in one request);
   sync itself still talks to one provider at a time (extra places receive backups, not live sync). */
const PLAN_KEY = 'opentick.plan.v1';
const PLAN = { busy: false };
const PLAN_DESTS = ['app', 'folder', 'gdrive', 'onedrive', 'dropbox', 'webdav', 's3'];
const PLAN_ROLES = [['backup', '备份：其自身的版本'], ['mirror', '镜像：与主位置相同的文件'], ['archive', '归档：每月一份，永久保留']];
const PLAN_ROLE_NAME = { backup: '备份', mirror: '镜像', archive: '归档' };
const PLAN_MEDIA = [['device', '此设备'], ['near', '同一地点的驱动器或 NAS'], ['away', '其他地方：云端或远程服务器']];
const PLAN_MEDIA_NAME = { device: '此设备', near: '驱动器或 NAS', away: '云端或远程服务器' };
const PLAN_KEEP = [[0, '与主位置相同数量'], [10, '最近 10 个'], [30, '最近 30 个'], [50, '最近 50 个'], [100, '最近 100 个']];
const PLAN_TEST_DAYS = 30;

function planNorm(o) {
  const d = o && typeof o === 'object' ? o : {}, num = v => (+v > 0 ? +v : 0), str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const seen = new Set(), extra = (Array.isArray(d.extra) ? d.extra : []).filter(t => t && PLAN_DESTS.includes(t.dest) && !seen.has(t.dest) && seen.add(t.dest)).slice(0, 8).map(t => ({
    dest: t.dest, role: ['backup', 'mirror', 'archive'].includes(t.role) ? t.role : 'backup', keep: [0, 10, 30, 50, 100].includes(+t.keep) ? +t.keep : 0,
    last: num(t.last), src: str(t.src, 80), file: str(t.file, 80), hash: str(t.hash, 64), size: num(t.size), err: str(t.err, 300), fails: num(t.fails), next: num(t.next), tested: num(t.tested), testOk: !!t.testOk, testMsg: str(t.testMsg, 300),
  }));
  const meta = {}; for (const k of PLAN_DESTS) { const m = d.meta && d.meta[k]; if (m && typeof m === 'object') meta[k] = { media: ['device', 'near', 'away'].includes(m.media) ? m.media : '', immutable: !!m.immutable }; }
  const hist = (Array.isArray(d.hist) ? d.hist : []).slice(-30).map(h => ({ t: num(h && h.t), ok: !!(h && h.ok), file: str(h && h.file, 80), kind: str(h && h.kind, 12), results: (Array.isArray(h && h.results) ? h.results : []).slice(0, 10).map(r => ({ dest: str(r && r.dest, 12), ok: !!(r && r.ok), err: str(r && r.err, 160), skipped: str(r && r.skipped, 80) })) }));
  return { v: 1, extra, meta, hist };
}
const planState = () => { try { return planNorm(JSON.parse(localStorage.getItem(PLAN_KEY))); } catch (e) { return planNorm(null); } };
function planSave(st) { try { localStorage.setItem(PLAN_KEY, JSON.stringify(planNorm(st))); } catch (e) { /* storage full: the next run says so */ } }
function planEdit(fn) { const st = planState(); fn(st); planSave(st); return planState(); }
const planExtras = () => { const p = bkCfg().dest; return planState().extra.filter(t => t.dest !== p && BK_DEST[t.dest]); };

function planMediaDefault(dest) {
  if (dest === 'app' || dest === 'folder') return 'device'; // an external drive or a NAS share is declared by the person
  if (dest === 'webdav' || dest === 's3') { const c = bksCfg()[dest]; let h = ''; try { h = new URL(dest === 'webdav' ? c.url : c.endpoint).hostname; } catch (e) { /* not set up */ } return h && bksPrivateHost(h) ? 'near' : 'away'; }
  return 'away';
}
const planMetaOf = (dest, st = planState()) => { const m = st.meta[dest] || {}; return { media: m.media || planMediaDefault(dest), immutable: !!m.immutable }; };
const planHost = u => { try { return new URL(u).host.toLowerCase(); } catch (e) { return ''; } };
// who owns the login a place uses, so two places that one stolen login reaches can be told apart from independent ones
function planAccount(dest) {
  if (dest === 'webdav') { const c = bksCfg().webdav; return 'webdav:' + planHost(c.url) + '|' + c.user; }
  if (dest === 's3') { const c = bksCfg().s3; return 's3:' + planHost(c.endpoint) + '|' + c.access; }
  if (dest === 'app') return 'app'; if (dest === 'folder') { const c = bkLocal(); return 'folder:' + (c.dir || c.dirName); }
  return dest + ':' + (typeof clCfg === 'function' ? clCfg(dest).acct || '' : '');
}
function planSyncAccount() {
  try {
    if (typeof Sync === 'undefined' || !Sync.on) return null; const c = Sync.cfg || {};
    if (c.provider === 'webdav' && c.webdav) return { key: 'webdav:' + planHost(c.webdav.url) + '|' + (c.webdav.user || ''), what: '你的同步（WebDAV）' };
    if (c.provider === 's3' && c.s3) return { key: 's3:' + planHost(c.s3.endpoint) + '|' + (c.s3.access || ''), what: '你的同步（S3）' };
  } catch (e) { /* no sync */ }
  return null;
}

// the places of the plan, main first: what this device knows about each
function planRows() {
  const bl = bkLocal(), c = bkCfg(), st = planState(), out = [];
  if (c.dest && c.dest !== 'none' && BK_DEST[c.dest]) { const P = BK_DEST[c.dest]; out.push({ dest: c.dest, primary: true, role: 'backup', keep: 0, label: P.label, ...planMetaOf(c.dest, st), connected: P.connected(), last: bl.last, err: bl.err, fails: bl.fails, next: bl.next, tested: bl.tested, testOk: bl.testOk, testMsg: bl.testMsg, file: bl.file, size: bl.size, hash: bl.hash, on: !!bl.on }); }
  for (const t of planExtras()) out.push({ ...t, primary: false, label: BK_DEST[t.dest].label, ...planMetaOf(t.dest, st), connected: BK_DEST[t.dest].connected(), on: !!bl.on });
  for (const r of out) r.good = !!(r.connected && r.last && !r.err && r.on);
  return out;
}

/* ---------- the check (pure over planRows(); tested) ---------- */
function planCheck(rows = planRows(), now = Date.now()) {
  const items = [], add = (id, level, text) => items.push({ id, level, text }), freq = bkEvery(), D = 86400e3;
  if (!rows.length) { add('none', 'bad', '尚未设置备份位置，因此你的数据只有一份。'); return { ok: false, copies: 1, media: ['device'], offsite: 0, immutable: 0, items }; }
  const real = rows.filter(r => r.good && r.role !== 'mirror'), copies = 1 + real.length, media = new Set(['device']); for (const r of real) media.add(r.media);
  const away = real.filter(r => r.media === 'away'), imm = real.filter(r => r.immutable), mk = k => PLAN_MEDIA_NAME[k];
  add('copies', copies >= 3 ? 'ok' : 'bad', copies >= 3 ? `${copies} 份副本：你的实时数据和 ${real.length} 个备份。` : `你的数据只有 ${copies} 份副本（规则要求 3 份）：你的实时数据和${real.length ? real.length + ' 个备份' : '尚无成功备份'}。请再添加一个位置。`);
  add('media', media.size >= 2 ? 'ok' : 'bad', media.size >= 2 ? `${media.size} 种存储：${[...media].map(mk).join('、')}。` : '所有副本都位于同一种存储上，因此该存储一旦故障，所有副本都会丢失。请添加驱动器或 NAS，或云端/服务器副本。');
  add('offsite', away.length ? 'ok' : 'bad', away.length ? `${away.length} 份副本位于异地（云端或远程服务器）。` : '没有副本位于异地。你设备所在地的火灾、盗窃或洪水会带走所有副本。请添加云账号或位于其他地方的服务器。');
  const sy = planSyncAccount();
  for (const r of rows) {
    const nm = r.label + (r.primary ? '（主位置）' : '');
    if (r.role === 'mirror') add('mirror:' + r.dest, 'warn', `${nm} 是镜像。它会跟随主位置，包括传到那里的不良编辑或删除，因此不计为备份副本。`);
    if (!r.connected) add('conn:' + r.dest, 'warn', `${nm} 未连接，因此没有内容复制到那里。`);
    else if (r.err) add('err:' + r.dest, 'bad', `${nm}: 上次复制失败：${r.err}`);
    else if (!r.last) add('wait:' + r.dest, 'warn', `${nm} 尚未收到副本。`);
    else if (r.on && now - r.last > (r.role === 'archive' ? 40 * D : 3 * freq + D)) add('stale:' + r.dest, 'warn', `${nm} 自以下时间起尚未收到新备份：${bkWhen(r.last)}.`);
    if (r.good && r.role !== 'mirror') {
      if (!r.tested) add('test:' + r.dest, 'warn', `${nm} 从未进行过恢复测试。没人打开过的备份只是希望，不是备份。请点击“测试恢复”。`);
      else if (!r.testOk) add('test:' + r.dest, 'bad', `${nm} 的上次恢复测试未通过：${r.testMsg || ''}`);
      else if (now - r.tested > PLAN_TEST_DAYS * D) add('test:' + r.dest, 'warn', `${nm} 的上次恢复测试已超过 ${PLAN_TEST_DAYS} 天。`);
    }
    if (sy && planAccount(r.dest) === sy.key) add('shared:' + r.dest, 'warn', `${nm} 与 ${sy.what} 使用相同的服务器和登录信息。一个被盗或被锁定的登录信息会影响两者，因此它们并不独立。`);
    if (r.media === 'away' && !vaultScope('backup')) add('plain:' + r.dest, 'warn', `发送到 ${nm} 的副本未加密（备份加密已关闭），因此该服务可以读取它们。`);
  }
  if (!imm.length) add('immutable', 'warn', '没有副本被标记为不可变或离线。CISA 和 NIST 建议至少保留一份勒索软件或被盗登录信息无法更改或删除的副本：启用对象锁定的存储桶、一次写入存储，或已拔下的驱动器。如果你已设置，请在下方标记；OpenTick 无法看到它。');
  return { ok: copies >= 3 && media.size >= 2 && away.length >= 1, copies, media: [...media], offsite: away.length, immutable: imm.length, items };
}

/* ---------- copying ---------- */
const planMonth = n => { const t = backupNameTime(n); return t == null ? '' : new Date(t).toISOString().slice(0, 7); };
async function planWithLock(fn) { if (BK.busy || !bkLock()) return null; BK.busy = true; bkPaint(); try { return await fn(); } finally { BK.busy = false; bkUnlock(); bkPaint(); } }
function planHist(file, results, kind) {
  planEdit(st => { st.hist.push({ t: Date.now(), ok: results.every(r => r.ok), file, kind: kind || '', results: results.map(r => ({ dest: r.dest, ok: r.ok, err: r.err || '', skipped: r.skipped || '' })) }); st.hist = st.hist.slice(-30); });
}
// send one file to one place and check that it arrived whole. → { name, size, warn } | { skipped }. Throws bkErr.
async function planSendTo(t, Q, name, text, hash, sealed) {
  if (!Q.connected()) throw bkErr('nodir', '未连接。');
  if (!sealed && Q.needsEncryption && !bkLocal().plainOk) throw bkErr('cfg', '发送到此位置的副本在离开你的设备前必须加密。请为备份开启加密，或确认允许为其使用未加密副本。');
  await Q.ready(false);
  let have = await Q.list(); const bytes = bkBytes(text).length;
  if (t.role === 'archive') { const mo = planMonth(name); if (mo && have.some(f => BK_RE.test(f.name) && planMonth(f.name) === mo)) return { skipped: '本月的归档副本已在那里。' }; }
  let nm = name; const same = have.find(f => f.name === nm);
  if (same) { let h2 = ''; try { h2 = await sha256hex(await Q.get(same)); } catch (e) { h2 = ''; } if (h2 === hash) return { name: nm, size: bytes, warn: '' }; for (let i = 0; i < 60 && have.some(f => f.name === nm); i++) nm = backupName(backupNameTime(nm) + 1000, sealed); } // a different file with that name: ours gets the next free second
  const r = await Q.put(nm, text);
  have = await Q.list(); const it = have.find(f => f.name === nm); let back = ''; if (it) { try { back = await Q.get(it); } catch (e) { back = ''; } }
  if (!it || await sha256hex(back) !== hash) { if (it) { try { await Q.del(it); } catch (e) { /* it may not exist */ } } throw bkErr('io', '到达的副本与发送的内容不一致（校验和不同，或无法读回），因此已将其删除。那里之前的副本未受影响。'); }
  const warn = t.role === 'archive' ? '' : await bkPrune(Q, have, t.keep || bkCfg().keep);
  return { name: nm, size: (r && r.size) || bytes, warn };
}
async function planRunTarget(t, text, srcName, hash, sealed) {
  const Q = BK_DEST[t.dest], now = Date.now(), set = f => planEdit(st => { const x = st.extra.find(y => y.dest === t.dest); if (x) f(x); });
  try {
    const r = await planSendTo(t, Q, srcName, text, hash, sealed);
    if (r.skipped) { set(x => { x.src = srcName; x.err = ''; x.fails = 0; x.next = 0; if (!x.last) x.last = Date.now(); }); return { dest: t.dest, ok: true, skipped: r.skipped }; }
    set(x => { Object.assign(x, { last: Date.now(), src: srcName, file: r.name, hash, size: r.size, err: '', fails: 0, next: 0 }); });
    logI('backup', '已复制到另一个位置', { dest: t.dest, role: t.role, bytes: r.size, verified: true });
    return { dest: t.dest, ok: true, warn: r.warn || '' };
  } catch (e) {
    const kind = (e && e.bk) || 'io', msg = String((e && e.message) || e).slice(0, 300), fails = t.fails + 1;
    set(x => { x.err = msg; x.fails = fails; x.next = now + (kind === 'perm' || kind === 'locked' ? 15 * 60e3 : bkBackoff(fails)); });
    (kind === 'io' ? logE : logW)('backup', '复制到另一个位置失败', { dest: t.dest, role: t.role, kind, fails, reason: kind === 'io' ? '' : msg, err: kind === 'io' ? e : null });
    if (typeof nfEmit === 'function') nfEmit('backup-failed', { dest: t.dest, where: 'extra', reason: msg });
    return { dest: t.dest, ok: false, err: msg };
  }
}
// the main backup was just written and checked: the same file to every other place
async function planFanOut(o) {
  const T = planExtras(), res = { total: T.length, ok: 0, failed: 0, results: [] }; if (!T.length) return res;
  PLAN.busy = true;
  try {
    for (const t of T) { const r = await planRunTarget(t, o.built.text, o.name, o.hash, o.built.sealed); res.results.push(r); if (r.ok) res.ok++; else res.failed++; }
    planHist(o.name, [{ dest: bkCfg().dest, ok: true }, ...res.results]);
    for (const t of planExtras()) if (t.last && !t.err && t.role !== 'mirror' && Date.now() - t.tested > 7 * 86400e3) { try { await planDrill(t, true); } catch (e) { /* it records its own result */ } } // a restore drill about once a week
  } finally { PLAN.busy = false; }
  return res;
}
// places that have not got the newest main backup (a place just added, one that failed, one that was offline): copy it from the main place. o.only / o.force: one place, now.
async function planCatchUp(P, c, o = {}) {
  if (PLAN.busy || !c.file) return null; const now = Date.now();
  let T = planExtras().filter(t => BK_DEST[t.dest].connected() && t.src !== c.file && (o.force || t.next <= now)); if (o.only) T = T.filter(t => t.dest === o.only);
  if (!T.length) return null;
  PLAN.busy = true;
  try {
    const it = (await P.list()).find(f => f.name === c.file); if (!it) return null;
    const text = await P.get(it), hash = await sha256hex(text), sealed = /-encrypted\.json$/.test(c.file), results = [];
    for (const t of T) results.push(await planRunTarget(t, text, c.file, hash, sealed));
    planHist(c.file, results, 'catch-up'); return results;
  } catch (e) { logW('backup', '无法使其他位置保持最新', { reason: String((e && e.message) || e).slice(0, 160) }); return null; }
  finally { PLAN.busy = false; }
}
async function planTick() {
  const c = bkCfg(), P = BK_DEST[c.dest]; if (!c.on || !P || !P.connected() || !c.file || PLAN.busy || BK.busy || Vault.locked) return;
  if (!planExtras().some(t => BK_DEST[t.dest].connected() && t.src !== c.file && t.next <= Date.now())) return;
  await planWithLock(() => planCatchUp(P, c));
}
async function planDrill(t, silent) {
  const r = await backupRestoreTest({ silent: !!silent, P: BK_DEST[t.dest], record: false, expect: { file: t.file, hash: t.hash }, destKey: t.dest });
  planEdit(st => { const x = st.extra.find(y => y.dest === t.dest); if (x) Object.assign(x, { tested: Date.now(), testOk: !!(r.ok && !r.partial), testMsg: String(r.msg || '').slice(0, 300) }); });
  return r;
}
async function planTest(dest) {
  if (dest === bkCfg().dest) return backupRestoreTest({});
  const t = planExtras().find(x => x.dest === dest); if (!t) return { ok: false, msg: '该位置不在计划中。' };
  const r = await planDrill(t, false); bkPaint(); return r;
}
// what the next run would do, without doing it (it only LOOKS at each place)
async function planDry() {
  const c = bkCfg(), sealed = vaultScope('backup'), name = backupName(Date.now(), sealed), out = [];
  for (const r of planRows()) {
    const Q = BK_DEST[r.dest], row = { dest: r.dest, label: r.label, role: r.role, primary: r.primary, name, actions: [], problems: [] };
    if (!Q.connected()) { row.problems.push('未连接，因此不会有内容复制到此处。'); out.push(row); continue; }
    if (!sealed && Q.needsEncryption && !bkLocal().plainOk) row.problems.push('不会运行：发送到此处的副本必须先加密。');
    if (sealed && (Vault.locked || !Vault.key)) row.problems.push('在加密解锁之前不会运行。');
    try {
      const mine = (await Q.list()).filter(f => BK_RE.test(f.name));
      if (r.role === 'archive') row.actions.push(mine.some(f => planMonth(f.name) === planMonth(name)) ? '将跳过：本月的归档副本已在那里。' : `将添加 ${name} 并永久保留。`);
      else { const keep = r.primary ? c.keep : (r.keep || c.keep), del = Math.max(0, mine.length + 1 - Math.max(1, keep)); row.actions.push(`将添加 ${name}。`); row.actions.push(del ? `将删除最旧的 ${del} 个备份（保留 ${keep} 个）。` : `将保留全部 ${mine.length + 1} 个（上限为 ${keep} 个）。`); }
    } catch (e) { row.problems.push('无法查看那里：' + String((e && e.message) || e).slice(0, 160)); }
    out.push(row);
  }
  return out;
}
async function planAdopt(dest) {
  BK.adding = '';
  if (!BK_DEST[dest]) { bkPaint(); return '该位置在此处不可用。'; }
  if (dest === bkCfg().dest) { bkPaint(); return '那已经是主位置。'; }
  if (!BK_DEST[dest].connected()) { bkPaint(); return '该位置尚未连接。'; }
  planEdit(st => { if (!st.extra.some(t => t.dest === dest)) st.extra.push({ dest, role: 'backup', keep: 0 }); });
  logI('backup', '已向 3-2-1 计划添加一个位置', { dest });
  const c = bkCfg(), P = BK_DEST[c.dest]; let msg = `${BK_DEST[dest].label} 已添加。`;
  if (c.on && P && P.connected() && c.file) { const r = await planWithLock(() => planCatchUp(P, c, { only: dest, force: true })), x = r && r.find(y => y.dest === dest); msg += x ? (x.ok ? ' 最新备份已复制到那里并已检查。' : ' 首次复制失败：' + x.err.slice(0, 90)) : ' 它将收到下一次备份。'; }
  else msg += ' 它将收到下一次备份。';
  bkPaint(); return msg;
}
function planRemove(dest) { planEdit(st => { st.extra = st.extra.filter(t => t.dest !== dest); }); if (BK.adding === dest) BK.adding = ''; bkPaint(); }

/* ---------- settings ---------- */
const planWhere = r => { const P = BK_DEST[r.dest]; try { return P.where ? P.where() : ''; } catch (e) { return ''; } };
function planStatus(r) {
  if (!r.connected) return '未连接。';
  const out = [];
  out.push(r.last ? `上次复制：${bkWhen(r.last)}${r.file ? ' · ' + r.file : ''}${r.size ? ' · ' + bkSize(r.size) : ''}${r.primary || r.hash ? ' · 校验和已验证' : ''}` : '尚无副本。');
  if (r.tested) out.push(`恢复测试 ${r.testOk ? '已通过' : '未通过'} (${bkWhen(r.tested)})`);
  if (r.err && !r.primary) out.push(`问题：${r.err}${r.next ? ' · 下次尝试 ' + bkWhen(r.next) : ''}`);
  return out.join(' · ');
}
const planAddable = () => { const used = new Set([bkCfg().dest, ...planExtras().map(t => t.dest)]); return PLAN_DESTS.filter(k => BK_DEST[k] && !used.has(k) && BK_DEST[k].support().ok); };
function planAddHtml() {
  const k = BK.adding, P = k && BK_DEST[k]; if (!P) return '';
  let body = '';
  if (k === 'app') body = '<p class="hint">副本保存在此设备上的 OpenTick 内部。无需设置。</p>';
  else if (k === 'folder') { const w = P.where(); body = `<div class="mrow tight"><span class="hint">${w ? '文件夹：<b>' + esc(w) + '</b>' : '尚未选择文件夹。'}</span><button class="btn sm" data-m="bk-pick">${ic('folder', 13)} ${w ? '更改文件夹…' : '选择文件夹…'}</button></div>`; }
  else body = P.settingsHtml ? P.settingsHtml(bkLocal()) : '';
  return `<div class="plan-add" role="group" aria-label="设置 ${esc(P.label)}"><b>正在设置：${esc(P.label)}</b>${body}<div class="mrow tight"><button class="btn pri sm" data-m="bk-plan-adopt"${P.connected() ? '' : ' disabled'}>添加此位置</button><button class="btn sm" data-m="bk-plan-cancel">取消</button></div></div>`;
}
function planRowHtml(r) {
  const d = esc(r.dest), tag = r.primary ? '主位置' : PLAN_ROLE_NAME[r.role], sel = (k, list, v) => `<select data-plan="${k}" data-dest="${d}" aria-label="${esc(r.label)}: ${k === 'media' ? '存储类型' : k === '角色' ? '角色' : '保留数量'}">${opts(list, v)}</select>`;
  return `<div class="plan-row" data-dest="${d}"><div class="plan-h"><b>${esc(r.label)}</b> <span class="plan-tag">${esc(tag)}</span></div>`
    + (planWhere(r) ? `<div class="hint plan-w">${esc(planWhere(r))}</div>` : '') + `<div class="hint plan-s">${esc(planStatus(r))}</div>`
    + `<div class="plan-f">` + (r.primary ? '' : `<label>角色${sel('角色', PLAN_ROLES, r.role)}</label>`)
    + `<label>存储类型${sel('media', PLAN_MEDIA, r.media)}</label>`
    + (!r.primary && r.role === 'backup' ? `<label>保留${sel('keep', PLAN_KEEP, r.keep)}</label>` : '') + '</div>'
    + `<label class="chkl plan-imm"><input type="checkbox" data-plan="immutable" data-dest="${d}"${r.immutable ? ' checked' : ''}> 我已将其设置为此处的副本无法更改或删除（对象锁定、一次写入，或已拔下的驱动器）</label>`
    + (r.primary ? '' : `<div class="mrow tight"><button class="btn sm" data-m="bk-plan-copy" data-dest="${d}"${r.connected && !BK.busy ? '' : ' disabled'}>立即复制最新备份</button><button class="btn sm" data-m="bk-plan-test" data-dest="${d}"${r.connected && r.last ? '' : ' disabled'}>测试恢复</button><button class="btn sm" data-m="bk-plan-remove" data-dest="${d}">移除</button></div>`) + '</div>';
}
function planHistHtml() {
  const h = planState().hist.slice(-6).reverse(); if (!h.length) return '';
  const nm = d => (BK_DEST[d] ? BK_DEST[d].label : d);
  return `<details class="plan-hist"><summary>最近的复制任务</summary><ul class="hint">${h.map(j => `<li>${esc(bkWhen(j.t))} · ${esc(j.file)}${j.kind ? ' (' + esc(j.kind) + ')' : ''}: ${j.results.map(r => esc(nm(r.dest)) + (r.ok ? (r.skipped ? ' 已跳过' : ' ✓') : ' ✗ ' + esc(r.err.slice(0, 80)))).join(' · ')}</li>`).join('')}</ul></details>`;
}
function planHtml(c) {
  const main = BK_DEST[c.dest];
  let h = '<div class="bk-plan" id="bkplan"><h4 class="mh">更多副本：3-2-1 计划</h4><p class="hint">只在一个地方的备份，距离因一次火灾、盗窃或账号被黑而与所有内容一起丢失只有一步之遥。3-2-1 规则要求你的数据有 <b>3</b> 份副本，位于 <b>2</b> 种存储上，其中 <b>1</b> 份位于其他地方。在此处添加位置：每个备份都会复制到每个位置，读回并检查。</p>';
  if (!main) return h + '<p class="hint">请先在上方选择备份的保存位置；之后可以添加更多位置。</p></div>';
  const rows = planRows(), chk = planCheck(rows), mark = { ok: '已满足', warn: '注意', bad: '未满足' };
  h += `<p class="plan-verdict ${chk.ok ? 'ok' : 'bad'}" role="status" aria-live="polite"><b>${chk.ok ? '3-2-1 已满足' : '3-2-1 尚未满足'}</b> · ${chk.copies} / 3 份副本 · ${chk.media.length} / 2 种存储 · ${Math.min(1, chk.offsite)} / 1 份异地副本</p>`
    + `<ul class="plan-list">${chk.items.map(i => `<li class="plan-${i.level}"><b>${i.level === 'bad' && /^(err|test)/.test(i.id) ? '问题' : mark[i.level]}:</b> ${esc(i.text)}</li>`).join('')}</ul>`
    + rows.map(planRowHtml).join('')
    + (!vaultScope('backup') && rows.some(r => BK_DEST[r.dest].needsEncryption) ? `<label class="chkl plan-plain"><input type="checkbox" data-bks="plainok" data-kind="plan"${bkLocal().plainOk ? ' checked' : ''}> 允许未加密备份离开此设备，前往云端和服务器位置。更好的做法：为备份开启加密（数据与同步），这样这些位置只会保存它们无法读取的文件。</label>` : '')
    + planAddHtml();
  const addable = planAddable();
  if (!BK.adding) h += `<div class="mrow tight"><label>添加位置<select data-plan="add" aria-label="添加副本位置"><option value="">选择…</option>${addable.map(k => `<option value="${k}">${esc(BK_DEST[k].label)}</option>`).join('')}</select></label><button class="btn sm" data-m="bk-plan-dry"${rows.length ? '' : ' disabled'}>试运行：显示下次备份将执行的操作</button></div>`;
  h += '<div id="plan-dry" aria-live="polite"></div>' + planHistHtml()
    + '<details class="bk-limits"><summary>此计划的范围与限制</summary><ul class="hint"><li>每个备份文件都会原样复制到每个位置，并读回以比较校验和。某个位置失败绝不会阻止主备份，稍后会重试。</li><li><b>镜像</b>不是备份：它重复主位置的内容，包括错误。它不计入 3 份副本。</li><li><b>不可变</b>是你自己的声明。OpenTick 无法看到存储桶是否启用了对象锁定，或驱动器是否已拔下，因此不会声称它成立。</li><li>每种类型一个位置：一个文件夹、一个 WebDAV 服务器、一个 S3 存储桶，以及 Google Drive、OneDrive 和 Dropbox 各一个账号。其他任何方式（SFTP、FTP、其他云应用）都可以通过 WebDAV 或 S3 网关访问，或让 Syncthing 等同步应用监视备份文件夹。</li><li>副本在 OpenTick 打开时创建。没有带宽限制或断点续传：备份是一个小文件，在一次请求中发送。</li><li>同步仍一次使用一个服务提供方。额外位置获得的是备份，而不是实时同步。</li></ul></details></div>';
  return h;
}
function planChange(el) {
  const k = el.dataset.plan, dest = el.dataset.dest; if (!k) return false;
  if (k === 'add') { BK.adding = PLAN_DESTS.includes(el.value) && BK_DEST[el.value] ? el.value : ''; bkPaint(); return true; }
  if (!PLAN_DESTS.includes(dest)) return true;
  if (k === 'media') { planEdit(st => { st.meta[dest] = { ...(st.meta[dest] || {}), media: el.value }; }); bkPaint(); return true; }
  if (k === 'immutable') { planEdit(st => { st.meta[dest] = { ...(st.meta[dest] || {}), immutable: !!el.checked }; }); bkPaint(); return true; }
  if (k === '角色' || k === 'keep') { planEdit(st => { const t = st.extra.find(x => x.dest === dest); if (t) { if (k === '角色') t.role = el.value; else t.keep = +el.value; } }); bkPaint(); return true; }
  return true;
}
function planAct(a, b, m) {
  if (!/^bk-plan-/.test(a)) return false; const dest = b && b.dataset && b.dataset.dest;
  if (a === 'bk-plan-adopt') { (async () => { toast(await planAdopt(BK.adding)); })(); return true; }
  if (a === 'bk-plan-cancel') { BK.adding = ''; bkPaint(); return true; }
  if (a === 'bk-plan-copy') { (async () => { const c = bkCfg(), P = BK_DEST[c.dest]; if (!P || !c.file) { toast('主位置尚无备份'); return; } toast('正在复制最新备份…'); const r = await planWithLock(() => planCatchUp(P, c, { only: dest, force: true })), x = r && r.find(y => y.dest === dest); toast(x ? (x.ok ? '已复制并检查' : '复制失败：' + x.err.slice(0, 90)) : '无需复制：该位置已有最新备份'); })(); return true; }
  if (a === 'bk-plan-test') { (async () => { toast('正在测试最新副本…'); const r = await planTest(dest); toast(r.ok ? '该副本可以恢复' : '恢复测试失败：' + String(r.msg).slice(0, 100)); })(); return true; }
  if (a === 'bk-plan-remove') { (async () => { if (await askConfirm('停止将备份复制到此位置？已在那里的副本会保留在原处，连接也会保留。', '移除')) { planRemove(dest); toast('已从计划中移除'); } })(); return true; }
  if (a === 'bk-plan-dry') { (async () => { const box = $('#plan-dry', m || document); if (!box) return; box.innerHTML = '<p class="hint">正在查找…</p>'; const rows = await planDry(); box.innerHTML = `<div class="plan-dry"><b>试运行：未写入或删除任何内容</b>${rows.map(r => `<div><b>${esc(r.label)}</b> (${esc(r.primary ? '主位置' : PLAN_ROLE_NAME[r.role])})<ul class="hint">${[...r.actions, ...r.problems].map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>`; })(); return true; }
  return false;
}
// rows for the diagnostics report: no names, addresses or paths unless identifiers were asked for
function bpDiag(ids) {
  const rows = planRows(), chk = planCheck(rows), out = [];
  out.push(['plan321', '3-2-1 计划', rows.length ? (chk.ok ? '已满足' : '未满足') : '无备份位置']);
  out.push(['planCounts', '副本 · 存储类型 · 异地', `${chk.copies} · ${chk.media.length} · ${chk.offsite}`]);
  rows.forEach((r, i) => out.push(['place' + (i + 1), '备份位置 ' + (i + 1), `${r.dest} · ${r.primary ? '主位置' : r.role} · ${r.media} · ${!r.connected ? '未连接' : r.good ? '正常' : r.err ? '失败中' : '等待中'}${r.immutable ? ' · 已声明不可变' : ''}`]));
  for (const kind of ['webdav', 's3']) { const c = bksCfg()[kind]; if (c.ok) { out.push(['srv_' + kind, '备份服务器：' + kind, c.caps ? bksCapsLine(c.caps).replace('已检查：', '') : '已连接']); if (ids) out.push(['srvhost_' + kind, '备份服务器主机：' + kind, planHost(kind === 'webdav' ? c.url : c.endpoint)]); } }
  out.push(['credStore', '服务器和通知器登录信息的保存位置', typeof secretWhere === 'function' ? secretWhere() : '此设备的存储空间']);
  return out;
}

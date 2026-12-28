/* OpenTick automatic backups (0.10.1).
   A copy of ALL your data, in the format "Export backup" has always made, saved on a schedule to a destination you chose: a folder on this device (this file),
   or Google Drive / OneDrive / Dropbox (cloudbk.js registers those into BK_DEST). Nothing here is new data: it is the export, made automatically.

   What is guaranteed (test/backup.mjs):
   • Existing format, existing encryption. With "Backups" encryption on, the file is sealed exactly like an exported one (vFile) and opens with the passphrase anywhere.
     If it should be sealed and cannot be (locked, key not here) NOTHING is written: never a silent plain copy. Plain files are made only when encryption is off.
   • Atomic. A file is written under a temporary name and renamed (desktop); the browser's own writer commits on close. A crash, a full disk or a lost drive leaves
     the earlier backups exactly as they were, never a half file with a good name. A write is checked (size) before it counts.
   • Retention. After a SUCCESSFUL write only, the oldest files beyond 10 / 30 / 50 are deleted, and only files that match our own name pattern.
     Anything else in the folder is never touched. An empty data set (after "delete everything") is not backed up over good ones.
   • Names: opentick-backup-YYYY-MM-DD_HHMMSS.json, UTC, so they sort by name; "-encrypted" before .json when sealed.
   • Overdue: if OpenTick was closed at the scheduled time, one backup is made shortly after the next launch (not one per missed slot).
   • Everything about WHERE (folder, account, last/next time, errors) is this device's own: localStorage 'opentick.backup.v1' (and a folder handle in IndexedDB in a
     browser). It is never in S, never in an export, never synced. Only how often and how many (S.settings.backup: freq, keep) follow you between devices, and
     a new device never starts writing files by itself: it stays off until somebody switches it on there.

   0.12.0, on EVERY platform: "Inside OpenTick" keeps the backups in the app's own storage on this device (IndexedDB), so a phone, a tablet, Firefox and Safari get scheduled
   local backups too. It needs no permission and nothing native, is written atomically (one transaction) and is read back and checked against its SHA-256 before it counts.
   Its honest limit is that it lives INSIDE the app: it survives a crash, a bad edit and "delete everything", but not uninstalling OpenTick or clearing its data, and it is not
   a folder you can open (so "Save a copy…" puts the newest one in a place you choose). A folder you choose yourself on Android (Storage Access Framework) and iOS (a security-
   scoped bookmark) needs native code that is not in this build: the panel says so, and the cloud / WebDAV / S3 destinations cover those phones. A restore TEST opens the newest
   backup, checks it against its checksum, decrypts it when it can without asking, and reports what is in it, changing nothing; it also runs by itself about once a week.

   Honest limits (shown in Settings, docs/BACKUPS.md): it only runs while OpenTick is running (or open in a browser tab; no operating system lets a web page or this app wake
   itself on a schedule while closed, so a backup that came due while it was closed is made shortly after the next launch); a browser needs a click to allow the folder again
   after a restart; Firefox and Safari cannot save to a folder (they use "Inside OpenTick"); phones and tablets use "Inside OpenTick" or a cloud destination. */

// This one must stay a FUNCTION DECLARATION that touches nothing else of this file: migrate() calls it while core.js is still loading.
// Synced preferences only (PREF_SYNC.backup): how often and how many. Where it goes, and whether it is on, are device-only (bkLocal).
function backupNorm(b) {
  const o = b && typeof b === 'object' ? b : {};
  return { freq: ['hourly', '6h', 'daily', 'weekly'].includes(o.freq) ? o.freq : 'daily', keep: [10, 30, 50].includes(o.keep) ? o.keep : 30, encrypt: 'auto' };
}

/* ---------- names and numbers ---------- */
const BK_RE = /^opentick-backup-(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})(-encrypted)?\.json$/;
const BK_PART = /^opentick-backup-\d{4}-\d{2}-\d{2}_\d{6}(-encrypted)?\.json\.part$/;
const BK_EVERY = { hourly: 3600e3, '6h': 6 * 3600e3, daily: 86400e3, weekly: 7 * 86400e3 };
const BK_FREQ = [['hourly', '每小时'], ['6h', '每 6 小时'], ['daily', '每天'], ['weekly', '每周']];
const BK_KEEP = [[10, '最近 10 个备份'], [30, '最近 30 个备份'], [50, '最近 50 个备份']];
const BKL_KEY = 'opentick.backup.v1', BK_LOCK = 'opentick.backup.lock';
const BK = { busy: false, timer: 0, asked: false, adding: '' }; // adding: a place being set up as an EXTRA copy (plan321.js); its connect buttons act on it, not on the main place
const bkEditing = () => BK.adding || bkLocal().dest;
const bkErr = (kind, msg) => Object.assign(new Error(msg), { bk: kind });
const bkPad = n => String(n).padStart(2, '0');
// 2026-12-02_174500, UTC, so a plain sort by name is a sort by time
function backupName(t, sealed) { const i = new Date(t).toISOString(); return `opentick-backup-${i.slice(0, 10)}_${i.slice(11, 19).replace(/:/g, '')}${sealed ? '-encrypted' : ''}.json`; }
function backupNameTime(name) { const m = BK_RE.exec(String(name)); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null; }

/* ---------- this device's own state ---------- */
function bkLocalNorm(o) {
  o = o && typeof o === 'object' ? o : {};
  const num = (v, max = 8.64e15) => (Number.isFinite(+v) && +v > 0 && +v < max ? Math.floor(+v) : 0), str = (v, k) => (typeof v === 'string' ? v.slice(0, k) : '');
  const dest = ['folder', 'app', 'gdrive', 'onedrive', 'dropbox', 'webdav', 's3', 'none'].includes(o.dest) ? o.dest : 'none';
  return { on: o.on === true && dest !== 'none', dest, last: num(o.last), next: num(o.next), checked: num(o.checked), err: str(o.err, 400), errKind: ['locked', 'perm', 'nodir', 'io', 'cfg', 'auth'].includes(o.errKind) ? o.errKind : '', fails: num(o.fails, 1e4),
    fp: /^[0-9a-f]{8,64}$/.test(o.fp) ? o.fp : '', file: str(o.file, 100), size: num(o.size, 2 ** 40), sealed: o.sealed === true, hash: /^[0-9a-f]{64}$/.test(o.hash) ? o.hash : '', tested: num(o.tested), testOk: o.testOk === true, testMsg: str(o.testMsg, 300), items: num(o.items, 1e9), dir: str(o.dir, 1000), dirName: str(o.dirName, 200), plainOk: o.plainOk === true, warn: str(o.warn, 300) };
}
function bkLocal() { try { return bkLocalNorm(JSON.parse(localStorage.getItem(BKL_KEY))); } catch (e) { return bkLocalNorm(null); } }
function bkPut(patch) { const c = { ...bkLocal(), ...patch }; try { localStorage.setItem(BKL_KEY, JSON.stringify(bkLocalNorm(c))); } catch (e) { /* storage full: the next run will say so */ } return bkLocalNorm(c); }
const bkCfg = () => ({ ...backupNorm(S.settings && S.settings.backup), ...bkLocal() });
const bkEvery = () => BK_EVERY[bkCfg().freq] || BK_EVERY.daily;
function bkLock() { try { const t = +localStorage.getItem(BK_LOCK) || 0, now = Date.now(); if (t && now - t < 120000) return false; localStorage.setItem(BK_LOCK, String(now)); } catch (e) { /* no storage: nothing to lock */ } return true; }
const bkUnlock = () => { try { localStorage.removeItem(BK_LOCK); } catch (e) { /* nothing */ } };
const bkItems = () => { const c = dataCounts(); return c.tasks + c.notes + c.habits + c.projects + c.contacts + c.countdowns + c.entries + c.templates + c.boards + c.slots + c.school; };

/* ---------- what the platform can do (shown to the person, not hidden) ---------- */
const bkMobile = () => /Android|iPhone|iPad|iPod/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
function backupSupport() {
  const T = TAURI();
  if (T) {
    if (bkMobile()) return { ok: false, kind: 'mobile', why: '手机和平板不允许应用在后台写入你选择的文件夹，因此此处不提供文件夹备份。请使用下方的 Google Drive、OneDrive 或 Dropbox，或使用“导出备份”。' };
    return T.fs && T.dialog ? { ok: true, kind: 'desktop' } : { ok: false, kind: 'desktop', why: '此版本无法访问文件系统。' };
  }
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' ? { ok: true, kind: 'web' }
    : { ok: false, kind: 'web', why: '此浏览器无法自行保存到文件夹（仅 Chrome、Edge 和其他基于 Chromium 的浏览器可以）。请使用 OpenTick 桌面应用、云端目标，或“导出备份”。' };
}

/* ---------- destinations ----------
   A destination is { label, support(), where(), connected(), pick(interactive), ready(interactive), put(name, text) -> {size}, list() -> [{ name, id? }], get(item) -> text, del(item), reveal?(), forget() }.
   put() must be atomic (a name appears only when the whole file is there) and must throw if what it wrote is not the size it was given. */
const BK_DEST = {};
const bkSep = p => (/\\/.test(p) || /^[A-Za-z]:/.test(p) ? '\\' : '/');
const bkJoin = (d, n) => d.replace(/[\\/]+$/, '') + bkSep(d) + n;
const bkBytes = s => new TextEncoder().encode(s);
const bkWebDir = () => idb('readonly', s => s.get('backup-dir'));
BK_DEST.folder = {
  label: '此设备上的文件夹', local: true,
  support: backupSupport,
  where() { const c = bkLocal(); return c.dir || c.dirName || ''; },
  connected() { return !!this.where(); },
  async pick() {
    const T = TAURI();
    if (T) {
      const r = await T.dialog.open({ directory: true, multiple: false, recursive: false, title: '为 OpenTick 备份选择文件夹' }), p = pathOf(r); if (!p) return false;
      bkPut({ dir: String(p), dirName: String(p).split(/[\\/]/).filter(Boolean).pop() || String(p) }); return true;
    }
    let h; try { h = await window.showDirectoryPicker({ id: 'opentick-backups', mode: 'readwrite' }); } catch (e) { if (e && e.name === 'AbortError') return false; throw bkErr('io', '无法打开文件夹：' + ((e && e.message) || e)); }
    await idb('readwrite', s => s.put(h, 'backup-dir')); bkPut({ dir: '', dirName: h.name || '所选文件夹' }); return true;
  },
  async ready(interactive) {
    const T = TAURI(), c = bkLocal();
    if (T) {
      if (!c.dir) throw bkErr('nodir', '尚未选择备份文件夹。');
      try { const st = await T.fs.stat(c.dir); if (st && st.isDirectory === false) throw new Error('不是文件夹'); }
      catch (e) { throw bkErr('nodir', `无法访问备份文件夹（${c.dir}）。驱动器是否已连接，或文件夹是否已被移动或删除？未写入任何内容。`); }
      return c.dir;
    }
    const h = await bkWebDir(); if (!h) throw bkErr('nodir', '尚未选择备份文件夹。');
    const o = { mode: 'readwrite' }; let p = 'prompt';
    try { p = await h.queryPermission(o); if (p !== 'granted' && interactive) p = await h.requestPermission(o); } catch (e) { throw bkErr('nodir', '无法再访问备份文件夹。请重新选择。'); }
    if (p !== 'granted') throw bkErr('perm', '浏览器需要你再次授权使用备份文件夹。请点击“允许访问”。');
    return h;
  },
  async put(name, text) {
    const T = TAURI(), d = await this.ready(false), bytes = bkBytes(text);
    if (T) {
      const tmp = bkJoin(d, name + '.part'), fin = bkJoin(d, name);
      try {
        await T.fs.writeFile(tmp, bytes);
        const st = await T.fs.stat(tmp); if (!st || Number(st.size) !== bytes.length) throw bkErr('io', '写入的文件大小与预期不符（磁盘是否已满？）。');
        await T.fs.rename(tmp, fin);
      } catch (e) { try { await T.fs.remove(tmp); } catch (x) { /* it may not exist */ } throw e && e.bk ? e : bkErr('io', '无法写入备份：' + ((e && e.message) || e)); }
      return { size: bytes.length };
    }
    try {
      const fh = await d.getFileHandle(name, { create: true }), w = await fh.createWritable(); await w.write(text); await w.close(); // the browser commits the whole file on close
      const f = await fh.getFile(); if (f.size !== bytes.length) { try { await d.removeEntry(name); } catch (x) { /* gone */ } throw bkErr('io', '写入的文件大小与预期不符（磁盘是否已满？）。'); }
    } catch (e) { throw e && e.bk ? e : bkErr('io', '无法写入备份：' + ((e && e.message) || e)); }
    return { size: bytes.length };
  },
  async list() {
    const T = TAURI(), d = await this.ready(false), out = [];
    if (T) { for (const e of await T.fs.readDir(d)) if (e && e.name && e.isDirectory !== true) out.push({ name: e.name }); return out; }
    for await (const [name, h] of d.entries()) if (h.kind === 'file') out.push({ name }); return out;
  },
  async get(it) { const T = TAURI(), d = await this.ready(false); return T ? T.fs.readTextFile(bkJoin(d, it.name)) : (await (await d.getFileHandle(it.name)).getFile()).text(); },
  async del(it) { const T = TAURI(), d = await this.ready(false); if (T) await T.fs.remove(bkJoin(d, it.name)); else await d.removeEntry(it.name); },
  async reveal(newest) { const T = TAURI(), c = bkLocal(); if (!T || !T.opener || !T.opener.revealItemInDir || !c.dir) return false; await T.opener.revealItemInDir(newest ? bkJoin(c.dir, newest) : c.dir); return true; },
  async forget() { try { await idb('readwrite', s => s.delete('backup-dir')); } catch (e) { /* none */ } bkPut({ dir: '', dirName: '' }); },
};

// 0.12.0: inside the app (IndexedDB 'kv', keys 'bk:<file name>'). Works wherever OpenTick runs. One transaction per file, so a name only ever holds a whole file.
const BK_APP = 'bk:';
BK_DEST.app = {
  label: 'OpenTick 内部（此设备）', local: true,
  support() { return typeof indexedDB !== 'undefined' ? { ok: true, kind: 'app' } : { ok: false, kind: 'app', why: TAURI() ? '此设备不允许 OpenTick 在应用内保存文件。' : '此浏览器不允许 OpenTick 在应用内保存文件。' }; },
  where() { return '此设备上的 OpenTick 内部'; },
  connected() { return this.support().ok; },
  async pick() { try { if (!TAURI() && navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* the browser decides */ } return this.support().ok; }, // asks the browser not to clear it when space runs low
  async ready() { if (!this.support().ok) throw bkErr('io', this.support().why); return true; },
  async put(name, text) {
    const bytes = bkBytes(text).length;
    try { await idb('readwrite', s => s.put({ text, size: bytes, at: Date.now() }, BK_APP + name)); } catch (e) { throw bkErr('io', '无法将备份存储在 OpenTick 内部（设备空间是否不足？）：' + ((e && e.message) || e)); }
    return { size: bytes };
  },
  async list() { const keys = (await idb('readonly', s => s.getAllKeys())) || []; return keys.filter(k => typeof k === 'string' && k.startsWith(BK_APP)).map(k => ({ name: k.slice(BK_APP.length) })); },
  async get(it) { const r = await idb('readonly', s => s.get(BK_APP + it.name)); if (!r || typeof r.text !== 'string') throw bkErr('io', '该备份已不存在。'); return r.text; },
  async del(it) { await idb('readwrite', s => s.delete(BK_APP + it.name)); },
  async forget() { for (const f of await this.list()) { try { await this.del(f); } catch (e) { /* ignore */ } } }, // (only called when the person asks: Disconnect → delete these copies)
  async persisted() { try { return !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (e) { return false; } },
};

/* ---------- the engine ---------- */
// the file as "Export backup" makes it (main.js exportBody), sealed or not
async function bkBuild() {
  flush(); const body = exportBody(), sealed = vaultScope('backup');
  if (sealed) {
    if (Vault.locked || !(Vault.key || (await vaultEnsureKey(false)))) throw bkErr('locked', '备份已加密，且自 OpenTick 打开以来尚未输入口令。请解锁加密以进行备份。未写入任何内容；加密开启时，绝不会以未加密形式写入任何内容。');
    const text = await vFile(body, 'backup', syncSchemaFor(S));
    if (!/^\{"app":"opentick","kind":"backup","schema":\d+,"enc":1,/.test(text.slice(0, 80))) throw bkErr('cfg', '无法生成加密副本，因此未写入任何内容。');
    return { text, sealed: true, fp: await sha256hex('e|' + body.replace(/"exported": "[^"]*"/, '')) };
  }
  return { text: body, sealed: false, fp: await sha256hex('p|' + body.replace(/"exported": "[^"]*"/, '')) };
}
const bkBackoff = n => Math.min(3600e3, 15 * 60e3 * Math.pow(2, Math.max(0, n - 1))); // 15 min, 30, 60, then hourly
// one run. opts.manual: pressed by the person (always writes, may ask for the passphrase / the folder permission). Returns { ok, file?, skipped?, error? }
async function backupRun(opts = {}) {
  if (BK.busy || (typeof WIDGET !== 'undefined' && WIDGET)) return { ok: false, skipped: 'busy' };
  const c0 = bkCfg(), P = BK_DEST[c0.dest];
  if (!P) return { ok: false, error: '请先选择备份的保存位置。' };
  if (!bkLock()) return { ok: false, skipped: 'busy' };
  BK.busy = true; bkPaint();
  const now = Date.now();
  try {
    if (typeof nfEmit === 'function' && opts.manual !== true) nfEmit('备份已开始', { key: 'run' }); // (does nothing unless notifications are on and wanted)
    if (!P.connected()) throw bkErr('nodir', c0.dest === 'folder' ? '尚未选择备份文件夹。' : '尚未连接。');
    if (opts.manual && vaultScope('backup') && !Vault.key) await vaultEnsureKey(true);
    const built = await bkBuild(), c = bkCfg();
    if (!opts.manual && c.fp && built.fp === c.fp) { bkPut({ checked: now, next: now + bkEvery(), err: '', errKind: '', fails: 0 }); logD('backup', '已跳过备份：自上次备份以来没有任何更改', { dest: c.dest }); if (typeof planCatchUp === 'function') await planCatchUp(P, c); return { ok: true, skipped: 'unchanged' }; } // nothing new to keep
    const items = bkItems();
    if (!opts.manual && items === 0 && c.items > 0) { bkPut({ checked: now, next: now + bkEvery(), warn: '目前没有数据，因此跳过了此次备份，以保留你之前的备份。“立即备份”仍会创建一个备份。' }); logW('backup', '已跳过备份：目前没有数据（之前的备份会保留）', { dest: c.dest }); return { ok: true, skipped: 'empty' }; }
    if (built.sealed === false && P.needsEncryption && !c.plainOk) throw bkErr('cfg', '备份到此服务之前必须先加密。请为备份开启加密，或确认你希望在此处使用未加密备份。');
    await P.ready(!!opts.manual);
    const have = await P.list(), names = new Set(have.map(x => x.name)); let t = now, name = backupName(t, built.sealed);
    for (let i = 0; names.has(name) && i < 60; i++) { t += 1000; name = backupName(t, built.sealed); } // two backups in one second: the later one is a second later
    const r = await P.put(name, built.text), written = Date.now(), hash = await sha256hex(built.text);
    if (P.local) { // read it back: what is stored must be what was made (a short write, a full disk or a bad sector shows here, before anything old is deleted)
      let back = ''; try { back = await P.get({ name }); } catch (e) { back = ''; }
      if (await sha256hex(back) !== hash) { try { await P.del({ name }); } catch (e) { /* nothing to remove */ } throw bkErr('io', '已保存的副本与写入内容不一致（校验和不同），因此已将其删除。你之前的备份未受影响。'); }
    }
    bkPut({ last: written, checked: written, next: written + bkEvery(), err: '', errKind: '', fails: 0, fp: built.fp, file: name, size: r && r.size || built.text.length, sealed: built.sealed, hash: P.local || (r && r.verified) ? hash : '', items, warn: '' });
    const warn = await bkPrune(P, [...have, { name }], c.keep);
    if (warn) bkPut({ warn });
    let plan = null; if (typeof planFanOut === 'function') { try { plan = await planFanOut({ P, name, built, items, have: [...have, { name }], hash }); } catch (e) { logW('backup', '无法生成额外副本', { err: e }); } } // the 3-2-1 plan (plan321.js): the same file, to every other place
    logI('backup', '备份已写入', { dest: c.dest, manual: !!opts.manual, sealed: built.sealed, bytes: r && r.size || built.text.length, items, kept: c.keep, verified: !!(P.local || (r && r.verified)), copies: plan ? plan.ok + 1 : 1 });
    if ((P.local || (r && r.verified)) && !opts.noDrill && Date.now() - bkLocal().tested > 7 * 86400e3) { try { await backupRestoreTest({ silent: true, P, ...(P.local ? { files: [...have, { name }] } : {}) }); } catch (e) { /* the drill reports its own result */ } } // a restore drill about once a week
    if (warn) logW('backup', '无法删除全部旧备份', { dest: c.dest });
    if (typeof nfEmit === 'function') nfEmit('backup-ok', { key: 'run', detail: plan && plan.total ? `已保存到 ${plan.total + 1} 个位置中的 ${plan.ok + 1} 个。` : '' });
    return { ok: true, file: name, plan };
  } catch (e) {
    const kind = e && e.bk ? e.bk : 'io', msg = String((e && e.message) || e).slice(0, 380), c = bkLocal(), fails = c.fails + 1;
    // a missing permission or a locked vault is not a fault that more retries fix: the person has to act, so retry only occasionally and say what to do
    bkPut({ err: msg, errKind: kind, fails, checked: now, next: now + (kind === 'perm' || kind === 'locked' ? 15 * 60e3 : bkBackoff(fails)) });
    (kind === 'io' ? logE : logW)('backup', '备份失败', { dest: bkLocal().dest, kind, fails, manual: !!opts.manual, reason: kind === 'io' ? '' : msg, err: kind === 'io' ? e : null });
    if (typeof nfEmit === 'function') nfEmit('backup-failed', { key: 'run:' + kind, detail: msg });
    if (!opts.manual && fails === 1 && typeof toast === 'function') toast('自动备份未运行：' + msg.slice(0, 110) + '（设置 → 备份）');
    return { ok: false, error: msg, kind };
  } finally { BK.busy = false; bkUnlock(); bkPaint(); }
}
// retention: only after a good write, only files of ours, newest kept. Returns a warning text when a delete failed (the backup itself still counts)
async function bkPrune(P, files, keep) {
  const mine = files.filter(f => BK_RE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)), now = Date.now();
  let fail = 0;
  for (const f of mine.slice(Math.max(1, keep))) { try { await P.del(f); } catch (e) { fail++; } }
  for (const f of files) if (BK_PART.test(f.name)) { const t = backupNameTime(f.name.replace(/\.part$/, '')); if (t != null && now - t > 3600e3) { try { await P.del(f); } catch (e) { /* later */ } } } // a leftover of a crashed write
  return fail ? `${fail} 个旧备份无法删除（文件夹可能为只读）。仍会继续创建新备份。` : '';
}
/* ---------- a restore TEST: is the newest backup really one that can be restored? (changes nothing) ---------- */
// → { ok, msg }. Silent (the weekly drill) never asks for a passphrase: an encrypted file is opened only with the key already in memory. By hand it may ask.
async function backupRestoreTest(o = {}) {
  const c = bkCfg(), P = o.P || BK_DEST[c.dest]; let res;
  try {
    if (!P || !P.connected()) throw bkErr('cfg', '请先选择备份的保存位置。');
    const files = (o.files || await P.list()).filter(f => BK_RE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1)); if (!files.length) throw bkErr('cfg', '尚无可测试的备份。');
    const name = files[0].name, text = await P.get(files[0]), hash = await sha256hex(text); // (the listed item itself: a cloud service finds a file by its id, not its name)
    const exp = o.expect || { file: c.file, hash: c.hash };
    if (exp.file === name && exp.hash && exp.hash !== hash) throw bkErr('io', `“${name}”自保存以来已发生变化（校验和不再匹配）。请创建新备份。`);
    let d; try { d = JSON.parse(text); } catch (e) { throw bkErr('io', `“${name}”无法作为 OpenTick 备份读取。`); }
    if (d && d.app === 'opentick' && d.enc) {
      if (o.silent && !Vault.key) { res = { ok: true, partial: true, msg: `“${name}”已加密且校验和正常；由于口令不在内存中，未将其打开。点击“测试恢复”也可将其打开。` }; }
      else { if (!Vault.key) await vaultEnsureKey(true); d = await backupParse(text); if (d === null) throw bkErr('locked', '未输入口令，因此未打开备份。'); }
    }
    if (!res) {
      if (!d || !Array.isArray(d.tasks) || !Array.isArray(d.lists)) throw bkErr('io', `“${name}”已打开，但它不是完整的 OpenTick 备份。`);
      const n = d.tasks.filter(t => !t.deleted && !t.log).length; res = { ok: true, msg: `“${name}”（${bkWhen(backupNameTime(name))}）可以恢复：校验和正常，已打开，${n} 个任务${(d.notes || []).length ? `，${d.notes.length} 条笔记` : ''}。未更改任何内容。` };
    }
  } catch (e) { res = { ok: false, msg: String((e && e.message) || e).slice(0, 280) }; }
  if (o.record !== false) bkPut({ tested: Date.now(), testOk: res.ok && !res.partial, testMsg: res.msg }); // (a test of another place in the plan keeps its own result: plan321.js)
  if (typeof nfEmit === 'function') nfEmit(res.ok ? 'restore-ok' : 'restore-failed', { key: 'test:' + (o.destKey || c.dest), detail: res.ok ? '' : String(res.msg || '').slice(0, 140) });
  (res.ok ? logI : logW)('backup', res.ok ? '恢复测试已通过' : '恢复测试失败', { dest: o.destKey || c.dest, silent: !!o.silent, partial: !!res.partial, reason: res.ok ? '' : res.msg });
  if (!res.ok && o.silent && o.record !== false && typeof toast === 'function') toast('自动恢复检查发现了问题：' + res.msg.slice(0, 110) + '（设置 → 备份）');
  bkPaint(); return res;
}
const backupDue = (now = Date.now()) => { const c = bkCfg(), P = BK_DEST[c.dest]; return c.on && !!P && P.connected() && c.next <= now; }; // not connected yet: nothing to retry, the page says what to do
async function backupTick() {
  if ((typeof WIDGET !== 'undefined' && WIDGET) || BK.busy || Vault.locked) return;
  if (!backupDue()) { if (typeof planTick === 'function') planTick(); return; } // nothing is due: a place added to the plan, or one that failed, may still be waiting for its copy
  const c = bkCfg(), r = await backupRun({});
  if (r && !r.ok && r.kind === 'perm' && !BK.asked && typeof toast === 'function' && c.dest === 'folder') { BK.asked = true; toast('OpenTick 需要再次访问备份文件夹', { label: '允许', fn: () => { backupRun({ manual: true, force: true }).then(bkPaint); } }); }
}
// once per run. The first look is a little after launch, so an overdue backup (the app was closed at the scheduled time) is made then, once.
function backupStart() {
  if (BK.timer || (typeof WIDGET !== 'undefined' && WIDGET)) return;
  setTimeout(() => { backupTick(); }, 20000);
  BK.timer = setInterval(() => { backupTick(); }, 60000) || 1;
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(backupTick, 1500); }); // after the computer slept
}

/* ---------- Settings → Backups ---------- */
const bkWhen = t => fmtStamp(t, { year: true });
const bkSize = n => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
function bkEncLine(c) {
  if (!vaultAvail()) return '未加密：加密需要 https 或 OpenTick 应用。';
  if (!vaultOn()) return '未加密。开启<b>加密</b>（数据与同步）后，你的备份将使用口令加密。';
  if (!vaultScope('backup')) return '未加密：加密已开启，但其<b>备份</b>开关已关闭（数据与同步 → 加密）。';
  return Vault.key ? '已使用你的口令加密。可在任何设备上使用相同口令打开文件。' : '<b>已锁定。</b>备份已加密，因此在你解锁加密之前不会创建备份。此功能开启时，绝不会以未加密形式保存任何内容。';
}
function bkStatusHtml() {
  const c = bkCfg(), P = BK_DEST[c.dest], out = [];
  if (!c.on || !P) return '<p class="hint bk-st" role="status" aria-live="polite">自动备份已<b>关闭</b>。不会自行将任何内容保存到任何地方。</p>';
  if (BK.busy) return '<p class="hint bk-st" role="status" aria-live="polite">正在备份…</p>';
  if (c.last) out.push(`上次备份：<b>${esc(bkWhen(c.last))}</b> · ${esc(c.file)} · ${esc(bkSize(c.size))}${c.sealed ? ' · 已加密' : ''}${c.hash ? ' · 校验和已验证' : ''}`); else out.push('尚未创建任何备份。');
  if (c.tested) out.push(`恢复测试 ${c.testOk ? '<b>已通过</b>' : '未通过'} (${esc(bkWhen(c.tested))}): ${esc(c.testMsg)}`);
  out.push(!P.connected() ? '请先选择保存位置。' : c.err ? `下次尝试：${esc(bkWhen(c.next))}` : c.next <= Date.now() ? '下次：现在到期（OpenTick 打开时创建）' : `下次：${esc(bkWhen(c.next))}`);
  return `<p class="hint bk-st" role="status" aria-live="polite">${out.join('<br>')}</p>${c.err ? `<p class="bk-err" role="alert">${esc(c.err)}${c.errKind === 'perm' ? ' <button class="btn sm" data-m="bk-now">允许访问</button>' : ''}</p>` : ''}${c.warn ? `<p class="hint bk-warn">${esc(c.warn)}</p>` : ''}`;
}
function bkPanelHtml() {
  const c = bkCfg(), sup = backupSupport(), P = BK_DEST[c.dest], dests = [['none', '关闭'], ['app', BK_DEST.app.label + (BK_DEST.app.support().ok ? '' : '（此处不可用）')], ['folder', BK_DEST.folder.label + (sup.ok ? '' : '（此处不可用）')], ...['gdrive', 'onedrive', 'dropbox', 'webdav', 's3'].filter(k => BK_DEST[k]).map(k => [k, BK_DEST[k].label])];
  const where = P && P.where ? P.where() : '', plat = c.dest === 'folder' && !sup.ok ? `<p class="hint">${esc(sup.why)}</p>` : '';
  const inApp = c.dest === 'app' ? `<p class="hint bk-app">这些副本保存在此设备上的 <b>OpenTick 内部</b>。它们可以保护你免受误操作、不良编辑或“删除全部内容”的影响，但无法防止卸载 OpenTick 或清除其数据，你也无法在文件管理器中打开它们。如需在应用外保留副本，请使用下方的<b>保存副本…</b>，或使用文件夹/云端目标。${BK.persisted === false ? ' 此设备未承诺在空间不足时保留它们。' : ''}</p>` : '';
  return `<div id="bkp"><div class="mrow"><label>将备份保存到<select data-bk="dest" aria-label="自动备份的保存位置">${opts(dests, c.dest)}</select></label></div>${plat}${inApp}`
    + (c.dest === 'folder' && sup.ok ? `<div class="mrow tight"><span class="hint bk-where">${where ? '文件夹：<b>' + esc(where) + '</b>' : '尚未选择文件夹。'}</span><button class="btn sm" data-m="bk-pick">${ic('folder', 13)} ${where ? '更改文件夹…' : '选择文件夹…'}</button>${where && TAURI() ? `<button class="btn sm" data-m="bk-open">在文件夹中显示</button>` : ''}${where ? '<button class="btn sm" data-m="bk-forget">忘记文件夹</button>' : ''}</div>` : '')
    + (P && c.dest !== 'folder' && P.settingsHtml ? P.settingsHtml(c) : '')
    + (c.on ? `<div class="mrow"><label>频率<select data-bk="freq" aria-label="频率">${opts(BK_FREQ, c.freq)}</select></label><label>保留<select data-bk="keep" aria-label="要保留的备份数量">${opts(BK_KEEP, c.keep)}</select></label></div>` : '')
    + (c.on ? `<p class="hint bk-enc">${bkEncLine(c)}</p>` : '')
    + bkStatusHtml()
    + (c.on ? `<div class="mrow tight"><button class="btn pri sm" data-m="bk-now"${BK.busy || !(P && P.connected()) ? ' disabled' : ''}>${ic('download', 13)} 立即备份</button><button class="btn sm" data-m="bk-list"${P && P.connected() ? '' : ' disabled'}>从备份恢复…</button><button class="btn sm" data-m="bk-test"${P && P.connected() && c.last ? '' : ' disabled'}>测试恢复</button><button class="btn sm" data-m="bk-copy"${P && P.connected() && c.last ? '' : ' disabled'}>保存副本…</button></div><div id="bk-files"></div>` : '')
    + (typeof planHtml === 'function' ? planHtml(c) : '')
    + `<details class="bk-limits"><summary>此功能的范围与限制</summary><ul class="hint">`
    + '<li>它仅在 OpenTick 运行时（或在浏览器标签页中打开时）运行。如果在预定时间 OpenTick 已关闭，下次打开后不久会创建一次备份。</li>'
    + '<li>自上次备份以来没有任何更改时，会跳过预定备份。“立即备份”始终会创建一个备份。</li>'
    + '<li>文件以 UTC 时间命名为 <code>opentick-backup-YYYY-MM-DD_HHMMSS.json</code>，因此可按时间排序。只会删除具有该名称的文件，且仅在保存了较新备份之后删除。</li>'
    + '<li>桌面应用：任意文件夹，包括同步应用维护的文件夹（Dropbox、OneDrive、网络驱动器）。如果驱动器未连接，不会写入任何内容，此页面会说明情况。</li>'
    + '<li>浏览器：仅限 Chrome、Edge 和其他 Chromium 浏览器，浏览器重启后可能会要求你再次允许访问文件夹。Firefox 和 Safari 无法执行此操作。</li>'
    + '<li>OpenTick 内部（所有设备，包括手机、平板、Firefox 和 Safari）：保存在应用自身的存储中。无需权限。卸载 OpenTick 或清除其数据后它不会保留，因此请同时使用“保存副本…”、文件夹或云端目标。</li>'
    + '<li>手机和平板：使用你选择的文件夹需要此版本没有的原生代码（Android 的文件夹访问、iOS 的安全范围书签），因此请使用 OpenTick 内部存储加云端或服务器目标，或使用“保存副本…”。</li>'
    + '<li>保存在此设备上的每个备份都会被读回并校验校验和，之后才算有效；大约每周一次，最新备份会被打开进行恢复测试。“测试恢复”可立即执行。两者都不会更改你的数据。</li>'
    + '<li>备份的保存位置、计划状态和任何错误都是此设备自身的设置。它们不会同步，也不在你的备份文件中。新设备在你于该设备上开启备份之前，绝不会开始备份。</li>'
    + '<li>这些与 OpenTick 在应用内保留的“恢复点”（数据与同步）不同，恢复点保留在此设备上。</li></ul></details></div>';
}
const backupSettingsHtml = () => `<h4 class="mh">自动备份</h4><p class="hint">将你的全部数据复制为文件，按计划保存，格式与“导出备份”相同。在你选择保存位置之前保持关闭。</p>${bkPanelHtml()}`;
BK.persisted = null; if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(v => { BK.persisted = !!v; }).catch(() => {});
// the sentence for a toast after a backup was made by hand
const bkDoneText = r => (r && r.ok ? (r.plan && r.plan.failed ? `备份已保存，但 ${r.plan.failed} of ${r.plan.total + 1} 个副本失败（设置 → 备份）` : r && r.plan && r.plan.ok ? `备份已保存到 ${r.plan.ok + 1} 个位置` : '备份已保存') : '备份失败：' + String((r && r.error) || '').slice(0, 100));
function bkPaint() { const el = typeof $ === 'function' ? $('#bkp') : null; if (el && el.outerHTML != null) { try { el.outerHTML = bkPanelHtml(); } catch (e) { /* the dialog was closed */ } } }
async function bkListFiles(m) {
  const box = $('#bk-files', m || document); if (!box) return; box.innerHTML = '<p class="hint">正在查找…</p>';
  try {
    const P = BK_DEST[bkCfg().dest], files = (await P.list()).filter(f => BK_RE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1)).slice(0, 12);
    box.innerHTML = files.length ? `<div class="snaps">${files.map(f => `<div class="snap"><span><b>${esc(bkWhen(backupNameTime(f.name)))}</b><small>${esc(f.name)}${/-encrypted\.json$/.test(f.name) ? ' · 已加密' : ''}</small></span><button data-m="bk-restore" data-name="${esc(f.name)}">恢复</button></div>`).join('')}</div>` : '<p class="hint">此处尚无备份。</p>';
  } catch (e) { box.innerHTML = `<p class="bk-err">${esc(String((e && e.message) || e).slice(0, 300))}</p>`; }
}
// a change in a select of the panel
function backupSettingsChange(el, m) {
  if (el.dataset && el.dataset.cl && typeof cloudChange === 'function') return cloudChange(el, m);
  if (el.dataset && el.dataset.bks && typeof bksChange === 'function') return bksChange(el, m);
  if (el.dataset && el.dataset.plan && typeof planChange === 'function') return planChange(el, m);
  const k = el.dataset && el.dataset.bk; if (!k) return false;
  if (k === 'freq' || k === 'keep') {
    S.settings.backup = backupNorm({ ...S.settings.backup, [k]: k === 'keep' ? +el.value : el.value }); save();
    const c = bkLocal(); if (c.on && k === 'freq') bkPut({ next: c.last ? c.last + bkEvery() : 0 }); // the next backup is one interval after the last one: a shorter interval brings it forward, a longer one pushes it back
    bkPaint(); return true;
  }
  if (k === 'dest') {
    const d = ['folder', 'app', 'gdrive', 'onedrive', 'dropbox', 'webdav', 's3'].includes(el.value) && BK_DEST[el.value] ? el.value : 'none';
    bkPut({ dest: d, on: d !== 'none', next: 0, err: '', errKind: '', fails: 0, warn: '' }); bkPaint();
    const P = BK_DEST[d]; if (P && (d === 'app' || !P.connected()) && (d !== 'folder' || backupSupport().ok)) bkConnect(P, d); else if (P && P.connected()) setTimeout(() => backupTick(), 300);
    return true;
  }
  return false;
}
async function bkConnect(P, d) {
  const extra = BK.adding === d; // an extra place of the plan: no backup of its own is made; the newest one is copied there
  try {
    const ok = await P.pick(true, { extra }); bkPaint();
    if (ok === 'form') return; // a server: the form is on the page now
    if (ok === 'pending') { toast('请在浏览器中完成登录。返回后 OpenTick 将继续。'); return; } // a cloud account: the sign-in completes elsewhere (cloudbk.js oaFinish)
    if (ok && extra) { const r = await planAdopt(d); toast(r); return; }
    if (ok) { toast('正在创建首次备份…'); const r = await backupRun({ manual: true }); toast(bkDoneText(r)); } else if (!P.connected() && !extra) { bkPut({ on: false, dest: 'none' }); bkPaint(); } }
  catch (e) { toast(String((e && e.message) || e).slice(0, 160)); bkPaint(); }
}
function backupSettingsAct(a, b, m) {
  if (!/^bk-/.test(a)) return false;
  if ((a === 'bk-connect' || a === 'bk-disconnect') && typeof cloudAct === 'function') return cloudAct(a, b, m);
  if (typeof bksAct === 'function' && bksAct(a, b, m)) return true;
  if (typeof planAct === 'function' && planAct(a, b, m)) return true;
  const c = bkCfg(), P = BK_DEST[c.dest];
  if (a === 'bk-pick') { const ed = bkEditing(), E = BK_DEST[ed]; if (E) { bkConnect(E, ed); return true; } }
  if (a === 'bk-now') { (async () => { const r = await backupRun({ manual: true }); toast(bkDoneText(r)); })(); return true; }
  if (a === 'bk-open') { BK_DEST.folder.reveal(c.file || '').then(ok => { if (!ok) toast('你的系统无法从此处打开该文件夹：' + (c.dir || c.dirName)); }).catch(() => toast('无法打开文件夹')); return true; }
  if (a === 'bk-forget' && P) { (async () => { if (await askConfirm('忘记此文件夹？在你重新选择文件夹之前，备份将停止。其中的文件会保留在原处。', '忘记')) { await P.forget(); bkPut({ on: false, dest: 'none', last: 0, next: 0, err: '', errKind: '', fp: '' }); bkPaint(); } })(); return true; }
  if (a === 'bk-list') { bkListFiles(m); return true; }
  if (a === 'bk-test') { (async () => { toast('正在测试最新备份…'); const r = await backupRestoreTest({}); toast(r.ok ? '最新备份可以恢复' : '恢复测试失败：' + r.msg.slice(0, 100)); })(); return true; }
  if (a === 'bk-copy' && P) { (async () => { try { const files = (await P.list()).filter(f => BK_RE.test(f.name)).sort((x, y) => (x.name < y.name ? 1 : -1)); if (!files.length) { toast('尚无备份'); return; } const text = await P.get(files[0]); if (await saveText(files[0].name, text, 'application/json')) toast('已保存最新备份的副本'); } catch (e) { toast('无法保存副本：' + String((e && e.message) || e).slice(0, 120)); } })(); return true; }
  if (a === 'bk-restore' && P) { (async () => { try { const it = (await P.list()).find(f => f.name === b.dataset.name) /* the listed item: a cloud service finds a file by its id, not its name */; if (!it) throw new Error('该备份已不存在'); const text = await P.get(it); closeModal(); await importData(text); } catch (e) { toast('无法打开该备份：' + String((e && e.message) || e).slice(0, 120)); } })(); return true; }
  return false;
}

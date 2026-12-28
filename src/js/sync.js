/* OpenTick sync.
   One JSON file (opentick.json) lives on the provider. Each sync = download it, MERGE it with local data
   (see mergeData in core.js: last-writer-wins per record + tombstones), then upload the result if it differs.
   Uploads are conditional (If-Match / If-None-Match), so if another device wrote in between we just re-merge.
   A provider is { label, read(cfg, rev), write(cfg, text, rev, isNew) }, so adding S3, Dropbox etc. means adding one object.
     read  → { status: 'ok'|'nochange'|'missing', text?, rev? }
     write → { rev } or { conflict: true }
   Device-local and never synced: the device's own settings (layout, services, bridge, update checks, e-ink and watch layouts, sounds, view state: PREF_SYNC in core.js is the allow-list
   of the preferences that DO sync), the History list, which reminders have fired here, and the credentials below. */
const SYNC_KEY = 'opentick.sync.v1', SYNC_FILE = 'opentick.json', SYNC_V = 9; // the newest schema this app reads. What it WRITES is syncSchemaFor(snapshot): 9 only when the data holds something a 0.10.0 app would lose or flatten (reference fields, slot bindings, links to custom sections), otherwise 8 — so an older app on the same account keeps working until the person actually uses the new things, and refuses (instead of damaging anything) afterwards. 9: adds record references and pack slots; 8: adds installed packs, pack permissions, pack activity, pack reminders and keyboard shortcuts; 7: adds contacts, custom sections and their entries (and task.contactIds, note.contactIds, teacher.contactId); 6: adds countdowns, saved time zones and boards (and task.kb, task.tz); 5: adds templates, repeat end dates and exceptions; 2: adds tag colours + timetable slots; 3: adds notes; 4: encrypted files + classes in the planner (older apps refuse the file instead of silently dropping or exposing anything)
const syncErr = msg => Object.assign(new Error(msg), { sync: true });

/* ---------- config (kept out of S so credentials never end up in backups or on the server) ---------- */
const syncDefaults = () => ({ provider: '', auto: true, device: uid(), rev: null, fp: null, last: 0, webdav: { url: '', folder: 'OpenTick', user: '', pass: '' }, file: { path: '', name: '' }, git: { base: 'https://api.github.com', repo: '', path: 'opentick.json', branch: '', token: '' }, s3: { endpoint: '', region: 'us-east-1', bucket: '', key: 'opentick.json', access: '', secret: '' } });
const SYNC_SEC = SYNC_KEY + '.sec';
let SYNC_SEC_OK = true; // false while the (encrypted) logins have not been read back yet: nothing may overwrite them
function loadSyncCfg() {
  try { SYNC_SEC_OK = !localStorage.getItem(SYNC_SEC); } catch (e) { SYNC_SEC_OK = true; }
  try {
    const c = JSON.parse(localStorage.getItem(SYNC_KEY)), d = syncDefaults();
    if (c && typeof c === 'object') return { ...d, ...c, webdav: { ...d.webdav, ...c.webdav }, file: { ...d.file, ...c.file }, git: { ...d.git, ...c.git }, s3: { ...d.s3, ...c.s3 } };
  } catch (e) { /* fall through */ }
  return syncDefaults();
}
/* The logins (WebDAV password, Git token, S3 secret) are the one secret in here. With device encryption on they are sealed into their own
   entry and blanked in the readable one; they come back at unlock. */
const syncSecrets = c => ({ webdav: { pass: c.webdav.pass }, git: { token: c.git.token }, s3: { secret: c.s3.secret } });
let secBusy = Promise.resolve();
const syncSecretsDrain = () => secBusy;
function syncSecretsStore() {
  const body = syncSecrets(Sync.cfg), any = body.webdav.pass || body.git.token || body.s3.secret;
  secBusy = secBusy.then(async () => { try { if (any) localStorage.setItem(SYNC_SEC, JSON.stringify(await vSeal(JSON.stringify(body), 'cred'))); else localStorage.removeItem(SYNC_SEC); } catch (e) { /* the readable entry is still right */ } });
}
async function syncSecretsLoad() {
  let raw = null; try { raw = localStorage.getItem(SYNC_SEC); } catch (e) { /* none */ }
  if (!raw) { SYNC_SEC_OK = true; return; }
  try { const b = JSON.parse(await vOpen(JSON.parse(raw), 'cred')), c = Sync.cfg; c.webdav.pass = (b.webdav || {}).pass || ''; c.git.token = (b.git || {}).token || ''; c.s3.secret = (b.s3 || {}).secret || ''; SYNC_SEC_OK = true; } catch (e) { /* stays locked: the logins are kept as they are */ }
}
function syncSecretsWipe() { const c = Sync.cfg; if (c && vaultOn()) { c.webdav.pass = ''; c.git.token = ''; c.s3.secret = ''; SYNC_SEC_OK = false; } }
const SYNC_OS = 'opentick.sync.logins', syncOsMarked = () => { try { return localStorage.getItem(SYNC_SEC) === '{"os":1}'; } catch (e) { return false; } };
const syncBlank = c => ({ ...c, webdav: { ...c.webdav, pass: '' }, git: { ...c.git, token: '' }, s3: { ...c.s3, secret: '' } });
// 0.12.0: where the OS has a secure store the logins live there (secret.js). They are moved only after the store returned them identical; until then (and when it does not answer) they stay as they were.
function syncSecretsToOs() {
  if (typeof secretOs !== 'function' || !secretOs() || vaultLocalOn() || !SYNC_SEC_OK) return;
  secBusy = secBusy.then(async () => {
    try {
      if (vaultLocalOn()) return; // the device passphrase was switched on meanwhile: the sealed entry is the one that counts
      const body = syncSecrets(Sync.cfg), any = body.webdav.pass || body.git.token || body.s3.secret;
      if (!any) { if (syncOsMarked()) { await secretDrop(SYNC_OS); localStorage.removeItem(SYNC_SEC); } return; }
      if (!(await secretPut(SYNC_OS, JSON.stringify(body)))) return;
      localStorage.setItem(SYNC_KEY, JSON.stringify(syncBlank(Sync.cfg))); localStorage.setItem(SYNC_SEC, '{"os":1}');
    } catch (e) { /* the readable entry is still right */ }
  });
}
async function syncOsLoad() {
  if (!syncOsMarked()) return; await secretInit(); if (!secretOs()) return;
  try { const b = JSON.parse(await secretGet(SYNC_OS)), c = Sync.cfg; c.webdav.pass = (b.webdav || {}).pass || ''; c.git.token = (b.git || {}).token || ''; c.s3.secret = (b.s3 || {}).secret || ''; SYNC_SEC_OK = true; } catch (e) { /* stays unread: nothing overwrites what the store has */ }
}
function saveSyncCfg() {
  if (Vault.locked) return;
  const c = Sync.cfg;
  try {
    if (vaultLocalOn()) { localStorage.setItem(SYNC_KEY, JSON.stringify(syncBlank(c))); if (SYNC_SEC_OK) { syncSecretsStore(); if (typeof secretOs === 'function' && secretOs()) secBusy = secBusy.then(() => secretDrop(SYNC_OS)); } } // (a login the OS store held before is removed there: it is sealed with the passphrase now)
    else if (SYNC_SEC_OK) { if (syncOsMarked() && typeof secretOs === 'function' && secretOs()) localStorage.setItem(SYNC_KEY, JSON.stringify(syncBlank(c))); else { localStorage.setItem(SYNC_KEY, JSON.stringify(c)); localStorage.removeItem(SYNC_SEC); } syncSecretsToOs(); }
  } catch (e) { /* ignore */ }
  if (typeof cloudSave === 'function') cloudSave(); // the cloud-backup sign-ins (cloudbk.js) are stored the same way, so they follow every change of the encryption setting
}

/* ---------- transport: Tauri's HTTP plugin (no CORS) on desktop/mobile, plain fetch on the web ---------- */
async function httpx(method, url, headers, body) {
  const T = TAURI(), native = !!(T && T.http && T.http.fetch);
  try { return await (native ? T.http.fetch : fetch)(url, { method, headers, body, cache: 'no-store' }); }
  catch (e) {
    throw syncErr(native ? `无法连接服务器（${(e && e.message) || e})`
      : '无法连接服务器：服务器可能离线、URL 可能错误，或服务器不允许浏览器（CORS）请求。桌面和移动应用不受 CORS 影响——请参阅 README。');
  }
}
const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const authFail = r => { if (r.status === 401 || r.status === 403) throw syncErr(`服务器拒绝了登录（${r.status}）——请检查用户名和（应用）密码`); };

/* ---------- provider: WebDAV (Nextcloud, ownCloud, Synology, Apache/nginx dav, Box, …) ---------- */
const dav = {
  label: 'WebDAV',
  where(c) {
    const base = c.url.trim().replace(/\/+$/, ''), segs = c.folder.split('/').map(x => x.trim()).filter(Boolean).map(encodeURIComponent);
    return { base, segs, file: [base, ...segs, SYNC_FILE].join('/') };
  },
  auth: c => (c.user || c.pass ? { Authorization: 'Basic ' + b64(c.user + ':' + c.pass) } : {}),
  async read(c, rev) {
    const h = dav.auth(c); if (rev) h['If-None-Match'] = rev;
    const r = await httpx('GET', dav.where(c).file, h);
    if (r.status === 304) return { status: 'nochange' };
    if (r.status === 404) return { status: 'missing' };
    authFail(r);
    if (!r.ok) throw syncErr(`服务器返回了 ${r.status} ${r.statusText || ''}`.trim());
    return { status: 'ok', text: await r.text(), rev: r.headers.get('etag') };
  },
  async write(c, text, rev, isNew) {
    const { base, segs, file } = dav.where(c), h = { ...dav.auth(c), 'Content-Type': 'application/json; charset=utf-8' };
    if (isNew) h['If-None-Match'] = '*'; else if (rev && !/^W\//.test(rev)) h['If-Match'] = rev; // weak etags can't be used with If-Match
    let r = await httpx('PUT', file, h, text);
    if (r.status === 404 || r.status === 409) { // folder missing: create each level, then retry once
      let p = base;
      for (const s of segs) { p += '/' + s; await httpx('MKCOL', p, dav.auth(c)); }
      r = await httpx('PUT', file, h, text);
    }
    if (r.status === 412) return { conflict: true };
    authFail(r);
    if (!r.ok) throw syncErr(`上传失败：服务器返回了 ${r.status} ${r.statusText || ''}`.trim());
    return { rev: r.headers.get('etag') };
  },
};

/* ---------- provider: a file in a folder another tool syncs (Syncthing, Dropbox, OneDrive, iCloud Drive, Nextcloud client, …) ---------- */
const idb = (mode, fn) => new Promise((res, rej) => {
  const o = indexedDB.open('opentick', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('kv');
  o.onerror = () => rej(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('kv', mode), r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); };
});
const fileSupported = () => { const T = TAURI(), mobile = /Android|iPhone|iPad/i.test(navigator.userAgent || ''); return !!(T && T.fs && T.dialog && !mobile) || (!T && !!window.showSaveFilePicker); };
async function filePerm(h) {
  const o = { mode: 'readwrite' };
  if ((await h.queryPermission(o)) === 'granted') return;
  try { if ((await h.requestPermission(o)) === 'granted') return; } catch (e) { /* needs a click */ }
  throw syncErr('需要使用同步文件的权限——请点击“立即同步”。');
}
async function fileRead(c) {
  const T = TAURI();
  let txt;
  if (T && T.fs) { try { txt = await T.fs.readTextFile(c.path); } catch (e) { if (/not found|no such file|os error 2|cannot find/i.test(String(e))) return null; throw syncErr('无法读取同步文件：' + e); } }
  else {
    const h = await idb('readonly', s => s.get('file-handle')); if (!h) throw syncErr('未选择同步文件');
    await filePerm(h);
    try { txt = await (await h.getFile()).text(); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
  }
  return txt.trim() ? txt : null; // a freshly created, empty file counts as "no data yet"
}
const filep = {
  label: '文件或已同步文件夹',
  async read(c, rev) {
    const txt = await fileRead(c); if (txt == null) return { status: 'missing' };
    const r = cyrb53(txt); return rev && r === rev ? { status: 'nochange' } : { status: 'ok', text: txt, rev: r };
  },
  async write(c, text, rev, isNew) {
    const cur = await fileRead(c), curRev = cur == null ? null : cyrb53(cur); // re-check right before writing
    if (isNew ? curRev !== null : rev && curRev !== rev) return { conflict: true };
    const T = TAURI();
    if (T && T.fs) await T.fs.writeTextFile(c.path, text);
    else { const h = await idb('readonly', s => s.get('file-handle')), w = await h.createWritable(); await w.write(text); await w.close(); }
    return { rev: cyrb53(text) };
  },
};
/* ---------- provider: a Git repository file (GitHub, GitHub Enterprise, Gitea, Forgejo, Codeberg) ----------
   Uses the "contents" API. The file's blob SHA is the revision, and a write that names an outdated SHA is refused, which is
   exactly the conditional write sync needs. Use a private repository that exists just for this; every sync that changes
   something is one commit. The token needs read and write access to that repository's contents. Files up to 1 MB. */
const bytesToB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const b64ToText = b => new TextDecoder().decode(Uint8Array.from(atob(String(b).replace(/\s/g, '')), c => c.charCodeAt(0)));
const gitp = {
  label: 'Git 仓库',
  url(c) {
    const base = c.base.trim().replace(/\/+$/, ''), path = c.path.split('/').map(x => x.trim()).filter(Boolean).map(encodeURIComponent).join('/');
    return `${base}/repos/${c.repo.trim().replace(/^\/+|\/+$/g, '')}/contents/${path}${c.branch.trim() ? '?ref=' + encodeURIComponent(c.branch.trim()) : ''}`;
  },
  headers: c => ({ Authorization: 'token ' + c.token.trim(), Accept: 'application/vnd.github+json' }),
  async read(c, rev) {
    const r = await httpx('GET', gitp.url(c), gitp.headers(c));
    if (r.status === 404) return { status: 'missing' }; // no file yet (a wrong repository name shows up on the first upload)
    authFail(r);
    if (!r.ok) throw syncErr(`服务器返回了 ${r.status} ${r.statusText || ''}`.trim());
    const j = await r.json();
    if (rev && j.sha === rev) return { status: 'nochange' };
    if (!j.content && j.size > 0) throw syncErr('同步文件大于 1 MB，contents API 无法读取');
    return { status: 'ok', text: b64ToText(j.content || ''), rev: j.sha };
  },
  async write(c, text, rev, isNew) {
    const body = { message: 'OpenTick sync', content: bytesToB64(new TextEncoder().encode(text)) };
    if (!isNew && rev) body.sha = rev; if (c.branch.trim()) body.branch = c.branch.trim();
    const r = await httpx('PUT', gitp.url(c).replace(/\?ref=.*$/, ''), { ...gitp.headers(c), 'Content-Type': 'application/json' }, JSON.stringify(body));
    if (r.status === 409 || r.status === 422) { const j = await r.json().catch(() => ({})); if (r.status === 409 || /sha|exist|conflict/i.test(j.message || '')) return { conflict: true }; throw syncErr('仓库拒绝了上传：' + (j.message || r.status)); }
    if (r.status === 404) throw syncErr('未找到仓库，或令牌无权向其写入');
    authFail(r);
    if (!r.ok) throw syncErr(`上传失败：服务器返回了 ${r.status} ${r.statusText || ''}`.trim());
    const j = await r.json(); return { rev: (j.content && j.content.sha) || null };
  },
};

/* ---------- provider: S3-compatible object storage (AWS S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO, …) ----------
   Requests are signed with AWS Signature V4 in the browser (Web Crypto). The ETag is the revision and writes are
   conditional (If-Match / If-None-Match). A browser needs CORS on the bucket (allow GET, PUT, the headers
   authorization, content-type, if-match, if-none-match, x-amz-*, and expose ETag); the desktop and mobile apps do not. */
const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const utf8 = s => (typeof s === 'string' ? new TextEncoder().encode(s) : s);
const sha256hex = async d => hexOf(await crypto.subtle.digest('SHA-256', utf8(d)));
async function hmac256(key, data) { const k = await crypto.subtle.importKey('raw', utf8(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await crypto.subtle.sign('HMAC', k, utf8(data))); }
// -> request headers including Authorization (pure apart from `date`, so it can be checked against AWS's published examples)
async function sigV4({ method, url, headers = {}, payloadHash, access, secret, region, service = 's3', date = new Date() }) {
  const u = new URL(url), amz = date.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = amz.slice(0, 8), h = {};
  for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = String(v).trim().replace(/\s+/g, ' ');
  h.host = u.host; h['x-amz-date'] = amz; h['x-amz-content-sha256'] = payloadHash;
  const names = Object.keys(h).sort(), signed = names.join(';'), query = [...u.searchParams].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const canonical = [method, u.pathname, query, names.map(n => n + ':' + h[n] + '\n').join(''), signed, payloadHash].join('\n'), scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, await sha256hex(canonical)].join('\n');
  let k = await hmac256('AWS4' + secret, day); for (const part of [region, service, 'aws4_request']) k = await hmac256(k, part);
  const sig = hexOf(await hmac256(k, toSign)), out = { ...headers, 'x-amz-date': amz, 'x-amz-content-sha256': payloadHash, Authorization: `AWS4-HMAC-SHA256 Credential=${access}/${scope},SignedHeaders=${signed},Signature=${sig}` };
  return out;
}
const s3p = {
  label: 'S3 兼容存储',
  url: c => `${c.endpoint.trim().replace(/\/+$/, '')}/${encodeURIComponent(c.bucket.trim())}/${c.key.split('/').map(encodeURIComponent).join('/')}`,
  async call(c, method, headers, body) {
    if (!(typeof crypto !== 'undefined' && crypto.subtle)) throw syncErr('此浏览器上下文无法对请求签名（Web Crypto 需要 https）。请使用桌面或移动应用，或通过 https 打开 OpenTick。');
    const url = s3p.url(c), h = await sigV4({ method, url, headers, payloadHash: await sha256hex(body == null ? '' : body), access: c.access.trim(), secret: c.secret.trim(), region: c.region.trim() || 'us-east-1' });
    return httpx(method, url, h, body);
  },
  async read(c, rev) {
    const r = await s3p.call(c, 'GET', rev ? { 'If-None-Match': rev } : {});
    if (r.status === 304) return { status: 'nochange' };
    if (r.status === 404) return { status: 'missing' };
    authFail(r);
    if (!r.ok) throw syncErr(`存储服务返回了 ${r.status} ${r.statusText || ''}`.trim());
    return { status: 'ok', text: await r.text(), rev: r.headers.get('etag') };
  },
  async write(c, text, rev, isNew) {
    const cond = isNew ? { 'If-None-Match': '*' } : rev ? { 'If-Match': rev } : {};
    let r = await s3p.call(c, 'PUT', { ...cond, 'Content-Type': 'application/json' }, text);
    if (r.status === 501 && Object.keys(cond).length) r = await s3p.call(c, 'PUT', { 'Content-Type': 'application/json' }, text); // a service without conditional writes: sync still merges before it writes
    if (r.status === 412 || r.status === 409) return { conflict: true };
    authFail(r);
    if (!r.ok) throw syncErr(`上传失败：存储服务返回了 ${r.status} ${r.statusText || ''}`.trim());
    return { rev: r.headers.get('etag') };
  },
};
const PROVIDERS = { webdav: dav, file: filep, git: gitp, s3: s3p };
const DAV_PRESETS = [['', '其他 WebDAV 服务器', ''], ['nextcloud', 'Nextcloud / ownCloud', 'https://YOUR-SERVER/remote.php/dav/files/USERNAME/'], ['box', 'Box', 'https://dav.box.com/dav'], ['pcloud', 'pCloud (EU)', 'https://ewebdav.pcloud.com'], ['pcloudus', 'pCloud (US)', 'https://webdav.pcloud.com'], ['koofr', 'Koofr', 'https://app.koofr.net/dav/Koofr'], ['yandex', 'Yandex Disk', 'https://webdav.yandex.com'], ['synology', 'Synology NAS', 'https://YOUR-NAS:5006/']];

/* ---------- automatic local backups: one snapshot a day, the last 7 kept in this browser's IndexedDB ----------
   With "Backups" encryption on, a copy is stored sealed: the data in one envelope and its little summary (task count, fingerprint) in
   another, so the list can be drawn without opening every copy. Older plain copies stay readable and are sealed when encryption is turned on. */
const SNAP_KEEP = 7;
async function snapKeys() { try { return ((await idb('readonly', s => s.getAllKeys())) || []).filter(k => /^snap:/.test(k)).sort(); } catch (e) { return []; } }
const snapSealOn = () => vaultScope('backup') && !!Vault.key;
// -> the record to store
async function snapPack(at, tag, tasks, fp, data) {
  if (snapSealOn()) return { at, tag: tag || '', enc: 1, m: await vSeal(JSON.stringify({ tasks, fp }), 'snapm'), d: await vSeal(data, 'snap') };
  return { at, tasks, fp, tag: tag || '', data };
}
// a stored record -> { at, tag, tasks, fp, sealed, data? } (`data` only when asked: it is the big part). A sealed copy this device cannot open says tasks = -1.
async function snapUnpack(v, withData) {
  if (!v) return null;
  if (!v.enc) return { at: v.at, tag: v.tag || '', tasks: v.tasks, fp: v.fp, data: withData ? v.data : undefined, sealed: false };
  const o = { at: v.at, tag: v.tag || '', tasks: -1, fp: '', sealed: true };
  try { const m = JSON.parse(await vOpen(v.m, 'snapm')); o.tasks = m.tasks; o.fp = m.fp; if (withData) o.data = await vOpen(v.d, 'snap'); } catch (e) { if (withData) throw e; }
  return o;
}
async function snapList() {
  const out = [];
  for (const k of await snapKeys()) { try { const v = await snapUnpack(await idb('readonly', s => s.get(k))); if (v) out.push({ key: k, at: v.at, tasks: v.tasks, fp: v.fp, tag: v.tag || '', sealed: v.sealed }); } catch (e) { /* skip */ } }
  return out.reverse();
}
// `tag` makes a separate restore point ("Before deleting everything") that the daily copy cannot overwrite; returns the key, or false
async function snapSave(force, tag) {
  if (typeof WIDGET !== 'undefined' && WIDGET) return false;
  if (Vault.locked || (vaultScope('backup') && !Vault.key)) return false; // nothing is backed up in the clear when it should be sealed
  try {
    flush(); const key = 'snap:' + todayStr() + (tag ? '~' + tag + '-' + Date.now().toString(36) : ''), fp = fingerprint(snapshot()), cur = tag ? null : await snapUnpack(await idb('readonly', s => s.get(key)));
    if (cur && cur.fp === fp && !force) return false;
    const rec = await snapPack(Date.now(), tag, S.tasks.filter(t => !t.deleted).length, fp, JSON.stringify({ ...S, history: [], activity: undefined }));
    await idb('readwrite', s => s.put(rec, key));
    const keys = await snapKeys(); for (const k of keys.slice(0, Math.max(0, keys.length - SNAP_KEEP))) await idb('readwrite', s => s.delete(k));
    return key;
  } catch (e) { return false; }
}
// bring one stored copy in line with the current settings (sealed or plain) and the current key; used when encryption is turned on, off or re-keyed
async function snapReseal(key) {
  const v = await idb('readonly', s => s.get(key)); if (!v) return;
  const want = snapSealOn();
  if (want === !!v.enc && (!want || (v.d && v.d.vid === Vault.cfg.id))) return;
  const u = await snapUnpack(v, true); if (!u || u.data == null) return;
  const rec = await snapPack(u.at, u.tag, u.tasks, u.fp, u.data);
  await idb('readwrite', s => s.put(rec, key));
}
async function snapRestore(key) {
  const v = await snapUnpack(await idb('readonly', s => s.get(key)), true); if (!v) throw new Error('该备份已不存在');
  await snapSave(true); replaceAll(JSON.parse(v.data)); histNote('import', '已恢复自动备份，备份时间为 ' + key.slice(5, 15), 'import'); save();
}
// the downloaded copy is a normal backup file: sealed (and openable with the passphrase anywhere) when Backups encryption is on
async function snapDownload(key) {
  const v = await snapUnpack(await idb('readonly', s => s.get(key)), true); if (!v) return;
  const sealed = snapSealOn(), text = sealed ? await vFile(v.data, 'backup', syncSchemaFor(JSON.parse(v.data))) : v.data;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = `opentick-backup-${key.slice(5).replace(/[^\w-]+/g, '-')}${sealed ? '-encrypted' : ''}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- engine ---------- */
const Sync = { cfg: loadSyncCfg(), state: 'off', msg: '', busy: false, queued: false, done: null, resolveDone: null, timer: 0, get on() { return !!(this.cfg.provider && PROVIDERS[this.cfg.provider]); } };
const ago = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? '刚刚' : m < 60 ? m + ' 分钟前' : m < 1440 ? Math.round(m / 60) + ' 小时前' : new Date(ts).toLocaleDateString(); };

// the schema a snapshot needs. 8 is what OpenTick 0.10.0 reads and writes; it would turn a reference field into plain text and drop slot bindings, then sync that damage to every device,
// so data that uses them is written as 9, which older versions refuse to read ("update this app") rather than rewrite.
function syncSchemaFor(snap) {
  const secs = (snap && snap.csections) || [], packs = (snap && snap.packs) || [];
  if (secs.some(s => (s.fields || []).some(f => f && f.type === 'reference'))) return 9;
  if (packs.some(r => r && ((r.slots && Object.keys(r.slots).length) || (r.perms && (r.perms.slots || []).length)))) return 9;
  if (((snap && snap.pkperms) || []).some(r => r && r.caps && Object.keys(r.caps).some(k => k.startsWith('slot:')))) return 9;
  if (((snap && snap.centries) || []).some(e => e && (e.links || []).some(l => l && l.t !== 'tasks' && l.t !== 'notes'))) return 9;
  if (((snap && snap.drawings) || []).length) return 9; // 0.11: a drawing is data an older app would drop when it next wrote the file
  return 8;
}
function buildPayload() {
  const snap = snapshot(), schema = syncSchemaFor(snap);
  return { snap, fp: fingerprint(snap), schema, text: JSON.stringify({ app: 'opentick', schema, device: Sync.cfg.device, at: Date.now(), ...snap }) };
}
function parsePayload(text) {
  let d; try { d = JSON.parse(text); } catch (e) { throw syncErr('远程文件不是有效的 JSON——已保持原样'); }
  if (!d || d.app !== 'opentick' || !Array.isArray(d.tasks) || !Array.isArray(d.lists)) throw syncErr('远程文件不是 OpenTick 同步文件——拒绝覆盖它');
  if ((d.schema || 1) > SYNC_V) throw syncErr('远程数据由更新版本的 OpenTick 写入——请更新此应用');
  d.pomo = d.pomo || []; d.tomb = d.tomb || {}; for (const c of COLL) d[c] = d[c] || [];
  return d;
}
/* ---------- encrypted sync ----------
   With "Sync" encryption on, the file on the server is { app, schema, enc, vault (the wrapped-key header), iv, ct }: only the header and the
   time are readable. Reading: an encrypted file is opened with the vault's key (a device that does not have the vault yet is asked for the
   passphrase and joins it). Writing: sealed whenever the vault says so, and always when the file there was already encrypted.
   A file that WAS encrypted and suddenly is not is refused (someone may have swapped it); turning encryption off here is the one exception. */
// -> { text (the plain sync JSON), enc, header }
async function openRemote(text, manual) {
  let d; try { d = JSON.parse(text); } catch (e) { throw syncErr('远程文件不是有效的 JSON——已保持原样'); }
  const c = Sync.cfg;
  if (d && d.app === 'opentick' && d.enc) {
    if (!vIsEnv(d)) throw syncErr('加密的云端文件已损坏——已保持原样');
    if ((d.schema || 1) > SYNC_V) throw syncErr('远程数据由更新版本的 OpenTick 写入——请更新此应用');
    if (!vaultAvail()) throw syncErr('云端副本已加密，但此浏览器无法解密（需要 https）。请使用应用，或通过 https 打开 OpenTick。');
    await syncKeyFor(d, manual);
    let plain; try { plain = await vOpen(d, 'sync'); } catch (e) { throw syncErr('无法解密云端副本——它已损坏，或属于另一个保险库。已保持原样。'); }
    c.encSeen = true;
    return { text: plain, enc: true, header: d.vault };
  }
  if (c.encSeen && !c.downgrade) {
    if (!(manual && typeof askConfirm === 'function' && await askConfirm('云端副本以前是加密的，现在不是了。如果你曾在另一台设备上关闭加密，那没问题。如果你没有，某个能访问你云存储的人可能已替换它。仍要使用吗？（它会与你的数据合并，并在此处重新加密封存。）', '使用它'))) throw syncErr('云端副本不再加密——拒绝使用它。请点击“立即同步”进行检查。');
    c.encSeen = false;
  }
  return { text, enc: false, header: null };
}
// make sure this device holds the key the cloud copy needs (it may adopt the vault, which can ask for the passphrase)
async function syncKeyFor(d, manual) {
  const id = d.vid;
  if (Vault.cfg && Vault.cfg.id === id) {
    if (!Vault.key && !(await vaultEnsureKey(!!manual))) throw syncErr('已锁定：请输入口令以同步');
    if (!Vault.cfg.scopes.sync && !Sync.cfg.downgrade) { Vault.cfg.scopes.sync = true; vaultSaveCfg(); } // the cloud copy is encrypted, so it stays that way
    vaultAdoptHeader(d.vault);
    return;
  }
  if (Sync.cfg.downgrade && Vault.keys.has(id)) return; // encryption was just turned off here: the key is still around to read the old copy once
  if (!manual) throw syncErr('云端副本使用此设备尚不知道的口令加密。请打开“设置 → 同步”，然后点击“保存并同步”。');
  if (!(typeof vaultJoinPrompt === 'function' && await vaultJoinPrompt(d.vault))) throw syncErr('云端副本已加密且未解锁');
}
// what is uploaded
const syncSealOn = () => vaultScope('sync');
const syncSealTag = () => (vaultScope('sync') && Vault.cfg ? 'e' + Vault.cfg.id + ':' + (Vault.cfg.hv || 1) : 'p');
async function sealPayload(out) { return syncSealOn() ? vFile(out.text, 'sync', out.schema || syncSchemaFor(out.snap)) : out.text; }
/* ---------- the safety copy made just before another device's changes are applied (Settings → Undo last merge) ---------- */
const PREMERGE = KEY + '.premerge';
function premergeSave() {
  const json = JSON.stringify(S);
  if (vaultLocalOn()) { vSeal(json, 'premerge').then(env => { try { localStorage.setItem(PREMERGE, JSON.stringify({ enc: 1, ...env })); } catch (e) { /* best effort */ } }).catch(() => {}); return; }
  try { localStorage.setItem(PREMERGE, json); } catch (e) { /* best effort */ }
}
async function premergeLoad() {
  let raw = null; try { raw = localStorage.getItem(PREMERGE); } catch (e) { /* none */ }
  if (!raw) return null;
  try { const o = JSON.parse(raw); return o && o.enc === 1 && o.iv && o.ct ? await vOpen(o, 'premerge') : raw; } catch (e) { return null; }
}
async function premergeReseal() {
  const txt = await premergeLoad(); if (txt == null) return;
  try { if (vaultLocalOn()) localStorage.setItem(PREMERGE, JSON.stringify({ enc: 1, ...(await vSeal(txt, 'premerge')) })); else localStorage.setItem(PREMERGE, txt); } catch (e) { /* best effort */ }
}
function setSync(state, msg = '') { Sync.state = state; Sync.msg = msg; paintSync(); }
function scheduleSync(ms) { clearTimeout(Sync.timer); if (Sync.on && Sync.cfg.auto) Sync.timer = setTimeout(() => syncNow(), ms); }

async function syncNow(manual) {
  if (!Sync.on) return;
  if (Vault.locked) { if (manual) toast('已锁定：请解锁 OpenTick 以同步'); return; }
  if (Sync.busy) {
    Sync.queued = true;
    if (Sync.done) await Sync.done;
    return;
  }
  clearTimeout(Sync.timer);
  Sync.done = new Promise(resolve => { Sync.resolveDone = resolve; });
  Sync.busy = true; setSync('busy');
  const c = Sync.cfg, P = PROVIDERS[c.provider], pc = c[c.provider], t0 = Date.now();
  let changed = false;
  logD('sync', '同步已开始', { provider: c.provider, manual: !!manual, encrypted: !!vaultScope('sync') });
  try {
    // sealed sync needs the key before anything is read or written; nothing is ever uploaded readable by mistake
    if (vaultScope('sync') && !Vault.key && !(await vaultEnsureKey(!!manual))) throw syncErr('已锁定：请输入口令以同步');
    for (let n = 0; ; n++) {
      if (n >= 4) { if (typeof nfEmit === 'function') nfEmit('sync-conflict', { key: 'cas' }); throw syncErr('服务器上的内容不断变化——稍后将重试'); }
      flush();
      const r = await P.read(pc, c.rev);
      flush(); // anything typed while we were waiting on the network is stamped before we merge
      let pushRev = c.rev;
      if (r.status === 'ok') {
        const rm = await openRemote(r.text, manual), remote = parsePayload(rm.text), local = snapshot(), merged = mergeData(local, remote);
        if (fingerprint(merged) !== fingerprint(local)) { premergeSave(); applyMerged(merged); changed = true; logI('sync', '已收到来自另一台设备的更改', { attempt: n + 1, remoteEncrypted: !!rm.enc }); }
        const sameForm = rm.enc ? vaultScope('sync') && Vault.cfg && (rm.header.hv || 1) === (Vault.cfg.hv || 1) : !vaultScope('sync');
        if (fingerprint(merged) === fingerprint(remote) && sameForm) { c.rev = r.rev; c.fp = fingerprint(merged); c.seal = syncSealTag(); break; } // already identical, nothing to upload
        pushRev = r.rev;
      } else if (r.status === 'nochange' && c.fp === fingerprint(snapshot()) && (c.seal || 'p') === syncSealTag()) break; // nobody changed anything
      const out = buildPayload();
      const w = await P.write(pc, await sealPayload(out), pushRev, r.status === 'missing');
      if (w.conflict) { logD('sync', '其他人先写入了内容：正在重新读取并合并', { attempt: n + 1 }); continue; } // loop re-reads and re-merges
      c.rev = w.rev || null; c.fp = out.fp; c.seal = syncSealTag(); c.encSeen = vaultScope('sync'); if (!vaultScope('sync')) c.downgrade = false; break;
    }
    c.last = Date.now(); saveSyncCfg(); setSync('ok');
    logI('sync', '同步已完成', { provider: c.provider, changed, ms: Date.now() - t0 });
    if (changed) afterRemote();
    if (manual) toast(changed ? '已同步——已收到来自另一台设备的更改' : '已同步');
  } catch (e) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const msg = e && e.sync ? e.message : e && e.vault ? e.message : '同步失败：' + ((e && e.message) || e);
    setSync(offline ? 'offline' : 'error', msg);
    if (!offline && typeof nfEmit === 'function') nfEmit('sync-failed', { key: String(msg).slice(0, 40), detail: String(msg).slice(0, 140) });
    (offline || (e && (e.sync || e.vault)) ? logW : logE)('sync', offline ? '已跳过同步：离线' : '同步已停止', { provider: c.provider, manual: !!manual, reason: offline ? '' : e && (e.sync || e.vault) ? e.message : '', err: offline || (e && (e.sync || e.vault)) ? null : e, ms: Date.now() - t0 });
    if (manual) toast(msg);
    if (!offline && !(e && (e.sync || e.vault) && /rejected the login|refusing|Locked|not unlocked|passphrase this device/.test(e.message))) scheduleSync(60000);
  } finally {
    Sync.busy = false;
    const resolveDone = Sync.resolveDone;
    Sync.done = null;
    Sync.resolveDone = null;
    if (resolveDone) resolveDone();
    if (Sync.queued) { Sync.queued = false; scheduleSync(500); }
  }
}
// refresh the UI after remote data arrived, but never yank the screen out from under someone who is typing
function afterRemote() {
  if (U.sel && !getT(U.sel)) U.sel = null;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest && a.closest('#main,#detail')) {
    // typing in a field: update the open note / task text in place (otherwise it stays an old version, and the next keystroke would save that over the new one)
    if (typeof liveRefresh === 'function' && liveRefresh(a)) { if (typeof taskExpandLive === 'function') taskExpandLive(); return; }
    if (document.activeElement === a) { setTimeout(afterRemote, 1500); return; } // (when what they were typing in is gone, it let go of the focus: redraw now)
  }
  if (typeof U.noteSel !== 'undefined' && U.noteSel && !noteById(U.noteSel)) U.noteSel = null;
  refresh(); if (typeof noteLive === 'function') noteLive(); if (typeof taskExpandLive === 'function') taskExpandLive();
}
function startSync() {
  if (typeof WIDGET !== 'undefined' && WIDGET) return;
  hooks.change = () => scheduleSync(5000); // 5 s after the last local edit
  // every 3 minutes, and every 45 seconds while a note is open (so an edit made on another device shows up while you read the note)
  setInterval(() => { if (Sync.cfg.auto && !document.hidden && Date.now() - (Sync.cfg.last || 0) >= (U.page === 'notes' && U.noteSel ? 45000 : 180000) - 2000) syncNow(); }, 15000);
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Sync.cfg.auto && Date.now() - Sync.cfg.last > 30000) syncNow(); });
  if (Sync.on && Sync.cfg.auto) setTimeout(() => syncNow(), 600);
}

/* ---------- status badge (sidebar) ---------- */
function syncStatusText() {
  const s = Sync.state, last = Sync.cfg.last ? ` · 上次同步 ${ago(Sync.cfg.last)}` : '', lock = vaultScope('sync') ? ' · 已加密' : '';
  if (!Sync.on) return '未连接';
  if (s === 'busy') return '正在同步…';
  if (s === 'error' || s === 'offline') return `<span class="bad">${esc(Sync.msg || '离线')}</span>${last}`;
  return (Sync.cfg.last ? '已是最新' : '已连接') + last + lock;
}
/* the little padlock on the cloud: shown whenever encryption is on (closed = unlocked and working, open = the key is missing, so sync is paused) */
const encMark = () => (vaultOn() ? `<i class="encb${Vault.key ? '' : ' warn'}" aria-hidden="true">${ic(Vault.key ? 'lock' : 'unlock', 10)}</i>` : '');
const encTip = () => (!vaultOn() ? '' : !Vault.key ? ' · 加密已开启但已锁定' : vaultScope('sync') ? ' · 端到端加密' : vaultScope('local') ? ' · 已在此设备上加密' : ' · 加密已开启');
function syncBadge() {
  if (!Sync.on) return '';
  const s = Sync.state, tip = (s === 'busy' ? '正在同步…' : s === 'error' || s === 'offline' ? Sync.msg || '离线' : Sync.cfg.last ? '已同步 ' + ago(Sync.cfg.last) : '同步') + encTip();
  return `<button class="ib sync ${s}${vaultOn() ? ' enc' : ''}" id="syncb" data-act="syncnow" title="${esc(tip)}" aria-label="立即同步${esc(encTip())}">${ic(s === 'error' || s === 'offline' ? 'cloud-off' : s === 'busy' ? 'refresh' : 'cloud', 18)}${encMark()}</button>`;
}
function paintSync() {
  const b = $('#syncb'); if (b && b.outerHTML !== undefined) b.outerHTML = syncBadge();
  if (typeof paintDock === 'function') paintDock();
  const m = $('#sy-status'); if (m) m.innerHTML = syncStatusText();
  if (typeof watchOn === 'function' && watchOn() && WT.page === 'more') watchRender(); // the watch's More page shows the sync state
}

/* ---------- connect / disconnect / pick file ---------- */
async function connectSync(d) {
  const c = Sync.cfg;
  if (!d.provider) return disconnectSync();
  if (d.provider === 'webdav') {
    d.webdav.url = d.webdav.url.trim();
    if (!/^https?:\/\/\S+$/i.test(d.webdav.url)) { toast('请输入完整的服务器地址，以 https:// 开头'); return false; }
  }
  if (d.provider === 'file' && !d.file.path && !d.file.name) { toast('请先选择文件'); return false; }
  if (d.provider === 'git') {
    d.git.base = d.git.base.trim() || 'https://api.github.com';
    if (!/^[\w.-]+\/[\w.-]+$/.test(d.git.repo.trim())) { toast('请以 owner/name 格式输入仓库'); return false; }
    if (!d.git.token.trim()) { toast('请粘贴可向仓库写入的访问令牌'); return false; }
    if (!d.git.path.trim()) d.git.path = 'opentick.json';
  }
  if (d.provider === 's3') {
    if (!/^https?:\/\/\S+$/i.test(d.s3.endpoint.trim())) { toast('请输入服务终端节点，以 https:// 开头'); return false; }
    if (!d.s3.bucket.trim() || !d.s3.access.trim() || !d.s3.secret.trim()) { toast('存储桶、访问密钥和秘密密钥均为必填'); return false; }
    if (!d.s3.key.trim()) d.s3.key = 'opentick.json';
  }
  Object.assign(c, { provider: d.provider, auto: d.auto, webdav: d.webdav, file: d.file, git: d.git, s3: d.s3, rev: null, fp: null, encSeen: false, downgrade: false, seal: '' });
  saveSyncCfg(); setSync('busy'); renderSide();
  await syncNow(true);
  return true;
}
function disconnectSync() {
  const c = Sync.cfg; c.provider = ''; c.rev = c.fp = null; c.encSeen = c.downgrade = false; c.seal = ''; c.webdav.pass = ''; c.git.token = ''; c.s3.secret = '';
  saveSyncCfg(); clearTimeout(Sync.timer); setSync('off'); renderSide();
  return true;
}
async function pickSyncFile(d) {
  const T = TAURI(), i = await askMenu('同步文件', [{ label: '使用现有文件' }, { label: '创建新文件' }]);
  if (i == null) return;
  const types = [{ description: 'JSON', accept: { 'application/json': ['.json'] } }];
  try {
    if (T && T.fs) {
      const filters = [{ name: 'JSON', extensions: ['json'] }];
      const p = pathOf(i === 0 ? await T.dialog.open({ multiple: false, filters }) : await T.dialog.save({ defaultPath: 'opentick-sync.json', filters }));
      if (p) d.file = { path: p, name: p.split(/[\\/]/).pop() };
    } else {
      const h = i === 0 ? (await window.showOpenFilePicker({ types }))[0] : await window.showSaveFilePicker({ suggestedName: 'opentick-sync.json', types });
      await idb('readwrite', s => s.put(h, 'file-handle'));
      d.file = { path: '', name: h.name };
    }
  } catch (e) { if (e.name !== 'AbortError') toast('无法选择文件：' + (e.message || e)); }
}
async function undoMerge() {
  const raw = await premergeLoad();
  if (!raw) { toast('没有可撤销的内容'); return; }
  if (!await askConfirm('将你的数据恢复到上次同步引入更改之前的状态？此后在此设备上所做的较新更改将丢失，其他设备也会更新为一致状态。', '撤销')) return;
  replaceAll(JSON.parse(raw)); histNote('import', '已恢复上次同步之前的数据', 'import'); save(); U.sel = null; render(); toast('已恢复'); syncNow();
}

/* ---------- dialog ---------- */
const syncFormGit = fld => fld('仓库（owner/name）', 'git.repo', 'text', 'me/opentick-data') + fld('访问令牌', 'git.token', 'password', 'ghp_… 或 Gitea 令牌') + fld('仓库中的文件', 'git.path', 'text', 'opentick.json') + fld('分支（留空 = 默认分支）', 'git.branch', 'text', 'main') + fld('API 地址', 'git.base', 'url', 'https://api.github.com')
  + '<p class="hint">请使用为此专门创建的私有仓库。GitHub：使用对该仓库具有“Contents：读取和写入”权限的细粒度令牌。Gitea / Forgejo / Codeberg：将 API 地址设为 https://your-host/api/v1。令牌保留在此设备上；每次产生更改的同步都会生成一次提交。</p>';
const syncFormS3 = fld => fld('终端节点', 's3.endpoint', 'url', 'https://s3.us-east-1.amazonaws.com') + fld('区域', 's3.region', 'text', 'us-east-1（R2 使用 auto）') + fld('存储桶', 's3.bucket') + fld('对象名称', 's3.key', 'text', 'opentick.json') + fld('访问密钥 ID', 's3.access') + fld('秘密访问密钥', 's3.secret', 'password')
  + `<p class="hint">适用于 AWS S3、Cloudflare R2（终端节点 https://ACCOUNT.r2.cloudflarestorage.com，区域 auto）、Backblaze B2、Wasabi 和 MinIO。请使用仅限于此存储桶的密钥。秘密密钥保留在此设备上。${TAURI() && TAURI().http ? '' : ' 在浏览器中，存储桶需要 CORS 规则（允许 GET 和 PUT，公开 ETag）；桌面和移动应用不需要。'}</p>`;
function openSync() {
  const c = Sync.cfg, d = { provider: c.provider, auto: c.auto, webdav: { ...c.webdav }, file: { ...c.file }, git: { ...c.git }, s3: { ...c.s3 }, preset: '' };
  const fld = (label, key, type = 'text', ph = '') => `<label>${label}<input type="${type}" data-sy="${key}" value="${esc(key.split('.').reduce((o, k) => o[k], d))}" placeholder="${esc(ph)}" autocomplete="${type === 'password' ? 'new-password' : 'off'}" spellcheck="false" autocapitalize="off"></label>`;
  const draw = () => {
    const web = !(TAURI() && TAURI().http);
    const body = d.provider === 'git' ? syncFormGit(fld) : d.provider === 's3' ? syncFormS3(fld) : d.provider === 'webdav'
      ? `<label>服务<select data-sy="preset">${DAV_PRESETS.map(([k, n]) => `<option value="${k}"${d.preset === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` + fld('服务器地址', 'webdav.url', 'url', 'https://cloud.example.com/remote.php/dav/files/me/') + fld('文件夹', 'webdav.folder', 'text', 'OpenTick') + fld('用户名', 'webdav.user') + fld('密码（请使用应用密码）', 'webdav.pass', 'password')
        + `<p class="hint">适用于 Nextcloud、ownCloud、Synology、Apache/nginx WebDAV 等。密码仅存储在此设备上。${web ? ' 在浏览器中，服务器必须允许 CORS（见 README）；桌面和移动应用不需要。' : ''}</p>`
      : d.provider === 'file'
        ? `<label>文件<div class="filerow"><span>${esc(d.file.path || d.file.name || '未选择')}</span><button data-m="pickfile">选择…</button></div></label><p class="hint">请选择位于 Syncthing、Dropbox、OneDrive、iCloud Drive 或 Nextcloud 客户端已保持同步的文件夹中的文件。</p>`
        : '<p class="hint">同步使你的任务、清单、标签颜色、课程表、习惯和专注历史记录在所有设备上保持一致。在不同设备上所做的更改会被合并；对任务的最新编辑优先。</p>';
    openModal(`<h3>同步</h3><div class="form one"><label>服务提供方<select data-sy="provider">${opts([['', '关闭'], ['webdav', 'WebDAV（Nextcloud、Box、pCloud…）'], ['git', 'Git 仓库（GitHub、Gitea…）'], ['s3', 'S3 存储（AWS、R2、B2、MinIO…）'], ...(fileSupported() ? [['file', '文件或已同步文件夹']] : [])], d.provider)}</select></label>${body}
${d.provider ? `<label class="inl"><input type="checkbox" data-sy="auto"${d.auto ? ' checked' : ''}> 自动同步</label>` : ''}</div>
<p class="hint" id="sy-status">${syncStatusText()}</p>
<div class="mrow"><button class="pri" data-m="save">${d.provider ? '保存并同步' : '保存'}</button>${Sync.on ? '<button data-m="now">立即同步</button><button data-m="undo">撤销上次合并</button><button class="danger" data-m="off">断开连接</button>' : ''}</div>
<div class="mact"><button data-m="close">关闭</button></div>`, m => {
      const upd = e => {
        const el = e.target, k = el.dataset.sy; if (!k) return;
        if (k === 'provider') { d.provider = el.value; draw(); }
        else if (k === 'preset') { d.preset = el.value; const pr = DAV_PRESETS.find(x => x[0] === el.value); if (pr && pr[2]) d.webdav.url = pr[2]; draw(); }
        else if (k === 'auto') d.auto = el.checked;
        else { const [g, f] = k.split('.'); d[g][f] = el.value; }
      };
      m.oninput = e => { if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') upd(e); };
      m.onchange = upd;
      m.onclick = async e => {
        const b = e.target.closest('[data-m]');
        if (!b) { if (e.target.classList.contains('mback')) closeModal(); return; }
        const a = b.dataset.m;
        if (a === 'close') closeModal();
        else if (a === 'pickfile') { await pickSyncFile(d); draw(); }
        else if (a === 'save') { if (await connectSync(d)) { if (!d.provider) closeModal(); else draw(); } }
        else if (a === 'now') syncNow(true);
        else if (a === 'undo') { closeModal(); undoMerge(); }
        else if (a === 'off') { disconnectSync(); closeModal(); toast('同步已关闭'); }
      };
    }, 'wide');
  };
  draw();
}

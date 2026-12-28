/* OpenTick cloud backups (0.10.1): Google Drive, OneDrive and Dropbox as destinations of the automatic backups (backup.js). Each is a small provider with the same
   shape as the folder: connected / ready / put / list / get / del / forget. The engine (schedule, retention, atomic naming, the encryption guard) is shared.

   What this is, and is not:
   • The backup is ENCRYPTED ON THIS DEVICE BEFORE IT IS UPLOADED (backup.js seals it exactly like an exported file). The provider 存储的是它无法读取的文件。 If
     Backups encryption is off, the file would be readable by the provider, so nothing is uploaded until you tick "Upload unencrypted backups" for that account.
   • Sign-in is OAuth 2.0 with PKCE (S256) and a random `state`, in your own browser. OpenTick never sees your password. No secret is built into the app: a client
     ID is a public identifier (set when the app is built, or pasted by you under "Use your own app registration"). Google still asks for a client secret on the token
     call even with PKCE, which it says is not confidential: if you use Google you paste yours; none is shipped.
   • Permission is the narrowest each service has: Google "drive.file" (only files OpenTick made), OneDrive "approot" (one app folder), Dropbox "app folder".
     OpenTick cannot see the rest of your cloud storage. Disconnect revokes the access where the service allows it, and deletes the tokens here.
   • Tokens live outside your data: localStorage 'opentick.cloud.v1' (names only) and 'opentick.cloud.v1.sec' (tokens, sealed with the device passphrase when device
     encryption is on, like the sync logins). They are not in S, not in an export, not in the sync file, and nothing a pack can call reaches them.
   • Interruption-safe: every service makes an uploaded file appear only when the whole file arrived (single upload / upload session), a refresh is single-flight,
     a half-finished sign-in expires after 10 minutes, and a lost connection is reported with a Reconnect button, never retried forever.
   Not verified here: a live sign-in with each service (that needs a registered client ID). The protocol, the requests and the failure handling are tested against
   local mock servers (test/cloudbk.mjs). docs/CLOUD-BACKUPS.md says how to register the client IDs. */
const CLOUD_KEY = 'opentick.cloud.v1', CLOUD_SEC = CLOUD_KEY + '.sec', CLOUD_PEND = 'opentick.cloud.pending';
const CL = { cfg: null, tok: {}, secOk: true, refreshing: {}, busy: {} };
const CL_P = {
  gdrive: { label: 'Google Drive', service: 'Google', auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', scope: 'https://www.googleapis.com/auth/drive.file', authExtra: { access_type: 'offline', prompt: 'consent' }, secret: true, scheme: false, api: 'https://www.googleapis.com', where: '你的 Drive 中名为“OpenTick backups”的文件夹（OpenTick 只能看到它创建的文件）' },
  onedrive: { label: 'OneDrive', service: 'Microsoft', auth: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token', scope: 'Files.ReadWrite.AppFolder offline_access', authExtra: {}, secret: false, scheme: true, api: 'https://graph.microsoft.com/v1.0', where: '你的 OneDrive 中的应用文件夹“Apps/OpenTick”（OpenTick 只能看到该文件夹）' },
  /* 0.12.0 calendars (calint.js) use the same sign-in, token storage, renewal and revocation as the three storage services above. They are NOT backup destinations (cal: true).
     They share the app registration of the same company (Google Drive's client ID and secret; OneDrive's client ID), so there is nothing more to register; the account must have the Calendar API / Calendars permission switched on. */
  gcal: { cal: true, shareWith: 'gdrive', label: 'Google 日历', service: 'Google', auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', scope: 'https://www.googleapis.com/auth/calendar.app.created', authExtra: { access_type: 'offline', prompt: 'consent' }, secret: true, scheme: false, api: 'https://www.googleapis.com/calendar/v3' },
  mscal: { cal: true, shareWith: 'onedrive', label: 'Microsoft 日历', service: 'Microsoft', auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', scope: 'Calendars.Read offline_access', authExtra: {}, secret: false, scheme: true, api: 'https://graph.microsoft.com/v1.0' },
  dropbox: { label: 'Dropbox', service: 'Dropbox', auth: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token', revoke: 'https://api.dropboxapi.com/2/auth/token/revoke', scope: 'files.content.write files.content.read', authExtra: { token_access_type: 'offline' }, secret: false, scheme: true, api: 'https://api.dropboxapi.com', content: 'https://content.dropboxapi.com', where: '你的 Dropbox 中的应用文件夹“Apps/OpenTick”（OpenTick 只能看到该文件夹）' },
};
const clErr = (kind, msg) => bkErr(kind, msg);

/* ---------- this device's accounts: names in one entry, tokens in a sealed one ---------- */
function clCfgLoad() { try { const o = JSON.parse(localStorage.getItem(CLOUD_KEY)); CL.cfg = o && typeof o === 'object' ? o : {}; } catch (e) { CL.cfg = {}; } for (const id of Object.keys(CL_P)) { const c = CL.cfg[id] && typeof CL.cfg[id] === 'object' ? CL.cfg[id] : {}; CL.cfg[id] = { cid: /^[\w.~:@/-]{6,200}$/.test(c.cid || '') ? c.cid : '', acct: typeof c.acct === 'string' ? c.acct.slice(0, 120) : '', folder: typeof c.folder === 'string' ? c.folder.slice(0, 200) : '', on: c.on === true }; } return CL.cfg; }
const clCfg = id => (CL.cfg || clCfgLoad())[id] || {};
function clSecLoadPlain() { try { const raw = localStorage.getItem(CLOUD_SEC); if (!raw) { CL.secOk = true; return; } const o = JSON.parse(raw); if (o && o.plain && typeof o.plain === 'object') { CL.tok = o.plain; CL.secOk = true; } else CL.secOk = false; /* sealed: wait for the key */ } catch (e) { CL.secOk = true; } }
const CL_OS = 'opentick.cloud.tokens', clOsMarked = () => { try { return localStorage.getItem(CLOUD_SEC) === '{"os":1}'; } catch (e) { return false; } };
async function cloudSecretsLoad() { // after the key is back (vaultAdoptKey), or after the OS store answered
  let raw = null; try { raw = localStorage.getItem(CLOUD_SEC); } catch (e) { /* none */ }
  if (!raw) { CL.secOk = true; return; }
  if (raw === '{"os":1}') { await secretInit(); if (!secretOs()) return; try { CL.tok = JSON.parse(await secretGet(CL_OS)) || {}; CL.secOk = true; } catch (e) { /* stays unread: nothing overwrites what the store has */ } return; }
  try { const o = JSON.parse(raw); CL.tok = o.plain && typeof o.plain === 'object' ? o.plain : JSON.parse(await vOpen(o, 'cred')); CL.secOk = true; } catch (e) { /* stays unread: the stored tokens are not overwritten */ }
}
let clSecBusy = Promise.resolve();
const cloudDrain = () => clSecBusy; // (a test, or a caller that must know the sealed write has landed)
// the one writer, called from saveSyncCfg() so every vault change that re-seals the sync logins re-seals these as well
function cloudSave() {
  if (!CL.cfg || Vault.locked) return;
  try {
    localStorage.setItem(CLOUD_KEY, JSON.stringify(CL.cfg));
    if (!CL.secOk) return; // sealed tokens not read back yet: never overwrite them
    const body = JSON.stringify(CL.tok), any = Object.keys(CL.tok).length > 0;
    if (!any) { localStorage.removeItem(CLOUD_SEC); return; }
    if (vaultLocalOn()) { clSecBusy = clSecBusy.then(async () => { try { localStorage.setItem(CLOUD_SEC, JSON.stringify(await vSeal(body, 'cred'))); if (typeof secretOs === 'function' && secretOs()) await secretDrop(CL_OS); } catch (e) { /* the previous entry is still right */ } }); }
    else if (clOsMarked() && typeof secretOs === 'function' && secretOs()) clSecBusy = clSecBusy.then(async () => { if (!(await secretPut(CL_OS, body))) localStorage.setItem(CLOUD_SEC, JSON.stringify({ plain: CL.tok })); }); // (the store did not answer: keep them where they can be read)
    else { localStorage.setItem(CLOUD_SEC, JSON.stringify({ plain: CL.tok })); if (typeof secretOs === 'function' && secretOs()) clSecBusy = clSecBusy.then(async () => { try { if (!vaultLocalOn() && await secretPut(CL_OS, body)) localStorage.setItem(CLOUD_SEC, '{"os":1}'); } catch (e) { /* stays where it was */ } }); } // 0.12.0: moved to the OS store once it holds them identical
  } catch (e) { /* storage full: the next save tries again */ }
}
const clWipeAll = () => { CL.tok = {}; CL.cfg = null; if (typeof secretDrop === 'function') secretDrop(CL_OS); try { localStorage.removeItem(CLOUD_KEY); localStorage.removeItem(CLOUD_SEC); localStorage.removeItem(CLOUD_PEND); } catch (e) { /* none */ } };
clCfgLoad(); clSecLoadPlain();

/* ---------- what each platform can do ---------- */
const clClientId = id => (clCfg(id).cid || ((typeof OTMETA !== 'undefined' && OTMETA.oauth) || {})[id] || (CL_P[id] && CL_P[id].shareWith ? clClientId(CL_P[id].shareWith) : ''));
const clSecret = id => (CL.tok[id] && CL.tok[id].secret) || (CL_P[id] && CL_P[id].shareWith && CL.tok[CL_P[id].shareWith] && CL.tok[CL_P[id].shareWith].secret) || '';
function clRedirect(id) {
  const P = CL_P[id], T = TAURI(), L = typeof location !== 'undefined' ? location : null;
  if (!T && L && /^https?:$/.test(L.protocol)) return L.origin + L.pathname; // the page itself: it finishes the sign-in when the service sends the browser back
  if (T && P.scheme) return 'opentick://oauth/' + id; // the app's own link scheme (registered on this computer while an account is connected)
  return '';
}
function clSupport(id) {
  const P = CL_P[id];
  if (typeof crypto === 'undefined' || !crypto.subtle || (typeof isSecureContext !== 'undefined' && isSecureContext === false)) return { ok: false, why: '登录需要 https 或 OpenTick 应用。' };
  if (!clRedirect(id)) return { ok: false, why: TAURI() ? `${P.service} 只允许网站以这种方式登录，因此 ${P.label} 可在 OpenTick 网页版中使用。在应用中，请选择 Dropbox 或 OneDrive，或选择文件夹。` : '登录需要 OpenTick 应用，或从网络地址（https）打开的 OpenTick，而不是从磁盘文件打开。' };
  if (!clClientId(id)) return { ok: false, setup: true, why: P.cal ? `日历登录使用“备份”中的 ${P.service} 应用注册（${CL_P[P.shareWith].label}）。此版本没有应用注册：请注册你自己的（docs/CLOUD-BACKUPS.md），在“备份 → ${CL_P[P.shareWith].label} → “使用你自己的应用注册”下粘贴其客户端 ID，并为其开启 Calendar API / 日历权限。` : `此版本的 OpenTick 没有注册 ${P.service} 应用。你可以注册自己的（免费），并在下方粘贴其客户端 ID；docs/CLOUD-BACKUPS.md 说明了方法。` };
  return { ok: true };
}
// whether the system should send opentick:// links to this app (desktop: the scheme is only registered while it is needed)
function clSchemeWanted() { try { if (Object.keys(CL_P).some(id => clCfg(id).on)) return true; const p = JSON.parse(localStorage.getItem(CLOUD_PEND) || 'null'); return !!(p && Date.now() - p.at < 600000); } catch (e) { return false; } }

/* ---------- OAuth 2.0 with PKCE ---------- */
const clB64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const clRand = n => clB64u(crypto.getRandomValues(new Uint8Array(n)));
async function clForm(url, body) { // a token call (form-encoded)
  const r = await httpx('POST', url, { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, new URLSearchParams(body).toString());
  let j = null; try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok) throw Object.assign(clErr(j && /invalid_grant|invalid_client|unauthorized/.test(j.error || '') ? 'auth' : 'io', `${(j && (j.error_description || j.error)) || '登录被拒绝'} (${r.status})`), { oauth: j && j.error });
  return j || {};
}
// only a short standard OAuth error code (invalid_grant …) may reach the log; anything else becomes 'other'
const clCode = c => typeof c === 'string' && /^[a-z_]{3,40}$/.test(c) ? c : 'other';
// begin: remember the secrets of this attempt, return the address to open in the browser
async function oaStart(id, o) {
  const P = CL_P[id], s = clSupport(id); if (!s.ok) throw clErr('cfg', s.why);
  const verifier = clRand(48), state = clRand(24), challenge = clB64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))), redirect = clRedirect(id);
  try { localStorage.setItem(CLOUD_PEND, JSON.stringify({ id, verifier, state, redirect, at: Date.now(), extra: !!(o && o.extra), cal: (o && o.cal) || undefined, scope: (o && o.scope) || undefined })); } catch (e) { throw clErr('io', '无法开始登录：存储空间已满。'); }
  logI('cloud', '登录已开始', { provider: id }); // never the verifier, state or address
  const u = new URL(P.auth); const q = { client_id: clClientId(id), response_type: 'code', redirect_uri: redirect, scope: (o && o.scope) || P.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...P.authExtra };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return { url: u.toString(), state, challenge };
}
// finish: the browser came back with ?code=…&state=… (or ?error=…)
async function oaFinish(params) {
  let p = null; try { p = JSON.parse(localStorage.getItem(CLOUD_PEND) || 'null'); } catch (e) { /* none */ }
  if (!p || !p.state || params.state !== p.state) { logW('cloud', '已忽略一个登录链接（不是此应用发起的）'); return { ok: false, ignored: true }; } // not ours (or a forged link): ignored, nothing is stored
  try { localStorage.removeItem(CLOUD_PEND); } catch (e) { /* none */ }
  if (Date.now() - p.at > 600000) { logW('cloud', '登录失败：耗时过长', { provider: p.id }); return { ok: false, id: p.id, error: '登录耗时过长。请重新开始。' }; }
  if (params.error) { logW('cloud', '登录失败：服务返回了错误', { provider: p.id, reason: params.error === 'access_denied' ? 'access_denied' : clCode(params.error) }); return { ok: false, id: p.id, error: params.error === 'access_denied' ? '你未允许访问。' : String(params.error_description || params.error).slice(0, 200) }; }
  if (!params.code) { logW('cloud', '登录失败：未返回代码', { provider: p.id }); return { ok: false, id: p.id, error: '服务未发送代码。' }; }
  const P = CL_P[p.id]; if (!P) return { ok: false, ignored: true };
  const body = { grant_type: 'authorization_code', code: params.code, redirect_uri: p.redirect, client_id: clClientId(p.id), code_verifier: p.verifier };
  if (P.secret && clSecret(p.id)) body.client_secret = clSecret(p.id);
  try {
    const j = await clForm(P.token, body); if (!j.access_token) throw clErr('auth', '未返回访问令牌。');
    const old = CL.tok[p.id] || {};
    CL.tok[p.id] = { access: String(j.access_token), refresh: String(j.refresh_token || ''), exp: Date.now() + Math.max(60, +j.expires_in || 3600) * 1000, ...(old.secret ? { secret: old.secret } : {}), ...(p.scope ? { scope: p.scope } : {}) };
    CL.cfg[p.id] = { ...clCfg(p.id), on: true, acct: '', folder: '' }; cloudSave();
    logI('cloud', '已登录', { provider: p.id });
    return { ok: true, id: p.id, extra: !!p.extra, cal: p.cal };
  } catch (e) { logW('cloud', '登录失败：令牌请求被拒绝', { provider: p.id, kind: (e && e.bk) || 'error', reason: clCode(e && e.oauth) }); return { ok: false, id: p.id, error: String((e && e.message) || e).slice(0, 220) }; }
}
// a link that came back to the app: opentick://oauth/<provider>?code=…&state=…
function oaHandleUrl(raw) {
  let u; try { u = new URL(String(raw)); } catch (e) { return false; }
  if (u.protocol !== 'opentick:' || u.host !== 'oauth') return false;
  const q = u.searchParams; oaDone(oaFinish({ state: q.get('state') || '', code: q.get('code') || '', error: q.get('error') || '', error_description: q.get('error_description') || '' }));
  return true;
}
// the browser came back to the page itself
function oaResumeWeb() {
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return false;
  let pend = null; try { pend = localStorage.getItem(CLOUD_PEND); } catch (e) { /* none */ } if (!pend) return false; // only a sign-in this app started
  const q = new URLSearchParams(location.search); if (!q.get('state') || !(q.get('code') || q.get('error'))) return false;
  const params = { state: q.get('state'), code: q.get('code') || '', error: q.get('error') || '', error_description: q.get('error_description') || '' };
  try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* cannot clean the address */ } // the code is single-use, but it should not stay in the history
  oaDone(oaFinish(params)); return true;
}
async function oaDone(pr) {
  const r = await pr; if (r.ignored) return r;
  if (CL_P[r.id] && CL_P[r.id].cal) { if (typeof ciSignedIn === 'function') await ciSignedIn(r); return r; } // (a calendar, not a backup place)
  if (r.ok && r.extra && typeof planAdopt === 'function') { const t = await planAdopt(r.id); if (typeof toast === 'function') toast(t); if (typeof bridgeNative === 'function') bridgeNative(); } // an extra place of the 3-2-1 plan: the main place is left as it is
  else if (r.ok) { if (typeof toast === 'function') toast(`已连接到 ${CL_P[r.id].label}。正在创建首次备份…`); bkPut({ dest: r.id, on: true, next: 0, err: '', errKind: '', fails: 0 }); if (typeof bridgeNative === 'function') bridgeNative(); const b = await backupRun({ manual: true }); if (typeof toast === 'function') toast(b.ok ? '备份已保存' : '备份失败：' + String(b.error || '').slice(0, 100)); }
  else if (typeof toast === 'function') toast('登录失败：' + r.error);
  bkPaint(); return r;
}
// the access token, refreshed when it is about to run out (one refresh at a time)
async function clToken(id) {
  const P = CL_P[id], t = CL.tok[id]; if (!t || !t.access) throw clErr('auth', `未连接到 ${P.label}。请点击“连接”。`);
  if (t.exp - Date.now() > 60000) return t.access;
  if (!t.refresh) throw clErr('auth', `The ${P.label} 登录已过期。请点击“重新连接”。`);
  if (!CL.refreshing[id]) CL.refreshing[id] = (async () => {
    try {
      const body = { grant_type: 'refresh_token', refresh_token: t.refresh, client_id: clClientId(id) }; if (P.secret && clSecret(id)) body.client_secret = clSecret(id);
      const j = await clForm(P.token, body);
      CL.tok[id] = { ...CL.tok[id], access: String(j.access_token), exp: Date.now() + Math.max(60, +j.expires_in || 3600) * 1000, ...(j.refresh_token ? { refresh: String(j.refresh_token) } : {}) }; cloudSave();
      logD('cloud', '登录已续期', { provider: id });
    } catch (e) { logW('cloud', '无法续期登录', { provider: id, kind: (e && e.bk) || 'error', reason: clCode(e && e.oauth) }); if (e && e.bk === 'auth') throw clErr('auth', `${P.label} 不再接受此登录（它已被撤销或已过期）。请点击“重新连接”。你在那里的备份未受影响。`); throw e; }
    finally { delete CL.refreshing[id]; }
  })();
  await CL.refreshing[id]; return CL.tok[id].access;
}
const clNiceHttp = (P, r, j) => {
  const t = JSON.stringify(j || {});
  if (r.status === 401) return clErr('auth', `${P.label} 拒绝了登录。请点击“重新连接”。`);
  if (r.status === 507 || /storageQuotaExceeded|quotaLimitReached|insufficient_space|quota/i.test(t)) return clErr('io', `${P.label} 空间不足。请释放一些空间或选择其他位置。未上传任何内容。`);
  if (r.status === 429) return clErr('io', `${P.label} 表示请求过多。OpenTick 稍后将重试。`);
  return clErr('io', `${P.label} 拒绝了请求（${r.status}).`);
};
// one authorised call; a 401 gets one refresh and one retry
async function clCall(id, method, url, headers = {}, body, want = 'json') {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tok = await clToken(id), r = await httpx(method, url, { Authorization: 'Bearer ' + tok, ...headers }, body);
    if (r.status === 401 && attempt === 0) { CL.tok[id] = { ...CL.tok[id], exp: 0 }; logD('cloud', '服务返回 401；正在续期登录并再试一次', { provider: id }); continue; }
    if (!r.ok) { logW('cloud', '服务拒绝了请求', { provider: id, status: r.status, method }); let j = null; try { j = await r.json(); } catch (e) { /* none */ } throw clNiceHttp(CL_P[id], r, j); }
    return want === 'text' ? r.text() : want === 'none' ? null : r.status === 204 ? {} : r.json();
  }
  throw clErr('auth', `${CL_P[id].label} 拒绝了登录。请点击“重新连接”。`);
}

/* ---------- the three services ---------- */
const clQ = s => encodeURIComponent(s);
const CL_API = {
  async gdrive() {
    const P = CL_P.gdrive, A = P.api;
    const folder = async () => {
      const c = clCfg('gdrive'); if (c.folder) return c.folder;
      const f = await clCall('gdrive', 'GET', `${A}/drive/v3/files?q=${clQ("name='OpenTick backups' and mimeType='application/vnd.google-apps.folder' and trashed=false")}&fields=files(id)&spaces=drive`);
      let id = f.files && f.files[0] && f.files[0].id;
      if (!id) id = (await clCall('gdrive', 'POST', `${A}/drive/v3/files?fields=id`, { 'Content-Type': 'application/json' }, JSON.stringify({ name: 'OpenTick backups', mimeType: 'application/vnd.google-apps.folder' }))).id;
      CL.cfg.gdrive.folder = id; cloudSave(); return id;
    };
    return {
      async list() { const f = await folder(), out = []; let pg = ''; for (let i = 0; i < 20; i++) { const j = await clCall('gdrive', 'GET', `${A}/drive/v3/files?q=${clQ(`'${f}' in parents and trashed=false`)}&fields=nextPageToken,files(id,name,size)&pageSize=1000${pg ? '&pageToken=' + clQ(pg) : ''}`); for (const x of j.files || []) out.push({ name: x.name, id: x.id, size: +x.size || 0 }); pg = j.nextPageToken; if (!pg) break; } return out; },
      async put(name, text) {
        const f = await folder(), bytes = bkBytes(text), b = 'ot' + clRand(12), meta = JSON.stringify({ name, parents: [f], mimeType: 'application/json' });
        const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${b}--`;
        const j = await clCall('gdrive', 'POST', `${A}/upload/drive/v3/files?uploadType=multipart&fields=id,size`, { 'Content-Type': `multipart/related; boundary=${b}` }, body);
        if (+j.size !== bytes.length) { try { await clCall('gdrive', 'DELETE', `${A}/drive/v3/files/${j.id}`, {}, undefined, 'none'); } catch (e) { /* later */ } throw bkErr('io', 'Google Drive 存储的文件大小与预期不符。未保留任何内容。'); }
        return { size: bytes.length };
      },
      get: it => clCall('gdrive', 'GET', `${A}/drive/v3/files/${it.id}?alt=media`, {}, undefined, 'text'),
      del: it => clCall('gdrive', 'DELETE', `${A}/drive/v3/files/${it.id}`, {}, undefined, 'none'),
    };
  },
  async onedrive() {
    const P = CL_P.onedrive, A = P.api + '/me/drive', root = A + '/special/approot';
    return {
      async list() { const out = []; let url = `${root}/children?$select=id,name,size&$top=200`; for (let i = 0; i < 20 && url; i++) { const j = await clCall('onedrive', 'GET', url); for (const x of j.value || []) if (x.name) out.push({ name: x.name, id: x.id, size: +x.size || 0 }); url = j['@odata.nextLink'] || ''; } return out; },
      async put(name, text) {
        const bytes = bkBytes(text); let j;
        if (bytes.length <= 3.5 * 1048576) j = await clCall('onedrive', 'PUT', `${root}:/${clQ(name)}:/content?@microsoft.graph.conflictBehavior=fail`, { 'Content-Type': 'application/json' }, bytes);
        else { // an upload session: the file appears only when the last (here: the only) fragment has arrived
          const s = await clCall('onedrive', 'POST', `${root}:/${clQ(name)}:/createUploadSession`, { 'Content-Type': 'application/json' }, JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'fail' } }));
          const r = await httpx('PUT', s.uploadUrl, { 'Content-Length': String(bytes.length), 'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}` }, bytes); if (!r.ok) throw clNiceHttp(P, r, null); j = await r.json();
        }
        if (+j.size !== bytes.length) { try { await clCall('onedrive', 'DELETE', `${A}/items/${j.id}`, {}, undefined, 'none'); } catch (e) { /* later */ } throw bkErr('io', 'OneDrive 存储的文件大小与预期不符。未保留任何内容。'); }
        return { size: bytes.length };
      },
      get: it => clCall('onedrive', 'GET', `${A}/items/${it.id}/content`, {}, undefined, 'text'),
      del: it => clCall('onedrive', 'DELETE', `${A}/items/${it.id}`, {}, undefined, 'none'),
    };
  },
  async dropbox() {
    const P = CL_P.dropbox, A = P.api, C = P.content, arg = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
    return {
      async list() { const out = []; let j = await clCall('dropbox', 'POST', `${A}/2/files/list_folder`, { 'Content-Type': 'application/json' }, JSON.stringify({ path: '', limit: 2000 })); for (let i = 0; i < 20; i++) { for (const x of j.entries || []) if (x['.tag'] === 'file') out.push({ name: x.name, id: x.path_lower || '/' + x.name, size: +x.size || 0 }); if (!j.has_more) break; j = await clCall('dropbox', 'POST', `${A}/2/files/list_folder/continue`, { 'Content-Type': 'application/json' }, JSON.stringify({ cursor: j.cursor })); } return out; },
      async put(name, text) {
        const bytes = bkBytes(text), j = await clCall('dropbox', 'POST', `${C}/2/files/upload`, { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': arg({ path: '/' + name, mode: 'add', autorename: false, mute: true }) }, bytes);
        if (+j.size !== bytes.length) { try { await clCall('dropbox', 'POST', `${A}/2/files/delete_v2`, { 'Content-Type': 'application/json' }, JSON.stringify({ path: '/' + name })); } catch (e) { /* later */ } throw bkErr('io', 'Dropbox 存储的文件大小与预期不符。未保留任何内容。'); }
        return { size: bytes.length };
      },
      get: it => clCall('dropbox', 'POST', `${C}/2/files/download`, { 'Dropbox-API-Arg': arg({ path: it.id }) }, undefined, 'text'),
      del: it => clCall('dropbox', 'POST', `${A}/2/files/delete_v2`, { 'Content-Type': 'application/json' }, JSON.stringify({ path: it.id }), 'none'),
    };
  },
};

/* ---------- the destinations the engine uses ---------- */
function clProvider(id) {
  const P = CL_P[id];
  return {
    label: P.label, cloud: true, needsEncryption: true,
    support: () => clSupport(id),
    where() { const c = clCfg(id); return c.acct || (CL.tok[id] ? P.label : ''); },
    connected() { return !!(CL.tok[id] && (CL.tok[id].access || CL.tok[id].refresh)) || (!CL.secOk && clCfg(id).on); }, // sealed tokens not read yet (locked) still count as connected
    async pick(_i, o) { // Connect: opens the sign-in in the browser; the result comes back through oaFinish
      const s = clSupport(id); if (!s.ok) throw clErr('cfg', s.why);
      const { url } = await oaStart(id, o), T = TAURI();
      if (T && T.core && T.core.invoke && typeof desktopApp === 'function' && desktopApp()) { try { await T.core.invoke('link_scheme', { on: true }); } catch (e) { /* an older shell: the link may not come back */ } }
      if (!T && typeof location !== 'undefined') { location.assign(url); return 'pending'; } // the page leaves and comes back; oaResumeWeb finishes
      openExternal(url); return 'pending';
    },
    async ready() { if (!CL.secOk) throw clErr('locked', '此账号的登录信息已加密存储。请解锁加密以进行备份。'); if (!this.connected()) throw clErr('nodir', `未连接到 ${P.label}。请点击“连接”。`); return true; },
    async put(name, text) { await this.ready(); return (await CL_API[id]()).put(name, text); },
    async list() { await this.ready(); return (await CL_API[id]()).list(); },
    async get(it) { await this.ready(); return (await CL_API[id]()).get(it); },
    async del(it) { await this.ready(); return (await CL_API[id]()).del(it); },
    async forget() { // Disconnect: revoke where the service allows it, always delete the tokens here
      const t = CL.tok[id]; delete CL.tok[id]; CL.cfg[id] = { ...clCfg(id), on: false, acct: '', folder: '' }; cloudSave();
      if (t && P.revoke) { try { await (id === 'gdrive' ? httpx('POST', `${P.revoke}?token=${clQ(t.refresh || t.access)}`, { 'Content-Type': 'application/x-www-form-urlencoded' }, '') : httpx('POST', P.revoke, { Authorization: 'Bearer ' + t.access }, undefined)); } catch (e) { logW('cloud', '无法通知服务撤销登录（是否离线？）；已在此处删除', { provider: id }); /* the tokens are gone here; they can be revoked in the account's security page */ } }
      logI('cloud', '已断开连接', { provider: id });
      if (typeof bridgeNative === 'function') bridgeNative();
    },
    settingsHtml(c) {
      const s = clSupport(id), conn = this.connected(), cc = clCfg(id), sealed = vaultScope('backup');
      return `<div class="bk-cloud"><div class="mrow tight"><span class="hint">${conn ? `已连接到 <b>${esc(P.label)}</b>${cc.acct ? '，账号为 ' + esc(cc.acct) : ''}` : `未连接到 ${esc(P.label)}。`}</span>`
        + (conn ? `<button class="btn sm" data-m="bk-connect">重新连接</button><button class="btn sm" data-m="bk-disconnect">断开连接</button>` : `<button class="btn sm pri" data-m="bk-connect"${s.ok ? '' : ' disabled'}>连接到 ${esc(P.label)}…</button>`) + '</div>'
        + (s.ok ? '' : `<p class="hint">${esc(s.why)}</p>`)
        + `<p class="hint">备份将保存到 ${esc(P.where)}。登录在你自己的浏览器中进行；OpenTick 绝不会看到你的密码。</p>`
        + (sealed ? '<p class="hint">每个备份在上传前都会<b>在此设备上加密</b>：' + esc(P.service) + ' 存储的是它无法读取的文件。</p>'
          : `<p class="bk-err" role="alert">备份加密已关闭，因此备份可被 ${esc(P.service)} 读取。请先开启<b>加密</b>（数据与同步），或：</p><label class="chkl"><input type="checkbox" data-cl="plainok"${c.plainOk ? ' checked' : ''}> 将未加密备份上传到 ${esc(P.label)}</label>`)
        + `<details class="bk-limits"><summary>使用你自己的应用注册</summary><p class="hint">客户端 ID 是公开名称，不是秘密。请注册免费的 ${esc(P.service)} 应用（见 docs/CLOUD-BACKUPS.md），并在此处粘贴其 ID。它保留在此设备上。</p>`
        + `<div class="mrow"><label>客户端 ID<input type="text" data-cl="cid" value="${esc(cc.cid || '')}" placeholder="${esc(((typeof OTMETA !== 'undefined' && OTMETA.oauth) || {})[id] ? '使用此应用内置的注册' : '未设置')}" autocomplete="off" spellcheck="false"></label></div>`
        + (P.secret ? `<div class="mrow"><label>客户端密钥<input type="password" data-cl="secret" value="" placeholder="${CL.tok[id] && CL.tok[id].secret ? '已保存在此设备上' : '未设置'}" autocomplete="off" spellcheck="false"></label></div><p class="hint">Google 在登录请求中要求提供此密钥，尽管它称其为非机密。它与你的令牌一起加密封存保存，除 Google 外绝不会发送到任何地方。</p>` : '')
        + '</details></div>';
    },
  };
}
for (const id of Object.keys(CL_P)) if (!CL_P[id].cal) BK_DEST[id] = clProvider(id);

/* ---------- the settings controls ---------- */
function cloudChange(el, m) {
  const k = el.dataset.cl, c = bkLocal(), id = bkEditing(), P = BK_DEST[id]; if (!P || !CL_P[id]) return true;
  if (k === 'plainok') { bkPut({ plainOk: el.checked }); bkPaint(); return true; }
  if (k === 'cid') { const v = String(el.value || '').trim(); if (v && !/^[\w.~:@/-]{6,200}$/.test(v)) { toast('这看起来不像客户端 ID'); return true; } CL.cfg[id] = { ...clCfg(id), cid: v }; cloudSave(); bkPaint(); return true; }
  if (k === 'secret') { const v = String(el.value || '').trim(); if (v) { CL.tok[id] = { ...(CL.tok[id] || {}), secret: v }; } else if (CL.tok[id]) { const { secret, ...rest } = CL.tok[id]; CL.tok[id] = rest; if (!Object.keys(rest).length) delete CL.tok[id]; } cloudSave(); bkPaint(); toast(v ? '已保存在此设备上' : '已移除'); return true; }
  return true;
}
function cloudAct(a, b, m) {
  const id = bkEditing(), P = BK_DEST[id]; if (!P || !CL_P[id]) return false;
  if (a === 'bk-connect') { bkConnect(P, id); return true; }
  if (a === 'bk-disconnect') { (async () => { if (await askConfirm(`断开与 ${CL_P[id].label} 的连接？OpenTick 将停止备份到那里并忘记登录信息。已在 ${CL_P[id].label} 中的备份会保留在原处。` + (CL_P[id].revoke ? '' : ` ${CL_P[id].service} 不为应用提供自行取消访问权限的方法，因此 OpenTick 只能在此处忘记它。如需彻底取消，请在可使用你的 ${CL_P[id].service} 账号的应用中移除 OpenTick（在你的 ${CL_P[id].service} 账号设置中）。`), '断开连接')) await cloudDisconnect(id); })(); return true; }
  return false;
}
async function cloudDisconnect(id) { await BK_DEST[id].forget(); if (typeof planRemove === 'function') planRemove(id); if (bkLocal().dest === id) bkPut({ on: false, dest: 'none', last: 0, next: 0, err: '', errKind: '', fp: '' }); bkPaint(); if (typeof toast === 'function') toast('已断开连接'); }
// the page itself may be the place a sign-in comes back to
if (typeof setTimeout === 'function') setTimeout(() => { try { if (!(typeof WIDGET !== 'undefined' && WIDGET)) oaResumeWeb(); } catch (e) { /* no sign-in to finish */ } }, 700);

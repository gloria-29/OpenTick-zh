/* Backup servers (0.12.0): a WebDAV server or S3-compatible storage as a place for automatic backups.
   They plug into the same engine as a folder or a cloud account (BK_DEST in backup.js): put / list / get / del, with the same retention, the same encryption rule
   and the same "a write only counts when it checks out" rule. What each one covers:
   • WebDAV   Nextcloud, ownCloud, Synology / QNAP / other NAS, Box, pCloud, Koofr, Yandex Disk, Apache / nginx dav… (PUT, GET, DELETE, MKCOL, PROPFIND depth 1)
   • S3 API   AWS S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, Linode, Scaleway, Hetzner, Storj, MinIO, Ceph… (SigV4: PUT, GET, DELETE, ListObjectsV2)
   Those two speak the protocols most other storage products also offer, which is how a long list of services is covered without one adapter each (docs/BACKUPS.md).
   SFTP, FTP and rclone need a program on the device and are not in this build; the panel says so.

   What is guaranteed (test/bkserver.mjs):
   • Verified on write. After a backup is uploaded it is downloaded again and its SHA-256 is compared; a copy that does not match is removed and the backup counts as failed,
     so an earlier backup is never pruned on the strength of a bad upload. A server that cannot give a file back never gets a backup that "counts".
   • Capabilities are tested, not assumed. "Save and test connection" writes, reads, lists and deletes one tiny file and records which of those the server allows
     (caps). A server that cannot delete still works (retention then says it cannot clean up); one that cannot list or read back is refused with the reason.
   • The login (password, or the S3 secret key) is kept by secret.js (credPut): the operating system's secure store where this device has one, else this device's storage,
     sealed when device encryption is on. It is never in the data, an export, a sync file, a backup, the log or a diagnostics report. The address, user, folder / bucket
     and the capabilities are this device's own (localStorage), without any secret.
   • https is required, except for a server on your own network (localhost, 192.168.x, 10.x, 172.16-31.x, *.local, a bare name like "nas").
   • Only files with OpenTick's backup name are ever listed or deleted there. Backups to a server must be encrypted first, as for a cloud account, unless you confirm otherwise. */
const BKS_KEY = 'opentick.bkserver.v1';
const BKS = { sec: {}, draft: { webdav: {}, s3: {}, pass: {} }, busy: false, note: '' };
const BKS_TEST_FILE = 'opentick-connection-test.txt';
const BKS_S3 = [['', '其他 S3 兼容服务', ''], ['aws', 'Amazon S3', 'https://s3.REGION.amazonaws.com'], ['r2', 'Cloudflare R2', 'https://ACCOUNT_ID.r2.cloudflarestorage.com'], ['b2', 'Backblaze B2', 'https://s3.REGION.backblazeb2.com'], ['wasabi', 'Wasabi', 'https://s3.REGION.wasabisys.com'], ['do', 'DigitalOcean Spaces', 'https://REGION.digitaloceanspaces.com'], ['linode', 'Linode / Akamai 对象存储', 'https://REGION.linodeobjects.com'], ['scw', 'Scaleway', 'https://s3.REGION.scw.cloud'], ['hetzner', 'Hetzner 对象存储', 'https://REGION.your-objectstorage.com'], ['storj', 'Storj（S3 网关）', 'https://gateway.storjshare.io'], ['filebase', 'Filebase', 'https://s3.filebase.com'], ['yandex', 'Yandex 对象存储', 'https://storage.yandexcloud.net'], ['minio', 'MinIO、Ceph 或你自己的服务', 'https://YOUR-HOST:9000']];
const bksBlank = () => ({ webdav: { url: '', user: '', folder: 'OpenTick backups', ok: false, caps: null, tested: 0, store: '' }, s3: { endpoint: '', region: '', bucket: '', access: '', prefix: 'opentick-backups/', ok: false, caps: null, tested: 0, store: '' } });
function bksNorm(o) {
  const b = bksBlank(), d = o && typeof o === 'object' ? o : {}, str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const caps = v => (v && typeof v === 'object' ? { put: !!v.put, get: !!v.get, list: !!v.list, del: !!v.del } : null);
  const w = d.webdav || {}, s = d.s3 || {};
  return {
    webdav: { url: str(w.url, 300), user: str(w.user, 120), folder: str(w.folder, 200) || b.webdav.folder, ok: !!w.ok, caps: caps(w.caps), tested: +w.tested || 0, store: w.store === 'os' || w.store === 'local' ? w.store : '' },
    s3: { endpoint: str(s.endpoint, 300), region: str(s.region, 60), bucket: str(s.bucket, 100), access: str(s.access, 120), prefix: str(s.prefix, 200) || b.s3.prefix, ok: !!s.ok, caps: caps(s.caps), tested: +s.tested || 0, store: s.store === 'os' || s.store === 'local' ? s.store : '' },
  };
}
function bksCfg() { try { return bksNorm(JSON.parse(localStorage.getItem(BKS_KEY))); } catch (e) { return bksNorm(null); } }
function bksPut(kind, patch) { const c = bksCfg(); c[kind] = { ...c[kind], ...patch }; try { localStorage.setItem(BKS_KEY, JSON.stringify(bksNorm(c))); } catch (e) { /* storage full: the next run says so */ } return bksCfg()[kind]; }

/* ---------- small pure helpers (tested) ---------- */
const bksPrivateHost = h => /^(localhost|\[::1\]|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(h) || /\.(local|lan|home|internal)$/i.test(h) || /^[^.]+$/.test(h);
// '' when the address is fine
function bksUrlCheck(u) {
  const s = String(u || '').trim(); if (!s) return '请输入服务器地址。';
  if (/YOUR-|REGION|ACCOUNT_ID|USERNAME/.test(s)) return '请将地址中的大写字母部分（例如 REGION 或 YOUR-HOST）替换为你的内容。';
  let x; try { x = new URL(s); } catch (e) { return '这不是网络地址。它应以 https:// 开头'; }
  if (x.protocol === 'https:') return '';
  if (x.protocol === 'http:' && bksPrivateHost(x.hostname)) return '';
  return x.protocol === 'http:' ? '该地址未加密（http://），且不在你自己的网络上，因此你的登录信息和备份将以明文传输。请使用 https://。' : '请使用以 https:// 开头的地址';
}
const bksXml = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
// a WebDAV multistatus → [{ name }] for the files (not the folder itself, not sub-folders)
function bksDavParse(xml) {
  const out = [];
  for (const blk of String(xml).split(/<(?:[\w-]+:)?response[\s>]/i).slice(1)) {
    const h = /<(?:[\w-]+:)?href[^>]*>([^<]*)</i.exec(blk); if (!h || /<(?:[\w-]+:)?collection\b/i.test(blk)) continue;
    let p = bksXml(h[1].trim()); try { p = decodeURIComponent(p); } catch (e) { /* keep as is */ }
    const name = p.replace(/\/+$/, '').split('/').pop(); if (name) out.push({ name });
  }
  return out;
}
// an S3 ListObjectsV2 page → { files: [{ name, size }], next }. Only direct children of the prefix.
function bksS3Parse(xml, prefix) {
  const files = [], re = /<Contents>([\s\S]*?)<\/Contents>/g; let m;
  while ((m = re.exec(xml))) {
    const k = /<Key>([^<]*)<\/Key>/.exec(m[1]); if (!k) continue; const key = bksXml(k[1]);
    if (!key.startsWith(prefix)) continue; const name = key.slice(prefix.length); if (!name || name.includes('/')) continue;
    const z = /<Size>(\d+)<\/Size>/.exec(m[1]); files.push({ name, size: z ? +z[1] : 0 });
  }
  const t = /<IsTruncated>true<\/IsTruncated>/.test(xml) && /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml);
  return { files, next: t ? bksXml(t[1]) : '' };
}
const bksS3Prefix = p => { const s = String(p || '').trim().replace(/^\/+/, ''); return s && !s.endsWith('/') ? s + '/' : s; };

/* ---------- the login ---------- */
const bksCredId = kind => 'bk-' + kind;
async function bksSecret(kind) { // → the password / secret key, or null when none is stored (or it is sealed and locked)
  if (BKS.sec[kind] !== undefined) return BKS.sec[kind];
  const v = await credGet(bksCredId(kind)); if (v && typeof (kind === 'webdav' ? v.pass : v.secret) === 'string') BKS.sec[kind] = kind === 'webdav' ? v.pass : v.secret; else return null;
  return BKS.sec[kind];
}
async function bksNeed(kind) {
  const c = bksCfg()[kind], s = await bksSecret(kind);
  if (s != null) return s;
  if (typeof vaultLocalOn === 'function' && vaultLocalOn() && Vault.locked) throw bkErr('locked', '此服务器的登录信息已加密存储。请解锁加密以进行备份。');
  if (kind === 'webdav' && !c.user) return ''; // a server that needs no login
  throw bkErr('nodir', '此服务器已保存的登录信息缺失。请在“设置 → 备份”中重新输入。');
}
const bksNet = async (method, url, headers, body) => { try { return await httpx(method, url, headers, body); } catch (e) { throw bkErr('io', String((e && e.message) || e).slice(0, 300)); } };
const bksFail = (r, what, kind) => {
  if (r.status === 401 || r.status === 403) return Object.assign(bkErr('cfg', `服务器拒绝了登录（${r.status}）。请检查${kind === 'webdav' ? '用户名和（应用）密码' : '访问密钥和秘密密钥'}，并确认此账号可以在那里写入。`), { login: true });
  return bkErr('io', `${what}: 服务器返回了 ${r.status} ${r.statusText || ''}`.trim());
};

/* ---------- WebDAV ---------- */
const bksDav = {
  dir(c) { return [c.url.trim().replace(/\/+$/, ''), ...c.folder.split('/').map(x => x.trim()).filter(Boolean).map(encodeURIComponent)].join('/'); },
  hdr(c, pass, extra) { return { ...(c.user || pass ? { Authorization: 'Basic ' + b64(c.user + ':' + pass) } : {}), ...extra }; },
  async mkdirs(c, pass) { let p = c.url.trim().replace(/\/+$/, ''); for (const s of c.folder.split('/').map(x => x.trim()).filter(Boolean).map(encodeURIComponent)) { p += '/' + s; await bksNet('MKCOL', p, bksDav.hdr(c, pass)); } },
  async put(c, pass, name, text, overwrite) {
    const url = bksDav.dir(c) + '/' + encodeURIComponent(name), h = bksDav.hdr(c, pass, { 'Content-Type': 'application/json; charset=utf-8', ...(overwrite ? {} : { 'If-None-Match': '*' }) });
    let r = await bksNet('PUT', url, h, text);
    if (r.status === 404 || r.status === 409) { await bksDav.mkdirs(c, pass); r = await bksNet('PUT', url, h, text); }
    if (r.status === 412) throw bkErr('io', `名为 ${name} 的文件已存在，因此未覆盖它。`);
    if (!r.ok) throw bksFail(r, '上传失败', 'webdav');
  },
  async get(c, pass, name) { const r = await bksNet('GET', bksDav.dir(c) + '/' + encodeURIComponent(name), bksDav.hdr(c, pass)); if (r.status === 404) throw bkErr('io', '该文件不存在。'); if (!r.ok) throw bksFail(r, '下载失败', 'webdav'); return r.text(); },
  async del(c, pass, name) { const r = await bksNet('DELETE', bksDav.dir(c) + '/' + encodeURIComponent(name), bksDav.hdr(c, pass)); if (!r.ok && r.status !== 404) throw bksFail(r, '删除失败', 'webdav'); },
  async list(c, pass) {
    const r = await bksNet('PROPFIND', bksDav.dir(c) + '/', bksDav.hdr(c, pass, { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }), '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>');
    if (r.status === 404) return [];
    if (r.status !== 207 && !r.ok) throw bksFail(r, '列出文件失败', 'webdav');
    return bksDavParse(await r.text());
  },
};

/* ---------- S3 API ---------- */
const bksS3 = {
  base: c => c.endpoint.trim().replace(/\/+$/, '') + '/' + encodeURIComponent(c.bucket.trim()),
  url: (c, name) => bksS3.base(c) + '/' + (bksS3Prefix(c.prefix) + name).split('/').map(encodeURIComponent).join('/'),
  async call(c, secret, method, url, headers, body) {
    if (!(typeof crypto !== 'undefined' && crypto.subtle)) throw bkErr('cfg', '此浏览器上下文无法对请求签名（Web Crypto 需要 https）。请使用桌面或移动应用，或通过 https 打开 OpenTick。');
    const h = await sigV4({ method, url, headers, payloadHash: await sha256hex(body == null ? '' : body), access: c.access.trim(), secret: secret.trim(), region: c.region.trim() || 'us-east-1' });
    return bksNet(method, url, h, body);
  },
  async fail(r, what) { // the service's own error code is the most useful thing to show; a refused LOGIN is told apart from a key that may not do this
    let code = ''; try { const t = await r.text(), m = /<Code>([^<]{1,60})<\/Code>/.exec(t); code = m ? m[1] : ''; } catch (e) { /* no body */ }
    if (r.status === 401 || /^(InvalidAccessKeyId|SignatureDoesNotMatch|AuthorizationHeaderMalformed|InvalidToken|ExpiredToken|AccessKeyIdNotFound)$/.test(code)) return Object.assign(bksFail({ status: r.status === 401 ? 401 : 403 }, what, 's3'), { login: true });
    if (r.status === 403) return bkErr('cfg', `${what}: 存储服务不允许此密钥执行该操作（${code || '403'}）。请检查该密钥对存储桶的权限。`);
    return bkErr('io', `${what}: 存储服务返回了 ${r.status}${code ? ' (' + code + ')' : ''}`);
  },
  async put(c, secret, name, text) { const r = await bksS3.call(c, secret, 'PUT', bksS3.url(c, name), { 'Content-Type': 'application/json' }, text); if (!r.ok) throw await bksS3.fail(r, '上传失败'); },
  async get(c, secret, name) { const r = await bksS3.call(c, secret, 'GET', bksS3.url(c, name), {}); if (r.status === 404) throw bkErr('io', '该文件不存在。'); if (!r.ok) throw await bksS3.fail(r, '下载失败'); return r.text(); },
  async del(c, secret, name) { const r = await bksS3.call(c, secret, 'DELETE', bksS3.url(c, name), {}); if (!r.ok && r.status !== 404) throw await bksS3.fail(r, '删除失败'); },
  async list(c, secret) {
    const pre = bksS3Prefix(c.prefix), out = []; let tok = '';
    for (let i = 0; i < 40; i++) {
      const r = await bksS3.call(c, secret, 'GET', `${bksS3.base(c)}?list-type=2&prefix=${encodeURIComponent(pre)}${tok ? '&continuation-token=' + encodeURIComponent(tok) : ''}`, {});
      if (!r.ok) throw await bksS3.fail(r, '列出文件失败');
      const p = bksS3Parse(await r.text(), pre); out.push(...p.files); tok = p.next; if (!tok) break;
    }
    return out;
  },
};
const BKS_OPS = { webdav: bksDav, s3: bksS3 };

/* ---------- connection test: what can this server do? ---------- */
// → { ok, caps, msg }. Writes one tiny file, reads it back, lists, deletes it. Needs write + read + list; delete is optional (retention then cannot clean up).
async function bksProbe(kind, c, secret) {
  const O = BKS_OPS[kind], caps = { put: false, get: false, list: false, del: false }, body = 'OpenTick connection test ' + new Date().toISOString(), say = [];
  try { await O.list(c, secret); caps.list = true; } catch (e) { say.push('无法列出其中的文件：' + ((e && e.message) || e)); if (e && e.login) return { ok: false, caps, msg: e.message }; }
  try { if (kind === 'webdav') { try { await O.del(c, secret, BKS_TEST_FILE); } catch (x) { /* nothing left over */ } await O.put(c, secret, BKS_TEST_FILE, body, true); } else await O.put(c, secret, BKS_TEST_FILE, body); caps.put = true; } catch (e) { say.push('无法向其写入：' + ((e && e.message) || e)); }
  if (caps.put) { try { caps.get = (await O.get(c, secret, BKS_TEST_FILE)) === body; if (!caps.get) say.push('写入的内容读回后不一致。'); } catch (e) { say.push('无法读回：' + ((e && e.message) || e)); } }
  if (caps.put) { try { await O.del(c, secret, BKS_TEST_FILE); caps.del = true; } catch (e) { say.push('无法在那里删除文件（' + String((e && e.message) || e).slice(0, 120) + '），因此无法自动清理旧备份。'); } }
  if (caps.put && caps.get && caps.list) return { ok: true, caps, msg: caps.del ? '已连接。它可以写入、读回、列出和删除文件。' : '已连接，但' + say.join(' ') };
  return { ok: false, caps, msg: say.join(' ') || '服务器的行为与所配置的存储类型不符。' };
}

/* ---------- the destinations ---------- */
function bksDest(kind) {
  const dav = kind === 'webdav';
  return {
    label: dav ? 'WebDAV 服务器（Nextcloud、NAS…）' : 'S3 兼容存储（R2、B2、Wasabi…）', server: true, needsEncryption: true,
    support() { return dav || (typeof crypto !== 'undefined' && crypto.subtle) ? { ok: true, kind } : { ok: false, kind, why: '此浏览器上下文无法对存储请求签名（Web Crypto 需要 https）。请使用桌面或移动应用，或通过 https 打开 OpenTick。' }; },
    where() { const c = bksCfg()[kind]; if (dav) { if (!c.url) return ''; let h = c.url; try { h = new URL(c.url).host; } catch (e) { /* as typed */ } return h + ' / ' + c.folder; } return c.bucket ? `${c.bucket} (${c.endpoint.replace(/^https?:\/\//, '')})` : ''; },
    connected() { const c = bksCfg()[kind]; return !!(c.ok && (dav ? c.url : c.endpoint && c.bucket && c.access)); },
    async pick() { return 'form'; }, // the panel shows the form; there is no sign-in to wait for
    async ready() {
      if (!this.support().ok) throw bkErr('cfg', this.support().why);
      if (!this.connected()) throw bkErr('nodir', '此服务器尚未设置。请在“设置 → 备份”中填写其详细信息，然后点击“保存并测试连接”。');
      const w = bksUrlCheck(dav ? bksCfg().webdav.url : bksCfg().s3.endpoint); if (w) throw bkErr('cfg', w);
      await bksNeed(kind); return true;
    },
    async put(name, text) {
      await this.ready(); const c = bksCfg()[kind], s = await bksNeed(kind), O = BKS_OPS[kind], hash = await sha256hex(text), size = bkBytes(text).length;
      await O.put(c, s, name, text);
      let back = null; try { back = await O.get(c, s, name); } catch (e) { back = null; }
      if (back == null || await sha256hex(back) !== hash) { try { await O.del(c, s, name); } catch (e) { /* it may not exist */ } throw bkErr('io', '服务器上的副本与发送的内容不一致（校验和不同，或无法读回），因此已将其删除。你之前的备份未受影响。'); }
      return { size, verified: true };
    },
    async list() { await this.ready(); const c = bksCfg()[kind]; return (await BKS_OPS[kind].list(c, await bksNeed(kind))).map(f => ({ name: f.name })); },
    async get(it) { await this.ready(); return BKS_OPS[kind].get(bksCfg()[kind], await bksNeed(kind), it.name); },
    async del(it) { await this.ready(); const c = bksCfg()[kind]; if (c.caps && c.caps.del === false) throw bkErr('io', '此服务器不允许删除文件。'); return BKS_OPS[kind].del(c, await bksNeed(kind), it.name); },
    async forget() { try { await credDrop(bksCredId(kind)); } catch (e) { /* none */ } delete BKS.sec[kind]; BKS.draft[kind] = {}; BKS.draft.pass[kind] = ''; bksPut(kind, { ok: false, caps: null, tested: 0, store: '' }); logI('backup', '已忘记备份服务器', { kind }); },
    settingsHtml(c) { return bksFormHtml(kind, c); },
  };
}
BK_DEST.webdav = bksDest('webdav'); BK_DEST.s3 = bksDest('s3');

/* ---------- the form (Settings → Backups) ---------- */
const bksCapsLine = caps => (!caps ? '' : `已检查：${[['put', '写入'], ['get', '读回'], ['list', '列出'], ['del', '删除']].map(([k, n]) => (caps[k] ? '✓ ' : '✗ ') + n).join(' · ')}`);
function bksFormHtml(kind, c) {
  const dav = kind === 'webdav', cur = bksCfg()[kind], dr = BKS.draft[kind] || {}, v = k => esc(dr[k] != null ? dr[k] : cur[k] || ''), conn = BK_DEST[kind].connected(), sealed = vaultScope('backup'), sup = BK_DEST[kind].support();
  const fld = (label, k, type, ph, extra = '') => `<label>${label}<input type="${type}" data-bks="${k}" data-kind="${kind}" value="${type === 'password' ? '' : v(k)}" placeholder="${esc(ph)}" autocomplete="${type === 'password' ? 'new-password' : 'off'}" spellcheck="false" autocapitalize="off"${extra}></label>`;
  const stored = cur.store === 'os' ? '操作系统的安全存储' : cur.store === 'local' ? '此设备的存储空间' + (typeof vaultLocalOn === 'function' && vaultLocalOn() ? '，并用你的设备口令加密封存' : '') : '';
  const presets = dav ? DAV_PRESETS : BKS_S3;
  return `<div class="bk-srv"><div class="mrow tight"><span class="hint">${conn ? `已连接到 <b>${esc(BK_DEST[kind].where())}</b>` : dav ? '尚未设置。' : '尚未设置。'}</span>${conn ? '<button class="btn sm" data-m="bk-srv-forget">断开连接</button>' : ''}</div>`
    + (sup.ok ? '' : `<p class="hint">${esc(sup.why)}</p>`)
    + `<div class="form one"><label>服务<select data-bks="preset" data-kind="${kind}">${presets.map(([k, n]) => `<option value="${esc(k)}"${(dr.preset || '') === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`
    + (dav ? fld('服务器地址', 'url', 'url', 'https://cloud.example.com/remote.php/dav/files/me/') + fld('文件夹', 'folder', 'text', 'OpenTick backups') + fld('用户名', 'user', 'text', '') + fld('密码（请使用应用密码）', 'pass', 'password', stored && conn ? '已保存在' + stored : '')
      : fld('终端节点', 'endpoint', 'url', 'https://s3.example.com') + fld('区域', 'region', 'text', 'us-east-1（R2：auto）') + fld('存储桶', 'bucket', 'text', 'my-backups') + fld('存储桶中的文件夹', 'prefix', 'text', 'opentick-backups/') + fld('访问密钥 ID', 'access', 'text', '') + fld('秘密访问密钥', 'pass', 'password', stored && conn ? '已保存在' + stored : ''))
    + `</div><div class="mrow tight"><button class="btn sm pri" data-m="bk-srv-save"${BKS.busy || !sup.ok ? ' disabled' : ''}>${BKS.busy ? '正在测试…' : '保存并测试连接'}</button></div>`
    + (BKS.note && BKS.noteKind === kind ? `<p class="${BKS.noteOk ? 'hint' : 'bk-err'}" role="${BKS.noteOk ? 'status' : 'alert'}">${esc(BKS.note)}</p>` : '')
    + (cur.caps ? `<p class="hint">${esc(bksCapsLine(cur.caps))}</p>` : '')
    + `<p class="hint">${dav ? 'Nextcloud、ownCloud、Synology、QNAP、Box、pCloud、Koofr、Yandex Disk 和大多数 NAS 设备都支持 WebDAV。' : '适用于任何提供 S3 API 的服务。'} The ${dav ? '密码' : '秘密密钥'} 保存在${esc(stored || (secretWhere ? secretWhere() : '此设备的存储空间'))}中，绝不保存在你的数据、备份或日志中。${TAURI() ? '' : ' 在浏览器中，服务器必须允许 OpenTick 地址的 CORS 请求；桌面和移动应用不需要。'}</p>`
    + (sealed ? `<p class="hint">每个备份在上传前都会<b>在此设备上加密</b>：服务器存储的是它无法读取的文件。</p>`
      : `<p class="bk-err" role="alert">备份加密已关闭，因此此服务器可以读取你的备份。请先开启<b>加密</b>（数据与同步），或：</p><label class="chkl"><input type="checkbox" data-bks="plainok" data-kind="${kind}"${c.plainOk ? ' checked' : ''}> 仍将未加密备份上传到此处</label>`)
    + '</div>';
}
function bksChange(el) {
  const k = el.dataset.bks, kind = el.dataset.kind === 's3' ? 's3' : 'webdav'; if (!k) return false;
  if (k === 'plainok') { bkPut({ plainOk: el.checked }); bkPaint(); return true; }
  const dr = BKS.draft[kind] = BKS.draft[kind] || {};
  if (k === 'pass') { BKS.draft.pass[kind] = el.value; return true; } // held in memory until Save; never painted back into the page
  if (k === 'preset') { dr.preset = el.value; const pr = (kind === 'webdav' ? DAV_PRESETS : BKS_S3).find(x => x[0] === el.value); if (pr && pr[2]) dr[kind === 'webdav' ? 'url' : 'endpoint'] = pr[2]; if (kind === 's3' && el.value === 'r2') dr.region = 'auto'; bkPaint(); return true; }
  dr[k] = el.value; return true;
}
async function bksSave(kind) {
  if (BKS.busy) return; const dav = kind === 'webdav', dr = BKS.draft[kind] || {}, cur = bksCfg()[kind], pass = BKS.draft.pass[kind];
  const val = k => String(dr[k] != null ? dr[k] : cur[k] || '').trim();
  const next = dav ? { url: val('url'), user: val('user'), folder: val('folder') || 'OpenTick backups' } : { endpoint: val('endpoint'), region: val('region'), bucket: val('bucket'), access: val('access'), prefix: val('prefix') || 'opentick-backups/' };
  const note = (ok, msg) => { BKS.note = msg; BKS.noteOk = ok; BKS.noteKind = kind; bkPaint(); return ok; };
  const bad = bksUrlCheck(dav ? next.url : next.endpoint); if (bad) return note(false, bad);
  if (!dav && (!next.bucket || !next.access)) return note(false, '请输入存储桶和访问密钥 ID。');
  let secret = pass != null && pass !== '' ? pass : await bksSecret(kind);
  if (secret == null) { if (dav && !next.user) secret = ''; else return note(false, dav ? '请输入密码。' : '请输入秘密访问密钥。'); }
  BKS.busy = true; BKS.note = ''; bkPaint();
  try {
    const res = await bksProbe(kind, { ...cur, ...next }, secret);
    if (!res.ok) { bksPut(kind, { ...next, ok: false, caps: res.caps, tested: Date.now() }); return note(false, '未保存为备份位置：' + res.msg); }
    let where = cur.store || ''; if (pass != null && pass !== '' || BKS.sec[kind] === undefined) { where = await credPut(bksCredId(kind), dav ? { pass: secret } : { secret }); BKS.sec[kind] = secret; }
    bksPut(kind, { ...next, ok: true, caps: res.caps, tested: Date.now(), store: where });
    BKS.draft.pass[kind] = ''; BKS.draft[kind] = {}; logI('backup', '备份服务器已连接', { kind, caps: res.caps, store: where });
    note(true, res.msg);
    return true;
  } catch (e) { return note(false, String((e && e.message) || e).slice(0, 300)); }
  finally { BKS.busy = false; bkPaint(); }
}
function bksAct(a, b, m) {
  const ed = bkEditing(), kind = ed === 's3' ? 's3' : ed === 'webdav' ? 'webdav' : '', extra = BK.adding === kind;
  if (a === 'bk-srv-save' && kind) { (async () => { const was = BK_DEST[kind].connected(); if (await bksSave(kind)) { if (extra) toast(await planAdopt(kind)); else if (!was) { toast('正在创建首次备份…'); const r = await backupRun({ manual: true }); toast(bkDoneText(r)); } } })(); return true; }
  if (a === 'bk-srv-forget' && kind) { (async () => { if (await askConfirm('断开与此服务器的连接？OpenTick 将停止备份到那里并忘记登录信息。服务器上已有的备份会保留在原处。', '断开连接')) { await BK_DEST[kind].forget(); if (typeof planRemove === 'function') planRemove(kind); if (bkLocal().dest === kind) bkPut({ on: false, dest: 'none', last: 0, next: 0, err: '', errKind: '', fp: '' }); bkPaint(); toast('已断开连接'); } })(); return true; }
  return false;
}

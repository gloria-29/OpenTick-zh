/* OpenTick library account (0.10.1): the OPTIONAL link between this device and the pack library's website, for rating packs there and for the website to show which library packs
   this person already has. Everything here is off until the person links a device, and the installed-pack list is a second, separate switch that is off until they turn it on.
   The service and what it keeps: the pack library's docs/service.md.

   Linking is by PAIRING, not by a password and not through the sync account: the website shows a short code (or a link, opentick://library/pair?code=…&site=…), the person confirms it
   here, on a screen that says who asked and what will happen, and this device makes a key pair (ECDSA P-256). The private half is made NON-EXTRACTABLE: it is held in this device's
   IndexedDB as a CryptoKey that OpenTick itself cannot read back out, is not part of the person's data, is not in a backup, is never synced and never leaves the device. The device
   proves it holds the key by signing the code. The website learns only the public half, a random account id, a device name the person chose, and (switch two) which library packs
   (their library id and version, nothing a pack holds and nothing the person wrote) are on this device. Every later request is signed with the key (method, address, time, a
   one-time number and a hash of the body), so it cannot be replayed or changed.

   What is NEVER involved: the sync account, the passphrase, any encryption key, any task, note, entry or file, a pack that came from a file. Encryption turned on changes nothing here:
   only library ids and versions are sent, and nothing is sent while the app is locked.

   OpenTick only links to the service the LIBRARY ITSELF publishes (index.json "service"): a link or code that names any other address is refused, so a link from somewhere else cannot point
   this device at a stranger's server.

   Stored on this device only (never uploaded by sync, never in a backup): localStorage opentick.libacct.v1 = { site, device, label, at, share, sent } and the key in IndexedDB. */
const LA_KEY = 'opentick.libacct.v1', LA_IDB = 'libacct-key';
const LA = { timeout: 10000, busy: false, timer: 0, debounce: 0, every: 24 * 3600e3 };
const LA_CATS = [['bug', '某项功能不正常'], ['broken', '已损坏或无法添加'], ['docs', '文字或说明有误'], ['compat', '与我的版本或设备不兼容'], ['security', '有危险行为（安全问题）'], ['harmful', '有害或违反规则'], ['other', '其他问题']];
const laSite = u => (typeof pkstUrlOk === 'function' ? pkstUrlOk(u) : '');
const laHost = u => { try { return new URL(u).host; } catch (e) { return ''; } };
const laHex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const laB64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const laClean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const laCan = () => typeof crypto !== 'undefined' && !!crypto.subtle && typeof indexedDB !== 'undefined' && typeof idb === 'function';

function laCfg() { // the stored link, made safe to read; null when this device is not linked
  try {
    const c = JSON.parse(localStorage.getItem(LA_KEY) || 'null'); if (!c || typeof c !== 'object') return null;
    const site = laSite(c.site); if (!site || !/^dev_[0-9A-HJKMNP-TV-Z]{20}$/.test(c.device || '')) return null;
    const s = c.sent && typeof c.sent === 'object' ? { at: +c.sent.at || 0, n: +c.sent.n || 0, ok: c.sent.ok !== false, k: String(c.sent.k || '').slice(0, 20), why: laClean(c.sent.why, 120) } : null;
    return { site, device: c.device, label: laClean(c.label, 60), at: +c.at || 0, share: c.share === true, sent: s };
  } catch (e) { return null; }
}
function laSave(c) { try { if (c) localStorage.setItem(LA_KEY, JSON.stringify(c)); else localStorage.removeItem(LA_KEY); } catch (e) { /* storage off: nothing is remembered, so nothing stays linked */ } }
const laKeyGet = async () => { try { return (await idb('readonly', s => s.get(LA_IDB))) || null; } catch (e) { return null; } };
const laKeyPut = k => idb('readwrite', s => s.put(k, LA_IDB));
const laKeyDel = async () => { try { await idb('readwrite', s => s.delete(LA_IDB)); } catch (e) { /* nothing to delete */ } };

function laPlatform() {
  const ua = (typeof navigator !== 'undefined' && ((navigator.platform || '') + ' ' + (navigator.userAgent || ''))) || '';
  if (typeof isAndroidApp === 'function' && isAndroidApp() || /Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'; if (/Win/i.test(ua)) return 'windows'; if (/Mac/i.test(ua)) return 'macos'; if (/Linux|X11/i.test(ua)) return 'linux'; return 'web';
}
const LA_PLAT = { windows: 'Windows', macos: 'Mac', linux: 'Linux', android: 'Android', ios: 'iPhone 或 iPad', web: '浏览器' };

// one request to the service. Never throws: { status, data } with status 0 when it could not be reached
async function laCall(site, method, path, { body, headers = {} } = {}) {
  let timer;
  try {
    const r = await Promise.race([httpx(method, site + path, { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timed out')), LA.timeout); })]);
    let data = null; try { data = r.status === 204 ? null : await r.json(); } catch (e) { data = null; }
    return { status: r.status || 0, data };
  } catch (e) { return { status: 0, data: null }; } finally { clearTimeout(timer); }
}
const laErr = r => laClean(r && r.data && r.data.error, 200);
async function laSign(key, text) { return laB64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(text))); }
// a request the device signs: method, address (with its query), the time, a one-time number and a hash of the body, so it cannot be replayed or changed
async function laSigned(c, method, path, obj) {
  const key = await laKeyGet(); if (!key) return { status: 0, data: null, nokey: true };
  const body = obj === undefined ? '' : JSON.stringify(obj), u = new URL(c.site + path), ts = Math.floor(Date.now() / 1000), nonce = laB64u(crypto.getRandomValues(new Uint8Array(12)));
  const hash = laHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)));
  const sig = await laSign(key, `${method}\n${u.pathname}${u.search}\n${ts}\n${nonce}\n${hash}`);
  return laCall(c.site, method, path, { body: body === '' ? undefined : body, headers: { Authorization: `OTDevice ${c.device}.${ts}.${nonce}.${sig}` } });
}

/* ---------- linking ---------- */
// the library's own service address: asks for the public index file (the person just pressed something that needs it)
async function laLibrarySite() { try { const ix = await pkIndex(); return laSite(ix && (ix.service || ix.usage)); } catch (e) { return ''; } }
function laDefaultName() { return LA_PLAT[laPlatform()] || '此设备'; }
async function lacctLink({ code, site, name }) {
  if (laCfg()) return { ok: false, error: '此设备已关联。请先取消关联。' };
  if (!laCan()) return { ok: false, error: '此设备无法生成关联所需的密钥。' };
  const c = typeof pkCode === 'function' ? pkCode(code) : ''; if (!c) return { ok: false, error: '代码为 8 位字母和数字，例如 K7QM-3XRD。' };
  const own = await laLibrarySite(); if (!own) return { ok: false, error: '扩展包库目前没有登录服务，或无法连接。' };
  if (site && laSite(site) !== own) { logW('library', 'a pairing link named another address and was refused'); return { ok: false, error: '该代码指向的服务与扩展包库公布的服务不同（' + laHost(site) + '），OpenTick 不会使用它。' }; }
  const label = (laClean(name, 30) || laDefaultName()) + ' (OpenTick ' + APP_VERSION + ')';
  let pair; try { pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']); } catch (e) { return { ok: false, error: '此设备无法生成密钥。' }; }
  let pub; try { const j = await crypto.subtle.exportKey('jwk', pair.publicKey); pub = { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; } catch (e) { return { ok: false, error: '此设备无法生成密钥。' }; }
  try { await laKeyPut(pair.privateKey); } catch (e) { return { ok: false, error: '此设备无法保存密钥，因此无法关联。' }; }
  const r = await laCall(own, 'POST', '/v1/pair/complete', { body: JSON.stringify({ code: c, publicKey: pub, label, proof: await laSign(pair.privateKey, 'pair:' + c) }) });
  const dev = r.status === 200 && r.data && /^dev_[0-9A-HJKMNP-TV-Z]{20}$/.test(r.data.device || '') ? r.data.device : '';
  if (!dev) {
    await laKeyDel(); logW('library', 'linking failed', { status: r.status });
    return { ok: false, error: r.status === 0 ? '无法连接扩展包库。请检查连接后重试。' : r.status === 404 ? '该代码已失效。请在网站上获取新代码。' : r.status === 409 ? '此设备已关联到另一个扩展包库账号。请先在那边取消关联。' : r.status === 429 ? '刚刚尝试次数过多。请等几分钟。' : (laErr(r) || '扩展包库未接受该代码。') };
  }
  laSave({ site: own, device: dev, label, at: Date.now(), share: false, sent: null }); logI('library', 'device linked', { host: laHost(own) });
  return { ok: true, label };
}
// unlinking: the key and the link are deleted here whatever happens, and the service is told if it can be reached
async function lacctUnlink() {
  const c = laCfg(); if (!c) { await laKeyDel(); return { told: true }; }
  let told = false; try { const r = await laSigned(c, 'DELETE', '/v1/device/self'); told = r.status === 204 || r.status === 200 || r.status === 401; } catch (e) { told = false; }
  await laKeyDel(); laSave(null); clearTimeout(LA.timer); clearTimeout(LA.debounce); logI('library', 'device unlinked', { told });
  return { told };
}
// "Delete all data": this device is unlinked as well (the person's other devices are not touched)
function lacctForget() { try { if (laCfg()) lacctUnlink(); } catch (e) { /* best effort */ } }

/* ---------- the installed list (switch two) ---------- */
function laInstalledList() { // library packs that are installed on this device: their library id and version, nothing else
  const out = [];
  for (const r of (S.packs || [])) { if (!r || typeof r.packId !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.packId) || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(r.version || ''))) continue; if (typeof pkstEligible === 'function' && pkstEligible(r.packId)) out.push({ id: r.packId, version: String(r.version) }); }
  return out.slice(0, 200).sort((a, b) => a.id.localeCompare(b.id));
}
async function lacctPush(force) {
  try {
    const c = laCfg(); if (!c || !c.share || LA.busy) return; if (typeof Vault !== 'undefined' && Vault.locked) return; // nothing is read or sent while the app is locked
    const list = laInstalledList(), k = String(typeof cyrb53 === 'function' ? cyrb53(JSON.stringify(list)) : JSON.stringify(list).length);
    if (!force && c.sent && c.sent.ok && c.sent.k === k && Date.now() - c.sent.at < LA.every) return; // nothing changed since the last time
    LA.busy = true;
    const r = await laSigned(c, 'PUT', '/v1/me/installed', { packs: list, bundles: [] }); LA.busy = false;
    const now = laCfg(); if (!now || !now.share) return; // unlinked, or switched off, while the request was out
    if (r.status === 200) { laSave({ ...now, sent: { at: Date.now(), n: list.length, ok: true, k, why: '' } }); logI('library', 'installed packs sent', { count: list.length }); return; }
    if (r.status === 401 && /not linked/i.test(laErr(r))) { await laKeyDel(); laSave(null); logW('library', 'this device is no longer linked at the service'); if (typeof toast === 'function') toast('此设备已从你的扩展包库账号中移除，因此这里也已取消关联'); return; }
    const why = r.status === 401 && /clock/i.test(laErr(r)) ? '此设备的时钟偏差过大。' : r.status === 0 ? '无法连接扩展包库。' : r.status === 429 ? '扩展包库正忙。' : '扩展包库未接收（' + r.status + '）。';
    laSave({ ...now, sent: { at: Date.now(), n: list.length, ok: false, k: '', why } }); logW('library', 'sending installed packs failed', { status: r.status });
    clearTimeout(LA.timer); LA.timer = setTimeout(() => lacctPush(false), 10 * 60e3); if (LA.timer && LA.timer.unref) LA.timer.unref();
  } catch (e) { LA.busy = false; logW('library', 'sending installed packs failed', { err: e }); }
}
// called whenever a pack was added, removed or updated: the list is sent a few seconds later (once), only while the switch is on
function lacctChanged() { try { const c = laCfg(); if (!c || !c.share) return; clearTimeout(LA.debounce); LA.debounce = setTimeout(() => lacctPush(false), 5000); if (LA.debounce && LA.debounce.unref) LA.debounce.unref(); } catch (e) { /* never in the way */ } }
async function laSetShare(on) {
  const c = laCfg(); if (!c || c.share === !!on) return;
  laSave({ ...c, share: !!on, sent: on ? c.sent : null }); logI('library', on ? 'sharing installed packs turned on' : 'sharing installed packs turned off');
  if (on) await lacctPush(true); else { clearTimeout(LA.timer); clearTimeout(LA.debounce); await laSigned(c, 'DELETE', '/v1/me/installed'); } // off: the list at the library is emptied too (best effort)
}
if (typeof setTimeout === 'function' && typeof document !== 'undefined') { const t = setTimeout(() => { try { lacctPush(false); } catch (e) { /* later */ } }, 30000); if (t && t.unref) t.unref(); }

/* ---------- the screens ---------- */
const laSay = (el, t, bad) => { if (!el) return; el.textContent = t || ''; el.classList.toggle('bad', !!bad); el.setAttribute('role', bad ? 'alert' : 'status'); };
// the consent screen: from a link (code and site given) or from Settings (the person types the code)
function lacctOffer(given, back) {
  const own = given && given.site ? laHost(given.site) : '', fromLink = !!(given && given.code);
  if (laCfg()) { toast('此设备已关联到扩展包库'); return; }
  openModal(`<h3>${ic('user', 18)} 将此设备关联到扩展包库</h3>`
    + `<p class="hint">${fromLink ? '扩展包库网站请求关联此设备' + (own ? '（<b>' + esc(own) + '</b>）' : '') + '。' : '请输入在扩展包库网站点击<b>登录</b>后显示的代码。'}关联后，你可以<b>在网站上为扩展包评分</b>；之后若开启相应选项，网站还能显示你已拥有的扩展包库扩展包。</p>`
    + `<label class="fld" style="display:block;margin:6px 0"><span class="hint">网站上的代码</span><input id="la-c" class="pkl-in" value="${esc(given && given.code ? given.code : '')}" placeholder="XXXX-XXXX" maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="网站上的代码"></label>`
    + `<label class="fld" style="display:block;margin:6px 0"><span class="hint">此设备名称（显示在网站上）</span><input id="la-n" style="width:100%" value="${esc(laDefaultName())}" maxlength="30" autocomplete="off" aria-label="此设备名称"></label>`
    + `<details class="pkst-d"><summary>具体会发生什么</summary><div class="hint"><p style="margin-top:6px">此设备会生成一对<b>密钥</b>。私钥留在本设备上，无法读出，也绝不会同步或备份。OpenTick 会发送代码、公钥和上面的设备名称，并通过对代码签名来证明持有私钥。</p><p>网站随后会知道一个随机账号 id、你在网站上填写的名字（如有）、此设备名称及其公钥。<b>不会</b>知道你的任务、笔记、同步账号、口令、加密密钥或你写的任何内容。没有密码，也没有电子邮箱。你可以随时在这里取消关联，并在网站上删除账号。</p><p>OpenTick 只会关联到扩展包库自己公布的服务。指向其他地址的代码会被拒绝。</p></div></details>`
    + `<p class="pkl-msg" id="la-e" role="status"></p>`
    + `<div class="mact"><button type="button" data-m="no">取消</button><button type="button" class="pri" data-m="ok" id="la-ok">关联此设备</button></div>`, m => {
    const e = $('#la-e', m), ok = $('#la-ok', m), cin = $('#la-c', m); let busy = false;
    const go = async () => {
      if (busy) return; busy = true; ok.disabled = true; laSay(e, '正在关联…');
      try {
        const r = await lacctLink({ code: cin.value, site: given && given.site, name: $('#la-n', m).value }); if (!m.isConnected) return;
        if (!r.ok) return laSay(e, r.error, true);
        closeModal(); toast('此设备已关联到扩展包库'); if (typeof back === 'function') back();
      } finally { busy = false; ok.disabled = false; }
    };
    m.onclick = ev => { const b = ev.target.closest('[data-m]'); if (!b) { if (ev.target.classList.contains('mback')) { closeModal(); if (typeof back === 'function') back(); } return; } if (b.dataset.m === 'ok') go(); else { closeModal(); if (typeof back === 'function') back(); } };
    cin.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } };
    (fromLink ? ok : cin).focus();
  });
}

/* ---------- Settings → Sections & packs ---------- */
function lacctSettingsHtml() {
  const c = laCfg(), can = laCan();
  const head = `<h4 class="mh">扩展包库账号</h4><p class="hint" style="margin-top:0">可选。关联此设备后，你可以<b>在扩展包库网站上为扩展包评分和评价</b>，并在那里查看已拥有的扩展包。浏览、添加或更新扩展包从来不需要它。在关联设备之前不会发送任何内容，你的任务、笔记、同步账号和口令也绝不会涉及。</p>`;
  if (!c) return head + `<div class="pk-r pkst-r"><span class="pk-ic">${ic('user', 18)}</span><span class="pk-n"><b>未关联</b><small>${can ? '在扩展包库网站点击<b>登录</b>，然后在此输入代码或打开其链接。' : '此设备无法生成关联所需的密钥。'}</small></span><button type="button" class="btn sm${can ? ' pri' : ''}" data-m="lalink"${can ? '' : ' disabled'}>关联此设备…</button></div>`;
  const s = c.sent, line = c.share ? (s ? (s.ok ? `上次发送 ${esc(fmtStamp(s.at, { year: true }))}：${s.n} 个扩展包。` : `发送失败：${esc(s.why)}稍后会重试。`) : '尚未发送。') : '未共享。网站看不到你拥有哪些扩展包。';
  return head + `<div class="pk-r pkst-r"><span class="pk-ic">${ic('user', 18)}</span><span class="pk-n"><b>已关联</b><small>${esc(c.label || '此设备')} · 扩展包库服务 ${esc(laHost(c.site))}${c.at ? ' · 自 ' + esc(new Date(c.at).toLocaleDateString()) + ' 起' : ''}</small></span><button type="button" class="btn sm" data-m="launlink">取消关联</button></div>`
    + `<label class="chkl"><input type="checkbox" data-lacct="share"${c.share ? ' checked' : ''}> 与我的扩展包库账号共享已安装的扩展包</label><p class="hint">${line}默认关闭。开启后，OpenTick 会发送此设备上每个来自扩展包库的扩展包的<b>扩展包库 id 和版本</b>（例如 <code>reading-tracker</code> 1.2.0），不会发送扩展包保存的或你写的任何内容。开启加密时同样如此，应用锁定时不会发送任何内容。关闭后会清空扩展包库那边的列表。</p>`
    + `<details class="pkst-d"><summary>扩展包库具体保存什么</summary><div class="hint"><p style="margin-top:6px">一个随机账号 id、你在网站上填写的名字（如有）、此设备名称及其公钥、你的评价，以及（仅当勾选上面的框时）扩展包库扩展包及版本列表。没有电子邮箱、密码、IP 地址、任务或笔记。在这里取消关联会删除本设备上的密钥，并从扩展包库移除此设备。网站上的<b>删除我的账号</b>会一次性移除全部内容。</p></div></details>`;
}
function lacctAct(a, b, m, back) {
  if (a === 'lalink') { closeModal(); lacctOffer(null, back); return true; }
  if (a === 'launlink') {
    (async () => { if (!(await askConfirm('将此设备与扩展包库账号取消关联吗？你的评分会留在网站上，直到你在那里删除账号。', '取消关联'))) return; const r = await lacctUnlink(); toast(r.told ? '此设备已取消关联' : '已在此处取消关联。无法连接扩展包库，请也在网站上移除此设备'); if (typeof back === 'function') back(); })(); return true;
  }
  return false;
}
function lacctChange(el, m) {
  if (!el || !el.dataset || el.dataset.lacct !== 'share') return false;
  laSetShare(!!el.checked).then(() => { if (typeof openSettings === 'function') openSettings('sections'); }); return true;
}

/* ---------- report a problem with a library pack or bundle ---------- */
// the two small links on a pack or bundle that came from the library (a screen for a pack that came from a file has neither: there is nobody to report it to)
function lacctLinksHtml(entry) { return entry && entry.code ? `<p class="hint pkl-links"><button type="button" class="btn sm" data-m="pkweb">${ic('external-link', 12)} 在网站上打开</button> <button type="button" class="btn sm" data-m="pkreport">${ic('flag', 12)} 报告问题</button></p>` : ''; }
// a click on one of them (true if it was one). The website page of a pack is the library's address with the pack's code after a #; a report closes this screen and comes back to it.
function lacctLinkClick(b, entry, o, reopen) {
  const a = b && b.dataset ? b.dataset.m : ''; if (!entry || !entry.code) return false;
  if (a === 'pkweb') { if (typeof openExternal === 'function' && typeof PKL !== 'undefined') openExternal(typeof pklSiteUrl === 'function' ? pklSiteUrl(entry.code) : PKL.base + '#' + encodeURIComponent(entry.code)); return true; }
  if (a === 'pkreport') { closeModal(); lacctReport(o, reopen); return true; }
  return false;
}
// The sending part of a report, without a screen (so it can be tested): o = { kind: 'pack' | 'bundle', id, version, name, format?, warnings? }, f = { category, description, details }.
// Resolves to { msg, bad, done, fallback }: the sentence to show, whether it is an error, whether it was sent, and whether GitHub's own form should open instead.
// Nothing about the person or their data is sent: what they wrote, and (only if they left it ticked) the OpenTick version, the platform, the pack format and the pack's own warnings.
async function lacctSendReport(o, f) {
  if (!o || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(o.id || '')) return { msg: '无法从这里报告该扩展包。', bad: true };
  const site = await laLibrarySite();
  if (!site) return { msg: '扩展包库目前没有报告服务，将改为打开 GitHub 的表单。', fallback: true };
  const warnings = (Array.isArray(o.warnings) ? o.warnings : []).map(w => laClean(w, 120)).filter(Boolean).slice(0, 10), plat = laPlatform(), cat = LA_CATS.some(c => c[0] === f.category) ? f.category : 'other', text = String(f.description || '').trim().slice(0, 2000);
  const diag = f.details ? { app: APP_VERSION, platform: plat, ...(o.format ? { format: +o.format || 1 } : {}), ...(warnings.length ? { warnings } : {}) } : undefined;
  const body = { kind: o.kind === 'bundle' ? 'bundle' : 'pack', id: o.id, version: /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(o.version || '') ? o.version : 'unknown', category: cat, ...(text ? { description: text } : {}), ...(diag ? { diagnostics: diag } : {}) };
  const r = await laCall(site, 'POST', '/v1/issues', { body: JSON.stringify(body) }), d = r.data || {};
  if (r.status === 0) return { msg: '无法连接扩展包库。请稍后重试。', bad: true };
  if (r.status === 429) return { msg: '你刚刚已发送了几份报告。请稍后重试。', bad: true };
  if (r.status !== 200 && r.status !== 202) return { msg: laErr(r) || '报告未被接受。', bad: true };
  logI('library', 'problem report sent', { kind: body.kind, category: body.category, private: d.private === true });
  return { done: true, msg: d.private ? '谢谢。此报告已保密保存。' : d.duplicate ? '今天已报告过此问题。谢谢。' : d.queued ? '谢谢。报告已保存，稍后会转交。' : '谢谢。此报告已在 GitHub 上公开' + (Number.isInteger(d.issue) ? '，为 issue #' + d.issue : '') + '。' };
}
// the screen. o as above
function lacctReport(o, back) {
  if (!o || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(o.id || '')) return;
  const warnings = (Array.isArray(o.warnings) ? o.warnings : []).map(w => laClean(w, 120)).filter(Boolean).slice(0, 10), plat = laPlatform();
  openModal(`<h3>${ic('flag', 18)} 报告 ${esc(o.name || o.id)} 的问题</h3>`
    + `<p class="hint">除安全报告外，其他报告都会成为扩展包库 GitHub 上的<b>公开 issue</b>，作者和维护者可以看到并回复。<b>请勿写入任何私人内容。</b></p>`
    + `<label class="fld" style="display:block;margin:6px 0"><span class="hint">是什么问题？</span><select id="lr-c" style="width:100%">${LA_CATS.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select></label>`
    + `<p class="hint" id="lr-s" hidden>安全报告<b>不会公开</b>，只会私下保存给维护者。也请使用 GitHub 的私密漏洞报告功能，这样我们才能回复你。</p>`
    + `<label class="fld" style="display:block;margin:6px 0"><span class="hint">详细说明（可选）</span><textarea id="lr-d" rows="4" maxlength="2000" aria-label="详细说明" placeholder="发生了什么？你期望的结果是什么？"></textarea></label>`
    + `<label class="chkl"><input type="checkbox" id="lr-x" checked> 附带技术详情</label><p class="hint">OpenTick ${esc(APP_VERSION)}, ${esc(LA_PLAT[plat])}${o.format ? '，扩展包格式 ' + esc(o.format) : ''}${warnings.length ? '，以及 OpenTick 为此扩展包显示的 ' + warnings.length + ' 条警告' : ''}。绝不会发送你的任何数据。</p>`
    + `<p class="pkl-msg" id="lr-e" role="status"></p>`
    + `<div class="mact"><button type="button" data-m="no">关闭</button><button type="button" class="pri" data-m="ok" id="lr-ok">发送报告</button></div>`, m => {
    const e = $('#lr-e', m), ok = $('#lr-ok', m); let busy = false;
    $('#lr-c', m).onchange = ev => { $('#lr-s', m).hidden = ev.target.value !== 'security'; };
    const fallback = () => { const u = 'https://github.com/' + (typeof PKL !== 'undefined' ? PKL.repo : 'JebbyCodes/OpenTick-Packs') + '/issues/new?template=pack-problem.yml&title=' + encodeURIComponent('[' + o.id + '] '); if (typeof openExternal === 'function') openExternal(u); };
    const go = async () => {
      if (busy) return; busy = true; ok.disabled = true; laSay(e, '正在发送…');
      try {
        const r = await lacctSendReport(o, { category: $('#lr-c', m).value, description: $('#lr-d', m).value, details: $('#lr-x', m).checked }); if (!m.isConnected) return;
        laSay(e, r.msg, r.bad); if (r.fallback) fallback(); if (r.done) ok.hidden = true;
      } finally { busy = false; ok.disabled = false; }
    };
    m.onclick = ev => { const b = ev.target.closest('[data-m]'); if (!b) { if (ev.target.classList.contains('mback')) { closeModal(); if (typeof back === 'function') back(); } return; } if (b.dataset.m === 'ok') go(); else { closeModal(); if (typeof back === 'function') back(); } };
  });
}

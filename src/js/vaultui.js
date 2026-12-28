/* OpenTick vault screens: the lock screen, Settings → Encryption and the passphrase prompts. The engine (keys, sealing, storage) is in vault.js. */
const VAULT_AUTO = [[0, '从不'], [1, '1 分钟后'], [5, '5 分钟后'], [15, '15 分钟后'], [30, '30 分钟后'], [60, '1 小时后']];
const vaultSay = (el, t) => { if (el) el.textContent = t; };
// strength meter under a "new passphrase" field
function vMeter(p) {
  const st = vStrength(p), msg = p ? st.label + (st.tip ? ' · ' + st.tip : '') : `至少 ${VAULT_PASS_MIN} 个字符。四个或更多互不相关的词语可构成强口令。`;
  return `<div class="pwm s${p ? st.score : 0}" aria-hidden="true"><i></i><i></i><i></i><i></i></div><small class="pwl${p && !st.ok ? ' bad' : ''}">${esc(msg)}</small>`;
}
// a modal that stays open until a spinner-worthy job is done
function vaultBusy(title) {
  openModal(`<h3>${ic('lock', 18)} ${esc(title)}</h3><div class="vk-busy"><span class="vk-spin" aria-hidden="true"></span><span id="vb-t" aria-live="polite">正在处理…</span></div><p class="hint">在此完成之前，请保持 OpenTick 打开。</p>`, null, 'wide');
  return { say: t => vaultSay($('#vb-t'), t), close: closeModal };
}

/* ---------- asking for the passphrase (or the recovery key) ----------
   askSecret({ title, lead, ok, extra, recovery, check }) -> what check() returned, or null when cancelled.
   check(how, secret, modal, say) runs while the dialog shows "正在检查…"; if it throws, its message is shown under the field and the dialog stays. */
function askSecret(o) {
  return new Promise(res => {
    let how = 'p', busy = false;
    openModal(`<h3>${ic('lock', 18)} ${esc(o.title)}</h3>${o.lead ? `<p>${esc(o.lead)}</p>` : ''}
<form id="vs-f" autocomplete="off"><label class="vk-f"><span id="vs-l">口令</span><input type="password" id="vs-i" autocomplete="current-password" autocapitalize="off" spellcheck="false" aria-describedby="vs-e"></label>
<div class="vk-row"><label class="chkl"><input type="checkbox" id="vs-show"> 显示</label>${o.recovery === false ? '' : '<button type="button" class="vk-link" id="vs-alt">改用我的恢复密钥</button>'}</div>
${o.extra || ''}<p class="vk-err" id="vs-e" role="alert"></p>
<div class="mact"><button type="button" data-m="no">取消</button><button class="pri" type="submit" id="vs-ok">${esc(o.ok || '解锁')}</button></div></form>`, m => {
      const i = $('#vs-i', m), err = $('#vs-e', m), ok = $('#vs-ok', m), lab = $('#vs-l', m), alt = $('#vs-alt', m), done = v => { closeModal(); res(v); };
      if (i.focus) i.focus();
      $('#vs-show', m).onchange = e => { i.type = e.target.checked ? 'text' : 'password'; };
      if (alt) alt.onclick = () => {
        how = how === 'p' ? 'r' : 'p'; lab.textContent = how === 'p' ? '口令' : '恢复密钥'; alt.textContent = how === 'p' ? '改用我的恢复密钥' : '改用我的口令';
        i.value = ''; i.placeholder = how === 'r' ? 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX' : ''; i.setAttribute('autocomplete', how === 'r' ? 'off' : 'current-password'); err.textContent = ''; i.focus();
      };
      $('#vs-f', m).onsubmit = async e => {
        e.preventDefault(); if (busy) return;
        const secret = i.value; if (!secret) { err.textContent = how === 'p' ? '请输入你的口令' : '请输入你的恢复密钥'; return; }
        busy = true; ok.disabled = true; ok.textContent = '正在检查…'; err.textContent = '';
        try { done(o.check ? await o.check(how, secret, m, t => { ok.textContent = t; }) : { how, secret }); }
        catch (x) { busy = false; ok.disabled = false; ok.textContent = o.ok || '解锁'; err.textContent = (x && x.message) || '操作失败'; i.select(); }
      };
      m.onclick = e => { const b = e.target.closest('[data-m]'); if ((b || e.target.classList.contains('mback')) && !busy) done(null); };
    }, 'wide');
  });
}
// two new-passphrase fields with a strength meter -> the passphrase, or null
function askNewPass(o) {
  return new Promise(res => {
    openModal(`<h3>${ic('lock', 18)} ${esc(o.title)}</h3>${o.lead ? `<p>${esc(o.lead)}</p>` : ''}
<form id="np-f" autocomplete="off"><label class="vk-f"><span>新口令</span><input type="password" id="np-1" autocomplete="new-password" autocapitalize="off" spellcheck="false"></label><div id="np-m" class="vk-meter">${vMeter('')}</div>
<label class="vk-f"><span>再次输入</span><input type="password" id="np-2" autocomplete="new-password" autocapitalize="off" spellcheck="false"></label>
<div class="vk-row"><label class="chkl"><input type="checkbox" id="np-show"> 显示</label></div><p class="vk-err" id="np-e" role="alert"></p>
<div class="mact"><button type="button" data-m="no">取消</button><button class="pri" type="submit">${esc(o.ok || '保存')}</button></div></form>`, m => {
      const a = $('#np-1', m), b = $('#np-2', m), err = $('#np-e', m), done = v => { closeModal(); res(v); };
      if (a.focus) a.focus();
      a.oninput = () => { $('#np-m', m).innerHTML = vMeter(a.value); err.textContent = ''; };
      $('#np-show', m).onchange = e => { a.type = b.type = e.target.checked ? 'text' : 'password'; };
      $('#np-f', m).onsubmit = e => {
        e.preventDefault(); const st = vStrength(a.value);
        if (!st.ok) { err.textContent = st.tip || '请选择更强的口令'; return; }
        if (a.value !== b.value) { err.textContent = '两次输入的口令不一致'; return; }
        done(a.value);
      };
      m.onclick = e => { if (e.target.closest('[data-m]') || e.target.classList.contains('mback')) done(null); };
    }, 'wide');
  });
}
// open an encrypted backup (or any sealed file of ours): with the key this device holds, or the passphrase typed for it (never kept) -> the text, or null
async function vaultOpenFile(d, kind) {
  if (Vault.keys.has(d.vid)) return vOpen(d, kind);
  if (Vault.cfg && Vault.cfg.id === d.vid && !Vault.key) { if (!(await vaultEnsureKey(true))) return null; return vOpen(d, kind); }
  let out = null;
  const r = await askSecret({ title: '加密备份', lead: '此文件已加密。请输入创建它时使用的口令。该口令仅用于打开此文件，不会被保存。', ok: '打开', check: async (how, secret) => { out = await vFileOpen(d, kind, how, secret); return true; } });
  return r ? out : null;
}

/* ---------- getting the key back ---------- */
async function vaultAdoptKey(key) {
  Vault.keys.set(Vault.cfg.id, key); Vault.key = key;
  try { if (Vault.locked) await vaultOpenData(); }
  catch (e) { Vault.keys.delete(Vault.cfg.id); Vault.key = null; throw e; }
  await syncSecretsLoad(); if (typeof cloudSecretsLoad === 'function') await cloudSecretsLoad();
  if (Vault.cfg.remember) await vRememberPut(key);
  if (Vault.cfg.mig) vaultReseal().then(() => { Vault.cfg.mig = 0; vaultSaveCfg(); }).catch(() => { /* tried again at the next unlock */ });
  vShareStart(); vShareAnnounce();
  Vault.act = Date.now();
  if (typeof paintSync === 'function') paintSync();
}
// tell the other windows (the desktop mini-widgets) the key, so they open without asking
function vShareAnnounce() { const c = vChan(); if (c && !(typeof WIDGET !== 'undefined' && WIDGET) && Vault.cfg && Vault.key) { try { c.postMessage({ t: 'key', id: Vault.cfg.id, key: Vault.key }); } catch (e) { /* cannot travel */ } } }
// a key without asking: the one kept on this device ("remember me") or, for a widget window, the main window's
async function vaultQuietKey() {
  if (!Vault.cfg) return null;
  if (typeof WIDGET !== 'undefined' && WIDGET) { const k = await vShareAsk(1500); if (k) return k; }
  return Vault.cfg.remember ? await vRememberGet() : null;
}
// make sure the key is here (sync, export …). Quietly if it can be; otherwise by asking when `interactive`.
async function vaultEnsureKey(interactive) {
  if (!Vault.cfg || Vault.key) return true;
  const k = await vaultQuietKey(); if (k) { await vaultAdoptKey(k); return true; }
  if (!interactive) return false;
  const key = await askSecret({ title: '解锁加密', lead: '请输入你的口令以继续。', ok: '解锁', check: async (how, secret) => vUnlockHeader(vaultHeader(), how, secret) });
  if (!key) return false;
  await vaultAdoptKey(key); return true;
}
// a cloud copy (or file) from another vault: type its passphrase to use it here. Your own data is kept and merged.
async function vaultJoinPrompt(header) {
  const had = vaultOn(), local = !(Vault.cfg && Vault.cfg.scopes.local);
  const r = await askSecret({
    title: '解锁云端副本', ok: '解锁并使用',
    lead: had ? '云端副本使用的加密口令与此设备不同。请输入云端口令，将此设备切换到该口令。此处的数据会被保留并合并。' : '云端副本已加密。请输入其口令以在此设备上使用。此处的数据会被保留并合并。',
    extra: local ? '<label class="chkl"><input type="checkbox" id="vj-local" checked> 同时加密存储在此设备上的数据（应用打开时会要求输入口令）</label>' : '',
    check: async (how, secret, m, say) => { const lc = $('#vj-local', m); await vaultJoin(header, how, secret, { local: lc ? lc.checked : true, progress: say }); return true; },
  });
  if (r && typeof appResume === 'function' && APP_STARTED) appResume(true);
  return !!r;
}

/* ---------- the lock screen ---------- */
const LK = { mode: 'p', busy: false, opening: false, err: '' };
function lkHtml() {
  const wg = typeof WIDGET !== 'undefined' && WIDGET;
  if (LK.opening) return `<div class="lk-card opening">${logoHtml(56)}<span class="vk-spin" aria-hidden="true"></span></div>`;
  if (LK.mode === 'reset') return `<div class="lk-card">${logoHtml(48)}<h1>在此设备上重新开始？</h1>
<p class="lk-sub">没有口令或恢复密钥，任何人都无法打开此处的数据。你可以擦除存储在此设备上的内容并重新开始。</p>
<p class="lk-sub"><b>云端内容不会受到任何影响。</b>如果你使用同步，加密副本仍在那里，你的口令可以在任何设备上打开它（包括之后在此设备上）。</p>
<form id="lk-f"><label class="vk-f"><span>输入 <b>ERASE</b> 以确认</span><input id="lk-i" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
<div class="mact"><button type="button" data-lk="back">返回</button><button class="danger" type="submit" id="lk-go" disabled>擦除此设备</button></div></form></div>`;
  const rec = LK.mode === 'r';
  return `<div class="lk-card">${logoHtml(56)}<h1>OpenTick 已锁定</h1>
<p class="lk-sub">${wg ? '在主窗口中解锁 OpenTick，此小组件便会自动打开；或在此处输入口令。' : rec ? '请输入你的恢复密钥。之后系统会要求你选择新口令。' : '你的数据已加密。请输入口令以打开。'}</p>
<form id="lk-f" autocomplete="off"><label class="vk-f"><span>${rec ? '恢复密钥' : '口令'}</span><input type="password" id="lk-i" ${rec ? 'placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autocomplete="off"' : 'autocomplete="current-password"'} autocapitalize="off" spellcheck="false"${LK.busy ? ' disabled' : ''}></label>
<div class="vk-row"><label class="chkl"><input type="checkbox" id="lk-show"> 显示</label></div>
<p class="vk-err" id="lk-e" role="alert">${esc(LK.err)}</p>
<button class="pri lk-go" type="submit"${LK.busy ? ' disabled' : ''}>${LK.busy ? '正在解锁…' : '解锁'}</button></form>
<div class="lk-alt">${Vault.cfg && Vault.cfg.r ? `<button type="button" data-lk="mode">${rec ? '使用我的口令' : '使用我的恢复密钥'}</button>` : ''}<button type="button" data-lk="reset">两者都丢失了</button></div></div>`;
}
function lkDraw() {
  const el = $('#lock'); if (!el) return;
  el.innerHTML = lkHtml();
  const i = $('#lk-i', el), f = $('#lk-f', el);
  if (i && i.focus && !LK.busy) i.focus();
  const sh = $('#lk-show', el); if (sh) sh.onchange = e => { i.type = e.target.checked ? 'text' : 'password'; };
  if (f && LK.mode === 'reset') { i.oninput = () => { $('#lk-go', el).disabled = i.value.trim().toUpperCase() !== 'ERASE'; }; f.onsubmit = async e => { e.preventDefault(); if (i.value.trim().toUpperCase() === 'ERASE') await vaultReset(); }; }
  else if (f) f.onsubmit = async e => { e.preventDefault(); if (LK.busy || !i.value) return; await vaultUnlockWith(LK.mode, i.value); };
  el.onclick = e => {
    const b = e.target.closest('[data-lk]'); if (!b) return;
    if (b.dataset.lk === 'mode') { LK.mode = LK.mode === 'r' ? 'p' : 'r'; LK.err = ''; lkDraw(); }
    else if (b.dataset.lk === 'reset') { LK.mode = 'reset'; LK.err = ''; lkDraw(); }
    else if (b.dataset.lk === 'back') { LK.mode = 'p'; lkDraw(); }
  };
}
function vaultShowLock(o = {}) {
  let el = $('#lock'); if (!el) { el = document.createElement('div'); el.id = 'lock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'OpenTick 已锁定'); document.body.appendChild(el); }
  document.body.classList.add('locked');
  const th = Vault.cfg && Vault.cfg.theme; if (th && THEMES.some(t => t[0] === th)) document.documentElement.dataset.theme = th;
  LK.mode = 'p'; LK.busy = false; LK.err = ''; LK.opening = !!o.opening; lkDraw();
}
function vaultHideLock() { const el = $('#lock'); if (el && el.remove) el.remove(); document.body.classList.remove('locked'); }
async function vaultUnlockWith(how, secret) {
  LK.busy = true; LK.err = ''; lkDraw();
  try {
    const key = await vUnlockHeader(vaultHeader(), how, secret);
    await vaultAdoptKey(key); logI('crypto', '已解锁', { with: how === 'r' ? 'recovery key' : 'passphrase' });
    vaultHideLock(); vaultUnlocked();
    if (how === 'r') { const np = await askNewPass({ title: '选择新口令', lead: '你已使用恢复密钥打开数据。请选择新口令，以便下次无需使用恢复密钥。（恢复密钥仍可继续使用。）', ok: '保存口令' }); if (np) { try { await vaultChangePass(secret, 'r', np); toast('口令已更改'); } catch (e) { toast(e.message || '无法更改口令'); } } }
  } catch (e) { logW('crypto', '解锁失败', { with: how === 'r' ? 'recovery key' : 'passphrase', reason: (e && e.vault) || 'error', err: e && e.vault ? null : e }); LK.busy = false; LK.err = e && e.vault ? e.message : '无法解锁：' + ((e && e.message) || e); lkDraw(); }
}
// the data is open: carry on starting the app, or pick up where it was before it locked
function vaultUnlocked() { if (typeof appStart === 'function' && !APP_STARTED) { APP_STARTED = true; appStart(); } else if (typeof appResume === 'function') appResume(); }
// "Lock now", the idle timer, or a phone coming back after a while
async function vaultLockNow() {
  if (!Vault.cfg || !Vault.cfg.scopes.local || Vault.locked || !Vault.key) return;
  flush(); await vDrain(); await syncSecretsDrain();
  if (typeof closeModal === 'function') closeModal();
  Vault.locked = true; Vault.key = null; Vault.keys.clear(); logI('crypto', 'locked');
  if (typeof bgSync === 'function') bgSync(true); // the tray's timetable (if it was allowed) goes now, not at the next refresh
  if (typeof syncSecretsWipe === 'function') syncSecretsWipe();
  clearTimeout(Sync.timer);
  try { for (const u of FILE_URL.values()) URL.revokeObjectURL(u); FILE_URL.clear(); } catch (e) { /* none */ }
  S = vaultPlaceholder(); initSeen();
  U.sel = null; U.noteSel = null; U.q = ''; U.tagSel = []; U.bsel = null;
  for (const id of ['side', 'main', 'detail', 'tabbar']) { const el = document.getElementById ? document.getElementById(id) : null; if (el) el.innerHTML = ''; }
  await vRememberDel(); // locking means locking: the key kept for "remember me" is dropped until the next unlock
  vaultShowLock(); if (typeof paintSync === 'function') paintSync();
}
async function vaultReset() {
  logW('crypto', '保险库重置：正在擦除此设备上的加密数据');
  try { await vRememberDel(); const keys = (await idb('readonly', s => s.getAllKeys())) || []; for (const k of keys) if (/^(snap|file):/.test(k)) await idb('readwrite', s => s.delete(k)); } catch (e) { /* nothing more to erase */ }
  try { for (const k of [VAULT_CFG, VAULT_ENC, KEY, PREMERGE, SYNC_KEY, SYNC_SEC]) localStorage.removeItem(k); } catch (e) { /* none */ }
  if (typeof clWipeAll === 'function') clWipeAll(); // the cloud sign-ins were sealed with the key that is gone
  Vault.cfg = null; Vault.locked = false; Vault.key = null; Vault.keys.clear();
  if (typeof location !== 'undefined' && location.reload) location.reload();
}
// idle and background locking
function vaultIdleStart() {
  if (Vault.idleOn || typeof document === 'undefined' || !document.addEventListener) return; Vault.idleOn = true; Vault.act = Date.now();
  const bump = () => { Vault.act = Date.now(); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(ev, bump, { passive: true, capture: true });
  setInterval(() => vaultIdleCheck(), 10000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) Vault.hiddenAt = Date.now(); else vaultIdleCheck(true); });
}
function vaultIdleCheck(resumed) {
  const c = Vault.cfg; if (!c || !c.scopes.local || !c.auto || Vault.locked || !Vault.key) return;
  const since = resumed && Vault.hiddenAt ? Date.now() - Vault.hiddenAt : Date.now() - (Vault.act || Date.now());
  if (since >= c.auto * 60000) vaultLockNow();
}
// the very start of the app: no vault → start; locked → try the quiet ways, then show the lock screen
async function vaultStart(start) {
  if (!Vault.cfg) { APP_STARTED = true; start(); return; }
  vaultIdleStart(); vShareStart();
  if (!Vault.locked) { APP_STARTED = true; start(); if (!Vault.key) vaultEnsureKey(false).then(ok => { if (ok && typeof paintSync === 'function') paintSync(); }); return; }
  vaultShowLock({ opening: true });
  let key = null; try { key = await vaultQuietKey(); } catch (e) { key = null; }
  if (key) { try { await vaultAdoptKey(key); logI('crypto', '已使用此设备上记住的密钥打开'); vaultHideLock(); vaultUnlocked(); return; } catch (e) { logW('crypto', '记住的密钥已无法打开数据；正在要求输入口令'); } }
  vaultShowLock();
  // a widget window opens by itself when the main window unlocks
  const c = vChan(); if (c && typeof WIDGET !== 'undefined' && WIDGET) c.onmessage = async e => { if (e.data && e.data.t === 'key' && Vault.cfg && e.data.id === Vault.cfg.id && Vault.locked) { try { await vaultAdoptKey(e.data.key); vaultHideLock(); vaultUnlocked(); } catch (err) { /* wrong key */ } } };
}

/* ---------- Settings → Encryption ---------- */
const vScopeLine = c => [c.scopes.local && 'this device', c.scopes.backup && 'backups', c.scopes.sync && 'sync'].filter(Boolean).join(', ');
function vaultSettingsHtml() {
  if (!vaultAvail()) return `<h3>${ic('shield', 18)} 加密</h3><p>此处无法使用加密：它需要安全连接（https），或 OpenTick 桌面/移动应用。</p><div class="mact"><button class="pri" data-v="back">返回</button></div>`;
  const c = Vault.cfg;
  if (!c) return `<h3>${ic('shield', 18)} 加密</h3>
<p>用口令锁定你的数据。OpenTick 会在存储、备份或同步<b>之前</b>使用 AES-256 对其加密，因此任何拿到文件的人（云服务提供方、被盗笔记本电脑、被复制的备份）都无法读取。只有你掌握口令。</p>
<ul class="vk-list"><li>${ic('check', 14)} 任务、笔记、习惯、课程表、附件文件和历史记录</li><li>${ic('check', 14)} 云端副本、导出的备份和自动备份</li><li>${ic('check', 14)} 你的同步登录信息（密码或令牌）</li><li>${ic('check', 14)} 在你使用的每台设备上均可工作；新设备输入口令即可加入</li></ul>
<p class="hint">由你选择加密范围，以及 OpenTick 是否在每次打开时要求输入口令。口令绝不会离开此设备。没有重置功能：请妥善保管为你生成的恢复密钥。</p>
<div class="mact"><button data-v="back">返回</button><button class="pri" data-v="setup">开启加密…</button></div>`;
  const sc = c.scopes, one = (k, t, d) => `<label class="vk-sc"><input type="checkbox" data-vs="${k}"${sc[k] ? ' checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`;
  return `<h3>${ic('shield', 18)} 加密</h3>
<div class="vk-stat ${Vault.key ? 'ok' : 'warn'}">${ic(Vault.key ? 'lock' : 'unlock', 18)}<span><b>${Vault.key ? '已开启并解锁' : '已开启，但已锁定'}</b><small>AES-256-GCM · 口令密钥经 PBKDF2 拉伸 (${(c.kdf.i / 1000) | 0},000 轮） · ${c.r ? '已设置恢复密钥' : '无恢复密钥'}</small></span></div>
<h4 class="mh">加密内容</h4><div class="vk-scopes">
${one('local', '在此设备上', '存储的数据、附件文件、自动备份和你的同步登录信息。OpenTick 打开时会要求输入口令。')}
${one('backup', '备份文件', '导出的备份和下载的备份会保存为加密文件，可在任何设备上用口令打开。')}
${one('sync', '云同步', '你服务器上的文件对服务器及任何能看到它的人都不可读。')}</div>
<h4 class="mh">锁定</h4><div class="form one"><label>自动锁定<select data-vo="auto"${sc.local ? '' : ' disabled'}>${opts(VAULT_AUTO, c.auto)}</select></label></div>
<label class="chkl"><input type="checkbox" data-vo="remember"${c.remember ? ' checked' : ''}> 在此设备上记住我</label>
<p class="hint">${c.remember ? 'OpenTick 打开时不会询问。数据在其文件和备份中保持加密，但任何能使用这台已解锁设备的人都能读取。在共享电脑上请关闭此选项。' : 'OpenTick 每次打开时都会要求输入口令。'}</p>
${isAndroidApp() ? `<label class="chkl"><input type="checkbox" data-vo="widgets"${c.widgets ? ' checked' : ''}${sc.local ? '' : ' disabled'}> 让主屏幕小组件显示今天的任务</label><p class="hint">小组件无法解密任何内容。开启时，会为它们保留一份可读的今日摘要；关闭时，它们会显示“已锁定”。</p>` : ''}
${desktopApp() ? `<label class="chkl"><input type="checkbox" data-vo="tray"${c.tray ? ' checked' : ''}${sc.local ? '' : ' disabled'}> OpenTick 解锁时，在托盘图标中显示我的课程表</label><p class="hint">${sc.local ? '上课时间、科目和教室（不含教师姓名、任务或提醒文本）会显示在托盘菜单和工具提示中，因此任何能看到你屏幕的人都能读取。它们仅保存在内存中，绝不写入文件，并在 OpenTick 锁定时立即消失。锁定时，托盘会显示课程表已隐藏。开启“记住我”后，登录后即可立即显示，无需输入口令。' : '仅当此设备上的数据已加密时才需要：否则托盘已会显示课程表。'}</p>` : ''}
<h4 class="mh">密钥</h4><div class="dgrid">
<button data-v="lock"${sc.local ? '' : ' disabled'}>${ic('lock', 18)}<span><b>立即锁定</b><small>再次要求输入口令</small></span></button>
<button data-v="pass">${ic('key', 18)}<span><b>更改口令</b><small>备份和其他设备可继续工作</small></span></button>
<button data-v="recovery">${ic('shield', 18)}<span><b>恢复密钥</b><small>${c.r ? '生成新的（旧的将失效）' : '生成一个，以防你忘记口令'}</small></span></button>
<button class="dz" data-v="off">${ic('unlock', 18)}<span><b>关闭加密…</b><small>所有内容都会写回为可读形式</small></span></button></div>
<div class="mact"><button class="pri" data-v="back">完成</button></div>`;
}
function openVault() {
  const back = () => { closeModal(); openSettings(); };
  const draw = () => openModal(vaultSettingsHtml(), wire, 'wide');
  const progressRun = async (title, fn) => { const b = vaultBusy(title); try { return await fn(b.say); } finally { /* the caller redraws */ } };
  const needPass = (title, lead) => askSecret({ title, lead, ok: '继续', check: async (how, secret) => { if (how === 'p' ? !(await vaultVerify(secret)) : false) throw vErr('wrong', '该口令不正确'); if (how === 'r') await vUnlockHeader(vaultHeader(), 'r', secret); return { how, secret }; } });
  function wire(m) {
    m.onchange = async e => {
      const el = e.target;
      if (el.dataset.vs) {
        const next = { ...Vault.cfg.scopes, [el.dataset.vs]: el.checked };
        if (!next.local && !next.backup && !next.sync) { el.checked = true; toast('如需全部关闭，请使用“关闭加密”'); return; }
        if (!el.checked) {
          const warn = { local: '此设备上的数据、附件文件和自动备份将再次以可读形式存储，OpenTick 也将停止要求输入口令。', backup: '导出的备份和下载的备份将成为任何人都能读取的普通文件。', sync: '下次同步时，云端副本会被替换为可读副本。你的其他设备在接受它之前会先询问你。' }[el.dataset.vs];
          if (!await askConfirm(warn, '关闭')) { el.checked = true; return; }
        }
        let ok = true; await progressRun('正在更新加密设置', async say => { try { await vaultSetScopes(next, { progress: say }); } catch (err) { ok = false; toast(err.message || '无法更改该设置'); } });
        if (ok && !next.local) Vault.locked = false;
        draw(); if (typeof paintSync === 'function') paintSync(); return;
      }
      if (el.dataset.vo) {
        const k = el.dataset.vo;
        if (k === 'auto') Vault.cfg.auto = +el.value || 0;
        else if (k === 'remember') { Vault.cfg.remember = el.checked; if (el.checked) await vRememberPut(Vault.key); else await vRememberDel(); }
        else if (k === 'widgets') { Vault.cfg.widgets = el.checked; if (typeof widgetPush === 'function') widgetPush(true); }
        else if (k === 'tray') { Vault.cfg.tray = el.checked; if (typeof bgSync === 'function') bgSync(true); }
        try { vaultSaveCfg(); } catch (err) { toast(err.message); }
        if (k === 'remember') draw();
      }
    };
    m.onclick = async e => {
      const b = e.target.closest('[data-v]');
      if (!b) { if (e.target.classList.contains('mback')) back(); return; }
      const a = b.dataset.v;
      if (a === 'back') back();
      else if (a === 'setup') vaultSetup();
      else if (a === 'lock') { closeModal(); await vaultLockNow(); }
      else if (a === 'pass') {
        const cur = await needPass('更改口令', '首先，请输入你当前的口令（或恢复密钥）。'); if (!cur) { draw(); return; }
        const np = await askNewPass({ title: '新口令', lead: '你的数据和备份不会重新加密，只会重新加密保护它们的密钥。其他同步设备会在下次同步时获知新口令。', ok: '更改口令' }); if (!np) { draw(); return; }
        try { await vaultChangePass(cur.secret, cur.how, np); toast('口令已更改'); } catch (err) { toast(err.message || '无法更改口令'); }
        draw();
      } else if (a === 'recovery') {
        const cur = await needPass('新恢复密钥', '生成新恢复密钥意味着旧的将失效。首先，请输入你的口令。'); if (!cur) { draw(); return; }
        try { const text = await vaultNewRecovery(cur.secret, cur.how); vaultShowRecovery(text, draw); } catch (err) { toast(err.message || '无法生成恢复密钥'); draw(); }
      } else if (a === 'off') {
        const cur = await needPass('关闭加密', '所有内容都会写回为可读形式：存储的数据、文件、备份，以及（如果同步已开启）云端副本。首先，请输入你的口令。'); if (!cur) { draw(); return; }
        if (!await askConfirm('关闭加密？从现在起，你的数据将以可读形式存储、备份和同步。你的其他设备在接受未加密的云端副本之前会先询问。', '关闭')) { draw(); return; }
        const busy = vaultBusy('正在关闭加密');
        try { await vaultDisable({ progress: busy.say }); if (Sync.on) { busy.say('正在更新云端副本'); await syncNow(false); } closeModal(); toast('加密已关闭'); } catch (err) { closeModal(); toast(err.message || '无法关闭加密'); }
        if (typeof paintSync === 'function') paintSync(); openVault();
      }
    };
  }
  draw();
}
// the guided "turn it on" dialog
function vaultSetup() {
  openModal(`<h3>${ic('shield', 18)} 开启加密</h3>
<form id="vk-f" autocomplete="off"><label class="vk-f"><span>选择口令</span><input type="password" id="vk-1" autocomplete="new-password" autocapitalize="off" spellcheck="false"></label><div id="vk-m" class="vk-meter">${vMeter('')}</div>
<label class="vk-f"><span>再次输入</span><input type="password" id="vk-2" autocomplete="new-password" autocapitalize="off" spellcheck="false"></label>
<div class="vk-row"><label class="chkl"><input type="checkbox" id="vk-show"> 显示</label></div>
<h4 class="mh">加密内容</h4><div class="vk-scopes">
<label class="vk-sc"><input type="checkbox" id="vk-s-local" checked><span><b>在此设备上</b><small>存储的数据、附件文件、自动备份。应用打开时会要求输入口令。</small></span></label>
<label class="vk-sc"><input type="checkbox" id="vk-s-backup" checked><span><b>备份文件</b><small>导出的备份和下载的备份。</small></span></label>
<label class="vk-sc"><input type="checkbox" id="vk-s-sync" checked><span><b>云同步</b><small>你服务器上的文件${Sync.on ? '' : '（当你开启同步时）'}.</small></span></label></div>
<label class="chkl vk-rem"><input type="checkbox" id="vk-rem"> 在此设备上记住我 <small>（不要每次都要求输入口令）</small></label>
<label class="chkl vk-ack"><input type="checkbox" id="vk-ack"> 我理解，如果口令和恢复密钥都丢失，我的加密数据将无法被任何人恢复，包括 OpenTick。</label>
<p class="vk-err" id="vk-e" role="alert"></p>
<div class="mact"><button type="button" data-v="cancel">取消</button><button class="pri" type="submit" id="vk-go" disabled>开启</button></div></form>`, m => {
    const a = $('#vk-1', m), b = $('#vk-2', m), ack = $('#vk-ack', m), go = $('#vk-go', m), err = $('#vk-e', m);
    if (a.focus) a.focus();
    const upd = () => { go.disabled = !(ack.checked && vStrength(a.value).ok && a.value === b.value); };
    a.oninput = () => { $('#vk-m', m).innerHTML = vMeter(a.value); err.textContent = ''; upd(); };
    b.oninput = upd; ack.onchange = upd;
    $('#vk-show', m).onchange = e => { a.type = b.type = e.target.checked ? 'text' : 'password'; };
    m.onclick = e => { if (e.target.closest('[data-v=cancel]') || e.target.classList.contains('mback')) openVault(); };
    $('#vk-f', m).onsubmit = async e => {
      e.preventDefault(); if (go.disabled) return;
      const scopes = { local: $('#vk-s-local', m).checked, backup: $('#vk-s-backup', m).checked, sync: $('#vk-s-sync', m).checked };
      if (!scopes.local && !scopes.backup && !scopes.sync) { err.textContent = '请至少选择一项要加密的内容'; return; }
      const remember = $('#vk-rem', m).checked, pass = a.value, busy = vaultBusy('正在加密你的数据');
      try {
        busy.say('正在生成你的密钥…');
        const rec = await vaultEnable(pass, scopes, { remember, progress: t => busy.say(t) });
        closeModal(); if (typeof paintSync === 'function') paintSync();
        vaultShowRecovery(rec, () => { openVault(); if (Sync.on) syncNow(false); });
      } catch (x) { closeModal(); toast((x && x.message) || '无法开启加密'); vaultSetup(); }
    };
  }, 'wide');
}
// shown once: the only other way into the data
function vaultShowRecovery(text, after) {
  openModal(`<h3>${ic('key', 18)} 保存你的恢复密钥</h3>
<p>如果你忘记口令，此密钥是重新访问数据的唯一其他途径。它只显示<b>一次</b>：OpenTick 不保留可读副本。请将其存放在安全且离线的地方，例如密码管理器或打印件。任何持有它的人都能打开你的数据。</p>
<div class="vk-key" id="vk-key" tabindex="0">${esc(text)}</div>
<div class="mrow"><button data-v="copy">${ic('copy', 14)} 复制</button><button data-v="save">${ic('download', 14)} 保存为文件</button></div>
<label class="chkl vk-ack"><input type="checkbox" id="vk-ok"> 我已将恢复密钥保存在安全的地方</label>
<div class="mact"><button class="pri" data-v="done" id="vk-done" disabled>完成</button></div>`, m => {
    const ok = $('#vk-ok', m), done = $('#vk-done', m);
    ok.onchange = () => { done.disabled = !ok.checked; };
    m.onclick = async e => {
      const b = e.target.closest('[data-v]'); if (!b) return; const a = b.dataset.v;
      if (a === 'copy') { try { await navigator.clipboard.writeText(text); toast('恢复密钥已复制'); } catch (err) { toast('无法复制：请选择它并手动复制'); } }
      else if (a === 'save') { try { if (await saveText(`opentick-recovery-key.txt`, `OpenTick 恢复密钥\n\n${text}\n\n保险库：${Vault.cfg ? Vault.cfg.id : ''}\n生成于：${new Date().toISOString()}\n\n如果你忘记口令，此密钥可打开你的加密 OpenTick 数据。请将此文件存放在安全且离线的地方；任何持有它的人都能打开你的数据。\n`, 'text/plain')) toast('已保存'); } catch (err) { toast('无法保存：' + (err.message || err)); } }
      else if (a === 'done' && ok.checked) { closeModal(); if (after) after(); }
    };
  }, 'wide');
}

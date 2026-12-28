/* OpenTick pack library (0.9): browse the packs other people made, or type a pack's code, and add it.

   The library is its own project, JebbyCodes/OpenTick-Packs: people send a pull request with one pack file, it is checked by robots (the file is
   read with this app's own packParse, and the pack is installed into a real OpenTick to see that it starts fast and throws no errors) and by the
   maintainer, and only then published. Publishing builds index.json (one row per pack, with its code) and the website, on GitHub Pages.

   What this file does, and what it never does:
   • It asks the library for index.json (once you press Browse or type a code) and for the one pack file you pick. Nothing is requested until
     you ask, nothing about you or your data is sent (only what any web request carries: your IP address), and it is never done in the background.
     The one exception is opt-in and OFF by default: the anonymous "pack used" count (packstats.js, Settings > Sections & packs), which says which pack was used and
     nothing else, and is also what makes a retry after a lost answer a background request.
   • A pack is data. The file goes through the same packParse / packPreview / packInstall as a file from disk: it can add sections and colours and
     cannot run anything. You see what is in it before anything is added.
   • The index is checked as hard as the pack: a row that is malformed, has a bad code or points anywhere but packs/<id>.json is dropped. The pack
     file is checked against the size and the SHA-256 the index lists (a half-updated mirror or a changed file is refused), and its id must match.
   • A pack's CODE is 8 letters and digits, written XXXX-XXXX, from the alphabet 0-9 A-Z without I, L, O and U (so nothing looks like anything else).
     The library derives it from the pack's id, so it never changes. You may type it in any case, with or without the dash or spaces; O and I and L
     are read as 0, 1, 1.
   • "Installed" is read from the sections it made (packId) and, for colour-only packs, from a note kept on this device (settings.packsDone). */
const PKL = { base: 'https://jebbycodes.github.io/OpenTick-Packs/', repo: 'JebbyCodes/OpenTick-Packs', timeout: 15000, indexMax: 2 * 1024 * 1024, ttl: 10 * 60 * 1000, format: 1, idx: null, at: 0, tok: 0, ui: { q: '', kind: 'all', tag: '' } };
const PKL_CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const pkErr = (m, extra) => Object.assign(new Error(m), { pk: true }, extra || {});
const pkLine = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const pkN = v => { v = Math.floor(+v); return Number.isFinite(v) && v >= 0 ? Math.min(v, 1e6) : 0; };

// 'k7qm 3xrd' | 'K7QM-3XRD' | 'k7qm3xrd' -> 'K7QM-3XRD'; '' when it cannot be a code
function pkCode(raw) {
  const s = String(raw == null ? '' : raw).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return PKL_CODE.test(s) ? s.slice(0, 4) + '-' + s.slice(4) : '';
}
// what to show while it is being typed: letters and digits only, upper case, the dash after the fourth
function pkTyping(raw) {
  const s = String(raw == null ? '' : raw).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').slice(0, 8);
  return s.length > 4 ? s.slice(0, 4) + '-' + s.slice(4) : s;
}

// ---------- the index ----------
function pkIndexClean(raw) {
  if (!raw || typeof raw !== 'object' || raw.opentick !== 'pack-index') throw pkErr('扩展包库返回的内容不是扩展包索引。');
  const fmt = Number(raw.format);
  if (!(fmt >= 1)) throw pkErr('扩展包库返回的内容不是扩展包索引。');
  const newer = fmt > PKL.format; // a library that has moved on is read as far as this OpenTick understands it: what it can read is shown, with a note (0.10; it used to refuse)
  const out = [], bundles = [], seen = new Set(); let skipped = 0;
  const tags = e => (Array.isArray(e.tags) ? e.tags : []).map(t => pkLine(t, 24).toLowerCase()).filter(Boolean).slice(0, 6), day = e => typeof e.updated === 'string' && /^\d{4}-\d\d-\d\d$/.test(e.updated) ? e.updated : '', sha = e => typeof e.sha256 === 'string' && /^[0-9a-f]{64}$/.test(e.sha256) ? e.sha256 : '';
  const slug = v => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 40 ? v : '';
  for (const e of (Array.isArray(raw.packs) ? raw.packs : []).slice(0, 5000)) {
    const id = e ? slug(e.id) : '', code = pkCode(e && e.code);
    if (!id || !code || e.file !== `packs/${id}.json` || seen.has(code)) { skipped++; continue; }
    seen.add(code);
    out.push({
      code, id, file: e.file, name: pkLine(e.name, 60) || id, version: pkLine(e.version, 20), author: pkLine(e.author, 60), description: pkLine(e.description, 300), license: pkLine(e.license, 40),
      sections: pkN(e.sections), themes: pkN(e.themes), entries: pkN(e.entries), icons: pkN(e.icons), extras: pkN(e.extras), buttons: pkN(e.buttons), panels: pkN(e.panels), codePanels: pkN(e.codePanels), draw: pkN(e.draw), looks: pkN(e.looks), size: pkN(e.size), sha: sha(e), tags: tags(e), updated: day(e), shots: typeof pklShots === 'function' ? pklShots(e) : [],
    });
  }
  // bundles (0.10): a collection of packs with one code of its own; older versions of OpenTick do not know the key and simply do not list them
  for (const e of (Array.isArray(raw.bundles) ? raw.bundles : []).slice(0, 500)) {
    const id = e ? slug(e.id) : '', code = pkCode(e && e.code);
    if (!id || !code || e.file !== `bundles/${id}.json` || seen.has(code)) { skipped++; continue; }
    seen.add(code);
    bundles.push({ kind: 'bundle', code, id, file: e.file, name: pkLine(e.name, 60) || id, version: pkLine(e.version, 20), author: pkLine(e.author, 60), description: pkLine(e.description, 300), license: pkLine(e.license, 40),
      packs: (Array.isArray(e.packs) ? e.packs : []).map(slug).filter(Boolean).slice(0, 12), sections: 0, themes: 0, entries: 0, size: pkN(e.size), sha: sha(e), tags: tags(e), updated: day(e), shots: typeof pklShots === 'function' ? pklShots(e) : [] });
  }
  return { packs: out, bundles, skipped, newer, updated: typeof raw.updated === 'string' && /^\d{4}-\d\d-\d\d/.test(raw.updated) ? raw.updated.slice(0, 10) : '', usage: typeof pkstUrlOk === 'function' ? pkstUrlOk(raw.usage) : '', service: typeof pkstUrlOk === 'function' ? (pkstUrlOk(raw.service) || pkstUrlOk(raw.usage)) : '' }; // usage: where the optional, opt-in usage counts go (packstats.js); '' when the library publishes none
}

// ---------- asking the library ----------
async function pkGet(path, max) {
  let timer;
  try {
    const r = await Promise.race([httpx('GET', PKL.base + path, { Accept: 'application/json' }), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timed out')), PKL.timeout); })]);
    if (r.status === 404) { logD('packs', 'the library has no such file', { status: 404 }); throw pkErr('扩展包库中没有该内容（可能已被移除）。'); }
    if (r.status === 403 || r.status === 429) { logW('packs', 'the library is limiting requests', { status: r.status }); throw pkErr('扩展包库当前正在限制请求。请稍后再试。'); }
    if (!r.ok) { logW('packs', 'the library answered with an error', { status: r.status }); throw pkErr(`扩展包库返回了 ${r.status}。请稍后再试。`); }
    const text = await r.text();
    if (text.length > max) throw pkErr('该文件超过扩展包允许的大小，因此未打开。');
    return text;
  } catch (e) { if (!(e && e.pk)) logW('packs', 'could not reach the library', { reason: e && e.message === 'timed out' ? 'timeout' : 'network' }); throw e && e.pk ? e : pkErr('无法连接扩展包库。你在线吗？'); } finally { clearTimeout(timer); }
}
async function pkSha(text) { try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return ''; } }
async function pkIndex(force) {
  if (!force && PKL.idx && Date.now() - PKL.at < PKL.ttl) return PKL.idx;
  const text = await pkGet('index.json', PKL.indexMax); let j; try { j = JSON.parse(text); } catch (e) { throw pkErr('扩展包库返回的内容不是扩展包索引。'); }
  PKL.idx = pkIndexClean(j); PKL.at = Date.now();
  if (typeof pkstLearn === 'function') pkstLearn(PKL.idx.service || PKL.idx.usage); // (only does anything while the person has usage counting on)
  return PKL.idx;
}
// the row for a code, or null. A pack that was published a minute ago is not in a copy that is a few minutes old, so a miss looks again once.
async function pkFind(code) {
  const look = i => i.packs.find(p => p.code === code) || i.bundles.find(p => p.code === code);
  let idx = await pkIndex(), hit = look(idx);
  if (!hit && Date.now() - PKL.at > 30000) { idx = await pkIndex(true); hit = look(idx); }
  return hit || null;
}
async function pkFetchPack(entry, retried) {
  const text = await pkGet(entry.file, PACK_MAX_BYTES);
  if (entry.sha) {
    const h = await pkSha(text);
    if (h && h !== entry.sha) {
      if (!retried) { const fresh = (await pkIndex(true)).packs.find(p => p.id === entry.id); if (fresh && fresh.sha !== entry.sha) return pkFetchPack(fresh, true); }
      logW('packs', 'a library file did not match the index and was refused', { pack: String(entry.id).slice(0, 40) });
      throw pkErr('该文件与扩展包库索引不匹配，因此未打开。请几分钟后再试。');
    }
  }
  let r; try { r = packParse(text); } catch (e) { logW('packs', 'a library pack could not be read', { pack: String(entry.id).slice(0, 40) }); throw pkErr('无法读取扩展包：' + (e && e.message || e)); }
  if (r.pack.id !== entry.id) { logW('packs', 'a library file is not the pack listed under its code', { pack: String(entry.id).slice(0, 40) }); throw pkErr('该文件不是扩展包库中该代码对应的扩展包，因此未打开。'); }
  return { ...r, entry };
}

// ---------- what is already here ----------
function pkInstalled(e) {
  if (e.kind === 'bundle') return null; // (a bundle is not kept: its packs are)
  const have = (S.csections || []).filter(s => s.packId === e.id), done = (S.settings.packsDone || {})[e.id], rec = typeof pksRec === 'function' ? pksRec(e.id) : null;
  if (rec && rec.state === 'removed') return null; // removed on any device: not installed (the sections it made are the person's own now)
  if (!have.length && !done && !rec) return null;
  const vers = [...have.map(s => s.packVer), done && done.v, rec && rec.version].filter(Boolean);
  let ver = ''; for (const v of vers) if (!ver || updNewer(v, ver)) ver = v;
  return { ver, newer: !!ver && updNewer(e.version, ver) };
}

// ---------- looking at one pack, and getting it ----------
function pkProblem(message, retry, again) {
  openModal(`<h3>${ic('alert', 18)} 无法打开扩展包</h3><p>${esc(message)}</p><div class="mact"><span class="sp"></span><button type="button" data-m="no">关闭</button>${retry ? '<button type="button" class="pri" data-m="retry">重试</button>' : ''}</div>`, m => {
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (again) again(); } return; } if (b.dataset.m === 'retry' && retry) retry(); else { closeModal(); if (again) again(); } };
  }, 'wide');
}
async function packOpenEntry(entry, again) {
  const tok = ++PKL.tok;
  openModal(`<h3>${esc(entry.name)}</h3><p class="hint pkl-wait">${ic('package', 14)} 正在从扩展包库获取…</p><div class="mact"><span class="sp"></span><button type="button" data-m="no">取消</button></div>`, m => {
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b || e.target.classList.contains('mback')) { PKL.tok++; closeModal(); if (again) again(); } };
  }, 'wide');
  try {
    const r = await pkFetchPack(entry); if (tok !== PKL.tok) return;
    packPreview(r.pack, r.warnings, again, entry);
  } catch (e) { if (tok !== PKL.tok) return; pkProblem(e && e.pk ? e.message : '打开扩展包时出错。', () => packOpenEntry(entry, again), again); }
}

// ---------- "通过代码添加扩展包" ----------
function packCodeOpen(prefill, again) {
  openModal(`<h3>${ic('hash', 18)} 通过代码添加扩展包</h3><p class="hint">扩展包库中的每个扩展包都有一个代码，例如 <b class="pkl-cc">K7QM-3XRD</b>. 输入或粘贴代码，OpenTick 会找到该扩展包。添加任何内容前，你可以先查看它。</p>`
    + `<input id="pkl-c" class="pkl-in" value="${esc(pkTyping(prefill))}" placeholder="XXXX-XXXX" maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="扩展包代码">`
    + `<p class="pkl-msg" id="pkl-e" role="status"></p>`
    + `<div class="mact"><button type="button" data-m="pklib">${ic('search', 14)} 改为浏览</button><span class="sp"></span><button type="button" data-m="no">取消</button><button type="button" class="pri" data-m="ok" id="pkl-ok">查找扩展包</button></div>`, m => {
    const inp = $('#pkl-c', m), msg = $('#pkl-e', m), ok = $('#pkl-ok', m); let busy = false;
    const say = (t, bad) => { msg.textContent = t; msg.classList.toggle('bad', !!bad); if (bad) msg.setAttribute('role', 'alert'); else msg.setAttribute('role', 'status'); };
    const go = async given => {
      if (busy) return; const code = given || pkCode(inp.value);
      if (!code) { say(inp.value.trim() ? '代码由 8 个字母和数字组成，例如 K7QM-3XRD。' : '请先输入扩展包代码。', true); inp.focus(); return; }
      busy = true; ok.disabled = true; say('正在扩展包库中查找…');
      try {
        const hit = await pkFind(code); if (!m.isConnected && !$('#pkl-c')) return;
        if (!hit) { say('没有代码为 ' + code + ' 的扩展包。请检查后重试。', true); return; }
        closeModal(); (hit.kind === 'bundle' ? bundleOpenEntry : packOpenEntry)(hit, again); // (cancelling the preview goes back to whatever opened the code box, never to the code box itself: with the code filled in it looks it up at once and the preview came straight back)
      } catch (e) { say(e && e.pk ? e.message : '出错了。请重试。', true); }
      finally { busy = false; ok.disabled = false; }
    };
    m.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (again) again(); } return; }
      if (b.dataset.m === 'ok') go(); else if (b.dataset.m === 'pklib') { closeModal(); packLibraryOpen(again); } else { closeModal(); if (again) again(); }
    };
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    if (pkCode(prefill)) go(pkCode(prefill)); else inp.focus(); // a code that came with the dialog (a link, a paste) is looked up straight away
  }, 'wide');
}

// ---------- the browser ----------
function pkMatches(p, ui) {
  if (ui.kind === 'sections' && !p.sections) return false; if (ui.kind === 'themes' && !p.themes) return false; if (ui.kind === 'icons' && !p.icons) return false; if (ui.kind === 'bundles' && p.kind !== 'bundle') return false; if (ui.tag && !p.tags.includes(ui.tag)) return false;
  const q = ui.q.trim().toLowerCase(); if (!q) return true;
  const hay = [p.name, p.id, p.author, p.description, p.code, p.tags.join(' ')].join(' ').toLowerCase();
  return q.split(/\s+/).every(w => hay.includes(w) || (pkCode(w) && p.code === pkCode(w)));
}
function pkRowHtml(p) {
  const have = pkInstalled(p), counts = p.kind === 'bundle' ? ['组合包', p.packs.length + ' 个扩展包'].join(' · ') : [p.sections ? p.sections + ' 个分区' : '', p.themes ? p.themes + ' 个主题' : '', p.icons ? p.icons + ' 个图标集' : '', p.extras ? '任务字段' : '', p.buttons ? p.buttons + ' 个按钮' : '', p.entries ? p.entries + ' 个条目' : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="pkl-row" data-code="${esc(p.code)}"><span class="pkl-ic">${ic(p.kind === 'bundle' ? 'package' : p.themes && !p.sections ? 'palette' : p.icons && !p.sections ? 'star' : 'layers', 18)}</span><span class="pkl-n"><span class="pkl-t"><b>${esc(p.name)}</b>${p.version ? ` <em>v${esc(p.version)}</em>` : ''}${have ? `<span class="pkl-badge">${have.newer ? '更新 ' + esc(p.version) : '已安装'}</span>` : ''}</span>${p.description ? `<small class="pkl-d">${esc(p.description)}</small>` : ''}<small class="pkl-m">${[p.author ? '作者：' + esc(p.author) : '', esc(counts)].filter(Boolean).join(' · ')}</small></span><code class="pkl-cc">${esc(p.code)}</code></button>`;
}
function packLibraryOpen(again) {
  const ui = PKL.ui; let state = 'loading', err = '';
  openModal(`<h3>${ic('package', 18)} 扩展包库</h3><input id="pkl-q" class="pkl-q" type="search" placeholder="按名称、作者、主题或代码搜索" autocomplete="off" aria-label="搜索扩展包库" value="${esc(ui.q)}">`
    + `<div class="pkl-chips" id="pkl-chips" role="group" aria-label="筛选"></div><div class="pkl-list" id="pkl-list" aria-live="polite"></div>`
    + `<div class="mact"><button type="button" data-m="pkcode">${ic('hash', 14)} 输入代码</button><button type="button" data-m="pkref" title="再次请求扩展包库">${ic('refresh', 14)}</button><span class="sp"></span><button type="button" data-m="no">关闭</button></div>`, m => {
    const list = $('#pkl-list', m), chips = $('#pkl-chips', m), q = $('#pkl-q', m);
    const paint = () => {
      if (state !== 'ok') {
        chips.innerHTML = ''; list.innerHTML = state === 'loading' ? `<p class="hint pkl-wait">${ic('package', 14)} 正在请求扩展包库…</p>` : `<p class="pkl-msg bad" role="alert">${esc(err)}</p><button type="button" class="btn" data-m="pkref">重试</button>`; return;
      }
      const all = [...PKL.idx.bundles, ...PKL.idx.packs], tags = {}; for (const p of all) for (const t of p.tags) tags[t] = (tags[t] || 0) + 1;
      const top = Object.entries(tags).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 8).map(x => x[0]);
      const chip = (k, v, label) => `<button type="button" class="pkl-chip${(k === 'kind' ? ui.kind === v : ui.tag === v) ? ' on' : ''}" data-chip="${k}" data-v="${esc(v)}" aria-pressed="${k === 'kind' ? ui.kind === v : ui.tag === v}">${esc(label)}</button>`;
      chips.innerHTML = chip('kind', 'all', '全部') + chip('kind', 'sections', '分区') + chip('kind', 'themes', '主题') + chip('kind', 'icons', '图标') + (PKL.idx.bundles.length ? chip('kind', 'bundles', '组合包') : '') + top.map(t => chip('tag', t, '#' + t)).join('');
      const hits = all.filter(p => pkMatches(p, ui)).sort((a, b) => (b.updated || '').localeCompare(a.updated || '') || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
      list.innerHTML = (PKL.idx.newer ? `<p class="hint">${ic('alert', 13)} 此扩展包库使用的格式比此 OpenTick 所知的更新，因此此处可能缺少一些扩展包。更新 OpenTick 可显示全部内容。</p>` : '') + (hits.length ? hits.map(pkRowHtml).join('') : `<p class="hint">${all.length ? '没有匹配项。请减少关键词，或选择<b>全部</b>。' : '扩展包库中尚无扩展包。'}</p>`);
    };
    const load = async force => { state = 'loading'; paint(); try { await pkIndex(force); state = 'ok'; } catch (e) { state = 'error'; err = e && e.pk ? e.message : '出错了。请重试。'; } if ($('#pkl-list')) paint(); };
    m.onclick = e => {
      const row = e.target.closest('.pkl-row'), chip = e.target.closest('[data-chip]'), b = e.target.closest('[data-m]');
      if (row) { const p = PKL.idx && (PKL.idx.packs.find(x => x.code === row.dataset.code) || PKL.idx.bundles.find(x => x.code === row.dataset.code)); if (p) { closeModal(); (p.kind === 'bundle' ? bundleOpenEntry : packOpenEntry)(p, () => packLibraryOpen(again)); } return; }
      if (chip) { if (chip.dataset.chip === 'kind') ui.kind = chip.dataset.v; else ui.tag = ui.tag === chip.dataset.v ? '' : chip.dataset.v; paint(); return; }
      if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (again) again(); } return; }
      if (b.dataset.m === 'pkref') load(true); else if (b.dataset.m === 'pkcode') { closeModal(); packCodeOpen('', () => packLibraryOpen(again)); } else { closeModal(); if (again) again(); }
    };
    q.oninput = () => { ui.q = q.value; if (state === 'ok') paint(); };
    load(false); q.focus();
  }, 'wide xs-modal pkl');
}

// ---------- Settings → Sections & packs ----------
function packLibHtml() {
  return `<h4 class="mh">扩展包库</h4><p class="hint" style="margin-top:0">他人制作的分区和配色主题。每个扩展包都有一个代码，例如 K7QM-3XRD：输入代码，OpenTick 会找到该扩展包；也可以浏览整个扩展包库。</p>`
    + `<div class="pkl-code"><input id="pkl-code" class="pkl-in" placeholder="扩展包代码，例如 K7QM-3XRD" maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="扩展包代码"><button type="button" class="btn pri" data-m="pkgo">查找</button></div>`
    + `<div class="ct-acts"><button type="button" class="btn" data-m="pklib">${ic('search', 14)} 浏览扩展包库…</button><button type="button" class="btn" data-m="pksite">${ic('external-link', 14)} 打开网站</button><button type="button" class="btn" data-m="pkmake">${ic('upload', 14)} 分享你的扩展包</button></div>`
    + `<p class="hint">${ic('shield', 13)} 仅当你按下其中一个按钮时，OpenTick 才会联系扩展包库，并且不会发送任何关于你或你的数据的信息。（下方的可选使用计数默认关闭，直到你开启。）扩展包是数据（分区、颜色、字段、绘图）。扩展包可携带的唯一代码是面板，它默认关闭，直到你开启；开启后在无网络的沙盒中运行。添加任何内容前，你可以先查看扩展包。</p>`
    + (typeof pkshotSettingsHtml === 'function' ? pkshotSettingsHtml() : '') + (typeof llSettingsHtml === 'function' ? llSettingsHtml() : '');
}
function packLibAct(a, b, m, back) {
  if (a === 'pkgo') { const v = $('#pkl-code', m); const t = v ? v.value : ''; closeModal(); packCodeOpen(t, back); return true; }
  if (a === 'pklib' || a === 'pklibi') { closeModal(); packLibraryOpen(back); return true; }
  if (a === 'pkshots' && typeof pkshotAct === 'function') return pkshotAct(a, b, m, back);
  if (a === 'pksite') { openExternal(typeof pklSiteUrl === 'function' ? pklSiteUrl('') : PKL.base); return true; }
  if (a === 'pkmake') { openExternal(`https://github.com/${PKL.repo}/blob/main/CONTRIBUTING.md`); return true; }
  return false;
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('input', e => { const t = e.target; if (t && t.classList && t.classList.contains('pkl-in')) { const v = pkTyping(t.value); if (v !== t.value) t.value = v; } });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'pkl-code') { e.preventDefault(); const b = $('[data-m=pkgo]'); if (b) b.click(); } });
}

// ---------- a link to a pack: ?pack=K7QM-3XRD on the web app (the library's website has the button) ----------
if (typeof location !== 'undefined' && typeof setTimeout === 'function') setTimeout(() => {
  if (typeof WIDGET !== 'undefined' && WIDGET) return;
  let q = ''; try { q = new URLSearchParams(location.search).get('pack') || ''; if (q) history.replaceState(null, '', location.pathname); } catch (e) { /* no link */ }
  if (!q) return;
  const go = n => { if (typeof Vault !== 'undefined' && Vault.locked && n < 60) setTimeout(() => go(n + 1), 1500); else packCodeOpen(q); }; // wait for the unlock, for a minute and a half at most
  go(0);
}, 1100);

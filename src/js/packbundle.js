/* Bundles (0.10).  A bundle is a short list of packs from the library that belong together (a theme and the section it was made for, an icon set and a pack of buttons…), with one code of its own.
   Typing the code (or opening the bundle in the library) shows what is in it; each pack can be ticked or unticked, so a person takes the theme and leaves the section.
   A bundle holds no data of its own and is not remembered once it is installed: its packs are installed one by one as the packs they are (they update, switch off and remove one by one),
   each fetched from the library with its own checksum. The file looks like this (bundles/<id>.json in the library, or a file or pasted text):
     { "opentick": "bundle", "format": 1, "id": "study-kit", "name": "Study kit", "version": "1.0.0", "author": "…", "description": "…", "license": "CC0-1.0",
       "packs": [ { "id": "night-owl", "note": "The theme" }, { "id": "reading-list", "note": "A section for books" }, { "id": "soft-icons", "optional": true } ] }
   A pack that is new, asks for no permission and opens with no warning goes in with the one press of Install. One that asks for permissions, one the person already has (an update) and one with
   something to say gets its own look first, exactly as when it is opened alone: nothing is ever added that the person was not shown. */
const BN = { format: 1, max: 12, fileMax: 64 * 1024, tok: 0 };
const bnSlug = v => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 40 ? v : '';

function bundleSniff(text) { // does this text look like a bundle file? (a pasted or opened file is tried as a bundle before it is tried as a pack)
  const t = String(text == null ? '' : text); if (t.length > BN.fileMax * 2 || !/"opentick"\s*:\s*"bundle"/.test(t)) return false;
  try { const j = JSON.parse(t); return !!j && typeof j === 'object' && j.opentick === 'bundle'; } catch (e) { return false; }
}
// raw JSON -> { bundle, warnings }; throws (pkErr) when it is not usable
function bundleClean(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.opentick !== 'bundle') throw pkErr('那不是 OpenTick 组合包。');
  const warnings = [], fmt = Number(raw.format);
  if (!(fmt >= 1)) throw pkErr('该组合包文件没有格式编号，因此未打开。');
  if (fmt > BN.format) warnings.push('此组合包是为更新版本的 OpenTick 制作的。已按此版本能理解的范围打开。');
  const packs = [], seen = new Set(); let bad = 0;
  for (const x of Array.isArray(raw.packs) ? raw.packs : []) {
    const o = typeof x === 'string' ? { id: x } : x, id = o && typeof o === 'object' ? bnSlug(o.id) : '';
    if (!id || seen.has(id)) { bad++; continue; } if (packs.length >= BN.max) { bad++; continue; } seen.add(id);
    const sug = {}; if (o.slots && typeof o.slots === 'object' && !Array.isArray(o.slots)) for (const k of Object.keys(o.slots).slice(0, 4)) { const v = String(o.slots[k] == null ? '' : o.slots[k]); if (/^[a-z0-9-]{1,24}$/.test(k) && /^[a-z0-9-]{1,40}:[\w-]{1,24}$/.test(v)) sug[k] = v; } // a SUGGESTION: "my slot 'books' probably means the section 'library' of pack 'x' (listed earlier)". The person still chooses.
    packs.push({ id, note: pkLine(o.note, 120), optional: o.optional === true, ...(Object.keys(sug).length ? { slots: sug } : {}) });
  }
  if (bad) warnings.push(`扩展包列表中有 ${bad} 项无法使用，已略过。`);
  if (!packs.length) throw pkErr('此组合包中没有扩展包。');
  const id = bnSlug(raw.id) || bnSlug(String(raw.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)) || 'bundle';
  return { bundle: { id, name: pkLine(raw.name, 60) || id, version: pkLine(raw.version, 20), author: pkLine(raw.author, 60), description: pkLine(raw.description, 400), license: pkLine(raw.license, 40), packs }, warnings };
}
async function bundleFetch(entry) { // a library row -> { bundle, warnings }, checked against the index like a pack is
  const text = await pkGet(entry.file, BN.fileMax);
  if (entry.sha) { const h = await pkSha(text); if (h && h !== entry.sha) throw pkErr('该文件与扩展包库索引不匹配，因此未打开。请几分钟后再试。'); }
  let j; try { j = JSON.parse(text); } catch (e) { throw pkErr('无法读取组合包。'); }
  const r = bundleClean(j); if (entry.id && r.bundle.id !== entry.id) throw pkErr('该文件不是扩展包库中该代码对应的组合包，因此未打开。');
  return r;
}
// what it adds, in a few words
const bundleWhat = p => [p.sections.length ? p.sections.length + ' 个分区' : '', p.themes.length ? p.themes.length + ' 个主题' : '', (p.icons || []).length ? p.icons.length + ' 个图标集' : '', (p.extends || []).length ? '额外的任务或笔记字段' : '', (p.buttons || []).length ? p.buttons.length + ' 个快捷按钮' : ''].filter(Boolean).join(' · ') || '尚无内容';
// a pack that goes in with no look of its own: new, no permissions, nothing to warn about, not one that was removed before
function bundleQuiet(it) {
  if (!it.pack || it.pack.permissions || (it.warnings || []).length) return false;
  const plan = typeof pkuPlan === 'function' ? pkuPlan(it.pack) : { mode: 'new' };
  return plan.mode === 'new' && !plan.otherAuthor && !(typeof pksState === 'function' && pksState(it.pack.id) === 'removed');
}
// the library's packs a bundle names, each fetched and read: [{ ref, row, pack, warnings, error }]
async function bundleLoad(bundle) {
  let idx = await pkIndex(); const find = id => idx.packs.find(p => p.id === id);
  if (bundle.packs.some(x => !find(x.id)) && Date.now() - PKL.at > 30000) idx = await pkIndex(true);
  return Promise.all(bundle.packs.map(async ref => {
    const row = find(ref.id); if (!row) return { ref, error: '此扩展包不在扩展包库中（可能已移除）。' };
    try { const r = await pkFetchPack(row); return { ref, row, pack: r.pack, warnings: r.warnings || [] }; } catch (e) { return { ref, row, error: e && e.pk ? e.message : '无法打开扩展包。' }; }
  }));
}
function bundleBox(b, entry, items) {
  const rows = items.map(it => {
    const have = it.pack ? pkInstalled({ id: it.pack.id, version: it.pack.version }) : null, n = it.pack ? it.pack.name : it.ref.id;
    if (!it.pack) return `<div class="bn-p bad"><span class="bn-t"><b>${esc(n)}</b><small>${ic('alert', 12)} ${esc(it.error || '不可用。')}</small></span></div>`;
    return `<label class="bn-p"><input type="checkbox" data-bp="${esc(it.ref.id)}"${it.ref.optional ? '' : ' checked'}><span class="bn-t"><span class="pkl-t"><b>${esc(n)}</b>${it.pack.version ? ` <em>v${esc(it.pack.version)}</em>` : ''}${have ? `<span class="pkl-badge">${have.newer ? '有更新' : '已安装'}</span>` : ''}${it.ref.optional ? '<span class="pkl-badge bn-opt">可选</span>' : ''}</span>`
      + `${it.ref.note ? `<small>${esc(it.ref.note)}</small>` : ''}<small>${esc(bundleWhat(it.pack))}${it.pack.permissions ? ' · 请求权限' : ''}${it.pack.author ? ' · 作者：' + esc(it.pack.author) : ''}</small></span></label>`;
  }).join('');
  return `<h3>${ic('package', 18)} ${esc(b.name)}</h3><p class="hint">${[b.version ? '版本 ' + esc(b.version) : '', b.author ? '作者：' + esc(b.author) : '', b.license ? esc(b.license) : '', entry ? '代码 <code class="pkl-cc">' + esc(entry.code) + '</code>' : ''].filter(Boolean).join(' · ')}</p>`
    + (b.description ? `<p>${esc(b.description)}</p>` : '') + (typeof pkshotBlock === 'function' ? pkshotBlock(entry) : '') + `<div class="bn-list">${rows}</div>`
    + `<p class="hint">${ic('shield', 13)} 组合包只是一个列表。其中每个扩展包都是数据（扩展包可携带的唯一代码是面板，它默认关闭，直到你开启），并会作为独立扩展包安装：请求权限的扩展包，或你已有的扩展包，会先展示给你。</p>`
    + (typeof lacctLinksHtml === 'function' ? lacctLinksHtml(entry) : '')
    + `<div class="mact"><span class="sp"></span><button type="button" data-m="no">取消</button><button type="button" class="pri" data-m="ok" id="bn-ok">安装</button></div>`;
}
// the screen with the checkboxes
function bundleChoose(bundle, warnings, items, entry, again) {
  openModal(bundleBox(bundle, entry, items) + (warnings.length ? `<p class="hint">${ic('alert', 12)} ${warnings.map(esc).join('<br>')}</p>` : ''), m => {
    const ok = $('#bn-ok', m), box = it => m.querySelector(`[data-bp="${it.ref.id}"]`), picked = () => items.filter(it => it.pack && box(it) && box(it).checked);
    const label = () => { const n = picked().length; ok.disabled = !n; ok.textContent = n ? `安装 ${n} 个扩展包` : '未选择任何内容'; };
    m.onchange = label; label(); if (typeof pkshotWire === 'function') pkshotWire(m, entry);
    m.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (again) again(); } return; }
      if (typeof lacctLinkClick === 'function' && lacctLinkClick(b, entry, { kind: 'bundle', id: bundle.id, version: bundle.version, name: bundle.name }, () => bundleChoose(bundle, warnings, items, entry, again))) return;
      if (b.dataset.m === 'ok') { const list = picked(); if (!list.length) return; closeModal(); bundleRun(bundle, list); } else { closeModal(); if (again) again(); }
    };
  }, 'wide xs-modal');
}
// installs what was chosen: the quiet ones at once, the others through their own look. Resolves to { added: [names], skipped: [names] }
async function bundleRun(bundle, list) {
  const added = [], skipped = []; let n = 0;
  for (const it of list) {
    n++;
    if (bundleQuiet(it)) { try { packInstall(it.pack, { kind: 'library', code: it.row.code, sha256: it.row.sha, size: it.row.size }); added.push(it.pack.name); } catch (e) { skipped.push(it.pack.name); logW('packs', 'a pack in a bundle could not be added', { pack: String(it.row && it.row.id || '').slice(0, 40), err: e && e.pk ? null : e }); } continue; }
    const suggest = {}; for (const [slot, v] of Object.entries(it.ref.slots || {})) { const [pid, sk] = v.split(':'), sec = S.csections.find(x => x.packId === pid && x.pk === sk); if (sec) suggest[slot] = 'sec:' + sec.id; } // (only what is already installed: the pack that provides it comes earlier in the list)
    const r = await new Promise(res => packPreview(it.pack, it.warnings, () => res(null), it.row, { label: `${bundle.name} · 第 ${n} 个扩展包，共 ${list.length} 个。取消会略过这一个并继续。`, suggest, done: x => res(x || {}) }));
    if (r) added.push(it.pack.name); else skipped.push(it.pack.name);
  }
  if (typeof icoSync === 'function') icoSync(true);
  logI('packs', 'bundle finished', { added: added.length, leftOut: skipped.length });
  if (typeof render === 'function') render(); if (typeof sfx === 'function') sfx('add');
  toast(added.length ? `${bundle.name}：已添加 ${added.length} 个扩展包${skipped.length ? `，略过 ${skipped.length} 个` : ''}` : `${bundle.name}：未添加任何内容`);
  return { added, skipped };
}
async function bundleShow(bundle, warnings, entry, again, retry) {
  const tok = ++BN.tok;
  openModal(`<h3>${ic('package', 18)} ${esc(bundle.name)}</h3><p class="hint pkl-wait">${ic('package', 14)} 正在从扩展包库获取 ${bundle.packs.length} 个扩展包…</p><div class="mact"><span class="sp"></span><button type="button" data-m="no">取消</button></div>`, m => {
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b || e.target.classList.contains('mback')) { BN.tok++; closeModal(); if (again) again(); } };
  }, 'wide');
  try {
    const items = await bundleLoad(bundle); if (tok !== BN.tok) return;
    if (!items.some(it => it.pack)) { pkProblem('此组合包中的扩展包均无法打开。' + (items[0] && items[0].error || ''), retry, again); return; }
    bundleChoose(bundle, warnings, items, entry, again);
  } catch (e) { if (tok !== BN.tok) return; pkProblem(e && e.pk ? e.message : '打开组合包时出错。', retry, again); }
}
async function bundleOpenEntry(entry, again) {
  const tok = ++BN.tok;
  openModal(`<h3>${esc(entry.name)}</h3><p class="hint pkl-wait">${ic('package', 14)} 正在从扩展包库获取…</p><div class="mact"><span class="sp"></span><button type="button" data-m="no">取消</button></div>`, m => {
    m.onclick = e => { const b = e.target.closest('[data-m]'); if (b || e.target.classList.contains('mback')) { BN.tok++; closeModal(); if (again) again(); } };
  }, 'wide');
  try { const r = await bundleFetch(entry); if (tok !== BN.tok) return; bundleShow(r.bundle, r.warnings, entry, again, () => bundleOpenEntry(entry, again)); }
  catch (e) { if (tok !== BN.tok) return; pkProblem(e && e.pk ? e.message : '打开组合包时出错。', () => bundleOpenEntry(entry, again), again); }
}
// a bundle that came as a file or as pasted text
function bundleOpenText(text, again) {
  let r; try { r = bundleClean(JSON.parse(String(text))); } catch (e) { pkProblem(e && e.pk ? e.message : '无法读取该组合包。', null, again); return; }
  bundleShow(r.bundle, r.warnings, null, again, () => bundleOpenText(text, again));
}

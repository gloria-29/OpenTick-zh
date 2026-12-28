/* OpenTick pack permission screens (0.9.1). Three places, all built on pkCan / pkpGrant / pkpRevoke (packperm.js) and pkApi (packapi.js):
   1. the install screen (packPreview): every permission a pack asks for, one line each, with its own tick box, whether it is required, and why;
      on an update it shows only the DIFFERENCE and every new or wider permission starts un-ticked;
   2. Settings → Sections and packs → a pack's "Permissions": each capability, its state, its limits (fields, which records), allow / turn off, "turn all off";
   3. the activity list: what packs did or tried to do (never the contents), with Undo where the app can put it back.
   Plus the pieces on an entry of a pack's section: its action buttons, its "related" panel, and the picker that links an existing task or note.
   Nothing here grants anything by itself: a tick box that the person did not tick is a "no". */
const PKP_KIND = { discover: '查看', read: '读取', create: '创建', modify: '更改', delete: '删除', link: '关联', export: '导出', reminder: '提醒' };
const pkpFieldName = (def, f) => (def && def.fieldName ? def.fieldName(f) : (typeof PKA_FIELD_ZH !== 'undefined' && PKA_FIELD_ZH[f]) || String(f).replace('-', ' ')); // (a custom section's fields have names of their own)
const pkpScopeText = (def, sc) => [def.fields && (sc.fields || []).length ? '字段：' + (sc.fields || []).map(f => pkpFieldName(def, f)).join('、') : '', def.records ? (sc.records === 'all' ? '记录：你的任意记录' : sc.records === 'pack-linked' ? '记录：此扩展包创建或关联的' : '记录：仅此扩展包创建的') : ''].filter(Boolean).join(' · ');
// 0.10.2: what makes a permission wide, in words ('' when it is not): any of your records can be changed or deleted, or personal details of other people (the fields a section marks as personal) can be read or changed
function pkpWide(tg, def, sc, capId) {
  const out = []; sc = sc || {};
  if (sc.records === 'all' && def.records && (def.kind === 'modify' || def.kind === 'delete')) out.push('范围较宽：你的任意记录');
  const sens = (tg && tg.sensFields) || []; if (sens.length && (((sc.fields || []).some(f => sens.includes(f))) || capId === 'view_record_details')) out.push('个人详情');
  return out.join(' · ');
}
// (a slot that is bound is described as the section it means; packId is needed for that)
const pkpLine = (key, scope, packId) => { const [t, c] = pkpSplit(key), real = packId && saSlotName(t) ? saSlotTarget(packId, t) : '', tg = (real && pkpTarget(real)) || pkpTarget(t), def = tg && tg.caps[c]; return def ? { tg, def, title: def.titleFor ? def.titleFor(scope || {}) : def.title, text: def.describe(scope || {}), kind: PKP_KIND[def.kind] || def.kind, wide: pkpWide(tg, def, scope, c) } : null; };
const pkpNameOf = packId => { const r = typeof pksRec === 'function' ? pksRec(packId) : null; return r ? r.name : packId || 'OpenTick'; };

/* ---------- 1. the install screen ---------- */
// what each requested capability is compared with: nothing before; or what was decided for the version that is installed
function pkpDiff(pack) {
  const out = [], rec = pkpRec(pack.id), had = rec ? Object.keys(rec.caps).filter(k => pkpState(rec.caps[k]) === 'granted') : [], asked = new Set();
  for (const sec of (pack.permissions || { sections: [] }).sections) for (const c of sec.capabilities) {
    const key = pkpKey(sec.id, c.id), cur = rec && rec.caps[key], st = pkpState(cur); asked.add(key);
    let tag = 'new'; if (st === 'granted') tag = prefCanon(pkpScopeAnd(cur.scope, c.scope)) === prefCanon(c.scope) ? 'same' : 'wider';
    out.push({ key, target: sec.id, sec, cap: c, tag, was: st });
  }
  return { rows: out, dropped: had.filter(k => !asked.has(k)), update: !!rec && had.length > 0 };
}
// "Sections it works with": the person's choice of which section each slot of the pack means (the pack never picks)
function pkpSlotsBlock(pack, rec, suggest) {
  const slots = (pack.permissions && pack.permissions.slots) || []; if (!slots.length) return '';
  const targets = saTargets().filter(t => t.packId !== pack.id);
  return `<div class="pkp-box"><h3 class="pkp-h">${ic('layers', 16)} 它使用的分区</h3><p class="hint">此扩展包不了解你的分区，因此由你说明其中每一项指的是你的哪个分区。这是你的选择，绝不是扩展包的选择，你可以稍后在设置中更改。选择“暂不”也可以：需要它的部分会等待。稍后选择不同的分区会关闭扩展包对旧分区的权限。</p>`
    + slots.map(sl => { const cur = (rec && rec.slots ? rec.slots[sl.id] || '' : '') || (suggest && suggest[sl.id]) || '', list = [['', '暂不'], ...targets.filter(t => sl.accepts !== 'custom' || t.kind !== 'native').map(t => [t.target, (typeof pkaZh === 'function' ? pkaZh(t.name) : t.name) + (t.kind === 'pack' ? '（来自扩展包）' : t.kind === 'native' ? '（内置）' : '')])];
      return `<label class="xfe-r pkp-slot"><span><b>${esc(sl.name)}</b>${sl.reason ? `<small>${esc(sl.reason)}</small>` : ''}</span><select data-pkslot="${esc(sl.id)}" aria-label="你的哪个分区指“${esc(sl.name)}”">${opts(list, cur)}</select></label>`; }).join('') + '</div>';
}
function pkpInstallBlock(pack, suggest) {
  if (!pack.permissions) return `<p class="hint">${ic('shield', 13)} 此扩展包不请求使用你的任务、笔记或其他任何内容。它只添加你在上方看到的内容。</p>`;
  const d = pkpDiff(pack), by = {}; for (const r of d.rows) (by[r.target] = by[r.target] || []).push(r);
  const rows = Object.keys(by).map(t => { const tg = pkpTarget(t), sec = by[t][0].sec, sl = saSlotName(t) && ((pack.permissions.slots || []).find(x => x.id === saSlotName(t)) || {}).name;
    return `<div class="pkp-g"><h4>${esc(sl ? sl + '（你在上方选择的分区）' : tg ? tg.name : t)}</h4><p class="hint">${esc(sec.reason || '扩展包未给出理由。')}</p>` + by[t].map(r => {
      const l = pkpLine(r.key, r.cap.scope); if (!l) return '';
      const checked = r.tag === 'same' || (r.cap.required && r.tag === 'new' && !l.wide), locked = r.tag === 'same'; // (a wide permission is never ticked for you, whatever the pack says)
      const badge = r.tag === 'same' ? '<span class="pkp-b ok">已允许</span>' : r.tag === 'wider' ? '<span class="pkp-b warn">比之前范围更宽</span>' : d.update ? '<span class="pkp-b warn">此版本新增</span>' : '';
      return `<label class="pkp-r${locked ? ' lock' : ''}"><input type="checkbox" data-pkp="${esc(r.key)}"${checked ? ' checked' : ''}${locked ? ' disabled' : ''}><span><b>${esc(l.title)}</b> <span class="pkp-k ${esc(r.cap.scope ? l.def.kind : '')}">${esc(l.kind)}</span> <span class="pkp-b">${r.cap.required ? '必需' : '可选'}</span>${l.wide ? `<span class="pkp-b warn">${esc(l.wide)}</span>` : ''}${badge}<small>${esc(l.text)}</small>`
        + `${pkpScopeText(l.def, r.cap.scope) ? `<small class="pkp-s">${esc(pkpScopeText(l.def, r.cap.scope))}</small>` : ''}${r.cap.reason ? `<small>理由：${esc(r.cap.reason)}</small>` : ''}</span></label>`; }).join('') + '</div>'; }).join('');
  return pkpSlotsBlock(pack, pksRec(pack.id), suggest) + `<div class="pkp-box"><h3 class="pkp-h">${ic('shield', 16)} ${d.update ? '其权限的变更' : '它请求被允许执行的操作'}</h3>`
    + `<p class="hint">${d.update ? '仅显示变更。任何新增或范围更宽的权限默认关闭。' : '除非你勾选，否则不允许任何权限。你可以稍后在设置中更改其中任何一项，并随时收回。'}未获得某项权限的扩展包仍会安装；需要该权限的部分只是无法工作。</p>${rows}`
    + (d.dropped.length ? `<p class="hint">${ic('alert', 13)} 此版本不再请求：${esc(d.dropped.map(k => (pkpLine(k) || { title: k }).title).join('、'))}。这些权限已关闭。</p>` : '') + '</div>';
}
// read the tick boxes before the screen closes
function pkpReadDecisions(m, pack) {
  if (!pack.permissions || !m || !m.querySelectorAll) return null; const dec = {};
  m.querySelectorAll('[data-pkp]').forEach(el => { if (!el.disabled) dec[el.dataset.pkp] = !!el.checked; });
  const sl = {}; m.querySelectorAll('[data-pkslot]').forEach(el => { sl[el.dataset.pkslot] = el.value; }); if (Object.keys(sl).length) Object.defineProperty(dec, '__slots', { value: sl, enumerable: false }); // (not a permission: which section each slot means)
  return dec;
}
// after the pack's record exists: bind the slots the person chose (before the permissions are granted: choosing another section turns the old permissions off)
function pkpApplySlots(pack, dec) {
  const sl = dec && dec.__slots; if (!sl) return; for (const s of (pack.permissions && pack.permissions.slots) || []) if (s.id in sl) saBindSlot(pack.id, s.id, sl[s.id] || '');
}
function pkpApplyDecisions(pack, dec) {
  const d = pkpDiff(pack), ver = pack.version || ''; if (!pack.permissions) { for (const k of d.dropped) pkpRevoke(pack.id, k, 'r'); return; }
  for (const r of d.rows) {
    if (r.tag === 'same') continue; const yes = !!(dec && dec[r.key]);
    if (yes) { pkpGrant(pack.id, r.key, r.cap.scope, ver); pkAudit({ packId: pack.id, op: 'grant', target: r.target, ok: true, cap: r.key }); }
    else if (r.was === 'ask') pkpRevoke(pack.id, r.key, 'd'); // said no (or did not say yes) at install
  }
  for (const k of d.dropped) { pkpRevoke(pack.id, k, 'r'); pkAudit({ packId: pack.id, op: 'revoke', target: pkpSplit(k)[0], ok: true, cap: k }); }
  save();
}

/* ---------- 2. Settings: one pack's permissions ---------- */
const pkpPermBtn = packId => { const r = pksRec(packId); if (!r) return ''; const n = r.perms ? r.perms.sections.reduce((t, s) => t + s.capabilities.length, 0) : 0, on = pkpRec(packId) ? Object.values(pkpRec(packId).caps).filter(c => pkpState(c) === 'granted').length : 0;
  return (n || on ? `<button type="button" class="btn sm" data-m="pkpperm" data-id="${esc(packId)}">权限 (${on}/${n})</button>` : '') + `<button type="button" class="btn sm" data-m="pkpact" data-id="${esc(packId)}">活动</button>`; };
// 0.12.0: where permissions apply, and what waits for an OK on this device. Only the DECISION is shared, never a system permission (camera, notifications, a folder).
function pkpScopeHtml() {
  const v = pkpScope(), w = pkpWaiting().length, b = (k, t) => `<button type="button" role="radio" aria-checked="${v === k}" class="btn sm${v === k ? ' pri' : ''}" data-m="pkpscope" data-v="${k}">${t}</button>`;
  return `<div class="pkp-scope"><div role="radiogroup" aria-label="权限适用范围"><b>权限适用于</b> ${b('device', '仅此设备')} ${b('sync', '跨设备同步')}</div>`
    + `<small class="hint">${v === 'device' ? '你在另一台设备上允许的内容在此处显示为“已在另一台设备上允许”，在你按下“在此处允许”之前，它在此处不起作用。' : '你在一台设备上允许的内容适用于所有设备。'}在任何设备上关闭某项权限，都会在所有设备上关闭它。仅共享决定，绝不共享相机或通知访问等系统权限。</small>`
    + (w ? `<p class="pkp-warn">${ic('alert', 14)} 有 ${w} 项权限已在另一台设备上允许，正在等待你在此设备上确认。<button type="button" class="btn sm" data-m="pkpwait">在此处全部允许</button></p>` : '') + '</div>';
}
const pkpStateWords = { granted: ['已允许', 'ok'], denied: ['未允许', 'no'], revoked: ['已关闭', 'no'], ask: ['未决定', ''] };
// the slots of a pack on its manager screen: which of your sections each one means right now, and a way to change it
function pkpSlotsManager(r) {
  const slots = (r.perms && r.perms.slots) || []; if (!slots.length) return '';
  const targets = saTargets().filter(t => t.packId !== r.packId);
  return `<div class="pkp-g"><h4>它使用的分区</h4><p class="hint">其中每一项指的是你的哪个分区。选择不同的分区会关闭扩展包对旧分区的权限。</p>`
    + slots.map(sl => { const cur = (r.slots || {})[sl.id] || '', ok = cur && saAdapter(cur), list = [['', '未选择'], ...targets.filter(t => sl.accepts !== 'custom' || t.kind !== 'native').map(t => [t.target, (typeof pkaZh === 'function' ? pkaZh(t.name) : t.name) + (t.kind === 'pack' ? '（来自扩展包）' : t.kind === 'native' ? '（内置）' : '')])];
      if (cur && !ok) list.push([cur, '已不存在的分区']);
      return `<label class="xfe-r pkp-slot"><span><b>${esc(sl.name)}</b>${sl.reason ? `<small>${esc(sl.reason)}</small>` : ''}${cur && !ok ? '<small class="pkp-warn">你选择的分区已被删除。在你选择另一个分区之前，不允许任何相关权限。</small>' : ''}</span><select data-pkslotm="${esc(sl.id)}" aria-label="你的哪个分区指“${esc(sl.name)}”">${opts(list, cur)}</select></label>`; }).join('') + '</div>';
}
function pkpManagerHtml(packId) {
  const r = pksRec(packId); if (!r) return '<p>此扩展包未安装。</p>'; const rec = pkpRec(packId), man = r.perms ? r.perms.sections : [];
  const seen = new Set(), groups = man.map(sec => ({ id: sec.id, reason: sec.reason, caps: sec.capabilities.map(c => ({ key: pkpKey(sec.id, c.id), ask: c.scope, required: c.required, reason: c.reason })) }));
  groups.forEach(g => g.caps.forEach(c => seen.add(c.key)));
  if (rec) for (const k of Object.keys(rec.caps)) if (!seen.has(k) && pkpState(rec.caps[k]) === 'granted') { const [t] = pkpSplit(k); let g = groups.find(x => x.id === t); if (!g) groups.push(g = { id: t, reason: '', caps: [] }); g.caps.push({ key: k, ask: rec.caps[k].scope, required: false, reason: '' }); }
  if (!groups.length && !((r.perms && r.perms.slots) || []).length) return `<p class="hint">${esc(r.name)} 不请求任何权限。</p>`;
  return pkpScopeHtml() + (pkpUnconfirmed() ? `<p class="pkp-warn">${ic('alert', 14)} 此设备是你的账号的新设备，因此尚无权限适用于它。<button type="button" class="btn sm" data-m="pkpconf">在此设备上确认它们</button></p>` : '')
    + pkpSlotsManager(r) + groups.map(g => { const tg = pkpTarget(g.id), sn = saSlotName(g.id), sl = sn ? saSlotsOf(packId).find(x => x.id === sn) : null, bound = sn ? saSlotTarget(packId, g.id) : '', ba = bound && saAdapter(bound);
      return `<div class="pkp-g"><h4>${esc(sl ? sl.name + (ba ? ' → ' + (typeof pkaZh === 'function' ? pkaZh(ba.name) : ba.name) : '（尚未选择分区）') : tg ? tg.name : g.id)}</h4>${g.reason ? `<p class="hint">${esc(g.reason)}</p>` : ''}` + g.caps.map(c => {
        const l = pkpLine(c.key, c.ask, packId); if (!l) return ''; const cur = rec && rec.caps[c.key], st = pkpState(cur), sc = st === 'granted' ? cur.scope : c.ask, here = st !== 'granted' || pkpHere(packId, c.key, cur), [w0, cl0] = pkpStateWords[st], w = here ? w0 : '已在另一台设备上允许', cl = here ? cl0 : 'warn';
        const pickFrom = sn && bound && l.def.fields ? l.def.fields : (c.ask.fields || []); // (for a slot you can offer any field of the section YOU chose; for anything else, only what the pack asked for)
        const limits = (l.def.fields && pickFrom.length > 1 ? `<div class="pkp-lim">${pickFrom.map(f => `<label><input type="checkbox" data-pkf="${esc(c.key)}" value="${esc(f)}"${(sc.fields || []).includes(f) ? ' checked' : ''}> ${esc(pkpFieldName(l.def, f))}</label>`).join('')}</div>` : '')
          + (l.def.records && (c.ask.records === 'pack-linked' || c.ask.records === 'all') ? `<div class="pkp-lim"><label>哪些记录：<select data-pkr="${esc(c.key)}">${opts([['pack-created', '仅此扩展包创建的'], ['pack-linked', '它创建或关联的'], ...(c.ask.records === 'all' ? [['all', '我的任意记录（范围较宽）']] : [])].filter(o => !(o[0] === 'pack-linked' && c.ask.records === 'pack-created')), sc.records || c.ask.records)}</select></label></div>` : '');
        return `<div class="pkp-r"><span><b>${esc(l.title)}</b> <span class="pkp-k ${esc(l.def.kind)}">${esc(l.kind)}</span> <span class="pkp-b ${cl}">${w}</span>${c.required ? ' <span class="pkp-b">必需</span>' : ''}${pkpWide(l.tg, l.def, sc, pkpSplit(c.key)[1]) ? ` <span class="pkp-b warn">${esc(pkpWide(l.tg, l.def, sc, pkpSplit(c.key)[1]))}</span>` : ''}<small>${esc(l.def.describe(sc))}</small>${pkpScopeText(l.def, sc) ? `<small class="pkp-s">${esc(pkpScopeText(l.def, sc))}</small>` : ''}${cur && (cur.gr || cur.rv) ? `<small class="pkp-s pkp-where">${here ? (pkpScope() === 'sync' ? '适用于每台设备。' : '适用于此设备。') : '尚未在此设备上允许。'}上次更改${cur.dev && cur.dev === actDev() ? '于此设备' : cur.dev ? '于设备 ' + esc(cur.dev) : '于一台设备'}。</small>` : ''}${c.reason ? `<small>理由：${esc(c.reason)}</small>` : ''}${limits}</span>`
          + `<span class="pkp-bt">${st === 'granted' ? `${here ? '' : `<button type="button" class="btn sm pri" data-m="pkphere" data-key="${esc(c.key)}">在此处允许</button>`}<button type="button" class="btn sm" data-m="pkprev" data-key="${esc(c.key)}">关闭</button>` : `<button type="button" class="btn sm pri" data-m="pkpallow" data-key="${esc(c.key)}">允许</button>`}</span></div>`; }).join('') + '</div>'; }).join('');
}
function pkpManager(packId, back) {
  const r = pksRec(packId); if (!r) { if (back) back(); return; }
  const draw = () => { const body = $('#pkp-body'); if (body) body.innerHTML = pkpManagerHtml(packId); };
  openModal(`<h3>${ic('shield', 18)} ${esc(r.name)}：权限</h3><p class="hint">每一行是扩展包可以执行的一项操作。关闭一项会立即在每台设备上生效。</p><div id="pkp-body" class="pkp-body">${pkpManagerHtml(packId)}</div>`
    + `<div class="mact"><button type="button" class="btn danger" data-m="pkprevall">全部关闭</button><button type="button" data-m="pkpact2">活动</button><span class="sp"></span><button type="button" class="pri" data-m="no">完成</button></div>`, m => {
    m.onchange = e => {
      const rs = e.target.closest && e.target.closest('select[data-pkr]'); // which records an already allowed permission covers: narrower takes effect at once, wider asks again like a new wide permission
      if (rs) { const k = rs.dataset.pkr, cur = pkpRec(packId) && pkpRec(packId).caps[k]; if (!cur || pkpState(cur) !== 'granted') return; const next = { ...cur.scope, records: rs.value };
        if (prefCanon(pkpScopeAnd(next, cur.scope)) === prefCanon(next)) { pkpGrant(packId, k, next, r.version || ''); pkAudit({ packId, op: 'grant', target: pkpSplit(k)[0], ok: true, cap: k }); draw(); toast('已缩小范围'); }
        else askConfirm('这会扩大权限范围：它将涵盖你的任意记录，不限于此扩展包创建的。允许吗？', '允许').then(yes => { if (yes) { pkpGrant(packId, k, next, r.version || ''); pkAudit({ packId, op: 'grant', target: pkpSplit(k)[0], ok: true, cap: k }); } draw(); });
        return; }
      const sel = e.target.closest && e.target.closest('[data-pkslotm]'); if (!sel) return; const ok = saBindSlot(packId, sel.dataset.pkslotm, sel.value); toast(ok ? (sel.value ? '已选择。请在下方允许扩展包所需权限。' : '未选择分区') : '操作失败'); draw(); };
    m.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (back) back(); } return; }
      const k = b.dataset.key, ver = r.version || '';
      if (b.dataset.m === 'no') { closeModal(); if (back) back(); }
      else if (b.dataset.m === 'pkpact2') { closeModal(); pkpActivity(packId, () => pkpManager(packId, back)); }
      else if (b.dataset.m === 'pkpconf') { pkpConfirmDevice(); draw(); toast('已在此设备上确认权限'); }
      else if (b.dataset.m === 'pkpscope') { pkpSetScope(b.dataset.v); draw(); toast(b.dataset.v === 'sync' ? '权限现在适用于每台设备' : '权限现在仅适用于此设备'); }
      else if (b.dataset.m === 'pkpwait') { for (const [pk, key] of pkpWaiting()) { pkpApprove(pk, key); pkAudit({ packId: pk, op: 'allow-here', target: pkpSplit(key)[0], ok: true, cap: key }); } draw(); toast('已在此设备上允许'); }
      else if (b.dataset.m === 'pkphere') { if (pkpApprove(packId, k)) pkAudit({ packId, op: 'allow-here', target: pkpSplit(k)[0], ok: true, cap: k }); draw(); }
      else if (b.dataset.m === 'pkprev') { pkpRevoke(packId, k, 'r'); pkAudit({ packId, op: 'revoke', target: pkpSplit(k)[0], ok: true, cap: k }); draw(); }
      else if (b.dataset.m === 'pkprevall') { const n = pkpRevokeAll(packId); pkAudit({ packId, op: 'revoke-all', ok: true, cap: '' }); draw(); toast(n ? `已关闭 ${n} 项权限` : '没有开启的权限'); }
      else if (b.dataset.m === 'pkpallow') {
        const man = r.perms ? r.perms.sections.flatMap(s => s.capabilities.map(c => [pkpKey(s.id, c.id), c.scope])) : [], asked = (man.find(x => x[0] === k) || [k, {}])[1], scope = { ...asked };
        const fs = [...m.querySelectorAll(`[data-pkf="${k}"]`)]; if (fs.length) { scope.fields = fs.filter(x => x.checked).map(x => x.value); if (!scope.fields.length) { toast('请至少选择一个字段'); return; } }
        const rc = m.querySelector(`[data-pkr="${k}"]`); if (rc) scope.records = rc.value;
        const sn = saSlotName(pkpSplit(k)[0]), onlyFields = sn && !!saSlotTarget(packId, pkpSplit(k)[0]), chk = onlyFields ? { ...scope, fields: asked.fields || scope.fields } : scope; // (the fields of a section you chose are yours to offer; the other limits cannot be wider than asked)
        const asked2 = prefCanon(pkpScopeAnd(chk, asked)) === prefCanon(chk); if (!asked2) { toast('这比扩展包请求的范围更宽'); return; }
        const wide = pkpWide(pkpTarget(pkpSplit(k)[0]) || pkpTarget(saSlotTarget(packId, pkpSplit(k)[0])), (pkpLine(k, scope, packId) || {}).def || {}, scope, pkpSplit(k)[1]), go = () => { pkpGrant(packId, k, scope, ver); pkAudit({ packId, op: 'grant', target: pkpSplit(k)[0], ok: true, cap: k }); draw(); };
        if (wide) askConfirm(`这是一项范围较宽的权限（${wide}）。${r.name} 仍只会在你按下其按钮时行动，并且会先征求你的同意，但它将能触及超出其创建范围的内容。允许吗？`, '允许').then(yes => { if (yes) go(); }); else go();
      }
    };
  }, 'wide xs-modal');
}

/* ---------- 3. the activity list ---------- */
const PKP_OPS = { 'allow-here': '在此设备上允许了一项权限', create: '创建了记录', update: '更改了记录字段', complete: '将记录标记为已完成', reopen: '重新打开了记录', delete: '删除了记录', browse: '查看了分区', link: '将条目关联到记录', unlink: '移除了链接', links: '查看了其链接', search: '搜索了', list: '列出了记录', summary: '读取了记录的部分详情', details: '完整读取了记录', stats: '读取了统计', discover: '查看了分区是否存在', discover_fields: '查看了分区的字段', grant: '你允许了它', revoke: '你关闭了它', 'revoke-all': '你全部关闭了', undo: '撤销了它创建的内容', 'confirm-device': '你在一台设备上确认了权限', 'remind-create': '为条目添加了提醒', 'remind-list': '查看了其提醒', 'remind-user-list': '查看了你的提醒何时到期', 'remind-edit': '更改了其一个提醒', 'remind-user-edit': '更改了你的一个提醒', 'remind-cancel': '取消了其一个提醒', 'remind-user-cancel': '取消了你的一个提醒', 'remind-snooze': '稍后提醒其一个提醒', 'remind-dismiss': '关闭了其一个提醒' };
function pkpActivityHtml(packId, only) {
  const rows = S.pkact.filter(e => (!packId || e.packId === packId) && (only !== 'failed' || !e.ok) && (only !== 'done' || e.ok) && e.op !== 'undo').sort((a, b) => b.ts - a.ts).slice(0, 150);
  if (!rows.length) return '<p class="hint">尚无内容。扩展包通过 OpenTick 执行的操作（以及被拒绝的操作）会列在此处，不含你的记录内容。</p>';
  return rows.map(e => { const l = e.cap && e.cap.includes('.') ? pkpLine(e.cap) : null;
    return `<div class="pkp-a${e.ok ? '' : ' bad'}"><span><b>${esc(PKP_OPS[e.op] || e.op)}</b>${e.target && e.target !== e.packId ? ` <small>在 ${esc((pkpTarget(e.target) || { name: (S.csections.find(s => s.id === e.target) || { name: e.target }).name }).name)} 中</small>` : ''}${packId ? '' : ` <small>· ${esc(pkpNameOf(e.packId))}</small>`}<small>${esc(fmtStamp(e.ts, { year: true }))}${e.ok ? '' : ' · 已拒绝：' + esc(e.why || '未允许')}${l ? ' · ' + esc(l.title) : ''}${e.undone ? ' · 已撤销' : ''}</small></span>`
      + (e.op === 'create' && e.ok && !e.undone ? `<button type="button" class="btn sm" data-m="pkpundo" data-id="${esc(e.id)}">撤销</button>` : '') + (!e.ok && e.packId ? `<button type="button" class="btn sm" data-m="pkpperm" data-id="${esc(e.packId)}">查看权限</button>` : '') + '</div>'; }).join('');
}
function pkpActivity(packId, back, only = 'all') {
  openModal(`<h3>${ic('shield', 18)} ${packId ? esc(pkpNameOf(packId)) + '：活动' : '扩展包活动'}</h3><div class="pkp-flt"><select id="pkp-pk" aria-label="扩展包"><option value="">全部扩展包</option>${S.packs.map(p => `<option value="${esc(p.packId)}"${p.packId === packId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`
    + `<select id="pkp-f" aria-label="显示"><option value="all"${only === 'all' ? ' selected' : ''}>全部</option><option value="done"${only === 'done' ? ' selected' : ''}>已执行的操作</option><option value="failed"${only === 'failed' ? ' selected' : ''}>被拒绝的操作</option></select></div>`
    + `<div id="pkp-list" class="pkp-list">${pkpActivityHtml(packId, only)}</div><div class="mact"><span class="sp"></span><button type="button" class="pri" data-m="no">完成</button></div>`, m => {
    const draw = () => { $('#pkp-list', m).innerHTML = pkpActivityHtml($('#pkp-pk', m).value, $('#pkp-f', m).value); };
    m.onchange = e => { if (e.target.id === 'pkp-pk' || e.target.id === 'pkp-f') draw(); };
    m.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) { if (e.target.classList.contains('mback')) { closeModal(); if (back) back(); } return; }
      if (b.dataset.m === 'no') { closeModal(); if (back) back(); }
      else if (b.dataset.m === 'pkpundo') { const r = pkpUndo(b.dataset.id); toast(r.ok ? '已撤销' : r.why); render(); draw(); }
      else if (b.dataset.m === 'pkpperm') { closeModal(); pkpManager(b.dataset.id, () => pkpActivity(packId, back, only)); }
    };
  }, 'wide xs-modal');
}
// Settings routes its clicks here (packs.js → packsSettingsAct)
function pkpAct(a, b, m, back) {
  if (a === 'pkpperm') { pkpManager(b.dataset.id, back); return true; }
  if (a === 'pkpact') { pkpActivity(b.dataset.id, back); return true; }
  if (a === 'pkpall') { pkpActivity('', back); return true; }
  if (a === 'pkpconf') { pkpConfirmDevice(); toast('已在此设备上确认权限'); back(); return true; }
  if (a === 'pkpscope') { pkpSetScope(b.dataset.v); toast(b.dataset.v === 'sync' ? '权限现在适用于每台设备' : '权限现在仅适用于此设备'); back(); return true; }
  if (a === 'pkpwait') { for (const [pk, key] of pkpWaiting()) { pkpApprove(pk, key); pkAudit({ packId: pk, op: 'allow-here', target: pkpSplit(key)[0], ok: true, cap: key }); } toast('已在此设备上允许'); back(); return true; }
  return false;
}
// shown above the pack list in Settings
const pkpSettingsNote = () => pkpScopeHtml() + (pkpUnconfirmed() ? `<p class="pkp-warn">${ic('alert', 14)} 此设备是你的账号的新设备。你授予扩展包的权限在你确认之前不适用于它。<button type="button" class="btn sm" data-m="pkpconf">确认它们</button></p>` : '')
  + (S.pkact.length ? `<p class="hint"><button type="button" class="btn sm" data-m="pkpall">扩展包活动</button> 全部扩展包执行或被拒绝的操作。</p>` : '');

/* ---------- on an entry of a pack's section: actions, related, the picker ---------- */
function pkpEntryBlock(s, e) {
  if (!s.packId || (!(s.actions || []).length && !(s.related || []).length)) return '';
  const acts = (s.actions || []).map(a => `<button type="button" class="btn sm" data-pkpa="${esc(a.id)}" title="${esc(pkaNeeds(a).map(([t, c]) => (pkpLine(pkpKey(t, c)) || { title: c }).title).join(' · '))}">${a.icon ? iconAny(a.icon, 14, 'layers') + ' ' : ''}${esc(a.name)}</button>`).join('');
  return `<div class="pkp-ent" data-pkpent="${esc(e.id)}"><h4>${ic('layers', 14)} 来自 ${esc(s.pack || '此扩展包')}</h4>${acts ? `<div class="pkp-acts">${acts}</div>` : ''}<div id="pkp-rel">${pkpRelatedHtml(s, e)}</div></div>`;
}
// a value of a record as the panel shows it: a reference by the title of what it points at, yes/no in words, a list joined
const pkpShowVal = (f, v) => { const r = typeof v === 'string' ? saRefParse(v) : null; if (r) return saLabel(r.target, r.id) || '（已不存在）'; return v === true ? '是' : v === false ? '否' : Array.isArray(v) ? v.join(' ') : f === 'updated' ? new Date(v).toLocaleDateString('zh-CN') : v; };
function pkpRelatedHtml(s, e) {
  const api = pkApi(s.packId); let out = '';
  for (const r of s.related || []) {
    const rad = saAdapter(saConcrete(s.packId, r.target)), head = `<h5>${esc(r.title || (r.show === 'all' ? '全部' : '已关联的') + (r.target === 'tasks' ? '任务' : r.target === 'notes' ? '笔记' : rad ? (typeof pkaZh === 'function' ? pkaZh(rad.name) : rad.name) : '记录'))}</h5>`;
    const rows = recs => recs.map(rec => `<div class="pkp-rl"><b>${esc(rec.title || '无标题')}</b>${r.fields.filter(f => f !== 'title' && rec[f] != null && rec[f] !== '' && !(Array.isArray(rec[f]) && !rec[f].length)).map(f => `<span class="pkp-b">${esc((typeof PKA_FIELD_ZH !== 'undefined' && PKA_FIELD_ZH[f]) || f.replace('-', ' '))}： ${esc(pkpShowVal(f, rec[f]))}</span>`).join('')}</div>`).join('');
    if (r.show === 'all') { // the first records of the whole section (0.10.2)
      const x = api.browse(r.target, { limit: r.limit, fields: r.fields }); if (!x.ok) { out += `${head}<p class="hint">${esc(x.why)} <button type="button" class="btn sm" data-pkpperm="${esc(s.packId)}">查看权限</button></p>`; continue; }
      out += head + (x.records.length ? rows(x.records) : '<p class="hint">此处尚无内容。</p>'); continue;
    }
    const ids = api.links(e.id, r.target);
    if (!ids.ok) { out += `${head}<p class="hint">${esc(ids.why)} <button type="button" class="btn sm" data-pkpperm="${esc(s.packId)}">查看权限</button></p>`; continue; }
    if (!ids.ids.length) { out += `${head}<p class="hint">尚无关联内容。</p>`; continue; }
    out += head + ids.ids.map(id => { const x = api.summary(r.target, id, r.fields); if (!x.ok) return `<p class="hint">${esc(x.why)} <button type="button" class="btn sm" data-pkpperm="${esc(s.packId)}">查看权限</button></p>`; return x.record ? rows([x.record]) : ''; }).join('');
  }
  return out;
}
// ask first (what will change, in words), then run; a change that was made can be taken back from the toast
async function pkpConfirmRun(s, e, a, id, run, after) {
  if (!(await askConfirm(pkaConfirmText(s, e, a, id), a.op === 'delete_record' ? '删除' : '更改'))) { pkAudit({ packId: s.packId, op: a.op, target: s.id, rec: e.id, ok: false, cap: '', why: '你拒绝了。' }); after(); return; }
  const r = run(); render(); pkpToastRun(s, a, r, after); after(r.ok);
}
// the toast after an action: what happened, and Undo when the action changed or removed something
function pkpToastRun(s, a, r, after) {
  if (!r.ok) { toast(r.why || '未允许', { label: '查看', fn: () => { if (typeof closeModal === 'function') closeModal(); pkpManager(s.packId, after); } }); return; }
  const msg = a.op.startsWith('create') ? '已创建' + (a.link ? '并已关联' : '') : a.op === 'delete_record' ? '已删除' : r.changed ? `已更改 ${r.changed} 项` : '完成';
  if (r.undo) toast(msg, { label: '撤销', fn: () => { const n = r.undo(); render(); toast(n ? '已恢复' : '无可恢复内容：它此后已被更改'); } }); else toast(msg);
  sfx('add');
}
function pkpPicker(s, e, a, after) {
  const target = a.target || pkaOps()[a.op].target, api = pkApi(s.packId), pad = saAdapter(saConcrete(s.packId, target)), tname = target === 'tasks' ? '任务' : target === 'notes' ? '笔记' : pad ? (typeof pkaZh === 'function' ? pkaZh(pad.name) : pad.name) : '记录', need = pkaNeeds(a).map(([t, c]) => pkCan(s.packId, t, c)).find(r => !r.ok);
  if (need) { pkAudit({ packId: s.packId, op: a.op, target: s.id, rec: e.id, ok: false, cap: need.missing, why: need.why }); toast(need.why, { label: '查看', fn: () => pkpManager(s.packId, after) }); return; }
  openModal(`<h3>${esc(a.name)}</h3><p class="hint">按标题搜索${esc(tname)}并选择一个。${a.op === 'edit_record' ? '在任何更改发生之前，会向你显示将更改的内容并征求同意。' : a.op === 'delete_record' ? '在删除任何内容之前，会向你显示是哪一个并征求同意。' : esc(s.pack || '扩展包') + ' 只会得到链接，不会得到其中内容。'}</p><input id="pkp-q" class="pkl-q" type="search" placeholder="按标题搜索" autocomplete="off" aria-label="按标题搜索"><div id="pkp-res" class="pkp-list"></div><div class="mact"><span class="sp"></span><button type="button" data-m="no">取消</button></div>`, m => {
    const q = $('#pkp-q', m), res = $('#pkp-res', m); setTimeout(() => q.focus && q.focus(), 30);
    const run = () => { const r = api.search(target, q.value, { limit: 8 }); res.innerHTML = !r.ok ? `<p class="hint">${esc(r.why)}</p>` : r.records.length ? r.records.map(x => `<button type="button" class="pkp-pick" data-m="pick" data-id="${esc(x.id)}">${esc(x.title || '无标题')}</button>`).join('') : `<p class="hint">${q.value.trim() ? '无匹配项。' : '输入以搜索。'}</p>`; };
    q.oninput = run; m.onclick = ev => { const b = ev.target.closest('[data-m]'); if (!b) { if (ev.target.classList.contains('mback')) { closeModal(); after(); } return; }
      if (b.dataset.m === 'pick' && (a.op === 'edit_record' || a.op === 'delete_record')) { const id = b.dataset.id; closeModal(); pkpConfirmRun(s, e, a, id, () => pkaRunPicked(s, e, a, id), after); }
      else if (b.dataset.m === 'pick') { const l = api.link(e.id, target, b.dataset.id); closeModal(); toast(l.ok ? '已关联' : l.why); after(true); } else { closeModal(); after(); } };
  });
}
// the click handler of the entry editor calls this first; it returns true when the click was one of ours
function pkpEntryClick(ev, m, s, st, stored) {
  const rv = ev.target.closest('[data-pkpperm]'); if (rv) { closeModal(); pkpManager(rv.dataset.pkpperm, () => xsEditEntry(s, stored)); return true; }
  const b = ev.target.closest('[data-pkpa]'); if (!b || !stored) return false;
  const a = (s.actions || []).find(x => x.id === b.dataset.pkpa); if (!a) return true;
  const reopen = () => { const fresh = S.centries.find(x => x.id === stored.id); closeModal(); if (fresh) xsEditEntry(s, fresh); };
  if (a.op === 'link_task' || a.op === 'link_note' || a.op === 'link_record' || a.op === 'edit_record' || a.op === 'delete_record') { pkpPicker(s, stored, a, reopen); return true; }
  if (a.op === 'update_linked') { const need = pkaNeeds(a).map(([t, c]) => pkCan(s.packId, t, c)).find(x => !x.ok); if (!need) { pkpConfirmRun(s, stored, a, '', () => pkaRun(s, stored, a), reopen); return true; } }
  const r = pkaRun(s, stored, a); st.links = stored.links ? JSON.parse(JSON.stringify(stored.links)) : undefined; // (the editor's copy follows what the action changed on the entry)
  if (r.ok) { pkpToastRun(s, a, r, reopen); render(); pkstSection(s); const el = $('#pkp-rel', m); if (el) el.innerHTML = pkpRelatedHtml(s, stored); }
  else toast(r.why || '未允许', { label: '查看', fn: () => { closeModal(); pkpManager(s.packId, reopen); } });
  return true;
}

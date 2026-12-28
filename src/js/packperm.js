/* OpenTick pack permissions (0.9.1): what an installed pack may do with the rest of the app. Nothing is allowed unless the person said so.
   A pack is data, so it cannot call anything. What it can do is DECLARE things that OpenTick then does for it: actions on an entry ("create a task for this
   book"), a "related" panel, reminders. Every one of those goes through the capability API in packapi.js, and every step of that API asks pkCan() here first,
   in OpenTick itself and for every call (the screen is not the guard; a switched-off, removed or unconfirmed pack, a revoked capability or a field outside the
   granted scope is refused whatever called it, a button or a background reminder).

   A permission is ONE capability on ONE target, named as in the spec (Part C §12): 'tasks.search_records', 'notes.create_record', 'pack:<id>.list_records' …
   No capability covers a whole section, and a capability exists only if the app really implements it (packapi.js registers the targets; the manifest of a pack
   that asks for anything else has that request refused with a visible warning, never ignored silently).
   Scopes (§13) narrow a capability: fields (which fields it may see or change), records ('pack-created' = records this pack made through the API, as the
   APP recorded it; 'pack-linked' = records the pack's own entries are linked to), relationships (which link types). Ownership is never taken from the pack.

   State, synced and sealed with everything else (S.pkperms, one record per pack): { id 'pp-<packId>', packId, caps: { '<target>.<cap>': C }, u } where
     C = { rv, rk, gr, e, scope, ver, dev }   rv: when the person last revoked ('r') or denied ('d') it, rk which of the two; gr: when it was granted, e: the value
     of rv the person had in front of them when they granted it (the "epoch"), scope, ver (the pack version it was decided for), dev.
   It is granted only while e === rv: a grant made without knowing about a later revocation (another device revoked meanwhile) counts for nothing, and widening
   a scope is revoke + grant, which starts a new epoch. Merging two copies is therefore: rv = the larger, and the grants that belong to that epoch combine by
   INTERSECTING their scopes. Access can never widen by merging; revoking on any device wins everywhere; only a deliberate grant that was made knowing the revocation
   (an epoch that matches) brings it back. The rule is commutative, associative and idempotent (test/packperm.mjs).
   A device that joined this account after the permissions were decided asks the person to confirm them once before they apply on it (pkpDevice below).
   0.12.0, where a permission APPLIES (S.settings.permScope, a choice of each device, never synced): 'device' (default) a grant made on another device is shown here as
   "allowed on another device" and does nothing here until the person allows it on THIS device (S.settings.pkDevice.ok, device-local: 'packId|key' -> the scope allowed
   here); 'sync' the synced decision applies as soon as this device is confirmed. Both ways a revoke on any device still wins everywhere (it can only narrow access).
   The record itself is a declared POLICY: no operating-system grant (camera, notifications, a folder) is ever carried in it, so nothing is lost or widened by syncing it.
   Every function reached by migrate() while core.js is still loading uses only function declarations and literals. */

/* ---------- the registry of what can be asked for ---------- */
const PKP_TARGETS = {}; // id -> { id, name, caps: { capId: { kind, title, describe(scope), fields?, defFields?, records?, scopes: [] } } }
function pkRegisterTarget(t) { if (t && typeof t.id === 'string' && t.caps) PKP_TARGETS[t.id] = t; return t; }
function pkpTarget(id) { // 'pack:<id>' (the sections of another pack) all share one description; 'sec:<id>' is a section as OpenTick sees it now; 'slot:<name>' is what a pack calls a section the person chooses (secaccess.js)
  if (PKP_TARGETS[id]) return PKP_TARGETS[id];
  if (typeof saAdapter === 'function') {
    if (/^sec:[a-z0-9-]{1,44}$/.test(id || '')) { const ad = saAdapter(id); return ad && typeof pkaSecCaps === 'function' ? { id, name: ad.name, caps: pkaSecCaps(ad) } : null; }
    if (/^slot:[a-z0-9-]{1,24}$/.test(id || '') && PKP_TARGETS['slot:*']) return { ...PKP_TARGETS['slot:*'], id, name: '你选择的分区' };
  }
  const m = /^pack:([a-z0-9-]{1,40})$/.exec(id || ''); if (!m || !PKP_TARGETS['pack:*']) return null;
  const o = PKP_TARGETS['pack:*'], other = typeof pksRec === 'function' ? pksRec(m[1]) : null;
  return { ...o, id, name: (other && other.name) || m[1] };
}
function pkpKey(target, cap) { return target + '.' + cap; }
function pkpSplit(key) { const i = key.lastIndexOf('.'); return [key.slice(0, i), key.slice(i + 1)]; }
function pkpArr(v) { return Array.isArray(v) ? v : []; }
function pkpSort(a) { return [...new Set(a)].sort(); } // (function declarations: migrate() uses them while core.js is still loading)

/* ---------- manifests: the top-level "permissions" of a pack (docs/PACKS.md) ---------- */
function packPermsClean(raw, pack, warn) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) { warn.push('此扩展包的权限格式不是 OpenTick 能理解的形式，因此它不请求任何权限。'); return null; }
  const out = [], seen = new Set(), rs = pkpArr(raw.sections), slots = pkpSlotsClean(raw.slots, warn), declared = new Set(slots.map(x => 'slot:' + x.id));
  if (rs.length > 12) warn.push('仅读取了前 12 个权限组。');
  for (const sec of rs.slice(0, 12)) {
    if (!sec || typeof sec !== 'object') continue;
    const id = pkS(sec.id, 50);
    if (/^sec:/.test(id)) { warn.push('扩展包不能直接指定你的某个分区（“' + id.slice(0, 30) + '”）。它应声明一个槽位，由你选择分区，因此该请求已略过。'); continue; }
    if (/^slot:/.test(id) && !declared.has(id)) { warn.push(`此扩展包请求通过“${id.slice(0, 30)}”访问，但它未声明该槽位，因此该请求已略过。`); continue; }
    const t = pkpTarget(id);
    if (!t) { warn.push(`此扩展包请求访问“${id || '?'}”，但 OpenTick 不提供该访问，因此该请求已略过。`); continue; }
    const caps = [];
    for (const c of pkpArr(sec.capabilities).slice(0, 24)) {
      if (!c || typeof c !== 'object') continue;
      const cid = pkS(c.id, 40), def = t.caps[cid];
      if (!def) { warn.push(`针对${t.name}的权限“${cid || '?'}”在此版本 OpenTick 中不存在，因此已略过。`); continue; }
      if (seen.has(pkpKey(id, cid))) continue;
      const scope = pkpScopeClean(c.scope, def, t, cid, warn); if (!scope) continue;
      seen.add(pkpKey(id, cid)); caps.push({ id: cid, scope, required: c.required === true, reason: pkS(c.reason, 160) });
    }
    if (caps.length) out.push({ id, reason: pkS(sec.reason, 200), capabilities: caps });
  }
  return out.length || slots.length ? { sections: out, ...(slots.length ? { slots } : {}) } : null;
}
// "slots": the places a pack says it works with, which the PERSON fills with one of their sections ("the section where you keep your books"). Never chosen by the pack.
function pkpSlotsClean(raw, warn) {
  if (raw == null) return []; if (!Array.isArray(raw)) { warn.push('此扩展包的槽位格式不是 OpenTick 能理解的形式，因此它不声明任何槽位。'); return []; }
  if (raw.length > 4) warn.push('仅读取了前 4 个槽位。'); const out = [], seen = new Set();
  for (const r of raw.slice(0, 4)) {
    if (!r || typeof r !== 'object') continue; const id = String(r.id == null ? '' : r.id).toLowerCase();
    if (!/^[a-z0-9-]{1,24}$/.test(id) || seen.has(id)) { warn.push(`名为“${pkS(r.id, 30)}”的槽位无效（只能含小写字母、数字和连字符，最多 24 个字符）或重复，因此已略过。`); continue; } seen.add(id);
    out.push({ id, name: pkS(r.name, 40) || id, reason: pkS(r.reason, 160), accepts: r.accepts === 'custom' ? 'custom' : 'any', required: r.required === true });
  }
  return out;
}
// the scope as it will be shown AND enforced: every limit is explicit (a field list, a record rule), never left to "whatever the app decides later"
function pkpScopeClean(raw, def, t, cid, warn) {
  const sc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, out = {}, label = `“${cid}” for ${t.name}`;
  for (const k of Object.keys(sc)) if (!['fields', 'records', 'relationships'].includes(k)) warn.push(`${label}的限制“${k}”未知，已忽略。`);
  if (def.fields) {
    const asked = pkpArr(sc.fields).map(f => pkS(f, 30)), ok = asked.filter(f => def.fields.includes(f)), bad = asked.filter(f => !def.fields.includes(f));
    if (bad.length) warn.push(`${label}指定了不能共享的字段（${bad.join(', ')}）；已略过。`);
    if (asked.length && !ok.length) { warn.push(`${label}没有可用字段，因此已略过。`); return null; }
    out.fields = pkpSort(ok.length ? ok : (def.defFields || def.fields));
  } else if (sc.fields !== undefined) warn.push(`${label}不能按字段限制，因此该限制已忽略。`);
  if (def.records) {
    const r = sc.records === undefined ? def.records[0] : String(sc.records);
    if (!def.records.includes(r)) { warn.push(`${label}请求了记录范围“${pkS(r, 20)}”，但 OpenTick 不支持该范围，因此已略过。（支持：${def.records.join(', ')}。）`); return null; }
    out.records = r;
  } else if (sc.records !== undefined) warn.push(`${label}不能按记录限制，因此该限制已忽略。`);
  if (def.relationships) out.relationships = pkpSort(pkpArr(sc.relationships).map(x => pkS(x, 20)).filter(x => def.relationships.includes(x)).concat(pkpArr(sc.relationships).length ? [] : def.relationships));
  return out;
}

// the structure of a manifest kept on a pack's record (the real checks were made when the pack was read); only literals and function declarations, migrate() calls it
function pkpNormManifest(m) {
  if (!m || typeof m !== 'object' || (!Array.isArray(m.sections) && !Array.isArray(m.slots))) return null; const out = [];
  if (!Array.isArray(m.sections)) m = { ...m, sections: [] };
  for (const sec of m.sections.slice(0, 12)) {
    if (!sec || typeof sec.id !== 'string' || !/^[a-z0-9:*-]{1,50}$/.test(sec.id)) continue; const caps = [];
    for (const c of (Array.isArray(sec.capabilities) ? sec.capabilities : []).slice(0, 24)) { if (!c || typeof c.id !== 'string' || !/^[a-z_]{1,40}$/.test(c.id)) continue; caps.push({ id: c.id, scope: pkpNormCap({ gr: 1, scope: c.scope }).scope, required: c.required === true, reason: String(c.reason == null ? '' : c.reason).slice(0, 160) }); }
    if (caps.length) out.push({ id: sec.id, reason: String(sec.reason == null ? '' : sec.reason).slice(0, 200), capabilities: caps });
  }
  const slots = []; for (const r of (Array.isArray(m.slots) ? m.slots : []).slice(0, 4)) if (r && typeof r.id === 'string' && /^[a-z0-9-]{1,24}$/.test(r.id) && !slots.some(x => x.id === r.id)) slots.push({ id: r.id, name: String(r.name == null ? r.id : r.name).slice(0, 40), reason: String(r.reason == null ? '' : r.reason).slice(0, 160), accepts: r.accepts === 'custom' ? 'custom' : 'any', required: r.required === true });
  return out.length || slots.length ? { sections: out, ...(slots.length ? { slots } : {}) } : null;
}
function pkpDefaultScope(target, cap) { const t = pkpTarget(target), d = t && t.caps[cap], o = {}; if (!d) return o; if (d.fields) o.fields = pkpSort(d.defFields || d.fields); if (d.records) o.records = d.records[0]; return o; }

/* ---------- state ---------- */
// a scope in its one canonical shape (lists sorted, nothing unknown kept); used for stored grants and to compare what was allowed here with what was granted
function pkpScopeNorm(x) {
  const sc = x && typeof x === 'object' && !Array.isArray(x) ? x : {}, scope = {};
  if (Array.isArray(sc.fields)) scope.fields = pkpSort(sc.fields.filter(v => typeof v === 'string' && v.length <= 30).slice(0, 26));
  if (sc.records === 'pack-created' || sc.records === 'pack-linked' || sc.records === 'all') scope.records = sc.records;
  if (Array.isArray(sc.relationships)) scope.relationships = pkpSort(sc.relationships.filter(v => typeof v === 'string' && v.length <= 20).slice(0, 6));
  return scope;
}
function pkpNormCap(c) {
  if (!c || typeof c !== 'object') return null;
  const t = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0), scope = pkpScopeNorm(c.scope);
  const rv = t(c.rv), gr = t(c.gr) && t(c.e) <= rv ? t(c.gr) : 0; // (a grant that says it saw a revocation that never happened is not a grant)
  return { rv, rk: rv ? (c.rk === 'd' ? 'd' : 'r') : '', gr, e: gr ? t(c.e) : 0, scope: gr ? scope : {}, ver: String(c.ver == null ? '' : c.ver).slice(0, 20), dev: String(c.dev == null ? '' : c.dev).slice(0, 60) };
}
function pkpNormalise(r) {
  if (!r || typeof r !== 'object') return null;
  const packId = typeof r.packId === 'string' && /^[a-z0-9-]{1,40}$/.test(r.packId) ? r.packId : ''; if (!packId) return null;
  r.id = 'pp-' + packId; r.packId = packId; const caps = {}, src = r.caps && typeof r.caps === 'object' && !Array.isArray(r.caps) ? r.caps : {};
  for (const k of Object.keys(src).slice(0, 200)) if (/^[a-z0-9:-]{1,50}\.[a-z_]{1,40}$/.test(k)) { const c = pkpNormCap(src[k]); if (c) caps[k] = c; }
  r.caps = caps; return r;
}
const pkpRec = packId => (S.pkperms || []).find(r => r.packId === packId) || null;
// 'ask' (nothing decided) | 'granted' | 'denied' (said no at install) | 'revoked' (taken back later)
function pkpState(c) { if (!c) return 'ask'; if (c.gr > 0 && c.e === c.rv) return 'granted'; return c.rv > 0 ? (c.rk === 'd' ? 'denied' : 'revoked') : 'ask'; }
const pkpCap = (packId, key) => { const r = pkpRec(packId); return r ? r.caps[key] || null : null; };

function pkpScopeAnd(a, b) {
  const out = {}, rank = { 'pack-created': 1, 'pack-linked': 2, all: 3 };
  for (const k of ['fields', 'relationships']) { if (a[k] || b[k]) out[k] = a[k] && b[k] ? a[k].filter(x => b[k].includes(x)) : (a[k] || b[k]).slice(); }
  if (a.records || b.records) out.records = a.records && b.records ? (rank[a.records] <= rank[b.records] ? a.records : b.records) : (a.records || b.records);
  return out;
}
function pkpMergeCap(a, b) {
  if (!a || !b) return a || b;
  const rv = Math.max(a.rv, b.rv), top = a.rv > b.rv ? a : b.rv > a.rv ? b : null;
  const rk = !rv ? '' : top ? top.rk : (a.rk === 'd' || b.rk === 'd' ? 'd' : 'r');
  const live = [a, b].filter(c => c.gr > 0 && c.e === rv).sort((x, y) => y.gr - x.gr || (x.dev < y.dev ? -1 : 1));
  if (!live.length) { const who = top || [a, b].sort((x, y) => y.gr - x.gr || (x.dev < y.dev ? -1 : 1))[0]; return { rv, rk, gr: 0, e: 0, scope: {}, ver: who.ver, dev: who.dev }; }
  return { rv, rk, gr: live[0].gr, e: rv, scope: live.length > 1 ? pkpScopeAnd(live[0].scope, live[1].scope) : live[0].scope, ver: live[0].ver, dev: live[0].dev };
}
COLL_MERGE.pkperms = (x, y, w) => {
  const nx = pkpNormalise({ ...x, caps: x.caps || {} }) || { caps: {} }, ny = pkpNormalise({ ...y, caps: y.caps || {} }) || { caps: {} }, caps = {}; // (both sides are made valid before they are compared)
  for (const k of new Set([...Object.keys(nx.caps), ...Object.keys(ny.caps)])) { const c = pkpMergeCap(nx.caps[k], ny.caps[k]); if (c) caps[k] = c; }
  const m = pkpNormalise({ ...w, caps }); m.u = w.u;
  if (prefCanon({ ...m, u: 0 }) !== prefCanon({ ...w, u: 0 })) m.u = Math.max(x.u || 0, y.u || 0) + 1; // differs from the winner → must propagate
  return m;
};
// "never widen" for the whole record: a stale copy that was deleted at least as recently as it was edited takes no part (see mergeData)

/* ---------- decisions (only ever made by the person, through the screens in packpermui.js) ---------- */
function pkpRecFor(packId) {
  let r = pkpRec(packId); if (!r) { r = pkpNormalise({ packId, caps: {} }); S.pkperms.push(r); } return r;
}
// grant: a new epoch when the scope widens (revoke first), the same epoch when it narrows or stays
function pkpGrant(packId, key, scope, ver) {
  const r = pkpRecFor(packId), cur = r.caps[key], now = Date.now(), st = pkpState(cur);
  let c = cur ? { ...cur } : { rv: 0, rk: '', gr: 0, e: 0, scope: {}, ver: '', dev: '' };
  if (st === 'granted' && prefCanon(pkpScopeAnd(c.scope, scope)) !== prefCanon(scope)) { c.rv = Math.max(now, c.rv + 1, c.gr + 1); c.rk = 'r'; } // the new scope is wider somewhere: a fresh epoch
  r.caps[key] = pkpNormCap({ ...c, gr: Math.max(now, c.gr + 1, c.rv + 1), e: c.rv, scope, ver, dev: actDev() }); pkpOkMap()[packId + '|' + key] = JSON.parse(JSON.stringify(r.caps[key].scope || {})); pkpTouch(); return r.caps[key]; // (the person decided it here: it is allowed here)
}
function pkpRevoke(packId, key, kind = 'r') {
  const r = pkpRec(packId); if (!r) { if (kind !== 'd') return false; } const rr = r || pkpRecFor(packId), c = rr.caps[key], now = Date.now();
  rr.caps[key] = pkpNormCap({ ...(c || {}), rv: Math.max(now, (c ? c.rv : 0) + 1, (c ? c.gr : 0) + 1), rk: kind, gr: 0, ver: c ? c.ver : '', dev: actDev() }); delete pkpOkMap()[packId + '|' + key]; pkpTouch(); return true;
}
const pkpRevokeAll = packId => { const r = pkpRec(packId); if (!r) return 0; let n = 0; for (const k of Object.keys(r.caps)) if (pkpState(r.caps[k]) === 'granted') { pkpRevoke(packId, k, 'r'); n++; } return n; };
function pkpTouch() { const d = pkpDevice(); if (!d.seen) { d.seen = true; d.confirmed = true; } save(); } // a device that decides something itself has seen the permissions

/* ---------- this device: new devices confirm once ---------- */
// device-local (S.settings is not synced for this key): a device that RECEIVES permissions it never saw asks the person before they apply on it
function pkpDevice() { const s = S.settings; return s.pkDevice && typeof s.pkDevice === 'object' ? s.pkDevice : (s.pkDevice = { seen: false, confirmed: true }); }
function pkpArrived(hadBefore) { // called after a merge: permissions appeared on a device that had none and has not decided anything yet
  const d = pkpDevice(); if (d.seen || hadBefore) return;
  if (S.pkperms.some(r => Object.values(r.caps).some(c => pkpState(c) === 'granted'))) { d.seen = true; d.confirmed = false; d.since = Date.now(); } // (the caller stores it)
}
const pkpUnconfirmed = () => !pkpDevice().confirmed;
/* ---------- 0.12.0: where a permission applies (this device only, or every device) ---------- */
const pkpScope = () => (S.settings.permScope === 'sync' ? 'sync' : 'device');
// what was allowed on THIS device ('packId|<target>.<cap>' -> the scope allowed here). Device-local like pkDevice; a device that already applied its permissions before 0.12.0 keeps them (they were allowed here)
function pkpOkMap() {
  const d = pkpDevice(); if (!d.ok || typeof d.ok !== 'object' || Array.isArray(d.ok)) d.ok = {};
  if (!d.okSeeded && d.confirmed) { d.okSeeded = 1; for (const r of S.pkperms || []) for (const k of Object.keys(r.caps || {})) { const c = r.caps[k]; if (pkpState(c) === 'granted') d.ok[r.packId + '|' + k] = JSON.parse(JSON.stringify(c.scope || {})); } }
  return d.ok;
}
// does a granted capability apply on this device? ('sync': yes; 'device': only what was allowed here, and a narrower scope than the one allowed here still applies)
function pkpHere(packId, key, c) { // (both scopes are put in the same order first: a list of fields in another order is the same list)
  if (pkpScope() === 'sync') return true; const a = pkpOkMap()[packId + '|' + key]; if (!a || !c) return false;
  const na = pkpScopeNorm(a), nc = pkpScopeNorm(c.scope); return prefCanon(pkpScopeAnd(na, nc)) === prefCanon(nc);
}
function pkpApprove(packId, key) { const c = pkpCap(packId, key); if (!c || pkpState(c) !== 'granted') return false; pkpOkMap()[packId + '|' + key] = JSON.parse(JSON.stringify(c.scope || {})); pkpTouch(); return true; }
// the granted permissions that wait for the person's OK on this device, as [packId, key]
function pkpWaiting() { const out = []; if (pkpScope() === 'sync') return out; for (const r of S.pkperms || []) for (const k of Object.keys(r.caps || {})) { const c = r.caps[k]; if (pkpState(c) === 'granted' && !pkpHere(r.packId, k, c) && (typeof pksState !== 'function' || pksState(r.packId) === 'installed')) out.push([r.packId, k]); } return out; }
function pkpSetScope(v) { S.settings.permScope = v === 'sync' ? 'sync' : 'device'; if (S.settings.permScope === 'device') pkpOkMap(); save(); }
function pkpConfirmDevice() { const d = pkpDevice(); d.confirmed = true; d.seen = true; d.okSeeded = 1; for (const r of S.pkperms || []) for (const k of Object.keys(r.caps || {})) if (pkpState(r.caps[k]) === 'granted') pkpApprove(r.packId, k); save(); pkAudit({ packId: '', op: 'confirm-device', target: '', rec: '', ok: true, cap: '' }); }

/* ---------- the question every operation asks ---------- */
// → { ok: true, scope } | { ok: false, missing: '<target>.<cap>', why }.  ctx: { fields: [..] | field: '..', recordId, relationship }
function pkCan(packId, target, capId, ctx = {}) {
  const key = pkpKey(target, capId), no = why => ({ ok: false, missing: key, why });
  const t = pkpTarget(target); let def = t && t.caps[capId]; if (!def) return no(`OpenTick 没有针对 ${target} 的权限“${capId}”。`);
  if (typeof Vault !== 'undefined' && Vault.locked) return no('OpenTick 已锁定。请先输入你的口令；锁定期间不会读取或更改任何内容。'); // (0.10.2: belt and braces: while locked the data on screen is an empty set, but a pack never gets to try)
  const st = typeof pksState === 'function' ? pksState(packId) : '';
  if (st !== 'installed') return no(st === 'disabled' ? '此扩展包已关闭。' : st === 'removed' ? '此扩展包已被移除。' : '此扩展包未安装。');
  if (target === 'pack:' + packId && def.kind !== 'create' && def.kind !== 'modify' && def.kind !== 'delete') return { ok: true, scope: {} }; // a pack reading its own sections needs no permission
  const c = pkpCap(packId, key), s = pkpState(c);
  if (s !== 'granted') return no(s === 'denied' ? '添加扩展包时你拒绝了此权限。' : s === 'revoked' ? '你已关闭此权限。' : '你尚未允许此权限。');
  if (pkpUnconfirmed()) return no('此设备是你的账号的新设备。请先查看你的扩展包在此设备上的权限（设置 → 分区与扩展包）。');
  if (!pkpHere(packId, key, c)) return no('此权限已在另一台设备上允许' + (c.dev ? '（' + c.dev + '）' : '') + '，但尚未在此设备上允许。在此处允许：设置 → 分区与扩展包 → 权限。');
  let real = target; // a slot is the section the person chose for it: its capabilities, fields and records are THAT section's (nothing is allowed for a slot nobody has bound, or whose section is gone)
  if (typeof saSlotName === 'function' && saSlotName(target)) {
    real = saSlotTarget(packId, target); if (!real) return no(saSlotsOf(packId).some(x => x.id === saSlotName(target)) && (pksRec(packId).slots || {})[saSlotName(target)] ? '你为此选择的分区已不存在。请选择另一个（设置 → 分区与扩展包）。' : '你尚未选择这指的是哪个分区（设置 → 分区与扩展包）。');
    const rt = pkpTarget(real), rd = rt && rt.caps[capId]; if (!rd) return no('该类型的分区无法执行此操作。'); def = rd;
  }
  const sc = c.scope || {}, want = ctx.fields || (ctx.field ? [ctx.field] : []);
  if (def.fields && want.length) { const miss = want.filter(f => !(sc.fields || []).includes(f)); if (miss.length) return no(`此权限不包括字段 ${miss.join(', ')}。`); }
  if (def.records && ctx.recordId !== undefined) {
    const rule = def.records.includes(sc.records) ? sc.records : def.records[0];
    if (rule !== 'all') { // ('all' = any of your records: the person allowed that, and it is shown as wide wherever it is asked or granted)
      const own = typeof pkpOwns === 'function' && pkpOwns(packId, real, ctx.recordId), linked = typeof pkpLinked === 'function' && pkpLinked(packId, real, ctx.recordId);
      if (!(rule === 'pack-linked' ? own || linked : own)) return no(rule === 'pack-linked' ? '此权限仅涵盖此扩展包创建或关联的记录。' : '此权限仅涵盖此扩展包创建的记录。（你可以在设置 → 分区与扩展包 → 权限中允许更多。）');
    }
  }
  if (ctx.relationship && def.relationships && !(sc.relationships || def.relationships).includes(ctx.relationship)) return no('此权限不包括该类型的链接。');
  return { ok: true, scope: sc };
}

/* ---------- the activity log: S.pkact (sealed, synced; never the contents of a record) ---------- */
// An event is HISTORY, not a command: applying one that arrived from another device never runs anything. Only 'undone' changes, and only to true.
function pkpCleanAct(list) {
  const seen = new Set(), n = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0), s = (v, k) => String(v == null ? '' : v).slice(0, k);
  return (Array.isArray(list) ? list : []).filter(e => e && typeof e.id === 'string' && /^pa-[\w-]{4,40}$/.test(e.id) && !seen.has(e.id) && seen.add(e.id)).map(e => ({
    id: e.id, packId: s(e.packId, 40), packVer: s(e.packVer, 20), op: s(e.op, 40), dev: s(e.dev, 60), target: s(e.target, 50), rec: s(e.rec, 60), ts: n(e.ts), ok: e.ok !== false, cap: s(e.cap, 90), why: s(e.why, 160),
    undone: e.undone === true, undoOf: e.undoOf ? s(e.undoOf, 40) : null, u: n(e.u) }));
}
COLL_MERGE.pkact = (x, y, w) => (x.undone === y.undone ? w : { ...w, undone: true, u: Math.max(x.u || 0, y.u || 0) + 1 }); // undone is sticky: never applied twice, never "un-undone"
function pkAudit(e) {
  const ev = { id: 'pa-' + uid().replace(/[^\w-]/g, '').slice(0, 14), packId: e.packId || '', packVer: e.packVer || (typeof pksRec === 'function' && pksRec(e.packId) ? pksRec(e.packId).version : ''), op: e.op, dev: actDev(), target: e.target || '', rec: e.rec == null ? '' : String(e.rec), ts: Date.now(),
    ok: e.ok !== false, cap: e.cap || '', why: e.ok === false ? String(e.why || '').slice(0, 160) : '', undone: false, undoOf: e.undoOf || null };
  S.pkact.push(ev);
  if (S.pkact.length > 2000) { // keep the newest; the events that say who made a record (creates) are kept the longest
    const drop = S.pkact.length - 2000, old = S.pkact.filter(x => x.op !== 'create').sort((a, b) => a.ts - b.ts).slice(0, drop), gone = new Set(old.map(x => x.id));
    S.pkact = S.pkact.filter(x => !gone.has(x.id)); if (S.pkact.length > 2000) S.pkact.sort((a, b) => a.ts - b.ts).splice(0, S.pkact.length - 2000);
  }
  save(); return ev;
}
// who made a record is what the APP wrote down when it made it, never what a pack says
const pkpOwns = (packId, target, id) => (target === 'reminders' && typeof pkrOwns === 'function' ? pkrOwns(packId, id) : S.pkact.some(e => e.packId === packId && e.op === 'create' && e.ok && !e.undone && e.target === target && e.rec === String(id)));

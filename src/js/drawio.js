/* OpenTick drawio: drawings as pictures and files, and how they sit in notes.
   · painting on a canvas (the editor, PNG files, the clipboard) uses the SAME paths as the SVG file (draw.js: drStrokeD), so what you see is what is exported
   · a drawing in a note is one line of Markdown: ![name](ot-drawing:ID). Inside OpenTick it shows as the picture, and a click opens the editor
   · leaving OpenTick it becomes an ordinary SVG picture, in the way every Markdown app understands: a folder of .svg files next to the .md (a .zip), or one .md with
     the pictures inside it as data: images. The SVG carries the strokes inside it (a <metadata> block), so importing it again gives back a drawing you can keep editing,
     and any other SVG you import becomes a picture to draw over.
   · Settings → Notes & drawing: the pen, the eraser and the paper; and what is stored. */

/* ---------- painting ---------- */
const DW_PATHS = typeof WeakMap === 'function' ? new WeakMap() : null, DW_IMGS = new Map();
function drPath2D(s) { let p = DW_PATHS && DW_PATHS.get(s); if (!p) { p = new Path2D(drStrokeD(s)); if (DW_PATHS) DW_PATHS.set(s, p); } return p; }
// the halo painted UNDER a stroke that is hard to see on the page as shown (o.halo = its colour; display only: files, the clipboard and sync never have it)
function drPaintHalo(g, s, hc) {
  g.save(); g.globalAlpha = 1; g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = hc; g.fillStyle = hc;
  if (s.k === 'text') { const C = drC(); g.font = `${s.s}px Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif`; g.textBaseline = 'alphabetic'; g.lineWidth = 3; String(s.t).split('\n').forEach((l, i) => g.strokeText(l, s.p[0], s.p[1] + s.s * C.ASC + i * s.s * C.LH)); }
  else if (drFree(s) && s.q) { g.lineWidth = 3; g.stroke(drPath2D(s)); g.fill(drPath2D(s)); }
  else if (drFree(s) && s.p.length === 2) { g.beginPath(); g.arc(s.p[0], s.p[1], Math.max(0.2, s.w / 2) + 1.5, 0, 7); g.fill(); }
  else { g.lineWidth = s.w + 3; g.stroke(drPath2D(s)); }
  g.restore();
}
function drPaintStroke(g, s, o) {
  if (o && o.halo) drPaintHalo(g, s, o.halo);
  const C = drC(); g.save(); g.globalAlpha = s.o;
  if (s.k === 'text') { g.fillStyle = s.c; g.font = `${s.s}px Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif`; g.textBaseline = 'alphabetic'; String(s.t).split('\n').forEach((l, i) => g.fillText(l, s.p[0], s.p[1] + s.s * C.ASC + i * s.s * C.LH)); g.restore(); return; }
  if (s.k === 'hi') g.globalCompositeOperation = 'multiply';
  const path = drPath2D(s); g.lineJoin = 'round';
  if (drFree(s)) {
    if (s.q) { g.fillStyle = s.c; g.fill(path); }
    else if (s.p.length === 2) { g.fillStyle = s.c; g.beginPath(); g.arc(s.p[0], s.p[1], Math.max(0.2, s.w / 2), 0, 7); g.fill(); }
    else { g.strokeStyle = s.c; g.lineWidth = s.w; g.lineCap = s.k === 'hi' ? 'square' : 'round'; g.stroke(path); }
  } else { if (s.f) { g.fillStyle = s.f; g.fill(path); } g.strokeStyle = s.c; g.lineWidth = s.w; g.lineCap = 'round'; g.stroke(path); }
  g.restore();
}
// the picture kept under a drawing (an imported SVG or photo): loaded once, then painted from memory
function drImage(d, done) {
  const hit = DW_IMGS.get(d.img); if (hit) return hit.complete && hit.naturalWidth ? hit : null;
  const im = new Image(); DW_IMGS.set(d.img, im); if (DW_IMGS.size > 12) DW_IMGS.delete(DW_IMGS.keys().next().value); im.onload = () => { if (done) done(); }; im.src = d.img; return null;
}
// the paper, its lines and the picture under the strokes. o.transparent: no paper · o.editor: a chequer-free grey page edge and a shadow
function drPaintPage(g, d, o) {
  o = o || {}; const w = d.w, h = d.h, dk = o.view === 'dark', paper = o.view ? drShownPaper(d.paper, o.view) : d.paper, back = paper || drBackdrop('', o.view, ''); // o.view: how the page LOOKS (light / dark); the drawing itself is not changed
  if (o.editor) { g.save(); g.shadowColor = dk ? 'rgba(0,0,0,.6)' : 'rgba(0,0,0,.28)'; g.shadowBlur = 14; g.shadowOffsetY = 3; g.fillStyle = paper || back; g.fillRect(0, 0, w, h); g.restore(); if (!paper) { g.save(); g.fillStyle = dk ? 'rgba(255,255,255,.06)' : 'rgba(120,120,130,.08)'; const q = 24; for (let y = 0; y < h; y += q) for (let x = (y / q) % 2 ? q : 0; x < w; x += q * 2) g.fillRect(x, y, Math.min(q, w - x), Math.min(q, h - y)); g.restore(); } }
  else if (!o.transparent && paper) { g.fillStyle = paper; g.fillRect(0, 0, w, h); }
  if (!o.transparent) { const bg = drBgD(d); if (bg) { g.save(); g.strokeStyle = drBgColor(d, back); g.globalAlpha = d.bg === 'dots' ? 0.3 : 0.12; g.lineWidth = d.bg === 'dots' ? 2.4 : 1; g.lineCap = 'round'; g.stroke(new Path2D(bg)); g.restore(); } }
  if (d.img) { const im = drImage(d, o.onImg); if (im) { const k = Math.min(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * k, ih = im.naturalHeight * k; g.drawImage(im, (w - iw) / 2, (h - ih) / 2, iw, ih); } }
  if (o.editor && o.px) { g.save(); g.strokeStyle = drChrome(back, o.desk).edge; g.lineWidth = 1.5 * o.px; g.strokeRect(-0.75 * o.px, -0.75 * o.px, w + 1.5 * o.px, h + 1.5 * o.px); g.restore(); } // the edge of the page reads at 3:1 against the desk and the paper (o.px: one screen pixel in page units)
}

/* ---------- pictures and files ---------- */
const drFile = (d, ext) => ((d.name || 'drawing').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'drawing') + '.' + ext;
function drCanvas(d, o) {
  o = o || {}; const k = o.size ? Math.min(8000, Math.max(16, +o.size)) / Math.max(d.w, d.h) : Math.min(2, 4096 / Math.max(d.w, d.h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(d.w * k)); c.height = Math.max(1, Math.round(d.h * k));
  const g = c.getContext('2d'); g.scale(k, k); drPaintPage(g, d, { transparent: !!o.transparent, onImg: null }); for (const s of d.strokes) drPaintStroke(g, s); return c;
}
const drBlob = (c, type) => new Promise(res => c.toBlob(res, type || 'image/png'));
async function drExportSvgFile(d) { try { if (await saveText(drFile(d, 'svg'), drToSvg(d), 'image/svg+xml')) toast('已导出 SVG'); } catch (e) { toast('导出失败：' + (e.message || e)); } }
async function drExportPngFile(d) { try { const b = await drBlob(drCanvas(d)); if (b && await saveBlob(drFile(d, 'png'), b)) toast('已导出图片'); } catch (e) { toast('导出失败：' + (e.message || e)); } }
async function drCopyPng(d) {
  try { if (!navigator.clipboard || typeof ClipboardItem !== 'function') { toast('此处无法复制图片：请使用导出'); return; } const b = await drBlob(drCanvas(d)); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('已复制图片'); } catch (e) { toast('无法复制：' + (e.message || e)); }
}
// a photo or picture file -> a drawing record to draw over (not stored): scaled down until it fits inside a record
async function drFromPicture(f) {
  const url = URL.createObjectURL(f); try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('不是图片')); i.src = url; });
    let k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), q = 0.86;
    for (let n = 0; n < 8; n++) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); const u = c.toDataURL('image/jpeg', q); if (u.length < drC().MAX_IMG - 2000 && /^data:image\/jpeg;base64,/.test(u)) return drNew({ name: f.name.replace(/\.[^.]+$/, ''), w: c.width, h: c.height, bg: 'plain', paper: '', img: u }); k *= 0.75; q = Math.max(0.5, q - 0.06); }
    return null;
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- ZIP (stored, no compression: the pictures are small text) ---------- */
const ZIP_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function zipCrc(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = ZIP_CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
// entries [{ name, data: string | Uint8Array }] -> a Blob (a .zip every unzip tool opens)
function zipStore(entries) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0; const now = new Date(), dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff, dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  for (const e of entries) {
    const name = enc.encode(e.name), data = typeof e.data === 'string' ? enc.encode(e.data) : e.data, crc = zipCrc(data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    parts.push(h.buffer, name, data); central.push(c.buffer, name); off += 30 + name.length + data.length;
  }
  const cl = central.reduce((a, b) => a + (b.byteLength != null ? b.byteLength : b.length), 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cl, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/* ---------- drawings in Markdown ---------- */
const DR_MD_REF = /!\[([^\]\n]*)\]\(\s*ot-drawing:([\w-]{1,48})\s*\)/g;
const drSlug = (s, n) => ((String(s || '').toLowerCase().normalize ? String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '') : String(s || '').toLowerCase()).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'drawing') + (n > 1 ? '-' + n : '');
const drDataUri = svg => 'data:image/svg+xml;base64,' + drB64(svg);
// the text of a note with its drawings turned into pictures other apps can show. how: 'data' (the picture inside the line) or 'files' (a path to a .svg that goes in a folder next to the file)
// -> { md, files: [{ name, data }], count, missing }
function drMdOut(md, how, dir) {
  const files = [], used = new Set(); let count = 0, missing = 0;
  const out = String(md).replace(DR_MD_REF, (m, alt, id) => {
    const d = drById(id); if (!d) { missing++; return alt ? `*（${alt}：此设备上没有这幅绘图）*` : '*（此设备上没有这幅绘图）*'; }
    count++; const label = (alt || d.name || '绘图').replace(/[\[\]\n]/g, ' ').trim(), svg = drToSvg(d);
    if (how === 'data') return `![${label}](${drDataUri(svg)})`;
    let base = drSlug(d.name || alt, 1), n = 1; while (used.has(base)) base = drSlug(d.name || alt, ++n); used.add(base); const path = `${dir}/${base}.svg`; files.push({ name: path, data: svg });
    return `![${label}](${path.split('/').map(encodeURIComponent).join('/')})`;
  });
  return { md: out, files, count, missing };
}
// Markdown that arrives with pictures -> drawings. resolve(path) gives the text of an .svg that sits next to the Markdown (or null). Only SVG pictures are taken: a PNG or a link on the web stays as it was.
// -> { md, ids }
function drMdIn(md, resolve) {
  const ids = []; const text = String(md);
  const out = text.replace(/!\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"\n]*")?\s*\)/g, (m, alt, a, b) => {
    const url = (a || b || '').trim(); let svg = null;
    const du = url.match(/^data:image\/svg\+xml(;[a-z0-9=-]+)*,(.*)$/is);
    if (du) { try { svg = /;base64/i.test(du[1] || '') ? decodeURIComponent(escape(atob(du[2].replace(/\s+/g, '')))) : decodeURIComponent(du[2]); } catch (e) { return m; } }
    else if (/\.svg(\?[^\s]*)?$/i.test(url) && !/^[a-z][a-z0-9+.-]*:/i.test(url) && typeof resolve === 'function') { let p = url; try { p = decodeURIComponent(url); } catch (e) { /* use as is */ } svg = resolve(p.split('?')[0]); }
    if (!svg) return m; const d = drFromSvg(svg, alt || ''); if (!d) return m; drAdd(d); ids.push(d.id); return `![${alt || d.name || ''}](ot-drawing:${d.id})`;
  });
  return { md: out, ids };
}
// a note's text for the clipboard / a file: how = 'data' | 'files'
const noteHasDrawings = n => drRefs(noteMarkdown(n)).length > 0;
async function drNoteExport(n) {
  const md = noteMarkdown(n), refs = drRefs(md); if (!refs.length) return false;
  const i = await askMenu('导出“' + noteTitle(n) + '”', [{ label: 'Markdown 和一个 SVG 图片文件夹（.zip）' }, { label: '一个内含图片的 Markdown 文件' }]); if (i == null) return true;
  try {
    const base = noteFile(n).replace(/\.md$/, '');
    if (i === 0) { const r = drMdOut(md, 'files', base + '-drawings'), blob = zipStore([{ name: base + '.md', data: r.md }, ...r.files]); if (await saveBlob(base + '.zip', blob)) toast(`已导出，含 ${r.count} 幅绘图`); }
    else { const r = drMdOut(md, 'data'); if (await saveText(noteFile(n), r.md, 'text/markdown')) toast(`已导出，内含 ${r.count} 幅绘图`); }
  } catch (e) { toast('导出失败：' + (e.message || e)); }
  return true;
}
async function drNoteCopy(n) {
  const md = noteMarkdown(n); if (!drRefs(md).length) return false; const r = drMdOut(md, 'data');
  try { await navigator.clipboard.writeText(r.md); toast('已复制，内含绘图'); } catch (e) { toast('无法复制：' + (e.message || e)); } return true;
}
// files picked together (text of .md / .svg files, or the entries of a .zip) -> notes. Returns the notes made.
function drImportFiles(entries) {
  const byPath = new Map(), made = []; for (const e of entries) byPath.set(String(e.name).replace(/\\/g, '/').toLowerCase(), e.text);
  const norm = p => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase(), dirOf = n => (n.includes('/') ? n.slice(0, n.lastIndexOf('/') + 1) : '');
  for (const e of entries) {
    if (/\.svg$/i.test(e.name) && !entries.some(x => /\.(md|markdown)$/i.test(x.name))) { // an SVG on its own: its own drawing note
      const d = drFromSvg(e.text, e.name.replace(/^.*\//, '').replace(/\.[^.]+$/, '')); if (!d) continue; drAdd(d); d.from = { t: 'note', id: '' };
      const note = newNote({ title: d.name || '绘图', body: drRef(d.id) + '\n' }); S.notes.push(note); made.push(note); continue;
    }
    if (!/\.(md|markdown)$/i.test(e.name)) continue;
    const dir = dirOf(String(e.name).replace(/\\/g, '/')), r = drMdIn(e.text, p => { const hit = byPath.get(norm(dir + p)); if (hit != null) return hit; const b = norm(p).replace(/^.*\//, ''); for (const [k, v] of byPath) if (k.endsWith('/' + b) || k === b) return v; return null; });
    const m = r.md.match(/^\s*#\s+(.+?)\s*\n+([\s\S]*)$/), note = newNote(m ? { title: m[1].trim(), body: m[2] } : { title: e.name.replace(/^.*\//, '').replace(/\.[^.]+$/, ''), body: r.md }); S.notes.push(note); made.push(note);
    for (const id of r.ids) { const d = drById(id); if (d) d.from = { t: 'note', id: note.id }; }
  }
  return made;
}

/* ---------- in the page ---------- */
function drEmbedHtml(id, alt) {
  const d = drById(id), label = (alt || (d && d.name) || '绘图');
  if (!d) return `<span class="dw-emb miss" title="此设备上（还）没有这幅绘图">${ic('dw-pen', 16)} <span>${esc(label)}：此设备上还没有这幅绘图</span></span>`;
  return `<span class="dw-emb" data-act="dwopen" data-dw="${esc(id)}" style="--dw-w:${Math.min(d.w, 900)}px" role="button" tabindex="0" aria-label="${esc(label)}：打开编辑" title="点击编辑这幅绘图">${drSvgInline(d, { cls: 'dw-e' })}<span class="dw-edit" aria-hidden="true">${ic('dw-pen', 13)} 编辑</span></span>`;
}
// after an edit, every copy of the picture on the page is redrawn
function dwRefresh(id) {
  if (!id) return; for (const el of $$(`.dw-emb[data-dw="${id}"]`)) { const t = document.createElement('template'); t.innerHTML = drEmbedHtml(id, ''); if (t.content.firstChild) el.replaceWith(t.content.firstChild); }
  const th = $$(`.dw-thumb[data-dw="${id}"]`); for (const el of th) el.innerHTML = drSvgInline(drById(id), { cls: 'dw-t' });
}
// every picture of a drawing on the page, redrawn (the page look changed: Settings, the theme, the editor's page menu)
function dwRefreshAll() { try { const ids = new Set(); for (const el of $$('.dw-emb[data-dw],.dw-thumb[data-dw]')) ids.add(el.dataset.dw); for (const id of ids) dwRefresh(id); } catch (e) { /* the page is not up yet */ } }
// the drawings no note shows and no pack made (kept: nothing is thrown away on its own)
function drUnused() {
  const used = new Set(); for (const n of S.notes) for (const id of drRefs(n.body)) used.add(id);
  for (const t of S.tasks) for (const id of drRefs(t.notes || '')) used.add(id); for (const e of S.centries || []) for (const id of drRefs(JSON.stringify(e.v || e.f || e))) used.add(id);
  return S.drawings.filter(d => !used.has(d.id) && !(d.from && d.from.t === 'pack'));
}
const drBytes = () => S.drawings.reduce((a, d) => a + JSON.stringify(d).length, 0);

/* ---------- actions ---------- */
const DW_ACT = {
  dwopen: async el => { const id = el && el.dataset && el.dataset.dw; if (id && drById(id)) await dwEdit(id); },
  // a new drawing as a note of its own
  notedraw: async () => {
    const id = await dwEdit(null, { from: { t: 'note', id: '' } }); if (!id) return; const d = drById(id), n = newNote({ ...noteHomePatch(noteScope()), title: d.name || '绘图', body: drRef(id) + '\n' }); S.notes.push(n); d.from = { t: 'note', id: n.id };
    U.page = 'notes'; U.noteSel = n.id; save(); sfx('add'); render();
  },
};
// "/drawing" in a note: draw, then the picture goes in as a block of its own
async function bedDrawing(inst, afterIdx) {
  const [k, owner] = bedOwner(inst), id = await dwEdit(null, { from: { t: k, id: owner || '' } }); if (!id) return; const f = blkInsertAfter(inst.doc, afterIdx, 'p', drRef(id)); inst.act = f.i; bedPaint(inst, { pos: 0 }); bedCommit(inst);
}
// Escape-proof keyboard: Enter / Space on a drawing in a note opens it
document.addEventListener('keydown', e => { const t = e.target; if ((e.key === 'Enter' || e.key === ' ') && t && t.classList && t.classList.contains('dw-emb') && !t.classList.contains('miss')) { e.preventDefault(); DW_ACT.dwopen(t); } });

/* ---------- Settings → Notes & drawing ---------- */
const DR_BARREL = [['eraser', '擦除'], ['select', '选择并移动'], ['pan', '移动页面'], ['none', '无操作']];
SET_REG.push(() => setPanel({
  tab: 'notes', id: 'draw', order: 40, title: '绘图',
  html: () => {
    const c = drCfg(), un = drUnused(), kb = Math.round(drBytes() / 1024);
    return `<p class="hint">在笔记中输入 <b>/</b> 然后选择“绘图”，或从笔记页面新建一篇绘图笔记。这里的设置都针对手写笔和指针；它们会保存在你同步的每台设备上（下方的页面外观除外）。</p>
    <label class="row"><span>笔压 <small class="hint">智能笔的压力对线条的影响程度（0 为关闭）</small></span><input type="range" min="0" max="100" step="5" data-drc="pressure" value="${c.pressure}"><b>${c.pressure}%</b></label>
    <label class="row"><span>平滑 <small class="hint">让抖动的手更稳</small></span><input type="range" min="0" max="100" step="5" data-drc="smooth" value="${c.smooth}"><b>${c.smooth}%</b></label>
    <label class="row"><span>橡皮擦 <small class="hint">笔的橡皮端，以及橡皮擦工具</small></span><select data-drc="eraser"><option value="stroke"${c.eraser === 'stroke' ? ' selected' : ''}>移除整条线</option><option value="pixel"${c.eraser === 'pixel' ? ' selected' : ''}>只擦除触及的部分</option></select></label>
    <label class="row"><span>笔身按钮 <small class="hint">笔侧面的按钮</small></span><select data-drc="barrel">${DR_BARREL.map(([v, n]) => `<option value="${v}"${c.barrel === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <h4>浅色与深色页面 <small class="hint">仅限此设备</small></h4>
    <p class="hint">只改变页面的<i>显示</i>方式：绘图保留其纸张，每一笔保留其颜色，在文件中、同步时和你的其他设备上都是如此。</p>
    <label class="row"><span>页面外观 <small class="hint">深色会把浅色纸张显示为深色。跟随应用则与主题一致。</small></span><select data-drc="view" aria-label="页面外观">${DW_LOOKS.map(([v, n]) => `<option value="${v}"${c.view === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="chkl"><input type="checkbox" data-drc="adapt"${c.adapt ? ' checked' : ''}> 保持每一笔都可见：在当前显示的页面上难以看清的墨迹下方加一条细描边（深色上的近黑色、浅色上的近白色）</label>
    <label class="chkl"><input type="checkbox" data-drc="palm"${c.palm ? ' checked' : ''}> 笔靠近时忽略搭在屏幕上的手</label>
    <label class="chkl"><input type="checkbox" data-drc="stylus"${c.stylus ? ' checked' : ''}> 仅用笔或鼠标绘图（手指移动页面）</label>
    <label class="chkl"><input type="checkbox" data-drc="straighten"${c.straighten ? ' checked' : ''}> 在线条末端停留片刻以将其拉直</label>
    <label class="chkl"><input type="checkbox" data-drc="snap"${c.snap ? ' checked' : ''}> 按住 Shift 绘制直角和正方形</label>
    <h4>已存储的绘图</h4><p class="hint">${S.drawings.length} 幅绘图，约 ${kb} KB${un.length ? `；${un.length} 幅未在任何笔记中显示` : ''}。它们会与其他所有内容一起同步和备份。</p>
    ${un.length ? `<div class="mrow"><button class="btn sm" data-drc-act="unused">查看这 ${un.length} 幅未使用的绘图…</button></div>` : ''}`;
  },
  onChange(e) {
    const t = e.target, k = t.dataset && t.dataset.drc; if (!k) return false; const v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value; drCfgSet({ [k]: v }); setPanelRefresh('draw'); if (k === 'view' || k === 'adapt') { if (typeof dwRefreshAll === 'function') dwRefreshAll(); } return true;
  },
  onClick(e) {
    if (!e.target.closest('[data-drc-act=unused]')) return false;
    (async () => {
      const un = drUnused(), items = [{ label: `全部保留` }, { label: `每幅放入一篇单独的笔记`, hint: '以便查找和使用' }, { label: `删除这 ${un.length} 幅未使用的绘图`, danger: true }];
      const i = await askMenu('没有笔记显示的绘图', items); if (i == null || i === 0) return;
      if (i === 1) { for (const d of un) { const n = newNote({ title: d.name || '绘图', body: drRef(d.id) + '\n' }); S.notes.push(n); d.from = { t: 'note', id: n.id }; } save(); toast(`已创建 ${un.length} 篇笔记`); }
      else if (await askConfirm(`删除 ${un.length} 幅没有笔记显示的绘图？此操作无法撤销。`)) { for (const d of un) drRemove(d.id); save(); toast('已删除'); }
      openSettings('notes');
    })(); return true;
  },
}));

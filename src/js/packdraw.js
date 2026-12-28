/* OpenTick packdraw: pack format 6: what a pack can bring to drawings, next to the "Drawings" section it can read and write (secmore.js).
     "draw": { "palettes": [ { "id", "name", "colors": [ "#hex" … ] } ], "papers": [ { "id", "name", "bg": "plain|grid|lines|dots", "paper": "#hex or empty" } ],
               "stencils": [ { "id", "name", "w", "h", "bg", "strokes": [ … the same strokes a drawing is made of … ] } ] }
   They show up in the drawing editor while the pack is on (colour swatches, the page menu, a Stencils button) and go away with it. They are plain data, checked here, so no permission is asked. */
pk6Register({
  id: 'draw',
  read(raw, pack, warn) {
    if (raw.draw == null) return; if (typeof raw.draw !== 'object' || Array.isArray(raw.draw)) { warn.push('“draw”必须是对象，因此已被省略。'); return; }
    const k = drCleanKit(raw.draw), n = (a, b) => (Array.isArray(raw.draw[a]) ? raw.draw[a].length : 0) - b.length;
    for (const [key, name] of [['palettes', '色彩调色板'], ['papers', '纸张'], ['stencils', '模板']]) { const lost = n(key, k[key]); if (lost > 0) warn.push(`${lost} 个${name}无法使用（调色板至少需要四种颜色；模板需要限制范围内的笔画），已被省略。`); }
    if (k.palettes.length || k.papers.length || k.stencils.length) pack.draw = k;
  },
  need: pack => !!(pack.draw && (pack.draw.palettes.length || pack.draw.papers.length || pack.draw.stencils.length)),
  has: pack => !!pack.draw,
});
// "adds 2 palettes, 3 stencils" for the pack's page
function pkdSummary(kit) { const k = kit || {}, p = (n, w) => (n ? `${n} 个${w}` : ''); return [p((k.palettes || []).length, '色彩调色板'), p((k.papers || []).length, '纸张'), p((k.stencils || []).length, '模板')].filter(Boolean).join('，'); }
// what an update does to the pack's drawing kit (shown in the update screen)
function pkdPlan(pack) {
  const out = [], rec = typeof pksRec === 'function' ? pksRec(pack.id) : null, old = (rec && rec.draw) || {}, now = pack.draw || {};
  for (const [k, w] of [['palettes', '色彩调色板'], ['papers', '纸张'], ['stencils', '模板']]) {
    const had = new Set((old[k] || []).map(x => x.id)), mine = now[k] || [], fresh = mine.filter(x => !had.has(x.id)).length, gone = [...had].filter(id => !mine.some(x => x.id === id)).length;
    if (fresh) out.push(`${fresh} 个新的绘图${w}`);
    if (gone) out.push(`${gone} 个绘图${w}在此版本中已不存在（你用它们制作的绘图保持不变）`);
  }
  return out;
}
// the row of the preview before a pack is added
function pkdRows(pack) { const s = pkdSummary(pack.draw); return s ? `<div class="pk-i" style="--c:var(--acc)"><span>${ic('dw-pen', 18)}</span><b>用于绘图</b><small>${esc(s)}</small></div>` : ''; }

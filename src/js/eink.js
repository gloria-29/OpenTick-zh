/* OpenTick e-ink mode, for e-paper tablets and readers (Boox, Kindle, Kobo, reMarkable, Bigme…).
   What it changes, all on this device only:
     • pure black on white with solid outlines instead of colour, shadows, blur and transparency (e-paper cannot show them);
     • no animation, transitions or moving backgrounds, so the screen refreshes once per action, not once per frame;
     • larger tap targets, marks instead of colour for priority and overdue, bolder text;
     • "page up / page down" buttons at the edge, because dragging to scroll leaves ghosting on e-paper.
   Settings → Appearance → E-ink display: Automatic / On / Off.
   Automatic turns it on in the dedicated e-ink builds (the e-ink Android APK and the /eink/ web app), when the address has ?eink, and on
   browsers whose user-agent names a known e-reader. Many e-ink tablets look like ordinary Android phones, so if it is not detected, choose On. */
const EINK_UA = /\b(Kindle|Kobo|Onyx|BOOX|reMarkable|Likebook|Meebook|Bigme|Mobiscribe|iReader|Supernote|InkPalm|Inkbook|PocketBook)\b/i;
const einkMode = () => (S && S.settings && S.settings.eink && S.settings.eink.mode) || 'auto';
function einkAuto() {
  try {
    if (typeof OTMETA !== 'undefined' && OTMETA && OTMETA.eink) return true;
    if (typeof location !== 'undefined' && /[?&#]eink(=(1|on|true))?(&|$)/i.test((location.search || '') + (location.hash || ''))) return true;
    return typeof navigator !== 'undefined' && EINK_UA.test(navigator.userAgent || '');
  } catch (e) { return false; }
}
const einkOn = () => { const m = einkMode(); return m === 'on' || (m === 'auto' && einkAuto()); };

/* page up / page down: scroll the biggest scrolling area on screen (an open window first, else the page) by nearly a screenful */
function einkScroller() {
  for (const root of [document.querySelector('#modal.on .mbox'), document.getElementById('main')]) {
    if (!root) continue; let best = null, area = 0;
    for (const e of [root, ...root.querySelectorAll('*')]) {
      if (e.scrollHeight <= e.clientHeight + 8 || e.clientHeight < 80) continue;
      if (!/(auto|scroll)/.test(getComputedStyle(e).overflowY)) continue;
      const a = e.clientHeight * e.clientWidth; if (a > area) { area = a; best = e; }
    }
    if (best) return best;
  }
  return null;
}
function einkPage(dir) { const s = einkScroller(); if (s) s.scrollTop += dir * Math.max(120, Math.round(s.clientHeight * 0.88)); }
function einkPager(on) {
  if (typeof document === 'undefined' || !document.body) return;
  let el = document.getElementById('einkpg');
  if (!on) { if (el) el.remove(); return; }
  if (el) return;
  el = document.createElement('div'); el.id = 'einkpg'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', '滚动');
  el.innerHTML = `<button type="button" data-pg="-1" aria-label="上一页" title="上一页">${ic('up', 26)}</button><button type="button" data-pg="1" aria-label="下一页" title="下一页">${ic('down', 26)}</button>`;
  el.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); if (b) einkPage(+b.dataset.pg); });
  document.body.appendChild(el);
}

function einkSettingsHtml() {
  const e = S.settings.eink, on = einkOn();
  return `<h4 class="mh">墨水屏显示</h4>
<div class="form"><label>墨水屏模式<select data-pf="eink.mode">${opts([['auto', '自动' + (einkAuto() ? '（本应用已开启）' : '')], ['on', '开启'], ['off', '关闭']], e.mode)}</select></label></div>
<label class="a11y-r tg"><span><b>上一页 / 下一页按钮</b><small>屏幕边缘的两个大按钮，每次滚动一页。仅在墨水屏模式下显示。</small></span><input type="checkbox" data-pf="eink.pager"${e.pager !== false ? ' checked' : ''}></label>
<p class="hint">适用于电子纸屏幕：白底黑字、用实线轮廓代替颜色、无动画、按钮更大、用标记代替颜色。${on ? '墨水屏模式当前已开启；它会覆盖主题。' : '如果你的设备是墨水屏但未被检测到，请选择“开启”。'} 另有专用的墨水屏 Android 应用，以及位于 <b>/eink/</b> 的网页版，都会以此模式启动。</p>`;
}

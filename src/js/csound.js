/* OpenTick custom notification sound: choose an audio file in Settings → Sound & focus and it plays in place of the built-in "Timer / reminder"
   chime. That one cue is what reminders, the focus timer and the test notification use, so one choice covers all of them.

   Where it lives. The file is kept on this device only, in IndexedDB under "sound:custom", written through fileRecord() like an attachment:
   with device encryption on it is sealed (name, type and bytes) and vaultReseal() seals / unseals it with the rest when encryption is turned on,
   off or re-keyed. It is never part of the sync file and never leaves the device. The settings keep only { name, type, size, at } (no audio),
   and that is per device like every other setting. On a device that has the settings but not the file (a restored backup, another phone) the
   built-in chime plays and Settings says the file is not here.

   What it does not do. It plays while OpenTick is open. A notification that the system shows by itself (the Android background service, the
   desktop service while the window is closed) uses the system's own notification sound, which the app cannot replace. */
const CS_KEY = 'sound:custom', CS_MAX = 5 * 1024 * 1024, CS_SECS = 30;
const CS = { buf: null, id: '', src: null, busy: null };
const csMeta = () => { const c = S.settings && S.settings.sound && S.settings.sound.custom; return c && typeof c === 'object' && c.name ? c : null; };
const csId = () => { const m = csMeta(); return m ? m.at + ':' + m.size : ''; };

// read the stored file and decode it, so it can start the instant a reminder fires. Resolves to true when it is ready to play.
async function csoundLoad(force) {
  const m = csMeta(); if (!m) { CS.buf = null; CS.id = ''; return false; }
  if (!force && CS.buf && CS.id === csId()) return true;
  if (CS.busy) return CS.busy;
  const job = (async () => {
    try {
      const blob = await fileOpen(await idb('readonly', s => s.get(CS_KEY)));
      const ctx = blob && sfxCtx(); if (!blob || !ctx || !ctx.decodeAudioData) { CS.buf = null; return false; }
      CS.buf = await ctx.decodeAudioData(await blob.arrayBuffer()); CS.id = csId(); return true;
    } catch (e) { CS.buf = null; return false; } // locked, missing or unreadable: the built-in chime is used
    finally { CS.busy = null; }
  })();
  CS.busy = job; return job;
}
function csoundStop() { const s = CS.src; CS.src = null; if (s) { try { s.onended = null; s.stop(); } catch (e) { /* it had already ended */ } } }
// play it; false means "use the built-in chime" (nothing chosen, not loaded yet, or no audio here)
function csoundPlay() {
  if (!csMeta()) return false;
  if (!CS.buf || CS.id !== csId()) { csoundLoad(); return false; } // not decoded yet: this one is the built-in chime, the next is yours
  const ctx = sfxCtx(); if (!ctx) return false;
  csoundStop();
  try {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1, +sfxCfg().vol)) ** 1.6; // the same volume setting as every other cue
    src.buffer = CS.buf; src.connect(g); g.connect(ctx.destination);
    src.onended = () => { if (CS.src === src) CS.src = null; };
    src.start(); CS.src = src; return true;
  } catch (e) { return false; }
}

// use `file` as the reminder sound. Resolves to { ok: true, name } or { ok: false, error } with a sentence for the person.
async function csoundSet(file) {
  const name = String((file && file.name) || '声音').slice(0, 120);
  if (!file || !file.size) return { ok: false, error: `“${name}”为空，因此未使用。` };
  if (file.size > CS_MAX) return { ok: false, error: `“${name}”大于 ${CS_MAX / 1048576} MB。请选择更短的声音。` };
  const ctx = sfxCtx(); if (!ctx || !ctx.decodeAudioData) return { ok: false, error: '此处无法使用声音，因此不能使用自定义声音。' };
  let buf; try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } catch (e) { return { ok: false, error: `无法将“${name}”读取为声音。请试试 MP3、WAV、OGG 或 M4A 文件。` }; }
  if (!buf || !(buf.duration > 0)) return { ok: false, error: `“${name}”中没有声音。` };
  if (buf.duration > CS_SECS) return { ok: false, error: `“${name}”长 ${Math.round(buf.duration)} 秒。提醒声音最长为 ${CS_SECS} 秒。` };
  const type = file.type || (typeof mimeFromName === 'function' ? mimeFromName(name) : '') || '';
  try {
    const rec = await fileRecord(file, { name, type, size: file.size }, Date.now());
    await idb('readwrite', s => s.put(rec, CS_KEY));
    const back = await fileOpen(await idb('readonly', s => s.get(CS_KEY))); // never keep a record whose bytes did not make it into storage
    if (!back || back.size !== file.size) { try { await idb('readwrite', s => s.delete(CS_KEY)); } catch (e) { /* nothing to clean */ } throw new Error('未完整保存'); }
  } catch (e) { return { ok: false, error: `无法存储“${name}”：${(e && e.message) || '存储错误'}。` }; }
  csoundStop();
  if (!S.settings.sound) S.settings.sound = { on: true, vol: 0.7, haptic: true };
  S.settings.sound.custom = { name, type, size: file.size, at: Date.now() }; CS.buf = buf; CS.id = csId(); save();
  return { ok: true, name };
}
async function csoundRemove() {
  csoundStop(); CS.buf = null; CS.id = '';
  try { await idb('readwrite', s => s.delete(CS_KEY)); } catch (e) { /* nothing was stored */ }
  if (S.settings.sound) S.settings.sound.custom = null; save();
}
// forget the file and the choice (used when the settings are reset)
async function csoundWipe() { try { await csoundRemove(); } catch (e) { /* storage is optional */ } }
// is the chosen file really on this device? (the settings can arrive in a backup without it)
async function csoundHave() { try { return !!(await idb('readonly', s => s.get(CS_KEY))); } catch (e) { return false; } }

/* ---------- Settings → Sound & focus ---------- */
function csoundSettingsHtml(have) {
  const m = csMeta(), missing = m && have === false;
  return `<div class="csnd" id="csnd"><h4 class="mh">提醒声音</h4>`
    + (m
      ? `<div class="mrow tight"><span class="csn">${ic('volume', 16)}<span class="csl"><b>${esc(m.name)}</b> <small class="hint">${esc(fileSize(m.size))}${missing ? ' · 不在此设备上' : ''}</small></span></span></div>`
        + `<div class="mrow tight"><button class="btn sm" data-csnd="play"${missing ? ' disabled' : ''}>${ic('play', 13)} 播放</button><button class="btn sm" data-csnd="pick">选择其他…</button><button class="btn sm" data-csnd="rm">使用内置铃声</button></div>`
        + (missing ? '<p class="hint">设置来自其他设备或备份，因此文件本身不在这里。请重新选择，或使用内置铃声。</p>' : '')
      : `<div class="mrow tight"><span class="hint">正在使用内置铃声。</span></div><div class="mrow tight"><button class="btn sm" data-csnd="pick">${ic('plus', 13)} 选择声音文件…</button></div>`)
    + `<p class="hint">OpenTick 打开时，用于提醒、专注计时器和测试通知。支持 MP3、WAV、OGG 或 M4A，最大 ${CS_MAX / 1048576} MB、最长 ${CS_SECS} 秒。它只保存在此设备上（不会同步），开启设备加密时会与附件一同加密。系统自行显示的通知（例如手机应用关闭时）使用系统自己的声音；可在设备的 OpenTick 通知设置中更改。</p></div>`;
}
async function csoundRefresh() {
  const el = typeof $ === 'function' ? $('#csnd') : null; if (!el) return;
  const have = csMeta() ? await csoundHave() : true; el.outerHTML = csoundSettingsHtml(have);
}
async function csoundAction(el) {
  const a = el.dataset.csnd;
  if (a === 'pick') {
    const fs = await pickFiles('audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus', false); if (!fs.length) return;
    const r = await csoundSet(fs[0]); toast(r.ok ? `“${r.name}”已设为提醒声音` : r.error, r.ok ? undefined : { label: '确定', fn() {} });
    if (r.ok) sfx('chime', true);
  } else if (a === 'play') { if (await csoundLoad()) sfx('chime', true); else toast('此声音不在此设备上。请重新选择。'); }
  else if (a === 'rm') { await csoundRemove(); toast('已恢复内置铃声'); }
  csoundRefresh();
}

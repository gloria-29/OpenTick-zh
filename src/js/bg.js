/* OpenTick background service.
   The goal: no reminder is missed, and the timetable is on screen without opening the app.
   The app builds a plan (the next 14 days of reminders, and the next 3 days of lessons) and hands it to the part of the system that stays alive:
     • Android  the plan goes into opentick-bg.json in the app-data folder. A Kotlin receiver (AlarmManager, restarted after a reboot) shows the
                reminders, and an optional foreground service keeps a persistent notification: the lesson you are in or the next one, with the
                whole day when expanded, and the room as its small icon.
     • Desktop  the Rust side (src-tauri/src/bg.rs) keeps a tray icon with the day's timetable, can stay running when the window is closed,
                can start when you sign in, and shows reminders while the window is hidden.
     • iOS      the next reminders are scheduled as local notifications (the system delivers them; iOS has no background service).
     • Web/PWA  a browser cannot promise to wake a closed page. Reminders arrive while OpenTick is open, in the background or not; the page
                asks for notification permission and the service worker shows them when the browser lets it.
   The plan is plain JSON on this device only. With encryption on, it carries no titles or room names (unless widgets are allowed to show them).
   The Android foreground service runs whenever the background service is on (not only when a lesson is coming up), so Android lists OpenTick
   under Active apps. Settings are per device (S.settings.svc). Nothing here is synced. */
const BG_FILE = 'opentick-bg.json', BG_FIRED = 'opentick-bg-fired.json', BG_DAYS = 14, BG_MAX = 300;
const bgPlat = () => { const T = TAURI(), ua = (typeof navigator !== 'undefined' && navigator.userAgent) || ''; return !T ? 'web' : /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) ? 'ios' : 'desktop'; };
const svcCfg = () => ({ on: true, tray: true, autostart: false, persist: true, keep: true, ...((S.settings && S.settings.svc) || {}) });
// whether the system side (not this page) is in charge of showing reminders while the page is hidden
const bgNative = () => { const p = bgPlat(); return svcCfg().on && (p === 'android' || p === 'desktop'); };

/* ---- the plan ---- */
// minimal: the shape that may be shown with encryption on (times, subject, room; no teacher names)
function bgTimeline(now, minimal) {
  if (typeof ttItems !== 'function' || typeof scHas !== 'function') return [];
  const out = [], day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const d = addDays(day0, i), k = ymd(d), t = ttItems(d), items = [];
    if (!t.off) for (const it of t.items) {
      if (it.k !== 'lesson' && it.k !== 'slot') continue;
      const lsn = it.k === 'lesson', te = lsn && !minimal ? (scTeacherOf(it.l, it.s) || {}).name || '' : '';
      items.push({ as: new Date(`${k}T${fmtHM(it.a)}`).getTime(), bs: new Date(`${k}T${fmtHM(it.b)}`).getTime(), tm: fmtRange(fmtHM(it.a), fmtHM(it.b)), n: lsn ? scLessonName(it) : it.s.title, r: lsn ? scRoom(it.l, it.s) : (it.s.loc || ''), te, c: cssHex(lsn ? (it.s ? it.s.color : '#888888') : it.s.color, '#888888') });
    }
    items.sort((a, b) => a.as - b.as);
    out.push({ k, t0: d.getTime(), off: t.off ? holName(t.off) : '', items });
  }
  return out;
}
/* With local encryption on, the plan is "generic" (no titles, no lessons) unless the person allowed more:
     • Vault.cfg.widgets (Android): a readable summary of today for the home-screen widgets;
     • Vault.cfg.tray (desktop, 0.10.1): the timetable in the tray icon. It is shown ONLY while OpenTick is unlocked, it is only times, subjects and rooms
       (no teacher names, no tasks, no reminder text), and it lives in the Rust side's memory, never in a file. Locking (by hand, by the idle timer, or by
       closing the vault) pushes a plan without it straight away, so the tray goes back to "hidden" the moment the key is gone. */
const bgEncrypted = () => !!(Vault.cfg && Vault.cfg.scopes && Vault.cfg.scopes.local);
const bgTrayAllowed = () => bgPlat() === 'desktop' && bgEncrypted() && !!Vault.cfg.tray && !Vault.locked && !!Vault.key && !!svcCfg().tray;
function bgPlan(now = Date.now()) {
  const c = svcCfg(), generic = (bgEncrypted() && !Vault.cfg.widgets) || !!Vault.locked, trayOk = bgTrayAllowed(), hidden = generic && !trayOk;
  const plan = { v: 1, at: now, plat: bgPlat(), cfg: { on: !!c.on, tray: !!c.tray, close: !!c.keep, autostart: !!c.autostart, persist: !!c.persist }, locked: hidden, rem: [], tl: [] };
  if (!c.on || Vault.locked) return plan;
  plan.rem = remEntries(now, now + BG_DAYS * 864e5).filter(e => !S.fired[e.key]).slice(0, BG_MAX)
    .map(e => ({ k: e.key, at: e.at, exp: e.exp, t: generic ? 'OpenTick 提醒' : e.title, b: generic ? '打开 OpenTick 查看' : e.body, kind: e.kind }));
  if (c.persist && !generic) plan.tl = wgSafe(() => bgTimeline(now), []);
  else if (trayOk) plan.tl = wgSafe(() => bgTimeline(now, true), []);
  return plan;
}

/* ---- pushing it ---- */
let bgTimer = 0, bgLastBody = '', bgPushed = false;
function bgSync(now) {
  if (typeof WIDGET !== 'undefined' && WIDGET) return; clearTimeout(bgTimer);
  bgTimer = setTimeout(bgPush, now ? 0 : 2000);
}
async function bgPush() {
  const T = TAURI(), plat = bgPlat();
  try {
    const plan = bgPlan(), body = JSON.stringify({ ...plan, at: 0 });
    if (body === bgLastBody && bgPushed) return; bgLastBody = body; bgPushed = true;
    if (plat === 'android') { const p = await widgetPath(BG_FILE); if (p) await T.fs.writeTextFile(p, JSON.stringify(plan)); }
    else if (plat === 'desktop' && T.core && T.core.invoke) await T.core.invoke('bg_set', { plan: JSON.stringify(plan) });
    else if (plat === 'ios') await bgIosSchedule(plan);
  } catch (e) { /* the service is optional; the page still shows reminders while it is open */ }
}
// iOS: local notifications scheduled ahead (the system keeps a limit of about 64)
async function bgIosSchedule(plan) {
  const N = TAURI().notification; if (!N || !N.sendNotification || !N.Schedule) return;
  try { if (N.cancelAll) await N.cancelAll(); } catch (e) { /* nothing was scheduled */ }
  if (!plan.cfg.on) return;
  plan.rem.filter(r => r.at > Date.now() + 5000).slice(0, 60).forEach((r, i) => { try { N.sendNotification({ id: 1000 + i, title: r.t, body: r.b, schedule: N.Schedule.at(new Date(r.at), false, true) }); } catch (e) { /* skip this one */ } });
}

/* what the system side showed while the page was hidden, so the page does not show it a second time */
async function bgTakeFired() {
  const T = TAURI(), plat = bgPlat(); if (!svcCfg().on) return;
  try {
    let keys = [];
    if (plat === 'desktop' && T.core && T.core.invoke) keys = await T.core.invoke('bg_take_fired');
    else if (plat === 'android') {
      const p = await widgetPath(BG_FIRED); if (!p) return;
      try { keys = JSON.parse(await T.fs.readTextFile(p) || '[]'); } catch (e) { return; }
      if (Array.isArray(keys) && keys.length) await T.fs.writeTextFile(p, '[]');
    }
    if (!Array.isArray(keys) || !keys.length) return;
    const now = Date.now(); for (const k of keys) if (typeof k === 'string') S.fired[k] = now;
    save();
  } catch (e) { /* ignore */ }
}

/* ---- the settings block (shown inside Settings → Notifications) ---- */
function svcSettingsHtml() {
  const c = svcCfg(), p = bgPlat(), row = (k, label, hint, on) => `<label class="a11y-r tg"><span><b>${label}</b><small>${hint}</small></span><input type="checkbox" data-pf="svc.${k}"${on ? ' checked' : ''}></label>`;
  const status = p === 'android' ? '提醒会通过系统闹钟排程，手机重启后也会恢复。'
    : p === 'desktop' ? '即使窗口已关闭到托盘，OpenTick 的后台部分也会显示提醒。'
      : p === 'ios' ? '即将到来的提醒会作为定时通知交给 iOS。保留多少条由 iOS 决定（约 60 条）。'
        : '在浏览器中，提醒只能在 OpenTick 打开时到达（标签页中、后台或已安装为应用）。将其安装为应用并允许通知效果最佳。如需在页面关闭时也收到提醒，请使用 Android 或桌面应用。';
  return `<h4 class="mh">后台服务</h4><p class="hint">${status}</p>
${row('on', '在后台运行', '当 OpenTick 不在屏幕上时，仍保持提醒和课程表运行。', c.on)}
${p === 'desktop' ? row('keep', '关闭窗口时继续运行', '关闭窗口会将 OpenTick 隐藏到系统托盘，而不是退出。请从托盘菜单退出。', c.keep) + row('tray', '带今日课程表的托盘图标', '从托盘显示当前和下一节课（以及今日完整课程表）。在系统允许时，教室会显示为其标题。', c.tray) + row('autostart', '登录时启动', '以隐藏在托盘中的方式启动，以免错过提醒。', c.autostart) : ''}
${p === 'android' ? row('persist', '保持 OpenTick 活跃（显示在“活跃应用”下）', '运行一个小型前台服务，使 Android 保持 OpenTick 存活并将其列在“活跃应用”下。其通知会显示你正在上或下一节课（教室为其图标），没有课程表时显示你的下一条提醒。展开可查看更多。关闭此项可移除该通知；提醒仍会到达。', c.persist) : ''}
<p class="hint">不会向任何地方发送数据：日程只留在这台设备上。开启加密时，后台通知为通用内容，除非你允许小部件显示摘要。</p>${p === 'desktop' && c.tray && bgEncrypted() && !Vault.cfg.tray ? `<div class="dgrid"><button data-m="vault">${ic('shield', 18)}<span><b>托盘中的课程表已被加密隐藏</b><small>你可以在加密设置中允许它在 OpenTick 解锁时显示</small></span></button></div>` : ''}`;
}

/* the page side: start, and keep the plan fresh */
// Android 13+ will not show any notification (reminders or the ongoing one) until the person allows it: ask once, a few seconds after start
async function bgAskOnce() {
  try {
    if (bgPlat() !== 'android' || !svcCfg().on || (S.settings.svc && S.settings.svc.asked) || typeof ensureNotify !== 'function') return;
    S.settings.svc = { ...(S.settings.svc || {}), asked: true }; save();
    await ensureNotify();
  } catch (e) { /* the person can allow notifications later in Settings → Notifications */ }
}
function bgStart() {
  if (typeof WIDGET !== 'undefined' && WIDGET) return;
  bgSync(false); bgTakeFired(); setTimeout(bgAskOnce, 4000);
  setInterval(() => { if (svcCfg().on) bgSync(false); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) bgTakeFired(); else bgSync(true); });
  window.addEventListener('focus', bgTakeFired);
}

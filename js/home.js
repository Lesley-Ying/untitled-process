/* =====================================================================
   home.js — 首页往下滑：那句话 → clip → 那句话 → clip …… 无尽循环（往上滑也一样）
   做法：原来的两屏放在中间，上面、下面各复制一份；一直停在中间那份附近，
         滑出去就悄悄跳到另一份上一模一样的位置
   每次打开 / 刷新页面，都停在中间那份的“那句话”（原来的那一屏，划线和 something 按顺序写）
   ===================================================================== */
(function () {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';   // 刷新的时候浏览器不要记住滑到哪里
  const loop = document.querySelector('.loop');
  const pages = [...loop.querySelectorAll(':scope > .page')];     // 原来的两屏（那句话、clip）
  const coverA = loop.querySelector('.cover-page');
  const clean = el => el.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));   // 复制出来的不能有同样的 id
  const copy = p => { const c = p.cloneNode(true); clean(c); c.classList.add('copy'); return c; };

  // 上面一份、下面一份
  const first = pages[0];
  pages.forEach(p => loop.insertBefore(copy(p), first));
  pages.forEach(p => loop.appendChild(copy(p)));

  // ---------- 复制出来的“那句话”跟着原来的一起动：划线、something、被划掉的样子 ----------
  function recopy() {                                // 手写的位置变了（刚摆好 / 窗口大小变了）：重新复制
    loop.querySelectorAll('.cover-page.copy').forEach(old => old.replaceWith(copy(coverA)));
  }
  function mirror() {                                // 每一帧把原来那一屏的手写画布抄过去
    const from = [...coverA.querySelectorAll('canvas')], ws = [...coverA.querySelectorAll('.w')];
    loop.querySelectorAll('.cover-page.copy').forEach(c => {
      c.querySelectorAll('canvas').forEach((cv, i) => {
        const f = from[i]; if (!f) return;
        if (cv.width !== f.width || cv.height !== f.height) { cv.width = f.width; cv.height = f.height; }
        const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(f, 0, 0);
      });
      c.querySelectorAll('.w').forEach((w, i) => { if (ws[i]) w.className = ws[i].className; });
    });
  }
  let writing = true;
  (function tick() { if (writing) { mirror(); requestAnimationFrame(tick); } })();
  addEventListener('cover:layout', () => { recopy(); mirror(); });
  addEventListener('cover:done', () => { mirror(); setTimeout(() => { mirror(); writing = false; }, 500); });

  // ---------- 无尽循环 ----------
  const period = () => loop.scrollHeight / 3;       // 一份（两屏）有多高
  let ready = false;
  function start() { scrollTo(0, period()); ready = true; }   // 停在中间那份的“那句话”
  start();
  addEventListener('load', start);
  addEventListener('pageshow', start);
  addEventListener('scroll', () => {
    if (!ready) return;
    const P = period(), y = scrollY;
    let to = null;
    if (y < P * 0.5) to = y + P;                     // 往上滑过头：跳到下面一份
    else if (y > P * 1.5) to = y - P;               // 往下滑过头：跳回上面一份
    if (to === null) return;
    syncVideos(to - y);
    scrollTo(0, to);
  }, { passive: true });

  // ---------- clip：点播放键才放（有声音）；点画面暂停；滑出屏幕就停 ----------
  const boxes = () => [...loop.querySelectorAll('.clip-box')];
  function setPlaying(box, on) {
    const v = box.querySelector('video');
    box.classList.toggle('playing', on);
    if (on) { v.muted = false; v.play().catch(() => {}); } else v.pause();
  }
  loop.addEventListener('click', e => {
    const box = e.target.closest('.clip-box'); if (!box) return;
    setPlaying(box, !box.classList.contains('playing'));
  });
  // 滑出屏幕的视频自动停（播放键重新出现）
  const away = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting && e.target.classList.contains('playing') && !jumping) setPlaying(e.target, false);
  }), { threshold: 0 });
  const watch = () => boxes().forEach(b => away.observe(b));
  watch();

  // ---------- transcript 跟着视频走：正在说的那一句变深，其他的变淡 ----------
  const secs = t => t.split(':').reduce((a, b) => a * 60 + +b, 0);
  (function follow() {
    loop.querySelectorAll('.clip-page').forEach(page => {
      const v = page.querySelector('video'), lines = page.querySelectorAll('.clip-transcript p[data-t]');
      if (!v || !lines.length) return;
      const started = v.currentTime > 0;
      page.classList.toggle('following', started);   // 还没开始放：所有句子都一样深
      let cur = -1;
      lines.forEach((p, i) => { if (v.currentTime >= secs(p.dataset.t)) cur = i; });
      lines.forEach((p, i) => p.classList.toggle('now', i === cur));
    });
    requestAnimationFrame(follow);
  })();

  // 跳到另一份的时候：那份的视频接着放（同一帧、同样在放或停着）
  let jumping = false;
  function syncVideos(dy) {
    const all = boxes();
    const visible = all.find(b => { const r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
    if (!visible) return;
    const r = visible.getBoundingClientRect();
    const target = all.find(b => Math.abs(b.getBoundingClientRect().top - (r.top + dy)) < 2);
    if (!target || target === visible) return;
    const on = visible.classList.contains('playing');
    jumping = true; setTimeout(() => jumping = false, 200);
    target.querySelector('video').currentTime = visible.querySelector('video').currentTime;
    setPlaying(target, on); setPlaying(visible, false);
  }
})();

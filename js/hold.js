/* =====================================================================
   hold.js — 长按加速：按住页面任何地方（或按住空格），写字越来越快；按得越久越快；松开就回到原来的速度
   右边那根细线显示现在有多快（不能拖），上方显示倍速（×3 … ×20），下面的小字去掉了
   用法：在页面自己的 js 后面加一行 <script src="js/hold.js"></script>
   ===================================================================== */
(function () {
  const HOLD = {
    base: 1,            // 不按的时候：×1 = 和真人写字一样快
    doubleEvery: 800,   // 按住多久（毫秒）速度翻一倍；越小加速越猛（×1 到 ×20 大约 3.5 秒）
    max: 20,            // 最快几倍（和原来速度条的最快一样）
    back: 500,          // 松开以后，用多久回到原来的速度
    labelSize: 16,      // 竖线上方倍速数字的大小（像素）
  };
  if (!window.HandWriting) return;
  const base = HOLD.base;                           // 不按的时候的速度：×1 = 真人写字的速度
  const bar = document.querySelector('.speed');
  if (bar) {                                        // 去掉字，线不能拖
    bar.querySelectorAll('.hint').forEach(e => e.remove());   // 竖线下面那行小字去掉，上面的倍速留着
    const track = bar.querySelector('.track');
    if (track) track.style.pointerEvents = 'none';
    bar.style.cursor = 'pointer';                   // 鼠标移到竖线这里变成小手（提示：按住可以加速）
  }
  const knob = bar && bar.querySelector('.knob'), fill = bar && bar.querySelector('.fill');
  const show = r => {                               // 线上的点跟着速度走
    if (!knob) return;
    const v = Math.log(r) / Math.log(HOLD.max);     // ×1 在最下面，×max 在最上面
    knob.style.bottom = v * 100 + '%'; if (fill) fill.style.height = v * 100 + '%';
  };
  let holding = false, t0 = 0, from = base, rel = 0;
  // 竖线上方的倍速：和原来一样显示 ×3、×8、×20，只是字大一点、更清楚
  const label = bar && bar.querySelector('.label');
  // 宽度固定（×9.9 变成 ×10 的时候字数变了，不固定的话整根线会往旁边跳一下）
  if (label) Object.assign(label.style, { fontSize: HOLD.labelSize + 'px', fontWeight: 600, letterSpacing: '.03em',
    width: '4.2em', textAlign: 'center', fontVariantNumeric: 'tabular-nums' });
  const set = r => {
    HandWriting.rate = r; show(r);
    if (label) label.textContent = '×' + (r < 10 ? r.toFixed(1) : Math.round(r));
  };
  set(base);

  function tick(now) {
    if (holding) set(Math.min(HOLD.max, base * Math.pow(2, (now - t0) / HOLD.doubleEvery)));
    else {                                          // 松开：慢慢回到原速
      const k = Math.min(1, (now - rel) / HOLD.back);
      set(from + (base - from) * k);
      if (k >= 1) return;
    }
    requestAnimationFrame(tick);
  }
  function down(e) {
    if (holding) return;
    if (e && e.target && e.target.closest && e.target.closest('a, button')) return;   // 点链接、按钮不算
    holding = true; t0 = performance.now(); requestAnimationFrame(tick);
  }
  function up() {
    if (!holding) return;
    holding = false; from = HandWriting.rate; rel = performance.now(); requestAnimationFrame(tick);
  }
  addEventListener('pointerdown', down);
  addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('blur', up);
  addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat) { e.preventDefault(); down(); } });
  addEventListener('keyup', e => { if (e.code === 'Space') up(); });
  addEventListener('contextmenu', e => e.preventDefault());   // 手机 / 触控板长按不要弹出菜单
  document.documentElement.style.userSelect = 'none';         // 长按不要选中文字
  document.documentElement.style.webkitUserSelect = 'none';
})();

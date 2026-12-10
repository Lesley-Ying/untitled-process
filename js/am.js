/* =====================================================================
   am.js — am 这一部分：桌上随机的位置出现一张纸 → 字写出来 → 纸被风吹走 → 下一张
   ===================================================================== */
(function () {
  const CONFIG = {
    startDelay: 1000,   // 打开页面后，等多久出现第一张纸
    appear: 470,        // 纸落到桌上（出现）用多久（毫秒，真实时间，不跟速度条变）
    beforeWrite: 200,   // 纸出现以后停多久开始写
    afterWrite: 600,    // 写完以后停多久，风才来
    blow: 870,          // 被风吹走用多久（真实时间）
    gap: 300,           // 吹走以后，隔多久出现下一张
    paper: 0.42,        // 纸的宽度占屏幕宽度的多少（纸的高度跟着字的长短变）
    maxH: 0.86,         // 纸最高占屏幕高度的多少
    margin: 0.06,       // 纸里面，字离纸边的距离（占纸宽的比例）
    wind: 'random',     // 风往哪边吹：'left'、'right'，或者 'random'（每张随机）
    loop: false,        // 四张都吹走以后，要不要从头再来
    human: 8,           // ×1 = 真人写字的速度（和 I 页面一样）
    rate: 3,            // 一打开时的倍速
    minRate: 1,
    maxRate: 20,
  };
  const desk = document.getElementById('desk');
  const entries = [...document.querySelectorAll('template[data-am]')];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const twoFrames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const rand = (a, b) => a + Math.random() * (b - a);
  let rate = CONFIG.rate;
  const pace = ms => new Promise(done => {             // 跟着倍速走的等待
    let went = 0, last = performance.now();
    const tick = now => { went += (now - last) * rate; last = now; went >= ms ? done() : requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });

  // ---------- 一张纸 ----------
  async function sheetFor(tpl) {
    const el = document.createElement('div');
    el.className = 'sheet';
    const hand = tpl.content.querySelector('.hand').cloneNode(true);
    const box = document.createElement('div');        // 外面套一层来定位（handwriting.js 会把 .hand 自己设成 relative）
    box.className = 'box';
    box.appendChild(hand);
    el.appendChild(box);
    hand._data = await HandWriting.load(hand.dataset.hand);
    const { w, h } = hand._data.meta;
    // 纸的大小：宽度固定比例，高度按字的长短；太高就整体缩小
    let pw = (+hand.dataset.size || CONFIG.paper) * innerWidth;
    const m = CONFIG.margin * pw;
    let ph = (pw - 2 * m) * h / w + 2 * m * 1.6;
    if (ph > CONFIG.maxH * innerHeight) { const k = CONFIG.maxH * innerHeight / ph; pw *= k; ph *= k; }
    const mm = CONFIG.margin * pw;
    Object.assign(box.style, { position: 'absolute', left: mm + 'px', right: mm + 'px', top: '50%', transform: 'translateY(-50%)' });
    // 随机的位置（整张纸都在屏幕里），随机歪一点
    const x = rand(0.04 * innerWidth, innerWidth - pw - 0.04 * innerWidth);
    const y = rand(0.06 * innerHeight, innerHeight - ph - 0.06 * innerHeight);
    const tilt = rand(-6, 6);
    Object.assign(el.style, { width: pw + 'px', height: ph + 'px', left: x + 'px', top: y + 'px' });
    el.style.setProperty('--tilt', tilt + 'deg');
    el.style.backgroundPosition = `${rand(0, 100)}% ${rand(0, 100)}%`;   // 每张纸的纹理不一样
    return { el, hand, x, y, pw, ph, tilt };
  }

  async function show(tpl) {
    const s = await sheetFor(tpl);
    s.el.classList.add('arriving');
    desk.appendChild(s.el);
    await twoFrames();
    s.el.classList.remove('arriving');                // 轻轻落到桌上
    await wait(CONFIG.appear + CONFIG.beforeWrite);
    await HandWriting.play(s.hand, { speed: CONFIG.human });
    if (window.HandPrint) await HandPrint.swap(s.hand, tpl.content.querySelector('.print-text'));   // 换成印刷体，停一会儿
    await wait(CONFIG.afterWrite);
    // 风：往一边吹出屏幕，一边飘一边转，稍微往上扬
    const dir = CONFIG.wind === 'left' ? -1 : CONFIG.wind === 'right' ? 1 : (Math.random() < .5 ? -1 : 1);
    const dx = dir > 0 ? innerWidth - s.x + s.pw * 0.6 : -(s.x + s.pw * 1.6);
    const dy = rand(-0.35, 0.05) * innerHeight;
    s.el.style.setProperty('--dx', dx + 'px');
    s.el.style.setProperty('--dy', dy + 'px');
    s.el.style.setProperty('--spin', dir * rand(25, 70) + 'deg');
    s.el.style.setProperty('--lift', dir * rand(30, 60) + 'deg');
    s.el.classList.add('blown');
    await wait(CONFIG.blow);
    s.el.remove();
    await wait(CONFIG.gap);
  }

  // ---------- 速度条：写字、落下、风一起变快变慢 ----------
  function setRate(r) {
    rate = Math.min(CONFIG.maxRate, Math.max(CONFIG.minRate, r));
    if (window.HandWriting) HandWriting.rate = rate;
    const root = document.documentElement.style;
    label.textContent = '×' + (rate < 10 ? rate.toFixed(1) : Math.round(rate));
    const v = Math.log(rate / CONFIG.minRate) / Math.log(CONFIG.maxRate / CONFIG.minRate);
    knob.style.bottom = v * 100 + '%';
    fill.style.height = v * 100 + '%';
  }
  const bar = document.createElement('div');
  bar.className = 'speed';
  bar.innerHTML = '<div class="label"></div><div class="track"><div class="fill"></div><div class="knob"></div></div><div class="hint">×1 = real time</div>';
  document.body.appendChild(bar);
  const label = bar.querySelector('.label'), track = bar.querySelector('.track'),
        knob = bar.querySelector('.knob'), fill = bar.querySelector('.fill');
  const drag = e => {
    const b = track.getBoundingClientRect();
    const v = Math.min(1, Math.max(0, (b.bottom - e.clientY) / b.height));
    setRate(CONFIG.minRate * Math.pow(CONFIG.maxRate / CONFIG.minRate, v));
  };
  track.addEventListener('pointerdown', e => { track.setPointerCapture(e.pointerId); drag(e); track.onpointermove = drag; });
  track.addEventListener('pointerup', () => { track.onpointermove = null; });
  setRate(CONFIG.rate);
  // 纸出现、被风吹走的时间是固定的，不跟着速度条变（速度条只管写字）
  document.documentElement.style.setProperty('--appear', CONFIG.appear + 'ms');
  document.documentElement.style.setProperty('--blow', CONFIG.blow + 'ms');

  (async () => {
    await wait(CONFIG.startDelay);
    do { for (const tpl of entries) await show(tpl); } while (CONFIG.loop);
  })();
})();

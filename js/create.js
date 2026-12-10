/* =====================================================================
   create.js — 纯黑的背景，左右各一张图贴边不动；中间的词条往下滑着一个一个看
   中间是无尽循环：滑完最后一个，接着又是第一个（往上滑也一样）
   字不做任何处理，直接写在黑色上：几乎看不见，只有细细的一点
   ===================================================================== */
(function () {
  const CONFIG = {
    side: 0.3,       // 每张图占屏幕宽度的多少（0.3 = 30%）。图片上下撑满，左右放不下的部分会被裁掉；数字越大裁得越少，中间留给字的地方越窄
    leftFocus: 'center',   // 左图裁的时候保留哪一部分：'center' 中间、'left' 靠左、'right' 靠右，也可以写 '30%'
    rightFocus: 'center',  // 右图同上
    width: 0.88,     // 字占中间那一栏宽度的多少（0~1）
    speed: 24,       // 写字速度（8 = 真人速度，24 = 三倍）
    write: true,     // true = 滑到哪个词条，那个才开始写；false = 字一直都在，不写
    startAt: 0.15,   // 词条露出来多少（0~1）就开始写
    // 背景：黑的停一会儿，慢慢变白，再慢慢变回黑，一直这样循环（毫秒）
    blackHold: 10000,  // 黑色停多久
    toWhite: 4000,     // 变白用多久
    whiteHold: 1500,   // 白色停多久
    toBlack: 4000,     // 变回黑用多久
    // 29 的连接：鼠标移上去，先画一个手写的箭头，再出现视频
    linkSide: 'right', // 视频出现在哪一边：'right' 或 'left'（盖在那一边的图上）
    linkWidth: 0.22,   // 视频有多宽（占屏幕宽度的多少）
    arrowSpeed: 16,    // 箭头画得多快（8 = 真人速度，越大越快）
    arrowInk: '#e6e1d8', // 箭头的颜色（黑底白底都看得见）
    videoIn: 600,      // 箭头画完以后，视频出现用多久
    // ink: '#1b1b1a', // 字的颜色：不写就和扫描的墨一样（在黑色上几乎看不见）。想稍微看得见一点，比如 '#2a2a28'
  };
  const sides = [...document.querySelectorAll('.side')];
  const col = document.querySelector('.col');
  // ---------- 背景：黑 → 慢慢变白 → 慢慢变回黑，一直循环 ----------
  (async function breathe() {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const to = (color, ms) => { document.body.style.transition = `background-color ${ms}ms ease-in-out`; document.body.style.backgroundColor = color; return wait(ms); };
    for (;;) {
      await wait(CONFIG.blackHold);
      await to('#fff', CONFIG.toWhite);
      await wait(CONFIG.whiteHold);
      await to('#000', CONFIG.toBlack);
    }
  })();

  // ---------- 连接：带 data-video 的词条（29），鼠标移上去出现视频和一句话；点那句话去另一个 section ----------
  // 手写的箭头（assets/hand/arrow，你画的那个）：鼠标移上去的时候一笔一笔画出来
  const ARROW = `<div class="arrow"><div class="hand" data-hand="assets/hand/arrow"></div></div>`;
  for (const sec of col.querySelectorAll('.entry[data-video]')) {
    const pop = document.createElement('div');
    pop.className = 'link-pop ' + CONFIG.linkSide;
    pop.innerHTML = `${ARROW}<div class="clip"><video src="${sec.dataset.video}" playsinline loop preload="auto"></video><a href="${sec.dataset.href}">${sec.dataset.text}</a></div>`;
    sec.appendChild(pop);
  }
  document.documentElement.style.setProperty('--link-w', CONFIG.linkWidth * 100 + 'vw');
  document.documentElement.style.setProperty('--video-ms', CONFIG.videoIn + 'ms');

  // 无尽循环：把整组词条复制成 3 份（上、中、下），一直停在中间那份附近；滑出去就悄悄跳回去
  const originals = [...col.querySelectorAll('.entry')];
  originals.forEach((e, i) => e.dataset.i = i);
  for (let k = 0; k < 2; k++) originals.forEach(e => col.appendChild(e.cloneNode(true)));
  const hands = [...document.querySelectorAll('.col .entry > .hand')];   // 词条的字（不包括箭头）
  col.querySelectorAll('.entry[data-video]').forEach(sec => {
    const v = sec.querySelector('.link-pop video');
    let t = null, leaveT = null;
    const arrow = sec.querySelector('.link-pop .arrow .hand');
    sec.addEventListener('mouseenter', async () => {
      clearTimeout(leaveT);
      if (sec.classList.contains('linked')) return;
      sec.classList.add('linked');                          // 1. 箭头一笔一笔画出来
      const my = t = {};
      await HandWriting.play(arrow, { speed: CONFIG.arrowSpeed, ink: CONFIG.arrowInk });
      if (t !== my || !sec.classList.contains('linked')) return;   // 画的时候鼠标已经移开了
      sec.classList.add('show');                            // 2. 画完了，视频出现
      v.currentTime = 0; v.muted = false;
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });   // 浏览器不让出声的话就先静音放
    });
    sec.addEventListener('mouseleave', () => {             // 移开（稍微等一下，免得移向视频的时候闪掉）
      leaveT = setTimeout(() => { t = null; arrow._tok = (arrow._tok || 0) + 1; sec.classList.remove('linked', 'show'); v.pause(); }, 250);
    });
  });

  // 两张图：上下撑满，宽度固定，多出来的左右裁掉
  document.documentElement.style.setProperty('--side', CONFIG.side * 100 + 'vw');
  sides[0].style.objectPosition = CONFIG.leftFocus;
  sides[1].style.objectPosition = CONFIG.rightFocus;
  // 中间那一栏：左右两张图之间空出来的地方
  function layout() {
    const [l, r] = sides.map(s => s.getBoundingClientRect().width);
    col.style.left = l + 'px'; col.style.right = r + 'px';
    const w = (innerWidth - l - r) * CONFIG.width;
    hands.forEach(h => h.style.width = w + 'px');
  }
  sides.forEach(s => s.complete ? layout() : s.addEventListener('load', layout));
  addEventListener('resize', layout);
  layout();

  const opts = { speed: CONFIG.speed, ...(CONFIG.ink && { ink: CONFIG.ink }) };
  const copies = i => hands.filter(h => h.closest('.entry').dataset.i === String(i));

  // 一份词条有多高；开始的时候滑到中间那份的第一个
  const setH = () => col.scrollHeight / 3;
  let ready = false;
  function start() { scrollTo(0, setH()); ready = true; }
  addEventListener('load', start);
  addEventListener('scroll', () => {
    if (!ready) return;
    const h = setH(), y = scrollY;
    if (y < h * 0.5) scrollTo(0, y + h);            // 往上滑过头：跳到下面一份同样的位置（看起来一模一样）
    else if (y > h * 1.5) scrollTo(0, y - h);       // 往下滑过头：跳回上面一份
  }, { passive: true });

  if (!CONFIG.write) {                              // 不写：一下子全部显示（用最快的速度写完）
    hands.forEach(h => HandWriting.play(h, { ...opts, speed: 1e9 }));
    return;
  }
  // 滑到一个词条（露出来一部分）就开始写；三份里同一个词条一起写，跳的时候看不出来
  // 这个词条完全滑出屏幕以后，下次再滑到它，会重新写一遍
  const active = new Set(), visible = new Map();
  const seen = new IntersectionObserver(es => {
    for (const e of es) visible.set(e.target, e.intersectionRatio);
    const byIndex = {};
    for (const [h, r] of visible) { const i = h.closest('.entry').dataset.i; byIndex[i] = Math.max(byIndex[i] || 0, r); }
    for (const [i, r] of Object.entries(byIndex)) {
      if (r >= CONFIG.startAt && !active.has(i)) { active.add(i); copies(i).forEach(h => HandWriting.play(h, opts)); }
      else if (r === 0 && active.has(i)) active.delete(i);
    }
  }, { threshold: [0, 0.15, 0.35, 0.6] });
  hands.forEach(h => seen.observe(h));
})();

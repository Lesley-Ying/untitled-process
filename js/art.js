/* =====================================================================
   art.js — 三段视频并排，自己按顺序开始：先第一段，再第二段，再第三段
   每段视频下面有一个暂停 / 播放的小图标：只是样子，点不了，鼠标移上去会消失
   一进来整页模糊，中间一个小弹窗（this page contains sound），点了才开始，而且有声音
   没有办法暂停；三段都放完以后，replay 才出现，点了从头再按顺序放一遍
   底部中间的模糊小按钮：开 / 关字幕那一条的模糊
   ===================================================================== */
(function () {
  const CONFIG = {
    starts: [0, 1.5, 3.1],  // 每段视频在第几秒开始（从点了弹窗算）。第一段和第三段差 3.1 秒；想早一点 / 晚一点就改这里
    blur: { top: 0.80, height: 0.09, amount: 14 },   // 模糊条：从视频高度的 80% 处开始，高 9%；amount = 模糊程度（越大越糊）
    blurOn: false,          // 一打开页面模糊是开还是关
    gateWidth: 170,         // 弹窗里手写 sound included 有多宽（像素）
    gateSpeed: 12,          // 手写写出来的速度（8 = 真人速度，越大越快）
    gateInk: '#ece8e1',
    replayWidth: 74,        // 手写 replay 有多宽（像素）
    replaySpeed: 12,        // replay 写出来的速度
    replayInk: '#cfcac2',   // replay 的颜色     // 手写的颜色（弹窗是深灰的，所以用浅色）
  };
  const videos = [...document.querySelectorAll('.row video')];
  const veils = [...document.querySelectorAll('.row .veil')];
  const pps = [...document.querySelectorAll('.row .pp')];
  const sub = document.querySelector('.sub'), gate = document.querySelector('.gate'), replay = document.querySelector('.replay');

  // 每个视频框按视频自己的比例
  videos.forEach(v => v.addEventListener('loadedmetadata', () => { v.parentNode.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`; }));

  // ---------- 模糊条 ----------
  const B = CONFIG.blur;
  veils.forEach(el => Object.assign(el.style, { top: B.top * 100 + '%', height: B.height * 100 + '%',
    backdropFilter: `blur(${B.amount}px)`, webkitBackdropFilter: `blur(${B.amount}px)` }));
  let blurOn = CONFIG.blurOn;
  const showBlur = () => { veils.forEach(el => el.style.display = blurOn ? 'block' : 'none'); sub.classList.toggle('on', blurOn); };
  sub.addEventListener('click', e => { e.stopPropagation(); blurOn = !blurOn; showBlur(); });
  showBlur();

  // ---------- 按顺序开始 ----------
  let sound = false;
  const started = videos.map(() => false), paused = videos.map(() => false);
  function play(v) { v.muted = !sound; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }

  // 小图标（只是样子）：两个竖杠 = 正在放；小三角 = 放完了
  const ICON_PAUSE = '<svg viewBox="0 0 10 12"><rect x="1" y="0" width="2.6" height="12"/><rect x="6.4" y="0" width="2.6" height="12"/></svg>';
  const ICON_PLAY  = '<svg viewBox="0 0 10 12"><path d="M1 0 L10 6 L1 12 Z"/></svg>';
  const setIcon = i => { pps[i].innerHTML = paused[i] ? ICON_PLAY : ICON_PAUSE; };
  // 视频下面的小图标点了没有用；鼠标移上去会消失（css 里 .pp 的 cursor: none）
  pps.forEach(b => { b.tabIndex = -1; b.addEventListener('click', e => e.preventDefault()); });

  // ---------- 按顺序开始（没有办法暂停） ----------
  function run() {
    videos.forEach((v, i) => { v.pause(); v.currentTime = 0; started[i] = false; paused[i] = false; setIcon(i); });
    replay.classList.remove('on');
    const t0 = performance.now();
    (function tick(now) {
      const clock = (now - t0) / 1000;
      videos.forEach((v, i) => { if (!started[i] && clock >= CONFIG.starts[i]) { started[i] = true; play(v); } });
      if (started.some(s => !s)) requestAnimationFrame(tick);
    })(t0);
  }
  // 放完了：小图标变成三角；三段都放完以后，replay 才出现
  videos.forEach((v, i) => v.addEventListener('ended', () => {
    paused[i] = true; setIcon(i);
    if (paused.every(Boolean) && !replay.classList.contains('on')) {
      replay.classList.add('on');                       // 三段都放完：手写的 replay 一笔一笔写出来
      if (window.HandWriting) HandWriting.play(replayHand, { speed: CONFIG.replaySpeed, ink: CONFIG.replayInk });
    }
  }));
  const replayHand = replay.querySelector('.hand');
  replayHand.style.width = CONFIG.replayWidth + 'px';
  replay.addEventListener('click', e => { e.stopPropagation(); if (replay.classList.contains('on')) { unlock(); run(); } });
  // 一进来先不放：等观众点了中间的小弹窗（点哪里都行），有了声音再开始
  videos.forEach((v, i) => { v.pause(); v.currentTime = 0; setIcon(i); });
  const gateHand = gate.querySelector('.hand');
  if (gateHand && window.HandWriting) {
    gateHand.style.width = CONFIG.gateWidth + 'px';
    HandWriting.play(gateHand, { speed: CONFIG.gateSpeed, ink: CONFIG.gateInk });   // 一进来就手写出来
  }
  gate.addEventListener('click', () => {
    unlock();
    gate.classList.add('off');                          // 模糊慢慢退掉
    setTimeout(() => gate.remove(), 900);
    run();
  }, { once: true });

  // ---------- 声音：点了弹窗以后打开 ----------
  function unlock() {
    if (sound) return;
    sound = true;
    videos.forEach(v => v.muted = false);
  }
})();

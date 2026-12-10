/* =====================================================================
   takes.js — what it takes：从虚拟到现实
   每一段：
     视频停在第一帧（纸团是真的），真纸上盖一张虚拟的白纸（按真纸的四个角摆）
     → 手写写在虚拟纸上（位置、大小对着真纸上的字）
     → 印刷体出现在旁边的空白处；手写和印刷体一起停一会儿
     → 虚拟纸慢慢淡掉，露出真纸 → 视频播放
     → 手伸进来开始揉的时候，印刷体慢慢消失
   坐标都是 1280×720 画面里的像素
   ===================================================================== */
(function () {
  const CONFIG = {
    clips: [
      { video: 'assets/takes/take1.mp4', handsAt: 11.7, offset: [0, 0],   // handsAt：视频第几秒手伸进来；offset：整段视频挪多少像素（让纸团在每段之间停在同一个地方）
        papers: [
          // entry：对应 takes.html 里的 data-t；corners：纸的四个角（左上、右上、右下、左下，以字的方向为准）
          // text：真纸上字的范围 [左, 上, 宽, 高]（占纸宽 / 纸高的比例），手写会缩放到刚好放进这个范围里；print：印刷体放在哪 [x, y, 宽, 高]
          { entry: 'i-07', corners: [[79,351],[449,173],[531,298],[151,487]], text: [0.09, 0.20, 0.76, 0.74], print: [40, 505, 470, 200] },
          { entry: 'i-22', corners: [[678,29],[1042,173],[889,589],[450,495]], text: [0.098, 0.069, 0.708, 0.763], print: [1062, 170, 172, 480] },
        ] },
      { video: 'assets/takes/take2.mp4', handsAt: 4.8, offset: [69, 3],
        papers: [
          { entry: 'i-06', corners: [[215,260],[628,290],[616,502],[178,494]], text: [0.055, 0.165, 0.776, 0.78], print: [770, 250, 440, 320] },
        ] },
      { video: 'assets/takes/take3.mp4', handsAt: 8.6, offset: [76, 9],
        papers: [
          { entry: 'i-20', corners: [[460,284],[742,27],[1147,412],[834,621]], text: [0.065, 0.058, 0.813, 0.88], print: [30, 270, 400, 430] },
        ] },
    ],
    hold: 10000,        // 写完以后，手写和印刷体一起停多久（毫秒）
    printIn: 1500,      // 印刷体出现用多久
    blend: 2500,        // 停完以后：虚拟纸慢慢淡掉、真实的纸（视频停在手伸进来之前那一帧）慢慢显出来，用多久
    blendHold: 700,     // 真实的纸完全显出来以后，停多久视频才开始动（手伸进来）
    lead: 0.5,          // 从手伸进来之前几秒开始播
    clipIn: 800,        // 每一段开始时，虚拟纸出现用多久（越小越快）
    between: 1500,      // 上一段揉完、只剩纸团以后，停多久再出现下一张纸
    grow: 18,           // 虚拟纸比真纸四周大出几个像素（宁可大一点，盖住真纸）
    paperTone: 'none',  // 虚拟纸的颜色滤镜；'none' = 纯白。想暗一点可以写 'brightness(.9)'
    printColor: '#e6e1d8',
    human: 8, rate: 3, minRate: 1, maxRate: 20,   // 写字速度、速度条（和其他页面一样）
  };
  const SW = 1280, SH = 720;
  const stage = document.getElementById('stage');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const tpl = id => document.querySelector(`template[data-t="${id}"]`);

  function fit() {                                           // 1280×720 的画面缩放到放得进屏幕
    const s = Math.min(innerWidth / SW, innerHeight / SH);
    stage.style.transform = `translate(${(innerWidth - SW * s) / 2}px, ${(innerHeight - SH * s) / 2}px) scale(${s})`;
  }
  fit(); addEventListener('resize', fit);

  // 把 w×h 的长方形透视变换到四个角上（CSS matrix3d）
  function quadMatrix(w, h, q) {
    const src = [[0, 0], [w, 0], [w, h], [0, h]], A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = q[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    for (let i = 0; i < 8; i++) {
      let p = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [B[i], B[p]] = [B[p], B[i]];
      for (let r = 0; r < 8; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 8; c++) A[r][c] -= f * A[i][c]; B[r] -= f * B[i]; }
    }
    const k = B.map((b, i) => b / A[i][i]);
    return `matrix3d(${k[0]},${k[3]},0,${k[6]}, ${k[1]},${k[4]},0,${k[7]}, 0,0,1,0, ${k[2]},${k[5]},0,1)`;
  }
  // 四个角往外扩一点
  function grow(q, d) {
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    return q.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy); return [x + (x - cx) / l * d, y + (y - cy) / l * d]; });
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // 虚拟的纸 + 上面的手写
  async function virtualPaper(P, off) {
    const q = P.corners.map(([x, y]) => [x + off[0], y + off[1]]), ratio = (dist(q[0], q[1]) + dist(q[3], q[2])) / (dist(q[0], q[3]) + dist(q[1], q[2]));
    const PW = 600, PH = PW / ratio;
    const el = document.createElement('div');
    el.className = 'vpaper';
    Object.assign(el.style, { width: PW + 'px', height: PH + 'px', transform: quadMatrix(PW, PH, grow(q, CONFIG.grow)) });
    el.innerHTML = '<div class="tex"></div>';
    el.querySelector('.tex').style.filter = CONFIG.paperTone;
    const t = tpl(P.entry), hand = t.content.querySelector('.hand').cloneNode(true);
    el.appendChild(hand);
    stage.appendChild(el);
    hand._data = await HandWriting.load(hand.dataset.hand);
    const [l, top, w, h] = P.text, { w: iw, h: ih } = hand._data.meta;
    const hw = Math.min(w * PW, h * PH * iw / ih) * (+hand.dataset.scale || 1), hh = hw * ih / iw;
    Object.assign(hand.style, { position: 'absolute', width: hw + 'px', left: (l + w / 2) * PW - hw / 2 + 'px', top: (top + h / 2) * PH - hh / 2 + 'px' });
    return { el, hand, src: t.content.querySelector('.print-text') };
  }

  // 印刷体：放在旁边的空白处，字号自动调到放得下
  function printBox(P, src, off) {
    const text = src ? src.textContent.trim().replace(/\n[ \t]+/g, '\n') : '';
    if (!text) return null;
    const [x, y, w, h] = P.print;
    const el = document.createElement('div');
    el.className = 'print';
    Object.assign(el.style, { left: x + off[0] + 'px', top: y + off[1] + 'px', width: w + 'px', height: h + 'px', color: CONFIG.printColor });
    el.innerHTML = '<div></div>';
    el.firstChild.textContent = text;
    stage.appendChild(el);
    let lo = 5, hi = 40;
    while (hi - lo > 0.3) { const m = (lo + hi) / 2; el.style.fontSize = m + 'px'; el.firstChild.scrollHeight <= h ? lo = m : hi = m; }
    el.style.fontSize = lo + 'px';
    return el;
  }

  const fade = (e, to, ms) => { e.style.transition = `opacity ${ms}ms ease`; requestAnimationFrame(() => requestAnimationFrame(() => e.style.opacity = to)); };

  // ---------- 速度条：只管写字的速度；视频一直是真实的速度 ----------
  let rate = CONFIG.rate;
  function setRate(r) {
    rate = Math.min(CONFIG.maxRate, Math.max(CONFIG.minRate, r));
    HandWriting.rate = rate;
    label.textContent = '×' + (rate < 10 ? rate.toFixed(1) : Math.round(rate));
    const v = Math.log(rate / CONFIG.minRate) / Math.log(CONFIG.maxRate / CONFIG.minRate);
    knob.style.bottom = v * 100 + '%'; fill.style.height = v * 100 + '%';
  }
  const bar = document.createElement('div');
  bar.className = 'speed';
  bar.innerHTML = '<div class="label"></div><div class="track"><div class="fill"></div><div class="knob"></div></div><div class="hint">×1 = real time</div>';
  document.body.appendChild(bar);
  const label = bar.querySelector('.label'), track = bar.querySelector('.track'), knob = bar.querySelector('.knob'), fill = bar.querySelector('.fill');
  const drag = e => { const b = track.getBoundingClientRect(), v = Math.min(1, Math.max(0, (b.bottom - e.clientY) / b.height)); setRate(CONFIG.minRate * Math.pow(CONFIG.maxRate / CONFIG.minRate, v)); };
  track.addEventListener('pointerdown', e => { track.setPointerCapture(e.pointerId); drag(e); track.onpointermove = drag; });
  track.addEventListener('pointerup', () => { track.onpointermove = null; });
  setRate(CONFIG.rate);

  // ---------- 声音：浏览器要求先点一下页面才能放声音；点了以后，之后的视频都有声音 ----------
  let soundOK = false, current = null;
  const unlock = () => { soundOK = true; if (current) current.muted = false; };
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);

  // ---------- 开始 ----------
  (async () => {
    let prev = null;
    for (const clip of CONFIG.clips) {
      // 1. 视频先藏着，悄悄跳到手伸进来之前；画面上只有虚拟的纸（和上一段留下的纸团）
      const video = document.createElement('video');
      video.className = 'scene'; video.src = clip.video; video.muted = !soundOK; video.playsInline = true; video.preload = 'auto';
      const off = clip.offset || [0, 0];
      video.style.transform = `translate(${off[0]}px, ${off[1]}px)`;
      stage.appendChild(video);
      await new Promise(r => video.readyState >= 2 ? r() : video.addEventListener('loadeddata', r, { once: true }));
      video.currentTime = Math.max(0, clip.handsAt - CONFIG.lead);
      await new Promise(r => video.addEventListener('seeked', r, { once: true }));
      const vps = [];
      for (const P of clip.papers) vps.push(Object.assign(await virtualPaper(P, off), { P }));
      if (prev) await wait(CONFIG.between);                // 纸团在那儿停一会儿
      vps.forEach(v => fade(v.el, 1, CONFIG.clipIn));
      await wait(CONFIG.clipIn + 400);
      // 2. 手写（几张纸同时写）
      await Promise.all(vps.map(v => HandWriting.play(v.hand, { speed: CONFIG.human })));
      // 3. 印刷体出现在旁边；一起停一会儿
      const prints = vps.map(v => printBox(v.P, v.src, off)).filter(Boolean);
      prints.forEach(p => fade(p, 1, CONFIG.printIn));
      await wait(CONFIG.hold);
      // 4. 虚拟纸慢慢变成真实的纸：视频先停在手伸进来之前那一帧，和虚拟纸交叉渐变
      fade(video, 1, CONFIG.blend);
      if (prev) { const p = prev; fade(p, 0, CONFIG.blend); setTimeout(() => p.remove(), CONFIG.blend + 100); }
      [...vps.map(v => v.el), ...prints].forEach(e => { fade(e, 0, CONFIG.blend); setTimeout(() => e.remove(), CONFIG.blend + 100); });
      await wait(CONFIG.blend + CONFIG.blendHold);
      // 5. 视频开始动：手伸进来揉
      video.muted = false;                                  // 有声音
      await video.play().catch(async () => {                // 浏览器不让自动放声音：先静音播放，点一下页面就有声音
        video.muted = true; current = video; await video.play().catch(() => {});
      });
      current = video;
      await new Promise(r => video.addEventListener('ended', r, { once: true }));
      prev = video;                                         // 停在最后一帧（纸团），下一段的虚拟纸出现时纸团还在原地
    }
  })();

})();

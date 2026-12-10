/* =====================================================================
   wondering.js — 想太多的时候，网站会卡
   一张全屏的纸，每一次都从右往左对折（一直是同一个方向，不换成上下）：
     一开始：在整张纸上写 1 个 entry
     然后一轮一轮：折 → 展开 → 展开后有几格就写几个 entry（折 1 下 = 2 格，2 下 = 4 格，3 下 = 8 格，4 下 = 16 格）
     现在是 4 轮：折 1 下、2 下、3 下、4 下，越折越多；第 5 轮折到一半就卡住了，竖在半空，停在那里
     折的速度是固定的，不跟着速度条变；速度条只管写字的速度
     纸四周留一点黑边（和 I 一样）
     entry 不够就从头循环（02 → 03 → 04 → 11 → 21 → 02 …），新写的可以和变淡的旧字叠在一起
     第 3 轮写完以后（lastAfterRound），最后一句（data-last）就开始在屏幕右边慢慢写，纸自己接着折
     最后一句一写完，荧光笔就划过去；卡住以后，纸上的字都退得很淡
   每一次都比上一次更慢、更卡（掉帧、顿住）——卡的只是“折”这个动作
   字写完以后就变成纸的一部分（印在纸上），跟着纸一起折、一起翻；折痕也是纸的一部分
   ===================================================================== */
(function () {
  const CONFIG = {
    margin: 0.04,       // 纸四周留多少黑边（占屏幕短边的比例，和 I 一样）
    startDelay: 1200,
    afterWrite: 1600,   // 这一轮的字写完以后，停多久开始下一轮的折（固定，不跟速度条变）
    oldOpacity: 0.28,   // 之前的 entry 在下一轮有多淡（0 = 看不见，1 = 和新的一样深）
    randomFrom: 2,      // 第几次写开始，entry 上下的位置随机（0 = 一开始，1 = 折第一次以后，2 = 折第二次以后 …）
    randomY: [0.12, 0.88], // 随机的范围：纸的高度从 12% 到 88% 之间（字的中心）
    lastAfterRound: 2,  // 第几轮写完以后，最后一句开始写（纸接着自己折，最后一句和折纸同时进行）
    stuckWait: 1200,    // 卡住以后，等多久纸上的字开始退淡
    stuckOpacity: 0.12, // 卡住以后，纸上的字退到多淡
    lastX: 0.6,         // 最后一句的中心在屏幕横向的哪里（0 = 最左，1 = 最右）
    lastWidth: 0.34,    // 最后一句最宽占屏幕宽度的多少
    marker: 'rgba(222, 255, 64, .92)',   // 荧光笔的颜色
    textWidth: 0.42,    // 字的宽度大约占屏幕宽度的多少（所有 entry 的字一样大）
    // 每一轮：折几下、折一下用多久、多卡（一轮比一轮卡）。这些都是真实的时间，不跟速度条变：
    //   folds = 这一轮连着折几下（展开后有 2^folds 格，就写这么多个 entry）
    //   ms    = 折一下用多久
    //   fps   = 每秒画几帧（越小越卡，60 = 流畅）
    //   hitch = 每一帧有多大的机会突然顿住
    //   stop  = 只折到多少就停住（1 = 折完；0.5 = 折到一半，竖在半空）
    //   想多折几轮 / 少折几轮：在这里加一行 / 删一行；最后一行一定要 stop 小于 1（卡住）
    rounds: [
      { folds: 1, ms: 800,  fps: 60, hitch: 0,     stop: 1 },      // 1 → 2 格：流畅
      { folds: 2, ms: 900,  fps: 24, hitch: 0.005, stop: 1 },      // 2 → 4 格：开始有一点点顿
      { folds: 3, ms: 1100, fps: 12, hitch: 0.015, stop: 1 },      // 4 → 8 格：更卡
      { folds: 4, ms: 1200, fps: 6,  hitch: 0.03,  stop: 1 },      // 8 → 16 格：很卡了
      { folds: 5, ms: 4000, fps: 3,  hitch: 0.08,  stop: 0.35 },   // 最后：第一下就折不动了，停在这里
    ],
    human: 8, rate: 18, minRate: 1, maxRate: 20,         // 写字速度、速度条（和其他页面一样）
  };
  const desk = document.getElementById('desk');
  const entries = [...document.querySelectorAll('template[data-w]')];
  const lastTpl = document.querySelector('template[data-last]');
  // 纸的大小 = 屏幕减去四周的黑边；W()、H() 都是纸的宽和高
  const M = Math.round(CONFIG.margin * Math.min(innerWidth, innerHeight));
  const W = () => innerWidth - 2 * M, H = () => innerHeight - 2 * M;
  Object.assign(desk.style, { left: M + 'px', top: M + 'px', width: W() + 'px', height: H() + 'px' });
  document.documentElement.style.setProperty('--pw', W() + 'px');
  document.documentElement.style.setProperty('--ph', H() + 'px');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const twoFramesW = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  let rate = CONFIG.rate;
  const pace = ms => new Promise(done => {
    let went = 0, last = performance.now();
    const tick = now => { went += (now - last) * rate; last = now; went >= ms ? done() : requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });

  // ---------- 纸 ----------
  // page：纸的正面，一张画布。纸的纹理、折痕、写好的字都画在上面（字和纸是一体的）
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const page = document.createElement('canvas');
  page.className = 'page';
  page.width = Math.round(W() * dpr); page.height = Math.round(H() * dpr);
  const pg = page.getContext('2d');
  const paperImg = new Image();
  paperImg.src = 'assets/paper-flat.jpg';
  const creases = [];                                   // 折痕的位置（离左边多少像素）
  const inked = [];                                     // 写好的字：{ c: 画布, x, y, w, h, alpha }
  const back = document.createElement('canvas');        // 纸背（空白的纸 + 镜像的折痕）
  back.className = 'page';
  back.width = page.width; back.height = page.height;
  const bg = back.getContext('2d');
  const fronts = new Set();                             // 正在翻的纸的正面

  function compose() {                                  // 把纸、折痕、字重新画到 page 上
    pg.setTransform(dpr, 0, 0, dpr, 0, 0);
    pg.globalAlpha = 1; pg.globalCompositeOperation = 'source-over';
    pg.fillStyle = '#f4f2ec'; pg.fillRect(0, 0, W(), H());
    if (paperImg.complete && paperImg.naturalWidth) pg.drawImage(paperImg, 0, 0, W(), H());
    for (const x of creases) creaseAt(pg, x);           // 折痕：一边暗、一边亮的细线
    pg.globalCompositeOperation = 'multiply';
    for (const e of inked) { pg.globalAlpha = e.alpha; pg.drawImage(e.c, e.x, e.y, e.w, e.h); }
    pg.globalAlpha = 1; pg.globalCompositeOperation = 'source-over';
    // 纸背：折起来以后朝上的是右半张纸的背面（左右镜像），上面也看得到折痕
    bg.setTransform(dpr, 0, 0, dpr, 0, 0);
    bg.fillStyle = '#f4f2ec'; bg.fillRect(0, 0, W(), H());
    if (paperImg.complete && paperImg.naturalWidth) bg.drawImage(paperImg, 0, 0, W(), H());
    for (const c of creases) creaseAt(bg, c, true);    // 纸背：折痕在同一个位置（每一层都折在同一条线上），只是凹凸反过来
    for (const f of fronts) f.draw();                   // 正在翻的纸，跟着一起更新
  }
  function creaseAt(ctx, x, flip = false) {
    const g = flip ? ctx.createLinearGradient(x + 7, 0, x - 7, 0) : ctx.createLinearGradient(x - 7, 0, x + 7, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(6 / 14, 'rgba(0,0,0,.05)');
    g.addColorStop(7 / 14, 'rgba(0,0,0,.12)');
    g.addColorStop(7.01 / 14, 'rgba(255,255,255,.6)');
    g.addColorStop(9 / 14, 'rgba(255,255,255,.15)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 7, 0, 14, H());
  }
  // 字慢慢变淡（每一帧重画纸），ms 是用多久
  function fadeTo(alpha, ms, list = inked) {
    const from = list.map(e => e.alpha), t0 = performance.now();
    return new Promise(done => {
      const tick = now => {
        const k = Math.min(1, (now - t0) / Math.max(1, ms)), e = k * k * (3 - 2 * k);
        list.forEach((it, i) => it.alpha = from[i] + (Math.min(from[i], alpha) - from[i]) * e);
        compose();
        k < 1 ? requestAnimationFrame(tick) : done();
      };
      requestAnimationFrame(tick);
    });
  }
  const addCrease = x => { x = Math.round(x); if (!creases.some(c => Math.abs(c - x) < 2)) creases.push(x); };

  // base：平放在桌上、看得到的那一段纸（从左边开始，宽 v）
  //   正面朝上时显示 page；折起来以后，朝上的是纸背（空白的纸）
  const base = document.createElement('div');
  base.className = 'paper';
  base.innerHTML = '<div class="live"></div><div class="cover"></div>';
  base.prepend(page);
  base.querySelector('.cover').appendChild(back);
  desk.appendChild(base);
  const live = base.querySelector('.live');             // 正在写的字（写完就印到 page 上）
  const setBase = v => { base.style.width = v + 'px'; };
  const covered = on => base.classList.toggle('covered', on);
  setBase(W());

  // 一块正在翻的纸：x、w 是它在桌上的位置；front = true 时正面是 page 上那一段（带着字和折痕），否则是空白的纸背
  const dropFlap = f => { fronts.delete(f._item); f.remove(); };
  function flapAt(x, w, front) {
    const f = document.createElement('div');
    f.className = 'flap';
    f.innerHTML = '<div class="face front"></div><div class="face back"></div>';
    Object.assign(f.style, { left: x + 'px', width: w + 'px' });
    const c = document.createElement('canvas');        // 正面：从纸上（或纸背上）切下来的那一段，带着字和折痕
    c.width = Math.round(w * dpr); c.height = page.height;
    const src = front ? page : back, cx = c.getContext('2d');
    const item = { draw: () => { cx.clearRect(0, 0, c.width, c.height); cx.drawImage(src, Math.round(x * dpr), 0, c.width, c.height, 0, 0, c.width, c.height); } };
    // 背面：翻过去以后盖在左边 [x - w, x] 上，看到的是纸背（带着纸背上的折痕）
    const b2 = document.createElement('canvas');
    b2.width = c.width; b2.height = c.height;
    const bx = b2.getContext('2d');
    const bx0 = Math.round((x - w) * dpr);
    item.draw = (d => () => { d(); bx.clearRect(0, 0, b2.width, b2.height); bx.drawImage(back, bx0, 0, b2.width, b2.height, 0, 0, b2.width, b2.height); })(item.draw);
    item.draw(); fronts.add(item);
    f._item = item;
    f.querySelector('.front').appendChild(c);
    f.querySelector('.back').appendChild(b2);
    desk.appendChild(f);
    return f;
  }

  // 一卡一卡地转：progress 从 a 走到 b；fps 越低越卡；hitch = 突然顿住的机会
  function stutter(set, a, b, { ms, fps, hitch }) {
    return new Promise(done => {
      let p = 0, last = performance.now(), lastDraw = 0, frozen = 0;
      const tick = now => {
        const dt = now - last; last = now;              // 真实时间：折的速度不跟速度条变
        if (frozen > 0) { frozen -= dt; requestAnimationFrame(tick); return; }
        p = Math.min(1, p + dt / ms);
        if (hitch && Math.random() < hitch) frozen = 150 + Math.random() * 650;   // 卡一下
        if (now - lastDraw >= 1000 / fps || p >= 1) {
          lastDraw = now;
          const e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;        // 先慢后快再慢
          set(a + (b - a) * e);
        }
        p >= 1 ? done() : requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  // 折 n 下（每一下都是把现在的右半边折到左边），再一下一下展开
  // 每折好、压平一下，折痕就印在纸上（正面、纸背都有，位置一样）；卡的只是翻折的动作
  async function foldRound(n, R) {
    let v = W();
    for (let i = 0; i < n; i++) {
      const f = flapAt(v / 2, v / 2, i === 0);          // 第一下翻起来的是写着字的正面；之后翻起来的都是纸背
      setBase(v / 2);
      if (i === 0 && R.stop === 1) fadeTo(CONFIG.oldOpacity, R.ms);   // 一边折，之前写的字一边慢慢变淡
      await stutter(d => f.style.transform = `rotateY(${-d}deg)`, 0, 180 * R.stop, R);
      if (R.stop < 1) return false;                     // 卡住了：竖在半空，不再动
      // 折好、压平的那一刻留下折痕：叠在一起的每一层都在这条线上折了一下，
      // 所以整张纸上 v/2、v/2 + v、v/2 + 2v … 都同时出现折痕（展开的时候不会再冒出新的）
      for (let x = v / 2; x < W() - 1; x += v) addCrease(x);
      compose();
      covered(true); dropFlap(f);                        // 折好了：朝上的是纸背
      v /= 2;
      await wait(250);
    }
    await wait(400);
    for (let i = 0; i < n; i++) {                       // 一下一下打开
      const lastOpen = 2 * v >= W() - 1;                // 最后一下打开：翻开的是正面
      const f = flapAt(v, v, lastOpen);
      f.style.transform = 'rotateY(-180deg)';
      if (lastOpen) covered(false);                     // 盖着的纸被掀开，底下的正面露出来
      await stutter(d => f.style.transform = `rotateY(${-d}deg)`, 180, 0, R);
      v *= 2; setBase(v); dropFlap(f);
    }
    return true;
  }

  // ---------- 字：写在纸上，写完就印在纸上 ----------
  let letter = null;
  async function planLetter() {
    const hs = [];
    for (const tpl of entries) {                          // 字的大小只按普通的 entry 算
      const el = tpl.content.querySelector('.hand');
      const { w, h, unit } = (await HandWriting.load(el.dataset.hand)).meta;
      hs.push(Math.min(CONFIG.textWidth * W() * unit / w, 0.8 * H() * unit / h));
    }
    letter = Math.min(...hs);
  }
  async function place(tpl, cx, cy, maxW) {
    const box = document.createElement('div');
    box.className = 'box';
    const hand = tpl.content.querySelector('.hand').cloneNode(true);
    box.appendChild(hand);
    hand._data = await HandWriting.load(hand.dataset.hand);
    const { w, h, unit } = hand._data.meta;
    const hw = Math.min(letter * w / unit, maxW || Infinity), hh = hw * h / w;
    const x = cx * W() - hw / 2, y = Math.max(8, Math.min(H() - hh - 8, cy * H() - hh / 2));
    Object.assign(box.style, { width: hw + 'px', left: x + 'px', top: y + 'px' });
    live.appendChild(box);
    box._at = { x, y, w: hw, h: hh };
    return hand;
  }
  // 写完了：把字印到纸上（page），去掉正在写的那一层
  function stamp(hand) {
    const box = hand.parentNode, { meta } = hand._data;
    const c = document.createElement('canvas');
    c.width = meta.w; c.height = meta.h;
    const ctx = c.getContext('2d');
    for (const layer of hand.querySelectorAll('canvas')) {
      if (layer.style.visibility === 'hidden') continue;
      ctx.globalCompositeOperation = layer.style.mixBlendMode === 'multiply' ? 'multiply' : 'source-over';
      ctx.drawImage(layer, 0, 0);
    }
    inked.push({ c, ...box._at, alpha: 1 });
    compose();
    box.remove();
  }
  // 这一轮新出现的 entry 放在哪里（屏幕宽度的比例）：每格一个，上下错开一点
  //   r = 第几轮：每一轮上下的位置换一换，循环回来的字不会正好压在上一次同一个地方
  const ROUND_Y = [0, -0.1, 0.12, -0.04, 0.06];
  //   从第 randomFrom 次写开始，每个 entry 上下的位置都随机（一开始和折第一次以后还是整整齐齐的）
  const spots = (n, r = 0) => Array.from({ length: n }, (_, i) =>
    [(i + 0.5) / n, r >= CONFIG.randomFrom
      ? CONFIG.randomY[0] + Math.random() * (CONFIG.randomY[1] - CONFIG.randomY[0])
      : 0.5 + ROUND_Y[r % ROUND_Y.length] + (i % 2 ? 0.08 : -0.06) * (n > 1)]);

  // ---------- 速度条 ----------
  function setRate(r) {
    rate = Math.min(CONFIG.maxRate, Math.max(CONFIG.minRate, r));
    HandWriting.rate = rate;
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
  bar.remove();                                       // wondering 不能自己调速度：拿掉速度条

  // ---------- 开始 ----------
  (async () => {
    await new Promise(r => paperImg.complete ? r() : (paperImg.onload = paperImg.onerror = r));
    compose();
    document.documentElement.style.setProperty('--marker', CONFIG.marker);
    await Promise.all([planLetter(), wait(CONFIG.startDelay)]);
    // 最后一句：在屏幕右边，不写在纸上；纸在下面接着折。按真人写字的速度（×1），不跟速度条
    //   纸折到它下面的时候，字在白纸上是黑的，在黑桌面上是白的（反色），一直看得见
    let note = null;
    async function writeLast() {
      if (!lastTpl) return;
      note = document.createElement('div');
      note.className = 'last-note';
      document.body.appendChild(note);
      const hand = lastTpl.content.querySelector('.hand').cloneNode(true);
      hand._data = await HandWriting.load(hand.dataset.hand);
      const { w, h, unit } = hand._data.meta;
      const hw = Math.min(letter * w / unit, W() * CONFIG.lastWidth), hh = hw * h / w;
      const pad = letter * 0.5;
      Object.assign(note.style, { width: hw + 2 * pad + 'px', height: hh + 2 * pad + 'px',
        left: M + W() * CONFIG.lastX - hw / 2 - pad + 'px', top: M + H() / 2 - hh / 2 - pad + 'px' });
      note.innerHTML = '<div class="marker"></div>';
      Object.assign(hand.style, { position: 'absolute', left: pad + 'px', top: pad + 'px', width: hw + 'px' });
      note.appendChild(hand);
      // 字写完 → 换回普通的墨，荧光笔从左往右划过去（不等纸卡住）；扫描里原来画的荧光笔照常出现
      await HandWriting.play(hand, { speed: CONFIG.human,
        onInk: () => setTimeout(() => note.classList.add('on'), 700) });
    }
    // 卡住以后：纸上的字退淡
    async function finale(lastWriting) {
      await wait(CONFIG.stuckWait);
      await Promise.all([fadeTo(CONFIG.stuckOpacity, 2500), lastWriting]);
    }
    let next = 0;                                       // 下一个要写的 entry（到最后一个就从头循环）
    async function writeRound(n, r) {
      const hands = [];
      for (const [cx, cy] of spots(n, r)) hands.push(await place(entries[next++ % entries.length], cx, cy, W() / n * 0.9));   // 每个都放得进自己那一格
      await Promise.all(hands.map(h => HandWriting.play(h, { speed: CONFIG.human })));   // 同时写
      hands.forEach(stamp);                             // 写完：印到纸上
      await wait(CONFIG.afterWrite);
    }
    await writeRound(1, 0);                             // 一开始：整张纸上写 1 个
    let lastWriting = null;
    for (const [k, R] of CONFIG.rounds.entries()) {
      const opened = await foldRound(R.folds, R);
      if (!opened) break;                               // 卡住了
      await writeRound(2 ** R.folds, k + 1);            // 展开后有几格就写几个
      if (k + 1 === CONFIG.lastAfterRound) lastWriting = writeLast();   // 最后一句开始写，纸接着折（不等它）
    }
    await finale(lastWriting || writeLast());
  })();
})();

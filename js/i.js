/* =====================================================================
   i.js — I 这一部分：在一张纸上写，写完折起来或者翻过来，接着写
   一整张纸：写第 1 个 → 对折（字被折在里面，纸变成一半大）
   折好的纸：正面写一个 → 翻过来 → 反面写一个 → 再对折
   …… 一直到写完，最后再折一次
   纸比较宽的时候左右对折，比较高的时候上下对折，纸真的越折越小
   字是浮在纸上面的单独一层：每个 entry 一样大，中心对准现在这张纸的中心；
   折 / 翻的时候字淡掉
   ===================================================================== */
(function () {
  const CONFIG = {
    startDelay: 1200,   // 打开页面后，等多久开始写
    afterWrite: 470,   // 写完以后停多久再折 / 翻
    creaseGap: 8,       // 折的时候，折线旁边多宽（像素）的字提前藏起来；折线那里还漏字就调大
    fold: 1000,         // 折一次用多久（毫秒，真实时间；不跟速度条变，速度条只管写字）
    afterFold: 170,     // 折好以后停多久，再移到屏幕中间
    move: 730,         // 移到屏幕中间用多久
    flip: 1100,         // 翻过来用多久
    turn: 870,         // 最后一条之前，把竖着的纸转成横的用多久
    margin: 0.04,       // 一开始的纸四周留多少黑边（占屏幕短边的比例）
    afterTurn: 230,     // 折完 / 翻完以后停多久再写下一个
    pad: 0.08,          // 最长的那个 entry 离屏幕边至少留多少空（占屏幕短边的比例）；越小所有的字越大
    size: 1,            // 字的大小：所有 entry 一样大，1 = 最长的那个刚好占满屏幕；0.8 = 都小一点（单个 entry 可以在 i.html 里用 data-size 单独调）
    printGrow: 1.3,     // 印刷体的大小：1 = 和手写占一样大的地方；越大字越大
    human: 8,           // 估计的真人写字速度（笔每秒走多远，单位是“一个字的高度”）。×1 = 跟真人写得一样快
    rate: 3,            // 一打开时的倍速：×3
    minRate: 1,         // 速度条最慢：×1（真人速度）
    maxRate: 20,        // 速度条最快：×20
    fade: 700,          // 折 / 翻的时候，字淡掉用多久
  };
  const stage = document.getElementById('stage');
  const world = document.createElement('div');       // 桌面：镜头推近 = 把整张桌面放大
  world.id = 'world';
  stage.appendChild(world);
  const entries = [...document.querySelectorAll('template[data-i]')];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // 跟着倍速走的等待：×2 的时候等一半的时间；中途拖动速度条也马上生效
  let rate = CONFIG.rate;
  const pace = ms => new Promise(done => {
    let went = 0, last = performance.now();
    const tick = now => { went += (now - last) * rate; last = now; went >= ms ? done() : requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const twoFrames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const half = n => Math.round(n / 2);

  // 一块纸：r 是它在屏幕上的位置；parent 是装它的东西，(ox, oy) 是 parent 在屏幕上的位置
  function piece(cls, r, parent = world, ox = 0, oy = 0) {
    const d = document.createElement('div');
    d.className = cls;
    Object.assign(d.style, { left: r.x - ox + 'px', top: r.y - oy + 'px', width: r.w + 'px', height: r.h + 'px' });
    d.innerHTML = '<div class="face front"></div><div class="face back"></div>';
    d.querySelector('.front').style.backgroundPosition = `${-r.x}px ${-r.y}px`;   // 纹理和屏幕对齐，看不出接缝
    parent.appendChild(d);
    return d;
  }

  // 现在桌上的这张纸：分成“留下的一半”和“下次要折的一半”，看起来还是一整张
  function lay(R) {
    const sideways = R.w >= R.h;                     // 宽 → 左右对折；高 → 上下对折
    const K = sideways ? { ...R, w: half(R.w) } : { ...R, h: half(R.h) };
    // （要折的一半多盖住 1 像素，避免中间漏出一条黑线）
    const F = sideways ? { ...R, x: R.x + K.w - 1, w: R.w - K.w + 1 } : { ...R, y: R.y + K.h - 1, h: R.h - K.h + 1 };
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    Object.assign(wrap.style, { left: R.x + 'px', top: R.y + 'px', width: R.w + 'px', height: R.h + 'px' });
    world.appendChild(wrap);
    const keep = piece('sheet', K, wrap, R.x, R.y);
    const flap = piece('sheet flap ' + (sideways ? 'v' : 'h'), F, wrap, R.x, R.y);
    return { R, K, F, wrap, keep, flap };
  }

  // ---------- 字：浮在纸上面的一层，和纸分开 ----------
  // 纸怎么折、折多小都不影响字：每个 entry 的字一样大，中心对准现在这张纸的中心
  const words = document.createElement('div');
  words.id = 'words';
  document.body.appendChild(words);

  // 字的大小：所有 entry 一样高；按“最长的那个 entry 在整个屏幕上刚好放得下”来定
  let letter = null;
  async function planLetter() {
    if (!window.HandWriting) return;
    const W = innerWidth, H = innerHeight, p = CONFIG.pad * Math.min(W, H), hs = [];
    for (const tpl of entries) {
      const el = tpl.content.querySelector('.hand');
      if (!el || el.dataset.size) continue;
      const { w, h, unit } = (await HandWriting.load(el.dataset.hand)).meta;
      hs.push(Math.min(W - 2 * p, (H - 2 * p) * w / h) * unit / w);
    }
    if (hs.length) letter = Math.min(...hs) * CONFIG.size;
  }

  // 每个 entry 可以在 i.html 里单独调：
  //   data-size="0.6"            字占屏幕宽度的多少（0~1），不写就和其他 entry 一样大
  //   data-x="0" data-y="-0.1"   从纸的中心往右 / 往下挪多少（单位是屏幕的宽 / 高），不写就在正中间
  //   data-scale="0.8"          手写放大 / 缩小几倍（1 = 不变）
  //   data-print="1.5"          印刷体的大小（不写就用 CONFIG 里的 printGrow）
  async function handIn(tpl, R) {
    const box = document.createElement('div');
    box.className = 'box';
    box.appendChild(tpl.content.cloneNode(true));
    const hand = box.querySelector('.hand');
    if (hand && window.HandWriting) {
      hand._data = await HandWriting.load(hand.dataset.hand);
      const { w, h, unit } = hand._data.meta, d = hand.dataset;
      const hw = (d.size ? +d.size * innerWidth : (letter ? letter * w / unit : innerWidth * 0.6)) * (d.scale ? +d.scale : 1);   // data-scale：这一条单独放大 / 缩小
      const hh = hw * h / w;
      const cx = R.x + R.w / 2 + (d.x ? +d.x * innerWidth : 0);
      const cy = R.y + R.h / 2 + (d.y ? +d.y * innerHeight : 0);
      Object.assign(hand.style, { position: 'absolute', width: hw + 'px', left: cx - hw / 2 + 'px', top: cy - hh / 2 + 'px' });
    }
    words.appendChild(box);
    return { box, hand };
  }
  const play = hand => hand && window.HandWriting ? HandWriting.play(hand, { speed: CONFIG.human }) : null;

  // 写一个 entry：字写在纸的正中间
  async function write(t, tpl) {
    const { box, hand } = await handIn(tpl, t.R);
    await play(hand);
    if (window.HandPrint) await HandPrint.swap(hand, box.querySelector('.print-text'), { grow: hand.dataset.print ? +hand.dataset.print : CONFIG.printGrow });   // 换成印刷体，停一会儿
    t.box = box;
  }
  // 折 / 翻之前：把字（手写和印刷体）印到纸上，跟着纸一起折、一起翻，不会消失
  //   targets：[[纸的那一块, 它在屏幕上的位置], ...]
  function attach(t, targets) {
    if (!t.box) return;
    const box = t.box, from = box.querySelectorAll('canvas');
    for (const [el, r] of targets) {
      const copy = box.cloneNode(true);
      Object.assign(copy.style, { position: 'absolute', inset: 'auto', left: -r.x + 'px', top: -r.y + 'px', width: innerWidth + 'px', height: innerHeight + 'px' });
      copy.querySelectorAll('canvas').forEach((c, i) => c.getContext('2d').drawImage(from[i], 0, 0));
      el.querySelector('.front').appendChild(copy);
    }
    box.remove(); t.box = null;
  }

  // 对折：要折的一半翻过去盖住另一半，然后整张（一半大）移到屏幕中间
  async function fold(t) {
    attach(t, [[t.keep, t.K], [t.flap, t.F]]);       // 字分到两半纸上：一半跟着折过去
    await twoFrames();
    t.flap.classList.add('folded');
    // 折过一半以后，这一半纸上靠近折线的一窄条字先藏起来（它马上会被盖住），折线那里就不会漏出字边
    await wait(CONFIG.fold * 0.5);
    const sideways = t.F.x > t.K.x, edge = CONFIG.creaseGap;
    t.keep.querySelectorAll('.box').forEach(c => c.style.clipPath = sideways
      ? `inset(0 ${innerWidth - (t.K.x + t.K.w) + edge}px 0 0)`
      : `inset(0 0 ${innerHeight - (t.K.y + t.K.h) + edge}px 0)`);
    await wait(CONFIG.fold * 0.5);
    t.wrap.querySelectorAll('.box').forEach(b => b.remove());   // 折好了：字都被压在里面，去掉
    await wait(CONFIG.afterFold);
    const C = { w: t.K.w, h: t.K.h, x: Math.round((innerWidth - t.K.w) / 2), y: Math.round((innerHeight - t.K.h) / 2) };
    t.wrap.classList.add('moving');
    t.wrap.style.transform = `translate(${C.x - t.K.x}px, ${C.y - t.K.y}px)`;
    await wait(CONFIG.move);
    t.wrap.remove();
    return lay(C);
  }

  // 翻过来：整张纸翻面，露出空白的反面
  async function flip(t) {
    const card = piece('sheet card', t.R);
    attach(t, [[card, t.R]]);                         // 字在纸上，跟着一起翻过去
    t.wrap.remove();
    await twoFrames();
    card.classList.add('flipped');
    await wait(CONFIG.flip);
    card.remove();
    return lay(t.R);
  }

  // 把纸在桌上转 90°（竖的变横的），转完还在屏幕中间
  async function rotate(t) {
    const w = t.wrap;
    w.style.transformOrigin = '50% 50%';
    w.style.transition = `transform ${CONFIG.turn}ms cubic-bezier(.5, 0, .3, 1)`;
    await twoFrames();
    w.style.transform = 'rotate(-90deg)';
    await wait(CONFIG.turn);
    w.remove();
    const R = t.R, C = { w: R.h, h: R.w, x: Math.round((innerWidth - R.h) / 2), y: Math.round((innerHeight - R.w) / 2) };
    return lay(C);
  }

  // ---------- 速度条：观众自己拖，写字、折纸、翻面一起变快变慢 ----------
  function setRate(r) {
    rate = Math.min(CONFIG.maxRate, Math.max(CONFIG.minRate, r));
    if (window.HandWriting) HandWriting.rate = rate;
    const root = document.documentElement.style;
    label.textContent = '×' + (rate < 10 ? rate.toFixed(1) : Math.round(rate));
    const v = Math.log(rate / CONFIG.minRate) / Math.log(CONFIG.maxRate / CONFIG.minRate);   // 0 = 最慢，1 = 最快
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
  // 折 / 移 / 翻的时间是固定的，不跟着速度条变（速度条只管写字）
  for (const k of ['fold', 'move', 'flip']) document.documentElement.style.setProperty('--' + k, CONFIG[k] + 'ms');

  (async () => {
    const m0 = Math.round(CONFIG.margin * Math.min(innerWidth, innerHeight));
    let t = lay({ x: m0, y: m0, w: innerWidth - 2 * m0, h: innerHeight - 2 * m0 });   // 一整张纸，四周留一点黑边
    await Promise.all([planLetter(), wait(CONFIG.startDelay)]);
    let foldNext = true;                     // 一整张纸写一个就折；折好的纸：正面写 → 翻 → 反面写 → 折
    for (const [k, tpl] of entries.entries()) {
      const last = k === entries.length - 1;
      if (last && t.R.h > t.R.w) { t = await rotate(t); await wait(CONFIG.afterTurn); }   // 最后一条：纸是竖着的就先转成横的，放得下
      await write(t, tpl);
      if (last) break;                         // 写完最后一条就停在这里，不再折、不再翻
      await wait(CONFIG.afterWrite);
      t = foldNext ? await fold(t) : await flip(t);
      foldNext = !foldNext;
      await wait(CONFIG.afterTurn);
    }
  })();
})();

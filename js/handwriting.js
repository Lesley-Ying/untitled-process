/* =====================================================================
   handwriting.js — 把处理过的手写照片在网页上“写”出来
   ---------------------------------------------------------------------
   HTML：
     <div class="hand" data-hand="assets/hand/entry01"></div>
     （不带扩展名；会读取 entry01.png / entry01.json / entry01.hl.png）

   JS：
     HandWriting.play(el, { speed: 22 })        // 写一次，返回 Promise
     HandWriting.auto('.hand')                   // 滚动到哪里写到哪里

   选项（也可以写在 HTML 上：data-speed="30" data-ink="#22336b"）：
     speed       书写速度：每秒写几个“字高”，默认 22
     ink         墨水颜色，默认 #1b1b1a
     highlight   要不要播放荧光笔，默认 true
     hlSpeed     荧光笔划过的速度：每秒几个字高，默认 16
     hlColor     荧光笔颜色，默认用照片里识别出来的颜色
     pause       写完到荧光笔开始之间的停顿（毫秒），默认 500
     bleed       晕开的淡墨洇出来要多久（毫秒），默认 1200

   点击正在写的字可以直接跳到写完。
   注意：必须通过本地服务器打开（见 README），直接双击 html 会读不到图片像素。
   ===================================================================== */
(function () {
  const loadImg = src => new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im); im.onerror = () => fail(new Error('读不到 ' + src));
    im.src = src;
  });
  const pixels = im => {
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    return x.getImageData(0, 0, c.width, c.height).data;
  };
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const frame = () => new Promise(r => requestAnimationFrame(r));
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // 按“时间值”把像素分桶（计数排序），每个桶里是同一时刻出现的像素
  function bucketize(time, mask, nBuckets) {
    const start = new Uint32Array(nBuckets + 1);
    let n = 0;
    for (let i = 0; i < time.length; i++) if (mask[i]) { start[time[i] + 1]++; n++; }
    for (let b = 1; b <= nBuckets; b++) start[b] += start[b - 1];
    const fill = start.slice(), order = new Uint32Array(n);
    for (let i = 0; i < time.length; i++) if (mask[i]) order[fill[time[i]]++] = i;
    return { start, order };
  }

  async function load(base) {
    const meta = await (await fetch(base + '.json')).json();
    const px = pixels(await loadImg(base + '.png'));
    const N = meta.w * meta.h;
    const t = new Uint16Array(N), a = new Uint8Array(N);
    for (let i = 0; i < N; i++) { t[i] = (px[i * 4] << 8) | px[i * 4 + 1]; a[i] = px[i * 4 + 2]; }
    const data = { meta, ink: { t, a, ...bucketize(t, a, 65536) } };
    if (meta.highlight) {
      const hp = pixels(await loadImg(base + '.hl.png'));
      const ht = new Uint8Array(N), ha = new Uint8Array(N), hb = new Uint8Array(N), any = new Uint8Array(N);
      for (let i = 0; i < N; i++) { ht[i] = hp[i * 4]; ha[i] = hp[i * 4 + 1]; hb[i] = hp[i * 4 + 2]; any[i] = ha[i] | hb[i]; }
      data.hl = { t: ht, a: ha, halo: hb, ...bucketize(ht, any, 256) };
    }
    return data;
  }

  function setup(el, meta) {
    if (el._layers) return el._layers;
    el.style.position = 'relative';
    const mk = (blend) => {
      const c = document.createElement('canvas');
      c.width = meta.w; c.height = meta.h;
      c.style.cssText = 'display:block;width:100%;height:auto;' + (blend ? 'position:absolute;inset:0;mix-blend-mode:multiply;' : 'position:absolute;inset:0;');
      return c;
    };
    // 顺序（从下到上）：占位、荧光笔（正片叠底）、晕开的淡墨、墨迹
    const spacer = mk(); spacer.style.position = 'relative'; spacer.style.visibility = 'hidden';
    const hl = mk(true), halo = mk(), ink = mk();
    el.append(spacer, hl, halo, ink);
    return el._layers = { hl, halo, ink };
  }

  async function play(el, opts = {}) {
    const d = el.dataset;
    const o = Object.assign({ speed: 22, ink: '#1b1b1a', highlight: true, hlSpeed: 16, pause: 500, bleed: 1200 },
      d.speed && { speed: +d.speed }, d.ink && { ink: d.ink }, d.hlColor && { hlColor: d.hlColor },
      d.highlight === 'false' && { highlight: false }, opts);
    const token = el._tok = (el._tok || 0) + 1;
    const live = () => el._tok === token;
    if (!el._data) el._data = await load(d.hand || opts.src);
    const { meta, ink, hl } = el._data;
    const L = setup(el, meta);
    let skip = false; el.onclick = () => skip = true;

    // ---------- 1. 墨迹 ----------
    const ictx = L.ink.getContext('2d'), iimg = ictx.createImageData(meta.w, meta.h), io = iimg.data;
    const [ir, ig, ib] = hex(o.ink);
    for (const L2 of [L.hl, L.halo]) L2.getContext('2d').clearRect(0, 0, meta.w, meta.h);
    ictx.putImageData(iimg, 0, 0);
    const perMs = o.speed * meta.unit * meta.scale / 1000;
    let k = 0, went = 0, last = performance.now();     // went：已经写了多远；HandWriting.rate 可以在写的时候随时改（加速 / 减速）
    while (k < ink.order.length) {
      const now = await frame(); if (!live()) return;
      went += (now - last) * perMs * (window.HandWriting.rate || 1); last = now;
      const reach = skip ? Infinity : went;
      while (k < ink.order.length && ink.t[ink.order[k]] <= reach) {
        const i = ink.order[k++], j = i * 4;
        io[j] = ir; io[j + 1] = ig; io[j + 2] = ib; io[j + 3] = ink.a[i];
      }
      ictx.putImageData(iimg, 0, 0);
    }
    if (o.onInk) o.onInk();                             // 墨迹写完了（荧光笔还没开始）
    if (!hl || !o.highlight) return;

    // ---------- 2. 荧光笔 + 晕开 ----------
    if (!skip) await wait(o.pause); if (!live()) return;
    const hctx = L.hl.getContext('2d'), himg = hctx.createImageData(meta.w, meta.h), ho = himg.data;
    const bctx = L.halo.getContext('2d'), bimg = bctx.createImageData(meta.w, meta.h), bo = bimg.data;
    const [hr, hg, hb] = hex(o.hlColor || meta.highlight.color);
    const hlPerMs = o.hlSpeed * meta.unit / 1000 / meta.highlight.length * 255;   // 每毫秒走多少个“桶”
    const opened = new Float64Array(256).fill(-1), settled = new Uint8Array(256);
    const HL_FADE = 140, HALO_DELAY = 120;
    let hwent = 0, hlast = performance.now();
    let done = false;
    while (!done) {
      const now = await frame(); if (!live()) return;
      hwent += (now - hlast) * hlPerMs * (window.HandWriting.rate || 1); hlast = now;
      const reach = skip ? 256 : hwent;
      done = true;
      for (let b = 0; b < 256; b++) {
        if (b > reach) { done = false; break; }
        if (opened[b] < 0) opened[b] = skip ? now - 1e6 : now;
        const age = now - opened[b];
        const fh = Math.min(1, age / HL_FADE);
        const fb = Math.min(1, Math.max(0, (age - HALO_DELAY) / o.bleed));
        if (fb < 1) done = false;
        if (settled[b]) continue;                    // 这一段已经画完，不用再算
        for (let q = hl.start[b]; q < hl.start[b + 1]; q++) {
          const i = hl.order[q], j = i * 4;
          ho[j] = hr; ho[j + 1] = hg; ho[j + 2] = hb; ho[j + 3] = hl.a[i] * fh;
          bo[j] = ir; bo[j + 1] = ig; bo[j + 2] = ib; bo[j + 3] = hl.halo[i] * (fb * (2 - fb));   // ease-out：先快后慢地洇开
        }
        if (fh === 1 && fb === 1) settled[b] = 1;
      }
      hctx.putImageData(himg, 0, 0); bctx.putImageData(bimg, 0, 0);
    }
  }

  function auto(selector = '.hand', opts = {}) {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { io.unobserve(e.target); play(e.target, opts); }
    }), { threshold: 0.35 });
    document.querySelectorAll(selector).forEach(el => io.observe(el));
  }

  window.HandWriting = { play, auto, load, rate: 1 };   // rate：播放倍速，1 = 原速
})();

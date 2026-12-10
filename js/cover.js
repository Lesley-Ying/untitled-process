/* =====================================================================
   cover.js — 首页：一句普通字体的话，被手写划掉、改写
   ---------------------------------------------------------------------
   需要：先引入 js/handwriting.js，再引入这个文件。
   HTML 里要有：
     <p class="cover-sentence"> … <a class="w" id="struck" href="#">an art piece</a>.</p>

   可以调的数字都在下面 CONFIG 里。
   ===================================================================== */
(function () {
  const CONFIG = {
    strike:    'assets/hand/cover-strike',     // 划线（处理过的照片，不带扩展名）
    rewrite:   'assets/hand/cover-something',  // 改写的词
    waitBefore: 1600,   // 页面打开后，等多久开始划（毫秒）
    waitBetween: 450,   // 划完到开始写 something 之间的停顿
    strikeSpeed: 18,    // 划线速度（越大越快）
    writeSpeed: 9,     // something 的书写速度
    strikeOver: 1.06,   // 划线比被划的字宽多少（1.06 = 宽 6%）
    rewriteSize: 0.62,  // something 的字母高度，相对于网页字号
    rewriteLift: 0.08,  // something 离被划的字有多高（相对于字号）
    paperDelay: 0,      // 开始写 something 以后，多久开始露出白纸（0 = 一开始写就出现，边写边出现）
    ink: '#2e2a27',     // 手写的墨色，和 cover.css 里文字的颜色保持一致
  };

  const sentence = document.querySelector('.cover-sentence');
  const target = document.getElementById('struck');
  if (!sentence || !target) return;

  // 把印刷的文字包进一个 span：墨迹质感只加在印刷字上，手写保持实心
  const text = document.createElement('span');
  text.className = 'cover-text';
  while (sentence.firstChild) text.appendChild(sentence.firstChild);
  sentence.appendChild(text);

  const getMeta = src => fetch(src + '.json').then(r => r.json());
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // 外层负责摆位置（绝对定位），里层交给 handwriting.js 去写
  function makeHand(src) {
    const el = document.createElement('div');
    el.className = 'cover-hand';
    const inner = document.createElement('div');
    inner.dataset.hand = src;
    el.appendChild(inner);
    el.inner = inner;
    sentence.appendChild(el);
    return el;
  }

  // 把一张手写图摆到“墨迹范围”刚好落在指定位置
  function place(el, meta, inkW, inkLeft, inkTop) {
    const [x0, y0, x1] = meta.bbox;
    const k = inkW / (x1 - x0);
    el.style.width = meta.w * k + 'px';
    el.style.left = inkLeft - x0 * k + 'px';
    el.style.top = inkTop - y0 * k + 'px';
    return k;
  }

  // 白纸背景层：一开始透明（页面是纯白），写完 something 之后慢慢显现
  const paper = document.createElement('div');
  paper.className = 'paper-layer';
  document.body.prepend(paper);
  // 纸的光影层：同一张纸叠在文字上面，让折痕的阴影从字上“穿过去”
  const light = document.createElement('div');
  light.className = 'paper-light';
  document.body.append(light);

  // 墨迹质感：边缘被纸纤维吃掉一点，墨色里有细小的颗粒（SVG 滤镜，CSS 里用 filter: url(#ink) 调用）
  document.body.insertAdjacentHTML('beforeend', `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <filter id="ink" x="-5%" y="-30%" width="110%" height="160%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="fiber"/>
        <feDisplacementMap in="SourceGraphic" in2="fiber" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="rough"/>
        <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="1" seed="9" result="grain"/>
        <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2.4 0 0 0 2.15" result="holes"/>
        <feComposite in="rough" in2="holes" operator="in"/>
      </filter>
    </svg>`);

  let strikeEl, rewriteEl, mStrike, mRewrite;

  function layout() {
    const box = sentence.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const fs = parseFloat(getComputedStyle(sentence).fontSize);
    const left = r.left - box.left, top = r.top - box.top;

    // 划线：比被划的词稍宽，竖直方向压在小写字母的中间
    const [sx0, sy0, sx1, sy1] = mStrike.bbox;
    const sw = r.width * CONFIG.strikeOver;
    const sk = sw / (sx1 - sx0);
    const strikeH = (sy1 - sy0) * sk;
    const midY = top + r.height * 0.58;
    place(strikeEl, mStrike, sw, left - (sw - r.width) / 2, midY - strikeH / 2);

    // something：字母高度跟着网页字号走，居中写在被划的词上方
    const [wx0, wy0, wx1, wy1] = mRewrite.bbox;
    const k = (CONFIG.rewriteSize * fs) / mRewrite.unit;
    const ww = (wx1 - wx0) * k, wh = (wy1 - wy0) * k;
    const baseline = wh * 0.7;                       // g 的下半部分会垂到下面一点
    place(rewriteEl, mRewrite, ww, left + (r.width - ww) / 2, top - baseline - CONFIG.rewriteLift * fs);
  }

  (async () => {
    [mStrike, mRewrite] = await Promise.all([getMeta(CONFIG.strike), getMeta(CONFIG.rewrite)]);
    strikeEl = makeHand(CONFIG.strike);
    rewriteEl = makeHand(CONFIG.rewrite);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    layout();
    dispatchEvent(new Event('cover:layout'));         // 告诉 home.js：手写的位置摆好了
    addEventListener('resize', () => { layout(); dispatchEvent(new Event('cover:layout')); });

    await wait(CONFIG.waitBefore);
    await HandWriting.play(strikeEl.inner, { speed: CONFIG.strikeSpeed, ink: CONFIG.ink });
    target.classList.add('is-struck');
    await wait(CONFIG.waitBetween);
    setTimeout(() => document.documentElement.classList.add('paper-on'), CONFIG.paperDelay);   // 开始写 something 的同时，白纸慢慢出现
    await HandWriting.play(rewriteEl.inner, { speed: CONFIG.writeSpeed, ink: CONFIG.ink });
    dispatchEvent(new Event('cover:done'));          // 告诉 home.js：首页那句话写完了（往下循环的那几份要跟着更新）
  })();
})();

/* =====================================================================
   print.js — 手写写完以后，慢慢换成印刷体（和首页 "I'm always wondering..." 一样的字）
   印刷体停一会儿，然后页面接着做它的动画
   用法：await HandPrint.swap(手写的元素, 放着文字的元素)
   文字写在 html 的 <div class="print-text">……</div> 里（每段用 <p>，划掉的用 <s>）
   ===================================================================== */
(function () {
  const CONFIG = {
    fade: 1800,         // 手写淡出、印刷体淡入用多久（毫秒，真实时间，不跟着速度条）
    hold: 5000,         // 印刷体停留多久，然后接着做动画
    font: '"Times New Roman", Times, serif',
    color: '#2e2a27',
    lineHeight: 1.45,
    grow: 1,            // 印刷体可以占的地方 = 手写占的地方 × grow（大于 1 字就更大，可以超出手写一点）
  };
  // 墨迹质感（和首页一样的 SVG 滤镜）；放文字的元素先藏起来
  document.head.insertAdjacentHTML('beforeend', `<style>
    .print-text { display: none; }
    .print { position: absolute; display: flex; align-items: center; mix-blend-mode: multiply; pointer-events: none; }
    .print > div { width: 100%; filter: url(#ink-print); }
    .print p { margin: 0 0 .45em; } .print p:last-child { margin-bottom: 0; }
  </style>`);
  document.addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('beforeend', `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <filter id="ink-print" x="-5%" y="-30%" width="110%" height="160%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="fiber"/>
        <feDisplacementMap in="SourceGraphic" in2="fiber" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="rough"/>
        <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="1" seed="9" result="grain"/>
        <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2.4 0 0 0 2.15" result="holes"/>
        <feComposite in="rough" in2="holes" operator="in"/>
      </filter>
    </svg>`));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  async function swap(hand, src, opts = {}) {
    const o = Object.assign({}, CONFIG, opts);
    if (!hand || !src || !src.textContent.trim()) return;         // 没写文字就跳过（直接接着做动画）
    const p = document.createElement('div');
    p.className = 'print';
    p.innerHTML = '<div></div>';
    if (src.querySelector('p')) {
      p.firstChild.innerHTML = src.innerHTML;                 // 用了 <p> 分段：照原样
    } else {
      // 直接粘进来的文字：保留里面的换行（去掉开头结尾多余的空行和缩进）
      p.firstChild.style.whiteSpace = 'pre-line';
      p.firstChild.innerHTML = src.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim().replace(/\n[ \t]+/g, '\n');
    }
    // 放在手写原来的位置、一样大
    const gw = hand.offsetWidth * o.grow, gh = hand.offsetHeight * o.grow;
    Object.assign(p.style, { left: hand.offsetLeft - (gw - hand.offsetWidth) / 2 + 'px', top: hand.offsetTop - (gh - hand.offsetHeight) / 2 + 'px', width: gw + 'px', height: gh + 'px',
      fontFamily: o.font, color: o.color, lineHeight: o.lineHeight, opacity: 0, transition: `opacity ${o.fade}ms ease` });
    hand.parentNode.appendChild(p);
    // 字号：在这块地方里放得下的最大的字
    let lo = 4, hi = 120;
    while (hi - lo > 0.5) {
      const m = (lo + hi) / 2;
      p.style.fontSize = m + 'px';
      (p.firstChild.scrollHeight <= p.clientHeight && p.firstChild.scrollWidth <= p.clientWidth) ? lo = m : hi = m;
    }
    p.style.fontSize = lo + 'px';
    hand.style.transition = `opacity ${o.fade}ms ease`;
    await frames();
    p.style.opacity = 1;                                          // 印刷体慢慢出来
    hand.style.opacity = 0;                                       // 手写慢慢淡掉
    await wait(o.fade + o.hold);
  }
  window.HandPrint = { swap, CONFIG };
})();

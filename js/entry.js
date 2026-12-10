/* =====================================================================
   entry.js — 词条页：一整张平整的纸，像折纸一样被折开
   第一次：右半边往左对折，翻开 → 右边出现第二个词条，中间留下一条竖折痕
   第二次：下半边往上对折，翻开 → 下面出现两个词条，留下一条横折痕
   一共 1 → 2 → 4
   ---------------------------------------------------------------------
   左上：打开的词条（entry.html#名字）
   右上：它 data-split 里的第一个
   左下：左上那个词条的下一个      右下：右上那个词条的下一个
   如果没有可以折出来的词条，那一格就是空白的纸
   纸上的链接 <a data-to="名字"> 点了会打开一张新的纸
   ===================================================================== */
(function () {
  const CONFIG = {
    firstDelay: 2200,   // 打开后，第一次折之前等多久（毫秒）
    nextDelay: 1600,    // 第一次折完、第二次折之前等多久
    fold: 1100,         // 翻起来盖过去用多久（要和 entry.css 里的 --fold 一致）
    hold: 400,          // 盖住以后停多久再翻开
  };
  const paper = document.getElementById('paper');
  const tpl = id => document.querySelector(`template[data-entry="${id}"]`);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const twoFrames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const splits = id => id && tpl(id) ? (tpl(id).dataset.split || '').split(',').map(x => x.trim()).filter(Boolean) : [];
  const used = new Set();
  const next = id => { const n = splits(id).find(x => tpl(x) && !used.has(x)); if (n) used.add(n); return n; };

  // 一块纸：x,y,w,h 是占整张纸的比例（0~1）
  function piece(x, y, w, h, cls = '') {
    const c = document.createElement('div');
    c.className = 'piece ' + cls;
    c.innerHTML = '<div class="face front"></div><div class="face back"></div>';
    place(c, x, y, w, h);
    return c;
  }
  function place(c, x, y, w, h) {
    Object.assign(c.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' });
    // 让纸的纹理和整张纸对齐，看起来是同一张纸
    c.querySelector('.front').style.backgroundPosition = `${-x * 100}vw ${-y * 100}vh`;
  }
  // 纸上的一个词条（slot 在这块纸里的位置：0 = 左半，1 = 右半）
  function slot(c, id, side = 0) {
    const s = document.createElement('div');
    s.className = 'slot';
    s.style.left = side ? '50%' : '0';
    if (id) {
      const t = tpl(id);
      s.dataset.id = id;
      s.innerHTML = '<div class="in"><h3></h3></div>';
      s.querySelector('h3').textContent = t.dataset.title || id;
      s.querySelector('.in').appendChild(t.content.cloneNode(true));
    }
    c.querySelector('.front').appendChild(s);
    return s;
  }
  function crease(c, cls) {
    const d = document.createElement('div');
    d.className = 'crease ' + cls;
    c.querySelector('.front').appendChild(d);
  }
  function write(slots) {
    const hands = slots.flatMap(s => [...s.querySelectorAll('.hand')]);
    if (!window.HandWriting || !hands.length) return wait(300);
    return Promise.all(hands.map(h => HandWriting.play(h)));
  }
  async function foldAndOpen(flap, makeCreases) {
    paper.appendChild(flap);
    await twoFrames();
    flap.classList.add('folded');                 // 翻起来，盖过去
    await wait(CONFIG.fold + CONFIG.hold);
    flap.classList.remove('blank');               // 盖住的时候，正面已经变成新的词条
    makeCreases();                                // 折过的地方，在翻开的同时就有了折痕
    flap.classList.remove('folded');              // 翻开
    await wait(CONFIG.fold);
  }

  (async () => {
    const A = decodeURIComponent(location.hash.slice(1)) || document.querySelector('template[data-entry]').dataset.entry;
    if (!tpl(A)) { paper.innerHTML = `<p class="missing">没有这个词条：${A}</p>`; return; }
    used.add(A);

    // 0. 一整张平整的纸，没有折痕
    const pA = piece(0, 0, 1, 1);
    const sA = slot(pA, A);
    paper.appendChild(pA);
    await write([sA]);
    await wait(CONFIG.firstDelay);

    // 1. 竖着对折：右半边往左翻
    const B = next(A);
    place(pA, 0, 0, .5, 1);                       // 左半边留在原地
    const pB = piece(.5, 0, .5, 1, 'flap-v blank');
    const sB = slot(pB, B);
    await foldAndOpen(pB, () => { crease(pA, 'right'); crease(pB, 'left'); });   // 留下竖的折痕
    await write([sB]);
    await wait(CONFIG.nextDelay);

    // 2. 横着对折：下半边往上翻（左右两半一起）
    const C = next(A), D = next(B);
    place(pA, 0, 0, .5, .5);
    place(pB, .5, 0, .5, .5);
    const pC = piece(0, .5, 1, .5, 'flap-h blank');
    const sC = slot(pC, C, 0), sD = slot(pC, D, 1);
    crease(pC, 'mid');                            // 这一半上已经有竖的折痕了
    await foldAndOpen(pC, () => { crease(pA, 'bottom'); crease(pB, 'bottom'); crease(pC, 'top'); });   // 留下横的折痕
    await write([sC, sD]);
  })();

  // 点纸上的链接：打开一张新的纸
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-to]');
    if (!a) return;
    e.preventDefault();
    location.hash = a.dataset.to;
  });
  addEventListener('hashchange', () => location.reload());
})();

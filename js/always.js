/* =====================================================================
   always.js — 正方形照片的矩阵
   change 永远在正中间，一直一闪一闪
   其他照片在别的格子里随机闪现：这里出现一个，那里消失一个，可以同时有好几个
   ===================================================================== */
(function () {
  const CONFIG = {
    folder: 'assets/always/',
    photos: ['st1', 'st2', 'st3', 'st4', 'st5', 'st6', 'st7', 'st8', 'n1', 'n2', 'n3', 'n4'],   // 闪现的照片（文件名，不写 .jpg）
    center: 'change',     // 永远在中间的那张
    ext: '.jpg',
    cols: 7, rows: 5,     // 矩阵几列、几行（都要是单数，才有正中间那一格）
    gap: 0.6,             // 格子之间的空隙（占屏幕高度的百分比）
    size: 0.9,            // 整个矩阵占屏幕高度的多少（0.9 = 90%）
    maxOn: 6,             // 同时最多亮着几张（不算中间的 change）
    every: [180, 650],    // 每隔多久（毫秒，随机）闪出来一张新的
    stay: [350, 2400],    // 一张亮多久（毫秒，随机）再消失
    centerOn: [500, 1400],  // change 每次亮多久（毫秒，随机）
    centerOff: [90, 380],   // change 每次暗多久（毫秒，随机）
  };
  const grid = document.querySelector('.grid');
  const rnd = ([a, b]) => a + Math.random() * (b - a);
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // ---------- 矩阵 ----------
  const { cols, rows } = CONFIG;
  grid.style.setProperty('--cols', cols);
  grid.style.setProperty('--rows', rows);
  grid.style.setProperty('--gap', CONFIG.gap + 'vh');
  grid.style.setProperty('--size', CONFIG.size * 100 + 'vh');
  const cells = [];
  for (let i = 0; i < cols * rows; i++) {
    const c = document.createElement('div');
    c.className = 'cell';
    grid.appendChild(c);
    cells.push(c);
  }
  const mid = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
  const img = name => { const im = new Image(); im.src = CONFIG.folder + name + CONFIG.ext; return im; };
  CONFIG.photos.forEach(img);                      // 先把照片都载进来，闪的时候不会慢

  // ---------- 中间：change 一直闪 ----------
  const centerImg = img(CONFIG.center);
  cells[mid].classList.add('center');
  cells[mid].appendChild(centerImg);
  (async function blink() {
    for (;;) {
      cells[mid].classList.add('on');  await wait(rnd(CONFIG.centerOn));
      cells[mid].classList.remove('on'); await wait(rnd(CONFIG.centerOff));
    }
  })();

  // ---------- 其他格子：随机闪现 ----------
  const showing = new Set();                       // 正在亮的照片（同一张不会同时出现在两个地方）
  function flash() {
    const free = cells.filter((c, i) => i !== mid && !c.classList.contains('on'));
    const photos = CONFIG.photos.filter(p => !showing.has(p));
    if (showing.size < CONFIG.maxOn && free.length && photos.length) {
      const cell = free[Math.floor(Math.random() * free.length)];
      const name = photos[Math.floor(Math.random() * photos.length)];
      cell.replaceChildren(img(name));
      cell.classList.add('on'); showing.add(name);
      setTimeout(() => { cell.classList.remove('on'); showing.delete(name); }, rnd(CONFIG.stay));
    }
    setTimeout(flash, rnd(CONFIG.every));
  }
  flash();
})();

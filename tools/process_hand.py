"""
手写照片 → 网页书写动画用的数据
==================================

不用任何 AI，只是图像处理：
  1. 去掉纸张颜色和光照不均
  2. 把墨迹（深色）和荧光笔（鲜艳的颜色）分开
  3. 自动分行；每一笔从左上起笔，沿着墨迹算出“笔走到这里用了多久”
  4. 荧光笔从左往右划过；被荧光笔晕开的那圈淡墨单独存起来，划过时再慢慢洇出来

用法（在项目根目录运行）：
  python3 tools/process_hand.py photos/entry01.jpg
  python3 tools/process_hand.py photos/*.jpg            # 一次处理很多张
  python3 tools/process_hand.py photos/*.jpg --width 1800
  python3 tools/process_hand.py photos/entry01.jpg --ruled   # 横线本的照片
  python3 tools/process_hand.py photos/cover-strike.jpg --despeckle 150   # 去掉照片里的灰尘点

每张照片输出到 assets/hand/：
  <名字>.png       墨迹：R,G = 书写顺序（16 位），B = 墨迹浓度
  <名字>.hl.png    荧光笔（有的话）：R = 划过的顺序，G = 荧光笔浓度，B = 晕开的淡墨
  <名字>.json      尺寸、字高、荧光笔颜色等

需要：pip install numpy scipy scikit-image pillow
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage as ndi
from skimage.graph import MCP_Geometric


def paper_region(rgb):
    """照片里纸的范围：最大的一块亮区域。桌面、书脊、纸边的阴影都排除在外。"""
    from skimage.filters import threshold_otsu
    lum = ndi.gaussian_filter(rgb.mean(2), 6)
    t = threshold_otsu(lum)
    bright = lum > t
    if lum[bright].mean() - lum[~bright].mean() < 0.3:   # 只是光照不均（一边亮一边暗），不是拍到了桌子
        return np.ones(lum.shape, np.float32)
    lab, n = ndi.label(bright)
    if n == 0: return np.ones(lum.shape, np.float32)
    big = np.argmax(ndi.sum(bright, lab, range(1, n + 1))) + 1
    region = ndi.binary_fill_holes(lab == big)
    if region.mean() > 0.97:                         # 整张都是纸：不用裁
        return np.ones(lum.shape, np.float32)
    region = ndi.binary_erosion(region, iterations=max(4, rgb.shape[1] // 120))
    return region.astype(np.float32)


def remove_ruled_lines(mask, strips=12):
    """横线本的格线：很细（≤4 像素），而且几乎横贯整页。笔画比它粗，或者没那么长。"""
    H, W = mask.shape
    thin = mask & ~ndi.binary_opening(mask, structure=np.ones((5, 1)))   # 竖直方向很薄的像素
    sw = W // strips
    segs = []                                       # 每个竖条里“几乎整行都是细线”的位置
    for k in range(strips):
        f = ndi.uniform_filter1d(thin[:, k * sw:(k + 1) * sw].mean(1), 3)
        rows = np.nonzero(f > 0.22)[0]
        segs.append([g.mean() for g in np.split(rows, np.nonzero(np.diff(rows) > 2)[0] + 1)] if len(rows) else [])
    # 把各个竖条里高度接近的片段连成一条线（中间可以断一两个竖条）；横跨一半以上的才算格线
    remove = np.zeros_like(mask)
    used = [set() for _ in range(strips)]
    for k0 in range(strips):
        for j, y in enumerate(segs[k0]):
            if j in used[k0]: continue
            chain, k, yy = [(k0, j, y)], k0, y
            while True:
                nxt = None
                for step in (1, 2, 3):
                    if k + step >= strips: break
                    cand = [(abs(y2 - yy), j2, y2) for j2, y2 in enumerate(segs[k + step]) if j2 not in used[k + step]]
                    if cand:
                        d, j2, y2 = min(cand)
                        if d <= 6 * step: nxt = (k + step, j2, y2); break
                if not nxt: break
                k, yy = nxt[0], nxt[2]; chain.append(nxt)
            if len(chain) >= strips // 2:
                for c in chain: used[c[0]].add(c[1])
                ks = np.array([c[0] for c in chain]) * sw + sw / 2
                a, b = np.polyfit(ks, [c[2] for c in chain], 1)
                for x0 in range(0, W, 8):           # 延伸到整页宽度，页边的残段一起去掉
                    yc = int(round(a * (x0 + 4) + b))
                    remove[max(0, yc - 5):max(0, yc + 6), x0:x0 + 8] = True
    mask = mask & ~(remove & thin)
    # 剩下的孤立细横线（格线残段）：又扁又细、没有一点笔画厚度的块
    lab, n = ndi.label(mask, structure=np.ones((3, 3)))
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        m = lab[sl] == i
        if h <= 12 and w > 4 * h and (m & thin[sl]).sum() > 0.75 * m.sum():
            mask[sl][m] = False
    return mask


def process(src, out_dir, target_w=1600, debug=False, ruled=False, despeckle=0, arrows_last=False, lines_last=False):
    name = os.path.splitext(os.path.basename(src))[0]
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")   # 按手机拍照时的方向转正
    im = im.resize((target_w, round(im.height * target_w / im.width)), Image.LANCZOS)
    rgb = np.asarray(im, dtype=np.float32) / 255

    # ---------- 1. 每个颜色通道除以背景，去掉纸色和阴影 ----------
    #    只用“像纸的”像素（不鲜艳、不太暗）来估计纸色，荧光笔和墨迹都不算
    mx, mn = rgb.max(2), rgb.min(2)
    lum = rgb.mean(2)
    paper = ((mx - mn) / np.maximum(mx, 1e-3) < 0.25) & (lum > np.percentile(lum, 30))
    B = 24                                           # 分块估计
    hb, wb = rgb.shape[0] // B + 1, rgb.shape[1] // B + 1
    pad = np.zeros((hb * B, wb * B, 3), np.float32); pad[:rgb.shape[0], :rgb.shape[1]] = rgb
    pm = np.zeros((hb * B, wb * B), np.float32); pm[:rgb.shape[0], :rgb.shape[1]] = paper
    cnt = pm.reshape(hb, B, wb, B).sum((1, 3))
    sums = (pad * pm[..., None]).reshape(hb, B, wb, B, 3).sum((1, 3))
    good = cnt > B * B * 0.2
    blk = np.where(good[..., None], sums / np.maximum(cnt, 1)[..., None], 0)
    _, (iy, ix) = ndi.distance_transform_edt(~good, return_indices=True)
    blk = blk[iy, ix]                                # 没有纸的块用最近的纸块补
    blk = np.stack([ndi.median_filter(blk[..., c], size=5) for c in range(3)], -1)
    blk = np.stack([ndi.gaussian_filter(blk[..., c], 1.5) for c in range(3)], -1)
    bg = ndi.zoom(blk, (B, B, 1), order=1)[:rgb.shape[0], :rgb.shape[1]]
    norm = np.clip(rgb / np.maximum(bg, 1e-3), 0, 1.2)

    V = norm.max(2)                              # 亮度：荧光笔很亮，墨迹很暗
    S = (norm.max(2) - norm.min(2)) / np.maximum(norm.max(2), 1e-3)   # 饱和度：荧光笔很鲜艳

    # ---------- 2. 墨迹（只在纸面范围内找） ----------
    ink = np.clip((0.86 - V) / 0.30, 0, 1)
    ink *= paper_region(rgb)
    unit_guess = target_w / 60

    # ---------- 3. 荧光笔 ----------
    hl_raw = np.clip((S - 0.12) / 0.35, 0, 1) * (V > 0.45)
    hl_mask = ndi.binary_opening(hl_raw > 0.3, iterations=2)
    # 把荧光笔下面被墨迹挡住的地方补上
    close_r = max(3, int(unit_guess * 0.25))
    hl_mask = ndi.binary_closing(hl_mask, structure=np.ones((close_r, close_r)), iterations=2)
    hl_mask = ndi.binary_fill_holes(hl_mask)
    lab_h, nh = ndi.label(hl_mask)
    if nh:
        sizes = ndi.sum(hl_mask, lab_h, range(1, nh + 1))
        keep = np.zeros(nh + 1, bool); keep[1:] = sizes > (unit_guess * 1.5) ** 2
        hl_mask = keep[lab_h]
    has_hl = hl_mask.sum() > 0
    hl_alpha = np.zeros_like(ink)
    halo = np.zeros_like(ink)
    hl_color = [255, 230, 80]
    if has_hl:
        hl_alpha = ndi.grey_closing(hl_raw, size=(close_r * 2, close_r * 2))
        hl_alpha = ndi.gaussian_filter(np.where(hl_mask, np.maximum(hl_alpha, 0.55), 0), 1.2)
        clean = hl_mask & (ink < 0.05)
        c = np.median(norm[clean], axis=0) if clean.sum() > 50 else np.array([1, .9, .3])
        hl_color = [int(min(255, v * 255)) for v in c]
        # 荧光笔区域里：浓的墨 = 原本写的字；淡的那圈 = 被荧光笔晕开的
        zone = ndi.binary_dilation(hl_mask, iterations=3)
        core = np.clip((ink - 0.35) / 0.65, 0, 1)
        halo = np.where(zone, np.clip(ink - core, 0, 1), 0)
        ink = np.where(zone, core, ink)

    # ---------- 4. 墨迹连通块 + 去噪 ----------
    mask = ink > 0.35
    if ruled:
        mask = remove_ruled_lines(mask)
        ink = np.where(ndi.binary_dilation(mask, iterations=1), ink, 0)
    lab, n = ndi.label(mask, structure=np.ones((3, 3)))
    sizes = ndi.sum(mask, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool); keep[1:] = sizes >= (unit_guess * 0.12) ** 2
    strong = np.asarray(ndi.maximum(ink, lab, range(1, n + 1))) if n else np.zeros(0)
    keep[1:] &= strong > 0.8                         # 真的墨迹总有很黑的地方；阴影里的灰色噪点没有
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    keep[edge] = False                               # 碰到照片边缘的暗块（阴影、暗角）不算墨迹
    if despeckle:                                    # 小于这个面积（像素）的墨点当灰尘去掉
        keep[1:] &= sizes >= despeckle
    mask = keep[lab]
    lab, n = ndi.label(mask, structure=np.ones((3, 3)))
    alpha = np.where(ndi.binary_dilation(mask, iterations=2), ink, 0)

    # ---------- 5. 分行 ----------
    comps = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        ys, xs = np.nonzero(lab[sl] == i)
        ys = ys + sl[0].start; xs = xs + sl[1].start
        comps.append(dict(id=i, sl=sl, y=np.median(ys), x0=xs.min(), x1=xs.max(), area=len(xs), top=ys.min(), bot=ys.max(), ys=ys, xs=xs))
    if not comps:
        print(f'  {name}: 没找到墨迹，跳过'); return
    med_area = np.median([c['area'] for c in comps])
    big_h = float(np.median([c['bot'] - c['top'] for c in comps if c['area'] >= med_area]))
    small_area = (big_h * 0.45) ** 2
    for c in comps:
        w, h = c['x1'] - c['x0'] + 1, c['bot'] - c['top'] + 1
        c['under'] = w > 5 * h and h < big_h * 0.5 and w > big_h * 3          # 下划线、长横线（又长又扁；you、ma 这种扁的字不算）
        if lines_last and w > 5 * h and h < big_h * 0.8 and w > big_h * 3:    # 加了 --underlines-last：稍微歪一点、粗一点的下划线也算
            c['under'] = True
        c['big'] = not c['under'] and (c['area'] >= small_area or h >= big_h * 0.7)   # 字母（细高的 l、I、Y 也算）
    bigs = [c for c in comps if c['big']]

    # 离所有字都很远的小点（纸上的灰尘、脏点）去掉：不然会把图撑大，字就显得小
    def gap(c, d):
        dx = max(0, d['x0'] - c['x1'], c['x0'] - d['x1'])
        dy = max(0, d['top'] - c['bot'], c['top'] - d['bot'])
        return max(dx, dy)
    lonely = [c for c in comps if c['area'] < small_area * 6 and all(gap(c, d) > big_h * 2.5 for d in comps if d is not c)]
    for c in lonely:
        sl = c['sl']; mask[sl][lab[sl] == c['id']] = False
    if lonely:
        comps = [c for c in comps if c not in lonely]
        bigs = [c for c in bigs if c not in lonely]
        alpha = np.where(ndi.binary_dilation(mask, iterations=2), ink, 0)

    # ---------- 5. 分行：从左往右顺着每一行接下去（行写歪了、往上飘也能跟上） ----------
    # 把每个字只往左右两边抹开：同一行里挨着的字连成一条，上下两行不会连在一起
    #（行写歪了、往上飘，抹出来的这一条也跟着歪）
    smear = np.zeros(mask.shape, bool)
    for c in bigs:                                   # 只用字身那一段（p、y、g 往下伸的尾巴会碰到下一行，不算）
        sl = c['sl']; m = lab[sl] == c['id']
        yy = np.arange(sl[0].start, sl[0].stop)[:, None]
        smear[sl] |= m & (np.abs(yy - c['y']) < big_h * 0.4)
    smear = ndi.binary_dilation(smear, structure=np.ones((1, int(big_h * 1.5) | 1)))
    rows, nrow = ndi.label(smear)
    by = {}
    for c in bigs:
        sl = c['sl']; r = rows[sl][lab[sl] == c['id']]; r = r[r > 0]
        by.setdefault(int(np.bincount(r).argmax()) if len(r) else -c['id'], []).append(c)
    frags = [sorted(g, key=lambda c: c['x0']) for g in by.values()]   # 每一段：一行里连着的几个词

    # 再把一段一段从左往右接成整行：前一段结尾的高度和这一段开头的高度对得上，就是同一行
    end_y = lambda f: float(np.mean([c['y'] for c in sorted(f, key=lambda c: c['x1'])[-3:]]))
    start_y = lambda f: float(np.mean([c['y'] for c in f[:3]]))
    def reach_y(L, x):                               # 顺着这一行的走向（往上飘、往下掉）延伸到 x 处的高度
        pts = sorted(L, key=lambda c: c['x1'])[-6:]
        if len(pts) >= 3 and pts[-1]['x0'] - pts[0]['x0'] > big_h * 3:
            k, b = np.polyfit([c['x0'] for c in pts], [c['y'] for c in pts], 1)
            k = float(np.clip(k, -0.12, 0.12))
            mx, my = np.mean([c['x0'] for c in pts]), np.mean([c['y'] for c in pts])
            return float(my + k * (x - mx))
        return end_y(L)
    lines = []
    for f in sorted(frags, key=lambda f: f[0]['x0']):
        x0 = f[0]['x0']; best, bd = None, None
        for L in lines:
            xend = max(c['x1'] for c in L[0])
            if x0 < xend - big_h: continue           # 要在这一行已经写到的地方的右边
            dy = abs(start_y(f) - reach_y(L[0], x0))
            if dy < big_h * 1.0:
                score = dy + 0.1 * (x0 - xend)
                if bd is None or score < bd: best, bd = L, score
        if best is None: lines.append([list(f)])
        else: best[0] = sorted(best[0] + f, key=lambda c: c['x0'])

    def predict(L, x):                               # 这一行在 x 处的高度（顺着它的走向）
        pts = L[0]
        near = sorted(pts, key=lambda m: abs(m['x0'] - x))[:6]
        if len(near) >= 3 and max(m['x0'] for m in near) - min(m['x0'] for m in near) > big_h * 2:
            k, b = np.polyfit([m['x0'] for m in near], [m['y'] for m in near], 1)
            return float(k * x + b)
        return float(np.mean([m['y'] for m in near]))
    # 只有一两个字的一小截（比如隔得比较远的一个词）：并回高度对得上的那一行
    for L in sorted([L for L in lines if len(L[0]) < 5], key=lambda L: len(L[0])):
        fx0, fx1 = min(c['x0'] for c in L[0]), max(c['x1'] for c in L[0])
        free = lambda M: not any(c['x1'] - c['x0'] < big_h * 4 and min(c['x1'], fx1) - max(c['x0'], fx0) > 0.3 * min(c['x1'] - c['x0'] + 1, fx1 - fx0 + 1) for c in M[0])
        others = [M for M in lines if M is not L and len(M[0]) >= 5 and free(M)]   # 那一行在这个位置得是空着的
        if not others: continue
        x, y = L[0][0]['x0'], float(np.mean([c['y'] for c in L[0]]))
        M = min(others, key=lambda M: abs(y - predict(M, x)))
        if abs(y - predict(M, x)) < big_h * 1.2:
            M[0] = sorted(M[0] + L[0], key=lambda c: c['x0']); L[0] = []
    lines = [L for L in lines if L[0]]
    # 高度几乎一样的两行，其实是同一行被拆开了：合起来
    merged = True
    while merged:
        merged = False
        for i in range(len(lines)):
            for j in range(i + 1, len(lines)):
                yi = np.mean([c['y'] for c in lines[i][0]]); yj = np.mean([c['y'] for c in lines[j][0]])
                if abs(yi - yj) < big_h * 0.7:
                    lines[i][0] = sorted(lines[i][0] + lines[j][0], key=lambda c: c['x0'])
                    del lines[j]; merged = True; break
            if merged: break
    lines.sort(key=lambda L: np.mean([m['y'] for m in L[0]]))     # 从上到下
    for k, L in enumerate(lines):
        for m in L[0]: m['line'] = k
    centers = [np.mean([m['y'] for m in L[0]]) for L in lines] or [comps[0]['y']]

    # ---------- 6. 书写顺序：逐行从左到右；i 的点、撇号、标点排在旁边那一笔之后 ----------
    # 一个字从哪里起笔：看字身和上半部分最左边的位置（p、y、g 往左甩的下半笔不算）
    for c in comps:
        upper = c['ys'] <= c['y'] + big_h * 0.3
        c['kx'] = float(c['xs'][upper].min()) if upper.any() else float(c['x0'])
    for c in comps:
        if c['big']:
            c['key'] = (c['line'], c['kx'], 0)
        elif c['under']:                             # 下划线：等上面那一行写完再划
            above = [b for b in bigs if b['x1'] > c['x0'] and b['x0'] < c['x1'] and b['y'] < c['y'] and c['y'] - b['y'] < big_h * 1.5]
            c['line'] = max(above, key=lambda b: b['y'])['line'] if above else int(np.argmin([abs(c['y'] - m) for m in centers]))
            c['key'] = (c['line'], 1e9, c['x0'])
        else:
            # 先看它在哪一行：按这一行在这个位置的高度（行会往上飘、往下掉），离哪行最近就是哪行
            cx, cy = (c['x0'] + c['x1']) / 2, (c['top'] + c['bot']) / 2
            def line_y(L):
                near = sorted(L[0], key=lambda b: abs((b['x0'] + b['x1']) / 2 - cx))[:4]
                return float(np.mean([b['y'] for b in near]))
            k = int(np.argmin([abs(cy - line_y(L)) for L in lines])) if lines else 0
            c['line'] = k
            # 正下方同一行有字（i 的点、撇号）：写到那个字的时候点上；否则（逗号、句号、引号）按自己的位置写
            below = [b for b in (lines[k][0] if lines else []) if b['x0'] - 4 <= cx <= b['x1'] + 4 and c['bot'] < b['y']]
            if below:
                host = min(below, key=lambda b: b['top'] - c['bot'])
                c['key'] = (k, host['kx'], 1); c['dot'] = host
            else:
                c['key'] = (k, c['kx'], 0)
    if lines_last:                                   # 下划线：所有字写完以后再划（从上到下）
        for c in comps:
            if c['under']: c['key'] = (2e9, c['top'], c['x0'])
    if arrows_last:                                  # 箭头、连线（又长又稀疏的一笔）：所有字写完以后再画
        for c in comps:
            bw, bh = c['x1'] - c['x0'] + 1, c['bot'] - c['top'] + 1
            if (bw > big_h * 4 or bh > big_h * 2.5) and c['area'] / (bw * bh) < 0.12:
                c['key'] = (1e9, c['top'], c['x0'])
    comps.sort(key=lambda c: c['key'])

    # ---------- 7. 沿着墨迹的“笔程”（测地距离） ----------
    dist = np.zeros(mask.shape, np.float32)
    t, prev = 0.0, None
    for c in comps:
        if 'dot' in c: continue                      # i 的点之后单独处理
        sl = c['sl']; m = lab[sl] == c['id']
        ys, xs = np.nonzero(m)
        s = np.argmin(xs + 0.6 * (ys - ys.min()))
        d, _ = MCP_Geometric(np.where(m, 1.0, np.inf)).find_costs([(ys[s], xs[s])])
        if prev is not None:
            t += big_h * 4 if c['line'] != prev['line'] else big_h * 0.6
        dist[sl][m] = t + d[m]
        t += d[m].max(); prev = c
    # i 的点：笔写到它正下方那一竖的时候，马上点上去，而不是等整个词写完
    for c in comps:
        if 'dot' not in c: continue
        h = c['dot']; hs = h['sl']; hm = lab[hs] == h['id']
        hy, hx = np.nonzero(hm); hx = hx + hs[1].start
        cx = (c['x0'] + c['x1']) / 2
        band = np.abs(hx - cx) < max(3, big_h * 0.25)
        if not band.any(): band = np.abs(hx - cx) <= np.abs(hx - cx).min() + 2
        hd = dist[hs][hm]
        at = float(np.percentile(hd[band], 70)) + big_h * 0.3
        sl = c['sl']; m = lab[sl] == c['id']
        ys, xs = np.nonzero(m)
        d, _ = MCP_Geometric(np.where(m, 1.0, np.inf)).find_costs([(ys[np.argmin(ys)], xs[np.argmin(ys)])])
        dist[sl][m] = at + d[m]
    _, (iy, ix) = ndi.distance_transform_edt(~mask, return_indices=True)
    dist = np.where(mask, dist, dist[iy, ix])

    # ---------- 8. 荧光笔的顺序：每一道从左往右划 ----------
    hl_t = np.zeros_like(dist); hl_len = 0.0
    if has_hl:
        lab_h, nh = ndi.label(hl_mask)
        hs = []
        for i, sl in enumerate(ndi.find_objects(lab_h), 1):
            ys, xs = np.nonzero(lab_h[sl] == i)
            hs.append((int(np.argmin([abs(np.median(ys) + sl[0].start - m) for m in centers])), xs.min() + sl[1].start, i, sl))
        hs.sort()
        tt = 0.0
        for _, x0, i, sl in hs:
            m = lab_h[sl] == i
            xx = np.broadcast_to(np.arange(sl[1].start, sl[1].stop)[None, :], m.shape)
            hl_t[sl][m] = tt + (xx[m] - x0)
            tt += (xx[m] - x0).max() + big_h * 3
        hl_len = tt
        anyhl = (hl_alpha > 0.02) | (halo > 0.02)
        _, (iy, ix) = ndi.distance_transform_edt(~hl_mask, return_indices=True)
        hl_t = np.where(hl_mask, hl_t, hl_t[iy, ix]) * anyhl

    # ---------- 9. 裁切、编码、保存 ----------
    vis = (alpha > 0.05) | (hl_alpha > 0.05)
    ys, xs = np.nonzero(vis)
    pad = int(big_h * 0.6)
    y0, y1 = max(0, ys.min() - pad), min(mask.shape[0], ys.max() + pad)
    x0, x1 = max(0, xs.min() - pad), min(mask.shape[1], xs.max() + pad)
    crop = lambda a: a[y0:y1, x0:x1]
    dist, alpha, hl_t, hl_alpha, halo = map(crop, (dist, alpha, hl_t, hl_alpha, halo))

    os.makedirs(out_dir, exist_ok=True)
    scale = 65535 / max(1.0, float(dist.max()))
    q = np.round(dist * scale).astype(np.uint32)
    out = np.zeros(dist.shape + (4,), np.uint8)
    out[..., 0] = q >> 8; out[..., 1] = q & 255
    out[..., 2] = np.round(alpha * 255); out[..., 3] = 255
    Image.fromarray(out, 'RGBA').save(os.path.join(out_dir, name + '.png'), optimize=True)

    iy_, ix_ = np.nonzero(alpha > 0.2)               # 墨迹在图里的范围，排版对齐用
    meta = dict(w=int(out.shape[1]), h=int(out.shape[0]), unit=big_h, scale=scale,
                length=float(dist.max()), lines=len(centers),
                bbox=[int(ix_.min()), int(iy_.min()), int(ix_.max()), int(iy_.max())])
    if has_hl:
        hq = np.round(hl_t / max(1.0, hl_len) * 255)
        o2 = np.zeros(dist.shape + (4,), np.uint8)
        o2[..., 0] = hq; o2[..., 1] = np.round(np.clip(hl_alpha, 0, 1) * 255)
        o2[..., 2] = np.round(np.clip(halo, 0, 1) * 255); o2[..., 3] = 255
        Image.fromarray(o2, 'RGBA').save(os.path.join(out_dir, name + '.hl.png'), optimize=True)
        meta['highlight'] = dict(color='#%02x%02x%02x' % tuple(hl_color), length=hl_len)
    json.dump(meta, open(os.path.join(out_dir, name + '.json'), 'w'))
    print(f'  {name}: {meta["w"]}×{meta["h"]}，{len(centers)} 行' + ('，有荧光笔' if has_hl else ''))

    if debug:  # 检查用：颜色从蓝到红 = 书写先后
        dbg = np.full(dist.shape + (3,), 255, np.uint8)
        hue = dist / max(1, dist.max())
        on = alpha > 0.2
        dbg[on, 0] = (255 * hue[on]).astype(np.uint8); dbg[on, 1] = 0; dbg[on, 2] = (255 * (1 - hue[on])).astype(np.uint8)
        dbg[(hl_alpha > 0.3) & ~on] = (255, 236, 140)
        Image.fromarray(dbg).save(os.path.join(out_dir, name + '_debug.png'))


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description='手写照片 → 书写动画数据')
    ap.add_argument('photos', nargs='+')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'assets', 'hand'))
    ap.add_argument('--width', type=int, default=1600, help='处理宽度（像素），越大越清晰，文件也越大')
    ap.add_argument('--debug', action='store_true', help='额外输出一张顺序检查图')
    ap.add_argument('--despeckle', type=int, default=0, help='去掉小于这个面积（像素）的小黑点，比如 150；照片里有灰尘时用')
    ap.add_argument('--underlines-last', action='store_true', help='下划线等所有字写完再划（只对这次处理的照片有效）')
    ap.add_argument('--arrows-last', action='store_true', help='箭头、连线等所有字写完再画（只对这次处理的照片有效）')
    ap.add_argument('--ruled', action='store_true', help='横线本：去掉纸上印的格线（临时用，白纸不需要）')
    a = ap.parse_args()
    for p in a.photos:
        process(p, os.path.normpath(a.out), a.width, a.debug, a.ruled, a.despeckle, a.arrows_last, a.underlines_last)

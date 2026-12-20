// Pick which remaining blocks go side by side in a hole that is `room` wide
// (each block takes width + GAP). Best = fills the most width; ties go to the
// set with MORE blocks when tieMore, then to the lowest ranks.
function _masonryBestFill(cand, W, rank, room, GAP, tieMore) {
  const items = cand.filter(i => W[i] + GAP <= room).sort((a, b) => rank[a] - rank[b]);
  const w = items.map(i => W[i] + GAP);
  const suffix = new Array(items.length + 1).fill(0);
  for (let k = items.length - 1; k >= 0; k--) suffix[k] = suffix[k + 1] + w[k];
  let best = [], bestW = 0;
  const cur = [];
  // DFS visits sets in rank-lexicographic order, so a strict improvement
  // test keeps the earliest set among equals.
  (function dfs(k, used) {
    if (used > bestW || (tieMore && used === bestW && cur.length > best.length)) {
      bestW = used; best = cur.slice();
    }
    for (let j = k; j < items.length; j++) {
      if (used + suffix[j] < bestW) return;            // can't reach best anymore
      if (used + w[j] > room) continue;
      cur.push(items[j]);
      dfs(j + 1, used + w[j]);
      cur.pop();
    }
  })(0, 0);
  return best;
}

// Skyline packer. Always fills the LOWEST open stretch first, with the
// remaining blocks that cover the most of its width. Every block occupies
// (width + GAP) so gaps fall out of the arithmetic; the container is treated
// as (containerW + GAP) wide. The only empty space left under the skyline is
// a stretch nothing fits in, which gets raised; `waste` sums that area.
function _masonrySkylinePack(W, H, containerW, GAP, lookahead) {
  const rank = [...W.keys()];   // list order
  const n = W.length;
  const pos = new Array(n);
  const Wd = W.slice();          // final widths (rows may be stretched)
  const stretched = new Array(n).fill(false);
  let waste = 0;
  let sky = [{ x: 0, w: containerW + GAP, y: 0 }];   // { x, w, y = first free top }
  const merge = () => {
    const out = [];
    for (const seg of sky) {
      const last = out[out.length - 1];
      if (last && last.y === seg.y) last.w += seg.w;
      else out.push({ ...seg });
    }
    sky = out;
  };
  // Set the skyline to height y over [x0, x1)
  const carve = (x0, x1, y) => {
    const out = [];
    for (const sg of sky) {
      const a = sg.x, b = sg.x + sg.w;
      if (b <= x0 || a >= x1) { out.push(sg); continue; }
      if (a < x0) out.push({ x: a, w: x0 - a, y: sg.y });
      if (b > x1) out.push({ x: x1, w: b - x1, y: sg.y });
    }
    out.push({ x: x0, w: x1 - x0, y });
    out.sort((p, q) => p.x - q.x);
    sky = out;
    merge();
  };
  // Skyline height is exactly y everywhere over [x0, x1)?
  const flatAt = (x0, x1, y) => sky.every(sg => sg.x + sg.w <= x0 || sg.x >= x1 || sg.y === y);
  const placedList = [];
  let remaining = [...Array(n).keys()];
  let guard = 0;
  while (remaining.length > 0 && guard++ < 10000) {
    let si = 0;                                        // lowest, leftmost on ties
    for (let k = 1; k < sky.length; k++) if (sky[k].y < sky[si].y) si = k;
    const seg = sky[si];
    // Only the next `lookahead` lists (in list order) may be used, and the
    // earliest unplaced list must go in if it fits, so lists keep their order
    // and a later list can only move up by fewer than `lookahead` places.
    const win = remaining.slice(0, lookahead);
    const first = win[0];
    let pick;
    if (W[first] + GAP <= seg.w) {
      pick = [first, ..._masonryBestFill(win.slice(1), W, rank, seg.w - (W[first] + GAP), GAP, true)];
    } else {
      pick = _masonryBestFill(win.slice(1), W, rank, seg.w, GAP, true);
    }
    if (pick.length === 0) {
      // Nothing fits this hole. If it is the end of a row (blocks placed at
      // this same top, side by side up to the hole, nothing on them yet),
      // widen that row into the hole instead of leaving it empty.
      const chain = [];
      let edge = seg.x;
      for (;;) {
        const j = placedList.find(q => pos[q].top === seg.y && pos[q].x + Wd[q] + GAP === edge);
        if (j === undefined) break;
        chain.unshift(j);
        edge = pos[j].x;
      }
      if (chain.length && !chain.some(j => stretched[j]) &&
          chain.every(j => flatAt(pos[j].x, pos[j].x + Wd[j] + GAP, seg.y + H[j] + GAP))) {
        const sumW = chain.reduce((t, j) => t + Wd[j], 0);
        const per = Math.floor(Math.min(seg.w, sumW * MASONRY_MAX_STRETCH) / chain.length);
        if (per >= 1) {
          let x = edge;
          for (const j of chain) {
            pos[j].x = x;
            Wd[j] += per;
            stretched[j] = true;
            carve(x, x + Wd[j] + GAP, seg.y + H[j] + GAP);
            x += Wd[j] + GAP;
          }
          const holeEnd = seg.x + seg.w;
          if (x < holeEnd) carve(x, holeEnd, seg.y);
          continue;
        }
      }
      const l = sky[si - 1], r = sky[si + 1];
      const ny = Math.min(l ? l.y : Infinity, r ? r.y : Infinity);
      if (isFinite(ny)) {                              // unfillable: raise to lower neighbour
        waste += seg.w * (ny - seg.y);
        seg.y = ny;
        merge();
        continue;
      }
      pick.push(remaining[0]);                         // can't happen (blocks are clamped)
    }
    pick.sort((a, b) => rank[a] - rank[b]);
    let x = seg.x;
    const newSegs = [];
    for (const i of pick) {
      pos[i] = { x, top: seg.y };
      placedList.push(i);
      newSegs.push({ x, w: W[i] + GAP, y: seg.y + H[i] + GAP });
      x += W[i] + GAP;
    }
    if (x - seg.x < seg.w) newSegs.push({ x, w: seg.w - (x - seg.x), y: seg.y });
    sky.splice(si, 1, ...newSegs);
    merge();
    remaining = remaining.filter(i => !pick.includes(i));
  }
  const height = Math.max(0, ...pos.map((p, i) => p.top + H[i]));
  return { pos, waste, height, widths: Wd };
}

// Pack strictly in list order first; allow a small lookahead (a list may
// move up a place or two to fill a hole) only when it leaves clearly less
// empty space between blocks.
const MASONRY_MAX_LOOKAHEAD = 3;
const MASONRY_MAX_STRETCH = 0.35;   // a row's lists may grow by up to 35% in total to close a gap
function _masonryPackBest(W, H, containerW, GAP) {
  let best = null;
  for (let la = 1; la <= MASONRY_MAX_LOOKAHEAD; la++) {
    const r = _masonrySkylinePack(W, H, containerW, GAP, la);
    // Needs to save at least 10% of the waste to justify extra reordering
    if (!best || r.waste < best.waste * 0.9) best = r;
  }
  return best;
}

// Width for a placed block. Stretched blocks get an explicit width and a
// full-width table so the extra room spreads across the columns.
function _masonrySetWidth(block, w, stretched) {
  if (stretched) { block.style.width = w + 'px'; block.classList.add('masonry-stretched'); }
  else block.classList.remove('masonry-stretched');
}

// Cache: last known positions// Cache: last known positions keyed by "{containerW}:{lid0},{lid1},...".
// Lets masonryLayout skip the destructive measure/reset phase when block
// count and container width are unchanged (e.g. after a dot click).
let _masonryCache = null;

function masonryLayout() {
  const grid = document.getElementById('lists-grid');
  if (!grid) return;

  const resetBlocks = (blks) => {
    blks.forEach(b => {
      b.style.position = '';
      b.style.left = '';
      b.style.top = '';
      b.style.width = '';
      b.classList.remove('masonry-stretched');
    });
  };

  if (window.innerWidth <= 600) {
    grid.classList.remove('masonry-active');
    grid.style.height = '';
    resetBlocks(Array.from(grid.querySelectorAll('.list-block')));
    _masonryCache = null;
    return;
  }

  const GAP = 16;
  const blocks = Array.from(grid.querySelectorAll('.list-block'));

  // Fast path: renderLists() already re-applied these positions synchronously,
  // so there is nothing left to do. Returning here also avoids the destructive
  // resetBlocks + masonry-active toggle that causes the blink.
  if (_masonryCache && _masonryCache.containerW === grid.offsetWidth) {
    if (masonryKey() === _masonryCache.key) return;
  }
  if (blocks.length === 0) return;

  // Measure natural sizes with no masonry interference
  grid.classList.remove('masonry-active');
  resetBlocks(blocks);
  grid.offsetHeight;

  const containerW = grid.offsetWidth;

  // Clamp blocks that are wider than the container
  blocks.forEach(b => {
    if (b.offsetWidth > containerW) b.style.width = containerW + 'px';
  });
  grid.offsetHeight;

  const naturalW = blocks.map(b => Math.round(b.offsetWidth));
  const naturalH = blocks.map(b => Math.round(b.offsetHeight));
  const natW0    = naturalW.slice();

  const blockX   = new Array(blocks.length);
  const blockTop = new Array(blocks.length);
  const placed   = new Array(blocks.length);

  grid.classList.add('masonry-active');

  // Skyline best-fit packing (order-independent).
  // Always fill the LOWEST open stretch of the skyline first, with the
  // combination of remaining blocks that covers the most of its width.
  // This keeps the top rows as full as possible (no holes left to shave a few
  // pixels off the total height) and is stable across role-picker changes.
  const packed = _masonryPackBest(naturalW, naturalH, containerW, GAP);
  const pos = packed.pos;
  const finalW = packed.widths;
  for (let i = 0; i < blocks.length; i++) {
    blockX[i]   = pos[i].x;
    blockTop[i] = pos[i].top;
    placed[i]   = { x0: pos[i].x, x1: pos[i].x + finalW[i], bottom: pos[i].top + naturalH[i] };
  }

  for (let i = 0; i < blocks.length; i++) naturalW[i] = finalW[i];

  // Pass 4: horizontal centering nudge
  // For each block, find the free space on left and right within its horizontal band.
  // Nudge x so both gaps are equal, capped at GAP. Never moves a block closer than
  // GAP to a neighbour — only spreads it toward available empty space.
  blocks.forEach((_, i) => {
    const p = placed[i];
    // Left bound: container edge or right edge of closest block to the left that overlaps vertically
    let leftBound = 0;
    let rightBound = containerW;
    for (let j = 0; j < blocks.length; j++) {
      if (j === i) continue;
      const q = placed[j];
      // Vertical overlap check
      if (q.bottom <= p.bottom - naturalH[i] || q.x0 >= p.x1 + naturalW[i]) continue;
      const topI = p.bottom - naturalH[i];
      const topJ = q.bottom - naturalH[j];
      if (q.bottom <= topI || topJ >= p.bottom) continue;
      if (q.x1 <= p.x0 && q.x1 > leftBound)  leftBound  = q.x1;
      if (q.x0 >= p.x1 && q.x0 < rightBound) rightBound = q.x0;
    }
    const gapLeft  = p.x0 - leftBound;
    const gapRight = rightBound - p.x1;
    const totalFree = gapLeft + gapRight;
    if (totalFree <= 0) return;
    // Target: equal gaps on both sides, but each capped at GAP
    const targetGap = Math.min(GAP, totalFree / 2);
    const idealX = leftBound + targetGap;
    // Only move if it improves balance — never make one side worse than GAP
    const newX = Math.max(leftBound, Math.min(rightBound - naturalW[i], idealX));
    if (Math.abs(newX - blockX[i]) >= 1) {
      blockX[i] = Math.round(newX);
      placed[i] = { x0: blockX[i], x1: blockX[i] + naturalW[i], bottom: p.bottom };
    }
  });

  // Apply
  blocks.forEach((block, i) => {
    block.style.left = blockX[i] + 'px';
    block.style.top  = blockTop[i] + 'px';
    _masonrySetWidth(block, finalW[i], finalW[i] !== natW0[i]);
  });

  grid.style.height = Math.max(...placed.map(p => p.bottom)) + 'px';

  // Store for fast-path re-apply on next call (e.g. dot click re-renders).
  // Key must match the format used in renderLists() cache check.
  _masonryCache = {
    containerW: grid.offsetWidth,
    key:        masonryKey(),
    blockX:     blockX.slice(),
    blockTop:   blockTop.slice(),
    blockW:     finalW.slice(),
    stretched:  finalW.map((w, i) => w !== natW0[i]),
    gridHeight: Math.max(...placed.map(p => p.bottom)),
  };
}

function scheduleMasonry() {
  if (_masonryRafId) cancelAnimationFrame(_masonryRafId);
  _masonryRafId = requestAnimationFrame(() => {
    _masonryRafId = requestAnimationFrame(masonryLayout);
  });
}

window.addEventListener('resize', scheduleMasonry);
window.addEventListener('load', scheduleMasonry);
document.fonts && document.fonts.ready.then(scheduleMasonry);

if (typeof ResizeObserver !== 'undefined') {
  const _masonryRO = new ResizeObserver(scheduleMasonry);
  const _observeMasonryGrid = () => {
    const grid = document.getElementById('lists-grid');
    if (!grid) return;
    _masonryRO.observe(grid);
    Array.from(grid.querySelectorAll('.list-block')).forEach(b => _masonryRO.observe(b));
  };
  requestAnimationFrame(_observeMasonryGrid);
}

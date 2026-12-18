/* Tetra Stack AI, used by the attract-mode demo on the menu and by the tests.
 * It scores every placement (rotation × column, plus the hold piece) with El-Tetris features
 * (Pierre Dellacherie's weights), then sends real inputs, so its games replay like a human's. */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(require('./engine')); else root.TetraAI = f(root.Tetra); })(typeof self !== 'undefined' ? self : this, function (T) {
  'use strict';
  const { W, H, CELLS } = T;
  function evaluate(board, cells) {
    const b = board.map(r => r.map(Boolean)); let landing = 0;
    for (const [x, y] of cells) { if (y < 0) return -1e9; b[y][x] = true; landing += H - y; }
    landing /= cells.length;
    let removed = 0, used = 0; const full = [];
    for (let y = 0; y < H; y++) if (b[y].every(Boolean)) { full.push(y); if (cells.some(c => c[1] === y)) used++; }
    removed = full.length; for (const y of full) { b.splice(y, 1); b.unshift(Array(W).fill(false)); }
    let rowT = 0, colT = 0, holes = 0, wells = 0;
    for (let y = 0; y < H; y++) { let prev = true; for (let x = 0; x < W; x++) { if (b[y][x] !== prev) rowT++; prev = b[y][x]; } if (!prev) rowT++; }
    for (let x = 0; x < W; x++) {
      let prev = false; for (let y = 0; y < H; y++) { if (b[y][x] !== prev) colT++; prev = b[y][x]; if (!b[y][x] && y > 0 && b.slice(0, y).some(r => r[x])) holes++; } if (!prev) colT++;
      let depth = 0; for (let y = 0; y < H; y++) { const l = x === 0 || b[y][x - 1], r = x === W - 1 || b[y][x + 1]; if (!b[y][x] && l && r) { depth++; wells += depth; } else depth = 0; }
    }
    return -4.500158825082766 * landing + 3.4181268101392694 * removed * used - 3.2178882868487753 * rowT - 9.348695305445199 * colT - 7.899265427351652 * holes - 3.3855972247263626 * wells;
  }
  function bestFor(g, type) {
    let best = null;
    const spawnX = type === 'O' ? 4 : 3;
    for (let rot = 0; rot < (type === 'O' ? 1 : 4); rot++) for (let x = -2; x < W; x++) {
      if (!T.fits(g, type, rot, x, 1) && !T.fits(g, type, rot, x, 0)) continue;
      let y = T.fits(g, type, rot, x, 1) ? 1 : 0; while (T.fits(g, type, rot, x, y + 1)) y++;
      const cells = CELLS[type][rot].map(([cx, cy]) => [x + cx, y + cy]);
      const s = evaluate(g.board, cells);
      if (!best || s > best.score) best = { score: s, rot, x, dx: x - spawnX };
    }
    return best;
  }
  // Returns a queue of per-frame action strings for the current piece.
  function plan(g) {
    const cur = bestFor(g, g.piece.type);
    const alt = !g.holdUsed ? bestFor(g, g.hold || g.queue[0]) : null;
    const useHold = alt && cur && alt.score > cur.score + 0.5;
    const c = useHold ? alt : cur; if (!c) return ['H'];
    const out = useHold ? ['X'] : [];
    const rots = c.rot === 3 ? ['W'] : Array(c.rot).fill('C');
    out.push(...rots); out.push(...Array(Math.abs(c.dx)).fill(c.dx < 0 ? 'L' : 'R')); out.push('H');
    return out;
  }
  // Bot that drives a game: call tick(g) once per frame and it returns the actions to send.
  function createBot({ speed = 1 } = {}) {
    let queue = [], piece = null, wait = 0;
    return {
      tick(g) {
        if (g.over) return [];
        if (g.piece !== piece) { piece = g.piece; queue = plan(g); wait = 0; }
        if (wait-- > 0) return [];
        wait = speed - 1; const a = queue.shift();
        if (a === 'X') piece = null; // the next piece after hold needs a new plan
        return a ? [a] : [];
      },
    };
  }
  return { evaluate, bestFor, plan, createBot };
});

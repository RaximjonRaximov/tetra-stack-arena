/* Tetra Stack engine: deterministic, frame-based, guideline-style falling blocks (UMD).
 * The browser and the server run this same file, so the server can replay a game's
 * inputs and check its score.
 * createGame({ seed, mode }) → state;  step(state, actions) advances exactly one frame (60 fps). */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.Tetra = f(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const W = 10, H = 22, HIDDEN = 2, LOCK_DELAY = 30, MAX_RESETS = 15, NEXT = 5;
  const MODES = {
    marathon: { name: 'Marathon', desc: 'Survive and score. The level goes up every 10 lines, and you win at 150 lines.', goalLines: 150, rank: 'score' },
    sprint: { name: 'Sprint 40L', desc: 'Clear 40 lines as fast as you can.', goalLines: 40, rank: 'time', fixedLevel: 1 },
    daily: { name: 'Daily Challenge', desc: 'Marathon with the same piece sequence for everyone today.', goalLines: 150, rank: 'score' },
    ultra: { name: 'Ultra 2:00', desc: 'Score as much as you can in two minutes.', timeLimit: 120 * 60, rank: 'score', fixedLevel: 1 },
  };
  const SHAPES = {
    I: { n: 4, c: [[0, 1], [1, 1], [2, 1], [3, 1]] }, O: { n: 2, c: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    T: { n: 3, c: [[1, 0], [0, 1], [1, 1], [2, 1]] }, S: { n: 3, c: [[1, 0], [2, 0], [0, 1], [1, 1]] },
    Z: { n: 3, c: [[0, 0], [1, 0], [1, 1], [2, 1]] }, J: { n: 3, c: [[0, 0], [0, 1], [1, 1], [2, 1]] },
    L: { n: 3, c: [[2, 0], [0, 1], [1, 1], [2, 1]] },
  };
  const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
  // all 4 rotation states, built by rotating clockwise in the piece's box: (x,y) → (n-1-y, x)
  const CELLS = {};
  for (const t of TYPES) { const { n, c } = SHAPES[t]; const st = [c]; for (let r = 1; r < 4; r++) st.push(st[r - 1].map(([x, y]) => [n - 1 - y, x])); CELLS[t] = st; }
  // SRS wall kicks, written y-up as on the guideline wiki, flipped to y-down when used
  const K = s => s.split(' ').map(p => p.split(',').map(Number));
  const KICKS = {
    '0>1': K('0,0 -1,0 -1,1 0,-2 -1,-2'), '1>0': K('0,0 1,0 1,-1 0,2 1,2'), '1>2': K('0,0 1,0 1,-1 0,2 1,2'), '2>1': K('0,0 -1,0 -1,1 0,-2 -1,-2'),
    '2>3': K('0,0 1,0 1,1 0,-2 1,-2'), '3>2': K('0,0 -1,0 -1,-1 0,2 -1,2'), '3>0': K('0,0 -1,0 -1,-1 0,2 -1,2'), '0>3': K('0,0 1,0 1,1 0,-2 1,-2'),
  };
  const KICKS_I = {
    '0>1': K('0,0 -2,0 1,0 -2,-1 1,2'), '1>0': K('0,0 2,0 -1,0 2,1 -1,-2'), '1>2': K('0,0 -1,0 2,0 -1,2 2,-1'), '2>1': K('0,0 1,0 -2,0 1,-2 -2,1'),
    '2>3': K('0,0 2,0 -1,0 2,1 -1,-2'), '3>2': K('0,0 -2,0 1,0 -2,-1 1,2'), '3>0': K('0,0 1,0 -2,0 1,-2 -2,1'), '0>3': K('0,0 -1,0 2,0 -1,2 2,-1'),
  };
  const ACTIONS = { L: 'left', R: 'right', D: 'soft', H: 'hard', C: 'cw', W: 'ccw', X: 'hold' };

  // mulberry32: small, fast, seeded PRNG
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function seedFromString(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function bag(r) { const b = TYPES.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
  // guideline gravity: seconds per row = (0.8 - (L-1)*0.007)^(L-1)
  const gravityFor = lvl => 1 / (Math.pow(0.8 - (lvl - 1) * 0.007, lvl - 1) * 60);

  function createGame({ seed = 1, mode = 'marathon' } = {}) {
    if (!MODES[mode]) throw new Error('unknown mode');
    const g = { seed: seed >>> 0, mode, frame: 0, board: Array.from({ length: H }, () => Array(W).fill(null)), queue: [], hold: null, holdUsed: false, piece: null,
      score: 0, lines: 0, level: 1, combo: -1, b2b: false, gacc: 0, over: false, won: false, endReason: null, events: [], stats: { pieces: 0, singles: 0, doubles: 0, triples: 0, tetrises: 0, tspins: 0, perfect: 0, maxCombo: 0 } };
    g._rng = rng(g.seed); refill(g); spawn(g); return g;
  }
  function refill(g) { while (g.queue.length < NEXT + 1) g.queue.push(...bag(g._rng)); }
  const cellsOf = p => CELLS[p.type][p.rot].map(([x, y]) => [p.x + x, p.y + y]);
  function fits(g, type, rot, x, y) {
    for (const [cx, cy] of CELLS[type][rot]) { const X = x + cx, Y = y + cy; if (X < 0 || X >= W || Y >= H || (Y >= 0 && g.board[Y][X])) return false; }
    return true;
  }
  function spawn(g, type) {
    type = type || g.queue.shift(); refill(g);
    const p = { type, rot: 0, x: type === 'O' ? 4 : 3, y: 0, lock: 0, resets: 0, lowest: 0, lastRotate: false, lastKick: 0 };
    if (!fits(g, type, 0, p.x, p.y)) { g.piece = p; return end(g, 'topout'); }
    // guideline: drop one row straight away if there is room
    if (fits(g, type, 0, p.x, p.y + 1)) p.y++;
    p.lowest = p.y; g.piece = p; g.gacc = 0;
  }
  function end(g, reason) { g.over = true; g.endReason = reason; g.won = reason === 'goal' || reason === 'time'; g.events.push({ t: 'end', reason }); }
  const grounded = g => !fits(g, g.piece.type, g.piece.rot, g.piece.x, g.piece.y + 1);
  function onMoved(g) {
    const p = g.piece; if (p.y > p.lowest) { p.lowest = p.y; p.resets = 0; }
    if (grounded(g) && p.resets < MAX_RESETS) { p.lock = 0; p.resets++; }
  }
  function shift(g, dx) { const p = g.piece; if (fits(g, p.type, p.rot, p.x + dx, p.y)) { p.x += dx; p.lastRotate = false; onMoved(g); g.events.push({ t: 'move' }); return true; } return false; }
  function rotate(g, dir) {
    const p = g.piece; if (p.type === 'O') return false;
    const to = (p.rot + dir + 4) % 4, table = (p.type === 'I' ? KICKS_I : KICKS)[`${p.rot}>${to}`];
    for (let i = 0; i < table.length; i++) {
      const [kx, ky] = table[i];
      if (fits(g, p.type, to, p.x + kx, p.y - ky)) { p.x += kx; p.y -= ky; p.rot = to; p.lastRotate = true; p.lastKick = i; onMoved(g); g.events.push({ t: 'rotate' }); return true; }
    }
    return false;
  }
  function hold(g) {
    if (g.holdUsed) return false; const cur = g.piece.type; g.holdUsed = true;
    if (g.hold) { const h = g.hold; g.hold = cur; spawn(g, h); } else { g.hold = cur; spawn(g); }
    g.events.push({ t: 'hold' }); return true;
  }
  function ghostY(g) { const p = g.piece; let y = p.y; while (fits(g, p.type, p.rot, p.x, y + 1)) y++; return y; }

  // T-spin check (3-corner rule): 'full', 'mini' or null
  function tspinKind(g) {
    const p = g.piece; if (p.type !== 'T' || !p.lastRotate) return null;
    const occ = (x, y) => x < 0 || x >= W || y >= H || (y >= 0 && !!g.board[y][x]);
    const c = [[0, 0], [2, 0], [2, 2], [0, 2]].map(([x, y]) => occ(p.x + x, p.y + y));
    if (c.filter(Boolean).length < 3) return null;
    const front = [[0, 1], [1, 2], [2, 3], [3, 0]][p.rot];
    return (c[front[0]] && c[front[1]]) || p.lastKick === 4 ? 'full' : 'mini';
  }
  const BASE = { 0: 0, 1: 100, 2: 300, 3: 500, 4: 800 }, TS = { 0: 400, 1: 800, 2: 1200, 3: 1600 }, TSM = { 0: 100, 1: 200, 2: 400 }, PC = { 1: 800, 2: 1200, 3: 1800, 4: 2000 };
  const NAMES = { 1: 'SINGLE', 2: 'DOUBLE', 3: 'TRIPLE', 4: 'TETRIS' };
  function lockPiece(g) {
    const p = g.piece, ts = tspinKind(g), cells = cellsOf(p);
    for (const [x, y] of cells) if (y >= 0) g.board[y][x] = p.type;
    g.stats.pieces++;
    // lock out: the whole piece came to rest in the hidden rows
    if (cells.every(([, y]) => y < HIDDEN)) { g.events.push({ t: 'lock', cells, type: p.type }); return end(g, 'lockout'); }
    const full = []; for (let y = 0; y < H; y++) if (g.board[y].every(Boolean)) full.push(y);
    const n = full.length, lvl = g.level;
    let pts = ts === 'full' ? TS[n] : ts === 'mini' ? (TSM[n] ?? TS[n]) : BASE[n];
    const difficult = n > 0 && (n === 4 || ts);
    if (difficult && g.b2b) pts = Math.floor(pts * 1.5);
    let award = pts * lvl;
    if (n) {
      g.combo++; if (g.combo > 0) award += 50 * g.combo * lvl; g.stats.maxCombo = Math.max(g.stats.maxCombo, g.combo);
      for (let i = full.length - 1; i >= 0; i--) g.board.splice(full[i], 1); for (let i = 0; i < n; i++) g.board.unshift(Array(W).fill(null));
      const perfect = g.board.every(r => r.every(c => !c)); if (perfect) { award += PC[n] * lvl; g.stats.perfect++; }
      g.stats[['', 'singles', 'doubles', 'triples', 'tetrises'][n]]++;
      g.events.push({ t: 'clear', rows: full, n, tspin: ts, b2b: difficult && g.b2b, combo: g.combo, perfect, label: (ts ? (ts === 'mini' ? 'T-SPIN MINI ' : 'T-SPIN ') : '') + NAMES[n] });
      g.b2b = difficult ? true : false; g.lines += n;
    } else {
      g.combo = -1;
      if (ts) g.events.push({ t: 'clear', rows: [], n: 0, tspin: ts, label: ts === 'mini' ? 'T-SPIN MINI' : 'T-SPIN', combo: -1 });
    }
    if (ts) g.stats.tspins++;
    g.score += award; g.events.push({ t: 'lock', cells, type: p.type, award });
    const M = MODES[g.mode];
    if (!M.fixedLevel) { const nl = Math.min(20, 1 + Math.floor(g.lines / 10)); if (nl > g.level) { g.level = nl; g.events.push({ t: 'level', level: nl }); } }
    if (M.goalLines && g.lines >= M.goalLines) return end(g, 'goal');
    g.holdUsed = false; spawn(g);
  }

  // Advance one frame. actions: array of codes from ACTIONS ('L','R','D','H','C','W','X').
  function step(g, actions = []) {
    if (g.over) return g; g.events = [];
    for (const a of actions) {
      if (g.over) break;
      switch (a) {
        case 'L': shift(g, -1); break; case 'R': shift(g, 1); break;
        case 'C': rotate(g, 1); break; case 'W': rotate(g, 3); break;
        case 'X': hold(g); break;
        case 'D': if (fits(g, g.piece.type, g.piece.rot, g.piece.x, g.piece.y + 1)) { g.piece.y++; g.piece.lastRotate = false; g.score += 1; g.gacc = 0; onMoved(g); } break;
        case 'H': { const y = ghostY(g), d = y - g.piece.y; if (d > 0) g.piece.lastRotate = false; g.piece.y = y; g.score += 2 * d; g.events.push({ t: 'hard', d, x: g.piece.x }); lockPiece(g); break; }
      }
    }
    if (!g.over) {
      const p = g.piece;
      g.gacc += gravityFor(g.level);
      let moves = 0; while (g.gacc >= 1 && moves < H) { g.gacc -= 1; moves++; if (fits(g, p.type, p.rot, p.x, p.y + 1)) { p.y++; p.lastRotate = false; if (p.y > p.lowest) { p.lowest = p.y; p.resets = 0; } } else { g.gacc = 0; break; } }
      if (grounded(g)) { p.lock++; if (p.lock >= LOCK_DELAY) lockPiece(g); } else p.lock = 0;
    }
    g.frame++;
    const M = MODES[g.mode]; if (!g.over && M.timeLimit && g.frame >= M.timeLimit) end(g, 'time');
    return g;
  }

  // Replay a recorded game: inputs = [[frame, 'codes'], ...] sorted by frame (codes is a string such as "LC").
  function replay({ seed, mode, inputs, endFrame, maxFrames = 216000 }) {
    if (!Array.isArray(inputs)) throw new Error('inputs must be an array');
    if (!Number.isInteger(endFrame) || endFrame < 1 || endFrame > maxFrames) throw new Error('bad endFrame');
    const g = createGame({ seed, mode }); let i = 0, last = -1;
    for (let f = 0; f < endFrame && !g.over; f++) {
      let acts = '';
      while (i < inputs.length && inputs[i][0] === f) { acts += inputs[i][1]; i++; }
      if (i < inputs.length && inputs[i][0] < f) throw new Error('inputs out of order');
      if (acts && !/^[LRDHCWX]{1,32}$/.test(acts)) throw new Error('invalid action');
      if (f < last) throw new Error('inputs out of order'); last = f;
      step(g, acts ? acts.split('') : []);
    }
    return g;
  }
  // Ranking value: higher is better for score modes; sprint ranks by frames (lower is better).
  const rankValue = (mode, g) => MODES[mode].rank === 'time' ? g.frame : g.score;
  const visibleBoard = g => g.board.slice(HIDDEN);

  return { W, H, HIDDEN, NEXT, MODES, TYPES, CELLS, ACTIONS, LOCK_DELAY, createGame, step, replay, fits, ghostY, cellsOf, tspinKind, gravityFor, rng, seedFromString, rankValue, visibleBoard };
});

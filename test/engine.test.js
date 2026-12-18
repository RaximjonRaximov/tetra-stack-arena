const test = require('node:test');
const assert = require('node:assert');
const T = require('../public/engine');
const AI = require('../public/ai');

const play = (seed, mode, speed = 2) => {
  const g = T.createGame({ seed, mode }), bot = AI.createBot({ speed }), rec = [];
  while (!g.over && g.frame < 216000) { const a = bot.tick(g); if (a.length) rec.push([g.frame, a.join('')]); T.step(g, a); }
  return { g, rec };
};
const emptyGame = (type, mode = 'marathon') => { const g = T.createGame({ seed: 1, mode }); g.piece = { type, rot: 0, x: 3, y: 0, lock: 0, resets: 0, lowest: 0, lastRotate: false, lastKick: 0 }; return g; };
const fill = (g, rows) => rows.forEach((r, i) => { const y = T.H - rows.length + i; g.board[y] = [...r].map(ch => ch === '#' ? 'G' : null); });

test('7-bag randomiser: every 7 pieces contain each shape once, and the same seed gives the same sequence', () => {
  const g = T.createGame({ seed: 123 }), seq = [g.piece.type];
  while (seq.length < 70) { T.step(g, ['H']); g.board = g.board.map(r => r.map(() => null)); seq.push(g.piece.type); }
  for (let i = 0; i + 7 <= 63; i += 7) assert.deepStrictEqual([...seq.slice(i, i + 7)].sort(), [...T.TYPES].sort());
  const a = T.createGame({ seed: 5 }), b = T.createGame({ seed: 5 }), c = T.createGame({ seed: 6 });
  assert.deepStrictEqual([a.piece.type, ...a.queue], [b.piece.type, ...b.queue]);
  assert.notDeepStrictEqual([a.piece.type, ...a.queue].join(''), [c.piece.type, ...c.queue].join(''));
});

test('SRS rotation states and wall kicks', () => {
  assert.deepStrictEqual(T.CELLS.T[1].map(String).sort(), ['1,0', '1,1', '1,2', '2,1'].sort());
  assert.strictEqual(T.CELLS.I[1].every(([x]) => x === 2), true);
  // T piece against the left wall: rotating counter-clockwise from state R needs a kick
  const g = emptyGame('T'); g.piece.y = 10; T.step(g, ['C']); assert.strictEqual(g.piece.rot, 1);
  g.piece.x = -1; assert.ok(T.fits(g, 'T', 1, -1, g.piece.y));
  T.step(g, ['W']); assert.strictEqual(g.piece.rot, 0); assert.strictEqual(g.piece.x, 0, 'kicked right off the wall');
  // the O piece never rotates
  const o = emptyGame('O'); T.step(o, ['C']); assert.strictEqual(o.piece.rot, 0);
});

test('line clears, scoring by level, combos and perfect clear', () => {
  // regression: clearing several rows at once must keep the board 22 rows high
  const g = emptyGame('I'); fill(g, ['####..####', '####..####', '####..####', '####..####']);
  g.piece = { ...g.piece, type: 'O', x: 4, y: 5 }; T.step(g, ['H']);
  // O fills 2 rows; hard drop 2 points per row
  assert.strictEqual(g.lines, 2); assert.strictEqual(g.board.length, T.H);
  const s1 = g.score; assert.ok(s1 >= 300, 'double = 300 × level 1');
  const ev = g.events.find(e => e.t === 'clear'); assert.strictEqual(ev.label, 'DOUBLE');
  g.piece = { ...g.piece, type: 'O', x: 4, y: 5, rot: 0, lastRotate: false }; T.step(g, ['H']);
  const ev2 = g.events.find(e => e.t === 'clear'); assert.strictEqual(ev2.combo, 1); assert.strictEqual(ev2.perfect, true);
  assert.strictEqual(g.stats.perfect, 1); assert.ok(g.score - s1 >= 300 + 50 + 1200, 'double + combo + perfect clear bonus');
});

test('Tetris back-to-back gets the ×1.5 bonus', () => {
  const g = emptyGame('I'); fill(g, Array(8).fill('#########.'));
  const dropI = () => { g.piece = { type: 'I', rot: 1, x: 7, y: 2, lock: 0, resets: 0, lowest: 0, lastRotate: false, lastKick: 0 }; const before = g.score; T.step(g, ['H']); return { gain: g.score - before, ev: g.events.find(e => e.t === 'clear') }; };
  const a = dropI(); assert.strictEqual(a.ev.label, 'TETRIS'); assert.strictEqual(a.ev.b2b, false);
  const b = dropI(); assert.strictEqual(b.ev.b2b, true); assert.ok(b.gain - a.gain >= 400 + 50, 'B2B adds 400 and the combo adds 50');
});

test('T-spin double is detected with the 3-corner rule', () => {
  const g = emptyGame('T');
  // classic TSD slot: the T rotates into the gap at the bottom
  fill(g, ['..........', '##........', '#...######', '##.#######']);
  // T pointing down (state 2), rotated into the slot as the last move
  g.piece = { type: 'T', rot: 2, x: 1, y: T.H - 3, lock: 0, resets: 0, lowest: 0, lastRotate: true, lastKick: 0 };
  assert.ok(T.fits(g, 'T', 2, 1, T.H - 3));
  assert.strictEqual(T.tspinKind(g), 'full');
  T.step(g, ['H']);
  const ev = g.events.find(e => e.t === 'clear'); assert.ok(ev, 'clear event'); assert.strictEqual(ev.label, 'T-SPIN DOUBLE');
  assert.strictEqual(g.stats.tspins, 1);
});

test('lock delay, gravity curve and top-out', () => {
  assert.ok(T.gravityFor(1) < T.gravityFor(10) && T.gravityFor(20) > 1, 'level 20 is 20G');
  const g = emptyGame('T'); g.piece.y = T.H - 2; for (let i = 0; i < T.LOCK_DELAY - 1; i++) T.step(g); assert.strictEqual(g.stats.pieces, 0);
  T.step(g); assert.strictEqual(g.stats.pieces, 1, 'locks after 30 grounded frames');
  const h = T.createGame({ seed: 2 }); let f = 0; while (!h.over && f++ < 5000) T.step(h, f % 2 ? ['H'] : []);
  assert.ok(h.over && ['topout', 'lockout'].includes(h.endReason));
});

test('AI clears Sprint 40L and the replay reproduces it exactly', () => {
  const { g, rec } = play(99, 'sprint');
  assert.strictEqual(g.endReason, 'goal'); assert.ok(g.lines >= 40);
  const r = T.replay({ seed: 99, mode: 'sprint', inputs: rec, endFrame: g.frame });
  assert.strictEqual(r.score, g.score); assert.strictEqual(r.frame, g.frame); assert.strictEqual(r.endReason, 'goal');
  // a changed input gives a different game
  const bad = rec.map(x => [...x]); bad[5][1] = bad[5][1] === 'L' ? 'R' : 'L';
  const r2 = T.replay({ seed: 99, mode: 'sprint', inputs: bad, endFrame: g.frame });
  assert.ok(r2.score !== g.score || r2.frame !== g.frame || r2.lines !== g.lines || r2.endReason !== 'goal');
  assert.throws(() => T.replay({ seed: 1, mode: 'sprint', inputs: [[0, 'Q']], endFrame: 10 }), /invalid action/);
  assert.throws(() => T.replay({ seed: 1, mode: 'sprint', inputs: [[5, 'L'], [2, 'L']], endFrame: 10 }), /out of order/);
});

test('Ultra ends after 2 minutes; Marathon levels up every 10 lines', () => {
  const u = play(7, 'ultra', 30).g; assert.strictEqual(u.endReason, 'time'); assert.strictEqual(u.frame, 7200); assert.strictEqual(u.level, 1);
  const m = play(11, 'marathon').g; assert.ok(m.lines >= 30); assert.strictEqual(m.level, Math.min(20, 1 + Math.floor(m.lines / 10)));
});

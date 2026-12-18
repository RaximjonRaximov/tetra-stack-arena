const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createApp } = require('../server');
const T = require('../public/engine'), AI = require('../public/ai');

let clock = Date.parse('2026-12-18T07:00:00Z');
const dataFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ts-')), 'db.json');
let server, base;
test.before(async () => { server = createApp({ dataFile, now: () => clock }).listen(0); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());
const call = async (m, url, body) => { const r = await fetch(base + url, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
const playBot = (seed, mode, speed = 2) => {
  const g = T.createGame({ seed, mode }), bot = AI.createBot({ speed }), inputs = [];
  while (!g.over) { const a = bot.tick(g); if (a.length) inputs.push([g.frame, a.join('')]); T.step(g, a); }
  return { g, inputs, body: { inputs, endFrame: g.frame, claimed: { score: g.score, lines: g.lines } } };
};

test('health, modes and static files', async () => {
  assert.strictEqual((await call('GET', '/api/health')).body.status, 'ok');
  assert.deepStrictEqual((await call('GET', '/api/modes')).body.map(m => m.key), ['marathon', 'sprint', 'daily', 'ultra']);
  const html = await (await fetch(base + '/')).text(); assert.match(html, /TETRA/);
  assert.strictEqual((await fetch(base + '/engine.js')).status, 200);
});

test('verified sprint submission, leaderboard and replay', async () => {
  const s = await call('POST', '/api/games', { mode: 'sprint' }); assert.strictEqual(s.status, 201);
  const run = playBot(s.body.seed, 'sprint');
  // finishing faster than real time is rejected
  const fast = await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Raximjon', ...run.body }); assert.strictEqual(fast.status, 422); assert.match(fast.body.error, /real time/);
  clock += 60000;
  // a faked score is rejected
  const fake = await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Raximjon', ...run.body, claimed: { score: run.g.score + 1000, lines: run.g.lines } }); assert.strictEqual(fake.status, 422);
  const ok = await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Raximjon', ...run.body });
  assert.strictEqual(ok.status, 201); assert.strictEqual(ok.body.accepted, true); assert.strictEqual(ok.body.rank, 1); assert.strictEqual(ok.body.entry.value, run.g.frame);
  // a game can only be submitted once
  assert.strictEqual((await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Raximjon', ...run.body })).status, 404);
  const lb = await call('GET', '/api/leaderboard?mode=sprint'); assert.strictEqual(lb.body.entries[0].name, 'Raximjon'); assert.strictEqual(lb.body.entries[0].hasReplay, true);
  const rp = await call('GET', '/api/replays/' + lb.body.entries[0].id);
  assert.strictEqual(rp.body.seed, s.body.seed);
  assert.strictEqual(T.replay(rp.body).score, run.g.score);
});

test('one leaderboard entry per player per mode; only a better run replaces it', async () => {
  const scores = [];
  for (let i = 0; i < 2; i++) {
    const s = await call('POST', '/api/games', { mode: 'ultra' }); const run = playBot(s.body.seed, 'ultra', i ? 3 : 25); clock += 130000;
    const r = await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Ali', ...run.body }); assert.strictEqual(r.status, 201); scores.push([run.g.score, r.body.personalBest]);
  }
  const lb = (await call('GET', '/api/leaderboard?mode=ultra')).body.entries.filter(e => e.name === 'Ali');
  assert.strictEqual(lb.length, 1); assert.strictEqual(lb[0].score, Math.max(scores[0][0], scores[1][0]));
  assert.strictEqual(scores[1][1], scores[1][0] > scores[0][0]);
  assert.strictEqual((await call('GET', '/api/players/ali')).body.games, 2);
});

test('the daily challenge gives everyone the same seed, on a board per day', async () => {
  const a = await call('POST', '/api/games', { mode: 'daily' }), b = await call('POST', '/api/games', { mode: 'daily' });
  assert.strictEqual(a.body.seed, b.body.seed); assert.strictEqual(a.body.day, '2026-12-18');
  const g = T.createGame({ seed: a.body.seed, mode: 'daily' }); let f = 0; const inputs = [];
  while (!g.over) { const acts = f++ % 3 === 0 ? ['H'] : []; if (acts.length) inputs.push([g.frame, 'H']); T.step(g, acts); }
  clock += 60000;
  const r = await call('POST', '/api/scores', { gameId: a.body.gameId, name: 'Daily Dan', inputs, endFrame: g.frame, claimed: { score: g.score, lines: g.lines } });
  assert.strictEqual(r.status, 201);
  assert.strictEqual((await call('GET', '/api/leaderboard?mode=daily&day=2026-12-18')).body.entries[0].name, 'Daily Dan');
  assert.strictEqual((await call('GET', '/api/leaderboard?mode=daily&day=2026-12-17')).body.entries.length, 0);
});

test('validation, unfinished sprints, stats and persistence', async () => {
  assert.strictEqual((await call('POST', '/api/games', { mode: 'zen' })).status, 400);
  const s = await call('POST', '/api/games', { mode: 'sprint' });
  assert.strictEqual((await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'x', inputs: [], endFrame: 10, claimed: {} })).status, 400);
  assert.strictEqual((await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Bob', inputs: [[0, 'Q']], endFrame: 10, claimed: {} })).status, 400);
  // top-out in sprint is verified but not ranked
  const g = T.createGame({ seed: s.body.seed, mode: 'sprint' }); const inputs = []; let f = 0;
  while (!g.over) { const a = f++ % 2 ? ['H'] : []; if (a.length) inputs.push([g.frame, 'H']); T.step(g, a); }
  clock += 60000;
  const r = await call('POST', '/api/scores', { gameId: s.body.gameId, name: 'Bob', inputs, endFrame: g.frame, claimed: { score: g.score, lines: g.lines } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.accepted, false);
  const st = (await call('GET', '/api/stats')).body; assert.ok(st.verified >= 4 && st.rejected >= 2 && st.players >= 3);
  const bad = await fetch(base + '/api/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' }); assert.strictEqual(bad.status, 400);
  server.close(); await new Promise(r => setTimeout(r, 200));
  const app2 = createApp({ dataFile, now: () => clock }); app2.locals.flush;
  assert.ok(app2.locals.db.scores.sprint.length >= 1, 'scores persisted to disk');
  server = app2.listen(0); await new Promise(r => server.once('listening', r));
});

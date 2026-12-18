const express = require('express');
const path = require('path');
const crypto = require('crypto');
const T = require('./public/engine');
const { createStore } = require('./src/store');

class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }
const bad = m => { throw new HttpError(400, m); };
const id = () => crypto.randomBytes(6).toString('base64url');
const TOP_REPLAYS = 25; // keep full input logs for this many entries per board

function createApp({ dataFile, now = () => Date.now(), minRealtimeRatio = 0.9 } = {}) {
  const store = createStore(dataFile, () => ({ scores: {}, replays: {}, players: {}, totals: { games: 0, lines: 0, pieces: 0, verified: 0, rejected: 0 } }));
  const db = store.data, pending = new Map();
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const today = () => new Date(now()).toISOString().slice(0, 10);
  const dailySeed = day => T.seedFromString('tetra-daily-' + day);
  const boardKey = (mode, day) => mode === 'daily' ? `daily:${day}` : mode;
  const better = (mode, a, b) => T.MODES[mode].rank === 'time' ? a < b : a > b;

  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'tetra-stack-arena', pendingGames: pending.size }));
  app.get('/api/modes', (req, res) => res.json(Object.entries(T.MODES).map(([key, m]) => ({ key, ...m }))));

  // A new game gets a server-chosen seed, so players can't fish for an easy piece sequence.
  app.post('/api/games', (req, res) => {
    const mode = req.body?.mode; if (!T.MODES[mode]) bad('unknown mode');
    for (const [k, v] of pending) if (now() - v.createdAt > 3 * 3600e3) pending.delete(k);
    if (pending.size > 20000) throw new HttpError(503, 'server busy, try again');
    const day = today(), seed = mode === 'daily' ? dailySeed(day) : crypto.randomBytes(4).readUInt32LE();
    const gameId = id(); pending.set(gameId, { mode, seed, day, createdAt: now() });
    res.status(201).json({ gameId, seed, mode, day });
  });

  // Submit a finished game. The server replays every input and checks the claimed result.
  app.post('/api/scores', (req, res) => {
    const { gameId, name, inputs, endFrame, claimed } = req.body || {};
    const meta = pending.get(gameId); if (!meta) throw new HttpError(404, 'unknown or already submitted game');
    const player = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (player.length < 2) bad('name must be at least 2 characters');
    if (!Array.isArray(inputs) || inputs.length > 200000) bad('invalid inputs');
    for (const x of inputs) if (!Array.isArray(x) || x.length !== 2 || !Number.isInteger(x[0]) || typeof x[1] !== 'string') bad('invalid inputs');
    let g;
    try { g = T.replay({ seed: meta.seed, mode: meta.mode, inputs, endFrame }); } catch (e) { db.totals.rejected++; bad('replay failed: ' + e.message); }
    // must be a finished game that matches what the client saw
    const ok = g.over && g.frame === endFrame && claimed && g.score === claimed.score && g.lines === claimed.lines;
    if (!ok) { db.totals.rejected++; store.save(); throw new HttpError(422, 'replay does not match the submitted result'); }
    // the game can't have been played faster than real time (speed hacks)
    const elapsed = (now() - meta.createdAt) / 1000;
    if (elapsed < (endFrame / 60) * minRealtimeRatio) { db.totals.rejected++; throw new HttpError(422, 'game finished faster than real time'); }
    pending.delete(gameId);
    const mode = meta.mode, M = T.MODES[mode];
    if (M.rank === 'time' && !g.won) { stats(g); store.save(); return res.json({ accepted: false, reason: 'Sprint only ranks games that clear 40 lines', result: summary(g) }); }

    const key = boardKey(mode, meta.day), list = db.scores[key] ||= [];
    const entry = { id: id(), name: player, mode, day: meta.day, value: T.rankValue(mode, g), score: g.score, lines: g.lines, level: g.level, frames: g.frame, pieces: g.stats.pieces, tetrises: g.stats.tetrises, tspins: g.stats.tspins, won: g.won, at: new Date(now()).toISOString() };
    // one entry per player per board: only a better run replaces it
    const prev = list.findIndex(e => e.name.toLowerCase() === player.toLowerCase());
    let personalBest = true;
    if (prev >= 0) { if (better(mode, entry.value, list[prev].value)) { delete db.replays[list[prev].id]; list.splice(prev, 1); } else personalBest = false; }
    if (personalBest) {
      list.push(entry); list.sort((a, b) => M.rank === 'time' ? a.value - b.value : b.value - a.value);
      const idx = list.indexOf(entry);
      if (idx < TOP_REPLAYS) db.replays[entry.id] = { seed: meta.seed, mode, inputs, endFrame };
      for (const e of list.slice(TOP_REPLAYS)) delete db.replays[e.id];
      if (list.length > 500) list.length = 500;
    }
    stats(g);
    const p = db.players[player.toLowerCase()] ||= { name: player, games: 0, lines: 0, best: {} };
    p.games++; p.lines += g.lines; if (!p.best[mode] || better(mode, entry.value, p.best[mode])) p.best[mode] = entry.value;
    store.save();
    const rank = personalBest ? list.indexOf(entry) + 1 : null;
    res.status(201).json({ accepted: true, personalBest, rank, entry: personalBest ? entry : null, result: summary(g) });
  });
  function stats(g) { db.totals.games++; db.totals.lines += g.lines; db.totals.pieces += g.stats.pieces; db.totals.verified++; }
  const summary = g => ({ score: g.score, lines: g.lines, level: g.level, frames: g.frame, endReason: g.endReason, stats: g.stats });

  app.get('/api/leaderboard', (req, res) => {
    const mode = req.query.mode || 'marathon'; if (!T.MODES[mode]) bad('unknown mode');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || '') ? req.query.day : today();
    const limit = Math.min(100, Number(req.query.limit) || 20);
    const list = (db.scores[boardKey(mode, day)] || []).slice(0, limit).map((e, i) => ({ rank: i + 1, ...e, hasReplay: !!db.replays[e.id] }));
    res.json({ mode, day: mode === 'daily' ? day : null, rank: T.MODES[mode].rank, entries: list });
  });
  app.get('/api/replays/:id', (req, res) => {
    const r = db.replays[req.params.id]; if (!r) throw new HttpError(404, 'replay not found');
    const e = Object.values(db.scores).flat().find(x => x.id === req.params.id);
    res.json({ ...r, entry: e || null });
  });
  app.get('/api/players/:name', (req, res) => {
    const p = db.players[String(req.params.name).toLowerCase()]; if (!p) throw new HttpError(404, 'player not found');
    res.json(p);
  });
  app.get('/api/stats', (req, res) => res.json({ ...db.totals, players: Object.keys(db.players).length, today: today() }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'payload too large' });
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'internal error' });
  });
  app.locals.db = db; app.locals.flush = () => store.flush();
  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp({ dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json') }).listen(PORT, () => console.log(`Tetra Stack Arena running at http://localhost:${PORT}`));
}
module.exports = { createApp };

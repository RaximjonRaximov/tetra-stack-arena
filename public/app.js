/* Tetra Stack Arena: game loop, input handling (DAS/ARR), menus, leaderboards, replays. */
(function () {
  const T = window.Tetra, R = window.Render, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const api = async (url, opt = {}) => { const r = await fetch(url, { ...opt, headers: { 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status }); return j; };
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const settings = Object.assign({ das: 10, arr: 2, sdf: 1, ghost: true, shake: true, vol: 60 }, JSON.parse(localStorage.tsSettings || '{}'));
  const saveSettings = () => localStorage.tsSettings = JSON.stringify(settings);
  const MODE_COLORS = { marathon: '#22d3ee', sprint: '#f472b6', daily: '#fbbf24', ultra: '#a855f7' };
  const STEP = 1000 / 60;

  // ---------- attract mode: the AI plays on the menu background ----------
  const bgCv = $('#bg'); let bgGame, bgBot, bgFx = R.createFX(), bgL = null;
  const newBg = () => { bgGame = T.createGame({ seed: (Math.random() * 2 ** 32) >>> 0, mode: 'marathon' }); bgBot = TetraAI.createBot({ speed: 6 }); };
  newBg();

  // ---------- input ----------
  const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'soft', Space: 'hard', ArrowUp: 'cw', KeyX: 'cw', KeyZ: 'ccw', ControlLeft: 'ccw', ControlRight: 'ccw', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold' };
  const held = {}; // action → frames held
  const pressed = new Set(); // one-shot presses since last frame
  function press(a) { if (held[a] === undefined) { held[a] = 0; pressed.add(a); if (a === 'left') delete held.right; if (a === 'right') delete held.left; } }
  function release(a) { delete held[a]; }
  // Turn the keys held right now into the engine actions for this frame.
  function frameActions(g) {
    const out = [];
    for (const a of pressed) { if (a === 'cw') out.push('C'); if (a === 'ccw') out.push('W'); if (a === 'hold') out.push('X'); }
    for (const dir of ['left', 'right']) {
      const code0 = dir === 'left' ? 'L' : 'R'; if (held[dir] === undefined) { if (pressed.has(dir)) out.push(code0); continue; } const code = dir === 'left' ? 'L' : 'R', f = held[dir];
      if (f === 0) out.push(code);
      else if (f >= settings.das) { if (settings.arr === 0) { for (let i = 0; i < 10; i++) out.push(code); } else if ((f - settings.das) % settings.arr === 0) out.push(code); }
      held[dir]++;
    }
    if (held.soft === undefined && pressed.has('soft')) out.push('D');
    if (held.soft !== undefined) { if (settings.sdf === 0) for (let i = 0; i < 20; i++) out.push('D'); else if (held.soft % settings.sdf === 0) out.push('D'); held.soft++; }
    if (pressed.has('hard')) out.push('H');
    pressed.clear();
    return out.slice(0, 32);
  }
  addEventListener('keydown', e => {
    SFX.init();
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') { if (e.key === 'Enter' && e.target.id === 'name') startMode(lastMode || 'marathon'); return; }
    if (state === 'play' || state === 'countdown') {
      if (KEYMAP[e.code]) { e.preventDefault(); if (!e.repeat) press(KEYMAP[e.code]); return; }
      if (e.code === 'Escape' || e.code === 'KeyP') return togglePause();
      if (e.code === 'KeyR') return restart();
    } else if (state === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) return togglePause();
    else if (state === 'over' && e.code === 'KeyR') return restart();
    if (e.code === 'KeyM') toggleMute();
  });
  addEventListener('keyup', e => { if (KEYMAP[e.code]) release(KEYMAP[e.code]); });
  addEventListener('blur', () => { for (const k in held) delete held[k]; if (state === 'play') togglePause(); });
  $$('#touch button').forEach(b => {
    const a = b.dataset.t;
    b.addEventListener('pointerdown', e => { e.preventDefault(); SFX.init(); press(a); b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointerup', () => release(a)); b.addEventListener('pointercancel', () => release(a));
  });

  // ---------- game state ----------
  let state = 'menu', game = null, fx = R.createFX(), L = null, rec = [], meta = null, lastMode = null, countdown = 0, replayData = null, replaySpeed = 1, replayIdx = 0, acc = 0;
  const cv = $('#cv');
  function show(id) { $$('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id)); }
  function modal(id, on = true) { $('#' + id).classList.toggle('hidden', !on); }

  async function startMode(mode) {
    SFX.init(); lastMode = mode;
    const name = $('#name').value.trim(); if (name) localStorage.tsName = name;
    meta = null;
    try { meta = await api('/api/games', { method: 'POST', body: { mode } }); } catch (_) { toast('Offline: this game will not be submitted'); }
    const seed = meta ? meta.seed : (Math.random() * 2 ** 32) >>> 0;
    game = T.createGame({ seed, mode }); rec = []; fx = R.createFX(); replayData = null;
    for (const k in held) delete held[k]; pressed.clear();
    $('#g-mode').textContent = T.MODES[mode].name.toUpperCase() + (mode === 'daily' && meta ? ' · ' + meta.day : '');
    $('#g-replay').classList.add('hidden'); $('#rp-ctl').classList.add('hidden'); $('#g-pause').classList.remove('hidden');
    show('game'); modal('m-over', false); modal('m-pause', false);
    state = 'countdown'; countdown = 3 * 60 - 1; acc = 0; SFX.count(false);
  }
  const restart = () => { if (replayData) return startReplay(replayData.id); if (lastMode) startMode(lastMode); };
  function togglePause() {
    if (state === 'play' || state === 'countdown') { state = state === 'play' ? 'paused' : 'paused-cd'; modal('m-pause', true); }
    else if (state === 'paused' || state === 'paused-cd') { state = state === 'paused' ? 'play' : 'countdown'; modal('m-pause', false); acc = 0; }
  }
  function toMenu() { state = 'menu'; replayData = null; modal('m-over', false); modal('m-pause', false); show('menu'); loadBoard(); loadGlobal(); }

  function playSounds(events) {
    for (const e of events) {
      if (e.t === 'move') SFX.move(); else if (e.t === 'rotate') SFX.rotate(); else if (e.t === 'hold') SFX.hold();
      else if (e.t === 'hard') SFX.hard(); else if (e.t === 'clear') SFX.clear(e.n, !!e.tspin || e.perfect);
      else if (e.t === 'lock' && !events.some(x => x.t === 'hard' || x.t === 'clear')) SFX.lock(); else if (e.t === 'level') SFX.level();
    }
  }
  function tickPlay() {
    const acts = frameActions(game);
    if (acts.length) rec.push([game.frame, acts.join('')]);
    T.step(game, acts);
    if (game.events.length) { R.handleEvents(fx, game.events, L, settings); playSounds(game.events); }
    if (game.over) finish();
  }
  async function finish() {
    state = 'over'; game.won ? SFX.win() : SFX.over();
    const M = T.MODES[game.mode];
    $('#o-title').textContent = game.won ? (game.endReason === 'time' ? "TIME'S UP" : 'COMPLETE!') : 'GAME OVER';
    $('#o-main').textContent = M.rank === 'time' && game.won ? R.fmtTime(game.frame) : game.score.toLocaleString();
    const st = game.stats;
    $('#o-stats').innerHTML = [['Lines', game.lines], ['Level', game.level], ['Time', R.fmtTime(game.frame)], ['Pieces', st.pieces], ['Tetrises', st.tetrises], ['T-spins', st.tspins], ['Max combo', Math.max(0, st.maxCombo)], ['PPS', (st.pieces / Math.max(1, game.frame / 60)).toFixed(2)], ['Perfect', st.perfect]].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('');
    modal('m-over', true);
    const status = $('#o-status');
    if (!meta) { status.textContent = 'Offline game: not submitted.'; return; }
    const name = ($('#name').value || localStorage.tsName || '').trim();
    if (name.length < 2) { status.textContent = 'Enter a player name on the menu to get on the leaderboard.'; return; }
    status.textContent = 'Checking your replay on the server…';
    try {
      const r = await api('/api/scores', { method: 'POST', body: { gameId: meta.gameId, name, inputs: rec, endFrame: game.frame, claimed: { score: game.score, lines: game.lines } } });
      status.innerHTML = !r.accepted ? esc(r.reason) : r.personalBest ? `✅ Verified. New personal best, <b>#${r.rank}</b> on the ${esc(T.MODES[game.mode].name)} leaderboard.` : '✅ Verified, but not better than your personal best.';
    } catch (e) { status.textContent = '⚠ ' + e.message; }
  }

  // ---------- replays ----------
  async function startReplay(id) {
    try {
      const r = await api('/api/replays/' + id);
      replayData = { ...r, id, map: new Map() }; for (const [f, a] of r.inputs) replayData.map.set(f, (replayData.map.get(f) || '') + a);
      game = T.createGame({ seed: r.seed, mode: r.mode }); fx = R.createFX(); replaySpeed = 1; acc = 0;
      $('#g-mode').textContent = `${T.MODES[r.mode].name.toUpperCase()} · ${r.entry ? esc(r.entry.name) : ''}`;
      $('#g-replay').classList.remove('hidden'); $('#rp-ctl').classList.remove('hidden'); $('#g-pause').classList.add('hidden');
      $$('#rp-ctl button').forEach(b => b.classList.toggle('on', b.dataset.spd === '1'));
      modal('m-over', false); show('game'); state = 'replay';
    } catch (e) { toast(e.message); }
  }
  function tickReplay() {
    const a = replayData.map.get(game.frame); T.step(game, a ? a.split('') : []);
    if (game.events.length) { R.handleEvents(fx, game.events, L, settings); playSounds(game.events); }
    if (game.over || game.frame >= replayData.endFrame) { state = 'replay-done'; toast('Replay finished: ' + game.score.toLocaleString() + ' points'); }
  }
  $$('#rp-ctl button').forEach(b => b.onclick = () => { replaySpeed = Number(b.dataset.spd); $$('#rp-ctl button').forEach(x => x.classList.toggle('on', x === b)); });

  // ---------- main loop ----------
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(100, now - last); last = now;
    // background AI
    if (state === 'menu') {
      bgCv.style.opacity = 0.2;
      for (let i = 0; i < 2; i++) { T.step(bgGame, bgBot.tick(bgGame)); R.handleEvents(bgFx, bgGame.events, bgL, { shake: false }); }
      if (bgGame.over) newBg();
      bgFx.update(dt / 1000); bgL = R.draw(bgCv, bgGame, bgFx, { ghost: true });
    } else if (bgCv.style.opacity !== '0') { bgCv.style.opacity = 0; }
    if (state === 'countdown') {
      const before = Math.ceil(countdown / 60); countdown -= dt / STEP;
      const after = Math.ceil(countdown / 60); if (after !== before && after > 0) SFX.count(false);
      if (countdown <= 0) { state = 'play'; acc = 0; SFX.count(true); for (const k in held) held[k] = 0; pressed.clear(); }
    } else if (state === 'play') {
      acc += dt; let n = 0; while (acc >= STEP && n < 6 && state === 'play') { tickPlay(); acc -= STEP; n++; }
    } else if (state === 'replay' && replaySpeed) {
      acc += dt * replaySpeed; let n = 0; while (acc >= STEP && n < 30 && state === 'replay') { tickReplay(); acc -= STEP; n++; }
    }
    if (game && state !== 'menu') {
      fx.update(dt / 1000);
      L = R.draw(cv, game, fx, settings, { overlay: state === 'countdown' || state === 'paused-cd' ? String(Math.max(1, Math.ceil(countdown / 60))) : null });
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // ---------- menu: modes, leaderboards, stats ----------
  let boardMode = 'marathon';
  $('#modes').innerHTML = Object.entries(T.MODES).map(([k, m]) => `<button class="mode" data-mode="${k}" style="--c:${MODE_COLORS[k]}"><b>${m.name}</b><span>${m.desc}</span><i>${m.rank === 'time' ? '⏱ fastest' : '★ score'}</i></button>`).join('');
  $$('.mode').forEach(b => b.onclick = () => startMode(b.dataset.mode));
  $('#lb-tabs').innerHTML = Object.entries(T.MODES).map(([k, m]) => `<button data-b="${k}">${m.name}</button>`).join('');
  $$('#lb-tabs button').forEach(b => b.onclick = () => { boardMode = b.dataset.b; loadBoard(); });
  async function loadBoard() {
    $$('#lb-tabs button').forEach(b => b.classList.toggle('on', b.dataset.b === boardMode));
    try {
      const d = await api('/api/leaderboard?mode=' + boardMode);
      $('#lb').innerHTML = (d.day ? `<p class="muted small" style="margin-bottom:6px">Daily board: ${d.day}</p>` : '') + (d.entries.length ? d.entries.map(e => `<div class="r"><span class="n">${e.rank}</span><div><b>${esc(e.name)}</b><div class="m">${e.lines} lines · lv ${e.level} · ${e.tetrises} tetris · ${e.tspins} T-spin</div></div><span class="v">${d.rank === 'time' ? R.fmtTime(e.value) : e.value.toLocaleString()}</span>${e.hasReplay ? `<button class="play" data-r="${e.id}" title="Watch replay">▶</button>` : '<span></span>'}</div>`).join('') : '<div class="empty">No scores yet. Be the first!</div>');
      $$('#lb .play').forEach(b => b.onclick = () => startReplay(b.dataset.r));
    } catch (_) { $('#lb').innerHTML = '<div class="empty">The leaderboard is offline.</div>'; }
  }
  async function loadGlobal() { try { const s = await api('/api/stats'); $('#global').textContent = `🌐 ${s.verified.toLocaleString()} verified games · ${s.lines.toLocaleString()} lines cleared · ${s.players} players`; } catch (_) {} }

  // ---------- buttons & settings ----------
  $('#name').value = localStorage.tsName || '';
  $('#g-menu').onclick = toMenu; $('#o-menu').onclick = toMenu; $('#p-menu').onclick = toMenu; $('#o-again').onclick = restart; $('#p-resume').onclick = togglePause;
  $('#g-pause').onclick = togglePause;
  const toggleMute = () => { const m = SFX.toggleMute(); $('#g-mute').textContent = m ? '🔇' : '🔊'; };
  $('#g-mute').onclick = toggleMute; $('#g-mute').textContent = SFX.muted ? '🔇' : '🔊';
  $('#btn-settings').onclick = () => modal('m-settings'); $('#btn-howto').onclick = () => modal('m-howto');
  $$('[data-close]').forEach(b => b.onclick = () => b.closest('.modal').classList.add('hidden'));
  const bindRange = (id, key, fmt) => { const el = $('#s-' + id), v = $('#v-' + id); el.value = settings[key]; const upd = () => { settings[key] = Number(el.value); if (v) v.textContent = fmt(settings[key]); saveSettings(); }; el.oninput = upd; upd(); };
  bindRange('das', 'das', v => `${v} f (${Math.round(v * 16.7)} ms)`);
  bindRange('arr', 'arr', v => v === 0 ? 'instant' : `${v} f`);
  bindRange('sdf', 'sdf', v => v === 0 ? 'instant' : `1 row / ${v} f`);
  const vol = $('#s-vol'); vol.value = settings.vol; vol.oninput = () => { settings.vol = Number(vol.value); SFX.setVolume(settings.vol / 100); saveSettings(); }; SFX.setVolume(settings.vol / 100);
  for (const k of ['ghost', 'shake']) { const el = $('#s-' + k); el.checked = settings[k]; el.onchange = () => { settings[k] = el.checked; saveSettings(); }; }
  loadBoard(); loadGlobal();
  window.__tetra = { get game() { return game; }, get state() { return state; }, startMode, startReplay };
})();

/* Canvas renderer and effects for Tetra Stack. */
(function () {
  const T = window.Tetra;
  const COL = { I: '#22d3ee', O: '#facc15', T: '#a855f7', S: '#22c55e', Z: '#ef4444', J: '#3b82f6', L: '#f97316', G: '#475069' };
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; const f = v => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))); return `rgb(${f(r)},${f(g)},${f(b)})`; };
  function block(c, x, y, s, type, alpha = 1) {
    const col = COL[type] || '#888'; c.globalAlpha = alpha;
    const g = c.createLinearGradient(x, y, x + s, y + s); g.addColorStop(0, shade(col, 0.35)); g.addColorStop(1, shade(col, -0.25));
    c.fillStyle = g; c.fillRect(x + 1, y + 1, s - 2, s - 2);
    c.fillStyle = 'rgba(255,255,255,.28)'; c.fillRect(x + 1, y + 1, s - 2, Math.max(2, s * 0.14));
    c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(x + 1, y + s - 1 - Math.max(2, s * 0.1), s - 2, Math.max(2, s * 0.1));
    c.globalAlpha = 1;
  }
  function mini(c, type, cx, cy, s, alpha = 1) {
    if (!type) return; const cells = T.CELLS[type][0], xs = cells.map(p => p[0]), ys = cells.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
    for (const [x, y] of cells) block(c, cx - w * s / 2 + (x - Math.min(...xs)) * s, cy - h * s / 2 + (y - Math.min(...ys)) * s, s, type, alpha);
  }

  function createFX() {
    return { parts: [], texts: [], flashes: [], shake: 0, beat: 0,
      update(dt) {
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 900 * dt; p.life -= dt; }
        this.parts = this.parts.filter(p => p.life > 0);
        for (const t of this.texts) { t.age += dt; } this.texts = this.texts.filter(t => t.age < t.dur);
        for (const f of this.flashes) f.age += dt; this.flashes = this.flashes.filter(f => f.age < 0.35);
        this.shake = Math.max(0, this.shake - dt * 30); this.beat = Math.max(0, this.beat - dt * 3);
      } };
  }
  // Turn engine events into visual effects (L = layout from the last draw).
  function handleEvents(fx, events, L, settings) {
    if (!L) return;
    for (const e of events) {
      if (e.t === 'clear' && e.rows.length) {
        for (const r of e.rows) {
          const vy = r - T.HIDDEN; fx.flashes.push({ y: L.by + vy * L.s, age: 0 });
          for (let x = 0; x < T.W; x++) for (let k = 0; k < 4; k++) fx.parts.push({ x: L.bx + (x + Math.random()) * L.s, y: L.by + (vy + Math.random()) * L.s, vx: (Math.random() - 0.5) * 700, vy: -Math.random() * 500 - 100, life: 0.6 + Math.random() * 0.5, c: ['#fff', '#22d3ee', '#a855f7', '#f472b6'][k], size: L.s * (0.12 + Math.random() * 0.15) });
        }
        if (settings.shake) fx.shake = Math.max(fx.shake, e.n === 4 || e.tspin ? 12 : 4);
        fx.beat = 1;
      }
      if (e.t === 'clear') {
        const big = e.n === 4 || e.tspin || e.perfect;
        fx.texts.push({ text: e.label, sub: [e.b2b ? 'BACK-TO-BACK' : '', e.combo > 0 ? `COMBO ×${e.combo}` : ''].filter(Boolean).join(' · '), age: 0, dur: 1.3, big, color: e.tspin ? '#a855f7' : e.n === 4 ? '#22d3ee' : '#fff' });
        if (e.perfect) fx.texts.push({ text: 'PERFECT CLEAR', sub: '', age: -0.3, dur: 1.8, big: true, color: '#fbbf24' });
      }
      if (e.t === 'hard' && e.d > 2 && settings.shake) fx.shake = Math.max(fx.shake, 3);
      if (e.t === 'level') fx.texts.push({ text: `LEVEL ${e.level}`, sub: '', age: 0, dur: 1.5, big: true, color: '#fbbf24' });
    }
  }
  const fmtTime = f => { const s = f / 60, m = Math.floor(s / 60); return `${m}:${(s % 60).toFixed(2).padStart(5, '0')}`; };

  function draw(cv, g, fx, settings, extra = {}) {
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const narrow = W < 560;
    const s = Math.floor(Math.min((H - 24) / 20.5, (W - 20) / (narrow ? 17 : 24)));
    const bw = s * 10, bh = s * 20, side = narrow ? s * 3.4 : s * 6;
    const bx = Math.round((W - bw) / 2 + (narrow ? 0 : 0)), by = Math.round((H - bh) / 2 + s * 0.25);
    const L = { s, bx, by };
    c.save();
    if (fx.shake) c.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
    // board frame + grid
    const glow = 18 + fx.beat * 30;
    c.shadowColor = '#a855f7'; c.shadowBlur = glow; c.fillStyle = '#080a18ee'; c.fillRect(bx - 4, by - 4, bw + 8, bh + 8); c.shadowBlur = 0;
    c.strokeStyle = '#343a6e'; c.lineWidth = 2; c.strokeRect(bx - 4, by - 4, bw + 8, bh + 8);
    c.strokeStyle = 'rgba(255,255,255,.035)'; c.lineWidth = 1;
    for (let x = 1; x < 10; x++) { c.beginPath(); c.moveTo(bx + x * s + .5, by); c.lineTo(bx + x * s + .5, by + bh); c.stroke(); }
    for (let y = 1; y < 20; y++) { c.beginPath(); c.moveTo(bx, by + y * s + .5); c.lineTo(bx + bw, by + y * s + .5); c.stroke(); }
    // danger tint when the stack is high
    const top = g.board.findIndex(r => r.some(Boolean)); if (top >= 0 && top < 8 && !g.over) { c.fillStyle = `rgba(239,68,68,${0.05 + 0.04 * Math.sin(performance.now() / 150)})`; c.fillRect(bx, by, bw, bh); }
    // settled blocks (also the 2 hidden rows, peeking above the board)
    for (let y = 0; y < T.H; y++) for (let x = 0; x < T.W; x++) { const t = g.board[y][x]; if (t) block(c, bx + x * s, by + (y - T.HIDDEN) * s, s, g.over ? 'G' : t, y < T.HIDDEN ? 0.5 : 1); }
    if (!g.over && g.piece) {
      const p = g.piece;
      if (settings.ghost) { const gy = T.ghostY(g); c.strokeStyle = (COL[p.type]) + 'aa'; c.lineWidth = 2; for (const [cx, cy] of T.CELLS[p.type][p.rot]) { const yy = gy + cy - T.HIDDEN; if (yy >= 0) { c.fillStyle = COL[p.type] + '22'; c.fillRect(bx + (p.x + cx) * s + 2, by + yy * s + 2, s - 4, s - 4); c.strokeRect(bx + (p.x + cx) * s + 2, by + yy * s + 2, s - 4, s - 4); } } }
      const lockFade = p.lock > 0 ? 1 - (p.lock / T.LOCK_DELAY) * 0.45 : 1;
      for (const [cx, cy] of T.CELLS[p.type][p.rot]) { const yy = p.y + cy - T.HIDDEN; if (yy >= -2) block(c, bx + (p.x + cx) * s, by + yy * s, s, p.type, lockFade); }
    }
    for (const f of fx.flashes) { c.fillStyle = `rgba(255,255,255,${0.85 * (1 - f.age / 0.35)})`; c.fillRect(bx, f.y, bw, s); }
    // side panels
    const lx = bx - side - s * 0.6, rx = bx + bw + s * 0.6;
    const label = (t, x, y) => { c.fillStyle = '#8b90b8'; c.font = `800 ${Math.max(9, s * 0.42)}px Orbitron`; c.textBaseline = 'alphabetic'; c.fillText(t, x, y); };
    const panel = (x, y, w, h) => { c.fillStyle = '#0b0d20cc'; c.strokeStyle = '#262a4a'; c.lineWidth = 1.5; c.beginPath(); c.roundRect(x, y, w, h, 10); c.fill(); c.stroke(); };
    label('HOLD', lx, by + s * 0.5); panel(lx, by + s * 0.8, side, s * (narrow ? 2.4 : 3.2)); mini(c, g.hold, lx + side / 2, by + s * (narrow ? 2 : 2.4), narrow ? s * 0.6 : s * 0.85, g.holdUsed ? 0.35 : 1);
    label('NEXT', rx, by + s * 0.5); panel(rx, by + s * 0.8, side, s * (narrow ? 11 : 15));
    g.queue.slice(0, T.NEXT).forEach((t, i) => mini(c, t, rx + side / 2, by + s * (narrow ? 2 + i * 2.1 : 2.4 + i * 2.9), (narrow ? s * 0.55 : s * 0.8) * (i ? 0.85 : 1)));
    // stats
    const M = T.MODES[g.mode], stats = [['SCORE', g.score.toLocaleString()], ['LINES', M.goalLines ? `${g.lines}/${M.goalLines}` : g.lines], ['LEVEL', g.level], [M.timeLimit ? 'LEFT' : 'TIME', fmtTime(M.timeLimit ? Math.max(0, M.timeLimit - g.frame) : g.frame)]];
    if (!narrow) stats.push(['PPS', (g.stats.pieces / Math.max(1, g.frame / 60)).toFixed(2)]);
    let sy = by + s * (narrow ? 4.6 : 5.6);
    for (const [k, v] of stats) { label(k, lx, sy); c.fillStyle = '#eef0ff'; c.font = `800 ${Math.max(12, s * (narrow ? 0.55 : 0.78))}px Orbitron`; c.fillText(String(v), lx, sy + s * (narrow ? 0.75 : 0.95)); sy += s * (narrow ? 1.75 : 2.05); }
    if (g.b2b) { c.fillStyle = '#a855f7'; c.font = `800 ${Math.max(9, s * 0.42)}px Orbitron`; c.fillText('B2B ACTIVE', lx, sy); }
    // particles + floating texts
    for (const p of fx.parts) { c.globalAlpha = Math.min(1, p.life * 2); c.fillStyle = p.c; c.fillRect(p.x, p.y, p.size, p.size); } c.globalAlpha = 1;
    c.textAlign = 'center';
    fx.texts.forEach((t, i) => {
      if (t.age < 0) return; const k = t.age / t.dur, y = by + bh * 0.38 - k * s * 2 + i * s * 1.4, sc = t.big ? 1 + Math.max(0, 0.4 - t.age * 2) : 1;
      c.globalAlpha = Math.min(1, (1 - k) * 2.2); c.fillStyle = t.color; c.shadowColor = t.color; c.shadowBlur = 20;
      c.font = `900 ${Math.round(s * (t.big ? 0.95 : 0.7) * sc)}px Orbitron`; c.fillText(t.text, bx + bw / 2, y);
      if (t.sub) { c.font = `800 ${Math.round(s * 0.45)}px Orbitron`; c.fillStyle = '#fbbf24'; c.fillText(t.sub, bx + bw / 2, y + s * 0.8); }
      c.shadowBlur = 0; c.globalAlpha = 1;
    });
    if (extra.overlay) { c.fillStyle = '#000a'; c.fillRect(bx, by, bw, bh); c.fillStyle = '#fff'; c.shadowColor = '#a855f7'; c.shadowBlur = 30; c.font = `900 ${Math.round(s * 2.6)}px Orbitron`; c.textBaseline = 'middle'; c.fillText(extra.overlay, bx + bw / 2, by + bh / 2); c.shadowBlur = 0; c.textBaseline = 'alphabetic'; }
    c.textAlign = 'left'; c.restore();
    return L;
  }
  window.Render = { draw, createFX, handleEvents, block, COL, fmtTime };
})();

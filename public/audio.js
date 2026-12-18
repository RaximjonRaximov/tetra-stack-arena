/* Tiny Web Audio sound effects synthesised on the fly (no audio files). */
(function () {
  let ctx = null, master = null, vol = Number(localStorage.tsVol ?? 60) / 100, muted = localStorage.tsMute === '1';
  function init() { if (ctx) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC(); master = ctx.createGain(); master.connect(ctx.destination); apply(); }
  const apply = () => { if (master) master.gain.value = muted ? 0 : vol * 0.5; };
  function tone(freq, dur = 0.08, type = 'square', gain = 0.15, when = 0, slide = 0) {
    if (!ctx || muted) return; const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.15, gain = 0.2, hp = 800) {
    if (!ctx || muted) return; const b = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = gain; s.connect(f); f.connect(g); g.connect(master); s.start();
  }
  const SCALE = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  window.SFX = {
    init, get muted() { return muted; },
    setVolume(v) { vol = v; localStorage.tsVol = Math.round(v * 100); apply(); },
    toggleMute() { muted = !muted; localStorage.tsMute = muted ? '1' : '0'; apply(); return muted; },
    move: () => tone(220, 0.03, 'square', 0.05), rotate: () => tone(440, 0.04, 'triangle', 0.08, 0, 1.3), hold: () => tone(330, 0.1, 'sine', 0.12, 0, 0.6),
    lock: () => tone(110, 0.08, 'triangle', 0.15, 0, 0.5), hard: () => { tone(90, 0.12, 'sawtooth', 0.12, 0, 0.4); noise(0.08, 0.12, 2000); },
    clear(n, special) { const notes = special ? 5 : n + 1; for (let i = 0; i < notes; i++) tone(SCALE[i] * (special ? 1.5 : 1), 0.18, special ? 'sawtooth' : 'triangle', 0.1, i * 0.05); if (n === 4 || special) noise(0.3, 0.12, 500); },
    level: () => [0, 1, 2, 3].forEach(i => tone(SCALE[i] * 2, 0.12, 'square', 0.08, i * 0.07)),
    over: () => [0, 1, 2, 3].forEach(i => tone(300 / (i + 1), 0.3, 'sawtooth', 0.1, i * 0.15, 0.7)),
    win: () => [0, 1, 2, 3, 4, 3, 4].forEach((n, i) => tone(SCALE[n], 0.2, 'triangle', 0.12, i * 0.09)),
    count: hi => tone(hi ? 880 : 440, 0.15, 'square', 0.1),
  };
})();

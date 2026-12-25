// NetherStar sound effects. All sounds are generated in the browser with the Web Audio API.
// No audio files, no downloads. The sound switch is saved in localStorage.

const SFX = (() => {
  const KEY = 'netherstar_sfx';
  let enabled = true;
  try { enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* storage blocked */ }
  let ctx = null;
  let master = null;
  let lastHover = 0;

  function audio() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    return ctx;
  }

  function tone(freq, opts = {}) {
    const c = audio();
    if (!c) return;
    const { type = 'sine', at = 0, dur = 0.18, gain = 0.07, slideTo = null, detune = 0 } = opts;
    const t0 = c.currentTime + at;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    if (detune) osc.detune.setValueAtTime(detune, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  const sounds = {
    hover() {
      tone(1480, { type: 'sine', dur: 0.05, gain: 0.012 });
    },
    click() {
      tone(660, { type: 'triangle', dur: 0.07, gain: 0.05, slideTo: 880 });
      tone(1320, { type: 'sine', dur: 0.08, gain: 0.02 });
    },
    toggle() {
      tone(784, { type: 'triangle', dur: 0.08, gain: 0.05 });
      tone(1046, { type: 'sine', at: 0.06, dur: 0.12, gain: 0.04 });
    },
    success() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        tone(n, { type: 'sine', at: i * 0.085, dur: 0.32, gain: 0.07 });
        tone(n * 2, { type: 'triangle', at: i * 0.085, dur: 0.18, gain: 0.018 });
      });
    },
    error() {
      tone(240, { type: 'sawtooth', dur: 0.16, gain: 0.035, slideTo: 150 });
      tone(190, { type: 'sawtooth', at: 0.13, dur: 0.2, gain: 0.03, slideTo: 120 });
    },
    claim() {
      const notes = [880, 1174.66, 1567.98, 2093];
      notes.forEach((n, i) => tone(n, { type: 'sine', at: i * 0.055, dur: 0.28, gain: 0.05 }));
      tone(440, { type: 'triangle', dur: 0.25, gain: 0.025 });
    },
    open() {
      tone(440, { type: 'sine', dur: 0.16, gain: 0.05, slideTo: 660 });
      tone(880, { type: 'sine', at: 0.09, dur: 0.2, gain: 0.03 });
    },
  };

  function play(name) {
    if (!enabled) return;
    const fn = sounds[name];
    if (!fn) return;
    if (name === 'hover') {
      const now = performance.now();
      if (now - lastHover < 70) return;
      lastHover = now;
    }
    try { fn(); } catch { /* audio blocked */ }
  }

  return {
    play,
    unlock() { audio(); },
    get enabled() { return enabled; },
    setEnabled(value) {
      enabled = Boolean(value);
      try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch { /* storage blocked */ }
    },
  };
})();

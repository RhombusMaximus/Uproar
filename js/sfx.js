// UPROAR sfx — WebAudio effects plus a recorded music loop with procedural fallback.
window.SFX = (function () {
  let ctx = null, master = null, musicOn = false, musicTimer = null, musicStep = 0;
  let recordedTrack = null, recordedFailed = false, musicWanted = false;
  const muted = { v: false };

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') { ctx.resume(); }
    return ctx;
  }

  function env(g, t0, a, d, peak) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function tone(freq, type, a, d, peak, slideTo) {
    const c = ensure(); if (!c || muted.v) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, c.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + a + d);
    env(g, c.currentTime, a, d, peak);
    o.connect(g); g.connect(master);
    o.start(); o.stop(c.currentTime + a + d + 0.05);
  }
  function noise(dur, a, peak, filterFreq, q) {
    const c = ensure(); if (!c || muted.v) return;
    const len = Math.max(1, (dur * c.sampleRate) | 0);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = filterFreq; f.Q.value = q || 0.8;
    const g = c.createGain(); env(g, c.currentTime, a, dur, peak);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(); src.stop(c.currentTime + dur + 0.05);
  }

  const fx = {
    punch: () => { tone(150, 'sine', 0.005, 0.09, 0.5, 55); noise(0.08, 0.005, 0.25, 900, 1.2); },
    kick:  () => { tone(110, 'sine', 0.005, 0.14, 0.55, 40); noise(0.12, 0.005, 0.3, 500, 0.9); },
    hit:   () => { noise(0.14, 0.004, 0.35, 1400, 0.7); tone(220, 'square', 0.004, 0.06, 0.18, 90); },
    crack: () => { noise(0.3, 0.01, 0.4, 2400, 2.5); },
    collapse: () => { noise(0.9, 0.02, 0.5, 130, 0.4); tone(70, 'sine', 0.01, 0.8, 0.5, 30); noise(0.5, 0.15, 0.2, 500, 0.6); },
    chomp: () => { noise(0.06, 0.003, 0.3, 300, 0.7); tone(120, 'sawtooth', 0.01, 0.08, 0.2, 60); setTimeout(() => tone(90, 'sine', 0.01, 0.1, 0.25, 40), 110); },
    grab:  () => { tone(330, 'triangle', 0.01, 0.08, 0.2); },
    whoosh: () => { noise(0.3, 0.03, 0.25, 800, 0.4); },
    splat: () => { noise(0.12, 0.004, 0.3, 350, 0.6); tone(90, 'sine', 0.005, 0.1, 0.2, 45); },
    boom:  () => { noise(0.5, 0.005, 0.55, 160, 0.5); tone(90, 'sine', 0.004, 0.45, 0.6, 28); noise(0.18, 0.003, 0.3, 900, 0.8); },
    stomp: () => { tone(75, 'sine', 0.004, 0.09, 0.3, 40); },
    siren: () => { if (muted.v) return; const c = ensure(); if (!c) return; const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.setValueAtTime(600, c.currentTime); o.frequency.linearRampToValueAtTime(900, c.currentTime + 0.4); o.frequency.linearRampToValueAtTime(600, c.currentTime + 0.8); g.gain.value = 0.05; g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.85); o.connect(g); g.connect(master); o.start(); o.stop(c.currentTime + 0.9); },
    roar: () => { noise(0.7, 0.08, 0.4, 220, 0.6); tone(120, 'sawtooth', 0.05, 0.6, 0.3, 60); setTimeout(() => tone(180, 'sawtooth', 0.05, 0.5, 0.2, 80), 140); },
    hurt: () => { tone(280, 'square', 0.005, 0.12, 0.2, 120); },
    honk: () => { tone(370, 'square', 0.01, 0.11, 0.2); setTimeout(() => tone(300, 'square', 0.01, 0.14, 0.2), 130); },
    // title start fanfare
    start: () => { [262, 330, 392, 523].forEach((f, i) => setTimeout(() => tone(f, 'square', 0.01, 0.15, 0.15), i * 110)); },
    win: () => { [392, 494, 587, 784, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 'square', 0.01, 0.2, 0.15), i * 150)); },
    lose: () => { [330, 262, 220, 165].forEach((f, i) => setTimeout(() => tone(f, 'sawtooth', 0.01, 0.3, 0.15), i * 200)); },
  };
  function play(name) { if (!muted.v && fx[name]) fx[name](); }

  // --- tiny looping groove: kick / hat / bass, retro city-crush vibe ---
  const BASS = [55, 0, 55, 0, 110, 0, 55, 82]; // per step, 0 = rest
  function musicStepTick() {
    if (!musicOn || muted.v) return;
    const s = musicStep % 8;
    if (s === 0 || s === 4) tone(50, 'sine', 0.002, 0.12, 0.5, 35);           // kick
    if (s % 2 === 1) noise(0.04, 0.002, 0.08, 6000, 0.5);                      // hat
    if (BASS[s]) tone(BASS[s], 'square', 0.01, 0.18, 0.12);                    // bass
    if (s === 6 && musicStep % 16 >= 8) tone(220, 'sawtooth', 0.01, 0.2, 0.06); // stab
    musicStep++;
  }
  function startProceduralMusic() {
    musicOn = true; musicStep = 0;
    musicTimer = setInterval(musicStepTick, 250); // 120 BPM fallback groove
  }
  function stopMusicPlayback() {
    musicOn = false; clearInterval(musicTimer);
    if (recordedTrack) recordedTrack.pause();
  }
  function startMusicPlayback() {
    if (musicOn) return;
    if (!recordedFailed && typeof Audio !== 'undefined') {
      try {
        if (!recordedTrack) {
          recordedTrack = new Audio('assets/audio/grom-city-smash-loop.ogg');
          recordedTrack.loop = true; recordedTrack.volume = 0.24;
        }
        recordedTrack.play().then(() => { musicOn = musicWanted && !muted.v; }).catch(() => {
          recordedFailed = true;
          if (musicWanted && !muted.v) startProceduralMusic();
        });
        return;
      } catch (e) { recordedFailed = true; }
    }
    startProceduralMusic();
  }
  function music(on) {
    musicWanted = on;
    const c = ensure(); if (!c) return;
    if (on && !muted.v) startMusicPlayback(); else stopMusicPlayback();
  }
  function toggle() {
    muted.v = !muted.v;
    if (muted.v) stopMusicPlayback();
    else if (musicWanted) startMusicPlayback();
    return !muted.v;
  }

  return { ensure, play, music, toggle, isMuted: () => muted.v,
    musicStatus: () => ({ wanted: musicWanted, playing: musicOn,
      recorded: !!recordedTrack && !recordedFailed,
      paused: recordedTrack ? recordedTrack.paused : !musicOn }) };
})();

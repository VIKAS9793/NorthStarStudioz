// NorthStar Studioz — the Track 5 bell melody on the Rollsong page (BellSynth harmonics: 1x, 2.76x, 5.4x).

/* ---------- Procedural Track 5 bell chime (matches BellSynth.cs partials & LevelCatalog beats) ---------- */
const chimeBtn = document.querySelector('[data-rollsong-chime]');
const chimeStatus = document.querySelector('[data-chime-status]');
if (chimeBtn) {
  let audioCtx = null;
  let playingTimer = 0;
  let noteTimers = [];
  let sounding = [];
  const notes = [...document.querySelectorAll('[data-score] li')];

  // Track 5 "Rollsong": C5(b0), D5(b1), E5(b4), D5(b6), C5(b8), A4(b9) at 0.3s per beat.
  const MOTIF = [
    ['C5', 72, 0],
    ['D5', 74, 1],
    ['E5', 76, 4],
    ['D5', 74, 6],
    ['C5', 72, 8],
    ['A4', 69, 9],
  ];
  const BEAT_S = 0.3;

  function triggerBell(ctx, t, midi) {
    const freq = 440 * (2 ** ((midi - 69) / 12));
    for (const [mult, ampVal, decay] of [[1, 0.24, 1.4], [2.76, 0.1, 0.65], [5.4, 0.045, 0.35]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(ampVal, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + decay + 0.05);
      sounding.push(osc);
    }
  }

  chimeBtn.addEventListener('click', () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx ??= new Ctx();
    audioCtx.resume?.();

    sounding.forEach((osc) => osc.stop()); // pressed again: start over instead of playing twice
    sounding = [];
    const start = audioCtx.currentTime + 0.03;
    for (const [, midi, beat] of MOTIF) {
      triggerBell(audioCtx, start + beat * BEAT_S, midi);
    }

    clearTimeout(playingTimer);
    noteTimers.forEach(clearTimeout);
    noteTimers = MOTIF.map(([, , beat], i) => setTimeout(() => {
      const note = notes[i];
      if (!note) return;
      note.classList.remove('is-on');
      void note.offsetWidth; // restart the ring when a note is struck again
      note.classList.add('is-on');
    }, 30 + beat * BEAT_S * 1000));
    if (chimeStatus) chimeStatus.textContent = 'Playing Track 5 motif: C5, D5, E5, D5, C5, A4';
    playingTimer = setTimeout(() => {
      if (chimeStatus) chimeStatus.textContent = '';
    }, 3400);
  });
}

// NorthStar Studioz — the Track 5 bell melody on the Rollsong page (BellSynth harmonics: 1x, 2.76x, 5.4x).

/* ---------- Procedural Track 5 bell chime (matches BellSynth.cs partials & LevelCatalog beats) ---------- */
const chimeBtn = document.querySelector('[data-rollsong-chime]');
const chimeStatus = document.querySelector('[data-chime-status]');
if (chimeBtn) {
  let audioCtx = null;
  let playingTimer = 0;
  let noteTimers = [];
  let sounding = [];
  let press = 0;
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

  // The filmed run of the same track. In it the marble reaches the first bell 0.4 s after it is let go,
  // and every bell after that on the beat, so starting both together keeps them together.
  const run = document.querySelector('video[data-cue]');
  const RUN_LEAD_S = 0.4;
  let filmed = false; // stays true while rewinding, when the video itself says it is not ready
  const still = () => document.documentElement.dataset.calm === 'true' || navigator.connection?.saveData;
  if (run) {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || still()) return;
      io.disconnect();
      const size = innerWidth < 900 && innerHeight > innerWidth ? 'tall' : innerWidth * Math.min(devicePixelRatio, 2) > 1500 ? 1920 : 1280;
      run.addEventListener('canplay', () => { filmed = true; }, { once: true });
      run.preload = 'auto';
      run.src = `assets/media/${run.dataset.cue}-${size}.mp4`;
    }, { rootMargin: '50% 0px' });
    io.observe(run);
    addEventListener('ns-calm-change', () => { if (still()) { run.pause(); run.classList.remove('is-live'); } });
  }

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

  chimeBtn.addEventListener('click', async () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx ??= new Ctx();
    audioCtx.resume?.();

    sounding.forEach((osc) => osc.stop()); // pressed again: start over instead of playing twice
    sounding = [];
    const turn = ++press;
    let lead = 0.03;
    if (filmed && !still()) {
      run.currentTime = 0;
      run.classList.add('is-live');
      const filming = await run.play().then(() => true, () => false);
      if (turn !== press) return; // pressed again while the film was starting
      if (filming) lead = Math.max(0.03, RUN_LEAD_S - run.currentTime);
    }
    const start = audioCtx.currentTime + lead;
    for (const [, midi, beat] of MOTIF) {
      triggerBell(audioCtx, start + beat * BEAT_S, midi);
    }

    dispatchEvent(new CustomEvent('ns-tune', { detail: { lead, beat: BEAT_S, beats: MOTIF.map(([, , beat]) => beat) } })); // titles.js
    clearTimeout(playingTimer);
    noteTimers.forEach(clearTimeout);
    noteTimers = MOTIF.map(([, , beat], i) => setTimeout(() => {
      const note = notes[i];
      if (!note) return;
      note.classList.remove('is-on');
      void note.offsetWidth; // restart the ring when a note is struck again
      note.classList.add('is-on');
    }, (lead + beat * BEAT_S) * 1000));
    if (chimeStatus) chimeStatus.textContent = 'Playing Track 5 motif: C5, D5, E5, D5, C5, A4';
    playingTimer = setTimeout(() => {
      if (chimeStatus) chimeStatus.textContent = '';
    }, (lead + 3.4) * 1000);
  });
}

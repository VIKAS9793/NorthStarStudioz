// NorthStar Studioz — interactive Rollsong V0.2 showcase tabs and procedural bell melody preview.
// Implements WAI-ARIA tablist keyboard navigation (roving tabindex + selection follows focus),
// find-in-page beforematch sync, and BellSynth harmonic synthesis (1x, 2.76x, 5.4x).

const showcase = document.querySelector('[data-showcase]');
if (showcase) initShowcase(showcase);

// Closed panels stay searchable (find in page) where the browser supports it; elsewhere they are simply hidden.
const CLOSED = 'onbeforematch' in document.documentElement ? 'until-found' : '';
if (CLOSED) document.documentElement.classList.add('can-find');

function initShowcase(root) {
  const tablist = root.querySelector('[role="tablist"]');
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  if (!tablist || !tabs.length || tabs.length !== panels.length) return;

  function activate(nextTab, { focus = false, scroll = true } = {}) {
    const idx = tabs.indexOf(nextTab);
    if (idx < 0) return;

    tabs.forEach((tab, i) => {
      const selected = i === idx;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });

    panels.forEach((panel, i) => {
      const selected = i === idx;
      if (selected) {
        panel.removeAttribute('hidden');
      } else {
        panel.setAttribute('hidden', CLOSED);
      }
    });

    if (scroll) {
      nextTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (focus) {
      nextTab.focus();
    }
  }

  tablist.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) activate(tab);
  });

  tablist.addEventListener('keydown', (e) => {
    const current = document.activeElement?.closest?.('[role="tab"]');
    const idx = tabs.indexOf(current);
    if (idx < 0) return;

    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx < 0) return;

    e.preventDefault();
    activate(tabs[nextIdx], { focus: true });
  });

  // Sync tab selection when find-in-page opens a hidden="until-found" panel.
  panels.forEach((panel, i) => {
    panel.addEventListener('beforematch', () => activate(tabs[i], { scroll: true }));
  });
}

/* ---------- Procedural Track 5 bell chime (matches BellSynth.cs partials & LevelCatalog beats) ---------- */
const chimeBtn = document.querySelector('[data-rollsong-chime]');
const chimeStatus = document.querySelector('[data-chime-status]');
if (chimeBtn) {
  let audioCtx = null;
  let playingTimer = 0;
  let noteTimers = [];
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
    }
  }

  chimeBtn.addEventListener('click', () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx ??= new Ctx();
    audioCtx.resume?.();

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
    chimeBtn.setAttribute('aria-pressed', 'true');
    if (chimeStatus) chimeStatus.textContent = 'Playing Track 5 motif: C5, D5, E5, D5, C5, A4';
    playingTimer = setTimeout(() => {
      chimeBtn.setAttribute('aria-pressed', 'false');
      if (chimeStatus) chimeStatus.textContent = '';
    }, 3400);
  });
}

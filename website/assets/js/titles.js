// NorthStar Studioz — the two game titles as short title sequences.
//
// Both are cut from the title artwork itself (assets/img/titles/): slices of the same picture move, and at the
// end the untouched picture is back in place. Only transform and opacity are animated.
//   Rollsong            a steel marble hops across the letters; each one it strikes lights up like a bell.
//   Little Leviathans   the title rises through a waterline: rippled and teal below it, still and gold above.
// The full sequence plays once per visit. After that, and when a visitor arrives with the title already
// travelling from another page, a lighter pass plays in which the title is readable all the time.

const root = document.documentElement;
const calm = () => root.dataset.calm === 'true';
const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const RISE = 'cubic-bezier(0.5, 1, 0.89, 1)'; // a ball going up slows down
const FALL = 'cubic-bezier(0.11, 0, 0.5, 0)'; // and coming down gathers speed

const layer = (className) => Object.assign(document.createElement('span'), { className });
const running = new WeakMap(); // picture -> stop()

/** Lays a stage exactly over the title picture and hides the picture until stop(). */
function stage(img) {
  running.get(img)?.();
  const box = layer('title-stage');
  box.setAttribute('aria-hidden', 'true');
  const host = img.parentElement;
  host.classList.add('has-stage');
  Object.assign(box.style, { left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${img.offsetWidth}px`, height: `${img.offsetHeight}px` });
  box.style.setProperty('--art', `url("${img.currentSrc || img.src}")`);
  host.append(box);
  img.classList.add('is-staged');
  const width = innerWidth;
  const resized = () => { if (innerWidth !== width) stop(); }; // a phone's address bar only changes the height
  const stop = () => {
    if (running.get(img) !== stop) return;
    running.delete(img);
    removeEventListener('resize', resized);
    img.classList.remove('is-staged');
    box.remove();
  };
  running.set(img, stop);
  addEventListener('resize', resized);
  return { box, stop, w: img.offsetWidth, h: img.offsetHeight };
}

/** A ball that hops through points {x, y, t} (px, ms) and touches each one exactly on time. */
function hop(ball, points, { height, total }) {
  const at = (t) => t / total;
  const xs = points.map(({ x, t }) => ({ transform: `translateX(${x}px)`, offset: at(t) }));
  const ys = [];
  points.forEach(({ y, t }, i) => {
    const next = points[i + 1];
    ys.push({ transform: `translateY(${y}px)`, offset: at(t), easing: next?.drop ? FALL : RISE });
    if (next && !next.drop) {
      const gap = next.t - t;
      const lift = height * Math.min(1.7, gap / 160); // a longer gap is a higher hop
      ys.push({ transform: `translateY(${Math.min(y, next.y) - lift}px)`, offset: at(t + gap * 0.5), easing: FALL });
    }
  });
  const timing = { duration: total, fill: 'both' };
  ball.animate(xs, timing);
  return ball.firstChild.animate(ys, timing);
}
function marble(size) {
  const ball = layer('marble');
  ball.style.setProperty('--size', `${size}px`);
  ball.append(layer('marble__ball'));
  return ball;
}

/* ---------- Rollsong ---------- */
// Where each letter ends and where the marble strikes it, in the units of the drawing (6303 wide).
const LETTERS = [[761, 330], [1632, 1192], [2305, 1830], [2986, 2500], [3645, 3315], [4542, 4096], [5451, 4820], [6303, 5880]];
const HOP = 150;
function rollsong(img, full) {
  const { box, stop, w, h } = stage(img);
  const letterH = (w * 745) / 6303;
  const size = Math.max(9, letterH * 0.34);
  const ruled = h > letterH * 1.1; // one version of the drawing has a gold rule under it
  const px = (x) => (x / 6303) * w;
  const entry = full ? 340 : 200;
  const strike = (i) => entry + i * HOP;
  const land = strike(LETTERS.length - 1);
  const total = land + 520;

  LETTERS.forEach(([end], i) => {
    const slice = layer('slice');
    const from = i ? LETTERS[i - 1][0] : -120;
    slice.style.clipPath = `inset(-20% ${100 - (end / 6303) * 100}% ${ruled ? 19 : -20}% ${(from / 6303) * 100}%)`;
    const flash = layer('slice__flash');
    slice.append(flash);
    box.append(slice);
    if (full) slice.animate([{ opacity: 0.17 }, { opacity: 1 }], { duration: 60, delay: strike(i), fill: 'both' });
    slice.animate(
      [{ transform: 'none', easing: 'ease-out' }, { transform: 'translateY(7%)', offset: 0.14, easing: 'ease-in-out' }, { transform: 'translateY(-3%)', offset: 0.42, easing: 'ease-in-out' }, { transform: 'translateY(1%)', offset: 0.7, easing: 'ease-in-out' }, { transform: 'none' }],
      { duration: 460, delay: strike(i) },
    );
    flash.animate([{ opacity: 0 }, { opacity: full ? 0.95 : 0.7, offset: 0.08 }, { opacity: 0 }], { duration: 480, delay: strike(i), easing: 'ease-out', fill: 'both' });
  });
  if (ruled) {
    const rule = layer('slice');
    rule.style.clipPath = 'inset(94% 0 0 0)';
    box.append(rule);
    if (full) rule.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 560, delay: strike(4), easing: OUT, fill: 'both' });
  }

  const ball = marble(size);
  box.append(ball);
  const top = -size;
  const path = [
    { x: px(330) - w * 0.11 - size / 2, y: -letterH * 1.9, t: 0 },
    ...LETTERS.map(([, x], i) => ({ x: px(x) - size / 2, y: top, t: strike(i), drop: i === 0 })),
  ];
  hop(ball, path, { height: letterH * 0.34, total: land });
  // Off the last letter: one more hop, then down into the scene.
  const last = path.at(-1);
  const timing = { duration: total - land, delay: land };
  ball.animate([{ transform: `translateX(${last.x}px)` }, { transform: `translateX(${last.x + w * 0.1}px)` }], timing);
  ball.firstChild.animate([{ transform: `translateY(${top}px)`, easing: RISE }, { transform: `translateY(${top - letterH * 0.42}px)`, offset: 0.32, easing: FALL }, { transform: `translateY(${letterH * 2.6}px)` }], timing);
  ball.animate([{ opacity: 1 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }], { ...timing, fill: 'forwards' }).finished.then(stop, () => {});
}

/* ---------- Little Leviathans ---------- */
function leviathans(img, full) {
  const { box, stop, h } = stage(img);
  const ROWS = Math.min(26, Math.max(9, Math.round(h / 3))); // about 3 px each, so the ripple has no steps
  const gap = (full ? 860 : 500) / ROWS;
  const swell = full ? 900 : 620;
  if (full) box.animate([{ transform: `translateY(${h * 0.95}px)` }, { transform: `translateY(${-h * 0.07}px)`, offset: 0.74, easing: 'ease-in-out' }, { transform: 'none' }], { duration: 1500, easing: 'cubic-bezier(0.22, 0.7, 0.3, 1)', fill: 'both' });
  let end;
  for (let i = 0; i < ROWS; i++) {
    const row = layer('slice slice--water');
    // Rows overlap by a hair, so no seams show.
    row.style.clipPath = `inset(${(i / ROWS) * 100 - (i ? 0.6 : 4)}% -4% ${100 - ((i + 1) / ROWS) * 100 - (i < ROWS - 1 ? 0.6 : 4)}% -4%)`;
    const deep = layer('slice__deep'), gold = layer('slice__gold'), glint = layer('slice__flash');
    row.append(deep, gold, glint);
    box.append(row);
    const surface = (full ? 260 : 0) + i * gap; // when the waterline passes this row
    // Under water a row sways like something seen through waves; out of the water it is still.
    const steps = 16;
    const sway = Array.from({ length: steps + 1 }, (_, k) => {
      const t = k / steps;
      const x = Math.sin(t * Math.PI * 4 + (i / ROWS) * 12) * h * (full ? 0.13 : 0.07) * (full ? 1 : Math.sin(Math.PI * t)) * (1 - t) ** 1.4;
      return { transform: `translateX(${x.toFixed(2)}px)` };
    });
    end = row.animate(sway, { duration: surface + (full ? 340 : swell), delay: full ? 0 : surface * 0.5, fill: 'both' });
    if (full) {
      row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: (i / ROWS) * 170, fill: 'both' });
      gold.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: surface, easing: 'ease-out', fill: 'both' });
      deep.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay: surface + 240, fill: 'both' });
    } else deep.style.opacity = 0;
    glint.animate([{ opacity: 0 }, { opacity: full ? 0.9 : 0.55, offset: 0.25 }, { opacity: 0 }], { duration: 300, delay: surface, fill: 'both' });
  }
  Promise.all([end.finished, ...box.getAnimations().map((a) => a.finished)]).then(stop, () => {});
}

/* ---------- When they play ---------- */
const play = (img, full) => {
  if (calm() || !img.offsetWidth || document.hidden) return;
  (img.classList.contains('vt-rollsong') ? rollsong : leviathans)(img, full);
};
const KEY = 'ns-title-';
const told = (name) => { try { return sessionStorage.getItem(KEY + name) === '1'; } catch { return false; } };
const tell = (name) => { try { sessionStorage.setItem(KEY + name, '1'); } catch { /* storage blocked: it plays in full again */ } };
const ready = (img) => Promise.race([img.decode().catch(() => {}), new Promise((done) => setTimeout(done, 600))]);

for (const title of document.querySelectorAll('[data-title-play]')) {
  const img = title.querySelector('img');
  const name = title.dataset.titlePlay;
  const cover = title.matches('.cover__title');
  if (cover) {
    // Coming from another page of this site, the title is already on its way here: leave it lit.
    const arriving = document.referrer.startsWith(`${location.origin}/`);
    const full = !arriving && !told(name) && !calm();
    if (!full) title.classList.add('is-told');
    ready(img).then(async () => {
      if (!full) await new Promise((done) => setTimeout(done, 750));
      play(img, full);
      title.classList.add('is-told');
      tell(name);
    });
  } else if (!calm() && title.getBoundingClientRect().top >= innerHeight) {
    title.classList.add('will-tell');
    img.loading = 'eager';
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      io.disconnect();
      ready(img).then(() => { play(img, true); title.classList.remove('will-tell'); });
    }, { rootMargin: '0px 0px -14% 0px' });
    io.observe(title);
  }
}
// On the Games page a title answers when its game is pointed at.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  document.querySelectorAll('.shelf__game').forEach((game) => {
    const img = game.querySelector('h2 img');
    game.addEventListener('pointerenter', () => { if (img && !running.has(img)) play(img, false); });
  });
}
addEventListener('ns-calm-change', () => {
  if (calm()) document.querySelectorAll('.is-staged').forEach((img) => running.get(img)?.());
});
addEventListener('pageswap', () => document.querySelectorAll('.is-staged').forEach((img) => running.get(img)?.())); // leave with the whole title

/* ---------- Track 5: the same marble plays the score, in time with the film above it ---------- */
let tune;
addEventListener('ns-tune', ({ detail: { lead, beats, beat } }) => {
  tune?.remove();
  const score = document.querySelector('[data-score]');
  if (!score || calm()) return;
  const area = score.getBoundingClientRect();
  const notes = [...score.children].map((note) => note.getBoundingClientRect());
  const bead = parseFloat(getComputedStyle(score.children[0], '::before').width) || 24;
  const size = Math.max(12, bead * 0.62);
  const ball = marble(size);
  tune = ball;
  score.append(ball);
  const points = notes.map((note, i) => ({ x: note.left + note.width / 2 - area.left - size / 2, y: note.top - area.top - bead / 2 - size, t: (lead + beats[i] * beat) * 1000 }));
  points.unshift({ x: points[0].x - size * 2, y: points[0].y - area.height * 0.6, t: Math.max(0, points[0].t - 400) });
  points[1].drop = true;
  const total = points.at(-1).t;
  if (points[0].t > 0) points.unshift({ ...points[0], t: 0 });
  hop(ball, points, { height: bead * 0.8, total });
  const last = points.at(-1);
  const timing = { duration: 420, delay: total };
  ball.animate([{ transform: `translateX(${last.x}px)` }, { transform: `translateX(${last.x + size * 3}px)` }], timing);
  ball.firstChild.animate([{ transform: `translateY(${last.y}px)`, easing: RISE }, { transform: `translateY(${last.y - bead}px)`, offset: 0.35, easing: FALL }, { transform: `translateY(${area.height - size}px)` }], timing);
  ball.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { ...timing, fill: 'forwards' }).finished.then(() => ball.remove(), () => {});
});

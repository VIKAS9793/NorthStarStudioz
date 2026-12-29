// NorthStar Studioz — site behaviour: quiet motion, menu, scene loops, reveals,
// the film theatre, the studio film, and opt-in analytics.

const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/* ---------- Quiet motion: one switch that calms everything, remembered on this device ---------- */
const QUIET_KEY = 'ns-quiet-motion';
let quiet = false;
const readQuiet = () => { try { quiet = localStorage.getItem(QUIET_KEY) === '1'; } catch { /* storage blocked: the switch still works for this visit */ } };
readQuiet();
/** True when movement should stay off: the visitor chose Quiet, or the system asks for reduced motion. */
const calm = () => reduceMotion.matches || quiet;
function setQuiet(on, save) {
  quiet = on;
  root.dataset.calm = String(calm());
  document.querySelectorAll('[data-quiet]').forEach(showQuiet);
  if (save) { try { localStorage.setItem(QUIET_KEY, on ? '1' : '0'); } catch { /* see above */ } }
  dispatchEvent(new Event('ns-calm-change'));
}
/** The switch shows what is true. When the system already asks for stillness there is nothing to switch. */
function showQuiet(button) {
  button.setAttribute('aria-pressed', String(calm()));
  button.disabled = reduceMotion.matches;
}
setQuiet(quiet, false);
reduceMotion.addEventListener('change', () => setQuiet(quiet, false));
document.querySelectorAll('[data-quiet]').forEach((button) => button.addEventListener('click', () => {
  root.classList.add('is-settled'); // the opening has been seen: turning motion back on does not replay it
  setQuiet(!quiet, true);
}));
// A page kept ready by the browser, or open in another tab, may have missed a change.
const recheckQuiet = () => { readQuiet(); setQuiet(quiet, false); };
addEventListener('pageshow', (e) => { if (e.persisted) recheckQuiet(); });
addEventListener('storage', (e) => { if (e.key === QUIET_KEY) recheckQuiet(); });
document.addEventListener('prerenderingchange', recheckQuiet, { once: true });

/** Plays an element's way out (.is-leaving in styles.css), then finishes. Asking twice does nothing. */
async function leave(node, finish) {
  if (node.classList.contains('is-leaving')) return;
  node.classList.add('is-leaving');
  await Promise.allSettled(node.getAnimations().map((animation) => animation.finished));
  finish();
  node.classList.remove('is-leaving');
}
// Safari shows :active on touch only when the page listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

/* ---------- Moved sections: the games left the home page, so old shared links open the game's own page ---------- */
if (document.querySelector('[data-home]')) {
  const moved = {
    '#games': 'games',
    '#rollsong': 'rollsong',
    '#players': 'rollsong#players',
    '#tech': 'rollsong#tech',
    '#little-leviathans': 'little-leviathans',
    '#play': 'games',
    '#faq': 'about',
  };
  const follow = () => { if (moved[location.hash]) location.replace(moved[location.hash]); };
  follow();
  addEventListener('hashchange', follow);
}

/* ---------- Header: solid once the page moves, out of the way while reading down ---------- */
const topBar = document.querySelector('.top');
if (topBar) {
  let last = scrollY;
  const update = () => {
    const y = scrollY;
    if (Math.abs(y - last) > 6) { // a small nudge changes nothing
      topBar.classList.toggle('is-solid', y > innerHeight * 0.75 && y < last);
      topBar.classList.toggle('is-away', y > last && y > 160);
      last = y;
    }
    if (y < 80) topBar.classList.remove('is-solid', 'is-away');
  };
  addEventListener('scroll', update, { passive: true });
}

/* ---------- Menu: the whole site on one sheet (small screens) ---------- */
const menuButton = document.querySelector('[data-menu]');
let menu = null;
menuButton?.addEventListener('click', () => { menu ??= buildMenu(); menu.showModal(); });

function buildMenu() {
  const here = location.pathname.replace(/^\/|\/$|\.html$/g, '');
  const link = ([href, text]) => {
    const a = el('a', { href, textContent: text });
    if (href.replace('./', '') === here) a.setAttribute('aria-current', 'page');
    return a;
  };
  const list = el('ul', { className: 'menu__list' });
  [['./', 'Home'], ['rollsong', 'Rollsong'], ['little-leviathans', 'Little Leviathans'], ['games', 'Games'], ['about', 'Studio'], ['press', 'Press'], ['./#contact', 'Contact']]
    .forEach((entry, i) => { const li = el('li', {}, link(entry)); li.style.setProperty('--n', i); list.append(li); });
  const still = el('button', { type: 'button', textContent: 'Quiet motion' });
  still.className = 'quiet';
  showQuiet(still);
  still.dataset.quiet = '';
  still.addEventListener('click', () => setQuiet(!quiet, true));
  const small = el('div', { className: 'menu__small' }, link(['beta', 'Rollsong alpha']), link(['privacy', 'Privacy']), link(['terms', 'Terms']), still);
  const close = el('button', { type: 'button', className: 'menu__close', textContent: 'Close' });
  const mark = el('img', { src: 'assets/brand/wordmark.svg', alt: 'NorthStar Studioz', width: 138, height: 31 });
  const art = el('div', { className: 'menu__art' }, el('img', { src: 'assets/img/scenes/summit-sky-tall-660.webp', alt: '', width: 660, height: 1080 }));
  const dialog = el('dialog', { className: 'menu' }, art, el('div', { className: 'menu__bar' }, mark, close), el('nav', {}, list), small);
  dialog.setAttribute('aria-label', 'Menu');
  dialog.querySelector('nav').setAttribute('aria-label', 'Site');
  const shut = () => leave(dialog, () => dialog.close());
  close.addEventListener('click', shut);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); shut(); });
  // A place on this page: go there behind the menu, then lift the menu off it. Another page: the menu
  // stays until that page takes over.
  dialog.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    const place = a?.hash && a.pathname === location.pathname && document.querySelector(a.hash);
    if (!place || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (location.hash !== a.hash) history.pushState(null, '', a.hash);
    place.scrollIntoView({ behavior: 'instant' });
    shut();
  });
  addEventListener('pageshow', (e) => { if (e.persisted) dialog.close(); }); // back from that page
  document.body.append(dialog);
  return dialog;
}

/* ---------- Between pages: a game's title travels to the top of its page ----------
   Only when it is the title being opened, and only when the visitor can see it. Otherwise the pages
   cut from one to the next along the edge (styles.css). */
addEventListener('pageswap', (e) => {
  if (!e.viewTransition || !e.activation) return;
  const to = new URL(e.activation.entry.url).pathname.replace(/^\/|\.html$/g, '');
  const title = document.querySelector({ rollsong: 'h2 .vt-rollsong', 'little-leviathans': 'h2 .vt-reef' }[to] ?? ':not(*)');
  if (!title) return;
  const box = title.getBoundingClientRect();
  const seen = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  if (seen && box.top >= 0 && title.closest('h2').contains(seen)) title.classList.add('is-travelling');
});
addEventListener('pageshow', () => document.querySelector('.is-travelling')?.classList.remove('is-travelling'));

/* ---------- Home: the two pictures shift a little as the pointer moves ---------- */
const duo = document.querySelector('[data-duo]');
if (duo && finePointer) {
  let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
  const step = () => {
    x += (tx - x) * 0.06;
    y += (ty - y) * 0.06;
    duo.style.setProperty('--lx', x.toFixed(3));
    duo.style.setProperty('--ly', y.toFixed(3));
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0;
  };
  duo.addEventListener('pointermove', (e) => {
    if (calm()) return;
    tx = (e.clientX / innerWidth - 0.5) * 2;
    ty = (e.clientY / innerHeight - 0.5) * 2;
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
}

/* ---------- Statement: words light up in reading order (see .lit in styles.css) ---------- */
document.querySelectorAll('[data-lit]').forEach((p) => {
  const words = p.textContent.trim().split(/\s+/);
  p.replaceChildren(...words.flatMap((word, i) => {
    const span = el('span', { textContent: word });
    span.style.setProperty('--i', i);
    return i ? [' ', span] : [span];
  }));
});

/* ---------- Reveals: a few headlines, titles and pictures (data-reveal, see styles.css) ----------
   Only what is still below the fold is ever hidden, and each one plays once. */
const reveals = calm() ? [] : [...document.querySelectorAll('[data-reveal]')].filter((node) => node.getBoundingClientRect().top >= innerHeight);
if (reveals.length) {
  const io = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      io.unobserve(target);
      // A picture opens once it is there. On a slow connection it opens anyway, a moment later.
      const pictures = Promise.allSettled([...target.querySelectorAll('img')].map((img) => img.decode()));
      Promise.race([pictures, new Promise((done) => setTimeout(done, 400))]).then(() => target.classList.add('is-in'));
    }
  }, { rootMargin: '0px 0px -12% 0px' });
  for (const node of reveals) {
    fetchEarly(node);
    if (node.dataset.reveal === 'lines') maskLines(node);
    node.classList.add('will-reveal');
    io.observe(node);
  }
}
/** Browsers do not load a lazy picture that is clipped away, so ask for it when its scene is a screen or two off. */
function fetchEarly(node) {
  const pictures = node.querySelectorAll('img[loading="lazy"]');
  if (!pictures.length) return;
  new IntersectionObserver((entries, observer) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    observer.disconnect();
    pictures.forEach((img) => { img.loading = 'eager'; });
  }, { rootMargin: '1200px 0px' }).observe(node);
}
/** Puts each written line of a heading (split at <br>) behind its own edge. The words stay real text. */
function maskLines(heading) {
  const lines = [[]];
  for (const node of [...heading.childNodes]) { if (node.nodeName === 'BR') lines.push([]); else lines.at(-1).push(node); }
  heading.replaceChildren(...lines.flatMap((nodes, n) => {
    const mask = el('span', { className: 'mask' }, el('span', {}, ...nodes));
    mask.style.setProperty('--n', n);
    return n ? [' ', mask] : [mask];
  }));
}

/* ---------- Scene clips: short silent clips from the games ----------
   The still is always there. A clip loads when its scene comes near, and only one plays at a time:
   two at once would halve the frame rate and split the attention. A clip without [loop] plays once and
   holds its last frame, so clips side by side take turns in reading order. Nothing loads for Quiet
   motion, reduced motion, data saver or a slow connection. */
const slow = () => navigator.connection?.saveData || /(^|-)[23]g$/.test(navigator.connection?.effectiveType || '');
const loops = [...document.querySelectorAll('video[data-loop]')];
if (loops.length) {
  const share = new Map(); // how much of each clip is inside the screen
  const seen = (video) => share.get(video) ?? 0;
  let asked = null; // a finished clip the visitor pointed at
  const load = (video) => {
    if (video.src) return;
    // A clip that plays once shows its first frame before it scrolls in, so it never jumps back from its last.
    video.addEventListener(video.loop ? 'playing' : 'loadeddata', () => { if (!calm() && (video.loop || seen(video) < 0.5)) video.classList.add('is-live'); }, { once: true });
    video.addEventListener('playing', () => { if (!calm()) video.classList.add('is-live'); });
    video.addEventListener('ended', () => { if (asked === video) asked = null; direct(); });
    // Tall screens get a clip cut to their shape, so they never download the sides they would not see.
    const size = innerWidth < 900 && innerHeight > innerWidth ? 'tall' : innerWidth * Math.min(devicePixelRatio, 2) > 1500 ? 1920 : 1280;
    video.preload = 'auto';
    video.src = `assets/media/${video.dataset.loop}${'one' in video.dataset ? '' : `-${size}`}.mp4`;
  };
  const direct = () => {
    const off = calm() || slow();
    const near = off ? [] : loops.filter((video) => seen(video) >= 0.15);
    const once = near.find((video) => !video.loop && !video.ended && seen(video) >= 0.6);
    const looping = near.filter((video) => video.loop);
    const front = (!off && asked) || once || (looping.findLast((video) => seen(video) >= 0.5) ?? looping[0]); // a later scene covers the one before
    near.forEach(load);
    loops.forEach((video) => { if (video === front) video.play().catch(() => { if (!video.loop) video.classList.remove('is-live'); }); else video.pause(); });
  };
  const io = new IntersectionObserver((entries) => {
    for (const { target, intersectionRatio } of entries) share.set(target, intersectionRatio);
    direct();
  }, { threshold: [0, 0.15, 0.5, 0.6] });
  const ahead = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (isIntersecting && !calm() && !slow()) load(target);
  }, { rootMargin: '60% 0px' });
  const begin = () => loops.forEach((video) => { io.observe(video); if (!video.loop) ahead.observe(video); });
  if (document.readyState === 'complete') begin(); else addEventListener('load', begin, { once: true });
  // Pointing at a finished moment, or tapping it, plays it again.
  loops.filter((video) => 'one' in video.dataset).forEach((video) => {
    const again = () => { if (video.ended && !calm()) { asked = video; direct(); } };
    video.closest('li')?.addEventListener('pointerenter', again);
    video.closest('li')?.addEventListener('click', again);
  });
  addEventListener('ns-calm-change', () => {
    asked = null;
    loops.forEach((video) => video.classList.toggle('is-live', !calm() && video.currentTime > 0));
    direct();
  });
}

/* ---------- Reef and table: on wide screens the table slides over the pinned reef (see styles.css).
   If the keyboard goes back to a reef link that is covered, bring the reef back into view. */
const pinned = document.querySelector('.world--reef');
pinned?.addEventListener('focusin', (e) => {
  const cover = pinned.nextElementSibling;
  if (cover && e.target.matches(':focus-visible') && cover.getBoundingClientRect().top < e.target.getBoundingClientRect().bottom + 12) scrollTo(0, scrollY + pinned.parentElement.getBoundingClientRect().top + 1);
});

/* ---------- Room: the switch opens and closes the view of the room behind the table (Rollsong) ----------
   Dormant until rollsong.html has a [data-passthrough] button again: it returns with a real passthrough capture. */
const room = document.querySelector('[data-room]');
const roomSwitch = document.querySelector('[data-passthrough]');
if (room && roomSwitch) {
  const view = room.querySelector('.art');
  addEventListener('resize', () => room.style.removeProperty('--reach'), { passive: true }); // back to "everything" (styles.css)
  const setRoom = (on) => {
    // The circle is just large enough for the farthest corner, so closing shows from the first frame.
    const a = roomSwitch.getBoundingClientRect(), b = room.getBoundingClientRect();
    const x = a.left - b.left + 25, y = a.top - b.top + a.height / 2;
    view.style.transition = 'none';
    room.style.setProperty('--px', `${Math.round(x)}px`);
    room.style.setProperty('--py', `${Math.round(y)}px`);
    room.style.setProperty('--reach', `${Math.ceil(Math.hypot(Math.max(x, b.width - x), Math.max(y, b.height - y)))}px`);
    void view.offsetWidth;
    view.style.transition = '';
    room.classList.toggle('is-void', !on);
    roomSwitch.setAttribute('aria-pressed', String(on));
  };
  roomSwitch.hidden = false;
  roomSwitch.addEventListener('click', () => setRoom(roomSwitch.getAttribute('aria-pressed') !== 'true'));
  if (!calm() && room.getBoundingClientRect().top > innerHeight) {
    setRoom(false);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(() => setRoom(true), 250); }
    }, { rootMargin: '0px 0px -12% 0px' });
    io.observe(roomSwitch);
  }
}

/* ---------- Studio film: loads and plays once when it scrolls into view ----------
   A 10-second brand film with no sound. Nothing downloads until the visitor is
   near it, it never autoplays for reduced-motion or data-saver visitors, and
   the button always pauses, plays or replays it. */
const reel = document.querySelector('[data-reel]');
if (reel) initReel(reel);

function initReel(reel) {
  const video = reel.querySelector('video');
  const button = reel.querySelector('.reel__btn');
  if (!video || !button || !video.canPlayType('video/mp4')) return;

  const conn = navigator.connection || {};
  const frugal = calm() || conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '');
  // Phones get the 480p file; sharp (retina) desktops get 1080p; everyone else 720p.
  const file = innerWidth <= 700 ? 'film-854' : innerWidth >= 1000 && devicePixelRatio >= 1.5 ? 'film-1920' : 'film-1280';
  const states = { paused: 'Play film', playing: 'Pause film', ended: 'Replay film' };
  const label = (state) => { button.dataset.state = state; button.querySelector('.reel__label').textContent = states[state]; };
  let loaded = false;
  let started = false;
  let autoPaused = false;

  const load = () => { if (!loaded) { loaded = true; video.src = `assets/media/${file}.mp4`; } };
  const play = () => { load(); return video.play().catch(() => label('paused')); };

  video.addEventListener('playing', () => { reel.classList.add('is-live'); label('playing'); });
  video.addEventListener('pause', () => { if (!video.ended) label('paused'); });
  video.addEventListener('ended', () => label('ended'));
  video.addEventListener('error', () => { button.hidden = true; });

  button.hidden = false;
  button.addEventListener('click', () => {
    autoPaused = false;
    started = true;
    if (video.ended) { video.currentTime = 0; play(); }
    else if (video.paused) play();
    else video.pause();
  });

  addEventListener('ns-calm-change', () => { if (calm()) { autoPaused = false; started = true; video.pause(); } });

  if (frugal) return; // the visitor starts it with the button
  new IntersectionObserver((entries, observer) => {
    if (entries.some((e) => e.isIntersecting)) { load(); observer.disconnect(); }
  }, { rootMargin: '600px 0px' }).observe(reel);
  new IntersectionObserver((entries) => {
    const e = entries[entries.length - 1];
    if (e.intersectionRatio >= 0.6) {
      if (!started) { started = true; play(); }
      else if (autoPaused) { autoPaused = false; video.play().catch(() => {}); }
    } else if (!e.isIntersecting && started && !video.paused && !video.ended) {
      autoPaused = true;
      video.pause();
    }
  }, { threshold: [0, 0.6] }).observe(reel);
}

/* ---------- Theatre: YouTube is asked for nothing until the visitor presses play ----------
   Without JavaScript, or in a new tab, the same link opens the video on YouTube. */
document.querySelectorAll('a[data-film]').forEach((link) => link.addEventListener('click', (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || typeof HTMLDialogElement === 'undefined') return;
  e.preventDefault();
  const player = el('iframe', { title: link.dataset.title, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture' });
  player.src = `https://www.youtube-nocookie.com/embed/${link.dataset.film}?autoplay=1&playsinline=1&rel=0`;
  const close = el('button', { type: 'button', className: 'theatre__close', textContent: 'Close' });
  const theatre = el('dialog', { className: 'theatre' },
    el('div', { className: 'theatre__bar' }, el('p', { textContent: link.dataset.title }), close),
    el('div', { className: 'theatre__stage' }, player));
  theatre.setAttribute('aria-label', link.dataset.title);
  const shut = () => leave(theatre, () => theatre.close());
  close.addEventListener('click', shut);
  theatre.addEventListener('cancel', (event) => { event.preventDefault(); shut(); });
  theatre.addEventListener('click', (event) => { if (event.target.matches('.theatre__stage')) shut(); });
  player.addEventListener('load', () => player.parentElement?.classList.add('is-ready'), { once: true });
  theatre.addEventListener('close', () => { theatre.remove(); link.focus({ preventScroll: true }); });
  document.body.append(theatre);
  theatre.showModal();
}));

/* ---------- Analytics: Google Analytics 4 and Mixpanel, opt-in only ---------- */
// GA4 Measurement ID. Empty = off: no prompt, no request to Google, no cookies.
// Even when set, nothing loads until the visitor chooses "Allow".
const GA4_ID = 'G-W8XZTCT2EJ';
// Mixpanel project token: public by design, it can only send. Empty = off. Data is stored in the EU.
const MP_TOKEN = '92650e192cb81cee59b6be930df00676';
const MP_URL = 'https://api-eu.mixpanel.com/track?ip=0'; // ip=0: no location lookup
const MP_ID_KEY = 'ns-mp-id'; // random visitor ID, made after "Allow", deleted by "No thanks"
const CONSENT_KEY = 'ns-analytics';
// An older "granted" was given for Google Analytics alone, so those visitors are asked once more.
const GRANTED = MP_TOKEN ? 'granted-2' : 'granted';
const PAGE = location.pathname.replace(/^\/|\/$|\.html$/g, '') || 'home';
const GAME = { rollsong: 'Rollsong', beta: 'Rollsong', 'little-leviathans': 'Little Leviathans' }[PAGE];
let counting = false;
const GOOGLE_TAG_ORIGIN = 'https://www.googletagmanager.com';
const ASK_KEY = 'ns-ask-little-leviathans'; // "yes" or "no", then "yes sent" or "no sent"
// The way to the alpha as GA4 events: page_view, trailer_open, then play_alpha (Meta's page, where people
// join) or the form. Each step has its own name, so GA4 needs no setup except the key events.
const GA_STEPS = {
  'Trailer Opened': 'trailer_open',
  'Alpha Link Opened': 'play_alpha',
  'Beta Form Started': { apply: 'alpha_form_start', feedback: 'feedback_form_start' },
  'Beta Form Sent': { apply: 'alpha_form_sent', feedback: 'feedback_form_sent' },
};
if (GA4_ID) initAnalytics();

function initAnalytics() {
  const choice = readChoice();
  if (choice === 'granted') { loadGA4(); startSteps(); }
  else if (choice !== 'denied') askLater();
  document.querySelectorAll('[data-analytics-reset]').forEach((btn) => {
    btn.hidden = false;
    btn.addEventListener('click', showConsent);
  });
  showVisitorId();
  document.addEventListener('ns:analytics-choice', showVisitorId);
}

// The privacy page shows the visitor's own random ID, so that they can ask for their steps to be deleted.
function showVisitorId() {
  const line = document.querySelector('[data-analytics-id]');
  if (!line) return;
  let id = null;
  try { id = localStorage.getItem(MP_ID_KEY); } catch {}
  line.hidden = !id;
  line.querySelector('code').textContent = id ?? '';
}

function saveChoice(value) { try { localStorage.setItem(CONSENT_KEY, value === 'granted' ? GRANTED : value); } catch {} }

function loadGA4() {
  if (window.gtag) { // allowed again after a No on the same page
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    sendAnswer();
    return;
  }
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); }; // GA expects the Arguments object
  window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
  window.gtag('js', new Date());
  window.gtag('config', GA4_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
  const url = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}`;
  // Trusted Types is enforced: this policy admits exactly one script URL.
  const policy = window.trustedTypes?.createPolicy('ns-ga', {
    createScriptURL: (u) => { if (u === url) return u; throw new TypeError('Script URL not allowed'); },
  });
  // gtag.js loads its own follow-up scripts by assigning plain strings, which
  // Trusted Types would block. The default policy lets those through only from
  // the Google tag host; any other URL, and all HTML or script strings, stay blocked.
  if (window.trustedTypes && !window.trustedTypes.defaultPolicy) {
    window.trustedTypes.createPolicy('default', {
      createScriptURL: (u) => {
        try { if (new URL(u, location.href).origin === GOOGLE_TAG_ORIGIN) return u; } catch {}
        return null;
      },
    });
  }
  const script = document.createElement('script');
  script.async = true;
  script.src = policy ? policy.createScriptURL(url) : url;
  document.head.append(script);
  sendAnswer();
}

/* ---------- "Would you like to play this game?" on the Little Leviathans page ----------
   The answer is kept on this device. It goes to GA4 once, and only when the visitor allowed
   analytics. Yes and no are two events, so both show up in GA4 without any setup there. */
initAsk();

function readAnswer() { try { return localStorage.getItem(ASK_KEY) || ''; } catch { return ''; } }
// 'granted', 'denied' or null (not asked yet)
function readChoice() {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return value === GRANTED ? 'granted' : value === 'denied' ? 'denied' : null;
  } catch { return null; }
}

function sendAnswer() {
  const [answer, sent] = readAnswer().split(' ');
  if (!window.gtag || readChoice() !== 'granted' || sent || !['yes', 'no'].includes(answer)) return;
  window.gtag('event', `leviathans_play_${answer}`);
  track('Question Answered', { game: 'Little Leviathans', answer });
  try { localStorage.setItem(ASK_KEY, `${answer} sent`); } catch {}
}

function initAsk() {
  const ask = document.querySelector('[data-ask]');
  if (!ask) return;
  const answers = ask.querySelector('[data-ask-answers]');
  const show = (answer) => {
    const choice = readChoice();
    const note = choice === 'granted' ? 'sent' : choice === 'denied' ? 'off' : 'ask';
    answers.hidden = true;
    ask.querySelectorAll('[data-reply]').forEach((p) => { p.hidden = p.dataset.reply !== answer; });
    ask.querySelectorAll('[data-note]').forEach((p) => { p.hidden = p.dataset.note !== note; });
  };
  const given = () => readAnswer().split(' ')[0];
  if (given()) show(given()); else answers.hidden = false;
  answers.addEventListener('click', (event) => {
    const answer = event.target.closest('[data-answer]')?.dataset.answer;
    if (!answer) return;
    try { localStorage.setItem(ASK_KEY, answer); } catch {}
    sendAnswer();
    show(answer);
    const reply = ask.querySelector('[data-ask-reply]');
    reply.tabIndex = -1; // the pressed button is gone, so keep the keyboard here
    reply.focus({ preventScroll: true });
  });
  document.addEventListener('ns:analytics-choice', () => { if (given()) show(given()); });
}

/* ---------- Mixpanel: a few steps on the way through each game ----------
   One small request per step and no SDK. Names, emails and form contents are never sent. */
function track(event, props = {}) {
  if (!MP_TOKEN || readChoice() !== 'granted') return;
  const step = GA_STEPS[event]?.[props.form] ?? GA_STEPS[event];
  if (typeof step === 'string') window.gtag?.('event', step, { page: PAGE, ...(GAME && { game: GAME }), ...props });
  let id = null;
  try {
    id = localStorage.getItem(MP_ID_KEY);
    if (!id) localStorage.setItem(MP_ID_KEY, id = crypto.randomUUID());
  } catch { return; }
  const properties = {
    token: MP_TOKEN, time: Date.now(), distinct_id: `$device:${id}`, $device_id: id, $insert_id: crypto.randomUUID(),
    page: PAGE, ...(GAME && { game: GAME }), ...props,
  };
  fetch(MP_URL, {
    method: 'POST', keepalive: true, credentials: 'omit',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(JSON.stringify([{ event, properties }]))}`,
  }).catch(() => {}); // blocked or offline: the page does not care
}

function startSteps() {
  if (!MP_TOKEN || counting) return;
  // A page that the browser only prepared ahead is not a visit until it is shown.
  if (document.prerendering) { document.addEventListener('prerenderingchange', startSteps, { once: true }); return; }
  counting = true;
  let from = '';
  try { from = new URL(document.referrer).hostname; } catch {}
  track('Page Viewed', from === location.hostname ? {} : { came_from: from || 'direct' });

  if (GAME && PAGE !== 'beta') {
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        seen.unobserve(e.target);
        track('Section Reached', { section: e.target.id });
      }
    }, { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('main section[id]:not(#top)').forEach((section) => seen.observe(section));
  }
  document.querySelectorAll('a[href^="https://youtu.be/"]').forEach((a) => a.addEventListener('click', () => track('Trailer Opened', { game: a.dataset.game || 'Rollsong', video: a.pathname.slice(1) })));
  document.querySelectorAll('a[href^="https://www.meta.com/s/"]').forEach((a) => a.addEventListener('click', () => track('Alpha Link Opened', { section: a.closest('section[id]')?.id || 'page' })));
  document.querySelector('[data-group-link]')?.addEventListener('click', () => track('Group Link Opened'));
  document.querySelector('[data-rollsong-chime]')?.addEventListener('click', () => track('Chime Played'));
  for (const form of ['apply', 'feedback']) {
    document.getElementById(`beta-${form}-form`)?.addEventListener('input', () => track('Beta Form Started', { form }), { once: true });
  }
  document.addEventListener('ns:form-sent', (e) => track('Beta Form Sent', { form: e.detail }));
}

function revokeGA4() {
  try { localStorage.removeItem(MP_ID_KEY); } catch {}
  window.gtag?.('consent', 'update', { analytics_storage: 'denied' });
  // Remove GA's first-party cookies. GA sets them on the widest domain it can
  // (".northstarstudioz.space"), and a cookie only clears with a matching
  // domain, so clear it host-only and on every parent domain.
  const parts = location.hostname.split('.');
  const domains = [''];
  for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=${parts.slice(i).join('.')}`);
  for (const c of document.cookie.split(';')) {
    const name = c.split('=')[0].trim();
    if (!/^_ga/.test(name)) continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; path=/${d}; SameSite=Lax`;
  }
}

// The question waits until the visitor has started to read, so it never covers the first screen.
function askLater() {
  const ask = () => { if (scrollY > innerHeight * 0.6) { removeEventListener('scroll', ask); showConsent(); } };
  if (document.documentElement.scrollHeight < innerHeight * 1.9) { setTimeout(showConsent, 6000); return; }
  addEventListener('scroll', ask, { passive: true });
  ask();
}

function showConsent() {
  if (document.querySelector('.consent')) return;
  const opener = document.activeElement;
  const box = document.createElement('div');
  box.className = 'consent';
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'Analytics choice');
  const text = document.createElement('p');
  text.append(MP_TOKEN
    ? 'Help improve this site? If you allow it, Google Analytics and Mixpanel count visits and clicks, never your name. '
    : 'Help improve this site with anonymous analytics (Google Analytics)? ');
  const more = document.createElement('a');
  more.href = 'privacy#analytics';
  more.textContent = 'Details';
  text.append(more);
  const actions = document.createElement('div');
  actions.className = 'consent__actions';
  const choose = (value) => {
    saveChoice(value);
    if (value === 'granted') { loadGA4(); startSteps(); } else revokeGA4();
    document.dispatchEvent(new Event('ns:analytics-choice'));
    // The keyboard goes back to where it was, not to the top of the page.
    const back = opener && opener !== document.body ? opener : document.querySelector('main');
    if (box.contains(document.activeElement)) { if (back.matches('main')) back.tabIndex = -1; back.focus({ preventScroll: true }); }
    leave(box, () => box.remove());
  };
  for (const [label, value, cls] of [['Allow', 'granted', 'btn'], ['No thanks', 'denied', 'btn btn--ghost']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `${cls} consent__btn`;
    b.textContent = label;
    b.addEventListener('click', () => choose(value));
    actions.append(b);
  }
  box.append(text, actions);
  document.body.append(box);
}

/* ---------- Hear it land: a short synthesized sound for each material ----------
   Nothing plays until a button is pressed, and the audio engine is only created then. Wood is a dry
   knock, brass a ringing tone with overtones, ceramic a bright, quick clink. */
function initMaterials() {
  const card = document.querySelector('[data-materials]');
  if (!card) return;
  const row = document.createElement('div');
  row.className = 'materials';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Hear each material');
  let audio = null;
  const voices = {
    wood: (ctx, t) => {
      tone(ctx, t, 190, 0.07, 0.5, 'sine');
      tone(ctx, t, 520, 0.035, 0.25, 'triangle');
      noise(ctx, t, 0.04, 1400, 0.35);
    },
    brass: (ctx, t) => {
      for (const [mult, gain] of [[1, 0.3], [2.01, 0.18], [3.02, 0.1], [4.2, 0.05]]) tone(ctx, t, 392 * mult, 1.4, gain, 'sine');
    },
    ceramic: (ctx, t) => {
      for (const [freq, gain] of [[2400, 0.2], [3650, 0.14], [5100, 0.08]]) tone(ctx, t, freq, 0.28, gain, 'sine');
      noise(ctx, t, 0.012, 6000, 0.2);
    },
  };
  function tone(ctx, t, freq, length, gain, type) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }
  function noise(ctx, t, length, freq, gain) {
    const frames = Math.max(1, Math.floor(ctx.sampleRate * length));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    src.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(t);
  }
  for (const [id, label, hint] of [['wood', 'Wood', 'Play the sound of wood'], ['brass', 'Brass', 'Play the sound of brass'], ['ceramic', 'Ceramic', 'Play the sound of ceramic']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'material';
    button.textContent = label;
    button.setAttribute('aria-label', hint);
    button.addEventListener('click', () => {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audio ??= new Ctx();
      audio.resume?.();
      voices[id](audio, audio.currentTime + 0.01);
      button.classList.remove('is-ping');
      void button.offsetWidth; // restart the ring on a second press
      button.classList.add('is-ping');
    });
    row.append(button);
  }
  card.append(row);
}
initMaterials();

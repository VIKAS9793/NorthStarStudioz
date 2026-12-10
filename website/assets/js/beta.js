// NorthStar Studioz — zero-backend Closed Beta application & playtest feedback composer.
// Runs strictly in browser memory: stores nothing in localStorage/cookies and sends nothing
// unless the visitor explicitly launches their mail client or copies the text themselves.

const STUDIO_EMAIL = 'studioznorthstar@gmail.com';
const MAX_MAILTO_BODY = 1600;

/* ---------- Polite screen-reader announcer (one centralized region for field errors) ---------- */
const announcer = document.createElement('div');
announcer.setAttribute('aria-live', 'polite');
announcer.className = 'visually-hidden';
document.body.append(announcer);

let announceTimer;
let announcedField;
const flagged = new WeakSet();
const announced = new WeakSet();
const interacted = new WeakSet();

const spokenText = (node) => {
  const copy = node.cloneNode(true);
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
    n.replaceWith(`${n.getAttribute('aria-label')}: `);
  });
  return copy.textContent.replace(/\s+/g, ' ').trim();
};

const linkError = (el, shown) => {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
};

const announceError = (el) => {
  const error = document.getElementById(el.dataset.error);
  if (!error) return;
  const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
  clearTimeout(announceTimer);
  announcer.textContent = '';
  announcedField = el;
  announceTimer = setTimeout(() => {
    announcer.textContent = label + spokenText(error);
  }, 500);
};

const isControl = (el) => Boolean(el?.matches?.('input, select, textarea'));

const syncAria = (el, announce = false, forceShow = false) => {
  if (!isControl(el)) return;
  const valid = el.validity.valid;
  const showInvalid = !valid && (forceShow || el.matches(':user-invalid') || interacted.has(el));
  if (showInvalid) {
    el.classList.add('user-invalid-fallback');
    el.setAttribute('aria-invalid', 'true');
    linkError(el, true);
    flagged.add(el);
    if (announce && !announced.has(el)) {
      announceError(el);
      announced.add(el);
    }
  } else if (valid || flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
    el.classList.remove('user-invalid-fallback');
    el.setAttribute('aria-invalid', 'false');
    linkError(el, false);
    flagged.delete(el);
    announced.delete(el);
    if (announcedField === el) {
      clearTimeout(announceTimer);
      announcer.textContent = '';
    }
  }
};

document.querySelectorAll('#beta-apply-form input, #beta-apply-form textarea, #beta-feedback-form input, #beta-feedback-form textarea')
  .forEach((el) => syncAria(el));

document.addEventListener('blur', (e) => {
  if (!isControl(e.target)) return;
  if (e.target.value || e.target.checked || interacted.has(e.target)) {
    interacted.add(e.target);
    syncAria(e.target, true, true);
  }
}, true);

document.addEventListener('input', (e) => {
  if (!isControl(e.target)) return;
  interacted.add(e.target);
  const valid = e.target.validity.valid;
  if (e.target.getAttribute('aria-invalid') === 'true' || valid) {
    syncAria(e.target, false, !valid && e.target.classList.contains('user-invalid-fallback'));
  }
});

document.addEventListener('change', (e) => {
  if (!isControl(e.target)) return;
  interacted.add(e.target);
  syncAria(e.target, true, !e.target.validity.valid);
}, true);

document.addEventListener('invalid', (e) => {
  if (!isControl(e.target)) return;
  interacted.add(e.target);
  announced.add(e.target);
  syncAria(e.target, false, true);
}, true);

document.addEventListener('reset', (e) => {
  if (!e.target?.elements) return;
  setTimeout(() => {
    for (const el of e.target.elements) {
      interacted.delete(el);
      syncAria(el, false, false);
    }
  });
}, true);

/* ---------- Copy buttons (Invoker Commands with fallback + VoiceOver deduplication) ---------- */
const copyTimers = new WeakMap();
let lastCopyMessage = '';

function legacyCopy(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

function reportCopy(button, ok) {
  const tip = button.nextElementSibling;
  if (!tip) return;
  clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Copied to clipboard' : 'Copy failed — select text below manually';
  if (message === lastCopyMessage) message += '\u00A0';
  lastCopyMessage = message;
  tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    tip.textContent = message;
  });
  copyTimers.set(button, setTimeout(() => {
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    tip.textContent = '';
  }, 2600));
}

async function copyTarget(button, target) {
  const text = target.matches('input, textarea') ? target.value : target.textContent.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopy(button, true);
  } catch {
    if (legacyCopy(text)) reportCopy(button, true);
    else reportCopy(button, false);
  }
}

document.addEventListener('command', (event) => {
  if (event.command?.startsWith('--copy')) copyTarget(event.source, event.target);
}, true);

if (!('CommandEvent' in window)) {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    const button = event.target.closest('button[command^="--copy"]');
    if (!button) return;
    const target = document.getElementById(button.getAttribute('commandfor'));
    if (target) copyTarget(button, target);
  });
}

/* ---------- Report formatting & mailto helpers ---------- */
function checkedValue(form, name, fallback = 'Not specified') {
  return form.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
}

function valueOr(form, id, fallback = 'None') {
  const val = form.querySelector(`#${id}`)?.value.trim();
  return val || fallback;
}

function buildMailto(subject, body) {
  const normalized = body.replace(/\r?\n/g, '\r\n');
  const trimmed = normalized.length > MAX_MAILTO_BODY
    ? `${normalized.slice(0, MAX_MAILTO_BODY)}\r\n\r\n[Truncated for email URL limit — use Copy Report to paste full notes]`
    : normalized;
  return `mailto:${STUDIO_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(trimmed)}`;
}

function validateAndFocusFirstInvalid(form) {
  let firstBad = null;
  for (const el of form.elements) {
    if (!isControl(el)) continue;
    if (!el.validity.valid) {
      interacted.add(el);
      announced.add(el);
      syncAria(el, false, true);
      firstBad ??= el;
    } else {
      syncAria(el, false, false);
    }
  }
  if (firstBad) {
    firstBad.focus();
    return false;
  }
  return true;
}

function wireComposer({ formId, previewId, statusId, mailtoFallbackId, subject, buildBody }) {
  const form = document.getElementById(formId);
  const preview = document.getElementById(previewId);
  const status = document.getElementById(statusId);
  const fallbackLink = mailtoFallbackId ? document.getElementById(mailtoFallbackId) : null;
  if (!form || !preview) return;

  const updatePreview = () => {
    const body = buildBody(form);
    preview.textContent = body;
    if (fallbackLink) fallbackLink.href = buildMailto(subject, body);
  };
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  form.addEventListener('reset', () => setTimeout(updatePreview));
  updatePreview();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateAndFocusFirstInvalid(form)) {
      if (status) status.textContent = 'Please fix the highlighted fields above before sending.';
      return;
    }
    const body = buildBody(form);
    const href = buildMailto(subject, body);
    preview.textContent = body;
    if (fallbackLink) fallbackLink.href = href;
    const details = preview.closest('details');
    if (details) details.open = true;
    if (status) {
      status.textContent = 'Opening your email app. If nothing opens in Horizon Browser, tap Copy instead and email studioznorthstar@gmail.com.';
    }
    window.location.href = href;
  });
}

wireComposer({
  formId: 'beta-apply-form',
  previewId: 'apply-preview',
  statusId: 'apply-status',
  mailtoFallbackId: 'apply-mailto-fallback',
  subject: 'Rollsong V0.2 Closed Beta Request',
  buildBody: (form) => {
    const creditOptIn = form.querySelector('#apply-credit-optin')?.checked;
    const creditName = valueOr(form, 'apply-credit-name', 'Not provided yet');
    const commitChecked = form.querySelector('#apply-commit')?.checked ? 'Yes — committed to 7 days, min 15 min/day' : 'No';
    return [
      'Rollsong V0.2 Closed Beta Application',
      '-------------------------------------',
      `Headset model: ${checkedValue(form, 'headset')}`,
      `Preferred input: ${checkedValue(form, 'input_mode')}`,
      `Meta Horizon account email: ${valueOr(form, 'apply-email', '[enter your Meta account email]')}`,
      `Country / time zone: ${valueOr(form, 'apply-region', 'Not provided')}`,
      `1-week playtest mandate (7 days, min 15 min/day): ${commitChecked}`,
      `Founding 10 release credit opt-in (after 1-week playtest & feedback): ${creditOptIn ? `Yes (${creditName})` : 'No / keep private'}`,
      `Age 13+ & Beta Privacy/Terms accepted: ${form.querySelector('#apply-consent')?.checked ? 'Yes' : 'No'}`,
    ].join('\n');
  },
});

wireComposer({
  formId: 'beta-feedback-form',
  previewId: 'fb-preview',
  statusId: 'fb-status',
  mailtoFallbackId: 'fb-mailto-fallback',
  subject: 'Rollsong V0.2 Playtest Feedback',
  buildBody: (form) => {
    const creditOptIn = form.querySelector('#fb-credit-optin')?.checked;
    const creditName = valueOr(form, 'fb-credit-name', 'Not specified');
    return [
      'Rollsong V0.2 Playtest Feedback',
      '-------------------------------',
      `Headset used: ${checkedValue(form, 'fb_headset')}`,
      `Highest track reached: ${checkedValue(form, 'fb_track')}`,
      `Easy to understand without help?: ${checkedValue(form, 'fb_clarity')}`,
      `Hand grab, rotate & snap feel: ${valueOr(form, 'fb-grab', 'No notes')}`,
      `Buttons, Table Height & passthrough clarity: ${valueOr(form, 'fb-comfort', 'No notes')}`,
      `Performance, glitches or fatigue: ${valueOr(form, 'fb-perf', 'None noticed')}`,
      `Would you play more tracks?: ${checkedValue(form, 'fb_more')}`,
      `Non-gamer reaction / extra notes: ${valueOr(form, 'fb-notes', 'No extra notes')}`,
      `Optional clip URL: ${valueOr(form, 'fb-clip', 'None')}`,
      `Release credit permission: ${creditOptIn ? `Yes (${creditName})` : 'Keep anonymous'}`,
    ].join('\n');
  },
});

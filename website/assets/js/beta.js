// NorthStar Studioz — Closed Alpha application & playtest feedback handler.
// Submits via Cloudflare Pages Functions (/api/beta-status, /api/beta-apply, /api/beta-feedback)
// with lazy-loaded Turnstile (Trusted Types), strict client/edge validation, and live cohort tracking.

const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const IS_LOCAL_LOOPBACK = location.hostname === '127.0.0.1' || location.hostname === 'localhost';

const MEANINGFUL_TEXT_RULES = {
  'fb-grab': {
    minChars: 12,
    minWords: 2,
    message: 'Enter at least 12 meaningful characters (2+ words) on hand grab, rotate, and snap feel.',
  },
  'fb-comfort': {
    minChars: 12,
    minWords: 2,
    message: 'Enter at least 12 meaningful characters (2+ words) on buttons, Table Height, and passthrough.',
  },
  'fb-perf': {
    minChars: 5,
    minWords: 1,
    message: 'Enter a brief performance/fatigue note (min 5 characters, e.g. "Smooth, no issues").',
  },
  'fb-notes': {
    minChars: 8,
    minWords: 2,
    message: 'Enter at least 8 meaningful characters (2+ words) sharing your playtest takeaway.',
  },
};

let cohortState = {
  foundingLimit: 10,
  foundingUsed: 1,
  foundingRemaining: 9,
  foundingFull: false,
  generalCount: 0,
};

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

const syncCustomValidity = (el) => {
  if (!isControl(el)) return;
  if (el.id === 'fb-ticket' && el.value) {
    const upper = el.value.trim().toUpperCase();
    if (el.value !== upper) el.value = upper;
  }
  const rule = MEANINGFUL_TEXT_RULES[el.id];
  if (!rule) return;

  const trimmed = el.value.trim();
  if (!trimmed) {
    el.setCustomValidity('');
    return;
  }
  if (/(.)\1{5,}/.test(trimmed)) {
    el.setCustomValidity('Please enter genuine playtest notes rather than repeated characters.');
    return;
  }
  const words = trimmed.match(/[a-z0-9]{2,}/gi) || [];
  const distinctWords = new Set(words.map((w) => w.toLowerCase()));
  if (trimmed.length >= rule.minChars && distinctWords.size < rule.minWords) {
    el.setCustomValidity(rule.message);
    return;
  }
  el.setCustomValidity('');
};

const syncAria = (el, announce = false, forceShow = false) => {
  if (!isControl(el)) return;
  syncCustomValidity(el);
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
  syncCustomValidity(e.target);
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
      el.setCustomValidity?.('');
      syncAria(el, false, false);
    }
  });
}, true);

/* ---------- Lazy Turnstile loader & explicit renderer (Trusted Types safe, zero cold-load cost) ---------- */
const turnstileWidgets = new Map();
let turnstileScriptRequested = false;
let turnstilePolicy = null;
let turnstileLoadFailed = false;

function initTurnstiles() {
  if (!window.turnstile?.render) return false;
  for (const slot of document.querySelectorAll('.turnstile-slot[data-sitekey]')) {
    if (turnstileWidgets.has(slot.id)) continue;
    const id = window.turnstile.render(`#${slot.id}`, {
      sitekey: slot.dataset.sitekey,
      action: slot.dataset.action || 'submit',
      theme: 'dark',
    });
    if (id !== undefined) turnstileWidgets.set(slot.id, id);
  }
  return true;
}

function getTurnstileScriptUrl() {
  if (!window.trustedTypes?.createPolicy) return TURNSTILE_SCRIPT_URL;
  if (!turnstilePolicy) {
    turnstilePolicy = window.trustedTypes.createPolicy('ns-turnstile', {
      createScriptURL: (u) => {
        if (u === TURNSTILE_SCRIPT_URL) return u;
        throw new TypeError('Turnstile script URL not allowed');
      },
    });
  }
  return turnstilePolicy.createScriptURL(TURNSTILE_SCRIPT_URL);
}

function ensureTurnstileLoaded() {
  if (initTurnstiles() || turnstileScriptRequested || turnstileLoadFailed) return;
  turnstileScriptRequested = true;

  let scriptUrl;
  try {
    scriptUrl = getTurnstileScriptUrl();
  } catch {
    turnstileScriptRequested = false;
    return;
  }

  const script = document.createElement('script');
  script.src = scriptUrl;
  script.async = true;
  script.defer = true;
  script.addEventListener('load', () => { initTurnstiles(); }, { once: true });
  script.addEventListener('error', () => {
    turnstileScriptRequested = false;
    turnstileLoadFailed = true;
  }, { once: true });
  document.head.append(script);
}

for (const formEl of document.querySelectorAll('#beta-apply-form, #beta-feedback-form')) {
  formEl.addEventListener('pointerdown', ensureTurnstileLoaded, { passive: true });
  formEl.addEventListener('focusin', ensureTurnstileLoaded, { passive: true });
}

/* ---------- Dynamic Cohort Banner & Founding 10 Overflow Handling ---------- */
function applyCohortUI(state) {
  cohortState = { ...cohortState, ...state };
  const banner = document.getElementById('cohort-banner');
  const commitLabel = document.getElementById('apply-commit-label');
  const commitErrorText = document.getElementById('apply-commit-error-text');
  const creditOptinField = document.getElementById('apply-credit-optin-field');
  const creditOptin = document.getElementById('apply-credit-optin');
  const creditNameField = document.getElementById('apply-credit-name-field');
  const creditName = document.getElementById('apply-credit-name');
  const submitBtn = document.getElementById('apply-submit-btn');

  if (banner) {
    banner.classList.toggle('cohort-banner--full', Boolean(cohortState.foundingFull));
    const p = document.createElement('p');
    const strong = document.createElement('strong');
    if (cohortState.foundingFull) {
      strong.textContent = `Founding 10 Cohort Full (${cohortState.foundingLimit}/${cohortState.foundingLimit} Assigned) · General Alpha Welcome:`;
      p.append(
        strong,
        ' all 10 Founding Playtester credit slots are filled, and you are warmly invited to join General Alpha below, play Rollsong V0.2 at your own pace, and share feedback that helps polish the Meta Store launch.',
      );
    } else {
      strong.textContent = `Founding 10 Cohort · ${cohortState.foundingRemaining} of ${cohortState.foundingLimit} Slots Open:`;
      const generalTag = document.createElement('strong');
      generalTag.textContent = 'General Alpha';
      p.append(
        strong,
        ' apply below (18+, 1 Meta account & Quest 3/3S per slot) as rolling Closed Alpha waves open. The first 10 verified testers who complete Day 7 with in-headset proof earn a launch credit; once all 10 fill, new signups join ',
        generalTag,
        '.',
      );
    }
    banner.replaceChildren(p);
  }

  if (commitLabel) {
    if (cohortState.foundingFull) {
      const strong = document.createElement('strong');
      strong.textContent = 'General Alpha participation:';
      const star = document.createElement('span');
      star.setAttribute('aria-hidden', 'true');
      star.textContent = '*';
      commitLabel.replaceChildren(
        strong,
        ' I want to join the General Alpha pool, playtest Rollsong V0.2 at my own pace, and share honest feedback (Founding 10 daily mandate not required). ',
        star,
      );
    } else {
      const strong1 = document.createElement('strong');
      strong1.textContent = 'Mandatory playtest commitment:';
      const strong2 = document.createElement('strong');
      strong2.textContent = '1 week (7 days), minimum 15 minutes daily';
      const star = document.createElement('span');
      star.setAttribute('aria-hidden', 'true');
      star.textContent = '*';
      commitLabel.replaceChildren(
        strong1,
        ' I commit to testing Rollsong for at least ',
        strong2,
        ', and sharing honest feedback. ',
        star,
      );
    }
  }

  if (commitErrorText) {
    commitErrorText.textContent = cohortState.foundingFull
      ? 'Confirm your General Alpha participation before applying.'
      : 'You must confirm the 1-week (minimum 15 minutes daily) playtest commitment to apply.';
  }

  if (creditOptinField) creditOptinField.hidden = Boolean(cohortState.foundingFull);
  if (creditOptin) {
    creditOptin.disabled = Boolean(cohortState.foundingFull);
    if (cohortState.foundingFull) creditOptin.checked = false;
  }
  if (creditNameField) creditNameField.hidden = Boolean(cohortState.foundingFull);
  if (creditName) {
    creditName.disabled = Boolean(cohortState.foundingFull);
    if (cohortState.foundingFull) creditName.value = '';
  }

  if (submitBtn) {
    const label = cohortState.foundingFull ? 'Join General Alpha Pool' : 'Reserve Alpha Ticket';
    submitBtn.dataset.defaultLabel = label;
    if (!submitBtn.disabled) submitBtn.textContent = label;
  }
}

async function syncCohortStatus() {
  if (IS_LOCAL_LOOPBACK) {
    const previewMode = new URLSearchParams(location.search).get('beta_cohort');
    if (previewMode === 'full') {
      applyCohortUI({ foundingUsed: 10, foundingRemaining: 0, foundingFull: true });
    }
    return;
  }
  try {
    const response = await fetch('/api/beta-status', { headers: { Accept: 'application/json' } });
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data?.foundingLimit === 'number') {
      applyCohortUI(data);
    }
  } catch {
    // Keep server-seeded HTML defaults when status endpoint is temporarily unreachable.
  }
}

/* ---------- Form Wiring ---------- */
function checkedValue(form, name, fallback = 'Not specified') {
  return form.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
}

function setStatus(el, text, variant = '') {
  if (!el) return;
  el.classList.remove('form-status--ok', 'form-status--error');
  if (variant) el.classList.add(variant);
  el.textContent = text;
}

function validateAndFocusFirstInvalid(form) {
  let firstBad = null;
  for (const el of form.elements) {
    if (!isControl(el) || el.disabled) continue;
    syncCustomValidity(el);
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

/* The form gives way to a short thank-you: what happened, the number to keep, and what comes next. */
function showDone(form, doneId, { title, lede, label, id, steps, note }) {
  const panel = document.getElementById(doneId);
  if (!panel) return;
  const put = (part, text) => {
    const el = document.getElementById(`${doneId}-${part}`);
    el.textContent = text;
    el.hidden = !text;
  };
  put('title', title);
  put('lede', lede);
  put('label', label);
  put('id', id);
  put('note', note);
  document.getElementById(`${doneId}-steps`).replaceChildren(...steps.map((step) => {
    const li = document.createElement('li');
    li.textContent = step;
    return li;
  }));
  form.hidden = true;
  panel.hidden = false;
  panel.focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'center' });
}

function wireEdgeForm({
  formId,
  submitBtnId,
  doneId,
  statusId,
  turnstileSlotId,
  endpoint,
  buildPayload,
  onSuccess,
}) {
  const form = document.getElementById(formId);
  const submitBtn = document.getElementById(submitBtnId);
  const status = document.getElementById(statusId);
  if (!form) return;

  let submitting = false;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    ensureTurnstileLoaded();

    if (!validateAndFocusFirstInvalid(form)) {
      setStatus(status, 'A few answers are missing. They’re marked above.', 'form-status--error');
      return;
    }

    const tokenInput = form.querySelector('input[name="cf-turnstile-response"]');
    const turnstileToken = tokenInput?.value || '';

    if (!turnstileToken && !IS_LOCAL_LOOPBACK) {
      setStatus(status, 'Please wait for the “Success!” tick in the box above, then try again.', 'form-status--error');
      return;
    }

    submitting = true;
    const origLabel = submitBtn?.dataset.defaultLabel || submitBtn?.textContent || '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.setAttribute('aria-busy', 'true');
      submitBtn.textContent = 'Sending…';
    }
    setStatus(status, 'Sending…');

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildPayload(form), turnstileToken }),
      });

      const contentType = response.headers.get('content-type') || '';
      const result = contentType.includes('application/json') ? await response.json() : null;

      if (response.ok && result?.ok) {
        setStatus(status, '');
        showDone(form, doneId, onSuccess(result, form));
        document.dispatchEvent(new CustomEvent('ns:form-sent', { detail: endpoint.split('-').pop() })); // counted in site.js, only after Allow
        return;
      }

      if (IS_LOCAL_LOOPBACK && (response.status === 404 || response.status === 405 || response.status === 501)) {
        setStatus(status, 'Local copy: the form is filled in correctly, but it only sends on northstarstudioz.space.', 'form-status--ok');
        return;
      }

      setStatus(status, result?.error || 'Sorry, that didn’t go through. Please try again, or write to studioznorthstar@gmail.com.', 'form-status--error');
    } catch {
      setStatus(status, 'We couldn’t reach the server. Your answers are still here: check your connection and try again.', 'form-status--error');
    } finally {
      submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.removeAttribute('aria-busy');
        submitBtn.textContent = submitBtn.dataset.defaultLabel || origLabel;
      }
      const widgetId = turnstileWidgets.get(turnstileSlotId);
      if (widgetId !== undefined && window.turnstile?.reset) {
        window.turnstile.reset(widgetId);
      }
    }
  });
}

for (const [nameId, optinId] of [['apply-credit-name', 'apply-credit-optin'], ['fb-credit-name', 'fb-credit-optin']]) {
  const nameInput = document.getElementById(nameId);
  const optinInput = document.getElementById(optinId);
  if (nameInput && optinInput) {
    nameInput.addEventListener('input', () => {
      if (!optinInput.disabled && nameInput.value.trim().length > 0 && !optinInput.checked) {
        optinInput.checked = true;
      }
    });
  }
}

wireEdgeForm({
  formId: 'beta-apply-form',
  submitBtnId: 'apply-submit-btn',
  doneId: 'apply-done',
  statusId: 'apply-status',
  turnstileSlotId: 'apply-turnstile',
  endpoint: '/api/beta-apply',
  buildPayload: (form) => {
    const creditName = cohortState.foundingFull ? '' : (form.querySelector('#apply-credit-name')?.value.trim() || '');
    const creditOptIn = !cohortState.foundingFull && (Boolean(form.querySelector('#apply-credit-optin')?.checked) || creditName.length > 0);
    return {
      headset: checkedValue(form, 'headset'),
      inputMode: checkedValue(form, 'input_mode'),
      metaEmail: form.querySelector('#apply-email')?.value.trim() || '',
      region: form.querySelector('#apply-region')?.value.trim() || '',
      commitMandate: !cohortState.foundingFull && Boolean(form.querySelector('#apply-commit')?.checked),
      generalVoluntary: cohortState.foundingFull && Boolean(form.querySelector('#apply-commit')?.checked),
      creditOptIn,
      creditName,
      consentTerms: Boolean(form.querySelector('#apply-consent')?.checked),
    };
  },
  onSuccess: (res, form) => {
    const ticketInput = document.getElementById('fb-ticket');
    const fbEmailInput = document.getElementById('fb-email');
    const fbCreditOptin = document.getElementById('fb-credit-optin');
    const fbCreditName = document.getElementById('fb-credit-name');
    const appliedEmail = form.querySelector('#apply-email')?.value.trim() || '';
    const appliedCreditName = form.querySelector('#apply-credit-name')?.value.trim() || '';
    const appliedCreditOptin = Boolean(form.querySelector('#apply-credit-optin')?.checked) || appliedCreditName.length > 0;
    if (ticketInput && !ticketInput.value && res.ticketId) ticketInput.value = res.ticketId;
    if (fbEmailInput && !fbEmailInput.value && appliedEmail) fbEmailInput.value = appliedEmail;
    if (fbCreditOptin && appliedCreditOptin && !fbCreditOptin.checked) fbCreditOptin.checked = true;
    if (fbCreditName && !fbCreditName.value && appliedCreditName) fbCreditName.value = appliedCreditName;

    if (typeof res.foundingFull === 'boolean') {
      applyCohortUI({
        foundingFull: res.foundingFull,
        foundingUsed: res.foundingUsed ?? cohortState.foundingUsed,
        foundingRemaining: Math.max(0, cohortState.foundingLimit - (res.foundingUsed ?? cohortState.foundingUsed)),
      });
    }
    const general = res.cohortTier === 'general_beta';
    return {
      title: 'You’re on the list.',
      lede: `Thank you for offering to test Rollsong. A confirmation is on its way to ${appliedEmail}.`,
      label: 'Your ticket',
      id: res.ticketId,
      steps: [
        'Watch that inbox for your invite from Meta. Invites go out in small groups, so it may take a little while.',
        general
          ? 'Install Rollsong from the invite and play whenever you like.'
          : 'Install Rollsong from the invite and play for 7 days, at least 15 minutes a day.',
        general
          ? 'Tell us what you think with the feedback form below.'
          : 'Send your feedback with the form below, with proof from your headset that you played.',
      ],
      note: general
        ? 'All 10 launch credit places are taken for now, but your feedback still shapes the game. No email after a few minutes? Check your spam folder.'
        : 'The first 10 testers to finish earn a launch credit. No email after a few minutes? Check your spam folder.',
    };
  },
});

wireEdgeForm({
  formId: 'beta-feedback-form',
  submitBtnId: 'fb-submit-btn',
  doneId: 'fb-done',
  statusId: 'fb-status',
  turnstileSlotId: 'fb-turnstile',
  endpoint: '/api/beta-feedback',
  buildPayload: (form) => {
    const creditName = form.querySelector('#fb-credit-name')?.value.trim() || '';
    const creditOptIn = Boolean(form.querySelector('#fb-credit-optin')?.checked) || creditName.length > 0;
    return {
      email: form.querySelector('#fb-email')?.value.trim() || '',
      ticketId: (form.querySelector('#fb-ticket')?.value.trim() || '').toUpperCase(),
      headset: checkedValue(form, 'fb_headset'),
      trackReached: checkedValue(form, 'fb_track'),
      clarity: checkedValue(form, 'fb_clarity'),
      grabNotes: form.querySelector('#fb-grab')?.value.trim() || '',
      comfortNotes: form.querySelector('#fb-comfort')?.value.trim() || '',
      perfNotes: form.querySelector('#fb-perf')?.value.trim() || '',
      moreTracks: checkedValue(form, 'fb_more'),
      extraNotes: form.querySelector('#fb-notes')?.value.trim() || '',
      clipUrl: form.querySelector('#fb-clip')?.value.trim() || '',
      creditOptIn,
      creditName,
    };
  },
  onSuccess: (res, form) => ({
    title: 'Thank you. Your feedback is in.',
    lede: `Every answer gets read, and it helps decide what to fix before launch. A confirmation is on its way to ${form.querySelector('#fb-email')?.value.trim()}.`,
    label: 'Your report',
    id: res.reportId,
    steps: [],
    note: res.cohortTier === 'founding_candidate'
      ? 'Next, we check your week of play and your proof from the headset. If you’re among the first 10 to finish, your launch credit is confirmed.'
      : '',
  }),
});

void syncCohortStatus();

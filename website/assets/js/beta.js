// NorthStar Studioz — Closed Beta application & playtest feedback handler.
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
      strong.textContent = `Founding 10 Cohort Full (${cohortState.foundingLimit}/${cohortState.foundingLimit} Assigned) · General Open Beta Welcome:`;
      p.append(
        strong,
        ' all 10 Founding Playtester credit slots are filled, and you are warmly invited to join General Open Beta below, play Rollsong V0.2 at your own pace, and share feedback that helps polish the Meta Store launch.',
      );
    } else {
      strong.textContent = `Founding 10 Cohort · ${cohortState.foundingRemaining} of ${cohortState.foundingLimit} Slots Open:`;
      const generalTag = document.createElement('strong');
      generalTag.textContent = 'General Open Beta';
      p.append(
        strong,
        ' apply below (18+, 1 Meta account & Quest 3/3S per slot) as rolling Closed Beta waves open. The first 10 verified testers who complete Day 7 with in-headset proof earn a launch credit; once all 10 fill, new signups join ',
        generalTag,
        '.',
      );
    }
    banner.replaceChildren(p);
  }

  if (commitLabel) {
    if (cohortState.foundingFull) {
      const strong = document.createElement('strong');
      strong.textContent = 'General Beta participation:';
      const star = document.createElement('span');
      star.setAttribute('aria-hidden', 'true');
      star.textContent = '*';
      commitLabel.replaceChildren(
        strong,
        ' I want to join the General Open Beta pool, playtest Rollsong V0.2 at my own pace, and share honest feedback (Founding 10 daily mandate not required). ',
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
      ? 'Confirm your General Beta participation before applying.'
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
    const label = cohortState.foundingFull ? 'Join General Beta Pool' : 'Reserve Beta Ticket';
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

function valueOr(form, id, fallback = 'None') {
  const val = form.querySelector(`#${id}`)?.value.trim();
  return val || fallback;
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

function wireEdgeForm({
  formId,
  submitBtnId,
  previewId,
  statusId,
  turnstileSlotId,
  endpoint,
  buildPayload,
  buildBody,
  onSuccessText,
}) {
  const form = document.getElementById(formId);
  const submitBtn = document.getElementById(submitBtnId);
  const preview = document.getElementById(previewId);
  const status = document.getElementById(statusId);
  if (!form || !preview) return null;

  let serverMeta = null;

  const updatePreview = (meta = serverMeta) => {
    preview.textContent = buildBody(form, meta);
  };

  form.addEventListener('input', () => {
    serverMeta = null;
    updatePreview(null);
  });
  form.addEventListener('change', () => {
    serverMeta = null;
    updatePreview(null);
  });
  form.addEventListener('reset', () => {
    serverMeta = null;
    setTimeout(() => updatePreview(null));
  });
  updatePreview(null);

  let submitting = false;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    ensureTurnstileLoaded();

    if (!validateAndFocusFirstInvalid(form)) {
      setStatus(status, 'Please complete all highlighted required fields before submitting.', 'form-status--error');
      return;
    }

    const tokenInput = form.querySelector('input[name="cf-turnstile-response"]');
    const turnstileToken = tokenInput?.value || '';

    if (!turnstileToken && !IS_LOCAL_LOOPBACK) {
      setStatus(status, 'Please complete the Cloudflare verification check above, then submit again.', 'form-status--error');
      return;
    }

    submitting = true;
    const origLabel = submitBtn?.dataset.defaultLabel || submitBtn?.textContent || '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.setAttribute('aria-busy', 'true');
      submitBtn.textContent = 'Verifying & Saving...';
    }
    setStatus(status, 'Verifying request...');

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildPayload(form), turnstileToken }),
      });

      const contentType = response.headers.get('content-type') || '';
      const result = contentType.includes('application/json') ? await response.json() : null;

      if (response.ok && result?.ok) {
        serverMeta = result;
        updatePreview(result);
        const details = preview.closest('details');
        if (details) details.open = true;
        setStatus(status, onSuccessText(result, form), 'form-status--ok');
        document.dispatchEvent(new CustomEvent('ns:form-sent', { detail: endpoint.split('-').pop() })); // counted in site.js, only after Allow
        return;
      }

      if (IS_LOCAL_LOOPBACK && (response.status === 404 || response.status === 405 || response.status === 501)) {
        updatePreview(null);
        const details = preview.closest('details');
        if (details) details.open = true;
        setStatus(
          status,
          'Local static preview mode: Cloudflare Pages Functions & D1 run live on northstarstudioz.space; summary preview updated below.',
          'form-status--ok',
        );
        return;
      }

      setStatus(status, result?.error || 'Could not save submission. Please retry or email studioznorthstar@gmail.com.', 'form-status--error');
    } catch {
      setStatus(status, 'Network error reaching Beta service. Check your connection and retry.', 'form-status--error');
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

  return updatePreview;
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

const refreshApplyPreview = wireEdgeForm({
  formId: 'beta-apply-form',
  submitBtnId: 'apply-submit-btn',
  previewId: 'apply-preview',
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
  buildBody: (form, meta) => {
    const isGeneral = (meta?.cohortTier || (cohortState.foundingFull ? 'general_beta' : 'founding_candidate')) === 'general_beta';
    const typedCredit = form.querySelector('#apply-credit-name')?.value.trim() || '';
    const creditOptIn = !isGeneral && (Boolean(form.querySelector('#apply-credit-optin')?.checked) || typedCredit.length > 0);
    const creditName = typedCredit || 'Not provided yet';
    const commitChecked = form.querySelector('#apply-commit')?.checked;
    const lines = [
      'Rollsong V0.2 Closed Beta Application',
      '-------------------------------------',
    ];
    if (meta?.ticketId) {
      const tierText = meta.cohortTier === 'general_beta' ? 'General Open Beta Pool' : 'Founding 10 Candidate Queue';
      lines.push(`Queue Ticket ID: ${meta.ticketId}`);
      lines.push(`Cohort Tier: ${tierText} | EdgeSig: ${meta.verifySig}`);
    }
    lines.push(
      `Headset model: ${checkedValue(form, 'headset')}`,
      `Preferred input: ${checkedValue(form, 'input_mode')}`,
      `Meta Horizon account email: ${valueOr(form, 'apply-email', '[enter your Meta account email]')}`,
      `Country / time zone: ${valueOr(form, 'apply-region', 'Not provided')}`,
      isGeneral
        ? `General Beta participation: ${commitChecked ? 'Yes — testing voluntarily at my own pace' : 'No'}`
        : `1-week playtest mandate (7 days, min 15 min/day): ${commitChecked ? 'Yes — committed to 7 days, min 15 min/day' : 'No'}`,
      isGeneral
        ? 'Founding 10 release credit: Founding 10 cohort full (10/10); joined General Open Beta pool'
        : `Founding 10 release credit opt-in (locks on verified Day-7 completion): ${creditOptIn ? `Yes (${creditName})` : 'No / keep private'}`,
      `Age 18+ (Private Beta) & Beta Privacy/Terms accepted: ${form.querySelector('#apply-consent')?.checked ? 'Yes' : 'No'}`,
    );
    return lines.join('\n');
  },
  onSuccessText: (res, form) => {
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
    return res.notice || `Ticket ${res.ticketId} saved.`;
  },
});

const refreshFeedbackPreview = wireEdgeForm({
  formId: 'beta-feedback-form',
  submitBtnId: 'fb-submit-btn',
  previewId: 'fb-preview',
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
  buildBody: (form, meta) => {
    const typedCredit = form.querySelector('#fb-credit-name')?.value.trim() || '';
    const creditOptIn = Boolean(form.querySelector('#fb-credit-optin')?.checked) || typedCredit.length > 0;
    const creditName = typedCredit || 'Not specified';
    const lines = [
      'Rollsong V0.2 Playtest Feedback',
      '-------------------------------',
    ];
    if (meta?.reportId) {
      lines.push(`Verified Report ID: ${meta.reportId}`);
      lines.push(`Linked Cohort: ${meta.cohortTier === 'founding_candidate' ? 'Founding 10 Candidate' : 'General Open Beta'}`);
    }
    lines.push(
      `Meta Horizon account email: ${valueOr(form, 'fb-email', '[enter your Meta account email]')}`,
      `Beta Ticket ID: ${valueOr(form, 'fb-ticket', 'General Beta / Not provided')}`,
      `Headset used: ${checkedValue(form, 'fb_headset')}`,
      `Highest track reached: ${checkedValue(form, 'fb_track')}`,
      `Easy to understand without help?: ${checkedValue(form, 'fb_clarity')}`,
      `Hand grab, rotate & snap feel: ${valueOr(form, 'fb-grab', '[required]')}`,
      `Buttons, Table Height & passthrough clarity: ${valueOr(form, 'fb-comfort', '[required]')}`,
      `Performance, glitches or fatigue: ${valueOr(form, 'fb-perf', '[required]')}`,
      `Would you play more tracks?: ${checkedValue(form, 'fb_more')}`,
      `Non-gamer reaction / extra notes: ${valueOr(form, 'fb-notes', '[required]')}`,
      `Optional clip URL: ${valueOr(form, 'fb-clip', 'None')}`,
      `Release credit permission: ${creditOptIn ? `Yes (${creditName})` : 'Keep anonymous'}`,
    );
    return lines.join('\n');
  },
  onSuccessText: (res) => res.notice || `Report ${res.reportId} saved cleanly!`,
});

void syncCohortStatus().then(() => {
  refreshApplyPreview?.(null);
  refreshFeedbackPreview?.(null);
});

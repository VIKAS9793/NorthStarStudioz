// POST /api/beta-feedback — Strict all-answers validation, unique IP/email/ticket segregation,
// D1 storage, and automated confirmation trigger for Quest & web feedback reports.

import {
  canonicalizeEmail,
  cleanText,
  dispatchAutoReply,
  hasMeaningfulText,
  hmacHex,
  jsonResponse,
  readJsonBody,
  scrubExpiredHashes,
  verifyTurnstile,
} from '../../src/edge/beta-core.js';

const HEADSETS = new Set(['Meta Quest 3', 'Meta Quest 3S']);
const TRACKS = new Set([
  'Track 1 · First Tune',
  'Track 2 · Bell Order',
  'Track 3 · Around the Corner',
  'Track 4 · Long and Short',
  'Track 5 · Rollsong (All solved)',
]);
const CLARITY = new Set(['Yes, right away', 'Mostly, after a moment', 'No, got stuck']);
const MORE_TRACKS = new Set(['Yes, definitely', 'Maybe', 'Needs work first']);

function validHttpsUrl(raw) {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString().slice(0, 300) : null;
  } catch {
    return null;
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env?.DB || !env?.IP_SALT) {
    return jsonResponse(500, { ok: false, error: 'Feedback service configuration is incomplete.' });
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResponse(parsed.status, { ok: false, error: parsed.error });
  }
  const d = parsed.data;

  const clientIp = request.headers.get('CF-Connecting-IP') || '';
  if (!clientIp) {
    return jsonResponse(400, { ok: false, error: 'Unable to verify client network origin.' });
  }

  const turnstile = await verifyTurnstile({
    token: d.turnstileToken,
    expectedAction: 'beta_feedback',
    clientIp,
    env,
  });
  if (!turnstile.ok) {
    return jsonResponse(turnstile.status, { ok: false, code: 'TURNSTILE_FAILED', error: turnstile.error });
  }

  // Require valid email for confirmed full-report tracking & auto-reply confirmation.
  const submittedEmail = cleanText(d.email, 254);
  const canonicalEmail = canonicalizeEmail(submittedEmail);
  if (!canonicalEmail) {
    return jsonResponse(400, { ok: false, code: 'INVALID_EMAIL', error: 'Enter your valid Meta account email so we can map and confirm your feedback ID.' });
  }

  let ticketId = cleanText(d.ticketId, 24).toUpperCase();
  if (ticketId && !/^RS-B\d{3,}$/.test(ticketId)) {
    return jsonResponse(400, { ok: false, code: 'INVALID_TICKET', error: 'Ticket ID must follow format RS-B001 (or leave blank if applying directly in General Alpha).' });
  }

  const headset = HEADSETS.has(d.headset) ? d.headset : '';
  const trackReached = TRACKS.has(d.trackReached) ? d.trackReached : '';
  const clarity = CLARITY.has(d.clarity) ? d.clarity : '';
  const moreTracks = MORE_TRACKS.has(d.moreTracks) ? d.moreTracks : '';

  if (!headset || !trackReached || !clarity || !moreTracks) {
    return jsonResponse(400, { ok: false, code: 'INCOMPLETE_SELECTIONS', error: 'Complete Questions 1, 2, 3, and 7 before submitting.' });
  }

  const grabNotes = cleanText(d.grabNotes, 800);
  const comfortNotes = cleanText(d.comfortNotes, 800);
  const perfNotes = cleanText(d.perfNotes, 800);
  const extraNotes = cleanText(d.extraNotes, 1000);

  // Enforce complete meaningful answers across Q4, Q5, Q6, and Q8.
  if (!hasMeaningfulText(grabNotes, 12, 2)) {
    return jsonResponse(400, { ok: false, code: 'INCOMPLETE_Q4', error: 'Question 4 requires at least 12 meaningful characters on hand grab/rotate feel.' });
  }
  if (!hasMeaningfulText(comfortNotes, 12, 2)) {
    return jsonResponse(400, { ok: false, code: 'INCOMPLETE_Q5', error: 'Question 5 requires at least 12 meaningful characters on buttons, Table Height & passthrough visibility.' });
  }
  if (!hasMeaningfulText(perfNotes, 5, 1)) {
    return jsonResponse(400, { ok: false, code: 'INCOMPLETE_Q6', error: 'Question 6 requires a brief performance/fatigue note (write "Smooth 90Hz, no issues" if none).' });
  }
  if (!hasMeaningfulText(extraNotes, 8, 2)) {
    return jsonResponse(400, { ok: false, code: 'INCOMPLETE_Q8', error: 'Question 8 requires at least 8 meaningful characters describing your playtest takeaways.' });
  }

  const rawClip = cleanText(d.clipUrl, 300);
  const clipUrl = validHttpsUrl(rawClip);
  if (rawClip && clipUrl === null) {
    return jsonResponse(400, { ok: false, error: 'Optional recording link must start with https://.' });
  }

  const rawCreditName = cleanText(d.creditName, 64);
  const creditOptIn = d.creditOptIn === true || rawCreditName.length > 0 ? 1 : 0;
  const creditName = creditOptIn ? rawCreditName : '';

  context.waitUntil(scrubExpiredHashes(env.DB).catch(() => {}));
  const ipHash = await hmacHex(clientIp, env.IP_SALT);

  // Strict IP segregation on feedback reports: 1 verified full report per unique IP hash.
  const existingIp = await env.DB
    .prepare("SELECT report_id FROM feedback_reports WHERE ip_hash = ? AND ip_hash != 'purged' LIMIT 1")
    .bind(ipHash)
    .first();
  if (existingIp) {
    return jsonResponse(429, {
      ok: false,
      code: 'STRICT_FEEDBACK_IP_LIMIT',
      error: `Strict IP segregation: a verified feedback report (${existingIp.report_id}) has already been submitted from this IP address.`,
    });
  }

  // Strict email uniqueness on feedback reports.
  const existingEmail = await env.DB
    .prepare("SELECT report_id FROM feedback_reports WHERE canonical_email = ? AND canonical_email != '' LIMIT 1")
    .bind(canonicalEmail)
    .first();
  if (existingEmail) {
    return jsonResponse(409, {
      ok: false,
      code: 'DUPLICATE_FEEDBACK_EMAIL',
      error: `A full playtest report (${existingEmail.report_id}) is already registered for this email address.`,
    });
  }

  // Map to existing Alpha application cleanly if ticketId or canonicalEmail matches.
  let matchedApp = null;
  if (ticketId) {
    matchedApp = await env.DB
      .prepare('SELECT id, ticket_id, canonical_email, cohort_tier, status FROM applications WHERE ticket_id = ? LIMIT 1')
      .bind(ticketId)
      .first();
    if (!matchedApp) {
      return jsonResponse(400, { ok: false, code: 'UNKNOWN_TICKET', error: `Ticket ${ticketId} was not found. Double-check your Ticket ID or clear it to submit under General Alpha.` });
    }
    if (matchedApp.canonical_email !== canonicalEmail) {
      return jsonResponse(403, { ok: false, code: 'TICKET_EMAIL_MISMATCH', error: `Email must match the Meta Horizon email registered with Ticket ${ticketId}.` });
    }
  } else {
    matchedApp = await env.DB
      .prepare('SELECT id, ticket_id, canonical_email, cohort_tier, status FROM applications WHERE canonical_email = ? LIMIT 1')
      .bind(canonicalEmail)
      .first();
    if (matchedApp) ticketId = matchedApp.ticket_id;
  }

  if (ticketId) {
    const existingTicket = await env.DB
      .prepare("SELECT report_id FROM feedback_reports WHERE ticket_id = ? AND ticket_id != '' LIMIT 1")
      .bind(ticketId)
      .first();
    if (existingTicket) {
      return jsonResponse(409, {
        ok: false,
        code: 'DUPLICATE_TICKET_FEEDBACK',
        error: `Ticket ${ticketId} already has a confirmed playtest report (${existingTicket.report_id}).`,
      });
    }
  }

  const cohortTier = matchedApp?.status === 'disqualified'
    ? 'general_beta'
    : (matchedApp?.cohort_tier || 'general_beta');
  const nowIso = new Date().toISOString();
  const tempId = `TMP-${crypto.randomUUID()}`;

  let rowId;
  try {
    const insertRes = await env.DB
      .prepare(`
        INSERT INTO feedback_reports (
          report_id, ticket_id, canonical_email, submitted_email, cohort_tier,
          headset, track_reached, clarity, more_tracks,
          grab_notes, comfort_notes, perf_notes, extra_notes, clip_url,
          credit_opt_in, credit_name, ip_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        tempId,
        ticketId,
        canonicalEmail,
        submittedEmail,
        cohortTier,
        headset,
        trackReached,
        clarity,
        moreTracks,
        grabNotes,
        comfortNotes,
        perfNotes,
        extraNotes,
        clipUrl || '',
        creditOptIn,
        creditName,
        ipHash,
        nowIso,
      )
      .run();
    rowId = Number(insertRes.meta?.last_row_id || 0);
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      return jsonResponse(409, {
        ok: false,
        code: 'CONCURRENT_FEEDBACK_DUPLICATE',
        error: 'Duplicate feedback submission blocked by strict IP/email/ticket segregation.',
      });
    }
    throw err;
  }

  const reportId = `RS-F${String(rowId).padStart(3, '0')}`;
  await env.DB.prepare('UPDATE feedback_reports SET report_id = ? WHERE id = ?').bind(reportId, rowId).run();

  if (matchedApp?.id) {
    await env.DB
      .prepare('UPDATE applications SET feedback_report_id = ? WHERE id = ?')
      .bind(reportId, matchedApp.id)
      .run();
  }

  console.log(JSON.stringify({ event: 'beta_feedback_saved', report_id: reportId, cohort_tier: cohortTier, has_ticket: Boolean(ticketId) }));

  context.waitUntil(
    dispatchAutoReply(env, {
      kind: 'beta_feedback',
      uniqueId: reportId,
      ticketId: ticketId || 'General Alpha',
      toEmail: submittedEmail,
      cohortTier,
      headset,
      trackReached,
      clarity,
      grabNotes,
      comfortNotes,
      perfNotes,
      moreTracks,
      extraNotes,
      clipUrl: clipUrl || 'None',
      creditName: creditOptIn ? (creditName || 'Opted in') : 'Anonymous',
      createdAt: nowIso,
    }),
  );

  return jsonResponse(201, {
    ok: true,
    reportId,
    ticketId: ticketId || '',
    cohortTier,
    notice:
      cohortTier === 'founding_candidate'
        ? `Confirmed! Full report ${reportId} saved & linked to Founding Candidate Ticket ${ticketId}. Check your inbox for automated confirmation—final Founding 10 Credit locks once in-headset proof & 7-day activity check are verified.`
        : `Confirmed! Full report ${reportId} saved cleanly for ${submittedEmail}. Thank you for testing Rollsong V0.2 and helping shape our launch!`,
  });
}

export async function onRequest() {
  return jsonResponse(405, { ok: false, error: 'Method not allowed.' }, { Allow: 'POST' });
}

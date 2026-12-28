// POST /api/beta-apply — Open Alpha intake enforcing Turnstile, canonical email deduplication,
// strict 1-application-per-IP segregation, Founding 10 cohort cap with General Alpha overflow,
// HMAC ticket verification, and automated confirmation triggers.

import {
  FOUNDING_LIMIT,
  canonicalizeEmail,
  cleanText,
  dispatchAutoReply,
  extractSubnet,
  getFoundingCount,
  hmacHex,
  jsonResponse,
  readJsonBody,
  scrubExpiredHashes,
  verifyTurnstile,
} from '../../src/edge/beta-core.js';

const HEADSETS = new Set(['Meta Quest 3', 'Meta Quest 3S']);
const INPUT_MODES = new Set(['Bare hands first', 'Controllers (with bare-hand check)']);
const STUDIO_EMAIL = 'studioznorthstar@gmail.com';

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env?.DB || !env?.IP_SALT || !env?.TOKEN_SECRET) {
    return jsonResponse(500, { ok: false, error: 'Alpha service configuration is incomplete.' });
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
  const country = cleanText(String(request.cf?.country || ''), 12);

  const turnstile = await verifyTurnstile({
    token: d.turnstileToken,
    expectedAction: 'beta_apply',
    clientIp,
    env,
  });
  if (!turnstile.ok) {
    return jsonResponse(turnstile.status, { ok: false, code: 'TURNSTILE_FAILED', error: turnstile.error });
  }

  const submittedEmail = cleanText(d.metaEmail, 254);
  const canonicalEmail = canonicalizeEmail(submittedEmail);
  if (!canonicalEmail) {
    return jsonResponse(400, { ok: false, code: 'INVALID_EMAIL', error: 'Enter a valid Meta Horizon account email.' });
  }

  const headset = HEADSETS.has(d.headset) ? d.headset : '';
  if (!headset) {
    return jsonResponse(400, { ok: false, code: 'INVALID_HEADSET', error: 'Select Meta Quest 3 or Meta Quest 3S.' });
  }

  const inputMode = INPUT_MODES.has(d.inputMode) ? d.inputMode : 'Bare hands first';
  const region = cleanText(d.region, 80);
  const commitMandate = d.commitMandate === true;
  const generalVoluntary = d.generalVoluntary === true;
  const consentTerms = d.consentTerms === true;

  if (!consentTerms) {
    return jsonResponse(400, {
      ok: false,
      code: 'CONSENT_REQUIRED',
      error: 'Confirm you are 18+ (required by Meta for test channels) and accept the Alpha Privacy/Terms before applying.',
    });
  }

  // Opportunistic retention cleanup without blocking user response on cleanup failure.
  context.waitUntil(scrubExpiredHashes(env.DB).catch(() => {}));

  const ipHash = await hmacHex(clientIp, env.IP_SALT);
  const subnetHash = await hmacHex(extractSubnet(clientIp), env.IP_SALT);

  // 1. Strict canonical email uniqueness (blocks ., +tag, @googlemail.com, duplicate retries).
  const existingEmail = await env.DB
    .prepare('SELECT ticket_id, cohort_tier, status FROM applications WHERE canonical_email = ? LIMIT 1')
    .bind(canonicalEmail)
    .first();

  if (existingEmail) {
    return jsonResponse(409, {
      ok: false,
      code: 'DUPLICATE_EMAIL',
      error: 'This Meta account has already signed up, so there’s nothing more to do. Your ticket number is in your confirmation email.',
    });
  }

  // 2. Strict IP segregation: max 1 active application per unique IP hash.
  const existingIp = await env.DB
    .prepare("SELECT ticket_id, cohort_tier FROM applications WHERE ip_hash = ? AND ip_hash != 'purged' LIMIT 1")
    .bind(ipHash)
    .first();

  if (existingIp) {
    console.log(JSON.stringify({ event: 'beta_apply_ip_blocked', country }));
    return jsonResponse(429, {
      ok: false,
      code: 'STRICT_IP_SEGREGATION',
      error: `Someone on this internet connection has already signed up. If you share it with another player who has their own headset, write to ${STUDIO_EMAIL} and we’ll add you.`,
    });
  }

  // 3. Coarse subnet burst protection (/24 IPv4 or /48 IPv6 within 1 hour).
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const subnetRow = await env.DB
    .prepare("SELECT COUNT(*) AS cnt FROM applications WHERE subnet_hash = ? AND subnet_hash != 'purged' AND created_at >= ?")
    .bind(subnetHash, hourAgo)
    .first();
  if (Number(subnetRow?.cnt || 0) >= 2) {
    console.log(JSON.stringify({ event: 'beta_apply_subnet_blocked', country }));
    return jsonResponse(429, {
      ok: false,
      code: 'SUBNET_RATE_LIMIT',
      error: `We’ve had several sign-ups from your network in the last hour. Please try again later, or write to ${STUDIO_EMAIL}.`,
    });
  }

  // 4. Determine Founding 10 vs General Alpha overflow.
  const currentFounding = await getFoundingCount(env.DB);
  let cohortTier = currentFounding < FOUNDING_LIMIT ? 'founding_candidate' : 'general_beta';

  if (cohortTier === 'founding_candidate' && !commitMandate) {
    return jsonResponse(400, {
      ok: false,
      code: 'MANDATE_REQUIRED',
      error: 'Founding 10 Alpha applicants must confirm the 1-week (min 15 min/day) playtest commitment.',
    });
  }
  if (cohortTier === 'general_beta' && !commitMandate && !generalVoluntary) {
    return jsonResponse(400, {
      ok: false,
      code: 'PARTICIPATION_CONFIRM_REQUIRED',
      error: 'Please confirm participation in the General Alpha testing pool before submitting.',
    });
  }

  const rawCreditName = cohortTier === 'founding_candidate' ? cleanText(d.creditName, 64) : '';
  const creditOptIn = cohortTier === 'founding_candidate' && (d.creditOptIn === true || rawCreditName.length > 0) ? 1 : 0;
  const creditName = creditOptIn ? rawCreditName : '';
  const creditNameNorm = creditName.toLowerCase().replace(/\s+/g, '');

  if (creditNameNorm) {
    const existingHandle = await env.DB
      .prepare("SELECT ticket_id FROM applications WHERE credit_name_norm = ? AND credit_name_norm != '' LIMIT 1")
      .bind(creditNameNorm)
      .first();
    if (existingHandle) {
      return jsonResponse(409, {
        ok: false,
        code: 'DUPLICATE_HANDLE',
        error: 'Another tester is already using that credit name. Please choose a different one.',
      });
    }
  }

  const status = cohortTier === 'founding_candidate' ? 'queued_founding' : 'queued_general';
  const nowIso = new Date().toISOString();
  const pendingToken = `TMP-${crypto.randomUUID()}`;

  let rowId;
  try {
    const insertRes = await env.DB
      .prepare(`
        INSERT INTO applications (
          ticket_id, canonical_email, submitted_email, headset, input_mode, region,
          credit_opt_in, credit_name, credit_name_norm, ip_hash, subnet_hash, country,
          status, flag_reason, cohort_tier, verify_sig, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, '', ?)
      `)
      .bind(
        pendingToken,
        canonicalEmail,
        submittedEmail,
        headset,
        inputMode,
        region,
        creditOptIn,
        creditName,
        creditNameNorm,
        ipHash,
        subnetHash,
        country,
        status,
        cohortTier,
        nowIso,
      )
      .run();
    rowId = Number(insertRes.meta?.last_row_id || 0);
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.includes('UNIQUE constraint failed')) {
      return jsonResponse(409, {
        ok: false,
        code: 'CONCURRENT_DUPLICATE',
        error: 'It looks like you’ve already signed up. Check your inbox for a confirmation email.',
      });
    }
    throw err;
  }

  // Atomic tie-breaker in case concurrent submissions hit #10 at the same millisecond.
  let finalStatus = status;
  if (cohortTier === 'founding_candidate') {
    const rankRow = await env.DB
      .prepare("SELECT COUNT(*) AS rank FROM applications WHERE cohort_tier = 'founding_candidate' AND status != 'disqualified' AND id <= ?")
      .bind(rowId)
      .first();
    if (Number(rankRow?.rank || 0) > FOUNDING_LIMIT) {
      cohortTier = 'general_beta';
      finalStatus = 'queued_general';
      await env.DB
        .prepare("UPDATE applications SET cohort_tier = 'general_beta', status = 'queued_general', credit_opt_in = 0, credit_name = '', credit_name_norm = '' WHERE id = ?")
        .bind(rowId)
        .run();
    }
  }

  const ticketId = `RS-B${String(rowId).padStart(3, '0')}`;
  const fullHmac = await hmacHex(`${ticketId}|${canonicalEmail}|${headset}|${cohortTier}|${finalStatus}`, env.TOKEN_SECRET);
  const verifySig = fullHmac.slice(0, 16).toUpperCase();

  await env.DB
    .prepare('UPDATE applications SET ticket_id = ?, verify_sig = ? WHERE id = ?')
    .bind(ticketId, verifySig, rowId)
    .run();

  const [updatedFounding, generalRow] = await Promise.all([
    getFoundingCount(env.DB),
    env.DB.prepare("SELECT COUNT(*) AS cnt FROM applications WHERE cohort_tier = 'general_beta' AND status != 'disqualified'").first(),
  ]);
  const foundingUsed = Math.min(updatedFounding, FOUNDING_LIMIT);
  const foundingRemaining = Math.max(0, FOUNDING_LIMIT - foundingUsed);
  const foundingFull = foundingUsed >= FOUNDING_LIMIT;
  const generalCount = Number(generalRow?.cnt || 0);

  console.log(JSON.stringify({ event: 'beta_apply_saved', ticket_id: ticketId, cohort_tier: cohortTier, country }));

  context.waitUntil(
    dispatchAutoReply(env, {
      kind: 'beta_apply',
      uniqueId: ticketId,
      toEmail: submittedEmail,
      cohortTier,
      foundingLimit: FOUNDING_LIMIT,
      foundingUsed,
      foundingRemaining,
      foundingFull,
      generalCount,
      headset,
      inputMode,
      region: region || 'Not provided',
      creditName: creditOptIn ? (creditName || 'Opted in (handle pending)') : 'Not applicable',
      verifySig,
      createdAt: nowIso,
    }),
  );

  const notice =
    cohortTier === 'founding_candidate'
      ? `You’re on the list. Your ticket is ${ticketId}. Join with the Play the alpha button at northstarstudioz.space/beta, using the same Meta account.`
      : `You’re on the list. Your ticket is ${ticketId}. All 10 launch credit places are taken for now, but you can test at your own pace.`;

  return jsonResponse(201, {
    ok: true,
    ticketId,
    cohortTier,
    foundingFull,
    foundingUsed,
    foundingRemaining,
    generalCount,
    notice,
  });
}

export async function onRequest() {
  return jsonResponse(405, { ok: false, error: 'Method not allowed.' }, { Allow: 'POST' });
}

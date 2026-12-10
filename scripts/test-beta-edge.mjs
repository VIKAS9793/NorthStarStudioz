#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';

import {
  FOUNDING_LIMIT,
  canonicalizeEmail,
  cleanText,
  dispatchAutoReply,
  extractSubnet,
  hasMeaningfulText,
  hmacHex,
  verifyTurnstile,
} from '../src/edge/beta-core.js';
import { onRequestGet as statusGet, onRequest as statusOther } from '../functions/api/beta-status.js';
import { onRequestPost as applyPost, onRequest as applyOther } from '../functions/api/beta-apply.js';
import { onRequestPost as feedbackPost, onRequest as feedbackOther } from '../functions/api/beta-feedback.js';

function createMockD1() {
  let nextAppId = 1;
  let nextFbId = 1;
  const applications = [];
  const feedbackReports = [];

  function runSql(sql, params) {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith("SELECT COUNT(*) AS cnt FROM applications WHERE cohort_tier = 'founding_candidate'")) {
      return {
        first: () => ({
          cnt: applications.filter((r) => r.cohort_tier === 'founding_candidate' && r.status !== 'disqualified').length,
        }),
      };
    }

    if (q.startsWith("SELECT COUNT(*) AS cnt FROM applications WHERE cohort_tier = 'general_beta'")) {
      return {
        first: () => ({
          cnt: applications.filter((r) => r.cohort_tier === 'general_beta' && r.status !== 'disqualified').length,
        }),
      };
    }

    if (q === 'SELECT ticket_id, cohort_tier, status FROM applications WHERE canonical_email = ? LIMIT 1') {
      const row = applications.find((r) => r.canonical_email === params[0]) || null;
      return { first: () => row };
    }

    if (q === "SELECT ticket_id, cohort_tier FROM applications WHERE ip_hash = ? AND ip_hash != 'purged' LIMIT 1") {
      const row = applications.find((r) => r.ip_hash === params[0] && r.ip_hash !== 'purged') || null;
      return { first: () => row };
    }

    if (q.startsWith('SELECT COUNT(*) AS cnt FROM applications WHERE subnet_hash = ?')) {
      const [sub, cutoff] = params;
      return {
        first: () => ({
          cnt: applications.filter((r) => r.subnet_hash === sub && r.subnet_hash !== 'purged' && r.created_at >= cutoff).length,
        }),
      };
    }

    if (q === "SELECT ticket_id FROM applications WHERE credit_name_norm = ? AND credit_name_norm != '' LIMIT 1") {
      const row = applications.find((r) => r.credit_name_norm === params[0] && r.credit_name_norm !== '') || null;
      return { first: () => row };
    }

    if (q.startsWith('INSERT INTO applications')) {
      const [
        ticket_id, canonical_email, submitted_email, headset, input_mode, region,
        credit_opt_in, credit_name, credit_name_norm, ip_hash, subnet_hash, country,
        status, cohort_tier, created_at,
      ] = params;

      if (applications.some((r) => r.canonical_email === canonical_email)) {
        throw new Error('UNIQUE constraint failed: applications.canonical_email');
      }
      if (ip_hash !== 'purged' && applications.some((r) => r.ip_hash === ip_hash)) {
        throw new Error('UNIQUE constraint failed: idx_applications_ip_unique');
      }
      if (credit_name_norm && applications.some((r) => r.credit_name_norm === credit_name_norm)) {
        throw new Error('UNIQUE constraint failed: idx_applications_handle_unique');
      }

      const row = {
        id: nextAppId++,
        ticket_id,
        canonical_email,
        submitted_email,
        headset,
        input_mode,
        region,
        credit_opt_in,
        credit_name,
        credit_name_norm,
        ip_hash,
        subnet_hash,
        country,
        status,
        flag_reason: '',
        cohort_tier,
        verify_sig: '',
        feedback_report_id: '',
        created_at,
      };
      applications.push(row);
      return { run: () => ({ meta: { last_row_id: row.id } }) };
    }

    if (q.startsWith('SELECT COUNT(*) AS rank FROM applications WHERE cohort_tier')) {
      const maxId = params[0];
      return {
        first: () => ({
          rank: applications.filter((r) => r.cohort_tier === 'founding_candidate' && r.status !== 'disqualified' && r.id <= maxId).length,
        }),
      };
    }

    if (q.startsWith("UPDATE applications SET cohort_tier = 'general_beta'")) {
      const row = applications.find((r) => r.id === params[0]);
      if (row) {
        row.cohort_tier = 'general_beta';
        row.status = 'queued_general';
        row.credit_opt_in = 0;
        row.credit_name = '';
        row.credit_name_norm = '';
      }
      return { run: () => ({ meta: { changes: row ? 1 : 0 } }) };
    }

    if (q === 'UPDATE applications SET ticket_id = ?, verify_sig = ? WHERE id = ?') {
      const row = applications.find((r) => r.id === params[2]);
      if (row) {
        row.ticket_id = params[0];
        row.verify_sig = params[1];
      }
      return { run: () => ({ meta: { changes: row ? 1 : 0 } }) };
    }

    if (q.startsWith("UPDATE applications SET ip_hash = 'purged'")) {
      const cutoff = params[0];
      for (const r of applications) {
        if (r.ip_hash !== 'purged' && r.created_at < cutoff) {
          r.ip_hash = 'purged';
          r.subnet_hash = 'purged';
        }
      }
      return { run: () => ({ meta: { changes: 0 } }) };
    }

    if (q.startsWith("UPDATE feedback_reports SET ip_hash = 'purged'")) {
      const cutoff = params[0];
      for (const r of feedbackReports) {
        if (r.ip_hash !== 'purged' && r.created_at < cutoff) r.ip_hash = 'purged';
      }
      return { run: () => ({ meta: { changes: 0 } }) };
    }

    if (q === "SELECT report_id FROM feedback_reports WHERE ip_hash = ? AND ip_hash != 'purged' LIMIT 1") {
      return { first: () => feedbackReports.find((r) => r.ip_hash === params[0] && r.ip_hash !== 'purged') || null };
    }

    if (q === "SELECT report_id FROM feedback_reports WHERE canonical_email = ? AND canonical_email != '' LIMIT 1") {
      return { first: () => feedbackReports.find((r) => r.canonical_email === params[0] && r.canonical_email !== '') || null };
    }

    if (q === 'SELECT id, ticket_id, canonical_email, cohort_tier, status FROM applications WHERE ticket_id = ? LIMIT 1') {
      return { first: () => applications.find((r) => r.ticket_id === params[0]) || null };
    }

    if (q === 'SELECT id, ticket_id, canonical_email, cohort_tier, status FROM applications WHERE canonical_email = ? LIMIT 1') {
      return { first: () => applications.find((r) => r.canonical_email === params[0]) || null };
    }

    if (q === "SELECT report_id FROM feedback_reports WHERE ticket_id = ? AND ticket_id != '' LIMIT 1") {
      return { first: () => feedbackReports.find((r) => r.ticket_id === params[0] && r.ticket_id !== '') || null };
    }

    if (q.startsWith('INSERT INTO feedback_reports')) {
      const [
        report_id, ticket_id, canonical_email, submitted_email, cohort_tier,
        headset, track_reached, clarity, more_tracks,
        grab_notes, comfort_notes, perf_notes, extra_notes, clip_url,
        credit_opt_in, credit_name, ip_hash, created_at,
      ] = params;

      if (ip_hash !== 'purged' && feedbackReports.some((r) => r.ip_hash === ip_hash)) {
        throw new Error('UNIQUE constraint failed: idx_feedback_ip_unique');
      }
      if (feedbackReports.some((r) => r.canonical_email === canonical_email)) {
        throw new Error('UNIQUE constraint failed: idx_feedback_email_unique');
      }
      if (ticket_id && feedbackReports.some((r) => r.ticket_id === ticket_id)) {
        throw new Error('UNIQUE constraint failed: idx_feedback_ticket_unique');
      }

      const row = {
        id: nextFbId++,
        report_id,
        ticket_id,
        canonical_email,
        submitted_email,
        cohort_tier,
        headset,
        track_reached,
        clarity,
        more_tracks,
        grab_notes,
        comfort_notes,
        perf_notes,
        extra_notes,
        clip_url,
        credit_opt_in,
        credit_name,
        ip_hash,
        created_at,
      };
      feedbackReports.push(row);
      return { run: () => ({ meta: { last_row_id: row.id } }) };
    }

    if (q === 'UPDATE feedback_reports SET report_id = ? WHERE id = ?') {
      const row = feedbackReports.find((r) => r.id === params[1]);
      if (row) row.report_id = params[0];
      return { run: () => ({ meta: { changes: row ? 1 : 0 } }) };
    }

    if (q === 'UPDATE applications SET feedback_report_id = ? WHERE id = ?') {
      const row = applications.find((r) => r.id === params[1]);
      if (row) row.feedback_report_id = params[0];
      return { run: () => ({ meta: { changes: row ? 1 : 0 } }) };
    }

    throw new Error(`Unexpected mock SQL query: ${q}`);
  }

  return {
    applications,
    feedbackReports,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          return runSql(sql, bound).first();
        },
        async run() {
          return runSql(sql, bound).run();
        },
      };
      return stmt;
    },
  };
}

function makeEnv(db) {
  return {
    DB: db,
    IP_SALT: 'test-ip-salt-hex',
    TOKEN_SECRET: 'test-token-secret-hex',
    TURNSTILE_SECRET: 'test-turnstile-secret',
    TURNSTILE_HOSTNAMES: 'northstarstudioz.space,northstarstudioz.pages.dev',
    AUTO_REPLY_WEBHOOK_URL: 'https://example.invalid/webhook',
    AUTO_REPLY_SECRET: 'test-webhook-secret-1234',
  };
}

function makeCtx(env, ip, urlPath, body) {
  const waits = [];
  const init = {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(ip ? { 'CF-Connecting-IP': ip } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  };
  return {
    request: new Request(`https://northstarstudioz.space${urlPath}`, init),
    env,
    waitUntil(p) { waits.push(p); },
    async flush() { await Promise.allSettled(waits); },
  };
}

function withMockFetch(handler, fn) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => { globalThis.fetch = origFetch; });
}

test('canonicalizeEmail normalizes Gmail dots, +tags, and googlemail aliases while preserving work emails', () => {
  assert.equal(canonicalizeEmail('Red.March+Beta@gmail.com'), 'redmarch@gmail.com');
  assert.equal(canonicalizeEmail('redmarch@googlemail.com'), 'redmarch@gmail.com');
  assert.equal(canonicalizeEmail('User.Name+alias@outlook.com'), 'user.name@outlook.com');
  assert.equal(canonicalizeEmail('first.last+work@proton.me'), 'first.last@proton.me');
  assert.equal(canonicalizeEmail('first.last@customstudio.jp'), 'first.last@customstudio.jp');
  assert.equal(canonicalizeEmail('+tag@gmail.com'), '');
  assert.equal(canonicalizeEmail('bad-email'), '');
  assert.equal(canonicalizeEmail(null), '');
});

test('extractSubnet normalizes IPv4 /24 and compressed vs expanded IPv6 /48', () => {
  assert.equal(extractSubnet('203.0.113.42'), '203.0.113.0/24');
  assert.equal(extractSubnet('2001:db8::1'), '2001:0db8:0000::/48');
  assert.equal(extractSubnet('2001:0db8:0000:cafe::99'), '2001:0db8:0000::/48');
  assert.equal(extractSubnet(''), 'unknown');
});

test('cleanText and hasMeaningfulText block zero-width chars, repeated letters, and repeated identical words', () => {
  assert.equal(cleanText('co\u200Bol\uFEFF', 64), 'cool');
  assert.equal(hasMeaningfulText('aaaaaaaaaaaa', 12, 2), false);
  assert.equal(hasMeaningfulText('good good good good', 12, 2), false);
  assert.equal(hasMeaningfulText('onlyoneword!!', 12, 2), false);
  assert.equal(hasMeaningfulText('Rails snapped well on Track 2', 12, 2), true);
  assert.equal(hasMeaningfulText('Smooth 90Hz', 5, 1), true);
});

test('verifyTurnstile fails closed on missing token, action mismatch, hostname mismatch, and network errors', async () => {
  const env = makeEnv(createMockD1());

  const missing = await verifyTurnstile({ token: '', expectedAction: 'beta_apply', clientIp: '1.1.1.1', env });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 403);

  await withMockFetch(async () => new Response(JSON.stringify({
    success: true,
    action: 'wrong_action',
    hostname: 'northstarstudioz.space',
  })), async () => {
    const res = await verifyTurnstile({ token: 'tok', expectedAction: 'beta_apply', clientIp: '1.1.1.1', env });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });

  await withMockFetch(async () => new Response(JSON.stringify({
    success: true,
    action: 'beta_apply',
    hostname: 'evil.example',
  })), async () => {
    const res = await verifyTurnstile({ token: 'tok', expectedAction: 'beta_apply', clientIp: '1.1.1.1', env });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });

  await withMockFetch(async () => { throw new Error('network down'); }, async () => {
    const res = await verifyTurnstile({ token: 'tok', expectedAction: 'beta_apply', clientIp: '1.1.1.1', env });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });
});

test('beta-apply handles deduplication, strict IP segregation, subnet throttling, handle auto-opt-in, Founding 10 cap, and General Beta overflow', async () => {
  const db = createMockD1();
  const env = makeEnv(db);
  const webhooks = [];

  await withMockFetch(async (url, opts) => {
    if (String(url).includes('siteverify')) {
      const form = new URLSearchParams(opts.body);
      const token = form.get('response');
      return new Response(JSON.stringify({
        success: token === 'valid-apply-token',
        action: 'beta_apply',
        hostname: 'northstarstudioz.space',
      }));
    }
    webhooks.push({ url, body: JSON.parse(opts.body) });
    return new Response(JSON.stringify({ ok: true }));
  }, async () => {
    // 0. Wrong HTTP methods return 405
    assert.equal((await statusOther()).status, 405);
    assert.equal((await applyOther()).status, 405);
    assert.equal((await feedbackOther()).status, 405);

    // 1. Missing IP fails 400; invalid token fails 403
    const noIp = makeCtx(env, '', '/api/beta-apply', { turnstileToken: 'valid-apply-token' });
    assert.equal((await applyPost(noIp)).status, 400);

    const badMedia = makeCtx(env, '198.51.100.1', '/api/beta-apply', 'raw');
    badMedia.request = new Request('https://northstarstudioz.space/api/beta-apply', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '198.51.100.1', 'Content-Type': 'text/plain' },
      body: '{}',
    });
    assert.equal((await applyPost(badMedia)).status, 415);

    // 2. Entry #1 with creditName provided even when creditOptIn is false -> auto opts in!
    const app1 = makeCtx(env, '198.51.100.10', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3',
      inputMode: 'Bare hands first',
      metaEmail: 'First.User@gmail.com',
      region: 'Tokyo',
      commitMandate: true,
      creditOptIn: false,
      creditName: 'CoolHandle',
      consentTerms: true,
    });
    const res1 = await applyPost(app1);
    await app1.flush();
    assert.equal(res1.status, 201);
    const body1 = await res1.json();
    assert.equal(body1.ticketId, 'RS-B001');
    assert.equal(body1.cohortTier, 'founding_candidate');
    assert.equal(body1.foundingUsed, 1);
    assert.equal(body1.foundingRemaining, 9);
    assert.equal(db.applications[0].credit_opt_in, 1);
    assert.equal(db.applications[0].credit_name, 'CoolHandle');

    // Verify signed auto-reply webhook payload & HMAC
    assert.equal(webhooks.length, 1);
    const expectedSig = createHmac('sha256', env.AUTO_REPLY_SECRET)
      .update(JSON.stringify(webhooks[0].body.payload))
      .digest('hex');
    assert.equal(webhooks[0].body.sig, expectedSig);
    assert.equal(webhooks[0].body.payload.foundingRemaining, 9);

    // 3. Canonical email +tag / dot alias from another IP -> 409 DUPLICATE_EMAIL
    const aliasDup = makeCtx(env, '198.51.100.11', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3',
      metaEmail: 'firstuser+alt@googlemail.com',
      commitMandate: true,
      consentTerms: true,
    });
    assert.equal((await applyPost(aliasDup)).status, 409);

    // 4. Same IP with new email -> 429 STRICT_IP_SEGREGATION
    const sameIp = makeCtx(env, '198.51.100.10', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3',
      metaEmail: 'brandnew@outlook.com',
      commitMandate: true,
      consentTerms: true,
    });
    assert.equal((await applyPost(sameIp)).status, 429);

    // 5. Space/case obfuscated handle from another IP -> 409 DUPLICATE_HANDLE
    const dupHandle = makeCtx(env, '198.51.100.12', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3S',
      metaEmail: 'player2@outlook.com',
      commitMandate: true,
      creditOptIn: true,
      creditName: 'cool handle',
      consentTerms: true,
    });
    assert.equal((await applyPost(dupHandle)).status, 409);

    // 6. Second valid user in same /24 subnet succeeds (#2); third in same /24 subnet within 1h hits 429 SUBNET_RATE_LIMIT
    const app2 = makeCtx(env, '198.51.100.12', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3S',
      metaEmail: 'player2@outlook.com',
      commitMandate: true,
      consentTerms: true,
    });
    assert.equal((await applyPost(app2)).status, 201);
    await app2.flush();

    const subnetBurst = makeCtx(env, '198.51.100.13', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3',
      metaEmail: 'player3@outlook.com',
      commitMandate: true,
      consentTerms: true,
    });
    assert.equal((await applyPost(subnetBurst)).status, 429);

    // 7. Fill remaining 8 Founding slots from distinct /24 networks (#3..#10)
    for (let i = 3; i <= FOUNDING_LIMIT; i += 1) {
      const ctx = makeCtx(env, `203.0.${i}.5`, '/api/beta-apply', {
        turnstileToken: 'valid-apply-token',
        headset: 'Meta Quest 3',
        metaEmail: `founder${i}@example.org`,
        commitMandate: true,
        creditOptIn: true,
        creditName: `Founder${i}`,
        consentTerms: true,
      });
      const r = await applyPost(ctx);
      await ctx.flush();
      assert.equal(r.status, 201);
      const data = await r.json();
      assert.equal(data.cohortTier, 'founding_candidate');
      assert.equal(data.foundingFull, i === FOUNDING_LIMIT);
    }

    // 8. Live /api/beta-status confirms 10/10 Founding Full
    const statusCtx = makeCtx(env, '203.0.99.1', '/api/beta-status');
    const statusJson = await (await statusGet(statusCtx)).json();
    assert.deepEqual(statusJson, {
      foundingLimit: 10,
      foundingUsed: 10,
      foundingRemaining: 0,
      foundingFull: true,
      generalCount: 0,
    });

    // 9. Entry #11 overflows gracefully into General Open Beta without daily mandate & strips Founding credit
    const app11 = makeCtx(env, '203.0.11.5', '/api/beta-apply', {
      turnstileToken: 'valid-apply-token',
      headset: 'Meta Quest 3S',
      metaEmail: 'openbeta11@example.org',
      commitMandate: false,
      generalVoluntary: true,
      creditOptIn: true,
      creditName: 'ShouldStrip',
      consentTerms: true,
    });
    const res11 = await applyPost(app11);
    await app11.flush();
    assert.equal(res11.status, 201);
    const data11 = await res11.json();
    assert.equal(data11.ticketId, 'RS-B011');
    assert.equal(data11.cohortTier, 'general_beta');
    assert.equal(data11.generalCount, 1);
    assert.equal(db.applications[10].credit_opt_in, 0);
    assert.equal(db.applications[10].credit_name, '');
  });
});

test('beta-feedback validates meaningful answers, maps emails/tickets, guards disqualified tickets, and segregates IP', async () => {
  const db = createMockD1();
  const env = makeEnv(db);

  // Pre-seed two applications: #1 active Founding, #2 disqualified
  db.applications.push(
    {
      id: 1,
      ticket_id: 'RS-B001',
      canonical_email: 'tester1@gmail.com',
      submitted_email: 'tester1@gmail.com',
      cohort_tier: 'founding_candidate',
      status: 'queued_founding',
      ip_hash: await hmacHex('192.0.2.1', env.IP_SALT),
      subnet_hash: 's1',
      credit_name_norm: '',
      feedback_report_id: '',
      created_at: new Date().toISOString(),
    },
    {
      id: 2,
      ticket_id: 'RS-B002',
      canonical_email: 'dq@gmail.com',
      submitted_email: 'dq@gmail.com',
      cohort_tier: 'founding_candidate',
      status: 'disqualified',
      ip_hash: 'purged',
      subnet_hash: 'purged',
      credit_name_norm: '',
      feedback_report_id: '',
      created_at: new Date().toISOString(),
    },
  );

  await withMockFetch(async (url, opts) => {
    if (String(url).includes('siteverify')) {
      return new Response(JSON.stringify({
        success: true,
        action: 'beta_feedback',
        hostname: 'northstarstudioz.space',
      }));
    }
    return new Response(JSON.stringify({ ok: true }));
  }, async () => {
    // 1. Repeated identical words rejected on Q4 -> 400 INCOMPLETE_Q4
    const fillerCtx = makeCtx(env, '192.0.2.50', '/api/beta-feedback', {
      turnstileToken: 'tok',
      email: 'tester1@gmail.com',
      ticketId: 'RS-B001',
      headset: 'Meta Quest 3',
      trackReached: 'Track 5 · Rollsong (All solved)',
      clarity: 'Yes, right away',
      grabNotes: 'good good good good good',
      comfortNotes: 'Table height raised nicely and buttons easy to poke',
      perfNotes: 'Smooth 90Hz',
      moreTracks: 'Yes, definitely',
      extraNotes: 'Fun tactile musical puzzle experience',
    });
    assert.equal((await feedbackPost(fillerCtx)).status, 400);

    // 2. Ticket/email mismatch -> 403 TICKET_EMAIL_MISMATCH
    const mismatchCtx = makeCtx(env, '192.0.2.50', '/api/beta-feedback', {
      turnstileToken: 'tok',
      email: 'someoneelse@gmail.com',
      ticketId: 'RS-B001',
      headset: 'Meta Quest 3',
      trackReached: 'Track 5 · Rollsong (All solved)',
      clarity: 'Yes, right away',
      grabNotes: 'Pinch grab felt accurate across straight and curved rails.',
      comfortNotes: 'Raised table height 4cm and buttons felt solid.',
      perfNotes: 'Steady framerate throughout',
      moreTracks: 'Yes, definitely',
      extraNotes: 'First timer solved Track 1 in under 90 seconds.',
    });
    assert.equal((await feedbackPost(mismatchCtx)).status, 403);

    // 3. Valid full report maps to RS-B001, auto-opts-in typed creditName, updates applications.feedback_report_id
    const okCtx = makeCtx(env, '192.0.2.50', '/api/beta-feedback', {
      turnstileToken: 'tok',
      email: 'tester.1+day7@googlemail.com',
      headset: 'Meta Quest 3',
      trackReached: 'Track 5 · Rollsong (All solved)',
      clarity: 'Yes, right away',
      grabNotes: 'Pinch grab and quick-tap rotation felt very responsive.',
      comfortNotes: 'Buttons clear in passthrough, table alignment felt sturdy.',
      perfNotes: 'Smooth 90Hz with no tracking drops',
      moreTracks: 'Yes, definitely',
      extraNotes: 'Shared headset with family and everyone loved Track 5.',
      clipUrl: 'https://youtu.be/wtiZQoTONY4',
      creditOptIn: false,
      creditName: 'TesterOne',
    });
    const okRes = await feedbackPost(okCtx);
    await okCtx.flush();
    assert.equal(okRes.status, 201);
    const okJson = await okRes.json();
    assert.equal(okJson.reportId, 'RS-F001');
    assert.equal(okJson.ticketId, 'RS-B001');
    assert.equal(okJson.cohortTier, 'founding_candidate');
    assert.equal(db.applications[0].feedback_report_id, 'RS-F001');
    assert.equal(db.feedbackReports[0].credit_opt_in, 1);

    // 4. Duplicate feedback IP blocked (429)
    const dupIpCtx = makeCtx(env, '192.0.2.50', '/api/beta-feedback', {
      turnstileToken: 'tok',
      email: 'fresh@outlook.com',
      headset: 'Meta Quest 3',
      trackReached: 'Track 2 · Bell Order',
      clarity: 'Yes, right away',
      grabNotes: 'Pinch grab and quick-tap rotation felt very responsive.',
      comfortNotes: 'Buttons clear in passthrough, table alignment felt sturdy.',
      perfNotes: 'Smooth 90Hz with no drops',
      moreTracks: 'Yes, definitely',
      extraNotes: 'Track 2 bell order was neat.',
    });
    assert.equal((await feedbackPost(dupIpCtx)).status, 429);

    // 5. Disqualified Founding ticket submitting feedback from fresh IP is downgraded to general_beta
    const dqCtx = makeCtx(env, '192.0.2.51', '/api/beta-feedback', {
      turnstileToken: 'tok',
      email: 'dq@gmail.com',
      ticketId: 'RS-B002',
      headset: 'Meta Quest 3',
      trackReached: 'Track 3 · Around the Corner',
      clarity: 'Mostly, after a moment',
      grabNotes: 'Curved pieces rotated smoothly with two-tap trigger.',
      comfortNotes: 'Table height controls easy to read in room passthrough.',
      perfNotes: 'No stutters observed',
      moreTracks: 'Maybe',
      extraNotes: 'Enjoyed Track 3 bell harmony challenge.',
    });
    const dqRes = await feedbackPost(dqCtx);
    await dqCtx.flush();
    assert.equal(dqRes.status, 201);
    assert.equal((await dqRes.json()).cohortTier, 'general_beta');
  });

  // Verify dispatchAutoReply handles unconfigured env silently
  await dispatchAutoReply({}, { kind: 'beta_apply' });
});

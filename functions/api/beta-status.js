// GET /api/beta-status — Live Founding 10 cohort count & General Open Beta indicator backed by D1.

import { FOUNDING_LIMIT, getFoundingCount, jsonResponse } from '../../src/edge/beta-core.js';

export async function onRequestGet(context) {
  const { env } = context;
  if (!env?.DB) {
    return jsonResponse(200, {
      foundingLimit: FOUNDING_LIMIT,
      foundingUsed: 0,
      foundingRemaining: FOUNDING_LIMIT,
      foundingFull: false,
      generalCount: 0,
    });
  }

  const [foundingUsed, generalRow] = await Promise.all([
    getFoundingCount(env.DB),
    env.DB.prepare("SELECT COUNT(*) AS cnt FROM applications WHERE cohort_tier = 'general_beta' AND status != 'disqualified'").first(),
  ]);

  const cappedUsed = Math.min(foundingUsed, FOUNDING_LIMIT);
  return jsonResponse(200, {
    foundingLimit: FOUNDING_LIMIT,
    foundingUsed: cappedUsed,
    foundingRemaining: Math.max(0, FOUNDING_LIMIT - cappedUsed),
    foundingFull: cappedUsed >= FOUNDING_LIMIT,
    generalCount: Number(generalRow?.cnt || 0),
  });
}

export async function onRequest() {
  return jsonResponse(405, { ok: false, error: 'Method not allowed.' }, { Allow: 'GET' });
}

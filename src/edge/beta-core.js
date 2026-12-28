// Shared edge utilities for NorthStar Studioz Closed Alpha intake, strict IP segregation,
// content guardrails, and privacy-preserving HMAC proofs.

const encoder = new TextEncoder();

const PLUS_STRIP_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'yahoo.com',
  'ymail.com',
  'fastmail.com',
]);

export const FOUNDING_LIMIT = 10;

/**
 * Returns a standardized JSON response with strict no-store caching and MIME sniffing protection.
 */
export function jsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

/**
 * Reads a bounded UTF-8 JSON request body to prevent unbounded memory allocation on Workers.
 */
export async function readJsonBody(request, maxBytes = 16384) {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return { ok: false, status: 415, error: 'Unsupported media type. Expected application/json.' };
  }
  if (!request.body) {
    return { ok: false, status: 400, error: 'Empty request body.' };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'Request payload too large.' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Unable to read request body.' };
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const data = JSON.parse(new TextDecoder().decode(merged));
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, status: 400, error: 'JSON body must be an object.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON syntax.' };
  }
}

/**
 * Normalizes an email address into its canonical mailbox key for duplicate/alias detection.
 * Maps @googlemail.com -> @gmail.com, strips Gmail dots, and removes +tags on major providers.
 */
export function canonicalizeEmail(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return '';
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return '';

  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);
  if (!/^[^\s@]+$/.test(local) || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return '';

  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (PLUS_STRIP_DOMAINS.has(domain)) {
    const plus = local.indexOf('+');
    if (plus !== -1) local = local.slice(0, plus);
  }
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  if (!local) return '';
  return `${local}@${domain}`;
}

/**
 * Extracts a coarse network prefix (/24 IPv4 or normalized /48 IPv6) for burst detection without storing raw IPs.
 */
export function extractSubnet(ip) {
  if (typeof ip !== 'string' || !ip.trim()) return 'unknown';
  const clean = ip.trim().toLowerCase().split('%')[0];
  if (clean.includes('.') && !clean.includes(':')) {
    const parts = clean.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0/24` : 'ipv4-other';
  }
  if (clean.includes(':')) {
    const [head, tail] = clean.split('::');
    const headParts = head ? head.split(':').filter(Boolean) : [];
    const tailParts = tail !== undefined ? tail.split(':').filter(Boolean) : [];
    const missing = Math.max(0, 8 - (headParts.length + tailParts.length));
    const full = tail !== undefined
      ? [...headParts, ...Array(missing).fill('0'), ...tailParts]
      : headParts;
    if (full.length >= 3) {
      const prefix = full.slice(0, 3).map((g) => g.padStart(4, '0'));
      return `${prefix.join(':')}::/48`;
    }
    return 'ipv6-other';
  }
  return 'unknown';
}

/**
 * Computes a keyed HMAC-SHA256 hex digest using Web Crypto.
 */
export async function hmacHex(value, secret) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('Missing HMAC secret configuration.');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(String(value)));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

function isHostnameAllowed(hostname, allowedRaw) {
  if (!hostname || typeof hostname !== 'string') return false;
  const host = hostname.trim().toLowerCase();
  const allowed = (allowedRaw || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return false;
  return allowed.some((entry) => {
    if (entry === host) return true;
    if (entry.startsWith('*.') && host.endsWith(entry.slice(1)) && host.length > entry.length - 1) {
      return true;
    }
    return false;
  });
}

/**
 * Canonical Cloudflare Turnstile verification (fail-closed on network, action, or hostname mismatch).
 */
export async function verifyTurnstile({ token, expectedAction, clientIp, env }) {
  if (!env?.TURNSTILE_SECRET || !env?.TURNSTILE_HOSTNAMES) {
    return { ok: false, status: 500, error: 'Turnstile server verification is not configured.' };
  }
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return { ok: false, status: 403, error: 'Please complete the Cloudflare verification check before submitting.' };
  }

  let result;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: token,
        remoteip: clientIp || '',
      }),
    });
    if (!response.ok) throw new Error(`siteverify ${response.status}`);
    result = await response.json();
  } catch {
    return { ok: false, status: 403, error: 'Verification check could not be completed. Please retry.' };
  }

  if (
    result?.success !== true ||
    result?.action !== expectedAction ||
    !isHostnameAllowed(result?.hostname, env.TURNSTILE_HOSTNAMES)
  ) {
    return { ok: false, status: 403, error: 'Security verification failed or expired. Please refresh the check.' };
  }

  return { ok: true };
}

/**
 * Cleans up hashed IP/subnet audit fields older than 30 days to enforce data minimization.
 */
export async function scrubExpiredHashes(db) {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  await db
    .prepare("UPDATE applications SET ip_hash = 'purged', subnet_hash = 'purged' WHERE ip_hash != 'purged' AND created_at < ?")
    .bind(cutoff)
    .run();
  await db
    .prepare("UPDATE feedback_reports SET ip_hash = 'purged' WHERE ip_hash != 'purged' AND created_at < ?")
    .bind(cutoff)
    .run();
}

export function cleanText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u034F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Rejects blank, overly short, punctuation-only, repeated-character, or repeated-word filler answers.
 */
export function hasMeaningfulText(value, minChars, minWords = 1) {
  if (typeof value !== 'string') return false;
  const normalized = cleanText(value, 2000).replace(/\s+/g, ' ');
  if (normalized.length < minChars) return false;
  const alphaNum = normalized.replace(/[^a-z0-9]/gi, '');
  if (alphaNum.length < Math.min(minChars, 5)) return false;
  if (/^(.)\1+$/i.test(alphaNum)) return false;
  const words = normalized.split(' ').filter((w) => /[a-z0-9]{2,}/i.test(w));
  if (words.length < minWords) return false;
  const distinctWords = new Set(words.map((w) => w.toLowerCase()));
  return distinctWords.size >= minWords;
}

/**
 * Computes active Founding 10 cohort count from D1.
 */
export async function getFoundingCount(db) {
  const row = await db
    .prepare("SELECT COUNT(*) AS cnt FROM applications WHERE cohort_tier = 'founding_candidate' AND status != 'disqualified'")
    .first();
  return Number(row?.cnt || 0);
}

/**
 * Fires an HMAC-signed JSON webhook to Google Apps Script (when configured) so confirmed,
 * strictly deduplicated submissions receive an automatic confirmation email from studioznorthstar@gmail.com.
 */
export async function dispatchAutoReply(env, payload) {
  if (!env?.AUTO_REPLY_WEBHOOK_URL || !env?.AUTO_REPLY_SECRET) return;
  try {
    const bodyJson = JSON.stringify(payload);
    const sig = await hmacHex(bodyJson, env.AUTO_REPLY_SECRET);
    await fetch(env.AUTO_REPLY_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ payload, sig }),
    });
  } catch (err) {
    console.log(JSON.stringify({ event: 'auto_reply_webhook_error', message: String(err?.message || err) }));
  }
}

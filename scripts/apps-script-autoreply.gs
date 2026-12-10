// Google Apps Script Web App for studioznorthstar@gmail.com
// Sends verified automated confirmation replies ONLY when triggered with a valid HMAC signature
// from Cloudflare Pages Functions (/api/beta-apply & /api/beta-feedback) after Turnstile + D1 checks pass.
//
// Setup once in script.google.com under studioznorthstar@gmail.com:
// 1. Project Settings -> Script Properties: add AUTO_REPLY_SECRET = <64-hex random string>
// 2. Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone
// 3. Copy the /exec Web App URL + AUTO_REPLY_SECRET into Cloudflare Pages secrets:
//    AUTO_REPLY_WEBHOOK_URL and AUTO_REPLY_SECRET.

function computeHmacHex(text, secret) {
  const sig = Utilities.computeHmacSha256Signature(text, secret);
  return sig
    .map(function (byte) {
      const hex = (byte & 0xff).toString(16);
      return hex.length === 1 ? '0' + hex : hex;
    })
    .join('');
}

function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function doPost(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('AUTO_REPLY_SECRET');
  if (!secret) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Missing secret' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  let wrapper;
  try {
    wrapper = JSON.parse(e.postData.contents);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Bad JSON' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  const p = wrapper.payload;
  const expectedSig = computeHmacHex(JSON.stringify(p), secret);
  if (!constantTimeEqual(String(wrapper.sig || ''), expectedSig)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized signature' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (MailApp.getRemainingDailyQuota() <= 0 || !p.toEmail) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Quota or recipient missing' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  let subject = '';
  let body = '';

  if (p.kind === 'beta_apply') {
    if (p.cohortTier === 'founding_candidate') {
      subject = 'Rollsong V0.2 Beta — Founding Queue Confirmed (' + p.uniqueId + ')';
      body = [
        'Hello,',
        '',
        'Your Rollsong V0.2 Closed Beta application passed Turnstile & unique-IP verification!',
        '',
        'Unique Ticket ID: ' + p.uniqueId,
        'Cohort Status: Founding 10 Candidate Queue (Invite-Wave Eligible)',
        'Verification Signature: ' + p.verifySig,
        'Headset: ' + p.headset + ' (' + p.inputMode + ')',
        'Credit Opt-In: ' + p.creditName,
        '',
        'Next Steps:',
        '1. Watch this exact email for your Meta Horizon BETA channel invite.',
        '2. Play for 7 days (minimum 15 minutes daily) across all 5 tracks.',
        '3. Submit the full 9-question report using your Ticket ID (' + p.uniqueId + ') + in-headset proof.',
        '',
        'Strictly 1 person / 1 Meta account / 1 IP applies. Credits lock at Day-7 completion for the first 10 verified finishers.',
        '',
        '— NorthStar Studioz (https://northstarstudioz.space/beta)',
      ].join('\n');
    } else {
      subject = 'Rollsong V0.2 General Beta — Welcome & Confirmation (' + p.uniqueId + ')';
      body = [
        'Hello,',
        '',
        'All 10 Founding Playtester credit spots are currently filled (10/10 assigned), AND you are warmly welcome in our General Open Beta testing pool!',
        '',
        'Unique Ticket ID: ' + p.uniqueId,
        'Cohort Status: General Open Beta (Play at your own pace)',
        'Verification Signature: ' + p.verifySig,
        'Headset: ' + p.headset,
        '',
        'You can test Rollsong V0.2 at your own pace with zero daily time requirement and share any feedback via https://northstarstudioz.space/beta#feedback-builder — every note helps shape launch. Should any Founding candidate drop out before Day 7, standby testers may be contacted in queue order.',
        '',
        '— NorthStar Studioz',
      ].join('\n');
    }
  } else if (p.kind === 'beta_feedback') {
    subject = 'Rollsong V0.2 Playtest Feedback Confirmed (' + p.uniqueId + ')';
    body = [
      'Thank you for completing the full 9-question Rollsong V0.2 playtest report!',
      '',
      'Confirmed Unique Report ID: ' + p.uniqueId,
      'Linked Beta Ticket: ' + p.ticketId,
      'Cohort Tier: ' + (p.cohortTier === 'founding_candidate' ? 'Founding 10 Candidate' : 'General Beta'),
      'Headset: ' + p.headset,
      'Track Reached: ' + p.trackReached,
      'Onboarding Clarity: ' + p.clarity,
      'Would Play More Tracks: ' + p.moreTracks,
      'Clip URL: ' + p.clipUrl,
      'Credit Preference: ' + p.creditName,
      '',
      'Save this Unique Report ID (' + p.uniqueId + ') for your records. If you included in-headset proof or Meta Playtesting Feedback, no further action is needed.',
      '',
      '— NorthStar Studioz (https://northstarstudioz.space/beta)',
    ].join('\n');
  }

  if (subject && body) {
    MailApp.sendEmail(p.toEmail, subject, body);
  }

  return ContentService.createTextOutput(JSON.stringify({ ok: true, uniqueId: p.uniqueId }))
    .setMimeType(ContentService.MimeType.JSON);
}

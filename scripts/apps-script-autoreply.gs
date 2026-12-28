// Google Apps Script Web App for studioznorthstar@gmail.com
// Sends:
// 1. An instant Studio Admin Alert to studioznorthstar@gmail.com (including copy-ready Meta email,
//    live X/10 slot counter, 10/10 milestone notice, and full Q1-Q9 feedback answers)
// 2. An automated confirmation reply to the applicant/tester's verified email
// Triggered ONLY with a valid HMAC-SHA256 signature from Cloudflare Pages Functions
// (/api/beta-apply & /api/beta-feedback) after Turnstile + D1 deduplication pass.
//
// Setup once in script.google.com under studioznorthstar@gmail.com:
// 1. Project Settings -> Script Properties: add AUTO_REPLY_SECRET = <64-hex random string>
// 2. Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone
// 3. Add the /exec Web App URL + matching AUTO_REPLY_SECRET to Cloudflare Pages secrets:
//    AUTO_REPLY_WEBHOOK_URL and AUTO_REPLY_SECRET.

const STUDIO_ADMIN_EMAIL = 'studioznorthstar@gmail.com';

function sanitizeHeader(text) {
  return String(text || '').replace(/[\r\n]+/g, ' ').trim();
}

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

  let userSubject = '';
  let userBody = '';
  let adminSubject = '';
  let adminBody = '';

  if (p.kind === 'beta_apply') {
    const used = Number(p.foundingUsed || 0);
    const limit = Number(p.foundingLimit || 10);
    const remaining = Number(p.foundingRemaining || 0);
    const generalCount = Number(p.generalCount || 0);

    if (p.cohortTier === 'founding_candidate') {
      adminSubject = p.foundingFull
        ? '[MILESTONE ' + limit + '/' + limit + ' FULL] Founding Applicant ' + sanitizeHeader(p.uniqueId) + ' (' + sanitizeHeader(p.toEmail) + ')'
        : '[ALPHA ' + used + '/' + limit + '] Founding Applicant ' + sanitizeHeader(p.uniqueId) + ' (' + remaining + ' left)';

      adminBody = [
        'New Verified Founding Candidate Application!',
        p.foundingFull ? '*** ALL ' + limit + '/' + limit + ' FOUNDING SLOTS ARE NOW FILLED — OVERFLOW TO GENERAL ALPHA IS LIVE ***' : '',
        '',
        'Ticket ID: ' + p.uniqueId,
        'Meta Horizon Email (Copy into Meta test channel): ' + p.toEmail,
        'Founding Queue Status: ' + used + ' / ' + limit + ' filled (' + remaining + ' remaining)',
        'General Alpha Count: ' + generalCount,
        'Headset & Input: ' + p.headset + ' | ' + p.inputMode,
        'Region / TZ: ' + p.region,
        'Preferred Credit Name: ' + p.creditName,
        'Edge Verification Signature: ' + p.verifySig,
        'Timestamp: ' + p.createdAt,
        '',
        'Action: none needed, testers join with the link at https://northstarstudioz.space/beta. If they cannot, add ' + p.toEmail + ' in the Meta dashboard -> Rollsong -> Release channels -> Alpha.',
      ].filter(function (line, idx, arr) { return line !== '' || (idx > 0 && arr[idx - 1] !== ''); }).join('\n');

      userSubject = 'You are on the Rollsong test list (' + sanitizeHeader(p.uniqueId) + ')';
      userBody = [
        'Hello,',
        '',
        'Thank you for offering to test Rollsong. You are on the list.',
        '',
        'Your ticket: ' + p.uniqueId,
        'Your headset: ' + p.headset,
        '',
        'What happens next:',
        '1. Open https://northstarstudioz.space/beta and press Play the alpha. Join with the same Meta account you applied with.',
        '2. Install Rollsong and play for 7 days, at least 15 minutes a day.',
        '3. Send your feedback at https://northstarstudioz.space/beta#feedback-builder with your ticket number and proof from your headset that you played.',
        '',
        'You hold one of the 10 Founding places. The launch credit is yours once you finish and your report is verified.',
        '',
        'NorthStar Studioz',
      ].join('\n');
    } else {
      adminSubject = '[GENERAL ALPHA #' + generalCount + '] New Tester ' + sanitizeHeader(p.uniqueId) + ' (' + sanitizeHeader(p.toEmail) + ')';
      adminBody = [
        'New Verified General Alpha Tester!',
        '',
        'Ticket ID: ' + p.uniqueId,
        'Meta Horizon Email: ' + p.toEmail,
        'Founding Slots Status: ' + used + ' / ' + limit + ' Assigned (Full)',
        'General Alpha Total: ' + generalCount,
        'Headset & Input: ' + p.headset + ' | ' + p.inputMode,
        'Region / TZ: ' + p.region,
        'Edge Verification Signature: ' + p.verifySig,
        'Timestamp: ' + p.createdAt,
      ].join('\n');

      userSubject = 'You are on the Rollsong test list (' + sanitizeHeader(p.uniqueId) + ')';
      userBody = [
        'Hello,',
        '',
        'Thank you for offering to test Rollsong. You are on the list.',
        '',
        'Your ticket: ' + p.uniqueId,
        'Your headset: ' + p.headset,
        '',
        'All 10 launch credit places are taken for now, so there is no daily play time to keep to. Join at https://northstarstudioz.space/beta with the Play the alpha button, play whenever you like, and tell us what you think at https://northstarstudioz.space/beta#feedback-builder. If a place opens up, we may write to you.',
        '',
        'NorthStar Studioz',
      ].join('\n');
    }
  } else if (p.kind === 'beta_feedback') {
    adminSubject = '[ALPHA FEEDBACK ' + sanitizeHeader(p.uniqueId) + '] ' + sanitizeHeader(p.ticketId) + ' — ' + sanitizeHeader(p.trackReached);
    adminBody = [
      'New Verified 9-Question Playtest Report!',
      '',
      'Report ID: ' + p.uniqueId,
      'Linked Ticket: ' + p.ticketId,
      'Cohort Tier: ' + (p.cohortTier === 'founding_candidate' ? 'Founding 10 Candidate' : 'General Alpha'),
      'Meta Email: ' + p.toEmail,
      '',
      '1. Headset: ' + p.headset,
      '2. Track Reached: ' + p.trackReached,
      '3. Understood Without Help?: ' + p.clarity,
      '4. Hand Grab / Rotate / Snap: ' + (p.grabNotes || ''),
      '5. Buttons / Table Height / Passthrough: ' + (p.comfortNotes || ''),
      '6. Performance / Glitches / Fatigue: ' + (p.perfNotes || ''),
      '7. Want More Tracks?: ' + p.moreTracks,
      '8. Extra Notes / First-Timer Reaction: ' + (p.extraNotes || ''),
      '9a. Clip URL: ' + p.clipUrl,
      '9b. Credit Preference: ' + p.creditName,
      'Timestamp: ' + p.createdAt,
    ].join('\n');

    userSubject = 'Thank you for your Rollsong feedback (' + sanitizeHeader(p.uniqueId) + ')';
    userBody = [
      'Hello,',
      '',
      'Thank you for playing Rollsong and telling us how it went. Every answer gets read, and it helps decide what to fix before launch.',
      '',
      'Your report: ' + p.uniqueId,
      p.cohortTier === 'founding_candidate'
        ? 'Next, we check your week of play and your proof from the headset. If you are among the first 10 to finish, your launch credit is confirmed.'
        : 'There is nothing more you need to do.',
      '',
      'NorthStar Studioz',
    ].join('\n');
  }

  // Send Studio Admin Alert first (free Gmail Apps Script tier = 100 emails/day total, zero billing).
  // Reserve the final 5 daily emails exclusively for Studio Admin alerts so critical X/10 notifications are never dropped.
  try {
    if (adminSubject && adminBody && MailApp.getRemainingDailyQuota() >= 1) {
      MailApp.sendEmail({
        to: STUDIO_ADMIN_EMAIL,
        replyTo: sanitizeHeader(p.toEmail) || STUDIO_ADMIN_EMAIL,
        subject: adminSubject,
        body: adminBody,
      });
    }
  } catch (adminErr) {
    Logger.log('Admin alert skipped cleanly at free quota boundary: ' + adminErr);
  }

  try {
    if (userSubject && userBody && p.toEmail && MailApp.getRemainingDailyQuota() > 5) {
      MailApp.sendEmail(sanitizeHeader(p.toEmail), userSubject, userBody);
    }
  } catch (userErr) {
    Logger.log('User auto-reply skipped cleanly at free quota boundary: ' + userErr);
  }

  return ContentService.createTextOutput(JSON.stringify({ ok: true, uniqueId: p.uniqueId }))
    .setMimeType(ContentService.MimeType.JSON);
}

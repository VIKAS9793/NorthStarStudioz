// Security guardrails for the static site. Run with `npm run verify` (also runs in CI).
//
// Fails when:
//  - a page is missing its Content-Security-Policy or referrer policy
//  - an inline <script> is not allow-listed by hash in that page's CSP
//    (so any injected or edited inline script breaks the build)
//  - the CSP allows unsafe-inline / unsafe-eval / wildcards
//  - a page loads a script, stylesheet, font, image or frame from another origin
//  - our own JavaScript uses DOM APIs that turn strings into code or markup
//  - a stylesheet or script link does not carry the version of the file it points to
//
// Pass --fix-hashes to rewrite the CSP hashes and the versions after you intentionally
// edit an inline script, a stylesheet or a script.

import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

const SITE = 'website';
const fix = process.argv.includes('--fix-hashes');
const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);

const pages = readdirSync(SITE).filter((f) => f.endsWith('.html'));

// Styles and scripts are linked as file.css?v=<hash of its contents>, so a browser that kept
// an old copy fetches the new one as soon as the page asks for it. Line endings are ignored:
// Windows and CI must agree on the version.
const REMEDY = '(run: npm run verify -- --fix-hashes)';
const versions = new Map();
function stamp(path, name, text, pattern, resolve) {
  const next = text.replace(pattern, (whole, before, target, query, after) => {
    const file = resolve(target);
    if (!file || !existsSync(file)) return whole; // missing files are reported below
    const wanted = `?v=${versionOf(file)}`;
    if (query !== wanted && !fix) fail(name, `${target} is linked without its current version ${REMEDY}`);
    return `${before}${target}${wanted}${after}`;
  });
  if (fix && next !== text) {
    writeFileSync(path, next);
    console.log(`${name}: versions updated`);
  }
  return fix ? next : text;
}
function versionOf(path) {
  if (!versions.has(path)) {
    let text = readFileSync(path, 'utf8');
    // A script's version includes the versions of the scripts it imports.
    if (path.endsWith('.js')) {
      text = stamp(path, path, text, /((?:\bimport\s*\(?|\bfrom)\s*['"])(\.\/[\w.-]+\.js)(\?[^'"]*)?(['"])/g, (target) => join(dirname(path), target));
    }
    versions.set(path, createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 10));
  }
  return versions.get(path);
}
for (const page of pages) {
  const path = join(SITE, page);
  stamp(path, page, readFileSync(path, 'utf8'), /(<(?:script|link)\b[^>]*\b(?:src|href)=")([^"?#]+\.(?:css|js))(\?[^"]*)?(")/g, (target) => (/^(?:[a-z]+:)?\/\//i.test(target) ? null : join(SITE, target)));
}

for (const page of pages) {
  const path = join(SITE, page);
  let html = readFileSync(path, 'utf8');

  const cspMatch = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  if (!cspMatch) { fail(page, 'missing Content-Security-Policy meta tag'); continue; }
  if (!/<meta name="referrer" content="strict-origin-when-cross-origin">/.test(html)) fail(page, 'missing referrer policy meta tag');
  // The CSP must come before anything it is meant to protect.
  if (html.indexOf(cspMatch[0]) > html.search(/<script|<link rel="stylesheet"/)) fail(page, 'CSP meta must appear before the first <script> or stylesheet');

  const isBeta = page === 'beta.html';
  const csp = cspMatch[1];
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", 'data: blob:', ' * ', ' *;', 'http:']) {
    if (csp.includes(bad)) fail(page, `CSP contains ${bad.trim()}`);
  }
  const requiredCsp = isBeta
    ? ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "require-trusted-types-for 'script'"]
    : ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'", "require-trusted-types-for 'script'"];
  for (const required of requiredCsp) {
    if (!csp.includes(required)) fail(page, `CSP must include ${required}`);
  }

  // Inline executable scripts must be hash-allow-listed; JSON-LD blocks must parse cleanly.
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)];
  const wanted = [];
  for (const [, attrs, body] of inline) {
    if (/type="application\/ld\+json"/.test(attrs)) {
      try {
        JSON.parse(body);
      } catch (err) {
        fail(page, `invalid JSON-LD script block: ${err.message}`);
      }
      continue; // data block, never executed
    }
    wanted.push(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
  }
  const present = csp.match(/'sha256-[^']+'/g) || [];
  const missing = wanted.filter((h) => !present.includes(h));
  const stale = present.filter((h) => !wanted.includes(h));
  if (missing.length || stale.length) {
    if (fix) {
      const nextCsp = csp.replace(/ ?'sha256-[^']+'/g, '').replace(/script-src 'self'/, `script-src 'self'${wanted.map((h) => ` ${h}`).join('')}`);
      html = html.replace(csp, nextCsp);
      writeFileSync(path, html);
      console.log(`${page}: CSP hashes updated`);
    } else {
      if (missing.length) fail(page, `inline script not allow-listed by CSP hash: ${missing.join(' ')} (run: npm run verify -- --fix-hashes)`);
      if (stale.length) fail(page, `CSP lists hashes for scripts that no longer exist: ${stale.join(' ')}`);
    }
  }

  // No third-party subresources and no broken local assets: everything loaded must exist cleanly.
  const srcsetUrls = [...html.matchAll(/<(?:img|source)\b[^>]*\bsrcset="([^"]+)"/g)]
    .flatMap((m) => m[1].split(',').map((entry) => entry.trim().split(/\s+/)[0]).filter(Boolean));
  const loads = [
    ...html.matchAll(/<(?:script|img|iframe|source|audio|video)\b[^>]*\bsrc="([^"]+)"/g).map((m) => m[1]),
    ...html.matchAll(/<video\b[^>]*\bposter="([^"]+)"/g).map((m) => m[1]),
    ...html.matchAll(/<link\b(?=[^>]*\brel="(?:stylesheet|preload|modulepreload|icon|apple-touch-icon|manifest)")[^>]*\bhref="([^"]+)"/g).map((m) => m[1]),
    ...srcsetUrls,
  ];
  for (const url of loads) {
    if (/^(?:[a-z]+:)?\/\//i.test(url)) {
      fail(page, `loads a third-party resource: ${url}`);
    } else if (!/^(?:data:|blob:|#)/i.test(url)) {
      const cleanPath = decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\/+/, '');
      if (cleanPath && !existsSync(join(SITE, cleanPath))) {
        fail(page, `references missing local asset: ${url}`);
      }
    }
  }

  // Every indexable page carries a search-snippet-safe meta description (Bing/Google 25-160 chars).
  if (page !== '404.html') {
    const desc = html.match(/<meta name="description" content="([^"]*)">/)?.[1] || '';
    if (desc.length < 25 || desc.length > 160) {
      fail(page, `meta description length ${desc.length} is outside 25-160 chars`);
    }
  }

  // Static pages stay form-action 'none'; beta.html may submit only to same-origin /api/ endpoints.
  for (const [formTag, action] of html.matchAll(/<form\b[^>]*\baction="([^"]*)"[^>]*>/gi)) {
    const allowedBetaAction = isBeta && /^\/api\/beta-(?:apply|feedback)$/.test(action);
    if (!allowedBetaAction) {
      fail(page, `<form> declares an unapproved action attribute: ${formTag}`);
    }
  }

  // Links that open new browsing contexts must not leak window.opener.
  for (const [tag] of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
    if (!/rel="[^"]*noopener/.test(tag)) fail(page, `target=_blank without rel=noopener: ${tag}`);
  }
}

// Our own scripts must not turn strings into code or HTML.
const ownScripts = [
  join(SITE, 'assets/js/site.js'),
  join(SITE, 'assets/js/beta.js'),
  join(SITE, 'assets/js/showcase.js'),
  join(SITE, 'assets/js/titles.js'),
  'src/edge/beta-core.js',
  'functions/api/beta-status.js',
  'functions/api/beta-apply.js',
  'functions/api/beta-feedback.js',
];
const sinks = /\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(|setTimeout\s*\(\s*['"`]|setInterval\s*\(\s*['"`]/;
for (const file of ownScripts) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (sinks.test(line)) fail(file, `line ${i + 1} uses an unsafe DOM/code sink: ${line.trim()}`);
  });
}

if (errors.length) {
  console.error(`✗ ${errors.length} security check(s) failed:\n  - ${errors.join('\n  - ')}`);
  process.exit(1);
}
console.log(`✓ Security checks passed for ${pages.length} pages.`);

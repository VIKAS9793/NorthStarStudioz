# Security Policy

## Supported Versions

NorthStar Studioz games and the official web portal receive active security updates.

| Project / Software | Supported          |
| ----------------- | ------------------ |
| Studio Games | :white_check_mark: |
| Studio Web Portal | :white_check_mark: |

## Reporting a Vulnerability

At NorthStar Studioz, user privacy and application security are top priorities. If you discover a potential security vulnerability, please report it responsibly:

1. **Do NOT report security vulnerabilities through public GitHub issues.**
2. Use GitHub's [private vulnerability report](https://github.com/VIKAS9793/NorthStarStudioz/security/advisories/new), or email your findings to **[studioznorthstar@gmail.com](mailto:studioznorthstar@gmail.com)** with the subject line: `[Security Vulnerability] NorthStar Studioz`.
3. Please include:
   * A description of the issue and potential impact.
   * Steps or a proof-of-concept to reproduce the behavior.
   * Affected device models or OS versions (e.g., Quest 3, Quest 3S, the Horizon OS version, or Android phone model and version).

We will acknowledge receipt within 48 hours and work with you to remediate the issue promptly before public disclosure.

---

## Website security model

Static pages plus a small set of alpha intake functions in `functions/api/`; no accounts and no cookies unless analytics is allowed. That leaves three realistic threats: script injection, a tampered build, and a compromised dependency or CI step. The guardrails below cover each.

| Threat | Guardrail | Where |
| --- | --- | --- |
| Script injection (XSS) | Strict Content Security Policy on every page: `default-src 'self'`, no `unsafe-inline`/`unsafe-eval`, inline scripts allowed only by SHA-256 hash, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'` (`'self'` on the alpha page, for its two forms) | `<meta http-equiv="Content-Security-Policy">` in each page |
| DOM injection | Trusted Types enforced (`require-trusted-types-for 'script'`, `trusted-types 'none'`): any `innerHTML`-style sink throws. Our own code is also checked for string-to-code sinks in CI | CSP + `scripts/verify.mjs` |
| Third-party compromise / tracking | Fonts, scripts and images are self-hosted, and CI fails if a page's HTML loads a subresource from another origin. Our scripts contact others in only three cases: analytics after opt-in, YouTube's privacy-enhanced player after pressing play, and Cloudflare Turnstile on the alpha page. The CSP of each page names the origins it may use | CSP + `scripts/verify.mjs` |
| Tampered build output | The site has no bundled or generated scripts: every file served is the file reviewed. Editing an inline script without updating its CSP hash fails CI | `.github/workflows/ci.yml` |
| Supply chain (npm) | Lockfile-only installs with `npm ci --ignore-scripts`; `npm audit` gate; Dependabot updates | workflow + `.github/dependabot.yml` |
| Supply chain (CI) | All GitHub Actions pinned to full commit SHAs; `permissions: {}` by default with per-job least privilege; checkout without persisted credentials. CI deploys nothing and holds no deploy credentials; Cloudflare Pages deploys `main` through its GitHub app | `.github/workflows/ci.yml` |
| Referrer leakage | `strict-origin-when-cross-origin` on every page | `<meta name="referrer">` |
| Reporting | RFC 9116 `security.txt` | `website/.well-known/security.txt` |

**HTTP headers:** Cloudflare Pages serves the site and applies `website/_headers`: clickjacking protection (`frame-ancestors`, `X-Frame-Options`), `X-Content-Type-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` and HSTS (two years, including subdomains). The per-page `<meta>` Content Security Policy remains the source of truth for everything else.

**Checks and deployment:** Cloudflare Pages deploys whatever reaches `main` and does not wait for CI. The same checks can be run before a push (`npm run verify`, `npm test`), and a failed check on `main` means fixing or rolling back at once. CodeQL runs on every push to `main` and weekly ([`codeql.yml`](.github/workflows/codeql.yml)); secret scanning with push protection is on.

### How the alpha forms are protected

The alpha page has two forms: the Founding 10 application and the feedback report. There are no accounts and no passwords. Each form has its own Cloudflare Pages Function in `functions/api/`:

1. **Bot check first.** Every submission needs a valid Cloudflare Turnstile token for that form and this site. If the check fails or cannot be reached, nothing is stored.
2. **Checked on the server.** Fields are cleaned, limited in length and checked against allowed values, and every database query uses bound parameters.
3. **Limits.** Repeated applications and reports are refused by email address and network, and new applications are limited per network and hour.
4. **Little is stored.** Submissions are kept in Cloudflare D1. IP addresses are never stored, only keyed hashes (HMAC-SHA256), which are erased after 30 days, the next time a form is sent. The [Privacy Policy](https://northstarstudioz.space/privacy) lists everything.
5. **Signed confirmation emails.** Submissions go to a Google Apps Script, signed with HMAC-SHA256, which sends the confirmation email.
6. **Secrets stay out of the repository.** They are kept in Cloudflare and Google, never in the pages or the code.

<p align="center">
  <img src="website/assets/logo.png" alt="NorthStar Studioz logo" width="200">
</p>

<h1 align="center">NorthStar Studioz</h1>

<p align="center">
  One person’s independent game project, making hand-tracked VR and mixed reality games for Meta Quest, and games for Android.
</p>

<p align="center">
  <a href="https://northstarstudioz.space/">Website</a> ·
  <a href="https://northstarstudioz.space/privacy">Privacy Policy</a> ·
  <a href="https://northstarstudioz.space/terms">Terms of Service</a>
</p>

---

## About

NorthStar Studioz is the independent, self-funded passion project of Vikas Sahani ([@VIKAS9793](https://github.com/VIKAS9793)), based in Mumbai, India. One person makes the games. There is no physical studio, no employees, no outside funding and no commercial partners. Its first game, **Rollsong** (a seated bare-hand Mixed Reality musical marble puzzle for Meta Quest 3 and 3S), is in **V0.2 Open Alpha** — see [northstarstudioz.space/beta](https://northstarstudioz.space/beta). Its second game, **Little Leviathans** (a cozy, offline-first 3D game for Android), is in development.

This repository contains the studio website and its public policies. Game source code, design documents and roadmaps are kept private.

## What we build

### Rollsong (Meta Quest)

Rollsong follows four principles:

- **Hands first.** Playable end to end with hand tracking: pinch, grab, turn and place. Controllers are optional.
- **The table is the level.** Passthrough and scene understanding put play on the real table in front of you.
- **Physical sound.** Sound designed around real materials and placed where it happens in the room.
- **Seated and comfortable.** Played from your seat, within arm's reach, with no artificial movement.

**Target platform:** Meta Horizon OS (Meta Quest 3 and Quest 3S), built with Unity URP, OpenXR and the Meta XR SDK.

### Little Leviathans (Android)

A cozy, offline-first 3D game for Android, in development. Raise seven gentle sea Guardians from the egg and bring a silent reef back to life. Nothing dies, nothing expires, and there are no forced ads.

## Website

The website in [`website/`](website/) is plain HTML and CSS. It uses no framework. Fonts, scripts and pictures come from the site itself. Other companies are contacted in only three cases: a visitor opts in to analytics (Google Analytics 4 and Mixpanel), presses play on a YouTube video, or uses the forms on the alpha page (Cloudflare Turnstile bot check). It is served by Cloudflare Pages at [northstarstudioz.space](https://northstarstudioz.space/), which deploys `website/` from `main` on every push and builds a preview for every pull request. GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) only verifies; it deploys nothing and does not hold a deployment back.

| Path | Purpose |
| --- | --- |
| `website/index.html` | Home page: the studio, a full-screen scene from each game, and contact |
| `website/games.html` | Games page: both games side by side, each opening its own page |
| `website/rollsong.html`, `little-leviathans.html` | One page per game |
| `website/beta.html` | Rollsong open alpha: how to join, the Founding 10 application and the feedback form |
| `website/about.html`, `press.html` | About the studio, and the press kit |
| `website/privacy.html`, `terms.html` | Privacy Policy and Terms of Service |
| `website/styles.css` | Styles for every page: self-hosted fonts, design tokens, one theme per game, and animations |
| `website/beta.css` | Extra styles for the alpha page's forms and tables |
| `website/assets/js/site.js` | Header, menu, scroll reveals, background loops, the film player and opt-in analytics |
| `website/assets/js/beta.js` | The alpha page's forms and the Turnstile check |
| `functions/api/`, `src/edge/` | Cloudflare Pages Functions that check and store the alpha forms (Cloudflare D1) |
| `scripts/apps-script-autoreply.gs` | Google Apps Script that sends the confirmation emails |
| `website/_headers` | HTTP security and caching headers (Cloudflare Pages) |
| `scripts/verify.mjs` | Security checks that run in CI |
| `scripts/test-beta-edge.mjs` | Tests for the alpha forms |
| `scripts/sitemap.mjs`, `lighthouse-budget.mjs` | Sitemap dates and the speed budget |
| `scripts/attribution-guard.mjs` | Owner-only authorship: rejects commits by anyone else or carrying AI attribution |

### Quiet motion

A **Quiet** switch (header on wide screens, footer everywhere) turns all movement off: the opening sequences, scroll reveals, parallax, background loops and page transitions. The choice is kept in this browser (`localStorage`, key `ns-quiet-motion`) and sent nowhere. The system's reduced-motion setting does the same without needing the switch. Hover effects apply only on devices that really hover, so touch screens never get a stuck hover state.

### AI-generated assets

The Little Leviathans game icon is made with ChatGPT and the studio film with Google Flow. Both are labelled on the site (About and the press kit) and listed here:

| Asset | Where it is used |
| --- | --- |
| `website/assets/img/games/little-leviathans-icon-*` | Little Leviathans game icon (made with ChatGPT). The other `little-leviathans-*` pictures are stills from the game |
| `website/assets/media/film*`, `website/assets/img/scenes/summit-*` | Studio film on About (made with Google Flow), its poster, and the night summit frames cut from it |
| `website/assets/og_image.jpg` | Social banner and press-kit download (studio emblem centred on a code-drawn dark starry sky) |

The social banner night sky is drawn in code, not generated.

The large pictures in `website/assets/img/scenes/` and the background loops in `website/assets/media/` are cut from the studio film and from captures of the games. The Rollsong ones were filmed in the game's own engine, Unity, on a PC, not on a headset. The board, pieces and marble run are the game's own; film lighting, a stand-in table and a posed hand model were added for filming. The Little Leviathans ones come from the two films recorded in the game; its grown Guardian models were made with [Meshy](https://www.meshy.ai) and modified in Blender ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The game titles in `website/assets/img/titles/` are traced from each game's own title art.

Headlines use Plus Jakarta Sans and Little Leviathans headings use Cinzel; body text uses Instrument Sans, and code uses JetBrains Mono. All four are under the SIL Open Font License (see `OFL.txt`). Rollsong headings use Rollsong Display, a smaller, renamed copy of TeX Gyre Pagella Bold under the GUST Font License (see `rollsong-display-LICENSE.txt`). All are served from `website/assets/fonts/`. The site is built with AI-assisted development; the owner reviews and is responsible for every change.

### Local development

```bash
npm ci                  # install the checking tools (Lighthouse)
npm run verify          # check CSP hashes, third-party loads and unsafe DOM sinks
npm test                # test the alpha forms
npx serve website       # serve locally, then open http://localhost:3000
```

After editing a stylesheet, a script or an inline `<script>`, run `npm run verify -- --fix-hashes`. It updates each page's Content Security Policy and the version in every style and script link (`styles.css?v=...`), so returning visitors never get new pages with old styles. CI fails if any security check fails, but Cloudflare Pages still publishes whatever reaches `main`, so run the checks before you push.

Every commit must be authored by the owner, with no AI co-author trailers, "Generated with" lines or session links. Dependabot is the only exception, and only for dependency and workflow files. CI checks every new commit and fails otherwise. To catch problems before pushing, enable the local hooks once per clone:

```bash
git config core.hooksPath .githooks   # commit-msg and pre-push ownership checks
```

## Contact

Email [studioznorthstar@gmail.com](mailto:studioznorthstar@gmail.com) for press enquiries or questions about the games. See [SUPPORT.md](SUPPORT.md) for other ways to reach us.

## Policies

- [LICENSE.md](LICENSE.md): proprietary license, with the third-party material it does not cover
- [SECURITY.md](SECURITY.md): vulnerability disclosure and the website security model
- [CONTRIBUTING.md](CONTRIBUTING.md): how to report issues and suggest changes
- [CODEOWNERS](.github/CODEOWNERS)

<sub>Meta, Meta Quest and Meta Horizon OS are trademarks of Meta Platforms, Inc. NorthStar Studioz is an independent developer and is not affiliated with, sponsored by or endorsed by Meta, Google or any other company.</sub>

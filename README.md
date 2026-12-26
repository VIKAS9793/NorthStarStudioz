<p align="center">
  <img src="website/assets/logo.png" alt="NorthStar Studioz logo" width="200">
</p>

<h1 align="center">NorthStar Studioz</h1>

<p align="center">
  An independent game studio making hand-tracked VR and mixed reality games for Meta Quest, and games for Android.
</p>

<p align="center">
  <a href="https://northstarstudioz.space/">Website</a> ·
  <a href="https://northstarstudioz.space/privacy">Privacy Policy</a> ·
  <a href="https://northstarstudioz.space/terms">Terms of Service</a>
</p>

---

## About

NorthStar Studioz is an independent game studio based in India, founded by Vikas Sahani ([@VIKAS9793](https://github.com/VIKAS9793)). Its first in-house game, **Rollsong** (a seated bare-hand Mixed Reality musical marble puzzle for Meta Quest 3 and 3S), is officially in **V0.2 Closed Beta** — see [northstarstudioz.space/beta](https://northstarstudioz.space/beta). Its second game, **Little Leviathans** (a cozy, offline-first 3D game for Android), is in development.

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

The website in [`website/`](website/) is plain HTML and CSS. It uses no framework and makes no third-party requests unless a visitor opts in to analytics (Google Analytics 4 and Mixpanel). It is served by Cloudflare Pages at [northstarstudioz.space](https://northstarstudioz.space/), which deploys `website/` from `main` on every push and builds a preview for every pull request. GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) only verifies; it deploys nothing.

| Path | Purpose |
| --- | --- |
| `website/index.html` | Home page, about the studio only, including the intro screen |
| `website/games.html` | Explore page: one card per game, each opening its own page |
| `website/rollsong.html`, `little-leviathans.html` | One page per game |
| `website/beta.html` | Rollsong closed beta: application and feedback forms |
| `website/styles.css` | All styles: self-hosted fonts, design tokens and animations |
| `website/assets/js/site.js` | Header, menu, scroll reveals and intro controller |
| `website/assets/js/gate-3d.js` | Generated 3D headset bundle. Do not edit by hand. |
| `src/gate/headset.js` | Source for the 3D headset (three.js) |
| `website/_headers` | HTTP security and caching headers (Cloudflare Pages) |
| `scripts/verify.mjs` | Security checks that run in CI |
| `scripts/attribution-guard.mjs` | Owner-only authorship: rejects commits by anyone else or carrying AI attribution |

### Quiet motion

A **Quiet** switch (header on wide screens, footer everywhere) turns all movement off: the landing letters, parallax, the reticle, the falling blocks and the intro. The choice is kept in this browser (`localStorage`, key `ns-quiet-motion`) and sent nowhere. The system's reduced-motion setting does the same without needing the switch. Hover effects apply only on devices that really hover, so touch screens never get a stuck hover state.

### AI-generated assets

Some of the site's background imagery is generated with ChatGPT. It is labelled on the site (About and the press kit) and listed here:

| Asset | Where it is used |
| --- | --- |
| `website/assets/img/stars.avif`, `stars.webp` | Star-field picture over the CSS night sky (ChatGPT) |
| `website/assets/img/tabletop-768.*`, `tabletop-1280.*` | Dim tabletop picture behind the player cards (ChatGPT) |
| `website/assets/img/games/little-leviathans-icon-*`, `little-leviathans-share.jpg` | Little Leviathans game icon and its first share picture (icon made with ChatGPT). The other `little-leviathans-*` pictures are stills from the game |
| `website/assets/og_image.jpg` | Social banner and press-kit download (studio emblem centred on a code-drawn dark starry sky) |

The intro-screen headset (`src/gate/headset.js`), the dusk horizon scene, and the social banner night sky are drawn in code, not generated. The site is built with AI-assisted development; the owner reviews and is responsible for every change.

### Local development

```bash
npm ci                  # install build tooling (esbuild, three)
npm run build           # rebuild website/assets/js/gate-3d.js from src/
npm run verify          # check CSP hashes, third-party loads and unsafe DOM sinks
npx serve website       # serve locally, then open http://localhost:3000
```

After editing an inline `<script>` in any page, run `npm run verify -- --fix-hashes` to update that page's Content Security Policy. CI fails if the committed bundle differs from a fresh build or if any security check fails.

Every commit must be authored by the owner, with no AI co-author trailers, "Generated with" lines or session links. Dependabot is the only exception, and only for dependency and workflow files. CI checks every new commit and will not deploy otherwise. To catch problems before pushing, enable the local hooks once per clone:

```bash
git config core.hooksPath .githooks   # commit-msg and pre-push ownership checks
```

## Contact

Email [studioznorthstar@gmail.com](mailto:studioznorthstar@gmail.com) for questions, partnerships or press. See [SUPPORT.md](SUPPORT.md) for other ways to reach us.

## Policies

- [LICENSE.md](LICENSE.md): proprietary license
- [SECURITY.md](SECURITY.md): vulnerability disclosure and the website security model
- [CONTRIBUTING.md](CONTRIBUTING.md): how to report issues and suggest changes
- [CODEOWNERS](.github/CODEOWNERS)

<sub>Meta, Meta Quest and Meta Horizon OS are trademarks of Meta Platforms, Inc. NorthStar Studioz is an independent developer and is not affiliated with or endorsed by Meta.</sub>

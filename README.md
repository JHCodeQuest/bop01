# BOP//01 — Daily Tactile Memory Game

**BOP//01** is a daily 10-move pocket-synth memory puzzle inspired by *Bop-It* and *Wordle*. Watch and listen to today's 10-step tactile combo, reproduce all 10 moves cleanly in up to 5 attempts, and share a spoiler-free emoji score card—built with Vanilla TypeScript, Web Audio synthesis, and **$0** backend infrastructure.

## Features

- **Daily 10-Move Puzzle + Unlimited Practice:** Deterministic daily sequences seeded from your local calendar date (`DD/MM/YYYY`), plus an unlimited Practice Mode for warm-ups.
- **Full Combo Mastery & Hard Mode (`2.0s`):** Complete all 10 moves in one clean pass within 5 attempts. Enable **Hard Mode** before your first move to enforce a `2.0s` per-move timer (locks in once Attempt 1 begins in Daily Mode).
- **4 Tactile Hardware Controls:**
  - **BOP ●** — Tap/Click or `Space` / `Enter`
  - **TWIST ↻** — Tap/Drag knob or `A` / `D` / `←` / `→`
  - **PULL ↓** — Tap/Pull fader or `S` / `↓`
  - **FLICK ↔** — Tap/Flick toggle or `W` / `↑`
- **Zero-Byte Web Audio Pocket Synth:** All move voices, metronome ticks, error buzzes, and win arpeggios are synthesized live via the browser Web Audio API.
- **Built-in `A11Y` Accessibility Suite:**
  - **Voice Callouts** (Web Speech API)
  - **High Contrast** theme (`#000000` / `#ffffff` / `#ffeb3b` / `#00e5ff`)
  - **Slow Speed (`0.7×`)** playback tempo
  - **Haptics** (`navigator.vibrate` tactile signatures)
  - **Reduced Motion** (respects OS `prefers-reduced-motion` and manual override)
  - Colorblind-safe `✓` / `×` / `●` LED strip and `aria-live` announcements
- **100% Client-Side & `$0` Local Persistence:** Daily progress, streaks, stats, accessibility preferences, and saved feature ideas are stored in `localStorage` (`bop01:v1` and `bop01:ideas:v1`).

---

## Local Development

```bash
npm install
npm run dev
```

Other useful commands:

```bash
npm test        # Run Vitest unit & UI test suite
npm run typecheck  # Run strict TypeScript check (tsc --noEmit)
npm run build      # Build production static bundle to dist/
npm run preview    # Preview the built dist/ bundle locally
```

---

## Customizing `src/config.ts`

Update [src/config.ts](./src/config.ts) to link your live deployment URL and optional external links inside the **+ IDEA** (Suggest a Feature) modal:

```ts
export const APP_CONFIG = {
  appName: 'BOP//01',
  epochDate: '29/12/2026',
  sequenceLength: 10,
  maxAttempts: 5,
  hardMoveMs: 2000,
  playbackStepMs: 620,
  playbackActiveMs: 400,
  debounceMs: 80,
  deployUrl: 'https://your-bop01-url.example', // Included in copied Share Cards
  feedback: {
    githubRepo: 'your-username/your-repo',   // Enables "OPEN GITHUB ISSUE" button
    email: 'hello@example.com',              // Enables "SEND EMAIL" button
    formUrl: 'https://forms.example/idea',   // Enables "OPEN FEEDBACK FORM" button
  },
  analytics: {
    goatcounterCode: '',                     // Optional GoatCounter site code
    cloudflareBeaconToken: '',               // Optional Cloudflare Web Analytics token
  },
} as const;
```

Leave `deployUrl`, `feedback`, or `analytics` fields as `''` to keep everything purely local at `$0`.

---

## Free Privacy-First Analytics (`$0`)

**BOP//01** supports cookie-free, banner-free, `$0` analytics out of the box via [GoatCounter](https://www.goatcounter.com/) and [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/). Local development (`localhost`, `127.0.0.1`, `[::1]`, `*.local`, and `file://`) is automatically skipped so testing never inflates player numbers, and blocked/offline requests fail silently without console errors.

1. **GoatCounter (Pageviews + Anonymous Funnel Events):**
   - Create a free GoatCounter site and copy your site code (e.g., `bop01` from `https://bop01.goatcounter.com`).
   - Set `analytics.goatcounterCode` in `src/config.ts`.
   - Tracks anonymous gameplay funnel events (`daily-start`, `daily-hard-start`, `daily-win`, `daily-loss`, `share-copy`, `feature-idea-open`) with zero cookies or PII.
2. **Cloudflare Web Analytics (Optional Edge Pageviews & Core Web Vitals):**
   - Enable Web Analytics in your Cloudflare Dashboard for your domain/Pages site and copy the beacon token.
   - Set `analytics.cloudflareBeaconToken` in `src/config.ts`.

---

## Free `$0` Static Deployment

`vite.config.ts` sets `base: './'`, so the compiled `dist/` folder works cleanly from either a root domain or a repository subpath with zero server-side configuration.

### Option A: GitHub Pages (`$0`)

1. Build locally or via GitHub Actions:
   - **Quick CLI push (`gh-pages`):**
     ```bash
     npm run build
     npx gh-pages -d dist
     ```
   - **GitHub Actions:** Add a workflow on push to `main` that runs `npm ci && npm run build` and deploys `./dist` using `actions/upload-pages-artifact` + `actions/deploy-pages`.
2. In your repository **Settings → Pages**, choose **GitHub Actions** (or the `gh-pages` branch).
3. If your site is served at `https://<user>.github.io/<repo>/`, set `deployUrl` in `src/config.ts` to match so Share Cards include the link.

### Option B: Cloudflare Pages (`$0`)

1. **Connect Git repo (recommended):**
   - In the Cloudflare Dashboard, open **Workers & Pages → Create → Pages → Connect to Git**.
   - Select your repository, set **Build command** to `npm run build`, and **Build output directory** to `dist`.
2. **Direct drag-and-drop upload (no Git needed):**
   - Run `npm run build` locally.
   - In **Workers & Pages → Create → Pages → Upload assets**, drag and drop the `dist/` folder and deploy.

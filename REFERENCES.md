# Classroom English design references

The visual system preserves the approved 1672 × 941 classroom mockup and Option C 10-Day Stamp Board Home mockup across every screen of the React + Node full-stack application—including the Sign-In card and Admin course manager.

- **Classroom mockup A, Day 9 & Option C Stamp Board Home.** Header 77 px tall, flat classroom yellow `#fdcb10`, crisp `#000000` ink on pure `#ffffff`, centered white monospace counter, square tactile keys with hard 6 px offset. Paired action buttons use heavy black strokes, 12 px corner radius, and instant press feedback. The Option C Home screen pairs a compact chalkboard header strip (`X of 50 done`, `Student | Teacher` role switch, `Start / Continue` CTA) with a 2 × 5 ten-day stamp grid (`●` filled / `○` remaining) that fills `#fdcb10` yellow on completion.
- **[Quick, Draw!](https://quickdraw.withgoogle.com/)** — yellow topbar, floating white Roboto Mono counter, tactile square keys with instant press, and 500 px compact breakpoint.
- **[Playdate](https://help.play.date/)** — high-contrast white bordered panels, crisp black-and-white action pairs, inverted list rows, and native `<dialog>` keyboard navigation—applied consistently to Sign-In, Menu, Parent/Teacher summary, and the Admin course manager.
- **[Casual Birder](https://play.date/games/casual-birder/)** — monochrome 1-bit classroom poses and 50 chalkboard visual cues (`ART.txt`).
- **Fonts & icons.** Locally packaged OFL fonts (`Jersey 10`, `Galmuri11`, `Roboto Mono`) and Pixelarticons monochrome SVG glyphs in `public/assets/`.
- **ScholarsVista G6 Classroom English Workbook**, pp. 1–12. All 50 bilingual pairs seeded in `server/data/g6Seed.js` with Unit 7 (Sets 43–50) normalized to student-first speaking order.

## Full-stack architecture & reliability notes (v7)

- **React 19 + TypeScript + Node.js Express**: Migrated from vanilla JS into modular typed components (`LoginScreen`, `HomeBoard`, `ExerciseStage`, `MenuDialog`, `AdminPanel`) backed by an Express REST API (`server/app.js`, `server/auth.js`, `server/store.js`, `api/index.js` for Vercel serverless).
- **Accounts & RBAC**: Seeded `student` (`student123`) and `admin` (`admin123`) accounts using `scryptSync` password hashing and HMAC-SHA256 signed `HttpOnly` session cookies. Server enforces `401` / `403` on all course mutation routes.
- **Minimal Admin Panel**: Clean 2-view course manager (course list with live student counts + single-screen inline course/dialogue editor + 2-tap `Confirm delete`). Automatically clears stale MP3 URLs if an admin edits English text so browser local TTS speaks the updated line cleanly.
- **Audio & child privacy**: Preserves in-memory MP3 `Blob` preloading, lossless trailing-silence trimming (48.0s removed across all 100 MP3s), mutually exclusive audio/mic state machine, solo `1.0×` learner voice auto-play after Stop, `Cancel` during request/live/saving, and strictly zero cloud voice uploads.

## Verification

- `npm test` (`tests/api.test.ts` + `tests/app.test.tsx`): Verifies Auth, signed cookies, Student `403` RBAC, Admin course CRUD, validation, disk persistence, stale-MP3 invalidation, all 50 seeded dialogues, pause/record/cancel/stall/rate edge cases, and full Admin UI flows.
- `tests/audio.html` (live Chromium via Vite): 11 / 11 Web Audio DSP + MP3 preloader checks pass.
- Live Chromium E2E (`1280×800` & `390×844` against `node server/index.js`): Verified Login, session + progress persistence across page reload, zero-scroll mobile Stamp Board (`746.4px / 844px`), and Admin Create → Preview → Delete with 0 console errors.

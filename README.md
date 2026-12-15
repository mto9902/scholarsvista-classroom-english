# ScholarsVista Classroom English (React + TypeScript + Node.js)

A full-stack elementary English practice web app built with **React 19 + TypeScript (Vite)** and a **Node.js + Express** backend, featuring 50 bilingual Grade 6 workbook conversations, Student & Admin accounts, a zero-clutter Admin course manager (create, edit, delete courses & dialogues), a 10-day stamp board (`하루 5세트 · 10일 학습표`), and 100% local voice recording with Web Audio DSP.

## Demo accounts

| Role | Username | Password | Access |
|---|---|---|---|
| **Student** | `student` | `student123` | 10-Day Stamp Board, Unit-grouped Phrasebook (`All` / `Tricky`), listening-gap exercises, local voice recording, server-synced progress |
| **Admin** | `admin` | `admin123` | Course manager (add / edit / delete courses & dialogues), live student completion counts, 1-click Student preview |

*(Both accounts are also available as 1-click demo buttons on the Sign-In screen.)*

## Run locally

```bash
npm install
npm run dev
```

- Frontend (Vite dev server with `/api` proxy): `http://127.0.0.1:5173/`
- Backend (Node.js Express API): `http://127.0.0.1:3001/`

Or run the production bundle directly from Node:

```bash
npm run build
npm start
```

Open `http://127.0.0.1:3001/`. On Vercel, `vercel.json` builds the Vite frontend into `dist/` and routes `/api/*` to the Node serverless entry in `api/index.js`.

## Architecture

- **Frontend (`src/` — React 19 + TypeScript + Vite)**:
  - `src/components/LoginScreen.tsx`: Clean Playdate-styled sign-in form with 1-click demo accounts.
  - `src/components/HomeBoard.tsx`: Minimal 10-Day Stamp Board (`Day 1`–`Day 10`, five stamp dots per day, yellow completed cards), `Student | Teacher` role switcher, `Phrases` quick-jump key, and automatic course switcher when multiple courses exist.
  - `src/components/Phrasebook.tsx`: Unit-grouped dialogue & key-phrase reference (`Unit 1 · Warm-up` through `Unit 7 · Student-led`) with yellow-highlighted target expressions, `All (50)` | `Tricky (N)` filter, 1-tap `Listen` / `Stop` playback, and `Practice ›` jump.
  - `src/components/ExerciseStage.tsx`: Always-visible English + Korean lines, stationary `Listen` / `Pause` / `Resume` bar, two calm action phases (`Fill the blank` → `Record / Next`), live 3-bar mic meter, `Cancel` safety, and solo `1.0×` voice playback after Stop.
  - `src/components/MenuDialog.tsx`: Simplified flat Playdate `<dialog>` with zero nested sub-menus — `Home` (when away from Home), `Phrasebook`, `Slow audio (0.8×)`, `Try this one again`, 2-tap `Reset progress`, `Admin panel` (admin only), and `Sign out`, paired with a persistent `‹ Home` key in the top bar on every non-Home screen.
  - `src/components/AdminPanel.tsx`: Zero-clutter course manager — list courses with live student completion, `+ New course` (pre-filled starter dialogue), inline expandable dialogue editor, and 2-tap `Confirm delete`.
  - `src/audio/sound.ts`: Framework-agnostic `Sound` (in-memory MP3 `Blob` preloader, explicit per-clip rate, local TTS fallback for newly authored admin dialogues) and `Microphone` (`AnalyserNode` meter, Safari-safe `onstop` track release, timeout-guarded 16-bit WAV silence trimmer + volume leveler).
- **Backend (`server/` + `api/index.js` — Node.js + Express)**:
  - `server/auth.js`: `crypto.scryptSync` password hashing (`timingSafeEqual`) and HMAC-SHA256 signed `HttpOnly` session cookies (stateless across Vercel serverless invocations).
  - `server/app.js`: REST API with server-side RBAC (`401` unauthenticated, `403` non-admin mutations):
    - `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
    - `GET /api/courses`, `POST /api/courses`, `PUT /api/courses/:id`, `DELETE /api/courses/:id`, `POST /api/courses/restore-g6`
    - `GET /api/progress`, `PUT /api/progress/:courseId`, `PUT /api/progress/preferences`, `DELETE /api/progress`
  - `server/store.js`: Clean repository layer storing solved/tricky state by stable `lesson.id` (immune to dialogue reordering/edits), clearing stale MP3 URLs if an admin edits English text, persisting atomically to `server/data/store.json` locally and `/tmp` on Vercel (ready to swap directly to Postgres).
- **Bundled audio (`public/assets/audio/`)**: 100 static MP3 clips (`01-0.mp3`–`50-1.mp3`) — teacher lines via Kokoro-82M (`af_heart`), student lines via `en-US-AnaNeural` (`-12Hz`, `scripts/generate-student-voices.py`), losslessly trimmed of 48.0s of trailing dead silence (`scripts/trim-audio-silence.py`).
- **100% local voice privacy**: Zero cloud speech-to-text APIs and zero voice uploads. Recordings stay strictly in browser RAM (`URL.createObjectURL`) and revoke on re-record, navigation, Home return, or sign-out.

## Automated & live browser verification

```bash
npm test          # Vitest: Node Express API/RBAC/CRUD/persistence + React UI/audio/mic/Admin edge cases
npm run build     # Strict TypeScript check (tsc --noEmit) + Vite production bundle
```

For the live browser Web Audio DSP + MP3 preloader test, run `npm run dev:web` and open `http://127.0.0.1:5173/tests/audio.html`.

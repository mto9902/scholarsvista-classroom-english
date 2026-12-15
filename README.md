# ScholarsVista Classroom English

An elementary English web app with 50 bilingual Grade 6 workbook conversations across a 10-day stamp board (`하루 5세트 · 10일 학습표`). Every conversation includes two preloaded studio-trimmed model voices, a matched chalkboard illustration, an immediate bilingual listening-gap exercise, and 100% local voice recording with automatic silence trimming.

## Try the lesson

1. **10-Day Stamp Board Home**: Opens onto a calm 10-day progress board (`Day 1`–`Day 10`, five stamp dots per day) matching the workbook cover’s 10-day study plan. Toggle between **Student** and **Teacher** roles right on Home, tap **Start Day 1** / **Continue Day N**, or jump straight into any day card. Completed days fill yellow with five solid black dots (`● ● ● ● ●`).
2. **Listen & fill in the blank**: Both English and Korean translations stay permanently visible beneath each speaker. Press the stationary **Listen** button right under the dialogue to hear both preloaded speakers (with instant Pause / Resume), and choose the missing words from the three phrases below. Wrong choices cross out in place with zero layout shift.
3. **Record & hear yourself**: Once solved, the yellow line completes cleanly. Press **Record**, allow the microphone, and read the yellow line. A live 3-bar level meter inside **Stop** confirms voice input, and **Cancel** is always available. Press **Stop** to trim dead air, level quiet mic volume locally, and automatically hear **only your own recorded voice** at natural `1.0×` speed.
4. **Navigate calmly**: Press **Next** to continue or **‹ Home** in the top-left bar anytime to return to your 10-day stamp board. Finishing a day invites the learner to **Review tricky** lines, **Be the teacher**, or start the next day.
5. **Menu & school operations**: Open **Menu** to browse individual topics, toggle **Slow audio (`0.8×`)** for model playback, or open the tucked-away **Parent / Teacher** readiness summary (10-day Student & Teacher matrix, tricky lines before Zoom class, 1-click clipboard summary, and rapid 2-tap progress reset). For a student-led question, pick **Day 9** or **Day 10**.

## Run locally

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8000/` in a desktop or mobile browser. For other devices, deploy `dist/` over HTTPS (included `vercel.json` serves `dist/` with zero build step). No backend, account, API key, external font service, or database is required.

## Architecture & audio pipeline

- **Zero-dependency frontend**: Plain HTML, CSS, and JavaScript in `dist/src/`.
  - `lessons.js`: Decoupled workbook content pack (50 bilingual exchanges, unit map, role order, chalkboard tile IDs). New grades (G1–G5) swap in as data + audio without changing app code.
  - `prompts.js`: 100 role-specific listening gap choices (shuffled per fresh attempt).
  - `sound.js`: Single-channel audio player with in-memory `Blob` preloading (current + next conversation pairs cached for 0 ms turn transitions), `0.82×` pitch-preserved model slow mode (never slowing learner recordings), Safari-safe `MediaRecorder` track release, live `AnalyserNode` voice meter, timeout-guarded on-device Web Audio silence trimming + peak leveling (mono 16-bit WAV encoder), and hard stall recovery.
  - `classroom.js`: Two-screen architecture (10-Day Stamp Board Home ↔ Practice Stage) with a mutually exclusive audio/microphone state machine, struggle tracking (`tricky`), and synchronous Playdate-styled `<dialog>` navigation + Parent/Teacher summary.
- **Bundled voices (`dist/assets/audio/`)**: 100 static MP3 clips (`01-0.mp3` through `50-1.mp3`) — teacher lines via Kokoro-82M (`af_heart`) and student lines via `en-US-AnaNeural` (`-12Hz`, reproducible via `scripts/generate-student-voices.py`), losslessly trimmed of trailing dead silence via `scripts/trim-audio-silence.py`.
- **100% local child privacy**: Zero cloud speech APIs, zero voice uploads, zero accounts, and zero trackers. Progress (`solved`, `tricky`, role, slow preference) stays locally under `scholarsvista.g6.dialogues.v3`. Voice recordings stay strictly in browser RAM (`URL.createObjectURL`) and are revoked on re-record, navigation, Home return, or tab close.

## Verification

Install the test-only dependency and run the automated flow & edge-case suite (Node 20+):

```bash
npm install --no-save --package-lock=false jsdom@25
node tests/flow.cjs
```

For the live browser Web Audio, preloading & recording integration test:

```bash
python3 -m http.server 8001 --bind 127.0.0.1
```

Open `http://127.0.0.1:8001/tests/audio.html` and click **Run audio test**.

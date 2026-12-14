# ScholarsVista Classroom English

An elementary English web app with 50 bilingual Grade 6 workbook conversations across 10 days. Every conversation includes two distinct model voices, a matched chalkboard illustration, an adaptive listening fill-in-the-blank exercise, and local voice recording with automatic silence trimming.

## Try the lesson

1. Look for **Student (you)**. A yellow blank marks the missing words and the learner's Korean line starts tucked behind **Show Korean (`우리말 보기`)** so the listening task stays genuine. Press **Play conversation** (or toggle **Slow** for `0.82×` pitch-preserved audio).
2. Choose the words you heard. A wrong choice is crossed out and automatically reveals the Korean clue so the learner never feels stuck. **Replay conversation** always plays both lines in order.
3. To speak, press **Record my line**, allow the microphone, and read the yellow line. A live 3-bar level meter inside **Stop** confirms audio input. Press **Stop** to automatically trim leading/trailing dead air, level the mic volume, and hear the full conversation with your voice in your role. Where supported by the browser, passive on-device speech recognition confirms key phrases or gently underlines missed words so tapping them speaks each word slowly.
4. Press **Next** to continue. Recording is optional and never negatively scored. Five completed conversations finish the day and invite the learner to **Review tricky** lines, **Be the teacher** (daily role swap), or start the next day.
5. Use **Menu** to browse days by workbook unit (`Warm-up` through `Student-led`), switch roles, retry a set, or open the tucked-away **Parent / Teacher** readiness summary (10-day Student & Teacher matrix, tricky lines before Zoom class, clipboard export, and 2-tap progress reset). For a student-led question, choose **Day 9 · Zoom & Student-led → Slow down**.

## Run locally

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8000/` in a desktop or mobile browser. For other devices, deploy `dist/` over HTTPS (included `vercel.json` serves `dist/` with zero build step). No backend, account, API key, external font service, or database is required.

## Architecture & audio pipeline

- **Zero-dependency frontend**: Plain HTML, CSS, and JavaScript in `dist/src/`.
  - `lessons.js`: Decoupled workbook content pack (50 bilingual exchanges, unit map, role order, chalkboard tile IDs). New grades (G1–G5) swap in as data + audio without changing app code.
  - `prompts.js`: 100 role-specific listening gap choices (shuffled per fresh attempt).
  - `sound.js`: Single-channel audio sequencer with `0.82×` pitch-preserved slow mode, Safari-safe `MediaRecorder` track release, live `AnalyserNode` voice meter, on-device Web Audio silence trimming + peak leveling (mono 16-bit WAV encoder), and optional non-blocking `SpeechRecognition`.
  - `classroom.js`: Finite-state exercise flow, single-entry-per-conversation browser history, adaptive Korean scaffolding, struggle tracking (`tricky`), and Playdate-styled `<dialog>` navigation + Parent/Teacher summary.
- **Bundled voices (`dist/assets/audio/`)**: 100 static MP3 clips (`01-0.mp3` through `50-1.mp3`) — teacher lines via Kokoro-82M (`af_heart`) and student lines via `en-US-AnaNeural` (`-12Hz`, reproducible via `scripts/generate-student-voices.py`).
- **Privacy & local storage**: Progress (`solved`, `tricky`, slow preference) stays locally under `scholarsvista.g6.dialogues.v3`. Recordings stay strictly in browser memory and are revoked on navigation or tab close.

## Verification

Install the test-only dependency and run the automated flow suite (Node 20+):

```bash
npm install --no-save --package-lock=false jsdom@25
node tests/flow.cjs
```

For the live browser Web Audio & recording integration test:

```bash
python3 -m http.server 8001 --bind 127.0.0.1
```

Open `http://127.0.0.1:8001/tests/audio.html` and click **Run audio test**. It feeds a synthetic silence-padded tone through `MediaRecorder`, `AnalyserNode`, the silence trimmer, WAV encoder, and `0.82×` audio player without requiring a physical microphone.

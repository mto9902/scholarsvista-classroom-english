# ScholarsVista Classroom English

An elementary English web app with 50 bilingual workbook conversations across 10 days. Every conversation has two voices, a chalkboard illustration and one listening question for each role.

## Try the lesson

1. Look for **Student (you)**. A yellow blank marks the missing words. Press **Play conversation**. Both speakers play in the original order.
2. Choose the words you heard. A wrong choice is crossed out and the other choices stay in place. **Replay conversation** always plays both lines. A correct choice completes the sentence and highlights the whole speaking part.
3. To speak, press **Record my line**, allow the microphone and read the yellow line. Press **Stop**. Hear the full conversation with your voice in your role. Compare **Play my version** with **Play original conversation**. **Record again** replaces your last successful recording when a new take succeeds.
4. Press **Next** to hear the following conversation. Recording is optional. A correct listening answer earns the check mark. Speech is never scored. Five checked conversations complete the day.
5. Use **Menu** to switch roles, try a question again or pick a day. For a student-led question, choose **Day 9**, then **Slow down**. The student opens the final eight conversations.
6. Both **Back** and browser Back go to the previous conversation. In a menu, Back moves up one level. Closing the menu returns to the exercise. Playback and answers stay on the current page. Navigating away stops sound and releases the microphone.

## Run locally

In the extracted `classroom` folder run `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist` and open http://127.0.0.1:8000/ in a desktop browser. For other devices, host the contents of `dist` over HTTPS. No install, account, API key, external font service or database is needed for local use. The browser needs microphone permission to record.

## Content and storage

- Plain HTML, CSS and JavaScript. `dist/src/lessons.js` contains the original English, Korean, role order and picture IDs. `prompts.js` contains the 100 listening questions in matching line order. In each bank the first string is an exact span of that line. The other two are authored alternatives. The app shuffles all three on each fresh attempt.
- `classroom.js` runs one exercise per history entry, tracks each role separately and renders the speaker, blank, choices, completed answer and recording controls. `sound.js` owns the audio player and recorder. Kokoro-82M v1.0 produced the model voices locally (af_heart and am_fenrir via kokoro-onnx). The 100 MP3 files use the set number and zero-based line position. No speech service is called.
- The browser saves the current question, choice order, attempts, completion and selected role under `scholarsvista.g6.dialogues.v3`. The new challenges have their own progress, so older self-reported practice stays separate. No names or student accounts are collected.
- Recording begins only after a button press and permission. A take stays in memory until it is replaced, the learner retries or leaves the question, or the page closes. Recording stops after 30 seconds at most. No voice upload or persistent recording storage.
- The workbook supplies the dialogues. The listening questions and answer choices are practice material for this prototype. Recording can be repeated. The workbook's three spoken repetitions and picture-only recall are not enforced. See REFERENCES.md for the reference screens and ART.txt for the original illustration prompts. Asset licenses are included.

## Verification

Install the test-only dependency with `npm install --no-save --package-lock=false jsdom@25` in this folder. Run `node tests/flow.cjs` to exercise both roles, all 100 questions and audio paths, playback substitutions, recording cancellation, permission errors, navigation and saved progress.

For the browser audio check, serve the project root with `python3 -m http.server 8001 --bind 127.0.0.1`. Visit http://127.0.0.1:8001/tests/audio.html and choose **Run audio test**. It feeds a synthetic tone to the browser's recorder without using the hardware microphone. Only `dist` is deployed.

#!/usr/bin/env python3
"""
Reproducible student voice generator for ScholarsVista Classroom English.
Reads dist/src/lessons.js and synthesizes all lines where role == "student"
using Microsoft Edge Neural TTS (en-US-AnaNeural pitched -12Hz for an
articulate Grade 6 student voice), leaving teacher lines untouched.

Usage:
  uv run --with edge-tts python3 scripts/generate-student-voices.py
"""
import asyncio
import json
import os
import re
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
LESSONS_JS = ROOT / "dist" / "src" / "lessons.js"
AUDIO_DIR = ROOT / "dist" / "assets" / "audio"

VOICE = "en-US-AnaNeural"
PITCH = "-12Hz"
RATE = "-3%"


def load_student_lines():
    src = LESSONS_JS.read_text(encoding="utf-8")
    match = re.search(r"window\.lessons\s*=\s*(\[[\s\S]*?\]);", src)
    if not match:
        raise RuntimeError("Could not parse window.lessons from dist/src/lessons.js")
    lessons = json.loads(match.group(1))
    jobs = []
    for idx, item in enumerate(lessons):
        for pos, line in enumerate(item["lines"]):
            if line["role"] == "student":
                jobs.append((AUDIO_DIR / f"{idx + 1:02d}-{pos}.mp3", line["en"]))
    return jobs


async def synthesize_all(jobs):
    sem = asyncio.Semaphore(6)

    async def one(out_path: Path, text: str):
        async with sem:
            for attempt in range(3):
                try:
                    comm = edge_tts.Communicate(text, voice=VOICE, pitch=PITCH, rate=RATE)
                    await comm.save(str(out_path))
                    if out_path.stat().st_size > 2000:
                        return
                except Exception:
                    if attempt == 2:
                        raise
                    await asyncio.sleep(1)

    await asyncio.gather(*(one(path, text) for path, text in jobs))


if __name__ == "__main__":
    jobs = load_student_lines()
    print(f"Synthesizing {len(jobs)} student MP3s ({VOICE}, pitch={PITCH}, rate={RATE})...")
    asyncio.run(synthesize_all(jobs))
    sizes = [p.stat().st_size for p, _ in jobs]
    print(f"Done: {len(sizes)} files (min={min(sizes)}B, max={max(sizes)}B)")

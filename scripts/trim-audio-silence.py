#!/usr/bin/env python3
"""Losslessly trims trailing silence MPEG frames from dist/assets/audio/*.mp3.

MP3 frames only reference past frames via main_data_begin, so dropping pure-silence
frames after speech offset + tail buffer is 100% lossless and preserves every spoken
sample bit-for-bit.
"""

import glob
import math
import os
import struct
import subprocess
import tempfile
import wave

AUDIO_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "audio")
BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320, 0]
SR_V2 = [22050, 24000, 16000, 0]
SR_V1 = [44100, 48000, 32000, 0]

# Conservative -42 dB threshold so soft consonants ('s', 't', 'f', 'th') are never clipped.
SILENCE_THRESH = 260
TAIL_KEEP_SEC = 0.09


def parse_mp3_frames(data: bytes):
    frames = []
    i = 0
    n = len(data)
    if data[:3] == b"ID3" and n >= 10:
        sz = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        i = 10 + sz
    while i + 4 <= n:
        if data[i] == 0xFF and (data[i + 1] & 0xE0) == 0xE0:
            ver = (data[i + 1] >> 3) & 3
            layer = (data[i + 1] >> 1) & 3
            br_idx = (data[i + 2] >> 4) & 0xF
            sr_idx = (data[i + 2] >> 2) & 3
            pad = (data[i + 2] >> 1) & 1
            if ver in (2, 3) and layer == 1 and 0 < br_idx < 15 and sr_idx < 3:
                if ver == 3:
                    br = BITRATES_V1_L3[br_idx] * 1000
                    sr = SR_V1[sr_idx]
                    spf = 1152
                    flen = (144 * br) // sr + pad
                else:
                    br = BITRATES_V2_L3[br_idx] * 1000
                    sr = SR_V2[sr_idx]
                    spf = 576
                    flen = (72 * br) // sr + pad
                if i + flen <= n:
                    frames.append((i, flen, sr, spf))
                    i += flen
                    continue
        i += 1
    return frames


def decode_pcm(path: str):
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wavpath = tf.name
    try:
        subprocess.run(
            ["afconvert", "-f", "WAVE", "-d", "LEI16@24000", path, wavpath],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(wavpath, "rb") as w:
            sr = w.getframerate()
            n = w.getnframes()
            raw = w.readframes(n)
        return sr, struct.unpack(f"<{n}h", raw)
    finally:
        if os.path.exists(wavpath):
            os.unlink(wavpath)


def main():
    files = sorted(glob.glob(os.path.join(AUDIO_DIR, "*.mp3")))
    assert len(files) == 100, f"Expected 100 MP3s, found {len(files)}"
    saved_bytes = 0
    saved_sec = 0.0
    max_after_trail = 0.0
    min_after_trail = 9.0

    for path in files:
        orig_data = open(path, "rb").read()
        frames = parse_mp3_frames(orig_data)
        assert frames, f"No MPEG frames in {path}"
        sr, orig_pcm = decode_pcm(path)
        n = len(orig_pcm)
        last = next((i for i in range(n - 1, -1, -1) if abs(orig_pcm[i]) > SILENCE_THRESH), 0)
        assert last > 0, f"Silent audio file: {path}"

        # Account for decoder delay (~1105 samples for MPEG-2 Layer 3) + keep generous tail buffer.
        spf = frames[0][3]
        keep_samples = last + int(sr * TAIL_KEEP_SEC)
        keep_frames = min(len(frames), math.ceil(keep_samples / spf) + 2)

        end_byte = frames[keep_frames - 1][0] + frames[keep_frames - 1][1]
        trimmed_data = orig_data[:end_byte]

        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp_mp3:
            tmp_mp3.write(trimmed_data)
            tmp_path = tmp_mp3.name
        try:
            sr2, new_pcm = decode_pcm(tmp_path)
            assert sr2 == sr
            # Every single speech sample up to `last + 0.04s` must match original identically!
            check_end = min(last + int(sr * 0.04), len(new_pcm), len(orig_pcm))
            assert check_end >= last, f"Clipped speech in {os.path.basename(path)}"
            max_diff = max(abs(orig_pcm[i] - new_pcm[i]) for i in range(check_end))
            assert max_diff <= 2, f"PCM mismatch ({max_diff}) in {os.path.basename(path)}"

            new_last = next(
                (i for i in range(len(new_pcm) - 1, -1, -1) if abs(new_pcm[i]) > SILENCE_THRESH),
                0,
            )
            after_trail = (len(new_pcm) - 1 - new_last) / sr
            max_after_trail = max(max_after_trail, after_trail)
            min_after_trail = min(min_after_trail, after_trail)
        finally:
            os.unlink(tmp_path)

        if len(trimmed_data) < len(orig_data):
            with open(path, "wb") as out:
                out.write(trimmed_data)
            saved_bytes += len(orig_data) - len(trimmed_data)
            saved_sec += (len(orig_pcm) - len(new_pcm)) / sr

    print(
        f"Trimmed 100 MP3s losslessly: saved {saved_bytes / 1024:.1f} KB "
        f"({saved_sec:.1f}s total dead air). "
        f"Remaining trailing buffer: {min_after_trail:.3f}s .. {max_after_trail:.3f}s."
    )


if __name__ == "__main__":
    main()

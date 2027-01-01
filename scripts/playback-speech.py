"""Offline lab worker. Read up to 30 s of mono s16le and emit aggregates only."""
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"

import numpy as np
from faster_whisper import WhisperModel

limit = 30 * 16000 * 2
raw = sys.stdin.buffer.read(limit + 1)
if not raw or len(raw) > limit or len(raw) % 2:
    sys.exit(2)

model = WhisperModel(
    "base", download_root=sys.argv[1], local_files_only=True,
    device="cpu", compute_type="int8", cpu_threads=3,
)
audio = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
segments, info = model.transcribe(
    audio, beam_size=1, vad_filter=True, condition_on_previous_text=False,
)
count = 0
duration = 0.0
# Whisper can place the last timestamp in padding beyond the captured window.
previous_end = 0.0
for segment in segments:
    start = max(previous_end, segment.start)
    end = min(info.duration, segment.end)
    if segment.no_speech_prob < 0.4 and segment.avg_logprob > -1 and end > start:
        count += 1
        duration += end - start
        previous_end = end
print(info.language, info.language_probability, count, round(duration * 1000))

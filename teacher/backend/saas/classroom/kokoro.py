"""One local model per portal, stdin/stdout only. Never write lesson text or audio to disk."""
import base64
import io
import json
import sys
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx as so

root = Path(sys.argv[1]).resolve()
def asset(name):
    return str(root / name)

cfg = so.OfflineTtsConfig(
    model=so.OfflineTtsModelConfig(
        kokoro=so.OfflineTtsKokoroModelConfig(
            model=asset("model.onnx"),
            voices=asset("voices.bin"),
            tokens=asset("tokens.txt"),
            data_dir=asset("espeak-ng-data"),
            lexicon=asset("lexicon-us-en.txt") + "," + asset("lexicon-zh.txt"),
        ),
        num_threads=2, provider="cpu", debug=False,
    ),
    max_num_sentences=1,
)
engine = so.OfflineTts(cfg)
if engine.num_speakers != 103:
    raise RuntimeError("Unexpected speaker catalog")

for raw in sys.stdin.buffer:
    try:
        cmd = json.loads(raw)
        sid, speed, text = cmd["sid"], cmd["speed"], cmd["text"]
        if not (0 <= sid <= 102 and speed in (0.8, 1, 1.2) and 1 <= len(text) <= 160):
            raise ValueError("invalid request")
        # The packaged lexicon assigns là to 落了. Split only the directional
        # phrase, leaving uses like 落了东西 and the on-screen text untouched.
        text = text.replace("落了下来", "落 了下来")
        clip = engine.generate(text, sid=sid, speed=speed)
        pcm = np.asarray(clip.samples, dtype=np.float32)
        if not (0 < pcm.size <= 60 * clip.sample_rate and np.all(np.isfinite(pcm))
                and np.max(np.abs(pcm)) > 0.001):
            raise ValueError("empty audio")
        data = io.BytesIO()
        with wave.open(data, "wb") as audio:
            audio.setnchannels(1)
            audio.setsampwidth(2)
            audio.setframerate(clip.sample_rate)
            audio.writeframes((np.clip(pcm, -1, 1) * 32767).astype("<i2").tobytes())
        print(json.dumps({"audio":base64.b64encode(data.getvalue()).decode("ascii")}), flush=True)
    except Exception:
        print('{"error":"synthesis"}', flush=True)

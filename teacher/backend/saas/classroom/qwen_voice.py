"""Isolated CPU worker for the local official CustomVoice checkpoint. No external service."""
import base64
import gc
import io
import json
import os
import sys
import time
import wave
from pathlib import Path

start = time.perf_counter()
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
                  HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_PROGRESS_BARS="1",
                  TOKENIZERS_PARALLELISM="false", OMP_NUM_THREADS="4", MKL_NUM_THREADS="4")
out = sys.stdout
sys.stdout = sys.stderr
import numpy as np
import psutil
import torch
from qwen_tts import Qwen3TTSModel

torch.set_num_threads(min(4, os.cpu_count() or 2))
torch.set_num_interop_threads(1)
process = psutil.Process()
model_root = Path(sys.argv[1]).resolve()
speakers = {"serena", "vivian", "uncle_fu", "dylan", "eric", "ryan", "aiden"}
imports = time.perf_counter() - start

def expand(module):
    # On Windows, back large CPU weights with a delete-on-close temporary file
    # when system commit space is tight. No user data or audio is mapped here.
    if sys.platform == "win32" and psutil.virtual_memory().available < 8 * 2**30:
        import tempfile, mmap
        tensors = [p for p in module.parameters() if p.dtype != torch.float32 and p.numel() >= 262144]
        size = sum(p.numel() for p in tensors) * 4
        if size:
            f = tempfile.TemporaryFile(dir=model_root.parent)
            f.truncate(size)
            buf = mmap.mmap(f.fileno(), size)
            module._cpu_backing = (f, buf)
            offset = 0
            with torch.no_grad():
                for param in tensors:
                    view = torch.frombuffer(buf, dtype=torch.float32, count=param.numel(), offset=offset).view(param.shape)
                    view.copy_(param)
                    param.data = view
                    offset += param.numel()*4
    module.float()

def prepare():
    # Map the original compact checkpoint, then cast the active layers.
    tts = Qwen3TTSModel.from_pretrained(str(model_root), device_map="cpu",
        dtype=torch.bfloat16, attn_implementation="sdpa", local_files_only=True)
    if not speakers.issubset(set(tts.get_supported_speakers())):
        raise ValueError("unexpected speaker catalog")
    model = tts.model
    talker = model.talker
    # Inference only needs the waveform decoder. Text uses a 150k-row table:
    # retain it in BF16 and cast only the selected rows.
    codec = model.speech_tokenizer.model
    if hasattr(codec, "encoder"):
        codec.encoder = None
    codec.float()
    embedding = talker.model.text_embedding
    del talker.model.text_embedding
    expand(talker)
    talker.model.text_embedding = embedding
    embedding.register_forward_hook(lambda mod, inputs, values: values.float())
    gc.collect()
    return tts

model = prepare()
loaded = time.perf_counter() - start

@torch.inference_mode()
def render(cmd):
    who, text = cmd["sid"], cmd["text"]
    if who not in speakers or not isinstance(text, str) or not 1 <= len(text) <= 160:
        raise ValueError("invalid speech request")
    language = "English" if who in ("ryan", "aiden") else "Chinese"
    # The default Ryan sample can start with unscripted hesitation sounds.
    torch.manual_seed(7 if who=="ryan" else 42)
    # Reject outputs that run into the token cap instead of reaching natural EOS.
    limit = min(440, max(92, len(text)*(3 if language=="English" else 6)+42))
    wavs, rate = model.generate_custom_voice(text=text, language=language, speaker=who,
        non_streaming_mode=True, max_new_tokens=limit)
    pcm = np.asarray(wavs[0],dtype=np.float32).reshape(-1)
    if rate != 24000 or not 0 < pcm.size < (limit-1)*1920 or not np.all(np.isfinite(pcm)) or np.max(np.abs(pcm)) < .002:
        raise ValueError("invalid audio")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as stream:
        stream.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        stream.writeframes((np.clip(pcm,-1,1)*32767).astype("<i2").tobytes())
    return buf.getvalue(), pcm.size/rate

def send(row):
    print(json.dumps(row,ensure_ascii=True),file=out,flush=True)

if "--measure" in sys.argv:
    send({"ready": True, "imports":imports, "load":loaded-imports,
          "rss":process.memory_info().rss, "torch":torch.__version__})
for line in sys.stdin.buffer:
    try:
        cmd = json.loads(line)
        before = time.perf_counter()
        wav, duration = render(cmd)
        runtime = time.perf_counter() - before
        mem = process.memory_info()
        send({"audio":base64.b64encode(wav).decode("ascii"),"seconds":runtime,
              "duration":duration,"rss":mem.rss,"peak":getattr(mem,"peak_wset",mem.rss),
              "private":getattr(mem,"private",0)})
    except Exception as e:
        if "--measure" in sys.argv:
            import traceback
            traceback.print_exc()
        send({"error":type(e).__name__})

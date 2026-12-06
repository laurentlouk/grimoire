"""kokoro-say: read a text aloud with Kokoro (kokoro-onnx), sentence by sentence.

    kokoro-say.py [--home DIR] [--voice af_heart] [--speed 1.0] [--threads 4] [--out reply.wav | --queue DIR] [TEXT_FILE]
    kokoro-say.py [--home DIR] [--threads 4] --batch JOBS.json

grimoire-voice's natural voice, ported from the voice prototype. The text comes from TEXT_FILE, or
from standard input when it is left out or is "-" (the mod passes the reply that way). It makes the
next sentence while the one before it plays, so the voice starts after the first sentence instead
of after the whole reply, and plays each with afplay. Stopped (SIGTERM: a typed prompt, a newer
reply, /talk off), it stops the sentence playing and ends at once. --out writes the reply to a wav
instead of playing it (tests, comparisons). --queue writes it into DIR instead, one wav per sentence
(0001.wav, 0002.wav, ..., each written under a dot name and then renamed, so a reader never sees
half a file), then an empty `end`: the listener plays them while listening is on, so that the Mac's
echo cancellation, which only removes what the listening app plays itself, removes Claude's voice
from the microphone (spec D5). A DIR removed meanwhile (the voice was cut) ends it quietly.

--batch reads lines for grimoire's video engine (tools/reel): JOBS.json is a list of
{"text", "voice", "speed", "gap", "out"}. Each line becomes one wav at "out", its sentences "gap"
seconds apart (0.22 when the job gives none), and "out" + ".json", the list of its sentences with
when each starts and ends ({"text", "start", "end"}, in seconds). Both are written under a temporary
name, then renamed. A job whose two files already exist is skipped: the engine names them by a hash
of the model, voice, speed, gap and text, so they are a cache.
It prints one JSON line per job, in order: {"out", "sec", "parts"} (with "cached": true when
skipped), or {"out", "error"} when that line failed; the other lines still go on. It exits 1 when a
line failed.

It runs in the environment engine/setup.mjs made in the voice folder (--home, else
GRIMOIRE_VOICE_HOME, else ~/.claude/grimoire-voice): kokoro/.venv (Python 3.13), with the model in
kokoro/models. A user-installed engine, never part of grimoire. Timings and failures go to the
voice folder's state/kokoro.log; a failure also ends it with a message on stderr and exit code 1,
and the mod reads that reply with the Mac voice instead.
"""

import argparse
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import wave

GAP = 0.12  # seconds of silence between sentences in a written reply
BATCH_GAP = 0.22  # seconds between two sentences of a batch line, when its job gives no "gap"
LOG_CAP = 512 * 1024  # past this, the log keeps its newest half
log_path = None


def log(line):
    if not log_path:
        return
    try:
        # The state folder holds the conversation: private, whoever made it (main sets the umask).
        os.makedirs(os.path.dirname(log_path), mode=0o700, exist_ok=True)
        os.chmod(os.path.dirname(log_path), 0o700)
        if os.path.exists(log_path) and os.path.getsize(log_path) > LOG_CAP:
            with open(log_path, "rb") as f:
                f.seek(-LOG_CAP // 2, os.SEEK_END)
                kept = f.read()
            with open(log_path, "wb") as f:
                f.write(kept[kept.find(b"\n") + 1 :])
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {line}\n")
    except OSError:
        pass  # a log that cannot be written never stops the voice


def sentences(text):
    parts = re.split(r"(?<=[.!?…])\s+", " ".join(text.split()))
    return [p for p in parts if re.search(r"\w", p)]


def write_wav(path, samples, rate):
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def speak(a, models):
    import numpy as np
    import onnxruntime as ort
    from kokoro_onnx import Kokoro

    start = time.time()
    if a.file in (None, "-"):
        text = sys.stdin.read()
    else:
        with open(a.file, encoding="utf-8") as f:
            text = f.read()
    parts = sentences(text)
    if not parts:
        return

    options = ort.SessionOptions()
    options.intra_op_num_threads = a.threads  # a shared machine: leave cores to others
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        os.path.join(models, "kokoro-v1.0.onnx"), options, providers=["CPUExecutionProvider"]
    )
    kokoro = Kokoro.from_session(session, os.path.join(models, "voices-v1.0.bin"))
    if a.voice not in kokoro.get_voices():
        raise ValueError(f"no Kokoro voice is called {a.voice}")
    # British voices read British English; the others, American.
    lang = "en-gb" if a.voice.startswith("b") else "en-us"
    log(f"{a.voice}: model loaded in {time.time() - start:.2f}s")

    def make(sentence):
        t = time.time()
        samples, rate = kokoro.create(sentence, voice=a.voice, speed=a.speed, lang=lang)
        log(f"  {len(samples) / rate:4.1f}s of speech made in {time.time() - t:.2f}s: {sentence[:60]}")
        return samples, rate

    if a.queue:
        try:
            for i, sentence in enumerate(parts, 1):
                samples, rate = make(sentence)
                part = os.path.join(a.queue, f".{i:04d}.wav")
                write_wav(part, np.concatenate([samples, np.zeros(int(rate * GAP), np.float32)]), rate)
                os.replace(part, os.path.join(a.queue, f"{i:04d}.wav"))
            with open(os.path.join(a.queue, "end"), "w"):
                pass
        except FileNotFoundError:
            if os.path.isdir(a.queue):
                raise
            log("  the queue was removed: the voice was cut")
            return
        log(f"  {len(parts)} sentence(s) queued in {time.time() - start:.2f}s")
        return

    if a.out:
        chunks, rate = [], 24000
        for sentence in parts:
            samples, rate = make(sentence)
            chunks += [samples, np.zeros(int(rate * GAP), np.float32)]
        write_wav(a.out, np.concatenate(chunks), rate)
        log(f"  written to {a.out} in {time.time() - start:.2f}s")
        return

    tmp = tempfile.mkdtemp(prefix="kokoro-say-")
    playing = [None]

    def stop(*_):
        if playing[0] is not None:
            playing[0].terminate()
        shutil.rmtree(tmp, ignore_errors=True)
        os._exit(0)

    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, stop)
    ready = queue.Queue(maxsize=2)

    def producer():
        try:
            for i, sentence in enumerate(parts):
                samples, rate = make(sentence)
                path = os.path.join(tmp, f"{i}.wav")
                write_wav(path, samples, rate)
                ready.put(path)
            ready.put(None)
        except Exception as err:  # the player ends, and reports it
            ready.put(err)

    threading.Thread(target=producer, daemon=True).start()
    first = True
    try:
        while (path := ready.get()) is not None:
            if isinstance(path, Exception):
                raise path
            if first:
                log(f"  first sound after {time.time() - start:.2f}s")
                first = False
            playing[0] = subprocess.Popen(["/usr/bin/afplay", path])
            playing[0].wait()
            playing[0] = None
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def write_atomic(path, write):
    """Writes path under a temporary name with write(tmp), then renames it, so a reader never sees half a file."""
    tmp = os.path.join(os.path.dirname(path) or ".", f".{os.path.basename(path)}.{os.getpid()}.part")
    try:
        write(tmp)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def read_made(out):
    """A line already made: its wav's length and its sentences."""
    with wave.open(out, "rb") as w:
        sec = w.getnframes() / w.getframerate()
    with open(out + ".json", encoding="utf-8") as f:
        parts = json.load(f)
    return round(sec, 3), parts


def batch(a, models):
    """--batch JOBS.json: one wav and its sentence timings per job. Returns how many lines failed."""
    with open(a.batch, encoding="utf-8") as f:
        jobs = json.load(f)
    if not isinstance(jobs, list) or not all(
        isinstance(j, dict) and isinstance(j.get("text"), str) and isinstance(j.get("voice"), str) and isinstance(j.get("out"), str) for j in jobs
    ):
        raise ValueError("--batch takes a JSON list of {text, voice, speed, gap, out}")
    start = time.time()
    kokoro, broken, failed = None, None, 0

    def load():
        import onnxruntime as ort
        from kokoro_onnx import Kokoro

        options = ort.SessionOptions()
        options.intra_op_num_threads = a.threads  # a shared machine: leave cores to others
        options.inter_op_num_threads = 1
        session = ort.InferenceSession(
            os.path.join(models, "kokoro-v1.0.onnx"), options, providers=["CPUExecutionProvider"]
        )
        return Kokoro.from_session(session, os.path.join(models, "voices-v1.0.bin"))

    for j in jobs:
        out = j["out"]
        try:
            if os.path.exists(out) and os.path.exists(out + ".json"):
                sec, parts = read_made(out)
                print(json.dumps({"out": out, "sec": sec, "parts": parts, "cached": True}), flush=True)
                continue
            if broken is not None:
                raise broken
            if kokoro is None:
                try:
                    kokoro = load()
                    log(f"batch: model loaded in {time.time() - start:.2f}s")
                except Exception as err:  # every line that needs the model fails with it
                    broken = err
                    raise
            import numpy as np

            voice, speed, gap = j["voice"], float(j.get("speed", 1.0)), float(j.get("gap", BATCH_GAP))
            if voice not in kokoro.get_voices():
                raise ValueError(f"no Kokoro voice is called {voice}")
            parts_text = sentences(j["text"])
            if not parts_text:
                raise ValueError("the line has no words")
            lang = "en-gb" if voice.startswith("b") else "en-us"
            t, chunks, parts, at, rate = time.time(), [], [], 0.0, 24000
            for i, sentence in enumerate(parts_text):
                samples, rate = kokoro.create(sentence, voice=voice, speed=speed, lang=lang)
                samples = np.asarray(samples, dtype=np.float32)
                if i:
                    chunks.append(np.zeros(int(rate * gap), np.float32))
                    at += int(rate * gap) / rate
                parts.append({"text": sentence, "start": round(at, 3), "end": round(at + len(samples) / rate, 3)})
                at += len(samples) / rate
                chunks.append(samples)
            os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
            write_atomic(out, lambda tmp: write_wav(tmp, np.concatenate(chunks), rate))

            def write_parts(tmp):
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(parts, f)

            write_atomic(out + ".json", write_parts)
            log(f"  {at:4.1f}s of speech made in {time.time() - t:.2f}s: {j['text'][:60]}")
            print(json.dumps({"out": out, "sec": round(at, 3), "parts": parts}), flush=True)
        except Exception as err:
            failed += 1
            log(f"batch: {out}: failed: {err!r}")
            print(json.dumps({"out": out, "error": str(err) or repr(err)}), flush=True)
    log(f"batch: {len(jobs)} line(s) in {time.time() - start:.2f}s, {failed} failed")
    return failed


def main():
    global log_path
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", default=os.environ.get("GRIMOIRE_VOICE_HOME") or os.path.expanduser("~/.claude/grimoire-voice"))
    ap.add_argument("--voice", default="af_heart")
    ap.add_argument("--speed", type=float, default=1.0)
    ap.add_argument("--threads", type=int, default=4)
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--out")
    group.add_argument("--queue")
    group.add_argument("--batch")
    ap.add_argument("file", nargs="?")
    a = ap.parse_args()
    os.umask(0o077)  # its log and files hold what Claude said: readable by the user alone
    log_path = os.path.join(a.home, "state", "kokoro.log")
    if a.batch:
        try:
            failed = batch(a, os.path.join(a.home, "kokoro", "models"))
        except Exception as err:
            log(f"batch: failed: {err!r}")
            print(f"kokoro-say: {err}", file=sys.stderr)
            sys.exit(1)
        sys.exit(1 if failed else 0)
    try:
        speak(a, os.path.join(a.home, "kokoro", "models"))
    except Exception as err:
        log(f"{a.voice}: failed: {err!r}")
        print(f"kokoro-say: {err}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()

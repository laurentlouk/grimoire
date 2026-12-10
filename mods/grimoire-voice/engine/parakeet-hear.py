#!/usr/bin/env python3
# grimoire-voice · the ears: writes down what was said in a recording, on this Mac, with NVIDIA's
# Parakeet TDT 0.6B v3 (CC BY 4.0), installed by `node engine/setup.mjs --engine parakeet`.
#
#   parakeet-hear.py --models DIR --serve       the listener's way: prints {"ready":true,"loadMs":N}
#                                               once loaded, then answers each line of stdin,
#                                               {"id":N,"wav":"PATH"}, with {"id":N,"text":"…",
#                                               "end":S,"ms":N} (or {"id":N,"error":"…"}); it ends
#                                               with stdin
#   parakeet-hear.py --models DIR FILE.wav …    one line per file: {"file":"…","text":"…","end":S,"ms":N}
#   parakeet-hear.py --models DIR --check       loads the models and writes down a second of silence:
#                                               {"ok":true,…}, exit 0 (setup's proof of the install)
#
# A recording is a WAV of 16-bit (or 8, 24, 32-bit) integer samples: the listener writes 16 kHz mono.
# Another rate is resampled, and several channels are averaged.
#
# The model is three ONNX graphs: the features (128 log-mel bands every 10 ms), the encoder (one
# vector every 80 ms), and the decoder with its joint network. The decoding is a token-and-duration
# transducer's, greedy: at each encoder frame, the joint network gives a token (or blank) and how
# many frames to move on (0 to 4). A token other than blank is kept, and only then does the decoder
# take it in (its state moves on). A move of 0 stays on the frame for another token, at most
# MAX_PER_FRAME of them; blank with a move of 0 moves on by one. Tokens are SentencePiece pieces:
# "▁" starts a word. Its own punctuation and capitals are kept. It recognizes 25 European languages,
# English and French among them, by itself.
#
# `end` is when the last word ends, in seconds from the recording's start (null with no word): the
# frame of its last piece with a letter or digit (a final "." is often written in the silence after),
# plus that piece's move. The listener holds an answer open while it is
# recent, since Apple's recognizer, which tells the pause, does not follow every language.
#
# The runtime uses THREADS threads (4, or GRIMOIRE_VOICE_THREADS), as the natural voice does, so it
# never takes the whole Mac. Timings go to stderr.
import json
import os
import sys
import time
import wave

import numpy as np
import onnxruntime as ort

RATE = 16000
MAX_PER_FRAME = 10
THREADS = int(os.environ.get("GRIMOIRE_VOICE_THREADS", "4") or 4)
FILES = {"features": "nemo128.onnx", "encoder": "encoder-model.int8.onnx", "decoder": "decoder_joint-model.int8.onnx", "vocab": "vocab.txt"}


def say(line):
    sys.stdout.write(json.dumps(line, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def note(text):
    sys.stderr.write(f"parakeet-hear: {text}\n")
    sys.stderr.flush()


class Ears:
    def __init__(self, models):
        started = time.monotonic()
        options = ort.SessionOptions()
        options.intra_op_num_threads = THREADS
        options.inter_op_num_threads = 1
        options.log_severity_level = 3
        open_graph = lambda name: ort.InferenceSession(os.path.join(models, FILES[name]), sess_options=options, providers=["CPUExecutionProvider"])
        self.features = open_graph("features")
        self.encoder = open_graph("encoder")
        self.decoder = open_graph("decoder")
        self.pieces = {}
        with open(os.path.join(models, FILES["vocab"]), encoding="utf-8") as f:
            for line in f:
                piece, _, index = line.rstrip("\n").rpartition(" ")
                if piece:
                    self.pieces[int(index)] = piece
        self.blank = max(self.pieces)  # <blk>, the last
        self.tokens = self.blank + 1  # the joint network's first outputs; the moves follow
        # The decoder's state: two LSTM tensors, (layers, batch, size), from its inputs' shapes.
        shapes = {i.name: i.shape for i in self.decoder.get_inputs()}
        self.state_shapes = [[d if isinstance(d, int) else 1 for d in shapes[name]] for name in ("input_states_1", "input_states_2")]
        self.load_ms = round((time.monotonic() - started) * 1000)

    # The text, and when its last word ends (seconds, None with no word).
    def hear(self, samples):
        if samples.size == 0:
            return "", None
        waves = samples.astype(np.float32)[None, :]
        feats, feats_len = self.features.run(None, {"waveforms": waves, "waveforms_lens": np.array([waves.shape[1]], dtype=np.int64)})
        encoded, encoded_len = self.encoder.run(None, {"audio_signal": feats, "length": feats_len})
        frames = encoded[0].T  # (time, dims)
        n = int(encoded_len[0])
        text, end_frame = self.decode(frames[:n])
        # An encoder frame's length: the features' 10 ms, times the encoder's subsampling.
        frame_seconds = 0.01 * int(feats_len[0]) / max(n, 1)
        return text, (None if end_frame is None else round(end_frame * frame_seconds, 2))

    def decode(self, frames):
        state = [np.zeros(s, dtype=np.float32) for s in self.state_shapes]
        kept = []
        end_frame = None  # where the last word's last piece ends
        t = 0
        here = 0  # tokens kept on this frame
        while t < len(frames):
            out, _, s1, s2 = self.decoder.run(None, {
                "encoder_outputs": frames[t][None, :, None],
                "targets": np.array([[kept[-1] if kept else self.blank]], dtype=np.int32),
                "target_length": np.array([1], dtype=np.int32),
                "input_states_1": state[0],
                "input_states_2": state[1],
            })
            logits = out.reshape(-1)
            token = int(logits[: self.tokens].argmax())
            move = int(logits[self.tokens :].argmax())
            if token != self.blank:
                kept.append(token)
                state = [s1, s2]
                here += 1
                piece = self.pieces.get(token, "")
                if not piece.startswith("<") and any(c.isalnum() for c in piece):
                    end_frame = t + max(move, 1)  # a word's piece: punctuation comes later, in the silence
            if move > 0:
                t += move
                here = 0
            elif token == self.blank or here >= MAX_PER_FRAME:
                t += 1
                here = 0
        text = "".join(self.pieces.get(k, "") for k in kept if not self.pieces.get(k, "").startswith("<"))
        text = " ".join(text.replace("▁", " ").split())
        return text, (end_frame if text else None)


def read_wav(path):
    with wave.open(path, "rb") as w:
        width, channels, rate = w.getsampwidth(), w.getnchannels(), w.getframerate()
        raw = w.readframes(w.getnframes())
    if width == 1:
        samples = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128) / 128
    elif width == 2:
        samples = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
    elif width == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        samples = ((b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)) << 8 >> 8).astype(np.float32) / 8388608
    else:
        samples = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648
    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1)
    if rate != RATE and samples.size:
        n = int(round(samples.size * RATE / rate))
        samples = np.interp(np.arange(n) * (rate / RATE), np.arange(samples.size), samples).astype(np.float32)
    return samples


def timed(ears, samples):
    started = time.monotonic()
    text, end = ears.hear(samples)
    return text, end, round((time.monotonic() - started) * 1000)


def serve(ears):
    say({"ready": True, "loadMs": ears.load_ms})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        ask = {}
        try:
            ask = json.loads(line)
            samples = read_wav(ask["wav"])
            text, end, ms = timed(ears, samples)
            note(f"{samples.size / RATE:.1f} s written down in {ms} ms")
            say({"id": ask.get("id"), "text": text, "end": end, "ms": ms})
        except Exception as err:  # one bad recording never ends the ears
            say({"id": ask.get("id") if isinstance(ask, dict) else None, "error": f"{type(err).__name__}: {err}"})


def main(argv):
    models = None
    mode = "files"
    files = []
    args = list(argv)
    while args:
        a = args.pop(0)
        if a == "--models" and args:
            models = args.pop(0)
        elif a in ("--serve", "--check"):
            mode = a[2:]
        else:
            files.append(a)
    if not models:
        note("--models DIR is needed")
        return 2
    try:
        ears = Ears(models)
    except Exception as err:
        say({"error": f"the models could not be loaded: {type(err).__name__}: {err}"})
        return 1
    note(f"models loaded in {ears.load_ms} ms, {THREADS} threads")
    if mode == "serve":
        serve(ears)
        return 0
    if mode == "check":
        text, _, ms = timed(ears, np.zeros(RATE, dtype=np.float32))
        say({"ok": True, "loadMs": ears.load_ms, "ms": ms, "silence": text})
        return 0
    for path in files:
        try:
            text, end, ms = timed(ears, read_wav(path))
            say({"file": path, "text": text, "end": end, "ms": ms})
        except Exception as err:
            say({"file": path, "error": f"{type(err).__name__}: {err}"})
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

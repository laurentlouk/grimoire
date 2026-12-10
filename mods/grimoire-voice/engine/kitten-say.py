"""kitten-say: read a text aloud with KittenTTS 2 Mini.

    kitten-say.py [--home DIR] [--voice grace] [--speed 1.0] [--threads 4] [--out reply.wav | --queue DIR] [TEXT_FILE]
    kitten-say.py [--home DIR] [--threads 4] --batch JOBS.json
    kitten-say.py [--home DIR] --check
    kitten-say.py [--home DIR] --phonemes [TEXT_FILE]

grimoire-voice's natural voice. The text comes from TEXT_FILE, or from standard input when it is left
out or is "-" (the mod passes the reply that way). The first sentence is made alone, so the voice
starts soon; the others are read as one flow, in lines as long as the model's training lines, each
made while the one before it plays with afplay. Stopped (SIGTERM: a typed prompt, a newer reply, /talk
off), it stops the line playing and ends at once. --out writes the reply to a wav instead of playing
it (tests, comparisons). --queue writes it into DIR instead, one wav per line (0001.wav, 0002.wav, ...,
each written under a dot name and then renamed, so a reader never sees half a file), then an empty
`end`: the listener plays them while listening is on, so that the Mac's echo cancellation, which only
removes what the listening app plays itself, removes Claude's voice from the microphone. A DIR removed
meanwhile (the voice was cut) ends it quietly; a reply with nothing to say writes `end` alone. --check
proves the install: it loads everything, says one word, spells one unknown word, and prints one JSON
line, {"ok": true, "voices": [...]}. --phonemes prints what the model would be given for each
sentence, and says nothing.

--batch reads lines for grimoire's video engine (tools/reel): JOBS.json is a list of
{"text", "voice", "speed", "gap", "out"}. Each line becomes one wav at "out", its sentences "gap"
seconds apart (0.22 when the job gives none), and "out" + ".json", the list of its sentences as
written, with when each starts and ends ({"text", "start", "end"}, in seconds): the video's captions.
Both are written under a temporary name, then renamed. A job whose two files already exist is
skipped: the engine names them by a hash of the model, voice, speed, gap and text, so they are a
cache. It prints one JSON line per job, in order: {"out", "sec", "parts"} (with "cached": true when
skipped), or {"out", "error"} when that line failed; the other lines still go on. It exits 1 when a
line failed.

How a sentence becomes sound:
  0. Links, times, versions, units, decimals and a few symbols are written out in words, and a colon
     becomes a comma.
  1. The English lexicon and part-of-speech tagger (misaki, with spaCy's small English model) turn it
     into phonemes, in the alphabet the model was trained on.
  2. A word the lexicon lacks goes to the pronouncing dictionary (models/cmu.json), and a word neither
     knows to the speller: a tiny letters-to-phonemes model (one encoder and one decoder layer), run
     here in numpy from its weights (models/speller.safetensors).
  3. Phonemes outside the model's alphabet are folded onto the nearest it has, or dropped; a sentence
     longer than the model's training lines is cut at a space.
  4. The model (ONNX, 8-bit weights) takes the phoneme ids, the voice's style row for that length and
     the speed, and returns the sound and how long each phoneme lasts, which says what silence to trim.

It runs in the environment engine/setup.mjs made in the voice folder (--home, else
GRIMOIRE_VOICE_HOME, else ~/.claude/grimoire-voice): kitten/.venv (Python 3.13), with the model in
kitten/models. A user-installed engine, never part of grimoire. Timings and failures go to the voice
folder's state/kitten.log; a failure also ends it with a message on stderr and exit code 1, and the
mod reads that reply with the Mac voice instead.
"""

import argparse
import json
import os
import queue
import re
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import wave

RATE = 24000
GAP = 0.15  # seconds of silence between two sentences, as the model's lines were joined in training
MAX_PHONEMES = 350  # the longest line the model was trained on, nearly: a longer sentence is cut at a space
END = 10  # the id that ends every line the model was trained on
LONG = 16  # a run of this many digits is not read out digit by digit or as a number
BATCH_GAP = 0.22  # seconds between two sentences of a batch line, when its job gives no "gap"
LOG_CAP = 512 * 1024  # past this, the log keeps its newest half
log_path = None

# Phonemes the model has no row for, folded onto one it has, before the alphabet filter.
FOLD_FIRST = {
    "̪": "", "̩": "", "̍": "", "̯": "",
    "ɭ": "l", "ɫ": "l", "ɵ": "ø", "ε": "ɛ",
    "\u0005": "", "\u0006": "", "\u0007": "", "\u0008": "",
    "{": "", "}": "", "[": "", "]": "", "¿": "", "¡": "", " ": " ",
}
# Then, on what is left: marks the model was never given, and the ASCII g its alphabet writes as IPA.
FOLD_LAST = {
    " ": " ", "\t": " ", "«": "", "»": "", "‘": "", "’": "",
    "'": "", "~": "", "·": "", "#": "", "g": "ɡ",
}
# English is read with the alphabet the model's English lines had: all of it but this one symbol.
NOT_ENGLISH = "ʉ"
# Latin letters that do not decompose into a plain letter and a mark.
PLAIN = str.maketrans({"ø": "o", "Ø": "O", "ß": "ss", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D", "’": "'"})
DIGITS = "zero one two three four five six seven eight nine".split()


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


# Units read after a number, singular after 1.
UNITS = {
    "kb": "kilobytes", "mb": "megabytes", "gb": "gigabytes", "tb": "terabytes",
    "ms": "milliseconds", "sec": "seconds", "secs": "seconds", "min": "minutes", "mins": "minutes",
    "hr": "hours", "hrs": "hours", "km": "kilometers", "kg": "kilograms",
    "hz": "hertz", "khz": "kilohertz", "mhz": "megahertz", "ghz": "gigahertz",
}
SYMBOLS = {"&": " and ", "+": " plus ", "=": " equals ", "~": " about ", "°": " degrees ", "@": " at "}
# A full stop after these does not end the sentence: a title, or an initial that opens the sentence
# or follows another ("J. R. Smith"). A capital after a word ends one: "Pick A. Or pick B." is two.
TITLES = re.compile(r"(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|No|Inc|Ltd)|(?:^|(?:^|\s)[A-Z]\.\s)[A-Z])\.$")
# Nor after these, when the next word starts in lowercase: "e.g. this", "at 9 a.m. tomorrow".
SHORT = re.compile(r"\b(?:e\.g|i\.e|etc|[ap]\.m)\.$", re.I)


def number(digits):
    """A number as words, digits after its point one by one: 2.5 is "two point five". Past
    LONG digits after the point, the first few are said, then "and so on"."""
    from num2words import num2words

    whole, _, part = digits.replace(",", "").partition(".")
    said = num2words(int(whole or 0))
    if not part:
        return said
    more = ", and so on" if len(part) >= LONG else ""
    return f"{said} point {' '.join(num2words(int(d)) for d in part[: 6 if more else None])}{more}"


def long_number(m):
    """A number no one reads out, said as such, apart from the letters it touches."""
    text, at, end = m.string, m.start(), m.end()
    left = " " if at > 0 and text[at - 1].isalpha() else ""
    right = " " if end < len(text) and text[end].isalpha() else ""
    return f"{left}a long number{right}"


def kept(rule):
    """A rule's replacement, or "a long number" when its number is too large to say in words: left
    as written, it would reach the lexicon, which fails on it."""

    def replace(m):
        try:
            return rule(m)
        except (OverflowError, ValueError, ArithmeticError):
            return long_number(m)

    return replace


def spoken(text):
    """Text as it is said: what the lexicon would read wrong or as a symbol, written out in words."""
    from num2words import num2words

    s = unicodedata.normalize("NFKC", text)
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = re.sub(r"https?://\S+|www\.\S+", " a link ", s)
    s = re.sub(r"\b[\w.+-]+@[\w-]+\.[\w.]+\b", " an email address ", s)
    # A number of LONG digits or more, in thousands or not, is an identifier or a count no one reads
    # out: it is said as such. A decimal's long fraction is not one: the decimal rule says its first digits.
    s = re.sub(
        r"(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)*",
        lambda m: long_number(m) if len(m[1].replace(",", "")) >= LONG else m[0],
        s,
    )
    s = re.sub(r"\be\.\s?g\.", "for example,", s, flags=re.I)
    s = re.sub(r"\bi\.\s?e\.", "that is,", s, flags=re.I)
    s = re.sub(r"\betc\.(?=\s*[,;:]|\s+(?-i:[a-z]))", "etcetera", s, flags=re.I)
    s = re.sub(r"\betc\.", "etcetera.", s, flags=re.I)

    def clock(m):
        h, mm, half = int(m[1]), int(m[2]), m[3]
        if h > 24 or mm > 59:
            return m[0]
        said = num2words(h) + ("" if mm == 0 and half else " o'clock" if mm == 0 else f" oh {num2words(mm)}" if mm < 10 else f" {num2words(mm)}")
        return said + (f" {half.upper()}M" if half else "")

    # "9:05", "9:05 am", "9 a.m.": the dot of "a.m." is kept when it also ends the sentence.
    half = r"\s*([ap])\.?m\b(?:\.(?!\s+(?-i:[A-Z])|\s*$))?"
    s = re.sub(rf"\b(\d{{1,2}}):(\d{{2}})(?:{half})?", kept(clock), s, flags=re.I)
    s = re.sub(rf"\b(\d{{1,2}}){half}", kept(lambda m: f"{num2words(int(m[1]))} {m[2].upper()}M" if int(m[1]) <= 12 else m[0]), s, flags=re.I)
    s = re.sub(r"\bv?(\d+)\.(\d+)\.(\d+)\b", kept(lambda m: " point ".join(num2words(int(g)) for g in m.groups())), s)
    units = "|".join(sorted(UNITS, key=len, reverse=True))

    def unit(m):
        word = UNITS[m[2].lower()]
        return f"{number(m[1])} {word[:-1] if m[1] in ('1', '1.0') and word.endswith('s') else word}"

    s = re.sub(rf"\b(\d[\d,]*(?:\.\d+)?)\s?({units})\b", kept(unit), s, flags=re.I)
    s = re.sub(r"(?<![\d.,])((?:\d{1,3}(?:,\d{3})+|\d+)\.\d+)(?![\d.])", kept(lambda m: number(m[1])), s)
    for a, b in SYMBOLS.items():
        s = s.replace(a, b)
    # A colon left over is the pause of a comma.
    s = s.replace(":", ",")
    s = re.sub(r"[_*`^|\\/\[\]{}<>]", " ", s)
    s = re.sub(r"\s+([.,!?;])", r"\1", s)
    return re.sub(r"\s+", " ", s).strip()


def sentences(text):
    """A text's sentences. tools/reel splits a silent line's captions the same way (src/reel/timing.ts)."""
    parts = []
    for p in re.split(r"(?<=[.!?…])\s+", " ".join(text.split())):
        if parts and (TITLES.search(parts[-1]) or (SHORT.search(parts[-1]) and p[:1].islower())):
            parts[-1] += f" {p}"
        else:
            parts.append(p)
    return [p for p in parts if re.search(r"\w", p)]


def write_wav(path, samples):
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())


def read_safetensors(path):
    """The float32 tensors of a safetensors file, by name: an 8-byte header length, a JSON header, the data."""
    import numpy as np

    with open(path, "rb") as f:
        (size,) = struct.unpack("<Q", f.read(8))
        head = json.loads(f.read(size))
        data = f.read()
    out = {}
    for name, t in head.items():
        if name == "__metadata__":
            continue
        if t["dtype"] != "F32":
            raise ValueError(f"the speller's {name} is {t['dtype']}, not float32")
        start, end = t["data_offsets"]
        out[name] = np.frombuffer(data[start:end], dtype="<f4").reshape(t["shape"])
    return out


class Speller:
    """Letters to phonemes for a word no dictionary has: a one-layer encoder-decoder transformer (one
    attention head, post-norm, learned positions), decoded greedily to its end mark or its 64 places."""

    def __init__(self, weights, config):
        with open(config, encoding="utf-8") as f:
            cfg = json.load(f)
        self.w = read_safetensors(weights)
        # Both alphabets open with four placeholders (pad, start, end, unknown): a character's place is its id.
        self.letters = {c: i for i, c in enumerate(cfg["grapheme_chars"]) if i > 3}
        self.sounds = {i: c for i, c in enumerate(cfg["phoneme_chars"]) if i > 3}
        self.places = cfg["max_position_embeddings"]
        self.start, self.end = cfg["decoder_start_token_id"], cfg["eos_token_id"]
        self.memo = {}

    def _norm(self, x, name):
        import numpy as np

        mean = x.mean(-1, keepdims=True)
        var = ((x - mean) ** 2).mean(-1, keepdims=True)
        return (x - mean) / np.sqrt(var + 1e-5) * self.w[name + ".weight"] + self.w[name + ".bias"]

    def _linear(self, x, name):
        return x @ self.w[name + ".weight"].T + self.w[name + ".bias"]

    def _attend(self, x, over, name, causal=False):
        import numpy as np

        q = self._linear(x, name + ".q_proj") * (x.shape[-1] ** -0.5)
        k = self._linear(over, name + ".k_proj")
        v = self._linear(over, name + ".v_proj")
        scores = q @ k.T
        if causal:
            scores = scores + np.triu(np.full(scores.shape, -np.inf, dtype=np.float32), 1)
        scores = np.exp(scores - scores.max(-1, keepdims=True))
        return self._linear((scores / scores.sum(-1, keepdims=True)) @ v, name + ".out_proj")

    @staticmethod
    def _gelu(x):
        import numpy as np

        # The exact GELU, x * Phi(x), with erf to within 1.5e-7 (Abramowitz and Stegun 7.1.26).
        z = np.abs(x) / np.sqrt(2.0)
        t = 1.0 / (1.0 + 0.3275911 * z)
        poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
        erf = np.sign(x) * (1.0 - poly * np.exp(-z * z))
        return 0.5 * x * (1.0 + erf)

    def _feed(self, x, name):
        return self._linear(self._gelu(self._linear(x, name + ".fc1")), name + ".fc2")

    def _embed(self, ids, side):
        import numpy as np

        # Learned positions start at row 2.
        x = self.w["model.shared.weight"][ids] + self.w[f"model.{side}.embed_positions.weight"][np.arange(len(ids)) + 2]
        return self._norm(x, f"model.{side}.layernorm_embedding")

    def _encode(self, ids):
        e = "model.encoder.layers.0"
        x = self._embed(ids, "encoder")
        x = self._norm(x + self._attend(x, x, e + ".self_attn"), e + ".self_attn_layer_norm")
        return self._norm(x + self._feed(x, e), e + ".final_layer_norm")

    def _next(self, out, memory):
        d = "model.decoder.layers.0"
        x = self._embed(out, "decoder")
        x = self._norm(x + self._attend(x, x, d + ".self_attn", causal=True), d + ".self_attn_layer_norm")
        x = self._norm(x + self._attend(x, memory, d + ".encoder_attn"), d + ".encoder_attn_layer_norm")
        x = self._norm(x + self._feed(x, d), d + ".final_layer_norm")
        logits = x[-1] @ self.w["model.shared.weight"].T + self.w["final_logits_bias"][0]
        return int(logits.argmax())

    def _piece(self, letters):
        memory = self._encode([self.start] + [self.letters[c] for c in letters] + [self.end])
        out = [self.start]
        while out[-1] != self.end and len(out) < self.places:
            # The last place is always the end mark.
            out.append(self.end if len(out) == self.places - 1 else self._next(out, memory))
        return "".join(self.sounds.get(i, "") for i in out)

    def __call__(self, word):
        if word not in self.memo:
            step = self.places - 2  # room for the start and end marks
            said = "".join(self._piece(word[i : i + step]) for i in range(0, len(word), step))
            # The flap and the glottal stop, written as the lexicon writes them.
            self.memo[word] = said.replace("ɾ", "T").replace("ʔ", "t")
        return self.memo[word]


class Fallback:
    """What the lexicon calls for a word it cannot say: the pronouncing dictionary for the whole word,
    else for each part of a hyphenated one, else the speller. Digits are said one by one."""

    def __init__(self, models):
        self.models = models
        self.dictionary = None
        self.speller = None

    def _load(self):
        if self.dictionary is None:
            with open(os.path.join(self.models, "cmu.json"), encoding="utf-8") as f:
                self.dictionary = json.load(f)
            self.speller = Speller(os.path.join(self.models, "speller.safetensors"), os.path.join(self.models, "speller.json"))
            letters = re.escape("".join(self.speller.letters))
            self.pieces = re.compile(rf"(\d+)|([{letters}]+)|(.)", re.S)

    def _known(self, word):
        w = word.lower()
        if w in self.dictionary:
            return self.dictionary[w]
        if w.endswith("'s") and w[:-2] in self.dictionary:
            stem = self.dictionary[w[:-2]]
            return stem + ("s" if stem[-1] in "ptkfθ" else "ᵻz" if stem[-1] in "szʃʒʧʤ" else "z")
        return None

    def _word(self, word):
        said = self._known(word)
        if said is None and "-" in word:
            return " ".join(self._word(p) for p in word.split("-") if p)
        return said or self.speller(word)

    def say(self, text):
        self._load()
        # Accents folded, so that "café" and "naïve" stay sayable.
        t = unicodedata.normalize("NFKD", text.translate(PLAIN))
        t = "".join(c for c in t if not unicodedata.combining(c))
        out = []
        for digits, letters, _other in self.pieces.findall(t):
            if digits:
                out.append(" ".join(self._word(DIGITS[int(d)]) for d in digits))
            elif letters.strip("'-."):
                out.append(self._word(letters.strip("'-.")))
        return " ".join(p for p in out if p)

    def __call__(self, token):
        said = self.say(token.text)
        # The rating the lexicon gives a guess it did not make itself.
        return (said, 2) if said else (None, None)


class Reader:
    """A sentence to the model's phoneme lines."""

    def __init__(self, models, vocab):
        from misaki import en

        self.alphabet = {c for c in vocab if c != NOT_ENGLISH}
        # A word nothing can say is left out (unk=""), never spoken as a symbol.
        self.g2p = en.G2P(trf=False, british=False, fallback=Fallback(models), unk="")

    def __call__(self, sentence):
        said, _tokens = self.g2p(sentence)
        said = (said or "").strip()
        for a, b in FOLD_FIRST.items():
            said = said.replace(a, b)
        said = "".join(c for c in said if c in self.alphabet)
        lines = []
        while len(said) > MAX_PHONEMES:
            cut = said.rfind(" ", 0, MAX_PHONEMES)
            cut = cut if cut > 0 else MAX_PHONEMES
            lines.append(said[:cut])
            said = said[cut:].strip()
        if said:
            lines.append(said)
        for a, b in FOLD_LAST.items():
            lines = [line.replace(a, b) for line in lines]
        return [line for line in lines if line.strip()]


class Voice:
    """KittenTTS 2 Mini, its English voices and its reader."""

    def __init__(self, models, threads):
        import numpy as np
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.intra_op_num_threads = threads  # a shared machine: leave cores to others
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(os.path.join(models, "kitten_tts_2_mini.onnx"), options, providers=["CPUExecutionProvider"])
        with np.load(os.path.join(models, "voices_en.npz")) as z:
            self.packs = {k: z[k].astype(np.float32) for k in z.files}
        with open(os.path.join(models, "vocab.json"), encoding="utf-8") as f:
            self.vocab = json.load(f)
        self.reader = Reader(models, self.vocab)

    def names(self):
        return list(self.packs)

    def lines(self, parts):
        """The phoneme lines to make, in order. The first sentence goes alone, so the voice starts soon;
        the others are packed up to the longest line the model was trained on, so it reads them as one
        flow, with its own pauses between them."""
        out, flow = [], ""
        for i, sentence in enumerate(parts):
            for said in self.reader(sentence):
                if i == 0:
                    out.append(said)
                elif flow and len(flow) + 1 + len(said) > MAX_PHONEMES:
                    out.append(flow)
                    flow = said
                else:
                    flow = f"{flow} {said}".strip()
        return out + ([flow] if flow else [])

    def sound(self, phonemes, voice, speed=1.0, keep_start=True):
        """One line's sound, float32 at 24 kHz."""
        import numpy as np

        if voice not in self.packs:
            raise ValueError(f"no Kitten voice is called {voice}")
        pack = self.packs[voice]
        ids = [0] + [self.vocab[c] for c in phonemes if c in self.vocab] + [END, 0]
        # A voice is one style row per line length.
        style = pack[min(len(ids) - 1, pack.shape[0] - 1)][None]
        wav, durations = self.session.run(None, {"input_ids": np.array([ids], dtype=np.int64), "style": style, "speed": np.array([speed], dtype=np.float32)})
        w = np.clip(np.asarray(wav, dtype=np.float32).reshape(-1), -1, 1)
        durations = np.asarray(durations).reshape(-1)
        per = max(1, round(len(w) / max(int(durations.sum()), 1)))  # samples per duration step
        # The silence the first and last ids stand for, but one step: a later line starts at its first
        # sound (the gap before it is the pause), and every line ends at its last.
        lead = 0 if keep_start else max(0, int(durations[0]) - 1) * per
        trail = max(0, int(durations[-1]) - 1) * per
        if lead + trail + per < len(w):
            w = w[lead : len(w) - trail]
        w = np.ascontiguousarray(w)
        fade = min(120, len(w) // 8)  # 5 ms, so that a cut never clicks
        if fade:
            w[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
            w[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
        return w



def read_text(a):
    if a.file in (None, "-"):
        return sys.stdin.read()
    with open(a.file, encoding="utf-8") as f:
        return f.read()


def end_queue(folder):
    """The queue's `end`: the listener stops waiting for lines. A folder removed (the voice was cut) is left so."""
    try:
        with open(os.path.join(folder, "end"), "w"):
            pass
    except FileNotFoundError:
        if os.path.isdir(folder):
            raise


def speak(a, models):
    import numpy as np

    start = time.time()
    parts = sentences(spoken(read_text(a)))
    if not parts:
        if a.queue:
            end_queue(a.queue)
        return
    voice = Voice(models, a.threads)
    if a.voice not in voice.packs:
        raise ValueError(f"no Kitten voice is called {a.voice}")
    log(f"{a.voice}: model loaded in {time.time() - start:.2f}s")

    lines = voice.lines(parts)
    if not lines:
        if a.queue:
            end_queue(a.queue)
        return

    def make(i, line):
        t = time.time()
        samples = voice.sound(line, a.voice, a.speed, keep_start=i == 0)
        log(f"  {len(samples) / RATE:4.1f}s of speech made in {time.time() - t:.2f}s, from {len(line)} phonemes")
        return samples

    if a.queue:
        try:
            for i, line in enumerate(lines):
                samples = make(i, line)
                part = os.path.join(a.queue, f".{i + 1:04d}.wav")
                write_wav(part, np.concatenate([samples, np.zeros(int(RATE * GAP), np.float32)]))
                os.replace(part, os.path.join(a.queue, f"{i + 1:04d}.wav"))
            end_queue(a.queue)
        except FileNotFoundError:
            if os.path.isdir(a.queue):
                raise
            log("  the queue was removed: the voice was cut")
            return
        log(f"  {len(lines)} line(s) queued in {time.time() - start:.2f}s")
        return

    if a.out:
        chunks = []
        for i, line in enumerate(lines):
            chunks += [make(i, line), np.zeros(int(RATE * GAP), np.float32)]
        write_wav(a.out, np.concatenate(chunks))
        log(f"  written to {a.out} in {time.time() - start:.2f}s")
        return

    tmp = tempfile.mkdtemp(prefix="kitten-say-")
    # The afplay playing, and whether one is starting: a stop that comes while it starts is kept,
    # and acted on once the player knows it, so no line plays on after the stop.
    playing = {"proc": None, "starting": False, "stopped": False}

    def stop(*_):
        playing["stopped"] = True
        if playing["starting"]:
            return
        if playing["proc"] is not None:
            playing["proc"].terminate()
        shutil.rmtree(tmp, ignore_errors=True)
        os._exit(0)

    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, stop)
    ready = queue.Queue(maxsize=2)

    def producer():
        try:
            for i, line in enumerate(lines):
                path = os.path.join(tmp, f"{i}.wav")
                write_wav(path, np.concatenate([make(i, line), np.zeros(int(RATE * GAP), np.float32)]))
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
            playing["starting"] = True
            playing["proc"] = subprocess.Popen(["/usr/bin/afplay", path])
            playing["starting"] = False
            if playing["stopped"]:
                stop()
            playing["proc"].wait()
            playing["proc"] = None
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def check(a, models):
    """Loads everything and makes one sentence: the environment and the files work. Prints the voices, as one JSON line."""
    start = time.time()
    voice = Voice(models, a.threads)
    if len(voice.sound(voice.reader("Ready.")[0], "grace" if "grace" in voice.packs else voice.names()[0])) == 0:
        raise ValueError("the model made no sound")
    # A word no dictionary has proves the speller.
    if not voice.reader.g2p.fallback.say("Zorbleflax"):
        raise ValueError("the speller said nothing")
    log(f"check: passed in {time.time() - start:.2f}s")
    print(json.dumps({"ok": True, "voices": voice.names()}))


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
    """A line already made: its wav's length and its sentences. Raises when either cannot be read."""
    with wave.open(out, "rb") as w:
        sec = w.getnframes() / w.getframerate()
    with open(out + ".json", encoding="utf-8") as f:
        parts = json.load(f)
    if not isinstance(parts, list) or not all(isinstance(p, dict) and isinstance(p.get("text"), str) for p in parts):
        raise ValueError("its sentences are not a list of {text, start, end}")
    return round(sec, 3), parts


def batch(a, models):
    """--batch JOBS.json: one wav and its sentence timings per job. Returns how many lines failed.
    A job already made is answered from its files alone: nothing is imported for it. One whose files
    cannot be read is made again."""
    with open(a.batch, encoding="utf-8") as f:
        jobs = json.load(f)
    if not isinstance(jobs, list) or not all(
        isinstance(j, dict) and isinstance(j.get("text"), str) and isinstance(j.get("voice"), str) and isinstance(j.get("out"), str) for j in jobs
    ):
        raise ValueError("--batch takes a JSON list of {text, voice, speed, gap, out}")
    start = time.time()
    voice, broken, failed = None, None, 0
    for j in jobs:
        out = j["out"]
        try:
            if os.path.exists(out) and os.path.exists(out + ".json"):
                try:
                    sec, parts = read_made(out)
                except (OSError, EOFError, ValueError, wave.Error) as err:
                    log(f"batch: {out}: made before, but unreadable ({err!r}): made again")
                else:
                    print(json.dumps({"out": out, "sec": sec, "parts": parts, "cached": True}), flush=True)
                    continue
            if broken is not None:
                raise broken
            if voice is None:
                try:
                    voice = Voice(models, a.threads)
                    log(f"batch: model loaded in {time.time() - start:.2f}s")
                except Exception as err:  # every line that needs the model fails with it
                    broken = err
                    raise
            import numpy as np

            name, speed, gap = j["voice"].lower(), float(j.get("speed", 1.0)), float(j.get("gap", BATCH_GAP))
            if name not in voice.packs:
                raise ValueError(f"no Kitten voice is called {j['voice']}")
            written = sentences(j["text"])
            if not written:
                raise ValueError("the line has no words")
            # Each sentence as written is a caption; its sound is made from it as it is said, at its
            # first sound, its own lines a short pause apart when it is longer than one.
            t, chunks, parts, at = time.time(), [], [], 0.0
            for i, sentence in enumerate(written):
                lines = voice.reader(spoken(sentence))
                if not lines:
                    raise ValueError(f"nothing to say in: {sentence[:60]}")
                pieces = []
                for k, line in enumerate(lines):
                    if k:
                        pieces.append(np.zeros(int(RATE * GAP), np.float32))
                    pieces.append(voice.sound(line, name, speed, keep_start=False))
                samples = np.concatenate(pieces)
                if i:
                    chunks.append(np.zeros(int(RATE * gap), np.float32))
                    at += int(RATE * gap) / RATE
                parts.append({"text": sentence, "start": round(at, 3), "end": round(at + len(samples) / RATE, 3)})
                at += len(samples) / RATE
                chunks.append(samples)
            os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
            write_atomic(out, lambda tmp: write_wav(tmp, np.concatenate(chunks)))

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


def phonemes(a, models):
    with open(os.path.join(models, "vocab.json"), encoding="utf-8") as f:
        reader = Reader(models, json.load(f))
    for sentence in sentences(spoken(read_text(a))):
        print(json.dumps({"text": sentence, "lines": reader(sentence)}, ensure_ascii=False))


def main():
    global log_path
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", default=os.environ.get("GRIMOIRE_VOICE_HOME") or os.path.expanduser("~/.claude/grimoire-voice"))
    ap.add_argument("--voice", default="grace")
    ap.add_argument("--speed", type=float, default=1.0)
    ap.add_argument("--threads", type=int, default=4)
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--out")
    group.add_argument("--queue")
    group.add_argument("--batch")
    group.add_argument("--check", action="store_true")
    group.add_argument("--phonemes", action="store_true")
    ap.add_argument("file", nargs="?")
    a = ap.parse_args()
    a.voice = a.voice.lower()
    os.umask(0o077)  # its log and files hold what Claude said: readable by the user alone
    log_path = os.path.join(a.home, "state", "kitten.log")
    models = os.path.join(a.home, "kitten", "models")
    run = check if a.check else phonemes if a.phonemes else batch if a.batch else speak
    try:
        failed = run(a, models)
    except Exception as err:
        log(f"{a.voice}: failed: {err!r}")
        print(f"kitten-say: {err}", file=sys.stderr)
        sys.exit(1)
    if a.batch and failed:
        sys.exit(1)


if __name__ == "__main__":
    main()

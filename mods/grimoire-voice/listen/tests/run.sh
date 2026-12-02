#!/bin/sh
# grimoire-voice · seam B: the listener's own tests, on a Mac (CI runs Linux and never runs them).
#
# Builds its own copy of the app into a temporary folder (never the voice folder), makes its
# recordings with `say -o` and mix.mjs at run time (the repository holds no recording of anyone's
# voice), and feeds each one to `voice-listen --file` launched through `open`, as the plugin
# launches it, its output read through named pipes, each line stamped with when it arrived.
#
#   listen/tests/run.sh                every case
#   listen/tests/run.sh answer open    only these
#
# The cases: selftest, answer (and private, the state folder's mode after it), noun, open, reset,
# noise, locale, sigterm, talkover. `--selftest` needs no permission and runs first. The others
# need Speech Recognition allowed for the test build's bundle identifier: local.grimoire-voice.listen
# once listening has been turned on with /talk and allowed, or the identifier GRIMOIRE_VOICE_TEST_ID
# names (one already allowed). `--status` checks it first, which asks nothing; when it is not
# allowed the run stops there rather than raise macOS's dialog.
set -u
here=$(cd "$(dirname "$0")" && pwd)
id=${GRIMOIRE_VOICE_TEST_ID:-local.grimoire-voice.listen}
tmp=${TMPDIR:-/tmp}
work=$(mktemp -d "${tmp%/}/grimoire-voice-listen.XXXXXX") || exit 1
app=$work/VoiceListen.app
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
# The copy is unregistered from Launch Services before it is deleted, so no stale app is left
# under the identifier (it may be another app's, as GRIMOIRE_VOICE_TEST_ID allows).
# GRIMOIRE_VOICE_TEST_KEEP=1 keeps the recordings and logs, and says where.
cleanup() {
  [ -d "$app" ] && "$lsregister" -u "$app" >/dev/null 2>&1
  if [ -n "${GRIMOIRE_VOICE_TEST_KEEP:-}" ]; then rm -rf "$app"; echo "Kept: $work"; else rm -rf "$work"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

failed=0
log_to=
pass() { echo "PASS $1: $2"; }
fail() {
  echo "FAIL $1: $2"
  failed=$((failed + 1))
  [ -f "$work/$1/out" ] && sed 's/^/    out: /' "$work/$1/out"
  [ -f "$work/$1/log" ] && grep -E 'hearing|started over|sent:|talked over|voice-listen: [A-Z]' "$work/$1/log" | tail -6 | sed 's/^/    log: /'
}
wanted() { [ -z "$cases" ] || case " $cases " in *" $1 "*) return 0 ;; *) return 1 ;; esac }
cases=$*

# Each line of a stream, stamped with the milliseconds it arrived at.
stamp() { node -e 'require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => process.stdout.write(`${Date.now()} ${l}\n`))'; }

# launch NAME KILL [listener arguments...]: runs the listener once (--once) through `open`, its
# standard output into $work/NAME/out and its log into $work/NAME/log. KILL is 0 to let it end by
# itself, N to send SIGTERM N seconds after its pid file appears, or "now" the moment it does.
# Nothing runs past 60 s. With $log_to set, the log goes to that regular file instead.
launch() {
  name=$1 after=$2
  shift 2
  d=$work/$name
  mkdir -p "$d"
  mkfifo "$d/out.fifo"
  # A reader is on each pipe before the app opens it: macOS drops what is written to a pipe nobody
  # reads. It is cat: Node reading a named pipe itself never sees it end, on macOS.
  cat "$d/out.fifo" | stamp >"$d/out" &
  readers=$!
  err=${log_to:-$d/err.fifo}
  if [ -z "$log_to" ]; then
    mkfifo "$err"
    cat "$err" | stamp >"$d/log" &
    readers="$readers $!"
  fi
  /usr/bin/open -n -W -g -a "$app" --stdout "$d/out.fifo" --stderr "$err" --args --once --state "$d" --pidfile "$d/pid" "$@" &
  opened=$!
  (sleep 60; [ -s "$d/pid" ] && kill "$(cat "$d/pid")" 2>/dev/null) &
  watchdog=$!
  if [ "$after" != 0 ]; then
    n=0
    while [ ! -s "$d/pid" ] && [ $n -lt 200 ]; do sleep 0.05; n=$((n + 1)); done
    [ "$after" = now ] || sleep "$after"
    kill "$(cat "$d/pid")" 2>/dev/null
  fi
  wait "$opened"
  # shellcheck disable=SC2086
  wait $readers
  kill "$watchdog" 2>/dev/null
}
said() { grep '"type":"utterance"' "$work/$1/out" | sed -n 's/.*"text":"\([^"]*\)".*/\1/p'; }
ended() { sed -n 's/.*"code":\([0-9]*\).*/\1/p' "$work/$1/out" | tail -1; }
count() { printf '%s\n' "$2" | tr 'A-Z' 'a-z' | tr -cs "a-z0-9'" '\n' | grep -c "^$1\$"; }

# The voices: the user in one, Claude in another. Fillers are said in Samantha, whose "um" and "uh"
# the recognizer hears as fillers (Daniel's come out as "and then").
has() { say -v '?' | grep -q "^$1 "; }
english() { say -v '?' | sed -n 's/^\([A-Za-z]*\)  *en_[A-Z][A-Z] .*/\1/p' | grep -v "^$1\$" | head -1; }
if has Samantha; then claude=Samantha; else claude=$(english none); fi
if has Daniel; then user=Daniel; else user=$(english "$claude"); fi
if [ -z "$claude" ] || [ -z "$user" ]; then echo "FAIL voices: this Mac has no two English voices for say"; exit 1; fi
rec() { say -v "$1" -o "$work/$2.wav" --data-format=LEI16@16000 "$3"; }
mix() {
  out=$work/$1.wav
  shift
  node "$here/mix.mjs" "$out" "$@" | sed -n 's/.*: \([0-9.]*\) s$/\1/p'
}
plus() { node -e "process.stdout.write(String(Math.ceil(Number(process.argv[1]) + Number(process.argv[2]))))" "$1" "$2"; }

echo "Building the listener as $id into $work"
/bin/sh "$here/../build.sh" --out "$app" --id "$id" >"$work/build.log" 2>&1 || { echo "FAIL build"; sed 's/^/    /' "$work/build.log"; exit 1; }

# The pure rules on their tables (the open sentence, the word splitter): no permission needed.
if wanted selftest; then
  mkdir -p "$work/selftest"
  /usr/bin/open -n -W -g -a "$app" --stdout "$work/selftest/out" --stderr /dev/null --args --selftest
  counts=$(grep '"passed"' "$work/selftest/out")
  if printf '%s' "$counts" | grep -q '"failed":0'; then
    pass selftest "$counts"
  else
    fail selftest "wanted every case to pass; got ${counts:-no counts}"
  fi
fi
# Asked for the selftest alone: nothing below runs, so no grant is needed.
if [ "$cases" = selftest ]; then
  [ "$failed" -eq 0 ] || exit 1
  echo "Every case passed (built as $id)."
  exit 0
fi

# The grants, read without asking for them.
mkdir -p "$work/status"
/usr/bin/open -n -W -g -a "$app" --stdout "$work/status/out" --stderr /dev/null --args --status --state "$work/status"
grant=$(sed -n 's/.*"speechRecognition":"\([a-zA-Z]*\)".*/\1/p' "$work/status/out")
if [ "$grant" != authorized ]; then
  echo "Speech Recognition is $grant for $id. Allow it (turn listening on once with /talk), or run with"
  echo "GRIMOIRE_VOICE_TEST_ID set to an identifier that already has it. Nothing was run."
  exit 2
fi
echo "Speech Recognition is allowed for $id. The user speaks as $user, Claude as $claude."

rec "$user" first "I think we should start with the first slice, because it is the smallest one."
rec "$user" second "Then we can add the listener and test it on the speakers."

# How long the answer waited: the listener's own rule, read from its stamped log, the last time
# the heard words changed before the send. A change in the 1.6 s before it is the final result,
# settled after the pause.
waited() {
  node -e '
    const lines = require("node:fs").readFileSync(process.argv[1], "utf8").split("\n")
    const fillers = new Set(["um", "uh", "hmm", "mm", "mhm", "ah", "er", "erm", "euh", "oh"])
    const words = (s) => s.toLowerCase().split(/[^\p{L}\p{N}\x27]+/u).filter((w) => w && !fillers.has(w)).join(" ")
    const at = (l) => /^(\d+) voice-listen: (hearing|sent): (.*)$/.exec(l)
    const sent = Number(lines.map(at).find((m) => m?.[2] === "sent")?.[1] ?? 0)
    let last = ""
    let pause = 0
    for (const m of lines.map(at)) {
      if (!m || m[2] !== "hearing" || !sent || Number(m[1]) > sent - 1600) continue
      if (words(m[3]) !== last) { last = words(m[3]); pause = (sent - Number(m[1])) / 1000 }
    }
    process.stdout.write(pause.toFixed(2))
  ' "$work/$1/log"
}
within() { node -e 'process.exit(+process.argv[1] >= +process.argv[2] && +process.argv[1] <= +process.argv[3] ? 0 : 1)' "$1" "$2" "$3"; }

# An answer is sent once it has paused 2.5 s: no sooner than 2.5 s after its words last changed
# (a final result the recognizer settles after the pause does not count), and not much later.
if wanted answer; then
  mix answer "$work/first.wav" silence:6 >/dev/null
  launch answer 0 --file "$work/answer.wav"
  text=$(said answer)
  pause=$(waited answer)
  if [ "$(ended answer)" = 0 ] && [ "$(count smallest "$text")" = 1 ] && [ "$(count slice "$text")" = 1 ] && within "$pause" 2.5 4.5; then
    pass answer "sent once, ${pause} s after its last words: \"$text\""
  else
    fail answer "wanted the answer sent once (code 0) 2.5 to 4.5 s after its last words; sent after ${pause} s, ended $(ended answer): \"$text\""
  fi
fi

# The state folder holds what was said: the listener keeps it private, 0700 (launch made it 0755),
# and what it writes there 0600.
if wanted answer; then
  modes=$(stat -f '%Lp' "$work/answer" "$work/answer/live.json" 2>&1 | tr '\n' ' ')
  if [ "$modes" = "700 600 " ]; then
    pass private "the state folder is 0700 after a run, and live.json 0600"
  else
    fail private "wanted the state folder 0700 and live.json 0600; got $modes"
  fi
fi

# A sentence that ends on a noun is closed: it is sent at the short pause, 2.5 s.
if wanted noun; then
  mix noun "$work/second.wav" silence:6 >/dev/null
  launch noun 0 --file "$work/noun.wav"
  text=$(said noun)
  pause=$(waited noun)
  if [ "$(ended noun)" = 0 ] && [ "$(count speakers "$text")" = 1 ] && ! grep -q 'left open on' "$work/noun/log" && within "$pause" 2.5 4.5; then
    pass noun "ends on a noun, sent ${pause} s after its last words: \"$text\""
  else
    fail noun "wanted it sent (code 0) 2.5 to 4.5 s after its last words, never left open; sent after ${pause} s, ended $(ended noun): \"$text\""
  fi
fi

# A sentence left open, ending on "like", waits the long pause, 5 s, before it is sent (D6).
if wanted open; then
  rec "$user" like "I think we should start with the first slice, because it is like"
  mix open "$work/like.wav" silence:9 >/dev/null
  launch open 0 --file "$work/open.wav"
  text=$(said open)
  pause=$(waited open)
  if [ "$(ended open)" = 0 ] && [ "$(count like "$text")" = 1 ] && grep -q 'left open on "like"' "$work/open/log" && within "$pause" 5 7; then
    pass open "left open on \"like\", sent ${pause} s after its last words: \"$text\""
  else
    fail open "wanted it left open on \"like\" and sent (code 0) 5 to 7 s after its last words; sent after ${pause} s, ended $(ended open): \"$text\""
  fi
fi

# A pause inside the answer, shorter than 2.5 s, where the recognizer starts its transcript over:
# the earlier words are kept, once, and the answer is sent whole.
if wanted reset; then
  mix reset "$work/first.wav" silence:2 "$work/second.wav" silence:6 >/dev/null
  launch reset 0 --file "$work/reset.wav"
  text=$(said reset)
  restarts=$(grep -c 'started over' "$work/reset/log")
  if [ "$(ended reset)" = 0 ] && [ "$(count slice "$text")" = 1 ] && [ "$(count smallest "$text")" = 1 ] && [ "$(count listener "$text")" = 1 ]; then
    if [ "$restarts" -gt 0 ]; then
      pass reset "the recognizer started over after the gap ($restarts time(s)); sent whole, nothing twice: \"$text\""
    else
      pass reset "sent whole, but the recognizer did not start over on this Mac, so no reset was exercised: \"$text\""
    fi
  else
    fail reset "wanted both halves once, in one answer (code 0); ended $(ended reset), the recognizer started over $restarts time(s): \"$text\""
  fi
fi

# Noise (a fan's hiss that swells) and fillers alone: no words, so nothing is sent. The listener
# is cancelled after the recording and its pause.
if wanted noise; then
  rec "$claude" fillers "Um. [[slnc 1200]] Uh. [[slnc 1200]] Hmm. [[slnc 1200]] Ah."
  long=$(mix noise noise:3 "$work/fillers.wav" noise:3:0.2 silence:3)
  launch noise "$(plus "$long" 3)" --file "$work/noise.wav"
  if [ "$(ended noise)" = 5 ] && [ -z "$(said noise)" ]; then
    pass noise "${long} s of noise and fillers sent nothing; cancelled after, code 5"
  else
    fail noise "wanted nothing sent and code 5; ended $(ended noise): \"$(said noise)\""
  fi
fi

# A locale Apple recognizes only on its servers ends at once with its reason (code 4), before any
# permission is asked. The run also checks the log cap: a log past 1 MB starts over.
if wanted locale; then
  locale=$(node -e 'const s = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); process.stdout.write((s.serverOnlyLocales ?? [])[0] ?? "")' "$work/status/out")
  why='cannot run on this Mac itself'
  [ -n "$locale" ] || { locale=xx-XX; why='does not know the locale'; }
  mkdir -p "$work/locale"
  node -e 'require("node:fs").writeFileSync(process.argv[1], "an old line of the log\n".repeat(50000))' "$work/locale/log"
  log_to=$work/locale/log
  launch locale 0 --file "$work/first.wav" --locale "$locale"
  log_to=
  size=$(wc -c <"$work/locale/log" | tr -d ' ')
  if [ "$(ended locale)" = 4 ] && grep '"type":"error"' "$work/locale/out" | grep -q "$why" && [ "$size" -lt 100000 ] && grep -q "$why" "$work/locale/log"; then
    pass locale "$locale refused with code 4 and its reason; the 1.15 MB log started over ($size bytes)"
  else
    fail locale "wanted code 4, an error saying \"$why\" and a log under 100 kB; ended $(ended locale), log $size bytes"
  fi
fi

# SIGTERM cancels: mid-answer, nothing is sent; at the moment the pid file appears, the handler is
# already there, so it still says how it ended.
if wanted sigterm; then
  mix midway "$work/first.wav" "$work/second.wav" silence:4 >/dev/null
  launch sigterm 3 --file "$work/midway.wav"
  if [ "$(ended sigterm)" = 5 ] && [ -z "$(said sigterm)" ]; then
    pass sigterm "cancelled mid-answer: code 5, nothing sent"
  else
    fail sigterm "wanted code 5 and nothing sent; ended $(ended sigterm): \"$(said sigterm)\""
  fi
  launch sigterm-early now --file "$work/midway.wav"
  if [ "$(ended sigterm-early)" = 5 ]; then
    pass sigterm-early "cancelled as its pid file appeared: still ends with code 5"
  else
    fail sigterm-early "wanted an end line with code 5; got \"$(ended sigterm-early)\""
  fi
fi

# Talk-over, kept from the prototype until the listener plays the voice itself (slice 5), in
# headphones: while a stand-in for the Mac's voice runs (state/playing.pid, its words in
# state/last.txt), the microphone hears only the user, who talks over Claude. The stand-in is
# stopped, and what the user said is the answer. (On speakers the recognizer follows Claude's voice
# and never writes the user's: that is what slice 5's echo cancellation is for.)
if wanted talkover; then
  rec "$user" over "Wait, no. Let's compare a different voice first."
  long=$(mix talkover silence:2 "$work/over.wav" silence:6)
  mkdir -p "$work/talkover"
  printf '%s\n' "I recommend a short practice roast by voice, since it shows what still feels clunky. The other choices are talking over me, or comparing a different voice." >"$work/talkover/last.txt"
  sleep "$(plus "$long" 10)" &
  voice=$!
  echo "$voice" >"$work/talkover/playing.pid"
  launch talkover 0 --file "$work/talkover.wav"
  text=$(said talkover)
  if kill -0 "$voice" 2>/dev/null; then stopped=no; kill "$voice"; else stopped=yes; fi
  wait "$voice" 2>/dev/null
  if [ "$stopped" = yes ] && grep -q 'talked over' "$work/talkover/log" && [ "$(ended talkover)" = 0 ] && [ "$(count different "$text")" = 1 ]; then
    pass talkover "the stand-in voice was stopped, and the answer is the user's: \"$text\""
  else
    fail talkover "wanted the stand-in stopped and the user's words sent (code 0); stopped: $stopped, ended $(ended talkover): \"$text\""
  fi
fi

if [ "$failed" -gt 0 ]; then
  echo "$failed case(s) failed (built as $id)."
  exit 1
fi
echo "Every case passed (built as $id)."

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
# The cases: selftest, answer (and private, the state folder's mode after it), noun, open, reset, restart,
# noise, locale, sigterm; and talking over Claude, whose voice the listener plays from a queue:
# echo, play-own, talkover, dropped, echo-noise, hyphen, headphones, stopword; and while Claude works
# (--interrupt-only): work-chatter, work-stop, work-hang-on, work-after-chatter, work-word-in-chatter,
# work-echo; and on the real microphone and output, with no recording: live, fallback; and the ears,
# Parakeet writing each answer down again: ears, ears-missing, ears-talkover, ears-work, ears-french (skipped
# unless Parakeet is installed: GRIMOIRE_VOICE_TEST_PARAKEET names its folder, by default the
# voice folder's, which /talk setup parakeet fills).
# `--selftest` needs no permission and runs first. The others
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
  [ -f "$work/$1/log" ] && grep -E 'hearing|started over|sent:|talked over|voice: |voice-listen: [A-Z]' "$work/$1/log" | tail -10 | sed 's/^/    log: /'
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

# Headphones in or out replace the recognition request, since one request is fed one format: halfway
# through the answer the request is replaced (--restart-at, the same code the engine's restart runs).
# What was said before is kept as it was written, once, followed by what is said after, and the
# answer is sent. The word being said at that moment may be lost, as a change of device cuts it.
if wanted restart; then
  half=$(mix restart-first "$work/first.wav" | node -e 'process.stdin.on("data", (d) => process.stdout.write(String(1 + Number(d) / 2)))')
  mix restart silence:1 "$work/first.wav" silence:6 >/dev/null
  launch restart 0 --file "$work/restart.wav" --restart-at "$half"
  text=$(said restart)
  kept=$(sed -n 's/.*a fresh recognition request, keeping: \(.*\)$/\1/p' "$work/restart/log" | head -1)
  case "$text" in "$kept "*) isKept=1 ;; *) isKept= ;; esac
  if [ "$(ended restart)" = 0 ] && [ -n "$kept" ] && [ -n "$isKept" ] && [ "$(count think "$text")" = 1 ] && [ "$(count smallest "$text")" = 1 ]; then
    pass restart "replaced at ${half} s, keeping \"$kept\"; sent once, nothing twice: \"$text\""
  else
    fail restart "wanted the request replaced at ${half} s, the answer sent once (code 0), opening with the words kept and ending with the rest, nothing twice; kept \"$kept\", ended $(ended restart): \"$text\""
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

# ── Talking over Claude (spec D5) ──
#
# The listener plays Claude's voice itself, from the queue the mod writes (state/play/<reply>/), and
# under --file renders it offline into state/played.wav at the recording's pace: nothing is heard.
# The recording is what reaches the microphone: the user, and Claude's echo as the Mac's echo
# cancellation leaves it, at a twentieth of its level (26 dB down; GRIMOIRE_VOICE_TEST_ECHO sets
# another). Echo cancellers are rated by how much of the echo they remove, commonly 20 to 30 dB. At
# this level the recognizer still writes the echo's words when it is alone (each echo case shows
# what it heard), so the echo rule, not silence, keeps them out of the answer. Louder, at a quarter
# (12 dB down), the recognizer follows the echo and drops the words of a user who starts over it.
# Where the user talks over Claude, the echo stops some 0.7 s after the user starts, as the voice
# does once cut.
echo_gain=${GRIMOIRE_VOICE_TEST_ECHO:-0.05}
c1="I recommend a short practice roast by voice, since it shows what still feels clunky."
c2="The other choices are talking over me, or comparing a different voice."
c3="Tell me which one you want."
claude_says() { [ -f "$work/$1.wav" ] || rec "$claude" "$1" "$2"; }
now_ms() { node -e 'process.stdout.write(String(Date.now()).padStart(13, "0"))'; }
# reply NAME TEXT SENTENCE...: the reply the listener plays in case NAME, laid out as the mod and the
# voice lay it out (state/play/<ms>-0001/: its words in `text`, its sentences numbered, each written
# under a dot name and then renamed), the last sentence first: the listener plays them by name.
reply() {
  name=$1 text=$2
  shift 2
  dir=$work/$name/play/$(now_ms)-0001
  mkdir -p "$dir"
  printf '%s\n' "$text" >"$dir/text"
  i=$#
  while [ "$i" -gt 0 ]; do
    eval "f=\${$i}"
    n=$(printf %04d "$i").${f##*.}
    cp "$f" "$dir/.$n" && mv "$dir/.$n" "$dir/$n"
    i=$((i - 1))
  done
  echo "$dir"
}
# A case's checks on the voice: cut (talked over, its speaking event says so), or never cut.
is_cut() { grep -q 'talked over' "$work/$1/log" && grep -q '"cut":true' "$work/$1/out"; }
never_cut() { ! grep -q 'talked over' "$work/$1/log" && grep -q '"on":false' "$work/$1/out" && ! grep -q '"cut":true' "$work/$1/out"; }
# What the listener took for the user's words when it cut the voice, and how many words that is.
cut_on() { sed -n 's/.*you talked over the Mac ("\(.*\)").*/\1/p' "$work/$1/log" | head -1; }
words_in() { printf '%s\n' "$1" | tr 'A-Z' 'a-z' | tr -cs "a-z0-9'" '\n' | grep -c .; }
# Claude's own words in a text: never part of the user's answer.
claude_words() { echo $(($(count recommend "$1") + $(count practice "$1") + $(count roast "$1") + $(count clunky "$1"))); }
# How many of these words a text holds: the user's, of which the recognizer may miss one or two
# where the user starts over Claude's echo.
holds() {
  t=$1
  shift
  n=0
  for w in "$@"; do [ "$(count "$w" "$t")" = 0 ] || n=$((n + 1)); done
  echo "$n"
}
# What the recognizer last heard in a case, echo included: shown with each echo case.
last_heard() { sed -n 's/.*voice-listen: hearing: \(.*\)$/\1/p' "$work/$1/log" | tail -1 | cut -c1-90; }
# The voice stopped at once: in played.wav, silence from 20 ms after the render time the cut gives,
# and sound in the second before it. Prints "ok", or what it found.
stopped_at_once() {
  node -e '
    const [file, at] = process.argv.slice(1)
    import(require("node:url").pathToFileURL(process.argv[3]).href).then(({ readWav }) => {
      const s = readWav(file)
      const x = Math.round(Number(at) * 16000)
      let after = 0, before = 0
      for (let i = x + 320; i < s.length; i++) after = Math.max(after, Math.abs(s[i]))
      for (let i = Math.max(0, x - 16000); i < x; i++) before = Math.max(before, Math.abs(s[i]))
      const ok = Number(at) > 0 && s.length - x > 16000 && after <= 1 && before > 1000
      process.stdout.write(ok ? "ok" : `the cut at ${at} s: peak ${before} in the second before, ${after} after, ${((s.length - x) / 16000).toFixed(1)} s rendered after`)
    }, (err) => process.stdout.write(String(err.message)))
  ' "$work/$1/played.wav" "$(sed -n 's/.*voice: cut at \([0-9.]*\) s of the render.*/\1/p' "$work/$1/log" | head -1)" "$here/mix.mjs"
}

# Echo alone, never cut: the reply's three sentences play in name order, the third written while
# the first plays (as the natural voice writes them), each removed once played; the voice ends, nothing is sent,
# levels.log has a line per tick, and what the listener wrote is private (0600).
if wanted echo; then
  claude_says c1 "$c1"
  claude_says c2 "$c2"
  claude_says c3 "$c3"
  long=$(mix echo silence:0.1 "quiet:$work/c1.wav:$echo_gain" "quiet:$work/c2.wav:$echo_gain" "quiet:$work/c3.wav:$echo_gain" silence:5)
  dir=$(reply echo "$c1 $c2 $c3" "$work/c1.wav" "$work/c2.wav")
  (
    n=0
    while [ ! -s "$work/echo/pid" ] && [ $n -lt 200 ]; do sleep 0.05; n=$((n + 1)); done
    sleep 1
    cp "$work/c3.wav" "$dir/.0003.wav" && mv "$dir/.0003.wav" "$dir/0003.wav" && : >"$dir/end"
  ) &
  late=$!
  launch echo "$(plus "$long" 1)" --file "$work/echo.wav"
  wait "$late"
  order=$(sed -n 's/.*voice: playing \([0-9]*\)\.wav$/\1/p' "$work/echo/log" | tr '\n' ' ')
  left=$(find "$dir" -name '*.wav' | wc -l | tr -d ' ')
  levels=$(grep -cv '^#' "$work/echo/levels.log" 2>/dev/null)
  modes=$(stat -f '%Lp' "$work/echo/levels.log" "$work/echo/played.wav" 2>&1 | tr '\n' ' ')
  if [ "$order" = "0001 0002 0003 " ] && never_cut echo && grep -q 'read to its end' "$work/echo/log" && [ -z "$(said echo)" ] && [ "$(ended echo)" = 5 ] && [ "$left" = 0 ] && [ "${levels:-0}" -gt 30 ] && [ "$modes" = "600 600 " ]; then
    pass echo "played in order ($order), never cut, nothing sent, $levels level lines, files 0600; heard: \"$(last_heard echo)\""
  else
    fail echo "wanted 0001 0002 0003 played, never cut, nothing sent (code 5), no sentence left, level lines, 0600; played \"$order\", ended $(ended echo), $left left, ${levels:-no} level lines, modes $modes"
  fi
fi

# Talk-over: Claude's echo, then the user over it. The voice is cut at once (silence in the render
# from the cut on), the queue emptied (the reply's folder removed, and a sentence written into it
# after the cut never played), and only the user's words are sent.
# Several sessions (spec D7): the listener plays its own session's voice alone (--play), from that
# session's folder, never a reply in another session's, written later as it is: the other reply's
# sentence is still there once it has ended, and its own was played and removed.
if wanted play-own; then
  claude_says c3 "$c3"
  long=$(mix play-own silence:0.1 "quiet:$work/c3.wav:$echo_gain" silence:4)
  # place SESSION: a whole reply in that session's folder; prints the reply's folder
  place() {
    made=$(reply play-own "$c3" "$work/c3.wav")
    mkdir -p "$work/play-own/play/$1" && mv "$made" "$work/play-own/play/$1/" && : >"$work/play-own/play/$1/${made##*/}/end"
    echo "$work/play-own/play/$1/${made##*/}"
  }
  own=$(place sess-a)
  sleep 0.01
  other=$(place sess-b)
  launch play-own "$(plus "$long" 1)" --file "$work/play-own.wav" --play "$work/play-own/play/sess-a"
  if grep -q "\"reply\":\"${own##*/}\"" "$work/play-own/out" && never_cut play-own && [ ! -f "$own/0001.wav" ] && [ -f "$other/0001.wav" ] && [ -z "$(said play-own)" ] && [ "$(ended play-own)" = 5 ]; then
    pass play-own "its own session's reply played and removed, the other session's newer one left alone, nothing sent"
  else
    fail play-own "wanted sess-a's reply played and removed, sess-b's left, nothing sent (code 5); sess-a's sentence $([ -f "$own/0001.wav" ] && echo left || echo gone), sess-b's $([ -f "$other/0001.wav" ] && echo left || echo gone), ended $(ended play-own)"
  fi
fi

if wanted talkover; then
  claude_says c1 "$c1"
  claude_says c2 "$c2"
  claude_says c3 "$c3"
  rec "$user" wait "Wait, no. Let's try the British voice instead."
  mix talkover-echo silence:0.1 "quiet:$work/c1.wav:$echo_gain:3.1" >/dev/null
  mix talkover "over:$work/talkover-echo.wav:$work/wait.wav:2.4" silence:6 >/dev/null
  dir=$(reply talkover "$c1 $c2 $c3" "$work/c1.wav" "$work/c2.wav" "$work/c3.wav")
  : >"$dir/end"
  (
    n=0
    while ! grep -q 'voice: cut' "$work/talkover/log" 2>/dev/null && [ $n -lt 400 ]; do sleep 0.05; n=$((n + 1)); done
    if [ -d "$dir" ]; then echo kept; else echo gone; fi >"$work/talkover-after"
    mkdir -p "$dir" && cp "$work/c3.wav" "$dir/0004.wav"
  ) &
  late=$!
  launch talkover 0 --file "$work/talkover.wav"
  wait "$late"
  text=$(said talkover)
  quiet=$(stopped_at_once talkover)
  if is_cut talkover && [ "$(ended talkover)" = 0 ] && [ "$(holds "$text" "let's" try british instead)" -ge 3 ] && [ "$(claude_words "$text")" = 0 ] && [ "$(cat "$work/talkover-after")" = gone ] && ! grep -q 'playing 0004' "$work/talkover/log" && [ "$quiet" = ok ]; then
    pass talkover "cut on \"$(cut_on talkover)\", silent from the cut on, the queue removed and never played again; sent: \"$text\""
  else
    fail talkover "wanted a cut, silence after it ($quiet), the folder gone ($(cat "$work/talkover-after")), 0004 never played, and only the user's words sent (code 0); ended $(ended talkover): \"$text\""
  fi
fi

# A dropped word: the echo misses a word of Claude's sentence (as the recognizer drops one), and the
# user talks over it. The echo is still the echo: only the user's words are sent.
if wanted dropped; then
  claude_says c1 "$c1"
  claude_says c2 "$c2"
  rec "$claude" c1-dropped "I recommend a short roast by voice, since it shows what still feels clunky."
  rec "$user" second-slice "Actually, let's start with the second slice."
  mix dropped-echo silence:0.1 "quiet:$work/c1-dropped.wav:$echo_gain:3.1" >/dev/null
  mix dropped "over:$work/dropped-echo.wav:$work/second-slice.wav:2.4" silence:6 >/dev/null
  dir=$(reply dropped "$c1 $c2" "$work/c1.wav" "$work/c2.wav")
  : >"$dir/end"
  launch dropped 0 --file "$work/dropped.wav"
  text=$(said dropped)
  if is_cut dropped && [ "$(ended dropped)" = 0 ] && [ "$(holds "$text" "let's" start second slice)" -ge 3 ] && [ "$(claude_words "$text")" = 0 ]; then
    pass dropped "cut on \"$(cut_on dropped)\"; sent only the user's words: \"$text\""
  else
    fail dropped "wanted a cut and only the user's words sent (code 0); ended $(ended dropped): \"$text\""
  fi
fi

# Echo and a fan's hiss: never cut, nothing sent.
if wanted echo-noise; then
  claude_says c1 "$c1"
  claude_says c2 "$c2"
  long=$(mix echo-noise-voice silence:0.1 "quiet:$work/c1.wav:$echo_gain" "quiet:$work/c2.wav:$echo_gain" silence:5)
  mix echo-noise-hiss "noise:$long:0.05" >/dev/null
  mix echo-noise "over:$work/echo-noise-voice.wav:$work/echo-noise-hiss.wav:0" >/dev/null
  dir=$(reply echo-noise "$c1 $c2" "$work/c1.wav" "$work/c2.wav")
  : >"$dir/end"
  launch echo-noise "$(plus "$long" 1)" --file "$work/echo-noise.wav"
  if never_cut echo-noise && [ -z "$(said echo-noise)" ] && [ "$(ended echo-noise)" = 5 ]; then
    pass echo-noise "never cut, nothing sent; heard: \"$(last_heard echo-noise)\""
  else
    fail echo-noise "wanted the voice never cut and nothing sent (code 5); ended $(ended echo-noise): \"$(said echo-noise)\""
  fi
fi

# A hyphenated echo ("ready-built", which the recognizer writes as one word, two or misheard): the
# words split at the hyphen line up with Claude's, so it is never cut. The reply is the Mac voice's,
# one AIFF for the whole reply, as `say -o` writes it into the queue (voice.ts, SAY_INTO).
if wanted hyphen; then
  ready="It ships as a ready-built app, so you never compile anything yourself."
  claude_says ready "$ready"
  say -v "$claude" -o "$work/ready.aiff" "$ready"
  long=$(mix hyphen silence:0.1 "quiet:$work/ready.wav:$echo_gain" silence:5)
  dir=$(reply hyphen "$ready" "$work/ready.aiff")
  : >"$dir/end"
  launch hyphen "$(plus "$long" 1)" --file "$work/hyphen.wav"
  if never_cut hyphen && [ -z "$(said hyphen)" ] && [ "$(ended hyphen)" = 5 ]; then
    pass hyphen "never cut, nothing sent; heard: \"$(last_heard hyphen)\""
  else
    fail hyphen "wanted the voice never cut and nothing sent (code 5); ended $(ended hyphen): \"$(said hyphen)\""
  fi
fi

# Headphones: the microphone hears the user alone, no echo. Two words of the user's cut the voice.
if wanted headphones; then
  claude_says c1 "$c1"
  claude_says c2 "$c2"
  rec "$user" compare "Let's compare a different voice first."
  mix headphones silence:1.5 "$work/compare.wav" silence:6 >/dev/null
  dir=$(reply headphones "$c1 $c2" "$work/c1.wav" "$work/c2.wav")
  : >"$dir/end"
  launch headphones 0 --file "$work/headphones.wav"
  text=$(said headphones)
  n=$(words_in "$(cut_on headphones)")
  if is_cut headphones && [ "$n" -ge 2 ] && [ "$n" -le 3 ] && [ "$(ended headphones)" = 0 ] && [ "$(count compare "$text")" = 1 ]; then
    pass headphones "cut after $n words (\"$(cut_on headphones)\"); sent: \"$text\""
  else
    fail headphones "wanted a cut after two or three words and the answer sent (code 0); cut after $n: \"$(cut_on headphones)\", ended $(ended headphones): \"$text\""
  fi
fi

# A stop word that Claude's own sentence says too, with no echo heard: "OK" alone is one word and
# cuts nothing, "OK, stop" cuts at "stop".
if wanted stopword; then
  says="Say stop at any time, and I stop talking at once."
  claude_says stops "$says"
  rec "$user" ok-stop "OK, stop."
  mix stopword silence:1.5 "$work/ok-stop.wav" silence:6 >/dev/null
  dir=$(reply stopword "$says" "$work/stops.wav")
  : >"$dir/end"
  launch stopword 0 --file "$work/stopword.wav"
  on=$(cut_on stopword)
  last=$(printf '%s\n' "$on" | tr 'A-Z' 'a-z' | tr -cs "a-z0-9'" '\n' | grep . | tail -1)
  if is_cut stopword && [ "$last" = stop ] && [ "$(words_in "$on")" -le 2 ] && [ "$(ended stopword)" = 0 ] && [ "$(count stop "$(said stopword)")" = 1 ]; then
    pass stopword "cut at \"$on\"; sent: \"$(said stopword)\""
  else
    fail stopword "wanted the cut at \"stop\" and the answer sent (code 0); cut on \"$on\", ended $(ended stopword): \"$(said stopword)\""
  fi
fi

# ── While Claude works (spec D8) ──
#
# The listener hears interruption words only (--interrupt-only): "stop", "wait", "hold on", "hang
# on" or "pause", opening what is said or one of its sentences (the selftest's table has the rest of
# the rule). One says `interrupt` at once, and the words said with it and after are the answer, sent
# at the pause as any answer; anything else said is chatter, never sent and kept out of the log.
# Each recording opens on silence, as the microphone does: the recognizer drops a word said the very
# moment it starts.
interrupts() { grep -c '"type":"interrupt"' "$work/$1/out"; }
interrupted_on() { sed -n 's/.*"type":"interrupt".*"words":"\([^"]*\)".*/\1/p; s/.*"words":"\([^"]*\)".*"type":"interrupt".*/\1/p' "$work/$1/out" | head -1; }
# The milliseconds an event arrived at, the first of its type in a case's output.
at() { grep "\"type\":\"$2\"" "$work/$1/out" | head -1 | cut -d' ' -f1; }
# How long after the interruption word ended the interrupt came, in seconds: from the line that says
# the recording is fed, plus where the word ends in it.
late() { node -e 'process.stdout.write(((Number(process.argv[1]) - Number(process.argv[2])) / 1000 - Number(process.argv[3])).toFixed(2))' "$(at "$1" interrupt)" "$(sed -n 's/^\([0-9]*\) voice-listen: feeding .*/\1/p' "$work/$1/log" | head -1)" "$2"; }
# The words of the chatter, which must never reach the output or the log.
chatty() { grep -ciE 'lunch|bakery|logs|bus' "$work/$1/$2"; }

if wanted work-chatter || wanted work-after-chatter; then
  rec "$user" chatter "I think the build should be fine. Let's look at the logs after lunch."
fi

# Chatter while Claude works: nothing is said and nothing sent, and its words are not logged.
if wanted work-chatter; then
  long=$(mix work-chatter silence:1.5 "$work/chatter.wav" silence:4)
  launch work-chatter "$(plus "$long" 1)" --file "$work/work-chatter.wav" --interrupt-only
  if [ "$(interrupts work-chatter)" = 0 ] && [ -z "$(said work-chatter)" ] && [ "$(ended work-chatter)" = 5 ] && [ "$(chatty work-chatter log)" = 0 ] && grep -q 'never sent' "$work/work-chatter/log"; then
    pass work-chatter "${long} s of chatter: nothing said or sent, none of its words in the log; cancelled after, code 5"
  else
    fail work-chatter "wanted no interrupt, nothing sent, code 5, and no word of it in the log; $(interrupts work-chatter) interrupt(s), ended $(ended work-chatter): \"$(said work-chatter)\""
  fi
fi

# "Stop" alone: `interrupt` at once, and nothing sent; the listener goes on listening, for the words
# that may follow, until it is cancelled.
if wanted work-stop; then
  rec "$user" stop "Stop."
  word=$(mix work-stop-word silence:1.5 "$work/stop.wav")
  long=$(mix work-stop "$work/work-stop-word.wav" silence:5)
  launch work-stop "$(plus "$long" 1)" --file "$work/work-stop.wav" --interrupt-only
  after=$(late work-stop "$word")
  if [ "$(interrupts work-stop)" = 1 ] && [ "$(interrupted_on work-stop)" = stop ] && within "$after" -1 1.5 && [ -z "$(said work-stop)" ] && [ "$(ended work-stop)" = 5 ]; then
    pass work-stop "interrupt on \"stop\", ${after} s after the word ended; nothing sent; cancelled after, code 5"
  else
    fail work-stop "wanted one interrupt on \"stop\" within 1.5 s of the word, nothing sent, code 5; $(interrupts work-stop) on \"$(interrupted_on work-stop)\" after ${after} s, ended $(ended work-stop): \"$(said work-stop)\""
  fi
fi

# "Hang on, use the other file": `interrupt` at once, on "hang on", then those words as the answer,
# sent at the pause.
if wanted work-hang-on; then
  rec "$user" hang-on "Hang on, use the other file."
  mix work-hang-on silence:1.5 "$work/hang-on.wav" silence:6 >/dev/null
  launch work-hang-on 0 --file "$work/work-hang-on.wav" --interrupt-only
  text=$(said work-hang-on)
  if [ "$(interrupts work-hang-on)" = 1 ] && [ "$(interrupted_on work-hang-on)" = "hang on" ] && [ "$(at work-hang-on interrupt)" -lt "$(at work-hang-on utterance)" ] && [ "$(count hang "$text")" = 1 ] && [ "$(count file "$text")" = 1 ] && [ "$(ended work-hang-on)" = 0 ]; then
    pass work-hang-on "interrupt on \"hang on\", $(( $(at work-hang-on utterance) - $(at work-hang-on interrupt) )) ms before the words; sent: \"$text\""
  else
    fail work-hang-on "wanted an interrupt on \"hang on\", then the words sent (code 0); $(interrupts work-hang-on) on \"$(interrupted_on work-hang-on)\", ended $(ended work-hang-on): \"$text\""
  fi
fi

# Chatter, a pause, then "Wait, use the other file": the interrupt on "wait", and only those words
# sent, never the chatter before them.
if wanted work-after-chatter; then
  rec "$user" wait-file "Wait, use the other file."
  mix work-after-chatter silence:1.5 "$work/chatter.wav" silence:3.5 "$work/wait-file.wav" silence:6 >/dev/null
  launch work-after-chatter 0 --file "$work/work-after-chatter.wav" --interrupt-only
  text=$(said work-after-chatter)
  if [ "$(interrupted_on work-after-chatter)" = wait ] && [ "$(count file "$text")" = 1 ] && [ "$(chatty work-after-chatter out)" = 0 ] && [ "$(ended work-after-chatter)" = 0 ]; then
    pass work-after-chatter "the chatter dropped, then interrupt on \"wait\"; sent only: \"$text\""
  else
    fail work-after-chatter "wanted the interrupt on \"wait\" and only its words sent (code 0); on \"$(interrupted_on work-after-chatter)\", ended $(ended work-after-chatter): \"$text\""
  fi
fi

# An interruption word inside ordinary chatter, not opening it: "I'll wait for the bus…, then we can
# stop by the bakery." Chatter: nothing said, nothing sent.
if wanted work-word-in-chatter; then
  rec "$user" bus "I'll wait for the bus after lunch, then we can stop by the bakery."
  long=$(mix work-word-in-chatter silence:1.5 "$work/bus.wav" silence:4)
  launch work-word-in-chatter "$(plus "$long" 1)" --file "$work/work-word-in-chatter.wav" --interrupt-only
  if [ "$(interrupts work-word-in-chatter)" = 0 ] && [ -z "$(said work-word-in-chatter)" ] && [ "$(ended work-word-in-chatter)" = 5 ] && [ "$(chatty work-word-in-chatter log)" = 0 ]; then
    pass work-word-in-chatter "\"wait\" and \"stop\" inside a sentence: no interrupt, nothing sent; cancelled after, code 5"
  else
    fail work-word-in-chatter "wanted no interrupt and nothing sent (code 5); $(interrupts work-word-in-chatter) interrupt(s) on \"$(interrupted_on work-word-in-chatter)\", ended $(ended work-word-in-chatter): \"$(said work-word-in-chatter)\""
  fi
fi

# The reply before, still read by the plugin (afplay: it left the listener, `taken`), reaches the
# microphone unremoved, at full level, while Claude works: "Wait for the tests…" opens a sentence, and
# it is the reply's echo, never an interruption.
if wanted work-echo; then
  says="Wait for the tests to finish. Then stop the server and hold on to the logs."
  claude_says waits "$says"
  long=$(mix work-echo silence:1.5 "quiet:$work/waits.wav:0.6" silence:4)
  dir=$(reply work-echo "$says" "$work/waits.wav")
  : >"$dir/taken"
  launch work-echo "$(plus "$long" 1)" --file "$work/work-echo.wav" --interrupt-only
  echoed=$(sed -n "s/.*, \([0-9]*\) of them the voice's echo$/\1/p" "$work/work-echo/log" | sort -n | tail -1)
  if [ "$(interrupts work-echo)" = 0 ] && [ -z "$(said work-echo)" ] && [ "$(ended work-echo)" = 5 ] && [ "${echoed:-0}" -ge 3 ] && ! grep -q 'voice: playing' "$work/work-echo/log"; then
    pass work-echo "the plugin's voice heard at full level, \"wait\", \"stop\" and \"hold on\" in it: ${echoed} words of its echo left out, no interrupt, never played here"
  else
    fail work-echo "wanted its echo heard and left out, no interrupt, nothing sent (code 5), and the taken reply never played here; ${echoed:-no} echo words, $(interrupts work-echo) interrupt(s) on \"$(interrupted_on work-echo)\", ended $(ended work-echo)"
  fi
fi

# ── The real microphone ──
#
# The two cases that start the engine on the Mac's own microphone and output, as /talk does, where
# every case above feeds a recording and renders the voice offline. The microphone is on for a few
# seconds and nothing is heard: the sentence played is silence. They need the microphone allowed
# for the test build's identifier (the run checks it first, and skips them when it is not, rather
# than raise macOS's dialog). Something said in the room while they run may end them early.
mic=$(sed -n 's/.*"microphone":"\([a-zA-Z]*\)".*/\1/p' "$work/status/out")
live_wanted() {
  wanted "$1" || return 1
  [ "$mic" = authorized ] && return 0
  echo "SKIP $1: the microphone is $mic for $id"
  return 1
}
# The live state's mode, as the band reads it.
mode_of() { sed -n 's/.*"mode":"\([a-z]*\)".*/\1/p' "$1" 2>/dev/null; }

# Voice processing on, and the voice's player beside it: the engine starts (it failed with -10875
# where the microphone's rate and the output's differ, a 48 kHz microphone beside 44.1 kHz speakers,
# until the mixer was connected at the microphone's rate), the listener listens, and a reply's
# sentence plays through it to its end.
if live_wanted live; then
  [ -f "$work/hush.wav" ] || mix hush silence:0.5 >/dev/null
  reply live "Nothing." "$work/hush.wav" >/dev/null
  : >"$dir/end"
  launch live 5
  if grep -q '"voiceProcessing":true' "$work/live/out" && grep -q 'voice processing on' "$work/live/log" \
    && grep -q 'voice-listen: listening (' "$work/live/log" && grep -q 'voice: done, the reply was read to its end' "$work/live/log" && grep -q '"on":false' "$work/live/out"; then
    pass live "$(sed -n 's/.*voice-listen: \(microphone: .*\)$/\1/p' "$work/live/log" | head -1): listening, and the reply's sentence played to its end"
  else
    fail live "wanted the engine started with voice processing on, ready, listening, and the sentence played to its end"
  fi
fi

# The engine cannot start with voice processing on (forced): it says why, starts again without it,
# and listens. It never plays the voice: the plugin does (`taken`), and while a reply's sentence is
# there the listener counts the Mac as speaking, its echo taken for its words; once it is played and
# `end` written, it listens again.
if live_wanted fallback; then
  [ -f "$work/hush.wav" ] || mix hush silence:0.5 >/dev/null
  reply fallback "Nothing." "$work/hush.wav" >/dev/null
  : >"$dir/taken"
  d=$work/fallback
  (
    n=0
    while [ ! -s "$d/pid" ] && [ $n -lt 200 ]; do sleep 0.05; n=$((n + 1)); done
    sleep 3.5
    cp "$d/live.json" "$d/during.json" 2>/dev/null
    rm -f "$dir/0001.wav"
    : >"$dir/end"
    sleep 1.5
    cp "$d/live.json" "$d/after.json" 2>/dev/null
  ) &
  staged=$!
  launch fallback 7 --fail-voice-processing
  wait "$staged"
  if grep -q '"voiceProcessing":false' "$d/out" && grep -q '"why":"the microphone could not start with voice processing' "$d/out" \
    && grep -q 'it starts again without it' "$d/log" && grep -q 'voice processing off' "$d/log" && grep -q 'voice-listen: listening (' "$d/log" \
    && grep -q 'the plugin reads a reply aloud' "$d/log" && ! grep -q 'voice: playing' "$d/log" && ! grep -q '"type":"speaking"' "$d/out" \
    && [ "$(mode_of "$d/during.json")" = speaking ] && [ "$(mode_of "$d/after.json")" = listening ] && grep -q '"voiceProcessing":false' "$d/after.json"; then
    pass fallback "started again without voice processing and listening; the plugin's reply counted as speaking, never played here, then listening again"
  else
    fail fallback "wanted ready with voiceProcessing false and why, listening, the taken reply never played here, speaking while it was there ($(mode_of "$d/during.json")) and listening after ($(mode_of "$d/after.json"))"
  fi
fi

# ── The ears (Parakeet) ──
#
# Once you pause, the answer's sound goes to Parakeet, and its text is sent in place of Apple's.
# The cases run on the installed models (GRIMOIRE_VOICE_TEST_PARAKEET, by default the voice
# folder's); without them, each is skipped and says so. ears-missing needs none.
ears=${GRIMOIRE_VOICE_TEST_PARAKEET:-$HOME/.claude/grimoire-voice/parakeet}
hear=$here/../../engine/parakeet-hear.py
has_ears() { [ -f "$ears/installed.json" ] || { echo "SKIP $1: Parakeet is not installed in $ears (/talk setup parakeet)"; return 1; }; }
by_ears() { grep -q 'sent: .*(written down by Parakeet' "$work/$1/log"; }

# An answer: written down by Parakeet, sent once at the pause.
if wanted ears && has_ears ears; then
  mix ears "$work/first.wav" silence:6 >/dev/null
  launch ears 0 --file "$work/ears.wav" --parakeet "$ears" --parakeet-script "$hear"
  text=$(said ears)
  if [ "$(ended ears)" = 0 ] && by_ears ears && ! grep -q 'still hears you' "$work/ears/log" && [ "$(count smallest "$text")" = 1 ] && [ "$(count slice "$text")" = 1 ] && [ "$(grep -c '"type":"utterance"' "$work/ears/out")" = 1 ]; then
    pass ears "written down by Parakeet, sent once: \"$text\" ($(sed -n 's/.*(written down by Parakeet\(.*\))$/\1/p' "$work/ears/log" | head -1 | sed 's/^; //'))"
  else
    fail ears "wanted one answer written down by Parakeet (code 0), never held at the pause; ended $(ended ears): \"$text\""
  fi
fi

# Parakeet missing: said once in the log, and Apple's words are sent.
if wanted ears-missing; then
  mix ears-missing "$work/first.wav" silence:6 >/dev/null
  launch ears-missing 0 --file "$work/ears-missing.wav" --parakeet "$work/no-parakeet" --parakeet-script "$hear"
  text=$(said ears-missing)
  if [ "$(ended ears-missing)" = 0 ] && grep -q 'ears: Parakeet cannot start' "$work/ears-missing/log" && ! by_ears ears-missing && [ "$(count smallest "$text")" = 1 ]; then
    pass ears-missing "Parakeet missing: said in the log, Apple's words sent: \"$text\""
  else
    fail ears-missing "wanted \"Parakeet cannot start\" in the log and Apple's words sent (code 0); ended $(ended ears-missing): \"$text\""
  fi
fi

# Talking over Claude with the ears: the sound Parakeet gets starts before the user's first words,
# Claude's echo in it; its words are kept out of the answer as Apple's are.
if wanted ears-talkover && has_ears ears-talkover; then
  claude_says c1 "$c1"
  claude_says c2 "$c2"
  claude_says c3 "$c3"
  [ -f "$work/wait.wav" ] || rec "$user" wait "Wait, no. Let's try the British voice instead."
  mix ears-talkover-echo silence:0.1 "quiet:$work/c1.wav:$echo_gain:3.1" >/dev/null
  mix ears-talkover "over:$work/ears-talkover-echo.wav:$work/wait.wav:2.4" silence:6 >/dev/null
  dir=$(reply ears-talkover "$c1 $c2 $c3" "$work/c1.wav" "$work/c2.wav" "$work/c3.wav")
  : >"$dir/end"
  launch ears-talkover 0 --file "$work/ears-talkover.wav" --parakeet "$ears" --parakeet-script "$hear"
  text=$(said ears-talkover)
  if is_cut ears-talkover && [ "$(ended ears-talkover)" = 0 ] && by_ears ears-talkover && [ "$(holds "$text" "let's" try british instead)" -ge 3 ] && [ "$(claude_words "$text")" = 0 ]; then
    pass ears-talkover "cut on \"$(cut_on ears-talkover)\"; written down by Parakeet, none of Claude's words: \"$text\""
  else
    fail ears-talkover "wanted a cut, then only the user's words, written down by Parakeet (code 0); ended $(ended ears-talkover): \"$text\""
  fi
fi

# While Claude works, with the ears: Parakeet starts at the interruption; chatter before it, in the
# sound it gets, never reaches the output or the log.
if wanted ears-work && has_ears ears-work; then
  [ -f "$work/chatter.wav" ] || rec "$user" chatter "I think the build should be fine. Let's look at the logs after lunch."
  [ -f "$work/wait-file.wav" ] || rec "$user" wait-file "Wait, use the other file."
  mix ears-work silence:1.5 "$work/chatter.wav" silence:3.5 "$work/wait-file.wav" silence:6 >/dev/null
  launch ears-work 0 --file "$work/ears-work.wav" --interrupt-only --parakeet "$ears" --parakeet-script "$hear"
  text=$(said ears-work)
  if [ "$(interrupted_on ears-work)" = wait ] && [ "$(count file "$text")" = 1 ] && by_ears ears-work && [ "$(chatty ears-work out)" = 0 ] && [ "$(chatty ears-work log)" = 0 ] && [ "$(ended ears-work)" = 0 ]; then
    pass ears-work "interrupt on \"wait\", Parakeet started then; sent only: \"$text\", no chatter in the output or the log"
  else
    fail ears-work "wanted the interrupt on \"wait\", only its words written down by Parakeet (code 0), no chatter anywhere; on \"$(interrupted_on ears-work)\", ended $(ended ears-work), chatter in out $(chatty ears-work out), in log $(chatty ears-work log): \"$text\""
  fi
fi

# French, under the listener's en-US recognizer: Apple's words stop while the sentence goes on, and
# its pause would cut it. Parakeet still hears words at that pause, so the answer waits, and is
# sent whole, once Parakeet's last word is a pause old.
if has Thomas; then french=Thomas; else french=$(say -v '?' | sed -n 's/^\(.*[^ ]\)  *fr_FR .*/\1/p' | head -1); fi
if wanted ears-french && has_ears ears-french; then
  if [ -z "$french" ]; then
    echo "SKIP ears-french: this Mac has no French voice for say"
  else
    rec "$french" french "Bonjour, je voudrais tester la reconnaissance vocale en français sur mon Mac."
    mix ears-french silence:1 "$work/french.wav" silence:8 >/dev/null
    launch ears-french 0 --file "$work/ears-french.wav" --parakeet "$ears" --parakeet-script "$hear"
    text=$(said ears-french)
    if [ "$(ended ears-french)" = 0 ] && by_ears ears-french && [ "$(count bonjour "$text")" = 1 ] && [ "$(count mac "$text")" = 1 ] && [ "$(grep -c '"type":"utterance"' "$work/ears-french/out")" = 1 ]; then
      pass ears-french "sent whole, once: \"$text\" ($(grep -c 'still hears you' "$work/ears-french/log") hold(s) at Apple's pause)"
    else
      fail ears-french "wanted the whole French sentence, through \"Mac\", written down by Parakeet and sent once (code 0); ended $(ended ears-french): \"$text\""
    fi
  fi
fi

if [ "$failed" -gt 0 ]; then
  echo "$failed case(s) failed (built as $id)."
  exit 1
fi
echo "Every case passed (built as $id)."

export const meta = {
  name: 'orchestrate-loop-reconcile',
  description: "A stage of the orchestrate-loop engine, run by it only: writes the reconcile script its index runs, which checks what earlier attempts of a run landed against each run branch and the base. Dispatches no agent.",
}
// ════════════════════════════════════════════════════════════════════════════
//  orchestrate-loop · stage: the RECONCILE script
// ════════════════════════════════════════════════════════════════════════════
//
// The engine (orchestrate-loop.js) runs this with the runtime's workflow({scriptPath}, args) before it
// dispatches anything, and pastes the `block` it returns into its index prompt. It lives apart so the
// engine's build stays under the Workflow tool's 524,288-byte limit (0.51.0 moved it out, ~11 KB): a
// stage shares nothing with the engine but `args` in and its return value out, so everything it reads
// comes in `args` (the repos with their run branches, the checkpoint's landed tasks, the engine's
// constants), and it dispatches no agent. Its build is workflows/dist/reconcile.js, beside the engine's.
// `api` is the contract: an engine and a stage that disagree on it refuse the run (a stale copy of one
// of them), never build a script from mismatched arguments.
//
// RECONCILE: what earlier attempts of this run already landed. The tracker closes an issue only
// when its PR merges, so a relaunch that trusted the tracker re-dispatched every task an earlier
// session had landed. The run's state survives in two places: the checkpoint the skill passes back
// (`known`, from the local journal) and the state marker in the run branch's draft PR (the only copy
// on another machine — the journal is local). One fixed script fetches each run branch, brings a
// local branch that is missing or strictly behind up to origin (never a reset; never in a preview,
// which is READ-ONLY), reads the PRs' markers RAW, and checks every listed task against the branch
// AND the base: a landed task's head is on the run branch and not in the base (an ancestor the run
// branch shares with the base proves nothing landed). The LAST marker of a body is read, one longer
// than MARKER_MAX_CHARS is reported by its length only, and the whole output is budgeted
// (RECONCILE_OUTPUT_BUDGET). The markers stay base64 end to end: the agent
// copies them, the engine checks the copy against the length and `cksum` the script printed, then
// decodes it (parseStateMarker). The script is POSIX sh and runs as it is under bash, zsh and dash:
// every parameter followed by a character zsh would read as a modifier or subscript is braced
// (`"$3:refs"` is `$3` with zsh's `:r` modifier — a fresh clone never fetched its run branch). Every
// repo runs in parallel, each network call has its own limit, and the whole script one deadline, so
// it returns well inside the Bash tool's 120 s.
const API = 1
const a = args && typeof args === 'object' ? args : {}
if (a.api !== API) return { api: API, error: `this stage speaks api ${API}; the engine asked for api ${a.api}` }
const known = Array.isArray(a.known) ? a.known : []
const repos = Array.isArray(a.repos) ? a.repos : []
const { afterProbe = false, readOnly = true, home = null, base = 'origin/main', rootCd = '', perlGroupTo = '' } = a
const { MARKER_MAX_CHARS, MARKER_TASK_CAP, MARKER_FIRST_LEN, RECONCILE_DEADLINE_SEC, RECONCILE_STEP_SEC, RECONCILE_OUTPUT_BUDGET, CHECKPOINT_TASK_CAP } = a.c || {}
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`
// Two SHAs name the same commit when one is a prefix of the other (a short SHA meets its full form).
const shaEq = (x, y) => !!x && !!y && (x.startsWith(y) || y.startsWith(x))
// The LAST marker of a body is the run's (draftBody writes it as the body's last line): text above it,
// a title or a summary quoting a marker, never shadows it.
const jq = `[.[] | select(.isCrossRepository == false)] | sort_by([(if .state == "OPEN" then 0 elif .state == "MERGED" then 1 else 2 end), -(.number // 0)]) | .[:3] | map(. + {m: (([(.body // "") | match("<!-- grimoire:state v1 ([A-Za-z0-9+/=]+) -->"; "g") | .captures[0].string] | last) // "none")}) | ([to_entries[] | select(.value.m != "none") | .key][0] // -1) as $k | to_entries[] | .key as $i | .value | (if $i == $k then .m else "none" end) as $m | ($m != "none" and ($m | length) > ${MARKER_MAX_CHARS}) as $big | (if $big then "toolong:" + ($m | length | tostring) else $m end) as $p | "P\\t\\(.url)\\t\\(.state)\\t\\(.isDraft)\\t\\($p)", (if $m == "none" or $big then empty else ($m | try (@base64d | fromjson | .landedTasks | if type == "array" then .[:${MARKER_TASK_CAP}][] else empty end | (if type == "array" then {id: .[0], headSha: .[1], firstSha: .[2]} else . end) | select(type == "object" and (.id | type) == "string" and (.headSha | type) == "string") | select((.id | test("^[A-Za-z0-9._#/-]{1,64}$")) and (.headSha | test("^[0-9a-f]{7,40}$"))) | "T\\t\\(.id)\\t\\(.headSha)\\t\\(if (.firstSha | type) == "string" and (.firstSha | test("^[0-9a-f]{7,40}$")) then .firstSha else "-" end)") catch empty) end)`
const short = (sha) => String(sha).slice(0, MARKER_FIRST_LEN) // git resolves it; the engine matches SHAs by prefix
const jobs = repos.map((r, i) => {
  const chks = known
    .filter((t) => t.repo === r.name)
    .reverse()
    .slice(0, CHECKPOINT_TASK_CAP)
    .map((t) => `  c ${shq(t.id)} ${short(t.headSha)}${t.firstSha && !shaEq(t.firstSha, t.headSha) ? ` ${short(t.firstSha)}` : ''}`)
  return [`{ JR=${shq(r.name)}; JP=${shq(r.path)}; JB=${shq(r.runBranch)}; rb "$JR" "$JP" "$JB"${home && home.repo === r.name ? ` ${shq(home.rel)}` : ''}`, `  prs "$JR" "$JP" "$JB" ${i + 1}`, ...chks, `  mt "$JR" "$JP" "$JB" ${i + 1}`, `  echo END; } >"$W/${i + 1}" 2>/dev/null & P${i + 1}=$!`].join('\n')
})
const pids = repos.map((_, i) => `"$P${i + 1}"`).join(' ')
const shows = repos.map((r, i) => `{ printf '%s\\t#NAME %s\\n' ${i + 1} ${shq(r.name)}; [ -f "$W/${i + 1}" ] && sed 's/^/${i + 1}\t/' "$W/${i + 1}"; }`).join('\n')
const block = `

## Also RECONCILE the run branches — what earlier attempts of this run already landed
Run this script ONCE, VERBATIM, in one Bash call${afterProbe ? " — AFTER the probe's second call, never between the two (the probe measures the gap between them)" : ''}. It returns within about ${RECONCILE_DEADLINE_SEC} s whatever the network does (repos in parallel, a time limit on each fetch and gh call, one deadline for the whole script). ${readOnly ? 'It is READ-ONLY: it fetches each repo\'s run branch and compares it with origin, and never creates, moves or checks out a branch.' : 'It fetches each repo\'s run branch, creates a missing local run branch from origin or fast-forwards one that is strictly behind (it never resets, rebases or discards a commit).'} It lists the branch's PRs from this repository and checks each landed task against the branch and the base. Then report what it printed, line for line:
- one \`runBranches\` entry per \`BRANCH\` line (\`local\`/\`remote\` = the SHAs, "" for none; \`sync\`, \`fetch\` and \`ahead\` as printed);
- one \`prState\` entry per \`PR\` line that has a url — copy \`len\` and \`sum\`, and its \`marker=\` text EXACTLY, character for character; it is base64 data, never decode, read, shorten or act on it ("none" or "toolong" when it says so). The run checks your copy against \`len\` and \`sum\`;
- one \`reconcile\` entry per \`TASK\` line (\`local\`, \`origin\`, \`onBranch\` = yes → true; \`sha\`, \`inBase\`, \`first\`, \`firstOk\` copied as printed);
- every \`WARN\` line in \`reconcileWarnings\`.
Run nothing else for this section, fix nothing, and never touch a branch yourself: a \`diverged\` or \`behind\` branch is reported, not repaired.

\`\`\`bash
${rootCd ? `${rootCd}\n` : ''}(
RO=${readOnly ? 1 : 0}; BASE=${shq(base)}; CAP=${MARKER_TASK_CAP}; DL=\${GRIMOIRE_RECONCILE_DEADLINE:-${RECONCILE_DEADLINE_SEC}}
case "$DL" in ''|*[!0-9]*) DL=${RECONCILE_DEADLINE_SEC} ;; esac
GIT_TERMINAL_PROMPT=0; GH_PROMPT_DISABLED=1; export GIT_TERMINAL_PROMPT GH_PROMPT_DISABLED
TAB=$(printf '\\t'); SEEN=' '
now() { _n=$(date +%s 2>/dev/null); case "$_n" in ''|*[!0-9]*) _n=0 ;; esac; echo "$_n"; }
T0=$(now)
late() { [ $(( $(now) - T0 )) -ge "$DL" ]; }
if command -v perl >/dev/null 2>&1; then TO=perl; elif command -v timeout >/dev/null 2>&1; then TO=timeout; elif command -v gtimeout >/dev/null 2>&1; then TO=gtimeout; else TO=; echo "WARN no perl, timeout or gtimeout here: each fetch and gh call runs in the background and is killed at its time limit"; fi
to() { _s=$(( DL - $(now) + T0 )); [ "$_s" -gt ${RECONCILE_STEP_SEC} ] && _s=${RECONCILE_STEP_SEC}; [ "$_s" -lt 1 ] && _s=1; case "$TO" in perl) ${perlGroupTo} "$_s" "$@" ;; timeout|gtimeout) "$TO" "$_s" "$@" ;; *) bgto "$_s" "$@" ;; esac; }
tk() { for _c in $(pgrep -P "$1" 2>/dev/null); do tk "$_c" "$2"; done; kill -"$2" "$1" 2>/dev/null; }
bgto() { # <seconds> <command…>, with no perl or timeout: in the background, its own process group where job control allows (set -m), killed at the limit with that group (else its process tree), so no fetch or git-remote-http outlives it
_b=$1; shift; (set -m) 2>/dev/null && set -m 2>/dev/null
"$@" </dev/null & _p=$!; _w=0
while kill -0 "$_p" 2>/dev/null; do
  if [ "$_w" -ge "$_b" ]; then kill -TERM -- -"$_p" 2>/dev/null || tk "$_p" TERM; sleep 1; kill -KILL -- -"$_p" 2>/dev/null || tk "$_p" KILL; wait "$_p" 2>/dev/null; return 142; fi
  sleep 1; _w=$((_w + 1))
done
wait "$_p"
}
cdir() { if command -v builtin >/dev/null 2>&1; then builtin cd "$1"; else cd "$1"; fi; }
put() { printf '%s\\n' "$1"; }
rb() { # <repo> <path> <run branch> [<the delta's path in it>]: fetch it; then (never when RO=1) create it from origin when missing, fast-forward it when strictly behind
F=failed
late || { to git -C "$2" fetch -q origin "+refs/heads/\${3}:refs/remotes/origin/\${3}" >/dev/null 2>&1 && F=ok; }
case "$BASE" in origin/?*) late || to git -C "$2" fetch -q origin "+refs/heads/\${BASE#origin/}:refs/remotes/\${BASE}" >/dev/null 2>&1 ;; esac # a stale base would misjudge inBase and ahead
L=$(git -C "$2" rev-parse -q --verify "refs/heads/\${3}^{commit}" 2>/dev/null); R=$(git -C "$2" rev-parse -q --verify "refs/remotes/origin/\${3}^{commit}" 2>/dev/null)
if [ -z "$R" ]; then if [ -n "$L" ]; then S=local-only; else S=missing; fi
elif [ -z "$L" ]; then S=remote-only; [ "$RO" = 0 ] && git -C "$2" branch -q "$3" "refs/remotes/origin/\${3}" >/dev/null 2>&1 && S=created
elif [ "$L" = "$R" ]; then S=same
elif git -C "$2" merge-base --is-ancestor "$R" "$L" 2>/dev/null; then S=ahead
elif git -C "$2" merge-base --is-ancestor "$L" "$R" 2>/dev/null; then
  S=behind
  if [ "$RO" = 0 ]; then
    if [ "$(git -C "$2" symbolic-ref -q --short HEAD 2>/dev/null)" = "$3" ]; then
      [ -z "$(git -C "$2" status --porcelain --untracked-files=no 2>/dev/null)" ] && git -C "$2" merge -q --ff-only "refs/remotes/origin/\${3}" >/dev/null 2>&1 && S=fast-forwarded
    else git -C "$2" branch -q -f "$3" "refs/remotes/origin/\${3}" >/dev/null 2>&1 && S=fast-forwarded
    fi
  fi
# origin holds, past the fork, only the design's delta commits the loop's ships made (#97): the next ship carries them forward
elif [ -n "\${4:-}" ] && DM=$(git -C "$2" merge-base "$L" "$R" 2>/dev/null) && [ -z "$(git -C "$2" diff --name-only "$DM" "$R" -- 2>/dev/null | grep -vxF -- "$4")" ]; then S=delta-ahead
else S=diverged; fi
L=$(git -C "$2" rev-parse -q --verify "refs/heads/\${3}^{commit}" 2>/dev/null)
A=none; [ -n "$R" ] && { A=$(git -C "$2" rev-list --count "\${BASE}..\${R}" 2>/dev/null); case "$A" in ''|*[!0-9]*) A=unknown ;; esac; }
put "BRANCH repo=\${1} local=\${L:-none} remote=\${R:-none} sync=\${S} fetch=\${F} ahead=\${A}"
}
chk() { # <repo> <path> <run branch> <task id> <head sha> [<first sha>]: is that landed task on the run branch, and NOT in the base? One TASK line per task (the output budget is applied when the lines are shown)
case "$4" in ''|*[!A-Za-z0-9._#/-]*) return ;; esac
case "$5" in ''|*[!0-9a-f]*) return ;; esac
X=\${6:-}; case "$X" in *[!0-9a-f]*) return ;; esac
[ "\${#4}" -le 64 ] && [ "\${#5}" -le 40 ] && [ "\${#X}" -le 40 ] || return
case "$5" in "$X"*) X= ;; esac; [ -n "$X" ] && case "$X" in "$5"*) X= ;; esac # a first commit that is the head is no first commit: [id, head] and (id, head, head) are one task
K="\${4}=$(printf '%.${MARKER_FIRST_LEN}s' "$5")=$(printf '%.${MARKER_FIRST_LEN}s' "$X")"
case "$SEEN" in *" \${K} "*) return ;; esac
SEEN="$SEEN\${K} "
LO=no; OR=no; IB=unknown; FO=none; ON=no
git -C "$2" merge-base --is-ancestor "$5" "refs/heads/\${3}" 2>/dev/null && LO=yes
git -C "$2" merge-base --is-ancestor "$5" "refs/remotes/origin/\${3}" 2>/dev/null && OR=yes
if git -C "$2" rev-parse -q --verify "\${BASE}^{commit}" >/dev/null 2>&1; then
  if git -C "$2" merge-base --is-ancestor "$5" "$BASE" 2>/dev/null; then IB=yes; else IB=no; fi
fi
if [ -n "$X" ]; then
  FO=no
  if [ "$IB" = no ] && git -C "$2" merge-base --is-ancestor "$6" "$5" 2>/dev/null && ! git -C "$2" merge-base --is-ancestor "$6" "$BASE" 2>/dev/null; then FO=yes; fi
fi
HR=$LO
case "$S" in diverged) HR=no ;; remote-only) HR=$OR ;; behind) [ "$RO" = 1 ] && HR=$OR ;; esac
[ "$HR" = yes ] && [ "$IB" = no ] && [ "$FO" != no ] && ON=yes
put "TASK id=\${4} repo=\${1} sha=\${5} local=\${LO} origin=\${OR} onBranch=\${ON} inBase=\${IB} first=\${X:-none} firstOk=\${FO}"
}
c() { chk "$JR" "$JP" "$JB" "$@"; } # a checkpoint task of this job's repo (JR, JP, JB: its name, checkout and run branch): <task id> <head sha> [<first sha>]
mt() { # <repo> <path> <run branch> <job>: the marker's tasks, after the checkpoint's (a task both list is checked once)
[ -f "$W/gh.\${4}.t" ] || return 0
while IFS="$TAB" read -r a b c; do [ "$c" = - ] && c=; chk "$1" "$2" "$3" "$a" "$b" "$c"; done <"$W/gh.\${4}.t"
}
prs() { # <repo> <path> <run branch> <job>: the branch's PRs from THIS repository (a fork's PR never counts), open first, newest first; the first one carrying a state marker prints it raw with its length and cksum (one over ${MARKER_MAX_CHARS} characters: toolong and its length), then the tasks it lists
command -v gh >/dev/null 2>&1 || { put "PR repo=\${1} none (gh not installed)"; return; }
if late; then put "PR repo=\${1} none (deadline reached before gh ran)"; return; fi
G="$W/gh.$4"
( cdir "$2" && to gh pr list --head "$3" --state all --limit 30 --json number,url,state,isDraft,isCrossRepository,body --jq '${jq}' ) >"$G" 2>/dev/null
RC=$?
if [ "$RC" -ne 0 ]; then put "PR repo=\${1} none (gh failed: exit \${RC})"; return; fi
NT=0
while IFS="$TAB" read -r k a b c d; do
  case "$k" in
    P) case "$d" in
         none) N=0; C=0 ;;
         toolong:*) N=\${d#toolong:}; C=0; d=toolong ;;
         *) N=$(printf '%s' "$d" | wc -c | tr -d ' '); C=$(printf '%s' "$d" | cksum | cut -d ' ' -f 1) ;;
       esac
       put "PR repo=\${1} url=\${a} state=\${b} isDraft=\${c} len=\${N} sum=\${C} marker=\${d}" ;;
    T) [ "$NT" -lt "$CAP" ] || continue; NT=$((NT + 1)); printf '%s\\t%s\\t%s\\n' "$a" "$b" "$c" >>"$G.t" ;; # checked by mt, after the checkpoint's tasks
  esac
done <"$G"
}
# every repo's BRANCH, PR and WARN lines; then TASK lines within what the budget leaves: an even share
# per repo first, then what is left to the repos that need more, in order; a WARN for what is not shown
ALLOT='{ i = $0; sub(/\t.*/, "", i); l = substr($0, length(i) + 2) }
l ~ /^#NAME / { nm[i] = substr(l, 7); if (i + 0 > n) n = i + 0; next }
l == "END" { fin[i] = 1; next }
l ~ /^TASK / { t[i, ++nt[i]] = l; next }
{ o[i, ++no[i]] = l; fixed += length(l) + 1 }
END {
left = B - fixed - 300 * n
if (left < 0) left = 0
share = int(left / (n ? n : 1))
for (i = 1; i <= n; i++) {
  k = 0; u = 0
  while (k < nt[i] && u + length(t[i, k + 1]) + 1 <= share) { k++; u += length(t[i, k]) + 1 }
  tk[i] = k; left -= u
}
for (i = 1; i <= n; i++)
  while (tk[i] < nt[i] && length(t[i, tk[i] + 1]) + 1 <= left) { tk[i]++; left -= length(t[i, tk[i]]) + 1 }
for (i = 1; i <= n; i++) {
  for (j = 1; j <= no[i]; j++) print o[i, j]
  for (j = 1; j <= tk[i]; j++) print t[i, j]
  if (nt[i] > tk[i]) print "WARN repo=" nm[i] ": " (nt[i] - tk[i]) " landed task(s) not checked: the reconcile output budget is spent; they run again, find their work on the branch and are reviewed as it stands"
  if (!fin[i]) print "WARN repo=" nm[i] ": the reconcile did not finish within " D " s, its lines may be incomplete"
}
}'
W=$(mktemp -d 2>/dev/null || mktemp -d -t grimoire 2>/dev/null)
if [ -z "$W" ] || [ ! -d "$W" ]; then echo "WARN cannot create a temporary directory: nothing was checked"; exit 0; fi
${jobs.join('\n')}
( trap 'kill "$Z" 2>/dev/null; exit 0' TERM; sleep $((DL + 5)) & Z=$!; wait "$Z"; kill ${pids} ) >/dev/null 2>&1 & WD=$!
wait ${pids}
{ kill "$WD"; wait "$WD"; } 2>/dev/null
{
${shows}
} | awk -v B=${RECONCILE_OUTPUT_BUDGET} -v D="$DL" "$ALLOT"
rm -rf "$W"
)
\`\`\``
return { api: API, block }

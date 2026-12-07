# Secrets in the run records — design

Roast of 6 December 2026, with the owner. Status: decisions settled, waiting on the owner's approval.

## The problem

The build loop's agents write free text: summaries, concerns, review findings, the reason a task failed. The loop stores that text as it is. An agent that quotes a failing command can paste a live credential into it, for example `curl -H 'Authorization: Bearer <key>'`.

Nothing in the loop looks for that today:

- `emit` only clips each string to 300 characters (`workflows/orchestrate-loop.js:3685`).
- `scrubPaths` only rewrites checkout roots and `$HOME` (`orchestrate-loop.js:1180`).
- The one masker in the project, `mask` in `scripts/config-merge.mjs:159`, only prints config diffs. The loop does not use it.

So a credential an agent writes reaches:

| Record | Where it lives | Who reads it |
| --- | --- | --- |
| journal events | `.grimoire/runs/<runId>/events/` (local, gitignored) | `/grimoire:logs`, the reel's video out, crystallize |
| `landed.jsonl` | the run folder | the reel, the logs page |
| `run.json` | the run folder | resume, the manager briefing (its halt reason), the reel |
| `result.json` | the run folder, saved by the orchestrate skill from the engine's return value | the reel, the session |
| the run ledger | **pushed to the remote** on its own branch, `harness/run-<date>-<slug>` (`orchestrate-loop.js:900–935`) | crystallize, every later run's prompts (`priorLearnings`) |
| the draft PR body, the halt comment, the gate's PR description | the product repositories' pull requests | anyone who can read the PR |

The engine's own comment says the orchestrating repository is "public, sometimes" (`orchestrate-loop.js:1172`).

## Goals

- No credential an agent writes is stored or published by the loop.
- The owner learns when one was masked, so they can rotate it.
- Nothing that runs changes.

## Non-goals

- Rewriting a ledger branch or a PR that already holds a secret. That is the owner's, after rotating the key.
- Masking the session's own transcript or the engine's `log()` lines. The transcript already holds every agent's raw output.
- Finding a secret of a shape not listed (D4). A shape-based mask can miss one.
- Changing `scripts/config-merge.mjs` (a follow-up, D5).

## Decisions

**D1 — Mask everywhere the loop stores or publishes text** *(owner)*. The sinks:

- every string field of a journal event;
- `landed.jsonl`, `run.json` and the engine's return value (`result.json`);
- the ledger payload;
- the draft PR body, the halt comment, the note a failed push posts, and the data the gate pastes into the PR description;
- the delta entries a ship commits: an implementer's reason for a kept unplanned change is their `why` *(self-answered, found while building slice 3: the entry is committed and pushed)*.

Rejected: only what leaves the machine. Every local reader that publishes would then need its own mask: the reel's videos, the manager's shared post, crystallize's PR, and the prompts of later runs.

**D2 — Never mask anything that runs** *(owner)*. The mask sits at the record sinks only.

- Commands, scripts, the gate command, the config and the instructions in agents' prompts stay exactly as they are. No command runs with `«redacted»` in place of a credential.
- The journal chunk and the ledger travel inside their scripts as base64 data, decoded to a file (`journalPrompt`, `ledgerPrompt`). Masking the data never touches the commands around it.
- A reference is not a value: `--token $NPM_TOKEN` and `<file` are kept.
- *(Self-answered.)* The gate's prompt carries the landed summaries and the verifier's evidence for the gate to paste into the PR description. That part is published data, so it is masked. The gate command, its steps and its instructions are not.
- *(Self-answered, found while testing.)* The learning step's prompt carries the halt, the lessons, the questions and the gating findings for an agent that writes a PR. That data is masked the same way. Each value was counted when the run first met it, so nothing new is counted there.

**D3 — Count what is masked** *(owner)*. A masked credential means an agent read a live one.

- A `redacted` journal event: `{ where, count }`, with the task or repo when there is one. `where` names the record and the field: `settle.reason`, `result.review.findings.issue`, `pr.body`, `ledger.learnings.text`. It never carries the value or the masked text.
- A `redacted` total in `run.json`'s summary, the ledger and the return value.
- One line on the logs page and in the manager's run item: `2 credentials masked: settle reason of #12`.

**D4 — What counts as a credential** *(self-answered, measured)*.

- **Structural shapes, always masked:** URL credentials (`://user:pass@`), JWTs, Slack webhook paths, prefixed tokens (`sk`, `pk`, `rk`, `ghp`, `gho`, `ghs`, `ghu`, `ghr`, `github_pat`, `glpat`, `xox*`) with a digit in a run of 20+ characters, `AKIA`/`ASIA` keys, `AIza` and `ya29.` keys, and PEM private-key blocks.
- **Name-based pairs, masked when the value looks like a credential:** `Authorization:`, `bearer`, `--token` and `--password`-style flags, `token=` and `password:` pairs, cookies, and secret query parameters. The value must have 8 or more characters and a digit, and must not be a `$VAR` or `<file`.
- The shapes come from the three lists the project already holds: `config-merge.mjs` `MASKS`, sigma's `src/sigma/data/pii.ts`, and the economy facts' `TOKEN_VALUE` (`scripts/economy/facts/observe.mjs:425`).
- **Measured** on 25,379 secret-free lines of the project's docs, skills, briefs, personas, test fixtures and changelog, and on 12 fake credentials built at run time:

  | Mask | False positives | Fake credentials leaked |
  | --- | --- | --- |
  | `config-merge.mjs`'s, as it is | 8 | 2 (a PEM block, an `AIza` key) |
  | D4's | 2 (both real shapes quoted in docs: a URL credential, an example JWT) | 0 |

- Rejected: `config-merge`'s mask as it is. It masks prose like "Hard authorization: c…", and run records are full of review findings about auth code. It also misses two shapes.
- Rejected: entropy detection. The loop keys on SHAs, ids and base64 payloads; resume reads SHAs.
- Accepted risk: a password with no digit in a name pair escapes (`password: correcthorse`).

**D5 — The shapes live in the engine** *(self-answered)*. The engine imports nothing (the Workflow tool runs one file), so the list is a marked block in `orchestrate-loop.js`, like its policy block.

- A script that needs it later loads the block the way `scripts/policy-counterfactual.mjs` `loadRouter` loads the router.
- `config-merge.mjs` keeps its broad mask for config files, where a name says the value is secret. Follow-up, done in 0.77.1: it takes the structural shapes it lacked (PEM, `AIza`, `ya29.`, `glpat`) from the engine's block, which it reads with `loadCredentialShapes`.

**D6 — Mask before any cut** *(self-answered)*. A credential cut in two by `trim` or `clip` leaves a piece no shape matches.

- Each sink masks the text before it trims or clips it: `settleReason`, `fixIssues`, the other trimmed fields, emit's `clip`, the record builders.
- The mask applies to each string value, never to serialized JSON. Masked after `JSON.stringify`, a value pattern could swallow an escaped quote and break the JSON.
- Masking is idempotent: `«redacted»` matches no shape.

**D7 — Old ledgers are masked when read, never rewritten** *(self-answered)*. Ledgers already on the remote may hold a credential. The engine masks `priorLearnings` where it takes them in (`orchestrate-loop.js:5081`). So an old ledger's credential never reaches a new prompt or a new record. The branches themselves are the owner's (non-goals).

## Vertical slices

Smallest first.

1. **The journal masks credentials.** The shapes block and `maskText` in the engine. `emit` masks each string field before `clip`. `settleReason`, `fixIssues` and the other trimmed event fields mask before their trim. The `redacted` event. The logs page prints it. Test: a BLOCKED concern, a review finding and a halt reason, each carrying a fake credential built at run time, reach the journal masked, with their `redacted` events.
2. **The stored records mask credentials.** `landedTaskRecord` (summary, title), `runJsonFor` (learnings, the summary's halt reason) and the engine's return value, with the `redacted` total in `run.json`'s summary and the return value.
3. **What leaves the machine is masked.** The ledger payload, each string before serialization, with its `redacted` total. `draftBody`, `haltComment`, `pushFailedNote`, the publish data in `gatePrompt`, and the delta entries' `why`. `priorLearnings` at intake (D7).
4. **The readers show the count.** The manager's run item gets the line. The docs name the field and the event.

## Edge cases and failure modes

- **A credential across a cut:** masked first (D6).
- **A credential split across two fields or two events:** not caught. Accepted.
- **A PEM block whose end line was cut:** the shape masks to the end of the string.
- **Resume:** it keys on ids, SHAs and URLs. No D4 shape matches a 40-character hex SHA or a PR URL without credentials.
- **A run older than this change:** its local records stay as they are. `/grimoire:logs` reads them unmasked. The owner can delete them.
- **Cost:** about a dozen bounded regexes per stored string. The scans between a command and its flag are bounded, as in `config-merge.mjs`, so no input makes them quadratic.
- **A masked learning:** two learnings that differ only by a credential dedupe into one. That is right.

## Tests without literals

- Every fake credential is built at run time from pieces (`['gh', 'p_'].join('') + …`). The grimoire repository is public with secret scanning on.
- A test asserts the value is absent from every record, and that the `redacted` event names the field and never the value.
- Before a push, the diff is grepped for credential shapes.

## Questions the owner still owns

- A ledger branch or a PR that already holds a credential: rotate the key, then delete or edit it. The loop never rewrites them.
- Whether a password with no digit matters enough to mask every name pair, at the price of masking prose (D4's accepted risk).

## Sources consulted

- Docs lane (`codebase-scout`): `README.md:216–223`, `skills/logs/SKILL.md:24–75`, `workflows/README.md:449–459, 1944, 2019, 2184–2209`, `skills/crystallize/SKILL.md:24–26`, `skills/manager/SKILL.md`, the token-economy and manager-briefing specs, `CHANGELOG.md`.
- Code lane (`security-scout`): every free-text field of the journal, `landed.jsonl`, `run.json`, `result.json` and the ledger, with what each applies; where each record lives; its readers; the existing secret detection.
- Read to settle questions: `orchestrate-loop.js:900–935` (the ledger's push), `:1166–1192` (`scrubPaths`), `:3557–3600` (`settleReason`), `:3685–3693` (`emit`), `:5081` (`priorLearnings`), `:7040–7123` (the record builders); `scripts/config-merge.mjs:125–170`; `src/sigma/data/pii.ts:60–85`; `scripts/economy/facts/observe.mjs:418–426`; `scripts/build-engine.mjs` (the engine imports nothing).
- The code graph (`graph.mjs impact` on `mask`, `redact`, `isSecretKey`). `orchestrate-loop.js` is over the graph's size cap, so it was read as text.
- Measured: no run records exist on this machine (0 run folders, 0 `harness/run-*` branches on the remote). So no rate of real leaks could be measured. The false positives and the recall above were measured instead.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| What counts as a credential? | D4's shapes | the three existing lists; the measurement above |
| Can the engine share `config-merge.mjs`'s list? | No import: a block in the engine, loaded by scripts the `loadRouter` way | `scripts/build-engine.mjs`; `scripts/policy-counterfactual.mjs` |
| Mask the serialized ledger, as `scrubPaths` does? | No: each string value, before serialization | `config-merge.mjs`'s value pattern stops at a quote, not at a backslash |
| Mask before or after the cut? | Before | `trim` and `clip` cut at a fixed length |
| Is the gate's prompt "something that runs"? | Its commands are; the summaries it publishes are data | `gatePrompt`, `orchestrate-loop.js:1449` |
| Old ledgers? | Masked when read; never rewritten | `priorLearnings`, `orchestrate-loop.js:5081` |
| A drained run with nothing pending that masked a credential: in the manager? | Yes, under Do, its next step to rotate it: D3's purpose is that the owner learns | `scripts/manager.mjs` `runItems`, `placeRun` (slice 4) |
| And a run the owner closed, or one still running? | No: a close is the owner's word that it is done, and a live run is still writing | the review; `runItems` |
| Once per run, across a resumed run's sessions? | Yes: run.json's checkpoint keeps `redacted: {total, seen}`, `seen` a short key per value (FNV-1a hash and length), never the value. A PR's state marker is public: it carries none | the review; `credKey`, the checkpoint |
| The learning step's prompt in the return value: masked? | Its data, as it is built; the prompt itself is an instruction with a worktree command, kept (D2) | the review; `finalResult`, `crystallizePrompt` |
| A gating finding cut at 300 characters before it is masked? | Masked first (D6), like every other cut | the review; `noteGating` |
| A branch like `pk_migrate-users-table-2`, prose like "the cookie: sessions expire after 30 days"? | Kept: a prefixed token needs a random run of 16 or more letters and digits, a cookie's value is `name=value`. Re-measured: 2 false positives on 25,803 lines, both example credentials in docs; none of 12 fakes leaked | the review; the shapes block |
| Does masking break a reader? | No reader parses a reason's text; resume keys on ids and SHAs | the code lane's readers; `skills/orchestrate/SKILL.md:102–163` |

## Docs drift fixed

| Document | What it said | What the code does | Fixed |
| --- | --- | --- | --- |
| `README.md:223` | "The committed run ledger in `runs/` keeps the summary." | The ledger is pushed to the remote on its own branch, `harness/run-<date>-<slug>`, cut from the default branch (`orchestrate-loop.js:913–928`) | in this change |
| `skills/logs/SKILL.md:73` | "These are shared." | Same: shared means pushed to the remote, readable by anyone who can read the repository | in this change |
| `workflows/README.md:459` | `runsDir`: "where run ledgers are written" | Written on that branch, then pushed | in this change |

## Reach checked

The delta beside this spec, `docs/specs/2026-12-06-secrets-in-run-records.delta.json`, holds the reach. It has no data or architecture change.

- **Changed, slice 1:** `emit`, `settleReason`, `fixIssues` and the other trimmed event fields in `orchestrate-loop.js`; `scripts/render-logs.mjs` (the `redacted` event); `workflows/README.md` (the journal's section).
- **Changed, slice 2:** `landedTaskRecord`, `checkpointTaskRecord` (through it), `runJsonFor` and the engine's return value.
- **Changed, slice 3:** the ledger payload and `ledgerPrompt`'s data, `draftBody`, `haltComment`, `pushFailedNote`, `gatePrompt`'s and `crystallizePrompt`'s publish data, `landModel`'s delta entries, and `priorLearnings` at intake.
- **Changed, slice 4:** `scripts/manager.mjs` (its run item), `skills/manager/workitem.schema.json` and `skills/manager/SKILL.md` (its `masked` field, found while building); `scripts/render-logs.mjs` (the outcome's count, the scorecard, the runs table); `skills/logs/SKILL.md`.
- **Unaffected:**
  - `workflows/scripts/journal-writer.sh`: it decodes data it never reads.
  - `src/reel/facts-out.ts` and `run-folder.ts`, `skills/crystallize`, `scripts/harness-context.mjs`: they read records that are masked from now on.
  - The resume path in `skills/orchestrate/SKILL.md`: it keys on ids and SHAs.
  - The state marker (`stateFor`): it carries no agent text.
- **Out of scope:** `scripts/config-merge.mjs` (D5's follow-up); the session transcript and `log()` lines (non-goals).

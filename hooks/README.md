# Hooks

Nine hooks ship with the plugin (`hooks.json`). The economy hook runs on seven events.

All are silent unless they have something to say. All but the pick gate, and the guard's pick-file rule, fail open: a hook that breaks must never wedge a session. The pick gate and that rule fail closed, since a launch or a write they cannot check must wait for the owner's pick.

| Hook | Event · matcher | What it does |
| --- | --- | --- |
| `scripts/first-run.sh` | `SessionStart` | One line pointing at `/grimoire:setup` while the project has no `AGENTS.md` and no `memory/`. |
| `scripts/briefing.sh` → `scripts/manager.mjs headline` | `SessionStart` | One line from the latest manager briefing. See "The briefing headline" below. |
| `scripts/live-pointer.sh` | `SessionStart` | Writes the plugin's absolute root to `<project>/.grimoire/live/plugin-root`, so a live view drawn in Claude Code finds `scripts/live.mjs`. Silent. See "The live pointer" below. |
| `scripts/guard.sh` → `guard.mjs` | `PreToolUse` · `Bash\|Write\|Edit\|MultiEdit\|NotebookEdit\|mcp__.*` | Blocks a narrow set of irreversible actions, and MCP writes by the plugin's read-only agents, so an unattended loop cannot do them by mistake. |
| `scripts/pick-gate.sh` → `pick-gate.mjs` | `PreToolUse` · `Workflow` | The pick gate: refuses a build launched on a prototype's spec until the owner's pick names that spec's variant. No switch. See "The pick gate" below. |
| `scripts/pick-record.sh` → `pick-record.mjs` | `PostToolUse` · `AskUserQuestion` | The pick record: writes `docs/prototypes/<id>/pick.json` from the owner's answer to the factory pick question. See "The pick gate" below. |
| `scripts/reread.sh` → `reread.mjs` | `PreToolUse` · `Read` | The reread memo: a dispatched agent that reads the same range of a file again, unchanged since its last read, is told once to use the result it already has. See "The reread memo" below. |
| `scripts/economy.sh` → `economy.mjs` | `PostToolUse` · `PostToolUseFailure` · `SubagentStop` · `SessionStart` · `SessionEnd` · `UserPromptSubmit` · `Stop` | The stuck watch: folds each subagent call into `.grimoire/economy/turns/<agent_id>.json`, writes a judge request when the gate opens, and feeds each role's envelope from dispatches that ended green. Under shadow (the default) it records what it would redirect or block. Under `"loopGuard": "on"` it tells the agent, and watches the main session's turns too. Learned environment facts: folds each finished dispatch and session into its repos' facts, and gives a session started in a repo that repo's block. Answers `{}` except for that block. See "The stuck watch" and "Learned environment facts" below. |
| `scripts/graph-refresh.sh` | `SubagentStop` · async | Re-indexes the code graph after every subagent (an implementer's commit, an integrate merge), with the deterministic indexer, never a model: `tools/graph/graph.mjs refresh`. Runs in the background, so nothing waits on it. |

## The guard

The build loop runs agents unattended for hours. The guard is a seatbelt for the few actions that cannot be undone from a PR.

It reads the tool call Claude Code passes on stdin:

- **On a match**, it exits `2` with one line on stderr starting `grimoire guard:`. Claude Code skips the call and shows the line to the agent, which is told how to proceed.
- **Anything else** exits `0` with no output, and the normal permission flow applies.

**Bash**

- `git push` that targets a protected branch:
  - `origin main`, `HEAD:main`, `+main`, `x:refs/heads/main`, `:main`, `--delete main`, forced or not;
  - a bare `git push` / `git push origin HEAD` while the checkout is on a protected branch;
  - any `--mirror` or `--all`.

  Feature branches push freely, force included.
- `git branch -d/-D/--delete` of a protected branch, and `git worktree remove` of the checkout that holds one.
- Recursive `rm` (`-r`, `-R`, `--recursive`, with or without `-f`) of `/`, `~`, `$HOME`, `.`, `..`, `*`, the project's `.git`, the project directory or a parent of it, or any path outside the project. Paths inside the project (`node_modules`, `.worktrees/…`, `build/*`) and inside the temp directories (including the session scratchpad) are allowed.

Commands are split the way the shell would: `;`, `&&`, `||`, `|`, newlines, `$(…)`, backticks, `bash -c`, `eval`, `sudo`/`env`/`xargs` prefixes, `cd` before the command. Quoted text is data: `echo "git push origin main"` and a heredoc commit message that mentions `rm -rf /` are allowed.

**Write · Edit · MultiEdit · NotebookEdit**

- The project's `.claude/settings.json`, `.claude/settings.local.json`, `.claude/hooks/`, and every `guard.protectedPaths` entry. A root `hooks/` is left alone: many app layouts keep source code there. An agent that can edit its own permissions or the guard has no guard.
- The same paths in every linked git worktree of the project's repository (a loop lane under `.worktrees/`, a session worktree anywhere). A lane is judged as the project itself.
- `<memoryDir>/` when the writing subagent is a named roster agent: the plugin's scouts and `reviewer`, plus every `repos[].agent` in `grimoire.config.json` (and `guard.memoryDeniedAgents`).
  - Memory is written only by the `crystallize` step.
  - Claude Code sets `agent_type` on the hook input inside a subagent. But the loop dispatches `crystallize` as a generic subagent, and humans run it in the main session. So the rule names who may not write rather than who may.
  - The main session and generic subagents are never blocked.

**The pick file, from every tool**

- `docs/prototypes/<id>/pick.json` holds the owner's pick, and only the pick hook writes it. Write, Edit, MultiEdit and NotebookEdit are refused, and so is a Bash write: a redirection (`>`, `>>`, `&>`), `tee`, `cp`, `mv`, `ln`, `install`, `rsync`, `sed -i`, `perl -i`, `dd of=`, `touch`, `truncate`, `curl -o` and `wget -O`.
- The same file in every linked worktree, and through a symlink, is refused too.
- Every Bash command is parsed, so a name split by quotes (`"pick".json`, `pic""k.json`) is read whole.
- A path built at run time is refused when both hold:
  - its name could become `pick.json`: `$X.json`, `pick.$(…)`, `` `…` ``, `p*.json`, or a name that is only a variable;
  - its folder is a prototype folder, or reads `docs/prototypes/<id>`, with its literal start in the project or unknown (`$ROOT/docs/prototypes/$ID/`).
- A literal name passes, even in a folder built at run time: the prototype skill writes `docs/prototypes/$ID/a-design.md`.
- The project's roots are the pick hooks' own (`pick-roots.mjs`): `CLAUDE_PROJECT_DIR`, else `cwd`, and its repository's worktrees.
- Reading it, `git add` and a copy of it elsewhere pass.
- This rule runs before the config is read. `guard.enabled: false` does not lift it, and neither does `GRIMOIRE_GUARD_ALLOW=1`.
- It fails closed. An error of its own, on a call that mentions `prototypes` or `pick`, refuses the call. With no `node`, `guard.sh` refuses a call that mentions `docs/prototypes`, and lets every other call through.

**MCP tools (`mcp__<server>__<tool>`)**

- **A write by a read-only agent**: the subagent's `agent_type` (namespace stripped, so `grimoire:tracker-scout` is `tracker-scout`) is one of the plugin's scouts or `reviewer`, and the tool's first known verb is a write.
  - The scouts read trackers through whatever connector the session has. A plugin can't ship permission deny rules for tool ids it can't know, so read-only is enforced here.
  - The agent is told which verb decided, and to report the proposed write in its result. The main session applies writes.
- **The tool part** is what follows the last `__`, once trailing `_` are dropped. A server id can hold `_`, `-` and digits: `mcp__plugin_grimoire_graph__graph_search` is the tool `graph_search`, `mcp__055f8362-1877-48fa__save_issue` is `save_issue`, and so is `mcp__a__save_issue__`. Only its first 64 characters are read.
- **The tool part is read as words**, split on any character that is not a letter or digit (in practice `_` and `-`) and on camelCase boundaries, then lowercased: `createJiraIssue` is create, jira, issue. Walking them in order, the first word that is a known verb decides:
  - a read verb allows: `get`, `list`, `search`, `read`, `fetch`, `find`, `query`, `view`, `show`, `describe`, `count`, `aggregate`, `lookup`, `check`, `status`, `inspect`, `analyze`, `explain`, `export`, `download`;
  - a write verb denies: `save`, `create`, `update`, `delete`, `send`, `reply`, `share`, `submit`, `resolve`, `trash`, `label`, `respond`, `upsert`, `exec`, `run`, `pause`, `stop`, `start`, `invalidate`, `sync` and the rest of `WRITE_VERBS` in `guard.mjs` (89 in all). `issue`, `verify` and `test` are left out on purpose: they read as nouns or reads too often.
  - So `slack_send_message` is a write (`slack` is no verb, `send` is), `list_task_runs` a read (`list` comes first), and a name with no known verb (`graph_index`) passes. Only whole words count: `saved`, `forwarding` and `labels` are not verbs.
- **Never blocked by this rule**: the implementers (`migration-engineer`, `test-engineer`), generic subagents and the main session. Nor is a project's own agent that `grimoire.config.json` names in `repos[].agent` or `specialists[].agent`, even one that shares a plugin agent's bare name. An `agent_type` of `reviewer` (no namespace) is the project's and passes, while `grimoire:reviewer` is the plugin's and stays bound.

## Configuration

An optional `guard` object in `grimoire.config.json`, at the project root (`$CLAUDE_PROJECT_DIR`, else the hook input's `cwd`). In a linked worktree with no config of its own, it is the main checkout's. A worktree's own file is layered over it (`scripts/project-config.mjs`), so protections set on main hold in every worktree:

```json
"guard": {
  "enabled": true,
  "protectedBranches": ["main", "master", "trunk", "develop", "release/*"],
  "protectedPaths": ["infra/secrets/", "Makefile"],
  "memoryDir": "memory",
  "memoryDeniedAgents": []
}
```

- `protectedBranches` replaces the default list shown above (`*` matches anything, `/` included). The top-level `baseBranch`, minus `origin/`, is always added.
- `protectedPaths` are relative to the project root. A trailing `/` marks a directory, and a plain entry also covers anything beneath it.
- `memoryDir` falls back to the top-level `memoryDir`, then `memory`.
- `enabled: false` turns the guard off, all but the pick-file rule. A missing or malformed config means the defaults: the guard never fails closed on its own bugs, except in the pick-file rule.

## Overriding

- **Branch and `rm` rules**: run the command yourself outside the agent, or change `guard.protectedBranches`.
- **Path and memory rules**: make the edit yourself, or start the session with `GRIMOIRE_GUARD_ALLOW=1` in its environment.
- **MCP rule**: let the main session make the write from the scout's report, or start the session with `GRIMOIRE_GUARD_ALLOW=1`.
- **Pick-file rule**: none. Ask the factory pick question again, or let the owner edit the file outside the agent.

## Limits

A seatbelt, not a sandbox. It sees one tool call at a time and pattern-matches what a well-meaning agent does by mistake. It does not stop a determined one.

Not covered:

- writes to protected files through Bash (`sed -i`, `>`, `cp`), except to `pick.json`;
- a write to `pick.json` by an interpreter's own code (`node -e`, `python -c`);
- a write to `pick.json` through a variable that holds its whole folder (`$DIR/pick.json`), or through a folder outside `docs/prototypes/<id>` in the command's text;
- `git clean`, `find -delete`;
- `rm` targets built from variables or read from stdin (`rm -rf "$DIR"`, `xargs rm -rf` are allowed because they cannot be judged);
- symlinks that point outside the project;
- pushes through aliases or scripts;
- memory writes inside a worktree of the orchestrating repo.

The MCP rule reads verbs, a heuristic:

- A write whose verb is not on the list still passes: `issue_cert`, `verify_project_domain`, `test_drain`, and `push_files` and `fork_repository`, since `push` and `fork` are not on it.
- So does one whose first known verb is a read (`rerequest_check`).
- A read whose first known verb is a write is refused (`comment_count`, `verify_upload`, `resolve-library-id`, `execute_sql`, `run_query`).
- A tool name that itself holds `__` is judged by its last part.

It binds only the plugin's read-only agents, by the `agent_type` Claude Code sets inside a subagent. The main session is not restricted, and a scout's write through Bash (`gh`, `curl`) is not seen.

Without `node` on `PATH` the wrapper exits `0` and nothing is guarded. Branch protection on the remote remains the real control; this only keeps the loop from needing it.

## The briefing headline

At `SessionStart`, `briefing.sh` (through `scripts/manager.mjs headline`) prints one line from the latest manager briefing (`.grimoire/manager/latest.md`, the main checkout's in a linked worktree). The line holds:

- urgent and ready-for-AI counts;
- new items;
- its age;
- the page, when `briefing.html` exists;
- the sources not checked, when it is partial;
- "stale", once the next briefing is more than 15 minutes overdue by `manager.schedule` (24 h without one; a week for a cron restricted to some days other than weekdays; a weekdays schedule skips the weekend).

It reads files only, and never runs a briefing. Ids and counts only, never ticket text. Silent with no briefing or a corrupt one.

## The live pointer

A live view drawn in Claude Code (a pane, a status line) runs `node <plugin root>/scripts/live.mjs --root <project>` every few seconds. It gets a one-line JSON snapshot of the run in progress, the briefing and the stuck watch (README, "Live snapshot").

The view knows the project, not where the plugin is installed. So at every `SessionStart`, `live-pointer.sh` writes the plugin's absolute root (`$CLAUDE_PLUGIN_ROOT`, resolved), one line, to `<project>/.grimoire/live/plugin-root` (`$CLAUDE_PROJECT_DIR`, else the cwd).

- **Only in a project grimoire already writes to**: its `.grimoire/` exists (a run, a briefing, a graph). It creates `.grimoire/live/` there when it is missing. It writes nothing when it cannot, when the project is `/` or `$HOME`, or when the project is the plugin folder or inside it.
- **In a linked git worktree**, the main checkout's `.grimoire/` counts too, since grimoire keeps its state there. The main checkout is found from files, as `scripts/project-config.mjs` finds it, with no git process. The pointer still goes in the worktree's own `.grimoire/live/`, created there, because a view reads the one under its cwd.
- **The file is rewritten only when the path changed**, whole (a temp file renamed), so a view never reads half a path.
- **Silent**, timeout 5 s, and it fails open: any error is exit 0 with no output.

## The stuck watch

A dispatched agent can loop: the same failing test, edit after edit, until its time limit.

The economy hook watches each subagent's calls (the hook input's `agent_id`; the main session's only under `on`, below). It folds them into that agent's state, `.grimoire/economy/turns/<agent_id>.json`, in the project's main checkout, so worktree lanes share it. The fold and the rules are ported from microsoft/TokenEconomizer (commit `1deb887`, Apache-2.0, `scripts/economy/loopguard/`):

- **What it counts**:
  - edits per file, including edits made through the shell (`sed -i`, redirects into source files, inline Python, `git apply`);
  - error outputs, read from a command's stdout and stderr or a failure's error, never from a file a call read or wrote;
  - verification runs;
  - how often a failure repeats one seen before, by a signature of its first failure line with numbers and paths masked.

  A test run whose status a pipe or `||` replaced is judged by its runner's own summary line. rtk's prefix is stripped first.
- **The gate**: after 18 calls, a repeated failure or 8 error outputs.
  - It then writes `.grimoire/economy/judge/<agent_id>.request.json`, holding counts, commands and failure signatures, never file content.
  - The engine's `stuck-judge` dispatch (`workflows/briefs/stuck-judge.md`, while a writer has been in flight past `economy.judgeAfterMin`) rules on it, writes `<agent_id>.result.json` and deletes the request.
  - The verdict, for the current segment, is read on the agent's next call.
- **The free rule**: stuck (churn or scatter, sustained errors, repeated failures, after 20 calls) and past 2.5 times the role's envelope (the backstop): a stuck verdict with no judge. Short of the backstop, a stuck segment is the judge's to rule on.
  - The envelope is the 90th percentile of the role's dispatches that ended green, times 1.25, after 5 of them, per repo and agent type, in `envelope.json`. Until then the free rule is inert for that role.
  - `node scripts/economy/replay.mjs` runs the fold and rules over recorded runs, to see what they would flag. It also counts the envelope tier, where the judge would be asked.
- **What it does**: the first stuck verdict redirects and starts a fresh segment (the agent's fair window to recover). A later one blocks.
  - Under `"loopGuard": "shadow"` (the default in this release), both are only recorded, as `would-redirect` and `would-block` in the state's `events`.
  - Under `"on"`, the agent is told, as `additionalContext` answered under the event name the call came in on (`PostToolUse` or `PostToolUseFailure`), which reaches the subagent's own context:
    1. **The redirect**: the judge's `redirect` text, else the template (the agent's own repeated actions mirrored back, asking for a materially different hypothesis, never to stop).
    2. **Then the block**: one line telling it to stop and return BLOCKED, its summary starting `STUCK WATCH <agent_id>:`, with what it tried and the reason. The hook writes the watch's record, `judge/<agent_id>.blocked.json` (the reason and the digest). The loop routes that BLOCKED to its resolve rung, whose scout reads the record. An answer re-dispatches the implementer; none leaves the task to the replanner.

    Each step drops the agent's pending judge request, so no judge rules on an ended segment. A judge's text reaches the agent as one line, without backticks or control characters.
- **The main session, under `on` only**: one turn per prompt, `turns/main-<session_id>.json`, dropped at `UserPromptSubmit` (an interrupted turn never ended green) and closed at `Stop`. `Stop` feeds the `<repo>/main` envelope from a turn that ended green.
  - Free rule only, no judge: no engine is there to dispatch one, and a person is there to press Esc.
  - It gives one redirect line as `additionalContext`, then a `systemMessage` to the person.
- **Latency**:
  - The wrapper answers the main session's calls, prompts and stops without starting `node`, unless `grimoire.config.json` sets `"loopGuard": "on"` (a `grep`; in a linked worktree the main checkout's config too).
  - A dispatched agent's call costs about 50–60 ms, almost all of it `node`'s startup. The handler's own work is about 0.3 ms (the test's median must stay under 30 ms).
  - No model, no git, no transcript read on a call. The config is read once per agent.
  - One agent's parallel calls fold one at a time, under a per-agent lock.
- **Failing open**: every failure answers `{}` and adds a line to `.grimoire/economy/errors.log` (a malformed input's position only, never its text). Without `node` the wrapper answers `{}`.
  - `GRIMOIRE_ECONOMY=0` turns it off; so does `"economy": {"loopGuard": "off"}` in `grimoire.config.json`.
  - `economy.loopGuardThresholds` pins any threshold (`min_turns`, `gate_min_turns`, `error_outputs`, `backstop_mult`, ...).
  - The envelope is written under a lock. A busy lock drops the sample.
- **Retention**: stopped agents' states, judge requests, verdicts and block records, and a main-session turn that never reached `Stop`, are kept a week.

## Learned environment facts

Agents keep rediscovering the same things about a repository's environment. The bare `python` has no `pytest`, but the project's own interpreter does. A host is unreachable. `git tag` always comes back empty.

The economy hook learns these from finished work, with no model, through microsoft/TokenEconomizer's micro-skill families (commit `1deb887`, Apache-2.0, `scripts/economy/facts/`):

- **What it learns**:
  - a failing command form followed by a working one (form repair);
  - a test label that loads only once rewritten (arg repair);
  - an environment variable a later run sets (env value);
  - a host every fetch to fails (boundary);
  - a VCS probe that always comes back empty (empty probe).

  rtk's prefix is stripped first.
- **When**: at `SubagentStop` (the agent's transcript) and `SessionEnd` (the session's).
  - Each dispatch or session is folded once (`facts/folded.json`).
  - It goes into the store of each repo its calls ran in: `.grimoire/economy/facts/<repo>.json`, matched from each call's working directory against `repos[].path`, a git worktree of a repo counting as that repo.
  - The fold runs under a lock. A busy lock skips a dispatch's fold until its next stop. A session's is skipped for good, and its shown ids are kept a week.
- **Never a secret**: a URL's credentials never reach a host. An environment variable's value is kept only when both hold:
  - its name does not read like a secret (`KEY`, `TOKEN`, `PASS`, `URL`, `DSN`, ...);
  - the value is a short plain word or path that does not look like a token (a known prefix such as `ghp_`, `sk_` or `AKIA`, or a long run of letters and digits).

  Otherwise the fact names the variable alone.
- **How a fact lives**:
  - active after three confirmations;
  - retired on contradiction;
  - shown only while the failure it prevents keeps occurring, or keeps being prevented, in at least 40 % of the work that exercises it, over at least four. A prevented failure still counts as fired.
- **Where it shows**:
  - **In a session**: at `SessionStart` (`startup`, `clear`, `compact`; never `resume`, which replays the session's own bytes), a session whose directory is inside a repo gets that repo's block as `additionalContext`: at most 4 facts and about 600 characters.
  - **In the loop**: the loop pastes it into each implementer, fix and gate brief of that repo, read once per run. The marker beside it lets this hook count a failure the block prevented in a loop dispatch as fired, as it does for a session.
  - **In the logs**: `render-logs.mjs summary` lists the facts active for at least 10 folds (`learnedFacts`), which `crystallize` may propose as memory entries.
- **Turning it off**: `"economy": {"facts": "off"}` learns and shows nothing, in sessions and in the loop's briefs alike.
- **Caps**: a fact's history keeps its last 50 folds, and each of its count tables its 20 most frequent entries.

## The pick gate

The factory shows the owner two prototypes, A and B, then asks for a pick. A build on a prototype's spec must wait for that pick. Two hooks hold it, with no config key and no environment variable to turn them off. Their five files, the wrappers and `pick-roots.mjs` included, are in the harness manifest's `SURFACE`, so CI sees any edit to them.

The guard's pick rule and both hooks take the project's roots from one function (`pick-roots.mjs`): `CLAUDE_PROJECT_DIR` when it is absolute, else the payload's `cwd`, plus the git worktrees of its repository. A pick counts only in `<root>/docs/prototypes/<id>`, the folder the guard protects.

**The record** (`pick-record.mjs`, `PostToolUse` on `AskUserQuestion`):

- It acts on a question whose header is `Factory pick` and whose text names `docs/prototypes/<id>`. Every other question passes in silence; the wrapper does not even start `node`.
- It reads the answer from `tool_response.answers["<question text>"]`:
  - an offered label, `A`, `B` or `Neither`, in any case;
  - or a typed answer that starts with one, then a separator and notes: `Neither: too slow on mobile`.
- Notes also come from `tool_response.annotations["<question text>"].notes`.
- It writes `{ "schema": 1, "prototype", "pick": "a" | "b" | "neither", "notes", "at", "via": "AskUserQuestion" }`, atomically, over any earlier pick.
- An absolute folder in the question's text counts only inside the project, and only as `<root>/docs/prototypes/<id>`.
- A factory pick it cannot read writes nothing and exits 2 with one `grimoire pick: no pick recorded:` line. That covers a missing answer, an answer that is no offered pick, a multi-select question, and a folder that is missing or outside the project. The session sees the line and asks again.

**The gate** (`pick-gate.mjs`, `PreToolUse` on `Workflow`):

- It reads `tool_input.args.specPath`, as orchestrate launches `Workflow({ scriptPath, args })`.
- A spec is prototype-born when it sits in `docs/prototypes/<id>/`, or carries the marker `<!-- grimoire:prototype <id> <a|b> -->`. Its variant is the marker's, else its name (`a-design.md`, `b-design.md`).
- A prototype-born spec needs `docs/prototypes/<id>/pick.json` with `prototype` equal to `<id>` and `pick` equal to its variant. Otherwise it exits 2 with one `grimoire pick gate:` line that names the missing pick.
- The id must be a folder name: letters, digits, `.`, `_` and `-`, never `.` or `..`. A marker that names another id than the spec's own folder is refused.
- It reads the pick only in `<root>/docs/prototypes/<id>`. An `args.root` outside the project is ignored.
- Any other spec, and a launch with no `specPath`, passes at once.
- It fails closed. These are refused:
  - a prototype-born spec whose variant, folder or pick cannot be read;
  - a prototype-born spec whose id is no folder name, or whose folder is not `<root>/docs/prototypes/<id>`;
  - a broken marker;
  - a payload it cannot read that names a prototype;
  - with no `node`, or when `node` fails, a launch that names a spec.

**Limits.** A copy of a variant's spec with its marker stripped is not seen. Neither is a deliberate edit of the files or the hooks; CI's manifest check shows that one. A hook that outruns its timeout does not block, so the gate reads only small files.

The payload fixtures in `scripts/fixtures/pick-*.json` are provisional. They follow Claude Code's documented hook input until a real `Workflow` and `AskUserQuestion` payload is captured.

## The reread memo

In recorded runs, 13% of the reads of dispatched agents asked again for a range the same agent had already read, unchanged since. Each one puts the whole range into the context a second time, and every later turn pays for it. Identical repeat searches were rare (under 1% of greps, 2.5% of graph calls), so the memo covers reads only.

- **Who**: dispatched agents only (the hook input carries `agent_id`). The main session's context is compacted, so a re-read there is often the only way back to the text. The wrapper answers the main session's reads without starting `node`.
- **What it records**: each read's key (path, `offset`, `limit`, `pages`) and the file's fingerprint (size and mtime), in `.grimoire/economy/reads/<agent_id>.json` in the project's main checkout. A file is pruned a week after its agent's last read.
- **What it refuses**: the same key with the same fingerprint, once. Exit 2, and one line telling the agent to use its earlier result.
- **What always passes**:
  - the same call asked again right after the refusal, and every later one for that key and fingerprint (the agent asked twice, so the earlier result is gone from its context);
  - a file changed since (an edit, a checkout, a touch);
  - another range, another agent, a missing file, a relative path.
- **Turning it off**: `"economy": {"rereads": "off"}` in `grimoire.config.json`, or `GRIMOIRE_ECONOMY=0`.

## Tests

Run the tests with `node hooks/scripts/guard.test.mjs`, `node hooks/scripts/economy.test.mjs`, `node hooks/scripts/reread.test.mjs` and `node hooks/scripts/pick-gate.test.mjs`.

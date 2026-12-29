---
name: port
description: Carry out, unattended, a change that commands alone can judge - another language, another framework or library, a new API everywhere, a wide rename - as a dynamic workflow launched on the fly, with no spec, plan or tracker. It freezes the tests that judge, converts in parallel batches, runs the check after each one, and stops when the full proof passes. Use when the user says "/grimoire:port", "rewrite this in Go", "migrate from X to Y everywhere", "move this module to TypeScript", "run a workflow until the tests pass", or when behaviour must stay exactly as it is over many files. Not for a feature or anything a person must judge on the way (conduct), not for one issue (implement).
---

# Port

A change whose behaviour stays the same needs no opinion: the tests say whether it is right. This skill sets up what judges, launches a workflow (`workflows/port.js`), and opens the pull request once the proof passes. Nobody is asked anything while it runs.

## Is it this skill?

All three must hold:

1. **Behaviour stays the same.** The language, the library or the names change. What a user or a caller sees does not.
2. **A command can say so.** It exits 0 when the change is right.
3. **Nobody has to choose on the way.** A choice left open is settled now, before the launch.

When one does not hold, say which, and use `conduct`, or `roast` when the design is open.

## 1. Set up what judges

1. **Find the proof:** the command that covers the behaviour, usually the full test suite and the build. Read what it runs. Never take its name for it.
2. **Check that it can judge.** It must look at the code from the outside: a CLI, HTTP, a public API, recorded outputs.
   - Tests written in the language that goes away cannot judge the new one. Record what the old code does first: its outputs on real inputs, edge cases and errors included.
   - Where behaviour is not covered, write characterization tests first (`test-engineer`), and commit them. They are part of the base.
   - For a protocol or a stream, record the exact exchange: order, framing, timing limits, a cut connection, a reconnection.
3. **Name what is frozen:** those tests and recordings, as paths or globs, one per entry. The run may not touch them.
   - Freeze what the proof starts from as well: its script, or the file that defines the command (`package.json`, `Makefile`). When the change must edit that file, call the test runner directly instead.
   - Each entry must match a file git tracks. Commit the recordings first.
4. **Name the check** after each batch: a faster part of the proof, when there is one.
5. **Name what must be gone,** when the old technology leaves: a command that exits 0 once nothing uses it, such as `! grep -rn "from 'old-lib'" src`. It must fail today.
6. **Name the setup,** when a fresh checkout needs one before the proof can run: dependencies, an ignored `.env`, a build. Worktrees hold only what git tracks. The setup, the check and the proof may leave only files git ignores: the workflow refuses to start otherwise.
7. **Run the setup and the proof in a fresh worktree** of the base, never in the checkout, which holds files git does not track. It must be green, and fast enough to run after each batch. The workflow runs it again, and refuses to start when it is red.

`.grimoire/` must be ignored by git in that repository, since the worktrees live there.

## 2. Launch

1. **Say in a few lines** what changes, what judges, what is frozen, and where it lands. Invoking this skill is the yes to a workflow. Ask only when you had to choose the proof yourself and it leaves behaviour out: name what it leaves out.
2. **Copy the workflow into the project,** as orchestrate does. The plugin root is the directory two levels above this `SKILL.md`:

   ```bash
   P="<plugin root>"; V=$(node -p "require('$P/.claude-plugin/plugin.json').version"); E=".grimoire/engine-$V"
   diff -rq "$P/workflows" "$E" >/dev/null 2>&1 || { rm -rf "$E" && mkdir -p "$E" && cp -R "$P/workflows/." "$E/"; }
   ```

3. **Launch it:** `Workflow({ scriptPath: "<project root>/.grimoire/engine-<version>/port.js", args })`.

   | `args` | Value |
   | --- | --- |
   | `goal` | the change in one or two sentences, with every choice already made |
   | `repo` | the checkout's absolute path |
   | `base` | the commit it starts from, 40 characters |
   | `slug` | names the branch, `port/<slug>`: lower-case letters, digits, dashes |
   | `proof` | the full proof, run from the worktree's root |
   | `frozen` | the paths or globs that judge, a list, with no braces |
   | `check` | the faster check after each batch; the proof when left out |
   | `gone` | the command that says the old technology is out. It must fail before the change |
   | `setup` | what a fresh worktree needs first, run from its root |
   | `rules` | how to convert, when the project has a way |
   | `batches` | `[{ id, title, files, needs }]`, when you already know them; otherwise an agent plans them |
   | `lanes`, `maxRepairs` | 4 and 3 when left out |
   | `turn` | `node <plugin root>/scripts/conduct.mjs heavy --`, so its commands take turns on the machine |

4. **Leave it alone.** It wakes you when it ends. Never poll. To change something, stop it, then launch with a new `slug`: the first run's branch and worktrees are still there. Remove them once nothing in them is needed.

## 3. Read it back

| `status` | Do |
| --- | --- |
| `proved` | Go on below. |
| `partial` | Some batches are in, at a head where the check passed. Read `untouched` first: when it is there, everything is in and the full proof passed, but those files were to change and did not. A file that had no need to change is fine: say so, and go on as `proved`. When `reason` says that nobody could read it, compare the batches' files with the diff yourself. For the others, or when batches are missing: read why, settle the cause, then launch the rest from that head, with a new `slug`. |
| `red` | The full proof fails after its repairs, or a failed batch could not be taken back out. Read `reason`, and find the cause with `debug`. |
| `refused` | Nothing was changed, and nothing is left behind. `reason` says what is missing. |

On `proved`:

1. **Look at the proof** in the run's result: `proof` and `gone` at 0, run in a fresh worktree of `head`. Run it once yourself when it is quick.
2. **Read the diff** for what a command cannot see: a disabled check, a swallowed error, a leftover of the old code. One `reviewer` agent does it on a large diff.
3. **Open the pull request** from `branch`, with the goal, the proof and its result, and what is frozen. It merges as any other does.
4. **Remove the worktrees** under `.grimoire/port/<slug>/` once it is open, and the lanes' branches, `port/<slug>-<batch>`. They are this run's own.

## Rules

- **Never change what is frozen to get a green.** When a frozen test is wrong, stop and tell the user.
- **Never call it done on a part of the proof.**
- **Code runs on Opus, at `high` effort or above.** The workflow names models by family, so it runs the newest.
- **Explore before asking; don't guess.**

## Output

```
Port: <goal> · proved | partial | red | refused
Batches:  <in>/<all> · <repairs> repairs
Proof:    <command> → <exit> · frozen: <paths>, untouched
PR:       <url> | not opened: <why>
```

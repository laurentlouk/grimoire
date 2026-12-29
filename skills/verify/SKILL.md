---
name: verify
description: Prove a change on the real app before it is reviewed or merged, and show what it could break. Use on a branch or an open pull request when the user says "verify this branch", "does this actually work", "try it on the real app", "what could this change break", "check the blast radius", "is this speed-up real", or "/grimoire:verify". Lists what the diff reaches (the code graph's impact, the features and user flows it touches), runs those features the way a user would from the repo's feature map, measures any number the change claims against its base, and writes the evidence as a short log for the PR. Evidence, never a verdict: the review panel still gates the merge. Not for judging code quality (review), hunting bugs in a release (explore), or building the change (implement).
---

# Verify

Prove the change works on the real app, and show what it reaches, before anyone reviews or merges it. The review panel reads the diff. This skill runs it.

Work in this order.

1. **Pin the change.** Find the head (the branch, or the PR's head) and its base (`git merge-base <base branch> <head>`). Check the head out in a throwaway worktree (`git worktree add --detach <tmp> <head>`), never in the live checkout. Remove it when you are done.
2. **List what it reaches.**
   - The code graph: `graph_diff` on the head against the base. It lists the definitions the change touched, and what outside the diff still calls or names them. Read each hit in the code, and keep the ones a user or another module would feel.
   - The features: `node <plugin root>/scripts/features.mjs touched --repo <worktree> --base <base>` lists the features whose code changed.
   - The user flows, when the project keeps them: `graph.mjs flows touched --base <base>` lists the states and steps the change touches, each with a path from a start.
   - No index: search for the changed names instead. No feature map: work out how to run the app from the README and the package manifest, and offer to save the list as `docs/features.json` (the format is in `scripts/features.mjs`).
3. **Run what it touched.** For each touched feature, from its `how`:
   - the setup once (`run.setup`), then the normal case, then each `try` case;
   - one edge of your own near the changed code (empty, one, the largest value the type holds, a hostile string);
   - then one feature the change did not touch but the impact list names, as a smoke check.

   Walk each touched user-flow path the way the user would, and try to break each rule on it.

   | The app is | Run it |
   | --- | --- |
   | A server | Start it under a time limit (`run.start`, then `run.url`), call the route or load the page, stop it before you finish |
   | A CLI | Run the command, read its output and exit code |
   | A UI | The built-in browser or the simulator, only when the session has one. A screenshot is the evidence. Never install a browser for this |

4. **Check the numbers.** When the change or its PR claims a number (faster, smaller, fewer queries), measure it.
   - Base and head on the same machine, with the same input, at least five runs each.
   - Report the median and the spread of each.
   - Prefer the repository's own benchmarks. A question about where the time goes is `perf-scout`'s.
   - A claim you cannot reproduce is reported as not reproduced, with your numbers.
5. **Write the evidence** in the format under *What you report*. Offer to post it on the PR. Post it only when the user says yes.

## What counts as a finding

A wrong output, a crash, a hang, an exit code that says success on a failure, or output a user would misread.

- Run it a second time from a clean start. One you cannot reproduce goes in the report as seen once.
- Give its reproduction (the exact command or steps, the input) and, when you can find it, the `path:line` that produced it.
- Fix nothing here. Hand the finding to `debug`, or back to the implementer.

## Guardrails

- **Explore before asking; don't guess.** Every fact the code, the feature map, the README or the history holds, you find. Ask only for what only the user has: credentials for a staging service, a device, a dataset.
- **Evidence, never a verdict.** Never approve, merge or mark a PR ready. The review panel gates the merge.
- **The throwaway worktree only.** Never run the app from the live checkout, and never commit there.
- **Bound the session.** About 20 runs or 15 minutes, unless the user gives a budget. Say what you did not reach.
- **Never paste a secret, a token or a user's data** into the evidence.

## When it is not this skill

| The situation | Use |
| --- | --- |
| Judge the code's quality and fidelity to the task | `review` (its runtime lens runs inside the panel on `runnable` repos) |
| Use a released build to find bugs, and file them | `explore` |
| Fix a defect this skill found | `debug` |
| A whole project built unattended | `conduct`, or `orchestrate` when it is named (their runtime verifier runs on the finished work) |

## What you report

```
Verified:  <branch or PR> at <head sha>, against <base sha>
Reaches:   <n> changed definitions, <m> outside callers read · features: <ids> · flows: <states>
Ran:       <feature> · <case> → <what was seen>  (ok | FINDING)
           …
Numbers:   <claim> → base <median> (±<spread>), head <median> (±<spread>), <runs> runs each  | none claimed
Findings:  <one line each: what, the repro, path:line>  | none
Not run:   <what, and why>
```

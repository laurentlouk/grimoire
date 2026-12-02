---
name: debug
description: Find and fix the root cause of a bug that is not obvious - a wrong result, a crash, a flaky test, a regression, "it worked last week". Use when the user says "debug this", "why does this fail", "find the root cause", "this test is flaky", "it broke after the upgrade", or hands over a stack trace or a bug issue that explore filed. Reproduces the bug first, narrows it down, states the cause with its path:line, pins it with a failing regression test, then fixes the cause and nothing else. Not for building a tracker issue end to end (implement), a loop task that failed (adaptive-replanning), or "where does the time go" (perf-scout).
---

# Debug

Find why the code does the wrong thing, prove it, and fix the cause. A fix you cannot explain is a guess, and a guess comes back.

Work in this order. Each step has a test you can fail.

1. **Write down the symptom.** What happened, what was expected, where (machine, version, commit), and how often. Quote the error and the stack trace exactly.
2. **Reproduce it.** Find the smallest command that shows the bug. A failing test is best.
   - A bug you cannot reproduce gets more evidence, not a fix: logs, the exact input, versions, the environment.
   - A flaky bug gets run 20 times or more. Record how often it fails.
3. **Narrow it down.** Pick the tool that fits:

   | You have | Narrow it with |
   | --- | --- |
   | A commit where it worked | `git bisect run <the repro command>` |
   | A large input that fails | Halve the input, keep the half that still fails, repeat |
   | A long path from entry to failure | Check the state halfway along the path, then halfway again |
   | A failure only in one environment | List what differs (versions, config, data, time zone) and flip one at a time |

4. **Find the root cause.** Read the code along the failing path. Use the code graph to locate it (`graph_path` from the entry point to the failing call, `graph_callers` on the function that misbehaves), then read the code it points to.
   - Make one hypothesis at a time. Say what it predicts, then test that with one change or one log line.
   - Keep a short log: hypothesis, test, result.
   - Change one thing at a time.
5. **State the cause in one sentence**, with its `path:line`: "X fails because Y at `src/a.ts:42`". If you cannot write that sentence, you have not found it yet. Go back to step 4.
6. **Pin it with a regression test.** Follow the `tdd` skill: write the test, watch it fail for the reason you stated, through the public interface.
7. **Fix the cause.** Write the least code that makes the test pass. Do not refactor in the same change.
8. **Look for the same bug elsewhere.** Search for the pattern that caused it (`graph_impact` on what you changed, or a grep). Fix the copies that are in scope. List the others in your report.
9. **Prove it.** The regression test passes, the repro command passes, and the suite passes. Remove every temporary log line.

## Guardrails

- **Explore before asking; don't guess.** Every fact you can find in the code, logs, config or history, you find. Ask the user only for what only they have: production access, a dataset, a device, a decision.
- **Never hide the symptom.** A retry, a sleep, a wider catch, a skipped test or a loosened assertion is not a fix. If one is the right call (a known flaky outside service), say so in the report and name the real cause.
- **Flaky means a cause you have not found.** Look for shared state, ordering, time, randomness and races before blaming the machine.
- **Three failed hypotheses on the same path: step back.** Re-read the symptom, check the repro still shows it, and widen the search. A performance-shaped question goes to `perf-scout`, a security-shaped one to `security-scout`.
- **A bug in a dependency** gets a minimal repro and a workaround in your code, with a comment that links the upstream issue. Never patch the installed package.

## When it is not this skill

| The situation | Use |
| --- | --- |
| A tracker issue to build end to end, with a PR | `implement` (it applies `tdd` inside) |
| A build-loop task that failed | `adaptive-replanning` |
| "Where does the time or memory go?" | the `perf-scout` agent, through `launch-agent` |
| Finding bugs in a release by using the app | `explore` (it files them; this skill fixes one) |

## What you report

```
Symptom:        <what happened vs what was expected>
Reproduce:      <the command, and how often it failed>
Root cause:     <one sentence> (<path:line>)
Fix:            <what changed> (<commit>)
Regression test: <test file and name>
Same pattern:   <other places fixed, or listed for later, or none>
```

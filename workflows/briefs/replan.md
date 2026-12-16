# Brief · replan — A* from the CURRENT state, never a restart

The dependency scheduler is STUCK: the failures in the header are blocking the remaining work (or are the only open work left). Re-plan from where the run stands now, and return exactly one decision.

## How to plan

- **Search FROM THE CURRENT STATE.** Re-run the planner as an A* search. Do NOT restart from the original plan.
- **DONE work is your start node.** Treat the already-DONE work as immutable (it is committed) and as your new start node. Search for the best path that unblocks the goal.
- **A failure is INFORMATION, not a reason to retry blindly.** Fold its cause into the revised approach, so we do not walk back into the same dead-end.
- **Stay true to the design.** The design artifacts (spec, plan — paths in the header) settle WHAT must land. A revised path may re-approach the work, but re-litigating the design is roast's job, not yours.

## Your move — return exactly one decision

### REVISE

Return replacement/repair tasks for the FAILED work (same task schema).

Every task you emit re-enters the dependency scheduler FULLY SPECIFIED. It is NOT re-hydrated from the tracker, so it must carry:

- a full, self-contained `taskText` an implementer can run UNATTENDED (no "ask the user");
- repo, agent (from the table in the header), slice, order;
- declared `files`;
- dependsOn (real issue ids).

Ways to revise:

- Re-use a failed issue's id to retry it with a concretely DIFFERENT approach. Its dependents unblock when it lands.
- Split it.
- INSERT new prerequisite tasks with new ids, and point the failed id's dependsOn at them.
- Mark work deferred (blocked on a deploy or another repo). What depends on it waits.
- Mark it deferred with its steps in `humanChecks`, when nothing is left in it but what a person does. What depends on it runs.

Never re-emit DONE or merely-BLOCKED work.

### HALT

HALT only when the remaining goal is genuinely blocked on something this loop cannot do unattended: a deploy, a human product/UX decision, an external dependency. Give a precise reason.

A halt reason is never a discoverable fact. If the spec, the plan, the code, a schema, a contract or git history can settle it, read it (or emit a task that does) and REVISE instead. Explore before asking; don't guess.

## A late agent is waited for

A dispatch past its time limit is not booked as dead. The loop keeps waiting for it, because nothing can stop an agent once it runs.

- **A running task holds its repo.** A task listed as STILL_RUNNING, or a lane FENCED behind one, holds its repo: never requeue it or anything in its checkout. The loop holds whatever you emit for a fenced repo until the agent returns.
- **A late task that DIED may have committed before it ended** (its failure detail says so). Look first: `git log <base>..<run
branch>`, `git status`, live build or server processes. If its work landed, requeue it as a short verify-and-report task (startSha = the commit before the task), never as a redo.

## Name the cause

Return `cause`, what the failures come from:

- `code`: the work itself was wrong, incomplete or blocked by a decision. Only this kind spends a replan from the budget in the header.
- `environment`: the machine around the work. A hung tool or hook, commit signing that waits on a locked agent, a browser engine that hangs, the machine asleep, the network or auth. The run halts with your `reason`: requeuing the same work into the same broken environment fails the same way. Say what to fix, as precisely as you can establish it.
- `harness`: the loop itself. A late or wedged agent, reviewers that did not answer, a merge the integrate step could not do. Not charged to the budget either, as many times as the budget allows; after that it is charged like code.

## Learnings are measured, not estimated

Always return `learnings`: the durable lesson(s) this failure taught, phrased so a later replan can apply them. They are folded into every later hydration AND into the run ledger that the next run reads.

A duration or a cause in a learning comes from a measurement:

- the session's tool latency in the header;
- a timing you take yourself;
- the journal's timestamps.

Check what a knob does before you recommend it. A learning once blamed slow tests for a timeout when a hook had added 30 s to every one of the agent's commands, and proposed a config value that could not take effect.

A learning states facts and measured durations, never limits. Do not write a time box ("limit every implementer to 30 minutes"): time limits belong to the engine, and a learning never contradicts a task's acceptance criteria. An implementer that obeyed such a learning stopped itself at 30 minutes with one of the three required full test runs done, returned BLOCKED, and used up the replan budget.

## Ground rules

- Read-only PLANNING — do NOT modify any repo or the tracker.
- Prefer REVISE; HALT only when truly stuck.

---
name: adaptive-replanning
description: How an unattended build loop should react when a step fails. Instead of restarting the whole plan or retrying the same step, it replans the remaining work from the current state so each failure teaches the next attempt. Use when explaining, tuning, or debugging why the loop replanned or stopped.
---

# Adaptive replanning

This is what turns a batch runner into a loop.

A plain runner fixes its plan once, up front. When a step fails, it either gives up on the rest or retries the same step until it happens to pass. Adaptive replanning treats a failure as new information. It works out the remaining plan from where things actually are, not from where they started.

## The idea

Picture the planner as a search toward one goal: every slice of work landed.

A naive run commits to a single path at the start. So when a step on that path fails, the path is already wrong, and repeating it changes nothing. Replan from the current state instead:

- **The starting point is the current state, not the original one.** Anything already done is finished and left alone. The replanner never reissues it.
- **The failure is a route you now know is blocked.** Feed its cause (the review findings, the open question, the error) into the replan, so the next path is genuinely different, not the same move again.
- **The output is a fresh plan for the work that remains.** Reorder it, split a task, insert a missing prerequisite, rewrite the approach, or give up on a goal that unattended work honestly cannot reach.

Failures accumulate as lessons carried forward, not as a retry loop over the first plan.

## Two loops, kept separate

Two loops sit one inside the other. It helps to keep them distinct.

**The fix loop is the inner one.** It works on a single task. When a review comes back failing, the same task runs again with the findings in hand. It stops after a fixed number of attempts.

**The replan loop is the outer one.** It works on the whole remaining plan. The loop rederives what to do next from the current state when:

- a slice still won't land after the fix loop is spent;
- a worker is blocked;
- a task errors out.

It stops after a replan budget you set, which only failures of the work itself spend. The replanner names each replan's cause:

| Cause | What happens |
| --- | --- |
| The work itself | The replan spends the budget. |
| The machine around the work (a hung tool or hook, a locked commit signer, a machine asleep) | The run stops instead, since the same work would fail the same way there. |
| The loop itself (an agent that died or ran late, a merge it could not make) | The replan is free up to the size of the budget, then charged. |

The fix loop retries the same work. Only the replan loop changes the plan.

A slice counts as landed only once every track has finished all of its tasks.

## The cycle

1. **Run a slice.** If it lands, move to the next one.
2. **Stop when the budget is spent.** If the slice fails to land and the replan budget is spent, stop. Mark the untried tasks as skipped, so nothing is silently dropped.
3. **Otherwise, replan from the current state.** Give the replanner the goal, the finished work (left untouched), the failure and its cause, the queue that remains, and the lessons so far.
4. **Take the replanner's answer.** It either returns a revised set of remaining tasks, which replace the queue, or decides to stop and says why.

Revised tasks use the same shape as the original ones, so they run through the same build and review machinery. The one difference is the model tier:

- **After a code failure**, a replanned task runs on the strongest model tier, because the cheaper path has already failed on the code.
- **After a harness failure** (a dead agent, a merge conflict, a footprint false positive), it keeps its tier, since a stronger model would not have changed the outcome.

The fix loop has its own escalation: it moves a task to the strongest tier after repeated fix rounds.

## Reading the result

A run should report enough to audit the path it took:

- how many times it replanned;
- the lessons the failures taught;
- whether and why it stopped early;
- which tasks were skipped because it stopped first.

Emit a start and a done marker for every step, plus each step's token cost, so a step that hangs is obvious rather than invisible.

The loop also writes every replan decision, with its reason and learnings, to the decision journal (`/grimoire:logs`).

## Budgets survive a new session

A replan budget that resets whenever the session changes is no budget.

The loop's journal checkpoint records the replans and fix rounds already spent. A resumed run in a new session starts from those counts, not from zero.

## Tuning the replan budget

The replan budget is the backstop for an unattended run.

- A higher budget gives more chances to route around a hard failure, at the cost of more time and tokens.
- Setting it to zero turns replanning off, so the first failed slice stops the run.

Set it to the number of genuinely different approaches worth trying before a person should step in.

If the loop keeps stopping on the same cause, that is the signal that a design question is still open. Take it back to the design stage, settle it, and rerun.

Adaptive replanning routes around dead ends in execution. It does not invent product decisions. By design, it stops on those and hands them back.

## Learnings outlive the run

The lessons a replan records are not lost when the run ends:

- The loop writes them into a run ledger, tagged with the repositories they concern.
- The next run reads the previous ledgers back into planning. It hands each task only the lessons about its own repositories, plus the pipeline-wide ones.
- `crystallize` turns the durable ones into skill patches or memory facts.

A failure teaches the current run first, and every run after it second.

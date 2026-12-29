---
name: implement
description: Implement one tracker issue end to end through the team agent that owns its repository. Use to build a single vertical-slice issue from to-issues, test-first, committed, and opened as a PR. Stops at the PR.
---

# Implement one issue

Implement exactly one issue, through the team agent that owns its repository. The work is built test-first, committed, and opened as a PR. Stop at the PR.

## Before it builds: what it will change

Do this for every issue, before dispatching:

1. Write `[{ "id": "<issue>", "title": "<its title>", "slice": <its slice>, "repo": "<repo>" }]` to `.grimoire/changes/<issue>.tasks.json`.
2. Run `node <plugin root>/scripts/change-review.mjs before --root <workspace> --tasks <that file> --id <issue slug>`. Add `--delta <path>` when the spec has one.
3. Show the user what it plans for the data model, the architecture and the user flows of this issue's slice, each with what is there now. Do it in one message, with the path of its page (`before.html`, beside the report).
4. Go on. Nothing waits on it (grimoire-live opens it in a pane to acknowledge).

**Sigma, when the issue changes an app's UI** and the workspace's `grimoire.config.json` has a `sigma` block: ask the user once, now, whether to run Sigma's gate before the PR, on the app's platforms (the sigma skill, "Ask first"). It is recommended, never required. Their answer is final: yes runs it on the final commit; no leaves it out, and the PR body says `Sigma: not run (<who>, <date>)`.

## Who builds it

Dispatch the team agent that owns the repository the issue touches: from `AGENTS.md`, via `launch-agent`, with its memory pasted in.

A specialist from the roster (`migration-engineer`, `test-engineer`) builds instead only when the issue is squarely its kind and the project enables it for that repository. It gets the owner's memory too, because those facts are about the repository.

How work is scheduled:

- Within a slice, repositories run in parallel.
- Within a repository, tasks run one at a time, in dependency order.
- Never two implementers on one checkout.

## How it builds

Build test-first per `tdd`:

- red, green, refactor, one behaviour at a time;
- through the public seam;
- with independent expected values.

Assert the full output, not its shape. Type everything fully.

Finish the whole change, not the happy path:

- handle the edge cases and failure modes it introduces;
- verify end to end;
- delete the code it obsoletes.

## Before declaring done

Run the repository's exact CI checks, not a lenient local variant. Read the CI workflow and run its commands as written: lint with zero warnings, typecheck, the full test suite in CI mode.

A warning CI would reject is a failure.

## Gates the orchestrator owns

Some repositories have an expensive or machine-global gate, such as an end-to-end suite or a device or emulator test. In those repositories:

- The implementer never runs the gate, and never opens that repository's PR.
- It finishes the whole change, makes the final commit, and reports `DONE_PENDING_GATE`.
- The orchestrator runs the gate once on the final committed tree and, on green, opens the PR.

Launch the gate only when nothing is left to fix: any commit after it costs a full re-run.

## Project branches

A repository whose `grimoire.config.json` entry has `branchModel: "project"` lands a project's issues in the project's branch, not the base (`workflows/project-branches.md`). For an issue of a tracker project there:

1. **Find the project branch.** It is `<runBranchPrefix><key>`, `project/<key>` by default. The key is the project's tracker key, lower-cased, every other character a `-`.
   - A project built one milestone at a time has one branch per milestone: `<runBranchPrefix><key>-<milestone>`, from the issue's milestone, lower-cased the same way.
   - `git ls-remote --heads origin <that name> '<that name>-*'` lists what exists: the branch, and its milestones' branches.
2. **None yet: cut it** from the base, and push it before anything else. After `git fetch origin`: `git push origin <baseBranch>:refs/heads/<that name>`, with the config's top-level `baseBranch` (`origin/main` by default).
3. **Branch the issue from the project branch.** The issue's own branch never starts with the project prefix.
4. **Gate it with the targeted gate, not the full one.**
   - In a repository whose gate the orchestrator owns (above), the implementer still reports `DONE_PENDING_GATE`. The orchestrator then runs `gate.targeted` on the final commit, and opens the issue PR on green. That gate writes `gate.targeted.stamp`, a stamp of its own, apart from the full gate's.
   - With no `gate.targeted`, no local gate runs before an issue PR: its CI does.
5. **The PR goes against the project branch** (`--base <that name>`). Its description says `Part of <KEY>`, never a closing keyword: the final PR closes the issue.
6. **The issue moves to in review when its PR opens,** as for any PR. Its merge into the project branch leaves it there, never done. It is done when the project's final PR merges into the base.

The final PR is not an issue's. Once the project's issues have merged, the orchestrator merges the base into the project branch, runs the full gate on it, and opens the final PR into the base. `review` gives it the merged-tree guard review.

A hotfix, a single ticket, or a fix outside any project goes straight to the base, as before.

## When the requirement is unclear

The implementer explores before asking and never guesses. A fact discoverable in the design artifacts, the docs, the code, schemas, contracts, config or git history is looked up, never assumed.

It has no interactive channel. If the requirement is still unclear after that exploration, it returns `NEEDS_CONTEXT` with one specific question that says what it checked and what is still unknown.

A read-only scout answers that question from the codebase when it can. Only genuine product, priority or trade-off decisions reach the user.

## Waiting and resuming

**The implementer never waits more than 4 minutes in one shell call.** A long command runs in the background and is waited on in chunks. The reason: an agent's prompt cache expires after 5 minutes, and the turn after a longer wait re-writes its whole context.

**Start fresh after about five resumes.** Each fix round is a resume of the same implementer, and its context grows with every round. After about five resumes, or once it has been compacted, start a fresh implementer from a short handoff instead:

- the branch;
- the head;
- what is done;
- the open findings.

One implementer resumed thirteen times reached a context of about a million tokens, re-read on every turn.

## Execution policy

Resolve the issue's profile from `workflows/policies.md` ("In a session") before building. Take the first that applies:

1. its `grimoire:policy/*` label;
2. else the repo's `policy` in `grimoire.config.json`;
3. else the config's `policy`;
4. with none, `fast`, unless a floor applies or a raise does.

The floors and raises are the router's, not a paraphrase:

| Signal | Profile |
| --- | --- |
| A file on `strictPaths` (the repo's own `strictPaths` included), an `infra` repo, a migration, or a blocking relation on another repo's issue (declared, or found while building: this change consumes what another repo's open issue adds) | `strict` |
| No declared files, more than three files, or a design-heavy change | `balanced` |

With no declared files, list the files the change will touch and classify those.

After the build, classify what actually changed. A floor hit makes it `strict` before review. So does an auth check added, removed or changed in the diff, whatever the file is named.

Never lower. `strict` builds on opus.

Say the profile and why in the PR description, the signal that set it included. `review` applies the same one.

## Changes to stored data

When the design has a delta beside its spec (what it changes in stored data), the implementer's brief carries the issue's planned changes and the delta's path.

**What the implementer reports.** Before it returns, it runs `graph_changes` with the delta against its starting commit. It reports:

- `deltaStates`: per planned change, planned and built, pending, or built differently;
- `modelChanges`: every change outside the delta, each kept with a reason or reverted. This includes the parts it built on a table the delta adds, beyond what that `add` states.

With no delta, it reports every change it made to stored data.

An unplanned change never blocks and is never a question for the user.

**The session writes the delta.** The session is then the delta's single writer, on the issue's branch:

1. Append each kept change to the delta as `{ id, op, target, after, why: <the reason>, slice, origin: "unplanned" }`, never acknowledged. `node <plugin root>/tools/graph/delta-append.mjs <delta> <changes.json>` validates each one and writes it under a lock. Do this in the checkout of that branch.
2. Commit it there before the PR, in its own commit with only the delta staged (`git add -- <delta>`, `chore(data): record unplanned changes in <delta> (<issue>)`). That way the PR carries it, and the owner merges it with the code.
3. Never leave it uncommitted, where a later `git add -A` sweeps it into another commit or a stash drops it.

A delta outside the repository (a hub folder that is not one) is written in place, not committed, and the section says so.

**Report it.** Add a **Data model and architecture changes** section to the PR description:

- each planned change: planned ✓, pending, or built differently;
- each unplanned change ⚠: kept or reverted, with its reason;
- with no delta: the branch's changes.

Then tell the user in one message what was unplanned and what was done with each, so they can acknowledge it in the graph page's Data tab (`graph.mjs serve`). Do not wait for an answer.

**The architecture follows the same rule.** `graph_changes` ends with an Architecture part when the project saves diagrams or the delta proposes architecture changes. That part gives their states, and the branch's impact against its base:

- a link no line draws;
- a module no component covers;
- a new external service;
- a drawn line the code no longer shows.

An unplanned architectural impact the implementer keeps has the diagram updated in the same branch, as `/grimoire:architecture` does. It is also reported, appended (`delta-append.mjs` routes an architecture target to `architecture`) and listed in the same section, to acknowledge in the Architecture tab.

## The user flows

When the project keeps user flows maps (`docs/architecture/*.flows.json`, `/grimoire:user-flows`):

- A change to what a user goes through (a screen, a step, an outcome or error the user sees) updates the map in the same branch.
- `graph.mjs flows check` passes before the PR.
- A rule the change makes the map break is a finding to fix, never a reason to loosen the rule.

The delta's `flows` changes take the same states and the same unplanned rule as its data and architecture changes.

## The designed screens

A design folder beside the spec (`<date>-<topic>.design/`, beside `<date>-<topic>.delta.json`) is the spec of each screen it draws.

- **The brief carries it.** The implementer's brief names the folder, and each new or changed artboard of this issue's slice with the state or route it stands for (`design.json` `boards`). The implementer builds each screen exactly as it is drawn: the same elements, order, copy, sizes, spacing, weights, colours and icons. Its state shows the artboard's own data, so the two can be compared (`workflows/briefs/implement.md`, "Screens").
- **The pictures.** `node <plugin root>/scripts/design.mjs render <folder> <out>` draws each artboard offline. Give the implementer the PNGs (`render.json` names them). An artboard that cannot be drawn says why there; the markup is still the spec.
- **After the build, capture what the design names.** `sigma recapture --hub <hub> --app <app> --preview --states <the design's states>` captures them first. `design.mjs pair <folder> --hub <hub>` lists them in `states`. On a shared machine, it waits on `/tmp/grimoire-sigma-gate.lock`, as the gate does.
- **Compare them.** `node <plugin root>/scripts/design.mjs match <folder> <scratch>/match --hub <hub>` compares each artboard with the captured screen, pixel by pixel. Send each difference back to the implementer, with its `<Name>.match.png`, before the PR. A new screen first needs its state in `design.json` `boards`.
- **Then the recap, designed beside built.** Add `--design <folder>` when the folder is not beside the delta, and `--sigma <hub>` to the recap below. It pairs each artboard with the picture of its state. A state the capture lacks is drift (`design-missing`), with the reason.

## After it is built: what drifted

Once the PR is open, run `node <plugin root>/scripts/change-review.mjs recap --root <workspace> --base <the PR's base> --tasks <the tasks file> --id <issue slug>` (with the same `--delta`).

- **A branch built in another checkout.** The repository's branch may live in a worktree beside the checkout `grimoire.config.json` names, because another task held that one. Then add `--checkout <repo>=<that worktree>`. The recap reads the repository from there, with an index of its own, and leaves the configured checkout alone. `graph.mjs changes` takes the same `--checkout`, and the `graph_changes` tool a `checkout` list.
- **Check what it read.** The recap names each checkout it read, with its branch and head (its `checkout:` lines, and "Checkouts read" in `recap.md`). If one is not the PR's branch, run it again on the right checkout.

Put its drift (`recap.md`'s first section; its page is `recap.html`) at the top of the PR's **Data model and architecture changes** section:

- planned and not built;
- built differently;
- changed outside the plan;
- a broken user flows rule;
- the reach drift: planned, not changed; changed though unaffected; reached outside the design;
- each designed screen the capture lacks (`design-missing`).

With a design, add a **Designed beside built** list to the PR: each artboard with its picture's state, or why it is missing (`recap.md`'s section of that name). The recap page shows the pairs.

Tell the user in the same message as the PR.

## Open the PR and stop

Commit to the issue's branch, open one PR per repository titled with the ticket, and update the issue's status. In a project-branch repository, the PR goes against the project branch (above). Stop at the PR.

With the user's yes to Sigma, run its gate on the final commit before the PR, and say what it checked in the PR body.

**Next:** `review`.

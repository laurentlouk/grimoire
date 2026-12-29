# Design: a project built by conversations

Date: 2026-12-29. Status: built behind a new skill, to be tried beside `orchestrate`.

## The problem

`orchestrate` runs a project inside one dynamic workflow. The workflow is a closed box:

- The owner cannot talk to a task while it runs. A message sent to the session reaches the agents' prompts instead.
- A change of plan means a halt, then a relaunch.
- Its engine is 10,000 lines, and most of them rebuild what a session has already: resuming, waiting, reporting.
- It picks small models to save tokens, and the work they do is not checked for edge cases as it should be.

A project led by one conversation, which hands each piece to a conversation of its own, has proved faster and easier to steer. Each piece reports back, and the first conversation stays responsible for the whole.

## What changes

```mermaid
flowchart TB
  owner([Owner]) <--> conductor["Conductor<br/>the first conversation"]
  conductor <--> state[("conduct.json<br/>the DAG and its journal")]
  conductor -- brief --> a["Conversation A<br/>its own worktree"]
  conductor -- brief --> b["Conversation B<br/>its own worktree"]
  a -- "report: PR, head, checks" --> conductor
  b -- "report: PR, head, checks" --> conductor
  a --> aa["implementer, reviewer, scouts"]
  b --> bb["implementer, reviewer, scouts"]
  conductor -- "checks on the forge, then merges" --> branch[["project branch"]]
```

| The work | Runs in |
| --- | --- |
| a project of issues, a feature, the factory's build | `conduct`: conversations |
| a change whose tests say it all: another language, another library, a wide rename | `port`: a dynamic workflow, launched on the fly |
| a tracker project that must run as one closed run nobody steers | `orchestrate`: kept as it is |

## Decisions

| # | Decision | Rejected |
| --- | --- | --- |
| D1 | The conductor is an ordinary conversation, and each piece of work a conversation of its own, with a full brief and its own worktree | A hosted project space: its memory is not in the repository, and it is still changing. Nothing here prevents running a conductor inside one later |
| D2 | The DAG lives in a file, `<telemetry.dir>/<runId>/conduct.json`, written by `scripts/conduct.mjs` alone. The conductor asks the script what is next | The conversation's memory: it is compacted, and a long run would lose its plan |
| D3 | The run folder is the loop's: `run.json`, `events/`, `landed.jsonl`. So `logs`, the live view, the manager briefing and video out read it with no change | A format of its own |
| D4 | Three modes set when the owner is asked, and nothing else: `step`, `checkpoint`, `factory` | Three orchestrators |
| D5 | The script holds the mode's stops. A task that needs a yes cannot start or land without `approve` | A rule in the skill's prose only |
| D6 | A conversation is reused: it takes the next task of the same repository, up to five. The host may refuse a new one when no person started the turn, and a reused one keeps its context | One conversation per task, always |
| D7 | With no conversation to give a task to, it goes to a background agent under the same brief and report. A run never stops for want of a window | Halting |
| D8 | Two tasks of one repository run together only when their declared files are apart. A task with no declared files runs alone in its repository | Trusting git to merge them |
| D9 | A report is a claim. A task lands when the forge says its PR is merged at the reported head | Reading "done" in a message |
| D10 | Only the conductor merges, under the rules `review` and `land` already have. The base keeps its rules (D17) | Each conversation merging its own |
| D17 | A repository lands its work in a branch of the project, then one final pull request goes into the base, even with no `branchModel`. Only a repository with a single task, tied to no other repository, goes straight to the base. The conductor merges into that branch, as the loop merges into its run branch | Each task into the base: every dependent would wait for a person |
| D18 | A final pull request goes into its base after those of the repositories its work was built on. A merge that a rule forbids is left for a person (`leave`), and the run ends without it | Any order: a repository would reach production before what it calls |
| D19 | What a pull request holds is read on the forge when it is reported: its repository, its head, its branch, its files. The files may raise the review policy, never lower it | The report's word |
| D20 | A yes to a merge is for the head that was reported. A new report asks again | A yes to the task |
| D11 | A failed task is retried twice, then it is the owner's. In `factory` mode a planner plans it another way first, once, within the design. Work that does not depend on it goes on | Replanning without an end: the loop's budget of replans was spent on the same cause |
| D21 | `init` checks the machine before anything starts, with the loop's own checks: a signed commit, the remote, a push, `gh`, the required hook, the project's checks | A line in the skill: a locked key stops a whole night |
| D22 | Each issue is claimed in the tracker when its task starts, held when someone else has it, and handed back when it did not land | Trusting the tracker as it was when the plan was made |
| D23 | The owner sees what the plan changes, and how long it should take, before the first yes. The time is played forward with the run's own lanes and order, from this machine's landed tasks | A yes to a list of titles |
| D24 | The builder gets `workflows/briefs/implement.md` whole | A second copy of its rules, which would drift |
| D25 | A run with something to teach launches `crystallize` at its end. A clean one does not | A reminder: the lessons were lost |
| D12 | Heavy commands go through `conduct.mjs heavy`, two at a time on a machine (D30 replaces the count) | Every conversation building at once: tests then fail on time limits |
| D13 | Code is Opus. Other work is Sonnet, unless it is complex: then it is Opus too. Haiku and Fable are never picked. Effort is `medium`, `high` or `xhigh`, never `low` | Small models to save tokens |
| D14 | A model is named by its family, never by its version. Claude Code resolves the family to its newest version. Where the host wants an exact id, the conductor takes the newest of the family it is offered | A version in a file: it ages |
| D15 | A build on a prototype's spec needs the owner's pick. `conduct.mjs init` asks the pick gate's own `judge` | Relying on the hook: it sees workflow launches only |
| D16 | `port` accepts a change on commands, not on opinions: the baseline is green first, what judges is frozen, each batch must have changed its files, and the full proof passes at the end in a fresh worktree | A review panel per batch |

| D26 | `conduct` is the default way to build a project, from a request, the factory and the manager's briefing. `orchestrate` runs only when it is named, or to resume a run it started | Two skills that answer the same request |
| D27 | A worktree goes after each landing, by a script that reads each time that its work landed, that nothing is uncommitted, that no process uses it, and that it holds no file nobody else has. Never by force | Once at the end: the disk was full before. By hand: a report kept in a build folder was nearly lost |
| D28 | The machine is read before more work starts. Light work runs side by side, heavy work takes turns | A fixed number of conversations: seven that built at once made each other's tests fail |
| D29 | `conduct` takes work of any size: one issue is built where the owner is, a few get a conversation each, a project gets a run with a branch | A path of its own for one skill at a time: the owner had to choose the machinery before the work |
| D30 | A heavy command starts when the processor, the memory and the disk have room for it beside the others. What it needs is what it used the last time | Two at a time, whatever they are: two small ones leave the machine idle, two big ones fill it |
| D31 | The processor's idle share decides, never the load average | The load: with three simulators asleep it read 300 on a machine that was 65 % idle, and held work back for nothing |
| D32 | What only one can use has a name (`e2e:api`, `device:<id>`), and a holder. A hold runs out by itself | Handing out turns by message: each one costs the conductor a turn, and one that forgets blocks the rest |
| D33 | A small command passes a big one that does not fit yet, for ten minutes, or until the conductor puts the big one first | Strict order: the machine waits half empty. No limit: the big one never runs |
| D34 | Each conversation knows who works beside it and what they share, and writes to them directly | Everything through the conductor: it is one conversation, and it sleeps between two reports |
| D35 | The owner may write in any conversation. What changes the plan comes back in the report (`ownerSaid`), and goes into the briefs that follow once the conductor has read the owner's message there. A yes that a step waits for is given to the conductor alone | Taking a yes from a report: a report is a claim |
| D36 | How many tasks run at once follows the machine (`conduct.mjs machine --apply`), at the conductor's word | Changing by itself at each `next`: the same question would get two answers |
| D37 | One issue may go out in several small pull requests. The conversation says what is left, and each part is a task | One pull request per issue, whatever its size: a big one is reviewed badly, and holds its files for long. Several under one task: the conductor could not check each at its head |
| D38 | The conductor merges, never the conversation that built | Each conversation merging its own: two that pass alone can break the branch together, and nobody sees both |
| D39 | A report only adds parts, at the end of the row. One in the plan is never changed by it. A part that is not needed is named by its id, and the conductor settles it | Taking the new list as the whole truth, or matching it by titles and files: a list cut short lost work, and a title changed by a word was built twice, or before what it needed |

## The modes

| Mode | The owner says yes to | For |
| --- | --- | --- |
| `step` | each task before it starts, and each merge | work steered as it goes |
| `checkpoint` (default) | the plan, then each slice before it starts | most projects |
| `factory` | nothing, once launched | the factory, a night run |

In every mode, a question only the owner can answer reaches them, and so does a task that failed three times. In `factory` mode, a planner has one go at it first. A PR into the base follows the repository's `autoMerge`, as before.

## A task's life

```mermaid
stateDiagram-v2
  [*] --> waiting
  waiting --> stopped: held, someone else has its issue
  waiting --> running: start
  running --> reported: a report, its PR checked on the forge
  running --> landed: work with no PR, its result given
  running --> asked: a question for the owner
  asked --> running: answered
  running --> waiting: failed, tried again
  reported --> waiting: sent back, tried again
  running --> stopped: failed three times
  stopped --> waiting: factory: planned another way, once
  reported --> landed: merged at the reported head
  stopped --> waiting: the owner says retry
  landed --> [*]
```

## Models and effort

| The work | Model | Effort |
| --- | --- | --- |
| code | opus | high |
| code on a strict path, a migration, or a second try | opus | xhigh |
| no code, but complex: a design, an analysis over several sources | opus | high |
| no code, and plain: docs, a ticket, a look-up | sonnet | medium |

A task counts as no code only when it says so and no file it declares is code. In doubt, it is code. The roster's agents follow the same table. The loop of `orchestrate` keeps its own choices, so that the two can be compared.

## What it does not do

- It does not replace `orchestrate` yet. The owner tries it first.
- It needs the desktop app for conversations. Elsewhere every task goes to a background agent (D7).
- It has no spending cap. The host's transcripts are found by workflow, and there is none here, so nothing can read what a run costs. The cap waits until something can.

## How we will know

Run it on one real project in `checkpoint`, and one factory build. Compare with the last loop runs: wall-clock per landed task, tasks sent back, and questions asked.

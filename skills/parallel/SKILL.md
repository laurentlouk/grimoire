---
name: parallel
description: Do more at the same time without two pieces of work getting in each other's way or the machine slowing everything down - what can run side by side, what has to wait, and how heavy jobs take turns. Use when the user says "/grimoire:parallel", "do these in parallel", "take more issues at once", "go faster", "what can we run at the same time", when several independent issues, reviews or checks are ready, or when tests start to fail on time limits because too much runs. conduct applies it to a whole project. Not for one task with nothing to split.
---

# Parallel

Two things limit how much can run at once: the files that work touches, and the machine it runs on. This skill checks both, then starts as much as fits.

Thinking runs side by side almost for free: reading, writing code, reviewing. Building and testing do not.

## 1. Find what can run side by side

List the work that is ready: nothing it needs is still open. Then compare it, two by two.

| The two pieces | Run them |
| --- | --- |
| in different repositories | together |
| in one repository, on different files | together, each in its own worktree |
| on the same file, the same schema or the same lock file | one after the other |
| one needs what the other builds | one after the other, or stacked: the second starts on the first one's branch |
| on files nobody has listed yet | find the files first, then decide |

- **Group small things that touch the same place.** Three fixes in one screen are one piece of work, not three.
- **Shared files hide.** A route list, a translation file, a generated client or a migration number is touched by many changes. Give such a file to one piece, and let the others wait for it.

## 2. Look at the machine

```
node <plugin root>/scripts/room.mjs
```

The plugin root is the directory two levels above this `SKILL.md`.

It reads how much of the processor is idle, and how much memory and disk are left. It shows who runs what, who waits and why, which simulators are on, and what would make room.

| It says | Start |
| --- | --- |
| `free` | more work, builds and tests included |
| `busy` | light work only: reading, reviews, documents, code whose tests can wait |
| `full` | nothing. Let what runs finish, or make room first, as it says |

- Ask it again before each new batch, never once for the day.
- **Never judge by the load.** Each sleeping simulator counts there as a hundred waiting jobs. A load of 300 with an idle processor is a free machine.
- Tell the user when the machine is the limit: more conversations would make it slower.

## 3. Start it

- **All at once.** Independent agents, reviews or commands go out in one message. Sent one by one, they run one by one.
- **One worktree per piece.** Never two writers in one checkout.
- **A full brief for each.** It names its files, and the files the others have.
- **Start warm.** Copy a build folder (`target`, `node_modules`) from a checkout that has one, instead of building again.
  - `cp -Rc <from> <to>` on macOS, `cp -R --reflink=always <from> <to>` on Linux. Both share the space, and fail where the disk cannot: build again then.
  - `<to>` must not exist yet, or the copy lands inside it.
  - Never copy a Python environment (`.venv`): it still points at the first checkout.
- **In a project led by conversations,** `conduct` does the splitting. `conduct.mjs lanes <n>` changes how many tasks run at once, and `--per-repo <n>` how many of them in one repository.

## 4. Heavy work starts when there is room

A build, a full test suite, an end-to-end run and a simulator are heavy. Run each one this way, in the background:

```
node <plugin root>/scripts/conduct.mjs heavy --for <who> --uses <names> -- <command>
```

- **As many run as fit.** A command starts once the processor, the memory and the disk have room for it beside the others, whoever started them. What it needs comes from what it used the last time. `--cores`, `--ram` and `--disk` say it by hand.
- **A small one passes a big one** that does not fit yet, for ten minutes. Then the big one is next.
- **What only one can use has a name:** `e2e:api`, `device:<its id>`, `port:8080`, `account:test-a`. Two commands with the same name never overlap. When a stack can run twice at once, with its own ports and data, `"machine": { "shares": { "e2e:api": 2 } }` in `grimoire.config.json` says so.
- **For something held outside of a command,** such as a simulator you tap in: `conduct.mjs take <name> --for <who> --wait`, then `give <name> --for <who>`. It runs out after 30 minutes, so nobody is blocked by one who forgot. Take it again to keep it.
- Put one command in it, never a script that sleeps or waits. One with `&&`, `cd` or a variable in front is given whole: `heavy -- sh -c 'cd api && npm test'`.
- **Run the narrow test while you work,** and the full suite once, at the end. For several pieces that land together, run the full suite once on all of them.
- While a long suite runs, do light work beside it.

### Watch each other

Conversations that share something talk to each other, and not only through the one that leads:

- Say it before you change what another one uses: a schema, a port, a test account, a fixture.
- When you need what another one holds, ask it, with `notify_when_idle: true`: you are woken when its turn ends. Never poll.
- When a test fails on something shared, ask who else was on it before you look for a bug.
- Shut down the simulator you started when your check is done, and never one that is not yours.

## 5. Keep it moving

- **Do not wait for the slowest.** Take each result as it comes, and start what it frees.
- **Review as pieces finish,** several reviewers at once, each on one piece.
- **Merge one at a time** into a branch, and check it after each merge.
- **Tidy after each landing,** so the disk does not fill.

| What you see | It means | Do |
| --- | --- | --- |
| tests fail on time limits, each time others | too much runs | start nothing, then run them again alone before you look for a cause |
| two pieces conflict at each merge | they were one piece | give both to the same conversation |
| many wait for one task | it is the bottleneck | do that one first, or split it |

## Rules

- **Faster is never less checked.** Every piece keeps its tests and its review.
- **Explore before asking; don't guess.** Which files a change touches is in the code.
- **Never stop another conversation's job** to make room.

## Output

```
Room:     free | busy | full: <why>
Together: <piece> · <piece> · <piece>
After:    <piece>, once <what> is in
Heavy:    <job> and <job> now · <job> waits for <what>
```

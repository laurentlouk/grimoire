---
name: tidy
description: Take away what finished work left behind - worktrees whose work has landed, their branches, build folders, and the servers, simulators and containers this work started - and say what stays and why. Use when the user says "/grimoire:tidy", "clean up the worktrees", "free some disk space", "remove what is done", "the disk is full", or after a pull request lands. conduct runs it after each landing. Never deletes work that exists nowhere else. Not for cleaning code (unslop), not for closing pull requests or issues (land, manager).
---

# Tidy

Work done in parallel leaves a worktree per piece, each with its own build. A few days of it fill a disk, and nobody remembers which ones still matter.

Clean as each piece lands, not once at the end. A script decides what can go, because the answer has to be read, never remembered.

## 1. See what could go

```
node <plugin root>/scripts/tidy.mjs
```

The plugin root is the directory two levels above this `SKILL.md`. Run it from the project root. It only reads, and prints one line per worktree:

| Line | Meaning |
| --- | --- |
| `goes` | Its work landed, nothing in it is uncommitted, no process uses it, and every file in it exists elsewhere. |
| `stays` | It is still needed, and the line says why. |

## 2. Take it away

```
node <plugin root>/scripts/tidy.mjs --go
```

- **What `goes` needs no question.** Its work is on the remote.
- Each worktree is read again right before it goes. One that changed since is kept.
- The local branch goes with its worktree. A commit that only its history held, such as an amended one, is kept for 30 days: `git for-each-ref refs/grimoire/tidied`.

## 3. Look at what stays

| It says | Do |
| --- | --- |
| not committed, or on no remote | Leave it. Tell the user which work it is. |
| a process uses it | Yours, and finished: stop it, then run tidy again. Anyone else's: leave it. |
| it holds what git ignores and nothing else has | Look at the files. A folder that the build makes again (`dist`) is named once in `grimoire.config.json`, `"tidy": { "builds": ["dist"] }`. A report or a recording worth keeping is copied to the project first. Then ask the user before you remove the worktree. |
| a conversation's own | It goes when that conversation is archived. Offer to archive it once its work has landed. |
| its work has not landed, or it has none yet | Leave it. Its build folders can still go: see below. |
| origin or GitHub could not be asked | Nothing is known, so nothing goes. Run it again once they answer. |
| a merge or a rebase is under way | Someone stopped halfway. Tell the user. |
| git was told to ignore changes, or it has submodules | The script cannot see all of it. Look inside, then ask the user. |
| its folder is not there | Moved: `git worktree repair <the path where it is now>`. Deleted by you: `git worktree prune`, which forgets every missing one. When its commit is on no branch, the line says so: give it a branch first. |

**Never remove by hand what the script keeps,** unless the user says so for that worktree.

## 4. When the disk is still short

```
node <plugin root>/scripts/tidy.mjs --go --builds
```

This also empties the build folders of work that is not finished, when no process uses them. The work stays. Its next build is slow, so do it when space matters more than time.

Then look at what the script does not cover, and measure before you propose anything: container images and volumes, simulators, the caches of package managers. They belong to the whole machine. Show the user the sizes, and remove only what they pick.

## 5. Stop what you started

A server, a watcher, a simulator or a container that this work started ends with it.

- Stop it by the id you noted when you started it.
- Never stop by name: another conversation may run the same program.
- Remove only the images and volumes that you pulled or made.

## Rules

- **Never `--force`,** and never `rm -rf` on a worktree. When git refuses, it has a reason: read it.
- **Never touch a main checkout,** a locked worktree, or another conversation's work in progress.
- **Say what was freed,** by the disk's own figures before and after, and what stays with its reason. Copied build folders share their space, so removing one may free little.

## Output

```
Tidy:   <n> worktrees gone · <size> freed · <free> GB left on the disk
Stays:  <worktree>: <why> …
To you: <a file only that worktree has, a cache to pick> | nothing
```

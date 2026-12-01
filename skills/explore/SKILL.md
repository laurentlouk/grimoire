---
name: explore
description: Use a released or merged build of the app the way a user would, to find the bugs before users do, and file each one. Use after a release or a merge to the default branch, or when the user says "explore the release", "use the app like a user and find bugs", "fuzz the app", "run the release check", "find what broke in v1.4", or "/grimoire:explore". Reads the repo's feature map (docs/features.json), runs every feature on its normal case, its try cases and edges it picks, and files one tracker issue per reproducible defect (searched first, with steps, expected and seen), labelled explore; then, when asked, hands each issue to implement and review. Not for reviewing a diff or a PR (review), not for building a project (orchestrate), not for a load or performance test.
---

# Explore: use the app like a user, and file what breaks

The review panel reads diffs, one change at a time. Some bugs only show when the assembled app runs: two features that disagree, an input no single change considered, output a user would misread. Find them on the build itself, from the outside, before a user does. The talk that shaped this (a team shipping thousands of agent PRs a month) runs it on every release. Agents make that cheap enough to do each time.

## 1 · The build, and its map

- **What to explore**: the tag, branch or commit the user names, else the default branch's head. Check it out in a throwaway worktree (`git worktree add --detach <tmp> <ref>`), never in the live checkout, and remove it when you are done.
- **The feature map**: `docs/features.json` in the repo (`node <plugin root>/scripts/features.mjs check --repo <worktree>`): each feature's name in the user's words, how a user reaches it (`how`), the code that serves it and the cases worth trying (`try`), with the `run` commands. When there is none, find how to run the app from its README, package manifest or Makefile, list its features yourself, and offer to save that list as the map (the format is in `scripts/features.mjs`). Say in the report that the map was missing.
- **The user flows maps**, when the project keeps them (`docs/architecture/*.flows.json`, `/grimoire:user-flows`): walk each journey from a start to every end, and try to break each rule. A rule the map itself breaks comes with its path (`graph.mjs flows check`): replay it first. An outcome the map does not show is a defect of the app or of the map; say which.
- Explore before asking; don't guess. What the app should do comes from the spec, the docs, the feature names and the app's own messages, never from what the code happens to do.

## 2 · Run it like a user

One feature at a time, from its `how`:
1. The setup once (`run.setup`); a server started under a time limit (`run.start`, then `run.url`), and stopped before you finish.
2. Its normal case, then each `try` case.
3. Two or three edges you choose for that feature's inputs: empty, one, the largest value the type holds (2^53 for a JavaScript number), a malformed or truncated file, control characters and right-to-left text, a duplicate, the same command twice.
4. For a UI, the built-in browser or the simulator when the session has one (a screenshot of what you saw is the evidence); never install a browser for this.

Judge what you see: output, exit code, what a user would read. A crash, a hang, a wrong result, an exit code that says success on a failure, or output a user would misread is a defect. Run each defect a second time from a clean start: a defect you cannot reproduce goes in the report as seen once, never as an issue.

Bound the session: about 30 runs or 20 minutes unless the user gives a budget. Say which features and cases you did not reach.

## 3 · File each defect

- **Search first.** The tracker's open issues for the same feature and symptom: on a match, comment with the new reproduction instead of opening a second issue.
- **One issue per defect**, titled in the user's words ("summary prints a negative total past 2^53"), labelled `explore` and `bug`. The body: the steps (the exact command or URL, the input), what was expected and where that comes from, what was seen (output, exit code, a screenshot), the ref explored, and the defect's class and the check that would have caught it (as `workflows/briefs/review.md` names them). Never paste a secret, a token or a user's data.
- A tracker you can only read: no issue; list each defect in the report as an issue ready to file.

## 4 · Report, then hand off

Report in one screen: the ref, features run out of the map's total, each issue filed (its link) or commented, what was seen once and not reproduced, and what was not covered and why. The classes feed `crystallize`: a class that keeps coming back becomes a check.

Then stop, unless the user asked for the fixes. When they did, take each filed issue through `implement` and `review`, one at a time. A fix PR is merged only by a person, unless the repo opted into auto-merge for explore fixes (`review`'s "Auto-merge" section). Never merge one any other way.

Run it after each release: a scheduled task the user sets up (a desktop task, or the manager's daily schedule) can start it on the newest tag.

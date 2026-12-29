---
name: help
description: Say which grimoire skill fits what the user wants to do next, from where the project stands. Use when the user asks "which skill should I use", "what do I run next", "where am I in the pipeline", "what can grimoire do", "help", or "/grimoire:help", or describes a goal without naming a skill. Reads the project's state (setup, specs, plans, open pull requests, loop runs), matches the goal to one skill, and answers with the command, why, and what comes after. Read-only, and it never starts the skill itself. Not for running a skill the user already named.
---

# Help

Point the user to the one skill that fits their next step. Read where the project stands, match it to their goal, and answer in a few lines.

1. **Read the goal.** Take the user's words as they are. If they named no goal, the goal is "what next?".
2. **Read where the project stands.** Read only, a few calls:
   - `grimoire.config.json` and `AGENTS.md` at the project root: is the harness set up?
   - The newest file in `docs/specs/`, and whether a plan in `docs/plans/` cites it.
   - The open pull requests on the current branch (`gh pr list --head <branch>` when the repository is on GitHub).
   - `.grimoire/runs/`: did a run stop halfway?
3. **Pick one skill** from the tables below. When two fit, pick the earlier one in the pipeline.
4. **Answer** in the format under *What you answer*. Start nothing: the user runs the skill.

## Where the project stands

| What you found | Next |
| --- | --- |
| No `grimoire.config.json` and no `AGENTS.md` | `/grimoire:setup` |
| An idea, but no spec for it in `docs/specs/` | `/grimoire:roast <idea>` |
| A spec that no plan in `docs/plans/` cites | `/grimoire:to-plan` |
| A plan whose slices are not in the tracker yet | `/grimoire:to-issues` |
| Issues ready to build, one at a time | `/grimoire:implement <issue>` |
| Issues ready to build, the whole project | `/grimoire:conduct` |
| The same, when the user asks for the closed loop by name | `/grimoire:orchestrate` |
| A run in `.grimoire/runs/` that stopped halfway | the skill that led it, on the same project: `/grimoire:conduct` when its `run.json` says `engine: "conduct"`, else `/grimoire:orchestrate` |
| A branch built, not yet run on the real app | `/grimoire:verify` |
| An open pull request not reviewed yet | `/grimoire:review` |
| A reviewed pull request held up by CI, conflicts or open threads | `/grimoire:land` |
| A merged pull request whose review threads taught something | `/grimoire:crystallize` |
| A release just shipped | `/grimoire:explore` |

## What the user wants to do

| The user wants to | Use |
| --- | --- |
| Write code test-first | `/grimoire:tdd` |
| Fix a bug whose cause is not clear | `/grimoire:debug` |
| Move code to another language, library or API with the same behaviour | `/grimoire:port` |
| Do several independent things at once | `/grimoire:parallel` |
| Free disk space, remove the worktrees of finished work | `/grimoire:tidy` |
| Dispatch one team agent or scout from the roster | `/grimoire:launch-agent` |
| Know what is urgent, or what to hand to AI | `/grimoire:manager` |
| See why the loop did what it did | `/grimoire:logs` |
| See the code's structure, callers, hotspots | `/grimoire:graph` |
| Draw the architecture | `/grimoire:architecture` |
| Map the stored data | `/grimoire:data-model` |
| Map what users see and do | `/grimoire:user-flows` |
| Clean code that reads badly: comments that restate it, AI slop, drift from the architecture | `/grimoire:unslop` |
| Write or rewrite a skill, brief or README | `/grimoire:writing` |
| Understand why the loop replanned | read the `adaptive-replanning` skill: the loop applies it, nobody runs it |

## Rules

- **Explore before asking; don't guess.** Read the project's state before you recommend. Ask only when the goal itself is unclear, and then ask one question.
- **One recommendation.** Add a second only when the user's goal truly splits in two.
- **Never start the skill.** The user runs it, or tells you to.
- **Say when nothing fits.** If no skill covers the goal, say so in one line, and say what to do instead.

## What you answer

```
Next:  /grimoire:<skill> <arguments>
Why:   <one line, from what you found in the project>
Then:  /grimoire:<the skill after it>
```

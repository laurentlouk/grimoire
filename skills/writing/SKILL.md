---
name: writing
description: The house style for the Markdown that people and agents read in grimoire and in the projects it runs in - skills, agent definitions, briefs, personas, templates, READMEs. Use when creating or rewriting one of them, when one reads like a wall of text, or when crystallize creates or patches a skill. Short sentences with one idea each, structure over prose, and a rewrite never changes what the text makes an agent do. Not for code comments, commit messages, records like the changelog, or chat replies.
---

# Writing

How grimoire writes the text people and agents read. A skill is read by a model on every run and by a human when something goes wrong. Both read faster when each sentence holds one idea.

The rule is checked: `scripts/check-drift.mjs` fails on any prose sentence over 60 words in skills, agents, briefs, personas and templates (`scripts/style-check.mjs`). The rest of this page is judgement the check cannot make.

## The style

1. **One idea per sentence.** Most sentences stay under 25 words. Split a sentence that chains colons, semicolons and parentheses.
2. **Lead with what to do.** Imperative voice, plain words. "Read the code", not "The code is to be read".
3. **Structure over prose.**
   - Several rules in one paragraph become bullets.
   - Steps whose order matters become a numbered list, with a bold step name: `1. **Write the failing test.** ...`
   - A choice that maps situations to actions, or values to meanings, becomes a small table.
4. **Short paragraphs.** A blank line between ideas, a heading every screen or so.
5. **Open with a short summary.** One to three sentences on what the file is for and when to use it.
6. **Plain words.** Keep grimoire's own terms: they are names of things (delta, reach, slice, gate, lane, scout, WorkItem, STRICT, FAST). Explain any other term the first time, or drop it.
7. **Short examples stay inline.** A parenthesis with two or three examples is fine. A longer list becomes bullets.
8. **No filler.** No "In this section we will", no marketing tone, no emojis in skills and briefs.

## A skill's shape

| Part | What goes there |
| --- | --- |
| Frontmatter | `name` (the directory's name) and `description`: what it does, when to use it, and when not to. The description decides when the skill triggers, so name the words a user would say. |
| Summary | One to three sentences under the title. |
| Steps | A numbered list when the work has an order. Each step starts with a bold verb phrase. |
| Rules | Bullets, grouped under a heading when there are more than six. |
| Output | What the skill returns or prints, with its exact format in a fenced block. |
| `evals/evals.json` | At least three cases: one that should trigger, one that should not, one edge case. |

A brief or a persona has the same shape without the evals.

## Rewriting an existing file

Rewrite for the reader. Never change what the file makes an agent do.

1. **Keep the frontmatter byte for byte.** The description drives triggering and the evals.
2. **Keep every instruction at its strength.** Every rule, condition, exception, number, path, command, flag, status name and output format survives. never, always, only, must, should, may, unless and when stay as they were. Rephrase, reorder, split, bullet: yes. Change the meaning: no. When unsure, keep the original words.
3. **Leave the verbatim zones alone.** Fenced blocks, JSON shapes, scripts a scribe runs, line formats an agent must print, template text an agent copies, and quoted examples keep every byte.
4. **Keep the headings other files cite.** Search the repository for a heading's text before renaming it. Tests, code and other files point at headings.
5. **Keep the phrases tests match.** Before editing, find the tests that read the file and note every string they look for.
6. **Keep machine-read structures.** Tables and sections a script parses (the roster in `AGENTS.md`, the briefs table, the policy defaults, each persona's `## Scope`) keep their shape.
7. **Drop a sentence only** when the same file states the same rule elsewhere. Repetition across files is deliberate: "Explore before asking; don't guess" lives in every definition on purpose.
8. **Check it.** Go through the original sentence by sentence and find each instruction in the new text. Then run the tests that read the file, `node scripts/style-check.mjs <file>` and `node scripts/check-drift.mjs`.

## Before and after

Before:

> When the implementer returns NEEDS_CONTEXT (which it does when a fact it needs is neither in the brief nor discoverable in the code, schemas or history), the resolve rung dispatches the scout the question's shape calls for: where/how questions go to the codebase-scout and contract questions to the contract-checker, while security and performance questions go to their own scouts.

After:

> The implementer returns `NEEDS_CONTEXT` when a fact it needs is neither in the brief nor discoverable in the code, schemas or history. The resolve rung then picks a scout by the question's shape:
>
> | Question | Scout |
> | --- | --- |
> | where or how | `codebase-scout` |
> | contract | `contract-checker` |
> | security | `security-scout` |
> | performance | `perf-scout` |

Every condition and every route survives. Only the shape changed.

## What this skill is not for

- Code comments, commit messages and chat replies follow their own conventions.
- Records stay as written: `CHANGELOG.md`, specs, plans and crystallize reports are history, not instructions.

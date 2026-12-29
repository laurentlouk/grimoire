# evals/ (GENERATED)

This directory is **generated** from `skills/*/evals/evals.json` by `scripts/build-evals.mjs`. Do not edit it by hand:
edit the skill's `evals.json`, then run `node scripts/build-evals.mjs`. CI runs `node scripts/build-evals.mjs --check`,
which fails when this tree is stale.

Layout (the `claude plugin eval` format): one case per `<skill>-<id>/`, with `prompt.md` (frontmatter: tags
`[<skill>, positive|negative|edge]`, turn and time limits; body: the query) and `graders/`:

- `trigger.md`: `tool_used` on `Skill` for the skill (bare or `grimoire:`-namespaced). For a negative case it is
  `min: 0`, `max: 0`, `arm: both`: the skill must not fire.
- `expect-NN.md`: one `llm` grader per expectation, a PASS/FAIL rubric over the transcript.

Run: `claude plugin eval .` from the plugin root (filter with `--tag <skill>` or `--case '<skill>-*'`).
Each run writes `evals/results/<timestamp>/`, which is git-ignored.

The pre-push check (`npm run hooks` once per clone) runs the same `--check` on every pushed commit, with no model
and no key. Running the cases is manual and paid, and needs the command-line `claude` signed in.

| Skill | Cases | Positive | Negative | Edge |
| --- | --- | --- | --- | --- |
| adaptive-replanning | 4 | 1 | 1 | 2 |
| architecture | 7 | 1 | 2 | 4 |
| conduct | 7 | 1 | 1 | 5 |
| crystallize | 11 | 1 | 1 | 9 |
| data-model | 7 | 1 | 2 | 4 |
| debug | 3 | 1 | 1 | 1 |
| explore | 3 | 1 | 1 | 1 |
| factory | 14 | 1 | 2 | 11 |
| graph | 8 | 1 | 3 | 4 |
| help | 3 | 1 | 1 | 1 |
| implement | 12 | 1 | 1 | 10 |
| land | 8 | 1 | 1 | 6 |
| launch-agent | 5 | 1 | 1 | 3 |
| logs | 7 | 1 | 1 | 5 |
| manager | 11 | 1 | 1 | 9 |
| orchestrate | 22 | 1 | 2 | 19 |
| parallel | 3 | 1 | 1 | 1 |
| port | 3 | 1 | 1 | 1 |
| prototype | 8 | 1 | 2 | 5 |
| review | 19 | 1 | 1 | 17 |
| roast | 12 | 1 | 1 | 10 |
| setup | 20 | 1 | 2 | 17 |
| sigma | 15 | 1 | 1 | 13 |
| tdd | 10 | 1 | 1 | 8 |
| tidy | 3 | 1 | 1 | 1 |
| to-issues | 7 | 1 | 1 | 5 |
| to-plan | 4 | 1 | 1 | 2 |
| unslop | 8 | 1 | 3 | 4 |
| user-flows | 4 | 1 | 1 | 2 |
| verify | 3 | 1 | 1 | 1 |
| writing | 3 | 1 | 1 | 1 |

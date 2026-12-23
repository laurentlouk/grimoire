# Review personas — the lenses of the loop's review panel

One file per persona.

`orchestrate-loop.js` keeps only the *structure*: id, name, stage, appliesTo (what the scheduler needs to pick a panel). The *lens* an agent reads lives here, so `crystallize` can sharpen it after a PR, e.g. when a reviewer finding exposed a blind spot.

## Stages

| Stage | Runs | Judges |
| --- | --- | --- |
| `spec` | per task | fidelity |
| `quality` | per task | the build-safety core a dependent task would inherit |
| `terminal` | once per repo, at project end | the whole integrated branch |

A persona whose `appliesTo` is empty is never drawn by tag:

- `contract`: the STRICT policy promotes it into a task's quality stage (`policies.promote`, see `workflows/policies.md`).
- `merged-tree`: the final review of a project branch draws it, once the base is merged in (`workflows/project-branches.md`).

## Tags, not names

`appliesTo` matches on a repo's **tags**, never its name. Set `args.repos[].tags` to `backend`, `mobile`, `web`, `infra`, `cli`, or your own. A persona simply never fires for a tag no repo carries.

That is what makes the panel portable. Wherever it lives, a repo draws these lenses by its tags:

| A repo tagged | Draws |
| --- | --- |
| any tag | the reliability, privacy and slop lenses: slop is what the branch added that the code around it does not do, and structure it broke against the architecture the project declares |
| `mobile` | the human-interface, accessibility and store-review lenses |
| `runnable` | the runtime verifier: it runs the features the branch touched from `docs/features.json`, and its evidence goes into the PR |
| `cli`, `backend` or `infra` | the security lens: input from outside the trust boundary reaching a sink |

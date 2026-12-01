# Kit: loop vs solo comparison (2026-11-30)

Everything needed to re-run the comparison in `../2026-11-30-loop-vs-solo.md`.

- `seed/`: the sandbox repo's first commit (spec, plan, grimoire config, memory stubs, smoke test). Push it to a throwaway repo; the config names `OWNER/tallyx-sandbox`, so change `toolHints.tracker`.
- `issues/`: the bodies of tracker issues #1 (parent) to #4. #2, #3 and #4 are sub-issues of #1, labelled `slice:1` or `slice:2`; #4 is blocked by #2 and #3 (GitHub's native relation).
- `hidden.test.mjs`: the 52-case acceptance suite, never shown to either run. `TALLYX_DIR=<tree> node --test hidden.test.mjs`.
- `reference/`: a reference implementation that passes 52/52, used to check the suite against the spec.
- `measure.mjs`: cost by dispatch kind for a loop run, and for solo subagents by agent id. Set `SESSION_DIR` to the launching session's transcript directory (`~/.claude/projects/<slug>/<session>`); `GRIMOIRE` defaults to the checkout this kit sits in.
- The engine to launch is `workflows/dist/orchestrate-loop.js` (`npm run engine:build`), with `upstreamIssues: false` for a sandbox.

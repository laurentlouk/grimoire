# Phasing out

Patterns this repository is retiring, newest first. Before you copy a pattern, check it is not here. A reviewer gates a new use of one. `crystallize` keeps each `Left` current, and removes an entry once its check is active and nothing is left.

### timing: a complexity test that times one input against a fixed budget
- Instead: time the code on an input and on one 4 times as large, and fail when the time grows faster than linear (`tools/sigma/tests/growth.mjs`, 0.83.1). A deadline test keeps a fixed bound, with wide headroom (the `tdd` skill).
- Check: test: a drift-check rule that flags `ms < N` or `took < N` in a `*.test.mjs` unless its line names a deadline; proposed.
- Left: 7 on 2026-12-07: `tools/graph/tests/data.test.mjs:754`, `:2793`, `:3027`, `:3416`, `:3570`; `tools/graph/tests/data-redis.test.mjs:583`; `tools/graph/tests/graph.test.mjs:1287`.
- Why: full test runs failed on a timing case under a shared machine's load in #176 (`arch-docs`), #203 (`run-durability-hardening`) and #207 (`data-record`, 1,537 ms against 1,000). 0.83.1 moved Sigma's two checks to the growth test.

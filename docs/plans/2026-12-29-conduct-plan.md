# Plan: conduct and port

Spec: `docs/specs/2026-12-29-conduct-design.md`. One PR. Each script is written test first.

## S1. The DAG in a file (D2 to D5, D8, D9, D11, D15)

1. `scripts/conduct.mjs`: `init`, `next`, `start`, `report`, `land`, `fail`, `approve`, `answer`, `status`, `end`. One writer at a time, under a lock.
2. The run folder in the loop's format, read back by `render-logs.mjs` and `live.mjs`.
3. `scripts/conduct.test.mjs`.

## S2. Models and effort (D13, D14)

4. `modelFor` in `conduct.mjs`, with `models` in `grimoire.config.json`. Haiku and `low` are refused.
5. The roster: `model` and `effort` in `agents/*.md` and the team-agent template, `AGENTS.md`, and the drift check that holds the floor.

## S3. The conductor (D1, D6, D7, D10, D12)

6. `skills/conduct/SKILL.md` and `skills/conduct/brief.md`, the brief every conversation gets.
7. `conduct.mjs brief` and `conduct.mjs heavy`.
8. Its evals.

## S4. The factory builds through conversations (D4, D15)

9. `skills/factory/SKILL.md` steps 5 and 6. `help`, `manager` and `orchestrate` name the right skill.

## S5. Port: a workflow launched on the fly (D16)

10. `workflows/port.js` and `workflows/tests/port.test.mjs`.
11. `skills/port/SKILL.md` and its evals.

## Order

S1, then S2 and S3. S4 needs S3. S5 stands alone.

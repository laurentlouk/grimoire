---
name: to-issues
description: Break a plan into independently grabbable issues, one vertical slice each. Use after to-plan to turn a plan into tracked work in your issue tracker (Jira, Linear, GitHub Issues, or other) before building starts.
---

# Break the plan into issues

Break the plan into small tracer-bullet issues, one thin vertical slice each. A slice:

- cuts through whatever parts of the codebase it needs;
- can be demoed on its own;
- is small enough to fit in one fresh context window.

Never carve the work up by layer.

## Explore the code first

Explore the affected code first, and never guess what you can look up.

When the project has the code graph, `graph_impact` on what a slice changes gives a first list of the files it reaches and the tests on those paths. Confirm each in the code before it becomes an issue's declared files.

The files a slice touches, the tables and contracts it crosses, and the helpers it can reuse all come from the code. So an issue names them exactly, and the implementer inherits no gap to fill.

A slice's files include its wiring:

- the module that exports what its tests import;
- the file that registers or imports the new code;
- the file that routes around an import-direction rule the build enforces. Name the rule too.

Only a product, priority or trade-off decision is a question for the user. A decision the spec left open goes back to `roast`.

## Shape the slices

- **Groundwork as slice zero.** If some groundwork would make the real change easier, do that as slice zero: make the change easy, then make the easy change.
- **Expand, then contract.** For a wide mechanical change like a rename or a retype whose reach will not fit in one slice, sequence it as expand then contract:
  1. Add the new form next to the old one.
  2. Move the call sites over in batches.
  3. Only then delete the old form.

  Do not attempt it as one big rewrite.

For each slice, capture:

- a title, in the project's own vocabulary;
- who will build it;
- the files it touches;
- what success looks like;
- its dependencies;
- its order (smallest first).

## The data model changes each slice makes

This applies when the design has a delta beside its spec: `docs/specs/<date>-<topic>.delta.json`. The delta holds what the design changes in stored data, each change given its slice by `to-plan`.

Each issue names its slice's changes from the delta, one line each: the change's id, the op, the target and why (`isbn` · add `api:db/books.isbn` · search by isbn).

Its implementer then inherits exactly which tables, columns, keys, indexes and foreign keys it touches. The loop's hydration copies the same changes into its brief.

- A change no slice owns goes back to `to-plan`.
- A change that looks wrong goes back to `roast`.
- Never edit the delta here. Its changes are acknowledged as written.

## Sign-off, then the issues

Show the proposed breakdown as a numbered list, and get the user's sign-off before you create anything. Then take them one issue at a time.

Create one issue per slice in your tracker (Jira, Linear, GitHub Issues, or other). Each issue is:

- linked to the parent project or ticket;
- tagged with its slice number;
- joined to the others with block and is-blocked-by links, so nothing runs ahead of an unmet dependency.

Ordering is a default, not a straitjacket. Any issue whose blockers are all done is fair to pick up, so work the frontier.

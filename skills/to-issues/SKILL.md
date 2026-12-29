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

## The screens each slice builds

This applies when the design has a folder of artboards beside its spec: `docs/specs/<date>-<topic>.design/`, or a prototype's `<variant>.design/`.

Each issue names the artboards of role `new` or `changed` its slice builds, one line each: the file, then its state or its route (`Paid.dc.html` · `/paid`). The implementer builds each one exactly as it is drawn, and the built screen is compared with it.

An artboard no slice builds is a gap. Give it to a slice, or take it back to `to-plan`.

## Every line of the spec has its issue

The work is done when the spec is, not when the issues are. So before the sign-off, read the spec once more, line by line: its goals, its decisions, its slices, its edge cases and failure modes.

- Each one names the issue that builds it, in that issue's success criteria.
- One that no issue builds gets an issue, or joins the slice it belongs to.
- One the spec leaves out on purpose needs nothing.

## What only a person can test: one last issue

Some checks need a person: a payment with a real card, a store submission, a look at a physical device. Never put one in a slice's issue. It would keep that issue open, and everything behind it.

1. Put every such check in ONE issue for the whole project, its last one. Each check is a step with what the person should see.
2. Label it `grimoire:human-test`. Create the label when the tracker has none.
3. Link it as blocked by the slices it tests. It blocks nothing: never link another issue as blocked by it.
4. In the slice's own issue, write what stands in for the person: a fake, a sandbox, a recorded answer. That is what its tests run on.

The loop never builds that issue, and never waits for it. With no such check, create no such issue.

## Sign-off, then the issues

Show the proposed breakdown as a numbered list, and get the user's sign-off before you create anything. Then take them one issue at a time.

In a factory run, the owner's pick is the sign-off: create the issues without asking.

Create one issue per slice in your tracker (Jira, Linear, GitHub Issues, or other). Each issue is:

- linked to the parent project or ticket;
- tagged with its slice number;
- joined to the others with block and is-blocked-by links, so nothing runs ahead of an unmet dependency.

Ordering is a default, not a straitjacket. Any issue whose blockers are all done is fair to pick up, so work the frontier.

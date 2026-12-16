---
name: tdd
description: Test-driven development discipline. Red, green, then refactor, one behavior at a time, tested through the public interface. Use when building a feature or fixing a bug test first.
---

# Test-driven development

Build one behavior at a time. The test comes first, never bolted on afterwards.

1. **Write one failing test** for one behavior.
2. **Watch it fail,** for the reason you expect: the wrong value, not a typo or a missing import. The review runs your tests again with the old source put back (`review`, *Do the changed tests fail without the change?*).
3. **Write the least code that makes it pass.**
4. **Refactor** (see *Refactor only on green*).
5. **Do the next behavior the same way.** Let each test follow from what the last cycle taught you.

Don't write all the tests up front and then all the code. Tests written in bulk only check behavior you imagined. They tend to pin down the shape of things rather than what the user actually needs.

## What a good test looks like

It checks behavior through the public interface: the same entry point a real caller uses. It ignores whatever sits behind it.

It reads like a specification ("a user can claim a reward once per session"). It stays unchanged when you rework the code underneath.

**Assert the whole value, not its shape.** Compare against the full result, `toEqual(['a', 'b'])` or the complete object. Not a loose `typeof x === 'object'` or "the list isn't empty".

**The expected value has to come from somewhere independent**: a literal you know is correct, a worked example, the spec. If you build it the same way the code does, the test passes by construction and proves nothing.

### When the code models another tool's output

Sometimes the code models what another tool writes or an engine stores: a generated migration or snapshot, a schema dump, a catalog, a serializer's output. Then that tool's own output is the independent value.

1. Run the tool at development time, in a throwaway container when it needs a server.
2. Commit what it wrote as a golden fixture the tests read, so CI stays hermetic.
3. Throw the container away after (`--rm`), and remove only the images you pulled.

Reading about the tool is not running it. Readers written from the tool's documented behaviour reported false conflicts on schemas the tools themselves had generated in sync.

A check that mirrors another system's rule (a limit, a tokenizer, a validator whose rule is not documented) holds an invariant: it never refuses an input that system accepts.

- Test that invariant over the whole input domain when it is finite (every character, every status code), or with a property test when it is not.
- Once two counterexamples have each been patched, stop patching. State the invariant, test it, and keep the counterexamples as example tests.

### When the defect was found on real code

The failing test copies the real case's shape: its chain of calls, its wrappers, its patterns, its sizes. A shortened case can pass while the real one still fails.

1. Write the fixture from the real code, renamed but whole.
2. Watch it fail for the reason the real case fails.
3. Once it passes, run the fix on the real case too, where it can be run, before you call it done.

A fixture that typed `user.set_photo(None)` on a `&mut User` parameter passed. The real call sat behind five steps, `?`, `.await` and `let Some(mut user) = … else`, and three limits hid there.

## What to avoid

- Mocking your own modules.
- Testing private helpers.
- Asserting how often or in what order something was called.
- Reading the result through a side channel instead of the public interface.

The tell is a test that breaks when you rename an internal function, even though the behavior never changed. That test was measuring the implementation.

## Mocking

Mock only at the edges:

- outside APIs;
- the clock;
- randomness;
- sparingly, heavy services like a database or a queue. A real instance is better when you can run one.

Never mock code you own.

Keep the edges swappable:

- Pass dependencies in instead of building them inside.
- Give each external call its own small interface, so a mock returns one fixed shape with no branching.

## Input you do not control

Where the input comes from decides how far the tests go:

| The code reads | What to test |
| --- | --- |
| Input from outside its users' trust boundary: a repository it is pointed at, an upload, a network payload | Two more kinds of test, below: time the hostile shapes, and follow a planted secret. Write them as you build the code; don't leave them to the review. |
| Input people hand their own tool: a CLI reading their own file | The behaviours the spec names, one case each plus the obvious edge. Run no timing campaign, property run or mutant unless the task asks for one. An invariant or a state machine the code holds still gets its one property test (below). |

### Time the hostile shapes

Build each shape the code can meet at a size where quadratic work takes seconds.

Assert a bound with wide headroom, so a loaded machine never fails it: 100× what the linear code takes (measured once), and far under what quadratic work takes.

Better still, assert no wall-clock bound at all:

- count the work (steps, comparisons, nodes visited); or
- run n and 2n, and assert the ratio stays near 2, never near 4.

The shapes, and what the code needs to survive each:

| Shape | The fix |
| --- | --- |
| Two quantifiers that can match the same text (`\s*` runs side by side over a long run of blanks) | One pattern per span, or a hand scan |
| Deep nesting (JSON, YAML, code 20,000 levels deep) | A depth cap, and one walk down the tree carrying context, never up a node's parents for each node |
| A lookup in a growing list for each item (an interpreter finding a column per statement) | A map by name |
| Anything that expands (spreads, includes, aliases, globs, recursive types) | A cycle guard, a memo and a work budget; a glob matched folder by folder |
| A cache keyed by a path as written | Key it by the real path |
| One fact attached to every candidate | Cap the fan-out and say "and N more" |

### Follow a planted secret

Build a fake secret at runtime. Put it wherever a literal can sit: a value, a default, a quoted string in an unknown dialect, a malformed file.

Assert it reaches no output:

- the store and its write-ahead log;
- tool answers;
- the rendered page;
- error notes.

Keep names and structure, never a literal's value. An error gives a position, never the text: a JSON parser's own message quotes the input around the error.

## A process, a lock, or a file written in steps

Code that starts another program, waits on a service, holds a lock or writes a file in steps can leave things behind when it is cut short. Write these failing tests as you build it; don't leave them to the review.

| The code | The failing test to write first |
| --- | --- |
| Waits on another process or a service | A child that never answers. The call returns near its deadline, with an error that names what timed out. |
| Starts children | SIGINT, then SIGTERM, mid-run. No child or process group outlives it. |
| Holds a lock, or writes `<name>.part` then renames it | Interrupt it, and make a step throw. The lock is released, and no partial file is left. |
| Writes to a path it builds | A symbolic link planted at that path first. It refuses, and nothing lands where the link points. |
| Enforces a limit: a blocked network, a size cap | The limited thing is attempted, and it never happens. Observing it is not enforcing it. |
| Decides on a measurement: a frame, a score | The measurement is missing, or `NaN`. It fails, and never passes. |

## Invariants and state machines: one property test

Examples check the cases you thought of. When the code holds an invariant or a state machine, add one property test beside the examples.

- **An invariant**: a total that must balance, an order that must be kept, a parse that must round-trip, an operation that must be safe to repeat.
- **A state machine**: transitions only along allowed edges, no state unreachable.

The test has four parts:

- **The generator**, seeded from a fixed number, printed when the test fails so the case replays. Random inputs shaped like real ones, plus the edges: empty, one, the largest value the type holds, duplicates, a value at each boundary.
- **The size**: a few hundred cases, well under a second, run by the normal suite.
- **The property itself**, asserted on every case: `parse(format(x))` equals `x`, the sum of the parts equals the total, applying the operation twice equals applying it once, every step of a random walk through the machine lands on an allowed state.
- **On a failure**, shrink by hand once (drop elements, halve numbers), and keep the small case as an example test.

Write the generator with what the project already has. Use a property library only if the project already depends on one. Never add one for this.

This is one test, not a campaign. Timing runs and mutants stay for input you do not control.

Model checking (TLA+, Alloy) or proofs (Lean, Coq) belong only where the project already uses them, or where the task asks for one.

## Refactor only on green

Once the tests pass, tidy up:

- remove duplication;
- hide complexity behind a small interface;
- move logic next to the data it uses.

Run the tests after each step. Never refactor while a test is red. Get to green first.

Before you move on, a test should:

- describe behavior rather than implementation;
- use only the public interface;
- survive a refactor;
- assert an independent value;
- rest on the least code needed to pass, with nothing speculative added.

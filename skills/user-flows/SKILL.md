---
name: user-flows
description: Draw the product from the user's side as a checked map, in grimoire's own format and page. States are what a user sees (a screen, a result, an error), steps are what they do or what happens to them, each tied to the code that serves it, and the rules the team agrees to ("a stack trace is never shown", "from anywhere the user can get back home") are checked with the shortest path that breaks each one, a path the app is then replayed on. Use when the user says "draw the user flows", "map what a user goes through", "a diagram from the user's perspective", "user journey map", "what can a user reach", "update the user flows", "/grimoire:user-flows"; also when a design changes what users go through (roast drafts the delta's flows changes from it), or graph_changes, the check or the runtime verifier says the map and the app disagree. Not for how the system's parts call each other (architecture), not for stored data (data-model), not for one screen's design (that is the design source).
---

# User flows: the product as its users go through it

An architecture diagram shows the parts of the system and what each calls. It cannot say what a person sees, what they can do next, or which outcome must never happen to them.

A user flows map does. It is one JSON file, `docs/architecture/<name>.flows.json` (`graph.architectureDir` moves the folder). The graph page (`/grimoire:graph`) draws every map there in its **User flows** tab, checked against the code on each render.

The format is grimoire's own. Its reference is the header of `tools/graph/lib/flows.mjs`.

## The map

### States

What the user sees or is in, in their words: "Summary table shown (exit 0)", "Cart with items", "Signed out". Never a variable, a function or a file name; the check warns on one.

A state names its code:

- `screen`: a screen the graph found, as `graph_routes` lists it;
- `feature`: an id of the repo's feature map, `docs/features.json`;
- `sources`: `repo:path:line`.

Mark where the user comes in (`start`), and where they may stop (`end`). Any other state with no way out is a dead end, and the check says so.

### Steps

What the user does ("you run summary for a month"), or what happens to them ("the file cannot be read", `by: "app"`). Its condition goes in `when`, in their words ("[the month adds up past 2^53 cents]").

Two steps that move the user the same way are one arrow.

### Groups

The phases of the journey, coloured (`cyan`, `emerald`, `violet`, `amber`, `rose`, `orange`, `slate`).

### Rules

What the team agrees must hold. Each is `{ id, says, … }` with exactly one of:

| Kind | Means |
| --- | --- |
| `never: [states]` | The user never reaches one of them. Draw the forbidden outcome as a state ("A stack trace shown") that no step reaches. Out of reach is the rule holding, and the check does not warn about it. |
| `always: state` | From every state the user can reach, they can still get to this one. |
| `after: { state, requires: [states] }` | This state only after one of those. |

A rule is never weakened to make it hold. When the map breaks one, either the product is wrong or the rule is, and that is the user's call.

### Film

How video out films the journey, when a run reaches it. The optional `film` field names it:

| The app | `film` |
| --- | --- |
| A native iOS app | `{ "test": "<target>/<class>/<method>", "project": "<path>.xcodeproj", "scheme": "<name>" }`: its UI test, replayed on the simulator. The project's path is from the project root. |
| A web app | `{ "walk": "<name>.walk.json" }`: a walk file in `reel walk`'s format, from the map's folder. |

Both paths stay inside the project: one outside it, or a link out of it, is refused.

The check ignores the field. A flow a run reaches with no `film` shows only a row in video out, which names the missing test.

### About 20 steps per map

More is unreadable:

- merge states that behave alike;
- drop what the user does not need to see;
- split one journey from another;
- list in `hidden` the steps the drawing leaves out, in words.

## 1 · Draft or write

| What you map | How |
| --- | --- |
| **An app with screens** (Expo Router, React Navigation, Next.js pages, routes the graph finds) | `node <plugin root>/tools/graph/graph.mjs flows draft` writes one map per app (`app.flows.json`, or `<repo>.flows.json` each). Every screen is a state, grouped by its folder. There is one step per navigation the code shows and per condition, tabs included. A step comes from each screen that reaches the navigation: its file, a component or hook it uses, a layout above it. A way in no screen reaches (a deep link, the not-found screen) comes from an *Outside the app* state. A step's `when` is the code's condition and its label the trigger (`you tap "Pay"`). Every label is a guess. Refine it (step 2). |
| **A CLI, an API, or an app the graph finds no screen in** | Write the map yourself from the spec, the README and the feature map. The states are its outcomes: every output and exit code the spec allows, and the errors it names. |

Explore before asking; don't guess. What the user sees comes from the code at the `path:line` you cite and from the spec, never from a name.

## 2 · Refine by reading the code

For each state and step, open the code that produces it: the screen's component, the CLI's exit paths, the handler that answers. Then:

- Rename it for what the user sees.
- Say each step's condition in the user's words ("[signed out]", "[the cart is empty]"), from the code's `when`. Keep every condition: two conditions that lead to different screens are two steps.
- Add what no screen shows: an error message, an empty state, a confirmation.
- Merge screens that are one state to the user. Split one screen that shows two (a cart empty and with items).
- For each step out of *Outside the app*, say what brings the user in (a link in an email, a notification, a universal link), from the code at its source.
- Split a large draft by journey; its groups are a start. Each map keeps the screens it draws, and the check counts a screen drawn in any map of the folder.
- Tie each state to its screen, feature or source.

Then write the rules the spec and the team already state ("exit codes 0, 2, 64, 66 only", "a paid order never shows Pay again"). Ask the user only for a rule nobody wrote down.

## 3 · Check it

`node <plugin root>/tools/graph/graph.mjs flows check` (exit 1 on an error). It reports:

- **the shape**: ids and references, a start, every state reached from one, no dead end, labels in the user's words, the step count;
- **the code**: a `screen` the graph never found (with the nearest names), a screen no map draws, a source or a feature that does not exist. Then what the code does that the map leaves out: a navigation no step draws, a step the code guards that states no condition, a way in from outside the screens that no step draws. And how many steps between screens the code confirms;
- **the rules**: each holds, or breaks with the shortest path of steps from a start, in the user's words.

Fix every error. A warning is fixed or answered in a `note`.

## 4 · Replay a broken path against the app

A rule broken on the map is a claim about the product. Replay its path in the app, one step per arrow: run the commands, take the taps. Use the built-in browser or the simulator when the session has one; never install one.

| The replay | What it means |
| --- | --- |
| **It happens** | A defect. Say so, with the path as its reproduction. File it or fix it as the task asks (`explore` files, `implement` fixes). |
| **It does not happen** | The map is wrong until you show otherwise. Find the step the app does not take, and fix the map. |

## 5 · Keep it true

- **A design that changes what users go through** (`roast`): its delta beside the spec gets a `flows` list. It has the same change shape as its data and architecture changes, with targets `[<map>/]state:<id>`, `[<map>/]step:<from>-><to>[#<label>]` and `[<map>/]rule:<id>`. `graph_changes` with the delta gives each its state (planned and built, pending, built differently). It also lists what a branch changed in the maps that no change planned.
- **Each change that touches a flow** updates the map in its branch, and the check passes before the PR (`implement`).
- **Before a run and after it**, `scripts/change-review.mjs` puts the planned flows changes beside the data model's and the architecture's, then what drifted, for the user to acknowledge (grimoire-live pops it up). Its pages draw them over the map:
  - `before.html`, with the proposed states and steps as ghosts, and the rules as the plan would leave them;
  - `recap.html`, with what was built, built differently, or done outside the plan.

  The discovery page (`graph.mjs render --view discovery`) shows the maps as they are.
- **The runtime verifier and `explore`** walk the paths a change touches (`graph.mjs flows touched --base <ref>`): each touched state and step with the path from a start, and every rule to try to break in the app.

## Hand off

Give the user:

- the page (`/grimoire:graph`, User flows tab);
- each map with its state, step and rule counts;
- every rule with its status: it holds, or it breaks (its path, and what the replay showed);
- the steps left out (`hidden`);
- the command that checks it again.

---
name: sigma
description: Sigma, the project's design board built from its code - read-only, made from what the apps really render, and changed only through Claude. It sets up and discovers a hub's apps, writes each app's components and screens as Claude Design files in git (sigma init), has a model draw each screen from its code and screenshot, brings the design files to main's code by changing only what changed (sigma update), captures them (React Native through Storybook, web through its routes), records and replays their data with the owner's consent, builds one board of all apps, compares two captures, copies an element for Claude (with MCP tools to resolve it), recaptures what a change reaches, gates a UI PR (main's baseline, a stamp, other open PRs), and commits the app's canvas to the hub before a merge. Use when the user pastes a sigma:// reference copied from the board, says "set up Sigma", "sigma init", "update the design", "sigma update", "write the canvas", "draw the screens", "sigma to-draw", "compare the artboard", "capture the app", "record the data", "copy for Claude", "recapture what changed", "show before and after", "build the board of all apps", "record the baseline", "refresh the baseline", "commit the canvas", "gate this PR", "sigma gate", "BLOCKED by the Sigma gate", "compare two captures", "is the new board the same as the old one", "what changed between these captures", "sigma compare", or "/grimoire:sigma". Not for the code graph (graph) or a visual check of one change on the real app (verify).
---

# Sigma: the design board, built from the code

Sigma replaces Figma in the long run: a read-only board of what each app really renders, where every change goes through Claude, which edits the code. Its spec is `docs/specs/2026-12-04-sigma-design.md` in the plugin.

What it does, each in a section below:

- **Set up** a hub, and run setup again to update it.
- **Init**: each app's components and screens written as Claude Design files in git, with no picture kept; a model then draws each screen from its code and its screenshot.
- **Update**: the design files brought to main's code after a change. Only what shows the change is captured, and each drawing is corrected in place: one colour changed is one colour changed.
- **Capture** each app: a React Native app's Storybook stories and its own routes on its pinned devices, a web app's pages in Chromium.
- **Data**, recorded once with the owner's yes, then replayed at every capture.
- **One board for every app**, with a "copy for Claude" reference on every element.
- **Recapture** only what a change reaches, and show before and after.
- **The gate**: a UI PR's board against main's baseline, published and stamped, with the other open PRs it overlaps.
- **Compare** two captures by content.

The plan is `docs/plans/2026-12-04-sigma-plan.md`. The plugin root is the directory two levels above this `SKILL.md`.

## A full capture: only when a person asks for it

A full capture takes every story of an app. On a large app it takes an hour per platform, holds the simulators and slows the machine. The owner's rule (2026-12-17): Sigma never does it by itself.

- **Never pass `--full` on your own.** Not to get a stamp, not to bring a stale baseline up to date, not as a follow-up. Pass it only when a person asked for a full capture, in those words.
- **Without `--full`, a command that would take every story stops.** It captures nothing. It says how many stories, about how long, and the command to type. `capture`, `init`, `gate`, `baseline --refresh`, `recapture` and `views --capture` do this. `update` never takes every story.
- **A list of every story is a full capture too.** Never get round the stop with an `--only` that names or matches them all.
- **When a command stops, do first what needs no full capture.** Read the files it names, and pass `--accept` for those that draw nothing. Then tell the person what is left: the count, the time and the command. Wait for their answer.
- **Every story at once is a full capture, whatever asks for it:** a PR that changes the code of them all, a `recapture` after a token file's change. A board of at most `sigma.preview.max` stories (12 by default) is not.
- **Say a stale baseline in one line, and leave it.** The person decides when to run `sigma baseline --refresh`.

## Set up, and update

```sh
node <plugin root>/tools/sigma/sigma.mjs discover --hub <hub>     # what each app is, written nowhere
node <plugin root>/tools/sigma/sigma.mjs setup --hub <hub>        # its questions; nothing is written
node <plugin root>/tools/sigma/sigma.mjs setup --hub <hub> --answers '<json>'
```

- **Ask the owner setup's questions,** then pass the answers. `--yes` takes every default, and never says yes to recording data.
- **Run setup again to update.** It asks only what is new: a new app, a data source with no decision, a creative-development candidate not decided yet. A candidate the owner kept is recorded in the app's `creative` as `include`, an excluded one as `exclude`, so neither is asked again.
- **Setup never edits an app.** It writes only in the hub: the `sigma` block of `grimoire.config.json`, and each app's `sigma/<name>/` configs.
- **A React Native app needs Sigma's hook** (`tools/sigma/app/CONTRACT.md`). The optional `require("@grimoire/sigma-runtime")` may sit in `.storybook/preview` or in a module it imports, such as `utils/sigma.ts`. Setup names what is missing: the require inside a `try`, the preview's import of it, or its decorator. Show the owner the lines it prints.

## Init: the app's design files in git

```sh
node <plugin root>/tools/sigma/sigma.mjs init --hub <hub> [--app <name>] --status [--json]   # where each app stands, and its next step; nothing is written
node <plugin root>/tools/sigma/sigma.mjs init --hub <hub> --dry-run    # the capture's plan; nothing is captured or written
node <plugin root>/tools/sigma/sigma.mjs init --hub <hub> [--app <name>] (--full | --only <state>[,<state>…]) [--platform ios|android] [--resume] [--lock-wait <seconds>]
```

Run it after setup, once per hub. Its specs are `docs/specs/2026-12-10-sigma-canvas-design.md` and `docs/specs/2026-12-11-sigma-init-to-the-end-design.md` in the plugin.

### The chain: init runs to the end

When the owner asks for init, the session runs every step, in this order, until each app's status says `done`. A step already done is skipped, so a stopped run resumes where it stopped, and nothing captured is captured again.

1. **Read the status:** `sigma init --status --json`. Each app names its `next` step, and its numbers: the frames to draw, the agents and the tokens they cost, the copies, each document's publish state, the pictures kept.
2. **Show the owner the estimate** before the first draw: the frames, the agents and the tokens, per app. Go on at their word.
3. **Run the app's next step,** then read the status again:
   - `init`: with no canvas yet, the app needs one full capture. Run `sigma init --app <name>`: it prints how many stories and about how long, and captures nothing. Show that to the owner. Add `--full` only once they ask for the full capture. When frames left to draw have no brief, `--only <those states>` captures them alone.
   - `update`: the app's code moved on since the commit the canvas stands for. `sigma update --app <name>` captures only what changed and corrects it in place (see "Update", below).
   - `draw`: the draw workflow (below).
   - `twins`: `sigma twins --app <name>`.
   - `views`: the app's screens at its device views (below): each view captured, then all written. Their frames then go back to `draw`.
   - `publish`: send the Design System, then the screens canvas (see "Publish to Claude Design", below).
   - `cleanup`: `sigma init --app <name> --cleanup`.
   - `done`: nothing is left. Commit the design folder with its `published.json`, and give the owner both links.
4. **Report each step in a line** as it ends: what ran, what it left.

A step that fails stops the chain for that app: report it, with what the status says next. Never skip a step to reach the next.

The same chain runs after each change of the app: the status says `update`, then only the steps that change left. Never run a whole `sigma init` again to follow the code.

#### The draw workflow

The session runs it with the Workflow tool. It draws every frame `sigma to-draw` lists: one agent per file, its frames in turn, a few files at once.

1. **Copy it into the hub:** the Workflow tool only runs a script inside the project.

   ```sh
   P="<plugin root>"; V=$(node -p "require('$P/.claude-plugin/plugin.json').version")
   mkdir -p <hub>/.grimoire && cp "$P/workflows/sigma-draw.js" <hub>/.grimoire/sigma-draw-$V.js
   ```

2. **Count the frames per file** with `sigma to-draw --hub <hub> --by-file --json`. It stays small whatever the canvas's size: each agent lists its own file's frames with `sigma to-draw --file`.
3. **Launch it:** `Workflow({ scriptPath: "<hub>/.grimoire/sigma-draw-<version>.js", args: { pluginRoot, hub, files, concurrency } })`.
   - `files` is the `files` object `--by-file` printed, as is, never as a string.
   - `concurrency` is the hub's `sigma.draw.concurrency`, 4 when it names none, at most 8. Each agent runs Chromium for its compares, so keep it low on a machine that also captures.
   - A copy is no agent's: `sigma twins` writes it. A frame with no brief is not counted: `--by-file` names it.
4. **Read its result:** each frame's status, `DONE`, `DONE_WITH_CONCERNS` (with its share) or `BLOCKED`, and the agents that died (`unanswered`). A dead agent's frames stay to draw. Show the owner what still fails.
5. **Run it again** while the status says `draw`: to-draw counts only what is left. Launch it with a fresh count, never a resume of the last run.

```json
"sigma": { "draw": { "concurrency": 4 } }
```

#### Publish to Claude Design

`sigma publish` plans what to send of each app's two documents. The session sends it with the claude-artifacts tools, then records each publish in `<design>/<app>/published.json`, which init and every rewrite keep.

```sh
node <plugin root>/tools/sigma/sigma.mjs publish --hub <hub> [--app <name>] [--json]      # the plan; it stages the screens' index
node <plugin root>/tools/sigma/sigma.mjs publish --hub <hub> --app <name> --record --doc system|screens --slug <slug> --url <url> --version <version> [--plan <file>]
```

1. **The Design System first.** Save the plan: `sigma publish --app <name> --json > <scratch>/plan.json`. Its `system` document names the type by its title (`Design System`), the slug recorded, and its batches.
   - A component no captured story draws is left out: its card would hold no drawing. `undrawn` counts them. Tell the owner the number.
   - **No slug recorded:** find the type's slug with `list_types` by that title, then `create_from_type` with it and the plan's title. The document is private.
   - **Send each batch** with `publish_files`, mode `patch`: each file's `as` and `path` as the plan gives them, `remove` the plan's `remove` with the first batch, and `base_version` the version the last call returned. The index is in the last batch, last: the type reads it when it lands.
   - **Record it:** `sigma publish --app <name> --record --doc system --slug <slug> --url <url> --version <the last version> --plan <scratch>/plan.json`.
2. **Then the screens canvas.** Plan again: the staged `canvas.json` now names the Design System just published. Send and record its `screens` document the same way, with the `Design` type.
3. **A document the plan says is `current`** is not sent. A `refused` one is past its type's cap: say why to the owner.
4. **A document already published by hand:** record it once without `--plan` (its slug, url and version). The next plan then sends only what differs from its record: every file, the first time.
5. **A document whose live version is newer than the one recorded** is refused with a conflict. Its own page saves its index when someone opens it, so this is usual and no one's edit.
   - Read the live version with `get_artifact`, and the live index with `read_file`.
   - Only its saved layout differs: send the same batches with that version as `base_version`.
   - A file you send was edited there: show the owner both sides, and send only at their word.
6. **Read every file you did not write before you send it,** as the publish tools ask. Pictures and fonts go as files, never as uploads: the previews link them by path.

- **`--only <state>…`** captures just those states, for a demo or one redraw. Every other state the canvas holds is carried through as it was drawn, from the tree the capture folder's journal keeps of it, whatever code that capture was taken from.
  - A state of the canvas the journal holds no captured tree of cannot be carried through. Init then refuses before it captures, and names those states: add them to `--only`. Else it takes a full init, which only the owner can ask for.
  - On a web app, name pages: a component's variant is drawn from its page, never captured itself, and is carried with the pages.
- **`--platform ios|android`** captures a React Native app on that platform alone. The canvas is drawn from one platform: without it, init captures both and draws from the first that captured a state, iOS before Android. Use it when the app's two platforms draw the same design. A web app is captured in Chromium whatever it says.

- **It needs main with a clean tree.** An app on another branch, or with uncommitted changes, is skipped with why.
- **With `--full`, it captures each app whole,** once, under the gate's lock: a React Native app on its devices, a web app in Chromium.
  - A web app with no Chromium is skipped, naming `sigma install-browser`. Ask the owner before that download (see "Capture a web app").
- **It writes `<design>/<app>/`** in the hub: the `design` folder of the `sigma` block, `sigma/design` by default.
  - `system/project/`: the Design System. Tokens from the app's look, one component per catalog component, its stories as variants, grouped by level then folder. It is synced from code: its page is read-only.
  - `screens/project/`: the screens canvas. One artboard per screen state, a page per route folder, the system installed.
    - Each screen's frame is "to draw": a dashed box of the window's size, valid and safe to commit. The model pass draws it.
    - Each component's preview holds a frame per story, "to draw" too: the size of the box the story shows the component in, else the story's window.
    - A screen that wasn't captured is named in a note on its page.
    - The canvas opens on its first page that has a screen drawn.
  - `sigma.json`: per state, its artboard or component, the hash of its tree, and the `file:line` that draws it. `upTo` is the commit the canvas stands for, when an update moved it past the one it was written from.
  - `trees/<state>.json` and `trees.json`: the tree each frame was drawn from, one element a line, and where each state lives in the code. An update starts from them. Commit them; they are never published.
- **It writes a brief per frame to draw,** in the capture folder's `draw/<state>/` (git ignores the capture folder). A brief holds the state's tree, each element's reference and the `file:line` that renders it, the code there, the screenshot, and the system's tokens, fonts and images. `skills/sigma/draw.md` says how it is read.
  - It is split to be read a page at a time: a short `index.json` names `system.json`, `tree.json` (one element a line) and `sources.json`, in that order, with their line counts.
  - An excerpt runs from the declaration to its end, the JSX it returns kept past 160 lines.
  - A line that looks like a secret is redacted: a key or a token by its shape, a PEM block, an `Authorization: Bearer …` header.
  - So is a long literal given to a name holding a secret word, in any case, plural too (`JWT_SECRET`, `dbPassword`, `stripe-secret-key`, `signingKeys`). The words: `secret`, `password`, `passwd`, `pwd`, `pw`, `passphrase`, `token`, `apiKey`, `privateKey`, `signingKey`, `masterKey`, `auth`, `authorization`, `credential`.
  - The literal may follow a type (`apiSecret: string = "…"`), be a default (`process.env.TOKEN ?? "…"`, `|| "…"`), sit in a list (`secretKey = ["…"]`) or be a destructured state's first value (`const [token, setToken] = useState("…")`). A key and its value inside one string (`` `?secret=…` ``) count too.
  - A literal that is a credential on its own is redacted whatever its name: `"Bearer …"`, `"Basic …"`, `"Token …"` and a long value.
  - So does a URL with a password (`scheme://user:password@host`), and an `Authorization` header of any scheme, its value on the line or the next. `author` and `tokenCount: 'many'` are kept.
  - A state whose tree changed since a model drew it carries that drawing as `seed.html`.
- **Sigma draws no element itself.** Every screen and every component story is the model pass's. The bundle's components render only the children they are given.
- **The fonts are the app's own:** the app config's font list, as literals or a list mapped to paths, and the fonts the root layout or a module it imports loads.
- **The images are the app's own:** each bundled image, from the assets folder, else from the `require` or `import` that loads it anywhere in the app.
- **A web app's pages are its screens.** Its spec is `docs/specs/2026-12-11-sigma-web-canvas-design.md` in the plugin.
  - Each captured page state is an artboard: each viewport, locale and data scenario the capture config names. It is the viewport wide and the whole page tall, at most 8,000 pt.
  - Its fonts and images are those the pages drew from the app's own server. The capture keeps them by content in the capture folder (`fonts/`, `assets/`) while the dev server runs, and the tree names them.
  - An image from another host follows the asset CDN rule below: the host is the web capture config's `assets.host`.
- **A web app's components are found on its pages.** Each look of a component is a variant, told apart by its tree alone: its words and its pixels are aside, so a button in two locales is one variant.
  - Each variant is its own state, `<page state>--<component>[-n]`, drawn at its first instance: its frame is that instance's box, its brief the instance's elements, named by their references in the page, with the page's screenshot.
  - Its tree hash is the instance's, in its own frame's points: a component that only moves on the page keeps its drawing.
- **Each element carries its reference** in `data-sigma-ref` once the model drew it. See "Copy for Claude".
- **The Design System flags what the code could improve,** in each component's README and in the system's:
  - **Layer:** a component whose file imports one of a higher level (an atom using a molecule). The build config's `components.levels` order is the rank, low to high: atoms first. `other`, route pages and a level the config does not name are never flagged.
  - **Look-alike:** components whose reference story renders the same tree: the same boxes and styles, with the same components and hosts in them. Text, and where the story places the component (position, margins, size), are aside, but a native control's size is what it draws. The reference story is the one named Default, else the first that draws it. A bare wrapper (no style beyond the default layout), a component that draws no box of its own, and one with no captured story are compared with nothing.
  - **Unused:** nothing imports it, stories and tests aside. A component that only unused components import is unused too. A route page is never unused: the framework loads it. A component that only stories, config or native code reach counts as unused, and its flag says so.
  - **What counts as an import:** a static named, default or namespace import (`import * as Ui`, then `<Ui.Button />`), through a barrel or the alias. `import('<literal>')` and `require('<literal>')` count too, for what is read of the module: the names a destructuring takes, a member, what a `.then` reader takes. `React.lazy(() => import(…))` reads the default export. Any other use counts every value the module exports. A computed path, a `require` the file declares itself, and `export { X } from` do not count.
  - **Passing on is not a use:** a file whose only read of an import is `export { X }` or `export default X` (in parentheses, `as`, `satisfies` or `!` too) passes it on, and its importers count instead. A read inside a larger expression, as `export default memo(X)` or `export default () => <X />`, is a use.
  - It is a report only. Sigma changes no code: each fix is the owner's choice.
- **Each image the app loads from its asset CDN is copied into the system,** once per content, as `assets/cdn/<hash>.<ext>`: a canvas loads no image from another host. Init fetches only the CDN host the capture config names. An image it cannot copy (another host, a failed fetch, past 8 MB) is a picture slot: the brief says why, and it is listed in the report and under `missingImages` in `sigma.json`.
- **Past 40 pages or 512 files,** folders merge into their parent, then a page shares one artboard. The report says which.
- **It prints the size report:** the files and bytes written, against the pictures the capture took. Then it deletes those pictures, but the screenshots the briefs name. Those wait for the model pass, until `sigma init --cleanup`: they are listed in `draw/pictures.json`, with the screenshots a recapture, `sigma canvas --pr` or a refresh brings.
- **Files are written whole or not at all.** A capture that stops keeps its pictures: run the same command again with `--resume`.
- **Commit the design folder.** Setup stops when git ignores it, naming the rule: remove the rule, or set another `design` folder.

### Update: only what changed, corrected in place

```sh
node <plugin root>/tools/sigma/sigma.mjs update --hub <hub> [--app <name>] --dry-run     # the states it would capture; nothing is captured or written
node <plugin root>/tools/sigma/sigma.mjs update --hub <hub> [--app <name>] [--accept <file>[,<file>…]] [--resume] [--lock-wait <seconds>]
```

It brings each app's canvas to its code on main. Its spec is `docs/specs/2026-12-12-sigma-atomic-update-design.md` in the plugin. When a button's colour changes, the states that show that button are captured, and that colour alone changes in their drawings.

1. **It starts from the trees the canvas keeps in git,** never from a capture folder: any machine can run it.
2. **It captures only the states whose code shows the change,** with the new ones. It follows names: a comment, a type or an untouched neighbour in the same file captures nothing. A story deleted leaves the canvas.
3. **It corrects each drawing with no model:** the value that changed is written where the drawing states it, as a token when the system has one. Every other byte stays.
   - It corrects a colour, a text, an image, a gradient's stop, an icon's colour, a size, a place, and a component's new name.
   - Each correction is drawn offline and checked against the new tree and screenshot before it is kept.
4. **Only the rest is left to draw:** an element added or removed, an icon's new outline, a shadow, or a correction that did not pass. The output names each with why. Its brief starts from the correction: run the model pass on it.
5. **It records the commit the canvas stands for,** changed or not. Then read the status: `draw` when a frame is left, else `publish`, which sends only the files that changed.

- **It needs main with a clean tree,** as init does. For work in progress, use `sigma recapture`.
- **It never captures an app whole.** It stops before any capture when main changed a file tied to no state that may still change what renders (`babel.config.js`, a dependency in `package.json`), and names it. Read the file:
  - it changes no drawing: run again with `--accept <file>`;
  - it may change any: tell the owner. Only they can ask for `sigma init --full`.
  - It also stops when every story shows the change. That too is the owner's to ask for.
  - A version bump alone stops nothing: a note says so.
- **A capture that stops changes nothing on the canvas.** Run the update again: it goes on from the states it took.
- **A canvas written before 0.126.0 keeps no trees.** Its first update writes them, when the capture folder still holds those it was drawn from. Else it says the app needs `sigma init --full` once, on the owner's word; drawings whose tree did not change are kept.
- **It commits nothing.** Commit the design folder when the chain says `done`.

Exit codes: `0` when every app was updated or already current, `1` when one was skipped, stopped or failed, `2` on a bad call.

### The model pass: each frame drawn from its code and its screenshot

```sh
node <plugin root>/tools/sigma/sigma.mjs to-draw --hub <hub> [--app <name> [--file <artboard>]] [--json]   # the frames still to draw, screens first, each with its brief
node <plugin root>/tools/sigma/sigma.mjs to-draw --hub <hub> [--app <name>] --by-file [--json]               # per file, the frames a model draws there
node <plugin root>/tools/sigma/sigma.mjs compare-artboard --hub <hub> --app <name> --state <id> [--insets <top>,<bottom>[,<left>,<right>]] [--json]
node <plugin root>/tools/sigma/sigma.mjs twins --hub <hub> [--app <name>] [--json]            # each screen whose component is drawn gets that drawing
node <plugin root>/tools/sigma/sigma.mjs init --hub <hub> [--app <name>] --cleanup [--force]  # once drawn: the kept screenshots and the briefs deleted
```

The draw workflow runs it (above), after init and after each rewrite that leaves a frame to draw: a screen, or a component's story. Never through `claude -p`: each drawing is a subagent of the session. For one frame or a few, the session may dispatch the subagents itself, with the same header and brief.

1. **List the frames to draw** with `sigma to-draw --json`. A frame with no brief cannot be drawn: run init again, or capture its state.
   - **A tree is drawn once.** A state that is both a screen and a component's story, with one tree, is listed as its component while that is to draw. Once its component is drawn, its screen is listed as a copy (`copyOf`): `sigma twins` writes it, and no model draws it.
2. **Each agent gets:**
   - a header: the plugin root, the hub, the app, its file, the states it draws there in turn, each with its kind and its brief's `index.json`, and the round cap, 4;
   - then `skills/sigma/draw.md` from the plugin. It is self-contained: the agent reads the brief, the screenshot and the code, writes the artboard, then compares, looks and fixes.
   - Two writers never share a file: a component's stories share its preview, so they go to one agent, in turn, or to agents one after the other.
3. **Read each return:** `DONE` when its last compare passes, `DONE_WITH_CONCERNS` when it still fails after 4 rounds or stopped on the share alone (with that share), or `BLOCKED`. Run the compare yourself on any you doubt.
4. **Show the owner** what was drawn, and what still fails, with its texts and largest regions.
5. **Run `sigma twins`,** then publish, then `sigma init --cleanup`, as the chain says.
   - `twins` copies a drawn component's frame into its screen, its links into the system made the canvas's (`ds/<folder>/`). When the component is drawn in a box that is not its window, the brief places it in the window. It never writes over a drawn screen. The cleanup deletes the screenshots `draw/pictures.json` lists and the `draw/` folder; then commit the design folder.
   - While a frame is still to draw, it deletes nothing and names those frames, exit `1`: their briefs and screenshots are what draws them.
   - `--force` deletes them anyway and names the frames left to draw with no brief. Init, an update or a recapture writes their briefs again.
   - Until then, the capture folder keeps each frame's screenshot, its brief and its last overlay.

### Device views: each screen at more than one size

A canvas draws each screen at the pinned simulator's size. A **view** is one more size of it: a foldable iPhone closed, the same one open. Its spec is `docs/specs/2026-12-12-sigma-device-views-design.md` in the plugin. The capture config names them:

```json
"views": [
  { "name": "duo-closed", "label": "iPhone Duo · closed", "device": "iPhone Duo", "screen": { "width": 466, "height": 678 } },
  { "name": "duo-open", "label": "iPhone Duo · open", "device": "iPhone Duo", "screen": { "width": 951, "height": 669 } }
]
```

- `screen` is the window in points: `xcrun devicectl device info displays --device <udid>` gives each display's pixels and scale, and which one is lit.
- `statusBar`, optional, is the box in points where the device draws its time and network over the app, when that is not a band at the top (`{ "x", "y", "width", "height" }`). Measure it on the first screenshot. The compare leaves it out.

```sh
node <plugin root>/tools/sigma/sigma.mjs views --hub <hub> [--app <name>] [--json]                  # per view, the screens to capture, to write, and failed; nothing is written
node <plugin root>/tools/sigma/sigma.mjs views --hub <hub> [--app <name>] --capture <view> [--only <state>[,<state>…] | --full] [--lock-wait <seconds>]
node <plugin root>/tools/sigma/sigma.mjs views --hub <hub> [--app <name>] --write                   # the captured ones written into the canvas, each beside its screen
```

1. **Draw the screens first.** A view's brief starts from its screen's drawing (`seed.html`), so the sizes stay one design.
2. **Set the posture, then capture that view.** No command of Xcode folds a simulator. Use the desktop app's simulator tool (`set_posture`) when the session has it. Else ask the owner to fold it in the Simulator. A capture whose lit screen is not the view's is refused before it starts, with both sizes.
   - Every screen at once is a full capture of that view. It stops, and says how many screens and about how long: show that to the owner. Add `--full` only once they ask for it. What a capture that stopped left is taken with no flag.
3. **Do the same for each other view,** one at a time: they share the simulator and Metro.
4. **Write them:** `sigma views --write`. It refuses when the app's own screens would change too: run `sigma update` first.
5. **Draw their frames** with the draw workflow, as any other.

- **Only the screens have views,** on iOS: the component stories stay at the pinned size.
- **The gate captures the pinned device alone,** unless a view says `"gate": true`: see "The device views in the gate", below.
- **A view's state is `<state>--<view>`,** and its references are its own. It has its own capture folder, `<capture folder>--<view>`.
- **The app must be at the canvas's commit, with a clean tree:** a screen and its views show the same code.
- **A capture that stopped goes on** with the same command. A screen that failed on a view is named with why on its page, and is asked again only when it changes or when `--only` names it. A frame it already had is kept.
- **A view is stale when its screen changed since,** or when the config gives the view another window. Its frame stays as it is, and `sigma views` counts it to capture.
- **With no capture of a view at hand** (a fresh clone, another machine), every write keeps its frames as they are.
- **A view taken out of the config** leaves the canvas at the next write, and `--write` names it. A view written wrong in the config never does: every write of the canvas is refused until it is fixed.

### The compare

`compare-artboard` draws the frame offline in Sigma's Chromium (else the machine's Chrome), at the device's size and density:

- **A web page** is compared whole: it has no status bar or home indicator, so no `--insets` hint is given.
- **A screen** is compared with its screenshot, less the status bar and the home indicator. Their rows are the insets of a safe area view that covers the window: its children's edges, less their own margins and its own padding. Else `--insets`.
- **A component's story** is compared in the box its story shows it in: the screenshot is cut to it.
- **A device view's frame** is compared with its view's screenshot, less the view's `statusBar` box.
- **The share:** a pixel differs when a channel is more than 16 of 255 apart. The target is 1.5%.
- **The texts:** each text of the tree must be live text in the drawing, in order, its glyphs within its captured box grown by 8 points. Each one missing or out of place is named by its reference.
  - On the web, an element's text is its own: a paragraph and the link inside it are two texts.
  - A text no one sees is missing: transparent, hidden, or under an opacity of 0.05 or less.
  - A text the tree itself fades out that far (the hidden back of a card that flips, an invisible copy that sizes a box) is looked for only when the screenshot shows it there. The compare names each one it did not look for. One it cannot measure (in the rows left out, on an image slot) stays looked for.
  - Runs of one block with no space between them are one word (`Hel<b>lo</b>`).
- **The regions** that differ, in points. One holding more than 2,000 square points of difference is a block left out, whatever the share. The glyphs of each text in place grow no region, and neither does an image slot the drawing leaves grey. A web button holds its own words: only the words are set aside, never its whole box.
- **The elements that paint:** a fill, an image, an asset or a gradient, its box over 16 square points. One with more than 25% of its own box differing is left out or drawn wrong, and is named by its reference. An icon left out is under the region limit and lost in the share; this check catches it.
  - A pixel counts only when the drawing holds its colour nowhere within 1 point, in the element itself or its background, never in a neighbour or a child. So a hairline or a divider drawn half a point or a point off passes, and one left out fails, even beside one of the same colour.
- **It passes** when the share is under the target, every text is in place, each text and fill is in the tree's colour, no region is past the limit and no element that paints is past its own. A frame still marked to draw never passes.
- **A text or a fill in another colour** than the tree's (`color`, `backgroundColor`) is named by its reference with both colours, and fails the frame. Both are read as values, 2 of 255 apart at most: near-white on white differs by no pixel. A fill the drawing gives to another element is left to the pixels.
- **When only the share fails,** it says so in a line before its verdict (`shareOnly` in JSON). It is probably glyph drift: the browser and the device space the same type apart along a line. A wrong weight or size, or a thin border or shadow left out, looks the same: the model checks those against the tree, then stops and returns `DONE_WITH_CONCERNS` with the share. The frame still fails.
- **Measured** on the fixture `tools/sigma/tests/fixtures/model-canvas/`, a sign-in screen whose screenshot CoreText drew:
  - the model pass's drawing: 0.62%, its largest region 161 pt². What is left is glyph edges, where Chromium and the device set one font apart;
  - a line of text left out: 0.77%, and a word: 0.79%. Both pass the share; the text check fails them;
  - a button left out: 6.51%, a region of 17,450 pt², 98% of its box;
  - five 24 × 24 icons left out: under 0.9% and 576 pt² each, but over 90% of each one's box;
  - a dense paragraph, 14 lines of 15 pt type 18 pt apart, drawn as captured: every text in place and no region, but 2.33%. Along a long line, Chromium's glyph advances drift from the device's by fractions of a point. A frame of dense text can miss the share target however it is drawn: report its share.
- It writes an overlay in `draw/<state>/`: the screenshot faded, what differs in magenta. The next run replaces it.
- It refuses an artboard that reaches the network (a socket or an event stream too), reads a file outside the app's design folder, or holds an `<x-import>`. A file is outside when it is by where its links lead. It provides `./support.js`, which the Claude Design viewer serves beside every artboard: grimoire's own runtime (`src/design/runtime.ts`), as `design.mjs render` serves it. So a frame may use holes, `<sc-if>`, `<sc-for>` and `<dc-import>`.
- `<sc-if>` hides its children for a falsy value, an empty array, or the strings `"false"`, `"0"` and `""`. So a literal `value="false"` hides them.
- Exit codes: `0` passes, `1` fails or could not draw, `2` on a bad call.

## Capture a React Native app

```sh
node <plugin root>/tools/sigma/sigma.mjs capture --hub <hub> --app <app root> --config <capture config> (--only <regex> | --full) [--platform ios|android|both] [--source stories|routes|all] [--resume] [--again]
```

- **The Storybook stories `--only` matches** are captured on the pinned simulator and emulator, through Metro started with Sigma's runtime. `--full` takes every story, and only a person asks for it (above). So does an `--only` that matches them all.
- **`--resume` goes on from a capture that stopped.** It keeps each story taken from the same code: captured, or quarantined by its own `parameters.designCanvas.skip`. It says once how many it kept. A platform with none left is not touched. `--again` takes every story it is asked for again.
- **The app's own routes** are captured too when the capture config has a `routes` block (`--source routes` for them alone). Metro runs the app's normal root, Storybook off, its data seams pointed at Sigma's fixture server. Each state is a cold app: prepared by the hub's project module (`routes.project`, its `prepare(values)`), then its route opened by deep link.
  - **A route is captured once per route scenario that names it** (`routes.scenarios`: the routes, their segments' values, the `prepare` values). Setup drafts one `default` scenario with the routes no story renders.
  - **A route that needs a session** needs a scenario whose `prepare` the project module turns into one. Without it the app goes to sign-in, and the state fails as `redirected`.
  - **A route whose file uses the gRPC stream** stays on its stories: the stream has no seam to replay. The board says so.
  - Show the owner CONTRACT.md's route-mode section before writing a project module: it is the project's code, in the hub, never in the app.
- **A story that never renders can leave the app hung.** Once two stories in a row do not render in time, the app is relaunched and the second is asked again. A story the run skips (quarantined, or resumed) neither counts nor breaks the row: it never touches the app. After 3 relaunches in a row that did not help, the run stops relaunching for them and says so: the end-of-run retry takes them. Once 5 stories in a row get an answer from the app, it relaunches for them again. Each launch probes a story of the run. Until the app has shown a story once, a probe that times out may be a cold app whose bundle is still building, or an app the probe hung: Storybook's control server says nothing to tell them apart. So each launch waits 60 s, 12 tries 5 s apart. Then it relaunches the app and probes the next story, up to 3 times. Once the app has shown one, a probe that does not render relaunches the app at once and probes the next, up to 3 times.
- **A story with motion records a clip after its still.** Its `parameters.designCanvas.motion` is `{ duration, trigger: 'mount' }`, at most 8 s. The clip is `<capture>/clips/<hash>.mp4`, named in the manifest, and video out plays it. A web page records none.
- **A state settles once `settle.identical` screenshots in a row match.** On a slow device the timeout also waits for 2 screenshots more than that. It stops at 6 times `settle.timeoutMs`, however few it took, even mid-screenshot: a hung `simctl` or `adb` is killed. A screenshot command that fails is tried again, up to 3 times in a row, before the capture stops. The `did not settle` message names the time that elapsed, not `settle.timeoutMs`: `did not settle: 5 screenshots in 30600 ms without 3 identical in a row`.
- **Metro's cache is cleared only when it must be.** That is when one of these changed since the last start: Sigma's generated config, the app's lockfile, its `metro.config.js` or Babel config (with the local files each requires), or the environment the bundle inlines (the capture config's `metro.env`, any `EXPO_PUBLIC_` variable). A route run's fixture server keeps its port from run to run, so its seams' URLs do not change. The run says which. `SIGMA_METRO_CLEAR=1` clears it anyway, for a cache you suspect.
- **Never start a capture while another one uses the simulators or Metro.**
- **The app is captured on the platforms its capture config pins a device for.** Pin one alone (`"devices": { "ios": "iPhone 18 Pro" }`) and every command takes that one: the capture, the gate, the refresh, a full capture, and the baseline then recorded. What main's board holds of the other platform leaves the board at the next gate or refresh. `--platform` naming a platform with no device is refused before anything starts.
- **The pinned simulator** is the capture config's `devices.ios`: its name, or its UDID when two simulators share a name. `--view <name>` captures on a device view's simulator instead, as stills, in the view's own folder: `sigma views --capture` runs it.
- **A fresh simulator asks whether to open the app** ("Open in …?") the first time a deep link opens it. Accept it once, by hand, before the first capture.
- **A `STORYBOOK_WS_PORT` other than the default** makes Metro rewrite the tracked `.storybook/storybook.requires.ts`. Restore that file after the capture (`git checkout -- .storybook/storybook.requires.ts`), or set the port in the Storybook config instead.

## Capture a web app

A web app's capture config says `"platform": "web"`. `sigma setup` drafts one for a Next or Vite app.

```sh
node <plugin root>/tools/sigma/sigma.mjs install-browser          # says what it would download, and where
node <plugin root>/tools/sigma/sigma.mjs install-browser --yes    # only after the user said yes (~250 MB)
node <plugin root>/tools/sigma/sigma.mjs capture --hub <hub> --app <app root> --config <web capture config> (--only <regex> | --full)
node <plugin root>/tools/sigma/sigma.mjs build <capture> --app <app root> --config <build config>
```

- **Ask before the download.** Chromium is about 250 MB. Run `install-browser` without `--yes`, show the user what it says, and pass `--yes` only after a yes.
- **Sigma starts the app's dev server itself** and stops it at the end. It refuses a production build: component names are minified there.
- **A Vite app's pages are its html files:** `index.html` is `/`, `admin/index.html` is `/admin/`, `legal.html` is `/legal.html`. Each draws the module its script loads.
  - Vite ignores `PORT`, so setup drafts the server's command with it: `npm run dev -- --port {port} --strictPort`.
  - A client router (React Router, TanStack Router, Wouter) draws its paths from code, and no file names them. Name each one to capture in the capture config's `paths`, like `["/about", "/orders/42"]`. Setup leaves the list empty, with a `$todo`. Read the router's code, propose the list to the owner, then fill it in.
- **React may draw the whole document (Next) or one element of it (Vite's `#root`).** The page's own elements around that root are captured too.
- **Each page is captured in each locale and viewport.** A page that needs data is captured in each data scenario that names it. A page that reaches a folder the board leaves out, or data nothing replays, is listed with why and not captured.
- **The board's components come from the pages,** each look a variant, with every state it is seen in.

## Data: record once, replay at every capture

A page that needs data is drawn from recorded answers, never from a running backend (spec D7).

```sh
node <plugin root>/tools/sigma/sigma.mjs setup --hub <hub>      # asks, per data source, before anything is recorded or redirected
node <plugin root>/tools/sigma/sigma.mjs record --hub <hub> --app <name> --source <id> --scenario <name> --from <local or dev backend>
```

- **Ask, never assume.** Setup's consent question is the owner's to answer. Never answer yes for them, and never pass `--yes` to say it: `--yes` records every source as declined.
- **Record only from the backend the owner names**, local or dev. Sigma refuses any other host; a dev backend under another name goes in the source's `devHosts`, on the owner's word.
- **While recording,** start the app with its seam pointed at the proxy the command prints, open the pages of the scenario, then Ctrl-C.
- **Personal data blocks the write.** Show the owner `findings.json`. Add `redact` rules to the source (`{ "path": "$.data.user.email", "replace": "someone@example.invalid" }` or a `pattern`) and record again. A body that is not text (an image) cannot be scanned, so it is a finding too. Pass `--accept-findings` only on the owner's yes.
- **A scenario is a folder of answers** in the source's store: `default`, then `empty`, `error` and others over it. A file is checked strictly, and can be written by hand.
- **The capture config's `data.scenarios`** name the pages each scenario is captured on, with the values of their dynamic segments: `{ "name": "filled", "pages": [{ "route": "/[lng]/guild/[[...slug]]", "params": { "slug": ["o1"] } }] }`.
- **A replay miss fails the state**, naming the request. The recording is stale: record that scenario again, with consent.
- **A source with no seam stays off the board.** Sigma never edits the app: tell the owner what the source would need.

## One board for every app

```sh
node <plugin root>/tools/sigma/sigma.mjs build --hub <hub>
```

- **It reads the hub's `sigma` block.** Each captured app is built where its capture lives (`<capture>/site/`). An app not captured yet is named and left out.
- **The board of all apps** is `<out>/index.html`: one tab per app, with its design system and its assets.
- **The board draws no pictures of screens.** Screens are browsed on the app's canvas, and before and after on the changes canvas. It cuts no crops either.
- **`<out>/board.json`** is for agents. It keys every component by app and source file, `<app>:<file>#<export>`, so two apps' `Button` never merge.
- **Each build lists the other open PRs** with `gh`, and badges what they reach (see "The gate").

## Copy for Claude

Every element of the canvas carries a reference, in its `data-sigma-ref` attribute: copy it from there. The board's inspect panel shows the same reference, with a **Copy for Claude** button.

```text
sigma://<app>/<platform>/<state>#<element path>  Button · components/molecules/button/button.tsx:32 · RCTView 402×44 pt
```

- **The reference** names the app (its name in the `sigma` block), the platform (`ios`, `android`, `web`), the state (story or page id) and the element path.
- **The element path** starts at the nearest unique `testID` (`@save-button`), else at the root. Each step is the host type, `Owner:type` where a component starts, and `[n]` for the n-th sibling of that name. A recapture of unchanged code gives the same path.
- **The summary after it** is for the person. Any text after the reference is ignored.

When the user pastes a reference, use the `sigma` MCP tools (`mcp__plugin_grimoire_sigma__*`):

1. **`sigma_resolve`** with the reference. It answers:
   - the component and its `file:line`: the nearest owner the app declares;
   - the owners chain, each with its place, or none for a library's;
   - the element as captured: type, testID, text, classes, box, computed style, children;
   - where the canvas draws it: the artboard, or the component's preview and variant. With no canvas, one of another platform or an unreadable `sigma.json`, `canvas` is null and `canvasNote` says why;
   - a crop of the screenshot, as an image and a file, only while the feature's capture keeps that picture.
2. **Read the code at `file:line`** before editing. The canvas, the crop and the style say what it looks like now.
3. **Edit the code.** The board is read-only. Claude is the only way to change it.
4. **`sigma_states`** with the changed files says which states the change reaches.
5. **Recapture** (below). The app's canvas is rewritten where the change reached.

- **`sigma_find`** finds a component by name, or an element by its text, testID or owner, each with its reference. Use it when a reference no longer resolves: the screen changed since it was copied.
- **`sigma_status`** lists each app, its capture and board, and its last recapture, with where each run's time went.

## Recapture what a change reaches

For work in progress, on any branch, with before and after. To bring the canvas to main after a change, use `sigma update` (above).

```sh
node <plugin root>/tools/sigma/sigma.mjs states --hub <hub> [--app <name>] [--since <git ref>] [--platform ios|android|web] [--preview [--states <id,…>]] [--baseline <hub>]     # as JSON
node <plugin root>/tools/sigma/sigma.mjs recapture --hub <hub> [--app <name>] [--since <git ref>] [--platform ios|android|web] [--preview [--states <id,…>] | --full] [--baseline <hub>] [--dry-run]
```

- **The changed files** differ from `--since` (default `HEAD`: the uncommitted ones), new files included. `--files a,b` names them instead.
- **The states captured again** are those whose imports reach a changed file:
  - a story through its stories file and Storybook's preview;
  - a page through its page file and every layout above it;
  - every state, for a token file (the Tailwind config, a theme stylesheet). That is a full capture, so the recapture stops. Use `--preview` to show what changes first.
- **The others keep their capture.** Out of the change's reach, they are carried into the new code version.
- **A warning names a changed file that reaches no state but may still change what renders** (`package.json`, a config). The others' capture may then be stale. Read the file. If it may change every screen, tell the owner.
- **Before and after** are recorded in `<capture>/recaptures/latest.json`. The boards are rebuilt. The changes canvas and the review video show before and after: the board does not.
- **With no capture folder,** it starts from the trees the app's canvas keeps in git.
- **Changed means the tree changed,** never the pixels. A state changed when its tree hash differs: the tree, plus the bytes of each bundled image, font and asset CDN image it names. So an image replaced under the same name counts.
  - An icon's colours and outline count too. A tree captured before Sigma read them matches one that has them.
- **Main keeps no picture.** A state's before is its file in `sigma/design/<app>/`.
- **The app's canvas is rewritten where its trees changed,** once `sigma init` wrote it. Only the files whose bytes differ are written; every other file stays byte for byte. Leave them uncommitted: `land` offers to commit the PR's canvas before the merge, and the refresh after it draws main's back (see "Commit the canvas", below).
  - A screen whose tree did not change keeps what the model drew.
  - A screen whose tree changed is corrected in place when it can be, as an update does.
  - Otherwise it is to draw again, with a new brief and the recapture's screenshot. Its report line names it, with why: run the model pass on it.
  - A tree that comes back to one the hub's last 20 commits of the design folder drew gets that drawing back.
- **Pictures and clips belong to the feature that took them:** the app repo's branch, by its exact name. A detached HEAD's are its commit's.
  - They sit in the capture folder's `images/` and `clips/`. `pictures.json` names their branch.
  - **Only the checked-out branch's are kept.** A capture on another branch deletes them, and so does the refresh, which runs on main. Going back to a branch means capturing it again. The canvas in the hub keeps the design across branches.
  - So switch branch only once the model pass drew what the last one left to draw: its screenshots go with the branch.
  - They never go into the baseline. What an older Sigma set aside under `features/` is deleted on the next capture or refresh.
- **A failed capture records nothing.** Its exit code is the run's.
- **A React Native recapture runs on the devices.** Never start one while another capture is running on the simulators.
- **`--platform`** captures one platform only. What the change reached on the others is stale: it keeps its old capture, off the new board, until the gate takes it.
- **`--baseline <hub>`** starts each app's board from main's baseline, as that hub recorded it. This is for a worktree whose capture folder is empty, such as a prototype's.
  - Before is main's, and the record names the baseline.
  - `states` and `--dry-run` read the baseline where it is, and write nothing.
  - With no baseline recorded there, the app is skipped, and the output says why.

### A preview: what shows the change first, in minutes

A recapture takes every state a change reaches, on both platforms: for a shared button, hundreds. A preview takes what shows the change best, in this order, up to a cap:

1. the changed components' own stories;
2. the first state of each screen that renders one of them (the catalog's own reach, by symbol, through barrels);
3. the states named with `--states` (a design's);
4. file reach (above), for a changed file the catalog does not place: a hook, a util, a stories file, a token file.

- **The catalog is rebuilt from the code first,** without a device, so a new component is placed. If it cannot be rebuilt (a type error), the preview uses file reach, and says why.
- **One platform:** `--platform`, else the hub's `sigma.preview.platform` (`ios` by default). A web app's is the web.
- **The cap:** the hub's `sigma.preview.max` (12 by default). A state named with `--states` is taken whatever the cap: a designed screen is compared with it. The JSON lists the rest under `left`, each with why: the gate checks it before merge.
- **What it reached and did not capture** (past the cap, the other platform) is `stale`: off the new board, as with `--platform`. For a shared component that is most of the working board, until the gate. Main's baseline is untouched.
- **For** a design's pictures, the factory, the videos, and designed beside built. Never for the gate.

```json
"sigma": { "preview": { "max": 12, "platform": "ios" } }
```

### Where a run's time goes

- **The manifest's `timing`:** the run in all, Metro's start, and the devices' preparation, in seconds. Each state's own time is its `durationMs`.
- **The recapture record's `timing`:** the capture as the recapture waited on it, with Metro's and the devices' share.
- **`sigma_status`** shows both. Read them before deciding to speed Sigma up.

## The gate: a UI PR's board against main

```sh
node <plugin root>/tools/sigma/sigma.mjs baseline --hub <hub> [--app <name>] [--ref main] [--refresh [--lock-wait <seconds>] [--accept <file>[,<file>…]] [--check <state>[,<state>…] | --full]]
node <plugin root>/tools/sigma/sigma.mjs gate --hub <hub> [--app <name>] [--lock-wait <seconds>] [--allow-failed <id>]... [--accept <file>[,<file>…]] [--check <state>[,<state>…]|none --why "<one line>" | --full]
```

1. **Record main's baseline once.** It takes one full capture of each app, on the owner's word. On main, capture with `--full`, build, then run `baseline`. It refuses a repo not on main, and a board not captured from main's commit.
   - The baseline keeps the trees and each state's tree hash (`tree-hashes.json`), read with main's bytes. It keeps no picture and no clip.
   - **A merge leaves the baseline behind main.** Say so in one line. The owner decides when to run `baseline --refresh`, on main with a clean tree: never start it as a follow-up of your own.
   - **The refresh takes again only the own states of what main changed** since the baseline's commit (see "What changed first", below). It reuses the rest, then records main's HEAD. It takes the gate's lock, so pass `--lock-wait`.
   - **The states that use what changed keep their capture.** The refresh says how many, and the baseline marks each as not checked, with the commit its capture is of. `--check <state>,…` takes some again, at any time. A PR whose before is such a state is told so.
   - A baseline already at main's HEAD is left as it is. A merge that reaches no state captures nothing.
   - **It never captures the app whole by itself.** When it cannot tell what main's change reaches, or main changed the own code of every story, it captures nothing and leaves the baseline where it is. It says why, as the gate does. `--accept` takes the same files as the gate's, once merged.
   - A state it captured that ends failed is recorded failed, with a note naming it and why. The next gate has no before for it. The canvas drops its artboard and notes the failure in its place.
   - No reach sees a change to the hub's capture config or quarantine file. Main then needs a full capture: tell the owner, whose command is `baseline --refresh --full`.
   - **It is the canvas's safety net** (see "Commit the canvas", below). It draws each app's canvas again from main's baseline, by tree hash, then commits what changed in the hub, once.
   - **It deletes the pictures of each done feature.** How "done" is decided:
     - **With gh (preferred):** a branch is done when its latest PR is merged or closed (`gh pr list --state all --head <branch>`, run in the app repo). A squash-merged branch you kept counts. An open PR, or a branch with no PR, is kept.
     - **Without gh** (not installed, signed out, not a GitHub remote, or a failed call): only a branch gone here and on every remote is done. Each other branch is kept with the note `kept <branch>: cannot tell whether it merged (no gh); delete the branch or install gh`.
     - **Ancestry alone never deletes.** A squash merge leaves none, and a branch just cut from main has it.
     - **A detached HEAD** is done when its commit is gone, or is on main and not checked out.
     - **Never done:** the feature the app repo has checked out now, and main's own pictures.
     - Run `git fetch --prune` in the app repo first, so a branch deleted on the remote counts.
2. **Commit everything on the PR's branch.** The gate refuses a dirty tree: the stamp certifies the committed tree.
3. **Run the gate on the final tree.** When it lists states at risk, pick, then run it again (see "What changed first", below).
   - One gate runs per machine, behind the lock `/tmp/grimoire-sigma-gate.lock` (`SIGMA_GATE_LOCK_DIR` moves it). `--lock-wait` queues behind a running gate.
   - Past the wait it prints `BLOCKED`, naming the holder. Report that; never break a live holder's lock.
   - With a baseline, only the own states of what the PR changed are captured, then those you pick. The others stand as main's.
   - The PR's change is read from where its branch last left main, not from the baseline's commit. Main may have moved on since its baseline, or the branch may have left it before: what main changed in between is not the PR's. It keeps main's capture, and a note names the two commits: refresh the baseline on main, or merge main into the branch.
   - Added, deleted and renamed files count as modified ones do. A new story or route is captured as new. A state whose story or route the PR removes is dropped, and recorded removed with its before. A test or a doc reaches nothing and costs nothing.
   - **The gate never captures the PR whole by itself.** It stops before any capture, with no stamp, in four cases:
     - the PR changes a file no state reaches through an import that may still change what renders (`package.json`, a config, an image no import names). Docs, tests and repository meta never count;
     - the PR changes the own code of every story;
     - git cannot compare with the baseline's commit: run `git fetch`, then the gate again;
     - there is no baseline.
   - **Read each file it names.** One that draws nothing, `--accept <file>[,<file>…]` names: the gate goes on without it, and notes each file accepted. For example a route no state captures (a screen kept on its stories) and what only that route imports, or native code that draws nothing (a speech module's Swift and Kotlin, a Rust library): the capture runs the binary already installed, which holds none of it.
     - Never accept a root layout, a provider, a font, a config the bundler reads, a dependency, or a native view: each may change every state. Name an accepted file in the PR body, with why.
     - An `--accept` that no change needed is noted.
     - For a file that may change every state, tell the person. A full capture is theirs to ask for.
   - With `--full`, which a person asked for, the PR is captured whole. Without a baseline it has no record of before and after.
   - A capture that stops (the app stopped answering on a loaded machine) is resumed once before the gate fails. A gate run again on the same code resumes it rather than starting over, unless the capture config changed. A story that timed out is captured once more at the end of the run, on its own.
   - **A state the gate captured that ends failed fails the gate,** after the end-of-run retry. It names each state and why, and writes no stamp: nobody could review that screen.
   - **A state the PR reaches that the capture does not find fails the gate the same way,** named `missing`. A new story the capture does not take counts too. The board shows it missing. A story is named "not in the capture's story index or not taken"; a state the code declares as a route's or a page, "not taken".
   - **A platform the gate asked the capture for that it took no state on fails the gate,** in both modes, whether or not a selected state is on it. The failure says why: the capture was not run there, or none of its selected stories is in the capture's story index (captured whole: the story index has no story for it). Each reached state on it is `missing`, and `--allow-failed` never lets the platform through.
   - `--allow-failed <id>` lets a state known to be flaky end failed or missing. The gate notes it, and the board shows it so. Name it only for a known flake, never to get a stamp.
   - A state the PR reaches that main's baseline holds failed is noted: it has no before to compare with. One that blocks the gate is named in the failure instead.
   - A state changed when its tree hash differs from the baseline's, never its pixels.
   - The record holds each state before and after, naming the baseline and its date. Before has no picture: main keeps none.
   - The board is published where setup said: local, Vercel (the owner's `vercel` CLI) or S3 (the owner's `aws` CLI).
   - The stamp is written only when every repo's committed tree is still the one the run started on, and clean.
4. **Open the PR** with `cd /abs/path/to/the/worktree && gh pr create …`.

The stamp is `.sigma-green` at the top of each app repo. The gate keeps it out of git through the repo's own `info/exclude`.

### What changed first, then what you pick

A change to shared code reaches most of an app, and shows in little of it. So the gate goes step by step, for any kind of change. Its spec is `docs/specs/2026-12-17-sigma-own-first-design.md` in the plugin.

1. **It captures the changed code's own states:** a component's variants, a screen's states, a story file's stories. On the web, one page per look of the component. A comment or a type shows nowhere, and captures nothing.
2. **None of them changed: it stops there,** and stamps. What uses the code is not captured, and a note says how many states that is.
   - Only a look that a story shows is compared. When the PR changes a case with no story (a size, a prop, a theme), add the story first.
3. **One changed, or a changed file has no state of its own** (a hook, a helper, a token file): the states that use it are at risk. The gate captures none of them. It lists them, the nearest first, writes no stamp and exits `1`.
4. **You pick, then run the gate again** with `--check <state>,<state> --why "<one line>"`, or `--check none --why "<one line>"`. The own states are not captured again.
5. **It stamps.** The stamp, a note and the record say what was checked, why, and how many nobody looked at.

**How to pick.** It is your judgment, never a script's: no loop over the list, no "the first twelve".

1. Read what changed, value by value, in the gate's message. `gate-check.json` in the capture folder has all of it: the changes, the two trees and the picture of each own state, and every state at risk.
2. Look at the picture of each own state that changed. When the change itself is wrong, fix it first: no screen needs checking for it.
3. Ask what that change can break where the code is used, then read the code of the nearest uses:
   - a size, a margin or a longer text: tight rows, fixed heights, lists, two of it side by side;
   - a colour: what sits on it or beside it, a dark screen;
   - a prop, a default or a state: the uses that pass it, and those that relied on the old default;
   - a hook or a helper: the uses whose output its change touches.
4. Pick the few that would show it, 12 at most (`sigma.preview.max`). One screen per way of using it is enough: never several that use it the same way.
5. Pick none when nothing can break, and say why in `--why`.

**After the stamp, look at each picked state that changed,** at its picture and what changed in it. A change that the PR did not mean is a regression: fix it, commit, and run the gate again. A new commit needs a new choice.

- **Put the gate's note in the PR body:** what was checked, why, and how many were not.
- **A picked state that changed lists nothing more.** When it makes you doubt another, name that one too in the next choice.
- **Never pick to get a stamp,** and never write a `--why` you did not check in the code.

### The device views in the gate

A view the capture config marks `"gate": true` is checked by the gate too: a foldable iPhone closed, the same one open. Its spec is `docs/specs/2026-12-19-sigma-views-in-the-gate-design.md` in the plugin. A view without it is the canvas's alone.

1. **It checks the screens the iPhone checks:** the own states and the ones you picked, when main's canvas draws them as screens. With `--full`, every screen of main's canvas.
2. **It captures the views first,** before the iPhone, in each view's folder. Sigma reads which screen each view's device shows: the view it shows goes first.
3. **When no view left is shown, it stops:** exit `1`, no stamp, and a message that names each view, its size, and what the device shows, or why it cannot say (`… the gate checks 2 screens, at 951 × 669 pt, and iPhone Duo shows 466 × 678 pt`).
   - Set the posture with the simulator tool (`set_posture`: `closed` or `open`), or ask the owner to fold the device in the Simulator. Boot the device first if it is off.
   - Then run the same command again. What the views took is kept, and nothing of the iPhone was captured yet.
   - Two views on one device need one fold between them. A view on a device of its own, set once, needs none.
4. **The before is main's canvas:** the view's frame there, when it stands beside the screen as that canvas has it. Otherwise the state has no before, and a note says so.
5. **A view's state is judged as the iPhone's are,** before you are asked to pick. One that ends failed, or that the view never took or took with no tree, fails the gate. `--allow-failed <state>--<view>` lets a known flake through, with a note.
6. **It stamps,** with a `view:` line per view: how many screens it checked (`1 of 2` when one was not), how many changed. A note names each one that changed. `gate.json` in the view's folder keeps the commit, and each state's before (its artboard and tree hash) and after (its picture and tree hash). A gate that checks no screen deletes it.

- **Look at the picture of each view's state that changed,** as for the iPhone's. A change the PR did not mean is a regression.
- **A screen the PR adds is not on main's canvas yet:** no view checks it, and a note says so.
- **Never write `view.json` or `gate.json` by hand.** The gate records the PR's screen beside each state it took, so `canvas --pr` draws the PR's view frames.

### Commit the canvas: before the merge, and the refresh after

```sh
node <plugin root>/tools/sigma/sigma.mjs canvas --hub <hub> --pr <branch or commit> [--app <name>]    # how many states change; nothing written
node <plugin root>/tools/sigma/sigma.mjs canvas --hub <hub> --pr <branch or commit> [--app <name>] --write --commit
```

`land` runs it before the owner merges a UI PR (spec D6). Each app's line says what the PR changes on its canvas:

```text
<app>: <branch> at <sha7>, as the gate captured it: the canvas changes on 2 screens and 1 component: <state>, <state>, <state>
<app>: <branch> at <sha7>, as the gate captured it: the canvas does not change
<app>: no gate capture of <branch> at <sha7>: run sigma gate on it first
<app>: skipped: <why>
```

- **The number is Sigma's, measured.** It compares the tree hash of each state the gate captured with the one `sigma.json` holds. Added and removed states count.
- **It needs the gate's capture of the PR's head.** The gate's stamp must certify that commit's tree for the app, and the capture folder must hold that commit. The app repo must be at the PR's head, clean. Otherwise it says so, and exits 1.
- **`--write`** draws those states from the gate's capture and writes only the files whose bytes differ. No capture runs.
- **`--commit`** makes one local commit in the hub: `sigma: canvas of <app> at <sha7> (<branch>)`. It stages only the apps' design folders. It refuses, writing nothing, when the hub has other staged changes. A hub in no git repository is written, not committed, and it says so.
- **Pushing is the owner's.** Nothing here pushes.
- **`sigma baseline --refresh` after a merge is the safety net,** when the owner runs it. It draws the canvas from main by tree hash. What main changed is corrected in place, or left to draw when it cannot be. A PR committed with a yes and then closed unmerged gets main's bytes back, what the model drew included, from the hub's history. One commit names each app's main commit, and none is made when nothing changed.

Exit codes of `canvas`: `0` when every app was measured, `1` when one was skipped, had no gate capture, or the commit was refused, `2` on a bad call.

```text
<git rev-parse HEAD^{tree}>
apps: <app>, <app>
preview: <the board's path or URL>
at: <ISO time>
check: <app>: <n> of <n> states at risk (<state>, <state>): <why>
```

The `check:` line is there only when the change put states at risk.

Exit codes:
- `0` when stamped.
- `1` when refused (dirty tree), waiting for your pick, `BLOCKED`, or failed: no stamp.
- `2` on a bad call.

### Other open PRs

- **At each build and gate,** `gh pr list` names the repo's open PRs. Their changed files are mapped to states and components through the imports.
- **Each state and component they reach** carries a badge "also changed in #NNN", linked to the PR, with when this was computed.
- **The gate warns** about what the branch shares with them. The warning never blocks.
- **A fork's PR, and a missing or signed-out `gh`,** are skipped with a note on the board. `SIGMA_GH` names another gh program.

### Ask first: the gate is recommended, never required

The person who steers the work decides whether Sigma runs. The gate is recommended for a change to an app's UI. It is never a condition of the PR.

1. **Ask once, before the work's commands start,** when the change will touch an app's UI paths: "Run Sigma's gate on <app>, on <its platforms>? It is recommended." Say what it takes: the changed code's own states first, a few minutes each.
2. **Yes: run it** as above, on the platforms the app's capture config pins. Then open the PR.
3. **No: do not run it.** The PR body says so in one line: `Sigma: not run (<who>, <date>)`.
4. **The answer is final** for that change. Never run the gate after a no, never ask again, and never hold the PR for it.

- **UI paths** are the app's `gate.paths` globs in its sigma block entry, from the app root: `"gate": { "paths": ["src/components/**", "src/app/**"] }`. Without them, they are the components, routes and stories folders its build config names, and its token files.
- **A hub writes this as a rule** in its CLAUDE.md, not as a hook: a hook cannot tell what the person decided. Grimoire ships no PreToolUse hook for Sigma since 0.132.0. A hub that copied one removes it, and its entry in `.claude/settings.json`.
- **With nobody to ask** (an unattended run), Sigma does not run, unless the hub makes it a repository's gate: `repos[].gate.run` in `grimoire.config.json`.
- **Never write `.sigma-green` by hand.** It is the gate's proof that it ran on that exact tree.

## Compare two captures

A capture folder holds:
- `manifest.json`: one record per story and platform;
- the tree file each record names;
- the catalog, at `site/data/catalog.json` or `catalog.json`.

```sh
node <plugin root>/tools/sigma/sigma.mjs compare <reference> <capture>
node <plugin root>/tools/sigma/sigma.mjs compare <reference> <capture> --explained explained.json
node <plugin root>/tools/sigma/sigma.mjs compare <reference> <capture> --json
```

- **What is compared:** the stories on each platform, their trees (the first differing path), the platforms' devices and counts, and every catalog section (components, screens, tokens, divergences, assets).
- **What is not:** a story's picture: changed means a tree changed, never pixels. Nor what a run stamps on its output: the commit, the tree hash, the dirty flag, the version key, timings, and where a tree file sits.

Exit codes:
- `0` when there is no difference, or every one is explained.
- `1` when one is not.
- `2` on a bad call, or a folder without `manifest.json`.

## Explain a difference, never hide it

A difference between a reference and a new capture is a bug, until a reason says otherwise. Write the reason in the explanations file, a JSON list:

```json
[{ "section": "trees", "key": "ios/atoms-button--primary", "reason": "the simulator reports the text box 0.5 pt taller since iOS 27.2" }]
```

- `section` and `key` are what the report prints.
- The report keeps listing every explained difference, with its reason. Nothing is filtered out.
- Never explain a difference you have not looked at: open both trees first.

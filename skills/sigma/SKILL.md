---
name: sigma
description: Sigma, the project's design board built from its code - read-only, made from what the apps really render, and changed only through Claude. It sets up and discovers a hub's apps, writes each app's components and screens as Claude Design files in git (sigma init), captures them (React Native through Storybook, web through its routes), records and replays their data with the owner's consent, builds one board of all apps, compares two captures, copies an element for Claude (with MCP tools to resolve it), recaptures what a change reaches, gates a UI PR (main's baseline, a stamp, other open PRs), and commits the app's canvas to the hub before a merge. Use when the user pastes a sigma:// reference copied from the board, says "set up Sigma", "sigma init", "write the canvas", "capture the app", "record the data", "copy for Claude", "recapture what changed", "show before and after", "build the board of all apps", "record the baseline", "refresh the baseline", "commit the canvas", "gate this PR", "sigma gate", "BLOCKED by the Sigma gate", "compare two captures", "is the new board the same as the old one", "what changed between these captures", "sigma compare", or "/grimoire:sigma". Not for the code graph (graph) or a visual check of one change on the real app (verify).
---

# Sigma: the design board, built from the code

Sigma replaces Figma in the long run: a read-only board of what each app really renders, where every change goes through Claude, which edits the code. Its spec is `docs/specs/2026-12-04-sigma-design.md` in the plugin.

What it does, each in a section below:

- **Set up** a hub, and run setup again to update it.
- **Init**: each app's components and screens written as Claude Design files in git, with no picture kept.
- **Capture** each app: a React Native app's Storybook stories and its own routes on its pinned devices, a web app's pages in Chromium.
- **Data**, recorded once with the owner's yes, then replayed at every capture.
- **One board for every app**, with a "copy for Claude" reference on every element.
- **Recapture** only what a change reaches, and show before and after.
- **The gate**: a UI PR's board against main's baseline, published and stamped, with the other open PRs it overlaps.
- **Compare** two captures by content.

The plan is `docs/plans/2026-12-04-sigma-plan.md`. The plugin root is the directory two levels above this `SKILL.md`.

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
node <plugin root>/tools/sigma/sigma.mjs init --hub <hub> --dry-run    # the plan; nothing is captured or written
node <plugin root>/tools/sigma/sigma.mjs init --hub <hub> [--app <name>] [--resume] [--fidelity] [--lock-wait <seconds>]
node <plugin root>/tools/sigma/sigma.mjs fidelity --hub <hub> [--app <name>] [--state <id>]… [--json]
```

Run it after setup, once per hub. Its spec is `docs/specs/2026-12-10-sigma-canvas-design.md` in the plugin.

- **It needs main with a clean tree.** An app on another branch, or with uncommitted changes, is skipped with why.
- **It captures each React Native app whole once,** under the gate's lock. A web app is skipped for now.
- **It writes `<design>/<app>/`** in the hub: the `design` folder of the `sigma` block, `sigma/design` by default.
  - `system/project/`: the Design System. Tokens from the app's look, one component per catalog component, its stories as variants, grouped by level then folder. It is synced from code: its page is read-only.
  - `screens/project/`: the screens canvas. One artboard per screen state, a page per route folder, the system installed.
    - A screen that wasn't captured is named in a note on its page.
    - The canvas opens on its first page that has a screen drawn.
  - `sigma.json`: per state, its artboard or component, the hash of its tree, and the `file:line` that draws it.
- **The elements are real,** not pictures: flexbox, live text in the app's fonts, components imported from the system.
- **Each element is drawn where the device measured it.**
  - Every box has its measured width and height, so the artboard lays out as the screenshot shows it.
  - A text is never pinned hard: Chrome may set its glyphs wider. One line stays one line, at least its measured size; more lines keep their width and grow.
  - Where a native host pads what it holds past its style (a safe area view), that inset is drawn as padding.
  - Where the flow would put a child elsewhere than the device did, the child gets the margin, or the top and left, that puts it there.
  - A box scaled or turned keeps its style's geometry: its measures are warped.
- **What the device draws natively is drawn from what the capture kept:**
  - a react-native-svg drawing as inline `<svg>`, its ids prefixed per drawing;
  - a text input as its value, else its hint in the hint's colour; a secure one as its dots, never its characters;
  - a masked view whose mask is text over a gradient, an svg or a picture as that text filled with it;
  - on iOS, an expo linear gradient in its box's unit square, stretched with it and blended unpremultiplied, as iOS draws it (along one side too);
  - on iOS, a line taller than its font with its glyphs where iOS sets them, from the font file's metrics. Android sets them as the browser does.
- **A map, a video, a picker or a switch is a labelled placeholder** of its measured size. Over another element's text it is a bare outline.
- **Bundled pictures are found wherever the bundler resolves them:** the folder Metro served them from, the assets folder, then any folder of the app (dot folders such as `.storybook` included). One not found is left out with a note naming the folders looked in.
  - Two pictures of one name in two folders are two copies: the second named with its content's hash.
- **The app's fonts are those it loads anywhere:** expo-font's config, `useFonts` and `loadAsync` maps in any source file, `react-native.config` asset folders, and the native font folders. Dot folders are searched as for pictures.
- **Nothing outside the app is read:** a picture or a font whose path climbs out of the app root, or a link to a file elsewhere, is left out.
- **A screen's text is markup,** inside each `<x-import>`, and so is a component nested in another. Editing a text on the canvas edits markup. A component's own boxes come from its `frame` prop.
- **Each image the app loads from its asset CDN is copied into the system,** once per content, as `assets/cdn/<hash>.<ext>`: a canvas loads no image from another host. Init fetches only the CDN host the capture config names. An image it cannot copy (another host, a failed fetch, past 8 MB) is a picture slot, listed in the report and under `missingImages` in `sigma.json`.
- **Past 40 pages or 512 files,** folders merge into their parent, then a page shares one artboard. The report says which.
- **It prints the size report:** the files and bytes written, against the pictures the capture took. Then it deletes those pictures.
- **`--fidelity` measures each screen artboard against the device first,** before the pictures go. `sigma fidelity` measures them while a capture folder still holds its screenshots.
  - Each artboard is drawn offline in Chromium at the device's density. Any address that is not a file fails it.
  - It is compared pixel by pixel with the screenshot of the same state. The status bar and the home indicator are left out, from the safe area's insets.
  - A pixel differs when a channel differs by more than 2 of 255. Each differing pixel goes to a named category, which holds while at most its threshold of its region differs:

    | Category | Its region | Threshold | Where the number comes from |
    | --- | --- | --- | --- |
    | native blur or shadow | a shadow's ring, a blur view's box, less what is painted over them | 50% | No sample yet: provisional until a capture with shadows measures one. |
    | text anti-aliasing | a text box, and only a glyph edge's pixel (it lies within the other image's pixels one pixel round it) | 8% | 27 iOS screen states of one app, iPhone 18 Pro, one embedded family: 0.77% to 7.12%, median 3.93%. The largest, rounded up. |
    | an animation still moving | a spinner's box; in a state captured moving, an animated element's box | 40% | One spinner: 35.28% of its pixels. Rounded up. |

  - What no category explains is printed as boxes in points. A state matches when nothing is unexplained and each category holds.
  - An artboard that fails to draw (it reaches the network) fails its own state. The others are still measured, and the command exits 1.
  - The screenshots serve the measure only: nothing keeps or draws them.
- **Files are written whole or not at all.** A capture that stops keeps its pictures: run init again with `--resume`.
- **Commit the design folder.** Setup stops when git ignores it, naming the rule: remove the rule, or set another `design` folder.

## Capture a React Native app

```sh
node <plugin root>/tools/sigma/sigma.mjs capture --hub <hub> --app <app root> --config <capture config> [--platform ios|android|both] [--source stories|routes|all]
```

- **Every Storybook story** is captured on the pinned simulator and emulator, through Metro started with Sigma's runtime.
- **The app's own routes** are captured too when the capture config has a `routes` block (`--source routes` for them alone). Metro runs the app's normal root, Storybook off, its data seams pointed at Sigma's fixture server. Each state is a cold app: prepared by the hub's project module (`routes.project`, its `prepare(values)`), then its route opened by deep link.
  - **A route is captured once per route scenario that names it** (`routes.scenarios`: the routes, their segments' values, the `prepare` values). Setup drafts one `default` scenario with the routes no story renders.
  - **A route that needs a session** needs a scenario whose `prepare` the project module turns into one. Without it the app goes to sign-in, and the state fails as `redirected`.
  - **A route whose file uses the gRPC stream** stays on its stories: the stream has no seam to replay. The board says so.
  - Show the owner CONTRACT.md's route-mode section before writing a project module: it is the project's code, in the hub, never in the app.
- **A story that never renders can leave the app hung.** Once two stories in a row do not render in time, the app is relaunched and the second is asked again. A story the run skips (quarantined, or resumed) neither counts nor breaks the row: it never touches the app. After 3 relaunches in a row that did not help, the run stops relaunching for them and says so: the end-of-run retry takes them. Once 5 stories in a row get an answer from the app, it relaunches for them again. Each launch probes a story of the run; one that does not render relaunches the app and probes the next, up to 3 times.
- **A story with motion records a clip after its still.** Its `parameters.designCanvas.motion` is `{ duration, trigger: 'mount' }`, at most 8 s. The clip is `<capture>/clips/<hash>.mp4`, named in the manifest, and video out plays it. A web page records none.
- **Never start a capture while another one uses the simulators or Metro.**
- **What a tree keeps beyond styles and boxes,** for the canvas to draw it as the device does:
  - `svg`: each react-native-svg element's drawing attributes, as the code wrote them (geometry, `d`, paints, opacity, transform, clip paths, `viewBox`, gradient stops);
  - `input`: a text input's `placeholder`, `placeholderTextColor`, `value`, `defaultValue`, `secureTextEntry`, `multiline`. A secure input keeps only `length`, its number of dots: never a character;
  - `role: 'mask'` on a masked view's first child, the element it masks with;
  - `asset.dir`: the folder Metro served a bundled picture from, its file named without its density;
  - `window.insets`: the safe area's insets, from react-native-safe-area-context.
  A capture from before these fields draws as before for them: capture again to get them.

## Capture a web app

A web app's capture config says `"platform": "web"`. `sigma setup` drafts one for a Next or Vite app.

```sh
node <plugin root>/tools/sigma/sigma.mjs install-browser          # says what it would download, and where
node <plugin root>/tools/sigma/sigma.mjs install-browser --yes    # only after the user said yes (~250 MB)
node <plugin root>/tools/sigma/sigma.mjs capture --hub <hub> --app <app root> --config <web capture config>
node <plugin root>/tools/sigma/sigma.mjs build <capture> --app <app root> --config <build config>
```

- **Ask before the download.** Chromium is about 250 MB. Run `install-browser` without `--yes`, show the user what it says, and pass `--yes` only after a yes.
- **Sigma starts the app's dev server itself** and stops it at the end. It refuses a production build: component names are minified there.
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
- **The board of all apps** is `<out>/index.html`: one tab per app, and its screens, design system, assets, and Changed once recaptured.
- **`<out>/board.json`** is for agents. It keys every component by app and source file, `<app>:<file>#<export>`, so two apps' `Button` never merge.
- **Each build lists the other open PRs** with `gh`, and badges what they reach (see "The gate").

## Copy for Claude

Every element of the board has a reference. The inspect panel shows it, with a **Copy for Claude** button.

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
   - a crop of the screenshot, as an image and a file.
2. **Read the code at `file:line`** before editing. The crop and the style say what it looks like now.
3. **Edit the code.** The board is read-only. Claude is the only way to change it.
4. **`sigma_states`** with the changed files says which states the change reaches.
5. **Recapture** (below), and point the user at the Changed view.

- **`sigma_find`** finds a component by name, or an element by its text, testID or owner, each with its reference. Use it when a reference no longer resolves: the screen changed since it was copied.
- **`sigma_status`** lists each app, its capture and board, and its last recapture, with where each run's time went.

## Recapture what a change reaches

```sh
node <plugin root>/tools/sigma/sigma.mjs states --hub <hub> [--app <name>] [--since <git ref>] [--platform ios|android|web] [--preview [--states <id,…>]]     # as JSON
node <plugin root>/tools/sigma/sigma.mjs recapture --hub <hub> [--app <name>] [--since <git ref>] [--platform ios|android|web] [--preview [--states <id,…>]] [--dry-run]
```

- **The changed files** differ from `--since` (default `HEAD`: the uncommitted ones), new files included. `--files a,b` names them instead.
- **The states captured again** are those whose imports reach a changed file:
  - a story through its stories file and Storybook's preview;
  - a page through its page file and every layout above it;
  - every state, for a token file (the Tailwind config, a theme stylesheet).
- **The others keep their capture.** Out of the change's reach, they are carried into the new code version.
- **A warning names a changed file that reaches no state but may still change what renders** (`package.json`, a config). The others' capture may then be stale: capture the app whole, or run the gate.
- **Before and after** are recorded in `<capture>/recaptures/latest.json`. The boards are rebuilt, with a **Changed** view: each state before and after.
- **Changed means the tree changed,** never the pixels. A state changed when its tree hash differs: the tree, plus the bytes of each bundled image, font and asset CDN image it names. So an image replaced under the same name counts.
- **Main keeps no picture.** A before with no picture says "No picture kept: see the app canvas", with the state's file in `sigma/design/<app>/`.
- **The app's canvas is rewritten where its trees changed,** once `sigma init` wrote it. Only the files whose bytes differ are written; every other file stays byte for byte. Leave them uncommitted: `land` offers to commit the PR's canvas before the merge, and the refresh after it draws main's back (see "Commit the canvas", below).
- **Pictures and clips belong to the feature that took them:** the app repo's branch, by its exact name. A detached HEAD's are its commit's.
  - They sit in the capture folder's `images/` and `clips/` while that feature captures. `pictures.json` names it.
  - Once another feature captures, they move to `features/<folder>/`. The folder is the branch's safe name plus 8 hex of a hash of its exact name, so `a/b` and `a-b` never share one. Its `feature.json` names the branch.
  - They never go into the baseline. The refresh deletes them once the feature is done.
  - Folders an older Sigma named by the safe name alone are moved to their branch's folder on the next capture. One that two live branches could have written is left in place, and the refresh names it in a note.
- **A failed capture records nothing.** Its exit code is the run's.
- **A React Native recapture runs on the devices.** Never start one while another capture is running on the simulators.
- **`--platform`** captures one platform only. What the change reached on the others is stale: it keeps its old capture, off the new board, until a whole capture or the gate takes it.

### A preview: what shows the change first, in minutes

A recapture takes every state a change reaches, on both platforms: for a shared button, hundreds. A preview takes what shows the change best, in this order, up to a cap:

1. the changed components' own stories;
2. the first state of each screen that renders one of them (the catalog's own reach, by symbol, through barrels);
3. the states named with `--states` (a design's);
4. file reach (above), for a changed file the catalog does not place: a hook, a util, a stories file, a token file.

- **The catalog is rebuilt from the code first,** without a device, so a new component is placed. If it cannot be rebuilt (a type error), the preview uses file reach, and says why.
- **One platform:** `--platform`, else the hub's `sigma.preview.platform` (`ios` by default). A web app's is the web.
- **The cap:** the hub's `sigma.preview.max` (12 by default). The JSON lists the rest under `left`, each with why: the gate checks it before merge.
- **What it reached and did not capture** (past the cap, the other platform) is `stale`: off the new board, as with `--platform`. For a shared component that is most of the working board, until the gate or a whole capture. Main's baseline is untouched.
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
node <plugin root>/tools/sigma/sigma.mjs baseline --hub <hub> [--app <name>] [--ref main] [--refresh [--lock-wait <seconds>]]
node <plugin root>/tools/sigma/sigma.mjs gate --hub <hub> [--app <name>] [--lock-wait <seconds>]
```

1. **Record main's baseline once.** On main, capture and build each app, then run `baseline`. It refuses a repo not on main, and a board not captured from main's commit.
   - The baseline keeps the trees and each state's tree hash (`tree-hashes.json`), read with main's bytes. It keeps no picture and no clip.
   - **After each merge, refresh it** with `baseline --refresh`, on main with a clean tree. It captures again only what main changed since the baseline, then records main's HEAD. It takes the gate's lock, so pass `--lock-wait`.
   - A baseline already at main's HEAD is left as it is. A merge that reaches no state captures nothing.
   - It captures the app whole only when reach cannot decide, and says why, as the gate does.
   - After a change to the hub's capture config or quarantine file, capture main whole and record the baseline again: no reach sees those.
   - **It is the canvas's safety net** (see "Commit the canvas", below). It draws each app's canvas again from main's baseline, by tree hash, then commits what changed in the hub, once.
   - **It deletes the pictures of each done feature.** How "done" is decided:
     - **With gh (preferred):** a branch is done when its latest PR is merged or closed (`gh pr list --state all --head <branch>`, run in the app repo). A squash-merged branch you kept counts. An open PR, or a branch with no PR, is kept.
     - **Without gh** (not installed, signed out, not a GitHub remote, or a failed call): only a branch gone here and on every remote is done. Each other branch is kept with the note `kept <branch>: cannot tell whether it merged (no gh); delete the branch or install gh`.
     - **Ancestry alone never deletes.** A squash merge leaves none, and a branch just cut from main has it.
     - **A detached HEAD** is done when its commit is gone, or is on main and not checked out.
     - **Never done:** the feature the app repo has checked out now, and main's own pictures.
     - Run `git fetch --prune` in the app repo first, so a branch deleted on the remote counts.
2. **Commit everything on the PR's branch.** The gate refuses a dirty tree: the stamp certifies the committed tree.
3. **Run the gate once, on the final tree.**
   - One gate runs per machine, behind the lock `/tmp/grimoire-sigma-gate.lock` (`SIGMA_GATE_LOCK_DIR` moves it). `--lock-wait` queues behind a running gate.
   - Past the wait it prints `BLOCKED`, naming the holder. Report that; never break a live holder's lock.
   - With a baseline, only the states the PR reaches are captured again. The others stand as main's.
   - Added, deleted and renamed files count as modified ones do. A new story or route is captured as new. A state whose story or route the PR removes is dropped, and shown removed with its before. A test or a doc reaches nothing and costs nothing.
   - The PR is captured whole only when it changes a file no state reaches through an import that may still change what renders (`package.json`, a config, an image no import names). Docs, tests and repository meta never count. The gate notes why.
   - Without a baseline the PR is captured whole, and its board has no Changed view.
   - A capture that stops (the app stopped answering on a loaded machine) is resumed once before the gate fails. A gate run again on the same code resumes it rather than starting over, unless the capture config changed. A story that timed out is captured once more at the end of the run, on its own.
   - A state the PR reaches that the capture does not find is shown missing.
   - A state changed when its tree hash differs from the baseline's, never its pixels.
   - The board opens on **Changed in this PR**: each state before and after, naming the baseline and its date. Before has no picture: main keeps none.
   - The board is published where setup said: local, Vercel (the owner's `vercel` CLI) or S3 (the owner's `aws` CLI).
   - The stamp is written only when every repo's committed tree is still the one the run started on, and clean.
4. **Open the PR** with `cd /abs/path/to/the/worktree && gh pr create …`.

The stamp is `.sigma-green` at the top of each app repo. The gate keeps it out of git through the repo's own `info/exclude`.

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
- **`sigma baseline --refresh` after a merge is the safety net.** It draws the canvas from main by tree hash. What main changed is rewritten. A PR committed with a yes and then closed unmerged is drawn back to main. One commit names each app's main commit, and none is made when nothing changed.

Exit codes of `canvas`: `0` when every app was measured, `1` when one was skipped, had no gate capture, or the commit was refused, `2` on a bad call.

```text
<git rev-parse HEAD^{tree}>
apps: <app>, <app>
preview: <the board's path or URL>
at: <ISO time>
```

Exit codes:
- `0` when stamped.
- `1` when refused (dirty tree), `BLOCKED`, or failed: no stamp.
- `2` on a bad call.

### Other open PRs

- **At each build and gate,** `gh pr list` names the repo's open PRs. Their changed files are mapped to states and components through the imports.
- **Each state and component they reach** carries a badge "also changed in #NNN", linked to the PR, with when this was computed.
- **The gate warns** about what the branch shares with them. The warning never blocks.
- **A fork's PR, and a missing or signed-out `gh`,** are skipped with a note on the board. `SIGMA_GH` names another gh program.

### The hook a hub registers

`tools/sigma/hooks/require-sigma-gate.mjs` blocks `gh pr create` when the branch touches an app's UI and the stamp is missing, stale, or for other apps, or the tree is dirty.

1. **Copy it** into the hub's `.claude/hooks/`. It needs only Node. An installed plugin's path changes with each version, so the hub keeps its own copy.
2. **Register it** in the hub's `.claude/settings.json`, in `PreToolUse` beside the other Bash hooks:

```json
{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/require-sigma-gate.mjs\" --hub \"$CLAUDE_PROJECT_DIR\"" }
```

- **UI paths** are the app's `gate.paths` globs in its sigma block entry, from the app root: `"gate": { "paths": ["src/components/**", "src/app/**"] }`.
- **Without them,** they are the components, routes and stories folders its build config names, and its token files.
- **It compares the branch with `origin/main`,** and blocks when it cannot.
- **It reads the command's own words.** A quoted `gh pr create` is not one. The checkout is the last `cd`, else the session's cwd. A `--repo` naming a repo the block does not list passes.
- **Never write `.sigma-green` by hand,** and never bypass the hook.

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

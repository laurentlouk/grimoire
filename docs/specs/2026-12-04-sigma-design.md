# Sigma, the project's design board built from its code: design

**Status:** approved 2026-12-04, roasted with the owner · **Origin:** the reference project's design canvas (the RN app `tools/design-canvas`, the reference app PR; spec and plan in the reference hub PR, `docs/specs/2026-11-29-design-canvas-design.md`, D1–D21) · **Name:** "Sigma" is the working name the owner used in the roast; confirm before release.

## Problem

The reference project built a design canvas for its React Native app: every Storybook story captured on an iPhone simulator and an Android emulator, settled until three screenshots match, and published as a static board. The board shows screens, components, the design system (fonts, text styles, colours, paints, radii, spacing, borders) and the places where the code leaves the tokens. It works, but it is the reference project-only:

- **About 60% of its ~13k lines are generic.** The manifest and store, the version key, the settle loop, crops, the catalog, the token inventory and the site do not know the reference project.
- **A layer is React Native-only.** This covers the collector that walks the React tree, the Storybook RN control server, and simctl and adb.
- **About a dozen files are the reference project's.** They hold device names, the asset CDN hosts, the bundle id, the atoms/molecules/organisms layout, the Text atom, and NativeWind's rem conversion.
- **It needs Storybook.** Most projects, the reference project's webapp included, have none, and the owner does not want to add it.

The owner's goal is larger than a component gallery: **replace Figma in the long run**. The board is a read-only "Figma" made from what the code really renders, and every change goes through Claude, which edits the code.

## Goals

- **One board per project, across all its apps.** It covers React Native apps, web apps, or both. For the reference project, that means the app and the webapp.
- **Built from the running application.** The unit is a screen: an app put in a state (a route plus data). Components are extracted from the screens.
- **Storybook optional.** When a project has one, Sigma uses it to seed the board and refresh it, and never removes it.
- **Set up and updated by grimoire.** It discovers the apps, routes, data sources and tokens, asks what it may not decide, and can run again later to pick up what changed.
- **Read-only, editable through Claude.** Every element has a stable reference that Claude resolves to code.
- **At least as good as the reference project's canvas.** It must match the reference project's canvas in quality before the reference project switches.

## Non-goals (v1)

- **Comments on the board** (the reference project's S3). The owner has no solution for them yet (D13).
- **Editing on the board.** The board never writes code; Claude does.
- **Removing Storybook** from a project that has one.
- **Creative-development surfaces** (WebGL, scroll stories, illustration) unless the setup's question says to include them (D5).
- **Browsers other than Chromium,** and devices other than one pinned iOS simulator and one pinned Android emulator per project.
- **Figma retirement steps** (file freeze, handoff). They come once the board has proven itself.

## Decisions

**D1. Sigma is a grimoire core tool, `tools/sigma`, beside `tools/graph`. It is not a mod.**
- It comes with:
  - a `sigma` skill (setup, update, capture, build, publish);
  - MCP tools on the graph's pattern, for D11;
  - its config in the project's `grimoire.config.json`.
- The pipeline uses it: `review` gets visual proof of a UI PR, and `implement` checks a screen.
- Rejected:
  - **A mod under `mods/`, like grimoire-voice.** grimoire-live and grimoire-voice are mods of Claude Code's own interface, registered through `hooks/register.tsx` on `claude-code`. Sigma is a pipeline tool, like the graph.
  - **An npm package.** grimoire publishes nothing to npm, and the root package.json is private. It would add a release channel for one tool.

**D2. Sigma replaces Figma in the long run: a read-only board of what the code renders, changed only through Claude.** *(owner)*
- Rejected:
  - **An editable canvas.** Two sources of truth, the canvas and the code, are exactly what Figma already is.

**D3. The source of states is the running application: its routes, put in states by data scenarios (D7). Storybook, when present, is one more source.** *(owner)*
- **The setup imports Storybook stories** as states, to seed the board the first time. A later update re-imports what changed.
- **Storybook is never required, added or removed.**
- Rejected:
  - **Storybook required.** the reference project's webapp has none, and the owner does not want one there.
  - **A generated harness that renders components alone with invented props.** Those would be stories under another name, and states nobody renders.

**D4. Components are extracted from the screens through the React tree, on both platforms. The board has sections, screens and components.** *(owner)*
- **On React Native,** the collector already walks the fiber tree and records each element's owner components.
- **On the web,** the same walk runs from a script injected before React loads (Playwright `addInitScript`), hooking `__REACT_DEVTOOLS_GLOBAL_HOOK__` as React DevTools and react-scan do. Component names survive in development builds.
- **Each component lists every variant really rendered,** deduplicated by image and tree. Each variant links to the screens and states it appears in: where a component is used, and when.
- **Screens are grouped in sections,** from route groups and the setup's answers.
- Rejected:
  - **Components only from the import graph.** It shows where a component could appear, not what it looks like there.

**D5. The setup finds every app in the project, lists them, and asks which to include. It asks explicitly about creative development.** *(owner)*
- **Detection:**
  - The repos come from `grimoire.config.json`.
  - The kind comes from `package.json`: `expo` or `react-native` is an RN target, `next` or `vite` is a web target.
  - Routes come from expo-router's `app/` or Next's `src/app`/`app`.
  - Storybook, if any, is found from `.storybook/main.*`.
- **Creative development** is what the setup recognises, or the owner names: WebGL canvases, scroll-driven stories, illustration components. The setup asks whether to include it. It may pollute the board.
- For the reference project: the webapp's scroll story and its characters are excluded. All the UI is kept (buttons, fields, cards), including the UI used inside the site.
- A page is left out when it renders from a left-out folder: it, or one of its layouts, imports that folder directly. A page whose shared UI only borrows a helper from it is kept (amended 2026-12-05, 0.63.1: the reference project's profile share page was hidden because its card imports the story's pointer tilt). A page importing the folder through a re-export file (an `index.ts` barrel outside it) is kept too: the owner adds that barrel's folder to the excluded ones if it should go.

**D6. The setup also updates.** *(owner)*
- Run again, it rediscovers apps, routes, components and data sources. It re-imports changed Storybook stories and shows what is new or gone before writing anything.

**D7. Data: the setup discovers how each app gets its data, proposes how to capture each source, and asks before recording or redirecting anything.** *(owner)*
- **Discovery covers any protocol:** GraphQL, REST, a CMS SDK (Sanity…), gRPC, Firebase. It is read from env vars, HTTP clients and SDKs in the code.
  - The reference project's webapp, for example: `API_GRAPHQL_URL` (server-side) and Sanity (`NEXT_PUBLIC_SANITY_*`).
- **The default proposal is record then replay.** Sigma records real answers once from a backend the owner names, then replays them from its own fixture server at every capture. Each state is a named set of answers (empty, filled, error).
  - Captures are then deterministic, so image hashes are stable and the PR diff has no false positives. They also need no backend running.
- **Sigma never modifies the app's code for data.** It only uses seams the project already exposes, such as an API base URL in an env var. A source with no seam is reported, and its screens stay out until the owner decides.
- **Guards:**
  - Recording never targets production, only a local or dev backend the owner names.
  - Recordings can hold personal data: the setup asks where they are stored and flags what must be scrubbed before they are committed.
- **A gRPC stream is not replayed (decided in slice 7 from a measured attempt, 2026-12-04).** The reference app's stream runs in a native client library, in Rust, whose address is built in at compile time (`option_env!` in its config module); the JavaScript side passes a token and ids, never an address. There is no seam to point at a fixture server short of rebuilding the native binary, and a fixture server would have to speak TLS gRPC over HTTP/2 besides. So:
  - a route whose own file uses the stream client is not captured from the route; the board says "needs the gRPC stream …: captured from its stories". On the reference app that is one route (`chat/direct/[userId]`);
  - what a route reaches through shared code does not decide it: 48 of the reference app's 53 routes reach the stream client transitively (an alert helper, a message type), sign-in included;
  - signed-out routes never start the stream (it needs a session). A signed-in route state does, against the backend the dev client was built with, outside the JavaScript guard: the hub's project module must keep it offline (CONTRACT.md, route mode).
- **A route capture replays the same sources as the web's:** each seam the owner said yes to is pointed at the fixture server through Metro's env (Expo inlines `EXPO_PUBLIC_*` as it bundles). A query cache over the app's own fetcher (`@tanstack/react-query`) reaches the backend through that fetcher's seam, so it is no source of its own; any request to elsewhere is blocked and named by the guard.
- Rejected:
  - **The real local backend at every capture.** It is heavy (the reference project's stack takes about 15 min), and its data moves between captures.
  - **Code-level mocks** (MSW in the app). They put a mock into the project.
  - **Recording or redirecting without asking.** Intrusive (the owner, 2026-12-04).

**D8. The footprint in an app is as close to zero as the platform allows.**
- **Web: nothing.** The collector is injected by the browser at capture.
- **React Native: injection from outside by default.** Sigma starts Metro with `EXPO_OVERRIDE_METRO_CONFIG` pointing to a generated config.
  - That config loads the app's own `metro.config.js` and adds the collector before the main module.
  - Expo marks the variable internal and unstable (`@expo/cli` `instantiateMetro.js:245`), so the setup checks that it still works.
  - If it does not, the setup offers, with consent, a generated folder in the app. The folder has a "do not edit" header and the plugin version. The runner offers to resync it when the version drifts.
  - *(amended in review, 2026-12-04)* The check is built: setup reports, and a capture refuses before starting Metro, when the app's `@expo/cli` no longer reads the variable. The consented fallback folder is **deferred**, tracked in its own ticket, until an Expo upgrade needs it.
- **Storybook import** uses the project's existing stories as they are.
- Rejected:
  - **Copying the collector into every project from the start.** It is code to keep in sync in each app.

**D8a. On React Native, the app keeps a small cooperation contract. It reaches Sigma's runtime through one optional `require`, never a plain import.** *(found in building slice 2, 2026-12-04)*
- **Why.** The reference app already cooperates with its canvas from its own code:
  - components hold their spinners and caret still during a capture;
  - story fixtures answer GraphQL by operation name, or leave a query loading;
  - the database opens in memory in capture mode;
  - Storybook's preview registers the canvas decorator.
  An app file that imports a Sigma module would break every build made without Sigma.
- **The hook.** `.storybook/preview` holds `let sigma = null; try { sigma = require("@grimoire/sigma-runtime") } catch {}` and adds `sigma.decorator` when it is set.
  - The two lines may live in a module the preview imports instead (the reference app's `utils/sigma.ts`); discovery follows the preview's imports to find them (found in slice 6, 2026-12-04).
  - Metro bundles a `require` inside `try` as an optional dependency (`allowOptionalDependencies`, on in Expo's defaults). Without Sigma it resolves to nothing, and the app builds as before.
  - Sigma's generated Metro config (`EXPO_OVERRIDE_METRO_CONFIG`, D8) resolves that name to Sigma's runtime through `resolver.resolveRequest`, watches its folder, and resolves its packages from the app's `node_modules`.
  - Probed on the reference app, 2026-12-04: with the override, the bundle contains the runtime; without it, the bundle builds and does not.
  - Metro's `getModulesRunBeforeMainModule` was probed first and rejected: it runs only modules already in the graph and never adds one.
- **Route mode needs no new line in the app** *(slice 7, 2026-12-04).* A capture of the app's own routes (no Storybook) loads the runtime through the same optional `require`, reached from the app's normal root: any module the root imports may hold the two lines (the reference app's `constants/db.ts` imports `utils/sigma.ts`); an app whose root reaches none adds the two lines to its root layout. Sigma's Metro config also resolves `@grimoire/sigma-runtime/run` to a module it writes per run (the runner's channel, the fixture server, the hub's project module); the runtime then polls the runner over plain HTTP, walks the tree from the app's root through React DevTools' global hook (a development build), and lets the fixture server through its guard.
  - **The hub's project module** (code in the hub, bundled for the run only, the D9 split) prepares each state from the scenario's values: a session seeded through the app's own stores, never an edit of the app. Probed on the reference app, 2026-12-04: a hub module importing `@/context/identifier` is bundled with the app's alias resolved.
- **Sigma's runtime** holds the collector, the decorator, the network guard, the control-server client and the route-mode channel client.
- **The app's side** is plain values it owns:
  - capture mode, which is `sigma !== null`: loaded means a capture run, and no flag is read;
  - the still props it spreads;
  - its fixtures' answers, with `Symbol.for('sigma.still-loading')` for "still loading";
  - its capture database.
  None of it imports Sigma. The app files that need capture mode use the same two lines.
- **The contract** is `tools/sigma/app/CONTRACT.md`.
- **The setup** shows the contract, writes nothing in the app without consent, and checks the hook on each run. A missing hook is reported with the line to add.
- **The runtime's tests** need React Native. They run under the consuming app's Jest (its preset), as part of the local `sigma:verify`, never in grimoire's CI.
- Rejected:
  - **A plain import through a Metro alias.** Every build without Sigma breaks.
  - **Running the runtime before the main module.** Metro does not add a module to the graph for that.
  - **The whole runtime copied into the app** (D8's fallback). It is code to keep in sync in each app, so it stays the fallback.

**D9. Sigma's code lives in grimoire. A project's board lives in its hub repo, not in each app.** *(owner)*
- For the reference project, the hub is the project hub. It holds:
  - the `sigma` block of `grimoire.config.json`: apps, exclusions, devices, publish target;
  - the data scenarios and recordings;
  - the command that captures, builds and publishes.
- For a single-repo project, the hub is the repo itself.
- **Captures** (thousands of images, content-addressed) are not committed; they are published (D10).
- Rejected:
  - **The board inside an app's repo,** as in the reference project's canvas. One board covers several apps.

**D10. The publish target is asked at setup: local only (no account), Vercel, or S3.**
- The reference project keeps its own Vercel project (canvas spec D3).
- Creating a hosting project or adding a secret is an account action and needs the owner's go-ahead.

**D11. "Editable through Claude": a stable reference per element, a "copy for Claude" button, and MCP tools.** *(owner)*
- **The reference** names the app, screen, state and element path.
- **The MCP tools** resolve a reference to the component, its `file:line` (the React owner's source), its computed styles and a crop of the stored image.
- **After an edit,** Sigma recaptures only the screens whose imports reach the changed files, and shows before and after.
- **The board stays a static site with nothing to secure.**
- Rejected:
  - **A chat inside the board, driving Claude from the browser.** It needs a server, authentication and network exposure.
  - **A plain text description to paste.** Claude would have to find the file itself.

**D12. The gate and PR diff of the reference project's canvas (its S4), generalised.** It adds an announcement of other open PRs. *(owner)*
- **The gate** follows the existing stamp gates: dirty-tree refusal, a machine lock with wait, capture, publish, a stamp equal to the committed tree hash, and a PreToolUse hook on `gh pr create`.
- **Main is the baseline,** and a PR board opens on "Changed in this PR", before and after.
- **The gate captures only what the PR changes** against the baseline's commit (`git diff --find-renames`). *(owner, 2026-12-09)*
  - **What changed first, then what the AI picks.** *(owner, 2026-12-17)* The changed code's own states are captured. When one changed, or the code has none, the states that use it are listed at risk, and the AI picks which to check. Its spec is `2026-12-17-sigma-own-first-design.md`. Where this section says a reached state is captured, read it with that spec.
  - Added, deleted and renamed files go through the same reach as modified ones. A renamed file counts under both its names.
  - Each changed file that existed at the baseline's commit brings its text from then into the import graph. A deleted one stays in the graph, and an edited one still imports what it imported. So every state that rendered a file before the change, or renders it after, is reached.
  - The states the code at HEAD declares are read without a device: its stories, and its route or page plan. A reached state the code no longer declares is gone: dropped from the board, shown removed with its before. A declared state that neither main's board nor its catalog knew is new: captured, and shown with no before. A reached state the catalog knew but main's board never captured is no new state: it is not captured, and the gate notes it, with how to add it (a full capture of main, on the owner's word).
  - A state main's board holds that neither its catalog nor the code at HEAD ties to a file cannot be reached: it keeps main's capture, and the gate and the refresh note it.
  - A changed file that reaches no state is ignored when it cannot render: a test, a doc, repository meta.
  - Any other unreached file means reach cannot decide: `package.json`, a Babel config, an image no import names. The gate then stops before any capture, with no stamp, and names each file.
  - **Sigma never captures every story by itself.** *(owner, 2026-12-17: "It should never do this by itself.")* A full capture runs only when a person asks for it, in those words: `--full`, on `sigma capture`, `init`, `gate`, `baseline --refresh`, `recapture` and `views --capture`.
    - Without `--full`, each of them stops before it captures anything. It says how many stories, about how long (from the app's last captures), and the command to type.
    - The gate and the refresh stop when reach cannot decide, when git cannot compare, when there is no baseline, and when the change is to the own code of every story. Every app is read before the first one is captured.
    - A board of at most `sigma.preview.max` stories is captured when a change touches all of it. The owner set that number as what may be captured at any time.
    - An `--only` that matches or names every story needs `--full` too. So does every screen at once on a device view.
    - No agent passes `--full` on its own. A stale baseline is said in one line, never refreshed as a follow-up.
    - Measured on a React Native app of 1,086 stories: a gate captured them all for a PR that reached 518, because 27 changed files were tied to no story. A refresh started by an agent then ran for hours.
    - Rejected: **capturing what the PR reaches, then giving no stamp.** The run would be taken again once the files are read.
  - **`--accept <file>[,<file>…]` names such a file someone read and found to draw nothing,** as `sigma update --accept` does: it then captures nothing, and the gate notes it. *(owner, 2026-12-15)* For a route no state captures (a screen kept on its stories), what only that route imports, or native code the capture's installed binary does not even hold (a speech module's Swift and Kotlin, a Rust library), a full capture costs an hour per platform and shows nothing the file changed. An `--accept` no change needed is noted too. The refresh takes it, for the same files once merged. Rejected: **deciding it alone, by file kind** (a route file, native code). A root layout wraps every story without any story importing it, and a native view draws: only someone who read the file can say it draws nothing.
  - This replaces "a PR that adds or removes files is captured whole", which made every PR with a new file pay a whole capture.
  - **The PR's change is read from where its branch last left main,** not from the baseline's commit: the merge base of HEAD with main, on the remote or here, the newer. *(owner, 2026-12-15)* Main may have moved on since its baseline was recorded, or the branch may have left it before. What main changed in between is not the PR's: it keeps main's capture, and the gate names the two commits in a note, with what to do (refresh the baseline, or merge main into the branch). The baseline's commit is used only when git cannot say. The record stays against the baseline. Measured on a React Native app: main had merged a new `package.json` script since its baseline, and a PR touching 17 files was captured whole, 1,031 states per platform, where it reached 163.
- **Main's baseline is refreshed, not captured again:** `sigma baseline --refresh`, run on main after a merge. *(owner, 2026-12-09)*
  - It applies the gate's selection to what main changed since the baseline, under the gate's lock, then records main's HEAD as the baseline. It reads each baseline and main's HEAD again once it holds the lock, so a baseline another refresh recorded while it waited is found current.
  - A refresh that fails names every app in its report: the one that failed, with why, and each it did not reach.
  - A merge that reaches no state captures nothing. The board's states are stamped with HEAD's code version, as a capture of it would stamp them.
  - When reach cannot decide, it captures nothing and leaves the baseline where it is, unless `--accept` names the file. `--full` captures the app whole, its baseline already at main's HEAD or not.
  - Rejected: **accepting the last gated PR's board when its tree hash equals main's.** The trees are equal only when the PR held all of main when it merged. When main moves after the gate, or two PRs merge in a row, they differ, and every such merge would need a whole capture. The capture folder also holds whichever PR gated last, not necessarily the one merged. The refresh works after any number of merges, in any merge style, and reuses the gate's code.
  - Neither the gate nor the refresh sees a change outside the app's code, such as the hub's capture config or quarantine file. After one, main needs a full capture: `--refresh --full`, on the owner's word.
  - A state the change reaches that the capture does not find (its story index lacks it) is left off the board and the baseline, with a note, never kept with main's old image as the new code's.
- **A capture that stops is resumed, not started over.** *(owner, 2026-12-09)*
  - The gate and the refresh mark the capture they start in an app's folder with its code version and the capture config's hash. The next run of the same code with the same config passes `--resume`, which skips the states the journal holds as captured from that code. Against the baseline, the folder is reset to it all the same, then the selection's states the stopped capture took are put back.
  - Only a capture that stopped is resumed: the mark is taken off once one ends. A whole capture that starts over first takes this code's results out of the journal: a board carried into a code version stamps states it never captured with it, and those must not pass for captures of that code. Likewise, a capture of a selection that does not resume takes the selection's states out of the journal first: the code version is the commit's, and an edit not yet committed does not change it.
  - A capture that stops is resumed once in the same run before the gate or the refresh fails.
  - **What is kept is what was taken:** a captured story, and one that quarantined itself (`parameters.designCanvas.skip`), which says so in that same code. *(issue #305)* A story the quarantine file held is not kept for it: the file is no part of the code version. `--again` takes each again. The log says once how many were kept.
  - A platform with nothing left to take is not touched: its device is not prepared, and the app is not launched there.
  - Another capture config starts over: the journal does not say which config took a state.
  - At the end of every capture run, each story that failed as a slow or loaded device fails it (a render or a tree that came too late, a screen still blank) is captured once more, on its own, the app relaunched before it. A failure that comes from the story (a network call, a redirect, a throw already retried) is not. Once five retries in a row fail, the rest stay failed: the device is not recovering.
  - A story that never renders can leave the app hung, so every story after it times out too. Once two stories in a row do not render in time, the app is relaunched and the second is asked again; one that still does not render is relaunched after once more. *(issue #227)*
  - A story the run skips (quarantined, or resumed) neither counts nor breaks the row: it never touches the app, so it is no sign the app recovered.
  - After three such relaunches in a row each followed by another story that did not render, the run stops relaunching for them, with a note. The end-of-run retry takes them. Once five stories in a row get an answer from the app (any result but a render timeout), it relaunches for them again, with a note.
  - A relaunch is judged by the story right after it. Another relaunch in between (every few stories, after a clip) drops the verdict. A next story that ended empty, threw or returned no tree counts as helped: the app answered.
  - Each launch probes a story of the run before it sends the project's values. A probe that does not render (the control server's 408) relaunches the app and probes the next story, up to three times per launch, so it does not end the run. Past them the launch fails, and so does the run. A relaunched app gets all its tries to connect.
- **A state the gate captured that ends failed fails the gate.** *(issue #226)*
  - After the end-of-run retry, the gate names each such state and why, and writes no stamp. Nobody could review that screen.
  - A state the PR reaches that the capture does not find fails it the same way, named `missing`, a new one included. A story is named "not in the capture's story index or not taken"; a state the code declares as a route's or a page, "not taken".
  - A platform the gate asked the capture for (`--platform`, else every platform of the capture config) that the capture took no state on fails it too, captured whole or not, whether or not a selected state is on it. The failure names the platform and both causes: the capture was not run there, or none of its selected stories is in the capture's story index (captured whole: the story index has no story for it). A capture config the gate cannot read fails it too, naming the config. Each reached state on it is missing, and `--allow-failed` never lets the platform through.
  - `--allow-failed <id>` lets a state known to be flaky through, failed or missing. The gate notes it, and the board shows it so.
  - A state the PR reaches that main's baseline holds failed is noted: it has no before. One that blocks the gate is named in the failure alone.
  - The refresh records a state that ends failed as failed, with no tree, and notes it. The canvas draws no artboard for it, only a note saying why, never main's old artboard.
- **Other open PRs:** at each publish, Sigma lists the repo's open PRs (`gh`) and maps their changed files to the screens and components they reach.
  - Each one carries a badge "also changed in #NNN", linked to the PR.
  - The board shows when this was computed.
  - The gate prints a non-blocking warning listing what the new PR shares with others.

**D13. Comments are deferred.** *(owner)*
- The reference project's S3 (pins becoming Linear issues) is out of v1 and reopens when there is a solution.

**D14. The reference project's canvas is the reference. It is never merged; Sigma iterates until it does as well or better.** *(owner)*
- The reference app PR and the reference hub PR stay open as the frozen reference.
- **The RN app's integration branch is cut from the reference app PR.** It keeps its 64 stories and about 57 app changes (`.storybook/`, components, capture database, `utils/cdn`, `metro.config.js`), removes `tools/design-canvas`, and receives only what D8 installs.
- **Acceptance** is checked on the same app commit as the reference capture. The comparison is of content, not version keys:
  - the same stories on iOS and Android;
  - the same image hashes per story;
  - the same inspectable tree;
  - the same token inventory and divergences;
  - the same screens and components.
- **Any difference is explained,** or it is a bug in the port. None is accepted by default.
- **When Sigma matches or beats the reference,** the reference app PR and the reference hub PR are closed unmerged. The app branch and the orchestrator integration are what merge.

**D15. Code and dependencies follow grimoire's conventions.**
- **The code** is TypeScript in `src/`, built by `scripts/build-ts.mjs` into the `.mjs` files the runtime reads. Its outputs are committed and drift-checked.
- **Heavy dependencies** are installed into the user cache from a pinned lockfile with `npm ci --ignore-scripts`, as `tools/graph/lib/deps.mjs` does. That means Playwright and its Chromium, plus the TypeScript compiler for the catalog.
- **The Chromium download** (about 250 MB) is asked once, as grimoire-voice asks before Kokoro.
- **ffmpeg, simctl and adb** are checked and named when missing, never installed.
- **Tokens are read with the project's own toolchain,** from its `node_modules`: Tailwind 3 with NativeWind rem for the RN app, Tailwind 4 `@theme` for the webapp. A declared token must resolve as the project resolves it.
- **Changes ship with a version bump** of `.claude-plugin/plugin.json` and a CHANGELOG entry under it. Only `docs/` and `.github/` are exempt.

## How it fits together

- **The core** is platform-free: manifest and store, version key, settle loop (N identical screenshots), crops and clips, the catalog, the token inventory, the site generator.
- **Drivers**, one per platform, behind one interface: list states, open a state, wait for settle, screenshot, collect the tree.
  - The RN driver uses simctl and adb, Metro with the injected collector, and deep links or the Storybook control server.
  - The web driver uses Playwright, the dev server, and routes with injected collection: `getBoundingClientRect`, a whitelist of `getComputedStyle` values, classes, background-image gradients and URLs, image `currentSrc`, pseudo-elements.
- **The tree contract** (the reference app's `types.ts:18-60`) is shared.
  - storyId, text, children, box, style, window and className carry over as they are.
  - owners come from the fiber on both platforms.
  - Gradients and assets are read per platform.
- **Per-project inputs** split in two:
  - **data** in the `sigma` block of `grimoire.config.json`: apps, exclusions, devices, asset hosts, publish target;
  - **code** in a project-owned `sigma.config.ts`, beside it in the hub: data scenarios, fixtures, capture database hooks. This is the `playwright.config.ts` model.

## Vertical slices (smallest first)

1. **Port at parity.** The engine moves to grimoire with the RN driver fed by the reference project's existing Storybook, and the setup runs on the project hub, with the RN app's branch cut from the reference app PR.
   - **Demo:** the parity report shows no unexplained difference with the reference app PR's capture.
2. **The webapp, pages without data.** Routes are captured from the running app and components extracted from the React tree, and the creative-development question excludes the scroll story.
   - **Demo:** the board shows the webapp's static pages and their UI components beside the app's.
3. **Data, discovered and consented.** The setup finds the sources, proposes them, and records then replays.
   - **Demo:** guild and profile pages appear, empty and filled.
4. **Copy for Claude.** This brings the element references, the MCP tools, and recapture of the screens a change reaches.
   - **Demo:** Claude changes a button's padding from a copied reference, and the board shows before and after.
5. **Gate, PR diff and other open PRs.**
   - **Demo:** `gh pr create` on a UI change is blocked without a stamp. The PR board shows before and after, plus a badge for another PR touching the same component.
6. **The RN app's screens without Storybook.** Routes plus replayed data, as on the web (built as the plan's slice 7: `sigma capture --source routes`).
   - **Demo:** an app screen with no story appears on the board.

Then, outside v1: comments, flows and motion (the reference project's S6 and S7), and Figma retirement.

> **Note, 5 December 2026:** the code has motion clips for React Native stories. They shipped with the capture core. A story whose `parameters.designCanvas.motion` asks for one records a clip of up to 8 s on its device. FFmpeg transcodes the clip into `<capture>/clips/` (`src/sigma/capture/motion.ts`, `src/sigma/capture/clip.ts`, `src/sigma/drivers/rn/record.ts`). Web pages record none. Found by the dark factory videos roast (`docs/specs/2026-12-05-dark-factory-videos-design.md`).

## Edge cases and failure modes

- **Non-deterministic screens** (clocks, random, animations, fonts loading late) never settle. The settle loop's timeout fails the state, naming it, as in the reference project's canvas. Replayed data and the frozen clock are the cure, not a looser threshold.
- **A slow device takes few screenshots.** An emulator under load can take seconds per screenshot, too few in the timeout to see a still screen as still. So the timeout fails a state only once it has also taken the identical count plus two screenshots, and at six times the timeout however few it took, a screenshot call still running included: its command is killed. Its message names the time elapsed, not the timeout. *(issue #228)*
- **A recording goes stale** when the API changes. A replay miss fails the state, naming the request; the update re-records with consent.
- **gRPC streams** (the RN app) are harder to record and replay than request/response. Slice 7 measured it: the stream's address is compiled into the native client, so there is no seam, and the screens that use it stay on Storybook states, the board saying so (D7).
- **A route opened without what it needs** (a session) goes elsewhere, to sign-in. A route state is open only once the app shows the component its file exports by default; else it fails as `redirected`, naming it.
- **`EXPO_OVERRIDE_METRO_CONFIG` disappears** in an Expo upgrade. The setup's check fails loudly and falls back to the consented generated folder (D8).
- **Production builds minify component names.** The web driver captures only development builds and refuses otherwise.
- **The same component, different looks.** Variants are deduplicated by image and tree; theme, locale and viewport are part of a state's identity.
- **Fluid tokens** (`clamp()`) resolve differently per viewport. The board shows the declared formula and the value at each captured viewport.
- **A PR from a fork, or `gh` unavailable.** The other-PR badges are skipped with a note. The gate's warning is advisory and never blocks.
- **Several apps share a component name.** Components are keyed by app and source file, not by name alone.
- **The board leaks data.** Recordings are scrubbed per D7, and a published board on a public host is the owner's explicit choice at setup.

## Questions still owned by the user

1. **The name "Sigma"**, before release.
2. **Whether the RN app eventually drops Storybook** once slice 6 covers its screens. Not required by this design.
3. **When Figma is retired** for the reference project, and what that involves (file freeze, designers' workflow).
4. **Comments**: their design, when there is a solution (D13).

## Data model and architecture delta

None drafted. Sigma stores nothing in any product datastore and adds no component to a product's runtime (D8). Its files sit in the user cache, the hub repo and the publish target.

## Sources consulted

- **The reference project's canvas:** the RN app `tools/design-canvas` on its design-canvas branch (code scout: generic, RN-platform and project-specific classification of every file); the reference app PR's diff (191 tool files, 64 stories, about 57 app changes); the project hub `docs/specs/2026-11-29-design-canvas-design.md` and `docs/plans/2026-11-29-design-canvas-plan.md`.
- **grimoire, `origin/main` at 0.62.1:**
  - `.claude-plugin/marketplace.json` and `mods/grimoire-live`, `mods/grimoire-voice`, for how mods are packaged and what they are for;
  - `tools/graph` (`lib/deps.mjs`, `README.md`) and `.mcp.json`, for the core-tool pattern;
  - `src/targets.json` and `scripts/build-ts.mjs`, for the TypeScript build;
  - `skills/setup` and `scripts/config-merge.mjs`, for config writing;
  - `docs/specs/2026-12-02-voice-plugin-design.md`, for the spec format.
- **The reference project's webapp** (main checkout, 2026-11-23): `src/app/[lng]/` routes, data env vars (`API_GRAPHQL_URL`, `NEXT_PUBLIC_SANITY_*`), `scripts/story-shots.mjs` and the story gate.
- **Expo CLI** `build/src/start/server/metro/instantiateMetro.js:241-246` (`EXPO_OVERRIDE_METRO_CONFIG`).
- **Reference scout** for the web driver (see Reference projects).

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Core or mod? | Core: mods are Claude Code interface mods, and Sigma is a pipeline tool like the graph. | `mods/grimoire-*/hooks/register.tsx`, `tools/graph`, `.mcp.json` |
| How are heavy dependencies installed? | Pinned lockfile into the user cache, `npm ci --ignore-scripts`. | `tools/graph/lib/deps.mjs:3-41` |
| Can the RN collector be injected without app files? | Yes, through `EXPO_OVERRIDE_METRO_CONFIG`, which is internal and unstable, so it is checked and has a fallback. | `@expo/cli` `instantiateMetro.js:245` |
| How does the webapp get data? | Server-side GraphQL through `API_GRAPHQL_URL`, and Sanity. | webapp `src/` env reads |
| Can the web collector get component owners? | Yes, through the React DevTools global hook, installed before React loads, in development builds. | React DevTools, react-scan |
| Where is the board published? | Asked at setup; the reference project keeps Vercel. | canvas spec D3 |
| How is the code built? | TypeScript in `src/`, built by `build-ts`, outputs committed. | `src/targets.json`, `package.json` scripts |
| Which tree fields carry over to the web? | storyId, text, children, box, style, window, className; owners from the fiber; gradients and assets per platform. | the reference app's `types.ts:18-60` |

## Docs drift fixed

- **The reference project's canvas spec and plan** (the project hub `docs/specs/2026-11-29-design-canvas-design.md`, `docs/plans/2026-11-29-design-canvas-plan.md`) still plan S3 (comments) and S4 (gate) inside the RN app. To fix in the orchestrator integration: a status note pointing to this spec, S3 deferred, and S4 superseded by D12.

## Reference projects

- **Storybook** (`index.json`, `iframe.html?id=…&viewMode=story`, the STORY_RENDERED event). Adopted for the optional Storybook source (D3). Not adopted: the test-runner (archived) and Storybook as a requirement.
- **Playwright's screenshotter.** Adopted: animations disabled, caret hidden, `document.fonts.ready` awaited, consecutive identical shots. Not adopted: `toHaveScreenshot` baseline files; Sigma keeps its own manifest baseline.
- **React DevTools and react-scan** (`__REACT_DEVTOOLS_GLOBAL_HOOK__`). Adopted: reading the fiber tree and owners on the web. Not adopted: their UI.
- **Chrome DevTools CSS Overview.** Adopted: a whitelist of computed styles as the used-values extractor. Not adopted: its panel code, or `DOMSnapshot` over the DOM walk for v1.
- **Lost Pixel.** Context only (hash-stable retries, breakpoints). Archived; not adopted.

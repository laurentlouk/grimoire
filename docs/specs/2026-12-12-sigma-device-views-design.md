# Sigma device views: a screen drawn at more than one size

*Decided with the owner on 2026-12-12 (D1's scope, D2). It extends `2026-12-10-sigma-canvas-design.md` (one screen size per canvas) and `2026-12-11-sigma-init-to-the-end-design.md` (the chain).*

## The problem

A canvas draws each screen at one size: the window of the one iPhone simulator the capture config pins. A foldable iPhone has two screens, a small outer one when closed and a large inner one when open, and an app lays its screens out differently on each. Nothing in Sigma captures or shows them. `simctl io screenshot` even refuses such a device: "Cannot choose between 2 displays".

The owner wants each screen of the app on the canvas at three sizes: the phone, the foldable closed, the foldable open.

## Goals

- A screen drawn at its base size is also drawn at each extra size the project names, beside it.
- The extra sizes never cost the base anything: its capture, its gate and its files stay as they are, byte for byte, in a project that names none.
- A capture in the wrong posture is refused before it starts, and never written as a right one.

## Non-goals

- Component stories at the extra sizes. The owner asked for the screens.
- Android and the web. A web app already captures several windows.
- The gate on the extra sizes (D6).
- Folding the device from Sigma (D3).

## Decisions

**D1. A view is a named extra screen of the canvas's platform, in the capture config.** *(owner: every screen state, every view)*

```json
"views": [
  { "name": "duo-closed", "label": "iPhone Duo · closed", "device": "iPhone Duo", "screen": { "width": 466, "height": 678 } },
  { "name": "duo-open", "label": "iPhone Duo · open", "device": "iPhone Duo", "screen": { "width": 951, "height": 669 } }
]
```

- `device` is an iPhone or iPad simulator, by name or UDID. `screen` is the window in points: it is how Sigma knows the posture. Two views may name one device.
- `statusBar` (optional) is the box, in points, where the device draws its time and network over the app. A foldable shows them in a corner, not in a band, and its safe area says nothing of them. The compare leaves that box out, and the model draws nothing of it.
- Optional: a project with no `views` captures, writes and gates as before.
- Rejected: **a second app entry in the hub for each size.** It would capture the components again, draw a second Design System, and put the sizes on separate canvases.

**D2. A view's frame sits beside its screen's, on the same page.** *(owner)*
- Per screen state, its views follow it in the config's order, in the same row: a row holds six boards, and a state is never split from its views.
- A view's state is `<state>--<view>`, titled `<title> · <label>`. Its elements' references are its own: `sigma://<app>/ios/<state>--<view>#…`.
- Rejected: **a page per view.** The sizes are compared side by side, not page against page.

**D3. The posture is set from outside, and checked by Sigma.**
- No command of Xcode 27.2 folds a simulator: `simctl` and `devicectl` have none. Device Hub does, and so does a desktop tool that drives it. So a view is captured in its own pass, its posture set first, by the session or by the owner.
- Sigma reads which screen is lit, `xcrun devicectl device info displays`, and its size in points. Before Metro starts, a lit screen that is not the view's is refused: it names the view's label, both sizes, and says to fold or unfold the device.
- The lit screen's id goes to `simctl io screenshot --display=<id>`. A simulator of one screen goes through the same path.
- A state whose window is not the view's fails (`window`), with both sizes: a device folded mid-run never gives a wrong frame.

**D4. A view captures into its own folder, with the capture path there is.**
- `sigma capture --view <name>` is today's capture on the view's device, iOS alone, into `<outDir>--<view>/`: its own manifest, journal, trees and images. It records no clip: a view is stills.
- `sigma views --capture <view>` chooses what to capture: the canvas's screen states this view has no capture of, or whose screen changed since (D5). It takes the gate's lock, since it uses the gate's devices. A run that stopped goes on where it stopped.
- The app must be at the commit the canvas was written from, with a clean tree: a screen and its views show the same code.
- Rejected: **each view in the base's folder under another state id.** The journal, the manifest, the gate and the recapture would each have to leave those states out.

**D5. A view is stale when its screen's tree changed.**
- When a view is captured, its folder keeps the view's window and, per state, the tree hash its screen had on the canvas (`view.json`). `sigma.json` keeps both too, as the view state's `window` and `base`.
- A state whose screen has another hash now is stale: its frames stay, and `sigma views` and `sigma init --status` count it to capture. Only a capture made beside the screen as it is now is drawn.
- So is a state of a view given another window in the config: its folder holds nothing of the new one.
- A screen that leaves the canvas takes its views with it. A view taken out of the config leaves the canvas at the next write, which names it.
- Nothing else takes a drawn frame away. A view that is not valid in the config, or a config that cannot be read, refuses every write of the canvas. A capture that fails keeps the frame there is.

**D6. Every writer of the canvas carries the views; none needs them.**
- `sigma views --write` writes the captured views into the canvas. It refuses when the base screens would change too: that is `sigma recapture`'s.
- Init, a recapture, `canvas --pr` and the baseline's refresh draw the views from their captures. With no capture of a view at hand (another machine, a fresh clone), its frames are carried from the design folder as they are, with the images they show.
- The gate captures the base device only. A pull request is not asked for a fold. *(Changed on 2026-12-19 for a view marked `"gate": true`: `2026-12-19-sigma-views-in-the-gate-design.md`.)*

**D7. A model draws a view from its screen's drawing.**
- A view's brief is like any other: its tree, its screenshot, its sources. When the screen is drawn, that drawing is the brief's seed, its state and references made the view's: same texts, colours and images, laid out again. Three sizes of one screen then stay one design, and cost less to draw.
- So the views are written once the screens are drawn (D8). Written before, they have no seed, and cost more to draw.
- A view has no twin: `sigma twins` copies a component into its screen, never into a view.

**D8. The chain has one more step, `views`,** between `twins` and `publish`: when a view has states to capture or to write. Their frames then go back to `draw`, each seeded by its screen's drawing (D7). `sigma init --status` counts them per view, and the skill says how the posture is set. The cleanup deletes the views' pictures too.

## Edge cases

- **A state that fails on a view** (it throws, it never settles): named with its reason in the page's note, as the base's are. It is not asked again until its screen changes, or `--only` names it.
- **The device is not booted, or the view's name is not in the config:** refused before anything starts.
- **Past the canvas's 512 files:** the largest page becomes one artboard, its views among its frames, as today.
- **An app with letterboxing:** its window is not the view's, so each state fails with both sizes. Sigma changes nothing in the app.
- **A view state's id that is already a story's:** refused, naming both.
- **A view named as a story is** (`default`): `<story id>--default` is the view's, `<title>--default` stays the story's. A story's id holds one `--`, a view's state two.
- **A cleanup before the write:** refused while a view has captures the canvas is not written with.

## Self-answered questions

| Question | Answer | Source |
| --- | --- | --- |
| Can `simctl` or `devicectl` fold a device? | No. Neither lists a posture or hinge command, in Xcode 27.2 (27B52). | `simctl help`, `devicectl help device` |
| Which screen is lit, and how large? | `displays[].active`, with `nativeSize`, `pointScale` and `currentOrientation` (a turned one swaps the sides). | `devicectl device info displays -j` |
| Does a screenshot take one screen? | Yes: `--display=<id>`, the same id as `displays[].displayId`. | `simctl io screenshot`, run in both postures |
| Does the canvas hold three sizes of 82 screens? | Yes: 336 files of the 512. | the app measured |
| Where does a foldable draw its status? | In the top right corner, in both postures: about 56 × 90 pt open, 56 × 144 pt closed, the blur behind it included. The safe area's insets are 0 there. | screenshots of both postures, on iOS 27.2 |
| Would a view change a base screen's hash? | No: the hash reads the state's own tree and the assets it names. | `src/sigma/canvas/writer.ts` `treeHashOf` |

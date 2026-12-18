# Sigma device views in the PR gate

*Decided on 2026-12-19, at the owner's request. It changes D6 of `2026-12-12-sigma-device-views-design.md` ("the gate captures the base device only") for the views a project marks, and builds on `2026-12-17-sigma-own-first-design.md` (what the gate checks).*

## The problem

A foldable iPhone lays a screen out again on each of its screens. The gate checks the pinned iPhone alone, so a PR that breaks a screen only when the device is closed, or only when it is open, passes. The canvas draws those views, but only when someone captures them by hand.

## Goals

- When Sigma runs on a PR, the screens it checks on the iPhone are also checked on each view the project marks.
- The before of each view is main's, with no new capture of main.
- A fold never makes the gate capture again what it took.
- A project that marks no view gates as before, byte for byte.

## Non-goals

- Folding the device from Sigma: no command of Xcode does it (views D3).
- Component stories on a view: the views are screens (views D1).
- The unattended loop: it runs no Sigma yet.

## Decisions

**D1. A view joins the gate when the capture config says `"gate": true`.**
- A view without it is the canvas's alone, as before.
- Two marked views may share one device, a foldable closed and open: the gate then needs a fold between them (D4). Each may also have a device of its own, set once: then nothing stops.

**D2. A view checks the screens the iPhone checks.**
- In a gate that captures what the PR reaches, those are the own states of the changed code and the ones the AI picked, when main's canvas draws them as screens.
- With `--full`, those are every screen main's canvas draws. A stop that asks for `--full` says so, with how many screens and on which views.
- A screen the PR adds is not on main's canvas yet: no view checks it, and a note says so. `sigma views --capture` takes it once the canvas has it.
- A screen the PR removes is not checked.

**D3. The before is main's canvas.**
- `sigma.json` keeps each view's frame with its own tree hash, and the tree hash of the screen it was drawn beside (`base`).
- A view's frame is main's before only when its `base` is the screen's own tree hash in that same `sigma.json`, and its window is the view's. Otherwise the state has no before, and a note says so: it is captured, and nobody can say it changed.
- So no baseline is recorded for a view. A PR's view captures reach main through `sigma canvas --pr`, before the merge, like the iPhone's.

**D4. The views are captured first, the device's posture checked before each.**
- Before the iPhone, each marked view with screens to check is captured in its folder (`sigma capture --view`), those this code already took kept.
- Sigma reads which screen each view's device shows (views D3). The view it shows goes first.
- When no view left is shown, the gate stops, no stamp (the report's status `posture`, exit 1): its message names each view, its size, and what the device shows. Whoever runs the gate sets the posture (the simulator tool's `set_posture`, or by hand) and runs the same command again.
- The iPhone has not started yet, so a fold costs nothing captured twice.

**D5. A view's state is judged as the iPhone's are,** as soon as the iPhone is captured: before the AI is asked to pick, as an iPhone failure is.
- One that ends failed, that the capture never took while the iPhone took its screen, or that was captured with no tree, fails the gate. `--allow-failed <state>--<view>` lets one known to be flaky through, with a note.
- One whose tree hash differs from its before changed: a note names it.
- `<view folder>/gate.json` keeps the app's commit, and each state's before (its tree hash and its artboard on main's canvas) and after (its tree hash and its picture). A gate that checks no screen on the view deletes it.
- Each view taken adds a `view:` line to the stamp: how many screens it checked of those it tried, how many changed.

**D6. A view taken by the gate is the canvas's.**
- `view.json` records, for each state the gate took, the tree hash of its screen in the PR. So `sigma canvas --pr` draws the PR's view frames beside the PR's screens, and main's canvas has them after the merge.
- A screen of the PR that is never merged is captured again by `sigma views --capture` on main: its screen's hash is not the PR's.

## Edge cases

- **No canvas from iOS:** no screen is known, so no view is checked. A note says so; the gate goes on.
- **The device is off:** the gate stops (D4), saying so; nothing more is captured.
- **The device is folded during a capture:** each state taken in the other window fails (`window`), and the gate fails.
- **The PR reaches no screen:** no view is captured, and nothing is asked of the device.

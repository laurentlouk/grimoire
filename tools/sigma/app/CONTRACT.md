# Sigma's React Native runtime: the app's contract

The app reaches Sigma's runtime through one optional `require` (spec D8a).
Nothing in the app imports Sigma. A build without Sigma is the app as it was.

## The hook

In `.storybook/preview`:

```tsx
let sigma = null;
try { sigma = require("@grimoire/sigma-runtime"); } catch {}

const preview = {
  decorators: [
    // …the app's own decorators…
    ...(sigma ? [sigma.decorator] : []), // last: it wraps everything the story shows
  ],
};
```

- Metro bundles a `require` inside `try` as an optional dependency. Without Sigma it resolves to nothing.
- Sigma's generated Metro config resolves `@grimoire/sigma-runtime` to `tools/sigma/app/index.ts`. It does so only when Sigma starts Metro for a capture.
- **Capture mode is `sigma !== null`.** Loaded means a capture run. The runtime reads no flag.
- Other app files that need capture mode use the same two lines.
- **The two lines may live in a module the preview imports** (directly or through its imports), such as `utils/sigma.ts` exporting the runtime as `SIGMA`. The preview then adds `...(SIGMA ? [SIGMA.decorator] : [])`. `sigma setup` and `sigma discover` find the hook either way, and name what is missing: the optional `require` inside a `try`, the preview's import of it, or its decorator. A `require` outside a `try`, or an `import`, is refused: every build without Sigma would break.

## What the runtime exports

| Export | What it is |
| --- | --- |
| `decorator` | The Storybook decorator. Always in capture mode. |
| `guard` | The network guard: `fetch` and `XMLHttpRequest` blocked and recorded. Installed on the JS global when the runtime loads. It does not see a `WebSocket`, an image the native side loads, or a native client: remote images are reported, and the app keeps the rest offline. |
| `STILL_LOADING` | `Symbol.for("sigma.still-loading")`. |
| `GraphQLAnswers`, `StoryGuard` | Types for the app's fixtures. |

## What the app owns

Plain values. None imports Sigma.

- **Fixtures' answers.** A screen story hands `sigma.guard.answerGraphQL(answers)` its answers, by operation name. `null` takes them back.
  - An answer that returns `Symbol.for("sigma.still-loading")` leaves the request in flight. The screen shows its loading state.
- **Still props.** Spinners and carets held still during a capture. The app spreads them when `sigma !== null`.
- **The capture database.** Opened in memory when `sigma !== null`, migrated before the first story.
- **User-content stubs.** Bundled images in place of the app's user-content host.
- **Storybook's own switches.** For example its websockets on and its on-device UI off when `sigma !== null`.

## What a story declares

In its parameters. Read by the decorator, checked by the runner.

- `designCanvas.skip`: not a still. Quarantined with this reason.
- `designCanvas.expectEmpty`: shows nothing on purpose.
- `designCanvas.motion`: the story animates. A clip is recorded after the still.
- `canvas.portal: true`: the story renders outside its root (a modal, a sheet). The tree is walked from the app's root.

## What the runner sends

Over the Storybook channel, relayed by the control server.

- `sigma/configure`: the project's values, from its `sigma` config. Answered by `sigma/configured`.
  - `assetHosts`: hosts whose https images may load. The capture waits for them. Any other remote image is reported.
  - `screenTitles`: title prefixes shown edge to edge with the status bar.
  - `edgeToEdgeTitles`: title prefixes shown edge to edge without it.
  - Until it arrives: no asset host, and every story is a component (inside the safe area, no status bar).
- `sigma/collect`: the element tree and the story's issues. Answered by `sigma/tree`.
- `sigma/motion`: motion on or off for one story. Answered by `sigma/motion-done`.

## Route mode: the app's own routes, without Storybook

`sigma capture --source routes` captures the app's expo-router routes (spec D3, D7). It needs **no line beyond the hook above**.

- **The app's normal root must reach the hook module as it loads.** Any module the root layout imports, directly or not, may hold the two lines (the reference app's `constants/db.ts` imports `utils/sigma.ts`). If none does, add the same two lines to the root layout: nothing else.
- **What Sigma sets up.** Metro starts on the app's normal root (its Storybook switch off, from the capture config's `routes.metro.env`), each replayed data seam (`EXPO_PUBLIC_*`) pointed at Sigma's fixture server; Expo inlines them as it bundles. Sigma's generated Metro config resolves `@grimoire/sigma-runtime/run` to a run module it writes: the runner's channel, the fixture server, and the hub's project module.
- **The runtime, in route mode:**
  - lets requests to the channel and the fixture server through the guard; any other `fetch` or `XMLHttpRequest` is blocked and recorded, as in a story capture;
  - polls the runner's channel over HTTP (`POST /sigma/hello`, `GET /sigma/next`, `POST /sigma/answer`), through the app's own `fetch` taken before the guard;
  - walks the tree from the app's root, read through React DevTools' global hook, which a development build installs (React Native's `setUpReactDevTools`). A build without it is refused, named;
  - prepares each state through the hub's project module before its route opens.
- **The hub's project module** (the capture config's `routes.project`) is the project's code, in the hub, bundled into the app for the run only. It may import the app's modules through the app's alias. It exports `prepare(values)`, called with the route scenario's `prepare` values (or `null`) once the app has started: a session, a consent already given. It must also keep native clients the guard cannot see offline (a gRPC stream).
- **Each state starts from a cold app:** relaunched, configured, prepared, then its route opened by deep link (`<scheme>://<path>`). It is open once the app shows the component the route file exports by default; else it fails as `redirected`.
- **Motion:** the system's Reduce Motion reads as on. Reanimated's is not forced (no decorator renders its config); the settle loop waits for animations to end.

The runner sends, in route mode:

- `sigma/configure`: as above.
- `sigma/prepare`: `{ stateId, values }`. The guard's record starts afresh for the state, then the project module prepares it. Answered with the request id, or the error.
- `sigma/collect`: `{ stateId }`. Answered with the tree walked from the app's root and the state's issues.

## Optional packages

The runtime loads these only if the app has them.

| Package | Without it |
| --- | --- |
| `react-native-reanimated` | Its animations are not forced to their end state. |
| `react-native-safe-area-context` | A component is framed with no inset. |
| `react-native-svg`, `expo-linear-gradient`, `react-native-css-interop` | Never required. Read by component name only. |

React, React Native and Storybook's preview API are required.

## Tests

They need React Native, so they run under the app's Jest:

```sh
SIGMA_APP_ROOT=/path/to/app tools/sigma/app/run-tests.sh
```

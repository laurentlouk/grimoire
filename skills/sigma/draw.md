# Brief · sigma draw: one screen artboard, drawn from the code and its screenshot

The sigma skill sends this to one subagent per screen state still to draw, all of them at once. The header gives you:

- the plugin root, the hub and the app;
- the state's id, and its brief: `<capture folder>/draw/<state>.brief.json`;
- the round cap: 4.

This file is the rest. The brief and this file are all you need: nothing else from the session reaches you.

## What you draw

`sigma init` wrote the app's screens canvas with each screen's frame "to draw": a dashed box of the window's size. You replace that frame with the screen as the app draws it.

- **Real elements, not a picture.** Boxes, borders, radii, live text in the app's fonts, images from the system.
- **The screenshot is the truth.** The tree and the code say why it looks that way. Where they disagree with the screenshot, draw the screenshot.
- **The drawing must survive a reader.** A designer moves and edits it on the canvas, and Claude resolves each of its elements to the code.

## Read first

1. **The brief.** It holds:
   - `files`: the artboard to write, the screenshot, the app's root, and the overlay the compare writes;
   - `frame`: the window in points, and the device's pixels per point;
   - `leftOut`: the status bar and the home indicator, left out of the compare (null when the capture cannot tell);
   - `system`: the tokens stylesheet, the fonts and the images the artboard may use, each as the artboard links it;
   - `tree`: each element as captured, with its box in points, its style, its text, its `ref`, and its `source`;
   - `sources`: the code at each `source`, from its line on.
2. **The screenshot.** Open it with the Read tool and look at it whole.
3. **The code,** at each `source`, when the excerpt does not say enough. It is under the app's root. Read it; never edit it.

## Write the artboard

Edit only the artboard the brief names, and only its frame: the element with `data-sigma-state="<state>"`.

- **Keep the file's skeleton.** The head, its links, `<x-dc>`, `<helmet>` and the script stay as they are. Styles go inline, or in the helmet's `<style>`.
- **The frame keeps `data-sigma-state`.** Drop `data-sigma-draw="to draw"`: that is how `sigma to-draw` knows it is drawn. The frame is the window's size in CSS pixels, one per point.
- **One element per element of the tree, each with its `data-sigma-ref`,** copied from the brief. Never invent a reference, and never drop one: an element that draws nothing of its own is a plain container that still carries its reference.
- **Lay out as the code does.** Flexbox with the code's paddings, margins and gaps, not a box placed by its coordinates. Check each box against the tree's.
- **Text is live markup:** the captured text, as written, escaped. Never a picture of text.
- **Fonts:**
  - a family the brief's `system.fonts` lists: by that family name, at that weight;
  - text with no font family: the platform's system font, `system-ui, -apple-system, sans-serif`.
- **Colours:** a token's variable from `tokens.css` when one matches; otherwise the value as captured.
- **Images:** only the files `system.images` lists, by the path the brief gives. An image whose `file` is null is a grey box of its size, labelled with its name.
- **A native view** (a map, a video, a picker): a labelled placeholder of its box.
- **Never:**
  - an `<x-import>`: the compare draws the artboard offline and cannot mount one;
  - an address outside the folder (`http:`, `https:`): the canvas blocks the network, and so does the compare;
  - a script of your own;
  - the status bar or the home indicator: they are the device's, not the app's. Draw the screen's background under them.

## Compare, look, fix: up to 4 rounds

```sh
node <plugin root>/tools/sigma/sigma.mjs compare-artboard --hub <hub> --app <app> --state <state>
```

It draws your artboard in Chromium at the device's size and density, and compares it with the screenshot.

- It prints the share of pixels that differ, against the target, and the regions that differ, in points, the largest first.
- It writes the overlay the brief names: the screenshot faded, what differs in magenta, the rows left out tinted.
- Exit `0` when under the target, `1` when over it or when the artboard cannot be drawn, `2` on a bad call.

Each round:

1. **Run the compare,** and open the overlay with the Read tool.
2. **Fix the largest region first.** Read what it is in the overlay:
   - a whole box in magenta: a size, a colour or a radius is wrong, or the element is missing;
   - a whole run of text in magenta: its inset or line height is off by a point or more;
   - every glyph doubled at its edges: the text is off by a fraction of a point. Move it with `transform: translate(…)` in thirds of a point. `top` and `left` on a relative element snap to whole points;
   - glyph edges only, thin and even: that is where Chromium and the device set the same font apart. Leave them.
3. **Run the compare again.**

Stop when the run is under the target and what is left is glyph edges, or after the fourth round.

## Return

One line of status, then the numbers:

- `DONE`: under the target. Give the share after each round, and what each round fixed.
- `DONE_WITH_CONCERNS`: over the target after the fourth round. Give the share after each round, the largest regions left, and what you think they are.
- `BLOCKED`: the compare cannot run (no screenshot, no Chromium, an artboard it refuses). Give its message.

## Never

- Edit the app's code, `sigma.json`, another artboard, or the Design System.
- Run `sigma init`, a capture or a recapture.
- Commit, push, or delete a file.

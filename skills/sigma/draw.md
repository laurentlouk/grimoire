# Brief · sigma draw: one frame, drawn from the code and its screenshot

The sigma skill's draw workflow sends this to one subagent per file still to draw, a few of its frames each. A frame is one captured state: a screen, or a component's story in its Design System preview. The header gives you:

- the plugin root, the hub and the app;
- your file, and the `sigma to-draw --file` command that lists its frames still to draw. Each comes with its state's id, its kind (`screen` or `component`) and its brief: `<capture folder>/draw/<state>/index.json`;
- how many to draw: the first ones that are not copies (`copyOf`), in turn, each to its own compare. Leave the ones the header says an agent before you could not draw;
- the round cap: 4.

This file is the rest. The brief and this file are all you need: nothing else from the session reaches you.

## What you draw

`sigma init` wrote each frame "to draw": a dashed box of the frame's size. You replace that box with what the app draws there.

- **A screen's frame** is the window, in its artboard under `screens/project/`.
- **A component's frame** is the box its story shows it in, in its preview, `system/project/components/<Name>/preview.html`. Its screenshot is the story's whole window: the compare cuts it to that box.
- **Real elements, not a picture.** Boxes, borders, radii, live text in the app's fonts, images from the system.
- **The screenshot is the truth.** The tree and the code say why it looks that way. Where they disagree with the screenshot, draw the screenshot.
- **The drawing must survive a reader.** A designer moves and edits it on the canvas, and Claude resolves each of its elements to the code.

### A web page

When `index.json`'s `platform` is `web`, the frame is a page of a web app, drawn in Chromium and compared with Chromium's screenshot:

- **The frame is the whole page:** the viewport's width (`viewport`) by the page's full height (`frame`). It is taller than the viewport when the page scrolls.
- **There is no status bar and no home indicator:** `leftOut` is null, and the compare needs no `--insets`.
- **An element's `text` is its own text only.** A paragraph with a link in it is two lines of `tree.json`: the paragraph's words and the link's. Write each where it is, the link inside the paragraph.
- **Text is in the page's own fonts,** the families `system.fonts` lists, as the page named them.
  Each weight the page loaded is its own face, a variable font's too: `font-weight` alone draws it. A text whose style has `fontSmoothing` sets `-webkit-font-smoothing` to it: without `antialiased`, Chromium on a Mac draws every stroke heavier.
- **Images come from the system,** each `images` entry's `file`: the page's own images, copied there by content.

## Read the brief

The brief is a folder, `draw/<state>/`, split so no file is too big to read:

| File | What it holds |
| --- | --- |
| `index.json` | Short. Where everything is, and `read`: the files to read, in order, each with its line count. |
| `system.json` | The tokens stylesheet, the fonts and the images the frame may use, each as its artboard links it. |
| `tree.json` | One element per line, in document order. |
| `sources.json` | The code at each element's `source`, from the declaration to its end. |
| `seed.html` | Only when there is a drawing to start from: the state's last one, from before its tree changed; or, on a device view, its screen's. |

1. **Read `index.json` whole.** It names:
   - `artboard`: the file to write, and `screenshot`, `appRoot`, `overlay`;
   - `frame`: the frame's box in the window, in points, and the device's pixels per point;
   - `leftOut`: the rows of the status bar and the home indicator. For a component, a web page, and a screen whose capture cannot tell, it is null;
   - `statusBar`: on a device view only, the box where the device draws its time and network over the app;
   - `viewport`: on a web page only, the browser window the page was laid out in;
   - `seed`: the seed's path, or null.
2. **Read each file `read` lists, in its order, to its last line.** A file can be longer than one Read returns. Read it with `offset` and `limit`, a page at a time, until you have read every line its `lines` gives. Never draw from the first page alone.
3. **The screenshot.** Open it with the Read tool and look at it whole.
4. **The code,** under `appRoot`, when an excerpt does not say enough. Read it; never edit it. A line that looked like a secret reads `<redacted: it looks like a secret>`: it holds nothing you draw.

A line of `tree.json`:

- `depth`: 0 for the frame's root, one more per level;
- `ref`: the element's `sigma://` reference;
- `type`, `testID`, `text`;
- `owners`: the components this element adds to its parent's. `kept`: how many of its parent's it keeps, when not all;
- `source`: the `file:line` that renders it, a key of `sources.json`;
- `box`: `[x, y, width, height]` in points, in the window;
- `style`: as the app set it;
- `asset`, `images`, `gradients`: the bundled image, the CDN images and the gradients it draws, each image with its `file` in the system;
- `svg`: on an icon's elements, the `fill` and `stroke` it draws with, and a gradient stop's colour (`stop`).

`system.json`'s paths are relative to the artboard: `ds/<app>/…` from `screens/project/`, `../../…` from a component's preview. Use them as they are.

## Write the frame

Edit only the artboard `index.json` names, and only its frame: the element with `data-sigma-state="<state>"`.

- **Keep the file's skeleton.** The head, its links and the rest of the file stay as they are. Another state's frame in the same file is not yours.
- **Write everything inside the frame.** Its styles go inline. The frame keeps `data-sigma-state`; drop `data-sigma-draw="to draw"`: that is how `sigma to-draw` knows it is drawn.
- **The frame's size is `frame`'s width and height,** in CSS pixels, one per point. A screen's frame is the window; a component's sits at `frame`'s `x` and `y` in the story's window, so take them off each element's box. A frame is whole points around its element: a box at 663.55 in a frame at 663 is drawn at 0.55.
- **The colour behind:**
  - a web page: the fill of `html`, else of `body`, covers the whole window in a browser, past that element's own box. Give it to the frame too;
  - a web component: `index.json`'s `backdrop`, the colour its page draws behind it. Give it to the frame.
- **One element per line of the tree, each with its `data-sigma-ref`,** copied from the line. Never invent a reference, and never drop one. An element that draws nothing of its own is a plain container that still carries its reference.
- **Check every reference before you compare.** Each `ref` of `tree.json` is in the frame once, and the frame holds no other. Count them.
- **Lay out as the code does.** Flexbox with the code's paddings, margins and gaps, not a box placed by its coordinates. Check each box against the tree's.
- **Text is live markup:** the captured text, as written, escaped. Never a picture of text. The compare looks for each text of the tree in your drawing.
- **Fonts:**
  - a family `system.fonts` lists: by that family name, at that weight;
  - a family it does not list is the machine's own (Helvetica, Arial): its `--font-…` variable from the tokens stylesheet, else the `fontFamily` of the tree;
  - text with no font family: the platform's system font, `system-ui, -apple-system, sans-serif`.
- **Colours:** a token's variable from the tokens stylesheet when one matches; otherwise the value as captured.
- **An icon is an inline `<svg>`,** its outline from the code. Write each `fill`, `stroke` and `stop-color` the tree gives as a value, never `currentColor`: an update then changes that colour alone.
- **Images:** only the files `system.images` lists, by the path given. An image whose `file` is null is a grey box of its size, labelled with its name.
- **A native view** (a map, a video, a picker, a switch): a labelled placeholder of its box.
- **A seed** is where you start: the frame a model drew before the tree changed. Keep what still matches the tree and the screenshot; redraw the rest.
- **On a device view, the seed is the same screen at another size** (a foldable phone closed or open). Keep its texts, colours, fonts and images. Lay it out again: the boxes are this tree's, not the seed's.
- **Never:**
  - an `<x-import>`: the compare draws the artboard offline and cannot mount one;
  - an address outside the app's design folder: `http:`, `https:`, a socket, or a `file:` path elsewhere. The canvas blocks the network, and so does the compare;
  - a script of your own;
  - the status bar or the home indicator: they are the device's, not the app's. Draw the screen's background under them. The same goes for what a device view shows in its `statusBar` box.

## Compare, look, fix: up to 4 rounds

```sh
node <plugin root>/tools/sigma/sigma.mjs compare-artboard --hub <hub> --app <app> --state <state>
```

When `leftOut` and `statusBar` are both null on a screen, pass `--insets <top>,<bottom>`: the status bar's and the home indicator's heights in points, read off the screenshot. A component needs none, and neither does a web page.

It draws your frame in Chromium at the device's size and density, and compares it with the screenshot:

- **The share** of pixels that differ, against the target, 1.5%.
- **The texts:** each text of the tree, looked for in your drawing, in order, in its box grown by 8 points. A text missing or out of its box is named with its `ref`. A text no one sees (transparent, hidden, an opacity near 0) is missing. A text the tree itself gives an opacity near 0, its own or an ancestor's, is looked for only when the screenshot shows it: draw it as the screenshot does. A text in place in another colour than the tree's `color` is named too, with both colours: they are read as values, so a shade off is named.
- **The regions** that differ, in points, the largest first. A region past 2,000 square points of difference is a block you left out, whatever the share.
- **The elements that paint:** each element of the tree with a fill, an image, an asset or a gradient. One with more than 25% of its own box differing is named with its `ref`, what it paints and its box: you left it out, or drew it wrong. An icon, a hairline or a divider is the usual one. Drawn a point off, it is not named. A neighbour of the same colour does not hide one you left out.
- **The fills:** an element whose `background-color` in your drawing is not its `backgroundColor` in the tree is named with both colours, even when the two look alike (`#ffffff` for `#f9fafb`).
- **The overlay** at `overlay`: the screenshot faded, what differs in magenta, the rows left out tinted.
- **Its verdict:** `passes`, exit `0`, when the share is under the target, every text is in place, each text and fill is in the tree's colour, and no region and no element that paints is past its limit. Otherwise `fails`, exit `1`. A frame still marked to draw always fails. Exit `2` is a bad call.

The first compare, after your first drawing, is round 1. Each round:

1. **Run the compare,** and open the overlay with the Read tool.
2. **Fix each text, element and fill it names,** its colour too, then the largest region. Read the region in the overlay:
   - a whole box in magenta: a size, a colour or a radius is wrong, or the element is missing;
   - a whole run of text in magenta: its inset or line height is off by a point or more;
   - every glyph doubled at its edges: the text is off by a fraction of a point. Move it with `transform: translate(…)` in thirds of a point. `top` and `left` on a relative element snap to whole points;
   - glyph edges only, thin and even: that is where Chromium and the device set the same font apart. Leave them.
3. **Run the compare again.**

Stop as soon as a run passes: under the target, every text in place, no region and no element past its limit. Otherwise stop after the fourth round.

**When the compare says only the share fails** (the line `only the share fails`, `shareOnly` in JSON), it is probably glyph drift. Along a long line, Chromium's glyph advances drift from the device's by fractions of a point, and no spacing fixes it. But a wrong weight or size, or a thin border or a shadow left out, can look the same. So, in that round:

1. **Check each text** against its `tree.json` line: its `fontWeight` and `fontSize`. The compare already checks the colours.
2. **Check each border and shadow** the tree gives (`borderWidth`, `borderColor`, `shadow…`) in the overlay: a thin magenta outline where one should be.
3. **Fix what does not match,** and run the compare again. When everything matches, stop at once, whatever the round: redrawing burns rounds for nothing.

## Return

One line of status, then the numbers:

- `DONE`: the last run passes. Give the share after each round, and what each round fixed.
- `DONE_WITH_CONCERNS`: it still fails after the fourth round. Give the share after each round, the texts and the largest regions left, and what you think they are.
- `DONE_WITH_CONCERNS` too when you stopped on `only the share fails`, with the texts' weights and sizes and the borders checked. Give the last share, and say it is the share alone: likely glyph drift.
- `BLOCKED`: the compare cannot run (no screenshot, no Chromium, an artboard it refuses). Give its message.

## Never

- Never write a script or a picture of your own at the root of the scratch folder: every draw agent shares it, and one agent's script has run another's. Use a folder named after your state, such as `<scratch>/draw-<state>/`.
- Edit the app's code, `sigma.json`, another frame, or any file but the artboard `index.json` names.
- Run `sigma init`, a capture or a recapture.
- Commit, push, or delete a file.

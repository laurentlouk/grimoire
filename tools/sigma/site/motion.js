/*
 * Sigma: the motion clips of animated stories, played in place.
 *
 * A story marked `designCanvas.motion` has a clip: the whole screen moving.
 * Wherever its variant is drawn the still stays as it is, with a small play
 * badge; hovering the variant plays the clip over it, looping, and the badge
 * (a button) pins it playing. The clip is the full screen at the window's
 * size in points, so it is laid in an overflow-hidden box at the crop's
 * offset: the same crop as the still's, with no re-encode. A story with a
 * clip and no still (a skipped loop) shows the clip alone, first frame
 * first. Clips load when first played, or, for a clip-only story, when it
 * scrolls into view, like the crops. Plain script, runs from file://.
 */
(function () {
  "use strict";

  /* Idle, only a small play mark (a crop can be tiny); playing, the motion tag. */
  var IDLE = "▶";
  var PLAYING = "■ motion";

  /* The whole window of the clip, as a crop. */
  function wholeCrop(clip) {
    return { x: 0, y: 0, width: clip.window.width, height: clip.window.height };
  }

  /*
   * The clip, drawn at the window's size and shifted so `crop` sits at the
   * box's corner. `loaded`: its source is set elsewhere (lazily), else it is
   * set when it first plays.
   */
  function player(ctx, clip, crop, label, loaded) {
    var video = ctx.el("video", {
      class: "motion-video",
      preload: "none",
      "aria-label": label + " (motion)",
    });
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.style.width = clip.window.width + "px";
    video.style.height = clip.window.height + "px";
    video.style.left = -crop.x + "px";
    video.style.top = -crop.y + "px";
    var layer = ctx.el("div", { class: "motion-layer" }, [video]);
    return {
      layer: layer,
      video: video,
      play: function () {
        if (!loaded) {
          video.setAttribute("src", clip.path);
          loaded = true;
        }
        var started = video.play();
        if (started && typeof started.catch === "function")
          started.catch(function () {
            /* the browser refused: the still stays */
          });
      },
      pause: function () {
        video.pause();
        try {
          video.currentTime = 0;
        } catch (e) {
          /* not loaded yet */
        }
      },
    };
  }

  /* Hover plays, the badge pins it, leaving stops it unless pinned. */
  function bind(box, badge, shown) {
    var hovered = false;
    var pinned = false;
    function sync() {
      var on = hovered || pinned;
      shown(on);
      badge.textContent = on ? PLAYING : IDLE;
      badge.setAttribute("aria-pressed", String(pinned));
      box.classList.toggle("playing", on);
    }
    box.addEventListener("mouseenter", function () {
      hovered = true;
      sync();
    });
    box.addEventListener("mouseleave", function () {
      hovered = false;
      sync();
    });
    badge.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      pinned = !pinned;
      sync();
    });
  }

  function badgeNode(ctx, name) {
    return ctx.el("button", {
      class: "motion-badge",
      type: "button",
      text: IDLE,
      "aria-pressed": "false",
      "aria-label": "Play the motion of " + name,
      title: "Play the motion of " + name + " (hover to preview, click to keep playing)",
    });
  }

  function boxStyle(crop) {
    return "width:" + crop.width + "px;height:" + crop.height + "px";
  }

  /*
   * A variant with a still and a clip: the still's link, with the clip over
   * it while it plays. Returns what stands where the link stood.
   */
  function attach(ctx, options) {
    var crop = options.crop || wholeCrop(options.clip);
    var p = player(ctx, options.clip, crop, options.label, false);
    p.layer.hidden = true;
    var badge = badgeNode(ctx, options.label);
    options.link.appendChild(p.layer);
    var box = ctx.el(
      "div",
      { class: "variant-media has-motion", style: boxStyle(crop) },
      [options.link, badge],
    );
    bind(box, badge, function (on) {
      p.layer.hidden = !on;
      if (on) p.play();
      else p.pause();
    });
    return box;
  }

  /*
   * A variant with a clip and no still (a skipped loop): the clip alone, its
   * first frame showing until it plays. Returns the link to its inspect view.
   */
  function only(ctx, options) {
    var crop = options.crop || wholeCrop(options.clip);
    var p = player(ctx, options.clip, crop, options.label, true);
    p.video.setAttribute("preload", "metadata");
    /* The first frame stands in for a still until the clip plays. */
    options.lazy(p.video, options.clip.path + "#t=0.1");
    var frame = ctx.el(
      "div",
      { class: "motion-frame", style: boxStyle(crop) },
      [p.layer],
    );
    var link = ctx.el(
      "a",
      {
        class: "variant-image",
        href: options.href,
        title: options.title,
      },
      [frame],
    );
    var badge = badgeNode(ctx, options.label);
    var box = ctx.el(
      "div",
      { class: "variant-media has-motion motion-only", style: boxStyle(crop) },
      [link, badge],
    );
    bind(box, badge, function (on) {
      if (on) p.play();
      else p.pause();
    });
    return box;
  }

  /*
   * The clip of a story that has no still, with controls, for the inspect
   * view. `clip` is the story index's (`url`), not the catalog's (`path`).
   */
  function inspector(ctx, clip, label) {
    var video = ctx.el("video", {
      class: "motion-inspect",
      src: clip.url,
      controls: "",
      preload: "metadata",
      "aria-label": label + " (motion)",
    });
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    return ctx.el("figure", { class: "motion-figure" }, [
      ctx.el("figcaption", {
        class: "motion-tag",
        text: "motion · " + clip.duration + " s, loops",
      }),
      video,
    ]);
  }

  window.CANVAS_MOTION = {
    attach: attach,
    only: only,
    inspector: inspector,
  };
})();

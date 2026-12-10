/* Sigma: the router and the story view. Plain script, runs from file://. */
(function () {
  "use strict";

  var stories = window.CANVAS_STORIES;
  var app = document.getElementById("app");
  var storyCache = {};
  var storyWaiters = {};

  /* Story data files call this when they load. */
  window.CANVAS_STORY = function (key, data) {
    storyCache[key] = data;
    (storyWaiters[key] || []).forEach(function (done) {
      done(data);
    });
    delete storyWaiters[key];
  };

  function loadStory(key, src) {
    return new Promise(function (resolve, reject) {
      if (storyCache[key]) return resolve(storyCache[key]);
      (storyWaiters[key] = storyWaiters[key] || []).push(resolve);
      var script = document.createElement("script");
      script.src = src;
      script.onerror = function () {
        reject(new Error("Could not load " + src));
      };
      document.head.appendChild(script);
    });
  }

  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      if (key === "text") node.textContent = props[key];
      else if (key === "class") node.className = props[key];
      else node.setAttribute(key, props[key]);
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(child);
    });
    return node;
  }

  function pt(n) {
    return n === null || n === undefined
      ? "–"
      : String(Math.round(n * 100) / 100);
  }

  var PLATFORM_NAMES = { ios: "iOS", android: "Android", web: "Web" };
  /* A web capture measures in CSS pixels, a device in points. */
  function unit(platform) {
    return platform === "web" ? " px" : " pt";
  }
  var prefs = { canvasMode: "ios" };
  try {
    var saved = JSON.parse(localStorage.getItem("canvas-prefs") || "{}");
    if (saved.canvasMode) prefs.canvasMode = saved.canvasMode;
  } catch (e) {
    /* storage may be unavailable from file:// */
  }
  function savePrefs() {
    try {
      localStorage.setItem(
        "canvas-prefs",
        JSON.stringify({ canvasMode: prefs.canvasMode }),
      );
    } catch (e) {
      /* ignore */
    }
  }

  /* The canvases, side by side in every header. */
  function viewsNav(current) {
    return el(
      "nav",
      { class: "views", "aria-label": "Views" },
      [
        ["screens", "#/screens", "Screens"],
        ["design-system", "#/design-system", "Design system"],
        ["assets", "#/assets", "Assets"],
      ]
        /* Changed: once the app was recaptured (sigma recapture). */
        .concat(window.CANVAS_CHANGED ? [["changed", "#/changed", "Changed"]] : [])
        .map(function (view) {
        var link = el("a", { href: view[1], text: view[2] });
        if (view[0] === current) link.setAttribute("aria-current", "page");
        return link;
      }),
    );
  }

  function platforms() {
    return stories.platforms.map(function (p) {
      return p.platform;
    });
  }

  /* ---------------------------------------------------------------- story */

  function findStory(id) {
    return stories.stories[id] || null;
  }

  /* A skipped story (a loop) with a clip and no still: the clip alone. */
  function renderClipOnly(story, platform, id, tile) {
    var label = story.title + " / " + story.name;
    var bar = el("header", { class: "bar" }, [
      el("a", { href: origin, text: originLabel() }),
      el("h1", { text: label }),
      platformTabs(story, platform, id),
    ]);
    app.appendChild(
      el("div", { class: "story" }, [
        bar,
        el("p", {
          class: "skipped banner",
          text: "No still: " + tile.quarantine.reason,
        }),
        el("main", {}, [
          el("section", { id: "stage", "aria-label": "Motion" }, [
            window.CANVAS_MOTION.inspector(canvasContext, tile.clip, label),
          ]),
        ]),
      ]),
    );
  }

  /* One tab per platform; a story with a still or a clip there can be opened. */
  function platformTabs(story, platform, id) {
    var tabs = el("div", {
      class: "seg",
      role: "tablist",
      "aria-label": "Platform",
    });
    platforms().forEach(function (p) {
      var tile = story.tiles[p];
      var ok = tile && (tile.status === "captured" || tile.clip);
      var tab = el("button", {
        role: "tab",
        text: PLATFORM_NAMES[p],
        "aria-selected": String(p === platform),
      });
      if (!ok) {
        tab.disabled = true;
        tab.title = "Not captured on " + PLATFORM_NAMES[p];
      }
      tab.addEventListener("click", function () {
        location.hash = "#/story/" + p + "/" + id;
      });
      tabs.appendChild(tab);
    });
    return tabs;
  }

  function renderStory(platform, id) {
    var story = findStory(id);
    app.textContent = "";
    var shown = story && story.tiles[platform];
    if (shown && shown.status === "quarantined" && shown.clip) {
      renderClipOnly(story, platform, id, shown);
      return;
    }
    if (!story || !shown || shown.status !== "captured") {
      app.appendChild(
        el("div", { class: "page" }, [
          el("p", {}, [el("a", { href: origin, text: originLabel() })]),
          el("p", {
            class: "empty-state",
            text: "That story was not captured on this platform.",
          }),
        ]),
      );
      return;
    }
    var state = { selected: null, hover: null, zoom: "fit", data: null };
    var page = el("div", { class: "story" });
    app.appendChild(page);

    var bar = el("header", { class: "bar" });
    bar.appendChild(el("a", { href: origin, text: originLabel() }));
    bar.appendChild(el("h1", { text: story.title + " / " + story.name }));
    window.CANVAS_KIT.alsoChanged({ el: el }, "state", platform + "/" + id).forEach(function (badge) {
      bar.appendChild(badge);
    });
    bar.appendChild(platformTabs(story, platform, id));
    var zoomBar = el("div", {
      class: "seg",
      role: "group",
      "aria-label": "Zoom",
    });
    [
      ["fit", "Fit"],
      ["1", "100%"],
      ["2", "200%"],
    ].forEach(function (z) {
      var button = el("button", {
        text: z[1],
        "aria-pressed": String(state.zoom === z[0]),
      });
      button.addEventListener("click", function () {
        state.zoom = z[0];
        Array.prototype.forEach.call(zoomBar.children, function (b) {
          b.setAttribute("aria-pressed", String(b === button));
        });
        applyZoom();
      });
      zoomBar.appendChild(button);
    });
    bar.appendChild(zoomBar);

    /* A story with a clip: it plays over the still, in the same frame. */
    var clip = story.tiles[platform].clip;
    var playing = false;
    var motionLayer = null;
    var motionTag = null;
    var motionButton = null;
    if (clip) {
      motionButton = el("button", {
        class: "motion-toggle",
        type: "button",
        text: "▶ Play motion",
      });
      motionButton.addEventListener("click", function () {
        playing = !playing;
        syncMotion();
      });
      bar.appendChild(motionButton);
    }
    function syncMotion() {
      if (!clip) return;
      motionButton.textContent = playing ? "■ Show still" : "▶ Play motion";
      if (motionTag) {
        motionTag.remove();
        motionTag = null;
      }
      if (playing) {
        motionTag = el("span", {
          class: "motion-tag",
          text: "motion · " + clip.duration + " s, loops",
        });
        motionButton.after(motionTag);
      }
      if (!frame) return;
      if (playing && !motionLayer) {
        var video = el("video", {
          class: "motion-video-fill",
          src: clip.url,
          preload: "auto",
          "aria-label": story.title + " / " + story.name + " (motion)",
        });
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        motionLayer = el("div", { class: "motion-layer motion-fill" }, [video]);
        frame.insertBefore(motionLayer, overlay);
      }
      if (!motionLayer) return;
      var clipVideo = motionLayer.firstChild;
      motionLayer.hidden = !playing;
      if (playing) {
        var started = clipVideo.play();
        if (started && typeof started.catch === "function")
          started.catch(function () {});
      } else {
        clipVideo.pause();
        try {
          clipVideo.currentTime = 0;
        } catch (e) {
          /* not loaded yet */
        }
      }
    }
    var showAll = el("input", { type: "checkbox" });
    bar.appendChild(
      el("label", { class: "toggle" }, [
        showAll,
        document.createTextNode(" Show all boxes"),
      ]),
    );
    var meta = el("span", { class: "muted grow" });
    bar.appendChild(meta);
    page.appendChild(bar);
    if (story.tiles[platform].rendersNothing) {
      page.appendChild(
        el("p", {
          class: "renders-nothing banner",
          text: "Renders nothing: " + story.tiles[platform].rendersNothing,
        }),
      );
    }

    var stage = el("section", { id: "stage", "aria-label": "Screenshot" });
    var panel = el("aside", { id: "panel", "aria-label": "Inspect" }, [
      el("p", { class: "empty", text: "Loading…" }),
    ]);
    page.appendChild(el("main", {}, [stage, panel]));

    var frame, overlay, data;

    loadStory(platform + "/" + id, story.tiles[platform].data)
      .then(function (loaded) {
        data = loaded;
        state.data = loaded;
        meta.textContent =
          data.device +
          " · " +
          data.image.width +
          "×" +
          data.image.height +
          " px · " +
          pt(data.window.width) +
          "×" +
          pt(data.window.height) +
          unit(platform) +
          " @" +
          data.window.scale +
          "x";
        buildStage();
        renderPanel();
      })
      .catch(function (error) {
        panel.textContent = error.message;
      });

    function applyZoom() {
      if (!frame) return;
      if (state.zoom === "fit") {
        frame.className = "fit";
        frame.style.width = "";
        frame.style.height = "";
      } else {
        frame.className = "";
        frame.style.width = data.window.width * Number(state.zoom) + "px";
        frame.style.height = "auto";
      }
    }

    function buildStage() {
      stage.textContent = "";
      var img = el("img", {
        src: data.image.url,
        alt: story.title + " / " + story.name,
        draggable: "false",
      });
      // A picture the capture folder does not keep (main keeps none) reads as such, not as a broken image.
      img.addEventListener("error", function () {
        if (img.parentNode) img.parentNode.replaceChild(el("p", { class: "muted no-picture", text: "No picture kept: see the app canvas" }), img);
      });
      overlay = el("div", { id: "overlay" });
      frame = el("div", { id: "frame" }, [img, overlay]);
      frame.style.aspectRatio = data.image.width + " / " + data.image.height;
      stage.appendChild(frame);
      motionLayer = null;
      if (playing) syncMotion();
      applyZoom();
      drawOverlay();

      function pointToNode(event) {
        var rect = frame.getBoundingClientRect();
        var x = ((event.clientX - rect.left) / rect.width) * data.image.width;
        var y = ((event.clientY - rect.top) / rect.height) * data.image.height;
        var best = null;
        data.nodes.forEach(function (node) {
          var p = node.pixels;
          if (
            x < p.left ||
            x > p.left + p.width ||
            y < p.top ||
            y > p.top + p.height
          )
            return;
          var area = p.width * p.height;
          /* Smallest box under the pointer; on a tie the deeper (later) one. */
          if (!best || area <= best.area) best = { node: node, area: area };
        });
        return best ? best.node.id : null;
      }
      frame.addEventListener("mousemove", function (event) {
        var id2 = pointToNode(event);
        if (id2 !== state.hover) {
          state.hover = id2;
          drawOverlay();
        }
      });
      frame.addEventListener("mouseleave", function () {
        state.hover = null;
        drawOverlay();
      });
      frame.addEventListener("click", function (event) {
        state.selected = pointToNode(event);
        drawOverlay();
        renderPanel();
      });
    }

    showAll.addEventListener("change", drawOverlay);

    function drawOverlay() {
      if (!overlay) return;
      overlay.textContent = "";
      data.nodes.forEach(function (node) {
        var isSelected = node.id === state.selected;
        var isHover = node.id === state.hover;
        if (!showAll.checked && !isSelected && !isHover) return;
        var p = node.pixels;
        var box = el("div", {
          class: "box" + (isSelected ? " selected" : isHover ? " hover" : ""),
          style:
            "left:" +
            (p.left / data.image.width) * 100 +
            "%;top:" +
            (p.top / data.image.height) * 100 +
            "%;width:" +
            (p.width / data.image.width) * 100 +
            "%;height:" +
            (p.height / data.image.height) * 100 +
            "%;",
        });
        if (isSelected || isHover) {
          box.appendChild(
            el("span", {
              class: "tag",
              text:
                node.label +
                " · " +
                pt(node.box.width) +
                "×" +
                pt(node.box.height),
            }),
          );
        }
        overlay.appendChild(box);
      });
    }

    function row(name, value, swatch) {
      var valueEl = el("span");
      if (swatch)
        valueEl.appendChild(
          el("i", { class: "swatch", style: "background:" + swatch }),
        );
      valueEl.appendChild(document.createTextNode(value));
      return el("div", { class: "row" }, [el("span", { text: name }), valueEl]);
    }
    function section(title, children) {
      return el("div", {}, [el("h3", { text: title })].concat(children));
    }
    function sides(s) {
      if (
        s.top === null &&
        s.right === null &&
        s.bottom === null &&
        s.left === null
      )
        return null;
      return [pt(s.top), pt(s.right), pt(s.bottom), pt(s.left)].join(" ");
    }

    /* The element's reference (refs.ts): sigma://<app>/<platform>/<state>#<element path>. */
    function referenceOf(node) {
      var site = window.SIGMA_SITE || {};
      return (
        "sigma://" +
        encodeURIComponent(site.app || "app") +
        "/" +
        platform +
        "/" +
        encodeURIComponent(id) +
        "#" +
        node.path
      );
    }

    /* One line a person reads: the nearest owner the app declares and where, what the element is. */
    function summaryOf(node) {
      var sources = data.sources || {};
      var parts = [];
      for (var at = node.owners.length - 1; at >= 0; at--) {
        if (sources[node.owners[at]]) {
          parts.push(node.owners[at], sources[node.owners[at]]);
          break;
        }
      }
      var what =
        node.type + " " + pt(node.box.width) + "×" + pt(node.box.height) + unit(platform);
      if (node.text) {
        var text = node.text.replace(/\s+/g, " ").trim();
        what +=
          ' "' + (text.length > 40 ? text.slice(0, 37).trimEnd() + "…" : text) + '"';
      }
      parts.push(what);
      return parts.join(" · ");
    }

    function copyText(text, done) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {});
        return;
      }
      /* No clipboard API (an older browser, a page it refuses): a selected text field. */
      var field = el("textarea", { readonly: "", "aria-hidden": "true" });
      field.value = text;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.focus();
      field.select();
      try {
        if (document.execCommand("copy")) done();
      } finally {
        field.remove();
      }
    }

    function copyForClaude(node) {
      var reference = referenceOf(node);
      var summary = summaryOf(node);
      var copy = el("button", { type: "button", text: "Copy for Claude" });
      copy.addEventListener("click", function () {
        copyText(reference + "  " + summary, function () {
          copy.textContent = "Copied";
        });
      });
      return el("div", { class: "copy-ref" }, [
        el("code", { text: reference }),
        el("div", { class: "ref-summary muted", text: summary }),
        copy,
      ]);
    }

    function renderPanel() {
      panel.textContent = "";
      var node =
        data &&
        data.nodes.filter(function (n) {
          return n.id === state.selected;
        })[0];
      if (!node) {
        panel.appendChild(
          el("p", {
            class: "empty",
            text: "Click an element on the screenshot to inspect it.",
          }),
        );
        return;
      }
      panel.appendChild(el("h2", { text: node.label }));
      panel.appendChild(
        el("div", {
          class: "muted",
          text: node.type + (node.testID ? " · testID " + node.testID : ""),
        }),
      );
      panel.appendChild(copyForClaude(node));

      var chain = [];
      for (var pid = node.parent; pid !== null; pid = data.nodes[pid].parent)
        chain.unshift(data.nodes[pid]);
      if (chain.length) {
        var crumbs = el("div", { class: "crumbs" });
        chain.forEach(function (ancestor) {
          var button = el("button", { text: ancestor.label });
          button.addEventListener("click", function () {
            state.selected = ancestor.id;
            drawOverlay();
            renderPanel();
          });
          crumbs.appendChild(button);
          crumbs.appendChild(document.createTextNode("›"));
        });
        crumbs.appendChild(document.createTextNode(node.label));
        panel.appendChild(section("Path", [crumbs]));
      }

      panel.appendChild(
        section("Size & position", [
          row("Size", pt(node.box.width) + " × " + pt(node.box.height) + unit(platform)),
          row("Position", pt(node.box.x) + ", " + pt(node.box.y) + unit(platform)),
          row(
            "In pixels",
            node.pixels.width + " × " + node.pixels.height + " px",
          ),
        ]),
      );
      var spacing = [];
      if (sides(node.spacing.padding))
        spacing.push(row("Padding (t r b l)", sides(node.spacing.padding)));
      if (sides(node.spacing.margin))
        spacing.push(row("Margin (t r b l)", sides(node.spacing.margin)));
      if (node.borderWidth !== null)
        spacing.push(row("Border width", pt(node.borderWidth)));
      if (node.borderRadius !== null)
        spacing.push(row("Radius", pt(node.borderRadius)));
      if (spacing.length) panel.appendChild(section("Spacing", spacing));
      var colors = [];
      if (node.colors.background)
        colors.push(
          row("Background", node.colors.background, node.colors.background),
        );
      if (node.colors.text)
        colors.push(row("Text", node.colors.text, node.colors.text));
      if (node.colors.border)
        colors.push(row("Border", node.colors.border, node.colors.border));
      if (colors.length) panel.appendChild(section("Colours", colors));
      var font = [];
      if (node.font.family) font.push(row("Family", node.font.family));
      if (node.font.size !== null) font.push(row("Size", pt(node.font.size)));
      if (node.font.weight) font.push(row("Weight", node.font.weight));
      if (node.font.lineHeight !== null)
        font.push(row("Line height", pt(node.font.lineHeight)));
      if (node.font.letterSpacing !== null)
        font.push(row("Letter spacing", pt(node.font.letterSpacing)));
      if (font.length) panel.appendChild(section("Font", font));
      if (node.text)
        panel.appendChild(section("Text", [el("div", { text: node.text })]));
      panel.appendChild(
        section(platform === "web" ? "Classes" : "NativeWind classes", [
          node.className
            ? el(
                "div",
                { class: "chips" },
                node.className
                  .split(/\s+/)
                  .filter(Boolean)
                  .map(function (c) {
                    return el("span", { class: "chip", text: c });
                  }),
              )
            : el("div", { class: "empty", text: "none on this element" }),
        ]),
      );
      if (node.owners.length)
        panel.appendChild(
          section("Owner components", [
            el("div", { text: node.owners.join(" › ") }),
          ]),
        );
      panel.appendChild(
        el("details", {}, [
          el("summary", { text: "Raw style" }),
          el("pre", { text: JSON.stringify(node.style, null, 2) }),
        ]),
      );
    }
  }

  /* --------------------------------------------------------------- router */

  var view = null;
  var CANVASES = {
    screens: window.CANVAS_SCREENS,
    "design-system": window.CANVAS_DESIGN_SYSTEM,
    assets: window.CANVAS_ASSETS,
  };
  if (window.CANVAS_CHANGED) CANVASES.changed = window.CANVAS_CHANGED;
  /* Where the story view's back link goes: the canvas it was opened from. */
  var origin = "#/screens";
  function originLabel() {
    return origin.indexOf("#/design-system") === 0
      ? "← Design system"
      : origin.indexOf("#/assets") === 0
        ? "← Assets"
        : origin.indexOf("#/changed") === 0
          ? "← Changed"
          : "← Screens";
  }
  var canvasContext = {
    app: app,
    el: el,
    prefs: prefs,
    savePrefs: savePrefs,
    platforms: platforms,
    platformNames: PLATFORM_NAMES,
    viewsNav: viewsNav,
    setOrigin: function (hash) {
      origin = hash;
    },
  };
  function leave() {
    if (CANVASES[view]) CANVASES[view].leave();
  }
  function route() {
    var match = /^#\/story\/(ios|android|web)\/(.+)$/.exec(location.hash);
    if (match) {
      leave();
      view = "story";
      renderStory(match[1], decodeURIComponent(match[2]));
      window.scrollTo(0, 0);
      return;
    }
    var named = /^#\/(screens|design-system|assets|changed)(?:\?.*)?$/.exec(location.hash);
    var next = named && CANVASES[named[1]] ? named[1] : "screens";
    // Another canvas, or the address of none: this one's pan and zoom stay.
    if (view !== next) leave();
    view = next;
    CANVASES[next].render(canvasContext, next === (named && named[1]) ? location.hash : "#/screens");
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  route();
})();

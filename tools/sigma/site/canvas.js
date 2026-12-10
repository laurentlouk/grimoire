/*
 * Sigma: the pannable, zoomable canvas the Design system and the Assets
 * views are made of. A view hands `create` what is its own (what to
 * draw, what its side panel says, its address); this file keeps the rest: pan
 * and zoom, search, the platform switch, selection, the panel and the way back
 * from a story. Plain script, runs from file://. Called by site.js with its
 * helpers (ctx).
 */
(function () {
  "use strict";

  var catalog = window.CANVAS_CATALOG;
  var MIN_ZOOM = 0.04;
  var MAX_ZOOM = 6;

  function clamp(n, low, high) {
    return Math.min(high, Math.max(low, n));
  }

  /* `#/<view>?focus=<id>&panel=1&zoom=2&platform=android` */
  function parseHash(hash) {
    var query = hash.indexOf("?") === -1 ? "" : hash.slice(hash.indexOf("?"));
    var params = new URLSearchParams(query);
    var zoom = parseFloat(params.get("zoom") || "");
    return {
      focus: params.get("focus"),
      panel: params.get("panel") === "1",
      zoom: isNaN(zoom) ? null : clamp(zoom, MIN_ZOOM, MAX_ZOOM),
      platform: params.get("platform"),
    };
  }

  /* `#/design-system` or `#/design-system?focus=<id>&panel=1` */
  function hashFor(view, focus, panel) {
    return (
      "#/" +
      view +
      (focus
        ? "?focus=" + encodeURIComponent(focus) + (panel ? "&panel=1" : "")
        : "")
    );
  }

  function stamp(ctx) {
    var c = catalog.capture;
    return ctx.el("span", {
      class: "muted grow",
      text: c
        ? "capture of commit " +
          c.commit.slice(0, 8) +
          (c.dirty ? " + uncommitted changes" : "")
        : "no capture",
    });
  }

  function platformSwitch(ctx, current, onPick) {
    var modes = ctx.el("div", {
      class: "seg",
      role: "group",
      "aria-label": "Platform",
    });
    var buttons = {};
    ctx.platforms().forEach(function (platform) {
      var button = ctx.el("button", {
        text: ctx.platformNames[platform],
        "aria-pressed": String(platform === current),
      });
      button.addEventListener("click", function () {
        Object.keys(buttons).forEach(function (other) {
          buttons[other].setAttribute(
            "aria-pressed",
            String(other === platform),
          );
        });
        onPick(platform);
      });
      buttons[platform] = button;
      modes.appendChild(button);
    });
    return modes;
  }

  function mount(ctx, cfg, params, state) {
    var el = ctx.el;
    var app = ctx.app;
    app.textContent = "";

    var platforms = ctx.platforms();
    var platform =
      params.platform && platforms.indexOf(params.platform) !== -1
        ? params.platform
        : platforms.indexOf(ctx.prefs.canvasMode) !== -1
          ? ctx.prefs.canvasMode
          : platforms[0];
    var restoring = state.view !== null;
    var view = state.view || { x: 24, y: 24, z: 1, fitted: false };
    var selected = null;
    var matches = [];
    var matchIndex = -1;

    var search = el("input", {
      type: "search",
      placeholder: cfg.searchPlaceholder,
      "aria-label": cfg.searchLabel,
    });
    var zoomOut = el("button", { text: "−", "aria-label": "Zoom out" });
    var zoomIn = el("button", { text: "+", "aria-label": "Zoom in" });
    var fit = el("button", { text: "Fit", "aria-label": "Fit all" });
    var zoomText = el("span", { class: "muted zoom-text" });
    var sections = el("div", {
      class: "seg",
      role: "group",
      "aria-label": "Sections",
    });
    var bar = el("header", { class: "bar" }, [
      el("h1", { text: window.SIGMA_SITE.title }),
      ctx.viewsNav(cfg.view),
      search,
      cfg.platformSwitch === false
        ? null
        : platformSwitch(ctx, platform, function (picked) {
            ctx.prefs.canvasMode = picked;
            ctx.savePrefs();
            platform = picked;
            build();
            applySelection();
            pushHash();
          }),
      el("div", { class: "seg" }, [zoomOut, zoomText, zoomIn, fit]),
      sections,
      stamp(ctx),
    ]);
    var viewport = el("div", { class: "ds-viewport", tabindex: "0" });
    var world = el("div", { class: "ds-world" });
    var panel = el("aside", { class: "ds-panel", hidden: "" });
    viewport.appendChild(world);
    app.appendChild(bar);
    app.appendChild(viewport);
    app.appendChild(panel);

    var observer = null;
    function lazy(img, src) {
      // A picture the capture folder does not keep (main keeps none) reads as such, not as a broken image.
      img.addEventListener("error", function () {
        if (img.parentNode) img.parentNode.replaceChild(el("span", { class: "muted no-picture", text: "No picture kept: see the app canvas" }), img);
      });
      img.setAttribute("data-src", src);
      if (observer) observer.observe(img);
      else img.setAttribute("src", src);
    }
    function size() {
      var top = bar.offsetHeight;
      viewport.style.top = top + "px";
      panel.style.top = top + "px";
    }

    function draw() {
      world.style.transform =
        "translate(" + view.x + "px," + view.y + "px) scale(" + view.z + ")";
      zoomText.textContent = Math.round(view.z * 100) + "%";
    }

    function zoomAt(cx, cy, z) {
      var next = clamp(z, MIN_ZOOM, MAX_ZOOM);
      view.x = cx - ((cx - view.x) * next) / view.z;
      view.y = cy - ((cy - view.y) * next) / view.z;
      view.z = next;
      draw();
    }

    function viewportSize() {
      var rect = viewport.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        left: rect.left,
        top: rect.top,
      };
    }

    /* A node's box in world coordinates (undoing the current pan and zoom). */
    function worldBox(node) {
      var v = viewportSize();
      var r = node.getBoundingClientRect();
      return {
        x: (r.left - v.left - view.x) / view.z,
        y: (r.top - v.top - view.y) / view.z,
        width: r.width / view.z,
        height: r.height / view.z,
      };
    }

    function showBox(box, zoom) {
      // Nothing measured (a hidden or empty node): leave the view where it is.
      if (!(box.width > 0 && box.height > 0)) return;
      var v = viewportSize();
      var z =
        zoom !== null
          ? zoom
          : clamp(
              Math.min(
                (v.width * 0.8) / box.width,
                (v.height * 0.8) / box.height,
              ),
              MIN_ZOOM,
              2,
            );
      view.z = clamp(z, MIN_ZOOM, MAX_ZOOM);
      view.x = v.width / 2 - (box.x + box.width / 2) * view.z;
      view.y = v.height / 2 - (box.y + box.height / 2) * view.z;
      view.fitted = true;
      draw();
    }

    function fitAll() {
      showBox(
        { x: 0, y: 0, width: world.offsetWidth, height: world.offsetHeight },
        null,
      );
    }

    function frameOf(id) {
      var found = null;
      world.querySelectorAll(".ds-frame").forEach(function (node) {
        if (node.getAttribute("data-id") === id) found = node;
      });
      return found;
    }

    function pushHash() {
      var hash = cfg.hashFor(selected, !panel.hidden);
      try {
        // Keeps the address on the selected component without a hashchange.
        history.replaceState(null, "", hash);
      } catch (e) {
        /* some file:// origins refuse; the story's back link still gets it */
      }
      ctx.setOrigin(hash);
    }

    function closePanel() {
      panel.hidden = true;
      pushHash();
    }

    function openPanel(id) {
      panel.textContent = "";
      cfg
        .panel(ctx, id, platform, {
          close: closePanel,
          select: function (other) {
            select(other, true, true);
          },
        })
        .forEach(function (node) {
          panel.appendChild(node);
        });
      panel.scrollTop = 0;
      panel.hidden = false;
    }

    function applySelection() {
      world.querySelectorAll(".ds-frame.selected").forEach(function (node) {
        node.classList.remove("selected");
      });
      var node = selected ? frameOf(selected) : null;
      if (node) node.classList.add("selected");
      if (selected && cfg.has(selected) && !panel.hidden) openPanel(selected);
    }

    /* Selects a component; `move` brings it into view, `withPanel` opens the panel. */
    function select(id, withPanel, move) {
      if (!cfg.has(id)) return;
      selected = id;
      if (withPanel) panel.hidden = false;
      applySelection();
      var node = frameOf(id);
      if (move && node) showBox(worldBox(node), params.zoom);
      pushHash();
    }

    function build() {
      world.textContent = "";
      if (observer) observer.disconnect();
      observer =
        typeof IntersectionObserver === "function"
          ? new IntersectionObserver(
              function (entries) {
                entries.forEach(function (entry) {
                  if (!entry.isIntersecting) return;
                  var img = entry.target;
                  img.setAttribute("src", img.getAttribute("data-src"));
                  img.removeAttribute("data-src");
                  observer.unobserve(img);
                });
              },
              { root: viewport, rootMargin: "800px" },
            )
          : null;
      function onSelect(id) {
        select(id, true, false);
      }
      sections.textContent = "";
      cfg
        .layout({
          ctx: ctx,
          world: world,
          platform: platform,
          lazy: lazy,
          onSelect: onSelect,
        })
        .forEach(function (made) {
          var jump = el("button", { text: made.label });
          jump.addEventListener("click", function () {
            showBox(worldBox(made.node), null);
          });
          sections.appendChild(jump);
        });
      draw();
    }

    function applySearch() {
      var q = search.value.trim().toLowerCase();
      matches = [];
      matchIndex = -1;
      world.classList.toggle("searching", q !== "");
      world.querySelectorAll(".ds-frame").forEach(function (node) {
        var hit =
          q !== "" &&
          cfg.searchText[node.getAttribute("data-id")].indexOf(q) !== -1;
        node.classList.toggle("match", hit);
        if (hit) matches.push(node);
      });
    }

    search.addEventListener("input", applySearch);
    search.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" || !matches.length) return;
      matchIndex = (matchIndex + 1) % matches.length;
      showBox(worldBox(matches[matchIndex]), null);
    });

    /* Zoom buttons, from the middle of the viewport. */
    function zoomBy(factor) {
      var v = viewportSize();
      zoomAt(v.width / 2, v.height / 2, view.z * factor);
    }
    zoomIn.addEventListener("click", function () {
      zoomBy(1.4);
    });
    zoomOut.addEventListener("click", function () {
      zoomBy(1 / 1.4);
    });
    fit.addEventListener("click", fitAll);

    viewport.addEventListener(
      "wheel",
      function (event) {
        event.preventDefault();
        var v = viewportSize();
        if (event.ctrlKey || event.metaKey) {
          var delta = clamp(event.deltaY, -40, 40);
          zoomAt(
            event.clientX - v.left,
            event.clientY - v.top,
            view.z * Math.exp(-delta * 0.012),
          );
        } else {
          view.x -= event.deltaX;
          view.y -= event.deltaY;
          draw();
        }
      },
      { passive: false },
    );

    /* Drag to pan; two fingers to pinch. A drag does not click what it ends on. */
    var pointers = {};
    var dragged = false;
    var pinch = null;
    viewport.addEventListener("pointerdown", function (event) {
      if (event.button !== 0) return;
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      dragged = false;
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), z: view.z };
      }
    });
    viewport.addEventListener("pointermove", function (event) {
      var last = pointers[event.pointerId];
      if (!last) return;
      var ids = Object.keys(pointers);
      if (ids.length === 2 && pinch) {
        pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var v = viewportSize();
        dragged = true;
        zoomAt(
          (a.x + b.x) / 2 - v.left,
          (a.y + b.y) / 2 - v.top,
          (pinch.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance,
        );
        return;
      }
      var dx = event.clientX - last.x;
      var dy = event.clientY - last.y;
      if (!dragged && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!dragged) {
        dragged = true;
        viewport.classList.add("dragging");
        try {
          viewport.setPointerCapture(event.pointerId);
        } catch (e) {
          /* a synthetic pointer has nothing to capture */
        }
      }
      view.x += dx;
      view.y += dy;
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      draw();
    });
    function endPointer(event) {
      delete pointers[event.pointerId];
      if (Object.keys(pointers).length < 2) pinch = null;
      if (!Object.keys(pointers).length) viewport.classList.remove("dragging");
    }
    viewport.addEventListener("pointerup", endPointer);
    viewport.addEventListener("pointercancel", endPointer);
    viewport.addEventListener(
      "click",
      function (event) {
        if (!dragged) return;
        dragged = false;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );

    window.addEventListener("resize", function () {
      if (viewport.isConnected) size();
    });

    size();
    build();
    var firstFocus =
      params.focus && cfg.has(params.focus) ? params.focus : null;
    if (firstFocus) {
      selected = firstFocus;
      panel.hidden = !params.panel;
      applySelection();
      // Coming back from a story keeps the pan and zoom you left.
      if (!restoring)
        showBox(worldBox(frameOf(firstFocus) || world), params.zoom);
    } else if (params.zoom !== null) {
      view.z = params.zoom;
      draw();
    } else if (!view.fitted) {
      fitAll();
    }
    // Where a story's back link brings you: this canvas, on this component.
    ctx.setOrigin(cfg.hashFor(selected, !panel.hidden));

    return {
      root: viewport,
      /* Called when the hash changes while the canvas is already open. */
      apply: function (next) {
        params = next;
        if (
          next.platform &&
          next.platform !== platform &&
          platforms.indexOf(next.platform) !== -1
        ) {
          platform = next.platform;
          bar
            .querySelectorAll('[aria-label="Platform"] button')
            .forEach(function (b) {
              b.setAttribute(
                "aria-pressed",
                String(b.textContent === ctx.platformNames[platform]),
              );
            });
          build();
        }
        if (next.focus && cfg.has(next.focus)) {
          selected = next.focus;
          panel.hidden = !next.panel;
          applySelection();
          showBox(worldBox(frameOf(next.focus) || world), next.zoom);
        }
      },
      save: function () {
        state.view = view;
      },
    };
  }

  /*
   * One view of the canvas. `cfg`: view (its name in the address and the
   * navigation), searchPlaceholder, searchLabel, has(id), searchText (id to
   * lower-case text), hashFor(focus, panel), layout({ctx, world, platform,
   * lazy, onSelect}) which draws into `world` and returns the sections
   * [{label, node}], panel(ctx, id, platform, {close, select}) which returns the
   * panel's nodes; `platformSwitch: false` for a view with no platform (the
   * assets).
   */
  function create(cfg) {
    var state = { view: null };
    var mounted = null;
    return {
      render: function (ctx, hash) {
        var params = parseHash(hash);
        if (mounted && mounted.root.isConnected) {
          mounted.apply(params);
          return;
        }
        mounted = mount(ctx, cfg, params, state);
      },
      /* Leaving the canvas keeps its pan and zoom for the way back. */
      leave: function () {
        if (mounted) mounted.save();
        mounted = null;
      },
    };
  }

  function section(ctx, title, children) {
    return ctx.el(
      "section",
      { class: "ds-section" },
      [ctx.el("h2", { text: title })].concat(children),
    );
  }

  function badge(ctx, text, kind) {
    return ctx.el("span", { class: "badge " + (kind || ""), text: text });
  }

  /* The title row of a side panel: name, badges, a close button. */
  function panelHead(ctx, title, badges, close) {
    var button = ctx.el("button", {
      text: "×",
      "aria-label": "Close panel",
      class: "ds-close",
    });
    button.addEventListener("click", close);
    return ctx.el(
      "header",
      { class: "ds-panel-head" },
      [ctx.el("h2", { text: title })].concat(badges, [button]),
    );
  }

  /*
   * The other open PRs that also change a state or a component (window.SIGMA_OTHERS, written by
   * `sigma build` and `sigma gate` from `gh`): one badge per PR, linked to it, saying when this was
   * computed. `kind` is "state" (key `<platform>/<id>`, or a bare id for any platform) or
   * "component" (key: its catalog id).
   */
  function alsoChanged(ctx, kind, key) {
    var others = window.SIGMA_OTHERS;
    if (!others || !others.prs) return [];
    var slash = key.indexOf("/");
    var platform = kind === "state" && slash >= 0 ? key.slice(0, slash) : null;
    var id = kind === "state" && slash >= 0 ? key.slice(slash + 1) : key;
    var when = others.at.slice(0, 10) + " " + others.at.slice(11, 16) + " UTC";
    return others.prs
      .filter(function (pr) {
        if (kind === "component") return pr.components.indexOf(id) >= 0;
        return pr.states.some(function (state) {
          return state.id === id && (platform === null || state.platforms.indexOf(platform) >= 0);
        });
      })
      .map(function (pr) {
        var props = {
          class: "badge also-changed",
          text: "also changed in #" + pr.number,
          title: pr.title + ": open PR #" + pr.number + ", also changing this · computed " + when,
        };
        // Only an https address is linked: the PR list is data, and another scheme could run code.
        if (!/^https:\/\//i.test(String(pr.url))) return ctx.el("span", props);
        props.href = pr.url;
        props.target = "_blank";
        props.rel = "noopener";
        return ctx.el("a", props);
      });
  }

  window.CANVAS_KIT = {
    alsoChanged: alsoChanged,
    create: create,
    section: section,
    badge: badge,
    panelHead: panelHead,
    clamp: clamp,
    hashFor: hashFor,
    MIN_ZOOM: MIN_ZOOM,
    MAX_ZOOM: MAX_ZOOM,
  };
})();

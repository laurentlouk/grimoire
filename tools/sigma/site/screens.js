/*
 * Sigma: the screens, as one pannable and zoomable canvas.
 *
 * Reads window.CANVAS_CATALOG (`screens` and `components`). One section per
 * area of the route tree (tabs, chat, admin, …); in it one dashed frame per
 * screen (an expo-router route), holding the stories that render it, each as
 * the whole window at its natural size, then the modals and sheets the screen
 * reaches, beside them. Screens with no story are listed by route. Plain
 * script, runs from file://. Called by site.js with its helpers (ctx).
 */
(function () {
  "use strict";

  var KIT = window.CANVAS_KIT;
  var catalog = window.CANVAS_CATALOG;
  var screens = catalog.screens;
  var section = KIT.section;
  var badge = KIT.badge;

  /* Layout, in CSS px. */
  var FRAME_PAD = 16;
  var FRAME_HEAD = 36;
  var VARIANT_GAP = 20;
  var LABEL_HEIGHT = 16;
  var MIN_SECTION_WIDTH = 2400;
  /* A window the tree did not measure. */
  var DEFAULT_WINDOW = { width: 402, height: 874 };
  var MOTION = window.CANVAS_MOTION;
  var MISSING_HEIGHT = 120;

  var byScreen = {};
  var byComponent = {};
  var searchText = {};
  catalog.components.forEach(function (c) {
    byComponent[c.id] = c;
  });
  screens.screens.forEach(function (s) {
    byScreen[s.id] = s;
    searchText[s.id] = [
      s.route,
      s.file,
      s.area,
      s.groups.join(" "),
      s.presentation || "",
      s.variants
        .map(function (v) {
          return v.name + " " + v.storyId;
        })
        .join(" "),
      s.modals
        .map(function (m) {
          return m.name;
        })
        .join(" "),
      s.imports
        .map(function (id) {
          return byComponent[id] ? byComponent[id].name : "";
        })
        .join(" "),
    ]
      .join(" ")
      .toLowerCase();
  });

  function hashFor(focus, panel) {
    return KIT.hashFor("screens", focus, panel);
  }

  /* `tabs` → `Tabs`, `address-picker-modal` → `Address picker modal`. */
  function areaLabel(area) {
    var text = area.replace(/-/g, " ");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /* The route, and the group that tells it from a route of the same path. */
  function routeLabel(screen) {
    return screen.groups.length
      ? screen.route + "  (" + screen.groups.join("/") + ")"
      : screen.route;
  }

  function areas() {
    var order = [];
    var members = {};
    screens.screens.forEach(function (s) {
      if (!members[s.area]) {
        members[s.area] = [];
        order.push(s.area);
      }
      members[s.area].push(s);
    });
    return order.map(function (area) {
      return { area: area, screens: members[area] };
    });
  }

  /* A skipped story has no tree, so its window is its clip's. */
  function windowOf(capture) {
    return capture && capture.window
      ? capture.window
      : capture && capture.clip
        ? capture.clip.window
        : DEFAULT_WINDOW;
  }

  /* The modal's variants that have a cropped image on `platform`. */
  function modalVariants(modal, platform) {
    var component = byComponent[modal.componentId];
    return (component ? component.variants : []).filter(function (v) {
      var capture = v.captures[platform];
      return capture && capture.status === "captured" && capture.cropImage;
    });
  }

  function variantWidth(screen, platform) {
    var width = 0;
    screen.variants.forEach(function (v) {
      width += windowOf(v.captures[platform]).width + VARIANT_GAP;
    });
    return width;
  }

  function modalsWidth(screen, platform) {
    var width = 0;
    screen.modals.forEach(function (m) {
      var widest = 160;
      modalVariants(m, platform).forEach(function (v) {
        widest = Math.max(widest, v.captures[platform].crop.width);
      });
      width += widest + VARIANT_GAP;
    });
    return width;
  }

  /* Estimated size of a frame, to size its section before anything is drawn. */
  function frameSize(screen, platform) {
    var height = 0;
    screen.variants.forEach(function (v) {
      var capture = v.captures[platform];
      height = Math.max(
        height,
        capture && (capture.status === "captured" || capture.clip)
          ? windowOf(capture).height
          : MISSING_HEIGHT,
      );
    });
    var modalHeight = 0;
    screen.modals.forEach(function (m) {
      var column = LABEL_HEIGHT + 24;
      modalVariants(m, platform).forEach(function (v) {
        column += LABEL_HEIGHT + v.captures[platform].crop.height + VARIANT_GAP;
      });
      modalHeight = Math.max(modalHeight, column);
    });
    return {
      width:
        variantWidth(screen, platform) +
        modalsWidth(screen, platform) +
        2 * FRAME_PAD,
      height: FRAME_HEAD + Math.max(height, modalHeight) + 2 * FRAME_PAD,
    };
  }

  /* ---------------------------------------------------------- the panel */

  function componentLink(ctx, id) {
    var component = byComponent[id];
    if (!component) return ctx.el("code", { text: id });
    var link = ctx.el("a", {
      href: "#/design-system?focus=" + encodeURIComponent(id) + "&panel=1",
      text: component.name,
      title: component.file,
    });
    return link;
  }

  function componentList(ctx, ids, emptyText) {
    if (!ids.length) return ctx.el("p", { class: "muted", text: emptyText });
    return ctx.el(
      "ul",
      { class: "refs" },
      ids.map(function (id) {
        var component = byComponent[id];
        return ctx.el("li", {}, [
          componentLink(ctx, id),
          component
            ? ctx.el("span", {
                class: "muted",
                text: " " + component.level,
              })
            : null,
        ]);
      }),
    );
  }

  function detail(ctx, screen, platform) {
    var el = ctx.el;
    var overview = [
      el("div", { class: "kv" }, [
        el("span", { class: "k", text: "Route" }),
        el("code", { text: screen.route }),
        el("span", { class: "k", text: "File" }),
        el("code", { text: screen.file }),
        el("span", { class: "k", text: "Area" }),
        el("code", { text: screen.area }),
        screen.groups.length
          ? el("span", { class: "k", text: "Groups" })
          : null,
        screen.groups.length
          ? el("code", { text: screen.groups.join(" / ") })
          : null,
        screen.presentation
          ? el("span", { class: "k", text: "Presented as" })
          : null,
        screen.presentation ? el("code", { text: screen.presentation }) : null,
      ]),
    ];

    var variantNodes = screen.variants.length
      ? screen.variants.map(function (variant) {
          var capture = variant.captures[platform];
          var opens = capture && capture.status === "captured";
          return el("div", { class: "variant-row" }, [
            opens
              ? el("a", {
                  href: "#/story/" + platform + "/" + variant.storyId,
                  text: variant.name,
                })
              : el("span", {
                  text:
                    variant.name +
                    " (" +
                    (capture ? capture.status : "not in this capture") +
                    ")",
                }),
            el("span", {
              class: "muted",
              text:
                variant.mappedBy === "imports-route"
                  ? "imports the route"
                  : "shares its components",
            }),
          ]);
        })
      : [
          el("p", {
            class: "muted",
            text: "No story renders this screen yet. A screen enters the canvas as a story in " + window.SIGMA_SITE.storiesDir + " that renders it, and shows here after the next capture.",
          }),
        ];

    var modalNodes = screen.modals.length
      ? [
          el(
            "ul",
            { class: "refs" },
            screen.modals.map(function (m) {
              return el("li", {}, [
                componentLink(ctx, m.componentId),
                el("span", {
                  class: "muted",
                  text:
                    m.storyIds.length === 0
                      ? " no story"
                      : " " +
                        m.storyIds.length +
                        (m.storyIds.length === 1 ? " variant" : " variants"),
                }),
              ]);
            }),
          ),
        ]
      : [
          el("p", {
            class: "muted",
            text: "It reaches no modal or sheet component.",
          }),
        ];

    var direct = {};
    screen.imports.forEach(function (id) {
      direct[id] = true;
    });
    var reached = screen.components.filter(function (id) {
      return !direct[id];
    });

    return [
      section(ctx, "Overview", overview),
      section(ctx, "Variants (" + screen.variants.length + ")", variantNodes),
      section(
        ctx,
        "Modals and sheets (" + screen.modals.length + ")",
        modalNodes,
      ),
      section(ctx, "Components it imports (" + screen.imports.length + ")", [
        componentList(ctx, screen.imports, "It imports no component."),
      ]),
      section(ctx, "Components it reaches (" + reached.length + ")", [
        componentList(ctx, reached, "Nothing beyond what it imports."),
      ]),
    ];
  }

  /* The other open PRs reaching any state of the screen, each once. */
  function alsoChangedScreen(ctx, screen) {
    var seen = {};
    var found = [];
    screen.variants.forEach(function (variant) {
      KIT.alsoChanged(ctx, "state", variant.storyId).forEach(function (link) {
        if (seen[link.getAttribute("href")]) return;
        seen[link.getAttribute("href")] = true;
        found.push(link);
      });
    });
    return found;
  }

  function panelNodes(ctx, id, platform, api) {
    var screen = byScreen[id];
    return [
      KIT.panelHead(
        ctx,
        routeLabel(screen),
        [
          badge(ctx, areaLabel(screen.area)),
          screen.presentation ? badge(ctx, screen.presentation, "info") : null,
          screen.hasStory ? null : badge(ctx, "no story", "warn"),
        ].concat(alsoChangedScreen(ctx, screen)),
        api.close,
      ),
    ].concat(detail(ctx, screen, platform));
  }

  /* --------------------------------------------------------------- canvas */

  /* One story of a screen: a label over the whole window at its natural size. */
  function variantNode(ctx, screen, variant, platform, lazy) {
    var el = ctx.el;
    var capture = variant.captures[platform];
    var platformName = ctx.platformNames[platform];
    var href = "#/story/" + platform + "/" + variant.storyId;
    var inspectTitle = "Inspect " + variant.name + " on " + platformName;
    var label = screen.route + " / " + variant.name + " on " + platformName;
    var body;
    if (capture && capture.status === "captured" && capture.imageHash) {
      var size = windowOf(capture);
      var img = el("img", {
        alt: label,
        width: String(size.width),
        height: String(size.height),
        style: "width:" + size.width + "px;height:" + size.height + "px",
      });
      lazy(img, "../images/" + capture.imageHash + ".png");
      body = el(
        "a",
        {
          class: "variant-image sc-screen",
          href: href,
          title: inspectTitle,
        },
        [img],
      );
      if (capture.clip)
        body = MOTION.attach(ctx, {
          link: body,
          clip: capture.clip,
          label: label,
        });
    } else if (capture && capture.clip) {
      body = MOTION.only(ctx, {
        clip: capture.clip,
        href: href,
        title: inspectTitle,
        label: label,
        lazy: lazy,
      });
    } else {
      body = el("div", {
        class: "variant-missing",
        style: "width:" + DEFAULT_WINDOW.width + "px",
        text: capture
          ? "Not captured: " + capture.status
          : "Not in this capture on " + platformName,
      });
    }
    return el("div", { class: "variant" }, [
      el("div", { class: "variant-label", text: variant.name }),
      body,
    ]);
  }

  /* A modal or sheet: its name over each of its variants, cropped to it. */
  function modalNode(ctx, modal, platform, lazy) {
    var el = ctx.el;
    var platformName = ctx.platformNames[platform];
    var variants = modalVariants(modal, platform);
    var title = el("a", {
      class: "sc-modal-title",
      href:
        "#/design-system?focus=" +
        encodeURIComponent(modal.componentId) +
        "&panel=1",
      text: modal.name,
      title: modal.file,
    });
    var children = [title];
    if (!variants.length)
      children.push(
        el("div", {
          class: "variant-missing",
          text: modal.storyIds.length
            ? "Not captured on " + platformName
            : "No story yet",
        }),
      );
    variants.forEach(function (v) {
      var capture = v.captures[platform];
      var img = el("img", {
        alt: modal.name + " / " + v.name + " on " + platformName,
        width: String(capture.crop.width),
        height: String(capture.crop.height),
        style:
          "width:" +
          capture.crop.width +
          "px;height:" +
          capture.crop.height +
          "px",
      });
      lazy(img, capture.cropImage);
      children.push(
        el("div", { class: "variant" }, [
          el("div", { class: "variant-label", text: v.name }),
          el(
            "a",
            {
              class: "variant-image",
              href: "#/story/" + platform + "/" + v.storyId,
              title: "Inspect " + v.name + " on " + platformName,
            },
            [img],
          ),
        ]),
      );
    });
    return el("div", { class: "sc-modal" }, children);
  }

  function selectLink(ctx, screen, className, onSelect) {
    var link = ctx.el("a", {
      class: className,
      href: hashFor(screen.id, true),
      text: routeLabel(screen),
      title: screen.file,
    });
    link.addEventListener("click", function (event) {
      event.preventDefault();
      onSelect(screen.id);
    });
    return link;
  }

  function frameNode(ctx, screen, platform, lazy, onSelect) {
    var el = ctx.el;
    var head = [selectLink(ctx, screen, "frame-title", onSelect)];
    if (screen.presentation) head.push(badge(ctx, screen.presentation, "info"));
    var row = [
      el(
        "div",
        { class: "sc-variants" },
        screen.variants.map(function (variant) {
          return variantNode(ctx, screen, variant, platform, lazy);
        }),
      ),
    ];
    if (screen.modals.length)
      row.push(
        el("div", { class: "sc-modals" }, [
          el("div", { class: "sc-modals-head", text: "Modals and sheets" }),
          el(
            "div",
            { class: "sc-modals-row" },
            screen.modals.map(function (modal) {
              return modalNode(ctx, modal, platform, lazy);
            }),
          ),
        ]),
      );
    return el("div", { class: "ds-frame sc-frame", "data-id": screen.id }, [
      el("div", { class: "sc-frame-head" }, head),
      el("div", { class: "sc-row" }, row),
    ]);
  }

  function areaNode(ctx, entry, platform, lazy, onSelect) {
    var el = ctx.el;
    var withStory = entry.screens.filter(function (s) {
      return s.hasStory;
    });
    var without = entry.screens.filter(function (s) {
      return !s.hasStory;
    });
    var widest = MIN_SECTION_WIDTH;
    var frames = el("div", { class: "sc-frames" });
    withStory.forEach(function (screen) {
      widest = Math.max(widest, frameSize(screen, platform).width);
      frames.appendChild(frameNode(ctx, screen, platform, lazy, onSelect));
    });
    frames.style.width = widest + "px";
    var node = el(
      "section",
      { class: "ds-level sc-level", id: "sc-level-" + entry.area },
      [
        el("h2", {}, [
          document.createTextNode(areaLabel(entry.area)),
          el("small", {
            text:
              entry.screens.length +
              (entry.screens.length === 1 ? " screen, " : " screens, ") +
              without.length +
              " without a story",
          }),
        ]),
        frames,
      ],
    );
    if (without.length)
      node.appendChild(
        el("div", { class: "ds-nostory" }, [
          el("h3", { text: "No story yet (" + without.length + ")" }),
          el(
            "div",
            { class: "ds-nostory-list" },
            without.map(function (screen) {
              var tag = selectLink(ctx, screen, "ds-tag ds-frame", onSelect);
              tag.setAttribute("data-id", screen.id);
              return tag;
            }),
          ),
        ]),
      );
    return { node: node, width: widest };
  }

  function unmatchedNode(ctx, platform) {
    var el = ctx.el;
    if (!screens.unmatchedStories.length) return null;
    return el(
      "section",
      { class: "ds-level ds-unmatched", id: "sc-level-unmatched" },
      [
        el("h2", {}, [
          document.createTextNode("Screen stories no route claims"),
          el("small", { text: screens.unmatchedStories.length + " stories" }),
        ]),
        el(
          "div",
          { class: "ds-nostory-list" },
          screens.unmatchedStories.map(function (u) {
            return el("a", {
              class: "ds-tag",
              href: "#/story/" + platform + "/" + u.storyId,
              text: u.storyId,
              title: (u.storyFile || "no stories file") + ": " + u.reason,
            });
          }),
        ),
      ],
    );
  }

  /* Draws every area into `world`; returns them for the jump buttons. */
  function layout(api) {
    var widest = MIN_SECTION_WIDTH;
    var made = areas().map(function (entry) {
      var area = areaNode(api.ctx, entry, api.platform, api.lazy, api.onSelect);
      widest = Math.max(widest, area.width);
      return { label: areaLabel(entry.area), node: area.node };
    });
    api.world.style.width = widest + "px";
    made.forEach(function (area) {
      api.world.appendChild(area.node);
    });
    var unmatched = unmatchedNode(api.ctx, api.platform);
    if (unmatched) api.world.appendChild(unmatched);
    return made;
  }

  var view = KIT.create({
    view: "screens",
    searchPlaceholder: "Find a screen",
    searchLabel: "Search screens",
    has: function (id) {
      return !!byScreen[id];
    },
    searchText: searchText,
    hashFor: hashFor,
    layout: layout,
    panel: panelNodes,
  });

  window.CANVAS_SCREENS = { render: view.render, leave: view.leave };
})();

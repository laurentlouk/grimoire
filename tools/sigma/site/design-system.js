/*
 * Sigma: the design system, as one pannable and zoomable canvas.
 *
 * Reads window.CANVAS_CATALOG (the same data as catalog.json). First the
 * Tokens panel (tokens.js), then one panel per level (atoms, molecules, …); in it one dashed frame per component holding
 * every variant stacked, each shown at its natural size, cropped to the
 * component (`site/crops/`). Components with no story are listed by name.
 * Plain script, runs from file://. Called by site.js with its helpers (ctx).
 */
(function () {
  "use strict";

  var catalog = window.CANVAS_CATALOG;
  var LEVELS = [
    ["atoms", "Atoms"],
    ["molecules", "Molecules"],
    ["organisms", "Organisms"],
    ["templates", "Templates"],
    ["other", "Other"],
  ];
  var LEVEL_LABELS = {};
  LEVELS.forEach(function (level) {
    LEVEL_LABELS[level[0]] = level[1];
  });

  /* Layout estimates, in CSS px: padding and gaps of the frames. */
  var FRAME_PAD = 16;
  var FRAME_HEAD = 28;
  var VARIANT_LABEL = 16;
  var VARIANT_GAP = 20;
  var COLUMN_GAP = 48;
  /* A panel is about as wide as tall; the panels wrap into rows of about this shape. */
  var PANEL_ASPECT = 1.1;
  var PANEL_GAP = 480;
  var WORLD_ASPECT = 1.7;

  var byId = {};
  var searchText = {};
  catalog.components.forEach(function (c) {
    byId[c.id] = c;
    searchText[c.id] = [
      c.name,
      c.level,
      c.group,
      c.file,
      c.description || "",
      c.props
        .map(function (p) {
          return p.name;
        })
        .join(" "),
      c.variants
        .map(function (v) {
          return v.name;
        })
        .join(" "),
      c.tokens.classes.join(" "),
    ]
      .join(" ")
      .toLowerCase();
  });

  var KIT = window.CANVAS_KIT;
  var MOTION = window.CANVAS_MOTION;
  /* The Tokens panel (tokens.js): first on the canvas, above the atoms. */
  var TOKENS = window.CANVAS_TOKENS;
  Object.keys(TOKENS.searchText).forEach(function (id) {
    searchText[id] = TOKENS.searchText[id];
  });
  var clamp = KIT.clamp;
  var section = KIT.section;
  var badge = KIT.badge;

  /* `#/design-system` or `#/design-system?focus=<component id>&panel=1` */
  function hashFor(focus, panel) {
    return KIT.hashFor("design-system", focus, panel);
  }

  /*
   * The variants of a component on `platform`: with a cropped image (`shown`),
   * or, skipped with no still, with a clip alone (`motionOnly`).
   */
  function shownVariants(component, platform) {
    return component.variants.map(function (variant) {
      var capture = variant.captures[platform];
      var shown = !!(capture && capture.status === "captured" && capture.crop);
      return {
        variant: variant,
        capture: capture || null,
        shown: shown,
        motionOnly: !shown && !!(capture && capture.clip),
      };
    });
  }

  /* Estimated size of a frame, to balance the columns before anything is drawn. */
  function frameSize(component, platform) {
    var width = component.name.length * 8 + 40;
    var height = FRAME_HEAD + FRAME_PAD;
    shownVariants(component, platform).forEach(function (entry) {
      var size = entry.shown
        ? entry.capture.crop
        : entry.motionOnly
          ? entry.capture.clip.window
          : { width: 150, height: 36 };
      var w = size.width;
      var h = size.height;
      width = Math.max(width, w);
      height += VARIANT_LABEL + h + VARIANT_GAP;
    });
    return { width: width + 2 * FRAME_PAD, height: height + FRAME_PAD };
  }

  /* Greedy masonry: each frame goes to the shortest column. */
  function packColumns(components, platform, aspect) {
    var sizes = components.map(function (c) {
      return frameSize(c, platform);
    });
    var area = 0;
    var widths = 0;
    sizes.forEach(function (s) {
      area += (s.width + COLUMN_GAP) * (s.height + COLUMN_GAP);
      widths += s.width + COLUMN_GAP;
    });
    var count = components.length
      ? clamp(
          Math.round(Math.sqrt(area * aspect) / (widths / components.length)),
          1,
          60,
        )
      : 1;
    var columns = [];
    var heights = [];
    for (var i = 0; i < count; i++) {
      columns.push([]);
      heights.push(0);
    }
    components.forEach(function (component, index) {
      var shortest = heights.indexOf(Math.min.apply(null, heights));
      columns[shortest].push(component);
      heights[shortest] += sizes[index].height + COLUMN_GAP;
    });
    return columns.filter(function (column) {
      return column.length;
    });
  }

  /* About how big a panel is, from its packed columns. */
  function panelSize(columns, platform) {
    var width = 80;
    var height = 0;
    columns.forEach(function (column) {
      var colWidth = 0;
      var colHeight = 0;
      column.forEach(function (c) {
        var size = frameSize(c, platform);
        colWidth = Math.max(colWidth, size.width);
        colHeight += size.height + COLUMN_GAP;
      });
      width += colWidth + COLUMN_GAP;
      height = Math.max(height, colHeight);
    });
    return { width: width, height: height + 220 };
  }

  /* ---------------------------------------------------------- the panel */

  function componentList(ctx, ids, emptyText, onFocus) {
    if (!ids.length) return ctx.el("p", { class: "muted", text: emptyText });
    var list = ctx.el("ul", { class: "refs" });
    ids.forEach(function (id) {
      var target = byId[id];
      if (target)
        list.appendChild(
          ctx.el("li", {}, [
            componentLink(ctx, target, onFocus),
            ctx.el("span", {
              class: "muted",
              text: " " + LEVEL_LABELS[target.level].toLowerCase(),
            }),
          ]),
        );
    });
    return list;
  }

  function componentLink(ctx, component, onFocus) {
    var link = ctx.el("a", {
      href: hashFor(component.id, true),
      text: component.name,
      title: component.file,
    });
    link.addEventListener("click", function (event) {
      event.preventDefault();
      onFocus(component.id);
    });
    return link;
  }

  function propsTable(ctx, component) {
    if (!component.props.length)
      return [
        ctx.el("p", {
          class: "muted",
          text: component.inheritsExternalProps
            ? "No props of its own; it passes on those of a library type."
            : "No props.",
        }),
      ];
    var nodes = [
      ctx.el("table", { class: "table" }, [
        ctx.el("thead", {}, [
          ctx.el("tr", {}, [
            ctx.el("th", { text: "Prop" }),
            ctx.el("th", { text: "Type" }),
            ctx.el("th", { text: "Default" }),
            ctx.el("th", { text: "Description" }),
          ]),
        ]),
        ctx.el(
          "tbody",
          {},
          component.props.map(function (p) {
            return ctx.el("tr", {}, [
              ctx.el("td", {}, [
                ctx.el("code", { text: p.name }),
                p.optional
                  ? null
                  : ctx.el("span", { class: "req", text: " required" }),
              ]),
              ctx.el("td", {}, [ctx.el("code", { text: p.type })]),
              ctx.el("td", {}, [
                p.default === null ? null : ctx.el("code", { text: p.default }),
              ]),
              ctx.el("td", { class: "muted", text: p.description || "" }),
            ]);
          }),
        ),
      ]),
    ];
    if (component.inheritsExternalProps)
      nodes.push(
        ctx.el("p", {
          class: "muted",
          text: "It also accepts the props of a library type (left out here).",
        }),
      );
    return nodes;
  }

  function chips(ctx, heading, values, swatch) {
    return [
      ctx.el("h3", { text: heading }),
      ctx.el(
        "div",
        { class: "chips" },
        values.map(function (value) {
          return ctx.el("span", { class: "chip" }, [
            swatch
              ? ctx.el("span", {
                  class: "swatch",
                  style: "background:" + value.text,
                })
              : null,
            document.createTextNode(value.text),
          ]);
        }),
      ),
    ];
  }

  function tokenNodes(ctx, tokens) {
    var nodes = [];
    if (tokens.classes.length)
      nodes = nodes.concat(
        chips(
          ctx,
          "NativeWind classes",
          tokens.classes.map(function (name) {
            return { text: name };
          }),
          false,
        ),
      );
    if (tokens.styles.length)
      nodes = nodes.concat(
        chips(
          ctx,
          "Style values",
          tokens.styles.map(function (style) {
            return { text: style.property + ": " + style.value };
          }),
          false,
        ),
      );
    if (tokens.colors.length)
      nodes = nodes.concat(
        chips(
          ctx,
          "Colours",
          tokens.colors.map(function (color) {
            return { text: color };
          }),
          true,
        ),
      );
    if (!nodes.length)
      nodes.push(
        ctx.el("p", {
          class: "muted",
          text: "No class, style value or colour literal in its file.",
        }),
      );
    return nodes;
  }

  /* Everything the catalog knows about one component. */
  function detail(ctx, component, platform, onFocus) {
    var el = ctx.el;
    var importLine =
      component.import.named === null
        ? "import " + component.name + ' from "' + component.import.from + '";'
        : "import { " +
          component.import.named +
          ' } from "' +
          component.import.from +
          '";';
    var overview = [
      el("div", { class: "kv" }, [
        el("span", { class: "k", text: "File" }),
        el("code", { text: component.file }),
        el("span", { class: "k", text: "Import" }),
        el("code", { text: importLine }),
        el("span", { class: "k", text: "Export" }),
        el("code", { text: component.exportName }),
      ]),
    ];
    if (component.description)
      overview.unshift(el("p", { class: "lead", text: component.description }));

    var variantNodes = component.variants.length
      ? component.variants.map(function (variant) {
          var args = Object.keys(variant.args);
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
            variant.seenIn
              ? el("span", {
                  class: "seen-in muted",
                  title: variant.seenIn
                    .map(function (seen) {
                      return seen.storyId + (seen.count > 1 ? " ×" + seen.count : "");
                    })
                    .join("\n"),
                  text:
                    "seen in " +
                    variant.seenIn.length +
                    (variant.seenIn.length === 1 ? " state" : " states"),
                })
              : null,
            args.length
              ? el("details", { class: "args" }, [
                  el("summary", { text: args.length + " args" }),
                  el(
                    "div",
                    {},
                    args.map(function (name) {
                      return el("div", { class: "arg" }, [
                        el("code", { text: name }),
                        el("code", {
                          class: "muted",
                          text: variant.args[name],
                        }),
                      ]);
                    }),
                  ),
                ])
              : null,
          ]);
        })
      : [
          el("p", {
            class: "muted",
            text: "No story. A new variant enters the design system as a story in " + window.SIGMA_SITE.storiesDir + " and shows here after the next capture.",
          }),
        ];

    var used = component.usedBy;
    var usedList =
      used.length === 0
        ? el("p", { class: "muted", text: "Nothing imports it." })
        : el(
            "ul",
            { class: "refs" },
            used.map(function (ref) {
              var parts = [el("code", { text: ref.file })];
              ref.componentIds.forEach(function (cid) {
                if (byId[cid])
                  parts.push(
                    document.createTextNode(" "),
                    componentLink(ctx, byId[cid], onFocus),
                  );
              });
              return el("li", {}, parts);
            }),
          );

    return [
      section(ctx, "Overview", overview),
      section(
        ctx,
        "Variants (" + component.variants.length + ")",
        variantNodes,
      ),
      section(
        ctx,
        "Props (" + component.props.length + ")",
        propsTable(ctx, component),
      ),
      section(ctx, "Composes (" + component.composes.length + ")", [
        componentList(
          ctx,
          component.composes,
          "It uses no other component.",
          onFocus,
        ),
      ]),
      section(
        ctx,
        "Used by (" + used.length + (used.length === 1 ? " file)" : " files)"),
        [usedList],
      ),
      section(
        ctx,
        "Off-token values it draws",
        TOKENS.offTokenNodes(ctx, component.id, onFocus),
      ),
      section(ctx, "Tokens it uses", tokenNodes(ctx, component.tokens)),
    ];
  }

  function variantNode(ctx, component, entry, platform, lazy) {
    var el = ctx.el;
    var variant = entry.variant;
    var platformName = ctx.platformNames[platform];
    var body;
    var href = "#/story/" + platform + "/" + variant.storyId;
    var inspectTitle = "Inspect " + variant.name + " on " + platformName;
    if (entry.motionOnly) {
      body = MOTION.only(ctx, {
        clip: entry.capture.clip,
        href: href,
        title: inspectTitle,
        label: component.name + " / " + variant.name + " on " + platformName,
        lazy: lazy,
      });
    } else if (entry.shown) {
      var crop = entry.capture.crop;
      var img = el("img", {
        alt: component.name + " / " + variant.name + " on " + platformName,
        width: String(crop.width),
        height: String(crop.height),
        style: "width:" + crop.width + "px;height:" + crop.height + "px",
      });
      lazy(img, entry.capture.cropImage);
      body = el(
        "a",
        { class: "variant-image", href: href, title: inspectTitle },
        [img],
      );
      if (entry.capture.clip)
        body = MOTION.attach(ctx, {
          link: body,
          clip: entry.capture.clip,
          crop: crop,
          label: component.name + " / " + variant.name + " on " + platformName,
        });
    } else {
      body = el("div", {
        class: "variant-missing",
        text: entry.capture
          ? "Not captured: " + entry.capture.status
          : "Not in this capture on " + platformName,
      });
    }
    return el("div", { class: "variant" }, [
      el("div", { class: "variant-label", text: variant.name }),
      body,
    ]);
  }

  function frameNode(ctx, component, platform, lazy, onSelect) {
    var el = ctx.el;
    var title = el("a", {
      class: "frame-title",
      href: hashFor(component.id, true),
      text: component.name,
      title: component.file,
    });
    title.addEventListener("click", function (event) {
      event.preventDefault();
      onSelect(component.id);
    });
    var frame = el(
      "div",
      { class: "ds-frame", "data-id": component.id },
      [title].concat(
        shownVariants(component, platform).map(function (entry) {
          return variantNode(ctx, component, entry, platform, lazy);
        }),
      ),
    );
    return frame;
  }

  function sectionNode(ctx, level, label, platform, lazy, onSelect) {
    var el = ctx.el;
    var all = catalog.components.filter(function (c) {
      return c.level === level;
    });
    var withStory = all.filter(function (c) {
      return c.hasStory;
    });
    var without = all.filter(function (c) {
      return !c.hasStory;
    });
    var columns = el("div", { class: "ds-columns" });
    var packed = packColumns(withStory, platform, PANEL_ASPECT);
    packed.forEach(function (column) {
      columns.appendChild(
        el(
          "div",
          { class: "ds-column" },
          column.map(function (c) {
            return frameNode(ctx, c, platform, lazy, onSelect);
          }),
        ),
      );
    });
    var panel = el("section", { class: "ds-level", id: "ds-level-" + level }, [
      el("h2", {}, [
        document.createTextNode(label),
        el("small", {
          text:
            all.length + " components, " + without.length + " without a story",
        }),
      ]),
      columns,
    ]);
    if (without.length) {
      panel.appendChild(
        el("div", { class: "ds-nostory" }, [
          el("h3", { text: "No story yet (" + without.length + ")" }),
          el(
            "div",
            { class: "ds-nostory-list" },
            without.map(function (c) {
              var tag = el("a", {
                class: "ds-tag ds-frame",
                "data-id": c.id,
                href: hashFor(c.id, true),
                text: c.name,
                title: c.file,
              });
              tag.addEventListener("click", function (event) {
                event.preventDefault();
                onSelect(c.id);
              });
              return tag;
            }),
          ),
        ]),
      );
    }
    return { node: panel, size: panelSize(packed, platform) };
  }

  function unmatchedNode(ctx, platform) {
    var el = ctx.el;
    if (!catalog.unmatchedStories.length) return null;
    return el(
      "section",
      { class: "ds-level ds-unmatched", id: "ds-level-unmatched" },
      [
        el("h2", {}, [
          document.createTextNode("Stories no component claims"),
          el("small", { text: catalog.unmatchedStories.length + " stories" }),
        ]),
        el(
          "div",
          { class: "ds-nostory-list" },
          catalog.unmatchedStories.map(function (u) {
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

  /* ------------------------------------------------------ the canvas view */

  /* Draws every level's panel into `world`; returns them for the jump buttons. */
  function layout(api) {
    var ctx = api.ctx;
    var made = [];
    var tokensPanel = TOKENS.layout(ctx, api.platform, api.onSelect);
    made.push({
      label: "Tokens",
      node: tokensPanel.node,
      size: tokensPanel.size,
    });
    LEVELS.forEach(function (level) {
      var count = catalog.components.filter(function (c) {
        return c.level === level[0];
      }).length;
      if (!count) return;
      var panel = sectionNode(
        ctx,
        level[0],
        level[1],
        api.platform,
        api.lazy,
        api.onSelect,
      );
      made.push({ label: level[1], node: panel.node, size: panel.size });
    });
    var area = 0;
    var widest = 0;
    made.forEach(function (panel) {
      api.world.appendChild(panel.node);
      area += (panel.size.width + PANEL_GAP) * (panel.size.height + PANEL_GAP);
      widest = Math.max(widest, panel.size.width);
    });
    api.world.style.width =
      Math.round(Math.max(widest, Math.sqrt(area * WORLD_ASPECT))) + "px";
    var unmatched = unmatchedNode(ctx, api.platform);
    if (unmatched) api.world.appendChild(unmatched);
    return made;
  }

  function panelNodes(ctx, id, platform, api) {
    if (TOKENS.has(id)) return TOKENS.panel(ctx, id, platform, api);
    var component = byId[id];
    return [
      KIT.panelHead(
        ctx,
        component.name,
        [
          badge(ctx, LEVEL_LABELS[component.level]),
          component.hasStory ? null : badge(ctx, "no story", "warn"),
        ].concat(KIT.alsoChanged(ctx, "component", component.id)),
        api.close,
      ),
    ].concat(detail(ctx, component, platform, api.select));
  }

  var view = KIT.create({
    view: "design-system",
    searchPlaceholder: "Find a component",
    searchLabel: "Search components",
    has: function (id) {
      return !!byId[id] || TOKENS.has(id);
    },
    searchText: searchText,
    hashFor: hashFor,
    layout: layout,
    panel: panelNodes,
  });

  window.CANVAS_DESIGN_SYSTEM = { render: view.render, leave: view.leave };
})();

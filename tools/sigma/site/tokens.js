/*
 * Sigma: the Tokens panel, first on the design system canvas, above
 * the atoms. Every font, text style, colour, paint, radius, spacing and border
 * width the captures draw (catalog.tokens), each named after the token the
 * code declares for it, or flagged off-token, so what diverges is visible.
 * A paint (a colour with a gradient and a noise texture over it) is drawn as
 * one swatch, its layers stacked as on device.
 *
 * Plain script, runs from file://. design-system.js calls `layout` to draw the
 * panel and `has` / `panel` / `searchText` for selection, its side panel and
 * search. Token ids are `token:<kind>:<id>`.
 */
(function () {
  "use strict";

  var catalog = window.CANVAS_CATALOG;
  var tokens = catalog.tokens;
  var KIT = window.CANVAS_KIT;
  var section = KIT.section;
  var badge = KIT.badge;
  var SVG_NS = "http://www.w3.org/2000/svg";

  var componentsById = {};
  catalog.components.forEach(function (c) {
    componentsById[c.id] = c;
  });

  /* ------------------------------------------------------------- the data */

  var byId = {};
  var searchText = {};
  function register(kind, key, token, text) {
    var id = "token:" + kind + ":" + key;
    byId[id] = { kind: kind, token: token };
    searchText[id] = (kind + " " + text).toLowerCase();
    return id;
  }

  function namesText(names) {
    return names
      .map(function (n) {
        return n.name;
      })
      .join(" ");
  }

  tokens.fonts.forEach(function (f) {
    register("font", f.file, f, f.file + " " + f.family + " " + f.registeredAs.join(" "));
  });
  tokens.textStyles.forEach(function (t) {
    register(
      "text",
      t.id,
      t,
      t.id + " " + namesText(t.names) + " " + (t.sample || "") + " " + (t.face || "system"),
    );
  });
  tokens.colors.forEach(function (c) {
    register("color", c.id, c, c.id + " " + c.spellings.join(" ") + " " + namesText(c.names));
  });
  tokens.paints.forEach(function (p) {
    register("paint", p.id, p, p.id + " " + namesText(p.names) + " " + layersText(p.layers));
  });
  tokens.radii.forEach(function (s) {
    register("radius", String(s.value), s, "radius " + s.value);
  });
  tokens.spacing.forEach(function (s) {
    register("spacing", String(s.value), s, "spacing " + s.value);
  });
  tokens.borderWidths.forEach(function (s) {
    register("border", String(s.value), s, "border width " + s.value);
  });

  var colorById = {};
  tokens.colors.forEach(function (c) {
    colorById[c.id] = c;
  });

  /* ------------------------------------------------------------- helpers */

  function countOn(use, platform) {
    return use.count[platform] || 0;
  }

  function total(use) {
    return Object.keys(use.count).reduce(function (sum, p) {
      return sum + use.count[p];
    }, 0);
  }

  /* `#rrggbbaa` → CSS: `#rrggbb` when opaque. */
  function css(hex) {
    return hex.slice(7) === "ff" ? hex.slice(0, 7) : hex;
  }

  function fontFamilyOf(file) {
    return "canvas-" + file.split("/").pop().replace(/\.[^.]+$/, "");
  }

  function fontUrl(file) {
    return "fonts/" + file.split("/").pop();
  }

  var fontsLoaded = false;
  /* One @font-face per embedded font, each its own family: no synthetic weights. */
  function loadFonts() {
    if (fontsLoaded) return;
    fontsLoaded = true;
    var rules = tokens.fonts
      .map(function (f) {
        return (
          "@font-face{font-family:'" +
          fontFamilyOf(f.file) +
          "';src:url('" +
          fontUrl(f.file) +
          "');font-display:block}"
        );
      })
      .join("\n");
    var style = document.createElement("style");
    style.textContent = rules;
    document.head.appendChild(style);
  }

  function svg(tag, attrs, children) {
    var node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (attrs[key] !== null && attrs[key] !== undefined) node.setAttribute(key, String(attrs[key]));
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(child);
    });
    return node;
  }

  function layersText(layers) {
    return layers
      .map(function (layer) {
        if (layer.kind === "color") return css(layer.color);
        if (layer.kind === "gradient")
          return (
            layer.gradient.kind +
            " gradient " +
            layer.gradient.stops
              .map(function (s) {
                return s.color;
              })
              .join(" ")
          );
        return "texture " + layer.file;
      })
      .join(" + ");
  }

  function pct(opacity) {
    return Math.round(opacity * 100) + "%";
  }

  function layerLabel(layer) {
    var suffix = layer.opacity < 1 ? " at " + pct(layer.opacity) : "";
    if (layer.kind === "color") return css(layer.color) + suffix;
    if (layer.kind === "gradient")
      return (
        (layer.gradient.paint === "stroke" ? "outline " : "") +
        layer.gradient.kind +
        " gradient, " +
        layer.gradient.stops.length +
        " stops" +
        suffix
      );
    return layer.file + (layer.resizeMode === "repeat" ? " tiled" : "") + suffix;
  }

  var uid = 0;

  /* A paint drawn as on device: its layers stacked bottom first in one svg. */
  function paintSwatch(paint, maxWidth, maxHeight) {
    var W = Math.max(paint.box.width, 1);
    var H = Math.max(paint.box.height, 1);
    var scale = Math.min(maxWidth / W, maxHeight / H);
    var root = svg("svg", {
      class: "tk-paint",
      viewBox: "0 0 " + W + " " + H,
      width: Math.round(W * scale),
      height: Math.round(H * scale),
      preserveAspectRatio: "none",
    });
    var defs = svg("defs");
    root.appendChild(defs);
    paint.layers.forEach(function (layer) {
      if (layer.kind === "color") {
        root.appendChild(svg("rect", { width: W, height: H, fill: css(layer.color), opacity: layer.opacity }));
        return;
      }
      if (layer.kind === "texture") {
        var tile = layer.width > 0 && layer.height > 0;
        if (layer.resizeMode === "repeat" && tile) {
          var patternId = "tk-p" + uid++;
          defs.appendChild(
            svg("pattern", { id: patternId, patternUnits: "userSpaceOnUse", width: layer.width, height: layer.height }, [
              svg("image", { href: "textures/" + layer.file, width: layer.width, height: layer.height }),
            ]),
          );
          root.appendChild(svg("rect", { width: W, height: H, fill: "url(#" + patternId + ")", opacity: layer.opacity }));
        } else {
          root.appendChild(
            svg("image", {
              href: "textures/" + layer.file,
              width: W,
              height: H,
              opacity: layer.opacity,
              preserveAspectRatio: layer.resizeMode === "stretch" ? "none" : layer.resizeMode === "contain" ? "xMidYMid meet" : "xMidYMid slice",
            }),
          );
        }
        return;
      }
      var g = layer.gradient;
      var gradientId = "tk-g" + uid++;
      var stops = g.stops.map(function (s) {
        return svg("stop", { offset: s.offset, "stop-color": s.color, "stop-opacity": s.opacity });
      });
      var common = { id: gradientId, gradientUnits: g.units, gradientTransform: g.transform };
      var def =
        g.kind === "linear"
          ? svg("linearGradient", Object.assign(common, { x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 }), stops)
          : svg("radialGradient", Object.assign(common, { cx: g.cx, cy: g.cy, r: g.rx, fx: g.fx, fy: g.fy }), stops);
      defs.appendChild(def);
      // The gradient is sized to the element that draws it: its own box, stretched over the paint.
      var gw = Math.max(layer.box.width, 1);
      var gh = Math.max(layer.box.height, 1);
      var inner = svg("svg", { width: W, height: H, viewBox: "0 0 " + gw + " " + gh, preserveAspectRatio: "none", opacity: layer.opacity });
      if (g.kind === "radial" && g.rx !== g.ry && g.units === "objectBoundingBox") {
        // An elliptical radial: svg has one radius, so scale the circle to the ellipse.
        var rx = parseFloat(g.rx) / (String(g.rx).indexOf("%") > -1 ? 100 : 1);
        var ry = parseFloat(g.ry) / (String(g.ry).indexOf("%") > -1 ? 100 : 1);
        var cx = parseFloat(g.cx) / (String(g.cx).indexOf("%") > -1 ? 100 : 1);
        var cy = parseFloat(g.cy) / (String(g.cy).indexOf("%") > -1 ? 100 : 1);
        if (rx > 0 && ry > 0) {
          def.setAttribute("r", rx);
          def.setAttribute(
            "gradientTransform",
            "translate(" + cx + " " + cy + ") scale(1 " + ry / rx + ") translate(" + -cx + " " + -cy + ")",
          );
        }
      }
      inner.appendChild(
        g.paint === "stroke"
          ? svg("rect", { x: 2, y: 2, width: gw - 4, height: gh - 4, rx: 8, fill: "none", stroke: "url(#" + gradientId + ")", "stroke-width": 3 })
          : svg("rect", { width: gw, height: gh, fill: "url(#" + gradientId + ")" }),
      );
      root.appendChild(inner);
    });
    return root;
  }

  function nameBadges(ctx, names) {
    if (!names.length) return [badge(ctx, "off-token", "warn")];
    return names.slice(0, 3).map(function (n) {
      return badge(ctx, n.name, "tk-name");
    });
  }

  function card(ctx, id, children, extraClass, onSelect) {
    var node = ctx.el("a", { class: "ds-frame tk-card " + (extraClass || ""), "data-id": id, href: "#" }, children);
    node.addEventListener("click", function (event) {
      event.preventDefault();
      onSelect(id);
    });
    return node;
  }

  function group(ctx, title, note, children) {
    return ctx.el("div", { class: "tk-group" }, [
      ctx.el("h3", {}, [document.createTextNode(title), note ? ctx.el("small", { text: note }) : null]),
      ctx.el("div", { class: "tk-grid" }, children),
    ]);
  }

  function countText(use, platform) {
    var n = countOn(use, platform);
    return n === 0 ? (total(use) ? "not on this platform" : "not in any capture") : n + (n === 1 ? " element" : " elements");
  }

  /* ------------------------------------------------------------ the cards */

  function fontCard(ctx, f, platform, onSelect) {
    var used = total(f.use) > 0;
    return card(
      ctx,
      "token:font:" + f.file,
      [
        ctx.el("div", {
          class: "tk-specimen",
          style: "font-family:'" + fontFamilyOf(f.file) + "'",
          text: "Aa",
        }),
        ctx.el("div", {
          class: "tk-specimen-line",
          style: "font-family:'" + fontFamilyOf(f.file) + "'",
          text: window.SIGMA_SITE.sampleText + " 0123456789",
        }),
        ctx.el("div", { class: "tk-label", text: f.family + " " + f.weight + (f.italic ? " italic" : "") }),
        ctx.el("div", { class: "tk-meta", text: f.file.split("/").pop() }),
        ctx.el("div", { class: "tk-meta", text: countText(f.use, platform) }),
      ],
      used ? "" : "tk-unused",
      onSelect,
    );
  }

  function styleSpec(t) {
    var s = t.style;
    return (
      (s.fontFamily || "system font") +
      " · " +
      s.fontSize +
      (s.lineHeight !== null ? " / " + s.lineHeight : "") +
      " · " +
      s.fontWeight +
      (s.letterSpacing !== null ? " · tracking " + s.letterSpacing : "")
    );
  }

  function textCss(t) {
    var s = t.style;
    return (
      (t.face ? "font-family:'" + fontFamilyOf(t.face) + "';" : "font-family:-apple-system,Roboto,system-ui,sans-serif;font-weight:" + s.fontWeight + ";") +
      "font-size:" +
      s.fontSize +
      "px;" +
      (s.lineHeight !== null ? "line-height:" + s.lineHeight + "px;" : "") +
      (s.letterSpacing !== null ? "letter-spacing:" + s.letterSpacing + "px;" : "")
    );
  }

  function textCard(ctx, t, platform, onSelect) {
    var sample = (t.sample || window.SIGMA_SITE.sampleText).replace(/\s+/g, " ").trim();
    if (sample.length > 48) sample = sample.slice(0, 47) + "…";
    return card(
      ctx,
      "token:text:" + t.id,
      [
        ctx.el("div", { class: "tk-badges" }, nameBadges(ctx, t.names).concat(t.face ? [] : [badge(ctx, "system font", "warn")])),
        ctx.el("div", { class: "tk-text-sample", style: textCss(t), text: sample }),
        ctx.el("div", { class: "tk-meta", text: styleSpec(t) }),
        ctx.el("div", { class: "tk-meta", text: countText(t.use, platform) }),
      ],
      "tk-text " + (t.names.length ? "" : "tk-off"),
      onSelect,
    );
  }

  function colorCard(ctx, c, platform, onSelect, small) {
    return card(
      ctx,
      "token:color:" + c.id,
      [
        ctx.el("div", { class: "tk-swatch" }, [ctx.el("span", { style: "background:" + css(c.id) })]),
        ctx.el("div", { class: "tk-label", text: css(c.id) }),
        small ? null : ctx.el("div", { class: "tk-badges" }, nameBadges(ctx, c.names)),
        c.near.length ? ctx.el("div", { class: "tk-near", text: "≈ " + c.near.length + " near-duplicate" + (c.near.length === 1 ? "" : "s") }) : null,
        small ? null : ctx.el("div", { class: "tk-meta", text: countText(c.use, platform) }),
      ],
      (small ? "tk-color tk-small" : "tk-color") + (c.names.length ? "" : " tk-off"),
      onSelect,
    );
  }

  function paintCard(ctx, p, platform, onSelect) {
    return card(
      ctx,
      "token:paint:" + p.id,
      [
        ctx.el("div", { class: "tk-paint-box" }, [paintSwatch(p, 220, 120)]),
        ctx.el("div", { class: "tk-badges" }, nameBadges(ctx, p.names).concat(p.role === "stroke" ? [badge(ctx, "outline")] : [])),
        ctx.el(
          "ul",
          { class: "tk-layers" },
          p.layers
            .slice()
            .reverse()
            .map(function (layer) {
              return ctx.el("li", { text: layerLabel(layer) });
            }),
        ),
        ctx.el("div", { class: "tk-meta", text: countText(p.use, platform) }),
      ],
      "tk-paint-card" + (p.names.length ? "" : " tk-off"),
      onSelect,
    );
  }

  function scaleCard(ctx, kind, s, platform, onSelect) {
    var shape;
    if (kind === "radius")
      shape = ctx.el("div", { class: "tk-radius", style: "border-radius:" + Math.min(s.value, 48) + "px" });
    else if (kind === "spacing")
      shape = ctx.el("div", { class: "tk-spacing" }, [ctx.el("span", { style: "width:" + Math.min(Math.abs(s.value), 200) + "px" })]);
    else shape = ctx.el("div", { class: "tk-border", style: "border-width:" + Math.min(s.value, 12) + "px" });
    return card(
      ctx,
      "token:" + kind + ":" + s.value,
      [
        shape,
        ctx.el("div", { class: "tk-label", text: s.value === 9999 ? "full" : s.value + " pt" }),
        ctx.el("div", { class: "tk-badges" }, [s.onScale ? badge(ctx, "Tailwind scale", "tk-name") : badge(ctx, "off scale", "warn")]),
        ctx.el("div", { class: "tk-meta", text: countText(s.use, platform) }),
      ],
      "tk-scale" + (s.onScale ? "" : " tk-off"),
      onSelect,
    );
  }

  /* ------------------------------------------------------------ the panel */

  var LEVEL_ORDER = ["atoms", "molecules", "organisms", "templates", "other"];

  function divergenceList(ctx, onSelect) {
    var rows = tokens.divergences
      .filter(function (d) {
        return componentsById[d.componentId];
      })
      .sort(function (a, b) {
        var ca = componentsById[a.componentId];
        var cb = componentsById[b.componentId];
        return LEVEL_ORDER.indexOf(ca.level) - LEVEL_ORDER.indexOf(cb.level) || ca.name.localeCompare(cb.name);
      });
    var byLevel = {};
    rows.forEach(function (d) {
      var level = componentsById[d.componentId].level;
      (byLevel[level] = byLevel[level] || []).push(d);
    });
    return LEVEL_ORDER.filter(function (level) {
      return byLevel[level];
    }).map(function (level) {
      return ctx.el("div", { class: "tk-div-level" }, [
        ctx.el("h4", { text: level.charAt(0).toUpperCase() + level.slice(1) + " (" + byLevel[level].length + ")" }),
        ctx.el(
          "div",
          { class: "tk-div-rows" },
          byLevel[level].map(function (d) {
            var component = componentsById[d.componentId];
            var link = ctx.el("a", { href: "#", class: "tk-div-name", text: component.name, title: component.file });
            link.addEventListener("click", function (event) {
              event.preventDefault();
              onSelect(d.componentId);
            });
            var chipsList = [];
            d.colors.forEach(function (id) {
              chipsList.push(tokenChip(ctx, "token:color:" + id, css(id), css(id), onSelect));
            });
            d.textStyles.forEach(function (id) {
              chipsList.push(tokenChip(ctx, "token:text:" + id, null, styleSpec(byId["token:text:" + id].token), onSelect));
            });
            d.paints.forEach(function (id) {
              chipsList.push(tokenChip(ctx, "token:paint:" + id, null, "paint " + id.slice(0, 6), onSelect));
            });
            d.radii.forEach(function (v) {
              chipsList.push(tokenChip(ctx, "token:radius:" + v, null, "radius " + v, onSelect));
            });
            d.spacing.forEach(function (v) {
              chipsList.push(tokenChip(ctx, "token:spacing:" + v, null, "spacing " + v, onSelect));
            });
            return ctx.el("div", { class: "tk-div-row" }, [link, ctx.el("div", { class: "chips" }, chipsList)]);
          }),
        ),
      ]);
    });
  }

  function tokenChip(ctx, id, swatchColor, text, onSelect) {
    var chip = ctx.el("a", { class: "chip", href: "#" }, [
      swatchColor ? ctx.el("span", { class: "swatch", style: "background:" + swatchColor }) : null,
      document.createTextNode(text),
    ]);
    chip.addEventListener("click", function (event) {
      event.preventDefault();
      onSelect(id);
    });
    return chip;
  }

  /* The Tokens panel: { node, size } for the design system canvas. */
  function layout(ctx, platform, onSelect) {
    loadFonts();
    var el = ctx.el;
    var named = tokens.colors.filter(function (c) {
      return c.names.length && total(c.use);
    });
    var unnamed = tokens.colors.filter(function (c) {
      return !c.names.length && total(c.use);
    });
    var codeOnly = tokens.colors.filter(function (c) {
      return !total(c.use);
    });
    var offStyles = tokens.textStyles.filter(function (t) {
      return !t.names.length;
    }).length;
    var fills = tokens.paints.filter(function (p) {
      return p.role === "fill";
    });
    var strokes = tokens.paints.filter(function (p) {
      return p.role === "stroke";
    });

    var groups = [
      el("h2", {}, [
        document.createTextNode("Tokens"),
        el("small", {
          text:
            "what the captures draw, named after the token the code declares for it; orange is off-token. " +
            tokens.colors.length +
            " colours, " +
            tokens.textStyles.length +
            " text styles (" +
            offStyles +
            " off-token), " +
            tokens.paints.length +
            " paints",
        }),
      ]),
      group(ctx, "Fonts", tokens.fonts.length + " embedded files; dimmed: drawn by no capture", tokens.fonts.map(function (f) {
        return fontCard(ctx, f, platform, onSelect);
      })),
      group(ctx, "Text styles", "named after the Text atom's variants; the rest are off-token", tokens.textStyles.map(function (t) {
        return textCard(ctx, t, platform, onSelect);
      })),
      group(ctx, "Colours with a name", named.length + ": a constant, the Tailwind config or Tailwind's palette", named.map(function (c) {
        return colorCard(ctx, c, platform, onSelect, false);
      })),
      group(ctx, "Colours with no name", unnamed.length + ": drawn on device, declared nowhere", unnamed.map(function (c) {
        return colorCard(ctx, c, platform, onSelect, false);
      })),
      group(ctx, "Paints", fills.length + " fills: colour, gradients and textures stacked as drawn", fills.map(function (p) {
        return paintCard(ctx, p, platform, onSelect);
      })),
      strokes.length
        ? group(ctx, "Gradient outlines", String(strokes.length), strokes.map(function (p) {
            return paintCard(ctx, p, platform, onSelect);
          }))
        : null,
      group(ctx, "Radii", tokens.radii.length + " values", tokens.radii.map(function (s) {
        return scaleCard(ctx, "radius", s, platform, onSelect);
      })),
      group(ctx, "Spacing", tokens.spacing.length + " padding, margin and gap values", tokens.spacing.map(function (s) {
        return scaleCard(ctx, "spacing", s, platform, onSelect);
      })),
      group(ctx, "Border widths", String(tokens.borderWidths.length), tokens.borderWidths.map(function (s) {
        return scaleCard(ctx, "border", s, platform, onSelect);
      })),
      tokens.fluid && tokens.fluid.length
        ? group(ctx, "Fluid", tokens.fluid.length + " declared values that follow the viewport, as each captured one resolves them", tokens.fluid.map(function (f) {
            return el("div", { class: "tk-fluid" }, [
              el("code", { text: f.name }),
              document.createTextNode(" "),
              el("code", { class: "muted", text: f.formula }),
              document.createTextNode(" "),
              el("span", {
                text: f.values
                  .map(function (v) {
                    return v.viewport + ": " + v.px + " px";
                  })
                  .join(", "),
              }),
            ]);
          }))
        : null,
      group(ctx, "Colours only in the code", codeOnly.length + ": written in a source file, drawn by no capture", codeOnly.map(function (c) {
        return colorCard(ctx, c, platform, onSelect, true);
      })),
      el("div", { class: "tk-group" }, [
        el("h3", {}, [
          document.createTextNode("Off-token, per component"),
          el("small", { text: tokens.divergences.length + " components draw something no token covers" }),
        ]),
      ].concat(divergenceList(ctx, onSelect))),
    ];
    var node = el("section", { class: "ds-level tk-level", id: "ds-level-tokens" }, groups);
    return { node: node, size: { width: 2400, height: 4000 } };
  }

  /* ------------------------------------------------------- the side panel */

  function useNodes(ctx, use, platform, onSelect) {
    var el = ctx.el;
    var counts = Object.keys(use.count)
      .map(function (p) {
        return ctx.platformNames[p] + ": " + use.count[p];
      })
      .join(", ");
    var components = use.components.filter(function (id) {
      return componentsById[id];
    });
    var nodes = [
      el("p", { text: counts ? "Elements drawing it — " + counts + "." : "No capture draws it." }),
    ];
    if (components.length)
      nodes.push(
        el("h3", { text: "Components (" + components.length + ")" }),
        el(
          "ul",
          { class: "refs" },
          components.map(function (id) {
            var c = componentsById[id];
            var link = el("a", { href: "#", text: c.name, title: c.file });
            link.addEventListener("click", function (event) {
              event.preventDefault();
              onSelect(id);
            });
            return el("li", {}, [link, el("span", { class: "muted", text: " " + c.level })]);
          }),
        ),
      );
    if (use.stories.length)
      nodes.push(
        el("details", {}, [
          el("summary", { text: "Stories (" + use.stories.length + ")" }),
          el(
            "ul",
            { class: "refs" },
            use.stories.map(function (story) {
              return el("li", {}, [el("a", { href: "#/story/" + platform + "/" + story, text: story })]);
            }),
          ),
        ]),
      );
    return nodes;
  }

  function namesNodes(ctx, names) {
    if (!names.length)
      return [ctx.el("p", { class: "muted", text: "Off-token: no constant, config entry or variant declares it." })];
    return [
      ctx.el(
        "ul",
        { class: "refs" },
        names.map(function (n) {
          return ctx.el("li", {}, [
            ctx.el("code", { text: n.name }),
            ctx.el("span", { class: "muted", text: " " + n.source.replace("-", " ") + (n.file ? " · " + n.file : "") }),
          ]);
        }),
      ),
    ];
  }

  function panel(ctx, id, platform, api) {
    var entry = byId[id];
    var el = ctx.el;
    var t = entry.token;
    var title;
    var body = [];
    if (entry.kind === "color") {
      title = css(t.id);
      body.push(
        el("div", { class: "tk-panel-swatch", style: "background:" + css(t.id) }),
        section(ctx, "Names", namesNodes(ctx, t.names)),
        section(ctx, "Written as", [el("div", { class: "chips" }, t.spellings.map(function (s) {
          return el("span", { class: "chip", text: s });
        }))]),
        section(ctx, "Drawn as", [el("p", { text: t.roles.length ? t.roles.join(", ") : "nothing captured" })]),
      );
      if (t.near.length)
        body.push(
          section(ctx, "Near-duplicates", [
            el("div", { class: "chips" }, t.near.map(function (other) {
              return tokenChip(ctx, "token:color:" + other, css(other), css(other) + (colorById[other] && colorById[other].names.length ? " " + colorById[other].names[0].name : ""), api.select);
            })),
          ]),
        );
      if (t.files.length)
        body.push(section(ctx, "Source files writing it (" + t.files.length + ")", [el("ul", { class: "refs" }, t.files.map(function (f) {
          return el("li", {}, [el("code", { text: f })]);
        }))]));
    } else if (entry.kind === "text") {
      title = t.names.length ? t.names.map(function (n) { return n.name; }).join(", ") : "Text style";
      body.push(
        el("div", { class: "tk-panel-text", style: textCss(t), text: t.sample || window.SIGMA_SITE.sampleText }),
        section(ctx, "Style", [el("p", { text: styleSpec(t) }), el("p", { class: "muted", text: t.face ? "Drawn by " + t.face : "No embedded font: the platform's system font draws it." })]),
        section(ctx, "Names", namesNodes(ctx, t.names)),
      );
    } else if (entry.kind === "font") {
      title = t.family + " " + t.weight + (t.italic ? " italic" : "");
      body.push(
        el("div", { class: "tk-panel-text", style: "font-family:'" + fontFamilyOf(t.file) + "';font-size:32px", text: window.SIGMA_SITE.sampleText + " Aa Bb 0123" }),
        section(ctx, "File", [el("code", { text: t.file }), t.registeredAs.length ? el("p", { class: "muted", text: "Also registered as " + t.registeredAs.join(", ") }) : null]),
      );
    } else if (entry.kind === "paint") {
      title = t.names.length ? t.names[0].name : "Paint";
      body.push(
        el("div", { class: "tk-panel-paint" }, [paintSwatch(t, 440, 220)]),
        section(ctx, "Layers, top first", [el("ul", { class: "refs" }, t.layers.slice().reverse().map(function (layer) {
          return el("li", { text: layerLabel(layer) });
        }))]),
        section(ctx, "Names", namesNodes(ctx, t.names)),
        section(ctx, "Drawn at", [el("p", { text: Math.round(t.box.width * 100) / 100 + " × " + Math.round(t.box.height * 100) / 100 + " pt (first seen)" })]),
      );
    } else {
      title = (entry.kind === "radius" ? "Radius " : entry.kind === "spacing" ? "Spacing " : "Border width ") + t.value;
      body.push(section(ctx, "Scale", [el("p", { text: t.onScale ? "On Tailwind's scale at a " + window.SIGMA_SITE.rem + " pt rem." : "Off Tailwind's scale: no class draws it." })]));
    }
    body.push(section(ctx, "Where it is drawn", useNodes(ctx, t.use, platform, api.select)));
    var off = entry.kind === "radius" || entry.kind === "spacing" || entry.kind === "border" ? !t.onScale : entry.kind !== "font" && !t.names.length;
    return [KIT.panelHead(ctx, title, [badge(ctx, entry.kind === "text" ? "text style" : entry.kind), off ? badge(ctx, "off-token", "warn") : null], api.close)].concat(body);
  }

  /* The off-token values one component draws, for its side panel. */
  function offTokenNodes(ctx, componentId, onSelect) {
    var d = tokens.divergences.filter(function (x) {
      return x.componentId === componentId;
    })[0];
    if (!d) return [ctx.el("p", { class: "muted", text: "Everything it draws is a token." })];
    var chipsList = [];
    d.colors.forEach(function (id) {
      chipsList.push(tokenChip(ctx, "token:color:" + id, css(id), css(id), onSelect));
    });
    d.textStyles.forEach(function (id) {
      chipsList.push(tokenChip(ctx, "token:text:" + id, null, styleSpec(byId["token:text:" + id].token), onSelect));
    });
    d.paints.forEach(function (id) {
      chipsList.push(tokenChip(ctx, "token:paint:" + id, null, "paint " + id.slice(0, 6), onSelect));
    });
    d.radii.forEach(function (v) {
      chipsList.push(tokenChip(ctx, "token:radius:" + v, null, "radius " + v, onSelect));
    });
    d.spacing.forEach(function (v) {
      chipsList.push(tokenChip(ctx, "token:spacing:" + v, null, "spacing " + v, onSelect));
    });
    return [ctx.el("div", { class: "chips" }, chipsList)];
  }

  window.CANVAS_TOKENS = {
    layout: layout,
    has: function (id) {
      return !!byId[id];
    },
    panel: panel,
    searchText: searchText,
    offTokenNodes: offTokenNodes,
  };
})();

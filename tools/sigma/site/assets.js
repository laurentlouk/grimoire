/*
 * Sigma: the assets, as one pannable and zoomable canvas.
 *
 * Reads window.CANVAS_CATALOG (`assets`, `components`). One section per folder
 * of the asset bucket (levels, trophies, boosters, coin); in it one dashed
 * frame per art, the full size and its small twin together, each image loaded
 * from the asset CDN itself. What the code builds that the bucket lacks is
 * flagged `missing`, what the bucket holds that nothing builds `unused`. Plain
 * script, runs from file://. Called by site.js with its helpers (ctx).
 */
(function () {
  "use strict";

  var KIT = window.CANVAS_KIT;
  var catalog = window.CANVAS_CATALOG;
  var assets = catalog.assets;
  var section = KIT.section;
  var badge = KIT.badge;

  /* The folders in the order the project's build config gives (site.assetFolders), each with its heading; any other folder follows by name. */
  var FOLDERS = (window.SIGMA_SITE.assetFolders || []).map(function (f) {
    return [f.folder, f.label];
  });
  var FOLDER_LABELS = {};
  FOLDERS.forEach(function (folder) {
    FOLDER_LABELS[folder[0]] = folder[1];
  });
  /* What the images are drawn at, in CSS px wide: the small twin half of the full art. */
  var SHOWN_WIDTH = { full: 220, small: 110 };
  var WORLD_WIDTH = 2400;
  var MISSING_HEIGHT = 120;

  var byComponent = {};
  catalog.components.forEach(function (c) {
    byComponent[c.id] = c;
  });
  var byBuilder = {};
  var arts = {};
  var searchText = {};
  if (assets) {
    assets.builders.forEach(function (b) {
      byBuilder[b.id] = b;
    });
    assets.assets.forEach(function (asset) {
      var id = asset.folder + "/" + asset.name;
      (arts[id] = arts[id] || { id: id, folder: asset.folder, name: asset.name, variants: [] }).variants.push(asset);
    });
    Object.keys(arts).forEach(function (id) {
      var art = arts[id];
      art.variants.sort(function (a, b) {
        return a.variant === b.variant ? 0 : a.variant === "full" ? -1 : 1;
      });
      searchText[id] = [id, art.folder, FOLDER_LABELS[art.folder] || ""]
        .concat(
          art.variants.map(function (v) {
            return v.key + " " + v.status + " " + v.storyIds.join(" ") + " " + v.builtBy
              .map(function (b) {
                return byBuilder[b] ? byBuilder[b].symbol + " " + byBuilder[b].file : b;
              })
              .join(" ") + " " + v.componentIds
              .map(function (c) {
                return byComponent[c] ? byComponent[c].name : "";
              })
              .join(" ");
          }),
        )
        .join(" ")
        .toLowerCase();
    });
  }

  function hashFor(focus, panel) {
    return KIT.hashFor("assets", focus, panel);
  }

  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }

  function kb(bytes) {
    return bytes >= 1048576
      ? (bytes / 1048576).toFixed(1) + " MB"
      : (bytes / 1024).toFixed(1) + " KB";
  }

  function sizeText(asset) {
    var o = asset.object;
    return o && o.width !== null && o.height !== null ? o.width + "×" + o.height : "";
  }

  /* The folders that hold assets, in display order. */
  function folders() {
    var present = {};
    Object.keys(arts).forEach(function (id) {
      present[arts[id].folder] = true;
    });
    var known = FOLDERS.map(function (f) {
      return f[0];
    }).filter(function (f) {
      return present[f];
    });
    var others = Object.keys(present)
      .filter(function (f) {
        return !FOLDER_LABELS[f];
      })
      .sort();
    return known.concat(others);
  }

  function artsOf(folder) {
    return Object.keys(arts)
      .filter(function (id) {
        return arts[id].folder === folder;
      })
      .map(function (id) {
        return arts[id];
      });
  }

  /* ---------------------------------------------------------- the panel */

  function storyLink(ctx, id) {
    var story = window.CANVAS_STORIES.stories[id];
    var platform = null;
    if (story) {
      var order = [ctx.prefs.canvasMode].concat(ctx.platforms());
      order.forEach(function (p) {
        if (!platform && story.tiles[p] && story.tiles[p].status === "captured") platform = p;
      });
    }
    return platform
      ? ctx.el("a", { href: "#/story/" + platform + "/" + id, text: id })
      : ctx.el("span", { text: id });
  }

  function variantDetail(ctx, asset) {
    var el = ctx.el;
    var o = asset.object;
    var rows = [
      el("span", { class: "k", text: "URL" }),
      el("code", { text: asset.url }),
      el("span", { class: "k", text: "Key" }),
      el("code", { text: asset.key }),
    ];
    if (o) {
      rows.push(el("span", { class: "k", text: "Size" }), el("code", { text: kb(o.size) }));
      if (o.width !== null && o.height !== null)
        rows.push(el("span", { class: "k", text: "Dimensions" }), el("code", { text: o.width + " × " + o.height + " px" }));
      rows.push(el("span", { class: "k", text: "Modified" }), el("code", { text: o.lastModified.slice(0, 10) }));
    }
    var nodes = [];
    if (!asset.inBucket)
      nodes.push(el("p", { class: "lead", text: "Not in the bucket: the code builds this address, and the bucket has no such file." }));
    else if (asset.status === "unused")
      nodes.push(el("p", { class: "lead", text: "Unused: no code builds this address." }));
    nodes.push(el("div", { class: "kv" }, rows));
    return nodes;
  }

  function panelNodes(ctx, id, platform, api) {
    var el = ctx.el;
    var art = arts[id];
    var variants = art.variants;
    var flagged = function (status) {
      return variants.some(function (v) {
        return v.status === status;
      });
    };
    var head = KIT.panelHead(
      ctx,
      art.name,
      [
        badge(ctx, FOLDER_LABELS[art.folder] || art.folder),
        flagged("missing") ? badge(ctx, "missing", "warn") : null,
        flagged("unused") ? badge(ctx, "unused", "warn") : null,
      ],
      api.close,
    );

    var files = variants.map(function (v) {
      return section(ctx, (v.variant === "full" ? "Full size" : "Small") + (sizeText(v) ? " · " + sizeText(v) : ""), variantDetail(ctx, v));
    });

    var builderIds = [];
    var componentIds = [];
    var storyIds = [];
    var files2 = [];
    variants.forEach(function (v) {
      v.builtBy.forEach(function (b) {
        if (builderIds.indexOf(b) === -1) builderIds.push(b);
      });
      v.componentIds.forEach(function (c) {
        if (componentIds.indexOf(c) === -1) componentIds.push(c);
      });
      v.storyIds.forEach(function (s) {
        if (storyIds.indexOf(s) === -1) storyIds.push(s);
      });
    });
    builderIds.forEach(function (b) {
      (byBuilder[b].calledFrom || []).forEach(function (f) {
        if (files2.indexOf(f) === -1) files2.push(f);
      });
    });

    var out = [head].concat(files);
    if (builderIds.length)
      out.push(
        section(ctx, "Built by", [
          el(
            "ul",
            { class: "refs builders" },
            builderIds.map(function (b) {
              var builder = byBuilder[b];
              return el("li", {}, [
                el("code", { text: builder.symbol }),
                document.createTextNode(" "),
                el("code", { text: builder.file + ":" + builder.line }),
                el("span", {
                  class: "muted",
                  text: " keys from " + (builder.keys === "code" ? "the code" : "the backend catalog"),
                }),
              ]);
            }),
          ),
        ]),
      );
    if (files2.length)
      out.push(
        section(ctx, "Files that import the builder (" + files2.length + ")", [
          el(
            "ul",
            { class: "refs" },
            files2.map(function (f) {
              return el("li", {}, [el("code", { text: f })]);
            }),
          ),
        ]),
      );
    out.push(
      section(ctx, "Components around the builder (" + componentIds.length + ")", [
        componentIds.length
          ? el(
              "ul",
              { class: "refs asset-components" },
              componentIds.map(function (c) {
                var component = byComponent[c];
                return el("li", {}, [
                  component
                    ? el("a", {
                        href: "#/design-system?focus=" + encodeURIComponent(c) + "&panel=1",
                        text: component.name,
                        title: component.file,
                      })
                    : el("code", { text: c }),
                  component ? el("span", { class: "muted", text: " " + component.level }) : null,
                ]);
              }),
            )
          : el("p", { class: "muted", text: "No component sits around a builder of this address." }),
      ]),
    );
    out.push(
      section(ctx, "Stories that showed it (" + storyIds.length + ")", [
        storyIds.length
          ? el(
              "ul",
              { class: "refs asset-stories" },
              storyIds.map(function (s) {
                return el("li", {}, [storyLink(ctx, s)]);
              }),
            )
          : el("p", { class: "muted", text: "No story showed it in the capture." }),
      ]),
    );
    return out;
  }

  /* --------------------------------------------------------------- canvas */

  function variantNode(ctx, asset, lazy) {
    var el = ctx.el;
    var flag =
      asset.status === "referenced" ? null : badge(ctx, asset.status, "warn");
    var body;
    if (asset.inBucket) {
      var width = SHOWN_WIDTH[asset.variant];
      var o = asset.object;
      var height = o && o.width && o.height ? Math.round((width * o.height) / o.width) : width;
      var img = el("img", {
        alt: asset.key,
        class: "asset-img",
        width: String(width),
        height: String(height),
        style: "width:" + width + "px;height:" + height + "px",
      });
      lazy(img, asset.url);
      body = img;
    } else {
      body = el("div", {
        class: "variant-missing",
        style: "width:" + SHOWN_WIDTH[asset.variant] + "px;min-height:" + MISSING_HEIGHT + "px",
        text: "Not in the bucket: " + asset.key,
      });
    }
    return el("div", { class: "variant" }, [
      el("div", { class: "variant-label", text: asset.variant + (sizeText(asset) ? " · " + sizeText(asset) : "") }),
      body,
      flag,
    ]);
  }

  function frameNode(ctx, art, lazy, onSelect) {
    var el = ctx.el;
    var title = el("a", {
      class: "frame-title",
      href: hashFor(art.id, true),
      text: art.name,
      title: art.variants[0].key,
    });
    title.addEventListener("click", function (event) {
      event.preventDefault();
      onSelect(art.id);
    });
    return el("div", { class: "ds-frame asset-frame", "data-id": art.id }, [
      title,
      el(
        "div",
        { class: "asset-variants" },
        art.variants.map(function (v) {
          return variantNode(ctx, v, lazy);
        }),
      ),
    ]);
  }

  function sectionNode(ctx, folder, lazy, onSelect) {
    var el = ctx.el;
    var members = artsOf(folder);
    var files = [];
    members.forEach(function (art) {
      files = files.concat(art.variants);
    });
    var unused = files.filter(function (a) {
      return a.status === "unused";
    }).length;
    var missing = files.filter(function (a) {
      return a.status === "missing";
    }).length;
    var counts = plural(files.length, "asset");
    if (unused) counts += ", " + unused + " unused";
    if (missing) counts += ", " + missing + " missing";
    return el("section", { class: "ds-level asset-level", id: "asset-level-" + folder }, [
      el("h2", {}, [
        document.createTextNode(FOLDER_LABELS[folder] || folder),
        el("small", { text: counts }),
      ]),
      el(
        "div",
        { class: "asset-grid" },
        members.map(function (art) {
          return frameNode(ctx, art, lazy, onSelect);
        }),
      ),
    ]);
  }

  function layout(api) {
    api.world.style.width = WORLD_WIDTH + "px";
    if (!assets) {
      api.world.appendChild(
        api.ctx.el("p", {
          class: "asset-empty",
          text: "No asset snapshot: the build config names none (assets.snapshot). List the asset bucket into a snapshot, name it there, then build again.",
        }),
      );
      return [];
    }
    return folders().map(function (folder) {
      var node = sectionNode(api.ctx, folder, api.lazy, api.onSelect);
      api.world.appendChild(node);
      return { label: FOLDER_LABELS[folder] || folder, node: node };
    });
  }

  var view = KIT.create({
    view: "assets",
    platformSwitch: false,
    searchPlaceholder: "Find an asset",
    searchLabel: "Search assets",
    has: function (id) {
      return !!arts[id];
    },
    searchText: searchText,
    hashFor: hashFor,
    layout: layout,
    panel: panelNodes,
  });

  window.CANVAS_ASSETS = { render: view.render, leave: view.leave };
})();

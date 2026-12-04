/* Sigma: the board of all apps. One tab per app, one link per section; the app's own board in a frame. Plain script, runs from file://. */
(function () {
  "use strict";

  var board = window.SIGMA_BOARD;
  var VIEWS = [
    ["screens", "Screens"],
    ["design-system", "Design system"],
    ["assets", "Assets"],
    ["changed", "Changed"],
  ];
  /* An app's sections: Changed only once it was recaptured, "Changed in this PR" once gated against main's baseline. */
  function viewsOf(app) {
    return VIEWS.filter(function (view) {
      return view[0] !== "changed" || app.changed;
    }).map(function (view) {
      return view[0] === "changed" && app.pr ? ["changed", "Changed in this PR"] : view;
    });
  }
  var PLATFORM_NAMES = { ios: "iOS", android: "Android", web: "Web" };

  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      if (key === "text") node.textContent = props[key];
      else if (key === "class") node.className = props[key];
      else node.setAttribute(key, props[key]);
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  /*
   * The app and section the address names; else a PR board opens on the first gated app's
   * "Changed in this PR", and any other on the first app's screens.
   */
  function current() {
    var match = /^#\/([^/]+)\/([a-z-]+)$/.exec(location.hash);
    var name = match ? decodeURIComponent(match[1]) : null;
    var named = board.apps.filter(function (entry) {
      return entry.name === name;
    })[0];
    var gated = board.apps.filter(function (entry) {
      return entry.pr;
    })[0];
    var app = named || gated || board.apps[0];
    var view =
      match && app.name === name && viewsOf(app).some(function (entry) {
        return entry[0] === match[2];
      })
        ? match[2]
        : app.pr
          ? "changed"
          : "screens";
    return { app: app, view: view };
  }

  var apps = el("div", { class: "board-apps", role: "tablist", "aria-label": "Apps" });
  var views = el("nav", { class: "board-views", "aria-label": "Sections" });
  var frame = el("iframe", { title: "Board" });
  document.body.appendChild(
    el("header", { class: "board-bar" }, [el("h1", { text: board.title }), apps, views]),
  );
  document.body.appendChild(frame);

  function render() {
    var at = current();
    apps.textContent = "";
    board.apps.forEach(function (app) {
      var tab = el("button", { role: "tab", type: "button", "aria-selected": String(app === at.app) }, [
        app.name + " ",
        el("small", {
          text: app.platforms
            .map(function (platform) {
              return PLATFORM_NAMES[platform] || platform;
            })
            .join(" · "),
        }),
      ]);
      tab.addEventListener("click", function () {
        location.hash = "#/" + encodeURIComponent(app.name) + "/" + at.view;
      });
      apps.appendChild(tab);
    });
    views.textContent = "";
    viewsOf(at.app).forEach(function (view) {
      var link = el("a", { href: "#/" + encodeURIComponent(at.app.name) + "/" + view[0], text: view[1] });
      if (view[0] === at.view) link.setAttribute("aria-current", "page");
      views.appendChild(link);
    });
    var src = at.app.site + "#/" + at.view;
    if (frame.getAttribute("src") !== src) frame.setAttribute("src", src);
  }

  window.addEventListener("hashchange", render);
  render();
})();

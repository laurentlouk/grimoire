/*
 * Sigma: what the last recapture captured again, before and after.
 *
 * Reads window.SIGMA_CHANGED (the app's `recaptures/latest.json`, written by
 * `sigma recapture`): when, against which git ref, the changed files, and
 * every state their imports reach, with its image before and after. Plain
 * script, runs from file://. Called by site.js with its helpers (ctx).
 */
(function () {
  "use strict";

  var record = window.SIGMA_CHANGED;

  function when(iso) {
    return iso.slice(0, 10) + " " + iso.slice(11, 16) + " UTC";
  }

  function figure(el, caption, image, alt) {
    return el("figure", { class: "changed-shot" }, [
      el("img", { src: "../images/" + image.hash + ".png", alt: alt + " (" + caption.toLowerCase() + ")", loading: "lazy" }),
      el("figcaption", { text: caption }),
    ]);
  }

  function render(ctx) {
    var el = ctx.el;
    ctx.app.textContent = "";
    ctx.setOrigin("#/changed");
    var states = record.states;
    var files = record.files;
    var meta =
      "Recaptured " +
      when(record.at) +
      (record.since ? " · changes since " + record.since : "") +
      " · " +
      states.length +
      (states.length === 1 ? " state" : " states") +
      " reached by " +
      files.length +
      (files.length === 1 ? " file: " : " files: ") +
      files.join(", ");
    var list = el("div", { class: "changed-list" });
    states.forEach(function (state) {
      var label = state.title + " / " + state.name;
      var badge = state.status !== "captured" ? state.status : state.changed ? "changed" : "unchanged";
      var shots = el("div", { class: "changed-shots" });
      if (state.status === "captured") {
        if (state.before) shots.appendChild(figure(el, "Before", state.before, label));
        else shots.appendChild(el("p", { class: "muted", text: "Not captured before." }));
        if (state.after) shots.appendChild(figure(el, "After", state.after, label));
      } else {
        shots.appendChild(el("p", { class: "muted", text: "Not captured again: see the capture's log." }));
      }
      list.appendChild(
        el("article", { class: "changed-state" }, [
          el("header", {}, [
            el("h3", {}, [el("a", { href: "#/story/" + state.platform + "/" + encodeURIComponent(state.id), text: label + " · " + ctx.platformNames[state.platform] })]),
            el("span", { class: "changed-badge " + badge, text: badge }),
          ]),
          el("p", { class: "muted", text: "Reached through " + state.via.join(", ") }),
          shots,
        ]),
      );
    });
    ctx.app.appendChild(
      el("div", { class: "page changed" }, [
        el("header", { class: "bar" }, [el("h1", { text: (window.SIGMA_SITE || {}).title || "Sigma" }), ctx.viewsNav("changed")]),
        el("p", { class: "changed-meta muted", text: meta }),
        list,
      ]),
    );
  }

  window.CANVAS_CHANGED = { render: render, leave: function () {} };
})();

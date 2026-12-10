/*
 * Sigma: what the last recapture captured again, before and after.
 *
 * Reads window.SIGMA_CHANGED (the app's `recaptures/latest.json`, written by
 * `sigma recapture`, or by `sigma gate` against main's baseline): when,
 * against which git ref or baseline, the changed files, and every state their
 * imports reach, with its image before and after: a state new with the change
 * has only an after, one the change removed only a before, and no link, being
 * off the board. A gated PR's view is
 * "Changed in this PR" and names the baseline and its date; the other open
 * PRs (window.SIGMA_OTHERS) are listed with when they were read, and badge the
 * states they reach too. Plain script, runs from file://. Called by site.js
 * with its helpers (ctx).
 */
(function () {
  "use strict";

  var record = window.SIGMA_CHANGED;

  function when(iso) {
    return iso.slice(0, 10) + " " + iso.slice(11, 16) + " UTC";
  }

  /* Where a before picture used to be: main keeps none (spec D1), its canvas draws the state. */
  function noPicture(el, state) {
    return el("p", { class: "muted no-picture", text: "No picture kept: see the app canvas" + (state.canvas ? ", " + state.canvas : "") + "." });
  }

  /* Before as the record has it: its picture, else a pointer to the canvas when it had a tree. */
  function beforeShot(el, state, label) {
    if (state.before) return figure(el, "Before", state.before, label);
    if (state.trees && state.trees.before !== null) return noPicture(el, state);
    return null;
  }

  function figure(el, caption, image, alt) {
    return el("figure", { class: "changed-shot" }, [
      el("img", { src: "../images/" + image.hash + ".png", alt: alt + " (" + caption.toLowerCase() + ")", loading: "lazy" }),
      el("figcaption", { text: caption }),
    ]);
  }

  /* The other open PRs, as gh listed them, and when; what was skipped, and why. */
  function othersNote(el) {
    var others = window.SIGMA_OTHERS;
    if (!others) return null;
    var listed = others.prs.length
      ? others.prs
          .map(function (pr) {
            return "#" + pr.number + " " + pr.title;
          })
          .join(", ")
      : "none reaches this app";
    return el("p", {
      class: "others-note muted",
      text: "Other open PRs, computed " + when(others.at) + ": " + listed + "." + (others.skipped.length ? " " + others.skipped.join(". ") : ""),
    });
  }

  function render(ctx) {
    var el = ctx.el;
    ctx.app.textContent = "";
    ctx.setOrigin("#/changed");
    var states = record.states;
    var files = record.files;
    var baseline = record.baseline;
    var meta =
      (baseline
        ? "Against the baseline " + baseline.ref + " at " + baseline.commit.slice(0, 7) + " (recorded " + when(baseline.at) + ") · captured " + when(record.at)
        : "Recaptured " + when(record.at) + (record.since ? " · changes since " + record.since : "")) +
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
      var gone = state.status === "gone";
      // A record in tree hashes says new by its before tree; an older one by its before picture.
      var isNew = state.trees ? state.trees.before === null : !state.before;
      var badge = gone ? "removed" : state.status !== "captured" ? state.status : isNew ? "new" : state.changed ? "changed" : "unchanged";
      var before = beforeShot(el, state, label);
      var shots = el("div", { class: "changed-shots" });
      if (gone) {
        if (before) shots.appendChild(before);
        shots.appendChild(el("p", { class: "muted", text: "Removed by this change: no longer on the board." }));
      } else if (state.status === "captured") {
        if (before) shots.appendChild(before);
        else shots.appendChild(el("p", { class: "muted", text: "Not captured before." }));
        if (state.after) shots.appendChild(figure(el, "After", state.after, label));
      } else {
        shots.appendChild(el("p", { class: "muted", text: "Not captured again: see the capture's log." }));
      }
      list.appendChild(
        el("article", { class: "changed-state" }, [
          el(
            "header",
            {},
            [
              el("h3", {}, [
                gone
                  ? document.createTextNode(label + " · " + ctx.platformNames[state.platform])
                  : el("a", { href: "#/story/" + state.platform + "/" + encodeURIComponent(state.id), text: label + " · " + ctx.platformNames[state.platform] }),
              ]),
              el("span", { class: "changed-badge " + badge, text: badge }),
            ].concat(window.CANVAS_KIT.alsoChanged(ctx, "state", state.platform + "/" + state.id)),
          ),
          state.via.length ? el("p", { class: "muted", text: "Reached through " + state.via.join(", ") }) : null,
          shots,
        ]),
      );
    });
    ctx.app.appendChild(
      el("div", { class: "page changed" }, [
        el("header", { class: "bar" }, [el("h1", { text: (window.SIGMA_SITE || {}).title || "Sigma" }), ctx.viewsNav("changed")]),
        el("h2", { class: "changed-title", text: baseline ? "Changed in this PR" : "Recaptured" }),
        el("p", { class: "changed-meta muted", text: meta }),
        othersNote(el),
        list,
      ]),
    );
  }

  window.CANVAS_CHANGED = { render: render, leave: function () {} };
})();

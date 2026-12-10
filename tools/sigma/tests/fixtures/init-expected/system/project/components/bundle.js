/* @ds-bundle: {"format":4,"namespace":"Mobile","components":[{"name":"Star"},{"name":"Pill"},{"name":"Text"},{"name":"Orphan"},{"name":"ToggleTabs"},{"name":"Feed"},{"name":"FeedItem"},{"name":"Themed"}]} */
(function () {
  var script = document.currentScript;
  var base = script && script.src ? new URL('../', script.src).href : '../../';
  // Each component's boxes when it is mounted with no frame: its Default story's, else its first's, styles only.
  var frames = {"Pill":[{"s":{"display":"flex","flexDirection":"row","boxSizing":"border-box","paddingLeft":"8px","paddingRight":"8px","backgroundColor":"#ffcc00","borderRadius":"9999px","position":"relative","flexGrow":"1"},"c":[1]}]};
  function h() {
    return window.React.createElement.apply(null, arguments);
  }
  // The children elements an x-import holds: its markup, the whitespace between them left out.
  function content(children) {
    return window.React.Children.toArray(children).filter(function (child) {
      return typeof child !== 'string' || child.trim() !== '';
    });
  }
  // The boxes a frame names, each holding the next children where a number says how many.
  function draw(items, children, at) {
    var drawn = [];
    items.forEach(function (item) {
      if (typeof item === 'number') {
        drawn = drawn.concat(children.slice(at.next, at.next + item));
        at.next += item;
        return;
      }
      var props = { style: Object.assign({}, item.s) };
      if (item.z) props['data-sigma-note'] = item.z;
      if (item.r) props['data-sigma-ref'] = item.r;
      if (item.a) {
        props.style.backgroundImage = 'url("' + base + item.a.src + '")';
        props.style.backgroundSize = item.a.size;
        props.style.backgroundRepeat = item.a.repeat ? 'repeat' : 'no-repeat';
        props.style.backgroundPosition = item.a.repeat ? '0 0' : 'center';
      }
      drawn.push(h.apply(null, ['div', props].concat(draw(item.c || [], children, at))));
    });
    return drawn;
  }
  function component(name) {
    var drawn = function (props) {
      var children = content(props.children);
      var at = { next: 0 };
      var boxes = draw(props.frame || frames[name] || [children.length], children, at);
      // Children past the frame's places (added on the canvas) come after its boxes.
      return h.apply(null, [window.React.Fragment, null].concat(boxes, children.slice(at.next)));
    };
    drawn.displayName = name;
    return drawn;
  }
  window.Mobile = {
    Star: component("Star"),
    Pill: component("Pill"),
    Text: component("Text"),
    Orphan: component("Orphan"),
    ToggleTabs: component("ToggleTabs"),
    Feed: component("Feed"),
    FeedItem: component("FeedItem"),
    Themed: component("Themed")
  };
})();

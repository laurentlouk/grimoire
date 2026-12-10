/* @ds-bundle: {"format":4,"namespace":"Garden","components":[{"name":"Button"}]} */
(function () {
  // Each component's boxes when it is mounted with no frame: its first story's, styles only.
  var frames = {"Button":[{"s":{"display":"flex","flexDirection":"row","alignItems":"center","justifyContent":"center","boxSizing":"border-box","minHeight":"44px","paddingLeft":"16px","paddingRight":"16px","backgroundColor":"#2f5d2a","borderRadius":"22px","position":"relative","flexGrow":"1"},"c":[1]}]};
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
      drawn.push(h.apply(null, ['div', { style: Object.assign({}, item.s) }].concat(draw(item.c || [], children, at))));
    });
    return drawn;
  }
  function component(name) {
    var drawn = function (props) {
      var children = content(props.children);
      var at = { next: 0 };
      var boxes = draw(props.frame || frames[name] || [children.length], children, at);
      return h.apply(null, [window.React.Fragment, null].concat(boxes, children.slice(at.next)));
    };
    drawn.displayName = name;
    return drawn;
  }
  window.Garden = {
    Button: component("Button")
  };
})();

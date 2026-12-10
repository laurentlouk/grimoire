/* @ds-bundle: {"format":4,"namespace":"Mobile","components":[{"name":"Star"},{"name":"Pill"},{"name":"Text"},{"name":"Orphan"},{"name":"ToggleTabs"},{"name":"Feed"},{"name":"FeedItem"},{"name":"Themed"}]} */
(function () {
  // Sigma draws no component in code: a model draws each preview from its brief. A component placed
  // on a canvas renders the elements it is given.
  function component(name) {
    var drawn = function (props) {
      return window.React.createElement.apply(null, [window.React.Fragment, null].concat(window.React.Children.toArray(props.children)));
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

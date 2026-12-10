/* @ds-bundle: {"format":4,"namespace":"Mobile","components":[{"name":"Star"},{"name":"Pill"},{"name":"Text"},{"name":"Orphan"},{"name":"ToggleTabs"},{"name":"Feed"},{"name":"FeedItem"},{"name":"Themed"}]} */
(function () {
  var script = document.currentScript;
  var base = script && script.src ? new URL('../', script.src).href : '../../';
  var data = {"Star":[],"Pill":[["Time",[{"s":{"display":"flex","flexDirection":"row","position":"relative","boxSizing":"border-box","flexShrink":"0","paddingLeft":"8px","paddingRight":"8px","backgroundColor":"#ffcc00","borderRadius":"9999px"},"c":[{"s":{"position":"relative","boxSizing":"border-box","flexShrink":"0","whiteSpace":"pre-wrap","color":"#111111","fontSize":"14px","fontFamily":"'Inter', system-ui, sans-serif","fontWeight":"400"},"x":"18:00 14"}]}]]],"Text":[],"Orphan":[],"ToggleTabs":[],"Feed":[],"FeedItem":[],"Themed":[]};
  function draw(node, key) {
    var h = window.React.createElement;
    var props = { key: key, style: Object.assign({}, node.s) };
    if (node.n) props['data-native'] = node.n;
    if (node.z) props['data-sigma-note'] = node.z;
    if (node.a) {
      props.style.backgroundImage = 'url("' + base + node.a.src + '")';
      props.style.backgroundSize = node.a.size;
      props.style.backgroundRepeat = node.a.repeat ? 'repeat' : 'no-repeat';
      props.style.backgroundPosition = node.a.repeat ? '0 0' : 'center';
    }
    var children = (node.i || []).map(function (image, index) {
      return h('img', { key: 'i' + index, src: image.src, alt: '', style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: image.fit } });
    });
    if (node.x !== undefined) children.push(node.x);
    (node.c || []).forEach(function (child, index) {
      children.push(draw(child, index));
    });
    return h('div', props, children.length === 0 ? undefined : children);
  }
  function component(name) {
    var variants = data[name];
    var drawn = function (props) {
      var found = variants.filter(function (variant) {
        return variant[0] === props.variant;
      })[0] || variants[0];
      var nodes = props.tree ? [props.tree] : found ? found[1] : [];
      return window.React.createElement(window.React.Fragment, null, nodes.map(draw));
    };
    drawn.displayName = name;
    drawn.variants = variants.map(function (variant) {
      return variant[0];
    });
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

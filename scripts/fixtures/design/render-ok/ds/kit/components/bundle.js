/* a design system's bundle, as the canvas installs one: its components on window, drawn with window.React */
(function () {
  function Swatch(props) {
    var h = window.React.createElement;
    return h('div', { className: 'swatch', style: { width: '120px', height: '80px', backgroundColor: props.tone } }, props.children);
  }
  window.Kit = { Swatch: Swatch };
})();

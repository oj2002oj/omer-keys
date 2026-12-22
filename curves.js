// timing curves shared with Omer Captions
(function (root) {
  // timing curves: segments [time, progress, x1, y1, x2, y2]. Overshoot is split into monotonic segments so AE can do it on Position too.
  var IO = [.37, 0, .63, 1], IN = [.333, 0, .667, .333], OUT = [.333, .667, .667, 1];
  function one(a, b, c, d) { return [[1, 1, a, b, c, d]]; }
  function way() { return [].map.call(arguments, function (p) { return [p[0], p[1]].concat(p[2]); }); }
  var EASES = [["auto", "Auto", null], ["linear", "Linear", one(.333, .333, .667, .667)], ["easy", "Easy ease", one(.333, 0, .667, 1)],
    ["sinein", "Sine in", one(.12, 0, .39, 0)], ["sineout", "Sine out", one(.61, 1, .88, 1)], ["quadin", "Quad in", one(.11, 0, .5, 0)], ["quadout", "Quad out", one(.5, 1, .89, 1)], ["quadio", "Quad in-out", one(.45, 0, .55, 1)],
    ["cubicin", "Cubic in", one(.32, 0, .67, 0)], ["cubicout", "Cubic out", one(.33, 1, .68, 1)], ["cubicio", "Cubic in-out", one(.65, 0, .35, 1)],
    ["expoin", "Expo in", one(.7, 0, .84, 0)], ["expoout", "Expo out", one(.16, 1, .3, 1)], ["expoio", "Expo in-out", one(.87, 0, .13, 1)],
    ["circout", "Circ out", one(0, .55, .45, 1)], ["snappy", "Snappy", one(.2, .9, .1, 1)], ["ramp", "Fast-slow-fast", one(.1, .7, .9, .3)],
    ["backin", "Back in", way([.4, -.1, IO], [1, 1, IN])], ["backout", "Back out", way([.6, 1.1, OUT], [1, 1, IO])], ["backio", "Back in-out", way([.2, -.08, IO], [.8, 1.08, IO], [1, 1, IO])],
    ["elastic", "Elastic out", way([.3, 1.25, OUT], [.5, .9, IO], [.7, 1.04, IO], [.85, .985, IO], [1, 1, IO])],
    ["bounce", "Bounce out", way([.36, 1, IN], [.54, .75, OUT], [.72, 1, IN], [.81, .94, OUT], [.9, 1, IN], [.95, .985, OUT], [1, 1, IN])]];
  function easeSegs(id) { var e = EASES.filter(function (x) { return x[0] === id; })[0]; return e ? e[2] : null; }
  // progress at time x (0..1) of a curve, for the panel preview
  function easeAt(segs, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var i = 0, t0 = 0, p0 = 0;
    while (x > segs[i][0]) { t0 = segs[i][0]; p0 = segs[i][1]; i++; }
    var s = segs[i], u = (x - t0) / (s[0] - t0), lo = 0, hi = 1, t = .5;
    for (var k = 0; k < 18; k++) { t = (lo + hi) / 2; if (3 * (1 - t) * (1 - t) * t * s[2] + 3 * (1 - t) * t * t * s[4] + t * t * t < u) lo = t; else hi = t; }
    return p0 + (s[1] - p0) * (3 * (1 - t) * (1 - t) * t * s[3] + 3 * (1 - t) * t * t * s[5] + t * t * t);
  }

  root.CURVES = { list: EASES, at: easeAt };
})(typeof window !== "undefined" ? window : global);

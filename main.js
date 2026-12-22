(function () {
  var $ = function (id) { return document.getElementById(id); };
  var cep = window.__adobe_cep__;
  function host(script, done) { if (cep) cep.evalScript(script, done); else done("ERR:Open this panel inside After Effects"); }
  function say(msg, err) { $("status").textContent = msg; $("status").className = err ? "err" : ""; }
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function copy(s) { return s.map(function (a) { return a.slice(); }); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function r3(v) { return Math.round(v * 1000) / 1000; }

  // segs = [[time, progress, x1, y1, x2, y2]...]: each segment has its own two handles
  var segs = load("ok.curve", null) || [[1, 1, .65, 0, .35, 1]];
  var sel = null, drag = null, applying = false, again = null, liveTimer = 0;
  var mode = "ease", which = -1, data = null, sig = null, lsig = null, last = load("ok.last", null);
  var pts = load("ok.ramp", null) || [[0, 100], [1, 100]], psel = null, TOP = 400;
  var cv = $("graph"), ctx = cv.getContext("2d");
  var LOW = -.45, HIGH = 1.45, PAD = 16;

  function start(i) { return i ? [segs[i - 1][0], segs[i - 1][1]] : [0, 0]; }
  function X(t) { return PAD + t * (cv.width - PAD * 2); }
  function Y(p) { return PAD + (HIGH - p) / (HIGH - LOW) * (cv.height - PAD * 2); }
  // position of handle h (1 or 2) of segment i in graph units
  function handle(i, h) {
    var a = start(i), s = segs[i];
    return [a[0] + (s[0] - a[0]) * s[h * 2], a[1] + (s[1] - a[1]) * s[h * 2 + 1]];
  }
  function line(x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  function disc(x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function SY(v) { return cv.height - PAD - v / TOP * (cv.height - PAD * 2); }
  // average speed of the ramp: with "keep length" the real speed of a point is its value / average
  function average() {
    var a = 0, i;
    for (i = 1; i < pts.length; i++) a += (pts[i][1] + pts[i - 1][1]) / 2 * (pts[i][0] - pts[i - 1][0]);
    return a;
  }
  function real(v) { return $("keep").checked ? Math.round(v / (average() || 1) * 100) : Math.round(v); }
  function drawRamp(w, h) {
    ctx.lineWidth = 1; ctx.strokeStyle = css("--line"); ctx.fillStyle = css("--mut"); ctx.font = "10px Tahoma"; ctx.textAlign = "left";
    [0, 100, 200, 300, 400].forEach(function (v) { line(X(0), SY(v), X(1), SY(v)); ctx.fillText(v, 2, SY(v) - 2); });
    if ($("keep").checked) { ctx.strokeStyle = css("--mut"); ctx.setLineDash([4, 4]); line(X(0), SY(average()), X(1), SY(average())); ctx.setLineDash([]); }
    ctx.beginPath();
    pts.forEach(function (p, i) { ctx[i ? "lineTo" : "moveTo"](X(p[0]), SY(p[1])); });
    ctx.lineWidth = 3; ctx.strokeStyle = gradient(); ctx.stroke();
    ctx.lineTo(X(1), SY(0)); ctx.lineTo(X(0), SY(0));
    ctx.globalAlpha = .15; ctx.fillStyle = css("--a"); ctx.fill(); ctx.globalAlpha = 1;
    ctx.textAlign = "center"; ctx.font = "11px Tahoma";
    pts.forEach(function (p, i) {
      disc(X(p[0]), SY(p[1]), psel === i ? 8 : 6, css("--text"));
      ctx.fillStyle = css("--text"); ctx.fillText(real(p[1]) + "%", Math.max(18, Math.min(w - 18, X(p[0]))), Math.max(11, SY(p[1]) - 12));
    });
  }
  function gradient() {
    var g = ctx.createLinearGradient(X(0), 0, X(1), 0);
    g.addColorStop(0, css("--a") || "#7c5cff"); g.addColorStop(1, css("--a2") || "#2fd3ff");
    return g;
  }
  function draw() {
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    ctx.clearRect(0, 0, w, h);
    if (mode === "ramp") return drawRamp(w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = css("--line");
    for (var g = 0; g <= 4; g++) { line(X(g / 4), Y(1), X(g / 4), Y(0)); line(X(0), Y(g / 4), X(1), Y(g / 4)); }
    ctx.strokeStyle = css("--mut");
    line(X(0), Y(0), X(1), Y(1));
    // speed (slope of the curve), scaled to its own peak
    var n = 200, v = [], sp = [], peak = 0, i;
    for (i = 0; i <= n; i++) v.push(CURVES.at(segs, i / n));
    for (i = 0; i < n; i++) { sp.push(Math.abs(v[i + 1] - v[i])); peak = Math.max(peak, sp[i]); }
    ctx.fillStyle = css("--a2") || "#2fd3ff"; ctx.globalAlpha = .13;
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    for (i = 0; i < n; i++) ctx.lineTo(X((i + .5) / n), Y(peak ? sp[i] / peak * .8 : 0));
    ctx.lineTo(X(1), Y(0)); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = gradient(); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    segs.forEach(function (s, k) {
      var a = handle(k, 1), b = handle(k, 2);
      ctx.bezierCurveTo(X(a[0]), Y(a[1]), X(b[0]), Y(b[1]), X(s[0]), Y(s[1]));
    });
    ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = "#8b90a5";
    segs.forEach(function (s, k) {
      var a = start(k), h1 = handle(k, 1), h2 = handle(k, 2);
      line(X(a[0]), Y(a[1]), X(h1[0]), Y(h1[1])); line(X(s[0]), Y(s[1]), X(h2[0]), Y(h2[1]));
      [1, 2].forEach(function (j) { var p = j === 1 ? h1 : h2; disc(X(p[0]), Y(p[1]), sel && sel.i === k && sel.h === j ? 9 : 7, css("--text")); });
    });
    disc(X(0), Y(0), 5, css("--a"));
    segs.forEach(function (s, k) { disc(X(s[0]), Y(s[1]), sel && sel.i === k && sel.h === 0 ? 8 : 5, k === segs.length - 1 ? css("--a2") : "#ffb300"); });
  }

  function text() {
    if (document.activeElement !== $("bez")) $("bez").value = segs.length === 1 ? segs[0].slice(2).map(r3).join(", ") : segs.length + " segments";
    if (document.activeElement !== $("speeds")) $("speeds").value = pts.map(function (p) { return Math.round(p[1]); }).join(", ");
  }
  // redraw; when the change is the user's, push it to AE right away
  function changed(apply) {
    if (mode === "ease") save("ok.curve", segs);
    else save("ok.ramp", pts);
    text(); draw();
    if (!apply || !data) return;
    if (mode === "ease" ? !data.spans : !data.ramp) return; // a first ramp is applied by a preset or the button
    clearTimeout(liveTimer);
    liveTimer = setTimeout(mode === "ease" ? applyEase : applyRamp, 150);
  }
  function send(call, done) {
    if (applying) { again = [call, done]; return; }
    applying = true;
    host(call, function (r) {
      applying = false;
      if (r.indexOf("OK:") === 0) done(r.slice(3)); else say(r.replace("ERR:", ""), true);
      if (again) { var next = again; again = null; send(next[0], next[1]); }
    });
  }
  function pack(v) { return '"' + encodeURIComponent(JSON.stringify(v)) + '"'; }
  function applyEase() {
    send("OKEYS.apply(" + pack({ segs: segs, which: which }) + ")", function (r) {
      var p = r.split("|");
      say("Applied to " + p[0] + " keyframe pair(s)." + (+p[1] ? " " + p[1] + " can't take this curve." : ""), !+p[0]);
    });
  }
  function applyRamp() {
    send("OKEYS.ramp(" + pack({ pts: pts, keep: $("keep").checked, blend: $("blend").checked }) + ")", function (n) { say("Speed ramp on " + n + " layer(s)."); });
  }

  function mouse(e) {
    var b = cv.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    return { px: px, py: py, t: (px - PAD) / (cv.width - PAD * 2), p: HIGH - (py - PAD) / (cv.height - PAD * 2) * (HIGH - LOW) };
  }
  // nearest handle (h = 1, 2) or point (h = 0; the last point is fixed at the end)
  function hit(m) {
    var best = null, dist = 14;
    function test(x, y, i, h) { var d = Math.sqrt(Math.pow(x - m.px, 2) + Math.pow(y - m.py, 2)); if (d < dist) { dist = d; best = { i: i, h: h }; } }
    if (mode === "ramp") pts.forEach(function (p, i) { test(X(p[0]), SY(p[1]), i, 0); });
    else segs.forEach(function (s, i) {
      var a = handle(i, 1), b = handle(i, 2);
      test(X(a[0]), Y(a[1]), i, 1); test(X(b[0]), Y(b[1]), i, 2); if (i < segs.length - 1) test(X(s[0]), Y(s[1]), i, 0);
    });
    return best;
  }
  function speedAt(py) { return clamp((cv.height - PAD - py) / (cv.height - PAD * 2) * TOP, 0, TOP); }
  function move(d, t, p) {
    if (mode === "ramp") {
      var q = pts[d.i];
      if (d.i > 0 && d.i < pts.length - 1) q[0] = clamp(t, pts[d.i - 1][0] + .03, pts[d.i + 1][0] - .03);
      q[1] = clamp(p, 0, TOP);
      return;
    }
    var s = segs[d.i], a = start(d.i);
    if (d.h === 0) {
      s[0] = clamp(t, a[0] + .03, segs[d.i + 1][0] - .03);
      s[1] = clamp(p, LOW, HIGH);
      return;
    }
    var h = d.h, dp = s[1] - a[1];
    s[h * 2] = clamp((t - a[0]) / (s[0] - a[0]), 0, 1);
    if (Math.abs(dp) > .005) s[h * 2 + 1] = clamp((clamp(p, LOW, HIGH) - a[1]) / dp, -2, 3);
  }
  var moved = false;
  cv.onpointerdown = function (e) {
    var m = mouse(e);
    drag = sel = hit(m);
    if (mode === "ramp") psel = drag ? drag.i : null;
    moved = false;
    if (drag) cv.setPointerCapture(e.pointerId);
    cv.focus();
    draw();
  };
  cv.onpointermove = function (e) {
    var m = mouse(e);
    if (!drag) { cv.style.cursor = hit(m) ? "grab" : "default"; return; }
    var v = mode === "ramp" ? speedAt(m.py) : m.p;
    if (e.shiftKey) { m.t = Math.round(m.t * 20) / 20; v = mode === "ramp" ? Math.round(v / 25) * 25 : Math.round(v * 20) / 20; }
    move(drag, m.t, v); moved = true;
    changed(false);
  };
  cv.onpointerup = cv.onpointercancel = function () { if (drag && moved) changed(true); drag = null; moved = false; };
  cv.ondblclick = function (e) {
    var m = mouse(e), h = hit(m), i = 0;
    if (mode === "ramp") {
      if (h && h.i > 0 && h.i < pts.length - 1) pts.splice(h.i, 1);
      else if (!h && m.t > .03 && m.t < .97) {
        while (m.t > pts[i][0]) i++;
        if (m.t - pts[i - 1][0] < .03 || pts[i][0] - m.t < .03) return;
        pts.splice(i, 0, [m.t, speedAt(m.py)]);
      } else return;
      psel = null;
    } else if (h && h.h === 0) segs.splice(h.i, 1); // remove the point, its two segments become one
    else if (!h && m.t > .03 && m.t < .97) {
      while (m.t > segs[i][0]) i++;
      var a = start(i), end = segs[i];
      if (m.t - a[0] < .03 || end[0] - m.t < .03) return;
      var p = clamp(m.p, LOW, HIGH);
      segs.splice(i, 1, [m.t, p, .333, 0, .667, 1], [end[0], end[1], .333, 0, .667, 1]);
    } else return;
    sel = null;
    changed(true);
  };
  cv.onkeydown = function (e) {
    var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!k || !sel) return;
    e.preventDefault();
    var step = e.shiftKey ? .05 : .01;
    if (mode === "ramp") move(sel, pts[sel.i][0] + k[0] * step, pts[sel.i][1] + k[1] * step * 100);
    else {
      var pos = sel.h ? handle(sel.i, sel.h) : segs[sel.i];
      move(sel, pos[0] + k[0] * step, pos[1] + k[1] * step);
    }
    changed(true);
  };

  $("bez").onchange = function () {
    var v = (this.value.match(/-?\d*\.?\d+/g) || []).map(Number);
    if (v.length !== 4) { this.blur(); text(); return say("Type 4 numbers, like 0.65, 0, 0.35, 1", true); }
    segs = [[1, 1, clamp(v[0], 0, 1), v[1], clamp(v[2], 0, 1), v[3]]];
    sel = null; this.blur(); changed(true);
  };
  $("flip").onclick = function () {
    var out = [], i;
    for (i = segs.length - 1; i >= 0; i--) {
      var a = start(i), s = segs[i];
      out.push([1 - a[0], 1 - a[1], 1 - s[4], 1 - s[5], 1 - s[2], 1 - s[3]]);
    }
    segs = out; sel = null; changed(true);
  };
  $("copy").onclick = function () { last = copy(segs); save("ok.last", last); say("Curve copied. Select other keyframes and press Paste."); };
  $("paste").onclick = function () { if (!last) return say("Copy a curve first.", true); segs = copy(last); sel = null; changed(true); };
  $("smooth").onclick = function () { send("OKEYS.smooth()", function (n) { say("Smooth through " + n + " key(s)."); sig = null; }); };
  $("speeds").onchange = function () {
    var v = (this.value.match(/\d+\.?\d*/g) || []).map(Number);
    this.blur();
    if (v.length !== pts.length) { text(); return say("Type " + pts.length + " numbers, one for each point.", true); }
    pts.forEach(function (p, i) { p[1] = clamp(v[i], 0, TOP); });
    changed(true);
  };
  $("keep").onchange = $("blend").onchange = function () { changed(true); };
  $("rampApply").onclick = applyRamp;
  $("rampReset").onclick = function () { send("OKEYS.rampReset()", function (n) { say("Ramp removed from " + n + " layer(s)."); lsig = null; }); };

  var RAMPS = [
    ["Fast slow fast", [[0, 250], [.3, 250], [.42, 40], [.62, 40], [.74, 250], [1, 250]]],
    ["Slow fast slow", [[0, 40], [.3, 40], [.42, 260], [.62, 260], [.74, 40], [1, 40]]],
    ["Speed up", [[0, 40], [1, 220]]], ["Slow down", [[0, 220], [1, 40]]],
    ["Hit", [[0, 100], [.38, 100], [.48, 380], [.56, 30], [.76, 30], [.86, 100], [1, 100]]],
    ["Freeze", [[0, 140], [.36, 140], [.44, 0], [.6, 0], [.68, 140], [1, 140]]],
    ["Double", [[0, 250], [.18, 40], [.34, 40], [.5, 250], [.66, 40], [.82, 40], [1, 250]]],
    ["Normal", [[0, 100], [1, 100]]]];
  RAMPS.forEach(function (r) {
    var b = document.createElement("button");
    var d = r[1].map(function (p, i) { return (i ? "L" : "M") + (2 + p[0] * 40) + " " + (30 - p[1] / TOP * 28).toFixed(1); }).join("");
    b.innerHTML = '<svg class="curve" viewBox="0 0 44 34"><path d="' + d + '"/></svg>';
    b.appendChild(document.createTextNode(r[0]));
    b.onclick = function () { pts = copy(r[1]); psel = sel = null; changed(false); if (data && data.layers) applyRamp(); };
    $("ramps").appendChild(b);
  });

  function icon(s) {
    var d = "";
    for (var i = 0; i <= 40; i++) d += (i ? "L" : "M") + (i + 2) + " " + (27 - CURVES.at(s, i / 40) * 20).toFixed(1);
    return '<svg class="curve" viewBox="0 0 44 34"><path d="' + d + '"/></svg>';
  }
  function tile(name, s) {
    var b = document.createElement("button");
    b.innerHTML = icon(s);
    b.appendChild(document.createTextNode(name));
    b.onclick = function () { segs = copy(s); sel = null; changed(true); };
    return b;
  }
  $("presets").className = "grid ease";
  CURVES.list.forEach(function (c) { if (c[2]) $("presets").appendChild(tile(c[1], c[2])); });

  var mine = load("ok.mine", {});
  function drawMine() {
    var box = $("mine");
    box.textContent = "";
    Object.keys(mine).forEach(function (name) {
      var wrap = document.createElement("span"), x = document.createElement("button"), armed = 0;
      wrap.className = "mystyle";
      x.textContent = "×"; x.className = "x"; x.title = "Delete";
      x.onclick = function () {
        if (armed) { delete mine[name]; save("ok.mine", mine); return drawMine(); }
        x.textContent = "Delete?";
        armed = setTimeout(function () { x.textContent = "×"; armed = 0; }, 2500);
      };
      var t = tile(name, mine[name]); t.dataset.raw = ""; wrap.appendChild(t); wrap.appendChild(x); box.appendChild(wrap);
    });
  }
  $("saveCurve").onclick = function () {
    var name = $("name").value.replace(/^\s+|\s+$/g, "");
    if (!name) return say("Type a name for the curve first.", true);
    mine[name] = copy(segs); save("ok.mine", mine); $("name").value = ""; drawMine();
  };

  // chips: change all pairs together, or one of them
  function drawPairs() {
    var box = $("pairs"), n = mode === "ease" && data ? data.curves.length : 0;
    box.textContent = "";
    $("smooth").hidden = n < 2;
    if (n < 2) return;
    [-1].concat(data.curves.map(function (c, i) { return i; })).forEach(function (i) {
      var b = document.createElement("button");
      b.textContent = i < 0 ? "All" : (i + 1) + " → " + (i + 2);
      b.className = i === which ? "primary" : "";
      b.onclick = function () { which = i; loadCurve(); drawPairs(); };
      box.appendChild(b);
    });
  }
  function loadCurve() {
    var c = data && data.curves[Math.max(0, which)];
    if (!c) return;
    segs = copy(c); sel = null;
    save("ok.curve", segs); text(); draw();
  }
  function status() {
    var t;
    if (mode === "ramp") t = data && data.layers ? data.layers + " layer(s) · " + data.layer : "Select a video layer.";
    else t = data && data.spans ? data.spans + " pair(s) · " + data.frames[Math.max(0, which)] + " frames · " + data.names : "Select 2 or more keyframes in the timeline.";
    if ($("info").dataset.t !== t) { $("info").textContent = t; $("info").dataset.t = t; }
  }
  // watch the timeline selection: a new selection loads its curve (or ramp) into the graph
  function poll() {
    if (drag || applying) return;
    host("OKEYS.info()", function (r) {
      if (r.indexOf("OK:") !== 0) { data = null; $("info").textContent = r.replace("ERR:", ""); $("info").dataset.t = ""; return; }
      if (drag || applying) return;
      try { data = eval("(" + r.slice(3) + ")"); } catch (e) { return; }
      if (data.sig !== sig) {
        sig = data.sig; which = -1; drawPairs(); loadCurve();
      }
      if (data.lsig !== lsig) {
        lsig = data.lsig;
        if (data.ramp) { pts = data.ramp.pts; $("keep").checked = !!data.ramp.keep; psel = null; text(); draw(); }
      }
      status();
    });
  }
  setInterval(poll, 700);
  Array.prototype.forEach.call($("tab").children, function (b) {
    b.onclick = function () {
      mode = b.dataset.v; save("ok.tab", mode); sel = null;
      Array.prototype.forEach.call($("tab").children, function (x) { x.className = x === b ? "on" : ""; });
      $("easePage").hidden = mode !== "ease"; $("rampPage").hidden = mode !== "ramp"; $("toolsPage").hidden = mode !== "tools";
      $("graph").style.display = $("info").style.display = mode === "tools" ? "none" : "";
      $("rampApply").hidden = $("rampReset").hidden = mode !== "ramp";
      $("ball").style.display = mode === "ease" ? "" : "none";
      say(""); drawPairs(); status(); text(); draw();
    };
  });

  function tool(call, what) { send("OKEYS." + call, function (n) { say(what.replace("#", n)); sig = null; }); }
  Array.prototype.forEach.call($("loops").children, function (b) {
    b.onclick = function () { tool('loop("' + b.dataset.v + '")', b.dataset.v ? "Loop on # property(ies)." : "Loop removed."); };
  });
  $("power").oninput = function () { this.nextElementSibling.textContent = this.value; };
  $("power").onchange = function () { tool("power(" + (+this.value) + ")", "Spring strength set on # property(ies)."); };
  Array.prototype.forEach.call($("springs").children, function (b) {
    b.onclick = function () { tool('spring("' + b.dataset.v + '", ' + (+$("power").value) + ")", b.dataset.v ? "Spring on # property(ies)." : "Spring removed."); };
  });
  $("split").onclick = function () { tool("separate()", "X and Y separated on # layer(s)."); };
  $("stagger").onclick = function () { tool("stagger(" + (Math.round(+$("gap").value) || 0) + ")", "Staggered # layers."); };
  [0, .5, 1].forEach(function (y) {
    [0, .5, 1].forEach(function (x) {
      var b = document.createElement("button");
      b.textContent = "●"; b.title = "Anchor " + x + ", " + y;
      b.onclick = function () { tool("anchor(" + x + "," + y + ")", "Anchor moved on # layer(s)."); };
      $("anchor").appendChild(b);
    });
  });

  // small drawings, 24x24 strokes. D = a keyframe diamond at x
  function D(x, y) { return "M" + x + " " + (y - 4) + "l4 4-4 4-4-4z"; }
  var ART = {
    linear: "M4 20L20 4", ease: "M4 20C12 20 12 4 20 4", easein: "M4 20L10 14C14 8 14 4 20 4", easeout: "M4 20C10 20 10 16 14 10L20 4",
    hold: "M4 19H12V6H20", auto: "M3 18C8 18 8 8 12 8s4 6 9 4M9 8h6", continuous: "M3 18C8 18 9 5 12 5s4 13 9 13M8 5h8", rove: "M3 16C8 4 16 4 21 16M9 8l3-1 3 1",
    left: D(16, 12) + "M10 12H3M6 9l-3 3 3 3", right: D(8, 12) + "M14 12h7M18 9l3 3-3 3", here: "M17 3v18" + D(7, 12) + "M12 12h4",
    copyhere: D(6, 12) + D(18, 12) + "M11 12h3M12.5 10.500v3", slower: D(5, 12) + D(19, 12) + "M9 12h6M11 9l-3 3 3 3M13 9l3 3-3 3",
    faster: D(5, 12) + D(19, 12) + "M9 9l3 3-3 3M15 9l-3 3 3 3", even: D(4, 12) + D(12, 12) + D(20, 12), snap: "M4 4v16M12 4v16M20 4v16" + D(12, 12),
    rev: "M5 9h13l-4-4M19 15H6l4 4", add: D(9, 12) + "M17 8v8M13 12h8", remove: D(9, 12) + "M15 9l6 6M21 9l-6 6",
    prev: "M11 6l-6 6 6 6" + D(17, 12), next: "M13 6l6 6-6 6" + D(7, 12), all: D(7, 7) + D(17, 7) + D(7, 17) + D(17, 17),
    straight: "M4 19L12 6L20 19", curved: "M4 19C4 2 20 2 20 19", bake: "M4 5h16" + D(5, 16) + D(12, 16) + D(19, 16) + "M12 7v4",
    exp: "M4 19C16 19 19 14 20 4", cycle: "M19 9a8 8 0 10.500 6M20 4v5h-5", pingpong: "M3 17l6-10 6 10 6-10", cont: "M3 18L12 9M12 9h9M17 5l4 4-4 4",
    off: "M6 6l12 12M18 6L6 18", elastic: "M3 20C5 2 7 2 9 9s3 6 4 2 3-3 4 0 2 1 4 1", bounce: "M3 4C7 4 8 20 9 20s2-9 5-9 3 9 4 9 1-4 3-4",
    split: "M12 12V3M9 6l3-3 3 3M12 12h9M18 9l3 3-3 3"
  };
  function draw_(b, art) {
    var label = document.createTextNode(b.textContent);
    b.innerHTML = '<svg class="curve" viewBox="0 0 24 24"><path d="' + ART[art] + '"/></svg>';
    b.appendChild(label);
  }
  [["interp", [["linear", "Linear"], ["ease", "Easy ease"], ["easein", "Ease in"], ["easeout", "Ease out"], ["hold", "Hold on / off"], ["auto", "Auto bezier"], ["continuous", "Continuous"], ["rove", "Rove in time"]]],
   ["timing", [["left", "1 frame back"], ["right", "1 frame on"], ["here", "To playhead"], ["copyhere", "Copy to playhead"], ["slower", "Slower ×2"], ["faster", "Faster ×2"], ["even", "Even spacing"], ["snap", "Snap to frames"]]],
   ["manage", [["add", "Add keyframe"], ["remove", "Delete keys"], ["prev", "Previous key"], ["next", "Next key"], ["all", "Select all"], ["rev", "Reverse"], ["bake", "Bake expression"], ["exp", "Exponential scale"]]],
   ["paths", [["straight", "Straight path"], ["curved", "Curved path"]]]].forEach(function (group) {
    group[1].forEach(function (a) {
      var b = document.createElement("button");
      b.textContent = a[1]; b.dataset.a = a[0];
      draw_(b, a[0]);
      b.onclick = function () {
        if (a[0] === "hold") return tool('command("Toggle Hold Keyframe")', "Hold toggled.");
        if (a[0] === "rev") return tool('command("Time-Reverse Keyframes")', "Keyframes reversed.");
        if (a[0] === "bake") return tool('command("Convert Expression to Keyframes")', "Expression baked to keyframes.");
        if (a[0] === "exp") return tool('command("Exponential Scale")', "Exponential scale applied.");
        tool('action("' + a[0] + '")', a[1] + " ✓");
      };
      $(group[0]).appendChild(b);
    });
  });
  Array.prototype.forEach.call($("loops").children, function (b) { draw_(b, { cycle: "cycle", pingpong: "pingpong", "continue": "cont", "": "off" }[b.dataset.v]); });
  Array.prototype.forEach.call($("springs").children, function (b) { draw_(b, b.dataset.v || "off"); });
  draw_($("split"), "split");

  // the ball shows how the motion feels
  var t0 = null;
  function tick(now) {
    if (t0 === null) t0 = now;
    var x = ((now - t0) / 1000 % 1.8) / 1.2; // 1.2 s move, 0.6 s rest
    var y = CURVES.at(segs, Math.min(1, x)), room = $("ball").clientWidth - 26;
    $("dot").style.left = clamp(4 + room * (.1 + .8 * y), 0, room + 8) + "px";
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  window.addEventListener("resize", draw);
  drawMine(); text(); draw(); poll();
  var tab = ["ease", "ramp", "tools"].indexOf(load("ok.tab", "ease"));
  if (tab > 0) $("tab").children[tab].onclick();
})();

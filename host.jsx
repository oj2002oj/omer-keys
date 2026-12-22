// Host side of the Omer Keys panel (After Effects): reads the selected keyframes and shapes the motion between them.
(function () {
    function arr(v) { return v instanceof Array; }
    function clampInf(v) { return Math.max(0.1, Math.min(100, v)); }
    // colour eases have one speed for all channels, in AE's own units: probe the curve to measure them
    var COLOR_UNIT = 255; // ease units per 1.0 of colour distance; corrected by the first probe
    function colorDistance(prop, k) {
        var v0 = prop.keyValue(k), v1 = prop.keyValue(k + 1), t0 = prop.keyTime(k), dt = prop.keyTime(k + 1) - t0, sum = 0, c = 0, j;
        for (j = 0; j < v0.length; j++) { sum += Math.pow(v1[j] - v0[j], 2); if (Math.abs(v1[j] - v0[j]) > Math.abs(v1[c] - v0[c])) c = j; }
        var d = Math.sqrt(sum), tries = [COLOR_UNIT, 255, 1, 100, 32768];
        if (!d) return 0;
        for (j = 0; j < tries.length; j++) {
            var speed = tries[j] * d / dt;
            prop.setInterpolationTypeAtKey(k, prop.keyInInterpolationType(k), KeyframeInterpolationType.BEZIER);
            prop.setInterpolationTypeAtKey(k + 1, KeyframeInterpolationType.BEZIER, prop.keyOutInterpolationType(k + 1));
            prop.setTemporalEaseAtKey(k, prop.keyInTemporalEase(k), [new KeyframeEase(speed, 100 / 3)]);
            prop.setTemporalEaseAtKey(k + 1, [new KeyframeEase(0, 100 / 3)], prop.keyOutTemporalEase(k + 1));
            var mid = (prop.valueAtTime(t0 + dt / 2, true)[c] - v0[c]) / (v1[c] - v0[c]); // = 0.5 + 0.375 * y1
            if (mid > 0.52 && mid < 0.95) { var units = speed * dt * 0.375 / (3 * (mid - 0.5)); COLOR_UNIT = units / d; return units; }
        }
        return COLOR_UNIT * d;
    }
    // shape the move between keys k and k+1 with one bezier; the other side of each key stays as it was
    function bezierPair(prop, k, x1, y1, x2, y2) {
        var t = prop.propertyValueType, spatial = t === PropertyValueType.TwoD_SPATIAL || t === PropertyValueType.ThreeD_SPATIAL;
        var v0 = prop.keyValue(k), v1 = prop.keyValue(k + 1), dt = prop.keyTime(k + 1) - prop.keyTime(k);
        var inType = prop.keyInInterpolationType(k), outType = prop.keyOutInterpolationType(k + 1);
        var colour = !spatial && arr(v0) && v0.length > 1 && prop.keyOutTemporalEase(k).length === 1 ? colorDistance(prop, k) : null;
        var keepIn = prop.keyInTemporalEase(k), out = prop.keyOutTemporalEase(k), into = prop.keyInTemporalEase(k + 1), keepOut = prop.keyOutTemporalEase(k + 1);
        for (var d = 0; d < out.length; d++) {
            var dv = 0;
            if (colour !== null) dv = colour;
            else if (spatial) { for (var j = 0, sum = 0; j < v0.length; j++) sum += Math.pow(v1[j] - v0[j], 2); dv = Math.sqrt(sum); }
            else if (typeof v0 === "number") dv = v1 - v0;
            else if (arr(v0)) dv = v1[d] - v0[d];
            var i1 = clampInf(x1 * 100), i2 = clampInf((1 - x2) * 100); // AE's floor is 0.1%: a flat-out 0 keeps its steepness this way
            out[d] = new KeyframeEase(y1 * 100 / i1 * dv / dt, i1);
            into[d] = new KeyframeEase((1 - y2) * 100 / i2 * dv / dt, i2);
        }
        prop.setTemporalEaseAtKey(k, keepIn, out);
        prop.setTemporalEaseAtKey(k + 1, into, keepOut);
        prop.setInterpolationTypeAtKey(k, inType, KeyframeInterpolationType.BEZIER);
        prop.setInterpolationTypeAtKey(k + 1, KeyframeInterpolationType.BEZIER, outType);
    }
    // apply a curve to keys k..k+1; curves with bounces add keys in between. Returns false if this property can't take it.
    function curvePair(prop, k, segs) {
        var v0 = prop.keyValue(k), v1 = prop.keyValue(k + 1), t0 = prop.keyTime(k), dt = prop.keyTime(k + 1) - t0, i, j;
        if (segs.length > 1) {
            if (typeof v0 !== "number" && !arr(v0)) return false; // paths and text can't be interpolated here
            for (i = 0; i < segs.length - 1; i++) {
                var p = segs[i][1], v;
                if (arr(v0)) { v = []; for (j = 0; j < v0.length; j++) v.push(v0[j] + (v1[j] - v0[j]) * p); }
                else v = v0 + (v1 - v0) * p;
                prop.setValueAtTime(t0 + segs[i][0] * dt, v);
            }
        }
        for (i = 0; i < segs.length; i++) bezierPair(prop, k + i, segs[i][2], segs[i][3], segs[i][4], segs[i][5]);
        return true;
    }
    function activeComp() {
        var comp = app.project.activeItem;
        if (!(comp instanceof CompItem)) throw new Error("Open a composition first.");
        return comp;
    }
    // keys that bounce curves added, remembered for this AE session so editing again replaces them
    var BAKED = {};
    function propKey(comp, p) {
        var path = [], q = p;
        while (q.parentProperty) { path.push(q.matchName + ":" + q.propertyIndex); q = q.parentProperty; }
        return comp.id + "/" + (q.id !== undefined ? q.id : q.name) + "/" + path.join("/");
    }
    function near(a, b) { return Math.abs(a - b) < 0.0005; }
    function indexAt(p, t) { var k = p.nearestKeyIndex(t); return near(p.keyTime(k), t) ? k : 0; }
    function recordFor(list, t0, t1) { for (var i = 0; list && i < list.length; i++) if (near(list[i].a, t0) && near(list[i].b, t1)) return list[i]; return null; }
    // selected properties with their editable spans [time, time]: neighbouring selected keys (baked keys don't count)
    function targets(comp) {
        var props = comp.selectedProperties, out = [], i, k, j, m;
        for (i = 0; i < props.length; i++) {
            var p = props[i];
            if (p.propertyType !== PropertyType.PROPERTY || !p.numKeys) continue;
            var id = propKey(comp, p), list = BAKED[id] || [], sel = p.selectedKeys.slice(0).sort(function (a, b) { return a - b; }), mine = [], spans = [];
            for (k = 0; k < sel.length; k++) {
                var t = p.keyTime(sel[k]), baked = false;
                for (j = 0; j < list.length; j++) for (m = 0; m < list[j].times.length; m++) if (near(list[j].times[m], t)) baked = true;
                if (!baked) mine.push(sel[k]);
            }
            for (k = 0; k < mine.length - 1; k++) {
                var rec = recordFor(list, p.keyTime(mine[k]), p.keyTime(mine[k + 1]));
                var between = mine[k + 1] - mine[k] - 1, found = 0;
                for (j = 0; rec && j < rec.times.length; j++) if (indexAt(p, rec.times[j])) found++;
                if (between === 0 || (rec && between === found)) spans.push({ t0: p.keyTime(mine[k]), t1: p.keyTime(mine[k + 1]), segs: between ? rec.segs : null });
            }
            if (spans.length) out.push({ prop: p, id: id, spans: spans });
        }
        return out;
    }
    function reshape(t, span, segs) {
        var p = t.prop, list = BAKED[t.id] || (BAKED[t.id] = []), rec = recordFor(list, span.t0, span.t1), j, k;
        if (rec) {
            for (j = rec.times.length - 1; j >= 0; j--) { k = indexAt(p, rec.times[j]); if (k) p.removeKey(k); }
            for (j = list.length - 1; j >= 0; j--) if (list[j] === rec) list.splice(j, 1);
        }
        k = indexAt(p, span.t0);
        if (!curvePair(p, k, segs)) return false;
        if (segs.length > 1) {
            var times = [];
            for (j = 1; j < segs.length; j++) times.push(p.keyTime(k + j));
            list.push({ a: span.t0, b: span.t1, times: times, segs: segs });
        }
        return true;
    }
    // the curve already on keys k..k+1, as [x1, y1, x2, y2]
    function readPair(p, k) {
        var v0 = p.keyValue(k), v1 = p.keyValue(k + 1), dt = p.keyTime(k + 1) - p.keyTime(k), dv = 0, d = 0, j;
        var t = p.propertyValueType;
        if (t === PropertyValueType.TwoD_SPATIAL || t === PropertyValueType.ThreeD_SPATIAL) { for (j = 0; j < v0.length; j++) dv += Math.pow(v1[j] - v0[j], 2); dv = Math.sqrt(dv); }
        else if (typeof v0 === "number") dv = v1 - v0;
        else if (arr(v0) && v0.length > 1 && p.keyOutTemporalEase(k).length === 1) { for (j = 0; j < v0.length; j++) dv += Math.pow(v1[j] - v0[j], 2); dv = Math.sqrt(dv) * COLOR_UNIT; }
        else if (arr(v0)) {
            for (j = 1; j < v0.length; j++) if (Math.abs(v1[j] - v0[j]) > Math.abs(v1[d] - v0[d])) d = j;
            dv = v1[d] - v0[d];
        }
        var outs = p.keyOutTemporalEase(k), out = outs[d] || outs[0], into = p.keyInTemporalEase(k + 1)[d] || p.keyInTemporalEase(k + 1)[0];
        var x1 = out.influence / 100, x2 = 1 - into.influence / 100;
        var y1 = dv ? out.speed * dt / dv * x1 : 0, y2 = dv ? 1 - into.speed * dt / dv * (1 - x2) : 1;
        if (p.keyOutInterpolationType(k) === KeyframeInterpolationType.LINEAR) x1 = y1 = 0.333;
        if (p.keyInInterpolationType(k + 1) === KeyframeInterpolationType.LINEAR) x2 = y2 = 0.667;
        return [x1, y1, x2, y2];
    }
    function ser(v) {
        if (typeof v === "string") return '"' + v.replace(/[\\"]/g, "\\$&").replace(/[\r\n\u0003]/g, " ") + '"';
        if (v instanceof Array) { var a = [], i; for (i = 0; i < v.length; i++) a.push(ser(v[i])); return "[" + a.join(",") + "]"; }
        if (v && typeof v === "object") { var o = [], k; for (k in v) o.push('"' + k + '":' + ser(v[k])); return "{" + o.join(",") + "}"; }
        return String(v);
    }
    function parse(s) { return eval("(" + decodeURIComponent(s) + ")"); }
    function run(name, fn) {
        var open = false;
        try {
            app.beginUndoGroup(name); open = true;
            var out = fn(activeComp());
            app.endUndoGroup();
            return "OK:" + out;
        } catch (e) {
            if (open) app.endUndoGroup();
            return "ERR:" + e.message;
        }
    }

    /* ---------- speed ramp (time remap) ---------- */
    var TAG = /\s*\[OKR:([^\]]*)\]/;
    function videoLayers(comp) {
        var out = [], sel = comp.selectedLayers, i;
        for (i = 0; i < sel.length; i++) if (sel[i].canSetTimeRemapEnabled) out.push(sel[i]);
        return out;
    }
    // tag: [OKR:source0,source1,in,out,keep|u:speed;u:speed...]
    function readTag(l) {
        var m = TAG.exec(l.comment);
        if (!m) return null;
        var half = m[1].split("|"), n = half[0].split(","), pts = half[1].split(";"), i;
        for (i = 0; i < pts.length; i++) { var q = pts[i].split(":"); pts[i] = [+q[0], +q[1]]; }
        var st = n[5] === "r" ? l.startTime : 0;
        return { s0: +n[0], s1: +n[1], a: +n[2] + st, b: +n[3] + st, keep: n[4] === "1", pts: pts };
    }
    // pts = [[position 0..1, speed %]...]; speed changes linearly between points
    function ramp(comp, l, pts, keep, blend) {
        var old = readTag(l), i;
        if (!old && l.timeRemapEnabled) throw new Error("“" + l.name + "” already has its own time remap. Edit those keys in the Easing tab.");
        if (l.stretch < 0) throw new Error("“" + l.name + "” is reversed (negative stretch); pre-compose it first.");
        var a = old ? old.a : l.inPoint, b = old ? old.b : l.outPoint;
        var s0 = old ? old.s0 : (a - l.startTime) * 100 / l.stretch, s1 = old ? old.s1 : (b - l.startTime) * 100 / l.stretch;
        var area = [0], avg = 0;
        for (i = 1; i < pts.length; i++) area.push(avg += (pts[i][1] + pts[i - 1][1]) / 200 * (pts[i][0] - pts[i - 1][0]));
        if (!(avg > 0.01)) throw new Error("The whole ramp is at 0% speed.");
        var length = keep ? b - a : (s1 - s0) / avg;
        var scale = (s1 - s0) / (avg * length); // real speed = point speed x scale
        l.timeRemapEnabled = true;
        var prop = l.property("ADBE Time Remapping"), times = [];
        for (i = 0; i < pts.length; i++) {
            times.push(a + pts[i][0] * length);
            prop.setValueAtTime(times[i], s0 + (s1 - s0) * area[i] / avg);
        }
        for (var k = prop.numKeys; k >= 1; k--) {
            var ours = false;
            for (i = 0; i < times.length; i++) if (near(prop.keyTime(k), times[i])) ours = true;
            if (!ours) prop.removeKey(k);
        }
        for (i = 0; i < times.length; i++) {
            var key = indexAt(prop, times[i]), e = [new KeyframeEase(pts[i][1] / 100 * scale, 33.333)];
            prop.setInterpolationTypeAtKey(key, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
            prop.setTemporalEaseAtKey(key, e, e);
        }
        l.outPoint = a + length;
        if (blend) { l.frameBlendingType = FrameBlendingType.PIXEL_MOTION; comp.frameBlending = true; }
        var list = [];
        for (i = 0; i < pts.length; i++) list.push(pts[i][0] + ":" + pts[i][1]);
        l.comment = l.comment.replace(TAG, "") + " [OKR:" + [s0, s1, a - l.startTime, b - l.startTime, keep ? 1 : 0, "r"].join(",") + "|" + list.join(";") + "]";
    }

    /* ---------- tools ---------- */
    function fixed(p) { return !p.numKeys && !p.expressionEnabled; }
    // move the anchor to a spot of the layer (fx, fy = 0, .5, 1) without moving the picture
    function setAnchor(comp, l, fx, fy) {
        var tr = l.property("ADBE Transform Group");
        if (!tr || !l.sourceRectAtTime || l.threeDLayer) return false;
        var a = tr.property("ADBE Anchor Point"), pos = tr.property("ADBE Position"), s = tr.property("ADBE Scale"), r = tr.property("ADBE Rotate Z");
        if (!a || !fixed(a) || !fixed(s) || !fixed(r) || pos.dimensionsSeparated || pos.expressionEnabled) return false;
        var box = l.sourceRectAtTime(comp.time, false), old = a.value, to = [box.left + box.width * fx, box.top + box.height * fy];
        var dx = (to[0] - old[0]) * s.value[0] / 100, dy = (to[1] - old[1]) * s.value[1] / 100, g = r.value * Math.PI / 180;
        var mx = dx * Math.cos(g) - dy * Math.sin(g), my = dx * Math.sin(g) + dy * Math.cos(g), k, v;
        function moved(q) { var n = [q[0] + mx, q[1] + my]; if (q.length > 2) n.push(q[2]); return n; }
        a.setValue(old.length > 2 ? [to[0], to[1], old[2]] : to);
        if (!pos.numKeys) pos.setValue(moved(pos.value));
        else for (k = 1; k <= pos.numKeys; k++) { v = pos.keyValue(k); pos.setValueAtKey(k, moved(v)); }
        return true;
    }

    // the move rings on after each key; size comes from that move's average speed, so eased keys work too
    function spring(type, amount) {
        var wave = type === "bounce" ? "-Math.abs(Math.sin(t * f * Math.PI)) / f" : "Math.sin(t * f * 2 * Math.PI) / f";
        return ["// Omer Keys " + type, "var n = 0;", "if (numKeys > 0) { n = nearestKey(time).index; if (key(n).time > time) n--; }",
            "if (n > 1) {", "  var t = time - key(n).time, f = " + (type === "bounce" ? 3 : 2.5) + ";",
            "  var v = (key(n).value - key(n - 1).value) / (key(n).time - key(n - 1).time);",
            "  value + v * (" + amount + " * " + wave + " * Math.exp(-5 * t));", "} else value;"].join("\n");
    }
    // put text on every selected animated property; only replaces or removes what this panel wrote
    function express(comp, text) {
        var props = comp.selectedProperties, n = 0, i;
        for (i = 0; i < props.length; i++) {
            var p = props[i];
            if (p.propertyType !== PropertyType.PROPERTY || !p.canSetExpression || p.numKeys < 2) continue;
            var old = p.expression;
            if (old !== "" && old.indexOf("loopOut(") !== 0 && old.indexOf("// Omer Keys") !== 0) continue;
            p.expression = text;
            n++;
        }
        if (!n) throw new Error("Select a property with 2 or more keyframes (your own expressions are left alone).");
        return n;
    }

    /* ---------- keyframe actions ---------- */
    function animated(comp) {
        var props = comp.selectedProperties, out = [], i;
        for (i = 0; i < props.length; i++) if (props[i].propertyType === PropertyType.PROPERTY) out.push(props[i]);
        return out;
    }
    function selectedKeys(comp) {
        var props = animated(comp), out = [], i;
        for (i = 0; i < props.length; i++)
            if (props[i].numKeys && props[i].selectedKeys.length) out.push({ p: props[i], keys: props[i].selectedKeys.slice(0).sort(function (a, b) { return a - b; }) });
        if (!out.length) throw new Error("Select keyframes first.");
        return out;
    }
    function attempt(fn) { try { fn(); } catch (e) {} } // not every property takes every setting
    function snapshot(p, k) {
        var s = { t: p.keyTime(k), v: p.keyValue(k) };
        attempt(function () { s.ii = p.keyInInterpolationType(k); s.oi = p.keyOutInterpolationType(k); });
        attempt(function () { s.ie = p.keyInTemporalEase(k); s.oe = p.keyOutTemporalEase(k); s.tc = p.keyTemporalContinuous(k); s.ta = p.keyTemporalAutoBezier(k); });
        attempt(function () { s.si = p.keyInSpatialTangent(k); s.so = p.keyOutSpatialTangent(k); s.sc = p.keySpatialContinuous(k); s.sa = p.keySpatialAutoBezier(k); s.rove = p.keyRoving(k); });
        return s;
    }
    function restore(p, k, s) {
        if (s.si) attempt(function () { p.setSpatialTangentsAtKey(k, s.si, s.so); p.setSpatialContinuousAtKey(k, s.sc); p.setSpatialAutoBezierAtKey(k, s.sa); });
        if (s.ie) attempt(function () { p.setTemporalEaseAtKey(k, s.ie, s.oe); });
        if (s.ii !== undefined) attempt(function () { p.setInterpolationTypeAtKey(k, s.ii, s.oi); }); // after the ease: setting an ease forces bezier
        if (s.tc) attempt(function () { p.setTemporalContinuousAtKey(k, true); });
        if (s.ta) attempt(function () { p.setTemporalAutoBezierAtKey(k, true); });
        if (s.rove) attempt(function () { p.setRovingAtKey(k, true); });
        attempt(function () { p.setSelectedAtKey(k, true); });
    }
    // rebuild the selected keys at new times. plan(list, index) gives the new time. copy keeps the originals.
    function retime(comp, list, plan, copy) {
        var jobs = [], i, j, k;
        for (i = 0; i < list.length; i++) { // check everything before touching anything
            var p = list[i].p, keys = list[i].keys, moving = {}, from = [], to = [];
            for (j = 0; j < keys.length; j++) { moving[keys[j]] = true; from.push(snapshot(p, keys[j])); }
            for (j = 0; j < from.length; j++) {
                var t = plan(from, j);
                for (k = 0; k < to.length; k++) if (near(to[k], t)) throw new Error("Two keyframes would land on the same frame.");
                for (k = 1; k <= p.numKeys; k++) if ((copy || !moving[k]) && near(p.keyTime(k), t)) throw new Error("That would overwrite another keyframe of “" + p.name + "”.");
                to.push(t);
            }
            jobs.push({ p: p, from: from, to: to });
        }
        for (i = 0; i < jobs.length; i++) {
            var q = jobs[i], prop = q.p;
            // new keys first, old ones removed after: a time remap with no keys would switch itself off
            for (j = 0; j < q.to.length; j++) prop.setValueAtTime(q.to[j], q.from[j].v);
            if (!copy) for (j = q.from.length - 1; j >= 0; j--) {
                var kept = false;
                for (k = 0; k < q.to.length; k++) if (near(q.to[k], q.from[j].t)) kept = true;
                if (!kept) { var old = indexAt(prop, q.from[j].t); if (old) prop.removeKey(old); }
            }
            for (j = 1; j <= prop.numKeys; j++) attempt(function () { prop.setSelectedAtKey(j, false); });
            for (j = 0; j < q.to.length; j++) restore(prop, indexAt(prop, q.to[j]), q.from[j]);
        }
    }
    function firstTime(list) {
        var t = 1e9, i;
        for (i = 0; i < list.length; i++) t = Math.min(t, list[i].p.keyTime(list[i].keys[0]));
        return t;
    }
    function eachKey(list, fn) {
        var n = 0, i, j;
        for (i = 0; i < list.length; i++) for (j = 0; j < list[i].keys.length; j++) if (fn(list[i].p, list[i].keys[j]) !== false) n++;
        return n;
    }
    function flat(n) { var a = [], i; for (i = 0; i < n; i++) a.push(new KeyframeEase(0, 33.333)); return a; }
    var ACTIONS = {
        linear: function (comp, list) { return eachKey(list, function (p, k) { p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR); }); },
        ease: function (comp, list, side) { // side: "in", "out" or both
            return eachKey(list, function (p, k) {
                var i = p.keyInTemporalEase(k), o = p.keyOutTemporalEase(k), it = p.keyInInterpolationType(k), ot = p.keyOutInterpolationType(k);
                p.setTemporalEaseAtKey(k, side === "out" ? i : flat(i.length), side === "in" ? o : flat(o.length));
                p.setInterpolationTypeAtKey(k, side === "out" ? it : KeyframeInterpolationType.BEZIER, side === "in" ? ot : KeyframeInterpolationType.BEZIER);
            });
        },
        easein: function (comp, list) { return ACTIONS.ease(comp, list, "in"); },
        easeout: function (comp, list) { return ACTIONS.ease(comp, list, "out"); },
        auto: function (comp, list) {
            return eachKey(list, function (p, k) {
                p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                p.setTemporalAutoBezierAtKey(k, true);
            });
        },
        continuous: function (comp, list) {
            return eachKey(list, function (p, k) {
                p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                p.setTemporalContinuousAtKey(k, true);
            });
        },
        rove: function (comp, list) {
            return eachKey(list, function (p, k) {
                if (!p.isSpatial || k === 1 || k === p.numKeys) return false;
                p.setRovingAtKey(k, !p.keyRoving(k));
            });
        },
        left: function (comp, list) { retime(comp, list, function (f, i) { return f[i].t - comp.frameDuration; }); },
        right: function (comp, list) { retime(comp, list, function (f, i) { return f[i].t + comp.frameDuration; }); },
        here: function (comp, list) { var d = comp.time - firstTime(list); retime(comp, list, function (f, i) { return f[i].t + d; }); },
        copyhere: function (comp, list) { var d = comp.time - firstTime(list); retime(comp, list, function (f, i) { return f[i].t + d; }, true); },
        slower: function (comp, list) { var a = firstTime(list); retime(comp, list, function (f, i) { return a + (f[i].t - a) * 2; }); },
        faster: function (comp, list) { var a = firstTime(list); retime(comp, list, function (f, i) { return a + (f[i].t - a) / 2; }); },
        even: function (comp, list) { retime(comp, list, function (f, i) { return f.length < 3 ? f[i].t : f[0].t + (f[f.length - 1].t - f[0].t) * i / (f.length - 1); }); },
        snap: function (comp, list) { retime(comp, list, function (f, i) { return Math.round(f[i].t / comp.frameDuration) * comp.frameDuration; }); },
        remove: function (comp, list) {
            var n = 0, i, j;
            for (i = 0; i < list.length; i++) for (j = list[i].keys.length - 1; j >= 0; j--) { list[i].p.removeKey(list[i].keys[j]); n++; }
            return n;
        },
        straight: function (comp, list) {
            return eachKey(list, function (p, k) {
                if (!p.isSpatial) return false;
                var zero = p.keyInSpatialTangent(k).length > 2 ? [0, 0, 0] : [0, 0];
                p.setSpatialAutoBezierAtKey(k, false);
                p.setSpatialContinuousAtKey(k, false);
                p.setSpatialTangentsAtKey(k, zero, zero);
            });
        },
        curved: function (comp, list) { return eachKey(list, function (p, k) { if (!p.isSpatial) return false; p.setSpatialAutoBezierAtKey(k, true); }); }
    };
    // actions that need selected properties, not selected keys
    var WIDE = {
        add: function (comp, props) {
            var n = 0, i;
            for (i = 0; i < props.length; i++) if (props[i].canVaryOverTime) { props[i].setValueAtTime(comp.time, props[i].valueAtTime(comp.time, true)); n++; }
            return n;
        },
        all: function (comp, props) {
            var n = 0, i, k;
            for (i = 0; i < props.length; i++) for (k = 1; k <= props[i].numKeys; k++) { props[i].setSelectedAtKey(k, true); n++; }
            return n;
        },
        prev: function (comp, props) { return jump(comp, props, -1); },
        next: function (comp, props) { return jump(comp, props, 1); }
    };
    function jump(comp, props, dir) {
        var best = null, i, k;
        for (i = 0; i < props.length; i++) for (k = 1; k <= props[i].numKeys; k++) {
            var t = props[i].keyTime(k);
            if ((t - comp.time) * dir > 0.001 && (best === null || (t - best) * dir < 0)) best = t;
        }
        if (best === null) return 0;
        comp.time = Math.max(0, Math.min(comp.duration - comp.frameDuration, best));
        return 1;
    }

    $.global.OKEYS = {
        action: function (name) {
            return run("Omer Keys " + name, function (comp) {
                var n;
                if (WIDE.hasOwnProperty(name)) {
                    var props = animated(comp);
                    if (!props.length) throw new Error("Select a property in the timeline first.");
                    n = WIDE[name](comp, props);
                    if (!n) throw new Error("No keyframe to act on.");
                    return n;
                }
                var list = selectedKeys(comp);
                n = ACTIONS[name](comp, list);
                if (n === undefined) n = eachKey(list, function () {});
                if (!n) throw new Error("These keyframes can't take this (path actions need Position, rove needs middle keys).");
                return n;
            });
        },
        // new strength for the springs already on the selected properties
        power: function (strength) {
            return run("Omer Keys spring strength", function (comp) {
                var props = animated(comp), n = 0, i;
                for (i = 0; i < props.length; i++) {
                    var m = /^\/\/ Omer Keys (elastic|bounce)/.exec(props[i].canSetExpression ? props[i].expression : "");
                    if (m) { props[i].expression = spring(m[1], strength / 100); n++; }
                }
                if (!n) throw new Error("Put a spring on the property first (Elastic or Bounce), then move Strength.");
                return n;
            });
        },
        // AE's own menu commands, so eases and paths stay right
        command: function (name) {
            return run("Omer Keys", function (comp) {
                if (!comp.selectedProperties.length) throw new Error("Select keyframes first.");
                var id = app.findMenuCommandId(name);
                if (!id) throw new Error("This After Effects does not have “" + name + "”.");
                app.executeCommand(id);
                return 1;
            });
        },
        // each selected layer starts n frames after the one selected before it
        stagger: function (n) {
            return run("Omer Keys stagger", function (comp) {
                var l = comp.selectedLayers, i;
                if (l.length < 2) throw new Error("Select 2 or more layers.");
                var first = l[0].inPoint;
                for (i = 1; i < l.length; i++) l[i].startTime += first + i * n * comp.frameDuration - l[i].inPoint;
                return l.length;
            });
        },
        // type: cycle, pingpong, continue, or "" to remove
        loop: function (type) {
            return run("Omer Keys loop", function (comp) { return express(comp, type ? 'loopOut("' + type + '")' : ""); });
        },
        // type: elastic, bounce, or "" to remove. strength in percent.
        spring: function (type, strength) {
            return run("Omer Keys " + (type || "spring off"), function (comp) { return express(comp, type ? spring(type, strength / 100) : ""); });
        },
        // X and Y become their own properties, each with its own curve
        separate: function () {
            return run("Omer Keys separate X/Y", function (comp) {
                var l = comp.selectedLayers, n = 0, i;
                for (i = 0; i < l.length; i++) {
                    var tr = l[i].property("ADBE Transform Group"), pos = tr && tr.property("ADBE Position");
                    if (pos && !pos.dimensionsSeparated && !pos.expressionEnabled) { pos.dimensionsSeparated = true; n++; }
                }
                if (!n) throw new Error("Select a layer whose Position is not separated yet.");
                return n;
            });
        },
        anchor: function (fx, fy) {
            return run("Omer Keys anchor", function (comp) {
                var l = comp.selectedLayers, n = 0, i;
                for (i = 0; i < l.length; i++) if (setAnchor(comp, l[i], fx, fy)) n++;
                if (!n) throw new Error("Select 2D layers without keyframes on anchor, scale or rotation.");
                return n;
            });
        },
        // what is selected: {sig, spans, frames, names, curves:[segs per span of the first property], layers, ramp}
        info: function () {
            try {
                var comp = activeComp(), list = targets(comp), layers = videoLayers(comp), out = { spans: 0, curves: [], frames: [], names: "", layers: layers.length }, sig = [], names = [], i, j;
                for (i = 0; i < list.length; i++) {
                    out.spans += list[i].spans.length; names.push(list[i].prop.name);
                    sig.push(list[i].id);
                    for (j = 0; j < list[i].spans.length; j++) sig.push(list[i].spans[j].t0 + "-" + list[i].spans[j].t1);
                }
                if (list.length) {
                    var p = list[0].prop;
                    for (j = 0; j < list[0].spans.length; j++) {
                        var s = list[0].spans[j], curve = s.segs;
                        if (!curve) try { curve = [[1, 1].concat(readPair(p, indexAt(p, s.t0)))]; } catch (e) { curve = null; }
                        out.curves.push(curve || 0);
                        out.frames.push(Math.round((s.t1 - s.t0) / comp.frameDuration));
                    }
                }
                out.names = names.join(", ");
                out.sig = sig.join("|");
                if (layers.length) {
                    var tag = readTag(layers[0]);
                    out.layer = layers[0].name;
                    out.lsig = (layers[0].id !== undefined ? layers[0].id : layers[0].name) + (tag ? "r" : "");
                    if (tag) out.ramp = { pts: tag.pts, keep: tag.keep ? 1 : 0 };
                }
                return "OK:" + ser(out);
            } catch (e) { return "ERR:" + e.message; }
        },
        // which: span number to change, or -1 for all of them
        apply: function (encoded) {
            return run("Omer Keys easing", function (comp) {
                var o = parse(encoded), list = targets(comp), done = 0, skipped = 0, i, k;
                if (!list.length) throw new Error("Select 2 or more neighbouring keyframes in the timeline first.");
                for (i = 0; i < list.length; i++) {
                    for (k = list[i].spans.length - 1; k >= 0; k--) {
                        if (o.which >= 0 && k !== o.which) continue;
                        try { if (reshape(list[i], list[i].spans[k], o.segs)) done++; else skipped++; } catch (e) { skipped++; }
                    }
                    var p = list[i].prop;
                    for (k = 0; p.setSelectedAtKey && k < list[i].spans.length; k++) {
                        var x = indexAt(p, list[i].spans[k].t0), y = indexAt(p, list[i].spans[k].t1);
                        for (var j = x; x && y && j <= y; j++) p.setSelectedAtKey(j, j === x || j === y);
                    }
                }
                return done + "|" + skipped;
            });
        },
        // no stop at the middle keys: auto-bezier through them
        smooth: function () {
            return run("Omer Keys smooth", function (comp) {
                var list = targets(comp), n = 0, i, k;
                for (i = 0; i < list.length; i++)
                    for (k = 0; k < list[i].spans.length - 1; k++) {
                        var p = list[i].prop, key = indexAt(p, list[i].spans[k].t1);
                        if (!key || !near(list[i].spans[k + 1].t0, list[i].spans[k].t1)) continue;
                        try {
                            p.setInterpolationTypeAtKey(key, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                            p.setTemporalContinuousAtKey(key, true);
                            p.setTemporalAutoBezierAtKey(key, true);
                            n++;
                        } catch (e) {}
                    }
                if (!n) throw new Error("Select 3 or more neighbouring keyframes first.");
                return n;
            });
        },
        ramp: function (encoded) {
            return run("Omer Keys speed ramp", function (comp) {
                var o = parse(encoded), layers = videoLayers(comp), i;
                if (!layers.length) throw new Error("Select a video layer (or a pre-comp) first.");
                for (i = 0; i < layers.length; i++) ramp(comp, layers[i], o.pts, o.keep, o.blend);
                return layers.length;
            });
        },
        // only undoes ramps this panel made
        rampReset: function () {
            return run("Omer Keys remove ramp", function (comp) {
                var layers = videoLayers(comp), n = 0, i;
                for (i = 0; i < layers.length; i++) {
                    var l = layers[i], tag = readTag(l);
                    if (!tag) continue;
                    l.timeRemapEnabled = false;
                    l.outPoint = tag.b;
                    l.comment = l.comment.replace(TAG, "");
                    n++;
                }
                if (!n) throw new Error("No speed ramp from this panel on the selected layers.");
                return n;
            });
        }
    };
})();

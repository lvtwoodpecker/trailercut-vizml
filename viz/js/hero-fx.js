/* Home page intro: the cutting room floor.
   Film pieces rain into the hero and pile up along its bottom edge while two reels roll across.
   1 piece in 20 is orange, the share of a film's shots that makes its trailer.

   How it runs: the resting scene is laid out once and written as plain transforms, so that is what shows
   with reduced motion or after a resize. The motion is a set of Web Animations that end on those same
   transforms. They run on the compositor, so the charts loading in the embedded pages cannot stall them,
   there is no frame loop to stop, and nothing is left running once everything is at rest.

   Off switch: add ?fx=off to the URL. Replay: click the brand while at the top of the page. */
(function () {
    "use strict";

    // ---------- when not to run: the off switch, embedded pages, old browsers ----------
    var query = new URLSearchParams(window.location.search);
    if (query.get("fx") === "off" || query.has("embed")) return;
    try { if (window.top !== window.self) return; } catch (err) { return; }

    var scroller = document.getElementById("snap-root");
    var hero = document.querySelector("#snap-root > .hero-section");
    if (!scroller || !hero || typeof hero.animate !== "function") return;
    if (!window.IntersectionObserver || !window.ResizeObserver) return;

    var SEED = 7;                 // one fixed layout, picked by eye
    var CUT_SHARE = 20;           // 1 piece in 20 makes the cut
    var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    // ---------- small helpers ----------
    var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    var n2 = function (v) { return Math.round(v * 100) / 100; };

    function seeded(seed) {
        var s = seed >>> 0;
        return function () {
            s = (s + 0x6D2B79F5) >>> 0;
            var t = s;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // the one transform every sprite uses: x, y is its center, a its turn in radians (clockwise)
    function place(x, y, a, scale) {
        return "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0) rotate(" + a.toFixed(4) + "rad)" +
            (scale === undefined ? "" : " scale(" + scale.toFixed(3) + ")");
    }

    // ---------- art: every sprite is drawn here as SVG paths, no images or fonts ----------
    function roundRect(x, y, w, h, r) {
        return "M" + n2(x + r) + " " + n2(y) + "h" + n2(w - 2 * r) + "a" + r + " " + r + " 0 0 1 " + r + " " + r +
            "v" + n2(h - 2 * r) + "a" + r + " " + r + " 0 0 1 " + (-r) + " " + r + "h" + n2(2 * r - w) +
            "a" + r + " " + r + " 0 0 1 " + (-r) + " " + (-r) + "v" + n2(2 * r - h) +
            "a" + r + " " + r + " 0 0 1 " + r + " " + (-r) + "z";
    }

    function disc(cx, cy, r) {
        return "M" + n2(cx - r) + " " + n2(cy) + "a" + r + " " + r + " 0 1 0 " + n2(2 * r) + " 0a" + r + " " + r +
            " 0 1 0 " + n2(-2 * r) + " 0z";
    }

    function poly(points) {
        return "M" + points.map(function (p) { return n2(p[0]) + " " + n2(p[1]); }).join("L") + "z";
    }

    function star(cx, cy, r) {
        var pts = [];
        for (var i = 0; i < 10; i++) {
            var rad = i % 2 ? r * 0.44 : r, ang = -Math.PI / 2 + i * Math.PI / 5;
            pts.push([cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)]);
        }
        return poly(pts);
    }

    // a cut piece of film, 1 to 3 frames long: sprocket holes are real holes, the picture areas a lighter pane
    function filmArt(cells) {
        var pitch = 28, h = 26, w = cells * pitch + 5;
        var body = roundRect(0, 0, w, h, 2.6), panes = "";
        for (var c = 0; c < cells; c++) {
            for (var k = 0; k < 4; k++) {
                var x = 2.5 + c * pitch + 1.8 + k * 7;
                body += roundRect(x, 2.2, 3.4, 2.6, 0.9) + roundRect(x, h - 4.8, 3.4, 2.6, 0.9);
            }
            panes += '<rect class="hfx-win" x="' + (5 + c * pitch) + '" y="7" width="23" height="12" rx="1.6"/>';
        }
        return { w: w, h: h, html: '<path class="hfx-body" fill-rule="evenodd" d="' + body + '"/>' + panes };
    }

    // a film reel: the wound film shows through the holes of the flange, so its turning is easy to read
    function reelArt(film) {
        var flange = disc(0, 0, 48) + disc(0, 0, 3.2);
        for (var i = 0; i < 5; i++) {
            var ang = -Math.PI / 2 + i * 2 * Math.PI / 5;
            flange += disc(27 * Math.cos(ang), 27 * Math.sin(ang), 10.6);
        }
        return {
            w: 100, h: 100, box: "-50 -50 100 100",
            html: '<circle class="hfx-deep" r="' + film + '"/>' +
                '<path class="hfx-near hfx-edge" fill-rule="evenodd" d="' + flange + '"/>' +
                '<circle class="hfx-ring" r="45.6" opacity="0.5"/><circle class="hfx-ring" r="8.6"/>'
        };
    }

    function ticketArt() {
        var body = "M3 0H55a3 3 0 0 1 3 3V10.5a4.5 4.5 0 0 0 0 9V27a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V19.5" +
            "a4.5 4.5 0 0 0 0-9V3a3 3 0 0 1 3-3z";
        return {
            w: 58, h: 30,
            html: '<path class="hfx-body" d="' + body + '"/>' +
                '<path class="hfx-lite" opacity="0.85" d="' + star(20.5, 15, 6.4) + '"/>' +
                '<path class="hfx-line" stroke-dasharray="1.6 2.6" d="M41 4V26"/>' +
                '<path class="hfx-line" d="M46.5 11.5H52M46.5 18.5H52"/>'
        };
    }

    function glassesArt() {
        var frame = "M9 3H65a7 7 0 0 1 7 7V18a8 8 0 0 1-8 8H49c-4 0-6-3-7.5-6c-1-2-2.5-3-4.5-3s-3.5 1-4.5 3" +
            "c-1.5 3-3.5 6-7.5 6H10a8 8 0 0 1-8-8V10a7 7 0 0 1 7-7z";
        return {
            w: 74, h: 29,
            html: '<path class="hfx-near hfx-edge" d="' + frame + '"/>' +
                '<path class="hfx-lens-a" d="' + roundRect(7.5, 7.5, 24, 13.5, 5) + '"/>' +
                '<path class="hfx-lens-b" d="' + roundRect(42.5, 7.5, 24, 13.5, 5) + '"/>'
        };
    }

    function popcornArt() {
        var kernels = [[13, 21, 7.5], [24, 13.5, 8.5], [36, 14, 8.5], [45, 21, 7], [19, 24.5, 6.5], [30, 23, 8], [40, 25, 6.5]];
        return {
            w: 56, h: 72,
            hull: [[4, 6], [52, 6], [45, 70], [11, 70]],
            html: kernels.map(function (k) {
                return '<circle class="hfx-kernel" cx="' + k[0] + '" cy="' + k[1] + '" r="' + k[2] + '"/>';
            }).join("") +
                '<path class="hfx-near hfx-edge" d="M6 27H50L45.2 68.2Q45 70 43 70H13Q11 70 10.8 68.2z"/>' +
                '<path class="hfx-lite" opacity="0.9" d="' + poly([[15.2, 30], [23.6, 30], [24.4, 68.5], [17.9, 68.5]]) +
                poly([[32.4, 30], [40.8, 30], [38.1, 68.5], [31.6, 68.5]]) + '"/>' +
                '<path class="hfx-deep" d="' + roundRect(4, 24.5, 48, 6, 2) + '"/>'
        };
    }

    // one popped kernel, for the few that spill when the box lands
    function kernelArt() {
        return {
            w: 15, h: 13,
            html: '<circle class="hfx-kernel" cx="5.2" cy="7.4" r="4.2"/><circle class="hfx-kernel" cx="9.8" cy="5.4" r="4.2"/>' +
                '<circle class="hfx-kernel" cx="8.4" cy="8.8" r="3.4"/>'
        };
    }

    // a director's megaphone, lying on its side
    function megaphoneArt() {
        return {
            w: 78, h: 50,
            hull: [[8, 18], [8, 32], [70, 1.5], [70, 48.5]],
            lean: -Math.atan2(48.5 - 32, 70 - 8),
            html: '<path class="hfx-near hfx-edge" d="M16 19L64 4V46L16 31z"/>' +
                '<path class="hfx-lite" opacity="0.9" d="M37 12.4L45.5 9.8V40.2L37 37.6z"/>' +
                '<path class="hfx-deep" d="' + roundRect(63, 1.5, 7, 47, 3.2) + roundRect(8, 18, 9, 14, 2.5) + '"/>'
        };
    }

    // a clapperboard in two parts, so the top stick can snap shut on landing
    function stripes(y0, y1, lean) {
        var d = "";
        for (var i = 0; i < 5; i++) {
            var x = 9.5 + i * 15;
            d += poly([[x + lean, y0], [x + 7 + lean, y0], [x + 7 - lean, y1], [x - lean, y1]]);
        }
        return d;
    }

    function clapperArt() {
        return {
            w: 84, h: 76,
            hull: [[3, 10], [81, 10], [81, 73.5], [3, 73.5]],
            hinge: [8, 21.5],
            html: '<path class="hfx-near hfx-edge" d="' + roundRect(3, 34, 78, 39.5, 3.5) + '"/>' +
                '<path class="hfx-line" opacity="0.75" d="M9 48.5H75M9 60.5H75M30 37.5V48.5M55 37.5V48.5"/>' +
                '<path class="hfx-deep" d="' + roundRect(3, 22, 78, 11.5, 2.2) + '"/>' +
                '<path class="hfx-lite" d="' + stripes(23.5, 32, -2.4) + '"/>',
            arm: '<path class="hfx-deep hfx-edge" d="' + roundRect(3, 10, 78, 11.5, 2.2) + '"/>' +
                '<path class="hfx-lite" d="' + stripes(11.5, 20, 2.4) + '"/>'
        };
    }

    // ---------- the stage: one layer the size of the window, under the page content ----------
    // The hero has no background of its own, so the layer shows through it and sits behind its text and
    // cards. It is as wide as the window even where the page column is narrower, and it is moved with the
    // scroll position, so it leaves with the hero exactly as if it were inside it.
    var layer = document.createElement("div");
    layer.className = "hero-fx";
    layer.setAttribute("aria-hidden", "true");
    document.body.insertBefore(layer, scroller);

    var stage = { w: 0, h: 0, contentBottom: 0, clear: [], veils: [] };

    // an element's layout box in the layer's coordinates (the page's reveal transforms don't count)
    function boxOf(el) {
        var x = scroller.getBoundingClientRect().left + scroller.clientLeft, y = 0, n = el;
        while (n && n !== scroller) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
        return { l: x, t: y, r: x + el.offsetWidth, b: y + el.offsetHeight };
    }

    // moving the layer with the hero, two ways. follow() sets it from the scroll position on every scroll
    // event (a frame late at worst) and hides the layer once the hero is gone. tie() does the same move
    // as a scroll-linked animation where the browser has ScrollTimeline, so the compositor keeps the two
    // in step even while the main thread is busy; it then simply overrides what follow() writes.
    function follow() {
        var y = scroller.scrollTop, gone = y >= stage.h;
        layer.style.visibility = gone ? "hidden" : "";
        if (!gone) layer.style.transform = "translate3d(0," + (-y) + "px,0)";
    }

    var tied = null;
    function tie() {
        if (tied) tied.cancel();
        tied = null;
        if (typeof window.ScrollTimeline !== "function" || !stage.h) return;
        try {
            tied = layer.animate(
                [{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(0," + (-stage.h) + "px,0)" }],
                { timeline: new window.ScrollTimeline({ source: scroller, axis: "block" }), rangeStart: "0px", rangeEnd: stage.h + "px", fill: "both", easing: "linear" }
            );
        } catch (err) { tied = null; }
    }

    // the box of a centered line of text: as wide as the words, not as wide as its block
    function textBoxOf(el) {
        var b = boxOf(el);
        if (getComputedStyle(el).textAlign !== "center") return b;
        var range = document.createRange();
        range.selectNodeContents(el);
        var w = Math.min(range.getBoundingClientRect().width * 1.03, b.r - b.l), mid = (b.l + b.r) / 2;
        return { l: mid - w / 2, t: b.t, r: mid + w / 2, b: b.b };
    }

    var grow = function (b, dx, dy) { return { l: b.l - dx, t: b.t - dy, r: b.r + dx, b: b.b + dy }; };
    var overlaps = function (a, b) { return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t; };

    function measure() {
        stage.w = layer.clientWidth;
        stage.h = layer.clientHeight;

        var h1 = hero.querySelector(".home-title h1"), sub = hero.querySelector(".home-title p");
        var cue = hero.querySelector(".scroll-cue"), cards = [].slice.call(hero.querySelectorAll(".page-card"));
        var words = [h1, sub].filter(Boolean).map(textBoxOf);
        var link = cue ? grow(boxOf(cue), -10, -3) : null;

        stage.clear = words.concat(link ? [link] : [], cards.map(boxOf));
        stage.veils = [];
        if (words.length) {
            stage.veils.push({
                l: Math.min.apply(null, words.map(function (b) { return b.l; })),
                t: words[0].t,
                r: Math.max.apply(null, words.map(function (b) { return b.r; })),
                b: words[words.length - 1].b
            });
        }
        if (link) stage.veils.push(link);
        stage.contentBottom = stage.clear.reduce(function (m, b) { return Math.max(m, b.b); }, 0);
    }

    // ---------- the pile: a height map, so each piece lies on the floor or on what is under it ----------
    function Heap(width) {
        this.step = 3;
        this.top = new Float32Array(Math.ceil(width / this.step) + 2);
    }

    Heap.prototype.range = function (a, b) {
        var last = this.top.length - 1;
        return [clamp(Math.floor(a / this.step), 0, last), clamp(Math.ceil(b / this.step), 0, last)];
    };

    Heap.prototype.max = function (a, b) {
        var r = this.range(a, b), m = 0;
        for (var i = r[0]; i <= r[1]; i++) m = Math.max(m, this.top[i]);
        return m;
    };

    // where a flat piece w wide and th thick would come to rest if dropped at cx
    Heap.prototype.fit = function (cx, w, th) {
        var half = w / 2, end = w * 0.3;
        var left = this.max(cx - half, cx - half + end), right = this.max(cx + half - end, cx + half);
        var tilt = clamp(Math.atan2(right - left, w - end), -0.62, 0.62);
        var slope = Math.tan(tilt), base = -1e9, r = this.range(cx - half, cx + half);
        for (var i = r[0]; i <= r[1]; i++) base = Math.max(base, this.top[i] - slope * (i * this.step - cx));
        var thick = th / Math.cos(tilt);
        return { cx: cx, half: half, tilt: tilt, slope: slope, base: base, thick: thick, peak: base + Math.abs(slope) * half + thick };
    };

    Heap.prototype.lay = function (f) {
        var r = this.range(f.cx - f.half, f.cx + f.half);
        for (var i = r[0]; i <= r[1]; i++) {
            this.top[i] = Math.max(this.top[i], f.base + f.slope * (i * this.step - f.cx) + f.thick);
        }
    };

    // ---------- motion: each track gives the transform at time t (seconds since the start) ----------
    // light things (film, tickets, glasses): air drag, a little sway and tumble, one small hop on landing
    function flutter(p) {
        var hopV = p.bounce * p.speed, hopT = 2 * hopV / p.g;
        p.t0 = p.land - p.fall;
        p.t1 = p.land + Math.max(hopT, 0.55);
        p.marks = [p.land, p.land + hopT];
        return function (t) {
            var x = p.x, y = p.y, a = p.a;
            if (t < p.land) {
                var tau = t - p.t0, left = clamp(1 - tau / p.fall, 0, 1);
                y = p.y0 + p.vt * tau - (p.vt / p.k) * (1 - Math.exp(-p.k * tau));
                x = p.x + p.drift * left + p.sway * Math.sin(p.swayRate * tau + p.swayAt) * left * left;
                a = p.a + p.tip - p.spin * (p.land - t);
            } else {
                var s = t - p.land;
                if (s < hopT) y = p.y - (hopV * s - 0.5 * p.g * s * s);
                a = p.a + p.tip * Math.exp(-9 * s) * Math.cos(12 * s);
            }
            return place(x, y, a);
        };
    }

    // how long a fall with drag takes, and how fast it ends
    function dragFall(p, dist) {
        var lo = 0, hi = 8, at = function (tau) { return p.vt * tau - (p.vt / p.k) * (1 - Math.exp(-p.k * tau)); };
        for (var i = 0; i < 40; i++) { var m = (lo + hi) / 2; if (at(m) < dist) lo = m; else hi = m; }
        p.fall = hi;
        p.speed = p.vt * (1 - Math.exp(-p.k * hi));
    }

    // heavy things (clapperboard, popcorn, megaphone): plain gravity, two hops, a rock that dies away.
    // foot(a) is how far the lowest point of the shape is under its center when turned by a
    function thud(p) {
        var g2 = p.g * 1.1, v1 = p.bounce * p.g * p.fall, h1 = 2 * v1 / g2, v2 = v1 * p.bounce, h2 = 2 * v2 / g2;
        p.t0 = p.land - p.fall;
        p.t1 = p.land + Math.max(h1 + h2, 0.7);
        p.snap = p.land + h1;
        p.marks = [p.land, p.land + h1, p.land + h1 + h2];
        return function (t) {
            var s = t - p.land, a, y, x = p.x;
            if (s < 0) {
                var tau = t - p.t0;
                a = p.a + p.tip + p.spin * s;
                y = p.y0 + (p.floor - p.foot(p.a + p.tip) - p.y0) * (tau * tau) / (p.fall * p.fall);
                x = p.x + p.drift * (-s / p.fall);
            } else {
                var up = 0;
                if (s < h1) up = v1 * s - 0.5 * g2 * s * s;
                else if (s < h1 + h2) { var s2 = s - h1; up = v2 * s2 - 0.5 * g2 * s2 * s2; }
                a = p.a + p.tip * Math.exp(-6.5 * s) * Math.cos(10 * s);
                y = p.floor - p.foot(a) - up;
            }
            return place(x, y, a);
        };
    }

    // a kernel that jumps out of the popcorn box when it lands: one arc, one tiny hop
    function pop(p) {
        var vy = (p.y - p.fromY - 0.5 * p.g * p.dur * p.dur) / p.dur, hopT = 0.13, hopV = 0.5 * p.g * hopT;
        p.t1 = p.t0 + p.dur + hopT + 0.02;
        p.marks = [p.t0 + 0.06, p.t0 + p.dur, p.t0 + p.dur + hopT];
        return function (t) {
            var s = t - p.t0;
            if (s <= 0) return place(p.fromX, p.fromY, p.a - p.spin * p.dur, 0);
            if (s < p.dur) {
                return place(p.fromX + (p.x - p.fromX) * s / p.dur, p.fromY + vy * s + 0.5 * p.g * s * s,
                    p.a - p.spin * (p.dur - s), Math.min(1, s / 0.06));
            }
            var h = s - p.dur;
            return place(p.x, h < hopT ? p.y - (hopV * h - 0.5 * p.g * h * h) : p.y, p.a, 1);
        };
    }

    // a reel: it rolls, so its turn is always its travel divided by its radius
    function roll(p) {
        var dir = p.x1 > p.x0 ? 1 : -1, over = p.park ? 9 * dir * p.r / 60 : 0, settle = p.park ? 0.75 : 0;
        p.t1 = p.t0 + p.dur + settle;
        p.marks = [p.t0 + p.dur];
        return function (t) {
            var s = t - p.t0, x;
            if (s <= 0) x = p.x0;
            else if (s < p.dur) {
                var q = s / p.dur;
                x = p.x0 + (p.x1 + over - p.x0) * (p.park ? 1 - Math.pow(1 - q, 2.3) : q);
            } else {
                var w = s - p.dur;
                x = p.x1 + over * Math.exp(-5 * w) * Math.cos(9 * w);
            }
            return place(x, p.y, p.a + (x - p.x1) / p.r);
        };
    }

    // ---------- layout: where everything rests, and when it lands ----------
    function plan() {
        var rnd = seeded(SEED), W = stage.w, H = stage.h;
        var between = function (a, b) { return a + (b - a) * rnd(); };
        var flip = function () { return rnd() < 0.5 ? -1 : 1; };

        var phone = W < 700, mid = !phone && W < 1100;
        var u = phone ? 0.5 : mid ? 0.8 : clamp(W / 1440, 0.9, 1.1);
        var floor = H - 2, room = floor - stage.contentBottom;
        if (!phone && room < 170 * u) u *= clamp(room / (170 * u), 0.6, 1);
        var tall = room >= 116 * u;                       // room for the standing props
        var pileMax = phone ? clamp(room - 6, 15, 34) : clamp(room - 18, 24, 54 * u);
        var blocked = function (b) { return stage.clear.some(function (c) { return overlaps(b, c); }); };
        var out = { back: [], props: [], front: [], top: [], reels: [] };

        // reels: the big one rolls in from the right and parks on the left, the small one the other way.
        // with no clear spot to park (a short phone screen), a reel just rolls through and leaves
        function reel(size, side, film, t0, dur, turn) {
            var d = size, x = 0, park = false;
            for (var tries = 0; tries < 4; tries++) {            // a smaller reel may fit where the full size does not
                x = side < 0 ? d / 2 + Math.max(4, 22 * u) : W - d / 2 - Math.max(4, 36 * u);
                park = !blocked({ l: x - d / 2 - 2, t: floor - d, r: x + d / 2 + 2, b: floor });
                if (park) break;
                d *= 0.86;
            }
            if (!park) { d = size; x = side < 0 ? -d : W + d; }      // its resting place is off the edge
            var p = { x0: side < 0 ? W + d : -d, x1: x, y: floor - d / 2, r: d / 2, a: turn, t0: t0, dur: dur, park: park };
            out.reels.push({ art: reelArt(film), s: d / 100, x: x, y: p.y, a: turn, track: roll(p), p: p });
            return park ? { l: x - d / 2, r: x + d / 2 } : null;
        }
        var bigAt = reel(phone ? 50 : 126 * u, -1, 40, 0.15, 2.3, 0.35);     // a full reel
        var smallAt = reel(phone ? 38 : 84 * u, 1, 14, 0.6, 1.95, -0.2);      // an empty one: you see through it

        // the open stretch of floor between the two reels
        var from = bigAt ? bigAt.r + 14 * u : 10, to = smallAt ? smallAt.l - 14 * u : W - 10;
        var along = function (f) { return from + (to - from) * f; };

        // standing props, heavy: they thud down between the back and the front of the pile
        var keepOff = [];                                 // stretches of floor the front pieces stay away from
        if (smallAt) keepOff.push([smallAt.l + 8 * u, smallAt.r - 8 * u]);   // so the empty reel stays see-through
        function prop(art, size, f, land, tip, spin, tilt) {
            var s = u * size, cx = art.w / 2, cy = art.h / 2, rest = (art.lean || 0) + (tilt || 0);
            var foot = function (a) {
                var m = -1e9, sin = Math.sin(a), cos = Math.cos(a);
                art.hull.forEach(function (h) { m = Math.max(m, ((h[0] - cx) * sin + (h[1] - cy) * cos) * s); });
                return m;
            };
            var x = along(f), g = 2.5 * H, y0 = -art.h * s;
            var p = { x: x, a: rest, floor: floor, foot: foot, y0: y0, g: g, land: land, tip: tip, spin: spin, bounce: 0.25, drift: between(-30, 30) * u };
            p.fall = Math.sqrt(2 * (floor - foot(rest + tip) - y0) / g);
            var item = { art: art, s: s, x: x, y: floor - foot(rest), a: rest, track: thud(p), p: p };
            out.props.push(item);
            keepOff.push([x - art.w * s * 0.5 + 5 * u, x + art.w * s * 0.5 - 5 * u]);
            return item;
        }
        // three kernels jump out of the popcorn box as it lands and stay where they fall
        function spill(box) {
            [[-1, 54], [1, 50], [1, 80]].forEach(function (k, n) {
                var art = kernelArt(), s = u * 1.3, a = between(-1.2, 1.2), x = box.x + k[0] * (k[1] + between(-5, 5)) * u;
                var p = {
                    fromX: box.x + k[0] * 12 * u, fromY: box.y - box.art.h * box.s * 0.3, x: x, y: floor - art.h * s * 0.46, a: a,
                    t0: box.p.land + n * 0.03, dur: between(0.42, 0.54), g: 2.5 * H, spin: k[0] * between(4, 8)
                };
                out.top.push({ art: art, s: s, x: x, y: p.y, a: a, rest: place(x, p.y, a, 1), track: pop(p), p: p });
            });
        }
        if (tall && !phone) {
            if (mid) {
                spill(prop(popcornArt(), 1.2, 0.2, 1.5, 0.2, 0.5, 0.03));
                prop(clapperArt(), 1.2, 0.8, 2.55, -0.24, 0.3, -0.02).clap = true;
            } else {
                prop(megaphoneArt(), 1.35, 0.125, 1.2, 0.5, 2.6);
                spill(prop(popcornArt(), 1.25, 0.365, 1.6, -0.2, -0.5, 0.03));
                prop(clapperArt(), 1.28, 0.86, 2.55, -0.24, 0.3, -0.02).clap = true;
            }
        }

        // the pile, in two sheets (back and front). each piece of film is one shot, and 1 in 20 is orange
        var total = phone ? 20 : mid ? 40 : 60, cuts = Math.round(total / CUT_SHARE), grey = total - cuts;
        var backN = Math.round(grey * 0.56), frontN = grey - backN;
        var cutSpots = cuts === 3 ? [0.245, 0.505, 0.725] : cuts === 2 ? [0.4, 0.66] : [0.62];
        var cutLands = cuts === 3 ? [1.7, 2.35, 2.95] : cuts === 2 ? [1.9, 2.9] : [2.6];

        function film(tone, scale) {
            var pick = rnd(), cells = phone ? (pick < 0.8 ? 1 : 2) : (pick < 0.56 ? 1 : pick < 0.87 ? 2 : 3);
            return { art: filmArt(cells), s: scale, tone: tone };
        }

        function sheet(heap, list, landFrom, landTo, into, avoid) {
            list.forEach(function (it, i) {
                var w = it.art.w * it.s, th = it.art.h * it.s, lo = 6 + w / 2, hi = W - 6 - w / 2, best = null;
                var fixed = it.spot !== undefined;
                var free = function (cx) { return !avoid.some(function (z) { return cx + w / 2 > z[0] + 3 && cx - w / 2 < z[1] - 3; }); };
                // a few tries each, more while the best one would poke above the pile
                for (var k = 0; k < 120 && (k < 10 || !best || (best.peak > pileMax && k < 60)); k++) {
                    var cx = fixed ? clamp(along(it.spot) + (k ? between(-20, 20) * u : 0), lo, hi) : between(lo, hi);
                    if (!fixed && !free(cx)) continue;
                    var f = heap.fit(cx, w, th), lean = Math.abs(f.tilt);
                    // low is good; lying dead flat on top of another piece looks like bricks, a slight lean looks dropped
                    var cost = f.peak + (fixed ? lean * 40 : f.base > 3 && lean < 0.1 ? th * 1.5 : lean > 0.1 && lean < 0.5 ? -th * 0.35 : 0);
                    if (!best || cost < best.cost) { best = f; best.cost = cost; }
                }
                if (!best) best = heap.fit(between(lo, hi), w, th);
                heap.lay(best);
                if (fixed) avoid.push([best.cx - w / 2, best.cx + w / 2]);

                var p = {
                    x: best.cx, y: floor - best.base - best.thick / 2, a: -best.tilt + between(-0.03, 0.03) * (fixed ? 2 : 1),
                    land: (it.land || landFrom + (landTo - landFrom) * (i + between(0, 0.7)) / list.length) * 0.45,
                    y0: -(w + th) / 2 - 6, vt: H * between(2.5, 3.4), k: between(1.2, 1.8), g: 6 * H,
                    drift: between(-64, 64) * (phone ? 0.4 : u), sway: between(6, 17) * (phone ? 0.5 : u),
                    swayRate: between(4, 7.5), swayAt: between(0, 6.28),
                    spin: flip() * between(1.3, 4.2), tip: flip() * between(0.16, 0.55), bounce: between(0.13, 0.25)
                };
                dragFall(p, p.y - p.y0);
                into.push({ art: it.art, s: it.s, tone: it.tone, x: p.x, y: p.y, a: p.a, track: flutter(p), p: p });
            });
        }

        var i, backList = [], frontList = [], topList = [];
        for (i = 0; i < backN; i++) backList.push(film("far", 0.7 * u));
        for (i = 0; i < frontN; i++) frontList.push(rnd() < 0.3 ? film("near", 1.06 * u) : film("mid", 0.88 * u));
        if (mid) backList.splice(Math.floor(backN * 0.45), 0, { art: ticketArt(), s: 0.8 * u, tone: "far" });
        if (!phone && !mid) frontList.splice(Math.floor(frontN * 0.3), 0, { art: ticketArt(), s: u, tone: "mid" });

        // the pieces with a set place lie on the bare floor and nothing lands on them: the orange ones
        // (their landings spread through the rain so each one is seen) and the 3D glasses
        cutSpots.forEach(function (spot, c) {
            topList.push({ art: filmArt(phone ? 1 : 2), s: u * 1.12, tone: "cut", spot: spot, land: cutLands[c] });
        });
        if (tall && !phone && !mid) topList.push({ art: glassesArt(), s: u * 1.05, spot: 0.62, land: 2.05 });

        var frontHeap = new Heap(W);
        sheet(frontHeap, topList, 0, 0, out.top, keepOff);
        sheet(new Heap(W), backList, 0.9, 2.5, out.back, []);
        sheet(frontHeap, frontList, 1.05, 2.9, out.front, keepOff);
        return out.back.concat(out.props, out.front, out.top, out.reels);
    }

    // ---------- build: one element per sprite, resting where it will end up ----------
    var items = [], anims = [], playing = 0, runs = 0, started = false, heroInView = true, lastSize = "";

    function svg(art, html) {
        return '<svg viewBox="' + (art.box || "0 0 " + art.w + " " + art.h) + '" focusable="false">' + html + "</svg>";
    }

    function build() {
        measure();
        follow();
        tie();
        lastSize = stage.w + "x" + stage.h;
        items = plan();
        layer.textContent = "";
        items.forEach(function (it) {
            var el = it.el = document.createElement("div"), w = it.art.w * it.s, h = it.art.h * it.s;
            el.className = "hero-fx__s" + (it.tone ? " hero-fx__s--" + it.tone : "");
            el.style.cssText = "width:" + n2(w) + "px;height:" + n2(h) + "px;margin:" + n2(-h / 2) + "px 0 0 " + n2(-w / 2) + "px";
            el.innerHTML = svg(it.art, it.art.html);
            if (it.art.arm) {
                it.arm = document.createElement("div");
                it.arm.className = "hero-fx__arm";
                it.arm.style.transformOrigin = n2(it.art.hinge[0] * it.s) + "px " + n2(it.art.hinge[1] * it.s) + "px";
                it.arm.innerHTML = svg(it.art, it.art.arm);
                el.appendChild(it.arm);
            }
            el.style.transform = it.rest || place(it.x, it.y, it.a);
            layer.appendChild(el);
        });
        stage.veils.forEach(function (b) {
            var v = document.createElement("div"), w = (b.r - b.l) * 1.7 + 40, h = (b.b - b.t) * 2.5 + 20;
            v.className = "hero-fx__veil";
            v.style.cssText = "width:" + n2(w) + "px;height:" + n2(h) + "px;transform:translate(" + n2((b.l + b.r - w) / 2) + "px," + n2((b.t + b.b - h) / 2) + "px)";
            layer.appendChild(v);
        });
    }

    // sample a track into keyframes: 40 a second, plus the exact moments of impact so no bounce is clipped
    function keyframes(it) {
        var p = it.p, times = [], t;
        for (t = p.t0; t < p.t1 - 0.012; t += 0.025) times.push(t);
        p.marks.forEach(function (m) { if (m > p.t0 + 0.004 && m < p.t1 - 0.004) times.push(m); });
        times.sort(function (a, b) { return a - b; });
        var frames = [], last = -1;
        times.forEach(function (time) {
            var offset = (time - p.t0) / (p.t1 - p.t0);
            if (offset - last < 0.0015) return;
            frames.push({ offset: offset, transform: it.track(time) });
            last = offset;
        });
        frames[0].offset = 0;
        frames.push({ offset: 1, transform: it.rest || place(it.x, it.y, it.a) });
        return frames;
    }

    function stop() {
        playing = 0;
        anims.forEach(function (a) { a.cancel(); });
        anims = [];
        layer.classList.remove("is-playing");
    }

    // the whole drop plays SPEED times faster than the physics clock (same paths, just quicker)
    var SPEED = 1.25, MS = 1000 / SPEED;

    function play() {
        stop();
        if (reduceMotion.matches || !items.length) return;
        var run = playing = ++runs;
        layer.classList.add("is-playing");
        items.forEach(function (it) {
            var p = it.p, opts = { delay: p.t0 * MS, duration: (p.t1 - p.t0) * MS, fill: "backwards", easing: "linear" };
            anims.push(it.el.animate(keyframes(it), opts));
            if (it.arm && it.clap) {
                // open on the way down, snaps shut on the second touch, one small rebound
                var end = p.snap + 0.22, at = function (time) { return time / end; };
                anims.push(it.arm.animate([
                    { offset: 0, transform: "rotate(-25deg)" },
                    { offset: at(p.snap - 0.075), transform: "rotate(-25deg)", easing: "cubic-bezier(0.5, 0, 1, 0.5)" },
                    { offset: at(p.snap), transform: "rotate(0deg)", easing: "ease-out" },
                    { offset: at(p.snap + 0.07), transform: "rotate(-5deg)", easing: "ease-in" },
                    { offset: 1, transform: "rotate(0deg)" }
                ], { duration: end * MS, fill: "backwards" }));
            }
        });
        Promise.all(anims.map(function (a) { return a.finished; })).then(function () {
            if (playing === run) stop();
        }, function () { });
        if (document.hidden || !heroInView) hold(true);
    }

    function hold(on) {
        anims.forEach(function (a) {
            if (on && a.playState === "running") a.pause();
            else if (!on && a.playState === "paused") a.play();
        });
    }

    // ---------- wiring ----------
    // pause while the tab is hidden or the hero is scrolled away, carry on when it is back
    document.addEventListener("visibilitychange", function () { hold(document.hidden || !heroInView); });
    // (the 1px margin: with the next section snapped into place the hero still touches the top edge of
    // the scroller, and an observer counts touching as "in view")
    new IntersectionObserver(function (entries) {
        heroInView = entries[entries.length - 1].isIntersecting;
        hold(document.hidden || !heroInView);
    }, { root: scroller, rootMargin: "-1px 0px 0px 0px" }).observe(hero);

    scroller.addEventListener("scroll", follow, { passive: true });

    // a new size gets a fresh layout, already at rest (no replay)
    new ResizeObserver(function () {
        if (!started || layer.clientWidth + "x" + layer.clientHeight === lastSize) return;
        stop();
        build();
    }).observe(layer);

    if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", function () { if (reduceMotion.matches) stop(); });

    // replay on purpose: click the brand while already at the top
    var brand = document.querySelector(".home-nav .brand");
    if (brand) brand.addEventListener("click", function () { if (scroller.scrollTop < 4) play(); });
    window.heroFx = { replay: play };

    // start once the text has its real font (the pile is fitted under it), or after 0.4 s at the latest
    function start() {
        if (started) return;
        started = true;
        build();
        play();
    }
    var faces = [".home-title h1", ".home-title p", ".page-card .sub", ".scroll-cue"].map(function (sel) {
        var el = hero.querySelector(sel);
        if (!el || !document.fonts || !document.fonts.load) return null;
        var cs = getComputedStyle(el);
        return document.fonts.load(cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily).catch(function () { });
    });
    Promise.all(faces).then(start);
    setTimeout(start, 400);
})();

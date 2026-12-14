// Layout: cuts the drawing into pieces and, for each piece, looks for a disc rotation
// angle where its slot doesn't collide with the others.
//
// Conventions (mm, y up, origin = disc center):
//  - "paper": fixed coordinates of the drawing under the disc.
//  - "disc": coordinates on the disc itself. If the disc is rotated by θ (counterclockwise),
//    a disc point q appears on the paper at R(θ)·q, so the slot of a piece
//    assigned to θ is R(-θ)·piece.
//  - The notch for the position with rotation θ is at angle 90°-θ on the disc
//    (it sits at the top, facing the holder's mark, when the disc is rotated by θ).
(function (root) {
  'use strict';
  var D2R = Math.PI / 180;
  var LABEL_SMALL = 0.8;   // scale of the fallback number when a full-size one doesn't fit
  var LEADER_DIST = [6.5, 9, 12, 15.5, 20, 25];   // how far (mm) a number with an arrow may sit from its slot

  function plen(p) { var s = 0; for (var i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; }
  function rot(p, a) { var c = Math.cos(a), s = Math.sin(a); return [c * p[0] - s * p[1], s * p[0] + c * p[1]]; }

  // Resamples a polyline every `step` mm (keeps the endpoints)
  function resample(p, step) {
    if (p.length < 2) return p.map(function (a) { return a.slice(); });
    var out = [p[0].slice()], acc = 0;
    for (var i = 1; i < p.length; i++) {
      var a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      var t = step - acc;
      while (t <= L) { out.push([a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L]); t += step; }
      acc = L - (t - step);
    }
    var last = p[p.length - 1], o = out[out.length - 1];
    if (Math.hypot(last[0] - o[0], last[1] - o[1]) > 1e-6) out.push(last.slice());
    return out;
  }

  // Cuts the polyline at arc length `at`
  function splitAt(p, at) {
    var acc = 0;
    for (var i = 1; i < p.length; i++) {
      var a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + L >= at) {
        var t = L > 0 ? (at - acc) / L : 0, m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        return [p.slice(0, i).concat([m]), [m].concat(p.slice(i))];
      }
      acc += L;
    }
    return [p, [p[p.length - 1]]];
  }
  function splitN(p, n) {
    var L = plen(p), out = [], rest = p;
    for (var k = 1; k < n; k++) {
      var parts = splitAt(rest, L / n);
      out.push(parts[0]); rest = parts[1];
    }
    out.push(rest);
    return out;
  }

  // Does the piece touch itself? (it would form an island or a fragile tab)
  // Returns the arc length where it should be cut, or -1.
  function selfContact(p, minDist) {
    var s = resample(p, 0.3), arc = [0];
    for (var i = 1; i < s.length; i++) arc.push(arc[i - 1] + Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]));
    var sep = Math.max(2.2 * minDist, minDist + 1);
    var best = -1, bestD = Infinity;
    for (i = 0; i < s.length; i++) for (var j = i + 1; j < s.length; j++) {
      if (arc[j] - arc[i] < sep) continue;
      var d = Math.hypot(s[j][0] - s[i][0], s[j][1] - s[i][1]);
      if (d < minDist && d < bestD) { bestD = d; best = (arc[i] + arc[j]) / 2; }
    }
    return best;
  }

  // Spatial grid of points from slots already placed
  function Grid(cell) { this.cell = cell; this.map = new Map(); }
  Grid.prototype.key = function (x, y) { return Math.floor(x / this.cell) * 73856093 ^ Math.floor(y / this.cell) * 19349663; };
  Grid.prototype.add = function (x, y, id) {
    var k = this.key(x, y), a = this.map.get(k);
    if (!a) { a = []; this.map.set(k, a); }
    a.push(x, y, id);
  };
  Grid.prototype.near = function (x, y, r) {
    // is there any point closer than r?
    var c = this.cell, n = Math.ceil(r / c), cx = Math.floor(x / c), cy = Math.floor(y / c), r2 = r * r;
    for (var i = -n; i <= n; i++) for (var j = -n; j <= n; j++) {
      var a = this.map.get((cx + i) * 73856093 ^ (cy + j) * 19349663);
      if (!a) continue;
      for (var k = 0; k < a.length; k += 3) {
        var dx = a[k] - x, dy = a[k + 1] - y;
        if (dx * dx + dy * dy < r2) return true;
      }
    }
    return false;
  };

  // Joins chains that meet at the same node following the straightest direction,
  // to avoid loose bits at crossings.
  function mergeChains(polys, tol, tinyLen) {
    var chains = polys.filter(function (p) { return p.length >= 2; }).map(function (p) { return p.slice(); });
    var dots = polys.filter(function (p) { return p.length < 2; });
    function key(q) { return Math.round(q[0] / tol) + ',' + Math.round(q[1] / tol); }
    function dir(p, atStart) {
      // direction leaving the node, measured ~2 mm into the chain
      var a = atStart ? p[0] : p[p.length - 1], acc = 0, i = atStart ? 1 : p.length - 2, b = a;
      while (i >= 0 && i < p.length) { b = p[i]; acc = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc > 2) break; i += atStart ? 1 : -1; }
      var l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    }
    var changed = true;
    while (changed) {
      changed = false;
      var ends = {};
      chains.forEach(function (c, i) {
        if (Math.hypot(c[0][0] - c[c.length - 1][0], c[0][1] - c[c.length - 1][1]) < tol) return; // closed loop
        (ends[key(c[0])] = ends[key(c[0])] || []).push({ i: i, start: true });
        (ends[key(c[c.length - 1])] = ends[key(c[c.length - 1])] || []).push({ i: i, start: false });
      });
      var best = null;
      Object.keys(ends).forEach(function (k) {
        var e = ends[k];
        if (e.length < 2) return;
        for (var a = 0; a < e.length; a++) for (var b = a + 1; b < e.length; b++) {
          if (e[a].i === e[b].i) continue;
          var da = dir(chains[e[a].i], e[a].start), db = dir(chains[e[b].i], e[b].start);
          var straight = -(da[0] * db[0] + da[1] * db[1]);    // 1 = they continue in a straight line
          // very short bits are attached to their neighbor even if they form a corner
          var tiny = plen(chains[e[a].i]) < tinyLen || plen(chains[e[b].i]) < tinyLen;
          var sc = tiny ? straight + 2 : straight;
          if ((straight > 0.35 || tiny) && (!best || sc > best.s)) best = { s: sc, a: e[a], b: e[b] };
        }
      });
      if (best) {
        var A = chains[best.a.i], B = chains[best.b.i];
        if (best.a.start) A = A.slice().reverse();
        if (!best.b.start) B = B.slice().reverse();
        var merged = A.concat(B.slice(1));
        chains = chains.filter(function (_, k) { return k !== best.a.i && k !== best.b.i; });
        chains.push(merged);
        changed = true;
      }
    }
    return chains.concat(dots);
  }

  // Raster occupancy grid (for numbers)
  function Occ(R, cell) { this.cell = cell; this.n = Math.ceil(2 * R / cell) + 2; this.R = R; this.a = new Uint8Array(this.n * this.n); }
  Occ.prototype.idx = function (x, y) {
    var i = Math.floor((x + this.R) / this.cell), j = Math.floor((y + this.R) / this.cell);
    return (i < 0 || j < 0 || i >= this.n || j >= this.n) ? -1 : j * this.n + i;
  };
  Occ.prototype.get = function (x, y) { var k = this.idx(x, y); return k >= 0 && this.a[k] === 1; };
  Occ.prototype.markDisk = function (x, y, r) {
    var c = this.cell;
    for (var yy = y - r - c; yy <= y + r + c; yy += c) for (var xx = x - r - c; xx <= x + r + c; xx += c) {
      if ((xx - x) * (xx - x) + (yy - y) * (yy - y) > (r + c) * (r + c)) continue;
      var k = this.idx(xx, yy); if (k >= 0) this.a[k] = 1;
    }
  };
  Occ.prototype.boxPoints = function (cx, cy, ang, bw, bh) {
    var c = Math.cos(ang), s = Math.sin(ang), st = this.cell * 0.7, out = [];
    for (var v = -bh / 2; v <= bh / 2 + 1e-9; v += st) for (var u = -bw / 2; u <= bw / 2 + 1e-9; u += st) out.push([cx + c * u - s * v, cy + s * u + c * v]);
    return out;
  };
  Occ.prototype.boxFree = function (cx, cy, ang, bw, bh, rLimit, extraOk) {
    // quick reject on the center and the corners before sampling the whole box
    var c0 = Math.cos(ang) / 2, s0 = Math.sin(ang) / 2;
    if (this.get(cx, cy) || this.get(cx + c0 * bw - s0 * bh, cy + s0 * bw + c0 * bh) || this.get(cx - c0 * bw - s0 * bh, cy - s0 * bw + c0 * bh) ||
      this.get(cx + c0 * bw + s0 * bh, cy + s0 * bw - c0 * bh) || this.get(cx - c0 * bw + s0 * bh, cy - s0 * bw - c0 * bh)) return false;
    var P = this.boxPoints(cx, cy, ang, bw, bh);
    for (var i = 0; i < P.length; i++) {
      var x = P[i][0], y = P[i][1];
      if (x * x + y * y > rLimit * rLimit) return false;
      if (this.get(x, y)) return false;
      if (extraOk && !extraOk(x, y)) return false;
    }
    return true;
  };
  Occ.prototype.markBox = function (cx, cy, ang, bw, bh) {
    var self = this;
    this.boxPoints(cx, cy, ang, bw, bh).forEach(function (q) { var k = self.idx(q[0], q[1]); if (k >= 0) self.a[k] = 1; });
  };

  /**
   * Places the drawing (polylines in image px) on the paper.
   * p: { sizeMm, rMax, dirDeg, offsetMm (null=auto) }
   */
  function placeDrawing(polylines, p) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    polylines.forEach(function (pl) { pl.forEach(function (q) { minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]); }); });
    var w = maxX - minX, h = maxY - minY, cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    if (p.autoSize) {
      // the largest size that keeps the drawing inside the ring [rMin, rMax]
      var lo = 5, hi = 2 * p.rMax;
      for (var it0 = 0; it0 < 30; it0++) {
        var mid0 = (lo + hi) / 2, t = placeDrawing(polylines, Object.assign({}, p, { autoSize: false, sizeMm: mid0, offsetMm: null }));
        if (!t.warn.length && t.rMinActual >= p.rMin) lo = mid0; else hi = mid0;
      }
      return placeDrawing(polylines, Object.assign({}, p, { autoSize: false, sizeMm: Math.floor(lo * 2) / 2, offsetMm: null }));
    }
    var size = p.sizeMm, s = size / Math.max(w, h, 1e-9);
    // centered on the origin, y up
    var base = polylines.map(function (pl) { return pl.map(function (q) { return [(q[0] - cx) * s, -(q[1] - cy) * s]; }); });
    var u = [Math.cos(p.dirDeg * D2R), Math.sin(p.dirDeg * D2R)];
    function maxR(d) {
      var m = 0;
      base.forEach(function (pl) { pl.forEach(function (q) { m = Math.max(m, Math.hypot(q[0] + u[0] * d, q[1] + u[1] * d)); }); });
      return m;
    }
    var scaleFix = 1, warn = [];   // warnings as { key, vars }, translated by the interface
    // too big to fit anywhere? (an explicit offset can fit a drawing that wouldn't fit centered)
    var mr0 = p.offsetMm != null ? Math.min(maxR(0), maxR(p.offsetMm)) : maxR(0);
    if (mr0 + p.slotW / 2 > p.rMax + 1e-6) {
      scaleFix = (p.rMax - p.slotW / 2) / mr0;
      base = base.map(function (pl) { return pl.map(function (q) { return [q[0] * scaleFix, q[1] * scaleFix]; }); });
      warn.push({ key: 'warn.shrunk', vars: { size: (size * scaleFix).toFixed(1) } });
    }
    var d;
    if (p.offsetMm == null) {
      var lo = 0, hi = p.rMax;
      for (var it = 0; it < 40; it++) { var mid = (lo + hi) / 2; if (maxR(mid) + p.slotW / 2 <= p.rMax) lo = mid; else hi = mid; }
      d = lo;
    } else {
      d = p.offsetMm;
      if (maxR(d) + p.slotW / 2 > p.rMax + 1e-6) warn.push({ key: 'warn.outside', vars: { r: p.rMax.toFixed(1) } });
    }
    var placed = base.map(function (pl) { return pl.map(function (q) { return [q[0] + u[0] * d, q[1] + u[1] * d]; }); });
    var bw = w * s * scaleFix, bh = h * s * scaleFix, rMinActual = Infinity;
    placed.forEach(function (pl) { pl.forEach(function (q) { rMinActual = Math.min(rMinActual, Math.hypot(q[0], q[1])); }); });
    rMinActual -= p.slotW / 2;
    return {
      polylines: placed, offset: d, sizeMm: size * scaleFix, warn: warn, rMinActual: rMinActual,
      bbox: [u[0] * d - bw / 2, u[1] * d - bh / 2, u[0] * d + bw / 2, u[1] * d + bh / 2]
    };
  }

  /**
   * Automatic placement: looks for where the disc center can sit (anywhere, also inside a
   * blank area of the drawing) so that every stroke stays in the ring [rMin, rMax] at the
   * largest possible size. Returns up to `max` distinct candidates, largest first, as
   * { sizeMm, dirDeg, offsetMm } ready for placeDrawing.
   * p: { rMin, rMax, slotW }
   */
  function autoPlacements(polylines, p, max) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, pts = [];
    polylines.forEach(function (pl) { pl.forEach(function (q) { minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]); }); });
    var w = maxX - minX, h = maxY - minY, side = Math.max(w, h, 1e-9), cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    polylines.forEach(function (pl) { resample(pl, side / 250).forEach(function (q) { pts.push(q[0], q[1]); }); });
    var rIn = p.rMin + p.slotW / 2, rOut = p.rMax - p.slotW / 2;
    // largest size (mm) with the disc center at image point (x, y); 0 if the center isn't free enough
    function sizeAt(x, y) {
      var dmax = 0, dmin = Infinity;
      for (var i = 0; i < pts.length; i += 2) {
        var d = (pts[i] - x) * (pts[i] - x) + (pts[i + 1] - y) * (pts[i + 1] - y);
        if (d > dmax) dmax = d;
        if (d < dmin) dmin = d;
      }
      dmax = Math.sqrt(dmax); dmin = Math.sqrt(dmin);
      return rIn * dmax <= rOut * dmin ? rOut / dmax * side : 0;
    }
    var n = 56, step = 1.6 * side / n, cells = [];
    for (var j = 0; j <= n; j++) for (var i = 0; i <= n; i++) {
      var x = cx - 0.8 * side + i * step, y = cy - 0.8 * side + j * step, s = sizeAt(x, y);
      if (s > 0) cells.push({ x: x, y: y, s: s });
    }
    cells.sort(function (a, b) { return b.s - a.s; });
    var out = [];
    for (var k = 0; k < cells.length && out.length < (max || 3); k++) {
      var c = cells[k];
      if (out.some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) < 0.2 * side; })) continue;
      // refine around the cell
      for (var st = step / 2; st > step / 40; st /= 2) {
        var moved = true;
        while (moved) {
          moved = false;
          [[st, 0], [-st, 0], [0, st], [0, -st]].forEach(function (d) {
            var s2 = sizeAt(c.x + d[0], c.y + d[1]);
            if (s2 > c.s) { c = { x: c.x + d[0], y: c.y + d[1], s: s2 }; moved = true; }
          });
        }
      }
      out.push(c);
    }
    return out.map(function (c) {
      var sc = c.s / side, dx = (cx - c.x) * sc, dy = (c.y - cy) * sc;   // where the drawing's center lands (y up)
      return { sizeMm: Math.floor(c.s * 2 - 0.02) / 2, dirDeg: Math.round(((Math.atan2(dy, dx) / D2R) + 360) % 360 * 10) / 10, offsetMm: Math.round(Math.hypot(dx, dy) * 100) / 100 };
    });
  }

  /**
   * Cuts into pieces and assigns rotations.
   * p: { slotW, gap, maxLen, angleStep, minSepDeg, maxPerPos (0 = no limit), rMax, labelClear }
   */
  function layout(polylines, p) {
    var minD = p.slotW + p.gap;                       // minimum distance between slot centerlines
    var pieces = [];
    polylines = mergeChains(polylines, 0.25, 2 * p.slotW);
    polylines.forEach(function (pl) {
      if (pl.length === 1 || plen(pl) < 0.05) { pieces.push([pl[0]]); return; }
      var L = plen(pl), closed = Math.hypot(pl[0][0] - pl[pl.length - 1][0], pl[0][1] - pl[pl.length - 1][1]) < minD;
      var n = Math.max(closed ? 2 : 1, Math.ceil(L / p.maxLen));
      splitN(pl, n).forEach(function (q) { pieces.push(q); });
    });
    // cut pieces that touch themselves
    var queue = pieces.slice(), ok = [];
    while (queue.length) {
      var pc = queue.pop();
      if (pc.length > 1) {
        var at = selfContact(pc, minD);
        if (at > 0) { var sp = splitAt(pc, at); queue.push(sp[0], sp[1]); continue; }
      }
      ok.push(pc);
    }
    var removed = {};
    pieces = ok.map(function (q) { return { pts: q, len: plen(q), samples: resample(q, 0.35) }; });
    // Tiny pieces already covered by their neighbors' rounded ends → dropped
    var cov = new Grid(p.slotW);
    pieces.forEach(function (pc, i) { pc.samples.forEach(function (q) { cov.add(q[0], q[1], i); }); });
    pieces = pieces.filter(function (pc, i) {
      if (pc.len > p.slotW * 0.9) return true;
      var covered = pc.samples.every(function (q) {
        var c = cov.cell, cx = Math.floor(q[0] / c), cy = Math.floor(q[1] / c);
        for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) {
          var arr = cov.map.get((cx + a) * 73856093 ^ (cy + b) * 19349663);
          if (!arr) continue;
          for (var k = 0; k < arr.length; k += 3) if (arr[k + 2] !== i && !removed[arr[k + 2]] && Math.hypot(arr[k] - q[0], arr[k + 1] - q[1]) < p.slotW * 0.3) return true;
        }
        return false;
      });
      if (covered) removed[i] = true;
      return !covered;
    });
    pieces.sort(function (a, b) { return b.len - a.len; });

    var grid = new Grid(minD), used = [], angles = [];
    var maxPer = p.maxPerPos > 0 ? p.maxPerPos : Infinity, fineAngles = [];
    for (var kA = 0, nA = Math.round(360 / p.angleStep); kA < nA; kA++) fineAngles.push(kA * p.angleStep);
    if (maxPer < Infinity) {
      // few slots per number means many positions: a regular grid uses every spot on the rim
      // (freely chosen angles leave gaps too narrow for another notch)
      var nL = Math.max(1, Math.floor(360 / p.minSepDeg + 1e-9));
      for (var kL = 0; kL < nL; kL++) angles.push(kL * 360 / nL);
    } else angles = fineAngles;
    var lw = p.leaderW || 0.6;
    var R = p.diameter / 2, rLab = R - p.rimZone, slotEdge = p.slotW / 2, lm = slotEdge + p.labelMargin;
    var occSlot = new Occ(R, 0.25), occLab = new Occ(R, 0.25);
    // occFar: other slots and numbers with a wide margin, so a number clearly belongs to its own slot
    var clear = p.labelClear || 0, occFar = new Occ(R, 0.25);
    var lbw = p.labelBox[0], lbh = p.labelBox[1];
    var placedList = [], failed = [], queue2 = pieces.slice();
    function angDist(a, b) { var d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); }
    function rotS(pc, th) {
      var a = -th * D2R, c = Math.cos(a), s = Math.sin(a);
      return pc.samples.map(function (q) { return [c * q[0] - s * q[1], s * q[0] + c * q[1]]; });
    }
    function fits(S, dist) {
      for (var i = 0; i < S.length; i++) {
        if (grid.near(S[i][0], S[i][1], dist)) return false;
        if (occLab.get(S[i][0], S[i][1])) return false;
      }
      return true;
    }
    // Looks for a spot for the number next to the slot (rotated to read upright
    // when that position is at the top).
    // pass 'clear': next to its slot and clear of the others; 'leader': farther away, in a free
    // area, with an arrow to the slot; 'near': anywhere free next to it; 'small': last resort,
    // a smaller number (LABEL_SMALL)
    function findLabel(S, th, pass) {
      if (pass === 'leader') return findLeader(S, th);
      var strict = pass === 'clear', sc = pass === 'small' ? LABEL_SMALL : 1, bw = lbw * sc, bh = lbh * sc;
      var ang = -th * D2R, ax = [Math.cos(ang), Math.sin(ang)], ay = [-Math.sin(ang), Math.cos(ang)];
      var L = S.length, cands = [], idxs = [];
      for (var j = 0; j < L; j += 2) idxs.push(j);
      if (idxs[idxs.length - 1] !== L - 1) idxs.push(L - 1);
      idxs.forEach(function (i) {
        var a = S[Math.max(0, i - 1)], b = S[Math.min(L - 1, i + 1)];
        var tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty);
        var normals = tl < 1e-9 ? [[1, 0], [0, 1], [-1, 0], [0, -1], [0.71, 0.71], [-0.71, 0.71], [0.71, -0.71], [-0.71, -0.71]] : [[-ty / tl, tx / tl], [ty / tl, -tx / tl]];
        if (tl >= 1e-9 && (i === 0 || i === L - 1)) {
          var sg = i === 0 ? -1 : 1;
          normals = normals.concat([[sg * tx / tl, sg * ty / tl]]);
        }
        normals.forEach(function (n) {
          var ext = Math.abs(n[0] * ax[0] + n[1] * ax[1]) * bw / 2 + Math.abs(n[0] * ay[0] + n[1] * ay[1]) * bh / 2;
          (strict ? [0, 0.4, 1] : [0, 0.7, 1.6, 2.8]).forEach(function (extra) {
            var d = lm + ext + 0.15 + extra;
            cands.push({ x: S[i][0] + n[0] * d, y: S[i][1] + n[1] * d, cost: Math.abs(i - (L - 1) / 2) * 0.35 * 0.3 + extra * 2 });
          });
        });
      });
      cands.sort(function (u, v) { return u.cost - v.cost; });
      var own = new Grid(lm * 2); S.forEach(function (q) { own.add(q[0], q[1], 0); });
      var occ = strict ? occFar : occSlot;
      for (var k = 0; k < cands.length; k++) {
        var c = cands[k];
        if (occ.boxFree(c.x, c.y, ang, bw, bh, rLab, function (x, y) { return !own.near(x, y, lm); })) return { x: c.x, y: c.y, ang: ang, clear: strict, scale: sc, w: bw, h: bh };
      }
      return null;
    }
    // A number away from its slot, in an area clear of everything, joined to the slot by an arrow
    function findLeader(S, th) {
      var ang = -th * D2R, L = S.length, own = new Grid(2 * (lm + clear));
      S.forEach(function (q) { own.add(q[0], q[1], 0); });
      var anchors = [], nAn = Math.min(L, 7);
      for (var a = 0; a < nAn; a++) anchors.push(nAn === 1 ? 0 : Math.round(a * (L - 1) / (nAn - 1)));
      // middle of the slot first
      anchors.sort(function (u, v) { return Math.abs(u - (L - 1) / 2) - Math.abs(v - (L - 1) / 2); });
      var hd = slotEdge + 0.5;   // the arrow tip stops this far from the slot centerline
      for (var di = 0; di < LEADER_DIST.length; di++) for (var ai = 0; ai < anchors.length; ai++) {
        var i = anchors[ai], q = S[i], pa = S[Math.max(0, i - 1)], pb = S[Math.min(L - 1, i + 1)];
        var tx = pb[0] - pa[0], ty = pb[1] - pa[1], tl = Math.hypot(tx, ty), base = tl < 1e-9 ? 0 : Math.atan2(tx, -ty);
        var offs = tl < 1e-9 ? [0, 45, 90, 135, 180, 225, 270, 315] : [0, 180, 30, -30, 150, 210, 60, -60, 120, 240];
        if (tl >= 1e-9 && (i === 0 || i === L - 1)) offs = offs.concat(i === 0 ? [90, 125, 55] : [-90, -125, -55]);   // beyond the end
        for (var oi = 0; oi < offs.length; oi++) {
          var da = base + offs[oi] * D2R, dx = Math.cos(da), dy = Math.sin(da), D = LEADER_DIST[di];
          var cx = q[0] + dx * D, cy = q[1] + dy * D;
          if (!occFar.boxFree(cx, cy, ang, lbw, lbh, rLab, function (x, y) { return !own.near(x, y, lm + clear); })) continue;
          // the arrow runs from the edge of the number's box to the slot
          var ux = dx * Math.cos(ang) + dy * Math.sin(ang), uy = -dx * Math.sin(ang) + dy * Math.cos(ang);
          var exit = Math.min(lbw / 2 / Math.max(Math.abs(ux), 1e-9), lbh / 2 / Math.max(Math.abs(uy), 1e-9)) + 0.2;
          var len = D - exit - hd;
          if (len < 2) continue;
          var okLine = true;
          for (var t = 0; t <= len && okLine; t += 0.3) {
            var x = q[0] + dx * (hd + t), y = q[1] + dy * (hd + t);
            if (occSlot.get(x, y) || (t > 1.2 && own.near(x, y, lm))) okLine = false;
          }
          if (!okLine) continue;
          return {
            x: cx, y: cy, ang: ang, clear: true, scale: 1, w: lbw, h: lbh,
            leader: { from: [q[0] + dx * (D - exit), q[1] + dy * (D - exit)], to: [q[0] + dx * hd, q[1] + dy * hd] }
          };
        }
      }
      return null;
    }
    var id = 0, noLabel = 0, unclear = 0, leaders = 0, small = 0, shared = 0, perPos = {};
    var PASSES = clear > 0 ? ['clear', 'leader', 'near', 'small'] : ['near', 'leader', 'small'];
    var PASS_MAX = { clear: 60, leader: 16, near: 60, small: Infinity };
    while (queue2.length) {
      var pc = queue2.shift(), cands = [], k, triedFine = false;
      // When every position already holds its maximum, the limit gives way one slot at a time:
      // sharing a number is better than leaving part of the drawing out
      for (var limit = maxPer; !cands.length && limit <= maxPer + 3; limit++) {
        // before sharing, any free angle between the grid positions is worth a try
        var fine = maxPer < Infinity && limit === maxPer + 1 && !triedFine, pool = fine ? fineAngles : angles;
        if (fine) { triedFine = true; limit--; }
        for (k = 0; k < pool.length; k++) {
          var th = pool[k], nearest = 360, isUsed = false;
          for (var u = 0; u < used.length; u++) { var ad = angDist(th, used[u]); if (ad < 1e-9) isUsed = true; nearest = Math.min(nearest, ad); }
          if (!isUsed && nearest < p.minSepDeg - 1e-9) continue;
          if (isUsed && (fine || (perPos[th] || 0) >= limit)) continue;
          var S = rotS(pc, th);
          if (!fits(S, minD)) continue;
          var room = (fits(S, minD * 1.6) ? 1 : 0) + (fits(S, minD * 2.5) ? 1 : 0);
          var score = p.strategy === 'tight' ? -room : p.strategy === 'spread' ? nearest / 30 : room;
          if (isUsed) score += limit > maxPer ? -(perPos[th] || 0) : p.reuseBonus;   // over the limit: the least loaded first
          else score += Math.min(nearest, 30) / 300;
          if (p.jitter) score += p.rand() * p.jitter;
          cands.push({ th: th, S: S, score: score, over: !fine && limit > maxPer });
        }
        if (maxPer === Infinity) break;
      }
      cands.sort(function (a, b) { return b.score - a.score; });
      // Prefer a rotation where the number sits clearly apart from other slots; otherwise any spot
      var chosen = null, lab = null;
      for (var pi = 0; pi < PASSES.length && !chosen; pi++) {
        for (k = 0; k < cands.length && k < PASS_MAX[PASSES[pi]]; k++) {
          lab = findLabel(cands[k].S, cands[k].th, PASSES[pi]);
          if (lab) { chosen = cands[k]; break; }
        }
      }
      if (!chosen && cands.length) {
        if (pc.len > Math.max(4, 3 * minD)) chosen = null;   // better to split it so its number fits
        else { chosen = cands[0]; lab = null; noLabel++; }
      }
      if (!chosen) {
        if (pc.len > 2 * p.slotW) {
          var halves = splitAt(pc.pts, pc.len / 2);
          queue2.unshift({ pts: halves[1], len: plen(halves[1]), samples: resample(halves[1], 0.35) });
          queue2.unshift({ pts: halves[0], len: plen(halves[0]), samples: resample(halves[0], 0.35) });
        } else failed.push(pc);
        continue;
      }
      if (used.indexOf(chosen.th) < 0) used.push(chosen.th);
      perPos[chosen.th] = (perPos[chosen.th] || 0) + 1;
      if (chosen.over) shared++;
      var a = -chosen.th * D2R, c = Math.cos(a), s = Math.sin(a);
      pc.theta = chosen.th; pc.id = id++; pc.label = lab;
      pc.disc = pc.pts.map(function (q) { return [c * q[0] - s * q[1], s * q[0] + c * q[1]]; });
      chosen.S.forEach(function (q) { grid.add(q[0], q[1], pc.id); occSlot.markDisk(q[0], q[1], lm); occFar.markDisk(q[0], q[1], lm + clear); });
      if (lab) {
        // later slots keep the same wide margin from a clear number, so it stays unambiguous
        var lmL = lab.clear ? lm + clear : lm;
        occLab.markBox(lab.x, lab.y, lab.ang, lab.w + 2 * lmL, lab.h + 2 * lmL);
        occSlot.markBox(lab.x, lab.y, lab.ang, lab.w + 0.6, lab.h + 0.6);
        occFar.markBox(lab.x, lab.y, lab.ang, lab.w + 2 * clear, lab.h + 2 * clear);
        if (lab.leader) {
          var lf = lab.leader.from, lt = lab.leader.to, ll = Math.hypot(lt[0] - lf[0], lt[1] - lf[1]);
          for (var tt = 0; tt <= ll; tt += 0.25) {
            var lx = lf[0] + (lt[0] - lf[0]) * tt / ll, ly = lf[1] + (lt[1] - lf[1]) * tt / ll;
            occLab.markDisk(lx, ly, lw / 2 + lm); occSlot.markDisk(lx, ly, lw / 2 + 0.3); occFar.markDisk(lx, ly, lw / 2 + 0.3 + clear / 2);
          }
          leaders++;
        }
        if (!lab.clear) unclear++;
        if (lab.scale < 1) small++;
      }
      placedList.push(pc);
    }
    // A piece that didn't fit but is already drawn by neighboring slots
    // (their rounded ends cover it) isn't needed
    if (failed.length) {
      var ink = new Grid(p.slotW);
      placedList.forEach(function (pc) { pc.samples.forEach(function (q) { ink.add(q[0], q[1], 0); }); });
      failed = failed.filter(function (pc) {
        return !pc.samples.every(function (q) { return ink.near(q[0], q[1], p.slotW * 0.5); });
      });
    }
    // number the positions: turning the disc clockwise shows 1, 2, 3...
    // (decreasing θ). Position 1 is the closest to the top mark.
    used.sort(function (a, b) { return b - a; });
    var startIdx = 0, bestA = 999;
    used.forEach(function (th, i) { var v = ((th % 360) + 360) % 360; if (v < bestA) { bestA = v; startIdx = i; } });
    var positions = [];
    for (var i = 0; i < used.length; i++) {
      var th2 = used[(startIdx + i) % used.length];
      positions.push({ n: i + 1, theta: th2, tickDeg: 90 - th2 });
    }
    var byTheta = {};
    positions.forEach(function (ps) { byTheta[ps.theta] = ps.n; });
    placedList.forEach(function (pc) { pc.pos = byTheta[pc.theta]; });
    return { pieces: placedList, positions: positions, failed: failed, noLabel: noLabel, unclear: unclear, leaders: leaders, small: small, shared: shared };
  }

  // Several passes with small variations; keeps the best one
  function layoutBest(polylines, p, tries) {
    var best = null, seed = 12345;
    function rand() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (var t = 0; t < (tries || 1); t++) {
      var strat = ['roomy', 'tight', 'spread'][t % 3];
      var q = Object.assign({}, p, { rand: rand, jitter: t < 3 ? 0 : 0.8, strategy: strat });
      var r = layout(polylines, q);
      var failLen = r.failed.reduce(function (a, f) { return a + f.len + 1; }, 0);
      r.score = failLen * 1000 + r.noLabel * 20 + r.small * 4 + r.unclear * 3 + r.leaders + r.shared * 2 + r.positions.length;
      r.strategy = strat;
      if (!best || r.score < best.score) best = r;
    }
    return best;
  }

  /**
   * Whole pipeline: places the drawing, lays out the slots and keeps the best combination.
   * p: the app's parameters (autoSize, autoDir, offsetMm == null for automatic offset, sizeMm, dirDeg, ...)
   * Returns { pd, lay, dir }.
   */
  function solve(polylines, p) {
    function placeAt(o) {
      return placeDrawing(polylines, { sizeMm: o.sizeMm, autoSize: false, rMin: p.rMin, rMax: p.rMax, dirDeg: o.dirDeg, offsetMm: o.offsetMm, slotW: p.slotW });
    }
    function placeDir(dir) {
      return placeDrawing(polylines, { sizeMm: p.sizeMm, autoSize: p.autoSize, rMin: p.rMin, rMax: p.rMax, dirDeg: dir, offsetMm: p.offsetMm, slotW: p.slotW });
    }
    var options = [], free = p.autoSize && p.autoDir && p.offsetMm == null;
    if (free) {
      // Everything automatic: the disc center may sit in any blank area of the drawing,
      // which allows a much larger drawing than keeping it to one side of the center
      options = autoPlacements(polylines, p, 3).map(function (c) { return { dir: c.dirDeg, pd: placeAt(c), pinned: true }; });
    }
    if (!options.length) {
      // Above, below and to the sides of the center
      options = (p.autoDir ? [90, 270, 0, 180] : [p.dirDeg]).map(function (dir) { return { dir: dir, pd: placeDir(dir), pinned: p.offsetMm != null }; });
    }
    var best = null;
    options.forEach(function (o) {
      o.lay = layoutBest(o.pd.polylines, p, p.tries);
      o.sc = o.lay.score - o.pd.sizeMm * 3;
      if (!best || o.sc < best.sc) best = o;
    });
    var pd = best.pd, lay = best.lay;
    if (p.autoSize) {
      // If pieces or numbers don't fit, shrink the drawing a little and retry
      for (var shrink = 0; shrink < 4 && (lay.failed.length || lay.noLabel); shrink++) {
        var size2 = pd.sizeMm - 1.5;
        // a pinned center stays on the same spot of the drawing
        var pd2 = placeAt({ sizeMm: size2, dirDeg: best.dir, offsetMm: !best.pinned ? null : free ? pd.offset * size2 / pd.sizeMm : p.offsetMm });
        var lay2 = layoutBest(pd2.polylines, p, p.tries);
        if (lay2.score <= lay.score) { pd = pd2; lay = lay2; } else break;
      }
    }
    return { pd: pd, lay: lay, dir: best.dir };
  }

  // Builds the "image" left on the paper after drawing every position (for checking)
  function reconstruct(pieces, positions) {
    var th = {}; positions.forEach(function (p) { th[p.n] = p.theta; });
    return pieces.map(function (pc) {
      var a = th[pc.pos] * D2R;
      return { pos: pc.pos, pts: pc.disc.map(function (q) { return rot(q, a); }) };
    });
  }

  var api = { placeDrawing: placeDrawing, autoPlacements: autoPlacements, solve: solve, layout: layout, layoutBest: layoutBest, reconstruct: reconstruct, resample: resample, plen: plen, rot: rot };
  root.DDLayout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

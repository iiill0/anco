/* 동물 봉제인형 공방 — 봉제인형 모델링 시스템
 * 1) 형태: 부드러운 거리장(SDF). 머리·몸·팔다리·귀를 녹여 붙여 이음매 없는 한 덩어리로 만든다.
 * 2) 메시: 서피스 네츠로 곡면을 뽑고, 거리장 기울기로 매끈한 법선, 거리장으로 오목한 곳의 그늘(AO)을 구한다.
 * 3) 털: 같은 메시를 법선 방향으로 여러 겹 부풀려 그리며 털 가닥만 남긴다(셸 털).
 * 4) 얼굴: 점눈·코·입은 곡면 위에 붙인 얇은 데칼(자수·단추 눈처럼).
 * 좌표: y 위, z 화면 쪽, 바닥 y = 0.
 */
(function (root) {
  'use strict';

  /* ---------- 벡터 ---------- */
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  /* ---------- 색 ---------- */
  function rgb(hex) {
    var h = String(hex || '#888888').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (x) { return x + x; }).join('');
    var n = parseInt(h, 16);
    if (!isFinite(n)) n = 0x888888;
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }
  function tone(c, k) { return c.map(function (x) { return k >= 0 ? x + (1 - x) * k : x * (1 + k); }); }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function luma(c) { return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; }

  /* ---------- 좌표틀 ---------- */
  // 로컬 좌표 q = [X·v, Y·v, Z·v]
  function frameY(y, hint) {
    var Y = norm(y), h = hint || (Math.abs(Y[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]);
    var X = norm(cross(Y, h)), Z = cross(X, Y);
    return { X: X, Y: Y, Z: Z };
  }
  function tiltZ(a) { var c = Math.cos(a), s = Math.sin(a); return { X: [c, s, 0], Y: [-s, c, 0], Z: [0, 0, 1] }; }
  function tiltX(a) { var c = Math.cos(a), s = Math.sin(a); return { X: [1, 0, 0], Y: [0, c, s], Z: [0, -s, c] }; }
  function local(F, v) { return F ? [dot(F.X, v), dot(F.Y, v), dot(F.Z, v)] : v; }

  /* ---------- 거리장 기본 도형 ---------- */
  function sdEll(c, r, F) {
    var r0 = r[0], r1 = r[1], r2 = r[2];
    return function (p) {
      var q = local(F, sub(p, c));
      var a = q[0] / r0, b = q[1] / r1, d = q[2] / r2;
      var k0 = Math.sqrt(a * a + b * b + d * d);
      var e = q[0] / (r0 * r0), f = q[1] / (r1 * r1), g = q[2] / (r2 * r2);
      var k1 = Math.sqrt(e * e + f * f + g * g);
      return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r0, r1, r2);
    };
  }
  // a → b 둥근 뿔대. flat < 1 이면 flatDir 방향으로 납작하게
  function sdCone(a, b, ra, rb, flat, flatDir) {
    var ax = sub(b, a), h = len(ax), Y = mul(ax, 1 / (h || 1));
    var Z = null;
    if (flat && flat !== 1) Z = norm(sub(flatDir || [0, 0, 1], mul(Y, dot(flatDir || [0, 0, 1], Y))));
    var bb = clamp((ra - rb) / (h || 1e-6), -0.999, 0.999), aa = Math.sqrt(1 - bb * bb);
    return function (p) {
      var v = sub(p, a);
      if (Z) { var z = dot(v, Z); v = add(v, mul(Z, z / flat - z)); }
      var y = dot(v, Y), x = len(sub(v, mul(Y, y)));
      var k = -bb * x + aa * y, d;
      if (k < 0) d = Math.sqrt(x * x + y * y) - ra;
      else if (k > aa * h) d = Math.sqrt(x * x + (y - h) * (y - h)) - rb;
      else d = x * aa + y * bb - ra;
      return Z ? d * flat : d;
    };
  }
  function sdBox(c, half, rad, F) {
    return function (p) {
      var q = local(F, sub(p, c));
      var dx = Math.abs(q[0]) - half[0] + rad, dy = Math.abs(q[1]) - half[1] + rad, dz = Math.abs(q[2]) - half[2] + rad;
      var o = Math.sqrt(Math.pow(Math.max(dx, 0), 2) + Math.pow(Math.max(dy, 0), 2) + Math.pow(Math.max(dz, 0), 2));
      return o + Math.min(Math.max(dx, dy, dz), 0) - rad;
    };
  }
  // 고리: 로컬 y축이 고리의 축
  function sdTorus(c, R, r, F) {
    return function (p) {
      var q = local(F, sub(p, c));
      var a = Math.sqrt(q[0] * q[0] + q[2] * q[2]) - R;
      return Math.sqrt(a * a + q[1] * q[1]) - r;
    };
  }
  function cutBelow(f, y0) { return function (p) { return Math.max(f(p), y0 - p[1]); }; }
  function cutAbove(f, y0) { return function (p) { return Math.max(f(p), p[1] - y0); }; }
  function cutBehind(f, z0) { return function (p) { return Math.max(f(p), z0 - p[2]); }; }

  /* ---------- 모델: 부품 목록 ---------- */
  // mode: 's' 부드럽게 녹여 붙이기, 'h' 그냥 붙이기, 'x' 파내기
  function Model() { this.parts = []; this.paints = []; }
  Model.prototype.add = function (f, o) {
    this.parts.push({ f: f, col: o.col, k: o.k == null ? 0.05 : o.k, mode: o.mode || 's', tag: o.tag || '', fur: o.fur == null ? 1 : o.fur, bc: o.bc, br: o.br });
  };
  Model.prototype.paint = function (fn) { this.paints.push(fn); };
  Model.prototype.d = function (p) {
    var d = 1e9, P = this.parts;
    for (var i = 0; i < P.length; i++) {
      var pt = P[i], di;
      if (pt.bc) {
        var dx = p[0] - pt.bc[0], dy = p[1] - pt.bc[1], dz = p[2] - pt.bc[2];
        var lb = Math.sqrt(dx * dx + dy * dy + dz * dz) - pt.br;
        if (pt.mode === 'x' ? lb > -d + pt.k : lb > d + pt.k) continue;
      }
      di = pt.f(p);
      if (pt.mode === 's') {
        if (d >= 1e8) d = di;
        else { var k = pt.k || 1e-4, h = clamp(0.5 + 0.5 * (d - di) / k, 0, 1); d = d + (di - d) * h - k * h * (1 - h); }
      } else if (pt.mode === 'h') { if (di < d) d = di; }
      else { var k2 = pt.k || 1e-4, h2 = clamp(0.5 - 0.5 * (d + di) / k2, 0, 1); d = d + (-di - d) * h2 + k2 * h2 * (1 - h2); }
    }
    return Math.max(d, -p[1]);
  };
  Model.prototype.look = function (p) {
    var d = 1e9, col = [1, 1, 1], fur = 1, tag = '', P = this.parts;
    for (var i = 0; i < P.length; i++) {
      var pt = P[i], di;
      if (pt.bc) {
        var dx = p[0] - pt.bc[0], dy = p[1] - pt.bc[1], dz = p[2] - pt.bc[2];
        var lb = Math.sqrt(dx * dx + dy * dy + dz * dz) - pt.br;
        if (pt.mode === 'x' ? lb > -d + pt.k : lb > d + pt.k) continue;
      }
      di = pt.f(p);
      if (pt.mode === 'x') { var k2 = pt.k || 1e-4, h2 = clamp(0.5 - 0.5 * (d + di) / k2, 0, 1); d = d + (-di - d) * h2 + k2 * h2 * (1 - h2); continue; }
      var ci;
      if (pt.mode === 's' && d < 1e8) {
        var k = pt.k || 1e-4, h = clamp(0.5 + 0.5 * (d - di) / k, 0, 1);
        if (h > 0) {
          ci = typeof pt.col === 'function' ? pt.col(p) : pt.col;
          col = mix(col, ci, h); fur += (pt.fur - fur) * h;
          if (h >= 0.5) tag = pt.tag;
        }
        d = d + (di - d) * h - k * h * (1 - h);
      } else if (d >= 1e8 || di < d) {
        d = di; col = typeof pt.col === 'function' ? pt.col(p) : pt.col; fur = pt.fur; tag = pt.tag;
      }
    }
    for (var j = 0; j < this.paints.length; j++) { var c2 = this.paints[j](p, tag, col); if (c2) col = c2; }
    return { col: col, fur: fur, tag: tag };
  };
  Model.prototype.grad = function (p, e) {
    e = e || 0.004;
    return norm([
      this.d([p[0] + e, p[1], p[2]]) - this.d([p[0] - e, p[1], p[2]]),
      this.d([p[0], p[1] + e, p[2]]) - this.d([p[0], p[1] - e, p[2]]),
      this.d([p[0], p[1], p[2] + e]) - this.d([p[0], p[1], p[2] - e])
    ]);
  };
  // 정면에서 (x, y)로 쏜 광선이 닿는 곡면 위 점
  Model.prototype.front = function (x, y) {
    var z = 1.4;
    for (var i = 0; i < 160; i++) {
      var d = this.d([x, y, z]);
      if (d < 0.0006) { var p = [x, y, z]; return { p: p, n: this.grad(p) }; }
      z -= Math.max(d * 0.9, 0.0015);
      if (z < -0.2) return null;
    }
    return null;
  };

  // 편의: 부품 추가 + 경계구 자동
  function ell(M, c, r, col, o) {
    o = o || {}; var m = Math.max(r[0], r[1], r[2]);
    M.add(sdEll(c, r, o.F), { col: col, k: o.k, mode: o.mode, tag: o.tag, fur: o.fur, bc: c, br: m + 0.01 });
  }
  function cone(M, a, b, ra, rb, col, o) {
    o = o || {};
    var f = sdCone(a, b, ra, rb, o.flat, o.flatDir);
    if (o.cut != null) f = cutBelow(f, o.cut);
    M.add(f, { col: col, k: o.k, mode: o.mode, tag: o.tag, fur: o.fur, bc: mul(add(a, b), 0.5), br: len(sub(b, a)) / 2 + Math.max(ra, rb) + 0.01 });
  }
  function box(M, c, half, rad, col, o) {
    o = o || {};
    M.add(sdBox(c, half, rad, o.F), { col: col, k: o.k == null ? 0 : o.k, mode: o.mode || 'h', tag: o.tag, fur: o.fur == null ? 0 : o.fur, bc: c, br: len(half) + 0.01 });
  }
  function torus(M, c, R, r, col, o) {
    o = o || {};
    var f = sdTorus(c, R, r, o.F);
    if (o.cutBelow != null) f = cutBelow(f, o.cutBelow);
    M.add(f, { col: col, k: o.k == null ? 0.01 : o.k, mode: o.mode || 'h', tag: o.tag, fur: o.fur, bc: c, br: R + r + 0.01 });
  }

  /* ---------- 서피스 네츠 ---------- */
  var EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  function polygonize(M, step) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    M.parts.forEach(function (pt) {
      if (pt.mode === 'x' || !pt.bc) return;
      for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pt.bc[a] - pt.br); hi[a] = Math.max(hi[a], pt.bc[a] + pt.br); }
    });
    lo = sub(lo, [step * 2, step * 2, step * 2]); hi = add(hi, [step * 2, step * 2, step * 2]);
    lo[1] = Math.max(lo[1], -step * 2);
    var nx = Math.ceil((hi[0] - lo[0]) / step) + 1, ny = Math.ceil((hi[1] - lo[1]) / step) + 1, nz = Math.ceil((hi[2] - lo[2]) / step) + 1;
    var CO = 4, cx = Math.ceil((nx - 1) / CO) + 2, cy = Math.ceil((ny - 1) / CO) + 2, cz = Math.ceil((nz - 1) / CO) + 2;
    var cs = step * CO, coarse = new Float32Array(cx * cy * cz);
    for (var k = 0; k < cz; k++) for (var j = 0; j < cy; j++) for (var i = 0; i < cx; i++)
      coarse[i + cx * (j + cy * k)] = M.d([lo[0] + i * cs, lo[1] + j * cs, lo[2] + k * cs]);
    var V = new Float32Array(nx * ny * nz), band = cs * 1.9, inside = 0;
    for (k = 0; k < nz; k++) {
      var kz = Math.floor(k / CO), fz = k / CO - kz;
      for (j = 0; j < ny; j++) {
        var jy = Math.floor(j / CO), fy = j / CO - jy;
        for (i = 0; i < nx; i++) {
          var ix = Math.floor(i / CO), fx = i / CO - ix;
          var b0 = ix + cx * (jy + cy * kz);
          var c00 = coarse[b0] + (coarse[b0 + 1] - coarse[b0]) * fx;
          var c10 = coarse[b0 + cx] + (coarse[b0 + cx + 1] - coarse[b0 + cx]) * fx;
          var b1 = b0 + cx * cy;
          var c01 = coarse[b1] + (coarse[b1 + 1] - coarse[b1]) * fx;
          var c11 = coarse[b1 + cx] + (coarse[b1 + cx + 1] - coarse[b1 + cx]) * fx;
          var v = (c00 + (c10 - c00) * fy) * (1 - fz) + (c01 + (c11 - c01) * fy) * fz;
          if (Math.abs(v) < band) v = M.d([lo[0] + i * step, lo[1] + j * step, lo[2] + k * step]);
          V[i + nx * (j + ny * k)] = v;
          if (v < 0) inside++;
        }
      }
    }
    var cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
    var pos = [], corner = new Float32Array(8);
    function cid(i, j, k) { return i + (nx - 1) * (j + (ny - 1) * k); }
    for (k = 0; k < nz - 1; k++) for (j = 0; j < ny - 1; j++) for (i = 0; i < nx - 1; i++) {
      var mask = 0;
      for (var c = 0; c < 8; c++) {
        var val = V[(i + (c & 1)) + nx * ((j + (c >> 1 & 1)) + ny * (k + (c >> 2 & 1)))];
        corner[c] = val; if (val < 0) mask |= 1 << c;
      }
      if (mask === 0 || mask === 255) continue;
      var sx = 0, sy = 0, sz = 0, n = 0;
      for (var e = 0; e < 12; e++) {
        var a = EDGES[e][0], b = EDGES[e][1];
        if ((mask >> a & 1) === (mask >> b & 1)) continue;
        var t = corner[a] / (corner[a] - corner[b]);
        sx += (a & 1) + ((b & 1) - (a & 1)) * t;
        sy += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t;
        sz += (a >> 2 & 1) + ((b >> 2 & 1) - (a >> 2 & 1)) * t;
        n++;
      }
      cellV[cid(i, j, k)] = pos.length;
      pos.push([lo[0] + (i + sx / n) * step, lo[1] + (j + sy / n) * step, lo[2] + (k + sz / n) * step]);
    }
    var quads = [];
    for (k = 1; k < nz - 1; k++) for (j = 1; j < ny - 1; j++) for (i = 1; i < nx - 1; i++) {
      var v0 = V[i + nx * (j + ny * k)] < 0;
      if (i < nx - 1 && (V[i + 1 + nx * (j + ny * k)] < 0) !== v0) quads.push([cid(i, j - 1, k - 1), cid(i, j, k - 1), cid(i, j, k), cid(i, j - 1, k)]);
      if (j < ny - 1 && (V[i + nx * (j + 1 + ny * k)] < 0) !== v0) quads.push([cid(i - 1, j, k - 1), cid(i, j, k - 1), cid(i, j, k), cid(i - 1, j, k)]);
      if (k < nz - 1 && (V[i + nx * (j + ny * (k + 1))] < 0) !== v0) quads.push([cid(i - 1, j - 1, k), cid(i, j - 1, k), cid(i, j, k), cid(i - 1, j, k)]);
    }
    var tris = [];
    quads.forEach(function (q) {
      var a = cellV[q[0]], b = cellV[q[1]], c = cellV[q[2]], d = cellV[q[3]];
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      tris.push([a, b, c], [a, c, d]);
    });
    return { pos: pos, tris: tris, volume: inside * step * step * step };
  }

  /* ---------- 메시 만들기 ---------- */
  function MeshData() { this.P = []; this.N = []; this.C = []; this.F = []; this.A = []; this.I = []; }
  MeshData.prototype.vert = function (p, n, c, f, a) {
    this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2]); this.F.push(f); this.A.push(a);
    return this.F.length - 1;
  };
  // 면의 법선이 꼭짓점 법선과 같은 쪽을 보게 감는다 (반시계 = 앞면)
  MeshData.prototype.tri = function (a, b, c) {
    var P = this.P, N = this.N;
    function v(i) { return [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; }
    var fn = cross(sub(v(b), v(a)), sub(v(c), v(a)));
    if (len(fn) < 1e-12) return;
    var nn = [N[a * 3] + N[b * 3] + N[c * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]];
    if (dot(fn, nn) < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  };

  function bake(M, step, out) {
    var g = polygonize(M, step);
    var base = out.F.length;
    g.pos.forEach(function (p) {
      var n = M.grad(p, step * 0.5);
      var d = M.d(p);
      p = sub(p, mul(n, d));
      // 오목한 곳 그늘
      var occ = 0, w = 1;
      [0.03, 0.07, 0.12, 0.2].forEach(function (h) { occ += Math.max(0, h - M.d(add(p, mul(n, h)))) * w; w *= 0.55; });
      var ao = clamp(1 - occ * 3.2, 0.35, 1);
      var L = M.look(p);
      out.vert(p, n, L.col, L.fur, ao);
    });
    g.tris.forEach(function (t) { out.tri(base + t[0], base + t[1], base + t[2]); });
    return g;
  }

  /* ---------- 얼굴 데칼 ---------- */
  // 얼굴 평면 좌표(x, y)의 점을 정면에서 곡면에 붙인다. off: 털 위로 띄우는 높이
  function Decals(M, out, off) { this.M = M; this.out = out; this.off = off; this.cache = {}; }
  Decals.prototype.at = function (x, y, lift) {
    var key = x.toFixed(4) + ',' + y.toFixed(4);
    var h = this.cache[key] || (this.cache[key] = this.M.front(x, y));
    if (!h) return null;
    return { p: add(h.p, mul(h.n, this.off + (lift || 0))), n: h.n };
  };
  Decals.prototype.fan = function (pts2, col, lift, gloss) {
    // pts2[0] = 중심, 나머지 = 둘레(닫힌 고리)
    var self = this, out = this.out, ids = [];
    for (var i = 0; i < pts2.length; i++) {
      var h = self.at(pts2[i][0], pts2[i][1], lift);
      if (!h) return;
      ids.push(out.vert(h.p, h.n, col, gloss ? -1 : 0, 1));
    }
    for (var j = 1; j < ids.length; j++) out.tri(ids[0], ids[j], ids[j + 1 < ids.length ? j + 1 : 1]);
  };
  Decals.prototype.dot = function (cx, cy, rx, ry, col, lift, gloss, rot) {
    var pts = [[cx, cy]], n = 20, ca = Math.cos(rot || 0), sa = Math.sin(rot || 0);
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * (ry || rx);
      pts.push([cx + x * ca - y * sa, cy + x * sa + y * ca]);
    }
    this.fan(pts, col, lift, gloss);
  };
  Decals.prototype.ring = function (cx, cy, r, w, col, lift) {
    var out = this.out, n = 28, inner = [], outer = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      var hi = this.at(cx + c * (r - w / 2), cy + s * (r - w / 2), lift), ho = this.at(cx + c * (r + w / 2), cy + s * (r + w / 2), lift);
      if (!hi || !ho) return;
      inner.push(out.vert(hi.p, hi.n, col, 0, 1)); outer.push(out.vert(ho.p, ho.n, col, 0, 1));
    }
    for (var j = 0; j < n; j++) { var k = (j + 1) % n; out.tri(inner[j], outer[j], outer[k]); out.tri(inner[j], outer[k], inner[k]); }
  };
  // 둥근 끝을 가진 선(자수 실)
  Decals.prototype.line = function (pts, w, col, lift) {
    var out = this.out, L = [], R = [];
    for (var i = 0; i < pts.length; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / l * w / 2, ny = dx / l * w / 2;
      var hl = this.at(pts[i][0] + nx, pts[i][1] + ny, lift), hr = this.at(pts[i][0] - nx, pts[i][1] - ny, lift);
      if (!hl || !hr) return;
      L.push(out.vert(hl.p, hl.n, col, 0, 1)); R.push(out.vert(hr.p, hr.n, col, 0, 1));
    }
    for (var j = 0; j + 1 < pts.length; j++) { out.tri(L[j], R[j], R[j + 1]); out.tri(L[j], R[j + 1], L[j + 1]); }
    this.dot(pts[0][0], pts[0][1], w / 2, w / 2, col, lift);
    this.dot(pts[pts.length - 1][0], pts[pts.length - 1][1], w / 2, w / 2, col, lift);
  };
  function arc(cx, cy, rx, ry, a0, a1, n) {
    var pts = [];
    for (var i = 0; i <= (n || 8); i++) { var a = a0 + (a1 - a0) * i / (n || 8); pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
    return pts;
  }

  /* =====================================================================
   * 동물별 조형 규칙
   * ===================================================================== */
  var KIND = {
    cat: { ears: 'cat', tail: 'thin', nose: 'pink', whisk: 1 },
    tiger: { ears: 'round', tail: 'thin', nose: 'pink', muzzle: 1, whisk: 1 },
    lion: { ears: 'round', tail: 'tuft', nose: 'dark', muzzle: 1, mane: 1 },
    dog: { ears: 'flop', tail: 'wag', nose: 'dark', muzzle: 1 },
    shiba: { ears: 'cat', tail: 'curl', nose: 'dark', muzzle: 1 },
    fox: { ears: 'fox', tail: 'bushy', nose: 'dark', muzzle: 1 },
    wolf: { ears: 'fox', tail: 'bushy', nose: 'dark', muzzle: 1 },
    rabbit: { ears: 'long', tail: 'pom', nose: 'pink' },
    bear: { ears: 'round', tail: 'pom', nose: 'dark', muzzle: 1 },
    panda: { ears: 'round', tail: 'pom', nose: 'dark' },
    raccoon: { ears: 'cat', tail: 'ring', nose: 'dark', muzzle: 1 },
    hamster: { ears: 'small', tail: 'none', nose: 'pink', cheeks: 1 },
    squirrel: { ears: 'tufted', tail: 'squirrel', nose: 'dark', muzzle: 1 },
    mouse: { ears: 'mouse', tail: 'long', nose: 'pink', whisk: 1 },
    otter: { ears: 'small', tail: 'thick', nose: 'dark', muzzle: 1, whisk: 1 },
    deer: { ears: 'leaf', tail: 'pom', nose: 'dark', antler: 1, muzzle: 1 },
    sheep: { ears: 'leaf', tail: 'pom', nose: 'none', wool: 1, horns: 1, face: 1 },
    pig: { ears: 'cat', tail: 'pigcurl', nose: 'pig' },
    penguin: { ears: 'none', tail: 'bird', nose: 'beak', bird: 1, penguin: 1 },
    duck: { ears: 'none', tail: 'bird', nose: 'bill', bird: 1 },
    chick: { ears: 'none', tail: 'bird', nose: 'beak', bird: 1, tuft: 1 },
    bird: { ears: 'none', tail: 'bird', nose: 'beak', bird: 1, tuft: 1 },
    frog: { ears: 'none', tail: 'none', nose: 'none', frog: 1 },
    hedgehog: { ears: 'small', tail: 'none', nose: 'dark', spines: 1, face: 1 },
    monkey: { ears: 'side', tail: 'thin', nose: 'none', face: 1 },
    elephant: { ears: 'elephant', tail: 'thin', nose: 'trunk' },
    cow: { ears: 'leaf', tail: 'thin', nose: 'cow', horns: 1 },
    koala: { ears: 'koala', tail: 'none', nose: 'koala' }
  };

  // 몸 치수 (머리가 몸보다 큰 2등신)
  var HC = [0, 1.06, 0], HR = [0.68, 0.54, 0.57];
  var BC = [0, 0.4, 0], BR = [0.39, 0.38, 0.35];
  var EYE_Y = 1.0, EYE_X = 0.215, NOSE_Y = 0.925, MOUTH_Y = 0.885;

  function ellPoint(c, r, dir, k) {
    var d = norm(dir), t = 1 / Math.sqrt(d[0] * d[0] / (r[0] * r[0]) + d[1] * d[1] / (r[1] * r[1]) + d[2] * d[2] / (r[2] * r[2]));
    return add(c, mul(d, t * (k || 1)));
  }
  function ellNormal(c, r, p) { var v = sub(p, c); return norm([v[0] / (r[0] * r[0]), v[1] / (r[1] * r[1]), v[2] / (r[2] * r[2])]); }
  function inOval(x, y, cx, cy, rx, ry) { var a = (x - cx) / rx, b = (y - cy) / ry; return a * a + b * b; }

  // 앞발 방향 (+x 쪽 기준)
  var ARM = {
    stand: [0.62, -0.72, 0.22], hold: [0.32, -0.28, 0.9], reach: [0.2, 0.05, 1], wave: [0.6, 0.76, 0.18],
    vsign: [0.55, 0.72, 0.4], cheer: [0.55, 0.82, 0.12], cross: [-0.55, -0.22, 0.85], back: [0.25, -0.5, -0.85],
    heart: [-0.45, 0.18, 0.9], scratch: [0.5, 0.85, -0.12], think: [-0.35, 0.38, 0.86], umbrella: [0.5, -0.5, 0.7], balloon: [0.66, -0.18, 0.45]
  };
  function poseArms(S) {
    var R = 'stand', L = 'stand', extra = null;
    switch (S.pose) {
      case 'wave': R = 'wave'; break;
      case 'vsign': R = 'vsign'; extra = 'v'; break;
      case 'scratch': R = 'scratch'; break;
      case 'think': R = 'think'; break;
      case 'reach': R = 'reach'; break;
      case 'cross': R = L = 'cross'; break;
      case 'back': R = L = 'back'; break;
      case 'heart': R = L = 'heart'; extra = 'heart'; break;
      case 'cheer': R = L = 'cheer'; break;
      default: break;
    }
    var slots = [];
    function free(a) { return a === 'stand' || a === 'reach' || a === 'cheer' || a === 'back'; }
    S.props.hand.forEach(function (item) {
      var side = free(R) && !slots.some(function (s) { return s.side === 'R'; }) ? 'R' : free(L) && !slots.some(function (s) { return s.side === 'L'; }) ? 'L' : null;
      if (!side) return;
      var want = item.kind === 'umbrella' ? 'umbrella' : item.kind === 'balloon' ? 'balloon' : (side === 'R' ? R : L) === 'cheer' ? 'cheer' : 'hold';
      if (side === 'R') R = want; else L = want;
      slots.push({ side: side, item: item });
    });
    return { R: R, L: L, extra: extra, slots: slots };
  }

  /* =====================================================================
   * 조립
   * ===================================================================== */
  function build(S, opt) {
    opt = opt || {};
    var step = opt.step || 0.02;
    var K = KIND[S.species] || KIND.bear, P = S.pattern || {};
    var M = new Model();
    var C = {
      fur: rgb(S.fur.color), point: rgb(S.fur.point), patt: rgb(S.fur.patt),
      cloth: rgb(S.clothes.color), white: rgb('#f7f3ec'), dark: rgb('#2a2325'), orange: rgb('#f4a13c')
    };
    C.ear = S.parts.ears ? rgb(S.parts.ears) : P.panda ? C.patt : C.fur;
    C.inner = S.sp && S.sp.inner ? rgb(S.sp.inner) : mix(C.point, rgb('#f6a9b8'), 0.5);
    C.limb = S.parts.limbs ? rgb(S.parts.limbs) : P.panda ? C.patt : C.fur;
    C.paw = S.parts.paws ? rgb(S.parts.paws) : C.limb;
    C.tail = S.parts.tail ? rgb(S.parts.tail) : null;
    var pointDiff = Math.abs(luma(C.point) - luma(C.fur)) > 0.04 || len(sub(C.point, C.fur)) > 0.12;
    var dressed = S.clothes.type !== 'none';
    var arms = poseArms(S);
    var hands = {};

    /* --- 몸 · 머리 (한 덩어리로 녹여 붙인다) --- */
    var bodyCol = C.fur;
    ell(M, BC, BR, bodyCol, { tag: 'body' });
    ell(M, HC, HR, C.fur, { tag: 'head', k: 0.16 });
    if (K.cheeks) [-1, 1].forEach(function (s) { ell(M, [s * 0.42, 0.9, 0.2], [0.2, 0.17, 0.2], C.fur, { tag: 'head', k: 0.12 }); });
    if (K.frog) [-1, 1].forEach(function (s) { ell(M, [s * 0.27, 1.5, 0.2], [0.17, 0.15, 0.15], C.fur, { tag: 'head', k: 0.1 }); });

    /* --- 다리 --- */
    [-1, 1].forEach(function (s) {
      if (K.bird) {
        ell(M, [s * 0.16, 0.035, 0.14], [0.1, 0.045, 0.13], C.orange, { mode: 'h', tag: 'foot', fur: 0 });
      } else {
        cone(M, [s * 0.18, 0.22, 0.03], [s * 0.19, 0.09, 0.07], 0.135, 0.125, C.limb, { tag: 'leg', k: 0.07 });
      }
    });

    /* --- 앞발 --- */
    function arm(s, poseName) {
      var d = ARM[poseName] || ARM.stand, dir = norm([d[0] * s, d[1], d[2]]);
      var S0 = [s * 0.3, 0.55, 0.04], H = add(S0, mul(dir, 0.24));
      if (K.bird) cone(M, S0, H, 0.12, 0.07, C.limb, { tag: 'arm', k: 0.06, flat: 0.45, flatDir: [s, 0.2, 0] });
      else cone(M, S0, H, 0.115, 0.1, C.limb, { tag: 'arm', k: 0.07 });
      hands[s > 0 ? 'R' : 'L'] = { p: H, d: dir, s: s, S0: S0 };
      if (dressed && S.clothes.sleeve !== 'none' && S.clothes.type !== 'apron' && !K.bird) {
        var t = S.clothes.sleeve === 'short' ? 0.42 : 0.78;
        cone(M, S0, add(S0, mul(dir, 0.24 * t)), 0.135, 0.125, C.cloth, { tag: 'cloth', k: 0.02, fur: 0.35 });
      }
    }
    arm(1, arms.R); arm(-1, arms.L);
    if (arms.extra === 'v') {
      var hR = hands.R;
      [-0.25, 0.2].forEach(function (a) {
        var dd = norm(add(hR.d, [Math.sin(a), Math.cos(a) * 0.4, 0]));
        cone(M, hR.p, add(hR.p, mul(dd, 0.14)), 0.04, 0.035, C.paw, { tag: 'arm', k: 0.03 });
      });
    }

    /* --- 귀 --- */
    ears(M, K, S, C);
    /* --- 머리 장식 (갈기, 뿔, 털뭉치, 가시) --- */
    headExtras(M, K, S, C);
    /* --- 꼬리 --- */
    tail(M, K, S, C);
    /* --- 코 주변 입체 (작게) --- */
    snout(M, K, S, C);

    /* --- 무늬 칠하기 --- */
    paints(M, K, S, C, pointDiff, hands);

    /* --- 옷 --- */
    if (dressed) clothes(M, K, S, C);

    /* --- 몸에 두르는 소품 --- */
    S.props.wear.forEach(function (w) { wear(M, w, S, C, K); });

    /* --- 손 소품 --- */
    arms.slots.forEach(function (sl) { var h = hands[sl.side]; if (h) handProp(M, sl.item, h, C); });
    if (arms.extra === 'heart') heartShape(M, [0, 0.66, 0.5], 0.13, rgb('#ef5a78'));

    /* --- 메시 --- */
    var out = new MeshData();
    var g = bake(M, step, out);
    var nBody = out.F.length;

    /* --- 얼굴 데칼 --- */
    var D = new Decals(M, out, 0.02);
    faceDecals(D, K, S, C);
    S.props.wear.forEach(function (w) { wearDecal(D, w, S, C); });

    var mesh = {
      pos: new Float32Array(out.P), nrm: new Float32Array(out.N), col: new Float32Array(out.C),
      fur: new Float32Array(out.F), ao: new Float32Array(out.A), idx: new Uint32Array(out.I),
      nv: out.F.length, nt: out.I.length / 3, nBody: nBody
    };
    return { mesh: mesh, stuffing: Math.max(12, Math.round(g.volume * 55)), hands: hands };
  }

  /* ---------- 귀 ---------- */
  function ears(M, K, S, C) {
    var ec = C.ear, inner = C.inner;
    [-1, 1].forEach(function (s) {
      switch (K.ears) {
        case 'cat': case 'fox': case 'tufted': {
          var big = K.ears === 'fox';
          var b = ellPoint(HC, HR, [s * 0.56, 0.82, 0.06], 0.9);
          var dir = norm([s * 0.42, 1, 0.02]), tip = add(b, mul(dir, big ? 0.36 : 0.3));
          var F = frameY(dir, [0, 0, 1]);
          var r0 = big ? 0.2 : 0.17;
          cone(M, b, tip, r0, 0.05, function (p) {
            var q = local(F, sub(p, b)), t = q[1] / len(sub(tip, b));
            return q[2] > 0.015 && t > 0.08 && t < 0.86 && Math.abs(q[0]) < r0 * 0.62 * (1 - t) + 0.01 ? inner : ec;
          }, { tag: 'ear', k: 0.06, flat: 0.5, flatDir: [0, 0, 1] });
          if (K.ears === 'tufted') cone(M, tip, add(tip, mul(dir, 0.08)), 0.04, 0.012, tone(ec, -0.15), { tag: 'ear', k: 0.03 });
          break;
        }
        case 'round': case 'small': case 'mouse': case 'koala': {
          var r = { round: 0.165, small: 0.12, mouse: 0.23, koala: 0.25 }[K.ears];
          var bc = ellPoint(HC, HR, K.ears === 'mouse' || K.ears === 'koala' ? [s * 0.82, 0.62, 0] : [s * 0.6, 0.78, 0.02], 0.96);
          var Fr = { X: [1, 0, 0], Y: [0, 1, 0], Z: norm([s * 0.2, 0.1, 1]) };
          Fr.X = norm(cross(Fr.Y, Fr.Z)); Fr.Y = cross(Fr.Z, Fr.X);
          var center = add(bc, [s * r * 0.25, r * 0.45, 0]);
          var inCol = K.ears === 'koala' ? C.point : (S.pattern.panda ? C.patt : inner);
          ell(M, center, [r, r * 0.92, r * 0.45], function (p) {
            var q = local(Fr, sub(p, center));
            return q[2] > r * 0.12 && (q[0] * q[0] + (q[1] + r * 0.05) * (q[1] + r * 0.05)) < r * r * 0.36 ? inCol : ec;
          }, { tag: 'ear', k: 0.06, F: Fr });
          break;
        }
        case 'long': {
          var b4 = ellPoint(HC, HR, [s * 0.3, 1, 0.02], 0.9);
          var c4 = add(b4, [s * 0.09, 0.3, -0.02]);
          var F4 = tiltZ(-s * 0.18);
          ell(M, c4, [0.12, 0.34, 0.075], function (p) {
            var q = local(F4, sub(p, c4));
            return q[2] > 0.02 && Math.abs(q[0]) < 0.06 && q[1] > -0.22 && q[1] < 0.25 ? inner : ec;
          }, { tag: 'ear', k: 0.07, F: F4 });
          break;
        }
        case 'flop': {
          var c5 = [s * 0.62, 1.16, 0.02], F5 = tiltZ(s * 0.32);
          ell(M, c5, [0.13, 0.32, 0.2], S.parts.ears ? ec : tone(C.fur, -0.08), { tag: 'ear', k: 0.05, F: F5 });
          break;
        }
        case 'leaf': {
          var c6 = ellPoint(HC, HR, [s * 0.95, 0.45, 0.05], 1.0), F6 = tiltZ(s * 0.5 - s * Math.PI / 2);
          ell(M, add(c6, [s * 0.08, 0.02, 0]), [0.08, 0.19, 0.06], function (p) {
            var q = local(F6, sub(p, add(c6, [s * 0.08, 0.02, 0])));
            return q[2] > 0.02 && Math.abs(q[0]) < 0.04 && Math.abs(q[1]) < 0.12 ? inner : ec;
          }, { tag: 'ear', k: 0.05, F: F6 });
          break;
        }
        case 'side': {
          var c7 = [s * 0.66, 1.08, 0.0];
          ell(M, c7, [0.06, 0.15, 0.14], function (p) { return s * (p[0] - c7[0]) > 0.02 ? C.point : ec; }, { tag: 'ear', k: 0.05 });
          break;
        }
        case 'elephant': {
          var c8 = [s * 0.62, 1.02, -0.06];
          ell(M, c8, [0.08, 0.34, 0.3], function (p) { return s * (p[0] - c8[0]) > 0.03 || p[2] > c8[2] + 0.04 ? mix(ec, C.inner, 0.4) : ec; }, { tag: 'ear', k: 0.06, F: { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] } });
          break;
        }
        default: break;
      }
    });
  }

  function headExtras(M, K, S, C) {
    if (K.mane) {
      for (var i = 0; i < 16; i++) {
        var a = i / 16 * Math.PI * 2;
        var c = [HC[0] + Math.cos(a) * 0.6, HC[1] + Math.sin(a) * 0.5, -0.1];
        ell(M, c, [0.17, 0.17, 0.15], C.patt, { tag: 'mane', k: 0.07 });
      }
    }
    if (K.antler) {
      var ac = rgb('#e9d2b8');
      [-1, 1].forEach(function (s) {
        var a0 = ellPoint(HC, HR, [s * 0.28, 1, -0.05], 0.92), a1 = add(a0, [s * 0.1, 0.26, 0]);
        cone(M, a0, a1, 0.05, 0.042, ac, { tag: 'horn', k: 0.03, fur: 0.25 });
        cone(M, a1, add(a1, [s * 0.13, 0.07, 0]), 0.04, 0.035, ac, { tag: 'horn', k: 0.03, fur: 0.25 });
        cone(M, a1, add(a1, [-s * 0.02, 0.14, 0]), 0.04, 0.035, ac, { tag: 'horn', k: 0.03, fur: 0.25 });
      });
    }
    if (K.horns) {
      var hc = S.species === 'sheep' ? rgb('#e8d8bf') : rgb('#5b4c4a');
      [-1, 1].forEach(function (s) {
        var h0 = ellPoint(HC, HR, [s * 0.4, 0.9, -0.05], 0.92);
        cone(M, h0, add(h0, [s * 0.09, 0.16, -0.02]), 0.055, 0.03, hc, { tag: 'horn', k: 0.02, fur: 0 });
      });
    }
    if (K.wool) {
      [[0, 1, 0.2], [0.3, 0.92, 0.25], [-0.3, 0.92, 0.25], [0.15, 1, -0.2], [-0.15, 1, -0.2], [0.45, 0.75, -0.1], [-0.45, 0.75, -0.1], [0, 0.8, -0.55]].forEach(function (d) {
        ell(M, ellPoint(HC, HR, d, 0.98), [0.15, 0.13, 0.14], C.fur, { tag: 'head', k: 0.05 });
      });
      [[0, 0.4, 1], [0.6, 0.5, 0.5], [-0.6, 0.5, 0.5], [0.8, 0, 0.3], [-0.8, 0, 0.3], [0.5, 0.4, -0.8], [-0.5, 0.4, -0.8], [0, 0, -1], [0.7, -0.4, -0.4], [-0.7, -0.4, -0.4], [0.85, -0.3, 0.2], [-0.85, -0.3, 0.2]].forEach(function (d) {
        ell(M, ellPoint(BC, BR, d, 0.97), [0.13, 0.12, 0.12], C.fur, { tag: 'body', k: 0.05 });
      });
    }
    if (K.tuft) {
      [[-0.05, 0.16, -0.25], [0.04, 0.2, 0.1], [0.11, 0.14, 0.4]].forEach(function (o) {
        var b = ellPoint(HC, HR, [o[0], 1, 0.1], 0.94);
        cone(M, b, add(b, [o[2] * 0.15, o[1], 0.02]), 0.045, 0.02, C.fur, { tag: 'head', k: 0.04 });
      });
    }
    if (K.spines) {
      var sc = C.patt, n = 0;
      for (var yy = -0.6; yy <= 1.0; yy += 0.22) {
        for (var aa = 0; aa < 14; aa++) {
          var ang = (aa / 14 + (n++ % 2) * 0.035) * Math.PI * 2;
          var dir = [Math.sin(ang), yy, Math.cos(ang)];
          if (dir[2] > 0.15 - yy * 0.25) continue;
          var onHead = yy > -0.1;
          var cc = onHead ? HC : BC, rr = onHead ? HR : BR;
          if (!onHead && yy > -0.2) continue;
          var b2 = ellPoint(cc, rr, dir, 0.92), nn = ellNormal(cc, rr, b2);
          cone(M, b2, add(b2, mul(norm(add(nn, [0, 0.25, -0.3])), 0.2)), 0.075, 0.03, sc, { tag: 'spine', k: 0.03 });
        }
      }
      for (var y2 = 0.2; y2 <= 0.75; y2 += 0.18) for (var a2 = 0; a2 < 9; a2++) {
        var an = (a2 / 9) * Math.PI * 2 + y2;
        var d2 = [Math.sin(an), (y2 - BC[1]) / BR[1], Math.cos(an)];
        if (d2[2] > -0.1) continue;
        var bb = ellPoint(BC, BR, d2, 0.92), n2 = ellNormal(BC, BR, bb);
        cone(M, bb, add(bb, mul(norm(add(n2, [0, 0.2, -0.2])), 0.18)), 0.07, 0.028, sc, { tag: 'spine', k: 0.03 });
      }
    }
  }

  function snout(M, K, S, C) {
    var f;
    if (K.nose === 'pig') {
      f = M.front(0, NOSE_Y - 0.02);
      if (f) ell(M, add(f.p, mul(f.n, 0.0)), [0.13, 0.095, 0.07], mix(C.fur, rgb('#f08ca0'), 0.25), { tag: 'snout', k: 0.03 });
    } else if (K.nose === 'beak') {
      f = M.front(0, NOSE_Y + 0.005);
      if (f) cone(M, sub(f.p, mul(f.n, 0.03)), add(f.p, mul(norm(add(f.n, [0, -0.15, 0])), 0.075)), 0.06, 0.018, C.orange, { tag: 'beak', k: 0.01, fur: 0, flat: 0.75, flatDir: [0, 1, 0] });
    } else if (K.nose === 'bill') {
      f = M.front(0, NOSE_Y);
      if (f) ell(M, add(f.p, mul(f.n, 0.045)), [0.13, 0.045, 0.1], C.orange, { tag: 'beak', k: 0.01, fur: 0, mode: 'h' });
    } else if (K.nose === 'trunk') {
      f = M.front(0, NOSE_Y + 0.02);
      if (f) {
        var a = sub(f.p, mul(f.n, 0.06)), b = add(f.p, [0, -0.13, 0.13]);
        cone(M, a, b, 0.095, 0.07, C.fur, { tag: 'snout', k: 0.05 });
        cone(M, b, add(b, [0, 0.05, 0.06]), 0.07, 0.06, C.fur, { tag: 'snout', k: 0.03 });
      }
    }
  }

  /* ---------- 꼬리 ---------- */
  function tail(M, K, S, C) {
    var T0 = [0, 0.26, -0.3], base = C.fur, tip = C.tail || (S.sp && S.sp.tips ? C.point : base);
    function chain(pts, r0, r1, colFn) {
      for (var i = 0; i + 1 < pts.length; i++) {
        var k = i / (pts.length - 1), k2 = (i + 1) / (pts.length - 1);
        cone(M, pts[i], pts[i + 1], r0 + (r1 - r0) * k, r0 + (r1 - r0) * k2, colFn || base, { tag: 'tail', k: 0.03 });
      }
    }
    function tipCol(a, b, frac) {
      var ax = sub(b, a), l2 = dot(ax, ax);
      return function (p) { return dot(sub(p, a), ax) / l2 > frac ? tip : base; };
    }
    switch (K.tail) {
      case 'thin': chain([T0, add(T0, [0.07, 0.03, -0.14]), add(T0, [0.15, 0.17, -0.2]), add(T0, [0.16, 0.34, -0.16])], 0.055, 0.05, tipCol(T0, add(T0, [0.16, 0.34, -0.16]), 0.8)); break;
      case 'long': chain([T0, add(T0, [0.1, -0.12, -0.18]), add(T0, [0.28, -0.2, -0.26]), add(T0, [0.45, -0.18, -0.22])], 0.035, 0.025); break;
      case 'wag': cone(M, T0, add(T0, [0.03, 0.22, -0.12]), 0.065, 0.045, tip, { tag: 'tail', k: 0.04 }); break;
      case 'pom': ell(M, add(T0, [0, 0.02, -0.04]), [0.11, 0.11, 0.1], C.tail || (S.species === 'rabbit' || S.species === 'deer' ? C.point : base), { tag: 'tail', k: 0.04 }); break;
      case 'curl': torus(M, add(T0, [0, 0.12, -0.12]), 0.09, 0.055, tip, { F: { X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, mode: 's', k: 0.04, tag: 'tail' }); break;
      case 'pigcurl': torus(M, add(T0, [0, 0.06, -0.07]), 0.05, 0.022, tone(base, -0.05), { F: { X: [0, 1, 0], Y: [1, 0, 0], Z: [0, 0, 1] }, mode: 's', k: 0.02, tag: 'tail' }); break;
      case 'bushy': {
        var bc = add(T0, [0.13, 0.2, -0.17]), F = frameY([0.4, 1, -0.5]);
        ell(M, bc, [0.14, 0.3, 0.14], function (p) { return local(F, sub(p, bc))[1] > 0.16 ? (C.tail || C.point) : base; }, { tag: 'tail', k: 0.05, F: F });
        break;
      }
      case 'squirrel': {
        ell(M, add(T0, [0, 0.2, -0.18]), [0.17, 0.24, 0.14], base, { tag: 'tail', k: 0.08 });
        ell(M, add(T0, [0, 0.5, -0.25]), [0.18, 0.2, 0.15], base, { tag: 'tail', k: 0.08 });
        ell(M, add(T0, [0, 0.72, -0.13]), [0.15, 0.14, 0.14], C.tail || base, { tag: 'tail', k: 0.07 });
        break;
      }
      case 'ring': {
        var rc = add(T0, [0.12, 0.12, -0.2]), F2 = frameY([0.35, 0.4, -0.85]);
        ell(M, rc, [0.11, 0.26, 0.11], function (p) { var t = local(F2, sub(p, rc))[1]; return Math.floor((t + 0.3) / 0.09) % 2 ? C.patt : base; }, { tag: 'tail', k: 0.05, F: F2 });
        break;
      }
      case 'thick': cone(M, T0, add(T0, [0.05, -0.16, -0.32]), 0.12, 0.05, base, { tag: 'tail', k: 0.05 }); break;
      case 'tuft':
        chain([T0, add(T0, [0.1, 0.02, -0.2]), add(T0, [0.2, 0.22, -0.26])], 0.035, 0.03);
        ell(M, add(T0, [0.22, 0.28, -0.26]), [0.08, 0.09, 0.08], C.patt, { tag: 'tail', k: 0.03 });
        break;
      case 'bird': cone(M, add(T0, [0, 0.06, 0.02]), add(T0, [0, 0.14, -0.16]), 0.1, 0.05, C.fur, { tag: 'tail', k: 0.04, flat: 0.45, flatDir: [0, 1, 0.6] }); break;
      default: break;
    }
  }

  /* ---------- 무늬 ---------- */
  function paints(M, K, S, C, pointDiff, hands) {
    var P = S.pattern || {}, pt = C.point, pa = C.patt;
    var muzzle = (K.muzzle && pointDiff) || K.nose === 'cow';
    var muzCol = K.nose === 'cow' ? mix(C.point, rgb('#f6b8c4'), 0.4) : pt;
    M.paint(function (p, tag, col) {
      var x = p[0], y = p[1], z = p[2], ax = Math.abs(x);
      if (tag === 'head' || tag === 'snout') {
        if (K.penguin || K.face) {
          var face = Math.min(inOval(ax, y, EYE_X, EYE_Y + 0.01, 0.15, 0.15), inOval(x, y, 0, NOSE_Y - 0.03, 0.3, 0.17));
          if (z > 0.15 && face < 1) return pt;
        }
        if (P.panda && z > 0.2 && inOval(ax, y, EYE_X + 0.01, EYE_Y - 0.01, 0.1, 0.13) < 1) return pa;
        if (P.mask && z > 0.2) { if (S.species === 'raccoon' ? inOval(ax, y, EYE_X + 0.03, EYE_Y, 0.17, 0.09) < 1 : inOval(x, y, EYE_X + 0.02, EYE_Y + 0.02, 0.13, 0.12) < 1) return pa; }
        if (muzzle && z > 0.2 && inOval(x, y, 0, NOSE_Y - 0.02, 0.2, 0.12) < 1) return muzCol;
        if (K.nose === 'pig' && tag === 'snout') return col;
        if (P.stripes) {
          if (y > 1.35 && z > 0.1 && (Math.abs(x) < 0.022 || Math.abs(ax - 0.1) < 0.02) && y > 1.38 + ax * 0.6) return pa;
          if (ax > 0.48 && z > -0.1 && (Math.abs(y - 1.1) < 0.025 || Math.abs(y - 1.0) < 0.022)) return pa;
        }
        if (P.spots && !(S.sp && S.sp.spots)) {
          if (inOval(x, y, 0.23, 1.1, 0.17, 0.15) < 1 && z > 0.1) return pa;
        }
        if (K.cheeks && z > 0.05 && inOval(ax, y, 0.42, 0.88, 0.2, 0.13) < 1) return pt;
        return null;
      }
      if (tag === 'body') {
        if (K.penguin && z > 0.05 && inOval(x, y, 0, 0.42, 0.3, 0.36) < 1) return pt;
        if (P.belly && pointDiff && !K.penguin && !K.wool && z > 0.12 && inOval(x, y, 0, 0.4, 0.25, 0.25) < 1) return pt;
        if (P.back && z < -0.1) return rgb(S.parts.back);
        if (P.stripes && z < 0.15 && (Math.abs(((y * 9 + ax * 2) % 1)) < 0.2)) return pa;
        if (P.spots) {
          var sp = S.sp && S.sp.spots;
          var spots = sp ? [[0.15, 0.55, -0.3], [-0.12, 0.4, -0.33], [0.05, 0.25, -0.34], [0.28, 0.4, -0.2], [-0.27, 0.6, -0.2]] : [[0.25, 0.55, -0.2], [-0.3, 0.3, 0.1], [0.05, 0.3, -0.33]];
          for (var i = 0; i < spots.length; i++) if (len(sub(p, spots[i])) < (sp ? 0.055 : 0.16)) return sp ? C.white : pa;
        }
        return null;
      }
      if (tag === 'arm' || tag === 'leg') {
        if (P.stripes && (Math.abs((y * 10) % 1) < 0.18)) return pa;
        if (tag === 'leg' && y < 0.06) return S.parts.paws ? C.paw : tone(col, -0.06);
        if (tag === 'arm') {
          var near = [hands.R, hands.L].some(function (h) { return h && len(sub(p, h.p)) < 0.075; });
          if (near && S.parts.paws) return C.paw;
        }
        return null;
      }
      if (tag === 'tail' && P.stripes && K.tail === 'thin') return Math.abs((y * 12) % 1) < 0.25 ? pa : null;
      return null;
    });
  }

  /* ---------- 옷 ---------- */
  function clothes(M, K, S, C) {
    var t = S.clothes.type, cc = C.cloth, inflate = [BR[0] + 0.028, BR[1] + 0.02, BR[2] + 0.03];
    var slab = function (lo, hi) {
      var f = sdEll(BC, inflate);
      return function (p) { return Math.max(f(p), lo - p[1], p[1] - hi); };
    };
    var dark = tone(cc, -0.1), white = rgb('#f8f5ef');
    if (t === 'apron') {
      M.paint(function (p, tag) {
        if (tag !== 'body') return null;
        if (p[2] > 0.12 && Math.abs(p[0]) < 0.24 && p[1] > 0.12 && p[1] < 0.6) return cc;
        if (p[1] > 0.6 && p[1] < 0.68 && p[2] > 0) return cc;
        return null;
      });
      return;
    }
    if (t === 'overalls') {
      M.add(slab(0.14, 0.42), { col: cc, k: 0.015, tag: 'cloth', fur: 0.3, bc: BC, br: 0.5 });
      M.paint(function (p, tag) {
        if (tag !== 'body') return null;
        var ax = Math.abs(p[0]);
        if (p[2] > 0.15 && ax < 0.17 && p[1] < 0.64) return cc;
        if (Math.abs(ax - 0.17) < 0.035 && p[1] > 0.4 && p[1] < 0.76) return cc;
        return null;
      });
      return;
    }
    var top = 0.66;
    M.add(slab(t === 'dress' ? 0.2 : 0.16, top), {
      col: function (p) {
        var ax = Math.abs(p[0]);
        if (t === 'jacket' && p[2] > 0.2 && ax < 0.055) return white;
        if (t === 'uniform' && p[2] > 0.18 && p[1] > 0.56 - (0.2 - ax) * 0 && p[1] > 0.64 - (0.18 - ax) * 0.9 && ax < 0.18) return white;
        if (t === 'hoodie' && p[2] > 0.18 && ax < 0.19 && p[1] > 0.24 && p[1] < 0.38) return dark;
        if ((t === 'sweater' || t === 'hoodie') && p[1] < 0.22) return dark;
        return cc;
      }, k: 0.015, tag: 'cloth', fur: 0.35, bc: BC, br: 0.5
    });
    if (t === 'dress') {
      var f = sdCone([0, 0.5, 0], [0, 0.13, 0.02], 0.36, 0.5, 0.85, [0, 0, 1]);
      M.add(cutBelow(f, 0.12), { col: cc, k: 0.03, tag: 'cloth', fur: 0.3, bc: [0, 0.3, 0], br: 0.6 });
    }
    if (t === 'hoodie') ell(M, [0, 0.78, -0.27], [0.36, 0.17, 0.18], tone(cc, -0.04), { tag: 'cloth', k: 0.05, fur: 0.35 });
    var neck = M.front(0, 0.6);
    if (!neck) return;
    if (S.clothes.collar) [-1, 1].forEach(function (s) {
      var q = M.front(s * 0.08, 0.61);
      if (q) ell(M, add(q.p, mul(q.n, 0.015)), [0.08, 0.04, 0.025], white, { mode: 'h', tag: 'cloth', fur: 0, F: { X: norm([1, -s * 0.5, 0]), Y: norm([s * 0.5, 1, 0]), Z: [0, 0, 1] } });
    });
    if (S.clothes.neck === 'tie') {
      var q2 = M.front(0, 0.46);
      if (q2) box(M, add(q2.p, mul(q2.n, 0.02)), [0.035, 0.12, 0.012], 0.01, rgb(S.clothes.neckColor), { F: { X: [1, 0, 0], Y: norm(cross(q2.n, [1, 0, 0])), Z: q2.n } });
    }
    if (S.clothes.neck === 'ribbon') bowShape(M, add(neck.p, mul(neck.n, 0.03)), 0.1, rgb(S.clothes.neckColor), neck.n);
  }

  function bowShape(M, c, s, col, n) {
    n = n || [0, 0, 1];
    [-1, 1].forEach(function (k) {
      var lc = add(c, [k * s * 0.75, 0, -0.01]);
      ell(M, lc, [s * 0.75, s * 0.5, s * 0.28], col, { mode: 'h', tag: 'bow', fur: 0.15, F: tiltZ(k * 0.25) });
    });
    ell(M, add(c, mul(n, 0.012)), [s * 0.3, s * 0.35, s * 0.28], tone(col, -0.08), { mode: 'h', tag: 'bow', fur: 0.15 });
  }
  function heartShape(M, c, s, col) {
    var parts = [sdEll(add(c, [-s * 0.42, s * 0.2, 0]), [s * 0.55, s * 0.55, s * 0.4]), sdEll(add(c, [s * 0.42, s * 0.2, 0]), [s * 0.55, s * 0.55, s * 0.4]), sdCone(add(c, [0, s * 0.15, 0]), add(c, [0, -s * 0.8, 0]), s * 0.62, s * 0.08, 0.65, [0, 0, 1])];
    M.add(function (p) {
      var a = parts[0](p), b = parts[1](p), d = parts[2](p);
      var k = s * 0.3, h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1), m = b + (a - b) * h - k * h * (1 - h);
      h = clamp(0.5 + 0.5 * (d - m) / k, 0, 1);
      return d + (m - d) * h - k * h * (1 - h);
    }, { col: col, mode: 'h', tag: 'prop', fur: 0.2, bc: c, br: s * 1.4 });
  }

  /* ---------- 두르는 소품 ---------- */
  function wear(M, w, S, C, K) {
    var col = w.color ? rgb(w.color) : null;
    switch (w.kind) {
      case 'scarf': {
        var sc = col || rgb('#d9475a');
        torus(M, [0, 0.6, 0.02], 0.31, 0.075, sc, { F: tiltX(0.12), tag: 'scarf', fur: 0.4, k: 0.01 });
        cone(M, [0.16, 0.56, 0.3], [0.2, 0.36, 0.33], 0.07, 0.06, sc, { mode: 'h', tag: 'scarf', fur: 0.4, flat: 0.5, flatDir: [0, 0, 1] });
        break;
      }
      case 'bell': {
        var bc = col || rgb('#d8494f');
        torus(M, [0, 0.6, 0.02], 0.3, 0.03, bc, { F: tiltX(0.12), tag: 'collar', fur: 0, k: 0.005 });
        var f = M.front(0, 0.55);
        if (f) {
          var pc = w.sub === 'tag' ? rgb('#f3d36b') : w.sub === 'pendant' ? rgb('#f0c04e') : rgb('#f4c542');
          if (w.sub === 'tag') box(M, add(f.p, mul(f.n, 0.04)), [0.06, 0.04, 0.01], 0.012, pc, {});
          else ell(M, add(f.p, mul(f.n, 0.05)), [0.055, 0.055, 0.055], pc, { mode: 'h', tag: 'bell', fur: 0 });
        }
        break;
      }
      case 'backpack': {
        var bp = col || rgb('#e2a74f');
        if (w.sub === 'side') { box(M, [0.46, 0.32, 0.08], [0.06, 0.12, 0.13], 0.05, bp, {}); break; }
        box(M, [0, 0.48, -0.4], [0.25, 0.22, 0.1], 0.08, bp, {});
        M.paint(function (p, tag) {
          if (tag !== 'body' && tag !== 'cloth') return null;
          return Math.abs(Math.abs(p[0]) - 0.2) < 0.035 && p[1] > 0.38 && p[2] > -0.3 ? tone(bp, -0.1) : null;
        });
        break;
      }
      case 'hat': {
        var hc = col || (w.sub === 'straw' ? rgb('#efd08c') : rgb('#7fa7d8'));
        var dome = sdEll(HC, [HR[0] + 0.035, HR[1] + 0.035, HR[2] + 0.035]);
        if (w.sub === 'beret') {
          ell(M, [0.08, 1.6, -0.02], [0.52, 0.11, 0.48], hc, { mode: 'h', tag: 'hat', fur: 0.4, F: tiltZ(-0.18) });
          ell(M, [0.05, 1.72, -0.02], [0.03, 0.04, 0.03], tone(hc, -0.1), { mode: 'h', tag: 'hat', fur: 0 });
        } else if (w.sub === 'straw') {
          M.add(cutBelow(sdEll([0, 1.42, 0], [0.5, 0.3, 0.46]), 1.42), { col: hc, mode: 'h', tag: 'hat', fur: 0, bc: [0, 1.5, 0], br: 0.6 });
          ell(M, [0, 1.43, 0], [0.92, 0.025, 0.85], hc, { mode: 'h', tag: 'hat', fur: 0 });
          M.paint(function (p, tag) { return tag === 'hat' && p[1] > 1.44 && p[1] < 1.52 && Math.abs(p[0]) < 0.52 ? rgb('#d6574f') : null; });
        } else {
          M.add(cutBelow(dome, 1.36), { col: function (p) { return w.sub === 'beanie' && p[1] < 1.43 ? tone(hc, -0.08) : hc; }, mode: 'h', tag: 'hat', fur: w.sub === 'beanie' ? 0.5 : 0.1, bc: [0, 1.5, 0], br: 0.7 });
          if (w.sub === 'beanie') ell(M, [0, 1.7, 0], [0.1, 0.1, 0.1], tone(hc, 0.3), { mode: 'h', tag: 'hat', fur: 0.8 });
          else ell(M, [0, 1.38, 0.38], [0.34, 0.025, 0.26], hc, { mode: 'h', tag: 'hat', fur: 0 });
        }
        break;
      }
      case 'bow': {
        var bw = col || rgb('#f17aa0');
        var b = ellPoint(HC, HR, [0.5, 0.85, 0.25], 1.0);
        bowShape(M, b, 0.1, bw, ellNormal(HC, HR, b));
        break;
      }
      case 'headphones': {
        var hp = col || rgb('#f0eee9');
        torus(M, HC, 0.62, 0.035, hp, { F: { X: [1, 0, 0], Y: [0, 0, 1], Z: [0, -1, 0] }, cutBelow: HC[1], tag: 'phones', fur: 0 });
        [-1, 1].forEach(function (s) { ell(M, [s * 0.64, 1.1, 0], [0.07, 0.14, 0.13], tone(hp, -0.12), { mode: 'h', tag: 'phones', fur: 0 }); });
        break;
      }
      default: break;
    }
  }
  function wearDecal(D, w, S, C) {
    if (w.kind === 'glasses') {
      var gc = w.color ? rgb(w.color) : rgb('#3b2a26');
      [-1, 1].forEach(function (s) {
        if (w.sub === 'sun') D.dot(s * EYE_X, EYE_Y, 0.085, 0.075, rgb('#2a2730'), 0.004, true);
        D.ring(s * EYE_X, EYE_Y, 0.088, 0.011, gc, 0.006);
      });
      D.line([[-EYE_X + 0.088, EYE_Y + 0.01], [0, EYE_Y + 0.025], [EYE_X - 0.088, EYE_Y + 0.01]], 0.011, gc, 0.006);
    }
    if (w.kind === 'bandaid') {
      D.line([[0.3, 0.97], [0.4, 1.0]], 0.045, rgb('#f0c9a0'), 0.002);
      D.line([[0.34, 0.98], [0.36, 0.99]], 0.02, rgb('#e2b085'), 0.004);
    }
  }

  /* ---------- 얼굴 ---------- */
  function faceDecals(D, K, S, C) {
    var f = S.face || 'smile';
    var eyeCol = mix(rgb(S.eyes.color || '#2b2228'), rgb('#141012'), 0.82);
    var lineCol = luma(C.fur) < 0.25 && !K.penguin ? rgb('#f3e8e0') : rgb('#33282a');
    var ey = K.frog ? 1.5 : EYE_Y, ex = K.frog ? 0.27 : EYE_X;
    var white = rgb('#ffffff');
    function dotEye(s, r) {
      r = r || 0.043;
      D.dot(s * ex, ey, r, r * 1.08, eyeCol, 0, true);
      D.dot(s * ex - r * 0.3, ey + r * 0.38, r * 0.3, r * 0.3, white, 0.003);
    }
    function closedEye(s, up) {
      // up: ^ (웃음)  아니면 ︶ (졸림)
      D.line(up ? arc(s * ex, ey - 0.012, 0.042, 0.032, 0.15, Math.PI - 0.15, 8) : arc(s * ex, ey + 0.012, 0.042, 0.028, Math.PI + 0.15, Math.PI * 2 - 0.15, 8), 0.014, lineCol);
    }
    function brow(s, ang, dy) {
      var cx = s * ex, cy = ey + 0.085 + (dy || 0), a = (ang || 0) * s;
      D.line([[cx - 0.04, cy - Math.sin(a) * 0.04], [cx + 0.04, cy + Math.sin(a) * 0.04]], 0.014, lineCol);
    }
    function blush(k) {
      [-1, 1].forEach(function (s) { D.dot(s * 0.35, NOSE_Y - 0.01, 0.075, 0.045, mix(C.fur, rgb('#ff8fa6'), k), -0.012); });
    }
    var hasMouth = K.nose !== 'beak' && K.nose !== 'bill' && K.nose !== 'trunk';
    var my = K.nose === 'pig' ? 0.86 : K.nose === 'cow' ? 0.9 : MOUTH_Y;
    var mw = K.frog ? 0.1 : 0.032;

    switch (f) {
      case 'laugh': closedEye(-1, true); closedEye(1, true); blush(0.55); break;
      case 'sleepy': closedEye(-1, false); closedEye(1, false); blush(0.35); break;
      case 'wink': dotEye(1); closedEye(-1, true); blush(0.45); break;
      case 'surprised': dotEye(-1, 0.05); dotEye(1, 0.05); blush(0.3); break;
      case 'sad': dotEye(-1); dotEye(1); brow(-1, -0.4, 0); brow(1, -0.4, 0); blush(0.3); break;
      case 'angry': dotEye(-1); dotEye(1); brow(-1, 0.5, -0.01); brow(1, 0.5, -0.01); blush(0.25); break;
      case 'shy': dotEye(-1); dotEye(1); blush(0.75); break;
      default: dotEye(-1); dotEye(1); blush(0.4); break;
    }

    // 코
    var nc = K.nose === 'pink' ? rgb('#e98b9c') : rgb('#2e2426');
    if (K.nose === 'pink') D.dot(0, NOSE_Y, 0.024, 0.016, nc, 0.002, true);
    else if (K.nose === 'dark') D.dot(0, NOSE_Y, 0.034, 0.022, nc, 0.002, true);
    else if (K.nose === 'koala') D.dot(0, NOSE_Y + 0.005, 0.05, 0.065, nc, 0.002, true);
    else if (K.nose === 'pig') { [-1, 1].forEach(function (s) { D.dot(s * 0.035, NOSE_Y - 0.02, 0.014, 0.022, tone(mix(C.fur, rgb('#f08ca0'), 0.25), -0.45), 0.002); }); }
    else if (K.nose === 'cow') { [-1, 1].forEach(function (s) { D.dot(s * 0.05, 0.95, 0.014, 0.018, tone(C.point, -0.5), 0.002); }); }

    // 입: 표정마다 하나, 작게
    if (hasMouth) {
      var mc = lineCol, top = K.nose === 'pink' || K.nose === 'dark' ? NOSE_Y - 0.02 : null;
      if (top != null && f !== 'surprised' && f !== 'laugh') D.line([[0, top], [0, my + 0.005]], 0.011, mc);
      switch (f) {
        case 'laugh':
          D.dot(0, my - 0.012, mw * 1.05, 0.03, rgb('#7a2f3a'), 0.001);
          D.dot(0, my - 0.03, mw * 0.6, 0.014, rgb('#f08a98'), 0.003);
          break;
        case 'surprised': D.ring(0, my - 0.01, 0.018, 0.011, mc); break;
        case 'sad': D.line(arc(0, my - 0.03, mw, 0.018, 0.3, Math.PI - 0.3, 6), 0.011, mc); break;
        case 'angry': D.line(arc(0, my - 0.03, mw * 0.8, 0.012, 0.3, Math.PI - 0.3, 6), 0.011, mc); break;
        case 'neutral': case 'sleepy': D.line([[-mw * 0.6, my - 0.003], [mw * 0.6, my - 0.003]], 0.011, mc); break;
        case 'pout': D.ring(0, my - 0.008, 0.012, 0.01, mc); break;
        case 'smirk': D.line(arc(0.01, my + 0.004, mw, 0.016, Math.PI + 0.5, Math.PI * 2 + 0.1, 6), 0.011, mc); break;
        default: D.line(arc(0, my + 0.008, mw, 0.02, Math.PI + 0.3, Math.PI * 2 - 0.3, 6), 0.011, mc); break;
      }
    }
    // 수염
    if (K.whisk) {
      var wc = luma(C.fur) < 0.3 ? rgb('#e9e2da') : tone(C.fur, -0.45);
      [-1, 1].forEach(function (s) {
        D.line([[s * 0.3, NOSE_Y], [s * 0.43, NOSE_Y + 0.02]], 0.007, wc);
        D.line([[s * 0.3, NOSE_Y - 0.03], [s * 0.42, NOSE_Y - 0.04]], 0.007, wc);
      });
    }
  }

  /* ---------- 손 소품 ---------- */
  function handProp(M, item, h, C) {
    var p = h.p, s = h.s, col = item.color ? rgb(item.color) : null;
    var fwd = add(p, [0, 0.02, 0.07]);
    function E(c, r, cl, o) { o = o || {}; ell(M, c, r, cl, { mode: 'h', tag: 'prop', fur: o.fur == null ? 0.15 : o.fur, F: o.F }); }
    function Cn(a, b, ra, rb, cl, o) { o = o || {}; cone(M, a, b, ra, rb, cl, { mode: 'h', tag: 'prop', fur: o.fur == null ? 0.1 : o.fur, flat: o.flat, flatDir: o.flatDir }); }
    function flowerHead(c, r, pc) {
      for (var i = 0; i < 5; i++) { var a = i / 5 * Math.PI * 2; E(add(c, [Math.cos(a) * r, Math.sin(a) * r, 0]), [r * 0.75, r * 0.75, r * 0.4], pc); }
      E(add(c, [0, 0, r * 0.25]), [r * 0.5, r * 0.5, r * 0.35], rgb('#f7d257'));
    }
    var green = rgb('#6fb35b');
    switch (item.kind) {
      case 'flower':
        if (/클로버/.test(item.text || '')) {
          Cn(add(p, [0, -0.04, 0.06]), add(p, [0, 0.2, 0.07]), 0.012, 0.012, green);
          for (var i = 0; i < 4; i++) { var a = i / 4 * Math.PI * 2 + 0.78; E(add(p, [Math.cos(a) * 0.045, 0.24 + Math.sin(a) * 0.045, 0.07]), [0.045, 0.045, 0.015], rgb('#4f9d4a')); }
        } else {
          Cn(add(p, [0, -0.04, 0.06]), add(p, [0, 0.22, 0.07]), 0.012, 0.012, green);
          flowerHead(add(p, [0, 0.26, 0.07]), 0.045, col || rgb('#f48aa6'));
        }
        break;
      case 'bouquet':
        Cn(add(p, [0, -0.06, 0.08]), add(p, [0, 0.15, 0.09]), 0.02, 0.085, rgb('#f6efe2'));
        [[-0.055, 0.2, 0.11], [0.055, 0.21, 0.11], [0, 0.25, 0.1]].forEach(function (o, i) { flowerHead(add(p, o), 0.035, col || [rgb('#f48aa6'), rgb('#f7f0f5'), rgb('#f9b6c8')][i]); });
        break;
      case 'balloon':
        Cn(p, add(p, [0.04, 0.55, -0.02]), 0.006, 0.006, rgb('#f2f0ec'), { fur: 0 });
        E(add(p, [0.05, 0.72, -0.02]), [0.15, 0.18, 0.15], col || rgb('#ef5a6f'), { fur: 0 });
        break;
      case 'umbrella': {
        var uc = col || rgb('#86b9e6');
        // 접은 우산을 지팡이처럼 짚는다
        var top = add(p, [0, 0.06, 0.06]), tipP = [p[0] + s * 0.04, 0.03, p[2] + 0.1];
        Cn(top, tipP, 0.014, 0.012, rgb('#7a5a46'), { fur: 0 });
        Cn(add(top, mul(sub(tipP, top), 0.18)), add(top, mul(sub(tipP, top), 0.85)), 0.075, 0.02, uc, { fur: 0 });
        torus(M, add(top, [0, 0.05, -0.04]), 0.04, 0.013, rgb('#7a5a46'), { F: { X: [0, 0, 1], Y: [1, 0, 0], Z: [0, 1, 0] }, cutBelow: top[1] + 0.05, tag: 'prop', fur: 0 });
        break;
      }
      case 'icecream':
        Cn(add(p, [0, -0.02, 0.07]), add(p, [0, 0.14, 0.08]), 0.012, 0.06, rgb('#e0ac6a'), { fur: 0 });
        E(add(p, [0, 0.18, 0.08]), [0.07, 0.065, 0.07], col || rgb('#f7b5c7'), { fur: 0.2 });
        break;
      case 'candy':
        Cn(p, add(p, [0, 0.2, 0.05]), 0.008, 0.008, rgb('#fbfbf7'), { fur: 0 });
        E(add(p, [0, 0.27, 0.06]), [0.08, 0.08, 0.025], col || rgb('#f37ea1'), { fur: 0 });
        break;
      case 'fish':
        E(add(fwd, [0, 0.03, 0.04]), [0.13, 0.06, 0.04], col || rgb('#9cb9d4'), { fur: 0 });
        Cn(add(fwd, [s * 0.1, 0.03, 0.04]), add(fwd, [s * 0.18, 0.03, 0.04]), 0.01, 0.05, col || rgb('#9cb9d4'), { fur: 0, flat: 0.3, flatDir: [0, 0, 1] });
        break;
      case 'carrot':
        Cn(add(p, [0, -0.08, 0.08]), add(p, [0, 0.12, 0.08]), 0.015, 0.05, rgb('#f08a35'), { fur: 0 });
        Cn(add(p, [0, 0.12, 0.08]), add(p, [0.02, 0.22, 0.08]), 0.02, 0.008, green, { fur: 0 });
        Cn(add(p, [0, 0.12, 0.08]), add(p, [-0.03, 0.2, 0.08]), 0.02, 0.008, green, { fur: 0 });
        break;
      case 'bone':
        Cn(add(fwd, [-0.1, 0.03, 0]), add(fwd, [0.1, 0.03, 0]), 0.025, 0.025, rgb('#f6efe0'), { fur: 0 });
        [[-0.1, 0.055], [-0.1, 0.005], [0.1, 0.055], [0.1, 0.005]].forEach(function (o) { E(add(fwd, [o[0], o[1], 0]), [0.035, 0.035, 0.035], rgb('#f6efe0'), { fur: 0 }); });
        break;
      case 'cup':
        Cn(add(fwd, [0, -0.04, 0.02]), add(fwd, [0, 0.12, 0.02]), 0.05, 0.062, col || rgb('#f3ede3'), { fur: 0 });
        E(add(fwd, [0, 0.125, 0.02]), [0.058, 0.02, 0.058], rgb('#8a5a3a'), { fur: 0 });
        break;
      case 'book': box(M, add(fwd, [0, 0.05, 0.02]), [0.1, 0.12, 0.025], 0.01, col || rgb('#7a9bd1'), {}); break;
      case 'phone': box(M, add(fwd, [0, 0.06, 0]), [0.05, 0.09, 0.01], 0.012, col || rgb('#3b3a44'), {}); break;
      case 'letter':
        box(M, add(fwd, [0, 0.05, 0.02]), [0.1, 0.065, 0.008], 0.004, col || rgb('#fbf6ec'), {});
        E(add(fwd, [0, 0.05, 0.03]), [0.018, 0.018, 0.008], rgb('#e45a6c'), { fur: 0 });
        break;
      case 'plush': {
        var pc = col || rgb('#c9976b');
        E(add(fwd, [0, 0.02, 0.03]), [0.065, 0.06, 0.055], pc, { fur: 0.8 });
        E(add(fwd, [0, 0.12, 0.03]), [0.07, 0.065, 0.06], pc, { fur: 0.8 });
        [-1, 1].forEach(function (k) { E(add(fwd, [k * 0.055, 0.18, 0.02]), [0.025, 0.025, 0.02], pc, { fur: 0.8 }); });
        break;
      }
      case 'camera':
        box(M, add(fwd, [0, 0.05, 0.02]), [0.1, 0.065, 0.04], 0.015, col || rgb('#4a4650'), {});
        Cn(add(fwd, [0, 0.05, 0.05]), add(fwd, [0, 0.05, 0.09]), 0.035, 0.032, rgb('#2a2830'), { fur: 0 });
        break;
      case 'heart': heartShape(M, add(fwd, [0, 0.08, 0.03]), 0.09, col || rgb('#ef5a78')); break;
      case 'acorn':
        E(add(fwd, [0, 0.04, 0.02]), [0.05, 0.06, 0.05], rgb('#c58a4e'), { fur: 0 });
        E(add(fwd, [0, 0.085, 0.02]), [0.058, 0.03, 0.058], rgb('#7a5434'), { fur: 0.3 });
        break;
      default: {
        var gc = col || rgb('#f2a7b8'), rib = rgb('#fbf6ec'), gp = add(fwd, [0, 0.06, 0.03]);
        M.add(sdBox(gp, [0.09, 0.08, 0.08], 0.015), { col: function (q) { return Math.abs(q[0] - gp[0]) < 0.018 || Math.abs(q[2] - gp[2]) < 0.018 ? rib : gc; }, mode: 'h', tag: 'prop', fur: 0, bc: gp, br: 0.16 });
        bowShape(M, add(gp, [0, 0.09, 0]), 0.045, rib, [0, 1, 0]);
      }
    }
  }

  /* =====================================================================
   * 그리기
   * ===================================================================== */
  var CAM = { eye: [0, 1.3, 7.6], target: [0, 0.8, 0], fov: 26 * Math.PI / 180 };
  var LIGHT = norm([-0.5, 0.78, 0.65]), FILL = norm([0.7, 0.1, 0.7]), VIEWV = norm(sub(CAM.eye, CAM.target));
  var SHELLS = 12, FUR_LEN = 0.018;

  function m4persp(fov, asp, n, f) { var t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
  function m4look(e, t, u) {
    var z = norm(sub(e, t)), x = norm(cross(u, z)), y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
  }
  function m4mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o;
  }
  function m4rotY(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
  function xform4(m, p) {
    var x = p[0], y = p[1], z = p[2];
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]];
  }

  var VS = [
    'attribute vec3 aP; attribute vec3 aN; attribute vec3 aC; attribute float aF; attribute float aA;',
    'uniform mat4 uVP; uniform mat4 uM; uniform float uBob; uniform float uShell; uniform float uFur;',
    'varying vec3 vN; varying vec3 vC; varying vec3 vO; varying float vF; varying float vA;',
    'void main(){',
    '  vO = aP; vC = aC; vF = aF; vA = aA;',
    '  vN = (uM * vec4(aN, 0.0)).xyz;',
    '  vec3 p = aP + aN * (uFur * uShell * max(aF, 0.0));',
    '  gl_Position = uVP * uM * vec4(p + vec3(0.0, uBob, 0.0), 1.0);',
    '}'
  ].join('\n');
  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec3 vN; varying vec3 vC; varying vec3 vO; varying float vF; varying float vA;',
    'uniform vec3 uL; uniform vec3 uF; uniform vec3 uV; uniform vec3 uSheen; uniform float uAmb; uniform float uShell;',
    'float hash(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }',
    'void main(){',
    '  float fur = clamp(vF, 0.0, 1.0);',
    '  vec3 g = vO * 190.0; float h = hash(floor(g));',
    '  if (uShell > 0.0) {',
    '    if (fur < 0.05) discard;',
    '    float r = length(fract(g) - 0.5);',
    '    float keep = h * fur;',
    '    if (keep < uShell * 0.7 + 0.06 || r > 0.75 - uShell * 0.45) discard;',
    '  }',
    '  vec3 n = normalize(vN);',
    '  float d = dot(n, uL);',
    '  float wrap = clamp(d * 0.5 + 0.5, 0.0, 1.0);',
    '  float fill = max(dot(n, uF), 0.0);',
    '  float ndv = max(dot(n, uV), 0.0);',
    '  float ao = mix(1.0, vA, 0.85);',
    '  vec3 c = vC * (uAmb + wrap * 0.5 + fill * 0.1) * ao;',
    '  float depth = mix(1.0, mix(0.87, 1.03, uShell) * (0.975 + h * 0.05), fur);',
    '  c *= depth;',
    '  c += uSheen * pow(1.0 - ndv, 2.2) * 0.34 * fur * ao;',
    '  if (vF < -0.5) { vec3 rr = reflect(-uL, n); c += vec3(pow(max(dot(rr, uV), 0.0), 40.0) * 0.7 + pow(1.0 - ndv, 3.0) * 0.05); }',
    '  else if (fur < 0.3) { vec3 rr2 = reflect(-uL, n); c += vec3(pow(max(dot(rr2, uV), 0.0), 24.0) * 0.18); }',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  function View(canvas) {
    this.canvas = canvas; this.mesh = null; this.gl = null;
    try { this.gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true }) || canvas.getContext('experimental-webgl', { antialias: true, alpha: true }); } catch (e) { this.gl = null; }
    if (this.gl) { try { this._initGL(); } catch (e) { this.gl = null; } }
    if (!this.gl) this.ctx = canvas.getContext('2d');
    this.mode = this.gl ? 'webgl' : '2d';
  }
  View.prototype._initGL = function () {
    var gl = this.gl;
    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link');
    this.pr = pr; this.loc = {};
    var self = this;
    ['aP', 'aN', 'aC', 'aF', 'aA'].forEach(function (n) { self.loc[n] = gl.getAttribLocation(pr, n); });
    ['uVP', 'uM', 'uBob', 'uShell', 'uFur', 'uL', 'uF', 'uV', 'uSheen', 'uAmb'].forEach(function (n) { self.loc[n] = gl.getUniformLocation(pr, n); });
    this.uint = gl.getExtension('OES_element_index_uint');
    this.vbo = gl.createBuffer(); this.ibo = gl.createBuffer();
  };
  View.prototype.setMesh = function (mesh) {
    this.mesh = mesh;
    if (this.gl) {
      var gl = this.gl, nv = mesh.nv, data = new Float32Array(nv * 11);
      for (var i = 0; i < nv; i++) {
        var o = i * 11;
        data[o] = mesh.pos[i * 3]; data[o + 1] = mesh.pos[i * 3 + 1]; data[o + 2] = mesh.pos[i * 3 + 2];
        data[o + 3] = mesh.nrm[i * 3]; data[o + 4] = mesh.nrm[i * 3 + 1]; data[o + 5] = mesh.nrm[i * 3 + 2];
        data[o + 6] = mesh.col[i * 3]; data[o + 7] = mesh.col[i * 3 + 1]; data[o + 8] = mesh.col[i * 3 + 2];
        data[o + 9] = mesh.fur[i]; data[o + 10] = mesh.ao[i];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      var idx;
      if (nv < 65536) { idx = new Uint16Array(mesh.idx); this.itype = gl.UNSIGNED_SHORT; }
      else if (this.uint) { idx = mesh.idx; this.itype = gl.UNSIGNED_INT; }
      else { idx = new Uint16Array(0); this.itype = gl.UNSIGNED_SHORT; }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      this.count = idx.length;
    } else this._prep2D();
  };
  View.prototype.matrices = function (yaw) {
    var c = this.canvas;
    return { VP: m4mul(m4persp(CAM.fov, c.width / c.height, 0.5, 30), m4look(CAM.eye, CAM.target, [0, 1, 0])), M: m4rotY(yaw) };
  };
  View.prototype.project = function (p, yaw, bob) {
    var m = this.matrices(yaw), q = xform4(m.VP, xform4(m.M, [p[0], p[1] + (bob || 0), p[2]]));
    return [(q[0] / q[3] * 0.5 + 0.5) * this.canvas.width, (0.5 - q[1] / q[3] * 0.5) * this.canvas.height];
  };
  View.prototype.render = function (o) {
    if (!this.mesh) return;
    if (this.gl) this._renderGL(o); else this._render2D(o);
  };
  View.prototype._renderGL = function (o) {
    var gl = this.gl, L = this.loc, m = this.matrices(o.yaw);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.useProgram(this.pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    var st = 44;
    gl.enableVertexAttribArray(L.aP); gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(L.aN); gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(L.aC); gl.vertexAttribPointer(L.aC, 3, gl.FLOAT, false, st, 24);
    gl.enableVertexAttribArray(L.aF); gl.vertexAttribPointer(L.aF, 1, gl.FLOAT, false, st, 36);
    gl.enableVertexAttribArray(L.aA); gl.vertexAttribPointer(L.aA, 1, gl.FLOAT, false, st, 40);
    gl.uniformMatrix4fv(L.uVP, false, new Float32Array(m.VP));
    gl.uniformMatrix4fv(L.uM, false, new Float32Array(m.M));
    gl.uniform1f(L.uBob, o.bob || 0);
    gl.uniform1f(L.uFur, FUR_LEN);
    gl.uniform3fv(L.uL, LIGHT); gl.uniform3fv(L.uF, FILL); gl.uniform3fv(L.uV, VIEWV);
    gl.uniform3fv(L.uSheen, o.rim || [1, 0.95, 0.9]);
    gl.uniform1f(L.uAmb, o.amb || 0.5);
    var shells = o.shells == null ? SHELLS : o.shells;
    for (var i = 0; i <= shells; i++) {
      gl.uniform1f(L.uShell, i / Math.max(1, shells));
      if (i === 0) gl.uniform1f(L.uShell, 0);
      gl.drawElements(gl.TRIANGLES, this.count, this.itype, 0);
    }
  };
  // WebGL이 없을 때: 삼각형을 깊이순으로 칠한다
  View.prototype._prep2D = function () {
    var m = this.mesh, T = [];
    for (var t = 0; t < m.nt; t++) {
      var a = m.idx[t * 3], b = m.idx[t * 3 + 1], c = m.idx[t * 3 + 2];
      var cen = [0, 1, 2].map(function (k) { return (m.pos[a * 3 + k] + m.pos[b * 3 + k] + m.pos[c * 3 + k]) / 3; });
      var nn = norm([0, 1, 2].map(function (k) { return m.nrm[a * 3 + k] + m.nrm[b * 3 + k] + m.nrm[c * 3 + k]; }));
      var col = [0, 1, 2].map(function (k) { return (m.col[a * 3 + k] + m.col[b * 3 + k] + m.col[c * 3 + k]) / 3; });
      var ao = (m.ao[a] + m.ao[b] + m.ao[c]) / 3, decal = t * 3 >= 0 && m.fur[a] <= 0 && a >= m.nBody;
      T.push({ v: [a, b, c], cen: cen, n: nn, col: col, ao: ao, decal: decal, gloss: m.fur[a] < -0.5 });
    }
    this.tris2 = T;
  };
  View.prototype._render2D = function (o) {
    var ctx = this.ctx, c = this.canvas, mesh = this.mesh, m = this.matrices(0);
    ctx.clearRect(0, 0, c.width, c.height);
    var cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), W = c.width, H = c.height, bob = o.bob || 0;
    var scr = new Float32Array(mesh.nv * 3);
    for (var i = 0; i < mesh.nv; i++) {
      var x = mesh.pos[i * 3], y = mesh.pos[i * 3 + 1] + bob, z = mesh.pos[i * 3 + 2];
      var q = xform4(m.VP, [cy * x + sy * z, y, -sy * x + cy * z]);
      scr[i * 3] = (q[0] / q[3] * 0.5 + 0.5) * W; scr[i * 3 + 1] = (0.5 - q[1] / q[3] * 0.5) * H; scr[i * 3 + 2] = q[2] / q[3];
    }
    var amb = o.amb || 0.5, sheen = o.rim || [1, 0.95, 0.9], list = [];
    this.tris2.forEach(function (t) {
      var a = t.v[0], b = t.v[1], cc = t.v[2];
      var area = (scr[b * 3] - scr[a * 3]) * (scr[cc * 3 + 1] - scr[a * 3 + 1]) - (scr[cc * 3] - scr[a * 3]) * (scr[b * 3 + 1] - scr[a * 3 + 1]);
      if (area >= 0) return;
      var n = [cy * t.n[0] + sy * t.n[2], t.n[1], -sy * t.n[0] + cy * t.n[2]];
      var wrap = clamp(dot(n, LIGHT) * 0.5 + 0.5, 0, 1), fill = Math.max(0, dot(n, FILL)), ndv = Math.max(0, dot(n, VIEWV));
      var ao = 1 + (t.ao - 1) * 0.85, f = (amb + wrap * 0.5 + fill * 0.1) * ao;
      var rim = t.decal ? 0 : Math.pow(1 - ndv, 2.6) * 0.3 * ao;
      var col = t.col.map(function (v, k) { return Math.round(clamp(v * f * (t.decal ? 1 : 0.94) + sheen[k] * rim, 0, 1) * 255); });
      list.push({ d: (scr[a * 3 + 2] + scr[b * 3 + 2] + scr[cc * 3 + 2]) / 3 - (t.decal ? 0.002 : 0), v: t.v, c: 'rgb(' + col.join(',') + ')' });
    });
    list.sort(function (p, q) { return q.d - p.d; });
    ctx.lineJoin = 'round';
    list.forEach(function (t) {
      var a = t.v[0], b = t.v[1], cc = t.v[2];
      ctx.beginPath(); ctx.moveTo(scr[a * 3], scr[a * 3 + 1]); ctx.lineTo(scr[b * 3], scr[b * 3 + 1]); ctx.lineTo(scr[cc * 3], scr[cc * 3 + 1]); ctx.closePath();
      ctx.fillStyle = t.c; ctx.strokeStyle = t.c; ctx.lineWidth = 0.7; ctx.fill(); ctx.stroke();
    });
  };

  root.PlushFigure = { build: build, View: View, rgb: rgb, tone: tone, mix: mix, KIND: KIND };
})(this);

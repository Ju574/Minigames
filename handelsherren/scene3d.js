/* Handelsherren – 3D-Ansicht in der Feldkarte
   Eigene kleine WebGL-Darstellung ohne fremde Bibliothek: ein Bauplatz, auf dem Häuser und
   am Ende eine Burg Stück für Stück entstehen – je Farbgruppe in eigenem Baustil.
   Nur Darstellung; die Spielregeln wissen davon nichts. */
'use strict';

window.HH3D = (() => {
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const shade = (h, f) => '#' + rgb(h).map(v => Math.max(0, Math.min(255, Math.round(v * 255 * f))).toString(16).padStart(2, '0')).join('');

  /* ---------- Matrizen (spaltenweise wie in WebGL) ---------- */
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  // Verschieben, um y und z drehen, gleichmäßig skalieren
  function trs(x, y, z, ry, rz, s) {
    const cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    return new Float32Array([
      cy * cz * s, sz * s, -sy * cz * s, 0,
      -cy * sz * s, cz * s, sy * sz * s, 0,
      sy * s, 0, cy * s, 0,
      x, y, z, 1,
    ]);
  }
  function persp(fov, asp, n, f) {
    const t = 1 / Math.tan(fov / 2), m = new Float32Array(16);
    m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f);
    return m;
  }
  function lookAt(e, c) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
    const zl = Math.hypot(zx, zy, zz); zx /= zl; zy /= zl; zz /= zl;
    let xx = zz, xz = -zx;
    const xl = Math.hypot(xx, xz); xx /= xl; xz /= xl;
    const yx = zy * xz, yy = zz * xx - zx * xz, yz = -zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      0, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * e[0] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1,
    ]);
  }

  /* ---------- Formen: Dreiecke mit Flächennormalen (kantiger Look) ---------- */
  function tri(g, a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    [a, b, c].forEach(p => g.push(p[0], p[1], p[2], nx, ny, nz));
  }
  const quad = (g, a, b, c, d) => { tri(g, a, b, c); tri(g, a, c, d); };
  const SHAPES = {
    // Quader, Boden bei y = 0
    box(w, h, d) {
      const x = w / 2, z = d / 2, g = [];
      const P = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z]];
      [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]].forEach(q => quad(g, P[q[0]], P[q[1]], P[q[2]], P[q[3]]));
      return g;
    },
    // Satteldach: Dreieck quer, First entlang z
    roof(w, h, d) {
      const x = w / 2, z = d / 2, g = [];
      const A = [-x, 0, z], Bp = [x, 0, z], C = [0, h, z], A2 = [-x, 0, -z], B2 = [x, 0, -z], C2 = [0, h, -z];
      tri(g, A, Bp, C); tri(g, A2, C2, B2);
      quad(g, A, C, C2, A2); quad(g, Bp, B2, C2, C); quad(g, A, A2, B2, Bp);
      return g;
    },
    // Zylinder oder Kegel (r1 = 0), Boden bei y = 0
    cyl(r0, r1, h, n) {
      const g = [];
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2;
        const p0 = [Math.cos(a) * r0, 0, Math.sin(a) * r0], p1 = [Math.cos(b) * r0, 0, Math.sin(b) * r0];
        const q0 = [Math.cos(a) * r1, h, Math.sin(a) * r1], q1 = [Math.cos(b) * r1, h, Math.sin(b) * r1];
        if (r1 > 0) { quad(g, p0, p1, q1, q0); tri(g, [0, h, 0], q0, q1); } else tri(g, p0, p1, [0, h, 0]);
        tri(g, [0, 0, 0], p1, p0);
      }
      return g;
    },
    // kleine kantige Kugel (Rauch, Staub, Felsen, Laub)
    ball() {
      const g = [], V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const F = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
      const mid = (a, b) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], l = Math.hypot(...m); return m.map(v => v / l); };
      F.forEach(([i, j, k]) => {
        const a = V[i], b = V[j], c = V[k], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        tri(g, a, ab, ca); tri(g, ab, b, bc); tri(g, ca, bc, c); tri(g, ab, bc, ca);
      });
      return g;
    },
  };

  /* ---------- Baustile je Farbgruppe ---------- */
  // C (Marktflecken) nimmt die Hof-Farben vom Brett, die anderen haben feste Farben
  const HOF = [{ wall: '#ece2cb', roof: '#b4513f' }, { wall: '#e4e0d6', roof: '#5e6c7c' }, { wall: '#efe6cf', roof: '#b38c4e' }];
  const STYLES = {
    A: { name: 'Weiler', tile: '#5f7a3c', wall: '#a8875e', floors: 1, roof: '#c8a556', roofH: 0.85, roofW: 1.5, thatch: true, castle: 'wood', deco: 'fence' },
    B: { name: 'Dörfer', keepDeco: true, tile: '#5a7d36', wall: '#ece2cb', timber: true, floors: 1, tall: true, roof: '#b4513f', roofH: 0.95, castle: 'motte', deco: 'well' },
    C: { name: 'Marktflecken', tile: '#56733a', timber: true, floors: 2, castle: 'stone', deco: 'stall' },
    D: { name: 'Flussorte', shift: -0.3, tile: '#4f7440', wall: '#9d988d', wall2: '#8a6a48', floors: 2, roof: '#4c5a66', castle: 'water', deco: 'river' },
    E: { name: 'Bergstädte', tile: '#6a6d5c', wall: '#8f8a80', floors: 1, tall: true, roof: '#3f4650', roofH: 0.8, castle: 'rock', deco: 'rocks' },
    F: { name: 'Burgstädte', tile: '#5b6b3e', wall: '#a4553b', floors: 2, roof: '#6e2a24', gable: true, castle: 'brick', deco: 'plaza' },
    G: { name: 'Residenzen', keepDeco: true, tile: '#4e7a45', wall: '#f1ece0', floors: 2, roof: '#4d6a8a', trim: true, castle: 'palace', deco: 'hedge' },
  };
  const WOOD = '#7a5a3a', TIMBER = '#4a2e1f', DOOR = '#2b211b', GLASS = '#ffd27a', STONE = '#8f8a80', GOLD = '#d9ab3e', WATER = '#3f7f95';
  const SLOTS = [[0, 0.5, 0], [-1.15, -0.55, 0.35], [1.15, -0.45, -0.3]];

  /* ---------- WebGL ---------- */
  const VS = `attribute vec3 aP; attribute vec3 aN;
uniform mat4 uVP; uniform mat4 uM; uniform mediump float uSh; uniform mediump vec3 uL;
varying vec3 vN; varying vec3 vW;
void main() {
  vec4 w = uM * vec4(aP, 1.0);
  if (uSh > 0.5) { w.xyz -= uL * (max(w.y, 0.0) / uL.y); w.y = 0.008; }
  vW = w.xyz; vN = (uM * vec4(aN, 0.0)).xyz;
  gl_Position = uVP * w;
}`;
  const FS = `precision mediump float;
uniform vec3 uC; uniform float uE; uniform float uA; uniform float uSh; uniform vec3 uL; uniform vec3 uCam;
varying vec3 vN; varying vec3 vW;
void main() {
  if (uSh > 0.5) {
    if (abs(vW.x) > 2.29 || abs(vW.z) > 2.29) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, uA); return;
  }
  vec3 N = normalize(vN);
  if (dot(N, uCam - vW) < 0.0) N = -N;
  float sun = max(dot(N, uL), 0.0);
  vec3 hemi = mix(vec3(0.24, 0.2, 0.16), vec3(0.6, 0.65, 0.78), N.y * 0.5 + 0.5);
  vec3 col = uC * (hemi * 0.78 + vec3(1.0, 0.9, 0.76) * sun * 0.82) + uC * uE;
  gl_FragColor = vec4(col, uA);
}`;

  function supported() {
    try { const c = document.createElement('canvas'); return Boolean(window.WebGLRenderingContext && c.getContext('webgl')); } catch (e) { return false; }
  }

  function create(opts = {}) {
    const canvas = document.createElement('canvas');
    canvas.className = 'hh3d';
    let gl;
    try { gl = canvas.getContext('webgl', { antialias: true, stencil: true, alpha: true, powerPreference: 'low-power' }); } catch (e) { gl = null; }
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const aP = gl.getAttribLocation(prog, 'aP'), aN = gl.getAttribLocation(prog, 'aN');
    const U = {};
    ['uVP', 'uM', 'uSh', 'uL', 'uC', 'uE', 'uA', 'uCam'].forEach(n => { U[n] = gl.getUniformLocation(prog, n); });
    gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aN);
    const LIGHT = [4, 7.5, 3.5].map(v => v / Math.hypot(4, 7.5, 3.5));
    gl.uniform3fv(U.uL, LIGHT);
    let lost = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; if (opts.onLost) opts.onLost(); });

    // Formen einmal hochladen und wiederverwenden
    const cache = new Map();
    function upload(arr, dynamic) {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      return { buf, count: arr.length / 6 };
    }
    function geom(kind, ...a) {
      const key = kind + a.join(',');
      if (!cache.has(key)) cache.set(key, upload(SHAPES[kind](...a)));
      return cache.get(key);
    }

    /* --- Szene: Knoten mit Kindern --- */
    const node = (g, col, x = 0, y = 0, z = 0, o = {}) => ({
      g, col: col ? rgb(col) : null, em: o.em || 0, a: 1, x, y, z, y0: y, ry: o.ry || 0, rz: o.rz || 0, s: o.s || 1, s0: o.s || 1,
      vis: true, kids: [], sh: o.sh !== false, flag: null,
    });
    const grp = (x = 0, y = 0, z = 0, ry = 0) => node(null, null, x, y, z, { ry });
    const Bx = (w, h, d, col, x, y, z, o) => node(geom('box', w, h, d), col, x, y, z, o);
    const Rf = (w, h, d, col, x, y, z, o) => node(geom('roof', w, h, d), col, x, y, z, o);
    const Cy = (r0, r1, h, n, col, x, y, z, o) => node(geom('cyl', r0, r1, h, n), col, x, y, z, o);
    const Ba = (r, col, x, y, z, o = {}) => node(geom('ball'), col, x, y, z, Object.assign({ s: r }, o));
    // Fahne: wird jedes Bild neu gerechnet, damit sie weht
    const madeFlags = [];
    function flagNode(w, h, col, x, y, z) {
      const n = node(upload(new Array(8 * 3 * 2 * 3 * 6).fill(0), true), col, x, y, z, { sh: false });
      madeFlags.push(n);
      n.flag = { w, h };
      return n;
    }
    function waveFlag(n, t) {
      const { w, h } = n.flag, nx = 8, ny = 3, g = [];
      const P = (i, j) => { const x = i / nx * w; return [x, (j / ny - 0.5) * h, Math.sin(x * 11 - t / 170) * 0.08 * x / w]; };
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) quad(g, P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1));
      gl.bindBuffer(gl.ARRAY_BUFFER, n.g.buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(g));
    }

    const world = grp();
    const flags = [];
    let tile, strip, decoGrp, sign, pennant, pole;

    /* --- Bauplatz: Wiese, Farbstreifen der Gruppe, Weg, Bäume, je Stil etwas Beiwerk --- */
    function buildGround(st, color) {
      world.kids = [];
      flags.length = 0;
      madeFlags.splice(0).forEach(n => gl.deleteBuffer(n.g.buf));
      tile = Bx(4.6, 0.4, 4.6, st.tile, 0, -0.4, 0, { sh: false });
      strip = Bx(4.62, 0.42, 0.34, color, 0, -0.41, -2.15, { sh: false });
      world.kids.push(tile, strip);
      world.kids.push(Bx(st.deco === 'plaza' ? 1.3 : 0.55, 0.004, st.deco === 'plaza' ? 1.6 : 1.5, st.deco === 'plaza' ? '#8a857a' : '#8d7653', 0, 0, 1.5, { sh: false }));
      const pine = st.deco === 'rocks';
      const trees = st.deco === 'river' ? [[-1.95, -0.35], [-1.98, 0.75]] : [[-1.95, -0.35], [2.0, 0.45], [-1.98, 0.75]];
      trees.forEach(([x, z], i) => {
        world.kids.push(Bx(0.1, 0.28, 0.1, '#5a3d26', x, 0, z));
        if (st.deco === 'hedge') world.kids.push(Ba(0.36, '#3f6b37', x, 0.62, z));
        else world.kids.push(Cy(0.3 + (i % 2) * 0.06, 0, pine ? 0.95 : 0.75, 7, pine ? '#2f4d33' : '#3d5e2e', x, 0.22, z));
      });
      decoGrp = grp();
      world.kids.push(decoGrp);
      const D = decoGrp.kids;
      switch (st.deco) {
        case 'fence':
          [-1.95, -1.55, -1.15].forEach(x => D.push(Bx(0.07, 0.34, 0.07, WOOD, x, 0, 1.62)));
          D.push(Bx(0.86, 0.05, 0.04, WOOD, -1.55, 0.14, 1.62), Bx(0.86, 0.05, 0.04, WOOD, -1.55, 0.26, 1.62));
          D.push(Cy(0.2, 0.2, 0.22, 8, '#d1b25e', 1.6, 0, 1.55), Cy(0.2, 0.2, 0.22, 8, '#c8a556', 1.85, 0, 1.25));
          break;
        case 'well':
          D.push(Cy(0.22, 0.22, 0.26, 9, STONE, -1.55, 0, 1.55), Cy(0.17, 0.17, 0.27, 9, '#2e4f5c', -1.55, 0, 1.55, { sh: false }));
          D.push(Bx(0.05, 0.55, 0.05, WOOD, -1.74, 0, 1.55), Bx(0.05, 0.55, 0.05, WOOD, -1.36, 0, 1.55), Rf(0.56, 0.2, 0.36, '#b4513f', -1.55, 0.55, 1.55, { ry: Math.PI / 2 }));
          D.push(Cy(0.28, 0, 0.42, 8, '#c8a556', 1.65, 0, 1.5));
          break;
        case 'stall':
          D.push(Bx(0.6, 0.28, 0.32, WOOD, 1.55, 0, 1.55), Bx(0.04, 0.5, 0.04, WOOD, 1.28, 0, 1.4), Bx(0.04, 0.5, 0.04, WOOD, 1.82, 0, 1.4));
          D.push(Rf(0.7, 0.16, 0.44, '#c2375b', 1.55, 0.5, 1.5, { ry: Math.PI / 2 }));
          D.push(Ba(0.07, '#e0a33a', 1.45, 0.32, 1.55), Ba(0.07, '#8fb04a', 1.6, 0.32, 1.58));
          break;
        case 'river':
          D.push(Bx(0.55, 0.006, 4.58, WATER, 2.02, 0, 0, { sh: false, em: 0.15 }));
          D.push(Bx(0.5, 0.06, 0.34, WOOD, 1.62, 0, 1.45));
          D.push(Bx(0.36, 0.08, 0.14, '#6b4a2e', 2.05, 0.004, 0.9, { ry: 0.3 }));
          break;
        case 'rocks':
          D.push(Ba(0.26, '#8a867d', -1.6, 0.1, 1.6), Ba(0.18, '#7d796f', -1.25, 0.06, 1.85), Ba(0.3, '#8e8a80', 1.7, 0.12, 1.5), Ba(0.16, '#77736a', 1.95, 0.05, 1.05));
          break;
        case 'plaza':
          D.push(Cy(0.2, 0.2, 0.18, 8, STONE, -1.6, 0, 1.6), Bx(0.06, 0.6, 0.06, '#3a3a3a', 1.6, 0, 1.65), Bx(0.12, 0.14, 0.12, GLASS, 1.6, 0.6, 1.65, { em: 0.5 }));
          break;
        case 'hedge':
          D.push(Bx(1.1, 0.22, 0.24, '#355f31', -1.0, 0, 1.75), Bx(1.1, 0.22, 0.24, '#355f31', 1.0, 0, 1.75));
          D.push(Cy(0.3, 0.3, 0.12, 10, '#bdb6a6', 1.5, 0, 1.2), Cy(0.24, 0.24, 0.13, 10, WATER, 1.5, 0, 1.2, { sh: false, em: 0.15 }), Cy(0.04, 0.04, 0.35, 6, GOLD, 1.5, 0, 1.2));
          break;
        default: break;
      }
      // Schild „zu verkaufen“ für freie Felder, Wimpel in der Farbe des Besitzers
      sign = grp(0.85, 0, 1.75);
      sign.kids.push(Bx(0.06, 0.55, 0.06, WOOD, 0, 0, 0), Bx(0.5, 0.26, 0.04, '#d8c7a0', 0, 0.3, 0.035), Bx(0.1, 0.1, 0.02, '#c2375b', 0, 0.38, 0.06));
      pole = Cy(0.025, 0.025, 1.0, 5, '#3a3a3a', -1.95, 0, 1.95);
      pennant = flagNode(0.42, 0.24, '#c2375b', -1.95, 0.86, 1.95);
      flags.push(pennant);
      world.kids.push(sign, pole, pennant);
    }

    /* --- Häuser --- */
    function house(st, v) {
      const g = grp(), parts = [], P = n => { g.kids.push(n); parts.push(n); return n; };
      const pal = st.wall ? st : HOF[v];
      const wall = pal.wall, roofC = shade(pal.roof, [1, 0.88, 1.1][v]);
      const h1 = st.tall ? 0.68 : 0.55, rd = st.floors === 2 ? 1.1 : 1.0;
      P(Bx(1.0, h1, 0.8, wall, 0, 0, 0));
      if (st.timber) [-0.48, 0.48].forEach(x => [0.41, -0.41].forEach(z => P(Bx(0.06, h1, 0.03, TIMBER, x, 0, z))));
      if (st.thatch) [-0.25, 0.25].forEach(y => P(Bx(1.02, 0.03, 0.82, shade(wall, 0.75), 0, h1 / 2 + y * 0.5, 0)));
      P(Bx(0.24, 0.36, 0.03, DOOR, 0.2, 0, 0.415));
      P(Bx(0.17, 0.15, 0.03, GLASS, -0.22, 0.2, 0.415, { em: 0.45 }));
      let top = h1;
      if (st.floors === 2) {
        P(Bx(1.12, 0.46, 0.9, st.wall2 || wall, 0, h1, 0));
        if (st.timber) {
          P(Bx(1.15, 0.05, 0.93, TIMBER, 0, h1, 0)); P(Bx(1.15, 0.05, 0.93, TIMBER, 0, h1 + 0.41, 0));
          [-0.54, -0.18, 0.18, 0.54].forEach(x => [0.457, -0.457].forEach(z => P(Bx(0.05, 0.46, 0.03, TIMBER, x, h1, z))));
          P(Bx(0.045, 0.55, 0.03, TIMBER, -0.52, h1 + 0.02, 0.458, { rz: -0.72 }));
          P(Bx(0.045, 0.55, 0.03, TIMBER, 0.52, h1 + 0.02, 0.458, { rz: 0.72 }));
          P(Bx(0.2, 0.17, 0.03, GLASS, 0, h1 + 0.13, 0.458, { em: 0.45 }));
        } else {
          [-0.32, 0.05, 0.36].forEach(x => P(Bx(0.15, 0.2, 0.03, GLASS, x, h1 + 0.12, 0.458, { em: 0.45 })));
          if (st.trim) P(Bx(1.14, 0.05, 0.92, GOLD, 0, h1, 0));
        }
        top = h1 + 0.46;
      } else if (st.timber) {
        P(Bx(1.03, 0.05, 0.83, TIMBER, 0, h1 - 0.05, 0));
        P(Bx(0.045, 0.5, 0.03, TIMBER, -0.36, 0.06, 0.415, { rz: -0.5 }));
      }
      const rw = st.roofW || 1.38, rh = st.roofH || 0.7;
      P(Rf(rw, rh, rd, roofC, 0, top, 0));
      if (st.trim) P(Bx(0.05, 0.05, rd + 0.04, GOLD, 0, top + rh - 0.03, 0));
      if (st.gable) [[1.08, 0], [0.78, 1], [0.48, 2], [0.2, 3]].forEach(([w, i]) => P(Bx(w, rh / 4 + 0.02, 0.1, wall, 0, top + i * rh / 4, rd / 2 - 0.05)));
      let chimY = top + rh;
      if (!st.thatch) { P(Bx(0.14, 0.42, 0.14, STONE, 0.3, top + 0.12, -0.2)); chimY = top + 0.56; }
      const smoke = [];
      for (let i = 0; i < 4; i++) { const p = Ba(0.07, '#b9b5ad', st.thatch ? 0 : 0.3, chimY, -0.2, { sh: false }); p.a = 0; g.kids.push(p); smoke.push(p); }
      return { g, parts, smoke, chimY, cx: st.thatch ? 0 : 0.3 };
    }

    /* --- Burgen --- */
    function castle(st, flagCol) {
      const g = grp(), parts = [], P = n => { g.kids.push(n); parts.push(n); return n; };
      let flagAt;
      if (st.castle === 'wood') flagAt = woodFort(P);
      else if (st.castle === 'motte') flagAt = motte(P);
      else if (st.castle === 'palace') flagAt = palace(P);
      else flagAt = stoneFort(P, st.castle);
      P(Cy(0.02, 0.02, 0.95, 5, '#3a3a3a', flagAt[0], flagAt[1], flagAt[2]));
      const fl = P(flagNode(0.62, 0.36, flagCol, flagAt[0], flagAt[1] + 0.75, flagAt[2]));
      return { g, parts, flag: fl };
    }
    function stoneFort(P, kind) {
      const C = {
        stone: ['#9d988d', '#86817a', '#7a2433'], water: ['#a29d92', '#8b867e', '#4c5a66'],
        rock: ['#8e8b84', '#7c7973', '#3f4650'], brick: ['#9c4a32', '#86402c', '#5a2420'],
      }[kind];
      const [S1, S2, RF] = C, square = kind === 'brick';
      let yb = 0;
      if (kind === 'rock') {
        P(Cy(2.05, 1.75, 0.3, 7, '#6f6a60', 0, 0, 0));
        P(Cy(1.75, 1.6, 0.18, 7, '#7d786d', 0, 0.3, 0, { ry: 0.3 }));
        yb = 0.48;
      }
      if (kind === 'water') {
        [[0, -1.72, 3.9, 0.5], [0, 1.72, 3.9, 0.5], [-1.72, 0, 0.5, 2.94], [1.72, 0, 0.5, 2.94]].forEach(([x, z, w, d]) => P(Bx(w, 0.01, d, WATER, x, 0, z, { sh: false, em: 0.15 })));
        P(Bx(0.5, 0.05, 0.7, WOOD, 0, 0.01, 1.72));
      }
      const h = 1.3, t = 0.22, H = 0.8;
      P(Bx(2 * h, H, t, S1, 0, yb, -h)); P(Bx(t, H, 2 * h, S1, -h, yb, 0)); P(Bx(t, H, 2 * h, S1, h, yb, 0));
      P(Bx(h - 0.32, H, t, S1, -(h + 0.32) / 2, yb, h)); P(Bx(h - 0.32, H, t, S1, (h + 0.32) / 2, yb, h));
      P(Bx(0.66, 0.3, t + 0.02, S2, 0, yb + H - 0.3, h));
      P(Bx(0.6, 0.5, 0.04, DOOR, 0, yb, h + 0.03));
      P(Bx(1.1, 1.75, 0.95, S2, 0, yb, -0.35));
      P(Bx(0.22, 0.3, 0.03, GLASS, 0, yb + 1.05, 0.135, { em: 0.5 }));
      P(Bx(0.16, 0.22, 0.03, GLASS, -0.3, yb + 0.55, 0.135, { em: 0.5 }));
      const corners = [[-h, -h], [h, -h], [-h, h], [h, h]];
      corners.forEach(([x, z]) => P(square ? Bx(0.6, 1.35, 0.6, S1, x, yb, z) : Cy(0.3, 0.34, 1.35, 8, S1, x, yb, z)));
      for (let i = -h + 0.3; i <= h - 0.25; i += 0.32) {
        P(Bx(0.14, 0.14, t, S1, i, yb + H, -h)); P(Bx(t, 0.14, 0.14, S1, -h, yb + H, i)); P(Bx(t, 0.14, 0.14, S1, h, yb + H, i));
        if (Math.abs(i) > 0.42) P(Bx(0.14, 0.14, t, S1, i, yb + H, h));
      }
      [-0.45, -0.15, 0.15, 0.45].forEach(x => { P(Bx(0.14, 0.15, 0.14, S2, x, yb + 1.75, 0.08)); P(Bx(0.14, 0.15, 0.14, S2, x, yb + 1.75, -0.78)); });
      corners.forEach(([x, z]) => P(square ? Cy(0.5, 0, 0.7, 4, RF, x, yb + 1.35, z, { ry: Math.PI / 4 }) : Cy(0.43, 0, 0.75, 8, RF, x, yb + 1.35, z)));
      return [0, yb + 1.75, -0.35];
    }
    function woodFort(P) {
      const h = 1.3, W2 = '#6b4d31', TH = '#c8a556';
      P(Bx(2 * h, 0.7, 0.12, WOOD, 0, 0, -h)); P(Bx(0.12, 0.7, 2 * h, WOOD, -h, 0, 0)); P(Bx(0.12, 0.7, 2 * h, WOOD, h, 0, 0));
      P(Bx(h - 0.35, 0.7, 0.12, WOOD, -(h + 0.35) / 2, 0, h)); P(Bx(h - 0.35, 0.7, 0.12, WOOD, (h + 0.35) / 2, 0, h));
      for (let i = -h + 0.1; i <= h - 0.05; i += 0.22) {
        P(Cy(0.07, 0, 0.17, 4, WOOD, i, 0.7, -h)); P(Cy(0.07, 0, 0.17, 4, WOOD, -h, 0.7, i)); P(Cy(0.07, 0, 0.17, 4, WOOD, h, 0.7, i));
        if (Math.abs(i) > 0.4) P(Cy(0.07, 0, 0.17, 4, WOOD, i, 0.7, h));
      }
      [[-h, -h], [h, -h], [-h, h], [h, h]].forEach(([x, z]) => {
        [-0.18, 0.18].forEach(dx => [-0.18, 0.18].forEach(dz => P(Bx(0.06, 0.8, 0.06, W2, x + dx, 0, z + dz))));
        P(Bx(0.55, 0.42, 0.55, W2, x, 0.8, z));
        P(Cy(0.48, 0, 0.45, 4, TH, x, 1.22, z, { ry: Math.PI / 4 }));
      });
      P(Bx(1.4, 0.8, 0.9, WOOD, 0, 0, -0.4));
      P(Bx(0.24, 0.4, 0.03, DOOR, 0, 0, 0.06));
      P(Rf(1.75, 0.85, 1.05, TH, 0, 0.8, -0.4, { ry: Math.PI / 2 }));
      P(Bx(0.34, 0.5, 0.03, DOOR, 0, 0, h + 0.06));
      return [0.7, 0.95, -0.4];
    }
    function motte(P) {
      P(Cy(1.4, 0.8, 0.7, 10, '#5d6b38', 0, 0, -0.25));
      [0, 1, 2].forEach(i => P(Bx(0.5, 0.12, 0.28, '#8d7653', 0, i * 0.18, 1.0 - i * 0.22)));
      P(Bx(0.95, 1.25, 0.95, '#9d988d', 0, 0.7, -0.25));
      [-0.35, 0, 0.35].forEach(x => { P(Bx(0.14, 0.14, 0.14, '#86817a', x, 1.95, 0.16)); P(Bx(0.14, 0.14, 0.14, '#86817a', x, 1.95, -0.66)); });
      P(Bx(0.2, 0.32, 0.03, DOOR, 0, 0.7, 0.235));
      P(Bx(0.16, 0.2, 0.03, GLASS, 0, 1.35, 0.235, { em: 0.5 }));
      P(Cy(0.75, 0, 0.6, 4, '#b4513f', 0, 2.09, -0.25, { ry: Math.PI / 4 }));
      for (let a = 0; a < 34; a++) {
        const w = a / 34 * Math.PI * 2;
        if (Math.abs(w - Math.PI / 2) < 0.2) continue;
        const x = Math.cos(w) * 1.62, z = -0.25 + Math.sin(w) * 1.5;
        P(Cy(0.075, 0.075, 0.34, 5, WOOD, x, 0, z));
        P(Cy(0.075, 0, 0.14, 5, WOOD, x, 0.34, z));
      }
      return [0.25, 2.09, -0.25];
    }
    function palace(P) {
      const WH = '#f1ece0', BL = '#4d6a8a';
      P(Bx(2.3, 1.0, 0.95, WH, 0, 0, -0.45));
      P(Rf(2.45, 0.55, 1.05, BL, 0, 1.0, -0.45, { ry: 0 }));
      P(Bx(2.32, 0.06, 0.97, GOLD, 0, 1.0, -0.45));
      [-0.85, -0.55, 0.55, 0.85].forEach(x => [0.25, 0.62].forEach(y => P(Bx(0.15, 0.24, 0.03, GLASS, x, y, 0.035, { em: 0.45 }))));
      P(Bx(0.75, 1.4, 1.1, WH, 0, 0, -0.38));
      P(Bx(0.3, 0.45, 0.03, DOOR, 0, 0, 0.18));
      P(Bx(0.18, 0.28, 0.03, GLASS, 0, 0.75, 0.18, { em: 0.5 }));
      P(Bx(0.77, 0.06, 1.12, GOLD, 0, 1.4, -0.38));
      P(Cy(0.34, 0.2, 0.42, 8, BL, 0, 1.46, -0.38));
      P(Cy(0.04, 0, 0.3, 6, GOLD, 0, 1.88, -0.38));
      [-1.3, 1.3].forEach(x => {
        P(Cy(0.3, 0.3, 1.35, 10, WH, x, 0, -0.45));
        P(Cy(0.32, 0.32, 0.05, 10, GOLD, x, 1.35, -0.45));
        P(Cy(0.38, 0, 0.7, 10, BL, x, 1.4, -0.45));
        P(Cy(0.03, 0, 0.25, 6, GOLD, x, 2.1, -0.45));
      });
      [-0.75, 0.75].forEach(x => P(Bx(0.7, 0.2, 0.22, '#355f31', x, 0, 0.75)));
      return [-1.3, 1.6, -0.45];
    }

    /* --- Zustand und Animation --- */
    let cur = null, houses = [], fort = null, style = STYLES.C;
    const tweens = [], puffs = [];
    let spd = 1;
    const now = () => performance.now();
    const backOut = q => { const c = 1.6; return 1 + (c + 1) * (q - 1) ** 3 + c * (q - 1) ** 2; };
    function rise(parts, delay) {
      const step = Math.min(45, 1500 / parts.length) * spd, dur = 420 * spd;
      parts.forEach((m, i) => { m.vis = false; tweens.push({ m, t0: now() + delay + i * step, dur, kind: 'in' }); });
      return delay + parts.length * step + dur;
    }
    function sink(obj, delay) { tweens.push({ m: obj, t0: now() + delay, dur: 450 * spd, kind: 'out' }); return delay + 450 * spd; }
    function dust(x, z, delay, r = 0.5) {
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2, p = Ba(0.1, '#c9b994', x, 0.08, z, { sh: false });
        p.vis = false; p.a = 0.7; world.kids.push(p);
        puffs.push({ p, t0: now() + delay, dx: Math.cos(a), dz: Math.sin(a), x, z, r });
      }
    }
    function addHouse(k, delay) {
      const hs = house(style, (cur.id + k * 2) % 3), [x, z, ry] = SLOTS[k];
      hs.g.x = x + (style.shift || 0); hs.g.z = z; hs.g.ry = ry;
      hs.g.s = hs.g.s0 = 1.12;
      world.kids.push(hs.g); houses.push(hs);
      if (delay === undefined) return 0;
      dust(hs.g.x, z, delay);
      return rise(hs.parts, delay + 120);
    }
    function addCastle(delay) {
      fort = castle(style, cur.owner || '#c2375b');
      flags.push(fort.flag);
      world.kids.push(fort.g);
      if (delay === undefined) return 0;
      dust(0, 0, delay, 1.2); dust(0, 1.0, delay + 300 * spd);
      return rise(fort.parts, delay + 100);
    }
    function clearBuildings() {
      tweens.forEach(tw => { if (tw.kind === 'out') world.kids = world.kids.filter(k => k !== tw.m); });
      houses.forEach(hs => { world.kids = world.kids.filter(k => k !== hs.g); });
      houses = [];
      if (fort) { world.kids = world.kids.filter(k => k !== fort.g); flags.splice(flags.indexOf(fort.flag), 1); fort = null; }
      tweens.length = 0;
    }
    function decorate() {
      sign.vis = cur.owner === null;
      decoGrp.vis = cur.level < 4 || Boolean(style.keepDeco);
      pole.vis = pennant.vis = cur.owner !== null && cur.level < 4;
      if (cur.owner) pennant.col = rgb(cur.owner);
      if (fort) fort.flag.col = rgb(cur.owner || '#c2375b');
    }
    function instant(level) {
      clearBuildings();
      if (level >= 4) addCastle();
      else for (let k = 0; k < level; k++) addHouse(k);
    }
    function animate(from, to) {
      let end = 0;
      if (to > from) {
        if (to <= 3) for (let k = from; k < to; k++) end = addHouse(k, (k - from) * 420 * spd);
        else {
          let d = 0;
          houses.forEach((hs, i) => { d = sink(hs.g, i * 120 * spd); });
          const old = houses; houses = [];
          setTimeout(() => { world.kids = world.kids.filter(k => !old.some(hs => hs.g === k)); }, d + 50);
          end = addCastle(Math.max(0, d - 150 * spd));
        }
      } else if (to < from) {
        if (from >= 4 && fort) {
          sink(fort.g, 0); flags.splice(flags.indexOf(fort.flag), 1); fort = null;
          for (let k = 0; k < Math.min(3, to); k++) end = addHouse(k, 350 * spd + k * 150 * spd);
        } else {
          while (houses.length > to) sink(houses.pop().g, 0);
        }
      }
      return end;
    }

    /* --- Kamera: langsam drehen, Ziehen dreht selbst --- */
    let yaw = 0.55, pitch = 0.6, drag = null, idleUntil = 0, visible = false, raf = 0, last = 0, lastDraw = 0, dirty = true;
    canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* egal */ } kick(); });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      yaw -= (e.clientX - drag.x) * 0.012;
      pitch = Math.max(0.22, Math.min(1.1, pitch + (e.clientY - drag.y) * 0.006));
      drag = { x: e.clientX, y: e.clientY }; dirty = true; kick();
    });
    const endDrag = () => { if (drag && opts.onDrag) opts.onDrag(); drag = null; idleUntil = now() + 2500; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(es => es.forEach(e => { visible = e.isIntersecting; if (visible) { dirty = true; kick(); } })).observe(canvas);
    } else visible = true;
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirty = true; kick(); } });
    function size() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; dirty = true; }
    }
    if ('ResizeObserver' in window) new ResizeObserver(() => { size(); kick(); }).observe(canvas);

    function kick() { if (!raf && !lost) raf = requestAnimationFrame(frame); }
    function frame(t) {
      raf = 0;
      if (lost || !visible || document.hidden || !canvas.isConnected) return;
      const dt = Math.min(0.05, (t - (last || t)) / 1000);
      last = t;
      const reduced = Boolean(opts.reduced);
      const busy = tweens.length > 0 || puffs.length > 0 || Boolean(drag);
      const spin = !reduced && !drag && t > idleUntil;
      if (spin) { yaw += dt * 0.22; dirty = true; }
      // im Leerlauf reichen etwa 30 Bilder pro Sekunde
      if (busy || dirty || (!reduced && t - lastDraw > 32)) {
        update(t, reduced);
        draw();
        lastDraw = t; dirty = false;
      }
      if (busy || !reduced) raf = requestAnimationFrame(frame);
    }
    function update(t, reduced) {
      for (let i = tweens.length - 1; i >= 0; i--) {
        const tw = tweens[i], q = (t - tw.t0) / tw.dur, m = tw.m;
        if (q < 0) continue;
        const p = Math.min(1, q);
        if (tw.kind === 'in') {
          m.vis = true;
          m.s = m.s0 * Math.max(0.01, backOut(p));
          m.y = m.y0 + 0.9 * (1 - p) ** 2;
        } else {
          m.s = m.s0 * Math.max(0.01, 1 - p * p);
          m.y = m.y0 - 0.4 * p;
          if (p >= 1) world.kids = world.kids.filter(k => k !== m);
        }
        if (p >= 1) { if (tw.kind === 'in') { m.s = m.s0; m.y = m.y0; } tweens.splice(i, 1); }
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const f = puffs[i], q = (t - f.t0) / (900 * spd);
        if (q < 0) continue;
        f.p.vis = true;
        f.p.x = f.x + f.dx * (f.r + q * 0.9); f.p.z = f.z + f.dz * (f.r + q * 0.9); f.p.y = 0.08 + q * 0.25;
        f.p.s = 0.1 * (1 + q * 1.6); f.p.a = 0.7 * (1 - q);
        if (q >= 1) { world.kids = world.kids.filter(k => k !== f.p); puffs.splice(i, 1); }
      }
      houses.forEach((hs, k) => hs.smoke.forEach((p, i) => {
        if (reduced) { p.a = 0; return; }
        const q = ((t / 2600) + i / 4 + k * 0.13) % 1;
        p.x = hs.cx + Math.sin(q * 5 + k) * 0.06; p.y = hs.chimY + q * 0.75; p.z = -0.2 - q * 0.12;
        p.s = 0.07 * (0.7 + q * 1.4); p.a = 0.5 * (1 - q);
      }));
      flags.forEach(f => waveFlag(f, reduced ? 0 : t));
    }

    /* --- Zeichnen: Boden, Schatten (einmal je Stelle dank Schablone), Körper, Durchsichtiges --- */
    function collect(n, pm, out) {
      if (!n.vis || n.s < 0.002) return;
      const m = trs(n.x, n.y, n.z, n.ry, n.rz, n.s), wm = pm ? mul(pm, m) : m;
      if (n.g) out.push({ n, m: wm });
      n.kids.forEach(k => collect(k, wm, out));
    }
    function bind(g) {
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
      gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 24, 12);
    }
    function draw() {
      size();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      // Abstand so, dass der Bauplatz in breite wie in schmale Bühnen passt
      const asp = canvas.width / canvas.height, r = Math.max(9.2, Math.min(10.5, 3.5 / (0.296 * asp)));
      const eye = [Math.sin(yaw) * Math.cos(pitch) * r, Math.sin(pitch) * r + 0.6, Math.cos(yaw) * Math.cos(pitch) * r];
      const vp = mul(persp(33 * Math.PI / 180, asp, 0.1, 60), lookAt(eye, [0, 0.5, 0]));
      gl.uniformMatrix4fv(U.uVP, false, vp);
      gl.uniform3fv(U.uCam, eye);
      const items = [];
      collect(world, null, items);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.uniform1f(U.uSh, 0);
      const solid = items.filter(it => it.n.a >= 1);
      solid.forEach(it => {
        bind(it.n.g);
        gl.uniformMatrix4fv(U.uM, false, it.m);
        gl.uniform3fv(U.uC, it.n.col); gl.uniform1f(U.uE, it.n.em); gl.uniform1f(U.uA, 1);
        gl.drawArrays(gl.TRIANGLES, 0, it.n.g.count);
      });
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.uniform1f(U.uSh, 1); gl.uniform1f(U.uA, 0.34);
      solid.forEach(it => {
        if (!it.n.sh) return;
        bind(it.n.g);
        gl.uniformMatrix4fv(U.uM, false, it.m);
        gl.drawArrays(gl.TRIANGLES, 0, it.n.g.count);
      });
      gl.disable(gl.STENCIL_TEST);
      gl.uniform1f(U.uSh, 0);
      items.filter(it => it.n.a < 1 && it.n.a > 0.01).forEach(it => {
        bind(it.n.g);
        gl.uniformMatrix4fv(U.uM, false, it.m);
        gl.uniform3fv(U.uC, it.n.col); gl.uniform1f(U.uE, it.n.em); gl.uniform1f(U.uA, it.n.a);
        gl.drawArrays(gl.TRIANGLES, 0, it.n.g.count);
      });
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    /* --- Was die Feldkarte aufruft --- */
    // o: { id: Feld, group: 'A'…'G', color: Farbe der Gruppe, level: 0–4, owner: Farbe oder null,
    //      from: vorherige Stufe (nur wenn gerade gebaut/abgerissen wurde), spd: Tempo-Faktor }
    function show(o) {
      spd = o.spd || 1;
      const key = `${o.id}|${o.group}`;
      const fresh = !cur || cur.key !== key;
      if (fresh) {
        style = STYLES[o.group] || STYLES.C;
        cur = { key, id: o.id, level: o.level, owner: o.owner };
        buildGround(style, o.color);
        puffs.length = 0;
        houses = []; fort = null; tweens.length = 0;
        const start = o.from !== undefined ? o.from : o.level;
        instant(start);
        cur.level = start;
      }
      cur.owner = o.owner;
      if (o.from !== undefined && cur.level === o.from && o.from !== o.level) {
        cur.level = o.level;
        animate(o.from, o.level);
      } else if (cur.level !== o.level) {
        cur.level = o.level;
        instant(o.level);
      }
      decorate();
      dirty = true;
      kick();
    }
    return { canvas, show, styleName: g => (STYLES[g] || {}).name };
  }

  return { supported, create, STYLES };
})();

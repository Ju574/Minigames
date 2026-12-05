/* Handelsherren – 3D-Ansicht in der Feldkarte
   Eigene kleine WebGL-Darstellung ohne fremde Bibliothek: ein Bauplatz, auf dem Häuser und
   am Ende eine Burg Stück für Stück entstehen – je Farbgruppe in eigenem Baustil.
   Handelswege, Betriebe und Sonderfelder haben je ein eigenes kleines Modell mit etwas Bewegung.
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
    const wave = n => { flags.push(n); return n; };
    let tile, strip, decoGrp, sign, pennant, pole;
    let ticks = [];   // kleine Bewegungen der Felder (Fähre, Mühlrad …), je Bild aufgerufen

    /* --- Bauplatz: Wiese, Farbstreifen der Gruppe, Weg, Bäume, je Stil etwas Beiwerk --- */
    function resetWorld() {
      world.kids = [];
      flags.length = 0;
      madeFlags.splice(0).forEach(n => gl.deleteBuffer(n.g.buf));
      ticks = [];
      decoGrp = null;
    }
    function tree(W, x, z, kind, i = 0) {
      W.push(Bx(0.1, 0.28, 0.1, '#5a3d26', x, 0, z));
      if (kind === 'round') W.push(Ba(0.36, '#3f6b37', x, 0.62, z));
      else if (kind === 'pine') W.push(Cy(0.3 + (i % 2) * 0.06, 0, 0.95, 7, '#2f4d33', x, 0.22, z));
      else W.push(Cy(0.3 + (i % 2) * 0.06, 0, 0.75, 7, '#3d5e2e', x, 0.22, z));
    }
    // Schild „zu verkaufen“ für freie Felder, Wimpel in der Farbe des Besitzers
    function markers(at) {
      sign = grp(at[0], 0, at[1]);
      sign.kids.push(Bx(0.06, 0.55, 0.06, WOOD, 0, 0, 0), Bx(0.5, 0.26, 0.04, '#d8c7a0', 0, 0.3, 0.035), Bx(0.1, 0.1, 0.02, '#c2375b', 0, 0.38, 0.06));
      pole = Cy(0.025, 0.025, 1.0, 5, '#3a3a3a', -1.95, 0, 1.95);
      pennant = wave(flagNode(0.42, 0.24, '#c2375b', -1.95, 0.86, 1.95));
      world.kids.push(sign, pole, pennant);
    }
    function buildGround(st, color) {
      resetWorld();
      tile = Bx(4.6, 0.4, 4.6, st.tile, 0, -0.4, 0, { sh: false });
      strip = Bx(4.62, 0.42, 0.34, color, 0, -0.41, -2.15, { sh: false });
      world.kids.push(tile, strip);
      world.kids.push(Bx(st.deco === 'plaza' ? 1.3 : 0.55, 0.004, st.deco === 'plaza' ? 1.6 : 1.5, st.deco === 'plaza' ? '#8a857a' : '#8d7653', 0, 0, 1.5, { sh: false }));
      const kind = st.deco === 'hedge' ? 'round' : st.deco === 'rocks' ? 'pine' : 'cone';
      const trees = st.deco === 'river' ? [[-1.95, -0.35], [-1.98, 0.75]] : [[-1.95, -0.35], [2.0, 0.45], [-1.98, 0.75]];
      trees.forEach(([x, z], i) => tree(world.kids, x, z, kind, i));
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
      markers([0.85, 1.75]);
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

    /* --- Alle anderen Felder: Handelswege, Betriebe und Sonderfelder --- */
    const TAU = Math.PI * 2;
    const ROAD = '#8d7653', COBBLE = '#8a857a', PLASTER = '#ece2cb', RED = '#b4513f', SLATE = '#5e6c7c', WINE = '#c2375b', DARK = '#1c1a19';
    const patch = (W, w, d, col, x, z, ry = 0, h = 0.004) => W.push(Bx(w, h, d, col, x, 0, z, { sh: false, ry }));
    const water = (W, w, d, x, z, col = WATER) => W.push(Bx(w, 0.006, d, col, x, 0, z, { sh: false, em: 0.15 }));
    const sack = (W, x, z, col = '#d8c7a0', y = 0) => W.push(Cy(0.12, 0.08, 0.28, 7, col, x, y, z));
    const crate = (W, x, z, y = 0) => W.push(Bx(0.22, 0.22, 0.22, '#8a6a48', x, y, z));
    function barrel(W, x, z, y = 0) {
      W.push(Cy(0.11, 0.11, 0.26, 8, '#8a5a32', x, y, z), Cy(0.115, 0.115, 0.03, 8, '#3a3a3a', x, y + 0.05, z), Cy(0.115, 0.115, 0.03, 8, '#3a3a3a', x, y + 0.18, z));
    }
    // kleines Haus, First entlang x, Tür nach vorn
    function hut(W, x, z, ry, w, d, h, wall, roof, o = {}) {
      const g = grp(x, 0, z, ry), dx = o.dx || 0;
      g.kids.push(Bx(w, h, d, wall, 0, 0, 0), Rf(d + 0.12, o.rh || 0.5, w + 0.12, roof, 0, h, 0, { ry: Math.PI / 2 }));
      g.kids.push(Bx(o.door || 0.22, o.doorH || 0.34, 0.03, DOOR, dx, 0, d / 2 + 0.01));
      if (w > 0.8) [-0.38, 0.38].forEach(wx => { if (Math.abs(dx + wx) < w / 2 - 0.1) g.kids.push(Bx(0.16, 0.14, 0.03, GLASS, dx + wx, 0.22, d / 2 + 0.01, { em: 0.45 })); });
      if (o.chimney) g.kids.push(Bx(0.14, 0.4, 0.14, STONE, w * 0.28, h + 0.12, -d * 0.2));
      W.push(g);
      return g;
    }
    // Figur mit Kopf, wahlweise Hut, Stab, Speer und Schild (vorn = +z)
    function person(W, col, x, z, o = {}) {
      const g = grp(x, o.y || 0, z, o.ry || 0);
      g.kids.push(Cy(0.1, 0.065, 0.34, 6, col, 0, 0, 0), Ba(0.07, '#e2b993', 0, 0.41, 0));
      if (o.hat) g.kids.push(Cy(0.1, 0, 0.12, 6, o.hat, 0, 0.44, 0));
      if (o.staff) g.kids.push(Cy(0.015, 0.015, 0.58, 4, WOOD, 0.11, 0, 0.03));
      if (o.spear) g.kids.push(Cy(0.015, 0.015, 0.78, 4, WOOD, 0.11, 0, 0.03), Cy(0.03, 0, 0.12, 4, '#c9ced6', 0.11, 0.78, 0.03));
      if (o.shield) g.kids.push(Bx(0.15, 0.2, 0.03, o.shield, -0.03, 0.1, 0.09));
      if (W) W.push(g);
      return g;
    }
    // Pferd, schaut nach +x
    function horse(W, col, x, z, ry) {
      const g = grp(x, 0, z, ry), dk = shade(col, 0.75);
      g.kids.push(Bx(0.46, 0.17, 0.17, col, 0, 0.24, 0));
      [[-0.17, -0.055], [-0.17, 0.055], [0.17, -0.055], [0.17, 0.055]].forEach(([a, b]) => g.kids.push(Bx(0.05, 0.25, 0.05, dk, a, 0, b)));
      g.kids.push(Bx(0.09, 0.24, 0.1, col, 0.2, 0.32, 0, { rz: -0.6 }), Bx(0.2, 0.09, 0.09, col, 0.37, 0.46, 0), Bx(0.04, 0.18, 0.05, dk, -0.22, 0.38, 0, { rz: 2.6 }));
      if (W) W.push(g);
      return g;
    }
    // Rauch aus einem Schornstein
    function smoke(W, x, y, z) {
      const ps = [];
      for (let i = 0; i < 4; i++) { const p = Ba(0.07, '#b9b5ad', x, y, z, { sh: false }); p.a = 0; W.push(p); ps.push(p); }
      ticks.push(t => ps.forEach((p, i) => {
        const q = ((t / 2600) + i / 4) % 1;
        p.x = x + Math.sin(q * 5) * 0.06; p.y = y + q * 0.75; p.z = z - q * 0.12;
        p.s = 0.07 * (0.7 + q * 1.4); p.a = t ? 0.5 * (1 - q) : 0;
      }));
    }
    // Rad mit Achse entlang z, Mitte bei (x, y, z)
    const wheel = (W, r, x, y, z) => W.push(Cy(r, r, 0.04, 8, '#5a3d26', x, y, z, { ry: Math.PI / 2, rz: Math.PI / 2 }));

    const MODELS = {
      // Stadttor: Tor mit zwei Türmen in der Stadtmauer, dahinter Dächer, davor die Truhe mit dem Marktgeld
      gate: { tile: '#5d7240', trees: [[-1.95, 1.0], [1.95, 1.55, 'round'], [-1.6, 1.8, 'round']], build(W) {
        const S1 = '#9d988d', S2 = '#8a857c', RF = '#7a2433';
        patch(W, 0.95, 4.58, COBBLE, 0, 0);
        hut(W, -1.45, -1.45, 0, 1.0, 0.7, 0.75, PLASTER, RED, { chimney: true });
        smoke(W, -1.45 + 0.28, 1.27, -1.59);
        hut(W, 1.45, -1.5, 0, 0.9, 0.7, 0.95, '#e4e0d6', SLATE);
        hut(W, 0, -1.65, 0, 0.8, 0.6, 1.0, PLASTER, '#b38c4e');
        [-1, 1].forEach(sx => {
          W.push(Bx(1.45, 0.9, 0.3, S1, sx * 1.56, 0, -0.4));
          for (let x = 0.98; x < 2.25; x += 0.28) W.push(Bx(0.14, 0.14, 0.3, S1, sx * x, 0.9, -0.4));
          W.push(Cy(0.42, 0.46, 1.6, 10, S1, sx * 0.78, 0, -0.4), Cy(0.52, 0, 0.75, 10, RF, sx * 0.78, 1.6, -0.4));
          W.push(Cy(0.02, 0.02, 0.55, 5, '#3a3a3a', sx * 0.78, 2.3, -0.4), wave(flagNode(0.44, 0.26, WINE, sx * 0.78, 2.72, -0.4)));
        });
        W.push(Bx(1.15, 1.3, 0.62, S2, 0, 0, -0.4));
        [-0.45, -0.15, 0.15, 0.45].forEach(x => W.push(Bx(0.15, 0.15, 0.62, S2, x, 1.3, -0.4)));
        W.push(Bx(0.56, 0.78, 0.64, DARK, 0, 0, -0.4));
        [-0.18, -0.06, 0.06, 0.18].forEach(x => W.push(Bx(0.025, 0.36, 0.025, '#4a4a4a', x, 0.42, -0.065)));
        W.push(Bx(0.3, 0.38, 0.02, WINE, 0, 0.84, -0.08), Bx(0.1, 0.1, 0.01, GOLD, 0, 0.98, -0.065));
        person(W, RF, 0.62, 0.2, { spear: true, shield: WINE, hat: '#6a6e76' });
        W.push(Bx(0.34, 0.2, 0.24, '#6b4a2e', 1.35, 0, 0.75), Bx(0.35, 0.04, 0.25, GOLD, 1.35, 0.2, 0.75));
        [[1.27, 0.7, 3], [1.4, 0.8, 2], [1.42, 0.66, 4]].forEach(([x, z, k]) => W.push(Cy(0.055, 0.055, k * 0.03, 8, GOLD, x, 0.24, z, { em: 0.25 })));
      } },
      // Botenbrief: Botenstation mit Wegweiser und Pferd, darüber schwebt ein versiegelter Brief
      post: { tile: '#5b763e', trees: [[1.95, -1.55], [-1.95, 1.2, 'round'], [1.9, 1.8]], build(W) {
        patch(W, 0.5, 4.58, ROAD, 0.25, 0);
        patch(W, 4.58, 0.48, ROAD, 0, 0.85, 0, 0.005);
        hut(W, -1.15, -1.0, 0, 1.4, 0.9, 0.62, PLASTER, RED, { chimney: true, dx: 0.3 });
        smoke(W, -1.15 + 0.39, 1.14, -1.18);
        W.push(Bx(0.04, 0.04, 0.3, '#3a3a3a', -1.4, 0.56, -0.4), Bx(0.28, 0.2, 0.03, WINE, -1.4, 0.34, -0.28), Bx(0.12, 0.06, 0.01, GOLD, -1.4, 0.44, -0.26));
        const sp = grp(0.85, 0, 1.45);
        sp.kids.push(Bx(0.06, 0.95, 0.06, WOOD, 0, 0, 0));
        [[0.78, 0.4], [0.62, -0.9], [0.46, 2.2]].forEach(([y, ry]) => { const a = grp(0, y, 0, ry); a.kids.push(Bx(0.44, 0.1, 0.03, '#d8c7a0', 0.24, 0, 0)); sp.kids.push(a); });
        W.push(sp);
        W.push(Bx(0.06, 0.4, 0.06, WOOD, 1.08, 0, -0.5), Bx(0.06, 0.4, 0.06, WOOD, 1.62, 0, -0.5), Bx(0.6, 0.05, 0.05, WOOD, 1.35, 0.32, -0.5));
        horse(W, '#7b5232', 1.35, -0.85, 0);
        W.push(Bx(0.2, 0.06, 0.24, WINE, 1.33, 0.41, -0.85));
        person(W, '#3f5f8a', 0.75, -0.3, { hat: '#2b3a52' });
        sack(W, -0.55, -0.35, '#b8a27a'); sack(W, -0.36, -0.3, '#b8a27a');
        const L = grp(0.4, 1.45, -1.2); L.s = L.s0 = 0.8;
        L.kids.push(Bx(0.95, 0.05, 0.64, '#efe6cf', 0, 0, 0));
        L.kids.push(Bx(0.6, 0.012, 0.025, '#cdbf9f', -0.237, 0.05, -0.14, { ry: -0.65 }), Bx(0.6, 0.012, 0.025, '#cdbf9f', 0.237, 0.05, -0.14, { ry: 0.65 }));
        L.kids.push(Cy(0.11, 0.11, 0.035, 10, WINE, 0, 0.05, 0.04, { em: 0.15 }));
        W.push(L);
        ticks.push(t => { L.ry = t / 1700; L.y = 1.45 + Math.sin(t / 650) * 0.09; L.rz = Math.sin(t / 900) * 0.1; });
      } },
      // Flussfähre: Floß am Seil über den Fluss, Fährhaus am anderen Ufer
      ferry: { tile: '#55743d', trees: [[-1.5, 1.35], [1.95, 1.5, 'round'], [1.95, -1.6]], sign: [0.95, 1.8], build(W) {
        water(W, 4.58, 1.5, 0, 0);
        patch(W, 0.5, 1.4, ROAD, 0.2, -1.6); patch(W, 0.5, 1.4, ROAD, 0.2, 1.6);
        W.push(Bx(0.55, 0.07, 0.45, WOOD, 0.2, 0, -0.95), Bx(0.55, 0.07, 0.45, WOOD, 0.2, 0, 0.95));
        W.push(Cy(0.035, 0.035, 0.75, 5, WOOD, 0.72, 0, -1.05), Cy(0.035, 0.035, 0.75, 5, WOOD, 0.72, 0, 1.05), Bx(0.015, 0.015, 2.1, '#d8c7a0', 0.72, 0.66, 0));
        [[-1.4, 0.8], [-1.2, 0.78], [-0.9, -0.8], [1.3, 0.79], [1.6, -0.79], [1.8, -0.8], [-1.75, -0.79]].forEach(([x, z], i) => W.push(Cy(0.04, 0, 0.3 + (i % 3) * 0.06, 4, '#7a9a44', x, 0, z)));
        hut(W, -1.15, -1.45, 0, 1.2, 0.8, 0.55, PLASTER, SLATE, { chimney: true });
        smoke(W, -1.15 + 0.34, 1.07, -1.61);
        const R = grp(0.2, 0, 0);
        R.kids.push(Bx(0.8, 0.07, 0.62, '#8a6a48', 0, 0.012, 0));
        [-0.38, 0.38].forEach(x => R.kids.push(Bx(0.04, 0.16, 0.62, '#6b4a2e', x, 0.08, 0)));
        barrel(R.kids, -0.2, -0.12, 0.08); barrel(R.kids, -0.05, 0.14, 0.08);
        person(R.kids, '#5a6e8a', 0.2, 0, { hat: '#3a4658', staff: true, y: 0.08 });
        W.push(R);
        ticks.push(t => { R.z = Math.sin(t / 2600) * 0.42; R.y = Math.sin(t / 420) * 0.012; });
      } },
      // Salzweg: Fuhrwerk mit Salzsäcken zieht vorbei, hinten der Salzstadel
      salt: { tile: '#69703f', trees: [[-1.75, -1.55, 'pine'], [1.95, 1.5], [-1.45, 1.55]], build(W) {
        patch(W, 4.58, 0.72, '#b5a27a', 0, 0.35);
        hut(W, 0.55, -1.3, 0, 1.9, 1.0, 0.72, '#d9d2c0', '#6e5a44', { rh: 0.6, door: 0.5, doorH: 0.55 });
        [[-0.55, -1.0], [-0.75, -1.25], [-0.95, -0.95], [-0.7, -0.75]].forEach(([x, z]) => sack(W, x, z, '#efeee8'));
        barrel(W, -1.3, -0.7); barrel(W, -1.05, -0.55);
        W.push(Bx(0.18, 0.36, 0.12, STONE, -1.2, 0, 1.0), Rf(0.12, 0.08, 0.2, STONE, -1.2, 0.36, 1.0, { ry: Math.PI / 2 }));
        const C = grp(0, 0, 0.35), cart = grp(-0.35, 0, 0);
        cart.kids.push(Bx(0.62, 0.2, 0.4, WOOD, 0, 0.16, 0));
        [-0.2, 0.2].forEach(x => { wheel(cart.kids, 0.13, x, 0.13, 0.2); wheel(cart.kids, 0.13, x, 0.13, -0.24); });
        [[-0.15, -0.08], [0.05, 0.08], [-0.05, -0.05], [0.15, -0.1]].forEach(([x, z]) => sack(cart.kids, x, z, '#efeee8', 0.36));
        person(cart.kids, '#7a6a55', 0.24, 0.05, { hat: '#5a4a3a', y: 0.2 });
        [-0.1, 0.1].forEach(z => cart.kids.push(Bx(0.4, 0.03, 0.03, WOOD, 0.5, 0.22, z)));
        C.kids.push(cart);
        horse(C.kids, '#8a6440', 0.48, 0, 0);
        W.push(C);
        ticks.push(t => { const q = (t / 11000 + 0.5) % 1, x = -2.7 + q * 5.4; C.x = x; C.s = Math.max(0.01, Math.min(1, (2.2 - Math.abs(x)) / 0.35)); });
      } },
      // Pilgerpfad: gewundener Weg zur Kapelle, Wegkreuz, zwei Pilger unterwegs
      pilgrim: { tile: '#5e7a45', trees: [[-1.8, -1.2, 'pine'], [1.85, 0.45], [-1.55, 1.25], [1.95, -1.65, 'pine']], build(W) {
        const pts = [[0.3, 2.25], [-0.1, 1.3], [-0.25, 0.4], [0.05, -0.35], [0.5, -0.7]];
        const segs = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0);
          segs.push(len);
          patch(W, 0.42, len + 0.2, '#a08a66', (x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0), 0.004 + i * 0.0004);
        }
        const ch = grp(0.5, 0, -1.35);
        ch.kids.push(Bx(0.8, 0.75, 1.2, '#e4e0d6', 0, 0, 0), Rf(0.95, 0.55, 1.3, SLATE, 0, 0.75, 0));
        ch.kids.push(Bx(0.34, 1.35, 0.34, '#d9d4c7', 0, 0, 0.5), Cy(0.3, 0, 0.5, 4, SLATE, 0, 1.35, 0.5, { ry: Math.PI / 4 }));
        ch.kids.push(Bx(0.035, 0.32, 0.035, GOLD, 0, 1.82, 0.5), Bx(0.16, 0.035, 0.035, GOLD, 0, 1.98, 0.5));
        ch.kids.push(Bx(0.2, 0.32, 0.03, DOOR, 0, 0, 0.68), Bx(0.12, 0.16, 0.03, GLASS, 0, 0.9, 0.68, { em: 0.5 }));
        [-0.3, 0.3].forEach(z => [-0.41, 0.41].forEach(x => ch.kids.push(Bx(0.03, 0.22, 0.12, GLASS, x, 0.35, z, { em: 0.4 }))));
        W.push(ch);
        W.push(Bx(0.07, 0.8, 0.07, WOOD, -1.0, 0, 0.45), Bx(0.38, 0.07, 0.07, WOOD, -1.0, 0.55, 0.45), Rf(0.14, 0.1, 0.46, WOOD, -1.0, 0.8, 0.45, { ry: Math.PI / 2 }));
        W.push(Bx(0.6, 0.05, 0.18, WOOD, 1.15, 0.2, -0.45), Bx(0.05, 0.2, 0.15, WOOD, 0.9, 0, -0.45), Bx(0.05, 0.2, 0.15, WOOD, 1.4, 0, -0.45));
        W.push(Ba(0.18, '#8a867d', -0.85, 0.06, 1.45), Ba(0.12, '#7d796f', 0.95, 0.04, 0.95));
        const total = segs.reduce((a, b) => a + b, 0);
        const at = q => {
          let d = q * total;
          for (let i = 0; i < segs.length; i++) {
            if (d <= segs[i] || i === segs.length - 1) {
              const f = Math.min(1, d / segs[i]), [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
              return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, Math.atan2(x1 - x0, z1 - z0)];
            }
            d -= segs[i];
          }
          return [pts[0][0], pts[0][1], 0];
        };
        const walkers = [person(W, '#7a6a55', 0, 0, { hat: '#5a4a3a', staff: true }), person(W, '#5a6e8a', 0, 0, { hat: '#3a4658', staff: true })];
        ticks.push(t => walkers.forEach((p, i) => {
          const q = (t / 16000 + 0.3 + i * 0.4) % 1, [x, z, a] = at(q);
          p.x = x; p.z = z; p.ry = a;
          p.s = Math.max(0.01, Math.min(1, q / 0.06, (1 - q) / 0.06));
          p.y = Math.abs(Math.sin(t / 170 + i)) * 0.02;
        }));
      } },
      // Seehafen: Kai mit Kran, Kontor, eine Kogge schaukelt im Wasser, eine Möwe kreist
      harbor: { tile: '#5a7642', trees: [[-1.95, 0.55, 'round'], [-1.3, 1.6]], sign: [-0.6, 1.75], build(W) {
        water(W, 2.2, 4.58, 1.2, 0, '#356f86');
        patch(W, 0.32, 4.58, '#c2ad7e', -0.05, 0);
        W.push(Bx(1.45, 0.09, 0.45, WOOD, 0.75, 0, 0.75));
        [0.25, 0.75, 1.25].forEach(x => W.push(Cy(0.04, 0.04, 0.14, 5, '#5a3d26', x, 0, 0.98)));
        hut(W, -1.3, -0.95, 0, 1.2, 1.3, 0.8, '#c9b99a', '#8a3a2e', { chimney: true });
        smoke(W, -1.3 + 0.34, 1.32, -1.21);
        crate(W, -0.55, -0.05); crate(W, -0.33, 0.12); crate(W, -0.45, 0.04, 0.22);
        barrel(W, -0.8, 0.25); barrel(W, -0.95, 0.5);
        W.push(Bx(0.1, 1.05, 0.1, WOOD, -0.35, 0, 0.62), Bx(0.07, 1.0, 0.07, WOOD, -0.35, 0.95, 0.62, { rz: -1.2 }));
        const rope = Bx(0.012, 1, 0.012, '#d8c7a0', 0.58, 0.7, 0.62), load = Bx(0.2, 0.2, 0.2, '#8a6a48', 0.58, 0.5, 0.62);
        W.push(rope, load);
        const S = grp(1.3, 0, -0.35);
        S.kids.push(Rf(0.56, 0.28, 1.45, '#6b4a2e', 0, 0.3, 0, { ry: Math.PI / 2, rz: Math.PI }));
        S.kids.push(Bx(1.45, 0.14, 0.56, '#7a5a3a', 0, 0.28, 0));
        S.kids.push(Bx(0.36, 0.22, 0.56, '#6b4a2e', -0.55, 0.42, 0), Bx(0.26, 0.16, 0.5, '#6b4a2e', 0.6, 0.42, 0));
        S.kids.push(Cy(0.035, 0.025, 1.45, 5, WOOD, 0, 0.42, 0), Bx(0.05, 0.05, 0.8, WOOD, 0, 1.6, 0));
        S.kids.push(Bx(0.03, 0.78, 0.72, '#efe6cf', 0.05, 0.82, 0), Bx(0.035, 0.18, 0.72, WINE, 0.05, 1.12, 0));
        S.kids.push(wave(flagNode(0.3, 0.16, WINE, 0, 1.8, 0)));
        W.push(S);
        const gull = grp();
        gull.kids.push(Bx(0.17, 0.02, 0.05, '#f2f2f2', -0.07, 0, 0, { rz: 0.35 }), Bx(0.17, 0.02, 0.05, '#f2f2f2', 0.07, 0, 0, { rz: -0.35 }));
        W.push(gull);
        ticks.push(t => {
          S.y = Math.sin(t / 700) * 0.02; S.rz = Math.sin(t / 950) * 0.035;
          load.y = 0.45 + 0.25 * (0.5 + 0.5 * Math.sin(t / 1400)); rope.y = load.y + 0.2; rope.s = Math.max(0.05, 1.31 - rope.y);
          const a = t / 2600;
          gull.x = 1.0 + Math.cos(a) * 0.9; gull.z = Math.sin(a) * 0.9; gull.y = 2.0 + Math.sin(t / 500) * 0.08; gull.ry = -a;
        });
      } },
      // Wassermühle: Mühlrad dreht sich im Bach, Wasser kommt über eine Rinne
      mill: { tile: '#5a7a3f', trees: [[-1.9, -1.3], [-1.95, 0.45, 'round'], [-1.35, 1.55]], sign: [0.55, 1.85], build(W) {
        water(W, 1.0, 4.58, 1.45, 0);
        patch(W, 0.5, 1.4, ROAD, -0.2, 1.6);
        const H = grp(0.1, 0, -0.35);
        H.kids.push(Bx(1.5, 0.65, 1.1, '#9d988d', 0, 0, 0), Bx(1.56, 0.48, 1.16, PLASTER, 0, 0.65, 0), Bx(1.6, 0.05, 1.2, TIMBER, 0, 0.65, 0));
        [-0.75, -0.25, 0.25, 0.75].forEach(x => [0.585, -0.585].forEach(z => H.kids.push(Bx(0.05, 0.48, 0.03, TIMBER, x, 0.65, z))));
        H.kids.push(Rf(1.8, 0.75, 1.3, RED, 0, 1.13, 0));
        H.kids.push(Bx(0.26, 0.42, 0.03, DOOR, -0.3, 0, 0.56), Bx(0.18, 0.15, 0.03, GLASS, 0.3, 0.3, 0.56, { em: 0.45 }), Bx(0.18, 0.15, 0.03, GLASS, 0, 0.84, 0.59, { em: 0.45 }));
        W.push(H);
        W.push(Bx(0.3, 0.06, 1.55, '#6b4a2e', 1.03, 1.08, -1.32), Bx(0.22, 0.02, 1.55, WATER, 1.03, 1.14, -1.32, { em: 0.15, sh: false }));
        W.push(Bx(0.06, 1.08, 0.06, WOOD, 1.03, 0, -1.9), Bx(0.06, 1.08, 0.06, WOOD, 1.03, 0, -1.25));
        const Wh = grp(1.03, 0.56, -0.35, Math.PI / 2), spin = grp();
        Wh.kids.push(spin);
        for (let k = 0; k < 8; k++) {
          const a = grp(), r = grp();
          a.rz = k * Math.PI / 4; r.rz = k * Math.PI / 4 + Math.PI / 8;
          a.kids.push(Bx(0.05, 0.5, 0.05, WOOD, 0, 0, 0), Bx(0.05, 0.2, 0.28, '#6b4a2e', 0, 0.32, 0));
          [-0.13, 0.13].forEach(z => r.kids.push(Bx(0.4, 0.045, 0.03, '#5a3d26', 0, 0.48, z)));
          spin.kids.push(a, r);
        }
        spin.kids.push(Cy(0.09, 0.09, 0.34, 8, '#5a3d26', 0, 0, -0.17, { ry: Math.PI / 2, rz: Math.PI / 2 }));
        W.push(Wh);
        W.push(Cy(0.24, 0.24, 0.08, 10, '#a8a39a', -0.9, 0.24, 0.45, { rz: Math.PI / 2 }), Cy(0.24, 0.24, 0.08, 10, '#9d988d', -0.72, 0.24, 0.58, { rz: Math.PI / 2 }));
        sack(W, 0.4, 0.45, '#efe6cf'); sack(W, 0.58, 0.5, '#efe6cf'); sack(W, 0.5, 0.68, '#efe6cf');
        W.push(Bx(1.15, 0.07, 0.5, WOOD, 1.45, 0.02, 1.45));
        [1.22, 1.68].forEach(z => W.push(Bx(1.15, 0.05, 0.04, '#5a3d26', 1.45, 0.26, z), Bx(0.05, 0.26, 0.05, '#5a3d26', 0.93, 0, z), Bx(0.05, 0.26, 0.05, '#5a3d26', 1.97, 0, z)));
        ticks.push(t => { spin.rz = -t / 1100; });
      } },
      // Klosterbrauerei: Klosterkirche mit Glockenturm, Brauhaus mit rauchendem Schornstein, Fässer und Hopfen
      brewery: { tile: '#587a40', trees: [[-1.9, 1.35, 'round'], [1.95, -0.05, 'round']], build(W) {
        patch(W, 2.6, 1.7, COBBLE, 0.15, 0.55);
        const K = grp(-1.25, 0, -1.0);
        K.kids.push(Bx(1.0, 0.85, 1.6, '#e4e0d6', 0, 0, 0), Rf(1.15, 0.6, 1.7, SLATE, 0, 0.85, 0));
        K.kids.push(Bx(0.46, 1.55, 0.46, '#d9d4c7', 0, 0, 0.85), Cy(0.38, 0, 0.6, 4, SLATE, 0, 1.55, 0.85, { ry: Math.PI / 4 }));
        K.kids.push(Bx(0.035, 0.32, 0.035, GOLD, 0, 2.1, 0.85), Bx(0.16, 0.035, 0.035, GOLD, 0, 2.27, 0.85));
        K.kids.push(Bx(0.14, 0.2, 0.03, DARK, 0, 1.2, 1.09), Bx(0.22, 0.34, 0.03, DOOR, 0, 0, 1.09));
        [-0.4, 0, 0.4].forEach(z => K.kids.push(Bx(0.03, 0.3, 0.14, GLASS, 0.51, 0.35, z, { em: 0.4 })));
        W.push(K);
        hut(W, 0.85, -1.15, 0, 1.5, 1.0, 0.8, '#c9b99a', RED, { rh: 0.55 });
        W.push(Bx(0.22, 0.95, 0.22, '#8a5a3a', 1.35, 0.6, -1.35));
        smoke(W, 1.35, 1.62, -1.35);
        barrel(W, 0.3, 0.35); barrel(W, 0.55, 0.4); barrel(W, 0.42, 0.6); barrel(W, 0.42, 0.47, 0.27);
        [[1.65, 0.8], [1.95, 1.2], [1.65, 1.6]].forEach(([x, z]) => W.push(Cy(0.02, 0.02, 0.95, 4, WOOD, x, 0, z), Cy(0.13, 0.04, 0.72, 6, '#6c9a3a', x, 0.12, z)));
        person(W, '#5a4636', -0.25, 0.75, { hat: '#4a3828' });
      } },
      // Kerker: finsterer Rundturm mit vergittertem Fenster, Mauer, Pranger und flackernde Fackel
      jail: { tile: '#575d47', trees: [[1.95, 1.45, 'pine'], [-1.95, 1.4, 'pine'], [1.95, -0.3, 'pine']], build(W) {
        const S = '#77736a', S2 = '#6a665e';
        patch(W, 2.6, 2.3, '#77736a', 0, 0.25);
        W.push(Cy(0.75, 0.8, 1.9, 10, S2, -0.4, 0, -0.75));
        for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; W.push(Bx(0.18, 0.18, 0.18, S2, -0.4 + Math.cos(a) * 0.66, 1.9, -0.75 + Math.sin(a) * 0.66, { ry: -a })); }
        W.push(Bx(0.26, 0.34, 0.04, DARK, -0.4, 1.0, 0.02));
        [-0.08, 0, 0.08].forEach(x => W.push(Bx(0.022, 0.34, 0.03, '#5a5a5a', -0.4 + x, 1.0, 0.045)));
        W.push(Bx(0.38, 0.6, 0.05, '#3a2a1e', -0.4, 0, 0.035), Bx(0.4, 0.035, 0.06, '#2a2a2a', -0.4, 0.15, 0.04), Bx(0.4, 0.035, 0.06, '#2a2a2a', -0.4, 0.42, 0.04));
        W.push(Bx(1.9, 0.8, 0.26, S, 1.15, 0, -1.25));
        for (let x = 0.35; x < 2.1; x += 0.3) W.push(Bx(0.14, 0.14, 0.26, S, x, 0.8, -1.25));
        const pr = grp(1.0, 0, 0.6);
        pr.kids.push(Bx(0.08, 0.62, 0.08, WOOD, -0.32, 0, 0), Bx(0.08, 0.62, 0.08, WOOD, 0.32, 0, 0), Bx(0.75, 0.16, 0.07, '#6b4a2e', 0, 0.38, 0));
        [-0.18, 0, 0.18].forEach(x => pr.kids.push(Cy(0.045, 0.045, 0.01, 8, DARK, x, 0.46, 0.035, { ry: Math.PI / 2, rz: Math.PI / 2 })));
        W.push(pr);
        W.push(Bx(0.06, 0.9, 0.06, WOOD, 0.3, 0, 0.3), Cy(0.05, 0.09, 0.08, 6, '#3a3a3a', 0.3, 0.9, 0.3));
        const fl = Ba(0.08, '#ffb347', 0.3, 1.04, 0.3, { em: 0.9, sh: false }), fl2 = Ba(0.05, '#ffe08a', 0.3, 1.1, 0.3, { em: 1, sh: false });
        W.push(fl, fl2);
        W.push(Ba(0.1, '#2a2a2a', -1.15, 0.1, 0.75));
        [0, 1, 2, 3].forEach(i => W.push(Bx(0.05, 0.03, 0.08, '#4a4a4a', -1.08 + i * 0.07, 0, 0.62 - i * 0.08, { ry: 0.7 })));
        ticks.push(t => { fl.s = 0.08 * (1 + 0.15 * Math.sin(t / 90) + 0.08 * Math.sin(t / 37)); fl2.s = 0.05 * (1 + 0.2 * Math.sin(t / 70 + 1)); fl2.y = 1.1 + Math.sin(t / 110) * 0.015; });
      } },
      // Stadtwache: Wachstube und Wachturm, Schlagbaum hebt und senkt sich, zwei Wachen mit Speer
      guard: { tile: '#5d7443', trees: [[-1.95, 1.65, 'round'], [-1.95, -0.2], [1.95, 1.75]], build(W) {
        patch(W, 4.58, 0.8, COBBLE, 0, 0.75);
        const G = grp(-0.55, 0, -1.1);
        G.kids.push(Bx(1.7, 0.85, 1.0, '#9d988d', 0, 0, 0), Rf(1.15, 0.6, 1.85, '#7a2433', 0, 0.85, 0, { ry: Math.PI / 2 }));
        G.kids.push(Bx(0.26, 0.42, 0.03, DOOR, 0.4, 0, 0.51), Bx(0.16, 0.14, 0.03, GLASS, -0.5, 0.42, 0.51, { em: 0.45 }));
        G.kids.push(Bx(0.32, 0.38, 0.03, WINE, -0.05, 0.38, 0.515), Bx(0.12, 0.12, 0.01, GOLD, -0.05, 0.5, 0.535));
        W.push(G);
        W.push(Bx(0.62, 1.55, 0.62, '#8f8a80', 1.0, 0, -1.25), Cy(0.52, 0, 0.6, 4, '#7a2433', 1.0, 1.55, -1.25, { ry: Math.PI / 4 }));
        W.push(Bx(0.12, 0.2, 0.03, DARK, 1.0, 1.15, -0.935));
        W.push(Cy(0.02, 0.02, 0.5, 5, '#3a3a3a', 1.0, 2.1, -1.25), wave(flagNode(0.44, 0.26, WINE, 1.0, 2.48, -1.25)));
        W.push(Bx(0.16, 0.5, 0.16, WOOD, 0.85, 0, 1.3));
        const piv = grp(0.85, 0.46, 1.3, Math.PI / 2), arm = grp();
        piv.kids.push(arm);
        for (let i = 0; i < 5; i++) arm.kids.push(Bx(0.2, 0.07, 0.07, i % 2 ? '#efe6cf' : WINE, 0.1 + i * 0.2, 0, 0));
        arm.kids.push(Bx(0.18, 0.1, 0.1, '#3a3a3a', -0.12, -0.015, 0));
        W.push(piv);
        person(W, '#7a2433', 1.3, 1.6, { spear: true, shield: WINE, hat: '#6a6e76' });
        person(W, '#7a2433', 0.4, 1.55, { spear: true, shield: WINE, hat: '#6a6e76' });
        W.push(Bx(0.5, 0.06, 0.08, WOOD, -1.0, 0.45, -0.38));
        [-1.18, -1.0, -0.82].forEach(x => W.push(Cy(0.013, 0.013, 0.75, 4, WOOD, x, 0, -0.33, { rz: 0.12 }), Cy(0.03, 0, 0.1, 4, '#c9ced6', x - 0.09, 0.74, -0.33)));
        ticks.push(t => { arm.rz = 0.65 - 0.65 * Math.cos(t / 1700); });
      } },
      // Jahrmarkt: Zelte, ein Karussell mit Pferdchen dreht sich, ein Gaukler jongliert, Wimpelkette
      fair: { tile: '#5f7d45', trees: [[1.95, 1.6, 'round'], [-2.0, -0.05, 'round'], [-1.95, 1.75]], build(W) {
        patch(W, 3.4, 3.2, '#9a8662', 0.1, 0.1);
        const tent = (x, z, c1, c2) => {
          W.push(Cy(0.5, 0.5, 0.45, 8, c1, x, 0, z), Cy(0.6, 0, 0.55, 8, c2, x, 0.45, z), Cy(0.015, 0.015, 0.3, 4, '#3a3a3a', x, 0.98, z));
          W.push(Bx(0.22, 0.3, 0.03, DARK, x, 0, z + 0.47), wave(flagNode(0.22, 0.13, c2, x, 1.22, z)));
        };
        tent(-1.35, -1.25, '#efe6cf', WINE);
        tent(1.4, -1.35, '#e6c45a', '#3f6fa0');
        W.push(Cy(0.78, 0.78, 0.1, 12, '#8a6a48', 0.25, 0, -0.05));
        const R = grp(0.25, 0, -0.05), seats = [];
        R.kids.push(Cy(0.06, 0.06, 1.15, 6, '#c9a24a', 0, 0.1, 0), Cy(0.88, 0.5, 0.2, 12, '#efe6cf', 0, 1.15, 0), Cy(0.5, 0, 0.42, 12, WINE, 0, 1.35, 0));
        R.kids.push(Cy(0.89, 0.89, 0.06, 12, '#c9a24a', 0, 1.1, 0), Cy(0.015, 0.015, 0.25, 4, '#3a3a3a', 0, 1.74, 0), wave(flagNode(0.3, 0.18, '#e6c45a', 0, 1.92, 0)));
        [WINE, '#3f6fa0', '#e6c45a', '#5bb381', '#efe6cf', '#9a7be0'].forEach((col, k) => {
          const a = k / 6 * TAU, x = Math.cos(a) * 0.6, z = Math.sin(a) * 0.6;
          R.kids.push(Cy(0.012, 0.012, 1.0, 4, '#c9a24a', x, 0.12, z));
          const sg = grp(x, 0.22, z, -a - Math.PI / 2), hz = horse(null, col, 0, 0, 0);
          hz.s = hz.s0 = 0.6;
          sg.kids.push(hz); R.kids.push(sg); seats.push(sg);
        });
        W.push(R);
        W.push(Bx(0.7, 0.32, 0.36, WOOD, -1.45, 0, 0.95), Bx(0.05, 0.62, 0.05, WOOD, -1.77, 0, 0.8), Bx(0.05, 0.62, 0.05, WOOD, -1.13, 0, 0.8), Rf(0.5, 0.18, 0.82, '#3f6fa0', -1.45, 0.62, 0.9, { ry: Math.PI / 2 }));
        barrel(W, -1.0, 1.3);
        person(W, '#9a7be0', 1.05, 1.0, { hat: '#e6c45a' });
        const balls = [WINE, '#e6c45a', '#3f6fa0'].map(col => { const b = Ba(0.045, col, 1.05, 0.7, 1.08, { sh: false }); W.push(b); return b; });
        W.push(Cy(0.025, 0.025, 1.1, 5, WOOD, -0.9, 0, 1.8), Cy(0.025, 0.025, 1.1, 5, WOOD, 0.9, 0, 1.8), Bx(1.8, 0.012, 0.012, '#d8c7a0', 0, 1.0, 1.8));
        [-0.65, -0.35, -0.05, 0.25, 0.55].forEach((x, i) => W.push(Cy(0.07, 0, 0.14, 3, [WINE, '#e6c45a', '#3f6fa0'][i % 3], x, 1.0, 1.8, { rz: Math.PI })));
        ticks.push(t => {
          R.ry = t / 1500;
          seats.forEach((sg, k) => { sg.y = 0.22 + Math.sin(t / 380 + k * 1.3) * 0.08; });
          balls.forEach((b, i) => { const q = t / 330 + i * (TAU / 3); b.x = 1.05 + Math.cos(q) * 0.16; b.y = 0.72 + Math.abs(Math.sin(q)) * 0.3; });
        });
      } },
      // Zehnt: große Zehntscheune, Kornfeld, Tisch des Zehnteinnehmers mit Truhe und Waage
      tithe: { tile: '#6d7a3f', trees: [[-1.95, 1.55, 'round'], [1.95, -0.25, 'round']], build(W) {
        const B = grp(-0.35, 0, -1.05);
        B.kids.push(Bx(2.4, 0.85, 1.2, '#c9b99a', 0, 0, 0), Rf(1.35, 0.9, 2.55, '#8a3a2e', 0, 0.85, 0, { ry: Math.PI / 2 }));
        B.kids.push(Bx(0.62, 0.68, 0.03, DOOR, 0, 0, 0.61), Bx(0.04, 0.68, 0.035, TIMBER, 0, 0, 0.62), Bx(2.42, 0.06, 1.22, TIMBER, 0, 0.82, 0));
        [-1.18, -0.6, 0.6, 1.18].forEach(x => B.kids.push(Bx(0.06, 0.85, 0.03, TIMBER, x, 0, 0.61)));
        W.push(B);
        for (let i = 0; i < 4; i++) W.push(Bx(1.25, 0.14, 0.16, '#d1ad48', 1.35, 0, 0.45 + i * 0.36));
        [[0.55, 0.6], [0.6, 1.1]].forEach(([x, z]) => W.push(Cy(0.13, 0.07, 0.34, 6, '#e0bd56', x, 0, z)));
        const T = grp(-0.55, 0, 0.45);
        T.kids.push(Bx(0.9, 0.05, 0.45, WOOD, 0, 0.36, 0));
        [[-0.4, -0.18], [0.4, -0.18], [-0.4, 0.18], [0.4, 0.18]].forEach(([x, z]) => T.kids.push(Bx(0.05, 0.36, 0.05, '#5a3d26', x, 0, z)));
        T.kids.push(Bx(0.3, 0.17, 0.2, '#6b4a2e', 0.22, 0.41, 0), Bx(0.31, 0.04, 0.21, GOLD, 0.22, 0.5, 0));
        [[0.14, -0.03, 2], [0.24, 0.04, 3], [0.31, -0.05, 1]].forEach(([x, z, k]) => T.kids.push(Cy(0.05, 0.05, k * 0.03, 8, GOLD, x, 0.58, z, { em: 0.25 })));
        T.kids.push(Bx(0.04, 0.38, 0.04, '#3a3a3a', -0.22, 0.41, 0));
        const beam = grp(-0.22, 0.79, 0);
        beam.kids.push(Bx(0.5, 0.025, 0.025, '#3a3a3a', 0, 0, 0));
        T.kids.push(beam);
        const pans = [-0.24, 0.24].map(dx => { const pn = grp(-0.22 + dx, 0.6, 0); pn.kids.push(Cy(0.08, 0.1, 0.025, 8, GOLD, 0, 0, 0), Bx(0.008, 0.19, 0.008, '#3a3a3a', 0, 0.02, 0)); T.kids.push(pn); return pn; });
        W.push(T);
        person(W, '#3f5f8a', -0.55, 0.05, { hat: '#2b3a52' });
        const F = person(W, '#7a6a55', 0.2, 1.2, { hat: '#5a4a3a', ry: Math.PI * 1.15 });
        sack(F.kids, 0.12, 0, '#d8c7a0', 0.22);
        [[-1.6, -0.2], [-1.38, -0.15], [-1.5, 0.05]].forEach(([x, z]) => sack(W, x, z));
        sack(W, -1.5, -0.1, '#d8c7a0', 0.27);
        const coin = grp(-0.33, 0.66, 0.45);
        coin.kids.push(Cy(0.06, 0.06, 0.015, 10, GOLD, 0, 0, 0, { em: 0.3, rz: Math.PI / 2 }));
        W.push(coin);
        ticks.push(t => {
          const a = Math.sin(t / 1100) * 0.16;
          beam.rz = a; pans[0].y = 0.6 - Math.sin(a) * 0.24; pans[1].y = 0.6 + Math.sin(a) * 0.24;
          const q = (t / 1300) % 1;
          coin.y = 0.66 + Math.sin(q * Math.PI) * 0.35; coin.ry = t / 250;
        });
      } },
    };
    function buildField(M, color) {
      resetWorld();
      tile = Bx(4.6, 0.4, 4.6, M.tile, 0, -0.4, 0, { sh: false });
      world.kids.push(tile);
      if (color) world.kids.push(Bx(4.62, 0.42, 0.34, color, 0, -0.41, -2.15, { sh: false }));
      (M.trees || []).forEach(([x, z, k], i) => tree(world.kids, x, z, k, i));
      M.build(world.kids);
      ticks.forEach(fn => fn(0));
      markers(M.sign || [0.85, 1.75]);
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
      sign.vis = cur.prop && cur.owner === null;
      if (decoGrp) decoGrp.vis = cur.level < 4 || Boolean(style && style.keepDeco);
      pole.vis = pennant.vis = cur.prop && cur.owner !== null && cur.level < 4;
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
      if (!reduced) ticks.forEach(fn => fn(t));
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
      const model = MODELS[o.model] ? o.model : 'town', town = model === 'town';
      const key = `${o.id}|${model}|${o.group || ''}`;
      if (!cur || cur.key !== key) {
        cur = { key, id: o.id, level: 0, owner: o.owner, prop: town || o.prop !== false };
        puffs.length = 0;
        houses = []; fort = null; tweens.length = 0;
        if (town) {
          style = STYLES[o.group] || STYLES.C;
          buildGround(style, o.color);
          const start = o.from !== undefined ? o.from : o.level;
          instant(start);
          cur.level = start;
        } else {
          style = null;
          buildField(MODELS[model], o.color);
        }
      }
      cur.owner = o.owner;
      if (!town) { /* Felder ohne Gebäude */ } else if (o.from !== undefined && cur.level === o.from && o.from !== o.level) {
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
    return { canvas, show, styleName: g => (STYLES[g] || {}).name, models: Object.keys(MODELS) };
  }

  return { supported, create, STYLES };
})();

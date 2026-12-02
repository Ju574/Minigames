'use strict';

/* ============================================================
   Schiffe versenken – echte 3D-Ansicht (WebGL über Three.js r128)
   Zeichnet ein Spielfeld als 3D-Meer mit Schiffsmodellen und Effekten.
   Spielregeln und Ablauf bleiben in engine.js / game.js – diese Datei zeichnet nur
   und meldet angetippte Felder zurück.
   ============================================================ */

const can3D = (() => {
  if (!window.THREE) return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
})();

/* ---------- Wellen: gleiche Formel im Shader und für schaukelnde Schiffe ---------- */
const WAVES = [
  // Höhe, Richtung x, Richtung z, Tempo, Phase
  [0.030, 0.85, 0.35, 1.10, 0.0],
  [0.022, -0.40, 1.10, 1.45, 1.7],
  [0.013, 1.70, -0.90, 2.10, 4.2],
];

function waveAt(x, z, t) {
  let h = 0, dx = 0, dz = 0;
  for (const [a, kx, kz, w, p] of WAVES) {
    const arg = kx * x + kz * z + w * t + p;
    h += a * Math.sin(arg);
    const c = a * Math.cos(arg);
    dx += c * kx;
    dz += c * kz;
  }
  return { h, dx, dz };
}

const WAVE_GLSL = WAVES.map(([a, kx, kz, w, p]) =>
  `arg = ${kx.toFixed(3)} * p.x + ${kz.toFixed(3)} * p.z + ${w.toFixed(3)} * uTime + ${p.toFixed(3)};
   h += ${a.toFixed(4)} * sin(arg);
   d += ${a.toFixed(4)} * cos(arg) * vec2(${kx.toFixed(3)}, ${kz.toFixed(3)});`).join('\n');

const cellPos = i => ({ x: colOf(i) - 4.5, z: rowOf(i) - 4.5 });
// Brett-Rahmen: links/oben Platz für die Beschriftung, rechts/unten nur ein schmaler Rand
const FRAME = { lo: -5.8, hi: 5.3 };
const FRAME_SIZE = FRAME.hi - FRAME.lo;
const FRAME_MID = (FRAME.hi + FRAME.lo) / 2;
const LOOK_Z = 0.25;   // Blickpunkt der Kamera (leicht vor der Brettmitte)
const ease = p => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const clamp01 = v => Math.max(0, Math.min(1, v));

/* ---------- Gemeinsame Texturen und Formen (einmal für beide Spielfelder) ---------- */
let R3 = null;
function shared3D() {
  if (R3) return R3;
  const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
  const canvasTex = (size, draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    return new THREE.CanvasTexture(c);
  };

  // weicher Lichtpunkt (Feuer, Funken, Schatten)
  const glow = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });

  // Rauchwolke aus mehreren weichen Flecken
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const smoke = canvasTex(64, (g, s) => {
    for (let k = 0; k < 8; k++) {
      const x = s / 2 + (rnd() - 0.5) * s * 0.35, y = s / 2 + (rnd() - 0.5) * s * 0.35, r = s * (0.2 + rnd() * 0.16);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.45)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }
  });

  // Lichtreflexe im Wasser: dieselbe Textur wie in 2D (in game.js berechnet)
  let caustic;
  if (typeof causticUrl === 'string' && causticUrl) {
    caustic = new THREE.TextureLoader().load(causticUrl);
    caustic.wrapS = caustic.wrapT = THREE.RepeatWrapping;
  } else {
    caustic = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
    caustic.needsUpdate = true;
  }

  // Rahmen mit Beschriftung A–J und 1–10
  const labels = canvasTex(1024, (g, s) => {
    const ppu = s / FRAME_SIZE, off = (-5 - FRAME.lo) * ppu;
    const bg = g.createLinearGradient(0, 0, 0, s);
    bg.addColorStop(0, '#2a2e34');
    bg.addColorStop(1, '#1f2226');
    g.fillStyle = bg;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.06)';
    g.lineWidth = 3;
    g.strokeRect(6, 6, s - 12, s - 12);
    g.font = `700 ${Math.round(ppu * 0.5)}px system-ui, "Segoe UI", Roboto, sans-serif`;
    g.fillStyle = '#9ab0b8';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let c = 0; c < SIZE; c++) g.fillText(LETTERS[c], off + (c + 0.5) * ppu, off * 0.52);
    for (let r = 0; r < SIZE; r++) g.fillText(String(r + 1), off * 0.52, off + (r + 0.5) * ppu);
  });
  labels.encoding = THREE.sRGBEncoding;
  labels.anisotropy = 4;

  const ring = new THREE.RingGeometry(0.82, 1, 48);
  ring.rotateX(-Math.PI / 2);
  const disc = new THREE.CircleGeometry(1, 32);
  disc.rotateX(-Math.PI / 2);
  const column = new THREE.CylinderGeometry(0.4, 1, 1, 16, 1, true);
  column.translate(0, 0.5, 0);

  R3 = {
    lin, glow, smoke, caustic, labels, numbers: {},
    geo: {
      ring, disc, column,
      sphere: new THREE.SphereGeometry(1, 14, 10),
      box: new THREE.BoxGeometry(1, 1, 1),
      plane: (() => { const p = new THREE.PlaneGeometry(1, 1); p.rotateX(-Math.PI / 2); return p; })(),
    },
  };
  return R3;
}

// Zahl für das Sonar-Ergebnis als Textur
function numberTexture(n) {
  const R = shared3D();
  if (R.numbers[n]) return R.numbers[n];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.beginPath();
  g.arc(64, 64, 54, 0, Math.PI * 2);
  g.fillStyle = 'rgba(12,36,44,0.92)';
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = n ? '#96dce6' : 'rgba(150,220,230,0.45)';
  g.stroke();
  g.font = '700 68px system-ui, "Segoe UI", Roboto, sans-serif';
  g.fillStyle = n ? '#e3f7fa' : '#8fb7bf';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  R.numbers[n] = t;
  return t;
}

/* ---------- Wasser-Shader ---------- */
function makeWaterMaterial(cellTex) {
  const R = shared3D();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCaustic: { value: R.caustic },
      uCells: { value: cellTex },
      uRadar: { value: 0 },
      uSun: { value: new THREE.Vector3(-0.35, 0.8, 0.5).normalize() },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 p = position;
        float h = 0.0;
        vec2 d = vec2(0.0);
        float arg;
        ${WAVE_GLSL}
        p.y += h;
        vNormal = normalize(vec3(-d.x, 1.0, -d.y));
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uCaustic;
      uniform sampler2D uCells;
      uniform float uRadar;
      uniform vec3 uSun;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        vec2 g = vWorld.xz + 5.0;
        float r = length(vWorld.xz);

        // Tiefe: in der Mitte heller, zum Rand dunkler (Petrol)
        vec3 lite = vec3(0.122, 0.235, 0.282);
        vec3 deep = vec3(0.043, 0.094, 0.122);
        vec3 col = mix(lite, deep, smoothstep(0.5, 7.2, r));

        // wandernde Lichtnetze
        float c1 = texture2D(uCaustic, g * 0.17 + vec2(uTime * 0.011, uTime * 0.007)).a;
        float c2 = texture2D(uCaustic, g * 0.12 + vec2(-uTime * 0.008, uTime * 0.010)).a;
        col += vec3(0.62, 0.86, 0.93) * (c1 * 0.28 + c2 * 0.18);

        // Himmel spiegelt sich flach, Sonne glitzert
        float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
        col = mix(col, vec3(0.32, 0.42, 0.48), fres * 0.6);
        vec3 hv = normalize(uSun + v);
        col += vec3(1.0, 0.96, 0.88) * pow(max(dot(n, hv), 0.0), 140.0) * 0.6;

        // Raster
        vec2 f = abs(fract(g) - 0.5);
        float edge = max(f.x, f.y);
        col = mix(col, vec3(0.64, 0.84, 0.9), smoothstep(0.465, 0.5, edge) * 0.17);

        // Feld-Einfärbung (Vorschau, Zielen, Reparatur …)
        vec2 cell = floor(clamp(g, 0.0, 9.999));
        vec4 tint = texture2D(uCells, (cell + 0.5) / 10.0);
        float border = smoothstep(0.40, 0.5, edge);
        col = mix(col, tint.rgb, tint.a * (0.42 + 0.5 * border));

        // Radar über dem gegnerischen Feld
        if (uRadar > 0.0) {
          float ang = atan(vWorld.z, vWorld.x);
          float beam = mod(uTime * 1.1, 6.2831853);
          float diff = mod(beam - ang + 6.2831853, 6.2831853);
          float sweep = exp(-diff * 2.4) * smoothstep(7.5, 0.4, r);
          col += vec3(0.55, 0.88, 0.92) * sweep * 0.2 * uRadar;
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/* ---------- Schiffsmodelle ---------- */
// Rumpf von oben gesehen: spitzer Bug (+x), runde Heckpartie (−x)
function hullShape(L, W) {
  const s = new THREE.Shape();
  const hl = L / 2, hw = W / 2;
  s.moveTo(-hl + 0.12, -hw);
  s.lineTo(hl - 0.6, -hw);
  s.quadraticCurveTo(hl - 0.12, -hw * 0.85, hl, 0);
  s.quadraticCurveTo(hl - 0.12, hw * 0.85, hl - 0.6, hw);
  s.lineTo(-hl + 0.12, hw);
  s.quadraticCurveTo(-hl, hw, -hl, 0);
  s.quadraticCurveTo(-hl, -hw, -hl + 0.12, -hw);
  return s;
}

function subShape(L, W) {
  const s = new THREE.Shape();
  const hl = L / 2, hw = W / 2;
  s.moveTo(-hl + hw, -hw);
  s.lineTo(hl - hw * 1.6, -hw);
  s.quadraticCurveTo(hl, -hw, hl, 0);
  s.quadraticCurveTo(hl, hw, hl - hw * 1.6, hw);
  s.lineTo(-hl + hw, hw);
  s.quadraticCurveTo(-hl, hw, -hl, 0);
  s.quadraticCurveTo(-hl, -hw, -hl + hw, -hw);
  return s;
}

function extrude(shape, depth, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, curveSegments: 10, steps: 1,
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3,
  });
  g.rotateX(-Math.PI / 2);   // Grundriss liegt jetzt flach, Höhe zeigt nach oben
  return g;
}

function shipMaterials() {
  const R = shared3D();
  const m = (hex, rough, metal) => new THREE.MeshStandardMaterial({ color: R.lin(hex), roughness: rough, metalness: metal });
  return {
    hull: m('#80858f', 0.5, 0.35),
    deck: m('#585c64', 0.85, 0.1),
    sup: m('#b8bdc5', 0.45, 0.2),
    dark: m('#2b2e34', 0.7, 0.2),
    accent: m('#c2375b', 0.45, 0.15),
    turret: m('#4d5159', 0.5, 0.45),
    barrel: m('#a2a7af', 0.35, 0.6),
    funnel: m('#33363c', 0.75, 0.2),
    line: m('#9e2a47', 0.5, 0.1),
  };
}

// Baut ein Schiff, Mitte im Ursprung, Bug zeigt nach +x. Positionen aus den 2D-Zeichnungen übernommen.
function buildShip3D(f) {
  const R = shared3D();
  const len = FLEET[f].len;
  const M = shipMaterials();
  const body = new THREE.Group();
  const X = x2 => x2 / 100 - len / 2;              // 2D-Koordinate -> 3D
  const mesh = (geo, mat, x, y, z) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    body.add(o);
    return o;
  };
  const cyl = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  let y0;

  if (f === 4) {
    // U-Boot: liegt tief im Wasser
    const L = len - 0.2, W = 0.42;
    mesh(extrude(subShape(L, W), 0.08, 0.07), M.hull, 0, -0.11, 0);
    y0 = 0.04;
    mesh(box(0.42, 0.2, 0.16), M.sup, X(107), y0 + 0.1, 0);
    mesh(box(0.3, 0.025, 0.17), M.accent, X(107), y0 + 0.21, 0);
    mesh(cyl(0.012, 0.012, 0.2, 6), M.dark, X(122), y0 + 0.3, 0);
    mesh(box(0.09, 0.02, 0.36), M.dark, -L / 2 + 0.06, 0.02, 0);
    mesh(box(0.09, 0.16, 0.02), M.dark, -L / 2 + 0.06, 0.06, 0);
  } else {
    const L = len - 0.14, W = 0.58;
    mesh(extrude(hullShape(L, W), 0.24, 0.05), M.hull, 0, -0.14, 0);
    mesh(extrude(hullShape(L + 0.03, W + 0.05), 0.03, 0), M.line, 0, -0.02, 0);   // Wasserlinie
    mesh(extrude(hullShape(L - 0.16, W - 0.14), 0.02, 0), M.deck, 0, 0.15, 0);
    y0 = 0.17;

    const turret = (x2, dir = 1) => {
      const x = X(x2);
      mesh(cyl(0.15, 0.16, 0.08, 16), M.turret, x, y0 + 0.04, 0);
      const dome = mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.turret, x, y0 + 0.08, 0);
      dome.scale.y = 0.55;
      for (const z of [-0.045, 0.045]) {
        const b = mesh(cyl(0.02, 0.022, 0.34, 8), M.barrel, x + dir * 0.22, y0 + 0.09, z);
        b.rotation.z = Math.PI / 2;
      }
    };
    const bridge = (x2, w2) => {
      const bl = w2 / 100, cx = X(x2) + bl / 2;
      mesh(box(bl, 0.24, 0.36), M.sup, cx, y0 + 0.12, 0);
      mesh(box(0.02, 0.06, 0.32), M.dark, cx + bl / 2, y0 + 0.17, 0);
      mesh(box(bl * 0.55, 0.12, 0.26), M.sup, cx - bl * 0.1, y0 + 0.3, 0);
      mesh(box(bl * 0.6, 0.025, 0.2), M.accent, cx - bl * 0.1, y0 + 0.37, 0);
    };
    const funnel = x2 => {
      const o = mesh(cyl(0.085, 0.11, 0.3, 14), M.funnel, X(x2), y0 + 0.15, 0);
      o.rotation.z = 0.15;
      const top = mesh(cyl(0.07, 0.07, 0.01, 12), M.dark, X(x2) - 0.02, y0 + 0.3, 0);
      top.rotation.z = 0.15;
    };
    const mast = x2 => {
      mesh(cyl(0.015, 0.02, 0.5, 6), M.dark, X(x2), y0 + 0.45, 0);
      mesh(box(0.02, 0.02, 0.24), M.dark, X(x2), y0 + 0.6, 0);
    };

    if (f === 0) {          // Schlachtschiff
      turret(125, -1); funnel(205); bridge(238, 72); mast(276); turret(352); turret(410);
    } else if (f === 1) {   // Kreuzer
      turret(100, -1); funnel(168); bridge(198, 64); mast(225); turret(318);
    } else if (f === 2) {   // Fregatte mit Hubschrauberdeck
      const pad = mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 28), M.sup, X(72), y0 + 0.005, 0);
      pad.rotation.x = Math.PI / 2;
      mesh(box(0.02, 0.006, 0.14), M.sup, X(72) - 0.05, y0 + 0.005, 0);
      mesh(box(0.02, 0.006, 0.14), M.sup, X(72) + 0.05, y0 + 0.005, 0);
      mesh(box(0.1, 0.006, 0.02), M.sup, X(72), y0 + 0.005, 0);
      bridge(128, 66); mast(160); turret(234);
    } else {                // Zerstörer mit Torpedorohren
      for (const z of [-0.08, 0.08]) {
        const t = mesh(cyl(0.035, 0.035, 0.44, 10), M.funnel, X(72), y0 + 0.05, z);
        t.rotation.z = Math.PI / 2;
      }
      funnel(118); bridge(142, 56); mast(170); turret(236);
    }
  }

  // weicher Schatten unter dem Schiff
  const shadow = new THREE.Mesh(R.geo.plane, new THREE.MeshBasicMaterial({
    map: R.glow, color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false,
  }));
  shadow.scale.set(len + 0.5, 1, 1.1);
  shadow.position.y = 0.006;
  shadow.renderOrder = 1;

  const group = new THREE.Group();
  group.add(shadow, body);
  const mats = Object.values(M);
  return { group, body, shadow, mats, M, orig: mats.map(m => m.color.clone()), len };
}

/* ---------- Ein Spielfeld in 3D ---------- */
class Board3D {
  /**
   * @param {HTMLElement} wrap  Bereich, in den die 3D-Fläche gehört (neben dem 2D-Feld)
   * @param {{onCell:Function, onHover:Function, radar?:boolean}} opts
   */
  constructor(wrap, opts) {
    const R = shared3D();
    this.opts = opts;
    this.host = document.createElement('div');
    this.host.className = 'board3d';
    wrap.appendChild(this.host);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.canvas = this.renderer.domElement;
    this.canvas.style.touchAction = 'pan-y';
    this.host.appendChild(this.canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 200);
    this.az = 0;
    this.azTarget = 0;
    this.elev = 1.15;
    this.dist = 17.5;
    this.shakeT = 0;
    this.lastInteract = 0;

    // Licht
    this.scene.add(new THREE.HemisphereLight(R.lin('#cfe3ec'), R.lin('#16181b'), 0.7));
    const sun = new THREE.DirectionalLight(R.lin('#fff1df'), 1.15);
    sun.position.set(-4, 9, 5);
    this.scene.add(sun, new THREE.AmbientLight(0xffffff, 0.12));
    this.flash = new THREE.PointLight(R.lin('#ffaa55'), 0, 7, 2);
    this.scene.add(this.flash);

    // Rahmen (Seekarte) mit Beschriftung
    const frame = new THREE.Mesh(new THREE.BoxGeometry(FRAME_SIZE, 0.5, FRAME_SIZE), new THREE.MeshStandardMaterial({ color: R.lin('#1d2024'), roughness: 0.85 }));
    // tief genug, damit es in Wellentälern nicht durchs Wasser schaut
    frame.position.set(FRAME_MID, -0.42, FRAME_MID);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(FRAME_SIZE, FRAME_SIZE), new THREE.MeshStandardMaterial({ map: R.labels, roughness: 0.9 }));
    top.rotation.x = -Math.PI / 2;
    top.position.set(FRAME_MID, -0.16, FRAME_MID);
    this.scene.add(frame, top);
    const rimMat = new THREE.MeshStandardMaterial({ color: R.lin('#3a3f47'), roughness: 0.6, metalness: 0.3 });
    for (const [w, d, x, z] of [[10.24, 0.12, 0, -5.06], [10.24, 0.12, 0, 5.06], [0.12, 10.24, -5.06, 0], [0.12, 10.24, 5.06, 0]]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), rimMat);
      rim.position.set(x, -0.06, z);
      this.scene.add(rim);
    }

    // Wasser
    this.cellData = new Uint8Array(SIZE * SIZE * 4);
    this.cellTex = new THREE.DataTexture(this.cellData, SIZE, SIZE, THREE.RGBAFormat);
    this.cellTex.needsUpdate = true;
    const wg = new THREE.PlaneGeometry(10, 10, 90, 90);
    wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, makeWaterMaterial(this.cellTex));
    this.scene.add(this.water);

    // Ebenen für Schiffe, Markierungen, Effekte
    this.ships = new Map();
    this.markers = new Array(SIZE * SIZE).fill(null);
    this.effects = [];
    this.sonarGroup = new THREE.Group();
    this.scene.add(this.sonarGroup);
    this.sonarKey = '';
    const lastGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.46, 0, -0.46), new THREE.Vector3(0.46, 0, -0.46),
      new THREE.Vector3(0.46, 0, 0.46), new THREE.Vector3(-0.46, 0, 0.46),
    ]);
    this.lastRing = new THREE.LineLoop(lastGeo, new THREE.LineBasicMaterial({ color: 0xf2efe9, transparent: true, opacity: 0.9 }));
    this.lastRing.visible = false;
    this.scene.add(this.lastRing);

    this.data = null;
    this.preview = null;
    this.hoverCell = -1;
    this.enabled = false;
    this.inView = true;
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(this.host);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => { this.inView = entries[entries.length - 1].isIntersecting; }).observe(this.host);
    }
    Board3D.all.push(this);
    Board3D.start();
  }

  setEnabled(on) {
    this.enabled = on;
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitCamera();
  }

  // Kleinsten Abstand suchen, bei dem alle Ecken des Bretts ins Bild passen
  fitCamera() {
    const cam = this.camera;
    const corners = [];
    for (const x of [FRAME.lo - 0.05, FRAME.hi + 0.05]) for (const z of [FRAME.lo - 0.05, FRAME.hi + 0.05]) for (const y of [-0.67, 0.06]) corners.push(new THREE.Vector3(x, y, z));
    const fits = d => {
      const ce = Math.cos(this.elev);
      cam.position.set(FRAME_MID, Math.sin(this.elev) * d, LOOK_Z + ce * d);
      cam.lookAt(FRAME_MID, 0, LOOK_Z);
      cam.updateMatrixWorld(true);
      return corners.every(c => {
        const p = c.clone().project(cam);
        return Math.abs(p.x) <= 0.97 && Math.abs(p.y) <= 0.95;
      });
    };
    let lo = 8, hi = 60;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid; else lo = mid;
    }
    this.dist = hi;
  }

  active() {
    return this.enabled && this.inView && this.host.offsetParent !== null && this.host.clientWidth > 0;
  }

  /* ----- Eingabe: Antippen, Maus-Vorschau, waagerecht wischen dreht die Kamera ----- */
  bindInput() {
    const cv = this.canvas;
    cv.addEventListener('pointerdown', e => {
      this.down = { x: e.clientX, y: e.clientY, id: e.pointerId, az: this.azTarget, drag: false };
    });
    cv.addEventListener('pointermove', e => {
      const d = this.down;
      if (d && e.pointerId === d.id) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.drag && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          d.drag = true;
          try { cv.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
        }
        if (d.drag) {
          this.azTarget = Math.max(-0.75, Math.min(0.75, d.az - dx * 0.008));
          this.lastInteract = performance.now();
        }
      }
      if (e.pointerType === 'mouse' && !(d && d.drag)) this.setHover(this.pick(e));
    });
    cv.addEventListener('pointerup', e => {
      const d = this.down;
      this.down = null;
      if (!d || d.drag || e.pointerId !== d.id) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) return;
      const i = this.pick(e);
      if (i >= 0) this.opts.onCell(i, { pointerType: e.pointerType });
    });
    cv.addEventListener('pointercancel', () => { this.down = null; });
    cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') this.setHover(-1); });
  }

  setHover(i) {
    if (i === this.hoverCell) return;
    this.hoverCell = i;
    this.opts.onHover(i);
    this.writeTint();
  }

  pick(e) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.plane, p)) return -1;
    const c = Math.floor(p.x + 5), r2 = Math.floor(p.z + 5);
    return c >= 0 && c < SIZE && r2 >= 0 && r2 < SIZE ? idx(r2, c) : -1;
  }

  /* ----- Zustand aus dem Spiel übernehmen ----- */
  // d: { board, which, looks[], last, marks(Map), sonar[], phase, selected, clickable, radar, fresh }
  update(d) {
    this.data = d;
    this.canvas.style.cursor = d.clickable ? (d.which === 'enemy' ? 'crosshair' : 'pointer') : 'grab';
    this.water.material.uniforms.uRadar.value = d.radar ? 1 : 0;
    this.writeTint();
    this.syncShips(d);
    this.syncMarkers(d);
    this.syncSonar(d.sonar || []);
    if (d.last >= 0) {
      const { x, z } = cellPos(d.last);
      this.lastRing.position.set(x, 0.06, z);
      this.lastRing.visible = true;
    } else {
      this.lastRing.visible = false;
    }
  }

  setPreview(cells, ok) {
    this.preview = cells ? { cells, ok } : null;
    this.writeTint();
  }

  writeTint() {
    const d = this.data;
    const data = this.cellData;
    data.fill(0);
    const set = (i, rgb, a) => {
      const k = i * 4;
      data[k] = rgb[0]; data[k + 1] = rgb[1]; data[k + 2] = rgb[2]; data[k + 3] = a;
    };
    const WINE = [194, 55, 91], GREEN = [79, 157, 117];
    if (d) {
      if (d.clickable && this.hoverCell >= 0 && d.board.shots[this.hoverCell] === NONE) set(this.hoverCell, WINE, 90);
      d.marks.forEach((cls, i) => {
        if (cls === 'fix') set(i, GREEN, 170);
        else set(i, WINE, cls.includes('sure') ? 200 : 120);
      });
    }
    if (this.preview) this.preview.cells.forEach(i => set(i, this.preview.ok ? GREEN : WINE, 170));
    this.cellTex.needsUpdate = true;
  }

  /* ----- Schiffe ----- */
  syncShips(d) {
    FLEET.forEach((_, f) => {
      const ship = d.board.ships[f];
      const look = d.looks[f];
      const key = look ? ship.cells.join(',') : null;
      let s = this.ships.get(f);
      if (s && s.key !== key) { this.removeShip(f); s = null; }
      if (!look) return;
      if (!s) {
        s = buildShip3D(f);
        s.key = key;
        s.look = 'afloat';
        s.sink = 0; s.sinkTarget = 0;
        s.drop = d.phase === 'setup' && this.data && this.enabledOnce ? 0 : 1;
        s.phase = Math.random() * 6;
        const c0 = ship.cells[0];
        s.cx = ship.horiz ? colOf(c0) + ship.len / 2 - 5 : colOf(c0) + 0.5 - 5;
        s.cz = ship.horiz ? rowOf(c0) + 0.5 - 5 : rowOf(c0) + ship.len / 2 - 5;
        s.group.position.set(s.cx, 0, s.cz);
        s.group.rotation.y = ship.horiz ? 0 : -Math.PI / 2;
        this.scene.add(s.group);
        this.ships.set(f, s);
        if (look === 'wreck') this.setWreck(s, d.fresh);
        else if (look === 'ghost') this.setGhost(s);
        s.look = look;
      } else if (s.look !== look) {
        if (look === 'wreck') this.setWreck(s, true);
        else if (look === 'ghost') this.setGhost(s);
        else this.resetLook(s);
        s.look = look;
      }
      s.picked = d.phase === 'setup' && f === d.selected;
    });
    this.enabledOnce = true;
  }

  removeShip(f) {
    const s = this.ships.get(f);
    if (!s) return;
    this.scene.remove(s.group);
    s.group.traverse(o => { if (o.geometry && o.geometry !== shared3D().geo.plane) o.geometry.dispose(); });
    s.mats.forEach(m => m.dispose());
    s.shadow.material.dispose();
    this.ships.delete(f);
  }

  setWreck(s, animate) {
    const wreckTint = new THREE.Color(0x3a0d18);
    s.mats.forEach((m, k) => { m.color.copy(s.orig[k]).multiplyScalar(0.3).lerp(wreckTint, 0.35); m.emissive.setRGB(0, 0, 0); });
    s.sinkTarget = 1;
    if (!animate || REDUCED) s.sink = 1;
  }

  setGhost(s) {
    s.mats.forEach(m => { m.transparent = true; m.opacity = 0.42; m.depthWrite = false; m.needsUpdate = true; });
    s.shadow.material.opacity = 0.2;
  }

  resetLook(s) {
    s.mats.forEach((m, k) => {
      m.color.copy(s.orig[k]);
      m.transparent = false; m.opacity = 1; m.depthWrite = true; m.needsUpdate = true;
    });
    s.shadow.material.opacity = 0.5;
    s.sink = 0; s.sinkTarget = 0;
  }

  /* ----- Markierungen pro Feld (Wasser, Kiste, Feuer, Wrack-Rauch) ----- */
  markerKind(board, i, which) {
    const s = board.shots[i];
    if (s === MISS) return board.found.has(i) ? 'crate' : 'miss';
    if (s === AUTO) return 'auto';
    if (s === HIT) return which === 'own' ? 'hitShip' : 'hitWater';
    if (s === SUNK) return 'sunk';
    return null;
  }

  syncMarkers(d) {
    for (let i = 0; i < SIZE * SIZE; i++) {
      const kind = this.markerKind(d.board, i, d.which);
      const cur = this.markers[i];
      if (cur && cur.kind === kind) continue;
      if (cur) this.disposeObject(cur.group);
      this.markers[i] = kind ? this.makeMarker(kind, i) : null;
    }
  }

  disposeObject(obj) {
    this.scene.remove(obj);
    obj.traverse(o => { if (o.material) o.material.dispose(); });
  }

  basic(hex, opacity, additive) {
    return new THREE.MeshBasicMaterial({
      color: shared3D().lin(hex), transparent: true, opacity, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide,
    });
  }

  sprite(map, hex, opacity, additive) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map, color: shared3D().lin(hex), transparent: true, opacity, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    return s;
  }

  makeMarker(kind, i) {
    const R = shared3D();
    const { x, z } = cellPos(i);
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const parts = {};
    const phase = (i * 0.37) % 3.2;

    if (kind === 'miss' || kind === 'crate' || kind === 'auto') {
      const dot = new THREE.Mesh(R.geo.disc, this.basic('#e6f1f5', kind === 'auto' ? 0.28 : 0.7));
      dot.scale.setScalar(kind === 'auto' ? 0.06 : 0.09);
      dot.position.y = 0.012;
      g.add(dot);
      if (kind !== 'auto') {
        const foam = new THREE.Mesh(R.geo.ring, this.basic('#dcecf2', 0.75));
        foam.scale.setScalar(0.2);
        foam.position.y = 0.014;
        const ripple = new THREE.Mesh(R.geo.ring, this.basic('#c8e4ee', 0.5));
        ripple.position.y = 0.012;
        g.add(foam, ripple);
        parts.ripple = ripple;
      }
      if (kind === 'crate') {
        const crate = new THREE.Group();
        const wood = new THREE.MeshStandardMaterial({ color: R.lin('#8a6130'), roughness: 0.8 });
        const band = new THREE.MeshStandardMaterial({ color: R.lin('#e0b25a'), roughness: 0.4, metalness: 0.5 });
        const b = new THREE.Mesh(R.geo.box, wood);
        b.scale.set(0.3, 0.22, 0.3);
        const b1 = new THREE.Mesh(R.geo.box, band);
        b1.scale.set(0.31, 0.04, 0.31);
        b1.position.y = 0.05;
        const b2 = new THREE.Mesh(R.geo.box, band);
        b2.scale.set(0.04, 0.23, 0.31);
        crate.add(b, b1, b2);
        crate.position.y = 0.06;
        g.add(crate);
        parts.crate = crate;
      }
    } else {
      // Feuer und Rauch (auf dem Schiff, auf dem Wasser oder über dem Wrack)
      const base = kind === 'hitShip' ? 0.24 : kind === 'sunk' ? 0.1 : 0.06;
      if (kind === 'hitWater') {
        const debris = new THREE.Mesh(R.geo.disc, this.basic('#3a1520', 0.6));
        debris.scale.setScalar(0.34);
        debris.position.y = 0.01;
        g.add(debris);
      }
      const big = kind !== 'sunk';
      parts.flames = [];
      const flameCols = big ? ['#ff7a2e', '#ffb347', '#fff0b0'] : ['#c2375b', '#ff8a3d'];
      flameCols.forEach((hex, k) => {
        const fl = this.sprite(R.glow, hex, big ? 0.95 : 0.7, true);
        fl.userData.base = (big ? 0.42 : 0.3) * (1 - k * 0.22);
        fl.position.y = base + 0.05 + k * 0.05;
        g.add(fl);
        parts.flames.push(fl);
      });
      parts.smoke = [];
      for (let k = 0; k < (big ? 4 : 3); k++) {
        const sm = this.sprite(R.smoke, big ? '#4a4a50' : '#3a3a40', 0, false);
        sm.userData.offset = k / (big ? 4 : 3);
        g.add(sm);
        parts.smoke.push(sm);
      }
      parts.base = base;
      parts.big = big;
    }
    this.scene.add(g);
    return { kind, group: g, parts, phase, x, z };
  }

  /* ----- Sonar-Ergebnisse ----- */
  syncSonar(marks) {
    const key = marks.map(m => m.i + ':' + m.count).join('|');
    if (key === this.sonarKey) return;
    this.sonarKey = key;
    this.sonarGroup.children.slice().forEach(c => { this.sonarGroup.remove(c); if (c.material) c.material.dispose(); if (c.geometry) c.geometry.dispose(); });
    marks.forEach(m => {
      const r = rowOf(m.i), c = colOf(m.i);
      const x0 = Math.max(0, c - 1) - 5 + 0.04, x1 = Math.min(SIZE - 1, c + 1) + 1 - 5 - 0.04;
      const z0 = Math.max(0, r - 1) - 5 + 0.04, z1 = Math.min(SIZE - 1, r + 1) + 1 - 5 - 0.04;
      const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, 0.05, z));
      const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineDashedMaterial({ color: 0x96dce6, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: m.count ? 0.85 : 0.4 }));
      line.computeLineDistances();
      const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: numberTexture(m.count), transparent: true, depthTest: false }));
      const { x, z } = cellPos(m.i);
      badge.position.set(x, 0.55, z);
      badge.scale.setScalar(0.62);
      badge.renderOrder = 5;
      this.sonarGroup.add(line, badge);
    });
  }

  /* ----- Kurze Effekte (Schuss, Explosion, Fontäne …) ----- */
  effect(type, i, area) {
    const R = shared3D();
    const { x, z } = cellPos(i);
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.scene.add(g);
    const fx = { g, t: 0, dur: 0.9, step: null };

    if (type === 'incoming') {
      const shell = new THREE.Mesh(R.geo.sphere, new THREE.MeshBasicMaterial({ color: 0xf2efe9 }));
      shell.scale.setScalar(0.07);
      const trail = this.sprite(R.glow, '#ffd9a0', 0.9, true);
      trail.scale.setScalar(0.5);
      g.add(shell, trail);
      fx.dur = Math.max(0.12, T.incoming / 1000);
      fx.step = p => {
        const q = p * p;
        const pos = new THREE.Vector3(1.4 * (1 - q), 6.5 * (1 - q) + 0.05, 2.6 * (1 - q));
        shell.position.copy(pos);
        trail.position.copy(pos).add(new THREE.Vector3(0.12, 0.4, 0.2).multiplyScalar(1 - q));
      };
    } else if (type === 'aim' || type === 'launch') {
      const ring = new THREE.Mesh(R.geo.ring, this.basic('#e0466e', 0, false));
      ring.position.y = 0.07;
      const barA = new THREE.Mesh(R.geo.box, ring.material);
      const barB = new THREE.Mesh(R.geo.box, ring.material);
      barA.scale.set(1.3, 0.01, 0.04);
      barB.scale.set(0.04, 0.01, 1.3);
      barA.position.y = barB.position.y = 0.07;
      g.add(ring, barA, barB);
      fx.dur = 0.5;
      fx.step = p => {
        ring.scale.setScalar(0.55 + 0.6 * (1 - ease(Math.min(1, p * 1.6))));
        ring.material.opacity = Math.min(1, p * 3) * (p > 0.85 ? (1 - p) / 0.15 : 1);
        barA.scale.x = barB.scale.z = 1.3 * Math.min(1, p * 2);
      };
    } else if (type === 'splash') {
      const col = new THREE.Mesh(R.geo.column, this.basic('#dcecf4', 0.85));
      col.scale.set(0.17, 0.01, 0.17);
      const r1 = new THREE.Mesh(R.geo.ring, this.basic('#c8e4f0', 0.8));
      const r2 = new THREE.Mesh(R.geo.ring, this.basic('#c8e4f0', 0.6));
      r1.position.y = r2.position.y = 0.03;
      g.add(col, r1, r2);
      const drops = [];
      for (let k = 0; k < 9; k++) {
        const dp = new THREE.Mesh(R.geo.sphere, this.basic('#eaf4f8', 0.9));
        dp.scale.setScalar(0.035 + Math.random() * 0.025);
        const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 0.8;
        dp.userData.v = new THREE.Vector3(Math.cos(a) * sp, 2.6 + Math.random() * 1.4, Math.sin(a) * sp);
        g.add(dp);
        drops.push(dp);
      }
      fx.dur = 1.0;
      fx.step = (p, dt) => {
        const h = Math.sin(Math.min(1, p * 1.4) * Math.PI);
        col.scale.set(0.17 + p * 0.12, 1.5 * h + 0.01, 0.17 + p * 0.12);
        col.material.opacity = 0.85 * (1 - p);
        r1.scale.setScalar(0.15 + p * 0.9);
        r1.material.opacity = 0.8 * (1 - p);
        const p2 = clamp01(p - 0.18);
        r2.scale.setScalar(0.1 + p2 * 1.1);
        r2.material.opacity = p > 0.18 ? 0.6 * (1 - p) : 0;
        drops.forEach(dp => {
          dp.userData.v.y -= 9 * dt;
          dp.position.addScaledVector(dp.userData.v, dt);
          dp.visible = dp.position.y > -0.05;
        });
      };
    } else if (type.startsWith('boom')) {
      const big = type.includes('big');
      const fire = this.sprite(R.glow, '#ff7a2e', 1, true);
      const core = this.sprite(R.glow, '#fff2c0', 1, true);
      const shock = new THREE.Mesh(R.geo.ring, this.basic('#ffb070', 0.9, true));
      shock.position.y = 0.05;
      g.add(fire, core, shock);
      const sparks = [];
      for (let k = 0; k < (big ? 14 : 10); k++) {
        const sp = this.sprite(R.glow, '#ffd98a', 1, true);
        sp.scale.setScalar(0.09);
        const a = Math.random() * Math.PI * 2, s = 1.2 + Math.random() * 1.6;
        sp.userData.v = new THREE.Vector3(Math.cos(a) * s, 1.5 + Math.random() * 2.2, Math.sin(a) * s);
        sp.position.y = 0.2;
        g.add(sp);
        sparks.push(sp);
      }
      const puffs = [];
      for (let k = 0; k < 3; k++) {
        const pf = this.sprite(R.smoke, '#3c3c42', 0, false);
        pf.position.set((Math.random() - 0.5) * 0.3, 0.3, (Math.random() - 0.5) * 0.3);
        g.add(pf);
        puffs.push(pf);
      }
      this.flash.position.set(x, 0.8, z);
      this.flash.intensity = big ? 5 : 3;
      fx.dur = big ? 1.2 : 0.9;
      fx.step = (p, dt) => {
        const s = (big ? 2.3 : 1.7) * ease(Math.min(1, p * 2.2));
        fire.scale.setScalar(0.3 + s);
        fire.position.y = 0.25 + p * 0.4;
        fire.material.opacity = Math.max(0, 1 - p * 1.6);
        core.scale.setScalar(0.2 + s * 0.45);
        core.position.y = 0.25 + p * 0.3;
        core.material.opacity = Math.max(0, 1 - p * 2.4);
        shock.scale.setScalar(0.2 + p * (big ? 2.4 : 1.8));
        shock.material.opacity = Math.max(0, 0.9 * (1 - p * 1.8));
        sparks.forEach(sp => {
          sp.userData.v.y -= 6 * dt;
          sp.position.addScaledVector(sp.userData.v, dt);
          sp.material.opacity = Math.max(0, 1 - p * 1.4);
        });
        puffs.forEach((pf, k) => {
          const q = clamp01(p * 1.2 - k * 0.1);
          pf.position.y = 0.3 + q * 1.2;
          pf.scale.setScalar(0.4 + q * 1.1);
          pf.material.opacity = 0.55 * Math.sin(q * Math.PI);
        });
        this.flash.intensity = Math.max(0, (big ? 5 : 3) * (1 - p * 2.2));
      };
    } else if (type === 'wake') {
      const foam = this.sprite(R.smoke, '#e8f3f7', 0.8, false);
      const body = new THREE.Mesh(R.geo.sphere, new THREE.MeshStandardMaterial({ color: R.lin('#2c3036'), roughness: 0.4, metalness: 0.6 }));
      body.scale.set(0.2, 0.05, 0.05);
      body.position.y = 0.03;
      g.add(foam, body);
      fx.dur = 0.8;
      fx.step = p => {
        foam.scale.setScalar(0.35 + p * 0.5);
        foam.position.y = 0.05;
        foam.material.opacity = 0.8 * (1 - p);
        body.visible = p < 0.15;
      };
    } else if (type === 'ping') {
      const rings = [0, 0.3].map(delay => {
        const r = new THREE.Mesh(R.geo.ring, this.basic('#96dce6', 0, true));
        r.position.y = 0.06;
        r.userData.delay = delay;
        g.add(r);
        return r;
      });
      fx.dur = 1.4;
      fx.step = p => rings.forEach(r => {
        const q = clamp01((p * 1.4 - r.userData.delay) / 1.1);
        r.scale.setScalar(0.2 + q * 1.7);
        r.material.opacity = q > 0 ? 0.9 * (1 - q) : 0;
      });
    } else if (type === 'fixfx') {
      const ring = new THREE.Mesh(R.geo.ring, this.basic('#4f9d75', 0.9, true));
      ring.position.y = 0.2;
      g.add(ring);
      const sparks = [];
      for (let k = 0; k < 8; k++) {
        const sp = this.sprite(R.glow, '#8be0b0', 1, true);
        sp.scale.setScalar(0.12);
        sp.position.set((Math.random() - 0.5) * 0.5, 0.2, (Math.random() - 0.5) * 0.5);
        sp.userData.v = 0.6 + Math.random() * 0.8;
        g.add(sp);
        sparks.push(sp);
      }
      fx.dur = 1.1;
      fx.step = (p, dt) => {
        ring.scale.setScalar(0.2 + p * 0.7);
        ring.material.opacity = 0.9 * (1 - p);
        sparks.forEach(sp => { sp.position.y += sp.userData.v * dt; sp.material.opacity = 1 - p; });
      };
    } else if (type === 'cratepop') {
      const crate = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: R.lin('#a7773c'), roughness: 0.7, transparent: true });
      const band = new THREE.MeshStandardMaterial({ color: R.lin('#f0c060'), roughness: 0.4, metalness: 0.5, transparent: true });
      const b = new THREE.Mesh(R.geo.box, wood);
      b.scale.set(0.36, 0.28, 0.36);
      const b1 = new THREE.Mesh(R.geo.box, band);
      b1.scale.set(0.37, 0.05, 0.37);
      const glowS = this.sprite(R.glow, '#ffd27a', 0.8, true);
      glowS.scale.setScalar(0.9);
      crate.add(b, b1, glowS);
      g.add(crate);
      fx.dur = 1.4;
      fx.step = p => {
        crate.position.y = 0.1 + ease(Math.min(1, p * 1.3)) * 1.3;
        crate.rotation.y = p * 4;
        const o = p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1;
        wood.opacity = band.opacity = o;
        glowS.material.opacity = 0.8 * o;
      };
    } else {
      fx.dur = 0;
    }
    this.effects.push(fx);
  }

  shake() {
    if (!REDUCED) this.shakeT = 0.45;
  }

  /* ----- Ein Bild zeichnen ----- */
  frame(t, dt) {
    const wt = REDUCED ? 0 : t;
    this.water.material.uniforms.uTime.value = wt;

    // Kamera: dreht nach einer Weile ohne Wischen langsam zurück
    if (!this.down && performance.now() - this.lastInteract > 3500) this.azTarget *= Math.max(0, 1 - dt * 1.2);
    this.az += (this.azTarget - this.az) * Math.min(1, dt * 7);
    const ce = Math.cos(this.elev);
    const cam = this.camera;
    cam.position.set(FRAME_MID + Math.sin(this.az) * ce * this.dist, Math.sin(this.elev) * this.dist, LOOK_Z + Math.cos(this.az) * ce * this.dist);
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const k = this.shakeT * 0.35;
      cam.position.x += (Math.random() - 0.5) * k;
      cam.position.y += (Math.random() - 0.5) * k;
    }
    cam.lookAt(FRAME_MID, 0, LOOK_Z);

    // Schiffe schaukeln, sinken, erscheinen
    this.ships.forEach(s => {
      const w = waveAt(s.cx, s.cz, wt);
      if (s.sink < s.sinkTarget) s.sink = Math.min(s.sinkTarget, s.sink + dt / 1.4);
      const sk = ease(s.sink);
      if (s.drop < 1) s.drop = Math.min(1, s.drop + dt / 0.35);
      const dp = 1 - ease(s.drop);
      s.group.position.y = w.h * 0.9 - 0.2 * sk + dp * 0.6;
      s.group.scale.setScalar(1 + dp * 0.15);
      s.body.rotation.x = Math.sin(wt * 1.3 + s.phase) * 0.035 * (1 - sk) + sk * 0.32;
      s.body.rotation.z = Math.sin(wt * 0.9 + s.phase * 1.7) * 0.015 + sk * 0.07;
      s.shadow.material.opacity = (s.look === 'ghost' ? 0.2 : 0.5) * (1 - sk * 0.6);
      s.M.hull.emissive.copy(s.M.accent.color).multiplyScalar(s.picked ? 0.22 + 0.12 * Math.sin(t * 5) : 0);
    });

    // Markierungen: schwimmen mit, Feuer flackert, Rauch steigt
    for (const m of this.markers) {
      if (!m) continue;
      const w = waveAt(m.x, m.z, wt);
      const p = m.parts;
      if (m.kind === 'miss' || m.kind === 'crate' || m.kind === 'auto') {
        m.group.position.y = w.h;
        if (p.ripple) {
          const q = REDUCED ? 0.5 : ((t + m.phase) % 3.2) / 3.2;
          p.ripple.scale.setScalar(0.2 + q * 0.4);
          p.ripple.material.opacity = 0.5 * (1 - q);
        }
        if (p.crate) {
          p.crate.rotation.y = wt * 0.4 + m.phase;
          p.crate.rotation.z = w.dx * 2;
        }
      } else {
        m.group.position.y = m.kind === 'hitShip' ? w.h * 0.9 : w.h;
        p.flames.forEach((fl, k) => {
          const n = REDUCED ? 1 : 0.85 + 0.25 * Math.sin(t * (9 + k * 3) + m.phase * 5) * Math.sin(t * (5.3 + k) + k);
          fl.scale.set(fl.userData.base * n, fl.userData.base * n * 1.25, 1);
        });
        p.smoke.forEach(sm => {
          const q = REDUCED ? 0.3 : ((t / (p.big ? 2.6 : 3.8) + sm.userData.offset + m.phase) % 1);
          sm.position.set(q * 0.25, p.base + 0.1 + q * (p.big ? 1.5 : 1.0), -q * 0.1);
          sm.scale.setScalar((p.big ? 0.3 : 0.22) + q * (p.big ? 0.9 : 0.6));
          sm.material.opacity = (p.big ? 0.6 : 0.4) * Math.sin(q * Math.PI);
        });
      }
    }

    // Effekte abspielen und danach aufräumen
    this.effects = this.effects.filter(fx => {
      fx.t += dt;
      const p = fx.dur ? Math.min(1, fx.t / fx.dur) : 1;
      if (fx.step) fx.step(p, dt);
      if (p >= 1) {
        this.disposeObject(fx.g);
        return false;
      }
      return true;
    });
    if (this.flash.intensity > 0 && !this.effects.length) this.flash.intensity = 0;

    this.renderer.render(this.scene, this.camera);
  }
}

Board3D.all = [];
Board3D.running = false;
Board3D.start = function () {
  if (Board3D.running) return;
  Board3D.running = true;
  let last = performance.now();
  const tick = now => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.visibilityState === 'visible') {
      Board3D.all.forEach(b => { if (b.active()) b.frame(now / 1000, dt); });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

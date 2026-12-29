// Ahmedabad Off-Road 4x4 — mobile-first 3D off-road driving game
// Vanilla JS + Three.js (ES module via CDN importmap). No build step.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ============================================================
   Helpers / constants
============================================================ */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const WORLD = 250; // playable half-size (metres)

// Deterministic random so the city looks the same on every load
let seed = 1234567;
function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
function randRange(a, b) { return a + rand() * (b - a); }

/* ============================================================
   Map layout (top-down, metres)
   River runs north-south at x = 0.  -z = north, +z = south.
============================================================ */
const MUD_PITS = [
  { x: -8,  z: -95,  r: 15 },
  { x: 10,  z: -25,  r: 13 },
  { x: -6,  z: 45,   r: 16 },
  { x: 8,   z: 165,  r: 14 },
  { x: 120, z: 120,  r: 17 }, // Bopal mud
  { x: 155, z: 85,   r: 13 }, // Bopal mud
];
const BOPAL = { x1: 62, x2: 185, z1: 48, z2: 185 };
const HILLS = [
  { x: 95,  z: 80,  r: 34, h: 5.5 },
  { x: 140, z: 140, r: 40, h: 7.5 },
  { x: 165, z: 70,  r: 28, h: 4.5 },
  { x: 85,  z: 155, r: 30, h: 5.0 },
  { x: 125, z: 105, r: 22, h: 3.2 },
];
const CONNECTOR_Z = [120, -140]; // east-west roads bridging the river

function onConnector(x, z) {
  return CONNECTOR_Z.some((cz) => Math.abs(z - cz) < 9 && Math.abs(x) < 198);
}
function onRoad(x, z) {
  if (onConnector(x, z)) return true;
  if (Math.abs(Math.abs(x) - 30) < 7 && Math.abs(z) < 205) return true;      // Riverfront promenades
  if (Math.abs(x + 120) < 11 && Math.abs(z) < 205) return true;               // SG Highway
  if (Math.abs(Math.abs(x) - 192) < 9 && Math.abs(z) < 201) return true;      // SP Ring Road (E/W)
  if (Math.abs(Math.abs(z) - 192) < 9 && Math.abs(x) < 201) return true;      // SP Ring Road (N/S)
  return false;
}
function mudAt(x, z) {
  for (const m of MUD_PITS) {
    const dx = x - m.x, dz = z - m.z;
    if (dx * dx + dz * dz < m.r * m.r) return m;
  }
  return null;
}
function inBopal(x, z) { return x > BOPAL.x1 && x < BOPAL.x2 && z > BOPAL.z1 && z < BOPAL.z2; }

function surfaceAt(x, z) {
  if (mudAt(x, z) && !onRoad(x, z)) return 'mud';
  if (onRoad(x, z)) return 'asphalt';
  if (Math.abs(x) < 23) return 'sand';          // dry Sabarmati riverbed
  if (inBopal(x, z)) return 'dirt';             // Bopal off-road
  return 'grass';
}
const SURFACE_INFO = {
  asphalt: { label: 'Asphalt',        grip: 1.00, drag: 0.25, accel: 1.00, maxSpeed: 42 },
  sand:    { label: 'Riverbed Sand',  grip: 0.62, drag: 0.85, accel: 0.78, maxSpeed: 27 },
  dirt:    { label: 'Bopal Dirt',     grip: 0.70, drag: 0.70, accel: 0.85, maxSpeed: 30 },
  grass:   { label: 'Grass / Kachcha',grip: 0.66, drag: 0.95, accel: 0.75, maxSpeed: 26 },
  mud:     { label: 'Mud Pit!',       grip: 0.42, drag: 3.40, accel: 0.42, maxSpeed: 11 },
};

function terrainHeight(x, z) {
  let h = 0;
  // Sabarmati riverbed channel (flat bridge deck on connector roads)
  if (!onConnector(x, z)) {
    const t = smoothstep(15, 27, Math.abs(x)); // 0 in riverbed -> 1 on banks
    h += -1.5 * (1 - t);
  }
  // Bopal dirt hills
  if (inBopal(x, z) && !onRoad(x, z)) {
    for (const hill of HILLS) {
      const dx = x - hill.x, dz = z - hill.z;
      const d2 = (dx * dx + dz * dz) / (hill.r * hill.r);
      if (d2 < 4) h += hill.h * Math.exp(-d2 * 1.6);
    }
    h += Math.sin(x * 0.16) * Math.cos(z * 0.14) * 0.35; // bumps
  }
  // Gentle undulation in the riverbed
  if (Math.abs(x) < 22 && !onConnector(x, z)) h += Math.sin(z * 0.11) * 0.18;
  return h;
}

/* ============================================================
   Renderer / scene
============================================================ */
const canvas = $('gameCanvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // HDR filmic tone mapping
renderer.toneMappingExposure = 1.1; // adjusted per lighting preset (1.15 / 1.05 / 0.85)
renderer.shadowMap.enabled = false; // blob shadows only -> mobile 60 FPS

const scene = new THREE.Scene();
const SKY_DAY = new THREE.Color(0x87bfe8);
const SKY_RAIN = new THREE.Color(0x5a6b7a);
scene.background = SKY_DAY.clone();
scene.fog = new THREE.Fog(SKY_DAY.clone(), 90, 340);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 700);
camera.position.set(30, 8, 30);

const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x8a7a55, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d8, 1.9);
sun.position.set(120, 180, 60);
scene.add(sun);

/* ============================================================
   Canvas textures (roads, signs, buildings) — no image files
============================================================ */
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
/* Procedural asphalt PBR maps: colour + normal (from height) + roughness.
   One 512px tile repeats along each road; cracks, worn lane paint, dark tyre
   marks and low-roughness wet patches are baked in, all drawn wrap-around so
   the tile seams are invisible. Road decals (below) break up the repetition. */
function asphaltMaps() {
  const S = 512;
  let seed = 987654321;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')]; };
  const [colorC, color] = mk();
  const [roughC, rough] = mk();
  const [heightC, height] = mk();
  // Draw a feature at all 9 wrap offsets so edges tile seamlessly
  const wrapped = (g, fn) => {
    for (const dy of [-S, 0, S]) for (const dx of [-S, 0, S]) {
      g.save(); g.translate(dx, dy); fn(); g.restore();
    }
  };
  // Shared feature layout so colour / roughness / height agree
  const wetPatches = Array.from({ length: 7 }, () => ({
    x: rnd() * S, y: rnd() * S, rx: 50 + rnd() * 100, ry: 30 + rnd() * 75, rot: rnd() * Math.PI,
  }));
  const repairPatches = Array.from({ length: 4 }, () => ({
    x: rnd() * S, y: rnd() * S, w: 70 + rnd() * 130, h: 45 + rnd() * 90, rot: (rnd() - 0.5) * 0.5,
  }));
  const cracks = Array.from({ length: 9 }, () => {
    let x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI * 2;
    const pts = [[x, y]];
    const steps = 7 + Math.floor(rnd() * 8);
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 1.1;
      x += Math.cos(a) * (22 + rnd() * 38);
      y += Math.sin(a) * (22 + rnd() * 38);
      pts.push([x, y]);
    }
    return pts;
  });

  // Bases: asphalt grey / rough (0.91) / mid height
  color.fillStyle = '#34383e'; color.fillRect(0, 0, S, S);
  rough.fillStyle = 'rgb(232,232,232)'; rough.fillRect(0, 0, S, S);
  height.fillStyle = 'rgb(128,128,128)'; height.fillRect(0, 0, S, S);

  // Large tonal variation (faded / freshly laid areas)
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, r = 60 + rnd() * 150;
    const dark = rnd() > 0.5;
    wrapped(color, () => {
      const grad = color.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, dark ? 'rgba(18,20,24,0.20)' : 'rgba(150,155,160,0.13)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      color.fillStyle = grad;
      color.beginPath(); color.arc(x, y, r, 0, 7); color.fill();
    });
  }
  // Aggregate stones: colour speckle + height bumps (this drives the normal map)
  for (let i = 0; i < 9500; i++) {
    const x = rnd() * S, y = rnd() * S, sz = 1 + rnd() * 2.4, v = rnd();
    color.fillStyle = v > 0.55 ? 'rgba(185,190,196,0.20)' : 'rgba(8,9,11,0.26)';
    color.fillRect(x, y, sz, sz);
    const hv = 96 + Math.floor(rnd() * 72);
    height.fillStyle = `rgb(${hv},${hv},${hv})`;
    height.fillRect(x, y, sz, sz);
    if (y < 3) { color.fillRect(x, y + S, sz, sz); height.fillRect(x, y + S, sz, sz); }
    if (y > S - 3) { color.fillRect(x, y - S, sz, sz); height.fillRect(x, y - S, sz, sz); }
  }
  // Dark tyre marks along both wheel tracks (+ smoother rubber in roughness)
  for (const cx of [S * 0.30, S * 0.70]) {
    for (let i = 0; i < 300; i++) {
      const x = cx + (rnd() - 0.5) * 52, y = rnd() * S, len = 34 + rnd() * 140;
      color.strokeStyle = 'rgba(10,10,13,0.15)';
      color.lineWidth = 1 + rnd() * 2.6;
      wrapped(color, () => { color.beginPath(); color.moveTo(x, y); color.lineTo(x + (rnd() - 0.5) * 4, y + len); color.stroke(); });
      rough.strokeStyle = 'rgba(168,168,168,0.22)';
      rough.lineWidth = 2 + rnd() * 3;
      wrapped(rough, () => { rough.beginPath(); rough.moveTo(x, y); rough.lineTo(x, y + len); rough.stroke(); });
    }
  }
  // Repair patches (darker rectangles of newer tar)
  for (const rp of repairPatches) {
    const drawPatch = (g, style) => wrapped(g, () => {
      g.save(); g.translate(rp.x, rp.y); g.rotate(rp.rot);
      g.fillStyle = style; g.fillRect(-rp.w / 2, -rp.h / 2, rp.w, rp.h);
      g.restore();
    });
    drawPatch(color, 'rgba(24,26,30,0.55)');
    drawPatch(rough, 'rgba(205,205,205,0.7)');
    drawPatch(height, 'rgba(112,112,112,0.8)');
  }
  // Worn lane paint: edge lines + centre dashes, eroded by speckle
  const paintRects = [
    { x: 14, y: 0, w: 9, h: S, c: 'rgba(238,240,242,0.82)' },
    { x: S - 23, y: 0, w: 9, h: S, c: 'rgba(238,240,242,0.82)' },
    { x: S / 2 - 6, y: 20, w: 12, h: 128, c: 'rgba(232,195,60,0.88)' },
    { x: S / 2 - 6, y: 276, w: 12, h: 128, c: 'rgba(232,195,60,0.88)' },
  ];
  for (const pr of paintRects) {
    color.fillStyle = pr.c; color.fillRect(pr.x, pr.y, pr.w, pr.h);
    rough.fillStyle = 'rgba(196,196,196,0.85)'; rough.fillRect(pr.x, pr.y, pr.w, pr.h);
    height.fillStyle = 'rgba(146,146,146,0.9)'; height.fillRect(pr.x, pr.y, pr.w, pr.h);
    for (let i = 0; i < 650; i++) { // wear: asphalt showing through the paint
      const x = pr.x + rnd() * pr.w, y = pr.y + rnd() * pr.h;
      color.fillStyle = rnd() > 0.5 ? 'rgba(52,56,62,0.85)' : 'rgba(30,33,38,0.85)';
      color.fillRect(x, y, 1 + rnd() * 2.6, 1 + rnd() * 2.6);
      height.fillStyle = 'rgba(122,122,122,0.9)';
      height.fillRect(x, y, 2, 2);
    }
  }
  // Cracks: dark groove in colour + height, rough edges, faint highlight lip
  for (const pts of cracks) {
    const trace = (g, style, width, ox = 0) => wrapped(g, () => {
      g.strokeStyle = style; g.lineWidth = width; g.lineJoin = 'round';
      g.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x + ox, y) : g.lineTo(x + ox, y)));
      g.stroke();
    });
    trace(color, 'rgba(255,255,255,0.07)', 3.4, 1.6);
    trace(color, 'rgba(8,8,10,0.88)', 2.1);
    trace(height, 'rgba(52,52,52,0.95)', 3.2);
    trace(rough, 'rgba(252,252,252,0.8)', 3.2);
  }
  // Wet patches: darker colour + very low roughness so lights reflect in them
  for (const wp of wetPatches) {
    const drawWet = (g, inner) => wrapped(g, () => {
      g.save(); g.translate(wp.x, wp.y); g.rotate(wp.rot); g.scale(1, wp.ry / wp.rx);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, wp.rx);
      grad.addColorStop(0, inner);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(0, 0, wp.rx, 0, 7); g.fill();
      g.restore();
    });
    drawWet(color, 'rgba(10,14,20,0.52)');
    drawWet(rough, 'rgba(36,36,36,0.96)'); // roughness ~0.14 in the patch
    drawWet(height, 'rgba(118,118,118,0.55)'); // water fills the pores
  }

  // Height -> tangent-space normal map (Sobel, wrap-around edges)
  const hd = height.getImageData(0, 0, S, S).data;
  const [normalC, normalCtx] = mk();
  const nd = normalCtx.createImageData(S, S);
  const strength = 2.4;
  const hAt = (x, y) => hd[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      nd.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nd.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      nd.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      nd.data[i + 3] = 255;
    }
  }
  normalCtx.putImageData(nd, 0, 0);

  const makeTex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: makeTex(colorC, true), normalMap: makeTex(normalC, false), roughnessMap: makeTex(roughC, false) };
}
const ASPHALT_MAPS = asphaltMaps();

/* Road decals: scattered patches / cracks / tyre scuffs / wet sheen laid over
   the tiled asphalt so the texture repetition is never obvious. */
let wetDecalMaterial = null;
function roadDecalTexture(kind) {
  return canvasTexture(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256);
    let seed = kind.length * 7919 + 12345;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    if (kind === 'wet') {
      for (let i = 0; i < 5; i++) {
        const x = 50 + rnd() * 156, y = 50 + rnd() * 156, r = 42 + rnd() * 72;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, 'rgba(8,13,19,0.62)');
        grad.addColorStop(1, 'rgba(8,13,19,0)');
        g.fillStyle = grad;
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
    } else if (kind === 'patch') {
      g.fillStyle = 'rgba(22,24,28,0.52)';
      g.beginPath();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2, r = 78 + rnd() * 42;
        const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r * 0.72;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.stroke();
    } else if (kind === 'crack') {
      for (let b = 0; b < 4; b++) {
        let x = 20 + rnd() * 60, y = rnd() * 256;
        g.strokeStyle = 'rgba(6,6,8,0.85)'; g.lineWidth = 2.4; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(x, y);
        for (let i = 0; i < 9; i++) { x += 18 + rnd() * 22; y += (rnd() - 0.5) * 56; g.lineTo(x, y); }
        g.stroke();
      }
    } else { // scuff: curved tyre marks
      for (let i = 0; i < 7; i++) {
        g.strokeStyle = 'rgba(10,10,12,0.34)';
        g.lineWidth = 5 + rnd() * 7;
        g.beginPath();
        g.arc(30 + rnd() * 60, 128 + (rnd() - 0.5) * 90, 95 + rnd() * 90,
          -0.7 + rnd() * 0.4, 0.35 + rnd() * 0.5);
        g.stroke();
      }
    }
  });
}
function signTexture(title, sub, bg = '#0b5d3b') {
  return canvasTexture(512, 192, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, 192);
    g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.strokeRect(10, 10, 492, 172);
    g.fillStyle = '#ffffff'; g.textAlign = 'center';
    g.font = 'bold 54px Arial, sans-serif';
    g.fillText(title, 256, 88);
    g.font = 'bold 44px Arial, sans-serif'; g.fillStyle = '#ffe082';
    g.fillText(sub, 256, 152);
  });
}
function buildingTexture(base) {
  return canvasTexture(128, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 128, 256);
    for (let y = 14; y < 240; y += 30) {
      for (let x = 12; x < 112; x += 28) {
        g.fillStyle = Math.random() > 0.35 ? '#bfe3f2' : '#5d7d8c';
        g.fillRect(x, y, 18, 20);
      }
    }
  });
}
function blobShadowTexture(alpha = 0.5) {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
    grad.addColorStop(0.55, `rgba(0,0,0,${alpha * 0.55})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  });
}

// Materials whose roughness changes when it rains (wet reflections)
const roadMaterials = [];
let terrainMaterial = null;
let puddleMaterial = null;
const MAT = {
  asphalt: new THREE.MeshStandardMaterial({
    ...ASPHALT_MAPS, normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 1.0, metalness: 0.0, envMapIntensity: 0.55,
  }),
  promenade: new THREE.MeshStandardMaterial({
    ...ASPHALT_MAPS, color: 0xa8a8a8, normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1.0, metalness: 0.0, envMapIntensity: 0.45,
  }),
  water: new THREE.MeshStandardMaterial({
    color: 0x2e7fb8, roughness: 0.15, metalness: 0.1, envMapIntensity: 1.5,
    transparent: true, opacity: 0.85,
  }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x6d4c2f, roughness: 0.95, envMapIntensity: 0.35 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.95, envMapIntensity: 0.35 }),
  leaf2: new THREE.MeshStandardMaterial({ color: 0x43a047, roughness: 0.95, envMapIntensity: 0.35 }),
  pole: new THREE.MeshStandardMaterial({ color: 0x546e7a, roughness: 0.45, metalness: 0.7, envMapIntensity: 0.9 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.6, envMapIntensity: 0.5 }),
};
roadMaterials.push(MAT.promenade);
const colliders = []; // {x,z,r} simple circle colliders (buildings, trees, poles)

/* ============================================================
   Terrain (one displaced plane, vertex colours = surfaces)
============================================================ */
function buildTerrain() {
  const size = WORLD * 2 + 160;
  const seg = 150;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x6fae4e), cGrass2 = new THREE.Color(0x5d9c42);
  const cSand = new THREE.Color(0xd9bd85), cDirt = new THREE.Color(0xa9743f);
  const cMud = new THREE.Color(0x4e3520), cBank = new THREE.Color(0xb7a06a);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    const s = surfaceAt(x, z);
    if (s === 'mud') tmp.copy(cMud);
    else if (s === 'sand') tmp.copy(cSand);
    else if (s === 'dirt') tmp.copy(cDirt).offsetHSL(0, 0, (Math.sin(x * 1.7 + z) * 0.03));
    else if (Math.abs(x) < 34) tmp.copy(cBank);
    else tmp.copy(((Math.floor(x / 18) + Math.floor(z / 18)) % 2 === 0) ? cGrass : cGrass2);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  terrainMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.4,
  });
  const ground = new THREE.Mesh(geo, terrainMaterial);
  scene.add(ground);

  // Sabarmati water strip in the middle of the dry riverbed
  const water = new THREE.Mesh(new THREE.PlaneGeometry(13, 410), MAT.water);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -1.18, 0);
  scene.add(water);
  // Reflective wet-mud puddles over each mud pit (shine in monsoon mode)
  puddleMaterial = new THREE.MeshStandardMaterial({
    color: 0x3a2a1a, roughness: 0.3, metalness: 0.05, envMapIntensity: 1.2,
    transparent: true, opacity: 0.82,
  });
  for (const m of MUD_PITS) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(m.r * 0.72, 24), puddleMaterial);
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(m.x, terrainHeight(m.x, m.z) + 0.09, m.z);
    scene.add(puddle);
  }
  return water;
}
const waterMesh = buildTerrain();

/* ============================================================
   Roads
============================================================ */
function addRoad(cx, cz, w, l, rotY = 0, mat = MAT.asphalt, y = 0.04) {
  let material = mat;
  if (mat.map) {
    // Square tiles (tile length = road width); per-road offset + slight scale
    // variation so no two roads repeat in sync. Narrow footpaths sample a
    // plain centre strip of the asphalt (no lane paint).
    const narrow = w < 6;
    const repeatY = narrow ? l / 3 : Math.max(1, Math.round(l / w)) * (0.92 + Math.random() * 0.16);
    const offsetY = Math.random();
    const maps = {};
    for (const key of ['map', 'normalMap', 'roughnessMap']) {
      if (!mat[key]) continue;
      const t = mat[key].clone();
      t.needsUpdate = true;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(narrow ? 0.18 : 1, repeatY);
      t.offset.set(narrow ? 0.41 : 0, offsetY);
      maps[key] = t;
    }
    material = new THREE.MeshStandardMaterial({
      ...maps,
      color: mat.color ? mat.color.clone() : 0xffffff,
      normalScale: mat.normalScale ? mat.normalScale.clone() : new THREE.Vector2(0.9, 0.9),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.55,
    });
    roadMaterials.push(material);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), material);
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = rotY;
  m.position.set(cx, y, cz);
  scene.add(m);
  return m;
}
function buildRoads() {
  // Riverfront promenades (asphalt) + footpath edge
  addRoad(-30, 0, 14, 410); addRoad(30, 0, 14, 410);
  addRoad(-38.5, 0, 3, 410, 0, MAT.promenade, 0.06);
  addRoad(38.5, 0, 3, 410, 0, MAT.promenade, 0.06);
  // SG Highway (wide, west)
  addRoad(-120, 0, 22, 410);
  // SP Ring Road loop
  addRoad(-192, 0, 18, 402); addRoad(192, 0, 18, 402);
  addRoad(0, -192, 18, 402, Math.PI / 2); addRoad(0, 192, 18, 402, Math.PI / 2);
  // East-west connectors (bridge decks over the river)
  for (const cz of CONNECTOR_Z) {
    addRoad(0, cz, 16, 396, Math.PI / 2, MAT.asphalt, 0.07);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(58, 1.6, 17),
      new THREE.MeshStandardMaterial({ color: 0x8d9299, roughness: 0.85, envMapIntensity: 0.45 })
    );
    deck.position.set(0, -0.85, cz);
    scene.add(deck);
    // guard rails on the bridge deck
    for (const side of [-8.2, 8.2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(58, 0.7, 0.35), MAT.white);
      rail.position.set(0, 0.45, cz + side);
      scene.add(rail);
    }
  }
  buildRoadDecals();
}
function buildRoadDecals() {
  const kinds = {
    wet: new THREE.MeshStandardMaterial({
      map: roadDecalTexture('wet'), transparent: true, opacity: 0.85,
      roughness: 0.12, metalness: 0.05, envMapIntensity: 1.5,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }),
    patch: new THREE.MeshStandardMaterial({
      map: roadDecalTexture('patch'), transparent: true, opacity: 0.9,
      roughness: 0.95, envMapIntensity: 0.4,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }),
    crack: new THREE.MeshStandardMaterial({
      map: roadDecalTexture('crack'), transparent: true, opacity: 0.95,
      roughness: 0.95, envMapIntensity: 0.4,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }),
    scuff: new THREE.MeshStandardMaterial({
      map: roadDecalTexture('scuff'), transparent: true, opacity: 0.9,
      roughness: 0.7, envMapIntensity: 0.6,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }),
  };
  wetDecalMaterial = kinds.wet;
  const kindNames = Object.keys(kinds);
  // [x1, z1, x2, z2, roadWidth] for every asphalt stretch
  const segments = [
    [-30, -200, -30, 200, 14], [30, -200, 30, 200, 14],
    [-120, -200, -120, 200, 22],
    [-192, -192, -192, 192, 18], [192, -192, 192, 192, 18],
    [-192, -192, 192, -192, 18], [-192, 192, 192, 192, 18],
    [-192, 120, 192, 120, 16], [-192, -140, 192, -140, 16],
  ];
  const geo = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < 120; i++) {
    const [x1, z1, x2, z2, w] = segments[Math.floor(rand() * segments.length)];
    const t = rand();
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const lateral = (rand() - 0.5) * Math.max(0, w - 5);
    const x = x1 + dx * t + (-dz / len) * lateral;
    const z = z1 + dz * t + (dx / len) * lateral;
    const kind = kindNames[Math.floor(rand() * kindNames.length)];
    const decal = new THREE.Mesh(geo, kinds[kind]);
    const size = 6 + rand() * 11;
    decal.scale.set(size, size * (0.65 + rand() * 0.6), 1);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = Math.atan2(dx, dz) + (rand() - 0.5) * (kind === 'wet' || kind === 'patch' ? 3.1 : 0.7);
    decal.position.set(x, 0.085, z);
    decal.renderOrder = 2;
    scene.add(decal);
  }
  // Macro variation overlay: one long, non-repeating blotch strip per road
  // segment laid over the tile, so even top-down the repetition disappears.
  const macroTex = canvasTexture(256, 1024, (g) => {
    g.clearRect(0, 0, 256, 1024);
    let seed = 424242;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 90; i++) {
      const x = rnd() * 256, y = rnd() * 1024, r = 40 + rnd() * 130;
      const dark = rnd() > 0.45;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, dark ? 'rgba(8,10,13,0.20)' : 'rgba(168,174,180,0.13)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  });
  const macroMat = new THREE.MeshStandardMaterial({
    map: macroTex, transparent: true, roughness: 0.9, envMapIntensity: 0.4,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  for (const [x1, z1, x2, z2, w] of segments) {
    const dx = x2 - x1, dz = z2 - z1;
    const strip = new THREE.Mesh(geo, macroMat);
    strip.scale.set(w, Math.hypot(dx, dz), 1);
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = Math.atan2(dx, dz);
    strip.position.set((x1 + x2) / 2, 0.08, (z1 + z2) / 2);
    strip.renderOrder = 1;
    scene.add(strip);
  }
}
buildRoads();

/* ============================================================
   Atal Bridge — colourful low-poly truss landmark (z = -60)
============================================================ */
function buildAtalBridge() {
  const g = new THREE.Group();
  const deckY = 6.5, span = 96, z = -60;
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(span, 0.8, 7),
    new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.7, envMapIntensity: 0.55 })
  );
  deck.position.set(0, deckY, z);
  g.add(deck);
  const colours = [0xe53935, 0xfb8c00, 0xfdd835, 0x43a047, 0x1e88e5, 0x8e24aa, 0xec407a];
  const trussMat = colours.map((c) => new THREE.MeshStandardMaterial({
    color: c, roughness: 0.35, metalness: 0.55, envMapIntensity: 1.1,
  }));
  // Triangular truss on both sides
  for (const side of [-3.4, 3.4]) {
    for (let i = 0; i < 16; i++) {
      const x = -span / 2 + 3 + i * 6;
      const up = i % 2 === 0;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 8.6, 6), trussMat[i % colours.length]);
      beam.position.set(x, deckY + 2.6, z + side);
      beam.rotation.z = up ? 0.72 : -0.72;
      g.add(beam);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.4, 6), trussMat[(i + 3) % colours.length]);
      post.position.set(x - 3, deckY + 2.7, z + side);
      g.add(post);
    }
    const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, span, 6), trussMat[4]);
    topRail.rotation.z = Math.PI / 2;
    topRail.position.set(0, deckY + 5.4, z + side);
    g.add(topRail);
  }
  // Piers in the riverbed + approach ramps
  for (const px of [-28, 0, 28]) {
    const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, deckY + 1.6, 8),
      new THREE.MeshStandardMaterial({ color: 0xb0a696, roughness: 0.9, envMapIntensity: 0.4 }));
    pier.position.set(px, deckY / 2 - 0.8, z);
    g.add(pier);
    colliders.push({ x: px, z, r: 2.4 });
  }
  for (const side of [-1, 1]) {
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(26, 0.7, 7),
      new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.7, envMapIntensity: 0.55 }));
    ramp.position.set(side * (span / 2 + 11), deckY / 2, z);
    ramp.rotation.z = side * -0.24;
    g.add(ramp);
  }
  scene.add(g);
}
buildAtalBridge();

/* ============================================================
   Buildings, trees, streetlights, signboards
============================================================ */
function buildCity() {
  const bases = ['#e8dcc8', '#d9c7a7', '#cfd8dc', '#f3e5c3', '#e6c9b8', '#c8d6c5'];
  const mats = bases.map((b) => new THREE.MeshStandardMaterial({
    map: buildingTexture(b), roughness: 0.85, metalness: 0.0, envMapIntensity: 0.5,
  }));
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a6d4f, roughness: 0.95, envMapIntensity: 0.35 });
  let placed = 0, guard = 0;
  while (placed < 85 && guard++ < 900) {
    const x = randRange(-205, 205), z = randRange(-205, 205);
    if (Math.abs(x) < 52) continue;                 // keep riverfront open
    if (onRoad(x, z) || inBopal(x, z)) continue;
    if (Math.abs(x + 120) < 26) continue;           // SG Highway corridor
    const w = randRange(12, 24), d = randRange(12, 24), h = randRange(10, 42);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats[placed % mats.length]);
    b.position.set(x, h / 2, z);
    b.rotation.y = (placed % 4) * Math.PI / 2;
    scene.add(b);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.8, d + 0.6), roofMat);
    roof.position.set(x, h + 0.4, z);
    roof.rotation.y = b.rotation.y;
    scene.add(roof);
    colliders.push({ x, z, r: Math.max(w, d) * 0.62 });
    placed++;
  }
}
function addTree(x, z, s = 1) {
  const y = terrainHeight(x, z);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * s, 0.32 * s, 2.2 * s, 6), MAT.trunk);
  trunk.position.set(x, y + 1.1 * s, z);
  scene.add(trunk);
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.9 * s, 0), rand() > 0.5 ? MAT.leaf : MAT.leaf2);
  crown.position.set(x, y + 3.6 * s, z);
  scene.add(crown);
  colliders.push({ x, z, r: 0.7 });
}
function buildGreenery() {
  for (let z = -200; z <= 200; z += 16) {           // Riverfront trees
    addTree(-40.5, z + randRange(-3, 3), randRange(0.9, 1.3));
    addTree(40.5, z + randRange(-3, 3), randRange(0.9, 1.3));
  }
  for (let z = -200; z <= 200; z += 24) {           // SG Highway trees
    addTree(-134, z, randRange(0.9, 1.2));
    addTree(-106, z + 12, randRange(0.9, 1.2));
  }
  for (let i = 0; i < 70; i++) {                    // scattered
    const x = randRange(-215, 215), z = randRange(-215, 215);
    if (Math.abs(x) < 26 || onRoad(x, z) || mudAt(x, z)) continue;
    addTree(x, z, randRange(0.8, 1.5));
  }
  // Streetlights along the promenades
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff9c4, emissive: 0xfff2b0, emissiveIntensity: 0.7, roughness: 0.4 });
  for (let z = -196; z <= 196; z += 28) {
    for (const x of [-37.5, 37.5]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 6), MAT.pole);
      pole.position.set(x, 3, z);
      scene.add(pole);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), lampMat);
      lamp.position.set(x, 6.1, z);
      scene.add(lamp);
      colliders.push({ x, z, r: 0.45 });
    }
  }
}
function addSign(x, z, rotY, title, sub, bg) {
  const g = new THREE.Group();
  for (const dx of [-3.4, 3.4]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 5.6, 6), MAT.pole);
    post.position.set(dx, 2.8, 0);
    g.add(post);
  }
  const tex = signTexture(title, sub, bg);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(9.5, 3.5, 0.25),
    [MAT.pole, MAT.pole, MAT.pole, MAT.pole,
     new THREE.MeshBasicMaterial({ map: tex }),
     new THREE.MeshBasicMaterial({ map: tex })]
  );
  board.position.y = 6.4;
  g.add(board);
  g.position.set(x, terrainHeight(x, z), z);
  g.rotation.y = rotY;
  scene.add(g);
  colliders.push({ x, z, r: 1.0 });
}
function buildSigns() {
  addSign(42, -20, -Math.PI / 2, 'Riverfront', 'રિવરફ્રન્ટ');
  addSign(-42, 60, Math.PI / 2, 'Atal Bridge', 'અટલ બ્રિજ', '#6a1b9a');
  addSign(-104, -80, Math.PI / 2, 'SG Highway', 'એસ.જી. હાઇવે');
  addSign(-104, 150, Math.PI / 2, 'SG Highway', 'સરખેજ–ગાંધીનગર');
  addSign(60, -178, Math.PI, 'SP Ring Road', 'એસ.પી. રિંગ રોડ', '#1565c0');
  addSign(-60, 178, 0, 'SP Ring Road', 'એસ.પી. રિંગ રોડ', '#1565c0');
  addSign(56, 42, -Math.PI / 2, 'Bopal Off-Road', 'બોપલ ઑફ-રોડ', '#bf360c');
  addSign(42, 130, -Math.PI / 2, 'Sabarmati', 'સાબરમતી નદી');
}
buildCity();
buildGreenery();
buildSigns();

/* ============================================================
   The Amdavad 4x4 SUV (low-poly, procedural)
============================================================ */
/* Detailed low sports car (original design, procedural).
   Curved body from extruded side profiles with bevelled edges, dark glass
   canopy, alloy wheels, slim LED lights, side skirts, large rear spoiler,
   glossy clearcoat paint. Used for the player car and three parked cars. */
const WHEEL_R = 0.38;
function extrudedProfile(points, width, bevel = 0.14) {
  // points: [lengthAxis, height] side profile, front = +lengthAxis.
  // Extruded across the width, then rotated so length runs along +z.
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 3, steps: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // shape +x (front) -> +z, extrusion -> width (x)
  return geo;
}
function buildSportsCar(colorHex, isPlayer = false) {
  const car = new THREE.Group();
  const body = new THREE.Group(); // suspension bounce / pitch / roll (body only)
  car.add(body);

  const paint = new THREE.MeshPhysicalMaterial({
    color: colorHex, metalness: 0.35, roughness: 0.18,
    clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.5,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0d141c, metalness: 0.1, roughness: 0.06,
    clearcoat: 1.0, envMapIntensity: 1.7,
  });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.42, metalness: 0.4, envMapIntensity: 0.9 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd7dde3, roughness: 0.16, metalness: 0.95, envMapIntensity: 1.6 });
  const alloy = new THREE.MeshStandardMaterial({ color: 0xb9c1c9, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.4 });
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.35 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xeaf6ff, emissive: 0xcfe9ff, emissiveIntensity: isPlayer ? 0.4 : 0.9, roughness: 0.2,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: isPlayer ? 0.5 : 1.0, roughness: 0.25,
  });
  const add = (mesh, x = 0, y = 0, z = 0, parent = body) => {
    mesh.position.set(x, y, z); parent.add(mesh); return mesh;
  };
  const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

  // Main curved body: low wedge nose, sculpted deck, short tail
  const bodyMesh = new THREE.Mesh(extrudedProfile([
    [-2.38, 0.30], [-2.42, 0.62], [-2.30, 0.82], [-1.55, 0.90],
    [-0.55, 0.86], [0.75, 0.78], [1.75, 0.66], [2.32, 0.50],
    [2.44, 0.36], [2.38, 0.22], [1.60, 0.16], [-1.60, 0.16],
  ], 1.86, 0.16), paint);
  body.add(bodyMesh);
  // Dark glass canopy (windscreen, roof, rear glass in one curve)
  const canopy = new THREE.Mesh(extrudedProfile([
    [-1.62, 0.84], [-1.30, 1.10], [-0.72, 1.22], [0.18, 1.20],
    [0.85, 1.02], [1.28, 0.80], [0.60, 0.76], [-0.90, 0.78],
  ], 1.42, 0.13), glass);
  body.add(canopy);
  // Fender haunches over the wheels
  for (const sx of [-1, 1]) for (const zz of [1.55, -1.55]) {
    const fender = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 10), paint);
    fender.scale.set(0.62, 0.55, 1.25);
    add(fender, sx * 0.82, 0.58, zz);
  }
  // Front splitter + intake, rear diffuser with fins
  add(box(1.78, 0.09, 0.5, carbon), 0, 0.17, 2.28);
  add(box(1.30, 0.20, 0.10, carbon), 0, 0.34, 2.42);
  add(box(1.70, 0.22, 0.34, carbon), 0, 0.26, -2.34);
  for (let i = -2; i <= 2; i++) add(box(0.05, 0.20, 0.30, carbon), i * 0.3, 0.24, -2.42);
  // Side skirts + side intakes + door crease
  for (const sx of [-1, 1]) {
    add(box(0.14, 0.20, 2.35, carbon), sx * 0.92, 0.24, 0);
    const intake = add(box(0.08, 0.30, 0.85, carbon), sx * 0.95, 0.62, -0.78);
    intake.rotation.x = 0.18;
    add(box(0.03, 0.035, 1.55, carbon), sx * 0.97, 0.68, 0.42);
    // Mirrors
    add(box(0.22, 0.05, 0.05, paint), sx * 0.92, 1.02, 0.92);
    add(box(0.10, 0.16, 0.24, paint), sx * 1.04, 1.04, 0.92);
  }
  // Slim LED headlights (angled) + full-width LED tail bar
  const glowTex = blobShadowTexture();
  const headGlowMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xfff2b0, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xff2222, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (const sx of [-1, 1]) {
    const led = add(box(0.58, 0.07, 0.10, headMat), sx * 0.56, 0.60, 2.40);
    led.rotation.y = -sx * 0.32; led.rotation.z = sx * 0.10;
    const glow = new THREE.Sprite(headGlowMat);
    glow.scale.set(1.1, 0.55, 1); glow.position.set(sx * 0.56, 0.60, 2.52);
    body.add(glow);
  }
  add(box(1.62, 0.09, 0.08, tailMat), 0, 0.78, -2.44);
  const tailGlow = new THREE.Sprite(tailGlowMat);
  tailGlow.scale.set(2.2, 0.6, 1); tailGlow.position.set(0, 0.78, -2.56);
  body.add(tailGlow);
  // Exhausts
  for (const sx of [-1, 1]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 12), chrome);
    ex.rotation.x = Math.PI / 2;
    add(ex, sx * 0.52, 0.34, -2.48);
  }
  // Large rear spoiler: wing, endplates, twin struts
  const wing = add(box(1.96, 0.06, 0.46, carbon), 0, 1.30, -2.28);
  wing.rotation.x = -0.16;
  for (const sx of [-1, 1]) {
    const plate = add(box(0.05, 0.34, 0.52, paint), sx * 0.98, 1.28, -2.28);
    plate.rotation.x = -0.16;
    const strut = add(box(0.07, 0.44, 0.16, carbon), sx * 0.42, 1.06, -2.22);
    strut.rotation.x = 0.22;
  }
  // Headlight beam (player only)
  let headlight = null;
  if (isPlayer) {
    headlight = new THREE.SpotLight(0xfff3b0, 0, 70, 0.55, 0.5, 1.2);
    headlight.position.set(0, 0.9, 2.4);
    headlight.target.position.set(0, 0, 34);
    car.add(headlight); car.add(headlight.target);
  }

  // Alloy wheels: tyre, rim lip, brake disc, 5 spokes, hub cap.
  // Front pair steers (pivot), all spin. Wheels live on the car group, NOT
  // the bouncing body, so suspension never lifts a tyre off the ground.
  const tyreGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.34, 20);
  const rimGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.36, 20);
  const discGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.37, 16);
  const spokeGeo = new THREE.BoxGeometry(0.38, 0.52, 0.11);
  const wheels = [];
  const wheelPos = [
    { x: -0.92, z: 1.55, front: true }, { x: 0.92, z: 1.55, front: true },
    { x: -0.92, z: -1.55, front: false }, { x: 0.92, z: -1.55, front: false },
  ];
  for (const wp of wheelPos) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, WHEEL_R, wp.z);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeo, tyreMat); tyre.rotation.z = Math.PI / 2;
    const disc = new THREE.Mesh(discGeo, carbon); disc.rotation.z = Math.PI / 2;
    spin.add(tyre); spin.add(disc);
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(spokeGeo, alloy);
      spoke.rotation.x = (i / 5) * Math.PI * 2;
      spin.add(spoke);
    }
    const rim = new THREE.Mesh(rimGeo, alloy); rim.rotation.z = Math.PI / 2;
    rim.scale.set(1, 1, 1);
    // Rim as a ring look: slightly smaller dark centre over the spokes
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.40, 12), chrome);
    hubCap.rotation.z = Math.PI / 2;
    spin.add(hubCap);
    pivot.add(spin);
    car.add(pivot);
    wheels.push({ pivot, spin, front: wp.front, x: wp.x, z: wp.z });
  }

  // Contact shadows: soft body shadow + small dark shadow under each tyre,
  // all children of the car group so they move/turn with the car.
  const bodyShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: blobShadowTexture(0.42), transparent: true, opacity: 0.85, depthWrite: false,
    })
  );
  bodyShadow.rotation.x = -Math.PI / 2;
  bodyShadow.position.y = 0.045;
  bodyShadow.renderOrder = 3;
  car.add(bodyShadow);
  const tyreShadowMat = new THREE.MeshBasicMaterial({
    map: blobShadowTexture(0.8), transparent: true, opacity: 0.9, depthWrite: false,
  });
  const tyreShadowGeo = new THREE.PlaneGeometry(0.8, 1.05);
  const tyreShadows = wheels.map((w) => {
    const sh = new THREE.Mesh(tyreShadowGeo, tyreShadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(w.x, 0.055, w.z);
    sh.renderOrder = 4;
    car.add(sh);
    return sh;
  });

  scene.add(car);
  return { car, body, wheels, bodyShadow, tyreShadows, headlight, headMat, tailMat, headGlowMat, tailGlowMat };
}

/* Four cars, four colours: the player's sunset-orange sports car plus three
   parked ones around the map (Riverfront, SG Highway, Bopal). */
const suv = buildSportsCar(0xf26419, true);
const PARKED_CARS = [
  { color: 0xc1121f, x: 24.5, z: -38, heading: Math.PI },        // crimson, Riverfront
  { color: 0x1565d8, x: -114, z: 34, heading: Math.PI },         // electric blue, SG Highway
  { color: 0xf2c618, x: 148, z: 102, heading: Math.PI * 0.78 },  // solar yellow, Bopal
];
for (const pc of PARKED_CARS) {
  const parked = buildSportsCar(pc.color, false);
  parked.car.position.set(pc.x, groundHeightAt(pc.x, pc.z), pc.z);
  parked.car.rotation.y = pc.heading;
  colliders.push({ x: pc.x, z: pc.z, r: 2.3 });
}

/* Optional custom car model: if a .glb is provided (set CUSTOM_CAR_MODEL to
   its path, e.g. 'car.glb' in the repo root, or open the game with
   ?car=<url>), it replaces the procedural player car body. The contact
   shadows, planting and headlight beam stay. */
const CUSTOM_CAR_MODEL = '';
(function tryLoadCustomCar() {
  const url = (typeof location !== 'undefined'
    ? new URLSearchParams(location.search).get('car') : null) || CUSTOM_CAR_MODEL;
  if (!url) return;
  new GLTFLoader().load(url, (gltf) => {
    const model = gltf.scene;
    const bbox = new THREE.Box3().setFromObject(model);
    const size = bbox.getSize(new THREE.Vector3());
    const length = Math.max(size.x, size.z) || 1;
    const scale = 4.9 / length;
    model.scale.setScalar(scale);
    if (size.x > size.z) model.rotation.y = Math.PI / 2; // length along z
    const bbox2 = new THREE.Box3().setFromObject(model);
    model.position.y = -bbox2.min.y + 0.02; // tyres on the ground
    model.position.x = -(bbox2.min.x + bbox2.max.x) / 2;
    model.position.z = -(bbox2.min.z + bbox2.max.z) / 2;
    for (const child of [...suv.body.children]) child.visible = false;
    for (const w of suv.wheels) w.pivot.visible = false;
    suv.body.add(model);
    toast('🚗 Custom car model loaded!');
  }, undefined, () => toast('⚠️ Car model load nahi thayu, sports car j rese', 2600));
})();

/* ============================================================
   Checkpoints (10, sequential mission + free roam)
============================================================ */
const CHECKPOINTS = [
  { x: 30,   z: -20,  name: 'Riverfront Promenade' },
  { x: 0,    z: -60,  name: 'Under Atal Bridge' },
  { x: -8,   z: -95,  name: 'Sabarmati Mud Pit' },
  { x: -120, z: -60,  name: 'SG Highway' },
  { x: -192, z: -192, name: 'SP Ring Road (NW)' },
  { x: 60,   z: -192, name: 'SP Ring Road (North)' },
  { x: 192,  z: 40,   name: 'SP Ring Road (East)' },
  { x: 140,  z: 140,  name: 'Bopal Hill Top' },
  { x: 120,  z: 120,  name: 'Bopal Mud Pit' },
  { x: 30,   z: 170,  name: 'Riverfront Finish' },
];
const checkpointMeshes = CHECKPOINTS.map((cp, i) => {
  const g = new THREE.Group();
  const y = terrainHeight(cp.x, cp.z);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.95 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.32, 10, 32), ringMat);
  ring.position.y = 4.4;
  g.add(ring);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.1, 46, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
  );
  beam.position.y = 23;
  g.add(beam);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(4.4, 4.4, 0.18, 24),
    new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.35 })
  );
  base.position.y = 0.12;
  g.add(base);
  g.position.set(cp.x, y, cp.z);
  scene.add(g);
  return { group: g, ring, ringMat, beam, index: i };
});

/* ============================================================
   Particles: dust / mud spray + monsoon rain
============================================================ */
function makeParticles(count, size, color, opacity) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    size, color, transparent: true, opacity, depthWrite: false, sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return { points, pos, vel: new Float32Array(count * 3), life: new Float32Array(count), head: 0, count };
}
const dust = makeParticles(320, 0.85, 0xcbb27a, 0.55);
function spawnDust(x, y, z, spread, up, muddy) {
  const i = dust.head; dust.head = (dust.head + 1) % dust.count;
  dust.pos[i * 3] = x + (Math.random() - 0.5) * spread;
  dust.pos[i * 3 + 1] = y + Math.random() * 0.4;
  dust.pos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
  dust.vel[i * 3] = (Math.random() - 0.5) * 3;
  dust.vel[i * 3 + 1] = up * (0.6 + Math.random());
  dust.vel[i * 3 + 2] = (Math.random() - 0.5) * 3;
  dust.life[i] = muddy ? 0.55 : 0.9;
}
function updateDust(dt) {
  for (let i = 0; i < dust.count; i++) {
    if (dust.life[i] <= 0) { dust.pos[i * 3 + 1] = -50; continue; }
    dust.life[i] -= dt;
    dust.vel[i * 3 + 1] -= 2.2 * dt;
    dust.pos[i * 3] += dust.vel[i * 3] * dt;
    dust.pos[i * 3 + 1] += dust.vel[i * 3 + 1] * dt;
    dust.pos[i * 3 + 2] += dust.vel[i * 3 + 2] * dt;
  }
  dust.points.geometry.attributes.position.needsUpdate = true;
}
const rain = makeParticles(900, 0.32, 0xbcd8f0, 0.75);
rain.points.visible = false;
function updateRain(dt, cx, cz) {
  if (!rain.points.visible) return;
  for (let i = 0; i < rain.count; i++) {
    if (rain.life[i] <= 0) {
      rain.pos[i * 3] = cx + (Math.random() - 0.5) * 90;
      rain.pos[i * 3 + 1] = 26 + Math.random() * 14;
      rain.pos[i * 3 + 2] = cz + (Math.random() - 0.5) * 90;
      rain.life[i] = 1;
    }
    rain.pos[i * 3 + 1] -= 34 * dt;
    rain.pos[i * 3] += 4 * dt; // monsoon slant
    if (rain.pos[i * 3 + 1] < terrainHeight(rain.pos[i * 3], rain.pos[i * 3 + 2])) rain.life[i] = 0;
  }
  rain.points.geometry.attributes.position.needsUpdate = true;
}

/* ============================================================
   Engine sound (Web Audio synthesis, no audio files)
============================================================ */
const audio = { ctx: null, osc: null, osc2: null, gain: null, filter: null, muted: false };
function initAudio() {
  if (audio.ctx) { if (audio.ctx.state === 'suspended') audio.ctx.resume(); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio.ctx = new AC();
    audio.osc = audio.ctx.createOscillator(); audio.osc.type = 'sawtooth';
    audio.osc2 = audio.ctx.createOscillator(); audio.osc2.type = 'square';
    audio.filter = audio.ctx.createBiquadFilter();
    audio.filter.type = 'lowpass'; audio.filter.frequency.value = 420;
    audio.gain = audio.ctx.createGain(); audio.gain.gain.value = 0;
    audio.osc.connect(audio.filter); audio.osc2.connect(audio.filter);
    audio.filter.connect(audio.gain); audio.gain.connect(audio.ctx.destination);
    audio.osc.start(); audio.osc2.start();
  } catch (e) { /* audio is optional */ }
}
function updateAudio(speedKmh, throttle) {
  if (!audio.ctx || !audio.osc) return;
  const t = audio.ctx.currentTime;
  const rpm = 55 + Math.abs(speedKmh) * 2.6 + (throttle ? 38 : 0);
  audio.osc.frequency.setTargetAtTime(rpm, t, 0.06);
  audio.osc2.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.06);
  audio.filter.frequency.setTargetAtTime(360 + Math.abs(speedKmh) * 16, t, 0.08);
  audio.gain.gain.setTargetAtTime(audio.muted ? 0 : 0.045 + (throttle ? 0.035 : 0), t, 0.08);
}
function beep(freq = 880, dur = 0.16) {
  if (!audio.ctx || audio.muted) return;
  const o = audio.ctx.createOscillator(), g = audio.ctx.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.12, audio.ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.ctx.currentTime + dur);
  o.connect(g); g.connect(audio.ctx.destination);
  o.start(); o.stop(audio.ctx.currentTime + dur);
}

/* ============================================================
   Game state + input (multi-touch pointer IDs + keyboard)
============================================================ */
const state = {
  started: false, finished: false,
  x: 30, z: 40, heading: Math.PI,       // spawn on east Riverfront, facing north (-z)
  vx: 0, vz: 0, speed: 0, steer: 0,
  fourWD: false, monsoon: false, headlights: false, lighting: 'noon',
  cameraMode: 0,                        // 0 chase, 1 bonnet, 2 top-down
  checkpoint: 0, time: 0, timerRunning: false,
  winch: null, bounce: 0, wheelSpin: 0,
};
const input = { left: false, right: false, gas: false, brake: false };

function bindHoldButton(el, key) {
  if (!el) return;
  const active = new Set();
  const set = (on) => { input[key] = on; el.classList.toggle('pressed', on); };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
    active.add(e.pointerId); set(true);
  });
  const release = (e) => { active.delete(e.pointerId); if (active.size === 0) set(false); };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindHoldButton($('btnLeft'), 'left');
bindHoldButton($('btnRight'), 'right');
bindHoldButton($('btnGas'), 'gas');
bindHoldButton($('btnBrake'), 'brake');

function bindTapButton(el, fn) {
  if (!el) return;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindTapButton($('btn4wd'), toggle4WD);
bindTapButton($('btnWinch'), startWinch);
bindTapButton($('cameraBtn'), cycleCamera);
bindTapButton($('lightingBtn'), cycleLighting);
bindTapButton($('soundBtn'), toggleSound);
bindTapButton($('headlightBtn'), toggleHeadlights);

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
};
window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { input[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.repeat) return;
  if (e.code === 'KeyC') cycleCamera();
  if (e.code === 'KeyF') toggle4WD();
  if (e.code === 'KeyR') startWinch();
  if (e.code === 'KeyM' || e.code === 'KeyL') cycleLighting();
  if (e.code === 'KeyH') toggleHeadlights();
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) input[KEYMAP[e.code]] = false; });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

/* ============================================================
   Toggles / actions
============================================================ */
let toastTimer = null;
function toast(msg, ms = 2200) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}
function toggle4WD() {
  state.fourWD = !state.fourWD;
  $('btn4wd').classList.toggle('on', state.fourWD);
  $('wdState').textContent = state.fourWD ? 'ON' : 'OFF';
  $('driveMode').textContent = state.fourWD ? '4WD' : '2WD';
  toast(state.fourWD ? '⚙️ 4WD ON — mud traction ready!' : '⚙️ 2WD — faster on asphalt');
  beep(state.fourWD ? 660 : 440, 0.1);
}
function cycleCamera() {
  state.cameraMode = (state.cameraMode + 1) % 3;
  toast(['📷 Chase Camera', '📷 Bonnet View', '📷 Top-Down View'][state.cameraMode], 1400);
}
/* ============================================================
   HDR environment + dynamic lighting presets
   ☀️ Ahmedabad Noon -> 🌅 Riverfront Sunset -> 🌧️ Monsoon
============================================================ */
const LIGHTING_PRESETS = {
  noon: {
    icon: '☀️', label: 'Ahmedabad Noon', exposure: 1.15,
    sky: 0x87bfe8, fogNear: 90, fogFar: 340,
    sunColor: 0xfff2d8, sunIntensity: 2.4, sunPos: [120, 180, 60],
    hemiSky: 0xcfe8ff, hemiGround: 0x8a7a55, hemiIntensity: 0.55,
    env: { zenith: 0x3d7dc4, horizon: 0xcfe5f2, ground: 0x8a7a55, sun: 0xfff2d8, sunPower: 18 },
  },
  sunset: {
    icon: '🌅', label: 'Riverfront Sunset', exposure: 1.05,
    sky: 0xf2a65a, fogNear: 70, fogFar: 300,
    sunColor: 0xff8c3a, sunIntensity: 2.2, sunPos: [-170, 42, -50],
    hemiSky: 0xffd9b0, hemiGround: 0x6b4a33, hemiIntensity: 0.38,
    env: { zenith: 0x35507e, horizon: 0xff9a4a, ground: 0x5c4632, sun: 0xff7a26, sunPower: 15 },
  },
  monsoon: {
    icon: '🌧️', label: 'Monsoon Overcast', exposure: 0.85,
    sky: 0x5a6b7a, fogNear: 45, fogFar: 215,
    sunColor: 0xbfd4e6, sunIntensity: 0.75, sunPos: [60, 150, 30],
    hemiSky: 0xaebfcc, hemiGround: 0x4c554e, hemiIntensity: 0.65,
    env: { zenith: 0x5d6d7c, horizon: 0xaebbc4, ground: 0x4c554e, sun: 0xdfeaf2, sunPower: 3 },
  },
};
const PRESET_ORDER = ['noon', 'sunset', 'monsoon'];

// PMREM environment: procedural HDR sky per preset (always works, zero CORS),
// upgraded with a real 1K HDRI for the noon preset if it loads.
const pmrem = new THREE.PMREMGenerator(renderer);
let proceduralEnvRT = null;
let hdriEnvTexture = null;
function proceduralEnvironment(preset) {
  const envScene = new THREE.Scene();
  const sunDir = new THREE.Vector3(...preset.sunPos).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color(preset.env.zenith) },
      horizon: { value: new THREE.Color(preset.env.horizon) },
      ground: { value: new THREE.Color(preset.env.ground) },
      sunColor: { value: new THREE.Color(preset.env.sun) },
      sunDir: { value: sunDir },
      sunPower: { value: preset.env.sunPower },
    },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vDir;
      uniform vec3 zenith, horizon, ground, sunColor, sunDir;
      uniform float sunPower;
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = d.y > 0.0
          ? mix(horizon, zenith, pow(d.y, 0.55))
          : mix(horizon, ground, pow(-d.y, 0.6));
        float s = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s, 350.0) * sunPower + pow(s, 8.0) * 0.35); // HDR sun hotspot
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat);
  envScene.add(dome);
  const rt = pmrem.fromScene(envScene, 0.04);
  dome.geometry.dispose(); skyMat.dispose();
  return rt;
}
const envCache = {}; // preset name -> PMREM render target (generated once)
function applyEnvironment(presetName) {
  try {
    if (presetName === 'noon' && hdriEnvTexture) {
      scene.environment = hdriEnvTexture;
      return;
    }
    if (!envCache[presetName]) {
      envCache[presetName] = proceduralEnvironment(LIGHTING_PRESETS[presetName]);
    }
    scene.environment = envCache[presetName].texture;
    proceduralEnvRT = envCache[presetName];
  } catch (e) {
    // Environment is an enhancement only — lights alone must keep the game running
    scene.environment = null;
  }
}
function applyEnvironmentDeferred(presetName) {
  // Never block first frame / loading on PMREM generation (weak GPUs)
  if (envCache[presetName] || (presetName === 'noon' && hdriEnvTexture)) {
    applyEnvironment(presetName);
  } else {
    setTimeout(() => { if (state.lighting === presetName) applyEnvironment(presetName); }, 60);
  }
}
function loadHDRI() {
  // Lightweight 1K HDRI via jsDelivr (CORS-enabled). Any failure silently
  // keeps the procedural HDR sky above — the game never breaks.
  new RGBELoader().load(
    'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/equirectangular/venice_sunset_1k.hdr',
    (tex) => {
      try {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        const rt = pmrem.fromEquirectangular(tex);
        hdriEnvTexture = rt.texture;
        tex.dispose();
        if (state.lighting === 'noon') scene.environment = hdriEnvTexture;
      } catch (e) { /* keep procedural environment */ }
    },
    undefined,
    () => { /* fallback: procedural environment already active */ }
  );
}

// Smooth preset transitions (colours / exposure / sun lerp over ~1s)
const lightingCurrent = { exposure: 1.15, sunIntensity: 2.4, hemiIntensity: 0.55, fogNear: 90, fogFar: 340 };
let lightingTarget = LIGHTING_PRESETS.noon;
function applyPreset(name, instant = false) {
  const preset = LIGHTING_PRESETS[name];
  state.lighting = name;
  state.monsoon = name === 'monsoon';
  lightingTarget = preset;
  rain.points.visible = state.monsoon;
  applyEnvironmentDeferred(name);
  // Wet-surface PBR response
  const wet = state.monsoon;
  for (const m of roadMaterials) { m.roughness = wet ? 0.45 : 1.0; m.envMapIntensity = wet ? 1.25 : 0.55; }
  if (wetDecalMaterial) wetDecalMaterial.opacity = wet ? 0.97 : 0.85;
  if (terrainMaterial) { terrainMaterial.roughness = wet ? 0.55 : 0.95; terrainMaterial.envMapIntensity = wet ? 0.8 : 0.4; }
  MAT.water.roughness = wet ? 0.08 : 0.15;
  if (puddleMaterial) { puddleMaterial.roughness = wet ? 0.12 : 0.3; puddleMaterial.opacity = wet ? 0.96 : 0.82; }
  // Emissive light glow per preset
  suv.headMat.emissiveIntensity = wet ? 3.2 : (name === 'sunset' ? 1.9 : 0.9);
  suv.tailMat.emissiveIntensity = wet ? 2.4 : (name === 'sunset' ? 1.6 : 0.8);
  // HUD button
  const btn = $('lightingBtn');
  btn.textContent = preset.icon;
  btn.title = `Lighting: ${preset.label}`;
  btn.classList.toggle('active', name !== 'noon');
  if (name === 'monsoon' || name === 'sunset') toggleHeadlights(true);
  else if (state.headlights) toggleHeadlights(false, true);
  updateLightGlow();
  if (instant) {
    lightingCurrent.exposure = preset.exposure;
    lightingCurrent.sunIntensity = preset.sunIntensity;
    lightingCurrent.hemiIntensity = preset.hemiIntensity;
    lightingCurrent.fogNear = preset.fogNear;
    lightingCurrent.fogFar = preset.fogFar;
    scene.background.set(preset.sky);
    scene.fog.color.set(preset.sky);
    sun.color.set(preset.sunColor);
    sun.position.set(...preset.sunPos);
    hemi.color.set(preset.hemiSky);
    hemi.groundColor.set(preset.hemiGround);
    renderer.toneMappingExposure = preset.exposure;
    sun.intensity = preset.sunIntensity;
    hemi.intensity = preset.hemiIntensity;
    scene.fog.near = preset.fogNear;
    scene.fog.far = preset.fogFar;
  }
}
function cycleLighting() {
  const next = PRESET_ORDER[(PRESET_ORDER.indexOf(state.lighting) + 1) % PRESET_ORDER.length];
  applyPreset(next);
  const p = LIGHTING_PRESETS[next];
  toast(`${p.icon} ${p.label}${next === 'monsoon' ? ' — slippery roads!' : ''}`, 2200);
  beep(next === 'monsoon' ? 520 : 700, 0.1);
}
const _tmpColor = new THREE.Color();
const _tmpVec = new THREE.Vector3();
function updateLighting(dt) {
  const p = lightingTarget;
  const t = 1 - Math.exp(-3 * dt);
  lightingCurrent.exposure = lerp(lightingCurrent.exposure, p.exposure, t);
  lightingCurrent.sunIntensity = lerp(lightingCurrent.sunIntensity, p.sunIntensity, t);
  lightingCurrent.hemiIntensity = lerp(lightingCurrent.hemiIntensity, p.hemiIntensity, t);
  lightingCurrent.fogNear = lerp(lightingCurrent.fogNear, p.fogNear, t);
  lightingCurrent.fogFar = lerp(lightingCurrent.fogFar, p.fogFar, t);
  renderer.toneMappingExposure = lightingCurrent.exposure;
  sun.intensity = lightingCurrent.sunIntensity;
  hemi.intensity = lightingCurrent.hemiIntensity;
  scene.fog.near = lightingCurrent.fogNear;
  scene.fog.far = lightingCurrent.fogFar;
  scene.background.lerp(_tmpColor.set(p.sky), t);
  scene.fog.color.copy(scene.background);
  sun.color.lerp(_tmpColor.set(p.sunColor), t);
  hemi.color.lerp(_tmpColor.set(p.hemiSky), t);
  hemi.groundColor.lerp(_tmpColor.set(p.hemiGround), t);
  sun.position.lerp(_tmpVec.set(...p.sunPos), t);
}
function updateLightGlow() {
  const base = state.lighting === 'monsoon' ? 0.85 : (state.lighting === 'sunset' ? 0.55 : 0.3);
  suv.headGlowMat.opacity = state.headlights ? base : 0;
  suv.tailGlowMat.opacity = state.headlights ? base * 0.65 : 0;
}
function toggleSound() {
  audio.muted = !audio.muted;
  $('soundBtn').textContent = audio.muted ? '🔇' : '🔊';
  $('soundBtn').classList.toggle('active', audio.muted);
  toast(audio.muted ? '🔇 Engine sound OFF' : '🔊 Engine sound ON', 1400);
}
function toggleHeadlights(forceOn = false, forceOff = false) {
  state.headlights = forceOff ? false : (forceOn ? true : !state.headlights);
  suv.headlight.intensity = state.headlights ? 320 : 0;
  $('headlightBtn').classList.toggle('active', state.headlights);
  updateLightGlow();
  if (!forceOn && !forceOff) toast(state.headlights ? '💡 Headlights ON' : '💡 Headlights OFF', 1300);
}
function nearestRoadPoint(x, z) {
  const candidates = [
    { x: -30, z }, { x: 30, z }, { x: -120, z },
    { x: -192, z }, { x: 192, z }, { x, z: -192 }, { x, z: 192 },
    { x, z: 120 }, { x, z: -140 },
  ];
  let best = candidates[0], bestD = Infinity;
  for (const c of candidates) {
    c.x = clamp(c.x, -192, 192); c.z = clamp(c.z, -192, 192);
    const d = (c.x - x) ** 2 + (c.z - z) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}
function startWinch() {
  if (!state.started || state.winch) return;
  const target = nearestRoadPoint(state.x, state.z);
  state.winch = {
    t: 0, dur: 1.4,
    fromX: state.x, fromZ: state.z, fromH: state.heading,
    toX: target.x, toZ: target.z,
  };
  toast('🪝 Winch pulling you to the road…');
  beep(520, 0.2);
}

/* ============================================================
   Arcade off-road physics
============================================================ */
function updatePhysics(dt) {
  const surfName = surfaceAt(state.x, state.z);
  const surf = SURFACE_INFO[surfName];
  const fwdX = Math.sin(state.heading), fwdZ = Math.cos(state.heading);
  // Decompose velocity into forward / lateral (drift) parts
  let fSpeed = state.vx * fwdX + state.vz * fwdZ;
  let latX = state.vx - fwdX * fSpeed;
  let latZ = state.vz - fwdZ * fSpeed;

  // Steering (smoothed, less at high speed)
  const steerTarget = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  state.steer = lerp(state.steer, steerTarget, 1 - Math.exp(-10 * dt));
  const grip = surf.grip * (state.monsoon ? 0.72 : 1);
  const steerAuthority = clamp(Math.abs(fSpeed) / 7, 0, 1) * (1 - clamp(Math.abs(fSpeed) / 55, 0, 0.45));
  state.heading += state.steer * 1.85 * steerAuthority * Math.sign(fSpeed || 1) * dt * (0.55 + grip * 0.45);

  // Engine / brake / reverse
  const mudBoost = state.fourWD ? 2.1 : 1;
  const torque = (state.fourWD ? 1.35 : 1) * surf.accel * (surfName === 'mud' ? mudBoost : 1);
  if (input.gas) fSpeed += 15.5 * torque * dt;
  if (input.brake) {
    if (fSpeed > 0.6) fSpeed -= 26 * dt;          // braking
    else fSpeed -= 9 * torque * dt;               // reverse
  }
  // Slope gravity (hills / riverbed banks slow you uphill)
  const aheadH = terrainHeight(state.x + fwdX * 3, state.z + fwdZ * 3);
  const hereH = terrainHeight(state.x, state.z);
  fSpeed -= (aheadH - hereH) * 3.4 * dt * (state.fourWD ? 0.65 : 1);

  // Drag: mud is brutal in 2WD, manageable in 4WD
  let drag = surf.drag;
  if (surfName === 'mud' && state.fourWD) drag = 1.15;
  if (state.monsoon && surfName === 'mud') drag *= 1.25;
  fSpeed -= fSpeed * drag * 0.28 * dt;
  if (!input.gas && !input.brake) fSpeed -= fSpeed * 0.55 * dt; // engine braking
  const maxF = surf.maxSpeed * (state.fourWD && surfName === 'mud' ? 1.7 : 1);
  fSpeed = clamp(fSpeed, -11, maxF);
  if (Math.abs(fSpeed) < 0.04 && !input.gas && !input.brake) fSpeed = 0;

  // Lateral grip kills sideways slide (less grip = more drift)
  const latKill = Math.exp(-(2.2 + grip * 7.5) * dt);
  latX *= latKill; latZ *= latKill;

  const nFwdX = Math.sin(state.heading), nFwdZ = Math.cos(state.heading);
  state.vx = nFwdX * fSpeed + latX;
  state.vz = nFwdZ * fSpeed + latZ;
  state.x += state.vx * dt;
  state.z += state.vz * dt;
  state.speed = fSpeed;

  // World bounds
  state.x = clamp(state.x, -WORLD, WORLD);
  state.z = clamp(state.z, -WORLD, WORLD);

  // Circle colliders (buildings / trees / poles / bridge piers)
  for (const c of colliders) {
    const dx = state.x - c.x, dz = state.z - c.z;
    const rr = c.r + 1.7;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 0.0001) {
      const d = Math.sqrt(d2);
      state.x = c.x + (dx / d) * rr;
      state.z = c.z + (dz / d) * rr;
      state.vx *= 0.35; state.vz *= 0.35; state.speed *= 0.35;
      state.bounce = Math.max(state.bounce, 0.5);
    }
  }

  // Stuck hint in mud without 4WD
  if (surfName === 'mud' && !state.fourWD && Math.abs(fSpeed) < 1.2 && input.gas) {
    toast('🟤 Stuck in mud! Tap 4WD (or 🪝 Winch)', 1600);
  }
  return surfName;
}

function updateWinch(dt) {
  const w = state.winch;
  w.t += dt / w.dur;
  const t = smoothstep(0, 1, clamp(w.t, 0, 1));
  state.x = lerp(w.fromX, w.toX, t);
  state.z = lerp(w.fromZ, w.toZ, t);
  state.vx = 0; state.vz = 0; state.speed = 0;
  if (w.t >= 1) {
    state.winch = null;
    // Face along the road (north)
    state.heading = Math.PI;
    toast('✅ Back on the road!');
  }
}

/* ============================================================
   Car visuals, camera, checkpoints
============================================================ */
/* Exact ground height under a point: road planes sit a few cm above the
   terrain, so on asphalt the tyre must rest on the road surface itself. */
function groundHeightAt(x, z) {
  if (surfaceAt(x, z) === 'asphalt') {
    if (Math.abs(Math.abs(x) - 38.5) < 1.6) return 0.06;              // footpath
    if (Math.abs(z - 120) < 8.5 || Math.abs(z + 140) < 8.5) return 0.07; // connectors
    return 0.04;
  }
  return terrainHeight(x, z);
}

function updateCarVisual(dt, surfName, elapsed) {
  // Plant every tyre exactly on the ground: sample the ground under each
  // wheel, set the car height to their average, then offset each wheel (and
  // its contact shadow) by its own ground difference. Tyre bottoms then sit
  // at ground height on road, dirt and slopes alike — no floating, no sinking.
  const cosH = Math.cos(state.heading), sinH = Math.sin(state.heading);
  const fwdX = sinH, fwdZ = cosH;
  const wheelGround = suv.wheels.map((w) => groundHeightAt(
    state.x + w.x * cosH + w.z * sinH,
    state.z - w.x * sinH + w.z * cosH
  ));
  const avgGround = wheelGround.reduce((a, b) => a + b, 0) / wheelGround.length;
  suv.car.position.set(state.x, avgGround, state.z);
  suv.car.rotation.y = state.heading;
  suv.wheels.forEach((w, i) => {
    w.pivot.position.y = WHEEL_R + (wheelGround[i] - avgGround);
    suv.tyreShadows[i].position.y = (wheelGround[i] - avgGround) + 0.055;
  });
  suv.bodyShadow.position.y = (Math.max(...wheelGround) - avgGround) + 0.045;

  // Body pitch / roll from the four wheel heights + suspension bounce
  // (body only — the tyres stay planted)
  const hF = (wheelGround[0] + wheelGround[1]) / 2;
  const hB = (wheelGround[2] + wheelGround[3]) / 2;
  const hL = (wheelGround[0] + wheelGround[2]) / 2;
  const hR = (wheelGround[1] + wheelGround[3]) / 2;
  const rough = (surfName === 'dirt' || surfName === 'sand' || surfName === 'grass')
    ? clamp(Math.abs(state.speed) / 26, 0, 1) : 0;
  state.bounce = Math.max(0, state.bounce - dt * 2.4);
  const bounceY = Math.sin(elapsed * 26) * 0.04 * rough + Math.sin(elapsed * 40) * 0.08 * state.bounce;
  suv.body.position.y = bounceY;
  suv.body.rotation.x = clamp(Math.atan2(hB - hF, 3.1), -0.5, 0.5)
    + (input.gas ? -0.022 : 0) + (input.brake && state.speed > 2 ? 0.03 : 0);
  suv.body.rotation.z = clamp(Math.atan2(hR - hL, 2.04), -0.45, 0.45)
    + state.steer * clamp(Math.abs(state.speed) / 40, 0, 1) * 0.05;

  // Wheels: spin + front steering
  state.wheelSpin += (state.speed / WHEEL_R) * dt;
  for (const w of suv.wheels) {
    w.spin.rotation.x = state.wheelSpin;
    if (w.front) w.pivot.rotation.y = state.steer * 0.52;
  }

  // Dust / mud spray from rear wheels
  const speedAbs = Math.abs(state.speed);
  if (speedAbs > 4 && surfName !== 'asphalt') {
    const muddy = surfName === 'mud';
    dust.points.material.color.set(muddy ? 0x5d3d22 : (surfName === 'sand' ? 0xe3cd96 : 0xb08d57));
    const n = muddy ? 4 : 2;
    for (let i = 0; i < n; i++) {
      spawnDust(
        state.x - fwdX * 1.8 + (Math.random() - 0.5) * 1.8,
        avgGround + 0.25,
        state.z - fwdZ * 1.8 + (Math.random() - 0.5) * 1.8,
        0.7, muddy ? 3.4 : 1.8, muddy
      );
    }
  } else if (speedAbs > 16 && state.monsoon) {
    spawnDust(state.x - fwdX * 1.8, avgGround + 0.2, state.z - fwdZ * 1.8, 1.4, 1.2, false);
  }
}

const camPos = new THREE.Vector3(30, 9, 58);
function updateCamera(dt) {
  const y = terrainHeight(state.x, state.z);
  const fwdX = Math.sin(state.heading), fwdZ = Math.cos(state.heading);
  if (state.cameraMode === 1) {           // Bonnet view
    camera.position.set(state.x + fwdX * 1.15, y + 2.3, state.z + fwdZ * 1.15);
    camera.lookAt(state.x + fwdX * 30, y + 1.2, state.z + fwdZ * 30);
    camPos.copy(camera.position);
  } else if (state.cameraMode === 2) {    // Top-down
    const target = new THREE.Vector3(state.x, y + 78, state.z + 0.01);
    camPos.lerp(target, 1 - Math.exp(-4 * dt));
    camera.position.copy(camPos);
    camera.lookAt(state.x, y, state.z);
  } else {                                 // Chase
    const dist = 13.5 + clamp(Math.abs(state.speed) * 0.12, 0, 4);
    const target = new THREE.Vector3(
      state.x - fwdX * dist,
      y + 5.6 + clamp(Math.abs(state.speed) * 0.03, 0, 1.4),
      state.z - fwdZ * dist
    );
    target.y = Math.max(target.y, terrainHeight(target.x, target.z) + 2.2);
    camPos.lerp(target, 1 - Math.exp(-5.5 * dt));
    camera.position.copy(camPos);
    camera.lookAt(state.x + fwdX * 7, y + 1.8, state.z + fwdZ * 7);
  }
}

function updateCheckpoints(elapsed) {
  checkpointMeshes.forEach((cp, i) => {
    const isNext = i === state.checkpoint && !state.finished;
    const done = i < state.checkpoint || state.finished;
    cp.group.visible = !done;
    if (!cp.group.visible) return;
    cp.ring.rotation.y = elapsed * (isNext ? 1.6 : 0.5);
    const s = isNext ? 1 + Math.sin(elapsed * 4) * 0.1 : 0.72;
    cp.ring.scale.setScalar(s);
    cp.ringMat.color.set(isNext ? 0xffc400 : 0x69f0ae);
    cp.ringMat.opacity = isNext ? 1 : 0.55;
    cp.beam.material.color.set(isNext ? 0xffc400 : 0x69f0ae);
    cp.beam.material.opacity = isNext ? 0.26 : 0.08;
  });

  if (state.finished || !state.started) return;
  const cp = CHECKPOINTS[state.checkpoint];
  const dx = state.x - cp.x, dz = state.z - cp.z;
  if (dx * dx + dz * dz < 30) { // within ~5.5 m
    state.checkpoint++;
    beep(990, 0.18); setTimeout(() => beep(1320, 0.22), 140);
    if (state.checkpoint >= CHECKPOINTS.length) {
      state.finished = true;
      state.timerRunning = false;
      $('finishTime').textContent = formatTime(state.time);
      $('finishScreen').classList.remove('hidden');
      toast('🏆 Mission complete!', 3000);
    } else {
      toast(`🏁 Checkpoint ${state.checkpoint}/${CHECKPOINTS.length} — next: ${CHECKPOINTS[state.checkpoint].name}`, 2600);
    }
    updateMissionHUD();
  }
}
function updateMissionHUD() {
  $('checkpointCount').textContent = `${Math.min(state.checkpoint, 10)} / 10`;
  $('nextInfo').textContent = state.finished
    ? 'Free Roam 🏙️'
    : (CHECKPOINTS[state.checkpoint] ? CHECKPOINTS[state.checkpoint].name : '—');
}
function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/* ============================================================
   Minimap (2D canvas)
============================================================ */
const mm = $('minimap').getContext('2d');
function drawMinimap() {
  const S = 150, scale = S / (WORLD * 2 + 30);
  const px = (x) => S / 2 + x * scale;
  const pz = (z) => S / 2 + z * scale;
  mm.fillStyle = '#79a85b'; mm.fillRect(0, 0, S, S);
  mm.fillStyle = '#a9743f'; // Bopal dirt
  mm.fillRect(px(BOPAL.x1), pz(BOPAL.z1), (BOPAL.x2 - BOPAL.x1) * scale, (BOPAL.z2 - BOPAL.z1) * scale);
  mm.fillStyle = '#d9bd85'; // riverbed
  mm.fillRect(px(-23), pz(-205), 46 * scale, 410 * scale);
  mm.fillStyle = '#2e7fb8'; // river
  mm.fillRect(px(-6), pz(-205), 12 * scale, 410 * scale);
  mm.strokeStyle = '#33373d'; mm.lineCap = 'round';
  const roadLine = (x1, z1, x2, z2, w) => {
    mm.lineWidth = Math.max(2, w * scale);
    mm.beginPath(); mm.moveTo(px(x1), pz(z1)); mm.lineTo(px(x2), pz(z2)); mm.stroke();
  };
  roadLine(-30, -205, -30, 205, 14); roadLine(30, -205, 30, 205, 14);
  roadLine(-120, -205, -120, 205, 22);
  roadLine(-192, -192, 192, -192, 18); roadLine(-192, 192, 192, 192, 18);
  roadLine(-192, -192, -192, 192, 18); roadLine(192, -192, 192, 192, 18);
  roadLine(-192, 120, 192, 120, 16); roadLine(-192, -140, 192, -140, 16);
  mm.strokeStyle = '#ec407a'; mm.lineWidth = 3; // Atal Bridge
  mm.beginPath(); mm.moveTo(px(-48), pz(-60)); mm.lineTo(px(48), pz(-60)); mm.stroke();
  // Mud pits
  mm.fillStyle = '#4e3520';
  for (const m of MUD_PITS) { mm.beginPath(); mm.arc(px(m.x), pz(m.z), m.r * scale, 0, 7); mm.fill(); }
  // Checkpoints
  CHECKPOINTS.forEach((cp, i) => {
    if (i < state.checkpoint) return;
    mm.fillStyle = i === state.checkpoint ? '#ffc400' : '#69f0ae';
    mm.beginPath(); mm.arc(px(cp.x), pz(cp.z), i === state.checkpoint ? 5 : 3.5, 0, 7); mm.fill();
    mm.strokeStyle = '#fff'; mm.lineWidth = 1.4; mm.stroke();
  });
  // Player arrow
  mm.save();
  mm.translate(px(state.x), pz(state.z));
  mm.rotate(Math.PI - state.heading); // arrow points along heading (north = up)
  mm.fillStyle = '#ff6d00';
  mm.beginPath(); mm.moveTo(0, -8); mm.lineTo(5.5, 6); mm.lineTo(0, 3); mm.lineTo(-5.5, 6); mm.closePath(); mm.fill();
  mm.strokeStyle = '#fff'; mm.lineWidth = 1.6; mm.stroke();
  mm.restore();
  mm.fillStyle = 'rgba(0,0,0,0.55)'; mm.font = 'bold 10px Arial'; mm.textAlign = 'left';
  mm.fillText('N ↑', 5, 13);
}

/* ============================================================
   HUD + main loop
============================================================ */
let fpsFrames = 0, fpsTime = 0;
function updateHUD(dt, surfName) {
  const kmh = Math.round(Math.abs(state.speed) * 3.6);
  $('speedValue').textContent = kmh;
  $('gear').textContent = state.speed > 0.4 ? 'D' : (state.speed < -0.4 ? 'R' : 'N');
  $('surfaceName').textContent = SURFACE_INFO[surfName].label + (state.monsoon ? ' 🌧️' : '');
  if (state.timerRunning) {
    state.time += dt;
    $('timer').textContent = formatTime(state.time);
  }
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) {
    $('fps').textContent = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
  }
}

const clock = new THREE.Clock();
let elapsed = 0;
let minimapTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  let surfName = surfaceAt(state.x, state.z);
  if (state.started) {
    if (state.winch) updateWinch(dt);
    else surfName = updatePhysics(dt);
    if (!state.timerRunning && !state.finished && Math.abs(state.speed) > 1) state.timerRunning = true;
  } else {
    // Slow cinematic orbit behind the start screen
    const a = elapsed * 0.12;
    camera.position.set(state.x + Math.sin(a) * 17, 6.5, state.z + Math.cos(a) * 17);
    camera.lookAt(state.x, 1.6, state.z);
    camPos.copy(camera.position);
  }

  updateLighting(dt);
  updateCarVisual(dt, surfName, elapsed);
  if (state.started) updateCamera(dt);
  updateCheckpoints(elapsed);
  updateDust(dt);
  updateRain(dt, state.x, state.z);
  waterMesh.position.y = -1.18 + Math.sin(elapsed * 1.4) * 0.04 + (state.monsoon ? 0.22 : 0);
  updateAudio(Math.abs(state.speed) * 3.6, input.gas && state.started);
  if (state.started) {
    updateHUD(dt, surfName);
    if (++minimapTick % 3 === 0) drawMinimap();
  }
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
});

/* ============================================================
   Start / restart
============================================================ */
function resetMission() {
  state.checkpoint = 0;
  state.finished = false;
  state.time = 0;
  state.timerRunning = false;
  $('timer').textContent = '0:00.0';
  updateMissionHUD();
}
$('startBtn').addEventListener('click', () => {
  initAudio();
  state.started = true;
  $('startScreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  resetMission();
  drawMinimap();
  toast('🏁 Checkpoint 1: Riverfront Promenade — GAS dabavo!', 3000);
  beep(740, 0.15);
  // Best-effort fullscreen + landscape lock on phones (ignored if unsupported)
  try {
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
  } catch (e) { /* optional */ }
});
$('againBtn').addEventListener('click', () => {
  $('finishScreen').classList.add('hidden');
  state.x = 30; state.z = 40; state.heading = Math.PI;
  state.vx = 0; state.vz = 0; state.speed = 0;
  resetMission();
  toast('🏁 Navi race! Checkpoint 1: Riverfront', 2600);
});
$('freeRoamBtn').addEventListener('click', () => {
  $('finishScreen').classList.add('hidden');
  updateMissionHUD();
  toast('🏙️ Free Roam — Ahmedabad tamaru chhe!', 2600);
});

applyPreset('noon', true); // ACES exposure 1.15; environment generated deferred
updateMissionHUD();
drawMinimap();
$('loading').style.display = 'none';
animate(); // first frame first — HDR environment pops in right after
setTimeout(loadHDRI, 400); // async HDRI upgrade; procedural sky is the fallback

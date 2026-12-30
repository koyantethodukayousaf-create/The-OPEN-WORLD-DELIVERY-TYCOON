import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* ---------- Config ---------- */
const CFG = { pitch: 80, cells: 10, riverHalf: 45, road: 14, floors: 7, floorH: 3.2, bridges: [-160, 240], park: [10, 225] };
const EDGE = CFG.pitch * CFG.cells;                       // detailed city: -800..800
const riverX = z => 90 * Math.sin(z / 420) + 40 * Math.sin(z / 170);
const inPark = z => z > CFG.park[0] && z < CFG.park[1];
// x-range at depth z that roads and buildings must stay out of
const corridor = z => [riverX(z) - CFG.riverHalf - (inPark(z) ? 80 : 18), riverX(z) + CFG.riverHalf + 18];

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rand() * a.length)];

/* ---------- Renderer, scene, camera ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbcd7ee, 600, 2400);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 9000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.screenSpacePanning = false;
controls.minDistance = 15;
controls.maxDistance = 1600;
controls.maxPolarAngle = 1.48;
controls.keyPanSpeed = 25;
controls.listenToKeyEvents(window);
function resetView() {
  camera.position.set(-60, 210, 520);
  controls.target.set(20, 0, 0);
  controls.update();
}
resetView();
addEventListener('keydown', e => { if (e.key.toLowerCase() === 'r') resetView(); });

/* ---------- Sky and lighting ---------- */
const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 20), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  uniforms: {
    top: { value: new THREE.Color(0x2f78d0) },
    low: { value: new THREE.Color(0xbcd7ee) },
    white: { value: new THREE.Color(0xffffff) }
  },
  vertexShader: `varying vec3 vDir;
    void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 top, low, white; varying vec3 vDir;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    void main(){
      vec3 d = normalize(vDir);
      float h = max(d.y, 0.0);
      vec3 c = mix(low, top, pow(h, 0.55));
      vec2 p = d.xz / (h + 0.18) * 2.2;
      float n = 0.0, a = 0.5;
      for (int i = 0; i < 5; i++) { n += a * noise(p); p *= 2.1; a *= 0.5; }
      c = mix(c, white, smoothstep(0.5, 0.78, n) * smoothstep(0.02, 0.2, h) * 0.85);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`
}));
sky.renderOrder = -1;
sky.frustumCulled = false;
const skyScene = new THREE.Scene();
skyScene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(skyScene, 0, 1, 10000).texture;
pmrem.dispose();
scene.add(sky);

scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x8a8170, 1.5));
const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -400, right: 400, top: 400, bottom: -400, near: 10, far: 1500 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.5;
scene.add(sun, sun.target);

/* ---------- Instancing: one draw call per object type ---------- */
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const batches = new Map();
function batch(name, geo, mat, cast = true) {
  batches.set(name, { geo, mat, cast, items: [] });
}
function put(name, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, color = 0xffffff) {
  batches.get(name).items.push({ x, y, z, sx, sy, sz, ry, color });
}
function flushBatches() {
  const o = new THREE.Object3D(), c = new THREE.Color();
  for (const { geo, mat, cast, items } of batches.values()) {
    if (!items.length) continue;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => {
      o.position.set(it.x, it.y, it.z);
      o.scale.set(it.sx, it.sy, it.sz);
      o.rotation.set(0, it.ry, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.set(it.color));
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/* ---------- Textures ---------- */
function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const facade = canvasTexture(384, 358, g => {
  g.fillStyle = '#b4b4b1'; g.fillRect(0, 0, 384, 358);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.07)';
    g.fillRect(rand() * 384, rand() * 358, 3, 3);
  }
  const fh = 358 / CFG.floors;
  for (let f = 0; f < CFG.floors; f++) {
    g.fillStyle = '#989895'; g.fillRect(0, f * fh, 384, 2);
    for (let i = 0; i < 6; i++) {
      const x = i * 64 + 19, y = f * fh + 13;
      g.fillStyle = '#d8d8d4'; g.fillRect(x - 2, y - 2, 30, 30);
      g.fillStyle = pick(['#263746', '#31495c', '#3f5d73']); g.fillRect(x, y, 26, 26);
      g.fillStyle = '#c8d0d4'; g.fillRect(x + 12, y, 2, 26);
    }
  }
});
facade.colorSpace = THREE.SRGBColorSpace;

// tileable ripple normal map for the river
const ripples = canvasTexture(256, 256, g => {
  const img = g.createImageData(256, 256), k = Math.PI * 2 / 256;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const nx = 0.25 * Math.cos(k * (3 * x + 5 * y)) + 0.2 * Math.cos(k * (11 * x - 4 * y));
    const ny = 0.25 * Math.cos(k * (7 * y - 2 * x)) + 0.2 * Math.cos(k * (9 * y + 8 * x));
    img.data.set([128 + nx * 127, 128 + ny * 127, 235, 255], (y * 256 + x) * 4);
  }
  g.putImageData(img, 0, 0);
});
ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;

/* ---------- Ground and river ---------- */
// A strip following z; a(z) and b(z) each return [x, y]
function ribbon(a, b, mat, z0 = -2600, z1 = 2600, step = 10) {
  const pos = [], uv = [], idx = [];
  const n = Math.ceil((z1 - z0) / step);
  for (let i = 0; i <= n; i++) {
    const z = z0 + (z1 - z0) * i / n;
    for (const [x, y] of [a(z), b(z)]) { pos.push(x, y, z); uv.push(x / 60, z / 60); }
    if (i < n) { const v = i * 2; idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
const W = CFG.riverHalf;
const at = (off, y) => z => [riverX(z) + off, y];
function buildTerrain() {
  const ground = std(0x8f948a, { side: THREE.DoubleSide });
  const stone = std(0x9c968a, { side: THREE.DoubleSide });
  const paving = std(0xc8c1b3);
  ribbon(() => [-2800, 0], at(-W, 0), ground);
  ribbon(at(W, 0), () => [2800, 0], ground);
  ribbon(at(-W, -4), at(-W, 0.6), stone);   // embankment walls
  ribbon(at(W, 0.6), at(W, -4), stone);
  ribbon(at(-W - 18, 0.06), at(-W, 0.06), paving);
  ribbon(at(W, 0.06), at(W + 18, 0.06), paving);
  ribbon(at(-W, -2.5), at(W, -2.5), new THREE.MeshStandardMaterial({
    color: 0x1d6a80, roughness: 0.12, metalness: 0.35, envMap,
    normalMap: ripples, normalScale: new THREE.Vector2(0.45, 0.45)
  }));
}

/* ---------- Reusable generators ---------- */
function addBuilding(x, z, w = 24, d = 24) {
  const h = CFG.floors * CFG.floorH;
  const tint = pick([0xffffff, 0xe6e6e6, 0xd4d6d8, 0xf0ede8]);
  put('building', x, h / 2 + 0.3, z, w, h, d, 0, tint);
  put('parapet', x, h + 0.8, z - d / 2 + 0.3, w, 1, 0.6);
  put('parapet', x, h + 0.8, z + d / 2 - 0.3, w, 1, 0.6);
  put('parapet', x - w / 2 + 0.3, h + 0.8, z, 0.6, 1, d);
  put('parapet', x + w / 2 - 0.3, h + 0.8, z, 0.6, 1, d);
  put('parapet', x + (rand() - 0.5) * 10, h + 1.6, z + (rand() - 0.5) * 10, 5, 2.6, 4);
}
function addTree(x, z, s = 1) {
  put('trunk', x, 2 * s, z, s, 4 * s, s);
  put('leaves', x, 5.8 * s, z, 3.2 * s, 3.6 * s, 3.2 * s, rand() * 6, pick([0x3f7d32, 0x4f9140, 0x356b2c]));
}
function addStreetlight(x, z, ry) {
  put('pole', x, 4, z, 0.3, 8, 0.3);
  const dx = Math.cos(ry), dz = -Math.sin(ry);       // arm points toward the road
  put('pole', x + dx, 8, z + dz, 2.2, 0.2, 0.2, ry);
  put('lamp', x + dx * 2, 7.85, z + dz * 2, 1, 0.3, 0.6, ry);
}
function addCar(x, z, ry, y = 0) {
  const color = pick([0xc9352b, 0x2563b8, 0xf2f2f2, 0x23272b, 0xe8a317]);
  put('car', x, y + 1, z, 2.2, 0.9, 4.6, ry, color);
  put('glass', x, y + 1.8, z, 2, 0.8, 2.4, ry);
  for (const side of [-1.5, 1.5]) put('wheels', x + Math.sin(ry) * side, y + 0.55, z + Math.cos(ry) * side, 2.4, 0.8, 0.8, ry);
}
function addRoad(x, z, length, alongX) {
  if (length <= 0) return;
  const size = (l, w) => alongX ? [l, w] : [w, l];
  const [sx, sz] = size(length, CFG.road);
  put('asphalt', x, alongX ? 0.09 : 0.07, z, sx, 0.1, sz);
  for (let d = -length / 2 + 14; d < length / 2 - 14; d += 9) {
    const [mx, mz] = size(4, 0.35);
    put('paint', x + (alongX ? d : 0), 0.17, z + (alongX ? 0 : d), mx, 0.04, mz);
  }
}
function addCrossing(x, z, alongX) {          // zebra stripes across one road
  for (let o = -5; o <= 5; o += 2)
    put('paint', x + (alongX ? 0 : o), 0.18, z + (alongX ? o : 0), alongX ? 4 : 1, 0.04, alongX ? 1 : 4);
}
function addBoat(z, offset) {
  const x = riverX(z) + offset, ry = Math.atan((riverX(z + 1) - riverX(z - 1)) / 2);
  put('white', x, -1.8, z, 5, 1.6, 12, ry);
  put('bow', x + Math.sin(ry) * 8, -1.8, z + Math.cos(ry) * 8, 3.5, 1.6, 4, ry);
  put('white', x - Math.sin(ry) * 1.5, -0.1, z - Math.cos(ry) * 1.5, 3.2, 1.8, 4, ry);
}
function addBridge(z) {
  const cx = riverX(z), len = W * 2 + 40;
  put('concrete', cx, -0.55, z, len, 1.2, 19);
  addRoad(cx, z, len, true);
  for (const off of [-22, 22]) put('concrete', cx + off, -3, z, 6, 4, 17);
  for (const side of [-9, 9]) {
    put('concrete', cx, 1.6, z + side, len, 0.3, 0.4);
    for (let o = -len / 2; o <= len / 2; o += 5) put('concrete', cx + o, 0.8, z + side, 0.3, 1.6, 0.3);
  }
  addCar(cx - 20, z + 3.5, Math.PI / 2);
  addCar(cx + 25, z - 3.5, -Math.PI / 2);
}

/* ---------- City layout ---------- */
function clearOfRiver(x0, x1, z0, z1) {
  for (let z = z0; z <= z1; z += 3) {
    const [lo, hi] = corridor(z);
    if (x1 > lo && x0 < hi) return false;
  }
  return true;
}
function buildCity() {
  const P = CFG.pitch;
  for (let i = -CFG.cells; i < CFG.cells; i++) for (let k = -CFG.cells; k < CFG.cells; k++) {
    for (const dx of [24, 56]) for (const dz of [24, 56]) {
      const x = i * P + dx + (dx < 40 ? -1 : 1), z = k * P + dz + (dz < 40 ? -1 : 1);
      if (!clearOfRiver(x - 17, x + 17, z - 17, z + 17)) continue;
      put('sidewalk', x, 0.2, z, 33, 0.3, 33);
      addBuilding(x, z);
    }
  }
  for (let i = -CFG.cells; i <= CFG.cells; i++) for (let k = -CFG.cells; k < CFG.cells; k++) {
    const line = i * P, a = k * P, mid = a + P / 2, near = Math.abs(line) <= 560 && Math.abs(mid) <= 560;
    // north-south segment: only where it stays dry
    if (clearOfRiver(line - 7, line + 7, a, a + P)) {
      addRoad(line, mid, P, false);
      if (near) {
        addStreetlight(line - 8.5, mid, 0);
        addCrossing(line, a + 11, false);
        addCrossing(line, a + P - 11, false);
        if (rand() < 0.12) addCar(line + 3.5, mid + 12, Math.PI);
        if (rand() < 0.12) addCar(line - 3.5, mid - 12, 0);
      }
    }
    // east-west segment: clipped at the riverside (bridges cross separately)
    const [lo, hi] = corridor(line);
    const spans = [[a, Math.min(a + P, lo)], [Math.max(a, hi), a + P]];
    if (a >= hi || a + P <= lo) spans.splice(0, 2, [a, a + P]);
    if (CFG.bridges.includes(line)) {       // approach roads meet the bridge ends
      spans[0] = [a, Math.min(a + P, riverX(line) - W - 20)];
      spans[1] = [Math.max(a, riverX(line) + W + 20), a + P];
      if (a >= spans[1][0] || a + P <= spans[0][1]) spans.splice(0, 2, [a, a + P]);
    }
    for (const [s, e] of spans) {
      if (e - s < 4) continue;
      addRoad((s + e) / 2, line, e - s, true);
      if (near && e - s === P) {
        addStreetlight((s + e) / 2, line - 8.5, -Math.PI / 2);
        addCrossing(a + 11, line, true);
        addCrossing(a + P - 11, line, true);
      }
    }
  }
  CFG.bridges.forEach(addBridge);

  // distant skyline, reaching into the haze
  for (let x = -1600; x <= 1600; x += 80) for (let z = -2200; z <= 1600; z += 80) {
    if (Math.abs(x + 40) < EDGE && Math.abs(z + 40) < EDGE) continue;
    if (clearOfRiver(x + 10, x + 70, z + 10, z + 70)) put('building', x + 40, 11.2, z + 40, 52, 22.4, 52, 0, 0xd8dce0);
  }
}
function buildRiverside() {
  for (let z = -900; z < 900; z += 14) {
    if (CFG.bridges.some(b => Math.abs(b - z) < 16)) continue;
    for (const side of [-1, 1]) addTree(riverX(z) + side * (W + 8), z);
  }
  for (let z = -900; z <= 900; z += 90) { addBoatIfClear(z); }
  // park on the left bank
  const [z0, z1] = CFG.park;
  ribbon(at(-W - 78, 0.1), at(-W - 18, 0.1), std(0x5f9b45), z0, z1, 5);
  ribbon(at(-W - 47, 0.14), at(-W - 42, 0.14), std(0xd8c49a), z0, z1, 5);
  for (let i = 0; i < 90; i++) {
    const z = z0 + 5 + rand() * (z1 - z0 - 10), off = 22 + rand() * 52;
    if (Math.abs(off - 44.5) > 6) addTree(riverX(z) - W - off, z, 0.7 + rand() * 0.6);
  }
  for (let z = z0 + 20; z < z1; z += 30) {
    put('wood', riverX(z) - W - 40, 0.8, z, 1, 0.3, 3.5);
    put('wood', riverX(z) - W - 39.5, 1.4, z, 0.2, 0.9, 3.5);
  }
}
function addBoatIfClear(z) {
  if (Math.abs(z) < 600 && !CFG.bridges.some(b => Math.abs(b - z) < 40)) addBoat(z, rand() * 40 - 20);
}

/* ---------- Build ---------- */
const concreteRoof = std(0x77787a);
const wall = std(0xffffff, { map: facade });
batch('building', boxGeo, [wall, wall, concreteRoof, concreteRoof, wall, wall]);
batch('parapet', boxGeo, std(0x9a9a98));
batch('concrete', boxGeo, std(0xb6b2aa));
batch('sidewalk', boxGeo, std(0xbdb9b0), false);
batch('asphalt', boxGeo, std(0x3b3e42), false);
batch('paint', boxGeo, std(0xf1f1ec), false);
batch('trunk', new THREE.CylinderGeometry(0.35, 0.5, 1, 6), std(0x6b4a2f));
batch('leaves', new THREE.IcosahedronGeometry(1, 1), std(0xffffff, { flatShading: true }));
batch('pole', boxGeo, std(0x4a5055, { metalness: 0.5, roughness: 0.5 }));
batch('lamp', boxGeo, std(0xfff2c4, { emissive: 0x665522 }));
batch('car', boxGeo, std(0xffffff, { roughness: 0.35, metalness: 0.3, envMap }));
batch('glass', boxGeo, std(0x1c3040, { roughness: 0.1, metalness: 0.6, envMap }));
batch('wheels', boxGeo, std(0x151515));
batch('white', boxGeo, std(0xf7f7f4, { roughness: 0.5 }));
const bowGeo = new THREE.CylinderGeometry(0, 1, 1, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.7071, 1);
batch('bow', bowGeo, std(0xf7f7f4, { roughness: 0.5 }));
batch('wood', boxGeo, std(0x8a5a32));

buildTerrain();
buildCity();
buildRiverside();
flushBatches();

/* ---------- Loop ---------- */
// Future stages: push update(dt) functions here (player, vehicles, missions…)
const systems = [
  dt => { ripples.offset.x += dt * 0.012; ripples.offset.y += dt * 0.025; }
];
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  systems.forEach(update => update(dt));
  // keep the target inside the city, moving the camera with it
  const t = controls.target, before = t.clone();
  t.set(THREE.MathUtils.clamp(t.x, -EDGE, EDGE), 0, THREE.MathUtils.clamp(t.z, -EDGE, EDGE));
  camera.position.add(t.clone().sub(before));
  controls.update();
  sky.position.copy(camera.position);
  sun.target.position.copy(t);
  sun.position.set(t.x + 200, 500, t.z + 150);
  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
document.getElementById('status').textContent = '';

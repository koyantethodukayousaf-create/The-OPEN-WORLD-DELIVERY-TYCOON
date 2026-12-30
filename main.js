// Open World Delivery Tycoon - Stage 1: city environment

// World layout (x = along the river, z = across it). Change these to expand.
const WORLD = {
  width: 240,
  depth: 170,
  riverWidth: 30,
  roadZ: 26,
  roadWidth: 10,
  bridgeX: [-45, 45]
};

let THREE, scene, camera, renderer, controls, waterTexture;
let userMovedCamera = false;
const materials = {};

init();

async function init() {
  try {
    const test = document.createElement('canvas');
    if (!test.getContext('webgl2')) {
      fail('WebGL 2 is not available. Turn on hardware acceleration or try an up-to-date browser.');
      return;
    }

    // Dynamic imports so that a CDN failure is caught here
    THREE = await import('three');
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');

    createRenderer();
    createCamera(OrbitControls);
    createLights();
    createGround();
    createRiver();
    createRoads();
    createBridges();
    createBuildings();
    createTrees();
    createStreetlights();
    createCars();

    window.addEventListener('resize', onResize);
    renderer.setAnimationLoop(animate);

    clearTimeout(window.loadTimer);
    document.getElementById('overlay').hidden = true;
  } catch (error) {
    console.error(error);
    fail('The 3D city could not start: ' + error.message);
  }
}

function fail(text) {
  clearTimeout(window.loadTimer);
  window.showError(text);
}

/* ---------- Setup ---------- */

function createRenderer() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.getElementById('scene').appendChild(renderer.domElement);

  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    fail('The graphics context was lost. Please reload the page.');
  });

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8ecdf5);
}

function createCamera(OrbitControls) {
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 3000);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.screenSpacePanning = false; // pan along the ground
  controls.maxPolarAngle = Math.PI / 2.15; // stay above ground
  controls.minDistance = 20;
  controls.addEventListener('start', () => { userMovedCamera = true; });
  fitCity();
}

// Places the camera so the whole city is visible on any screen shape
function fitCity() {
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const distance = Math.max(135 / (tan * camera.aspect), 85 / tan) * 1.05;
  camera.position.set(0, distance * 0.72, distance * 0.69);
  controls.target.set(0, 0, 0);
  controls.maxDistance = Math.max(600, distance * 1.5);
  controls.update();
}

function createLights() {
  scene.add(new THREE.HemisphereLight(0xcfe9ff, 0x567a3a, 1.4));

  const sun = new THREE.DirectionalLight(0xfff0d0, 2.2);
  sun.position.set(80, 140, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, far: 400 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
}

/* ---------- Helpers ---------- */

function mat(color) {
  if (!materials[color]) {
    materials[color] = new THREE.MeshLambertMaterial({ color });
  }
  return materials[color];
}

function addMesh(geometry, material, x, y, z, parent = scene) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addBox(w, h, d, color, x, y, z, parent) {
  return addMesh(new THREE.BoxGeometry(w, h, d), mat(color), x, y, z, parent);
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/* ---------- Ground, river, roads ---------- */

function createGround() {
  addBox(WORLD.width, 4, WORLD.depth, 0x6fae45, 0, -2, 0);
}

function createRiver() {
  waterTexture = canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = '#2383cf';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#5fb0e8';
    for (let i = 0; i < 18; i++) {
      ctx.fillRect((i * 53) % 110, (i * 29) % 126, 16, 2);
    }
  });
  waterTexture.repeat.set(8, 1);

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD.width, WORLD.riverWidth),
    new THREE.MeshLambertMaterial({ map: waterTexture })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.05;
  water.receiveShadow = true;
  scene.add(water);

  // Stone embankments
  for (const side of [-1, 1]) {
    addBox(WORLD.width, 0.8, 1, 0xb8b2a4, 0, 0.2, side * (WORLD.riverWidth / 2 + 0.5));
  }
}

function createRoads() {
  const { width, depth, roadZ, roadWidth, bridgeX } = WORLD;
  const road = 0x3b3f45;
  const walk = 0xc9c6bd;

  for (const side of [-1, 1]) {
    addBox(width, 0.2, roadWidth, road, 0, 0.1, side * roadZ);
    for (let x = -width / 2 + 4; x < width / 2; x += 8) {
      addBox(3.5, 0.05, 0.35, 0xffffff, x, 0.22, side * roadZ);
    }

    // Sidewalks, with gaps where the bridge roads pass
    for (const [from, to] of [[-120, -50], [-40, 40], [50, 120]]) {
      addBox(to - from, 0.3, 5, walk, (from + to) / 2, 0.15, side * 18.5);
      addBox(to - from, 0.3, 4, walk, (from + to) / 2, 0.15, side * 33);
    }

    // Streets leading from the bridges into the city
    const start = roadZ + roadWidth / 2;
    const length = depth / 2 - start;
    for (const x of bridgeX) {
      addBox(roadWidth, 0.2, length, road, x, 0.1, side * (start + length / 2));
    }
  }
}

function createBridges() {
  const span = 2 * (WORLD.roadZ - WORLD.roadWidth / 2);

  for (const x of WORLD.bridgeX) {
    addBox(WORLD.roadWidth, 0.2, span, 0x3b3f45, x, 0.1, 0);
    addBox(WORLD.roadWidth + 2, 1, WORLD.riverWidth + 2, 0x8d8a85, x, -0.42, 0);

    for (const side of [-1, 1]) {
      const edge = x + side * (WORLD.roadWidth / 2 + 0.5);
      addBox(0.6, 0.6, WORLD.riverWidth + 2, 0xc0392b, edge, 2, 0);
      for (let z = -15; z <= 15; z += 5) {
        addBox(0.5, 2, 0.5, 0xc0392b, edge, 0.9, z);
      }
      // Two towers per side make the bridges easy to find
      for (const z of [-10, 10]) {
        addBox(1.2, 9, 1.2, 0xc0392b, edge, 4.5, z);
      }
    }
  }
}

/* ---------- City objects ---------- */

function createBuildings() {
  const windows = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#274a66';
    ctx.fillRect(14, 14, 36, 36);
  });
  const greys = [0x9aa0a6, 0xb4b8bc, 0x82888f, 0xa8a5a0];
  const walls = greys.map((color) => new THREE.MeshLambertMaterial({ color, map: windows }));

  let index = 0;
  for (const z of [-68, -47, 47, 68]) {
    for (let x = -108; x <= 108; x += 18) {
      if (WORLD.bridgeX.some((b) => Math.abs(x - b) < 13)) continue;

      index++;
      const w = 10 + (index % 3) * 2;
      const d = 10 + (index % 2) * 3;
      const h = 9 + ((index * 7) % 6) * 4;

      // Repeat the window texture to match each face's size
      const geometry = new THREE.BoxGeometry(w, h, d);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const faceWidth = i < 8 ? d : w; // first 8 vertices are the x-facing sides
        uv.setXY(i, uv.getX(i) * Math.round(faceWidth / 3), uv.getY(i) * Math.round(h / 4));
      }

      const wall = walls[index % walls.length];
      const roof = mat(0x5d6268);
      addMesh(geometry, [wall, wall, roof, roof, wall, wall], x, h / 2, z);
      addBox(w * 0.4, 1.2, d * 0.4, 0x6d7278, x, h + 0.6, z);
    }
  }
}

function createTrees() {
  const trunk = new THREE.CylinderGeometry(0.3, 0.45, 2, 6);
  const crown = new THREE.IcosahedronGeometry(1.7, 0);

  for (const side of [-1, 1]) {
    for (let x = -114; x <= 114; x += 9) {
      if (WORLD.bridgeX.some((b) => Math.abs(x - b) < 8)) continue;
      addMesh(trunk, mat(0x7a5230), x, 1.3, side * 18);
      addMesh(crown, mat(x % 2 ? 0x2f7d32 : 0x3f9142), x, 3.5, side * 18);
    }
  }
}

function createStreetlights() {
  const pole = new THREE.CylinderGeometry(0.12, 0.18, 5, 6);
  const lamp = new THREE.SphereGeometry(0.45, 8, 6);
  const glow = new THREE.MeshBasicMaterial({ color: 0xffe38a });

  for (const z of [-32, -20.2, 20.2, 32]) {
    for (let x = -109.5; x <= 110; x += 18) {
      if (WORLD.bridgeX.some((b) => Math.abs(x - b) < 7)) continue;
      addMesh(pole, mat(0x2c3036), x, 2.8, z);
      addMesh(lamp, glow, x, 5.5, z);
    }
  }
}

function createCar(color, x, z) {
  const car = new THREE.Group();
  addBox(4.4, 1, 2.2, color, 0, 1, 0, car);
  addBox(2.2, 0.9, 2, 0xdcefff, -0.3, 1.9, 0, car);

  const wheel = new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10);
  wheel.rotateX(Math.PI / 2);
  for (const wx of [-1.4, 1.4]) {
    for (const wz of [-1.1, 1.1]) {
      addMesh(wheel, mat(0x17181a), wx, 0.75, wz, car);
    }
  }

  car.position.set(x, 0, z);
  scene.add(car);
  return car;
}

// Parked in their lanes for now; keep the returned groups when adding traffic
function createCars() {
  createCar(0xe74c3c, -85, -23.5);
  createCar(0xf2b705, -15, -28.5);
  createCar(0x2d6cdf, 70, -23.5);
  createCar(0xffffff, -65, 28.5);
  createCar(0x8e44ad, 12, 23.5);
  createCar(0xe67e22, 95, 28.5);
}

/* ---------- Loop and resize ---------- */

function animate(time) {
  waterTexture.offset.x = (time * 0.00002) % 1;
  controls.update();
  renderer.render(scene, camera);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (!userMovedCamera) fitCity();
}

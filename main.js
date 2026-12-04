import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import * as CANNON from 'cannon-es';

/* ============ CONFIG ============ */
const K = 1.6;
const FIELD_L = 110 * K, FIELD_W = 53 * K;
const GL = 45 * K, SL = 26.5 * K;
const BALL_G = 10;
const CHAR_SCALE = 0.011;
const NAV_BOUND_RADIUS = 88 * K; // límite invisible de navegación

const ASSETS = {
  character: 'assets/models/character.fbx',
  hdr:       'assets/hdr/sky.jpg',
  audio:     'assets/audio/musica.mp3',
  playbook:  'assets/img/jugadas.jpg',
  skins: {
    home: { fallbackColor: 0xc92536 },
    away: { fallbackColor: 0x2563eb }
  },
  animations: {
    walk:   'assets/models/walk.fbx',
    run:    'assets/models/run.fbx',
    throw:  'assets/models/throw.fbx',
    catch:  'assets/models/catch.fbx',
    tackle: 'assets/models/tackle.fbx',
  },
};

const SPEEDS = { walk: 16, run: 36 };
const ANIM_SPEED = { walk: 2.4, run: 2.6, throw: 1.35, catch: 1.25, tackle: 1.2 };
const ONCE = ['throw', 'catch', 'tackle'];
const QUARTER_SECONDS = 75;
const DEF_SPEED = 26.5;

const missing = new Set();
function reportMissing() {
  const el = document.getElementById('avisos');
  if (!missing.size) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = 'Recursos opcionales no encontrados: ' + [...missing].join(', ') + '. Respaldo activo.';
}

const stage = document.getElementById('stage');
const estadoEl = document.getElementById('estado');
const vrStatusEl = document.getElementById('vr-status');

/* ============ ESCENA / RENDER / CÁMARA / WEBXR ============ */
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x101c28, 0.0042);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.xr.enabled = true;
stage.appendChild(renderer.domElement);

const vrBtn = VRButton.createButton(renderer);
document.getElementById('vr-btn-container').appendChild(vrBtn);

const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 600);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 2;
controls.maxDistance = 55;
controls.maxPolarAngle = Math.PI / 2 - 0.04;

// Rig de 1ª persona del Quarterback en VR
const xrRig = new THREE.Group();
scene.add(xrRig);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* ============ TECHO / CIELO NOCTURNO CON TEXTURA (ESTRELLAS + LUNA) ============ */
function nightSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 1024;
  const g = c.getContext('2d');

  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0.0, '#040814');
  grad.addColorStop(0.45, '#0b162c');
  grad.addColorStop(0.8, '#172842');
  grad.addColorStop(1.0, '#12221a');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 900; i++) {
    const x = rand() * c.width;
    const y = rand() * c.height * 0.72;
    const r = 0.6 + rand() * 1.9;
    const alpha = 0.35 + rand() * 0.65;
    g.fillStyle = `rgba(240, 248, 255, ${alpha.toFixed(2)})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const moonX = c.width * 0.74, moonY = c.height * 0.22;
  const halo = g.createRadialGradient(moonX, moonY, 18, moonX, moonY, 130);
  halo.addColorStop(0, 'rgba(255, 248, 214, 0.55)');
  halo.addColorStop(1, 'rgba(255, 248, 214, 0)');
  g.fillStyle = halo;
  g.beginPath(); g.arc(moonX, moonY, 130, 0, Math.PI * 2); g.fill();

  g.fillStyle = '#fff6d6';
  g.beginPath(); g.arc(moonX, moonY, 36, 0, Math.PI * 2); g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(320, 40, 24),
  new THREE.MeshBasicMaterial({ map: nightSkyTexture(), side: THREE.BackSide, depthWrite: false })
);
scene.add(skyDome);

/* ============ HDR / ENTORNO 360° ============ */
scene.background = new THREE.Color(0x0b162c);
{
  const onEnvLoad = (tex, isSRGB = false) => {
    tex.mapping = THREE.EquirectangularReflectionMapping;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    scene.environment = tex;
    scene.environmentIntensity = 0.45;
  };
  if (/\.hdr$/i.test(ASSETS.hdr)) {
    new RGBELoader().load(ASSETS.hdr, (t) => onEnvLoad(t, false), undefined, () => { missing.add(ASSETS.hdr); reportMissing(); });
  } else {
    new THREE.TextureLoader().load(ASSETS.hdr, (t) => onEnvLoad(t, true), undefined, () => { missing.add(ASSETS.hdr); reportMissing(); });
  }
}

/* ============ ILUMINACIÓN ============ */
scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x1a3820, 0.6));
const sun = new THREE.DirectionalLight(0xffdfa8, 1.35);
sun.position.set(-40, 55, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 220 });
scene.add(sun);

[[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], i) => {
  const px = sx * 60 * K, pz = sz * 33 * K;
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.5, 24, 10),
    new THREE.MeshStandardMaterial({ color: 0x555a60, metalness: 0.6, roughness: 0.5 })
  );
  pole.position.set(px, 12, pz); pole.castShadow = true; scene.add(pole);

  const head = new THREE.Mesh(
    new THREE.BoxGeometry(4, 2, 0.6),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe8a3, emissiveIntensity: 2 })
  );
  head.position.set(px, 24.5, pz); head.lookAt(0, 0, 0); scene.add(head);

  const spot = new THREE.SpotLight(0xfff2cc, 1200 * K * K, 0, 0.75, 0.5, 2);
  spot.position.set(px, 24, pz); spot.target.position.set(0, 0, 0);
  if (i === 0) { spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); }
  scene.add(spot, spot.target);
});

/* ============ PISO: CAMPO + ZONAS DE PASTO TEXTURIZADO ============ */
function fieldTexture() {
  const c = document.createElement('canvas');
  c.width = 2200; c.height = 1060;
  const g = c.getContext('2d');
  for (let i = 0; i < 22; i++) {
    g.fillStyle = i % 2 ? '#2b7a2e' : '#368a39';
    g.fillRect(i * 100, 0, 100, 1060);
  }
  g.fillStyle = '#7a1620'; g.fillRect(0, 0, 200, 1060);
  g.fillStyle = '#1e4fd6'; g.fillRect(2000, 0, 200, 1060);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 6;
  for (let i = 2; i <= 20; i++) {
    g.beginPath(); g.moveTo(i * 100, 0); g.lineTo(i * 100, 1060); g.stroke();
  }
  g.lineWidth = 3;
  for (let x = 220; x < 2000; x += 20) {
    g.beginPath(); g.moveTo(x, 440); g.lineTo(x, 470); g.moveTo(x, 590); g.lineTo(x, 620); g.stroke();
  }
  g.lineWidth = 14; g.strokeRect(7, 7, 2186, 1046);
  g.font = 'bold 90px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [10, 20, 30, 40, 50, 40, 30, 20, 10].forEach((n, k) => {
    g.fillText(n, 300 + k * 200, 170); g.fillText(n, 300 + k * 200, 890);
  });
  g.save(); g.font = 'bold 110px Arial'; g.translate(100, 530); g.rotate(-Math.PI / 2); g.fillText('GRIDIRON', 0, 0); g.restore();
  g.save(); g.font = 'bold 110px Arial'; g.translate(2100, 530); g.rotate(Math.PI / 2); g.fillText('NIGHT VR', 0, 0); g.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function outerGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#1b3622'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4500; i++) {
    const x = (i * 73) % 512, y = (i * 137) % 512;
    g.fillStyle = i % 3 === 0 ? '#264a2d' : i % 3 === 1 ? '#142919' : '#35582e';
    g.fillRect(x, y, 2, 5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(48, 48);
  return tex;
}

const field = new THREE.Mesh(
  new THREE.PlaneGeometry(FIELD_L, FIELD_W),
  new THREE.MeshStandardMaterial({ map: fieldTexture(), roughness: 0.92 })
);
field.rotation.x = -Math.PI / 2; field.receiveShadow = true; scene.add(field);

const outer = new THREE.Mesh(
  new THREE.PlaneGeometry(800, 800),
  new THREE.MeshStandardMaterial({ map: outerGrassTexture(), roughness: 0.98 })
);
outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; scene.add(outer);

/* ============ LÍMITES INVISIBLES DE NAVEGACIÓN ============ */
function enforceNavBoundary(x, z) {
  const dist = Math.hypot(x, z);
  if (dist > NAV_BOUND_RADIUS) {
    const scale = NAV_BOUND_RADIUS / dist;
    return [x * scale, z * scale];
  }
  return [x, z];
}

<<<<<<< HEAD
/* ============ TEXTURA PROCEDURAL DE BALÓN NFL (COSTURAS Y FRANJAS) ============ */
function nflBallTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');

  g.fillStyle = '#733818';
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 3000; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53) % 256;
    g.fillStyle = i % 2 === 0 ? 'rgba(40,16,5,0.22)' : 'rgba(155,88,42,0.16)';
    g.fillRect(x, y, 2, 2);
  }

  g.fillStyle = '#f4f6f0';
  g.fillRect(62, 0, 14, 256);
  g.fillRect(436, 0, 14, 256);

  g.fillStyle = '#ffffff';
  g.fillRect(184, 122, 144, 12);
  for (let lx = 196; lx <= 316; lx += 18) {
    g.fillRect(lx, 102, 7, 52);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

=======
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
/* ============ OBJETOS 3D DEL ESCENARIO ============ */
const ambientProps = [];
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a2e1b, roughness: 0.9 });
const foliageDarkMat = new THREE.MeshStandardMaterial({ color: 0x164224, roughness: 0.85 });
const foliageBrightMat = new THREE.MeshStandardMaterial({ color: 0x235e32, roughness: 0.8 });

function addTree(x, z, s = 1) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * s, 0.55 * s, 3.2 * s, 8), trunkMat);
  trunk.position.y = 1.6 * s; trunk.castShadow = true;
  const crown = new THREE.Mesh(new THREE.ConeGeometry(2.2 * s, 5.2 * s, 10), foliageDarkMat);
  crown.position.y = 5.2 * s; crown.castShadow = true;
  tree.add(trunk, crown); tree.position.set(x, 0, z); scene.add(tree);
}

function addBush(x, z, s = 1) {
  const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1 * s, 1), foliageBrightMat);
  bush.scale.set(1.25, 0.75, 1.1); bush.position.set(x, 0.65 * s, z); bush.castShadow = true; scene.add(bush);
}

[
  [-105, -55, 1.2], [-85, -62, 0.95], [85, -62, 1.15], [105, -52, 1.0],
  [-105, 55, 1.1], [-80, 64, 1.25], [82, 64, 0.9], [106, 54, 1.2],
].forEach(([x, z, s]) => addTree(x, z, s));

[
  [-92, -48, 1.1], [-72, -52, 0.9], [72, -52, 1.0], [92, -48, 1.15],
  [-92, 48, 1.0], [-70, 52, 1.2], [70, 52, 0.95], [92, 48, 1.1],
].forEach(([x, z, s]) => addBush(x, z, s));

const propBallMat = new THREE.MeshStandardMaterial({ color: 0x8b4513, roughness: 0.6, metalness: 0.1 });
[[-GL - 8 * K, -SL - 4 * K], [GL + 8 * K, -SL - 4 * K], [-GL - 8 * K, SL + 4 * K], [GL + 8 * K, SL + 4 * K]].forEach(([bx, bz], idx) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), propBallMat);
  m.scale.set(1.7, 1, 1); m.position.set(bx, 1.8, bz); m.castShadow = true; scene.add(m);
  ambientProps.push({ mesh: m, baseY: 1.8, phase: idx * 1.4 });
});

/* ============ FÍSICA ============ */
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -20, 0) });
world.defaultContactMaterial.friction = 0.15;
world.defaultContactMaterial.restitution = 0.1;
world.solver.iterations = 14;
world.allowSleep = false;

const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(ground);

const HX = FIELD_L / 2 + 2, HZ = FIELD_W / 2 + 1.5;
[[HX, 0, 0.5, 10, HZ], [-HX, 0, 0.5, 10, HZ], [0, HZ, HX, 10, 0.5], [0, -HZ, HX, 10, 0.5]].forEach(([x, z, hx, hy, hz]) => {
  const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) });
  b.position.set(x, hy, z); world.addBody(b);
});

const boardMat = new THREE.MeshStandardMaterial({ color: 0x1e4fd6, roughness: 0.6 });
[[0, HZ], [0, -HZ]].forEach(([x, z]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(HX * 2, 1.3, 0.4), boardMat);
  m.position.set(x, 0.65, z); m.castShadow = true; scene.add(m);
});
[[HX, 0], [-HX, 0]].forEach(([x, z]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.3, HZ * 2), boardMat);
  m.position.set(x, 0.65, z); m.castShadow = true; scene.add(m);
});

const standMat = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.9 });
for (let i = 0; i < 6; i++) {
  [1, -1].forEach(s => {
    const t = new THREE.Mesh(new THREE.BoxGeometry(HX * 2, 1.2 * (i + 1), 2.5), standMat);
    t.position.set(0, 0.6 * (i + 1), s * (HZ + 2 + i * 2.5)); t.receiveShadow = true; scene.add(t);
  });
}

const yellow = new THREE.MeshStandardMaterial({ color: 0xffd400, metalness: 0.4, roughness: 0.4 });
[-1, 1].forEach(s => {
  const x = s * (FIELD_L / 2 - 0.5);
  const post = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 4, 8), yellow); stem.position.y = 2;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 6.2), yellow); bar.position.y = 4;
  const u1 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 8), yellow); u1.position.set(0, 7, 3.1);
  const u2 = u1.clone(); u2.position.z = -3.1;
  post.add(stem, bar, u1, u2); post.position.set(x, 0, 0); post.traverse(o => { o.castShadow = true; }); scene.add(post);
  const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(0.2, 2, 0.2)) });
  b.position.set(x, 2, 0); world.addBody(b);
});

/* ============ BALÓN, BANDERINES Y LÍNEAS ============ */
const dynamics = [];
function addDynamic(mesh, shape, mass, pos) {
  mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
  const body = new CANNON.Body({ mass, shape, linearDamping: 0.3, angularDamping: 0.4 });
  body.position.set(...pos); world.addBody(body);
  dynamics.push({ mesh, body }); return body;
}

const groundMat = new CANNON.Material('suelo'), ballPhys = new CANNON.Material('balon'), noFric = new CANNON.Material('jugador');
ground.material = groundMat;
world.addContactMaterial(new CANNON.ContactMaterial(ballPhys, groundMat, { friction: 0.7, restitution: 0.4 }));
world.addContactMaterial(new CANNON.ContactMaterial(ballPhys, noFric, { friction: 0.3, restitution: 0.15 }));
world.addContactMaterial(new CANNON.ContactMaterial(noFric, groundMat, { friction: 0.1, restitution: 0 }));
world.addContactMaterial(new CANNON.ContactMaterial(noFric, noFric, { friction: 0, restitution: 0 }));

const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(0.17, 20, 14),
  new THREE.MeshStandardMaterial({ color: 0x6b3a1e, roughness: 0.7 })
);
ballMesh.scale.set(1.75, 1, 1);
const ball = addDynamic(ballMesh, new CANNON.Sphere(0.22), 0.45, [0, 0.5, 0]);
ball.material = ballPhys; ball.linearDamping = 0.03; ball.angularDamping = 0.7;
world.addEventListener('preStep', () => {
  if (!G.hasBall) ball.force.y += ball.mass * (20 - BALL_G);
});

const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.5 });
[[GL, SL], [GL, -SL], [-GL, SL], [-GL, -SL], [GL + 10 * K, SL], [GL + 10 * K, -SL], [-GL - 10 * K, SL], [-GL - 10 * K, -SL]].forEach(([x, z]) =>
  addDynamic(
    new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 1.0, 12), coneMat),
    new CANNON.Box(new CANNON.Vec3(0.2, 0.5, 0.2)),
    0.6,
    [x, 0.6, z]
  )
);

function makeLine(color) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.4, FIELD_W),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 })
  );
  m.rotation.x = -Math.PI / 2; m.position.y = 0.05; m.visible = false; scene.add(m); return m;
}
const losLine = makeLine(0x2d7dff);
const ltgLine = makeLine(0xffd400);

/* ============ UNIFORMES Y PERSONAJES ============ */
function applySkinTextures(model, skinPack) {
  const tint = new THREE.Color(skinPack ? skinPack.fallbackColor : 0xffffff);
  model.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => {
      if (m.color) m.color.lerp(tint, 0.92);
      if ('emissive' in m && m.emissive) {
        m.emissive.copy(tint);
        m.emissiveIntensity = 0.22;
      }
      m.needsUpdate = true;
    });
  });
}

function makeArticulatedRig(colorHex, scale = 1) {
  const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.55 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a78b, roughness: 0.7 });
  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.95 * scale; root.add(hips);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62 * scale, 0.72 * scale, 0.34 * scale), mat); torso.position.y = 0.36 * scale; hips.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23 * scale, 14, 12), skinMat); head.position.y = 0.92 * scale; hips.add(head);
  const armGeo = new THREE.BoxGeometry(0.18 * scale, 0.62 * scale, 0.18 * scale);
  const armL = new THREE.Mesh(armGeo, mat); armL.position.set(-0.44 * scale, 0.36 * scale, 0);
  const armR = new THREE.Mesh(armGeo, mat); armR.position.set(0.44 * scale, 0.36 * scale, 0);
  hips.add(armL, armR);
  const legGeo = new THREE.BoxGeometry(0.22 * scale, 0.75 * scale, 0.22 * scale);
  const legL = new THREE.Mesh(legGeo, mat); legL.position.set(-0.18 * scale, -0.42 * scale, 0);
  const legR = new THREE.Mesh(legGeo, mat); legR.position.set(0.18 * scale, -0.42 * scale, 0);
  hips.add(legL, legR);
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, hips, armL, armR, legL, legR, phase: Math.random() * Math.PI * 2 };
}

function cloneSkinnedModel(source) {
  const clone = source.clone(true);
  const cloneBones = new Map();
  clone.traverse(o => { if (o.isBone) cloneBones.set(o.name, o); });
  clone.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const orig = source.getObjectByProperty('uuid', o.userData.sourceUuid) || null;
    const bones = [];
    if (o.skeleton && o.skeleton.bones) {
      for (const b of o.skeleton.bones) bones.push(cloneBones.get(b.name) || b);
    }
    const newSkeleton = new THREE.Skeleton(bones, o.skeleton ? o.skeleton.boneInverses : undefined);
    o.bind(newSkeleton, o.bindMatrix);
    if (orig && orig.material) {
      o.material = Array.isArray(orig.material) ? orig.material.map(m => m.clone()) : orig.material.clone();
    }
  });
  return clone;
}

function applyProceduralMotion(rig, animName, dt) {
  if (!rig) return;
  rig.phase += dt * (animName === 'run' ? 22 : animName === 'walk' ? 13 : 2.5);
  const s = Math.sin(rig.phase), c = Math.cos(rig.phase);
  rig.hips.rotation.set(0, 0, 0); rig.hips.position.y = 0.95;
  rig.armL.rotation.set(0, 0, 0.14); rig.armR.rotation.set(0, 0, -0.14);
  rig.legL.rotation.set(0, 0, 0); rig.legR.rotation.set(0, 0, 0);

  if (animName === 'walk' || animName === 'run') {
    const amp = animName === 'run' ? 0.95 : 0.55;
    rig.legL.rotation.x = s * amp; rig.legR.rotation.x = -s * amp;
    rig.armL.rotation.x = -s * amp * 0.85; rig.armR.rotation.x = s * amp * 0.85;
    rig.hips.position.y = 0.95 + Math.abs(c) * (animName === 'run' ? 0.12 : 0.05);
  } else if (animName === 'throw') {
    rig.hips.rotation.y = 0.45; rig.armR.rotation.x = -2.5; rig.armR.rotation.z = -0.4; rig.armL.rotation.x = 0.5;
  } else if (animName === 'catch') {
    rig.hips.rotation.x = 0.22; rig.armL.rotation.x = -1.75; rig.armR.rotation.x = -1.75; rig.armL.rotation.z = 0.25; rig.armR.rotation.z = -0.25;
  } else if (animName === 'tackle') {
    rig.hips.rotation.x = 1.15; rig.hips.position.y = 0.55; rig.armL.rotation.x = -1.4; rig.armR.rotation.x = -1.4;
  } else {
    // Postura atlética lista en espera (brazos abajo, ligera respiración)
    rig.hips.rotation.x = 0.12;
    rig.hips.position.y = 0.92 + s * 0.015;
    rig.armL.rotation.x = -0.25;
    rig.armR.rotation.x = -0.25;
  }
}

/* ============ ICONOS FLOTANTES ESTILO MADDEN SOBRE RECEPTORES ============ */
const RECEIVER_ICONS = {
  5: { vr: 'HB', pc: 'HB', color: '#10b981', posLabel: 'HB' },
  6: { vr: 'X',  pc: 'F',  color: '#2563eb', posLabel: 'WR1' },
  7: { vr: 'Y',  pc: 'G',  color: '#f59e0b', posLabel: 'WR2' },
  8: { vr: 'B',  pc: 'H',  color: '#ef4444', posLabel: 'TE' },
  9: { vr: 'LT', pc: 'J',  color: '#8b5cf6', posLabel: 'SLOT' },
};

function makeMaddenBadgeSprite(mainText, subLabel, bgHex) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');

  g.fillStyle = 'rgba(0, 0, 0, 0.55)';
  g.beginPath();
  g.arc(128, 120, 82, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = bgHex;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(128, 114, 74, 0, Math.PI * 2);
  g.fill();
  g.stroke();

  g.fillStyle = '#ffffff';
  g.font = mainText.length > 1 ? '900 58px Arial' : '900 84px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(mainText, 128, 116);

  g.fillStyle = 'rgba(8, 18, 13, 0.92)';
  g.strokeStyle = '#f5c842';
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(62, 196, 132, 44, 12);
  g.fill();
  g.stroke();

  g.fillStyle = '#f5c842';
  g.font = 'bold 26px Arial';
  g.fillText(subLabel, 128, 220);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.5, 1.5, 1);
  sprite.position.set(0, 2.85, 0);
  sprite.renderOrder = 998;
  sprite.visible = false;
  return sprite;
}

/* ============ JUGADORES 11 vs 11 ============ */
function makeAIUnit(team, colorHex, scale = 1) {
  const g = new THREE.Group();
  const fallbackRig = makeArticulatedRig(colorHex, scale);
  g.add(fallbackRig.root);
  scene.add(g);

  const targetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1.15, 24),
    new THREE.MeshBasicMaterial({ color: 0xf2c94c, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
  );
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.position.y = 0.08;
  targetRing.visible = false;
  g.add(targetRing);

  const b = new CANNON.Body({
    mass: 80 * scale,
    shape: new CANNON.Box(new CANNON.Vec3(0.4 * scale, 1, 0.4 * scale)),
    fixedRotation: true,
    linearDamping: 0.2
  });
  b.material = noFric; b.position.set(0, 1.05, 0); world.addBody(b);

  return {
    g, b, targetRing, vrBadge: null, pcBadge: null,
    heading: 0, mode: 'block', waypoints: [], stepIdx: 0, pos: '',
    team, colorHex, scale, fallbackRig,
    mixer: null, actions: {}, currentAnim: '', oneShotTimer: 0, currentAction: null
  };
}

const DEF_ROSTER = [
  { pos: 'LDE', scale: 1.06 }, { pos: 'LDT', scale: 1.08 }, { pos: 'RDT', scale: 1.08 }, { pos: 'RDE', scale: 1.06 },
  { pos: 'MLB', scale: 1.02 }, { pos: 'WLB', scale: 1.02 },
  { pos: 'LCB', scale: 1.0 },  { pos: 'RCB', scale: 1.0 },  { pos: 'SS',  scale: 1.0 },  { pos: 'FS',  scale: 1.0 },  { pos: 'NCB', scale: 1.0 },
];
const defenders = DEF_ROSTER.map(({ pos, scale }) => {
  const a = makeAIUnit('away', ASSETS.skins.away.fallbackColor, scale);
  a.pos = pos;
  return a;
});

const OFF_ROSTER = [
  { pos: 'LT',  scale: 1.08 }, { pos: 'LG',  scale: 1.08 }, { pos: 'C',   scale: 1.08 }, { pos: 'RG',  scale: 1.08 }, { pos: 'RT',  scale: 1.08 },
  { pos: 'HB',  scale: 1.0 },  { pos: 'WR1', scale: 1.0 },  { pos: 'WR2', scale: 1.0 },  { pos: 'TE',  scale: 1.03 }, { pos: 'SWR', scale: 1.0 },
];
const mates = OFF_ROSTER.map(({ pos, scale }, idx) => {
  const a = makeAIUnit('home', ASSETS.skins.home.fallbackColor, scale);
  a.pos = pos;
  const iconCfg = RECEIVER_ICONS[idx];
  if (iconCfg) {
    a.vrBadge = makeMaddenBadgeSprite(iconCfg.vr, iconCfg.posLabel, iconCfg.color);
    a.pcBadge = makeMaddenBadgeSprite(iconCfg.pc, iconCfg.posLabel, iconCfg.color);
    a.g.add(a.vrBadge, a.pcBadge);
  }
  return a;
});
const allAI = [...defenders, ...mates];

function setAIAnim(a, name, duration = 0.75) {
  if (!name) return;
  const isOneShot = ONCE.includes(name);
  if (isOneShot) a.oneShotTimer = Math.max(a.oneShotTimer, duration);
  else if (a.oneShotTimer > 0) return;

  if (a.currentAnim === name && !isOneShot) return;
  a.currentAnim = name;

  if (a.mixer && a.actions[name]) {
    const next = a.actions[name];
    if (next !== a.currentAction) {
      next.reset().fadeIn(0.14).play();
      if (a.currentAction && a.currentAction !== next) a.currentAction.fadeOut(0.14);
      a.currentAction = next;
    }
  }
}

function putAI(a, x, z, h = 0) {
  a.b.position.set(x, 1.05, z); a.b.velocity.set(0, 0, 0);
  a.heading = h; a.mode = 'block'; a.waypoints = []; a.stepIdx = 0;
  a.oneShotTimer = 0; a.currentAnim = '';
  setAIAnim(a, 'idle');
}

function pursue(a, tx, tz, spd) {
  const dx = tx - a.b.position.x, dz = tz - a.b.position.z, d = Math.hypot(dx, dz);
  if (d > 0.35) {
    a.b.velocity.x = dx / d * spd; a.b.velocity.z = dz / d * spd;
    a.heading = Math.atan2(dx, dz); setAIAnim(a, 'run');
  } else {
    a.b.velocity.x = 0; a.b.velocity.z = 0; setAIAnim(a, 'idle');
  }
}

function nearest(a, list) {
  let best = list[0], bd = 1e9;
  for (const o of list) {
    const d = Math.hypot(o.b.position.x - a.b.position.x, o.b.position.z - a.b.position.z);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/* ============ PERSONAJE PRINCIPAL (QUARTERBACK) ============ */
const player = new THREE.Group();
scene.add(player);
const pFallbackRig = makeArticulatedRig(ASSETS.skins.home.fallbackColor, 1);
player.add(pFallbackRig.root);

const pBody = new CANNON.Body({
  mass: 75,
  shape: new CANNON.Box(new CANNON.Vec3(0.4, 1, 0.4)),
  fixedRotation: true,
  linearDamping: 0.05
});
pBody.material = noFric;
pBody.position.set(-33, 1.05, 0);
world.addBody(pBody);

let mixer = null, current = null;
const actions = {};
let heading = Math.PI / 2, targetHeading = heading;
let playerOneShot = '';
let playerOneShotTimer = 0;
let hasSkinnedPlayer = false;

// Evita la T-pose cuando un personaje está detenido usando un frame neutro de walk congelado
function attachSkinnedClips(targetMixer, targetActions, clipsByName) {
  for (const [name, clip] of Object.entries(clipsByName)) {
    if (!clip) continue;
    const act = targetMixer.clipAction(clip);
    if (ONCE.includes(name)) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
    act.timeScale = ANIM_SPEED[name] ?? 1;
    targetActions[name] = act;
  }
  if (!targetActions.idle && clipsByName.walk) {
    const idleClip = clipsByName.walk.clone();
    idleClip.name = 'idle';
    const idleAct = targetMixer.clipAction(idleClip);
    idleAct.time = clipsByName.walk.duration * 0.25; // brazos abajo, postura natural de pie
    idleAct.timeScale = 0;
    targetActions.idle = idleAct;
  }
}

async function initPlayer() {
  const loader = new FBXLoader();
  let baseModel = null;
  const loadedClips = {};

  try {
    baseModel = await loader.loadAsync(ASSETS.character);
    baseModel.scale.setScalar(CHAR_SCALE);
    baseModel.traverse(o => {
      o.userData.sourceUuid = o.uuid;
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        if (o.material) o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
      }
    });
    applySkinTextures(baseModel, ASSETS.skins.home);

    player.remove(pFallbackRig.root);
    player.add(baseModel);
    hasSkinnedPlayer = true;
    mixer = new THREE.AnimationMixer(baseModel);
  } catch (e) {
    missing.add(ASSETS.character);
    estadoEl.textContent = 'personaje articulado';
  }

  for (const [name, url] of Object.entries(ASSETS.animations)) {
    try {
      const f = await loader.loadAsync(url);
      if (f.animations && f.animations[0]) {
        const clip = f.animations[0].clone();
        clip.name = name;
        loadedClips[name] = clip;
      }
    } catch (e) {
      missing.add(url);
    }
  }

  if (mixer) {
    attachSkinnedClips(mixer, actions, loadedClips);
    const startClip = actions.idle ? 'idle' : Object.keys(actions)[0];
    if (startClip) {
      current = actions[startClip];
      current.play();
      estadoEl.textContent = startClip;
    }
  }

  if (baseModel) {
    for (const unit of allAI) {
      const clone = cloneSkinnedModel(baseModel);
      clone.scale.setScalar(CHAR_SCALE * unit.scale);
      applySkinTextures(clone, unit.team === 'home' ? ASSETS.skins.home : ASSETS.skins.away);
      unit.g.remove(unit.fallbackRig.root);
      unit.g.add(clone);
      unit.mixer = new THREE.AnimationMixer(clone);
      attachSkinnedClips(unit.mixer, unit.actions, loadedClips);
      setAIAnim(unit, 'idle');
    }
  }
}

function play(name) {
  if (!mixer) { estadoEl.textContent = name; return; }
  const next = actions[name];
  if (!next) { estadoEl.textContent = name; return; }
  if (next === current && !ONCE.includes(name)) return;
  next.reset().fadeIn(0.15).play();
  if (name === 'idle' && next.getClip()) {
    next.time = next.getClip().duration * 0.25;
  }
  if (current && current !== next) current.fadeOut(0.15);
  current = next;
  estadoEl.textContent = name;
}

function triggerPlayerAction(name, duration = 0.75) {
  if (!ONCE.includes(name)) return;
  playerOneShot = name;
  playerOneShotTimer = Math.max(playerOneShotTimer, duration);
  play(name);
}

/* ============ MÚSICA DE FONDO + EFECTOS DE SONIDO + AMBIENTE DE ESTADIO ============ */
const audio = new Audio(ASSETS.audio);
audio.loop = true;
audio.volume = 0.35;
audio.addEventListener('error', () => { missing.add(ASSETS.audio); reportMissing(); });

let sfxCtx = null;
function playSFX(type) {
  if (audio.muted) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  if (!sfxCtx) sfxCtx = new AudioContextClass();
  if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});

  const now = sfxCtx.currentTime;

  if (type === 'crowd') {
    const len = Math.floor(sfxCtx.sampleRate * 1.1);
    const buf = sfxCtx.createBuffer(1, len, sfxCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1);
    const src = sfxCtx.createBufferSource();
    src.buffer = buf;
    const filter = sfxCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, now);
    filter.Q.value = 0.7;
    const gain = sfxCtx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.08);
    src.connect(filter); filter.connect(gain); gain.connect(sfxCtx.destination);
    src.start(now); src.stop(now + 1.1);
    return;
  }

  const osc = sfxCtx.createOscillator();
  const gain = sfxCtx.createGain();
  osc.connect(gain); gain.connect(sfxCtx.destination);

  if (type === 'snap') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now); osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.18, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.start(now); osc.stop(now + 0.13);
  } else if (type === 'whistle') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2650, now);
    osc.frequency.setValueAtTime(2780, now + 0.06);
    osc.frequency.setValueAtTime(2620, now + 0.12);
    gain.gain.setValueAtTime(0.11, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.start(now); osc.stop(now + 0.25);
  } else if (type === 'throw') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now); osc.frequency.exponentialRampToValueAtTime(640, now + 0.16);
    gain.gain.setValueAtTime(0.16, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.start(now); osc.stop(now + 0.19);
  } else if (type === 'catch') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now); osc.frequency.exponentialRampToValueAtTime(660, now + 0.12);
    gain.gain.setValueAtTime(0.18, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.start(now); osc.stop(now + 0.16);
  } else if (type === 'tackle') {
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now); osc.frequency.exponentialRampToValueAtTime(48, now + 0.24);
    gain.gain.setValueAtTime(0.24, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.start(now); osc.stop(now + 0.27);
  } else if (type === 'td') {
    osc.type = 'triangle';
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => osc.frequency.setValueAtTime(freq, now + idx * 0.09));
    gain.gain.setValueAtTime(0.2, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.start(now); osc.stop(now + 0.46);
    playSFX('crowd');
  } else if (type === 'select') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(700, now);
    gain.gain.setValueAtTime(0.09, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.start(now); osc.stop(now + 0.07);
  }
}

/* ============ HUD FLOTANTE EN EL VISOR VR (QUARTERBACK VISOR + PLAYBOOK) ============ */
const vrHudCanvas = document.createElement('canvas');
vrHudCanvas.width = 1024;
vrHudCanvas.height = 384;
const vrHudCtx = vrHudCanvas.getContext('2d');
const vrHudTex = new THREE.CanvasTexture(vrHudCanvas);
vrHudTex.colorSpace = THREE.SRGBColorSpace;

const vrHudMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(1.22, 0.46),
  new THREE.MeshBasicMaterial({ map: vrHudTex, transparent: true, depthTest: false, depthWrite: false })
);
vrHudMesh.position.set(0, 0.36, -1.42);
vrHudMesh.rotation.x = 0.14;
vrHudMesh.renderOrder = 999;
vrHudMesh.visible = false;
camera.add(vrHudMesh);

let lastVrHudSig = '';
<<<<<<< HEAD
function renderVRHud(qtStr, downText, playText, bannerText, targetLabel, hintText) {
  const sig = `${G.home}|${G.away}|${G.possession}|${qtStr}|${downText}|${playText}|${bannerText}|${targetLabel}|${hintText}|${G.phase}|${G.play}|${paused}`;
=======
function renderVRHud(scoreText, downText, playText, bannerText, targetLabel, hintText) {
  const sig = `${scoreText}|${downText}|${playText}|${bannerText}|${targetLabel}|${hintText}|${G.phase}|${G.play}|${paused}`;
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  if (sig === lastVrHudSig) return;
  lastVrHudSig = sig;

  const g = vrHudCtx;
  g.clearRect(0, 0, 1024, 384);

<<<<<<< HEAD
  g.fillStyle = 'rgba(8, 18, 13, 0.9)';
  g.strokeStyle = 'rgba(245, 200, 66, 0.75)';
  g.lineWidth = 3;
=======
  // Barra superior estilo casco de QB
  g.fillStyle = 'rgba(8, 22, 14, 0.86)';
  g.strokeStyle = '#f2c94c';
  g.lineWidth = 4;
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  g.beginPath();
  g.roundRect(16, 10, 992, 126, 16);
  g.fill();
  g.stroke();

<<<<<<< HEAD
  g.fillStyle = '#c92536';
  g.fillRect(24, 20, 10, 54);
  g.fillStyle = '#2563eb';
  g.fillRect(990, 20, 10, 54);

  g.fillStyle = '#f4f7f2';
  g.font = 'bold 22px Arial';
  g.textAlign = 'left';
  g.fillText(G.possession === 'home' ? '🏈 LOCAL' : 'LOCAL', 46, 44);
  g.fillStyle = '#f5c842';
  g.font = 'bold 38px Arial';
  g.fillText(String(G.home), 152, 54);
=======
  g.fillStyle = '#f2c94c';
  g.font = 'bold 30px Arial';
  g.textAlign = 'left';
  g.fillText(scoreText, 40, 48);
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c

  g.fillStyle = '#f4f6f0';
  g.font = 'bold 26px Arial';
  g.textAlign = 'right';
<<<<<<< HEAD
  g.fillText(G.possession === 'away' ? 'VISITANTE 🏈' : 'VISITANTE', 976, 44);
  g.fillStyle = '#f5c842';
  g.font = 'bold 38px Arial';
  g.fillText(String(G.away), 826, 54);

  g.fillStyle = '#f4f7f2';
  g.font = 'bold 28px Arial';
  g.textAlign = 'center';
  g.fillText(qtStr, 512, 42);

  g.fillStyle = '#f5c842';
  g.font = 'bold 23px Arial';
  g.fillText(downText, 512, 72);

=======
  g.fillText(downText, 984, 48);

>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  g.fillStyle = '#cfe5d8';
  g.font = '24px Arial';
  g.textAlign = 'left';
  g.fillText(playText, 40, 88);

  if (targetLabel) {
    g.fillStyle = '#f2c94c';
    g.font = 'bold 24px Arial';
    g.textAlign = 'right';
    g.fillText(`OBJETIVO: ${targetLabel}`, 984, 88);
  }

  if (hintText) {
    g.fillStyle = '#a8cbb7';
    g.font = '20px Arial';
    g.textAlign = 'left';
    g.fillText(hintText, 40, 120);
  }

  if (G.phase === 'PRESNAP' && !paused) {
    g.fillStyle = 'rgba(8, 22, 14, 0.88)';
    g.strokeStyle = 'rgba(242, 201, 76, 0.7)';
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(16, 148, 992, 118, 14);
    g.fill();
    g.stroke();

    const cols = 3;
    const cellW = 316, cellH = 44, startX = 32, startY = 160, gapX = 12, gapY = 10;
    for (let id = 1; id <= 6; id++) {
      const idx = id - 1;
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = startX + col * (cellW + gapX);
      const cy = startY + row * (cellH + gapY);
      const active = G.play === id;

      g.fillStyle = active ? '#f2c94c' : 'rgba(255, 255, 255, 0.08)';
      g.beginPath();
      g.roundRect(cx, cy, cellW, cellH, 8);
      g.fill();

      const p = PLAYBOOK[id];
      g.fillStyle = active ? '#0f2a1a' : '#f4f6f0';
      g.font = active ? 'bold 20px Arial' : '20px Arial';
      g.textAlign = 'left';
      g.fillText(`${id}. ${p.name} (${p.kind === 'run' ? 'CORRER' : 'PASE'})`, cx + 12, cy + 29);
    }
  }

  const activeBanner = paused ? 'JUEGO EN PAUSA · Click Stick para continuar' : bannerText;
  if (activeBanner) {
    const bannerY = G.phase === 'PRESNAP' && !paused ? 278 : 158;
    g.fillStyle = 'rgba(8, 22, 14, 0.92)';
    g.strokeStyle = '#f2c94c';
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(92, bannerY, 840, 88, 16);
    g.fill();
    g.stroke();

<<<<<<< HEAD
    g.fillStyle = '#f5c842';
    g.font = '900 italic 32px Arial';
=======
    g.fillStyle = '#f2c94c';
    g.font = '900 italic 34px Arial';
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
    g.textAlign = 'center';
    g.fillText(activeBanner.replace(/\n/g, ' · '), 512, bannerY + 56);
  }

  vrHudTex.needsUpdate = true;
}

/* ============ CONTROLES VR DE QUARTERBACK (2 MANDOS META QUEST 3) ============ */
const controllers = [];
const controllerGrips = [];
const controllerModelFactory = new XRControllerModelFactory();
let leftController = null;
let rightController = null;
let rightHandGrip = null;
let aimedReceiverIndex = 6;
let vrSnapTurnCooldown = 0;

const prevVrButtons = { left: [], right: [] };

function pulseController(handedness, intensity = 0.5, durationMs = 60) {
  const session = renderer.xr.getSession();
  if (!session) return;
  for (const src of session.inputSources) {
    if (handedness && src.handedness !== handedness) continue;
    const actuator = src.gamepad?.hapticActuators?.[0];
    if (actuator && typeof actuator.pulse === 'function') {
      actuator.pulse(intensity, durationMs).catch(() => {});
    }
  }
}

function makeRayLine(colorHex = 0xf2c94c) {
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -18)
  ]);
  const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.78 });
  return new THREE.Line(geo, mat);
}

function ensureStartedFromVR() {
  if (!playing) {
    playing = true;
    keys.clear();
    document.getElementById('inicio').classList.add('oculto');
    btnPausa.hidden = false;
    audio.play().catch(() => {});
    startGame();
  }
  if (paused) setPaused(false);
}

for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  ctrl.add(makeRayLine());
  xrRig.add(ctrl);
  controllers.push(ctrl);

  const grip = renderer.xr.getControllerGrip(i);
  grip.add(controllerModelFactory.createControllerModel(grip));
  xrRig.add(grip);
  controllerGrips.push(grip);

  ctrl.addEventListener('connected', (e) => {
    const hand = e.data?.handedness || (i === 0 ? 'left' : 'right');
    ctrl.userData.handedness = hand;
    if (hand === 'right') {
      rightController = ctrl;
      rightHandGrip = grip;
    } else if (hand === 'left') {
      leftController = ctrl;
    }
  });

  ctrl.addEventListener('disconnected', () => {
    if (ctrl === rightController) { rightController = null; rightHandGrip = null; }
    if (ctrl === leftController) { leftController = null; }
  });

  ctrl.addEventListener('selectstart', () => {
    if (!playing) ensureStartedFromVR();
    if (paused) return;

    const hand = ctrl.userData.handedness || (ctrl === rightController ? 'right' : 'left');

    if (G.phase === 'FINAL') {
      startGame();
      pulseController(hand, 0.6, 80);
      return;
    }

    if (G.phase === 'PRESNAP') {
      if (hand === 'right') {
        snap();
        pulseController('right', 0.75, 90);
      } else {
        // Gatillo izquierdo en Presnap también cambia jugada si lo prefiere, o saca jugada si no hay derecho
        if (!rightController) snap();
        else selectPlay((G.play % 6) + 1);
        pulseController('left', 0.4, 50);
      }
      return;
    }

    if (G.phase === 'LIVE' && G.kind === 'pass' && !G.caught && G.hasBall && !G.thrown) {
      if (hand === 'right') {
        throwPass(aimedReceiverIndex);
        pulseController('right', 0.85, 110);
      } else {
<<<<<<< HEAD
=======
        // Gatillo izquierdo: pase rápido a Slot (SWR)
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
        throwPass(9);
        pulseController('left', 0.7, 90);
      }
    }
  });

  ctrl.addEventListener('squeezestart', () => {
    if (!playing || paused) return;
    const hand = ctrl.userData.handedness || (ctrl === rightController ? 'right' : 'left');
    if (G.phase === 'PRESNAP') {
      if (hand === 'right') fieldGoal();
      else punt();
      pulseController(hand, 0.6, 80);
    }
  });
}

const aimOrigin = new THREE.Vector3();
const aimDir = new THREE.Vector3();
const toMate = new THREE.Vector3();
const flatAim = new THREE.Vector3();

function updateReceiverBadgesAndAiming() {
  const isVR = renderer.xr.isPresenting;
  const playCfg = PLAYBOOK[G.play] || PLAYBOOK[1];
  const showPassIcons = playing && !paused && playCfg.kind === 'pass' &&
    (G.phase === 'PRESNAP' || (G.phase === 'LIVE' && !G.caught && G.hasBall && !G.thrown));

  const visibleIndices = G.play === 2 ? [5, 6, 7, 8, 9] : [6, 7, 8, 9];
  const allReceiverIndices = [5, 6, 7, 8, 9];

  allReceiverIndices.forEach(idx => {
    const m = mates[idx];
    m.targetRing.visible = false;
    const showThis = showPassIcons && visibleIndices.includes(idx);
    if (m.vrBadge) {
      m.vrBadge.visible = showThis && isVR;
      m.vrBadge.scale.set(1.5, 1.5, 1);
    }
    if (m.pcBadge) {
      m.pcBadge.visible = showThis && !isVR;
      m.pcBadge.scale.set(1.5, 1.5, 1);
    }
  });

  if (!isVR || G.phase !== 'LIVE' || G.kind !== 'pass' || G.caught || !G.hasBall || G.thrown) {
    return null;
  }

  const eligibleIndices = G.play === 2 ? [5, 6, 7, 8, 9] : [6, 7, 8, 9, 5];
  const pointer = rightController || controllers[1] || controllers[0];
  pointer.getWorldPosition(aimOrigin);
  pointer.getWorldDirection(aimDir).negate();

  flatAim.set(aimDir.x, 0, aimDir.z);
  if (flatAim.lengthSq() < 1e-5) flatAim.set(1, 0, 0);
  flatAim.normalize();

  let bestIdx = eligibleIndices[0];
  let bestScore = -2;

  for (const idx of eligibleIndices) {
    const r = mates[idx];
    toMate.set(r.b.position.x - aimOrigin.x, 0, r.b.position.z - aimOrigin.z);
    if (toMate.lengthSq() < 1e-4) continue;
    toMate.normalize();
    const alignment = flatAim.dot(toMate); // 1.0 = apuntando directo al receptor
    if (alignment > bestScore) {
      bestScore = alignment;
      bestIdx = idx;
    }
  }

  aimedReceiverIndex = bestIdx;
  mates[bestIdx].targetRing.visible = true;
  if (mates[bestIdx].vrBadge) {
    mates[bestIdx].vrBadge.visible = true;
    mates[bestIdx].vrBadge.scale.set(1.9, 1.9, 1);
  }
  return mates[bestIdx].pos;
}

renderer.xr.addEventListener('sessionstart', () => {
  vrStatusEl.textContent = 'ACTIVO · QB 1ª Persona';
<<<<<<< HEAD
  player.visible = false;
  vrHudMesh.visible = true;
=======
  player.visible = false;   // ocultamos el avatar propio para vista limpia desde el casco
  vrHudMesh.visible = true; // activamos HUD en el visor
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  xrRig.add(camera);
  ensureStartedFromVR();
  snapCamera();
});

renderer.xr.addEventListener('sessionend', () => {
  vrStatusEl.textContent = 'listo';
  player.visible = true;
  vrHudMesh.visible = false;
  xrRig.rotation.set(0, 0, 0);
  scene.add(camera);
  snapCamera();
});

function justPressed(hand, gp, btnIdx) {
  const pressed = Boolean(gp.buttons[btnIdx]?.pressed);
  const prev = Boolean(prevVrButtons[hand][btnIdx]);
  prevVrButtons[hand][btnIdx] = pressed;
  return pressed && !prev;
}

function updateVRControllers(dt) {
  if (!renderer.xr.isPresenting) return;
  vrSnapTurnCooldown = Math.max(0, vrSnapTurnCooldown - dt);

  const session = renderer.xr.getSession();
  if (!session) return;

  let moveX = 0;
  let moveZ = 0;
  let turnX = 0;

  for (const src of session.inputSources) {
    const gp = src.gamepad;
    if (!gp) continue;

    const hand = src.handedness === 'left' || src.handedness === 'right' ? src.handedness : null;

    // En Meta Quest 3 (xr-standard), el thumbstick está en axes[2] y axes[3]
    const axX = Math.abs(gp.axes[2] || 0) > 0.15 ? gp.axes[2] : (Math.abs(gp.axes[0] || 0) > 0.15 ? gp.axes[0] : 0);
    const axY = Math.abs(gp.axes[3] || 0) > 0.15 ? gp.axes[3] : (Math.abs(gp.axes[1] || 0) > 0.15 ? gp.axes[1] : 0);

    if (hand === 'left') {
      moveX += axX;
      moveZ += axY;
    } else if (hand === 'right') {
      turnX += axX;
    }

    if (!hand) continue;

    if (justPressed(hand, gp, 3) && playing && G.phase !== 'FINAL') {
      setPaused(!paused);
      pulseController(hand, 0.4, 50);
      return;
    }

    if (paused) continue;

    if (hand === 'right') {
      if (justPressed('right', gp, 4)) {
        if (!playing) {
          ensureStartedFromVR();
        } else if (G.phase === 'FINAL') {
          startGame();
          pulseController('right', 0.6, 80);
        } else if (G.phase === 'PRESNAP') {
          snap();
          pulseController('right', 0.75, 90);
        }
      }

      if (justPressed('right', gp, 5)) {
        if (G.phase === 'PRESNAP') {
          selectPlay((G.play % 6) + 1);
          pulseController('right', 0.35, 40);
        } else if (G.phase === 'LIVE' && G.kind === 'pass') {
          throwPass(8);
          pulseController('right', 0.8, 100);
        }
      }
    } else if (hand === 'left') {
      if (justPressed('left', gp, 4)) {
        if (G.phase === 'PRESNAP') {
          selectPlay(((G.play + 4) % 6) + 1);
          pulseController('left', 0.35, 40);
        } else if (G.phase === 'LIVE' && G.kind === 'pass') {
          throwPass(6);
          pulseController('left', 0.8, 100);
        }
      }

      if (justPressed('left', gp, 5)) {
        if (G.phase === 'PRESNAP') {
          selectPlay((G.play % 6) + 1);
          pulseController('left', 0.35, 40);
        } else if (G.phase === 'LIVE' && G.kind === 'pass') {
          throwPass(7);
          pulseController('left', 0.8, 100);
        }
      }
    }
  }

  if (paused || !playing) return;

  if (Math.abs(turnX) > 0.45 && vrSnapTurnCooldown <= 0) {
    const step = Math.PI / 4;
    const deltaAngle = turnX > 0 ? -step : step;
    targetHeading += deltaAngle;
    xrRig.rotation.y += deltaAngle;
    vrSnapTurnCooldown = 0.28;
  }

  if (canMove() && (Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05)) {
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-5) forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    const wish = new THREE.Vector3()
      .addScaledVector(right, moveX)
      .addScaledVector(forward, -moveZ);
    if (wish.length() > 1) wish.normalize();

    const spd = SPEEDS.run * 0.9;
    pBody.velocity.x = wish.x * spd;
    pBody.velocity.z = wish.z * spd;
    if (wish.lengthSq() > 0.01) heading = Math.atan2(wish.x, wish.z);
  }
}

/* ============ CATÁLOGO DE JUGADAS ============ */
const PLAYBOOK = {
  1: { name: 'Bench',          kind: 'pass', qbX: -3.2 },
  2: { name: 'HB Slip Screen', kind: 'pass', qbX: -3.0 },
  3: { name: 'Spot Corner',    kind: 'pass', qbX: -3.4 },
  4: { name: 'Mesh',           kind: 'pass', qbX: -3.2 },
  5: { name: 'HB Counter',     kind: 'run',  qbX: -2.4 },
  6: { name: 'Mills Under',    kind: 'pass', qbX: -3.5 },
};

/* ============ ESTADO DEL PARTIDO ============ */
const G = {
  phase: 'MENU', possession: 'home', home: 0, away: 0, quarter: 1, clock: QUARTER_SECONDS, down: 1, spot: 25, ltg: 35,
  play: 1, kind: '', hasBall: false, thrown: false, caught: false, target: null, contested: false,
<<<<<<< HEAD
  t: 0, throwTime: 0, passFlightTotal: 1.2, spiralSpin: 0, passTargetX: 0, passTargetZ: 0,
  simNote: '', timer: 0, startX: 0, endX: 0, result: '', pending: null
=======
  t: 0, timer: 0, startX: 0, endX: 0, result: '', pending: null
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
};
const yx = y => y * 0.9 * K - GL;
const xy = x => (x + GL) / (0.9 * K);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const xClamp = x => clamp(x, -GL - 8 * K, GL + 6 * K);
const zClamp = z => clamp(z, -SL + 1.5, SL - 1.5);
const pt = (lx, dx, dz) => [xClamp(lx + dx * K), zClamp(dz * K)];
function schedule(fn, secs) { G.pending = { fn, t: secs }; }

const $ = id => document.getElementById(id);
const ui = {
  pl: $('pl'), pv: $('pv'), qt: $('qt'), dd: $('dd'), aviso: $('aviso'), pistas: $('pistas'),
  pbPanel: $('playbook-panel'), pbActual: $('pb-actual'), pbImg: $('pb-img'),
  pbSlots: [...document.querySelectorAll('.pb-slot')],
  eqLocal: document.querySelector('#marcador .eq.local span'),
  eqAway: document.querySelector('#marcador .eq.visitante span')
};
ui.pbImg.src = ASSETS.playbook;
ui.pbImg.addEventListener('error', () => { missing.add(ASSETS.playbook); reportMissing(); });
ui.pbSlots.forEach(btn => btn.addEventListener('click', () => selectPlay(+btn.dataset.play)));

const setText = (el, t) => { t = String(t); if (el && el.textContent !== t) el.textContent = t; };
let sayTimer = null;
function say(t, ms = 2500) {
  ui.aviso.textContent = t; ui.aviso.hidden = false; clearTimeout(sayTimer);
  if (ms) sayTimer = setTimeout(() => { ui.aviso.hidden = true; }, ms);
}
function syncPlaybookUI() {
  const show = playing && G.phase === 'PRESNAP';
  ui.pbPanel.hidden = !show;
  const p = PLAYBOOK[G.play] || PLAYBOOK[1];
  setText(ui.pbActual, `${G.play} · ${p.name} (${p.kind.toUpperCase()})`);
  ui.pbSlots.forEach(b => b.classList.toggle('activo', +b.dataset.play === G.play));
}
function updateHUD(aimedPosLabel = null) {
  setText(ui.pl, G.home); setText(ui.pv, G.away);
  setText(ui.eqLocal, G.possession === 'home' ? '🏈 LOCAL' : 'LOCAL');
  setText(ui.eqAway, G.possession === 'away' ? 'VISITANTE 🏈' : 'VISITANTE');

  const t = Math.ceil(G.clock);
  const qtStr = `Q${G.quarter}  ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  setText(ui.qt, qtStr);

  let dd = '—';
  if (G.phase === 'KICKOFF') dd = 'Kickoff (11 vs 11)';
  else if (['PRESNAP', 'LIVE', 'DEAD'].includes(G.phase)) {
    const togo = G.ltg >= 100 ? 'gol' : Math.max(1, Math.round(G.ltg - G.spot));
    dd = `${['1º', '2º', '3º', '4º'][clamp(G.down, 1, 4) - 1]} y ${togo} · ${G.spot <= 50 ? 'Propia ' + G.spot : 'Rival ' + (100 - G.spot)}`;
<<<<<<< HEAD
  } else if (G.phase === 'SIM') dd = G.simNote || 'Serie ofensiva rival…';
  else if (G.phase === 'FINAL') dd = 'Partido finalizado';
=======
  }
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  setText(ui.dd, dd);
  syncPlaybookUI();

  const p = PLAYBOOK[G.play];
  let h = '';
  let vrHint = '';
  if (G.phase === 'KICKOFF') {
<<<<<<< HEAD
    setActionChips([['Stick Izq / W', 'Atrapar balón'], ['Stick Der / Q E', 'Girar']]);
=======
    h = 'Corre hacia el balón para atraparlo (Stick Izq / W)';
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
    vrHint = 'Stick Izq: corre hacia el balón para atraparlo';
  } else if (G.phase === 'PRESNAP') {
    h = `Jugada [${G.play}] ${p.name} — B/X o 1–6: cambiar · Botón A / Gatillo Der / Enter: SNAP`;
    vrHint = 'B/X: cambiar jugada · Botón A o Gatillo Der: SNAP · Grip Der/Izq: FG/Punt';
  } else if (G.phase === 'LIVE') {
<<<<<<< HEAD
    if (p.kind === 'pass' && !G.caught && G.hasBall) {
      setActionChips([
        ['Gatillo Der', 'Lanzar al apuntar'],
        ['X / F', 'WR1'],
        ['Y / G', 'WR2'],
        ['B / H', 'TE'],
        ['Gatillo Izq / J', 'Slot']
      ]);
      vrHint = 'Apunta + Gatillo Der (o X: WR1, Y: WR2, B: TE, Gatillo Izq: Slot)';
    } else {
      setActionChips([['Stick Izq / W', 'Correr'], ['Stick Der / Q E', 'Girar']]);
      vrHint = 'Stick Izq: correr · Stick Der: girar';
    }
  } else if (G.phase === 'SIM') {
    setActionChips([['Simulación en vivo', G.simNote || 'Tu defensiva está en el campo']]);
    vrHint = G.simNote || 'Serie ofensiva del equipo visitante';
=======
    h = p.kind === 'pass' && !G.caught && G.hasBall
      ? `${p.name} — Apunta al receptor + Gatillo Der (o X/Y/B/Gatillo Izq · F/G/H/J)`
      : `${p.name} — Stick Izq / W: correr · Stick Der / Q/E: girar`;
    vrHint = p.kind === 'pass' && !G.caught && G.hasBall
      ? 'Apunta + Gatillo Der (o X: WR1, Y: WR2, B: TE, Gatillo Izq: Slot) · A: Saltar'
      : 'Stick Izq: correr · Stick Der: girar · A: Saltar';
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  } else if (G.phase === 'FINAL') {
    vrHint = 'Presiona Botón A o Gatillo Derecho para jugar de nuevo';
  }
  setText(ui.pistas, h);

  if (renderer.xr.isPresenting) {
    renderVRHud(
      `LOCAL ${G.home} - ${G.away} VIS  |  ${qtStr}`,
      dd,
      G.phase === 'SIM' ? 'DEFENSIVA EN CAMPO · Serie rival' : `Jugada ${G.play}: ${p.name} (${p.kind.toUpperCase()})`,
      ui.aviso.hidden ? '' : ui.aviso.textContent,
      aimedPosLabel,
      vrHint
    );
  }
}

/* ============ POSICIONES 11 vs 11 Y RUTAS ============ */
function setOffensePositions(lx) {
  [-4.4, -2.2, 0, 2.2, 4.4].forEach((z, i) => putAI(mates[i], lx - 0.85, z * K, Math.PI / 2));

  if (G.play === 2) {
    putAI(mates[5], lx - 3.0 * K, 2.2 * K, Math.PI / 2);
    putAI(mates[6], lx - 0.6, -15.5 * K, Math.PI / 2);
    putAI(mates[7], lx - 0.6, 15.5 * K, Math.PI / 2);
    putAI(mates[8], lx - 0.85, 6.6 * K, Math.PI / 2);
    putAI(mates[9], lx - 1.4, -10.5 * K, Math.PI / 2);
  } else if (G.play === 5) {
    putAI(mates[5], lx - 3.6 * K, -1.6 * K, Math.PI / 2);
    putAI(mates[6], lx - 0.6, -14.5 * K, Math.PI / 2);
    putAI(mates[7], lx - 0.6, 14.5 * K, Math.PI / 2);
    putAI(mates[8], lx - 0.85, 6.6 * K, Math.PI / 2);
    putAI(mates[9], lx - 1.3, -8.5 * K, Math.PI / 2);
  } else {
    putAI(mates[5], lx - 3.2 * K, 1.8 * K, Math.PI / 2);
    putAI(mates[6], lx - 0.6, -15.5 * K, Math.PI / 2);
    putAI(mates[7], lx - 0.6, 15.5 * K, Math.PI / 2);
    putAI(mates[8], lx - 0.85, 7.2 * K, Math.PI / 2);
    putAI(mates[9], lx - 1.3, -9.5 * K, Math.PI / 2);
  }
}

function setDefensePositions(lx) {
  const dlX = Math.min(lx + 1.4, GL + 6);
  const lbX = Math.min(lx + 5.2 * K, GL + 7);
  const cbX = Math.min(lx + 4.5 * K, GL + 7);
  const safX = Math.min(lx + 12.5 * K, GL + 8);

  [-5.2, -1.8, 1.8, 5.2].forEach((z, i) => putAI(defenders[i], dlX, z * K, -Math.PI / 2));
  putAI(defenders[4], lbX, -2.8 * K, -Math.PI / 2);
  putAI(defenders[5], lbX, 3.2 * K, -Math.PI / 2);
  putAI(defenders[6], cbX, -15.0 * K, -Math.PI / 2);
  putAI(defenders[7], cbX, 15.0 * K, -Math.PI / 2);
  putAI(defenders[8], safX, 6.5 * K, -Math.PI / 2);
  putAI(defenders[9], safX + 1.5 * K, -6.5 * K, -Math.PI / 2);
  putAI(defenders[10], Math.min(lx + 4.0 * K, GL + 7), -9.0 * K, -Math.PI / 2);
}

function buildRoutes(playId, lx) {
  mates.forEach(m => { m.mode = 'block'; m.waypoints = []; m.stepIdx = 0; });

  if (playId === 1) {
    mates[6].mode = 'route'; mates[6].waypoints = [pt(lx, 6, -15.5), pt(lx, 6.5, -20)];
    mates[9].mode = 'route'; mates[9].waypoints = [pt(lx, 11, -9.5), pt(lx, 18, -17.5)];
    mates[7].mode = 'route'; mates[7].waypoints = [pt(lx, 6, 15.5), pt(lx, 6.5, 20)];
    mates[8].mode = 'route'; mates[8].waypoints = [pt(lx, 11, 7.2), pt(lx, 18, 16.5)];
    mates[5].mode = 'route'; mates[5].waypoints = [pt(lx, 3.5, 2.5), pt(lx, 5.5, 0)];
  } else if (playId === 2) {
    mates[6].mode = 'route'; mates[6].waypoints = [pt(lx, 14, -15.5), pt(lx, 27, -15.5)];
    mates[9].mode = 'route'; mates[9].waypoints = [pt(lx, 14, -10.5), pt(lx, 27, -10.5)];
    mates[7].mode = 'route'; mates[7].waypoints = [pt(lx, 9, 15.5), pt(lx, 9.5, 6)];
    mates[8].mode = 'route'; mates[8].waypoints = [pt(lx, 7, 6.6), pt(lx, 7.5, 13)];
    mates[5].mode = 'route'; mates[5].waypoints = [pt(lx, -2.5, 6), pt(lx, 1.5, 13.5)];
    mates[3].mode = 'route'; mates[3].waypoints = [pt(lx, 1, 5), pt(lx, 4, 13)];
    mates[4].mode = 'route'; mates[4].waypoints = [pt(lx, 1.5, 7), pt(lx, 4.5, 14.5)];
  } else if (playId === 3) {
    mates[6].mode = 'route'; mates[6].waypoints = [pt(lx, 6, -15.5), pt(lx, 6.5, -20)];
    mates[9].mode = 'route'; mates[9].waypoints = [pt(lx, 11, -9.5), pt(lx, 19, -18)];
    mates[7].mode = 'route'; mates[7].waypoints = [pt(lx, 12, 15.5), pt(lx, 21, 20)];
    mates[8].mode = 'route'; mates[8].waypoints = [pt(lx, 8.5, 7.2), pt(lx, 9, 3.5)];
    mates[5].mode = 'route'; mates[5].waypoints = [pt(lx, 1.5, 8), pt(lx, 4, 17.5)];
  } else if (playId === 4) {
    mates[6].mode = 'route'; mates[6].waypoints = [pt(lx, 6, -15.5), pt(lx, 6.5, 8)];
    mates[9].mode = 'route'; mates[9].waypoints = [pt(lx, 14, -9.5), pt(lx, 26, -9.5)];
    mates[8].mode = 'route'; mates[8].waypoints = [pt(lx, 5.5, 7.2), pt(lx, 6, -12)];
    mates[7].mode = 'route'; mates[7].waypoints = [pt(lx, 12, 15.5), pt(lx, 21, 20)];
    mates[5].mode = 'route'; mates[5].waypoints = [pt(lx, -1, 8), pt(lx, 2.5, 17)];
  } else if (playId === 5) {
    mates[0].mode = 'route'; mates[0].waypoints = [pt(lx, -1.2, -3), pt(lx, 3.5, 6.5)];
    mates[1].mode = 'route'; mates[1].waypoints = [pt(lx, -1.2, -1), pt(lx, 4.0, 5.5)];
    mates[5].mode = 'route'; mates[5].waypoints = [pt(lx, -2.5, -4), pt(lx, 2.5, 5)];
    mates[6].mode = 'route'; mates[6].waypoints = [pt(lx, 14, -14.5), pt(lx, 26, -14.5)];
    mates[7].mode = 'route'; mates[7].waypoints = [pt(lx, 14, 14.5), pt(lx, 26, 14.5)];
  } else if (playId === 6) {
    mates[6].mode = 'route'; mates[6].waypoints = [pt(lx, 8, -15.5), pt(lx, 8.5, -20)];
    mates[9].mode = 'route'; mates[9].waypoints = [pt(lx, 7.5, -9.5), pt(lx, 8.5, 9)];
    mates[7].mode = 'route'; mates[7].waypoints = [pt(lx, 14, 15.5), pt(lx, 24, 4)];
    mates[8].mode = 'route'; mates[8].waypoints = [pt(lx, 10.5, 7.2), pt(lx, 11, -8)];
    mates[5].mode = 'route'; mates[5].waypoints = [pt(lx, 3.5, 2), pt(lx, 4.5, 2)];
  }
}

/* ============ FLUJO DEL JUEGO ============ */
function carryBall() {
  G.hasBall = true;
  ball.type = CANNON.Body.KINEMATIC; ball.mass = 0; ball.updateMassProperties();
  ball.collisionResponse = false; ball.velocity.set(0, 0, 0); ball.angularVelocity.set(0, 0, 0);
}
function freeBall() {
  G.hasBall = false;
  ball.type = CANNON.Body.DYNAMIC; ball.mass = 0.5; ball.updateMassProperties();
  ball.collisionResponse = true;
<<<<<<< HEAD
  ball.linearDamping = damping;
}

const handBallPos = new THREE.Vector3();
const handBallQuat = new THREE.Quaternion();
const handLocalOffset = new THREE.Vector3(0.02, 0.03, -0.09);

function getQBHandPose(outPos, outQuat) {
  if (renderer.xr.isPresenting && rightHandGrip) {
    rightHandGrip.getWorldPosition(outPos);
    rightHandGrip.getWorldQuaternion(outQuat);
    const offset = handLocalOffset.clone().applyQuaternion(outQuat);
    outPos.add(offset);
    return true;
  }
  const rightAngle = heading - Math.PI / 2;
  outPos.set(
    pBody.position.x + Math.sin(heading) * 0.52 + Math.sin(rightAngle) * 0.38,
    pBody.position.y + 0.34,
    pBody.position.z + Math.cos(heading) * 0.52 + Math.cos(rightAngle) * 0.38
  );
  const euler = new THREE.Euler(0, heading - Math.PI / 2, 0.25, 'YXZ');
  outQuat.setFromEuler(euler);
  return false;
=======
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
}

function snapCamera() {
  const x = pBody.position.x, z = pBody.position.z;
  if (renderer.xr.isPresenting) {
    xrRig.position.set(x, 0, z);
    // En Three.js -Z es adelante; rotar -PI/2 sobre Y alinea -Z con +X (zona rival)
    xrRig.rotation.y = -Math.PI / 2;
  } else {
    controls.target.set(x, 1.5, z);
    camera.position.set(x - 13, 7.5, z + 0.01);
  }
}
function hideMarkers() { losLine.visible = false; ltgLine.visible = false; }

function kickoffFormation() {
  [-18, -14.5, -11, -7.5, -4, 0, 4, 7.5, 11, 14.5, 18].forEach((z, i) => putAI(defenders[i], yx(60), z * K, -Math.PI / 2));
  [-15, -9, -3, 3, 9, 15].forEach((z, i) => putAI(mates[i], yx(24), z * K, Math.PI / 2));
  [-11, -4, 4, 11].forEach((z, i) => putAI(mates[6 + i], yx(17), z * K, Math.PI / 2));
  pBody.position.set(yx(12), 1.05, 0);
  pBody.velocity.set(0, 0, 0);
  heading = targetHeading = Math.PI / 2;
  snapCamera();
}
function startKickoff() {
<<<<<<< HEAD
  hideMarkers(); freeBall(0.03); kickoffFormation();
  Object.assign(G, { phase: 'KICKOFF', possession: 'home', kind: 'return', timer: 0, caught: false, thrown: false, down: 1, t: 0, throwTime: 0, simNote: '' });
=======
  hideMarkers(); freeBall(); kickoffFormation();
  Object.assign(G, { phase: 'KICKOFF', kind: 'return', timer: 0, caught: false, thrown: false, down: 1, t: 0 });
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
  const sx = yx(65), tx = yx(6 + Math.random() * 16), tz = (Math.random() - 0.5) * 20 * K, T = 3.4;
  ball.position.set(sx, 0.5, 0); ball.quaternion.set(0, 0, 0, 1); ball.angularVelocity.set(0, 0, 0);
  ball.velocity.set(1.05 * (tx - sx) / T, 0.5 * BALL_G * T, 1.05 * tz / T);
  playSFX('snap');
  say('¡Kickoff! (11 vs 11)', 1800);
}
function startDrive(yard) {
  G.possession = 'home';
  G.simNote = '';
  G.spot = yard; G.down = 1; G.ltg = Math.min(100, yard + 10); setupPresnap();
}
function setupPresnap() {
  G.phase = 'PRESNAP'; G.thrown = false; G.caught = false; G.contested = false; G.kind = '';
  placeFormation();
}
function placeFormation() {
  const lx = yx(G.spot); G.startX = lx;
  const p = PLAYBOOK[G.play] || PLAYBOOK[1];
  setDefensePositions(lx);
  setOffensePositions(lx);
  pBody.position.set(lx + p.qbX * K, 1.05, 0);
  pBody.velocity.set(0, 0, 0);
  heading = targetHeading = Math.PI / 2;
  freeBall();
  ball.position.set(lx + 0.3, 0.25, 0);
  ball.velocity.set(0, 0, 0); ball.angularVelocity.set(0, 0, 0); ball.quaternion.set(0, 0, 0, 1);
  losLine.position.x = lx; losLine.visible = true;
  ltgLine.visible = G.ltg < 100; ltgLine.position.x = yx(Math.min(G.ltg, 100));
  snapCamera();
}
function selectPlay(num) {
  if (G.phase !== 'PRESNAP' || !PLAYBOOK[num]) return;
  G.play = num;
  playSFX('select');
  placeFormation();
  say(`Jugada ${num}: ${PLAYBOOK[num].name}`, 1100);
}
function snap() {
  if (G.phase !== 'PRESNAP') return;
  const p = PLAYBOOK[G.play] || PLAYBOOK[1];
  Object.assign(G, { phase: 'LIVE', kind: p.kind, t: 0, caught: false, thrown: false, contested: false });
  carryBall();
  buildRoutes(G.play, G.startX);
  playSFX('snap');
  say(`¡Snap! — ${p.name}`, 900);
}
<<<<<<< HEAD

function getRouteSpeed() {
  return G.play === 2 ? 25.5 : 24.5;
}

function predictReceiverPos(r, flightTime) {
  if (r.mode !== 'route' || !r.waypoints.length) {
    return [
      xClamp(r.b.position.x + r.b.velocity.x * flightTime * 0.7),
      zClamp(r.b.position.z + r.b.velocity.z * flightTime * 0.7)
    ];
  }
  const spd = getRouteSpeed();
  let rem = spd * flightTime;
  let cx = r.b.position.x, cz = r.b.position.z;
  for (let idx = r.stepIdx; idx < r.waypoints.length; idx++) {
    const [wx, wz] = r.waypoints[idx];
    const segDist = Math.hypot(wx - cx, wz - cz);
    if (segDist >= rem && segDist > 1e-4) {
      return [cx + ((wx - cx) / segDist) * rem, cz + ((wz - cz) / segDist) * rem];
    }
    cx = wx; cz = wz;
    rem -= segDist;
  }
  return [cx, cz];
}

=======
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
function throwPass(receiverIndex) {
  if (G.phase !== 'LIVE' || G.kind !== 'pass' || !G.hasBall || G.thrown || G.caught) return;
  const r = (G.play === 2 && receiverIndex === 6 && !renderer.xr.isPresenting) ? mates[5] : mates[receiverIndex];
  if (!r) return;

<<<<<<< HEAD
  getQBHandPose(handBallPos, handBallQuat);
  const sx = handBallPos.x;
  const sy = Math.max(1.35, handBallPos.y);
  const sz = handBallPos.z;

  const initialDist = Math.hypot(r.b.position.x - sx, r.b.position.z - sz);
  let T = clamp(initialDist / 25, 0.85, 1.95);
  let [tx, tz] = predictReceiverPos(r, T);
  const leadDist = Math.hypot(tx - sx, tz - sz);
  T = clamp(leadDist / 25, 0.85, 2.0);
  [tx, tz] = predictReceiverPos(r, T);
=======
  // Origen del pase: si estamos en VR sale desde la mano derecha; en escritorio desde el hombro del QB
  let sx = pBody.position.x + Math.sin(heading) * 0.8;
  let sy = 2.7;
  let sz = pBody.position.z + Math.cos(heading) * 0.8;

  if (renderer.xr.isPresenting && rightHandGrip) {
    const handPos = new THREE.Vector3();
    rightHandGrip.getWorldPosition(handPos);
    sx = handPos.x;
    sy = Math.max(1.2, handPos.y);
    sz = handPos.z;
  }
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c

  const T = clamp(Math.hypot(r.b.position.x - sx, r.b.position.z - sz) / 24, 0.8, 2.4);
  const tx = r.b.position.x + r.b.velocity.x * T, tz = r.b.position.z + r.b.velocity.z * T;
  heading = targetHeading = Math.atan2(tx - sx, tz - sz);
  triggerPlayerAction('throw', 0.65);
  playSFX('throw');
<<<<<<< HEAD

  freeBall(0.0);
  ball.position.set(sx, sy, sz);
  ball.angularVelocity.set(0, 0, 0);

  const vx = (tx - sx) / T;
  const vz = (tz - sz) / T;
  const vy = (1.35 - sy) / T + 0.5 * BALL_G * T;
  ball.velocity.set(vx, vy, vz);

  G.thrown = true;
  G.throwTime = 0;
  G.passFlightTotal = T;
  G.spiralSpin = 0;
  G.target = r;
  G.contested = false;
  G.passTargetX = tx;
  G.passTargetZ = tz;
=======
  freeBall();
  ball.position.set(sx, sy, sz);
  ball.angularVelocity.set(0, 0, 0);
  ball.velocity.set((tx - sx) / T, (1.2 - sy) / T + 0.5 * BALL_G * T, (tz - sz) / T);
  G.thrown = true; G.target = r; G.contested = false;
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
}
function fieldGoal() {
  if (G.phase !== 'PRESNAP') return;
  const dist = (100 - G.spot) + 17;
  if (dist > 58) { say(`Fuera de rango (${dist} yd)`, 1800); return; }
  G.phase = 'SIM'; G.simNote = `Intento de gol de campo (${dist} yd)`; hideMarkers(); G.clock = Math.max(0, G.clock - 4);
  ball.position.set(yx(G.spot), 0.6, 0); ball.velocity.set(26, 15, 0);
  playSFX('throw');
  const ok = Math.random() < clamp(0.97 - (dist - 20) * 0.016, 0.2, 0.97);
  if (ok) { G.home += 3; playSFX('td'); say(`¡Gol de campo de ${dist} yardas! (+3)`, 2400); schedule(() => afterPlay(() => runOpponent()), 2.6); }
  else { say('Gol de campo fallado', 2200); schedule(() => afterPlay(() => runOpponent(0.05)), 2.4); }
}
function punt() {
  if (G.phase !== 'PRESNAP') return;
  G.phase = 'SIM'; G.simNote = 'Despejando el balón…'; hideMarkers(); G.clock = Math.max(0, G.clock - 5);
  ball.position.set(yx(G.spot), 0.6, 0); ball.velocity.set(26, 18, 0);
  playSFX('throw');
  say('Despeje: el balón pasa al rival', 2400);
  schedule(() => afterPlay(() => runOpponent()), 2.6);
}

function endPlay(kind, tackler = null) {
  G.phase = 'DEAD'; G.result = kind; keys.clear(); G.thrown = false;
  for (const a of allAI) { a.b.velocity.set(0, 0, 0); }

  playSFX('whistle');
  if (kind === 'td') { playSFX('td'); pulseController(null, 0.9, 180); }
  else if (kind === 'complete' || kind === 'int') { playSFX('catch'); pulseController(null, 0.5, 80); }
  else if (kind === 'tackle' || kind === 'sack') { playSFX('tackle'); pulseController(null, 0.95, 200); }

  if (tackler) {
    const faceAngle = Math.atan2(pBody.position.x - tackler.b.position.x, pBody.position.z - tackler.b.position.z);
    tackler.heading = faceAngle;
    setAIAnim(tackler, 'tackle', 0.95);
    if (kind === 'tackle' || kind === 'sack') {
      heading = targetHeading = faceAngle + Math.PI;
      triggerPlayerAction('tackle', 0.95);
    }
  }

  if (kind === 'incomplete' || kind === 'int') G.endX = G.startX;
  else if (kind !== 'complete') G.endX = pBody.position.x;

  const gain = Math.round((G.endX - G.startX) / (0.9 * K)), g = (gain >= 0 ? '+' : '') + gain + ' yd';
  say({
    complete: `¡Pase completo! ${g}`,
    tackle: `¡Tacleado! ${g}`,
    sack: `¡Captura! ${g}`,
    oob: `Fuera de límites · ${g}`,
    td: '¡TOUCHDOWN!',
    incomplete: 'Pase incompleto',
    int: '¡Intercepción!'
  }[kind], 2400);

  const waitSecs = (kind === 'complete') ? 1.8 : (kind === 'tackle' || kind === 'sack') ? 2.75 : 2.4;
  schedule(resolvePlay, waitSecs);
}
function resolvePlay() {
  const r = G.result; G.phase = 'SIM';
  if (r === 'td') {
    G.home += 6; const ok = Math.random() < 0.9; if (ok) G.home += 1;
    G.simNote = ok ? 'Punto extra bueno (+7)' : 'Punto extra fallado (+6)';
    say(G.simNote, 2200);
    schedule(() => afterPlay(() => runOpponent()), 2.4); return;
  }
  if (r === 'int') { afterPlay(() => runOpponent(0.1)); return; }
  const y = r === 'incomplete' ? G.spot : clamp(Math.round(xy(G.endX)), 1, 99);
  if (G.kind === 'return') { afterPlay(() => startDrive(y)); return; }
  if (y >= G.ltg) { G.down = 1; G.spot = y; G.ltg = Math.min(100, y + 10); playSFX('crowd'); say('¡Primer down!', 1500); }
  else {
    G.down++; G.spot = y;
    if (G.down > 4) { say('Pérdida del balón por downs', 2200); schedule(() => afterPlay(() => runOpponent(0.05)), 2.2); return; }
  }
  afterPlay(setupPresnap);
}

/* ============ SIMULACIÓN INMERSIVA DE SERIE RIVAL (PLAY-BY-PLAY EN VIVO) ============ */
function positionTeamsForSim(rivalYard) {
  const lx = yx(100 - rivalYard);
  losLine.position.x = lx;
  losLine.visible = true;
  ltgLine.visible = false;

  freeBall(0.03);
  ball.position.set(lx, 0.35, 0);
  ball.velocity.set(0, 0, 0);
  ball.angularVelocity.set(0, 0, 0);

  [-4, -2, 0, 2, 4].forEach((z, i) => putAI(defenders[i], lx + 1.2, z * K, -Math.PI / 2));
  [-4, -2, 0, 2, 4].forEach((z, i) => putAI(mates[i], lx - 1.2, z * K, Math.PI / 2));
}

function runOpponent(bonus = 0) {
  G.phase = 'SIM';
  G.possession = 'away';
  hideMarkers();

  let rivalYard = 25;
  positionTeamsForSim(rivalYard);
  G.simNote = 'Visitante inicia en su yarda 25';
  say('Tu defensiva sale al campo\nVisitante en yarda 25', 1600);
  playSFX('whistle');

  schedule(() => {
    if (G.phase !== 'SIM') return;
    G.clock = Math.max(0, G.clock - (5 + Math.random() * 6));
    const play1 = Math.random();
    if (play1 < 0.35) {
      rivalYard = Math.max(15, rivalYard - 6);
      G.simNote = '¡Captura de tu defensiva! (-6 yd)';
      playSFX('tackle');
    } else {
      const g1 = Math.round(8 + Math.random() * 14);
      rivalYard = Math.min(85, rivalYard + g1);
      G.simNote = `Visitante: pase completo (+${g1} yd)`;
      playSFX('snap');
    }
    positionTeamsForSim(rivalYard);
    say(G.simNote, 1500);

    schedule(() => {
      if (G.phase !== 'SIM') return;
      G.clock = Math.max(0, G.clock - (6 + Math.random() * 8));
      const play2 = Math.random();
      if (play2 < 0.14) {
        const startY = clamp(100 - rivalYard, 20, 65);
        G.simNote = '¡INTERCEPCIÓN DE TU DEFENSIVA!';
        playSFX('catch');
        playSFX('crowd');
        say(`¡INTERCEPCIÓN!\nTu ofensiva inicia en yarda ${startY}`, 2400);
        schedule(() => afterPlay(() => startDrive(startY)), 2.5);
        return;
      }

      const g2 = Math.round(6 + Math.random() * 16);
      rivalYard = Math.min(92, rivalYard + g2);
      G.simNote = `Visitante avanza hasta su yarda ${rivalYard}`;
      positionTeamsForSim(rivalYard);
      say(G.simNote, 1400);

      schedule(() => {
        if (G.phase !== 'SIM') return;
        G.clock = Math.max(0, G.clock - (4 + Math.random() * 7));
        const r = Math.random();
        let txt, next;
        if (r < 0.22 + bonus) {
          G.away += 7;
          txt = '¡Touchdown de Visitantes! (+7)';
          G.simNote = txt;
          playSFX('td');
          next = startKickoff;
        } else if (r < 0.38 + bonus) {
          G.away += 3;
          txt = 'Gol de campo de Visitantes (+3)';
          G.simNote = txt;
          playSFX('whistle');
          next = startKickoff;
        } else {
          const y = Math.round(20 + Math.random() * 24);
          txt = `¡Defensiva detiene!\nVisitantes despejan · Tu ofensiva en yarda ${y}`;
          G.simNote = `Despeje rival → Yarda ${y}`;
          ball.position.set(yx(100 - rivalYard), 1.0, 0);
          ball.velocity.set(-24, 16, 0);
          playSFX('throw');
          playSFX('crowd');
          next = () => startDrive(y);
        }
        say(txt, 2500);
        schedule(() => afterPlay(next), 2.6);
      }, 1.4);
    }, 1.4);
  }, 1.4);
}

function afterPlay(next) {
  if (G.clock > 0) { next(); return; }
  if (G.quarter >= 4) { finish(); return; }
  G.quarter++; G.clock = QUARTER_SECONDS;
  if (G.quarter === 3) { say(`Medio tiempo · ${G.home}–${G.away}`, 3000); schedule(startKickoff, 3.2); }
  else { say(`Inicia el cuarto ${G.quarter}`, 2000); next(); }
}
function finish() {
  G.phase = 'FINAL'; hideMarkers();
  const r = G.home > G.away ? '¡Ganaste!' : G.home < G.away ? 'Perdiste' : 'Empate';
  say(`FINAL ${G.home}–${G.away}\n${r}\nPulsa A / R para jugar de nuevo`, 0);
}
function startGame() {
  Object.assign(G, { home: 0, away: 0, quarter: 1, clock: QUARTER_SECONDS, play: 1, possession: 'home' });
  startKickoff();
}

function followRoute(a, spd) {
  const wp = a.waypoints[a.stepIdx];
  if (!wp) { a.mode = 'block'; return false; }
  const dist = Math.hypot(wp[0] - a.b.position.x, wp[1] - a.b.position.z);
  if (dist < 1.3 && a.stepIdx < a.waypoints.length - 1) a.stepIdx++;
  const cur = a.waypoints[a.stepIdx];
  pursue(a, cur[0], cur[1], spd);
  return true;
}

function updateAI(active, dt) {
  if (!active) {
    for (const a of allAI) {
      a.b.velocity.x = 0; a.b.velocity.z = 0;
      if (a.oneShotTimer <= 0) setAIAnim(a, 'idle');
    }
    return;
  }
  const pass = G.kind === 'pass' && !G.caught && G.phase === 'LIVE';

  defenders.forEach((d, i) => {
    if (d.oneShotTimer > 0) {
      d.oneShotTimer = Math.max(0, d.oneShotTimer - dt);
      d.b.velocity.x = 0; d.b.velocity.z = 0;
      return;
    }
    let tx, tz, spd = DEF_SPEED;
    if (pass && i >= 6) {
      const targetMap = { 6: mates[6], 7: mates[7], 8: mates[8], 9: mates[5], 10: mates[9] };
      const r = targetMap[i] || mates[6];
      tx = r.b.position.x + 1.4; tz = r.b.position.z; spd = 24.0;
    } else if (pass && (i === 4 || i === 5)) {
      const r = i === 4 ? mates[8] : mates[5];
      tx = r.b.position.x + 1.0; tz = r.b.position.z; spd = 22.0;
    } else if (G.hasBall) {
      const dx = pBody.position.x - d.b.position.x, dz = pBody.position.z - d.b.position.z, k = Math.min(Math.hypot(dx, dz) / 12, 0.6);
      tx = pBody.position.x + pBody.velocity.x * k; tz = pBody.position.z + pBody.velocity.z * k;
      if (pass && i < 4) spd = G.t < 2.0 ? 16.0 : 23.0;
    } else {
      tx = ball.position.x; tz = ball.position.z;
    }
    pursue(d, tx, tz, spd);
  });

  mates.forEach((m) => {
    if (m.oneShotTimer > 0) {
      m.oneShotTimer = Math.max(0, m.oneShotTimer - dt);
      m.b.velocity.x = 0; m.b.velocity.z = 0;
      return;
    }
    if (m.mode === 'route') {
      const spd = (G.thrown && G.target === m) ? 26.5 : getRouteSpeed();
      if (followRoute(m, spd)) return;
    }
    if (G.thrown && G.target === m) {
      pursue(m, G.passTargetX, G.passTargetZ, 26.5);
      return;
    }
    const t = nearest(m, defenders);
    pursue(m, t.b.position.x, t.b.position.z, 23.0);
  });
}

<<<<<<< HEAD
const flightDir = new THREE.Vector3();
const localXAxis = new THREE.Vector3(1, 0, 0);
const alignQuat = new THREE.Quaternion();
const rollQuat = new THREE.Quaternion();
=======
const handBallPos = new THREE.Vector3();
const handBallQuat = new THREE.Quaternion();
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c

function updateGame(dt) {
  if (G.pending) { G.pending.t -= dt; if (G.pending.t <= 0) { const f = G.pending.fn; G.pending = null; f(); } }
  const live = G.phase === 'LIVE', ko = G.phase === 'KICKOFF';
  if (live) { G.t += dt; G.clock = Math.max(0, G.clock - dt); }
  updateAI(live || ko, dt);

  if (G.hasBall) {
    if (renderer.xr.isPresenting && rightHandGrip) {
      // El Quarterback sostiene el balón directamente en su mano derecha en VR
      rightHandGrip.getWorldPosition(handBallPos);
      rightHandGrip.getWorldQuaternion(handBallQuat);
      ball.position.set(handBallPos.x, handBallPos.y, handBallPos.z);
      ball.quaternion.set(handBallQuat.x, handBallQuat.y, handBallQuat.z, handBallQuat.w);
    } else {
      ball.position.set(pBody.position.x + Math.sin(heading) * 0.5, pBody.position.y + 0.15, pBody.position.z + Math.cos(heading) * 0.5);
      ball.quaternion.setFromEuler(0, heading - Math.PI / 2, 0);
    }
  }
  const px = pBody.position.x, pz = pBody.position.z;

  if (ko) {
    G.timer += dt;
    if (!G.hasBall) {
      const b = ball.position;
      if (G.timer > 0.8 && Math.hypot(b.x - px, b.z - pz) < 2.5 && b.y < 3.6) {
        if (px < -GL) { G.phase = 'SIM'; say('Touchback: balón en la yarda 25', 2200); schedule(() => startDrive(25), 2.4); return; }
        carryBall(); G.phase = 'LIVE'; G.kind = 'return'; G.caught = true; G.t = 0; G.startX = px;
        heading = targetHeading = Math.atan2(b.x - px, b.z - pz);
        triggerPlayerAction('catch', 0.8);
        playSFX('catch');
        pulseController(null, 0.55, 80);
        say('¡Balón atrapado! ¡Corre!', 1500);
      } else if (G.timer > 12) { G.phase = 'SIM'; say('Touchback: balón en la yarda 25', 2200); schedule(() => startDrive(25), 2.4); }
    }
  }

  if (live) {
    if (G.thrown) {
<<<<<<< HEAD
      G.throwTime += dt;
      const b = ball.position, r = G.target;

      const remT = Math.max(0.16, G.passFlightTotal - G.throwTime);
      const leadTime = Math.min(remT, 0.42);
      const leadX = xClamp(r.b.position.x + r.b.velocity.x * leadTime);
      const leadZ = zClamp(r.b.position.z + r.b.velocity.z * leadTime);
      const desiredVx = (leadX - b.x) / remT;
      const desiredVz = (leadZ - b.z) / remT;
      const steer = Math.min(1, dt * 6.5);
      ball.velocity.x += (desiredVx - ball.velocity.x) * steer;
      ball.velocity.z += (desiredVz - ball.velocity.z) * steer;

      flightDir.set(ball.velocity.x, ball.velocity.y, ball.velocity.z);
      if (flightDir.lengthSq() > 0.01) {
        flightDir.normalize();
        alignQuat.setFromUnitVectors(localXAxis, flightDir);
        G.spiralSpin += dt * 32;
        rollQuat.setFromAxisAngle(localXAxis, G.spiralSpin);
        alignQuat.multiply(rollQuat);
        ball.quaternion.set(alignQuat.x, alignQuat.y, alignQuat.z, alignQuat.w);
      }

      const distToReceiver = Math.hypot(b.x - r.b.position.x, b.z - r.b.position.z);

      if (distToReceiver < 2.6 && b.y < 3.4) {
=======
      const b = ball.position, r = G.target;
      const near = defenders.find(d => Math.hypot(b.x - d.b.position.x, b.z - d.b.position.z) < 1.55);
      const distToReceiver = Math.hypot(b.x - r.b.position.x, b.z - r.b.position.z);

      if (distToReceiver < 2.25 && b.y < 3.6) {
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
        G.thrown = false; G.caught = true; G.hasBall = false;
        ball.type = CANNON.Body.KINEMATIC; ball.mass = 0; ball.updateMassProperties();
        ball.collisionResponse = false; ball.velocity.set(0, 0, 0); ball.angularVelocity.set(0, 0, 0);

        const catchDir = Math.atan2(b.x - r.b.position.x, b.z - r.b.position.z);
        r.heading = catchDir; r.b.velocity.set(0, 0, 0); r.mode = 'block';
        setAIAnim(r, 'catch', 0.95);

        ball.position.set(r.b.position.x + Math.sin(catchDir) * 0.5, r.b.position.y + 0.2, r.b.position.z + Math.cos(catchDir) * 0.5);
        ball.quaternion.setFromEuler(0, catchDir - Math.PI / 2, 0);

        pBody.velocity.set(0, 0, 0);
        playerOneShot = ''; playerOneShotTimer = 0;
        G.endX = r.b.position.x;
        endPlay(r.b.position.x >= GL ? 'td' : 'complete');
<<<<<<< HEAD
        return;
      }

      const near = (G.throwTime > 0.32 && b.y < 2.2)
        ? defenders.find((d, idx) => idx >= 4 && Math.hypot(b.x - d.b.position.x, b.z - d.b.position.z) < 1.35)
        : null;

      if (near && !G.contested) {
=======
      } else if (near && b.y < 3.6 && !G.contested) {
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
        G.contested = true;
        const isInt = Math.random() < 0.3;
        near.heading = Math.atan2(b.x - near.b.position.x, b.z - near.b.position.z);
        near.b.velocity.set(0, 0, 0);
        setAIAnim(near, isInt ? 'catch' : 'tackle', 0.9);
        if (isInt) triggerPlayerAction('catch', 0.8);
        endPlay(isInt ? 'int' : 'incomplete', near);
<<<<<<< HEAD
      } else if (b.y < 0.45 && G.throwTime > 0.32) {
        endPlay('incomplete');
      }
=======
      } else if (b.y < 0.6 && G.t > 0.4) endPlay('incomplete');
>>>>>>> 8d33c5113057c7f4d57961c8602bbf7036277e3c
      return;
    }

    if (G.hasBall) {
      if (px >= GL) { endPlay('td'); return; }
      if (Math.abs(pz) > SL - 0.2) { endPlay('oob'); return; }
      if (pBody.position.y < 1.8) {
        for (const d of defenders) {
          const hitDist = Math.hypot(d.b.position.x - px, d.b.position.z - pz);
          const dy = Math.abs(d.b.position.y - pBody.position.y);
          if (hitDist < 1.55 && dy < 1.1) {
            const behindLOS = px < G.startX - 0.1;
            const isSack = G.kind === 'pass' && !G.caught && behindLOS;
            endPlay(isSack ? 'sack' : 'tackle', d);
            return;
          }
        }
      }
    }
  }
}

/* ============ TECLADO ============ */
const keys = new Set();
let playing = false, paused = false;
const canMove = () => playing && (G.phase === 'KICKOFF' || G.phase === 'LIVE');

const pausaEl = document.getElementById('pausa');
const btnPausa = document.getElementById('btn-pausa');
const btnMusica = document.getElementById('btn-musica');
function setPaused(v) {
  paused = v; keys.clear();
  pausaEl.classList.toggle('oculto', !v);
  if (v && !renderer.xr.isPresenting) document.getElementById('btn-continuar').focus();
}
function toggleMute() {
  audio.muted = !audio.muted;
  btnMusica.textContent = 'Música: ' + (audio.muted ? 'silenciada' : 'activada');
}
btnPausa.addEventListener('click', () => setPaused(true));
document.getElementById('btn-continuar').addEventListener('click', () => setPaused(false));
btnMusica.addEventListener('click', toggleMute);
document.getElementById('btn-reiniciar').addEventListener('click', () => location.reload());
addEventListener('blur', () => {
  if (!renderer.xr.isPresenting && playing && !paused && G.phase !== 'FINAL') setPaused(true);
});

addEventListener('keydown', (e) => {
  if (!playing) return;
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { setPaused(!paused); return; }
  if (paused) return;
  if (['ArrowUp', 'Enter'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyM') toggleMute();
  if (G.phase === 'PRESNAP') {
    if (e.code.startsWith('Digit')) {
      const num = +e.code.slice(-1);
      if (PLAYBOOK[num]) selectPlay(num);
    }
    if (e.code === 'Enter') snap();
    if (e.code === 'KeyK') fieldGoal();
    if (e.code === 'KeyU') punt();
  }
  if (G.phase === 'LIVE') {
    if (e.code === 'KeyF') throwPass(6);
    if (e.code === 'KeyG') throwPass(7);
    if (e.code === 'KeyH') throwPass(8);
    if (e.code === 'KeyJ') throwPass(9);
  }
  if (G.phase === 'FINAL' && e.code === 'KeyR') location.reload();
  if (!canMove()) return;
  if (e.code === 'KeyQ') targetHeading += Math.PI / 2;
  if (e.code === 'KeyE') targetHeading -= Math.PI / 2;
});
addEventListener('keyup', (e) => keys.delete(e.code));

/* ============ BUCLE PRINCIPAL (WEBXR + ESCRITORIO) ============ */
const clock = new THREE.Clock();
const dir = new THREE.Vector3();

function renderLoop() {
  const dt = Math.min(clock.getDelta(), 0.05);

  const d = ((targetHeading - heading + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  heading += d * Math.min(1, dt * 8);

  const wantsMove = canMove() && (keys.has('KeyW') || keys.has('ArrowUp'));
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = wantsMove ? (running ? SPEEDS.run : SPEEDS.walk) : 0;
  dir.set(Math.sin(heading), 0, Math.cos(heading));
  pBody.velocity.x = dir.x * speed;
  pBody.velocity.z = dir.z * speed;

  updateVRControllers(dt);

  const [bx, bz] = enforceNavBoundary(pBody.position.x, pBody.position.z);
  pBody.position.x = bx;
  pBody.position.z = bz;

  if (playerOneShotTimer > 0) {
    playerOneShotTimer = Math.max(0, playerOneShotTimer - dt);
    if (playerOneShotTimer === 0) playerOneShot = '';
  }

  let desired = 'idle';
  if (playerOneShot) desired = playerOneShot;
  else if (wantsMove) desired = running ? 'run' : 'walk';
  play(desired);
  if (!hasSkinnedPlayer) applyProceduralMotion(pFallbackRig, desired, dt);

  if (!paused) {
    if (playing) updateGame(dt);
    world.step(1 / 120, dt, 8);
    mixer?.update(dt);
    for (const unit of allAI) {
      if (unit.mixer) unit.mixer.update(dt);
      else applyProceduralMotion(unit.fallbackRig, unit.currentAnim || 'idle', dt);
    }
  }

  const aimedLabel = updateReceiverBadgesAndAiming();
  updateHUD(aimedLabel);

  for (const prop of ambientProps) {
    prop.phase += dt * 2.2;
    prop.mesh.position.y = prop.baseY + Math.sin(prop.phase) * 0.16;
    prop.mesh.rotation.y += dt * 0.9;
  }

  player.position.set(pBody.position.x, pBody.position.y - 1.05, pBody.position.z);
  player.rotation.y = heading;

  for (const { mesh, body } of dynamics) {
    mesh.position.copy(body.position);
    mesh.quaternion.copy(body.quaternion);
  }
  for (const a of allAI) {
    a.g.position.set(a.b.position.x, a.b.position.y - 1.05, a.b.position.z);
    a.g.rotation.y = a.heading;
  }

  sun.position.set(pBody.position.x - 40, 55, pBody.position.z + 30);
  sun.target.position.set(pBody.position.x, 0, pBody.position.z);
  sun.target.updateMatrixWorld();

  if (renderer.xr.isPresenting) {
    xrRig.position.set(pBody.position.x, Math.max(0, pBody.position.y - 1.05), pBody.position.z);
  } else {
    const target = new THREE.Vector3(pBody.position.x, 1.5, pBody.position.z);
    const delta = target.clone().sub(controls.target);
    controls.target.add(delta);
    camera.position.add(delta);
    controls.autoRotate = !playing;
    controls.update();
  }

  renderer.render(scene, camera);
}

controls.autoRotateSpeed = 1.2;
scene.add(sun.target);
kickoffFormation();
renderer.setAnimationLoop(renderLoop);
await initPlayer();
reportMissing();

const btn = document.getElementById('btn-start');
btn.disabled = false;
btn.textContent = 'Iniciar juego';
btn.addEventListener('click', () => {
  playing = true;
  keys.clear();
  document.getElementById('inicio').classList.add('oculto');
  btnPausa.hidden = false;
  audio.play().catch(() => {});
  startGame();
});
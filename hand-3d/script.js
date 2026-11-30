import * as THREE from "three";

const video = document.getElementById("video");
const statusEl = document.getElementById("status");
const glCanvas = document.getElementById("gl");
const overlay = document.getElementById("overlay");
const octx = overlay.getContext("2d");

// ---------- Three.js scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.z = 6;

scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const key = new THREE.PointLight(0xffffff, 60, 30); key.position.set(4, 4, 6); scene.add(key);
const rim = new THREE.PointLight(0x7a5cff, 40, 30); rim.position.set(-5, -3, 3); scene.add(rim);

const SHAPES = [
  () => new THREE.IcosahedronGeometry(1, 1),
  () => new THREE.BoxGeometry(1.5, 1.5, 1.5),
  () => new THREE.SphereGeometry(1, 24, 16),
  () => new THREE.TorusKnotGeometry(0.75, 0.28, 120, 16),
  () => new THREE.OctahedronGeometry(1.2),
  () => new THREE.TorusGeometry(0.9, 0.35, 16, 48),
];
let shapeIndex = 0, hue = 0.55;

const group = new THREE.Group();
const solid = new THREE.Mesh(SHAPES[0](), new THREE.MeshStandardMaterial({ color: 0x3aa0ff, metalness: 0.5, roughness: 0.3, flatShading: true }));
const wire = new THREE.Mesh(SHAPES[0](), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 }));
wire.scale.setScalar(1.04);
group.add(solid, wire);
scene.add(group);

// aas-paas ke taare (particles)
const starGeo = new THREE.BufferGeometry();
const starPos = new Float32Array(900 * 3);
for (let i = 0; i < starPos.length; i++) starPos[i] = (Math.random() - 0.5) * 24;
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 0.04, color: 0x9bb8ff }));
scene.add(stars);

function setShape(i) {
  shapeIndex = (i + SHAPES.length) % SHAPES.length;
  solid.geometry.dispose(); wire.geometry.dispose();
  solid.geometry = SHAPES[shapeIndex](); wire.geometry = SHAPES[shapeIndex]();
  punch = 1;
}
let punch = 0; // shape badalne par chhota "pop" effect

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  overlay.width = w; overlay.height = h;
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

// ---------- Hand data -> target pose ----------
const target = { pos: new THREE.Vector3(), scale: 1, quat: new THREE.Quaternion(), active: false };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let hands = [];
let prevGesture = "none", lastShapeChange = 0;

function classify(lm) {
  const size = dist(lm[0], lm[9]) || 1;
  const ext = [8, 12, 16, 20].map((t) => dist(lm[t], lm[0]) > dist(lm[t - 2], lm[0]) * 1.05);
  const count = ext.filter(Boolean).length;
  if (dist(lm[4], lm[8]) < size * 0.35) return "pinch";
  if (count === 0) return "fist";
  if (count >= 3) return "open";
  return "other";
}

// normalized (0..1, mirrored) -> world coords at z=0
function toWorld(p) {
  const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
  return new THREE.Vector3((p.x - 0.5) * 2 * halfH * camera.aspect, -(p.y - 0.5) * 2 * halfH, 0);
}

function onResults(res) {
  hands = (res.multiHandLandmarks || []).map((l) => {
    const lm = l.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));   // mirror
    return { lm, gesture: classify(lm) };
  });
  if (!hands.length) { target.active = false; statusEl.textContent = "Haath camera ke saamne laayein 👋"; return; }
  target.active = true;
  statusEl.textContent = "Gesture: " + hands.map((h) => h.gesture).join(" + ");

  if (hands.length === 2) {
    const a = hands[0].lm[9], b = hands[1].lm[9];
    target.pos.copy(toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
    target.scale = THREE.MathUtils.clamp(dist(a, b) * 3.2, 0.3, 4);
    const roll = Math.atan2(-(b.y - a.y), b.x - a.x);
    target.quat.setFromEuler(new THREE.Euler(0, 0, roll));
  } else {
    const h = hands[0], lm = h.lm;
    target.pos.copy(toWorld(lm[9]));
    const handSize = dist(lm[0], lm[9]);                          // paas = bada
    target.scale = THREE.MathUtils.clamp(handSize * 9, 0.4, 3.5);
    const roll = Math.atan2(-(lm[9].y - lm[0].y), lm[9].x - lm[0].x) - Math.PI / 2;
    const yaw = (lm[17].z - lm[5].z) * 12;                        // haath ghumane par
    const pitch = (lm[0].z - lm[9].z) * 12;
    target.quat.setFromEuler(new THREE.Euler(pitch, yaw, roll));

    if (h.gesture === "pinch") { hue = (hue + 0.01) % 1; solid.material.color.setHSL(hue, 0.9, 0.55); }
    if (h.gesture === "fist" && prevGesture !== "fist" && performance.now() - lastShapeChange > 800) {
      lastShapeChange = performance.now(); setShape(shapeIndex + 1);
    }
  }
  prevGesture = hands[0].gesture;
}

// ---------- Overlay: haath ka skeleton ----------
const BONES = [[0,1,2,3,4],[0,5,6,7,8],[0,9,10,11,12],[0,13,14,15,16],[0,17,18,19,20],[5,9,13,17]];
function drawHands() {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  octx.strokeStyle = "rgba(255,255,255,.55)"; octx.lineWidth = 2; octx.fillStyle = "#fff";
  hands.forEach(({ lm }) => {
    const P = lm.map((p) => ({ x: p.x * overlay.width, y: p.y * overlay.height }));
    BONES.forEach((b) => { octx.beginPath(); b.forEach((j, i) => (i ? octx.lineTo(P[j].x, P[j].y) : octx.moveTo(P[j].x, P[j].y))); octx.stroke(); });
    P.forEach((p) => { octx.beginPath(); octx.arc(p.x, p.y, 3, 0, 7); octx.fill(); });
  });
}

// ---------- Render loop ----------
const clock = new THREE.Clock();
function animate() {
  const t = clock.getElapsedTime();
  const k = 0.18;                                                  // smoothing
  if (target.active) {
    group.position.lerp(target.pos, k);
    group.quaternion.slerp(target.quat, k);
    group.scale.setScalar(THREE.MathUtils.lerp(group.scale.x, target.scale, k));
  } else if (!mouseMode) {                                         // haath nahi: dheere ghoomta rahe
    group.position.lerp(new THREE.Vector3(0, Math.sin(t) * 0.2, 0), 0.05);
    group.rotation.y += 0.01; group.rotation.x += 0.004;
    group.scale.setScalar(THREE.MathUtils.lerp(group.scale.x, 1.2, 0.05));
  }
  punch *= 0.9;
  solid.scale.setScalar(1 + punch * 0.4);
  stars.rotation.y = t * 0.02;
  renderer.render(scene, camera);
  drawHands();
  requestAnimationFrame(animate);
}
animate();

// ---------- Camera ----------
document.getElementById("start").onclick = async () => {
  if (!window.Hands) { statusEl.textContent = "MediaPipe load nahi hua - internet check karein"; return; }
  statusEl.textContent = "Camera aur model load ho raha hai...";
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: "user" } });
    await video.play();
  } catch (e) { statusEl.textContent = "Camera permission nahi mili: " + e.message; return; }
  const tracker = new window.Hands({ locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${f}` });
  tracker.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 });
  tracker.onResults(onResults);
  const loop = async () => { if (video.readyState >= 2) await tracker.send({ image: video }); requestAnimationFrame(loop); };
  loop();
};

// ---------- Mouse fallback ----------
let mouseMode = false;
document.getElementById("mouse").onclick = () => {
  mouseMode = true;
  statusEl.textContent = "Mouse mode: drag = ghumao, scroll = size, click = agla shape";
  let drag = false, moved = false;
  addEventListener("pointerdown", (e) => { if (e.target.closest(".hud")) return; drag = true; moved = false; });
  addEventListener("pointerup", () => { if (drag && !moved) setShape(shapeIndex + 1); drag = false; });
  addEventListener("pointermove", (e) => {
    if (!drag) return; moved = true;
    group.rotation.y += e.movementX * 0.01; group.rotation.x += e.movementY * 0.01;
  });
  addEventListener("wheel", (e) => group.scale.multiplyScalar(e.deltaY > 0 ? 0.95 : 1.05));
};

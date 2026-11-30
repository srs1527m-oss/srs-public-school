import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/* =====================================================================
 * SRS Public School | Haath se 3D
 * Three.js 0.160.0 + MediaPipe Hands 0.4.1675469240 (global `Hands`)
 *
 * NOTE: Saare `let` variables sabse upar declare hain, animate() sabse
 * neeche shuru hota hai. Isse "Cannot access before initialization"
 * (TDZ) error nahi aata.
 * ===================================================================== */

/* ---------- 1. Constants ---------- */
const COLORS = { blueDark: "#072a63", gold: "#f4b41a", goldLight: "#ffd96a", white: "#ffffff" };
const MP_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240";
const LERP = 0.18; // lerp/slerp ka 60fps-equivalent step
const FIST_COOLDOWN_MS = 800;
const FIST_CONFIRM_FRAMES = 3; // flicker rokne ke liye
const OPEN_RATIO = 1.05; // tip-wrist / pip-wrist > 1.05 => ungli khuli
const PINCH_RATIO = 0.35; // dist(4,8) < 0.35 * dist(0,9) => pinch
const NO_HAND_GRACE_MS = 280;
const CAM_Z = 7.5;
const CAM_FOV = 50;
const FINGERS = [
  [8, 6], // index (tip, pip)
  [12, 10], // middle
  [16, 14], // ring
  [20, 18], // pinky
];
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];
const SHAPE_NAMES = ["SRS Logo Sikka", "Icosahedron", "Cube", "Sphere", "Torus Knot", "Octahedron", "Torus"];

/* ---------- 2. DOM ---------- */
const stage = document.getElementById("stage");
const video = document.getElementById("video");
const threeCanvas = document.getElementById("three");
const overlay = document.getElementById("overlay");
const octx = overlay.getContext("2d");
const btnCamera = document.getElementById("btn-camera");
const btnMouse = document.getElementById("btn-mouse");
const mouseHelp = document.getElementById("mouse-help");
const elShape = document.getElementById("st-shape");
const elHands = document.getElementById("st-hands");
const elGesture = document.getElementById("st-gesture");
const elMessage = document.getElementById("message");

/* ---------- 3. Mutable state (animate() se PEHLE declare) ---------- */
let W = window.innerWidth;
let H = window.innerHeight;
let mouseMode = false;
let cameraOn = false;
let tracker = null;
let trackerBusy = false;
let detectRaf = 0;
let stream = null;
let frame = { at: 0, hands: [] }; // latest processed hand frame
let lastHandSeenAt = -Infinity;
let shapeIndex = 0;
let lastShapeChangeAt = -Infinity;
let fistOn = 0;
let fistOff = 0;
let fistActive = false;
let pinching = false;
let hue = 0.12;
let tinted = false;
let pulse = 0;
let idleYaw = 0;
let currentScale = 1;
let mouseScale = 1;
let frozen = false; // sirf testing ke liye
let drag = null;
let lastTime = performance.now();
let lastStatusKey = "";

/* ---------- 4. Three.js setup ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: threeCanvas, antialias: true, alpha: true });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CAM_FOV, W / H, 0.1, 100);
camera.position.set(0, 0, CAM_Z);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

scene.add(new THREE.AmbientLight(0xffffff, 0.45));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
keyLight.position.set(3, 4, 6);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x6fa8ff, 1.1);
rimLight.position.set(-5, -2, -4);
scene.add(rimLight);
const goldLight = new THREE.PointLight(0xffd96a, 18, 20);
goldLight.position.set(-3, 2.5, 4);
scene.add(goldLight);

/* ---------- 5. Logo texture (CanvasTexture) ---------- */
function fitFont(ctx, text, weight, family, startSize, maxWidth) {
  let size = startSize;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > 8 && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

function drawSpaced(ctx, text, cx, y, spacing) {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let x = cx - total / 2;
  ctx.textAlign = "left";
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i] + spacing;
  });
}

function drawLogoCanvas(size = 1024) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const s = size;
  const cx = s / 2;
  const cy = s / 2;

  // Sunehra gradient
  const grad = g.createRadialGradient(cx * 0.8, cy * 0.7, s * 0.04, cx, cy, s * 0.74);
  grad.addColorStop(0, "#fff0b8");
  grad.addColorStop(0.35, COLORS.goldLight);
  grad.addColorStop(0.7, COLORS.gold);
  grad.addColorStop(1, "#b97a05");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);

  // Safed moti kinara: safed patti + moti
  const pearlR = s * 0.452;
  const pearlRadius = s * 0.0215;
  g.lineWidth = pearlRadius * 2.5;
  g.strokeStyle = "#ffffff";
  g.beginPath();
  g.arc(cx, cy, pearlR, 0, Math.PI * 2);
  g.stroke();
  const pearls = 54;
  for (let i = 0; i < pearls; i++) {
    const a = (i / pearls) * Math.PI * 2;
    const px = cx + Math.cos(a) * pearlR;
    const py = cy + Math.sin(a) * pearlR;
    const pg = g.createRadialGradient(px - pearlRadius * 0.35, py - pearlRadius * 0.35, pearlRadius * 0.1, px, py, pearlRadius);
    pg.addColorStop(0, "#ffffff");
    pg.addColorStop(0.6, "#ececec");
    pg.addColorStop(1, "#b9b9b9");
    g.fillStyle = pg;
    g.beginPath();
    g.arc(px, py, pearlRadius, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(90,90,90,0.35)";
    g.lineWidth = 1.5;
    g.stroke();
  }

  // Neeli patli ring
  g.strokeStyle = COLORS.blueDark;
  g.lineWidth = s * 0.0085;
  g.beginPath();
  g.arc(cx, cy, s * 0.402, 0, Math.PI * 2);
  g.stroke();

  g.textBaseline = "middle";
  g.textAlign = "center";

  // "SRS" bade neele aksharon mein
  const srsFamily = 'Georgia, "Times New Roman", serif';
  const srsSize = fitFont(g, "SRS", "800", srsFamily, s * 0.34, s * 0.62);
  g.font = `800 ${srsSize}px ${srsFamily}`;
  g.fillStyle = "rgba(255,246,200,0.85)"; // halka ubhaar
  g.fillText("SRS", cx + s * 0.005, s * 0.39 + s * 0.007);
  g.fillStyle = COLORS.blueDark;
  g.fillText("SRS", cx, s * 0.39);

  // Chhota divider
  g.strokeStyle = COLORS.blueDark;
  g.lineWidth = s * 0.004;
  g.beginPath();
  g.moveTo(cx - s * 0.2, s * 0.578);
  g.lineTo(cx - s * 0.03, s * 0.578);
  g.moveTo(cx + s * 0.03, s * 0.578);
  g.lineTo(cx + s * 0.2, s * 0.578);
  g.stroke();
  g.fillStyle = COLORS.blueDark;
  g.beginPath();
  g.moveTo(cx, s * 0.563);
  g.lineTo(cx + s * 0.012, s * 0.578);
  g.lineTo(cx, s * 0.593);
  g.lineTo(cx - s * 0.012, s * 0.578);
  g.fill();

  // "PUBLIC SCHOOL"
  const psFamily = '"Segoe UI", Arial, Helvetica, sans-serif';
  const psSize = fitFont(g, "PUBLIC  SCHOOL", "800", psFamily, s * 0.07, s * 0.56);
  g.font = `800 ${psSize}px ${psFamily}`;
  g.fillStyle = COLORS.blueDark;
  drawSpaced(g, "PUBLIC SCHOOL", cx, s * 0.655, psSize * 0.12);

  // Tagline
  const tagFamily = 'Georgia, "Times New Roman", serif';
  const tagSize = fitFont(g, "Quality Education for a Better Future", "italic 600", tagFamily, s * 0.036, s * 0.54);
  g.font = `italic 600 ${tagSize}px ${tagFamily}`;
  g.fillStyle = COLORS.blueDark;
  g.textAlign = "center";
  g.fillText("Quality Education for a Better Future", cx, s * 0.74);

  return c;
}

/* ---------- 6. Shapes ---------- */
const holder = new THREE.Group();
scene.add(holder);

const colorMats = []; // pinch par jinka rang badalta hai
let rimMat; // logo ka safed metallic kinara (tint bhi hota hai)
const shapes = []; // har index ka Object3D

function buildLogo() {
  const canvas = drawLogoCanvas(1024);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Cylinder ke dhakkan (cap) ki texture ki disha alag hoti hai:
  // front: rotation = +PI/2 (center 0.5,0.5)
  const front = new THREE.CanvasTexture(canvas);
  front.colorSpace = THREE.SRGBColorSpace;
  front.anisotropy = maxAniso;
  front.center.set(0.5, 0.5);
  front.rotation = Math.PI / 2;

  // back: clone, rotation = -PI/2, repeat (-1,-1)
  const back = front.clone();
  back.colorSpace = THREE.SRGBColorSpace;
  back.anisotropy = maxAniso;
  back.center.set(0.5, 0.5);
  back.rotation = -Math.PI / 2;
  back.repeat.set(-1, -1);
  back.needsUpdate = true;

  rimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.16, envMapIntensity: 1.2 });
  const faceOpts = { color: 0xffffff, metalness: 0.4, roughness: 0.38, envMapIntensity: 0.8 };
  const frontMat = new THREE.MeshStandardMaterial({ ...faceOpts, map: front });
  const backMat = new THREE.MeshStandardMaterial({ ...faceOpts, map: back });

  // materials: [side, top, bottom]
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.28, 96, 1, false), [rimMat, frontMat, backMat]);
  coin.rotation.x = Math.PI / 2; // top cap camera ki taraf (+Z)

  const group = new THREE.Group();
  group.add(coin);
  // Kinare par patli metallic ring (dono taraf)
  const ringGeo = new THREE.TorusGeometry(1.5, 0.045, 20, 120);
  [-0.14, 0.14].forEach((z) => {
    const ring = new THREE.Mesh(ringGeo, rimMat);
    ring.position.z = z;
    group.add(ring);
  });
  return group;
}

function buildPlain(geometry, flat = false) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.32, flatShading: flat, envMapIntensity: 1 });
  colorMats.push(mat);
  return new THREE.Mesh(geometry, mat);
}

shapes.push(buildLogo());
shapes.push(buildPlain(new THREE.IcosahedronGeometry(1.55, 0), true));
shapes.push(buildPlain(new THREE.BoxGeometry(2.2, 2.2, 2.2)));
shapes.push(buildPlain(new THREE.SphereGeometry(1.45, 64, 40)));
shapes.push(buildPlain(new THREE.TorusKnotGeometry(1.0, 0.34, 180, 28)));
shapes.push(buildPlain(new THREE.OctahedronGeometry(1.8, 0), true));
shapes.push(buildPlain(new THREE.TorusGeometry(1.25, 0.5, 36, 80)));
shapes.forEach((s, i) => {
  s.visible = i === shapeIndex;
  holder.add(s);
});

function applyColor() {
  const c = new THREE.Color().setHSL(hue, 0.85, 0.47);
  colorMats.forEach((m) => m.color.copy(c));
  rimMat.color.set(tinted ? c : 0xffffff);
}
applyColor();

/* ---------- 7. Screen <-> world mapping ---------- */
function frameRect() {
  // Video object-fit: cover ke hisaab se frame ka rect
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const s = Math.max(W / vw, H / vh);
  const dw = vw * s;
  const dh = vh * s;
  return { dw, dh, ox: (W - dw) / 2, oy: (H - dh) / 2 };
}

// Landmark (0..1, video frame) -> screen px (mirror ke saath)
function toScreen(lm, r = frameRect()) {
  return { x: W - (r.ox + lm.x * r.dw), y: r.oy + lm.y * r.dh };
}

function screenToWorld(sx, sy) {
  const halfH = Math.tan(THREE.MathUtils.degToRad(CAM_FOV / 2)) * CAM_Z;
  const halfW = halfH * (W / H);
  return { x: (sx / W * 2 - 1) * halfW, y: (1 - sy / H * 2) * halfH };
}

// Display-space 3D point (x right, y up, z camera ki taraf), units = px
function displayPoint(lm, r) {
  return new THREE.Vector3(-lm.x * r.dw, -lm.y * r.dh, -lm.z * r.dw);
}

/* ---------- 8. Gesture detection ---------- */
// aspect-corrected distance (x ko vw/vh se scale)
function makeDist(r) {
  return (a, b) => Math.hypot((a.x - b.x) * r.dw, (a.y - b.y) * r.dh, (a.z - b.z) * r.dw);
}

function analyzeHand(lm, r = frameRect()) {
  const d = makeDist(r);
  const wrist = lm[0];
  // Ungli "khuli": tip, wrist se pip ke 1.05 guna se zyada door
  const open = FINGERS.map(([tip, pip]) => d(lm[tip], wrist) > OPEN_RATIO * d(lm[pip], wrist));
  const openCount = open.filter(Boolean).length;
  const palmLen = d(lm[0], lm[9]);
  const pinchDist = d(lm[4], lm[8]);
  const isFist = openCount === 0;
  const isPinch = !isFist && pinchDist < PINCH_RATIO * palmLen;
  return { open, openCount, isFist, isPinch, palmLen, pinchDist, sizeN: palmLen / r.dh };
}

function palmPose(lm, r) {
  const P = (i) => displayPoint(lm[i], r);
  const up = P(9).sub(P(0)).normalize();
  const side = P(5).sub(P(17)).normalize();
  const n = new THREE.Vector3().crossVectors(side, up).normalize();
  if (n.z < 0) n.negate(); // hatheli/peeth ke beech flip nahi, object hamesha camera ki taraf
  const roll = Math.atan2(-up.x, up.y);
  n.applyAxisAngle(new THREE.Vector3(0, 0, 1), -roll);
  const yaw = Math.atan2(n.x, n.z);
  const pitch = Math.asin(THREE.MathUtils.clamp(-n.y, -1, 1));
  return { roll, yaw, pitch };
}

function gestureLabel(hs) {
  if (!hs.length) return "-";
  if (hs.length >= 2) return "Do haath";
  const h = hs[0];
  if (h.isFist) return "Mutthi";
  if (h.isPinch) return "Pinch";
  return "Khula haath";
}

function processResults(results, now = performance.now()) {
  const lists = (results && results.multiHandLandmarks) || [];
  const r = frameRect();
  const handsOut = lists.slice(0, 2).map((lm) => {
    const a = analyzeHand(lm, r);
    const palmScreen = toScreen(lm[9], r);
    return {
      lm,
      ...a,
      palmScreen,
      world: screenToWorld(palmScreen.x, palmScreen.y),
      pose: palmPose(lm, r),
      pinchScreen: toScreen({ x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 }, r),
    };
  });
  frame = { at: now, hands: handsOut };
  if (handsOut.length) lastHandSeenAt = now;

  // Mutthi: shuru hone par (rising edge) agla shape, 800 ms cooldown
  if (handsOut.some((h) => h.isFist)) {
    fistOn++;
    fistOff = 0;
  } else {
    fistOff++;
    fistOn = 0;
  }
  if (!fistActive && fistOn >= FIST_CONFIRM_FRAMES) {
    fistActive = true;
    tryNextShape(now);
  } else if (fistActive && fistOff >= FIST_CONFIRM_FRAMES) {
    fistActive = false;
  }

  pinching = handsOut.some((h) => h.isPinch);
}

/* ---------- 9. Shape / colour ---------- */
function showShape(i) {
  shapeIndex = ((i % shapes.length) + shapes.length) % shapes.length;
  shapes.forEach((s, k) => {
    s.visible = k === shapeIndex;
  });
  pulse = 0.35;
}

function tryNextShape(now = performance.now()) {
  if (now - lastShapeChangeAt < FIST_COOLDOWN_MS) return false;
  lastShapeChangeAt = now;
  showShape(shapeIndex + 1);
  return true;
}

/* ---------- 10. Targets (hand / mouse / idle) ---------- */
const target = {
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  scale: 1,
};
const mouseQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, -0.4, 0));
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();

function updateTargets(dt, now) {
  if (frozen) return;

  if (mouseMode) {
    target.pos.set(0, 0, 0);
    target.scale = mouseScale;
    if (!drag) {
      mouseQuat.premultiply(tmpQ.setFromAxisAngle(AXIS_Y, dt * 0.35));
    }
    target.quat.copy(mouseQuat);
    return;
  }

  const visible = frame.hands.length > 0 && now - lastHandSeenAt < NO_HAND_GRACE_MS;
  if (cameraOn && visible && frame.hands.length >= 2) {
    // Do haath: dono ke beech, doori se size, line ke angle se rotation
    const [a, b] = [...frame.hands].sort((p, q) => p.palmScreen.x - q.palmScreen.x);
    const mx = (a.palmScreen.x + b.palmScreen.x) / 2;
    const my = (a.palmScreen.y + b.palmScreen.y) / 2;
    const wpos = screenToWorld(mx, my);
    target.pos.set(wpos.x, wpos.y, 0);
    const distN = Math.hypot(b.palmScreen.x - a.palmScreen.x, b.palmScreen.y - a.palmScreen.y) / H;
    target.scale = THREE.MathUtils.clamp(0.35 + distN * 1.7, 0.4, 2.8);
    const roll = Math.atan2(b.world.y - a.world.y, b.world.x - a.world.x);
    target.quat.setFromEuler(tmpE.set(0, 0, roll, "ZYX"));
  } else if (cameraOn && visible) {
    // Ek haath: hatheli (landmark 9) ke saath, roll/yaw/pitch, paas = bada
    const h = frame.hands[0];
    target.pos.set(h.world.x, h.world.y, 0);
    const t = THREE.MathUtils.clamp((h.sizeN - 0.08) / (0.32 - 0.08), 0, 1);
    target.scale = 0.45 + t * 1.5;
    target.quat.setFromEuler(tmpE.set(h.pose.pitch, h.pose.yaw, h.pose.roll, "ZYX"));
  } else {
    // Haath nahi: dheere ghoomta rahe
    idleYaw += dt * 0.5;
    target.pos.set(0, 0, 0);
    target.scale = 1;
    target.quat.setFromEuler(tmpE.set(0.18 * Math.sin(idleYaw * 0.6), idleYaw, 0, "ZYX"));
  }

  // Pinch: rang badalta rahe
  if (pinching && cameraOn && visible) {
    hue = (hue + dt * 0.35) % 1;
    tinted = true;
    applyColor();
  }
}

/* ---------- 11. Overlay (2D skeleton) ---------- */
function drawOverlay() {
  octx.clearRect(0, 0, W, H);
  if (!cameraOn || mouseMode || !frame.hands.length) return;
  const r = frameRect();

  frame.hands.forEach((h) => {
    const pts = h.lm.map((p) => toScreen(p, r));
    octx.lineWidth = 3;
    octx.lineCap = "round";
    octx.strokeStyle = COLORS.goldLight;
    octx.shadowColor = COLORS.gold;
    octx.shadowBlur = 8;
    octx.beginPath();
    HAND_CONNECTIONS.forEach(([i, j]) => {
      octx.moveTo(pts[i].x, pts[i].y);
      octx.lineTo(pts[j].x, pts[j].y);
    });
    octx.stroke();
    octx.shadowBlur = 0;
    pts.forEach((p, i) => {
      const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      octx.fillStyle = tip ? COLORS.gold : COLORS.white;
      octx.strokeStyle = COLORS.blueDark;
      octx.lineWidth = 2;
      octx.beginPath();
      octx.arc(p.x, p.y, tip ? 6 : 4, 0, Math.PI * 2);
      octx.fill();
      octx.stroke();
    });
    if (h.isPinch) {
      octx.strokeStyle = "#ff7a59";
      octx.lineWidth = 4;
      octx.beginPath();
      octx.arc(h.pinchScreen.x, h.pinchScreen.y, 16, 0, Math.PI * 2);
      octx.stroke();
    }
    if (h.isFist) {
      octx.strokeStyle = COLORS.white;
      octx.lineWidth = 4;
      octx.beginPath();
      octx.arc(h.palmScreen.x, h.palmScreen.y, 26, 0, Math.PI * 2);
      octx.stroke();
    }
  });

  if (frame.hands.length >= 2) {
    const [a, b] = frame.hands;
    octx.setLineDash([10, 8]);
    octx.strokeStyle = COLORS.goldLight;
    octx.lineWidth = 3;
    octx.beginPath();
    octx.moveTo(a.palmScreen.x, a.palmScreen.y);
    octx.lineTo(b.palmScreen.x, b.palmScreen.y);
    octx.stroke();
    octx.setLineDash([]);
  }
}

/* ---------- 12. Camera + MediaPipe ---------- */
function setMessage(text, isError = false) {
  elMessage.textContent = text || "";
  elMessage.classList.toggle("error", Boolean(isError));
}

async function detectLoop() {
  if (!cameraOn) return;
  if (!trackerBusy && video.readyState >= 2) {
    trackerBusy = true;
    try {
      await tracker.send({ image: video });
    } catch (err) {
      console.error("Hand tracking error:", err);
    }
    trackerBusy = false;
  }
  detectRaf = requestAnimationFrame(detectLoop);
}

async function startCamera() {
  if (cameraOn) return;
  btnCamera.disabled = true;
  setMessage("Camera khul raha hai... permission allow karo.");
  try {
    if (typeof Hands === "undefined") {
      throw new Error("MediaPipe Hands load nahi hua (internet / CDN check karo). Mouse Mode se test kar sakte ho.");
    }
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Camera ke liye https ya localhost zaroori hai.");
    }
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();

    tracker = new Hands({ locateFile: (file) => `${MP_BASE}/${file}` });
    tracker.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5,
      selfieMode: false, // mirror hum khud CSS/mapping se karte hain
    });
    tracker.onResults((res) => processResults(res));
    setMessage("Hand model load ho raha hai (pehli baar thoda time lagta hai)...");
    await tracker.initialize();

    cameraOn = true;
    video.classList.add("on");
    setMouseMode(false);
    btnCamera.textContent = "Camera Stop";
    setMessage("Camera chalu. Haath camera ke saamne laao.");
    detectRaf = requestAnimationFrame(detectLoop);
  } catch (err) {
    console.error(err);
    stopCamera();
    let msg = err.message || String(err);
    if (err.name === "NotAllowedError") msg = "Camera permission nahi mili. Browser mein allow karke dobara try karo.";
    if (err.name === "NotFoundError") msg = "Camera nahi mila. Webcam jodo ya Mouse Mode use karo.";
    setMessage(msg, true);
  } finally {
    btnCamera.disabled = false;
  }
}

function stopCamera() {
  cameraOn = false;
  cancelAnimationFrame(detectRaf);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  video.classList.remove("on");
  if (tracker && tracker.close) {
    try {
      tracker.close();
    } catch (e) {
      /* ignore */
    }
  }
  tracker = null;
  trackerBusy = false;
  frame = { at: 0, hands: [] };
  pinching = false;
  fistActive = false;
  fistOn = fistOff = 0;
  btnCamera.textContent = "Camera Start";
}

/* ---------- 13. Mouse fallback ---------- */
function setMouseMode(on) {
  mouseMode = on;
  btnMouse.setAttribute("aria-pressed", String(on));
  btnMouse.textContent = `Mouse Mode: ${on ? "On" : "Off"}`;
  mouseHelp.hidden = !on;
  stage.classList.toggle("mouse-mode", on);
  if (on) mouseQuat.copy(target.quat);
  if (!on) drag = null;
}

stage.addEventListener("pointerdown", (e) => {
  if (!mouseMode) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, t: performance.now() };
  stage.setPointerCapture(e.pointerId);
  stage.classList.add("dragging");
});

stage.addEventListener("pointermove", (e) => {
  if (!mouseMode || !drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  mouseQuat.premultiply(tmpQ.setFromAxisAngle(AXIS_Y, dx * 0.012));
  mouseQuat.premultiply(tmpQ.setFromAxisAngle(AXIS_X, dy * 0.012));
});

function endDrag(e) {
  if (!drag || drag.id !== e.pointerId) return;
  const quickClick = drag.moved < 6 && performance.now() - drag.t < 500;
  drag = null;
  stage.classList.remove("dragging");
  if (quickClick && e.type === "pointerup") {
    lastShapeChangeAt = performance.now();
    showShape(shapeIndex + 1); // click = agla shape
  }
}
stage.addEventListener("pointerup", endDrag);
stage.addEventListener("pointercancel", endDrag);

stage.addEventListener(
  "wheel",
  (e) => {
    if (!mouseMode) return;
    e.preventDefault();
    mouseScale = THREE.MathUtils.clamp(mouseScale * Math.exp(-e.deltaY * 0.0015), 0.3, 3);
  },
  { passive: false }
);

btnMouse.addEventListener("click", () => setMouseMode(!mouseMode));
btnCamera.addEventListener("click", () => (cameraOn ? stopCamera() : startCamera()));

/* ---------- 14. Resize ---------- */
function resize() {
  W = window.innerWidth;
  H = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  overlay.width = Math.round(W * dpr);
  overlay.height = Math.round(H * dpr);
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);

/* ---------- 15. HUD status ---------- */
function updateStatus() {
  const g = mouseMode ? "Mouse" : gestureLabel(frame.hands);
  const key = `${shapeIndex}|${frame.hands.length}|${g}`;
  if (key === lastStatusKey) return;
  lastStatusKey = key;
  elShape.textContent = SHAPE_NAMES[shapeIndex];
  elHands.textContent = String(frame.hands.length);
  elGesture.textContent = g;
}

/* ---------- 16. Main loop ---------- */
function animate(nowMs) {
  requestAnimationFrame(animate);
  const now = typeof nowMs === "number" ? nowMs : performance.now();
  const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  // Camera band ho ya haath gaye hon to purana frame hata do
  if (frame.hands.length && now - lastHandSeenAt > NO_HAND_GRACE_MS) {
    frame = { at: now, hands: [] };
    pinching = false;
  }

  updateTargets(dt, now);

  const k = 1 - Math.pow(1 - LERP, dt * 60); // frame-rate independent ~0.18
  holder.position.lerp(target.pos, k);
  holder.quaternion.slerp(target.quat, k);
  pulse = Math.max(0, pulse - dt * 1.1);
  currentScale += (target.scale * (1 + pulse) - currentScale) * k;
  holder.scale.setScalar(currentScale);

  renderer.render(scene, camera);
  drawOverlay();
  updateStatus();
}

/* ---------- 17. Testing hooks ---------- */
window.__hand3d = {
  THREE,
  holder,
  get state() {
    return {
      shapeIndex,
      shapeName: SHAPE_NAMES[shapeIndex],
      mouseMode,
      cameraOn,
      hue,
      tinted,
      hands: frame.hands.length,
      scale: currentScale,
      position: holder.position.toArray(),
    };
  },
  setFrozen(v) {
    frozen = Boolean(v);
  },
  setPose({ euler = [0, 0, 0], scale = 1, pos = [0, 0, 0], instant = true } = {}) {
    target.quat.setFromEuler(new THREE.Euler(euler[0], euler[1], euler[2], "ZYX"));
    target.pos.set(pos[0], pos[1], pos[2] || 0);
    target.scale = scale;
    if (instant) {
      holder.quaternion.copy(target.quat);
      holder.position.copy(target.pos);
      currentScale = scale;
      pulse = 0;
    }
  },
  setShape: (i) => showShape(i),
  setMouseMode,
  // Synthetic landmarks inject karo (camera ke bina gesture logic test)
  inject(landmarkLists, simulateCamera = true) {
    if (simulateCamera) cameraOn = true;
    processResults({ multiHandLandmarks: landmarkLists }, performance.now());
  },
  analyzeHand,
  resetCooldown() {
    lastShapeChangeAt = -Infinity;
  },
};

/* ---------- 18. Start (sabse aakhir mein) ---------- */
resize();
updateStatus();
requestAnimationFrame(animate);

/* =====================================================================
 * SRS Public School | Haath ka 2D Animation
 * MediaPipe Hands 0.4.1675469240 (global `Hands`) + Canvas 2D particles
 *
 * NOTE: Saare `let` variables sabse upar declare hain, loop sabse neeche
 * shuru hota hai ("Cannot access before initialization" se bachne ke liye).
 * ===================================================================== */

/* ---------- 1. Constants ---------- */
const MP_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240";
const OPEN_RATIO = 1.05; // tip-wrist / pip-wrist > 1.05 => ungli khuli
const PINCH_RATIO = 0.35; // dist(4,8) < 0.35 * dist(0,9) => pinch
const FINGERS = [
  [8, 6],
  [12, 10],
  [16, 14],
  [20, 18],
];
const TIPS = [4, 8, 12, 16, 20];
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];
const N = 1400; // particles
const BUCKETS = 24; // rang ke dibbe (batch drawing)
const GOLD_HUE = 43;
const BLUE_OFFSET = 172; // gold + 172 = neela (~215)
const STROKE_LIFE_MS = 7000;
const MAX_STROKES = 24;
const NO_HAND_GRACE_MS = 250;

/* ---------- 2. DOM ---------- */
const stage = document.getElementById("stage");
const video = document.getElementById("video");
const canvas = document.getElementById("fx");
const ctx = canvas.getContext("2d");
const btnCamera = document.getElementById("btn-camera");
const btnMouse = document.getElementById("btn-mouse");
const btnClear = document.getElementById("btn-clear");
const mouseHelp = document.getElementById("mouse-help");
const elHands = document.getElementById("st-hands");
const elGesture = document.getElementById("st-gesture");
const elSwatch = document.getElementById("st-swatch");
const elMessage = document.getElementById("message");

/* ---------- 3. Mutable state (loop se PEHLE declare) ---------- */
let W = window.innerWidth;
let H = window.innerHeight;
let mouseMode = false;
let cameraOn = false;
let tracker = null;
let trackerBusy = false;
let detectRaf = 0;
let stream = null;
let frame = { at: 0, hands: [] };
let lastHandSeenAt = -Infinity;
let hue = GOLD_HUE; // global rang (degrees)
let t = 0;
let lastTime = performance.now();
let lastStatusKey = "";
let strokes = []; // pinch drawings
let activeStroke = new Map(); // slot -> stroke
let bolt = { pts: [], at: 0, active: false };
let smooth = []; // slot-wise smoothed positions
let mouse = { x: -9999, y: -9999, down: false, shift: false, seen: false };
let anchor = null; // right-click se doosra point
let lastMode = "-";
let effects = { open: false, fist: false, pinch: false, point: false, energy: false };

/* ---------- 4. Particles ---------- */
const px = new Float32Array(N);
const py = new Float32Array(N);
const vx = new Float32Array(N);
const vy = new Float32Array(N);
const ph = new Float32Array(N);
const hueOff = new Float32Array(N);
const big = new Uint8Array(N);

function seedParticles() {
  for (let i = 0; i < N; i++) {
    px[i] = Math.random() * W;
    py[i] = Math.random() * H;
    vx[i] = (Math.random() - 0.5) * 20;
    vy[i] = (Math.random() - 0.5) * 20;
    ph[i] = Math.random() * Math.PI * 2;
    hueOff[i] = (Math.random() < 0.3 ? BLUE_OFFSET : 0) + (Math.random() - 0.5) * 24;
    big[i] = Math.random() < 0.18 ? 1 : 0;
  }
}

/* ---------- 5. Geometry: video frame -> screen ---------- */
function frameRect() {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const s = Math.max(W / vw, H / vh);
  const dw = vw * s;
  const dh = vh * s;
  return { dw, dh, ox: (W - dw) / 2, oy: (H - dh) / 2 };
}

function toScreen(lm, r = frameRect()) {
  return { x: W - (r.ox + lm.x * r.dw), y: r.oy + lm.y * r.dh };
}

/* ---------- 6. Gesture detection ---------- */
function analyzeHand(lm, r = frameRect()) {
  const d = (a, b) => Math.hypot((a.x - b.x) * r.dw, (a.y - b.y) * r.dh, (a.z - b.z) * r.dw);
  const wrist = lm[0];
  // Ungli "khuli": tip, wrist se pip ke 1.05 guna se zyada door
  const open = FINGERS.map(([tip, pip]) => d(lm[tip], wrist) > OPEN_RATIO * d(lm[pip], wrist));
  const openCount = open.filter(Boolean).length;
  const palmLen = d(lm[0], lm[9]);
  const pinchDist = d(lm[4], lm[8]);
  const isFist = openCount === 0;
  const isPinch = !isFist && pinchDist < PINCH_RATIO * palmLen;
  const isPoint = !isPinch && open[0] && !open[1] && !open[2] && !open[3];
  const isOpen = !isPinch && !isPoint && openCount >= 3;
  let mode = "none";
  if (isFist) mode = "fist";
  else if (isPinch) mode = "pinch";
  else if (isPoint) mode = "point";
  else if (isOpen) mode = "open";
  return { open, openCount, palmLen, pinchDist, isFist, isPinch, isPoint, isOpen, mode };
}

function processResults(results, now = performance.now()) {
  const lists = (results && results.multiHandLandmarks) || [];
  const r = frameRect();
  const hs = lists.slice(0, 2).map((lm) => {
    const a = analyzeHand(lm, r);
    const pts = lm.map((p) => toScreen(p, r));
    return {
      lm,
      pts,
      ...a,
      palm: pts[9],
      tips: TIPS.map((i) => pts[i]),
      indexTip: pts[8],
      pinchPt: { x: (pts[4].x + pts[8].x) / 2, y: (pts[4].y + pts[8].y) / 2 },
    };
  });
  // Stable slot order: baayen se daayen
  hs.sort((a, b) => a.palm.x - b.palm.x);
  frame = { at: now, hands: hs };
  if (hs.length) lastHandSeenAt = now;
}

/* ---------- 7. Inputs (camera haath ya mouse) ---------- */
function buildInputs() {
  const list = [];
  if (mouseMode) {
    if (mouse.seen) {
      const mode = mouse.down ? (mouse.shift ? "pinch" : "fist") : "open";
      list.push({ palm: { x: mouse.x, y: mouse.y }, tips: [{ x: mouse.x, y: mouse.y }], indexTip: { x: mouse.x, y: mouse.y }, pinchPt: { x: mouse.x, y: mouse.y }, mode });
      if (anchor) list.push({ palm: anchor, tips: [anchor], indexTip: anchor, pinchPt: anchor, mode: "none" });
    }
    return list;
  }
  frame.hands.forEach((h) => list.push(h));
  return list;
}

function smoothInputs(inputs) {
  // Landmark jitter kam karne ke liye halka smoothing
  return inputs.map((inp, i) => {
    const prev = smooth[i];
    const k = 0.55;
    const blend = (a, b) => (a && b ? { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } : b);
    const out = {
      mode: inp.mode,
      palm: blend(prev && prev.palm, inp.palm),
      indexTip: blend(prev && prev.indexTip, inp.indexTip),
      pinchPt: blend(prev && prev.pinchPt, inp.pinchPt),
      tips: inp.tips.map((tp, j) => blend(prev && prev.tips && prev.tips[j], tp)),
    };
    smooth[i] = out;
    return out;
  });
}

/* ---------- 8. Simulation ---------- */
function stepParticles(dt, inputs) {
  const minDim = Math.min(W, H);
  const rOpen = minDim * 0.26;
  const rFist = minDim * 0.6;
  const damp = Math.pow(0.9, dt * 60 * 0.35);
  const maxV = 1100;
  effects = { open: false, fist: false, pinch: false, point: false, energy: inputs.length >= 2 };

  for (let i = 0; i < N; i++) {
    let ax = Math.sin(py[i] * 0.008 + t * 0.7 + ph[i]) * 14;
    let ay = Math.cos(px[i] * 0.008 + t * 0.6 + ph[i]) * 14;
    const x = px[i];
    const y = py[i];

    for (let k = 0; k < inputs.length; k++) {
      const inp = inputs[k];
      if (inp.mode === "open") {
        // Khula haath: hatheli aur ungliyon ke tip se bikharna
        effects.open = true;
        const pts = [inp.palm, ...inp.tips];
        for (let q = 0; q < pts.length; q++) {
          const dx = x - pts[q].x;
          const dy = y - pts[q].y;
          const d2 = dx * dx + dy * dy;
          if (d2 < rOpen * rOpen && d2 > 1) {
            const d = Math.sqrt(d2);
            const f = Math.pow(1 - d / rOpen, 2) * 4200;
            ax += (dx / d) * f;
            ay += (dy / d) * f;
          }
        }
      } else if (inp.mode === "fist") {
        // Mutthi: andar kheenchna + halka chakkar
        effects.fist = true;
        const dx = inp.palm.x - x;
        const dy = inp.palm.y - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < rFist * rFist && d2 > 1) {
          const d = Math.sqrt(d2);
          const f = (1 - d / rFist) * 2600 + 500;
          const nx = dx / d;
          const ny = dy / d;
          ax += nx * f - ny * f * 0.22; // andar kheenchna + halka chakkar
          ay += ny * f + nx * f * 0.22;
          if (d < 240) {
            // paas aate hi gati ghatao, taaki particles mutthi ke paas jam jayein
            const slow = Math.pow(0.9, dt * 60 * (1 - d / 240) * 1.2);
            vx[i] *= slow;
            vy[i] *= slow;
          }
        }
      } else if (inp.mode === "pinch") {
        // Pinch: drawing ke paas halka chamak-jhund
        effects.pinch = true;
        const dx = inp.pinchPt.x - x;
        const dy = inp.pinchPt.y - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 150 * 150 && d2 > 1) {
          const d = Math.sqrt(d2);
          const f = (1 - d / 150) * 900;
          ax += (dx / d) * f;
          ay += (dy / d) * f;
        }
      } else if (inp.mode === "point") {
        effects.point = true;
      }
    }

    // Energy line: do haath ke beech particles line ki taraf aur line ke saath behte hain
    if (inputs.length >= 2) {
      const a = inputs[0].palm;
      const b = inputs[1].palm;
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const len2 = abx * abx + aby * aby || 1;
      let u = ((x - a.x) * abx + (y - a.y) * aby) / len2;
      u = Math.max(0, Math.min(1, u));
      const cx = a.x + abx * u;
      const cy = a.y + aby * u;
      const dx = cx - x;
      const dy = cy - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 90 * 90 && d2 > 1) {
        const d = Math.sqrt(d2);
        const f = (1 - d / 90) * 700;
        const len = Math.sqrt(len2);
        ax += (dx / d) * f + (abx / len) * f * 0.8 * (i % 2 ? 1 : -1);
        ay += (dy / d) * f + (aby / len) * f * 0.8 * (i % 2 ? 1 : -1);
      }
    }

    vx[i] = (vx[i] + ax * dt) * damp;
    vy[i] = (vy[i] + ay * dt) * damp;
    const sp2 = vx[i] * vx[i] + vy[i] * vy[i];
    if (sp2 > maxV * maxV) {
      const s = maxV / Math.sqrt(sp2);
      vx[i] *= s;
      vy[i] *= s;
    }
    px[i] += vx[i] * dt;
    py[i] += vy[i] * dt;
    // Screen ke kinaron par wapas (wrap)
    if (px[i] < -20) px[i] = W + 20;
    else if (px[i] > W + 20) px[i] = -20;
    if (py[i] < -20) py[i] = H + 20;
    else if (py[i] > H + 20) py[i] = -20;
  }
}

function updateStrokes(inputs, now) {
  // Pinch: hawa mein drawing (slot-wise stroke)
  inputs.forEach((inp, slot) => {
    const cur = activeStroke.get(slot);
    if (inp.mode === "pinch") {
      let s = cur;
      if (!s) {
        s = { pts: [], hue, last: now, done: false };
        strokes.push(s);
        if (strokes.length > MAX_STROKES) strokes.shift();
        activeStroke.set(slot, s);
      }
      const lastPt = s.pts[s.pts.length - 1];
      if (!lastPt || Math.hypot(inp.pinchPt.x - lastPt.x, inp.pinchPt.y - lastPt.y) > 3) {
        s.pts.push({ x: inp.pinchPt.x, y: inp.pinchPt.y });
        if (s.pts.length > 700) s.pts.shift();
      }
      s.last = now;
    } else if (cur) {
      cur.done = true;
      cur.last = now;
      activeStroke.delete(slot);
    }
  });
  // Slots jo ab nahi hain
  for (const [slot, s] of activeStroke) {
    if (slot >= inputs.length) {
      s.done = true;
      s.last = now;
      activeStroke.delete(slot);
    }
  }
  strokes = strokes.filter((s) => !(s.done && now - s.last > STROKE_LIFE_MS));
}

function updateColor(inputs, dt) {
  // Ek ungli (point): rang badalta rahe
  if (inputs.some((i) => i.mode === "point")) {
    hue = (hue + dt * 110) % 360;
  }
}

function updateBolt(inputs, now) {
  bolt.active = inputs.length >= 2;
  if (!bolt.active) return;
  if (now - bolt.at < 45 && bolt.pts.length) return; // har ~45 ms mein naya jhatka
  const a = inputs[0].palm;
  const b = inputs[1].palm;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const segs = Math.max(4, Math.floor(len / 22));
  const nx = -(b.y - a.y) / (len || 1);
  const ny = (b.x - a.x) / (len || 1);
  const pts = [];
  for (let k = 0; k <= segs; k++) {
    const u = k / segs;
    const amp = Math.sin(Math.PI * u) * Math.min(34, len * 0.12);
    const off = k === 0 || k === segs ? 0 : (Math.random() - 0.5) * 2 * amp;
    pts.push({ x: a.x + (b.x - a.x) * u + nx * off, y: a.y + (b.y - a.y) * u + ny * off });
  }
  bolt = { pts, at: now, active: true };
}

/* ---------- 9. Drawing ---------- */
function hsl(h, s, l, a = 1) {
  return `hsla(${((h % 360) + 360) % 360}, ${s}%, ${l}%, ${a})`;
}

function drawParticles() {
  const groups = Array.from({ length: BUCKETS * 2 }, () => []);
  for (let i = 0; i < N; i++) {
    const h = (((hue + hueOff[i]) % 360) + 360) % 360;
    const b = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
    groups[b * 2 + big[i]].push(i);
  }
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (let g = 0; g < groups.length; g++) {
    const list = groups[g];
    if (!list.length) continue;
    const bucketHue = (Math.floor(g / 2) + 0.5) * (360 / BUCKETS);
    ctx.strokeStyle = hsl(bucketHue, 92, g % 2 ? 68 : 58, g % 2 ? 0.95 : 0.8);
    ctx.lineWidth = g % 2 ? 3.4 : 2;
    ctx.beginPath();
    for (let q = 0; q < list.length; q++) {
      const i = list[q];
      ctx.moveTo(px[i] - vx[i] * 0.022, py[i] - vy[i] * 0.022);
      ctx.lineTo(px[i], py[i]);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
}

function drawStrokes(now) {
  strokes.forEach((s) => {
    if (s.pts.length < 2) return;
    const age = s.done ? (now - s.last) / STROKE_LIFE_MS : 0;
    const alpha = Math.max(0, 1 - age * age);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.shadowColor = hsl(s.hue, 100, 60, alpha);
    ctx.shadowBlur = 16;
    ctx.strokeStyle = hsl(s.hue, 95, 62, alpha);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(s.pts[0].x, s.pts[0].y);
    for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.85})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });
}

function drawBolt() {
  if (!bolt.active || bolt.pts.length < 2) return;
  const line = (width, style, blur) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.shadowColor = hsl(hue, 100, 60, 0.9);
    ctx.shadowBlur = blur;
    ctx.beginPath();
    ctx.moveTo(bolt.pts[0].x, bolt.pts[0].y);
    for (let i = 1; i < bolt.pts.length; i++) ctx.lineTo(bolt.pts[i].x, bolt.pts[i].y);
    ctx.stroke();
  };
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  line(14, hsl(hue, 100, 55, 0.22), 28);
  line(6, hsl(hue, 100, 68, 0.7), 14);
  line(2.2, "rgba(255,255,255,0.95)", 6);
  ctx.shadowBlur = 0;
  // Dono sirey par chamak
  [bolt.pts[0], bolt.pts[bolt.pts.length - 1]].forEach((p) => {
    const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 44);
    g.addColorStop(0, "rgba(255,255,255,0.95)");
    g.addColorStop(0.3, hsl(hue, 100, 65, 0.6));
    g.addColorStop(1, hsl(hue, 100, 50, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 44, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawSkeleton() {
  if (mouseMode || !frame.hands.length) return;
  frame.hands.forEach((h) => {
    ctx.strokeStyle = "rgba(255,217,106,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    HAND_CONNECTIONS.forEach(([i, j]) => {
      ctx.moveTo(h.pts[i].x, h.pts[i].y);
      ctx.lineTo(h.pts[j].x, h.pts[j].y);
    });
    ctx.stroke();
    h.pts.forEach((p, i) => {
      ctx.fillStyle = TIPS.includes(i) ? "#f4b41a" : "rgba(255,255,255,0.8)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, TIPS.includes(i) ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
    });
    if (h.mode === "point") {
      ctx.strokeStyle = hsl(hue, 100, 62, 0.95);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(h.indexTip.x, h.indexTip.y, 22, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (h.mode === "pinch") {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(h.pinchPt.x, h.pinchPt.y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
}

function drawMouseCursor() {
  if (!mouseMode || !mouse.seen) return;
  ctx.strokeStyle = mouse.down ? "#ffd96a" : "rgba(255,255,255,0.7)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(mouse.x, mouse.y, mouse.down ? 12 : 20, 0, Math.PI * 2);
  ctx.stroke();
  if (anchor) {
    ctx.strokeStyle = "#ffd96a";
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, 14, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/* ---------- 10. Camera + MediaPipe ---------- */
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
      selfieMode: false,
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
  if (stream) stream.getTracks().forEach((tr) => tr.stop());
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
  btnCamera.textContent = "Camera Start";
}

/* ---------- 11. Mouse fallback ---------- */
function setMouseMode(on) {
  mouseMode = on;
  btnMouse.setAttribute("aria-pressed", String(on));
  btnMouse.textContent = `Mouse Mode: ${on ? "On" : "Off"}`;
  mouseHelp.hidden = !on;
  stage.classList.toggle("mouse-mode", on);
  if (!on) anchor = null;
  smooth = [];
}

stage.addEventListener("pointermove", (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.shift = e.shiftKey;
  mouse.seen = true;
});
stage.addEventListener("pointerdown", (e) => {
  if (!mouseMode || e.button !== 0) return;
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.shift = e.shiftKey;
  mouse.down = true;
  mouse.seen = true;
  stage.setPointerCapture(e.pointerId);
});
const releaseMouse = () => {
  mouse.down = false;
};
stage.addEventListener("pointerup", releaseMouse);
stage.addEventListener("pointercancel", releaseMouse);
stage.addEventListener("contextmenu", (e) => {
  if (!mouseMode) return;
  e.preventDefault();
  anchor = anchor ? null : { x: e.clientX, y: e.clientY }; // right-click: doosra point on/off
});
stage.addEventListener(
  "wheel",
  (e) => {
    if (!mouseMode) return;
    e.preventDefault();
    hue = (hue + (e.deltaY > 0 ? 18 : -18) + 360) % 360; // scroll = rang
  },
  { passive: false }
);
window.addEventListener("keydown", (e) => {
  if (e.key === "Shift") mouse.shift = true;
});
window.addEventListener("keyup", (e) => {
  if (e.key === "Shift") mouse.shift = false;
});

btnMouse.addEventListener("click", () => setMouseMode(!mouseMode));
btnCamera.addEventListener("click", () => (cameraOn ? stopCamera() : startCamera()));
btnClear.addEventListener("click", () => {
  strokes = [];
  activeStroke.clear();
});

/* ---------- 12. Resize ---------- */
function resize() {
  W = window.innerWidth;
  H = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);

/* ---------- 13. HUD ---------- */
function updateStatus(inputs) {
  let label = "-";
  if (mouseMode) label = "Mouse";
  else if (inputs.length >= 2) label = "Do haath";
  else if (inputs.length === 1) {
    label = { open: "Khula haath", fist: "Mutthi", pinch: "Pinch", point: "Ek ungli", none: "Haath" }[inputs[0].mode];
  }
  const key = `${mouseMode ? "m" : inputs.length}|${label}|${Math.round(hue / 6)}`;
  if (key === lastStatusKey) return;
  lastStatusKey = key;
  elHands.textContent = mouseMode ? "-" : String(inputs.length);
  elGesture.textContent = label;
  elSwatch.style.background = hsl(hue, 92, 58);
  lastMode = label;
}

/* ---------- 14. Main loop ---------- */
function loop(nowMs) {
  requestAnimationFrame(loop);
  const now = typeof nowMs === "number" ? nowMs : performance.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  t += dt;

  if (frame.hands.length && now - lastHandSeenAt > NO_HAND_GRACE_MS) {
    frame = { at: now, hands: [] };
  }

  const raw = buildInputs();
  const inputs = smoothInputs(raw);
  if (!inputs.length) smooth = [];

  updateColor(inputs, dt);
  stepParticles(dt, inputs);
  updateStrokes(inputs, now);
  updateBolt(inputs, now);

  ctx.clearRect(0, 0, W, H);
  drawParticles();
  drawStrokes(now);
  drawBolt();
  drawSkeleton();
  drawMouseCursor();
  updateStatus(inputs);
}

/* ---------- 15. Testing hooks ---------- */
window.__hand2d = {
  get state() {
    const stats = { n: N };
    return {
      hue,
      mouseMode,
      cameraOn,
      strokes: strokes.length,
      strokePoints: strokes.reduce((a, s) => a + s.pts.length, 0),
      bolt: bolt.active,
      effects,
      gesture: lastMode,
      ...stats,
    };
  },
  // Kisi point ke aas-paas particles ka average doori (radius ke andar)
  meanDistance(cx, cy, radius) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < N; i++) {
      const d = Math.hypot(px[i] - cx, py[i] - cy);
      if (d < radius) {
        sum += d;
        n++;
      }
    }
    return { mean: n ? sum / n : 0, count: n };
  },
  inject(landmarkLists, simulateCamera = true) {
    if (simulateCamera) cameraOn = true;
    processResults({ multiHandLandmarks: landmarkLists }, performance.now());
  },
  analyzeHand,
  dims: () => ({ W, H }),
};

/* ---------- 16. Start (sabse aakhir mein) ---------- */
resize();
seedParticles();
updateStatus([]);
requestAnimationFrame(loop);

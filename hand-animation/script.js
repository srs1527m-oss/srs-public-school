// Hand Animation: webcam se haath track karke gestures se animation.
const video = document.getElementById("video");
const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");

let W = 0, H = 0;
const resize = () => { W = canvas.width = innerWidth; H = canvas.height = innerHeight; };
addEventListener("resize", resize); resize();

const BONES = [[0,1,2,3,4],[0,5,6,7,8],[0,9,10,11,12],[0,13,14,15,16],[0,17,18,19,20],[5,9,13,17]];
const particles = [];
const strokes = [];          // pinch se bani drawing (har hand ka alag stroke)
let hue = 190;
let hands = [];              // [{pts:[{x,y}], gesture, id}]
const drawing = {};          // handIndex -> current stroke

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- Gesture detection ----------
function classify(lm) {
  // lm: normalized, screen coords (mirror kiye hue)
  const size = dist(lm[0], lm[9]) || 1;                    // haath ka size
  const ext = [8, 12, 16, 20].map((t) => dist(lm[t], lm[0]) > dist(lm[t - 2], lm[0]) * 1.05);
  const count = ext.filter(Boolean).length;
  if (dist(lm[4], lm[8]) < size * 0.35) return "pinch";
  if (count === 0) return "fist";
  if (count === 1 && ext[0]) return "point";
  if (count >= 3) return "open";
  return "other";
}

function onResults(res) {
  hands = (res.multiHandLandmarks || []).map((l, i) => {
    const pts = l.map((p) => ({ x: (1 - p.x) * W, y: p.y * H }));   // mirror + pixels
    return { pts, gesture: classify(pts), id: i };
  });
  statusEl.textContent = hands.length
    ? "Gesture: " + hands.map((h) => h.gesture).join(" + ")
    : "Haath camera ke saamne laayein 👋";
}

// ---------- Particles ----------
function spawn(x, y, n, speed, h) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, h: h + Math.random() * 40 });
  }
  if (particles.length > 2500) particles.splice(0, particles.length - 2500);
}

function applyGesture(h) {
  const palm = h.pts[9], tip = h.pts[8];
  if (h.gesture === "open") {
    h.pts.filter((_, i) => [4, 8, 12, 16, 20].includes(i)).forEach((p) => spawn(p.x, p.y, 4, 6, hue));
    particles.forEach((p) => { const d = dist(p, palm); if (d < 220) { p.vx += (p.x - palm.x) / d * 0.6; p.vy += (p.y - palm.y) / d * 0.6; } });
  } else if (h.gesture === "fist") {
    particles.forEach((p) => { const d = Math.max(dist(p, palm), 20); p.vx += (palm.x - p.x) / d * 1.2; p.vy += (palm.y - p.y) / d * 1.2; p.vx *= .95; p.vy *= .95; });
    spawn(palm.x, palm.y, 6, 3, 320);
  } else if (h.gesture === "point") {
    hue = (hue + 3) % 360;
    spawn(tip.x, tip.y, 8, 2.5, hue);
  }
  // pinch -> drawing
  if (h.gesture === "pinch") {
    const pt = { x: (h.pts[4].x + h.pts[8].x) / 2, y: (h.pts[4].y + h.pts[8].y) / 2 };
    if (!drawing[h.id]) { drawing[h.id] = { pts: [], hue }; strokes.push(drawing[h.id]); }
    drawing[h.id].pts.push(pt);
    spawn(pt.x, pt.y, 2, 1.5, drawing[h.id].hue);
  } else drawing[h.id] = null;
}

// ---------- Render loop ----------
function frame() {
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgba(5,6,15,0.22)";                // trail fade
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "lighter";

  hands.forEach(applyGesture);

  // do haath -> beech mein energy line
  if (hands.length === 2) {
    const a = hands[0].pts[9], b = hands[1].pts[9];
    ctx.strokeStyle = `hsl(${hue},100%,65%)`; ctx.lineWidth = 3; ctx.shadowBlur = 25; ctx.shadowColor = ctx.strokeStyle;
    ctx.beginPath(); ctx.moveTo(a.x, a.y);
    for (let i = 1; i < 12; i++) { const t = i / 12; ctx.lineTo(a.x + (b.x - a.x) * t + (Math.random() - .5) * 30, a.y + (b.y - a.y) * t + (Math.random() - .5) * 30); }
    ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.shadowBlur = 0;
    spawn((a.x + b.x) / 2, (a.y + b.y) / 2, 4, 4, hue);
  }

  // strokes
  strokes.forEach((s) => {
    if (s.pts.length < 2) return;
    ctx.strokeStyle = `hsl(${s.hue},100%,60%)`; ctx.lineWidth = 6; ctx.lineCap = ctx.lineJoin = "round";
    ctx.shadowBlur = 18; ctx.shadowColor = ctx.strokeStyle;
    ctx.beginPath(); s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
  });
  ctx.shadowBlur = 0;

  // particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx; p.y += p.vy; p.vx *= .985; p.vy *= .985; p.life -= 0.008;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    ctx.fillStyle = `hsla(${p.h},100%,60%,${p.life})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, 2 + p.life * 3, 0, 7); ctx.fill();
  }

  // haath ka skeleton
  hands.forEach((h) => {
    ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 2;
    BONES.forEach((b) => { ctx.beginPath(); b.forEach((j, i) => (i ? ctx.lineTo(h.pts[j].x, h.pts[j].y) : ctx.moveTo(h.pts[j].x, h.pts[j].y))); ctx.stroke(); });
    h.pts.forEach((p) => { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, 7); ctx.fill(); });
  });

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- Camera ----------
document.getElementById("start").onclick = async () => {
  if (!window.Hands) { statusEl.textContent = "MediaPipe load nahi hua - internet check karein"; return; }
  statusEl.textContent = "Camera aur model load ho raha hai...";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: "user" } });
    video.srcObject = stream; await video.play();
  } catch (e) { statusEl.textContent = "Camera permission nahi mili: " + e.message; return; }

  const tracker = new Hands({ locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${f}` });
  tracker.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 });
  tracker.onResults(onResults);
  const loop = async () => { if (video.readyState >= 2) await tracker.send({ image: video }); requestAnimationFrame(loop); };
  loop();
};

// ---------- Mouse fallback (camera ke bina test) ----------
document.getElementById("mouse").onclick = () => {
  statusEl.textContent = "Mouse mode: move = open, click = pinch";
  let down = false, mx = W / 2, my = H / 2;
  addEventListener("pointermove", (e) => { mx = e.clientX; my = e.clientY; });
  addEventListener("pointerdown", () => (down = true));
  addEventListener("pointerup", () => (down = false));
  setInterval(() => {
    const pts = Array.from({ length: 21 }, (_, i) => ({ x: mx + (i % 5) * 4, y: my + Math.floor(i / 5) * 4 }));
    pts[4] = { x: mx, y: my }; pts[8] = { x: mx + (down ? 4 : 40), y: my };
    hands = [{ pts, gesture: down ? "pinch" : "open", id: 0 }];
  }, 16);
};

document.getElementById("clear").onclick = () => { strokes.length = 0; particles.length = 0; };

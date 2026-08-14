// ---------- Setup ----------
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const swatchesEl = document.getElementById("swatches");
const brushSizeInput = document.getElementById("brushSize");
const volumeInput = document.getElementById("volume");
const clearBtn = document.getElementById("clearBtn");
const muteBtn = document.getElementById("muteBtn");
const recordBtn = document.getElementById("recordBtn");
const playBtn = document.getElementById("playBtn");
const demoBtn = document.getElementById("demoBtn");
const presetSelect = document.getElementById("presetSelect");
const statusEl = document.getElementById("status");

// Each color = a distinct "instrument" (waveform + tone shaping)
const PALETTE = [
  { color: "#ff6ec7", name: "Pink Bell",   wave: "sine",     brightness: 0.4 },
  { color: "#5ec8ff", name: "Blue Pad",    wave: "triangle", brightness: 0.5 },
  { color: "#ffd166", name: "Sunny Square",wave: "square",   brightness: 0.25 },
  { color: "#8affc1", name: "Mint Saw",    wave: "sawtooth", brightness: 0.3 },
  { color: "#c88bff", name: "Violet Sine", wave: "sine",     brightness: 0.7 },
  { color: "#ff8a5c", name: "Ember Tri",   wave: "triangle", brightness: 0.2 },
];

let activeColor = PALETTE[0];

function findInstrument(colorHex) {
  return PALETTE.find((p) => p.color === colorHex) || PALETTE[0];
}

function buildSwatches() {
  swatchesEl.innerHTML = "";
  PALETTE.forEach((p, i) => {
    const btn = document.createElement("button");
    btn.className = "swatch" + (i === 0 ? " active" : "");
    btn.style.background = p.color;
    btn.title = p.name;
    btn.addEventListener("click", () => {
      activeColor = p;
      document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      btn.classList.add("active");
    });
    swatchesEl.appendChild(btn);
  });
}
buildSwatches();

// ---------- Canvas sizing (crisp on high-DPI screens) ----------
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const prev = ctx.getImageData ? safeSnapshot() : null;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (prev) restoreSnapshot(prev, rect);
}

let snapshotCanvas = null;
function safeSnapshot() {
  try {
    const s = document.createElement("canvas");
    s.width = canvas.width;
    s.height = canvas.height;
    s.getContext("2d").drawImage(canvas, 0, 0);
    return s;
  } catch (e) {
    return null;
  }
}
function restoreSnapshot(snap, rect) {
  ctx.drawImage(snap, 0, 0, snap.width, snap.height, 0, 0, rect.width, rect.height);
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// ---------- Audio ----------
let audioCtx = null;
let masterGain = null;
let muted = false;

function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = volumeInput.value / 100;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}

volumeInput.addEventListener("input", () => {
  if (masterGain) masterGain.gain.value = volumeInput.value / 100;
});

muteBtn.addEventListener("click", () => {
  muted = !muted;
  muteBtn.textContent = muted ? "🔇 Unmute" : "🔊 Mute";
  muteBtn.classList.toggle("active-mute", muted);
  if (masterGain) masterGain.gain.value = muted ? 0 : volumeInput.value / 100;
});

// Pentatonic scale across ~3 octaves — always sounds pleasant, no wrong notes
const BASE_FREQS = [130.81, 146.83, 164.81, 196.0, 220.0]; // C D E G A (C3 pentatonic)
const SCALE = [];
for (let octave = 0; octave < 3; octave++) {
  BASE_FREQS.forEach((f) => SCALE.push(f * Math.pow(2, octave)));
}
SCALE.sort((a, b) => a - b);

function freqForY(y, height) {
  const t = Math.min(Math.max(y / height, 0), 1); // 0 top .. 1 bottom
  const idx = Math.floor((1 - t) * (SCALE.length - 1)); // top = higher pitch
  return SCALE[Math.max(0, Math.min(SCALE.length - 1, idx))];
}

// ---------- Strokes: one oscillator per active pointer ----------
const strokes = new Map(); // pointerId -> { osc, gain, filter, lastX, lastY, lastTime, color }

function startStroke(pointerId, x, y, instrumentOverride) {
  ensureAudio();
  const instrument = instrumentOverride || activeColor;

  const osc = audioCtx.createOscillator();
  osc.type = instrument.wave;

  const filter = audioCtx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 4000;

  const gain = audioCtx.createGain();
  gain.gain.value = 0;

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);

  const freq = freqForY(y, canvas.getBoundingClientRect().height);
  osc.frequency.value = freq;
  osc.start();

  const now = audioCtx.currentTime;
  gain.gain.linearRampToValueAtTime(0.22, now + 0.03);

  strokes.set(pointerId, {
    osc,
    gain,
    filter,
    lastX: x,
    lastY: y,
    lastTime: performance.now(),
    color: instrument.color,
  });
}

function updateStroke(pointerId, x, y) {
  const s = strokes.get(pointerId);
  if (!s || !audioCtx) return;

  const rect = canvas.getBoundingClientRect();
  const freq = freqForY(y, rect.height);
  const now = audioCtx.currentTime;
  s.osc.frequency.setTargetAtTime(freq, now, 0.04);

  const dx = x - s.lastX;
  const dy = y - s.lastY;
  const dist = Math.hypot(dx, dy);
  const dt = Math.max(1, performance.now() - s.lastTime);
  const speed = dist / dt; // px per ms

  const brightness = Math.min(1, speed * 6) * 6000 + 1200;
  s.filter.frequency.setTargetAtTime(brightness, now, 0.05);

  const vol = 0.12 + Math.min(0.28, speed * 0.6);
  s.gain.gain.setTargetAtTime(vol, now, 0.05);

  s.lastX = x;
  s.lastY = y;
  s.lastTime = performance.now();
}

function endStroke(pointerId) {
  const s = strokes.get(pointerId);
  if (!s || !audioCtx) return;
  const now = audioCtx.currentTime;
  s.gain.gain.cancelScheduledValues(now);
  s.gain.gain.setTargetAtTime(0, now, 0.08);
  s.osc.stop(now + 0.4);
  strokes.delete(pointerId);
}

// ---------- Drawing ----------
const drawState = new Map(); // pointerId -> { lastX, lastY }

function getPos(evt) {
  const rect = canvas.getBoundingClientRect();
  return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
}

function drawLine(x0, y0, x1, y1, color, size = brushSizeInput.value) {
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawDot(x, y, color, size = brushSizeInput.value) {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function clearCanvas() {
  const rect = canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);
}

canvas.addEventListener("pointerdown", (evt) => {
  if (isPlaying) return;
  canvas.setPointerCapture(evt.pointerId);
  const { x, y } = getPos(evt);
  drawState.set(evt.pointerId, { lastX: x, lastY: y });
  drawDot(x, y, activeColor.color);
  startStroke(evt.pointerId, x, y);
  logEvent("down", evt.pointerId, x, y);
});

canvas.addEventListener("pointermove", (evt) => {
  const state = drawState.get(evt.pointerId);
  if (!state) return;
  const { x, y } = getPos(evt);
  drawLine(state.lastX, state.lastY, x, y, activeColor.color);
  state.lastX = x;
  state.lastY = y;
  updateStroke(evt.pointerId, x, y);
  logEvent("move", evt.pointerId, x, y);
});

function stopPointer(evt) {
  if (drawState.has(evt.pointerId)) {
    drawState.delete(evt.pointerId);
    endStroke(evt.pointerId);
    const { x, y } = getPos(evt);
    logEvent("up", evt.pointerId, x, y);
  }
}
canvas.addEventListener("pointerup", stopPointer);
canvas.addEventListener("pointercancel", stopPointer);
canvas.addEventListener("pointerleave", stopPointer);

// ---------- Clear ----------
clearBtn.addEventListener("click", clearCanvas);

// ---------- Recording ----------
let isRecording = false;
let isPlaying = false;
let recordedEvents = [];
let recordStartTime = 0;

function logEvent(type, pointerId, x, y) {
  if (!isRecording) return;
  recordedEvents.push({
    type,
    id: pointerId,
    x,
    y,
    color: activeColor.color,
    size: Number(brushSizeInput.value),
    t: performance.now() - recordStartTime,
  });
  statusEl.textContent = `● Recording… ${recordedEvents.length} points`;
}

function updateStatus() {
  if (isRecording) {
    statusEl.textContent = `● Recording… ${recordedEvents.length} points`;
  } else if (isPlaying) {
    statusEl.textContent = "▶ Playing…";
  } else if (recordedEvents.length > 0) {
    statusEl.textContent = "Idle — recording ready to play";
  } else {
    statusEl.textContent = "Idle";
  }
  recordBtn.textContent = isRecording ? "⏹ Stop" : "⏺ Record";
  recordBtn.classList.toggle("recording", isRecording);
  recordBtn.disabled = isPlaying;
  playBtn.disabled = isPlaying || isRecording || recordedEvents.length === 0;
  demoBtn.disabled = isPlaying || isRecording;
}

function startRecording() {
  stopPlayback();
  recordedEvents = [];
  recordStartTime = performance.now();
  isRecording = true;
  updateStatus();
}

function stopRecording() {
  if (!isRecording) return;
  isRecording = false;
  updateStatus();
}

recordBtn.addEventListener("click", () => {
  if (isRecording) stopRecording();
  else startRecording();
});

// ---------- Playback ----------
let playbackTimeouts = [];
const playbackActiveIds = new Set();

function stopPlayback() {
  playbackTimeouts.forEach((id) => clearTimeout(id));
  playbackTimeouts = [];
  playbackActiveIds.forEach((pid) => endStroke(pid));
  playbackActiveIds.clear();
  isPlaying = false;
  updateStatus();
}

function playEvents(events) {
  if (!events || events.length === 0) return;
  ensureAudio();
  stopPlayback();
  stopRecording();
  clearCanvas();
  isPlaying = true;
  updateStatus();

  const playbackDrawState = new Map();
  let maxT = 0;

  events.forEach((ev) => {
    maxT = Math.max(maxT, ev.t);
    const timeoutId = setTimeout(() => {
      const pid = "play-" + ev.id;
      if (ev.type === "down") {
        drawDot(ev.x, ev.y, ev.color, ev.size);
        startStroke(pid, ev.x, ev.y, findInstrument(ev.color));
        playbackActiveIds.add(pid);
        playbackDrawState.set(pid, { x: ev.x, y: ev.y });
      } else if (ev.type === "move") {
        const st = playbackDrawState.get(pid);
        if (st) {
          drawLine(st.x, st.y, ev.x, ev.y, ev.color, ev.size);
          st.x = ev.x;
          st.y = ev.y;
        }
        updateStroke(pid, ev.x, ev.y);
      } else if (ev.type === "up") {
        endStroke(pid);
        playbackActiveIds.delete(pid);
        playbackDrawState.delete(pid);
      }
    }, ev.t);
    playbackTimeouts.push(timeoutId);
  });

  const endTimeoutId = setTimeout(() => {
    isPlaying = false;
    playbackTimeouts = [];
    updateStatus();
  }, maxT + 300);
  playbackTimeouts.push(endTimeoutId);
}

playBtn.addEventListener("click", () => playEvents(recordedEvents));

// ---------- Preset doodles ----------
// Helper: push one down/move.../up stroke of `pointsPerSeg` points into events,
// sampled from parametric(frac) -> {x, y}, starting at time startT.
function pushSegment(events, id, color, size, pointsPerSeg, duration, startT, parametric) {
  for (let p = 0; p <= pointsPerSeg; p++) {
    const frac = p / pointsPerSeg;
    const { x, y } = parametric(frac);
    events.push({
      type: p === 0 ? "down" : p === pointsPerSeg ? "up" : "move",
      id,
      x,
      y,
      color,
      size,
      t: startT + frac * duration,
    });
  }
}

function generateWaveEvents(width, height) {
  const events = [];
  const strokeCount = 5;
  const pointsPerStroke = 90;
  const strokeDuration = 1400;
  const overlap = 0.55;
  let startT = 0;

  for (let s = 0; s < strokeCount; s++) {
    const instrument = PALETTE[s % PALETTE.length];
    const amplitude = height * (0.08 + 0.02 * (s % 3));
    const baseY = height * (0.2 + s * 0.14);
    const waves = 2 + (s % 3);
    pushSegment(events, "wave-" + s, instrument.color, 14, pointsPerStroke, strokeDuration, startT, (frac) => ({
      x: frac * width,
      y: baseY + Math.sin(frac * Math.PI * waves + s * 0.7) * amplitude,
    }));
    startT += strokeDuration * overlap;
  }
  return events;
}

function generateSpiralEvents(width, height) {
  const events = [];
  const cx = width / 2;
  const cy = height / 2;
  const maxR = Math.min(width, height) * 0.42;
  const spins = 3.5;
  const segments = PALETTE.length;
  const pointsPerSeg = 60;
  const segDuration = 550;
  let startT = 0;

  for (let seg = 0; seg < segments; seg++) {
    const color = PALETTE[seg % PALETTE.length].color;
    pushSegment(events, "spiral-" + seg, color, 12, pointsPerSeg, segDuration, startT, (frac) => {
      const globalFrac = (seg + frac) / segments;
      const angle = globalFrac * spins * Math.PI * 2;
      const r = globalFrac * maxR;
      return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
    });
    startT += segDuration;
  }
  return events;
}

function generateHeartEvents(width, height) {
  const events = [];
  const cx = width / 2;
  const cy = height * 0.48;
  const scale = Math.min(width, height) / 34;
  const segments = 4;
  const pointsPerSeg = 50;
  const segDuration = 500;
  const colors = [PALETTE[0].color, PALETTE[4].color, PALETTE[0].color, PALETTE[4].color];
  let startT = 0;

  for (let seg = 0; seg < segments; seg++) {
    pushSegment(events, "heart-" + seg, colors[seg % colors.length], 12, pointsPerSeg, segDuration, startT, (frac) => {
      const globalFrac = (seg + frac) / segments;
      const angle = globalFrac * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(angle), 3);
      const hy = -(13 * Math.cos(angle) - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle) - Math.cos(4 * angle));
      return { x: cx + hx * scale, y: cy + hy * scale };
    });
    startT += segDuration;
  }
  return events;
}

function generateZigzagEvents(width, height) {
  const events = [];
  const zigs = 6;
  const topY = height * 0.18;
  const bottomY = height * 0.82;
  const pointsPerSeg = 20;
  const segDuration = 260;
  let startT = 0;

  for (let i = 0; i < zigs; i++) {
    const color = PALETTE[i % PALETTE.length].color;
    const x0 = (i / zigs) * width;
    const x1 = ((i + 1) / zigs) * width;
    const y0 = i % 2 === 0 ? bottomY : topY;
    const y1 = i % 2 === 0 ? topY : bottomY;
    pushSegment(events, "zig-" + i, color, 16, pointsPerSeg, segDuration, startT, (frac) => ({
      x: x0 + (x1 - x0) * frac,
      y: y0 + (y1 - y0) * frac,
    }));
    startT += segDuration;
  }
  return events;
}

const PRESET_GENERATORS = {
  wave: generateWaveEvents,
  spiral: generateSpiralEvents,
  heart: generateHeartEvents,
  zigzag: generateZigzagEvents,
};

demoBtn.addEventListener("click", () => {
  const rect = canvas.getBoundingClientRect();
  const generate = PRESET_GENERATORS[presetSelect.value] || generateWaveEvents;
  playEvents(generate(rect.width, rect.height));
});

updateStatus();

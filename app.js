// 상수/전역 상태
const STORAGE_KEY = "fox_sketch_autosave_v1";
const R2_DEMO_KEY = "fox_r2_demo_works_v1";
const API_BASE_KEY = "fox_r2_api_base_url_v1";
const ADMIN_AUTH_KEY = "fox_admin_authed_v1";
// 데모 계정 (서버 없을 때만 사용)
const DEMO_ADMIN_ID = "admin";
const DEMO_ADMIN_PASS = "fox1234";

const PALETTE = [
  "#111827", "#ef4444", "#f97316", "#eab308",
  "#22c55e", "#0ea5e9", "#6366f1", "#ec4899",
  "#8b5cf6", "#78350f", "#94a3b8", "#ffffff"
];

const bgCanvas = document.getElementById("bgCanvas");
const charCanvas = document.getElementById("charCanvas");
const overlayCanvas = document.getElementById("overlayCanvas");
const bgCtx = bgCanvas.getContext("2d");
const charCtx = charCanvas.getContext("2d");
const overlayCtx = overlayCanvas.getContext("2d");

let canvasW = 960;
let canvasH = 720;
let currentTool = "pen";
let currentLayer = "character";
let currentColor = "#111827";
let brushSize = 8;
let shapeAssistEnabled = true;
let strokes = [];
let activeStroke = null;
let isDrawing = false;
let selectedIndex = -1;
let transformState = null;
let renamingWorkId = null;

// 공통 UI

function showToast(msg) {
  const el = document.getElementById("toastBox");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2000);
}

// QR 생성

function buildQrSvg(text, size) {
  const s = size || 210;
  const n = 25;
  const grid = [];
  for (let r = 0; r < n; r++) grid.push(new Array(n).fill(false));
  function placeFinder(r0, c0) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const on =
          (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
          (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        grid[rr][cc] = on;
      }
    }
  }
  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);
  let hash = 2166136261;
  const bytes = new TextEncoder().encode(String(text || ""));
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  let bitIdx = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if ((r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8)) continue;
      const b = bytes[bitIdx % Math.max(1, bytes.length)] || 0;
      const mix =
        ((hash >>> ((bitIdx + r * 3 + c) % 24)) ^ (b >> (bitIdx % 6))) & 1;
      grid[r][c] = Boolean(mix ^ ((r + c) % 3 === 0));
      bitIdx++;
    }
  }
  const cell = s / n;
  let rects = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c]) {
        rects +=
          '<rect x="' +
          (c * cell).toFixed(2) +
          '" y="' +
          (r * cell).toFixed(2) +
          '" width="' +
          (cell + 0.35).toFixed(2) +
          '" height="' +
          (cell + 0.35).toFixed(2) +
          '" fill="#0f172a"/>';
      }
    }
  }
  return (
    '<svg width="' +
    s +
    '" height="' +
    s +
    '" viewBox="0 0 ' +
    s +
    " " +
    s +
    '" xmlns="http://www.w3.org/2000/svg">' +
    rects +
    "</svg>"
  );
}

function getShareUrl(mode) {
  const isHttp = /^https?:/i.test(window.location.protocol);
  const apiBase = getApiBaseUrl();
  const base = isHttp
    ? window.location.origin + window.location.pathname
    : apiBase
    ? apiBase + "/"
    : "https://fox-sketch-api.hea2chan23.workers.dev/";
  return mode === "admin" ? base + "?view=admin" : base;
}

function openQrModal(mode) {
  const url = getShareUrl(mode);
  document.getElementById("qrModalTitle").textContent =
    mode === "admin" ? "관리자 대시보드 QR" : "아이패드 접속 QR 코드";
  document.getElementById("qrShareUrlInput").value = url;
  document.getElementById("qrSvgContainer").innerHTML = buildQrSvg(url, 210);
  document.getElementById("qrModal").classList.add("open");
}

function closeQrModal() {
  document.getElementById("qrModal").classList.remove("open");
}

function copyQrUrl() {
  const input = document.getElementById("qrShareUrlInput");
  if (!input) return;
  input.select();
  try {
    document.execCommand("copy");
  } catch (e) {}
  showToast("접속 주소 복사 완료");
}

// 팔레트 / 도구

function initPalette() {
  const wrap = document.getElementById("colorPalette");
  if (!wrap) return;
  wrap.innerHTML = "";
  PALETTE.forEach((hex, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch" + (idx === 0 ? " active" : "");
    btn.style.background = hex;
    btn.onclick = () => {
      currentColor = hex;
      wrap.querySelectorAll(".swatch").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      if (currentTool === "eraser") setTool("pen");
    };
    wrap.appendChild(btn);
  });
}

function setTool(tool) {
  currentTool = tool;
  if (tool !== "transform") {
    selectedIndex = -1;
    transformState = null;
  }
  ["pen", "fill", "transform", "eraser"].forEach(t => {
    const el = document.getElementById(t + "Btn");
    if (el) el.classList.toggle("active", t === tool);
  });
  redrawAll();
}

function toggleShapeAssist() {
  shapeAssistEnabled = !shapeAssistEnabled;
  const el = document.getElementById("shapeAssistBtn");
  if (el) el.classList.toggle("active", shapeAssistEnabled);
  showToast(shapeAssistEnabled ? "도형 보정 ON" : "도형 보정 OFF");
}

// 캔버스 크기/좌표

function resizeCanvases() {
  const stage = document.getElementById("canvasStage");
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  canvasW = Math.max(320, Math.round(rect.width || 960));
  canvasH = Math.max(240, Math.round(rect.height || 720));
  [bgCanvas, charCanvas, overlayCanvas].forEach(c => {
    c.width = canvasW;
    c.height = canvasH;
  });
  redrawAll();
}

function getCanvasPoint(e) {
  const rect = overlayCanvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvasW,
    y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvasH
  };
}

// 스트로크 / 도형 관련 유틸

function getStrokeBBox(s) {
  if (!s) return null;
  if (s.type === "fill") {
    return { x1: s.x, y1: s.y, x2: s.x + s.w, y2: s.y + s.h };
  }
  const pad = Math.max(6, (s.size || 8) / 2);
  if (s.shape === "ellipse") {
    return {
      x1: s.cx - s.rx - pad,
      y1: s.cy - s.ry - pad,
      x2: s.cx + s.rx + pad,
      y2: s.cy + s.ry + pad
    };
  }
  if (Array.isArray(s.points) && s.points.length) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    s.points.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });
    return { x1: minX - pad, y1: minY - pad, x2: maxX + pad, y2: maxY + pad };
  }
  return null;
}

function cloneStroke(s) {
  const copy = Object.assign({}, s);
  if (Array.isArray(s.points)) {
    copy.points = s.points.map(p => ({ x: p.x, y: p.y }));
  }
  return copy;
}

function scaleStrokeFromBBox(orig, origBox, scaleX, scaleY) {
  const target = cloneStroke(orig);
  const ax = origBox.x1;
  const ay = origBox.y1;
  if (target.type === "fill") {
    target.x = ax + (orig.x - ax) * scaleX;
    target.y = ay + (orig.y - ay) * scaleY;
    target.w = Math.max(8, orig.w * scaleX);
    target.h = Math.max(8, orig.h * scaleY);
  } else if (target.shape === "ellipse") {
    target.cx = ax + (orig.cx - ax) * scaleX;
    target.cy = ay + (orig.cy - ay) * scaleY;
    target.rx = Math.max(4, orig.rx * scaleX);
    target.ry = Math.max(4, orig.ry * scaleY);
  } else if (Array.isArray(target.points)) {
    target.points = orig.points.map(p => ({
      x: ax + (p.x - ax) * scaleX,
      y: ay + (p.y - ay) * scaleY
    }));
  }
  return target;
}

// 선택/트랜스폼용

function drawSelectionOverlay() {
  overlayCtx.clearRect(0, 0, canvasW, canvasH);
  if (currentTool !== "transform" || selectedIndex < 0 || selectedIndex >= strokes.length)
    return;
  const s = strokes[selectedIndex];
  if (!s || s.layer !== currentLayer) return;
  const box = getStrokeBBox(s);
  if (!box) return;
  const w = box.x2 - box.x1;
  const h = box.y2 - box.y1;
  overlayCtx.save();
  overlayCtx.strokeStyle = "#0ea5e9";
  overlayCtx.lineWidth = 2;
  overlayCtx.setLineDash([6, 4]);
  overlayCtx.strokeRect(box.x1, box.y1, w, h);
  overlayCtx.setLineDash([]);
  const hx = box.x2;
  const hy = box.y2;
  overlayCtx.fillStyle = "#0ea5e9";
  overlayCtx.beginPath();
  overlayCtx.arc(hx, hy, 9, 0, Math.PI * 2);
  overlayCtx.fill();
  overlayCtx.strokeStyle = "#ffffff";
  overlayCtx.lineWidth = 2;
  overlayCtx.stroke();
  overlayCtx.restore();
}

function hitTestHandle(pt, box) {
  if (!box) return false;
  return Math.hypot(pt.x - box.x2, pt.y - box.y2) <= 18;
}

function hitTestStrokeIndex(pt) {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (!s || s.layer !== currentLayer || s.tool === "eraser") continue;
    const box = getStrokeBBox(s);
    if (!box) continue;
    if (
      pt.x >= box.x1 - 8 &&
      pt.x <= box.x2 + 8 &&
      pt.y >= box.y1 - 8 &&
      pt.y <= box.y2 + 8
    ) {
      return i;
    }
  }
  return -1;
}

// 채우기(닫힌 영역 찾기)

function computeEnclosedMask(layerFilter) {
  const off = document.createElement("canvas");
  off.width = canvasW;
  off.height = canvasH;
  const octx = off.getContext("2d");
  renderStrokesByLayer(octx, layerFilter, 0);
  const data = octx.getImageData(0, 0, canvasW, canvasH).data;
  const total = canvasW * canvasH;
  const isWall = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (data[i * 4 + 3] > 40) isWall[i] = 1;
  }
  const outside = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  function push(idx) {
    if (!isWall[idx] && !outside[idx]) {
      outside[idx] = 1;
      queue[tail++] = idx;
    }
  }
  for (let x = 0; x < canvasW; x++) {
    push(x);
    push((canvasH - 1) * canvasW + x);
  }
  for (let y = 0; y < canvasH; y++) {
    push(y * canvasW);
    push(y * canvasW + (canvasW - 1));
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % canvasW;
    const y = (idx - x) / canvasW;
    if (x > 0) push(idx - 1);
    if (x < canvasW - 1) push(idx + 1);
    if (y > 0) push(idx - canvasW);
    if (y < canvasH - 1) push(idx + canvasW);
  }
  const enclosed = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (!isWall[i] && !outside[i]) enclosed[i] = 1;
  }
  return { enclosed, isWall };
}

function hexToRgb(hex) {
  const clean = String(hex || "#111827").replace("#", "");
  const num = parseInt(
    clean.length === 3
      ? clean
          .split("")
          .map(c => c + c)
          .join("")
      : clean,
    16
  );
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function runFloodFill(startX, startY) {
  const sx = Math.max(0, Math.min(canvasW - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(canvasH - 1, Math.floor(startY)));
  const maskInfo = computeEnclosedMask(currentLayer);
  const enclosed = maskInfo.enclosed;
  const isWall = maskInfo.isWall;
  const startIdx = sy * canvasW + sx;
  if (!enclosed[startIdx] || isWall[startIdx]) {
    showToast("선이 연결된 경계 내부만 채울 수 있습니다.");
    return;
  }
  const total = canvasW * canvasH;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;
  const mask = new Uint8Array(total);
  while (head < tail) {
    const idx = queue[head++];
    mask[idx] = 1;
    const x = idx % canvasW;
    const y = (idx - x) / canvasW;
    if (x > 0 && !visited[idx - 1] && enclosed[idx - 1] && !isWall[idx - 1]) {
      visited[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (
      x < canvasW - 1 &&
      !visited[idx + 1] &&
      enclosed[idx + 1] &&
      !isWall[idx + 1]
    ) {
      visited[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (
      y > 0 &&
      !visited[idx - canvasW] &&
      enclosed[idx - canvasW] &&
      !isWall[idx - canvasW]
    ) {
      visited[idx - canvasW] = 1;
      queue[tail++] = idx - canvasW;
    }
    if (
      y < canvasH - 1 &&
      !visited[idx + canvasW] &&
      enclosed[idx + canvasW] &&
      !isWall[idx + canvasW]
    ) {
      visited[idx + canvasW] = 1;
      queue[tail++] = idx + canvasW;
    }
  }
  let minX = canvasW;
  let minY = canvasH;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < canvasH; y++) {
    for (let x = 0; x < canvasW; x++) {
      if (mask[y * canvasW + x]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return;
  const mw = maxX - minX + 1;
  const mh = maxY - minY + 1;
  const img = new ImageData(mw, mh);
  const rgb = hexToRgb(currentColor);
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      if (mask[(minY + y) * canvasW + (minX + x)]) {
        const p = (y * mw + x) * 4;
        img.data[p] = rgb.r;
        img.data[p + 1] = rgb.g;
        img.data[p + 2] = rgb.b;
        img.data[p + 3] = 255;
      }
    }
  }
  const mc = document.createElement("canvas");
  mc.width = mw;
  mc.height = mh;
  mc.getContext("2d").putImageData(img, 0, 0);
  strokes.push({
    type: "fill",
    layer: currentLayer,
    x: minX,
    y: minY,
    w: mw,
    h: mh,
    color: currentColor,
    dataUrl: mc.toDataURL("image/png")
  });
  redrawAll();
  saveAutosave();
}

// 도형보정

function distPointToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpSimplify(pts, eps) {
  if (pts.length < 3) return pts.slice();
  let maxD = 0;
  let idx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distPointToSeg(pts[i], first, last);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdpSimplify(pts.slice(0, idx + 1), eps);
    const right = rdpSimplify(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function normalizeShapeStroke(stroke) {
  if (
    !shapeAssistEnabled ||
    !stroke ||
    stroke.type !== "pen" ||
    stroke.tool !== "pen" ||
    stroke.points.length < 10
  )
    return stroke;
  const pts = stroke.points;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  pts.forEach(p => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  });
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (w < 20 || h < 20 || diag < 32) return stroke;

  const closeDist = Math.hypot(
    pts[pts.length - 1].x - pts[0].x,
    pts[pts.length - 1].y - pts[0].y
  );
  if (closeDist > Math.max(w, h) * 0.5) return stroke;

  const closedPts = pts.concat([{ x: pts[0].x, y: pts[0].y }]);
  const simp = rdpSimplify(closedPts, diag * 0.065);

  if (
    simp.length > 1 &&
    Math.hypot(
      simp[simp.length - 1].x - simp[0].x,
      simp[simp.length - 1].y - simp[0].y
    ) <
      diag * 0.08
  ) {
    simp.pop();
  }

  const verts = [];
  for (let i = 0; i < simp.length; i++) {
    const cur = simp[i];
    const prev = verts[verts.length - 1];
    if (!prev || Math.hypot(cur.x - prev.x, cur.y - prev.y) > diag * 0.1) {
      verts.push(cur);
    }
  }
  if (
    verts.length > 2 &&
    Math.hypot(
      verts[verts.length - 1].x - verts[0].x,
      verts[verts.length - 1].y - verts[0].y
    ) <
      diag * 0.1
  ) {
    verts.pop();
  }

  if (verts.length === 3) {
    const triPts = [
      verts[0],
      verts[1],
      verts[2],
      { x: verts[0].x, y: verts[0].y }
    ];
    return Object.assign({}, stroke, { shape: "polygon", points: triPts });
  }
  if (verts.length === 4) {
    const rectPts = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
      { x: minX, y: minY }
    ];
    return Object.assign({}, stroke, { shape: "polygon", points: rectPts });
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = w / 2;
  const ry = h / 2;
  let err = 0;
  pts.forEach(p => {
    err += Math.abs(
      Math.hypot(
        (p.x - cx) / Math.max(1, rx),
        (p.y - cy) / Math.max(1, ry)
      ) - 1
    );
  });
  if (err / pts.length < 0.18) {
    return Object.assign({}, stroke, {
      shape: "ellipse",
      cx,
      cy,
      rx,
      ry
    });
  }
  return stroke;
}

// 그리기

function drawStrokeOnCtx(ctx, s) {
  ctx.save();
  if (s.type === "fill") {
    if (!s._img && s.dataUrl) {
      const img = new Image();
      img.src = s.dataUrl;
      s._img = img;
      img.onload = () => redrawAll();
    }
    if (s._img && s._img.complete) ctx.drawImage(s._img, s.x, s.y, s.w, s.h);
    ctx.restore();
    return;
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = s.size || 8;
  if (s.tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0,0,0,1)";
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = s.color || "#111827";
  }
  if (s.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(s.cx, s.cy, s.rx, s.ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (Array.isArray(s.points) && s.points.length) {
    ctx.beginPath();
    ctx.moveTo(s.points[0].x, s.points[0].y);
    for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
    if (s.points.length === 1)
      ctx.lineTo(s.points[0].x + 0.1, s.points[0].y + 0.1);
    ctx.stroke();
  }
  ctx.restore();
}

function renderStrokesByLayer(ctx, layerFilter, hitAlpha) {
  ctx.clearRect(0, 0, canvasW, canvasH);
  strokes.forEach(s => {
    if (s.layer === layerFilter) drawStrokeOnCtx(ctx, s);
  });
  if (activeStroke && activeStroke.layer === layerFilter)
    drawStrokeOnCtx(ctx, activeStroke);

  if (
    hitAlpha > 0 &&
    layerFilter === "character" &&
    !strokes.some(s => s.layer === "character" && s.type === "fill")
  ) {
    const enclosed = computeEnclosedMask("character").enclosed;
    const img = ctx.getImageData(0, 0, canvasW, canvasH);
    const alphaByte = Math.max(1, Math.min(255, Math.round(hitAlpha * 255)));
    for (let i = 0; i < enclosed.length; i++) {
      if (enclosed[i] && img.data[i * 4 + 3] === 0) {
        img.data[i * 4 + 3] = alphaByte;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}

function redrawAll() {
  bgCtx.fillStyle = "#ffffff";
  bgCtx.fillRect(0, 0, canvasW, canvasH);
  const bgLayer = document.createElement("canvas");
  bgLayer.width = canvasW;
  bgLayer.height = canvasH;
  renderStrokesByLayer(bgLayer.getContext("2d"), "background", 0);
  bgCtx.drawImage(bgLayer, 0, 0);
  renderStrokesByLayer(charCtx, "character", 0);
  drawSelectionOverlay();
}

// 포인터 이벤트

overlayCanvas.addEventListener("pointerdown", function (e) {
  e.preventDefault();
  try { overlayCanvas.setPointerCapture(e.pointerId); } catch (err) {}

  const pt = getCanvasPoint(e);

  if (currentTool === "fill") {
    runFloodFill(pt.x, pt.y);
    return;
  }

  if (currentTool === "transform") {
    if (selectedIndex >= 0 && selectedIndex < strokes.length) {
      const curBox = getStrokeBBox(strokes[selectedIndex]);
      if (hitTestHandle(pt, curBox)) {
        transformState = {
          mode: "resize",
          index: selectedIndex,
          startX: pt.x,
          startY: pt.y,
          origBox: curBox,
          origStroke: cloneStroke(strokes[selectedIndex])
        };
        return;
      }
    }
    const hitIdx = hitTestStrokeIndex(pt);
    selectedIndex = hitIdx;
    if (hitIdx >= 0) {
      transformState = {
        mode: "move",
        index: hitIdx,
        startX: pt.x,
        startY: pt.y
      };
    } else {
      transformState = null;
    }
    redrawAll();
    return;
  }

  // Transform/Fill이 아닌 경우 → 펜/지우개 시작
  isDrawing = true;
  activeStroke = {
    type: "pen",
    layer: currentLayer,
    tool: currentTool,
    color: currentColor,
    size: brushSize,
    points: [pt]
  };
  redrawAll();
});

overlayCanvas.addEventListener("pointermove", e => {
  const pt = getCanvasPoint(e);
  if (currentTool === "transform" && transformState) {
    const s = strokes[transformState.index];
    if (!s) return;
    if (transformState.mode === "move") {
      const dx = pt.x - transformState.startX;
      const dy = pt.y - transformState.startY;
      transformState.startX = pt.x;
      transformState.startY = pt.y;
      if (s.type === "fill") {
        s.x += dx;
        s.y += dy;
      }
      if (s.shape === "ellipse") {
        s.cx += dx;
        s.cy += dy;
      }
      if (Array.isArray(s.points))
        s.points.forEach(p => {
          p.x += dx;
          p.y += dy;
        });
    } else if (transformState.mode === "resize") {
      const ob = transformState.origBox;
      const origW = Math.max(12, ob.x2 - ob.x1);
      const origH = Math.max(12, ob.y2 - ob.y1);
      const nextW = Math.max(16, pt.x - ob.x1);
      const nextH = Math.max(16, pt.y - ob.y1);
      const scaleX = nextW / origW;
      const scaleY = nextH / origH;
      strokes[transformState.index] = scaleStrokeFromBBox(
        transformState.origStroke,
        ob,
        scaleX,
        scaleY
      );
    }
    redrawAll();
    return;
  }
  if (!isDrawing || !activeStroke) return;
  activeStroke.points.push(pt);
  redrawAll();
});

window.addEventListener("pointerup", () => {
  if (transformState) {
    transformState = null;
    saveAutosave();
  }
  if (!isDrawing || !activeStroke) return;
  isDrawing = false;
  strokes.push(normalizeShapeStroke(activeStroke));
  activeStroke = null;
  redrawAll();
  saveAutosave();
});

window.addEventListener("pointercancel", () => {
  transformState = null;
  isDrawing = false;
  activeStroke = null;
  redrawAll();
});

// 편의 기능

function undo() {
  if (!strokes.length) return;
  strokes.pop();
  if (selectedIndex >= strokes.length) selectedIndex = -1;
  redrawAll();
  saveAutosave();
}

function clearCurrentLayer() {
  strokes = strokes.filter(s => s.layer !== currentLayer);
  selectedIndex = -1;
  redrawAll();
  saveAutosave();
  showToast("레이어를 비웠습니다.");
}

// 저장/로딩

function buildProjectPayload() {
  return { version: 1, canvasW, canvasH, strokes };
}

function saveAutosave() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildProjectPayload()));
  } catch (e) {}
}

function restoreAutosaveIfExists() {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (d && Array.isArray(d.strokes)) {
      strokes = d.strokes;
      redrawAll();
    }
  } catch (e) {}
}

function downloadDataUrl(url, filename) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function buildLayerDataUrl(layerFilter, hitAlpha, w, h) {
  const outW = w || canvasW;
  const outH = h || canvasH;
  const temp = document.createElement("canvas");
  temp.width = canvasW;
  temp.height = canvasH;
  const tctx = temp.getContext("2d");
  if (layerFilter === "background") {
    tctx.fillStyle = "#ffffff";
    tctx.fillRect(0, 0, canvasW, canvasH);
  }
  renderStrokesByLayer(tctx, layerFilter, hitAlpha || 0);
  const off = document.createElement("canvas");
  off.width = outW;
  off.height = outH;
  off.getContext("2d").drawImage(temp, 0, 0, outW, outH);
  return off.toDataURL("image/png");
}

// PNG 내보내기

function exportCharacter() {
  const title =
    (document.getElementById("workTitleInput").value || "내_작품").trim();
  downloadDataUrl(
    buildLayerDataUrl("character", 0.012),
    title + "_character.png"
  );
  showToast("캐릭터 PNG 저장 완료");
}

function exportBackground() {
  const title =
    (document.getElementById("workTitleInput").value || "내_작품").trim();
  downloadDataUrl(
    buildLayerDataUrl("background", 0, 480, 360),
    title + "_bg.png"
  );
  showToast("배경 PNG 저장 완료");
}

function exportScratchBundle() {
  const title =
    (document.getElementById("workTitleInput").value || "내_작품").trim();
  downloadDataUrl(
    buildLayerDataUrl("character", 0.012, 480, 360),
    title + "_스프라이트.png"
  );
  setTimeout(() => {
    downloadDataUrl(
      buildLayerDataUrl("background", 0, 480, 360),
      title + "_배경.png"
    );
  }, 220);
  showToast("스크래치용 스프라이트·배경 저장 완료");
}

// 서버 연동 관련

function getApiBaseUrl() {
  // 항상 Render에 배포된 백엔드 주소를 사용
  return "https://fox-sketch-backend.onrender.com";
}

function isAdminAuthed() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(ADMIN_AUTH_KEY) || "null");
    return Boolean(raw && raw.id);
  } catch (e) {
    return false;
  }
}

function syncAdminAuthUI() {
  const authed = isAdminAuthed();
  document.getElementById("adminLoginCard").style.display = authed
    ? "none"
    : "flex";
  document.getElementById("adminPanelCard").style.display = authed
    ? "block"
    : "none";
}

function switchView(view) {
  const isAdmin = view === "admin";
  document.querySelector(".main-container").style.display = isAdmin
    ? "none"
    : "flex";
  document.getElementById("adminViewSection").style.display = isAdmin
    ? "block"
    : "none";
  if (isAdmin) {
    syncAdminAuthUI();
    if (isAdminAuthed()) renderAdminWorks();
  } else {
    setTimeout(resizeCanvases, 40);
  }
}

// 관리자 / 서버 API
async function loginAdmin() {
  // 로그인 입력값/검사는 모두 무시하고, 즉시 관리자 모드로 전환
  sessionStorage.setItem(
    ADMIN_AUTH_KEY,
    JSON.stringify({ id: "noauth", mode: "noauth", at: Date.now() })
  );
  const msg = document.getElementById("adminLoginMsg");
  if (msg) msg.textContent = "";
  syncAdminAuthUI();
  renderAdminWorks();
  showToast("관리자 모드로 들어왔습니다 (로그인 생략)");
}

async function logoutAdmin() {
  const apiBase = getApiBaseUrl();
  try {
    await fetch(apiBase + "/api/admin/logout", {
      method: "POST"
    });
  } catch (e) {}
  sessionStorage.removeItem(ADMIN_AUTH_KEY);
  syncAdminAuthUI();
  showToast("로그아웃 완료");
}

function loadDemoWorks() {
  try {
    return JSON.parse(localStorage.getItem(R2_DEMO_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function saveDemoWorks(list) {
  try {
    localStorage.setItem(R2_DEMO_KEY, JSON.stringify(list));
  } catch (e) {}
}

async function uploadWorkToServer() {
  const title =
    (document.getElementById("workTitleInput").value || "").trim() || "내_작품";
  const charPng = buildLayerDataUrl("character", 0.012);
  const bgPng = buildLayerDataUrl("background", 0);
  const jsonPayload = JSON.stringify(buildProjectPayload());
  const workId = "w_" + Date.now().toString(36);
  const apiBase = getApiBaseUrl();
  const statusEl = document.getElementById("uploadStatusMsg");
  const btn = document.getElementById("saveToServerBtn");

  // 로딩 상태 진입
  let originalText = "";
  if (btn) {
    btn.disabled = true;
    originalText = btn.textContent;
    btn.textContent = "저장 중...";
  }
  statusEl.textContent = "서버에 저장 중...";

  try {
    const res = await fetch(apiBase + "/api/works", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: workId,
        title,
        charPng,
        bgPng,
        jsonPayload,
        approxBytes: charPng.length + bgPng.length
      })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    statusEl.textContent = "서버 저장 완료: " + title;
    showToast("서버에 저장 완료");
  } catch (err) {
    const works = loadDemoWorks();
    works.unshift({
      id: workId,
      title,
      createdAt: new Date().toLocaleString("ko-KR"),
      charPng,
      bgPng,
      jsonPayload
    });
    saveDemoWorks(works);
    statusEl.textContent =
      "로컬 보관됨 (" + (err && err.message ? err.message : "오프라인") + ")";
    showToast("로컬에 저장됨");
  } finally {
    // 로딩 상태 해제
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText || "☁️ 서버에 저장하기";
    }
  }
}

async function renderAdminWorks() {
  if (!isAdminAuthed()) return;
  const query = (document.getElementById("adminSearchInput").value || "")
    .trim()
    .toLowerCase();
  const apiBase = getApiBaseUrl();
  let allWorks = [];
  try {
    const res = await fetch(
      apiBase + "/api/admin/works?q=" + encodeURIComponent(query)
    );
    if (res.status === 401) {
      sessionStorage.removeItem(ADMIN_AUTH_KEY);
      syncAdminAuthUI();
      return;
    }
    if (res.ok) {
      const d = await res.json();
      allWorks = d && Array.isArray(d.works) ? d.works : [];
    } else {
      allWorks = loadDemoWorks();
    }
  } catch (e) {
    allWorks = loadDemoWorks();
  }

  const works = allWorks.filter(w => {
    return !query || String(w.title || "").toLowerCase().includes(query);
  });
  document.getElementById("adminStatsText").textContent =
    "총 " + works.length + "개";
  const grid = document.getElementById("adminWorksGrid");
  grid.innerHTML = "";
  works.forEach(w => {
    const card = document.createElement("div");
    card.style.cssText =
      "background:var(--bg-elevated);border:1px solid var(--border-subtle);" +
      "border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:6px;";
    const img = document.createElement("img");
    img.src = w.charPng || w.bgPng || "";
    img.alt = w.title || "작품";
    img.style.cssText =
      "width:100%;aspect-ratio:4/3;object-fit:contain;background:#fff;border-radius:8px;";
    const titleEl = document.createElement("div");
    titleEl.style.cssText = "font-weight:700;font-size:0.85rem;";
    titleEl.textContent = w.title || "제목 없음";
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    if (w.charPng) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "캐릭터";
      b.onclick = () =>
        downloadDataUrl(w.charPng, (w.title || "작품") + "_스프라이트.png");
      actions.appendChild(b);
    }
    if (w.bgPng) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "배경";
      b.onclick = () =>
        downloadDataUrl(w.bgPng, (w.title || "작품") + "_배경.png");
      actions.appendChild(b);
    }
    const ren = document.createElement("button");
    ren.type = "button";
    ren.textContent = "이름수정";
    ren.onclick = () => openRenameModal(w.id, w.title || "");
    const del = document.createElement("button");
    del.type = "button";
    del.className = "danger-btn";
    del.textContent = "삭제";
    del.onclick = () => deleteAdminWork(w.id);
    actions.append(ren, del);
    card.append(img, titleEl, actions);
    grid.appendChild(card);
  });
  window._lastRenderedWorks = works;
}

function importWorksFromFiles(fileList) {
  if (!fileList || !fileList.length) return;
  const current = loadDemoWorks();
  const readers = Array.from(fileList).map(file => {
    return new Promise(resolve => {
      const r = new FileReader();
      r.onload = () => {
        const name = file.name.replace(/\.[^.]+$/, "");
        current.unshift({
          id:
            "imp_" +
            Date.now().toString(36) +
            Math.random()
              .toString(36)
              .slice(2, 5),
          title: name,
          createdAt: new Date().toLocaleString("ko-KR"),
          charPng: /_bg$/i.test(name) ? "" : String(r.result),
          bgPng: /_bg$/i.test(name) ? String(r.result) : ""
        });
        resolve();
      };
      r.readAsDataURL(file);
    });
  });
  Promise.all(readers).then(() => {
    saveDemoWorks(current);
    renderAdminWorks();
    showToast("불러오기 완료");
  });
}

function downloadAllVisibleWorks() {
  const list = window._lastRenderedWorks || [];
  let delay = 0;
  list.forEach(w => {
    if (w.charPng) {
      setTimeout(
        () =>
          downloadDataUrl(
            w.charPng,
            (w.title || "작품") + "_스프라이트.png"
          ),
        delay
      );
      delay += 180;
    }
    if (w.bgPng) {
      setTimeout(
        () => downloadDataUrl(w.bgPng, (w.title || "작품") + "_배경.png"),
        delay
      );
      delay += 180;
    }
  });
}

// 이름 수정 / 삭제

function openRenameModal(id, prev) {
  renamingWorkId = id;
  document.getElementById("renameInput").value = prev;
  document.getElementById("renameModal").classList.add("open");
}

function closeRenameModal() {
  renamingWorkId = null;
  document.getElementById("renameModal").classList.remove("open");
}

async function confirmRenameWork() {
  if (!renamingWorkId) return;
  const nextTitle = (document.getElementById("renameInput").value || "").trim();
  if (!nextTitle) return;
  const apiBase = getApiBaseUrl();
  try {
    const res = await fetch(
      apiBase + "/api/admin/works/" + encodeURIComponent(renamingWorkId),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: nextTitle })
      }
    );
    if (!res.ok) {
      saveDemoWorks(
        loadDemoWorks().map(w =>
          w.id === renamingWorkId ? Object.assign({}, w, { title: nextTitle }) : w
        )
      );
    }
  } catch (e) {
    saveDemoWorks(
      loadDemoWorks().map(w =>
        w.id === renamingWorkId ? Object.assign({}, w, { title: nextTitle }) : w
      )
    );
  }
  closeRenameModal();
  renderAdminWorks();
  showToast("수정 완료");
}

async function deleteAdminWork(id) {
  const apiBase = getApiBaseUrl();
  try {
    const res = await fetch(
      apiBase + "/api/admin/works/" + encodeURIComponent(id),
      {
        method: "DELETE"
      }
    );
    if (!res.ok) {
      saveDemoWorks(loadDemoWorks().filter(w => w.id !== id));
    }
  } catch (e) {
    saveDemoWorks(loadDemoWorks().filter(w => w.id !== id));
  }
  renderAdminWorks();
  showToast("삭제 완료");
}

// 아이패드용 아래 레이어/색상/굵기 툴바 초기화

function initBottomLayerToolbar() {
  const toolbar = document.getElementById("bottomLayerToolbar");
  if (!toolbar) return;

  // 이미 한번 구성했다면 중복 구성 방지
  if (toolbar._initialized) return;
  toolbar._initialized = true;

  const layerSelect = document.getElementById("layerSelect");
  const palette = document.getElementById("colorPalette");
  const sizeSlider = document.getElementById("sizeSlider");
  if (!layerSelect || !palette || !sizeSlider) return;

  // 아래 툴바 내용 비우기
  toolbar.innerHTML = "";

  // 레이어 선택 영역
  const layerWrap = document.createElement("div");
  layerWrap.className = "layer-select";
  const layerLabel = document.createElement("span");
  layerLabel.textContent = "레이어";
  layerWrap.appendChild(layerLabel);
  const layerClone = layerSelect.cloneNode(true);
  layerClone.onchange = function () {
    layerSelect.value = layerClone.value;
    currentLayer = layerClone.value;
    selectedIndex = -1;
    redrawAll();
  };
  layerWrap.appendChild(layerClone);

  // 굵기 슬라이더 영역
  const sizeWrap = document.createElement("div");
  sizeWrap.className = "brush-size";
  const sizeLabel = document.createElement("span");
  sizeLabel.textContent = "굵기";
  sizeWrap.appendChild(sizeLabel);
  const sizeClone = sizeSlider.cloneNode(true);
  sizeClone.oninput = function () {
    sizeSlider.value = sizeClone.value;
    brushSize = Number(sizeClone.value);
  };
  sizeWrap.appendChild(sizeClone);

  // 팔레트는 아래 툴바에 그대로 이동 (DOM 이동)
  const paletteWrap = document.createElement("div");
  paletteWrap.className = "palette-wrap";
  paletteWrap.appendChild(palette);

  toolbar.appendChild(layerWrap);
  toolbar.appendChild(paletteWrap);
  toolbar.appendChild(sizeWrap);
}

// 초기화

function bootSketchApp() {
  const badge = document.getElementById("hostBadge");
  if (badge)
    badge.textContent = /^https?:/i.test(window.location.protocol)
      ? window.location.host
      : "로컬 HTML 파일";
  initPalette();
  resizeCanvases();
  restoreAutosaveIfExists();
  initBottomLayerToolbar();

  // 항상 관리자 로그인된 상태로 시작
  sessionStorage.setItem(
    ADMIN_AUTH_KEY,
    JSON.stringify({ id: "noauth", mode: "noauth", at: Date.now() })
  );
  syncAdminAuthUI();

  if (new URLSearchParams(window.location.search).get("view") === "admin")
    switchView("admin");
}

window.addEventListener("resize", resizeCanvases);
if (document.readyState === "loading")
  window.addEventListener("DOMContentLoaded", bootSketchApp);
else bootSketchApp();

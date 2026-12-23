/* PaperLens — Zero-backend camera-first document scanner */

const OFFICE_EXTENSIONS = new Set([".docx", ".pptx", ".xlsx", ".doc", ".ppt", ".xls", ".odt", ".odp", ".ods"]);
const OFFICE_MIME_PREFIXES = [
  "application/vnd.openxmlformats-officedocument.",
  "application/msword",
  "application/vnd.ms-powerpoint",
  "application/vnd.ms-excel",
  "application/vnd.oasis.opendocument.",
];
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".gif", ".svg"]);
const IMAGE_MIME_MAP = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

const WIN_ANSI_REPLACEMENTS = new Map([
  ["\u2018", "'"],
  ["\u2019", "'"],
  ["\u201A", "'"],
  ["\u201B", "'"],
  ["\u201C", '"'],
  ["\u201D", '"'],
  ["\u201E", '"'],
  ["\u201F", '"'],
  ["\u2013", "-"],
  ["\u2014", "-"],
  ["\u2015", "-"],
  ["\u2212", "-"],
  ["\u2026", "..."],
  ["\u00A0", " "],
  ["\u2002", " "],
  ["\u2003", " "],
  ["\u2009", " "],
  ["\u200B", ""],
  ["\uFEFF", ""],
  ["\u2022", "*"],
  ["\u2023", ">"],
  ["\u25E6", "o"],
  ["\uFB00", "ff"],
  ["\uFB01", "fi"],
  ["\uFB02", "fl"],
  ["\uFB03", "ffi"],
  ["\uFB04", "ffl"],
  ["\u2122", "TM"],
]);

// DOM elements
const els = {
  statusPill: document.getElementById("status-pill"),
  statusText: document.getElementById("status-text"),
  viewfinder: document.getElementById("viewfinder"),
  video: document.getElementById("camera-video"),
  shutterFlash: document.getElementById("shutter-flash"),
  dropOverlay: document.getElementById("drop-overlay"),
  cameraFallback: document.getElementById("camera-fallback"),
  fallbackTitle: document.getElementById("fallback-title"),
  fallbackMessage: document.getElementById("fallback-message"),
  fallbackUploadBtn: document.getElementById("fallback-upload-btn"),
  fallbackCaptureBtn: document.getElementById("fallback-capture-btn"),
  retryCameraBtn: document.getElementById("retry-camera-btn"),
  uploadBtn: document.getElementById("upload-btn"),
  shutterBtn: document.getElementById("shutter-btn"),
  scanDockBtn: document.getElementById("scan-dock-btn"),
  scanDockLabel: document.getElementById("scan-dock-label"),
  fileInput: document.getElementById("file-input"),
  captureInput: document.getElementById("capture-input"),
  noticeBanner: document.getElementById("notice-banner"),
  noticeText: document.getElementById("notice-text"),
  noticeDismissBtn: document.getElementById("notice-dismiss-btn"),
  queueSection: document.getElementById("queue-section"),
  queueCountBadge: document.getElementById("queue-count-badge"),
  queueStrip: document.getElementById("queue-strip"),
  clearQueueBtn: document.getElementById("clear-queue-btn"),
  scanQueueBtn: document.getElementById("scan-queue-btn"),
  cleanScanToggle: document.getElementById("clean-scan-toggle"),
  fastEnToggle: document.getElementById("fast-en-toggle"),
  resultMeta: document.getElementById("result-meta"),
  outputTextarea: document.getElementById("output-textarea"),
  downloadPdfBtn: document.getElementById("download-pdf-btn"),
  copyTextBtn: document.getElementById("copy-text-btn"),
  copyBtnLabel: document.getElementById("copy-btn-label"),
  downloadTxtBtn: document.getElementById("download-txt-btn"),
  downloadMdBtn: document.getElementById("download-md-btn"),
};

// App state
let mediaStream = null;
let cameraReady = false;
let isScanning = false;
let nextPageId = 1;
let nextRequestId = 1;
let copyResetTimer = null;
let dragDepth = 0;

/** @type {Array<{ id: number, blob: Blob, url: string, label: string }>} */
const captureQueue = [];

/**
 * @type {Array<{
 *   sourceLabel: string,
 *   sourcePageNum: number,
 *   width: number,
 *   height: number,
 *   text: string,
 *   textItems: Array<{ text: string, x: number, y: number, width: number, height: number, fontSize: number | null }>,
 *   screenshotBytes: Uint8Array | null,
 *   fallbackBytes: Uint8Array | null,
 *   fallbackMime: string,
 *   isPdfSource: boolean,
 * }>}
 */
let scannedPages = [];

// Lazy worker state
let ocrWorker = null;
let activeRequest = null;

// --- Progressive enhancement for native HTML `switch` ---
function setupSwitchFallbacks() {
  const supportsSwitch = "switch" in HTMLInputElement.prototype;
  if (!supportsSwitch) {
    for (const input of [els.cleanScanToggle, els.fastEnToggle]) {
      input.classList.add("switch-fallback");
      input.setAttribute("role", "switch");
      input.setAttribute("aria-checked", String(input.checked));
      input.addEventListener("change", () => {
        input.setAttribute("aria-checked", String(input.checked));
      });
    }
  }
}

// --- Status & notices ---
function setStatus(state, text) {
  els.statusPill.dataset.state = state;
  els.statusText.textContent = text;
}

function showNotice(message, kind = "warning") {
  els.noticeBanner.dataset.kind = kind;
  els.noticeText.textContent = message;
  els.noticeBanner.hidden = false;
}

function hideNotice() {
  els.noticeBanner.hidden = true;
  els.noticeText.textContent = "";
}

// --- Controls state ---
function syncControls() {
  const queueLen = captureQueue.length;
  const hasOutputText = els.outputTextarea.value.trim().length > 0;
  const hasPages = scannedPages.length > 0;

  els.shutterBtn.disabled = !cameraReady || isScanning;
  els.uploadBtn.disabled = isScanning;
  els.fallbackUploadBtn.disabled = isScanning;
  els.fallbackCaptureBtn.disabled = isScanning;
  els.retryCameraBtn.disabled = isScanning;
  els.clearQueueBtn.disabled = isScanning || queueLen === 0;
  els.scanQueueBtn.disabled = isScanning || queueLen === 0;
  els.scanDockBtn.disabled = isScanning || queueLen === 0;
  els.fastEnToggle.disabled = isScanning;

  els.scanDockLabel.textContent = queueLen > 0 ? `Scan (${queueLen})` : "Scan";
  els.scanQueueBtn.textContent =
    queueLen === 1 ? "Scan 1 Page" : `Scan ${queueLen} Pages`;

  els.downloadPdfBtn.disabled = isScanning || !hasPages;
  els.copyTextBtn.disabled = !hasOutputText;
  els.downloadTxtBtn.disabled = !hasOutputText;
  els.downloadMdBtn.disabled = !hasOutputText;

  const removeButtons = els.queueStrip.querySelectorAll(".queue-remove-btn");
  for (const btn of removeButtons) {
    btn.disabled = isScanning;
  }
}

// --- Camera setup ---
function showCameraFallback(title, message) {
  cameraReady = false;
  els.viewfinder.dataset.mode = "fallback";
  els.fallbackTitle.textContent = title;
  els.fallbackMessage.textContent = message;
  els.cameraFallback.hidden = false;
  syncControls();
}

function stopCamera() {
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }
  els.video.srcObject = null;
  cameraReady = false;
}

async function startCamera() {
  stopCamera();
  els.viewfinder.dataset.mode = "loading";
  els.cameraFallback.hidden = true;
  syncControls();

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    showCameraFallback(
      "Camera unavailable",
      "This browser or connection cannot access a live camera (HTTPS or localhost is required). Upload a file or tap Take Photo instead."
    );
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
      },
      audio: false,
    });

    mediaStream = stream;
    els.video.srcObject = stream;
    els.video.setAttribute("playsinline", "");
    els.video.muted = true;

    await els.video.play();

    const [track] = stream.getVideoTracks();
    if (track) {
      track.addEventListener(
        "ended",
        () => {
          if (mediaStream === stream) {
            showCameraFallback(
              "Camera disconnected",
              "The camera stream ended. Retry camera access or upload a PDF or image."
            );
          }
        },
        { once: true }
      );
    }

    cameraReady = true;
    els.viewfinder.dataset.mode = "live";
    els.cameraFallback.hidden = true;
    if (!isScanning) {
      setStatus("ready", "Ready");
    }
    syncControls();
  } catch (err) {
    console.warn("[PaperLens] Camera access failed:", err);
    if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
      showCameraFallback(
        "Camera permission denied",
        "Allow camera access in your browser settings to scan live, or upload a PDF or photo directly."
      );
    } else if (err && (err.name === "NotFoundError" || err.name === "DevicesNotFoundError")) {
      showCameraFallback(
        "No camera detected",
        "Connect a camera to scan live, or upload a PDF or image to extract text right away."
      );
    } else if (err && (err.name === "NotReadableError" || err.name === "TrackStartError")) {
      showCameraFallback(
        "Camera in use",
        "Another app or tab may be using the camera. Close it and tap Retry Camera, or upload a file."
      );
    } else {
      showCameraFallback(
        "Camera unavailable",
        "Could not start the camera. Upload a PDF or image, or tap Take Photo."
      );
    }
  }
}

// --- Clean scan filter (mild contrast + brightness boost, cross-browser pixel pass) ---
function applyCleanScanFilter(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const contrast = 1.18;
  const brightness = 10;
  const desaturate = 0.3;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    r = r + (lum - r) * desaturate;
    g = g + (lum - g) * desaturate;
    b = b + (lum - b) * desaturate;

    r = (r - 128) * contrast + 128 + brightness;
    g = (g - 128) * contrast + 128 + brightness;
    b = (b - 128) * contrast + 128 + brightness;

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imageData, 0, 0);
}

function canvasToJpegBlob(canvas, quality = 0.9) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Failed to encode captured frame as JPEG."));
        }
      },
      "image/jpeg",
      quality
    );
  });
}

function triggerShutterFlash() {
  els.shutterFlash.classList.remove("is-flashing");
  // Force reflow so rapid captures retrigger cleanly
  void els.shutterFlash.offsetWidth;
  els.shutterFlash.classList.add("is-flashing");
}

async function captureFrame() {
  if (!cameraReady || isScanning) return;
  const width = els.video.videoWidth;
  const height = els.video.videoHeight;
  if (!width || !height || els.video.readyState < 2) {
    showNotice("Camera frame is not ready yet. Wait a moment and try again.");
    return;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: els.cleanScanToggle.checked });
    if (!ctx) {
      throw new Error("Could not acquire 2D canvas context.");
    }

    ctx.drawImage(els.video, 0, 0, width, height);
    if (els.cleanScanToggle.checked) {
      applyCleanScanFilter(ctx, width, height);
    }

    triggerShutterFlash();
    const blob = await canvasToJpegBlob(canvas, 0.9);
    addQueueItem(blob, `Capture ${captureQueue.length + 1}`);
    hideNotice();
    setStatus("ready", `${captureQueue.length} page${captureQueue.length === 1 ? "" : "s"} queued`);
  } catch (err) {
    console.error("[PaperLens] Frame capture failed:", err);
    setStatus("error", "Capture failed");
    showNotice(`Could not capture frame: ${err.message || err}`, "error");
  }
}

// --- Queue management ---
function addQueueItem(blob, label) {
  const url = URL.createObjectURL(blob);
  captureQueue.push({
    id: nextPageId++,
    blob,
    url,
    label,
  });
  renderQueue();
}

function removeQueueItem(id) {
  const idx = captureQueue.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const [removed] = captureQueue.splice(idx, 1);
  URL.revokeObjectURL(removed.url);
  renderQueue();
  if (!isScanning) {
    setStatus(
      "ready",
      captureQueue.length > 0
        ? `${captureQueue.length} page${captureQueue.length === 1 ? "" : "s"} queued`
        : "Ready"
    );
  }
}

function clearQueue() {
  for (const item of captureQueue) {
    URL.revokeObjectURL(item.url);
  }
  captureQueue.length = 0;
  renderQueue();
  if (!isScanning) {
    setStatus("ready", "Ready");
  }
}

function renderQueue() {
  const len = captureQueue.length;
  els.queueSection.hidden = len === 0;
  els.queueCountBadge.textContent = String(len);

  const frag = document.createDocumentFragment();
  captureQueue.forEach((item, index) => {
    const pageNum = index + 1;
    const card = document.createElement("div");
    card.className = "queue-item";

    const img = document.createElement("img");
    img.src = item.url;
    img.alt = `Captured page ${pageNum}`;
    img.loading = "lazy";

    const badge = document.createElement("span");
    badge.className = "queue-page-label";
    badge.textContent = String(pageNum);
    badge.setAttribute("aria-hidden", "true");

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "queue-remove-btn";
    removeBtn.setAttribute("aria-label", `Remove page ${pageNum}`);
    removeBtn.disabled = isScanning;
    removeBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    removeBtn.addEventListener("click", () => removeQueueItem(item.id));

    card.append(img, badge, removeBtn);
    frag.appendChild(card);
  });

  els.queueStrip.replaceChildren(frag);
  syncControls();
}

// --- File classification & upload handling ---
function getFileExtension(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

function isOfficeFile(file) {
  const ext = getFileExtension(file.name);
  if (OFFICE_EXTENSIONS.has(ext)) return true;
  const type = (file.type || "").toLowerCase();
  return OFFICE_MIME_PREFIXES.some((prefix) => type.startsWith(prefix));
}

function isSupportedDocument(file) {
  const ext = getFileExtension(file.name);
  const type = (file.type || "").toLowerCase();
  if (ext === ".pdf" || type === "application/pdf") {
    return { ok: true, isPdf: true, mime: "application/pdf" };
  }
  if (IMAGE_EXTENSIONS.has(ext) || type.startsWith("image/")) {
    const inferredMime = type || IMAGE_MIME_MAP[ext] || "image/png";
    // Reject obvious non-supported raw camera types unless browser declares image/*
    return { ok: true, isPdf: false, mime: inferredMime };
  }
  return { ok: false, isPdf: false, mime: type };
}

async function handleSelectedFiles(fileList, { fromCaptureInput = false } = {}) {
  const files = Array.from(fileList || []);
  if (files.length === 0 || isScanning) return;

  hideNotice();

  const officeFiles = [];
  const unsupportedFiles = [];
  const accepted = [];

  for (const file of files) {
    if (isOfficeFile(file)) {
      officeFiles.push(file.name);
      continue;
    }
    const info = isSupportedDocument(file);
    if (!info.ok) {
      unsupportedFiles.push(file.name);
      continue;
    }
    accepted.push({ file, ...info });
  }

  if (officeFiles.length > 0) {
    const listLabel = officeFiles.join(", ");
    showNotice(
      `Cannot scan Office file (${listLabel}): browser-side WASM does not convert .docx, .pptx, or .xlsx files. Please export it to PDF first, then upload the PDF.`,
      "warning"
    );
    setStatus("warning", "Export Office file to PDF first");
    if (accepted.length === 0) return;
  } else if (unsupportedFiles.length > 0) {
    showNotice(
      `Unsupported file format (${unsupportedFiles.join(", ")}). Please upload a PDF or a PNG, JPEG, WebP, TIFF, BMP, GIF, or SVG image.`,
      "warning"
    );
    if (accepted.length === 0) return;
  }

  // If taken with mobile fallback camera input, queue the photo so users can take multiple pages
  if (fromCaptureInput) {
    for (const entry of accepted) {
      const blob = els.cleanScanToggle.checked
        ? await maybeFilterImageBlob(entry.file)
        : entry.file;
      addQueueItem(blob, entry.file.name || `Capture ${captureQueue.length + 1}`);
    }
    setStatus("ready", `${captureQueue.length} page${captureQueue.length === 1 ? "" : "s"} queued`);
    return;
  }

  try {
    const docs = [];
    for (const entry of accepted) {
      const buffer = await entry.file.arrayBuffer();
      docs.push({
        label: entry.file.name,
        bytes: new Uint8Array(buffer),
        mime: entry.mime,
        isPdf: entry.isPdf,
      });
    }
    await runScan(docs, { clearQueueOnSuccess: false });
  } catch (err) {
    console.error("[PaperLens] Failed to read uploaded file:", err);
    setStatus("error", "Could not read file");
    showNotice(`Failed to read uploaded file: ${err.message || err}`, "error");
  }
}

async function maybeFilterImageBlob(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    applyCleanScanFilter(ctx, canvas.width, canvas.height);
    return await canvasToJpegBlob(canvas, 0.9);
  } catch (err) {
    console.warn("[PaperLens] Clean scan filter skipped for uploaded image:", err);
    return file;
  }
}

// --- Lazy-loaded Web Worker for LiteParse + OCRia-nano-1.5 ---
function getWorker() {
  if (ocrWorker) return ocrWorker;

  ocrWorker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });

  ocrWorker.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || !activeRequest || msg.requestId !== activeRequest.requestId) return;

    if (msg.type === "status") {
      setStatus("busy", msg.message);
      return;
    }

    if (msg.type === "done") {
      const { resolve } = activeRequest;
      activeRequest = null;
      resolve({ pages: msg.pages, warnings: msg.warnings || [] });
      return;
    }

    if (msg.type === "error") {
      const { reject } = activeRequest;
      activeRequest = null;
      reject(new Error(msg.message || "OCR scanning failed."));
    }
  });

  ocrWorker.addEventListener("error", (event) => {
    console.error("[PaperLens] OCR worker error:", event);
    const message = event.message || "Failed to load the OCR WebAssembly worker.";
    if (activeRequest) {
      const { reject } = activeRequest;
      activeRequest = null;
      reject(new Error(message));
    } else {
      setStatus("error", message);
      showNotice(message, "error");
    }
    try {
      ocrWorker.terminate();
    } catch (_) {
      // Ignore termination errors
    }
    ocrWorker = null;
  });

  return ocrWorker;
}

function invokeWorkerScan(docs, fastEnglish) {
  return new Promise((resolve, reject) => {
    const worker = getWorker();
    const requestId = nextRequestId++;
    activeRequest = { requestId, resolve, reject };

    const transferList = [];
    const payloadDocs = docs.map((doc) => {
      // Send a copy so main thread keeps fallback bytes intact for PDF export
      const copy = doc.bytes.slice();
      transferList.push(copy.buffer);
      return {
        label: doc.label,
        bytes: copy,
        mimeType: doc.mime,
        isPdf: doc.isPdf,
      };
    });

    worker.postMessage(
      {
        type: "scan",
        requestId,
        fastEnglish,
        documents: payloadDocs,
      },
      transferList
    );
  });
}

async function scanQueuedPages() {
  if (captureQueue.length === 0 || isScanning) return;
  hideNotice();

  try {
    const docs = [];
    for (let i = 0; i < captureQueue.length; i++) {
      const item = captureQueue[i];
      const buffer = await item.blob.arrayBuffer();
      docs.push({
        label: `Capture ${i + 1}`,
        bytes: new Uint8Array(buffer),
        mime: item.blob.type || "image/jpeg",
        isPdf: false,
      });
    }
    await runScan(docs, { clearQueueOnSuccess: true });
  } catch (err) {
    console.error("[PaperLens] Failed reading capture queue:", err);
    setStatus("error", "Scan failed");
    showNotice(`Could not read captured pages: ${err.message || err}`, "error");
  }
}

async function runScan(docs, { clearQueueOnSuccess }) {
  if (isScanning || docs.length === 0) return;

  isScanning = true;
  syncControls();
  const fastEnglish = els.fastEnToggle.checked;

  setStatus("busy", "Starting scan…");

  try {
    const { pages, warnings } = await invokeWorkerScan(docs, fastEnglish);

    scannedPages = pages.map((page) => {
      const src = docs[page.sourceIndex];
      return {
        sourceLabel: page.sourceLabel,
        sourcePageNum: page.sourcePageNum,
        width: page.width,
        height: page.height,
        text: page.text,
        textItems: page.textItems,
        screenshotBytes: page.screenshotBytes,
        fallbackBytes: src && !src.isPdf ? src.bytes : null,
        fallbackMime: src ? src.mime : "image/jpeg",
        isPdfSource: Boolean(src && src.isPdf),
      };
    });

    const formattedText = formatPagesForTextarea(scannedPages);
    els.outputTextarea.value = formattedText;

    const totalPages = scannedPages.length;
    const wordCount = formattedText
      .replace(/^--- Page \d+.*?---$/gm, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;

    els.resultMeta.textContent = `${totalPages} page${totalPages === 1 ? "" : "s"} · ${wordCount} word${wordCount === 1 ? "" : "s"}`;

    if (clearQueueOnSuccess) {
      clearQueue();
    }

    if (warnings.length > 0) {
      showNotice(`Some pages reported issues: ${warnings.join(" | ")}`, "warning");
    }

    if (totalPages === 0) {
      setStatus("warning", "Done · no pages returned");
      showNotice("Scanning finished, but no pages were extracted from the input.", "warning");
    } else {
      setStatus("done", `Done · ${totalPages} page${totalPages === 1 ? "" : "s"}`);
    }
  } catch (err) {
    console.error("[PaperLens] OCR scan error:", err);
    const msg = err && err.message ? err.message : String(err);
    setStatus("error", truncateStatus(`Error: ${msg}`));
    showNotice(`Scan failed: ${msg}`, "error");
  } finally {
    isScanning = false;
    syncControls();
  }
}

function truncateStatus(text, max = 56) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatPagesForTextarea(pages) {
  if (pages.length === 0) return "";
  const multipleSources = new Set(pages.map((p) => p.sourceLabel)).size > 1;
  return pages
    .map((page, index) => {
      const header = multipleSources
        ? `--- Page ${index + 1} (${page.sourceLabel}) ---`
        : `--- Page ${index + 1} ---`;
      const body = (page.text || "").trim();
      return body ? `${header}\n${body}` : `${header}\n[No text detected]`;
    })
    .join("\n\n");
}

function formatAsMarkdown(textareaValue) {
  const converted = textareaValue.replace(
    /^--- Page (\d+)(?: \((.+)\))? ---$/gm,
    (_m, num, label) => (label ? `## Page ${num} (${label})` : `## Page ${num}`)
  );
  return `# PaperLens Scan\n\n${converted.trim()}\n`;
}

// --- Export utilities ---
function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyTextToClipboard() {
  const text = els.outputTextarea.value;
  if (!text.trim()) return;

  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    console.warn("[PaperLens] Clipboard API unavailable, falling back:", err);
    try {
      els.outputTextarea.focus();
      els.outputTextarea.select();
      const ok = document.execCommand("copy");
      if (!ok) throw new Error("Copy command was rejected by the browser.");
    } catch (fallbackErr) {
      console.error("[PaperLens] Copy failed:", fallbackErr);
      showNotice(`Could not copy text: ${fallbackErr.message || fallbackErr}`, "error");
      return;
    }
  }

  els.copyBtnLabel.textContent = "Copied!";
  clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    els.copyBtnLabel.textContent = "Copy Text";
  }, 1800);
}

function downloadTxt() {
  const text = els.outputTextarea.value;
  if (!text.trim()) return;
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  triggerDownload(blob, `paperlens-${timestampSlug()}.txt`);
}

function downloadMarkdown() {
  const text = els.outputTextarea.value;
  if (!text.trim()) return;
  const md = formatAsMarkdown(text);
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  triggerDownload(blob, `paperlens-${timestampSlug()}.md`);
}

// --- Searchable PDF generation via pdf-lib ---
function detectImageKind(bytes, fallbackMime = "") {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  const mime = fallbackMime.toLowerCase();
  if (mime === "image/png") return "png";
  if (mime === "image/jpeg" || mime === "image/jpg") return "jpg";
  return "other";
}

async function rasterizeToPngBytes(bytes, mime) {
  const blob = new Blob([bytes], { type: mime || "image/png" });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pngBlob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas PNG encoding failed."))),
      "image/png"
    );
  });
  return new Uint8Array(await pngBlob.arrayBuffer());
}

function sanitizeForWinAnsi(rawText, font) {
  let text = String(rawText || "");
  let mapped = "";
  for (const ch of text) {
    if (WIN_ANSI_REPLACEMENTS.has(ch)) {
      mapped += WIN_ANSI_REPLACEMENTS.get(ch);
    } else {
      mapped += ch;
    }
  }

  // Fast path: try encoding the whole string first
  try {
    font.encodeText(mapped);
    return mapped;
  } catch (_) {
    // Strip only non-WinAnsi characters so Latin runs remain searchable
    let safe = "";
    for (const ch of mapped) {
      try {
        font.encodeText(ch);
        safe += ch;
      } catch (_) {
        // Skip unsupported Unicode codepoint in StandardFonts.Helvetica layer
      }
    }
    return safe;
  }
}

async function downloadSearchablePdf() {
  if (scannedPages.length === 0 || isScanning) return;

  if (!window.PDFLib) {
    const msg =
      "pdf-lib failed to load from jsDelivr CDN. Check your internet connection and reload the page.";
    setStatus("error", "PDF library unavailable");
    showNotice(msg, "error");
    return;
  }

  const prevStatus = els.statusText.textContent;
  const prevState = els.statusPill.dataset.state || "done";
  els.downloadPdfBtn.disabled = true;
  setStatus("busy", "Building digital PDF…");

  let skippedItems = 0;

  try {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setCreator("PaperLens (LiteParse WASM + pdf-lib)");
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

    for (let p = 0; p < scannedPages.length; p++) {
      const page = scannedPages[p];
      const pageW = Number(page.width) > 0 ? Number(page.width) : 612;
      const pageH = Number(page.height) > 0 ? Number(page.height) : 792;
      const pdfPage = pdfDoc.addPage([pageW, pageH]);

      // Embed page screenshot PNG from LiteParse, falling back to original JPEG/PNG bytes
      let embeddedImage = null;
      if (page.screenshotBytes && page.screenshotBytes.length > 0) {
        try {
          embeddedImage = await pdfDoc.embedPng(page.screenshotBytes);
        } catch (err) {
          console.warn(`[PaperLens] Screenshot PNG embed failed on page ${p + 1}:`, err);
        }
      }

      if (!embeddedImage && page.fallbackBytes && page.fallbackBytes.length > 0) {
        const kind = detectImageKind(page.fallbackBytes, page.fallbackMime);
        try {
          if (kind === "jpg") {
            embeddedImage = await pdfDoc.embedJpg(page.fallbackBytes);
          } else if (kind === "png") {
            embeddedImage = await pdfDoc.embedPng(page.fallbackBytes);
          } else {
            const convertedPng = await rasterizeToPngBytes(page.fallbackBytes, page.fallbackMime);
            embeddedImage = await pdfDoc.embedPng(convertedPng);
          }
        } catch (err) {
          console.warn(`[PaperLens] Fallback image embed failed on page ${p + 1}:`, err);
        }
      }

      if (embeddedImage) {
        pdfPage.drawImage(embeddedImage, {
          x: 0,
          y: 0,
          width: pageW,
          height: pageH,
        });
      }

      // Overlay invisible selectable text layer from LiteParse textItems bounding boxes
      const items = Array.isArray(page.textItems) ? page.textItems : [];
      for (const item of items) {
        if (!item || typeof item.text !== "string" || !item.text.trim()) continue;

        const safeText = sanitizeForWinAnsi(item.text, font);
        if (!safeText.trim()) {
          skippedItems++;
          continue;
        }

        const rawSize = Number(item.fontSize) || Number(item.height) || 12;
        const fontSize = Math.min(48, Math.max(6, rawSize));
        const x = Number(item.x) || 0;
        const y = pageH - (Number(item.y) || 0) - fontSize;

        try {
          pdfPage.drawText(safeText, {
            x,
            y,
            size: fontSize,
            font,
            color: rgb(0, 0, 0),
            opacity: 0,
          });
        } catch (drawErr) {
          skippedItems++;
          console.warn("[PaperLens] Skipped PDF text item:", item.text, drawErr);
        }
      }
    }

    const pdfBytes = await pdfDoc.save();
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    triggerDownload(blob, `paperlens-${timestampSlug()}.pdf`);

    if (skippedItems > 0) {
      setStatus("done", "PDF downloaded");
      showNotice(
        `Digital PDF saved (${skippedItems} non-Latin text item${skippedItems === 1 ? "" : "s"} omitted from Helvetica overlay; full Unicode text is preserved in Copy Text, .txt, and .md).`,
        "warning"
      );
    } else {
      setStatus(prevState === "busy" ? "done" : prevState, prevStatus === "Building digital PDF…" ? "PDF downloaded" : prevStatus);
    }
  } catch (err) {
    console.error("[PaperLens] PDF generation failed:", err);
    setStatus("error", "PDF export failed");
    showNotice(`Could not build searchable PDF: ${err.message || err}`, "error");
  } finally {
    syncControls();
  }
}

// --- Event wiring ---
function bindEvents() {
  els.shutterBtn.addEventListener("click", captureFrame);

  const openFilePicker = () => {
    if (!isScanning) {
      els.fileInput.value = "";
      els.fileInput.click();
    }
  };
  const openCapturePicker = () => {
    if (!isScanning) {
      els.captureInput.value = "";
      els.captureInput.click();
    }
  };

  els.uploadBtn.addEventListener("click", openFilePicker);
  els.fallbackUploadBtn.addEventListener("click", openFilePicker);
  els.fallbackCaptureBtn.addEventListener("click", openCapturePicker);
  els.retryCameraBtn.addEventListener("click", startCamera);

  els.fileInput.addEventListener("change", (event) => {
    handleSelectedFiles(event.target.files, { fromCaptureInput: false });
  });
  els.captureInput.addEventListener("change", (event) => {
    handleSelectedFiles(event.target.files, { fromCaptureInput: true });
  });

  els.clearQueueBtn.addEventListener("click", clearQueue);
  els.scanQueueBtn.addEventListener("click", scanQueuedPages);
  els.scanDockBtn.addEventListener("click", scanQueuedPages);
  els.noticeDismissBtn.addEventListener("click", hideNotice);

  els.outputTextarea.addEventListener("input", syncControls);
  els.copyTextBtn.addEventListener("click", copyTextToClipboard);
  els.downloadTxtBtn.addEventListener("click", downloadTxt);
  els.downloadMdBtn.addEventListener("click", downloadMarkdown);
  els.downloadPdfBtn.addEventListener("click", downloadSearchablePdf);

  // Drag-and-drop onto viewfinder
  els.viewfinder.addEventListener("dragenter", (event) => {
    event.preventDefault();
    if (isScanning) return;
    dragDepth++;
    els.viewfinder.dataset.dragOver = "true";
    els.dropOverlay.hidden = false;
  });
  els.viewfinder.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!isScanning) {
      event.dataTransfer.dropEffect = "copy";
    }
  });
  els.viewfinder.addEventListener("dragleave", (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      delete els.viewfinder.dataset.dragOver;
      els.dropOverlay.hidden = true;
    }
  });
  els.viewfinder.addEventListener("drop", (event) => {
    event.preventDefault();
    dragDepth = 0;
    delete els.viewfinder.dataset.dragOver;
    els.dropOverlay.hidden = true;
    if (!isScanning && event.dataTransfer && event.dataTransfer.files) {
      handleSelectedFiles(event.dataTransfer.files, { fromCaptureInput: false });
    }
  });

  // Clean up object URLs and camera stream on unload
  window.addEventListener("pagehide", () => {
    stopCamera();
    for (const item of captureQueue) {
      URL.revokeObjectURL(item.url);
    }
    if (ocrWorker) {
      ocrWorker.terminate();
      ocrWorker = null;
    }
  });
}

// --- Boot ---
setupSwitchFallbacks();
bindEvents();
syncControls();
startCamera();

import init, { LiteParse, OcriaNano } from "./vendor/liteparse/liteparse_wasm.js";

let wasmInitialized = false;
let ocria = null;
let loadedProfile = null; // "latin-fast" | "full"

function postStatus(requestId, stage, message, extra = {}) {
  self.postMessage({
    type: "status",
    requestId,
    stage,
    message,
    ...extra,
  });
}

function serializeError(err) {
  if (err instanceof Error) {
    return {
      message: err.message || String(err),
      detail: err.stack || err.message || String(err),
    };
  }
  const message = typeof err === "string" ? err : String(err);
  return { message, detail: message };
}

async function ensureEngine(fastEnglish, requestId) {
  if (!wasmInitialized) {
    postStatus(requestId, "wasm", "Initializing WASM engine…");
    const wasmUrl = new URL("./vendor/liteparse/liteparse_wasm_bg.wasm", import.meta.url);
    await init({ module_or_path: wasmUrl });
    wasmInitialized = true;
  }

  const desiredProfile = fastEnglish ? "latin-fast" : "full";
  if (!ocria || loadedProfile !== desiredProfile) {
    if (ocria) {
      postStatus(requestId, "model", "Switching OCR model…");
      try {
        ocria.free();
      } catch (freeErr) {
        console.warn("[PaperLens worker] Failed to free previous OcriaNano:", freeErr);
      }
      ocria = null;
      loadedProfile = null;
    }

    if (fastEnglish) {
      postStatus(requestId, "model", "Downloading English OCR model (~7 MB)…");
      ocria = await OcriaNano.fromUrl({ scripts: ["latin"], layout: false });
    } else {
      postStatus(requestId, "model", "Downloading multilingual models (~55–60 MB)…");
      ocria = await OcriaNano.fromUrl();
    }
    loadedProfile = desiredProfile;
  }

  return ocria;
}

self.addEventListener("message", async (event) => {
  const data = event.data;
  if (!data || data.type !== "scan") {
    return;
  }

  const { requestId, fastEnglish, documents } = data;
  if (!Array.isArray(documents) || documents.length === 0) {
    self.postMessage({
      type: "error",
      requestId,
      message: "No documents provided to scan.",
      detail: "Empty documents array",
    });
    return;
  }

  try {
    const engine = await ensureEngine(Boolean(fastEnglish), requestId);
    const outPages = [];
    const warnings = [];
    const transferables = [];

    for (let i = 0; i < documents.length; i++) {
      const doc = documents[i];
      const docBytes = doc.bytes instanceof Uint8Array ? doc.bytes : new Uint8Array(doc.bytes);

      postStatus(
        requestId,
        "scanning",
        `Scanning document ${i + 1}/${documents.length}…`,
        { docIndex: i, docCount: documents.length }
      );

      let parser = null;
      try {
        parser = LiteParse.withOcriaNano(
          {
            ocrEnabled: true,
            outputFormat: "json",
            extractScreenshots: true,
            dpi: 150,
            quiet: true,
            onOcrPage(page) {
              postStatus(
                requestId,
                "scanning",
                `Scanning document ${i + 1}/${documents.length} · page ${page.pageNum}…`,
                { docIndex: i, docCount: documents.length }
              );
            },
          },
          engine
        );

        const result = await parser.parse(docBytes);

        if (Array.isArray(result.pageErrors) && result.pageErrors.length > 0) {
          for (const pe of result.pageErrors) {
            warnings.push(`${doc.label} (page ${pe.pageNum}): ${pe.message}`);
          }
        }

        const shotsByPage = new Map();
        if (Array.isArray(result.screenshots)) {
          for (const shot of result.screenshots) {
            shotsByPage.set(shot.pageNum, shot);
          }
        }

        const pages = Array.isArray(result.pages) ? result.pages : [];
        for (const page of pages) {
          const shot = shotsByPage.get(page.pageNum);
          let screenshotBytes = null;
          if (shot && shot.imageBytes && shot.imageBytes.length > 0) {
            screenshotBytes =
              shot.imageBytes instanceof Uint8Array
                ? shot.imageBytes.slice()
                : new Uint8Array(shot.imageBytes);
            transferables.push(screenshotBytes.buffer);
          }

          const textItems = Array.isArray(page.textItems)
            ? page.textItems.map((item) => ({
                text: item.text ?? "",
                x: Number(item.x) || 0,
                y: Number(item.y) || 0,
                width: Number(item.width) || 0,
                height: Number(item.height) || 0,
                fontSize: item.fontSize != null ? Number(item.fontSize) : null,
              }))
            : [];

          outPages.push({
            sourceIndex: i,
            sourceLabel: doc.label || `Document ${i + 1}`,
            sourcePageNum: page.pageNum || 1,
            width: Number(page.width) > 0 ? Number(page.width) : 612,
            height: Number(page.height) > 0 ? Number(page.height) : 792,
            text: typeof page.text === "string" ? page.text : "",
            textItems,
            screenshotBytes,
          });
        }
      } finally {
        if (parser) {
          try {
            parser.free();
          } catch (freeErr) {
            console.warn("[PaperLens worker] Failed to free LiteParse instance:", freeErr);
          }
        }
      }
    }

    self.postMessage(
      {
        type: "done",
        requestId,
        pages: outPages,
        warnings,
      },
      transferables
    );
  } catch (err) {
    const serialized = serializeError(err);
    console.error("[PaperLens worker] Scan failed:", err);
    self.postMessage({
      type: "error",
      requestId,
      message: serialized.message,
      detail: serialized.detail,
    });
  }
});

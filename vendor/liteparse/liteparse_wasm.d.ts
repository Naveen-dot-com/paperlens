/* tslint:disable */
/* eslint-disable */

export interface OcrEngine {
    /** `imageData` is a PNG-encoded render of the page, `width`/`height` its pixel dimensions. */
    recognize(imageData: Uint8Array, width: number, height: number, language: string): Promise<OcrResult[]>;
}

/** One ocria-nano recognizer: `rec_<script>.onnx`, `rec_<script>.charset.json` and the optional `rec_<script>.meta.json`. */
export interface OcriaNanoRecognizer {
    onnx: Uint8Array;
    charset: Uint8Array;
    meta?: Uint8Array;
}

/** The files of an ocria-nano model package as bytes (see `OcriaNano.load`). Recognizers left
 * out fall back to the Latin one; without `tablenet` the learned table / layout model is off.
 * `tablenet` is `tablenet.onnx` (with `tablenetAxial`, `tablenet_axial.bin`, when the package has
 * it) or, from older packages, `tablenet.bin`. */
export interface OcriaNanoModels {
    det: Uint8Array;
    detMeta?: Uint8Array;
    router: Uint8Array;
    recLatin: OcriaNanoRecognizer;
    recCjk?: OcriaNanoRecognizer;
    recRtl?: OcriaNanoRecognizer;
    recWorld?: OcriaNanoRecognizer;
    tablenet?: Uint8Array;
    tablenetAxial?: Uint8Array;
}

/** What `OcriaNano.fromUrl` downloads, and from where. */
export interface OcriaNanoFromUrlOptions {
    /** Where the model files are: `<baseUrl>/<file>`. Default: this release's files on Hugging Face. */
    baseUrl?: string;
    /** Recognizers to download; Latin is always included. Default: all of them. */
    scripts?: Array<"latin" | "cjk" | "rtl" | "world">;
    /** Download LayoutNet, the learned table / layout model (about 27 MB). Default: true. */
    layout?: boolean;
    /** Check every file's size and sha256 against the release pins. Default: true. */
    verify?: boolean;
}

export interface LiteParseInit extends LiteParseConfig {
    ocrEngine?: OcrEngine;
    /** Synchronous OCR preview; calls can arrive out of page order.
     * No final blocks, complexity, or markdown. A thrown error rejects parse().
     * Replace previews with the final result. Return values are ignored. */
    onOcrPage?: (page: ParsedPage) => void;
}


/**
 * A classified block plus where it sits on the page.
 *
 * `kind` discriminates the block and every field that doesn\'t apply to that
 * kind is omitted, so a heading serializes as `{kind, text, level, bbox}`.
 * Blocks appear in reading order, matching the page\'s markdown.
 */
export interface LayoutBlock {
    /**
     * One of `heading`, `paragraph`, `list_item`, `code`, `table`,
     * `merged_table`, `grid_fallback`, `rule`, `figure`.
     */
    kind: string;
    /**
     * Rendered text for the text-bearing kinds (`heading`, `paragraph`,
     * `list_item`). Table text lives in `header`/`rows`; code and grid text
     * in `lines`.
     */
    text?: string;
    /**
     * Heading level (1–6), or list nesting depth for `list_item`.
     */
    level?: number;
    /**
     * Whether the block\'s text is uniformly bold / italic. `paragraph` and
     * `list_item` only; omitted when false.
     */
    bold: boolean;
    italic: boolean;
    /**
     * `list_item`: whether the list is ordered, and the original marker as it
     * appeared on the page (`138.`, `iii)`, `•`).
     */
    ordered?: boolean;
    marker?: string;
    /**
     * Verbatim source lines for `code` and `grid_fallback`.
     */
    lines?: string[];
    /**
     * Best-effort language hint for `code`.
     */
    lang?: string;
    /**
     * `table`: the header row, when one was detected.
     */
    header?: LayoutCell[];
    /**
     * `table`: the body rows. `merged_table`: all rows (header rows lead,
     * counted by `headerRows`); rows are ragged — cells covered by a
     * neighbour\'s span are absent.
     */
    rows?: LayoutCell[][];
    /**
     * `merged_table`: how many leading rows of `rows` are header rows.
     */
    headerRows?: number;
    /**
     * `figure`: the image\'s page-scoped id and encoded format, matching the
     * `img_{id}.{format}` target the markdown renderer emits.
     */
    id?: string;
    format?: string;
    /**
     * Region of the page this block occupies, in the same top-left, 72-DPI
     * viewport space as `textItems`. Absent when the block has no page
     * geometry behind it.
     */
    bbox?: AnnotationRect;
    /**
     * Indices into the page\'s `textItems` of every item the block was read
     * from, sorted. For tables, the union of the cells\'. Empty for `figure`
     * and for a `rule` drawn as a stroke.
     */
    textItemIndices: number[];
}

/**
 * A page sub-region as the fraction cropped from each side (top-left origin,
 * each in `[0, 1]`).
 */
export interface CropBox {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
}

/**
 * A solid rectangle or line detected in a rendered page.
 */
export interface ScreenshotRect {
    x: number;
    y: number;
    width: number;
    height: number;
    /**
     * Fill color as ARGB hex string (e.g. \"ff1a2b3c\").
     */
    color: string;
    /**
     * True when the rect is thin enough to be a rule/divider line.
     */
    isLine: boolean;
}

/**
 * One batch of pages from a [`ParseSession`].
 */
export interface ParseBatch {
    /**
     * First source page in this batch, 1-indexed.
     */
    startPage: number;
    /**
     * Last source page in this batch, 1-indexed and inclusive.
     */
    endPage: number;
    /**
     * The pages in `startPage..=endPage`, as an ordinary parse result.
     */
    result: ParseResult;
}

/**
 * One page rendered to PNG, plus raster-derived signals.
 */
export interface ScreenshotResult {
    pageNum: number;
    width: number;
    height: number;
    /**
     * PNG-encoded image bytes.
     */
    imageBytes: number[];
    /**
     * True when every pixel has the same color (blank page after render).
     */
    isSolidFill: boolean;
    /**
     * Solid rectangles/lines detected in the raster (viewport coords).
     * Empty unless `detectScreenshotRects` is enabled.
     */
    rects: ScreenshotRect[];
}

/**
 * One page\'s orientation correction: `page` is 1-based, `angle` is the
 * clockwise degrees (0/90/180/270) the content appears rotated.
 */
export interface PageOrientationCorrection {
    page?: number;
    angle?: number;
}

/**
 * One raw packet from an XFA form document\'s `/XFA` array.
 */
export interface XfaPacket {
    index: number;
    name?: string;
    contentLength: number;
    /**
     * Packet content (usually XML), lossily decoded as UTF-8.
     */
    content?: string;
}

/**
 * One table cell: its rendered text and the region it occupied.
 *
 * `bbox` is absent for cells with no ink behind them — padding inserted to
 * square off a ragged grid, or halves of a merged run split at an estimated
 * position.
 */
export interface LayoutCell {
    text: string;
    bbox?: AnnotationRect;
    /**
     * Merge spans, present only when > 1. In a `merged_table`, a cell that a
     * neighbour\'s span covers is absent from its row (the HTML model). In a
     * `table`, the covered cell stays in its row as an empty cell without a
     * box, so each row keeps one cell per column.
     */
    colspan?: number;
    rowspan?: number;
    /**
     * Indices into the page\'s `textItems` of the items the cell was read
     * from, in reading order. Empty for padding cells.
     */
    textItemIndices: number[];
}

/**
 * Scalar value from a tagged-PDF structure element\'s `/A` dictionary.
 */
export type StructureAttributeValue = boolean | number | string;

export interface AnnotationRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface DocumentAnnotation {
    subtype: string;
    contents?: string;
    created?: string;
    modified?: string;
    title?: string;
    rect?: AnnotationRect;
    quadpointRects: AnnotationRect[];
    uri?: string;
}

export interface DocumentMetadata {
    creationDate?: string;
    modDate?: string;
    fileVersion?: number;
    isEncrypted?: boolean;
    securityHandlerRevision?: number;
    permissions?: number;
    eofSectionCount?: number;
    startxrefCount?: number;
    trailerIdPairDiffers?: boolean;
    rawFileSize?: number;
    xmp?: string;
    /**
     * True when the catalog\'s XMP stream exceeded the 64 KiB cap. WASM
     * builds never populate `xmp`, so this is always absent there.
     */
    xmpTruncated?: boolean;
    signatureCount?: number;
    signatureByteRangeReachesEof?: boolean;
}

export interface ExtractedImage {
    id: string;
    name: string;
    path: string | undefined;
    page: number;
    bbox: ImageRect;
    width: number;
    height: number;
    rotation: number;
    format: string;
    duplicateOf: string | undefined;
    /**
     * Raw image bytes, serialized as a JS `number[]`. Callers that want a
     * Uint8Array can wrap with `new Uint8Array(image.bytes)`.
     */
    bytes: number[];
}

export interface FormField {
    id: string;
    type: string;
    page: number;
    annotationIndex: number;
    widgetIndex: number;
    objectNumber: number | undefined;
    name: string | undefined;
    alternateName: string | undefined;
    value: string | undefined;
    exportValue: string | undefined;
    fieldFlags: number;
    controlCount: number | undefined;
    controlIndex: number | undefined;
    checked: boolean | undefined;
    rect: AnnotationRect | undefined;
    options: string[];
    selectedOptions: string[];
}

export interface ImageRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface LayoutComplexityStats {
    columnCount: number;
    ruledTableCount: number;
    ruledTableCoverage: number;
    textTableRunCount: number;
    figureCount: number;
    figureCoverage: number;
    isComplex: boolean;
    reasons: string[];
}

export interface LiteParseConfig {
    ocrLanguage?: string | undefined;
    ocrEnabled?: boolean | undefined;
    ocrServerUrl?: string | undefined;
    ocrServerHeaders?: Map<string, string> | undefined;
    tessdataPath?: string | undefined;
    maxPages?: number | undefined;
    targetPages?: string | undefined;
    /**
     * Skip page-level PDF extraction failures and report them in
     * `ParseResult.pageErrors`. Document-level failures remain fatal.
     */
    continueOnPageError?: boolean | undefined;
    /**
     * Render parsed pages to PNG and return them in
     * `ParseResult.screenshots`. Default false; PNG payloads can be large.
     */
    extractScreenshots?: boolean | undefined;
    /**
     * Scan rendered screenshots for solid rectangles/lines and attach
     * them to each screenshot result. Default false.
     */
    detectScreenshotRects?: boolean | undefined;
    dpi?: number | undefined;
    outputFormat?: "json" | "text" | "markdown" | "md";
    imageMode?: "off" | "none" | "placeholder" | "embed";
    extractImages?: boolean | undefined;
    extractLinks?: boolean | undefined;
    /**
     * Keep running headers/footers in markdown output instead of stripping
     * repeated page-band lines and page chrome. Default false.
     */
    keepHeadersFooters?: boolean | undefined;
    /**
     * Keep text hidden by rectangular clips (e.g. overflow from a
     * fixed-height table cell) instead of dropping it. Default false.
     */
    keepClippedText?: boolean | undefined;
    /**
     * Fold native typographic quotes and dashes to ASCII. Default true.
     */
    normalizePunctuation?: boolean | undefined;
    extractAnnotations?: boolean | undefined;
    extractFormFields?: boolean | undefined;
    extractStructureTree?: boolean | undefined;
    /**
     * Extract raw XFA packets (name + XML content) into
     * `ParseResult.xfaPackets`. Default false.
     */
    extractXfaPackets?: boolean | undefined;
    /**
     * Collect document provenance metadata into `ParseResult.docMeta`.
     * Default false: it streams the whole source file once.
     */
    extractDocumentMetadata?: boolean | undefined;
    /**
     * Emit each page\'s `contentBounds` (union bbox of top-level content
     * objects, viewport coords). Default false.
     */
    extractContentBounds?: boolean | undefined;
    ocrFailureFatal?: boolean | undefined;
    ocrHedgeDelaysMs?: number[] | undefined;
    preserveVerySmallText?: boolean | undefined;
    password?: string | undefined;
    quiet?: boolean | undefined;
    /**
     * Maximum number of concurrent `ocrEngine.recognize` calls. Each call
     * also keeps one rendered page raster in memory. Default 1.
     */
    numWorkers?: number | undefined;
    emitWordBoxes?: boolean | undefined;
    /**
     * Restrict output to a page sub-region. Each field is the fraction of the
     * page cropped from that side; a text item survives only if it lies
     * entirely inside the remaining rectangle. Unset keeps the whole page.
     */
    cropBox?: CropBox | undefined;
    /**
     * Drop diagonal text (rotation >2° off the nearest right angle). Default
     * false. Use to exclude rotated watermarks/stamps from the output.
     */
    skipDiagonalText?: boolean | undefined;
    /**
     * Per-page orientation corrections from an upstream orientation
     * classifier. Each entry names a 1-based page and the clockwise angle
     * (0/90/180/270) by which its content appears rotated; LiteParse
     * counter-rotates that page before extraction so text, reading order,
     * page size and OCR rasters come out upright. Applied on top of the PDF\'s
     * own /Rotate. Unlisted or out-of-range pages are left unchanged.
     */
    pageOrientationCorrections?: PageOrientationCorrection[] | undefined;
    /**
     * Compute per-page complexity signals during parse and attach them to each
     * page as `ParsedPage.complexity` (the same signals `isComplex` returns).
     * Default false; enabling it runs an extra vector-text detection pass.
     */
    includeComplexity?: boolean | undefined;
    /**
     * Expose page-scoped vector shapes and merged H/V line segments.
     */
    extractVectorGraphics?: boolean | undefined;
    /**
     * Include rich PDF text metadata on text items (font metrics/weight,
     * buggy state, MCID, fill/stroke colors, raw char codes, generated
     * trailing-space state). Default false.
     */
    extractTextMetadata?: boolean | undefined;
    /**
     * Draw AcroForm field appearances into OCR rasters (runs document
     * open/JS actions). Default false.
     */
    renderFormFields?: boolean | undefined;
    /**
     * Attach the markdown classifier\'s block decomposition to each page as
     * `ParsedPage.blocks`. Default false.
     */
    extractBlocks?: boolean | undefined;
}

export interface OcrResult {
    text: string;
    bbox: [number, number, number, number];
    confidence: number;
    polygon?: [[number, number], [number, number], [number, number], [number, number]] | undefined;
}

export interface PageComplexityStats {
    pageNumber: number;
    textLength: number;
    textCoverage: number;
    hasSubstantialImages: boolean;
    /**
     * Number of counted raster images — inline figures only; full-page
     * backgrounds are excluded (see `fullPageImage`).
     */
    imageBlockCount: number;
    /**
     * Summed image-bbox area over page area, clamped to 1. Counts inline
     * figures only: a full-page scan raster contributes 0 here — check
     * `fullPageImage` for that.
     */
    imageCoverage: number;
    /**
     * Largest single counted image\'s area over page area, clamped to 1. Same
     * exclusion as `imageCoverage`: a full-page raster contributes 0.
     */
    largestImageCoverage: number;
    /**
     * A single raster covering ≥90% of the page is present. Such full-page
     * backgrounds are excluded from `imageCoverage`/`largestImageCoverage`
     * (they\'re not inline figures), so this flag is the only signal that
     * distinguishes a scan from a genuinely blank page — both otherwise
     * report no text and no counted images.
     */
    fullPageImage: boolean;
    uncoveredVectorArea: number | undefined;
    isGarbled: boolean;
    pageArea: number;
    needsOcr: boolean;
    reasons: string[];
    layout: LayoutComplexityStats | undefined;
}

export interface PageError {
    pageNum: number;
    message: string;
}

export interface ParseResult {
    /**
     * Total source-document pages before target/max-page filtering.
     */
    totalPages: number;
    pages: ParsedPage[];
    text: string;
    images: ExtractedImage[];
    /**
     * Page screenshots encoded as PNG. Empty unless `extractScreenshots`
     * is enabled.
     */
    screenshots: ScreenshotResult[];
    imageErrorCount: number;
    pageErrors: PageError[];
    formType?: number;
    /**
     * The document\'s `/Info` `Creator` entry, when present.
     */
    creator?: string;
    /**
     * The document\'s `/Info` `Producer` entry, when present.
     */
    producer?: string;
    /**
     * Document-level provenance metadata; present only when
     * `extractDocumentMetadata` is enabled and the input was a real PDF.
     */
    docMeta?: DocumentMetadata;
    /**
     * Raw XFA packets; present only when `extractXfaPackets` is enabled.
     */
    xfaPackets?: XfaPacket[];
}

export interface ParsedPage {
    pageNum: number;
    /**
     * The document\'s `/PageLabels` label for this page (\"iv\", \"A-1\"), absent
     * when the PDF defines none. This is what a reader displays for the page
     * and is not always its position; fall back to `page_num` when absent.
     */
    pageLabel?: string;
    width: number;
    height: number;
    /**
     * Union bbox of the page\'s top-level content objects in viewport
     * coords (visible content extent). Absent for empty pages.
     */
    contentBounds?: VectorRect;
    text: string;
    markdown: string;
    textItems: TextItem[];
    complexity?: PageComplexityStats;
    vectorGraphics?: VectorGraphics;
    annotations?: DocumentAnnotation[];
    formFields?: FormField[];
    structureTree?: StructureTree;
    /**
     * Classified layout blocks in reading order; present only when
     * `extractBlocks` is enabled.
     */
    blocks?: LayoutBlock[];
}

export interface SearchOptions {
    phrase?: string;
    caseSensitive?: boolean;
}

export interface SearchTextItem {
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
    fontName?: string | undefined;
    fontSize?: number | undefined;
    confidence?: number | undefined;
}

export interface StructureTree {
    roots: StructureTreeElement[];
}

export interface StructureTreeElement {
    type: string;
    id?: string;
    actualText?: string;
    altText?: string;
    title?: string;
    attributes: Map<string, StructureAttributeValue>;
    markedContentIds: number[];
    children: StructureTreeElement[];
    annotations: DocumentAnnotation[];
}

export interface TextItem {
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
    fontName?: string;
    fontSize?: number;
    confidence?: number;
    /**
     * Rotation in degrees (viewport space).
     */
    rotation: number;
    fontHeight?: number;
    fontAscent?: number;
    fontDescent?: number;
    fontWeight?: number;
    textWidth?: number;
    fontIsBuggy?: boolean;
    mcid?: number;
    fillColor?: string;
    strokeColor?: string;
    charCodes?: number[];
    trailingSpaceGenerated?: boolean;
    /**
     * Per-word sub-boxes for attribution. Omitted when empty (the default —
     * only populated when parsing with `emitWordBoxes: true`).
     */
    words?: WordBox[];
}

export interface VectorGraphics {
    shapes: VectorShape[];
    lines: VectorLine[];
}

export interface VectorLine {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    stroke: boolean;
    strokeWidth: number | undefined;
    strokeColor: string | undefined;
    fill: boolean;
    fillColor: string | undefined;
}

export interface VectorRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface VectorShape {
    bbox: VectorRect;
    stroke: boolean;
    strokeColor: string | undefined;
    fill: boolean;
    fillColor: string | undefined;
    hasCurve: boolean;
}

export interface WordBox {
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
    confidence?: number;
}


/**
 * Chroma subsampling format
 */
export enum ChromaSampling {
    /**
     * Both vertically and horizontally subsampled.
     */
    Cs420 = 0,
    /**
     * Horizontally subsampled.
     */
    Cs422 = 1,
    /**
     * Not subsampled.
     */
    Cs444 = 2,
    /**
     * Monochrome.
     */
    Cs400 = 3,
}

export class LiteParse {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Determine per-page complexity for the given PDF bytes. Returns
     * `Promise<PageComplexityStats[]>` — a cheap pre-OCR check with per-page
     * signals and a `needsOcr` verdict.
     */
    isComplex(data: Uint8Array): Promise<PageComplexityStats[]>;
    /**
     * Construct a new parser. `config` is a JS object (all fields optional).
     * If `config.ocrEngine` is present, it is wired up as the OCR backend.
     */
    constructor(config: LiteParseInit);
    /**
     * Open PDF bytes for bounded-memory batch parsing. Returns
     * `Promise<ParseSession>`.
     *
     * Yields `batchSize` pages at a time (default 25), which bounds both the
     * Rust-side result and the JS objects built from it — the wasm heap has a
     * hard ceiling, so a large document parsed whole can exhaust it.
     *
     * Cross-page passes (repeated header/footer removal, image deduplication)
     * see only the pages in their own batch, so output can differ from a
     * whole-document `parse()`.
     */
    openBatchSession(data: Uint8Array, batch_size?: number | null): Promise<ParseSession>;
    /**
     * Parse PDF bytes, or an image's (PNG, JPEG, TIFF, WebP, BMP, GIF, SVG), which is read as a
     * one-page document. Returns `Promise<ParseResult>`.
     */
    parse(data: Uint8Array): Promise<ParseResult>;
    /**
     * A parser that OCRs with ocria-nano (and runs LayoutNet when `ocria` has it). `config`
     * is as for the constructor; an `ocrEngine` in it is ignored.
     */
    static withOcriaNano(config: LiteParseInit, ocria: OcriaNano): LiteParse;
    /**
     * Return the resolved config (camelCase JS object).
     */
    readonly config: LiteParseConfig;
}

/**
 * ocria-nano, LiteParse's own OCR models (and optionally LayoutNet, its learned table / layout
 * model), loaded from bytes. Loading prepares every model, so load once and share the handle
 * across parsers ([`LiteParse::with_ocria_nano`]).
 */
export class OcriaNano {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Download the ocria-nano model files (see `OcriaNanoFromUrlOptions`) with the global
     * `fetch`, check them against this release's pinned sizes and sha256, and load them.
     */
    static fromUrl(options?: OcriaNanoFromUrlOptions): Promise<OcriaNano>;
    /**
     * Prepare the models in `models` (see `OcriaNanoModels`).
     */
    static load(models: OcriaNanoModels): OcriaNano;
    /**
     * Whether LayoutNet (`tablenet`) was loaded.
     */
    readonly hasLayoutModel: boolean;
}

/**
 * A document opened once and parsed in bounded page batches.
 *
 * Created by `LiteParse.openBatchSession()`. Call `nextBatch()` until it
 * returns `undefined`, then `free()` the session to release its wasm-side
 * memory promptly (wasm-bindgen objects are not garbage collected).
 */
export class ParseSession {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Parse and return the next batch, or `undefined` once every page within
     * `maxPages` has been yielded.
     *
     * Batches are parsed one at a time: await each call before making the
     * next (a concurrent call throws wasm-bindgen's recursive-borrow error).
     */
    nextBatch(): Promise<ParseBatch | undefined>;
    /**
     * Total pages in the source document, before `maxPages` or batching.
     */
    readonly totalPages: number;
}

export function __wasm_start(): void;

/**
 * Search text items for phrase matches, returning merged items with combined bounding boxes.
 */
export function searchItems(items: SearchTextItem[], options: SearchOptions): TextItem[];

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_liteparse_free: (a: number, b: number) => void;
    readonly __wbg_ocrianano_free: (a: number, b: number) => void;
    readonly __wbg_parsesession_free: (a: number, b: number) => void;
    readonly liteparse_config: (a: number) => any;
    readonly liteparse_isComplex: (a: number, b: number, c: number) => any;
    readonly liteparse_new: (a: any) => [number, number, number];
    readonly liteparse_openBatchSession: (a: number, b: number, c: number, d: number) => any;
    readonly liteparse_parse: (a: number, b: number, c: number) => any;
    readonly liteparse_withOcriaNano: (a: any, b: number) => [number, number, number];
    readonly ocrianano_fromUrl: (a: number) => any;
    readonly ocrianano_hasLayoutModel: (a: number) => number;
    readonly ocrianano_load: (a: any) => [number, number, number];
    readonly parsesession_nextBatch: (a: number) => any;
    readonly parsesession_totalPages: (a: number) => number;
    readonly searchItems: (a: number, b: number, c: any) => [number, number];
    readonly __wasm_start: () => void;
    readonly getpid: () => number;
    readonly pthread_mutex_destroy: (a: number) => number;
    readonly pthread_mutex_init: (a: number, b: number) => number;
    readonly pthread_mutex_lock: (a: number) => number;
    readonly pthread_mutex_unlock: (a: number) => number;
    readonly wasm_bindgen__convert__closures_____invoke__h1756cbc8a36b40d5: (a: number, b: number, c: any) => [number, number];
    readonly wasm_bindgen__convert__closures_____invoke__h1655e67004fe63d3: (a: number, b: number, c: any, d: any) => void;
    readonly __wbindgen_export: WebAssembly.Table;
    readonly __wbindgen_malloc_command_export: (a: number, b: number) => number;
    readonly __wbindgen_realloc_command_export: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free_command_export: (a: number, b: number, c: number) => void;
    readonly __externref_table_alloc_command_export: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_destroy_closure_command_export: (a: number, b: number) => void;
    readonly __externref_drop_slice_command_export: (a: number, b: number) => void;
    readonly __externref_table_dealloc_command_export: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

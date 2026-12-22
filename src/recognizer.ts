// Runs inside a hidden chrome-extension:// iframe on the Meet page. Loading MediaPipe
// here, rather than in the page, keeps its WASM and model loads under the extension's
// CSP instead of Meet's (which allows neither).
import { FaceDetector, FilesetResolver, GestureRecognizer, ImageSegmenter } from "@mediapipe/tasks-vision";
import { boundingBox, classifyFrame, GestureEngine, middleFingerBoxes } from "./gestures.ts";
import { BRIDGE_TAG, type Box, type FromRecognizer, type HandObservation, type PersonMask, type Scene, type ToRecognizer } from "./types.ts";

const asset = (path: string) => chrome.runtime.getURL(path);

// MediaPipe's WASM writes its routine log lines (glog style, "W1215 12:00:00.000 ...",
// and "INFO: ...") at error and warning level. Chrome lists those on the extension's
// Errors page as if something broke, so send them to debug instead. Anything else,
// including our own failures, still goes through.
const MEDIAPIPE_LOG = /^(INFO:|[IWE]\d{4} \d\d:\d\d:\d\d)/;
for (const level of ["error", "warn", "info", "log"] as const) {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    if (typeof args[0] === "string" && MEDIAPIPE_LOG.test(args[0])) console.debug(...args);
    else original(...args);
  };
}

let gestures: GestureRecognizer | null = null;
let faces: FaceDetector | null = null;
let fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
let delegate: "GPU" | "CPU" = "GPU";
/** Loaded the first time blur is used. */
let segmenter: ImageSegmenter | null = null;
let segmenterLoading: Promise<void> | null = null;
const engine = new GestureEngine();
let lastTimestamp = 0;

async function load(delegate: "GPU" | "CPU") {
  fileset = await FilesetResolver.forVisionTasks(asset("wasm"));
  const g = await GestureRecognizer.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset("models/gesture_recognizer.task"), delegate },
    runningMode: "VIDEO",
    numHands: 2,
    // The defaults (0.5) often lost the second hand of a two-hand gesture,
    // especially the back of a hand. The gesture rules filter what counts.
    minHandDetectionConfidence: 0.35,
    minHandPresenceConfidence: 0.35,
    minTrackingConfidence: 0.35,
  });
  const f = await FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset("models/blaze_face_short_range.tflite"), delegate },
    runningMode: "VIDEO",
  });
  return { g, f };
}

async function init(): Promise<void> {
  try {
    ({ g: gestures, f: faces } = await load("GPU"));
  } catch (err) {
    console.warn("[meet-gestures] GPU delegate failed, falling back to CPU", err);
    delegate = "CPU";
    ({ g: gestures, f: faces } = await load("CPU"));
  }
}

function loadSegmenter(): void {
  if (segmenterLoading || !fileset) return;
  segmenterLoading = ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset("models/selfie_segmenter_landscape.tflite"), delegate },
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  }).then(
    (s) => void (segmenter = s),
    (err) => console.error("[meet-gestures] segmenter failed to load", err),
  );
}

/** Person confidence as 0-255, with a steeper edge than the model's soft falloff. */
function segment(image: ImageData, now: number): PersonMask | undefined {
  if (!segmenter) {
    loadSegmenter();
    return undefined;
  }
  let mask: PersonMask | undefined;
  segmenter.segmentForVideo(image, now, (result) => {
    const masks = result.confidenceMasks;
    // One mask (person) for this model; take the last if it ever reports background too.
    const conf = masks?.[masks.length - 1]?.getAsFloat32Array();
    if (!conf) return;
    const out = new Uint8Array(conf.length);
    for (let i = 0; i < conf.length; i++) out[i] = Math.max(0, Math.min(255, ((conf[i]! - 0.3) / 0.4) * 255));
    mask = { width: image.width, height: image.height, buffer: out.buffer };
  });
  return mask;
}

const NO_SCENE: Scene = { face: null, eyes: [], hands: [], middleFingers: [] };

function recognize(msg: ToRecognizer): FromRecognizer {
  if (!gestures || !faces) return { type: "frame-done", gesture: null, scene: NO_SCENE };

  const image = new ImageData(new Uint8ClampedArray(msg.buffer), msg.width, msg.height);
  // Every task requires strictly increasing timestamps.
  const now = Math.max(performance.now(), lastTimestamp + 1);
  lastTimestamp = now;
  const mask = msg.segment ? segment(image, now) : undefined;
  if (!msg.gestures) return { type: "frame-done", gesture: null, scene: NO_SCENE, mask };

  const g = gestures.recognizeForVideo(image, now);
  const hands: HandObservation[] = g.landmarks.map((landmarks, i) => {
    const top = g.gestures[i]?.[0];
    return {
      gesture: top?.categoryName ?? "None",
      score: top?.score ?? 0,
      landmarks: landmarks.map(({ x, y }) => ({ x, y })),
    };
  });

  let face: Box | null = null;
  const detection = faces.detectForVideo(image, now).detections[0];
  const box = detection?.boundingBox;
  // BlazeFace keypoints: right eye, left eye, nose tip, mouth center, right ear, left ear.
  const kp = (detection?.keypoints ?? []).map(({ x, y }) => ({ x, y }));
  const eyes = kp.slice(0, 2);
  const features = { nose: kp[2], mouth: kp[3] };
  if (box) {
    face = {
      minX: box.originX / msg.width,
      minY: box.originY / msg.height,
      maxX: (box.originX + box.width) / msg.width,
      maxY: (box.originY + box.height) / msg.height,
    };
  }

  const result = engine.process({ hands, face, eyes, features, time: now });
  return {
    type: "frame-done",
    gesture: result.gesture,
    mask,
    ...(__MG_DEBUG__ && { debug: describeHands(g.gestures, hands, result.face, classifyFrame(hands, result.face, result.features)) }),
    // Positions for effects that follow you.
    scene: {
      face: result.face,
      eyes: result.eyes,
      hands: hands.map((h) => boundingBox(h.landmarks)),
      middleFingers: middleFingerBoxes(hands),
    },
  };
}

/**
 * e.g. "Thumb_Up .9 (None .1) @[1.4,0.5 h0.9] | ... -> thumbsUp". The @[x,y h] part
 * is the hand's center and height in face units: x 0..1 spans the face box's width,
 * y 0..1 its height, h is hand height / face height.
 */
function describeHands(
  perHand: { categoryName: string; score: number }[][],
  hands: HandObservation[],
  face: Box | null,
  label: string | null,
): string {
  const fmt = (c?: { categoryName: string; score: number }) => (c ? `${c.categoryName} ${c.score.toFixed(1).replace(/^0/, "")}` : "");
  const where = (h?: HandObservation) => {
    if (!h || !face) return "";
    const b = boundingBox(h.landmarks);
    const fw = face.maxX - face.minX, fh = face.maxY - face.minY;
    const x = ((b.minX + b.maxX) / 2 - face.minX) / fw, y = ((b.minY + b.maxY) / 2 - face.minY) / fh;
    return ` @[${x.toFixed(1)},${y.toFixed(1)} h${((b.maxY - b.minY) / fh).toFixed(1)}]`;
  };
  const out = perHand.map((cats, i) => `${fmt(cats[0])}${cats[1] ? ` (${fmt(cats[1])})` : ""}${where(hands[i])}`);
  return `${out.join(" | ") || "no hands"}${face ? "" : " (no face)"} -> ${label ?? "-"}`;
}

function attach(port: MessagePort): void {
  const send = (m: FromRecognizer) => port.postMessage(m);
  port.onmessage = (e: MessageEvent<ToRecognizer>) => {
    if (e.data?.type !== "frame") return;
    try {
      const reply = recognize(e.data);
      port.postMessage(reply, reply.type === "frame-done" && reply.mask ? [reply.mask.buffer] : []);
    } catch (err) {
      console.error("[meet-gestures] recognition failed", err);
      send({ type: "frame-done", gesture: null, scene: NO_SCENE });
    }
  };
  init().then(
    () => send({ type: "ready" }),
    (err) => send({ type: "error", message: String(err) }),
  );
}

// The isolated content script hands us one end of a MessageChannel; the page's
// main-world script holds the other end and sends frames over it.
window.addEventListener("message", function onPort(e: MessageEvent) {
  if (e.source !== window.parent || e.data?.[BRIDGE_TAG] !== true || e.data.type !== "port") return;
  const port = e.ports[0];
  if (!port) return;
  window.removeEventListener("message", onPort);
  attach(port);
});

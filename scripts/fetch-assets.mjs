// Downloads the MediaPipe models and copies the WASM runtime into static/.
// Manifest V3 forbids remotely hosted code, so everything ships in the package.
import { mkdir, copyFile, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmSrc = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const wasmDst = join(root, "static/wasm");
const modelDst = join(root, "static/models");

const MODELS = {
  "gesture_recognizer.task":
    "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
  "blaze_face_short_range.tflite":
    "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
  // Person segmentation for background blur; the landscape variant suits 16:9 video.
  "selfie_segmenter_landscape.tflite":
    "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite",
};

const exists = (p) => access(p).then(() => true, () => false);

await mkdir(wasmDst, { recursive: true });
await mkdir(modelDst, { recursive: true });

for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  await copyFile(join(wasmSrc, f), join(wasmDst, f));
}
console.log("copied wasm runtime");

for (const [name, url] of Object.entries(MODELS)) {
  const dst = join(modelDst, name);
  if (await exists(dst)) {
    console.log(`have ${name}`);
    continue;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await writeFile(dst, Buffer.from(await res.arrayBuffer()));
  console.log(`downloaded ${name}`);
}

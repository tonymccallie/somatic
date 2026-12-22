// Main-world content script: runs in Meet's own JS context at document_start, before
// Meet's scripts, so it can wrap getUserMedia. Each camera track Meet asks for is
// replaced by a generated track: frames pass through untouched unless an effect is
// running, and a downscaled copy goes to the recognizer about 10 times a second.
import { casualBindings } from "./catalog.ts";
import { BackgroundBlur } from "./effects/blur.ts";
import { createEffect, EffectsLayer, isEffect } from "./effects/index.ts";
import { PLATFORM, sendReaction, setMicrophone } from "./platform.ts";
import { keepPillOnHuddle, trackSlackPopups } from "./slack-actions.ts";
import {
  BRIDGE_TAG,
  type BridgeMessage,
  type FromRecognizer,
  type GestureId,
  type ActiveSettings,
  type ToRecognizer,
} from "./types.ts";

const SAMPLE_WIDTH = 320;
const SAMPLE_INTERVAL_MS = 100;
/** With background blur on, the mask needs fresher frames than gestures do. */
const BLUR_SAMPLE_INTERVAL_MS = 50;
/** If the recognizer never answers a frame, stop waiting after this long. */
const IN_FLIGHT_TIMEOUT_MS = 2000;

const log = (...args: unknown[]) => console.debug("[meet-gestures]", ...args);

// Slack shows a huddle's controls in a window it opens; keep hold of it to reach them.
if (PLATFORM === "slack") {
  trackSlackPopups();
  keepPillOnHuddle();
}

let settings: ActiveSettings = { enabled: true, gestures: casualBindings(), blur: false };
let port: MessagePort | null = null;
let recognizerReady = false;
let inFlightSince: number | null = null;
let lastSample = 0;
let lastDebug = "";
/** Whether this page has opened the camera (the recognizer loads only then). */
let cameraSeen = false;
const effects = new EffectsLayer();
const blur = new BackgroundBlur();

// ---- Bridge to the isolated content script ----

function toIsolated(msg: BridgeMessage): void {
  window.postMessage(msg, location.origin);
}

window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window || e.data?.[BRIDGE_TAG] !== true) return;
  const msg = e.data as BridgeMessage;
  switch (msg.type) {
    case "isolated-hello":
      toIsolated({ [BRIDGE_TAG]: true, type: "main-hello" });
      if (cameraSeen) toIsolated({ [BRIDGE_TAG]: true, type: "camera" });
      break;
    case "settings":
      settings = msg.settings;
      break;
    case "port":
      if (e.ports[0]) attachRecognizer(e.ports[0]);
      break;
    case "simulate":
      void onGesture(msg.gesture);
      break;
  }
});
toIsolated({ [BRIDGE_TAG]: true, type: "main-hello" });

function attachRecognizer(p: MessagePort): void {
  // A new port means a new recognizer frame (Meet removed the old one).
  port?.close();
  port = p;
  recognizerReady = false;
  inFlightSince = null;
  port.onmessage = (e: MessageEvent<FromRecognizer>) => {
    const msg = e.data;
    if (msg.type === "ready") {
      recognizerReady = true;
      log("recognizer ready");
    } else if (msg.type === "error") {
      console.error("[meet-gestures] recognizer failed to load:", msg.message);
    } else if (msg.type === "frame-done") {
      inFlightSince = null;
      effects.setScene(msg.scene);
      if (msg.mask) blur.setMask(new Uint8Array(msg.mask.buffer), msg.mask.width, msg.mask.height);
      if (msg.debug && msg.debug !== lastDebug) log((lastDebug = msg.debug));
      if (msg.gesture) void onGesture(msg.gesture);
    }
  };
}

// ---- Gesture actions ----

function anyGestureEnabled(): boolean {
  return settings.enabled && Object.values(settings.gestures).some((b) => b.action !== "off");
}

async function onGesture(g: GestureId): Promise<void> {
  const { action, emoji } = settings.gestures[g];
  if (!settings.enabled || action === "off") return;
  log("gesture", g, "->", action);
  toIsolated({ [BRIDGE_TAG]: true, type: "fired", gesture: g });

  if (isEffect(action)) {
    effects.add(createEffect(action, emoji));
  } else if (action === "reaction") {
    // Not every emoji is a reaction in this app; draw it into the video instead.
    if ((await sendReaction(emoji)) === "unavailable") effects.add(createEffect("burst", emoji));
  } else if (action === "mute" || action === "unmute") {
    const r = setMicrophone(action === "mute");
    if (r === "unavailable") log("microphone button not found");
  }
}

// ---- Frame sampling ----

const sampleCanvas = new OffscreenCanvas(SAMPLE_WIDTH, 240);
const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true })!;

function maybeSample(frame: VideoFrame): void {
  const now = performance.now();
  const gestures = anyGestureEnabled();
  if (!port || !recognizerReady || !(gestures || settings.blur)) return;
  if (inFlightSince !== null && now - inFlightSince < IN_FLIGHT_TIMEOUT_MS) return;
  if (now - lastSample < (settings.blur ? BLUR_SAMPLE_INTERVAL_MS : SAMPLE_INTERVAL_MS)) return;
  lastSample = now;

  const width = SAMPLE_WIDTH;
  const height = Math.round((SAMPLE_WIDTH * frame.displayHeight) / frame.displayWidth);
  if (sampleCanvas.height !== height) sampleCanvas.height = height;
  sampleCtx.drawImage(frame, 0, 0, width, height);
  const { data } = sampleCtx.getImageData(0, 0, width, height);
  const msg: ToRecognizer = { type: "frame", width, height, buffer: data.buffer as ArrayBuffer, gestures, segment: settings.blur };
  inFlightSince = now;
  port.postMessage(msg, [msg.buffer]);
}

// ---- Drawing effects ----

/**
 * Draws a frame, with the background blurred and/or the running effects over it;
 * returns a new frame and closes the input.
 */
function makeDrawer(): (frame: VideoFrame, opts: { blur: boolean; effects: boolean }) => VideoFrame {
  let canvas: OffscreenCanvas | null = null;
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  return (frame, opts) => {
    const w = frame.displayWidth;
    const h = frame.displayHeight;
    if (!canvas || canvas.width !== w || canvas.height !== h) {
      canvas = new OffscreenCanvas(w, h);
      ctx = canvas.getContext("2d")!;
    }
    if (opts.blur) blur.draw(ctx!, frame, w, h);
    else ctx!.drawImage(frame, 0, 0, w, h);
    if (opts.effects) effects.draw(ctx!, w, h);
    const out = new VideoFrame(canvas, { timestamp: frame.timestamp, duration: frame.duration ?? undefined });
    frame.close();
    return out;
  };
}

// ---- Meet's background effects ----

// Meet's blur, backgrounds and filters are their own insertable-streams pipeline: it
// reads the camera track (ours, below), processes frames in a worker, and writes them
// into a MediaStreamTrackGenerator created in this page. Effects drawn into the camera
// track would be blurred along with the background, so while that pipeline is running,
// they are drawn into its output instead, as frames reach its generator.

const NativeGenerator = MediaStreamTrackGenerator;
/** When a frame last went through Meet's effects pipeline. */
let lastPipelineFrame = -Infinity;
const meetPipelineRunning = () => performance.now() - lastPipelineFrame < 500;

function drawIntoGenerator(gen: MediaStreamTrackGenerator<VideoFrame>): void {
  const writer = gen.writable.getWriter();
  const draw = makeDrawer();
  const writable = new WritableStream<VideoFrame>({
    async write(frame) {
      lastPipelineFrame = performance.now();
      let out = frame;
      if (effects.active) {
        try {
          out = draw(frame, { blur: false, effects: true });
        } catch (err) {
          console.warn("[meet-gestures] drawing over Meet's effects failed", err);
        }
      }
      await writer.write(out);
    },
    close: () => writer.close(),
    abort: (reason) => writer.abort(reason),
  });
  Object.defineProperty(gen, "writable", { value: writable });
}

if (typeof NativeGenerator === "function") {
  (window as any).MediaStreamTrackGenerator = new Proxy(NativeGenerator, {
    construct(target, args, newTarget) {
      const gen = Reflect.construct(target, args, newTarget) as MediaStreamTrackGenerator<VideoFrame>;
      try {
        if (gen.kind === "video") drawIntoGenerator(gen);
      } catch (err) {
        console.warn("[meet-gestures] could not hook a video generator", err);
      }
      return gen;
    },
  });
}

// ---- Track wrapping ----

function wrapVideoTrack(source: MediaStreamTrack): MediaStreamTrack {
  const processor = new MediaStreamTrackProcessor({ track: source });
  const generator = new NativeGenerator({ kind: "video" });
  const draw = makeDrawer();

  const transform = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      try {
        maybeSample(frame);
      } catch (err) {
        console.warn("[meet-gestures] sampling failed", err);
      }
      // Our blur goes on the camera image. With the app's own effects pipeline running,
      // our effects are drawn after it (above) instead of here.
      const opts = { blur: settings.blur && blur.ready, effects: effects.active && !meetPipelineRunning() };
      controller.enqueue(opts.blur || opts.effects ? draw(frame, opts) : frame);
    },
  });
  processor.readable
    .pipeThrough(transform)
    .pipeTo(generator.writable)
    .catch((err) => log("pipeline ended", err));

  // Meet treats this as its camera track, so answer questions about the camera
  // with the real camera's answers, and release the camera when Meet is done.
  const track = generator as MediaStreamTrack;
  const stopGenerator = track.stop.bind(track);
  Object.defineProperty(track, "label", { get: () => source.label });
  track.getSettings = () => source.getSettings();
  track.getCapabilities = () => source.getCapabilities();
  track.getConstraints = () => source.getConstraints();
  track.applyConstraints = (c) => source.applyConstraints(c);
  track.stop = () => {
    stopGenerator();
    source.stop();
  };
  return track;
}

const mediaDevices = navigator.mediaDevices;
if (mediaDevices && "MediaStreamTrackProcessor" in window && "MediaStreamTrackGenerator" in window) {
  const getUserMedia = mediaDevices.getUserMedia.bind(mediaDevices);
  mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
    const stream = await getUserMedia(constraints);
    if (!constraints?.video) return stream;
    try {
      const wrapped = new MediaStream(stream.getTracks().map((t) => (t.kind === "video" ? wrapVideoTrack(t) : t)));
      if (!cameraSeen && wrapped.getVideoTracks().length) {
        cameraSeen = true;
        toIsolated({ [BRIDGE_TAG]: true, type: "camera" });
      }
      return wrapped;
    } catch (err) {
      console.warn("[meet-gestures] could not wrap camera; continuing without gestures", err);
      return stream;
    }
  };
  log("camera hook installed");
} else {
  console.warn("[meet-gestures] this browser lacks insertable streams; gestures disabled");
}

export type GestureId =
  | "thumbsUp"
  | "doubleThumbsUp"
  | "thumbsDown"
  | "peace"
  | "doublePeace"
  | "rock"
  | "pointUp"
  | "heart"
  | "jazzHands"
  | "facepalm"
  | "shush"
  | "earCup"
  | "cry"
  | "middleFinger"
  | "doubleMiddleFinger"
  | "crossed"
  | "doubleCrossed"
  | "fist";

export type EffectId =
  | "balloons"
  | "confetti"
  | "fireworks"
  | "hearts"
  | "rainCloud"
  | "lasers"
  | "spotlight"
  | "sparkles"
  | "codeRain"
  | "mathEquations"
  | "disco"
  | "snow"
  | "bubbles"
  | "glitch"
  | "zoomPunch"
  | "thoughtBubble"
  | "thisIsFine"
  | "vignettePulse"
  | "burst"
  | "emojiRain"
  | "tears"
  | "censor"
  | "technicalDifficulties";

/** What a gesture does: an in-video effect, a Meet action, or nothing. */
export type ActionId = EffectId | "reaction" | "mute" | "unmute" | "off";

export interface GestureBinding {
  action: ActionId;
  /** Used by actions that take an emoji: reaction, burst, emojiRain. */
  emoji: string;
}

export type Bindings = Record<GestureId, GestureBinding>;

/** A named set of gesture bindings, e.g. "Work" or "Casual". */
export interface Preset {
  id: string;
  name: string;
  gestures: Bindings;
}

/** Everything the user has configured (synced across their browsers). */
export interface Settings {
  enabled: boolean;
  presets: Preset[];
  /** Used by any meeting without a preset of its own. */
  defaultPreset: string;
  /** Blur the background ourselves, so effects stay sharp on top (unlike the apps' own blur in Zoom). */
  blur: boolean;
}

/** Meeting code (e.g. "abc-defg-hij") → preset id. Kept per device. */
export type MeetingPresets = Record<string, string>;

/** What the page needs right now: on/off and the active preset's bindings. */
export interface ActiveSettings {
  enabled: boolean;
  gestures: Bindings;
  blur: boolean;
}

/** Normalized (0..1) axis-aligned box. */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Point {
  x: number;
  y: number;
}

/** One detected hand, as reduced from MediaPipe's output. */
export interface HandObservation {
  /** MediaPipe canned gesture name, e.g. "Thumb_Up", "Open_Palm", "Victory", "None". */
  gesture: string;
  score: number;
  /** 21 normalized landmarks (MediaPipe hand topology). */
  landmarks: Point[];
}

export interface FaceFeatures {
  nose?: Point;
  mouth?: Point;
}

export interface FrameObservation {
  hands: HandObservation[];
  /** Face box seen in this frame, if any. */
  face: Box | null;
  /** The face detector's eye keypoints for this frame, if it saw a face. */
  eyes?: Point[];
  /** Nose tip and mouth center keypoints, if it saw a face. */
  features?: FaceFeatures;
  /** Milliseconds, monotonic. */
  time: number;
}

/** Where things are in the frame, for effects that follow you. Normalized coordinates. */
export interface Scene {
  face: Box | null;
  /** Both eyes, when known. */
  eyes: Point[];
  hands: Box[];
  /** Hands currently showing a middle finger, so they can be censored. */
  middleFingers: Box[];
}

// Messages over the MessagePort between the page (main world) and the recognizer iframe.
export type ToRecognizer = {
  type: "frame";
  width: number;
  height: number;
  buffer: ArrayBuffer;
  /** Look for gestures in this frame. */
  gestures: boolean;
  /** Return a person mask for background blur. */
  segment: boolean;
};

/** Person confidence per pixel, 0-255, at the sampled frame's size. */
export interface PersonMask {
  width: number;
  height: number;
  buffer: ArrayBuffer;
}

export type FromRecognizer =
  | { type: "ready" }
  | { type: "error"; message: string }
  | { type: "frame-done"; gesture: GestureId | null; scene: Scene; mask?: PersonMask; debug?: string };

// window.postMessage envelope between the isolated and main-world content scripts.
export const BRIDGE_TAG = "__meetGestures";
export type BridgeMessage =
  | { [BRIDGE_TAG]: true; type: "isolated-hello" }
  | { [BRIDGE_TAG]: true; type: "main-hello" }
  | { [BRIDGE_TAG]: true; type: "port" }
  /** The page opened the camera, so gestures are needed here: load the recognizer. */
  | { [BRIDGE_TAG]: true; type: "camera" }
  | { [BRIDGE_TAG]: true; type: "settings"; settings: ActiveSettings }
  /** A gesture just fired; the in-meeting control shows it. */
  | { [BRIDGE_TAG]: true; type: "fired"; gesture: GestureId }
  /** Fires a gesture as if it had been seen; for trying effects from the console. */
  | { [BRIDGE_TAG]: true; type: "simulate"; gesture: GestureId };

// Turns per-frame MediaPipe observations into discrete gesture events.
// Pure logic, no browser APIs, so it can be unit tested in Node.
import type { FaceFeatures, Box, FrameObservation, GestureId, HandObservation, Point } from "./types.ts";

// MediaPipe hand landmark indices.
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const INDEX_PIP = 6;
const INDEX_TIP = 8;
const MIDDLE_MCP = 9;
const MIDDLE_PIP = 10;
const MIDDLE_TIP = 12;
const RING_PIP = 14;
const RING_TIP = 16;
const PINKY_PIP = 18;
const PINKY_TIP = 20;

// MediaPipe's canned-gesture scores for a clear gesture sit around 0.55-0.75.
const MIN_SCORE = 0.55;
/** In a two-hand gesture, the second hand may be less certain than the first. */
const PARTNER_SCORE = 0.4;
/** Fraction of the face box a hand must cover to count as a facepalm. */
const FACEPALM_COVERAGE = 0.35;
/**
 * Smallest hand, in face heights, that counts for gestures made away from the face.
 * A real hand at about the face's distance is face-sized; MediaPipe also finds small
 * phantom hands in the background (one read as a thumbs up at 0.3 face heights).
 */
const MIN_HAND_FACE_RATIO = 0.45;
/** How long a face box stays valid after the face was last seen (a hand over the face hides it). */
const FACE_MEMORY_MS = 3000;

export function boundingBox(points: Point[]): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function area(b: Box): number {
  return Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY);
}

function intersection(a: Box, b: Box): number {
  return area({
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  });
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Remembers the last face, since covering your face hides it from the detector. */
export class FaceMemory {
  private box: Box | null = null;
  private eyes: Point[] = [];
  private features: FaceFeatures = {};
  private seenAt = -Infinity;

  update(
    face: Box | null,
    time: number,
    eyes: Point[] = [],
    features: FaceFeatures = {},
  ): { box: Box | null; eyes: Point[]; features: FaceFeatures } {
    if (face) {
      this.box = face;
      this.eyes = eyes;
      this.features = features;
      this.seenAt = time;
    }
    const fresh = time - this.seenAt <= FACE_MEMORY_MS;
    return { box: fresh ? this.box : null, eyes: fresh ? this.eyes : [], features: fresh ? this.features : {} };
  }
}

/** A hand plus the derived facts the rules below need. */
interface Hand {
  raw: HandObservation;
  lm: Point[];
  box: Box;
  /** Hand height in normalized units, used to scale distance thresholds. */
  size: number;
  coversFace: boolean;
}

function describe(h: HandObservation, face: Box | null): Hand {
  const box = boundingBox(h.landmarks);
  let coversFace = false;
  if (face && area(face) > 0) coversFace = intersection(box, face) / area(face) >= FACEPALM_COVERAGE;
  return { raw: h, lm: h.landmarks, box, size: Math.max(box.maxY - box.minY, box.maxX - box.minX), coversFace };
}

function is(h: Hand, gesture: string): boolean {
  return h.raw.gesture === gesture && h.raw.score >= MIN_SCORE;
}

/** A finger counts as extended when its tip is clearly farther from the wrist than its middle joint. */
function extended(h: Hand, tip: number, pip: number): boolean {
  const w = h.lm[WRIST], t = h.lm[tip], p = h.lm[pip];
  return !!(w && t && p) && dist(t, w) > dist(p, w) * 1.15;
}

function onlyIndexExtended(h: Hand): boolean {
  return (
    extended(h, INDEX_TIP, INDEX_PIP) &&
    !extended(h, MIDDLE_TIP, MIDDLE_PIP) &&
    !extended(h, RING_TIP, RING_PIP) &&
    !extended(h, PINKY_TIP, PINKY_PIP)
  );
}

function fingersUp(h: Hand): boolean {
  const w = h.lm[WRIST], t = h.lm[MIDDLE_TIP];
  // Image y grows downward.
  return !!(w && t) && w.y - t.y > 0.5 * (h.box.maxY - h.box.minY);
}

function isMiddleFinger(h: Hand): boolean {
  return (
    extended(h, MIDDLE_TIP, MIDDLE_PIP) &&
    !extended(h, INDEX_TIP, INDEX_PIP) &&
    !extended(h, RING_TIP, RING_PIP) &&
    !extended(h, PINKY_TIP, PINKY_PIP)
  );
}

/**
 * Index and middle fingers up and crossed: their tips have swapped sides compared
 * with their knuckles. Measured along the knuckle line, so a tilted hand still works.
 */
function isCrossed(h: Hand): boolean {
  const i = h.lm[INDEX_TIP], m = h.lm[MIDDLE_TIP], ik = h.lm[INDEX_MCP], mk = h.lm[MIDDLE_MCP];
  if (!i || !m || !ik || !mk) return false;
  if (!extended(h, INDEX_TIP, INDEX_PIP) || !extended(h, MIDDLE_TIP, MIDDLE_PIP)) return false;
  if (extended(h, RING_TIP, RING_PIP) || extended(h, PINKY_TIP, PINKY_PIP)) return false;
  const axis = { x: mk.x - ik.x, y: mk.y - ik.y };
  const tips = (i.x - m.x) * axis.x + (i.y - m.y) * axis.y;
  // Uncrossed, the index tip sits on the index side (negative along the axis).
  return tips > 0 && dist(i, m) < 0.35 * h.size;
}

/** Boxes of the hands showing a middle finger (for censoring them). */
export function middleFingerBoxes(observed: HandObservation[]): Box[] {
  return observed.map((o) => describe(o, null)).filter(isMiddleFinger).map((h) => h.box);
}

/** Index finger up with its tip over the mouth: lower half of the face box, roughly centered. */
function isShush(h: Hand, face: Box | null, features: FaceFeatures): boolean {
  if (!face) return false;
  const tip = h.lm[INDEX_TIP], mcp = h.lm[INDEX_MCP];
  if (!tip || !mcp || !(is(h, "Pointing_Up") || onlyIndexExtended(h))) return false;
  // The finger stands upright against the lips. Scratching your nose or rubbing
  // your chin usually comes in at an angle.
  const dx = Math.abs(tip.x - mcp.x), dy = mcp.y - tip.y;
  if (dy <= 0 || dx > dy * 0.6) return false;
  const fw = face.maxX - face.minX, fh = face.maxY - face.minY;
  const inFace =
    tip.x > face.minX + fw * 0.2 &&
    tip.x < face.maxX - fw * 0.2 &&
    tip.y < face.maxY + fh * 0.15;
  if (!inFace) return false;
  // At the mouth, not the nose: below the nose and nearer the mouth, when the
  // face detector gave us those points; otherwise the lower third of the face.
  const { nose, mouth } = features;
  if (nose && mouth) return tip.y > nose.y && dist(tip, mouth) < dist(tip, nose);
  return tip.y > face.minY + fh * 0.62;
}

/**
 * A hand cupped beside the ear: right next to the face (not over it), at ear
 * height, fingers pointing up, about face-sized. A raised hand sits higher and
 * farther out; a chin or cheek rest sits lower.
 */
function isEarCup(h: Hand, face: Box | null): boolean {
  if (!face || h.coversFace || (h.raw.gesture !== "Open_Palm" && h.raw.gesture !== "None")) return false;
  const fw = face.maxX - face.minX, fh = face.maxY - face.minY;
  const cx = (h.box.minX + h.box.maxX) / 2, cy = (h.box.minY + h.box.maxY) / 2;
  let gap: number;
  if (cx < face.minX) gap = face.minX - h.box.maxX;
  else if (cx > face.maxX) gap = h.box.minX - face.maxX;
  else return false;
  const height = h.box.maxY - h.box.minY;
  const w = h.lm[WRIST], tip = h.lm[MIDDLE_TIP];
  return (
    gap < 0.35 * fw &&
    cy > face.minY + 0.1 * fh &&
    cy < face.maxY &&
    height > 0.5 * fh &&
    height < 1.6 * fh &&
    !!(w && tip) && w.y - tip.y > 0.2 * height
  );
}

/**
 * Both fists under the eyes, boo-hoo style: two closed hands over the face,
 * one each side of its center, from eye to cheek height.
 */
function isCrying(a: Hand, b: Hand, face: Box | null): boolean {
  if (!face) return false;
  const fw = face.maxX - face.minX, fh = face.maxY - face.minY;
  const midX = (face.minX + face.maxX) / 2;
  const closed = (h: Hand) => h.raw.gesture === "Closed_Fist" || h.raw.gesture === "None";
  const atEye = (h: Hand) => {
    const cx = (h.box.minX + h.box.maxX) / 2, cy = (h.box.minY + h.box.maxY) / 2;
    // Measured live: fists sat at the face box's left and right edges (x -0.1..1.1
    // in face widths), 0.8-1.5 face heights down while rubbing, 0.5-0.8 tall.
    return (
      cx > face.minX - 0.35 * fw && cx < face.maxX + 0.35 * fw &&
      cy > face.minY + 0.2 * fh && cy < face.minY + 1.6 * fh &&
      // Fist-sized, not a whole flat hand.
      h.box.maxY - h.box.minY < 0.95 * fh
    );
  };
  const ca = (a.box.minX + a.box.maxX) / 2, cb = (b.box.minX + b.box.maxX) / 2;
  const opposite = (ca - midX) * (cb - midX) < 0;
  return closed(a) && closed(b) && atEye(a) && atEye(b) && opposite;
}

/** Whether at least `n` hands are within about a face-width of the face. */
function nearFace(hands: Hand[], face: Box | null, n: number): boolean {
  if (!face) return false;
  const fw = face.maxX - face.minX, fh = face.maxY - face.minY;
  return hands.filter((h) => {
    const cx = (h.box.minX + h.box.maxX) / 2, cy = (h.box.minY + h.box.maxY) / 2;
    return cx > face.minX - fw && cx < face.maxX + fw && cy > face.minY - 0.5 * fh && cy < face.maxY + 0.6 * fh;
  }).length >= n;
}

/** Whether a hand is large enough, next to the face, to be a real hand (true with no face to compare). */
function bigEnough(h: Hand, face: Box | null): boolean {
  if (!face) return true;
  return h.size >= MIN_HAND_FACE_RATIO * (face.maxY - face.minY);
}

/** Two hands making a heart: index tips touching above, thumb tips touching below. */
function isHeart(a: Hand, b: Hand): boolean {
  const ai = a.lm[INDEX_TIP], bi = b.lm[INDEX_TIP], at = a.lm[THUMB_TIP], bt = b.lm[THUMB_TIP];
  if (!ai || !bi || !at || !bt) return false;
  const near = 0.35 * Math.max(a.size, b.size);
  const indexTop = (ai.y + bi.y) / 2, thumbBottom = (at.y + bt.y) / 2;
  return dist(ai, bi) < near && dist(at, bt) < near && thumbBottom - indexTop > 0.3 * Math.max(a.size, b.size);
}

/**
 * Classifies a single frame. Returns the strongest gesture present, or null.
 * `face` should be the remembered face box (see FaceMemory), not just this frame's.
 */
export function classifyFrame(observed: HandObservation[], face: Box | null, features: FaceFeatures = {}): GestureId | null {
  const hands = observed.map((h) => describe(h, face));

  // Censoring should win over anything else in the frame.
  const flips = hands.filter(isMiddleFinger).length;
  if (flips >= 2) return "doubleMiddleFinger";
  if (flips === 1) return "middleFinger";
  // Gestures made at the face come first: they'd otherwise read as other gestures.
  if (hands.some((h) => isShush(h, face, features))) return "shush";
  if (hands.length >= 2 && isHeart(hands[0]!, hands[1]!)) return "heart";
  if (hands.length >= 2 && isCrying(hands[0]!, hands[1]!, face)) return "cry";
  if (hands.some((h) => h.coversFace && (h.raw.gesture === "Open_Palm" || h.raw.gesture === "None"))) {
    return "facepalm";
  }

  const free = hands.filter((h) => !h.coversFace && bigEnough(h, face));
  const count = (g: string) => free.filter((h) => is(h, g)).length;
  /** Both hands make `g`: one confidently, the other at least plausibly. */
  const pair = (g: string) =>
    count(g) >= 1 && free.filter((h) => h.raw.gesture === g && h.raw.score >= PARTNER_SCORE).length >= 2;

  // Crossed fingers can read as a peace sign, so check them first.
  const crossed = free.filter(isCrossed).length;
  if (crossed >= 2) return "doubleCrossed";
  if (crossed === 1) return "crossed";

  if (pair("Victory")) return "doublePeace";
  if (pair("Thumb_Up")) return "doubleThumbsUp";
  if (free.filter((h) => is(h, "Open_Palm") && fingersUp(h)).length >= 2) return "jazzHands";
  // Two hands at the face is never an ear cup (crying rubs both eyes, for one).
  if (free.filter((h) => isEarCup(h, face)).length === 1 && !nearFace(hands, face, 2)) return "earCup";

  if (count("Victory") === 1) return "peace";
  if (count("Thumb_Up") === 1) return "thumbsUp";
  if (count("Thumb_Down") >= 1) return "thumbsDown";
  if (count("ILoveYou") >= 1) return "rock";
  if (count("Pointing_Up") >= 1) return "pointUp";
  if (count("Closed_Fist") >= 1) return "fist";
  return null;
}

export interface StabilizerOptions {
  /** How long a gesture must be held before it fires, per gesture. */
  holdMs: Record<GestureId, number>;
  /** Minimum frames agreeing, so one slow frame can't satisfy the hold time alone. */
  minFrames: number;
  /** A fired gesture must be absent this long before it can fire again. */
  releaseMs: number;
  /** Minimum time between two firings of the same gesture. */
  cooldownMs: number;
  /** Per-gesture cooldown overrides. */
  cooldownOverrides?: Partial<Record<GestureId, number>>;
}

export const DEFAULT_STABILIZER: StabilizerOptions = {
  holdMs: {
    // One-hand versions wait longer than their two-hand versions, so raising
    // both hands one after the other gives the second hand time to arrive.
    thumbsUp: 700,
    doubleThumbsUp: 450,
    peace: 700,
    doublePeace: 450,
    thumbsDown: 500,
    rock: 500,
    pointUp: 600,
    heart: 500,
    jazzHands: 500,
    facepalm: 500,
    shush: 600,
    // Unmutes by default: make it deliberate.
    earCup: 1000,
    cry: 600,
    // Censoring should kick in as fast as the frame count allows.
    middleFinger: 0,
    doubleMiddleFinger: 0,
    crossed: 700,
    doubleCrossed: 450,
    fist: 1500,
  },
  minFrames: 3,
  releaseMs: 400,
  cooldownMs: 3000,
  // A finger raised again right away must be censored again.
  cooldownOverrides: { middleFinger: 0 },
};

/** Two-hand gestures and their one-hand versions. */
const PAIRS: Partial<Record<GestureId, GestureId>> = {
  thumbsUp: "doubleThumbsUp",
  peace: "doublePeace",
  crossed: "doubleCrossed",
  middleFinger: "doubleMiddleFinger",
};
const SINGLE_OF = Object.fromEntries(Object.entries(PAIRS).map(([one, two]) => [two, one])) as Partial<Record<GestureId, GestureId>>;

/** Debounces per-frame labels into one event per deliberate gesture. */
export class Stabilizer {
  private candidate: GestureId | null = null;
  private candidateSince = 0;
  private candidateFrames = 0;
  private latched: GestureId | null = null;
  private latchedSeenAt = 0;
  private lastFired = new Map<GestureId, number>();
  private readonly opts: StabilizerOptions;

  constructor(opts: StabilizerOptions = DEFAULT_STABILIZER) {
    this.opts = opts;
  }

  push(label: GestureId | null, time: number): GestureId | null {
    if (this.latched) {
      if (label === this.latched) this.latchedSeenAt = time;
      else if (time - this.latchedSeenAt >= this.opts.releaseMs) this.latched = null;
    }

    // A second hand often flickers in and out of detection. While holding a
    // two-hand gesture, a frame with one hand doesn't restart the hold, and
    // seeing the second hand upgrades a one-hand hold in progress.
    if (label && this.candidate && SINGLE_OF[this.candidate] === label) {
      label = this.candidate;
    } else if (label && this.candidate && PAIRS[this.candidate] === label) {
      this.candidate = label;
    }

    if (label !== this.candidate) {
      this.candidate = label;
      this.candidateSince = time;
      this.candidateFrames = 1;
    } else {
      this.candidateFrames++;
    }

    const c = this.candidate;
    if (!c || c === this.latched) return null;
    if (this.candidateFrames < this.opts.minFrames) return null;
    if (time - this.candidateSince < this.opts.holdMs[c]) return null;
    const cooldown = this.opts.cooldownOverrides?.[c] ?? this.opts.cooldownMs;
    if (time - (this.lastFired.get(c) ?? -Infinity) < cooldown) return null;

    this.latched = c;
    this.latchedSeenAt = time;
    this.lastFired.set(c, time);
    return c;
  }
}

/** Full per-frame pipeline: remembered face, classification, debouncing. */
export class GestureEngine {
  private faces = new FaceMemory();
  private stabilizer: Stabilizer;

  constructor(opts?: StabilizerOptions) {
    this.stabilizer = new Stabilizer(opts);
  }

  process(frame: FrameObservation): { gesture: GestureId | null; face: Box | null; eyes: Point[]; features: FaceFeatures } {
    const { box: face, eyes, features } = this.faces.update(frame.face, frame.time, frame.eyes, frame.features);
    return { gesture: this.stabilizer.push(classifyFrame(frame.hands, face, features), frame.time), face, eyes, features };
  }
}

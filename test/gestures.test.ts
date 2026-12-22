import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyFrame, GestureEngine, middleFingerBoxes, Stabilizer } from "../src/gestures.ts";
import type { Box, GestureId, HandObservation, Point } from "../src/types.ts";

type Pose = "open" | "index" | "fist";

/**
 * A fake upright hand filling `box`: wrist at the bottom, fingers toward the top.
 * Landmarks follow MediaPipe's layout (0 wrist, 1-4 thumb, then 4 per finger: MCP, PIP, DIP, tip).
 */
function hand(gesture: string, box: Box, pose: Pose = "open", score = 0.9): HandObservation {
  const w = box.maxX - box.minX, h = box.maxY - box.minY;
  const at = (fx: number, fy: number): Point => ({ x: box.minX + w * fx, y: box.maxY - h * fy });
  const lm: Point[] = [at(0.5, 0)];
  // Thumb, off to the side.
  lm.push(at(0.3, 0.15), at(0.15, 0.3), at(0.05, 0.4), at(0, 0.5));
  const fingerX = [0.35, 0.5, 0.65, 0.8];
  fingerX.forEach((fx, i) => {
    const out = pose === "open" || (pose === "index" && i === 0);
    lm.push(at(fx, 0.5), at(fx, 0.68)); // MCP, PIP
    // Extended fingers reach the top; curled ones fold back toward the palm.
    lm.push(out ? at(fx, 0.84) : at(fx, 0.6), out ? at(fx, 1) : at(fx, 0.52));
  });
  return { gesture, score, landmarks: lm };
}

/** Moves a hand's landmark `i` to `p`. */
function withPoint(h: HandObservation, i: number, p: Point): HandObservation {
  const landmarks = h.landmarks.slice();
  landmarks[i] = p;
  return { ...h, landmarks };
}

const FACE: Box = { minX: 0.4, minY: 0.2, maxX: 0.6, maxY: 0.5 };
const OVER_FACE: Box = { minX: 0.38, minY: 0.18, maxX: 0.62, maxY: 0.48 };
const LEFT_OF_HEAD: Box = { minX: 0.1, minY: 0.1, maxX: 0.25, maxY: 0.35 };
const RIGHT_OF_HEAD: Box = { minX: 0.75, minY: 0.1, maxX: 0.9, maxY: 0.35 };
const LOW: Box = { minX: 0.1, minY: 0.7, maxX: 0.25, maxY: 0.95 };
/** Below the chin, so only the raised index fingertip reaches the mouth. */
const AT_CHIN: Box = { minX: 0.45, minY: 0.4, maxX: 0.55, maxY: 0.62 };

test("open hand over the face is a facepalm", () => {
  assert.equal(classifyFrame([hand("Open_Palm", OVER_FACE)], FACE), "facepalm");
  assert.equal(classifyFrame([hand("None", OVER_FACE)], FACE), "facepalm");
});

test("index finger to the nose is not a shush", () => {
  const nose = { x: 0.5, y: 0.36 }, mouth = { x: 0.5, y: 0.42 };
  // Fingertip on the nose tip, finger upright.
  const atNose: Box = { minX: 0.45, minY: 0.36, maxX: 0.55, maxY: 0.58 };
  assert.notEqual(classifyFrame([hand("Pointing_Up", atNose, "index")], FACE, { nose, mouth }), "shush");
  // And with no keypoints, the box alone still rules it out (middle of the face).
  assert.notEqual(classifyFrame([hand("Pointing_Up", atNose, "index")], FACE), "shush");
  // Finger angled in from the side, tip at the mouth: a scratch, not a shush.
  const angled = withPoint(hand("Pointing_Up", AT_CHIN, "index"), 8, { x: 0.43, y: 0.42 });
  const tilted = withPoint(angled, 5, { x: 0.56, y: 0.52 });
  assert.notEqual(classifyFrame([tilted], FACE, { nose, mouth }), "shush");
  // Upright at the mouth is still a shush.
  assert.equal(classifyFrame([hand("Pointing_Up", AT_CHIN, "index")], FACE, { nose, mouth }), "shush");
});

test("index finger at the lips is a shush, even when MediaPipe can't name it", () => {
  assert.equal(classifyFrame([hand("Pointing_Up", AT_CHIN, "index")], FACE), "shush");
  assert.equal(classifyFrame([hand("None", AT_CHIN, "index")], FACE), "shush");
});

test("pointing up away from the face is point up", () => {
  assert.equal(classifyFrame([hand("Pointing_Up", LEFT_OF_HEAD, "index")], FACE), "pointUp");
});

test("one open palm is nothing; two upright open palms are jazz hands", () => {
  assert.equal(classifyFrame([hand("Open_Palm", LEFT_OF_HEAD)], FACE), null);
  assert.equal(
    classifyFrame([hand("Open_Palm", LEFT_OF_HEAD), hand("Open_Palm", RIGHT_OF_HEAD)], FACE),
    "jazzHands",
  );
});

test("a hand cupped beside the ear, at ear height", () => {
  // FACE spans x 0.4-0.6, y 0.2-0.5. A face-height hand just left of it.
  const byEar: Box = { minX: 0.27, minY: 0.18, maxX: 0.39, maxY: 0.48 };
  assert.equal(classifyFrame([hand("None", byEar)], FACE), "earCup");
  assert.equal(classifyFrame([hand("Open_Palm", byEar)], FACE), "earCup");
  // Raised high above the head (a hand raise), or out at the frame edge: no.
  assert.equal(classifyFrame([hand("Open_Palm", { minX: 0.27, minY: -0.1, maxX: 0.39, maxY: 0.18 })], FACE), null);
  assert.equal(classifyFrame([hand("Open_Palm", { minX: 0.05, minY: 0.18, maxX: 0.17, maxY: 0.48 })], FACE), null);
  // Lower, at the jaw and below (resting your head on your hand): no.
  assert.equal(classifyFrame([hand("None", { minX: 0.27, minY: 0.42, maxX: 0.39, maxY: 0.72 })], FACE), null);
});

test("crying, at the positions measured live, and never an ear cup", () => {
  // FACE: x 0.4-0.6 (fw 0.2), y 0.2-0.5 (fh 0.3). Live: fists at x≈0.05 and 1.05
  // face widths, y≈0.85 face heights, 0.5-0.7 face heights tall.
  const at = (fx: number, fy: number, fhgt: number): Box => {
    const cx = 0.4 + fx * 0.2, cy = 0.2 + fy * 0.3, hh = fhgt * 0.3;
    return { minX: cx - 0.04, minY: cy - hh / 2, maxX: cx + 0.04, maxY: cy + hh / 2 };
  };
  for (const y of [0.8, 0.9, 1.4]) {
    const hands = [hand("None", at(0.05, y, 0.5), "fist"), hand("None", at(1.05, y, 0.7), "fist")];
    assert.equal(classifyFrame(hands, FACE), "cry", `y=${y}`);
  }
});

test("two hands at the face never count as an ear cup", () => {
  const byEar: Box = { minX: 0.27, minY: 0.18, maxX: 0.39, maxY: 0.48 };
  const other: Box = { minX: 0.62, minY: 0.18, maxX: 0.74, maxY: 0.48 };
  assert.notEqual(classifyFrame([hand("None", byEar), hand("Open_Palm", other, "open", 0.3)], FACE), "earCup");
});

test("fists under both eyes is crying, not a facepalm", () => {
  // FACE spans x 0.4-0.6, y 0.2-0.5: fists at the cheeks either side of center.
  const left = hand("Closed_Fist", { minX: 0.41, minY: 0.3, maxX: 0.49, maxY: 0.42 }, "fist");
  const right = hand("None", { minX: 0.51, minY: 0.3, maxX: 0.59, maxY: 0.42 }, "fist");
  assert.equal(classifyFrame([left, right], FACE), "cry");
  // Both fists on the same side, or down at the chin: not crying.
  const sameSide = hand("Closed_Fist", { minX: 0.4, minY: 0.3, maxX: 0.47, maxY: 0.42 }, "fist");
  assert.notEqual(classifyFrame([left, sameSide], FACE), "cry");
  // Well under the chin (past the 1.6 face heights crying reaches while rubbing).
  const low = hand("Closed_Fist", { minX: 0.51, minY: 0.66, maxX: 0.59, maxY: 0.78 }, "fist");
  assert.notEqual(classifyFrame([left, low], FACE), "cry");
});

test("middle finger: only the middle finger extended", () => {
  // Start from a fist and extend just the middle finger (landmarks 9-12).
  const f = hand("None", LOW, "fist");
  const box = LOW, w = box.maxX - box.minX, hgt = box.maxY - box.minY;
  const at = (fx: number, fy: number) => ({ x: box.minX + w * fx, y: box.maxY - hgt * fy });
  let flip = withPoint(withPoint(f, 11, at(0.5, 0.84)), 12, at(0.5, 1));
  assert.equal(classifyFrame([flip], FACE), "middleFinger");
  assert.equal(middleFingerBoxes([flip]).length, 1);
  // Both hands.
  const other = { ...flip, landmarks: flip.landmarks.map((p) => ({ x: p.x + 0.6, y: p.y })) };
  assert.equal(classifyFrame([flip, other], FACE), "doubleMiddleFinger");
  // Index up as well is not it (that's closer to a peace sign).
  flip = withPoint(withPoint(flip, 7, at(0.35, 0.84)), 8, at(0.35, 1));
  assert.notEqual(classifyFrame([flip], FACE), "middleFinger");
  assert.deepEqual(middleFingerBoxes([flip]), []);
});

/** An upright hand with index and middle up, ring and pinky curled; optionally crossed. */
function twoFingers(box: Box, crossed: boolean, gesture = "None"): HandObservation {
  const w = box.maxX - box.minX, hgt = box.maxY - box.minY;
  const at = (fx: number, fy: number) => ({ x: box.minX + w * fx, y: box.maxY - hgt * fy });
  let h = hand(gesture, box, "fist");
  // Extend index (5-8, knuckle at x .35) and middle (9-12, knuckle at x .5).
  const [ix, mx] = crossed ? [0.52, 0.4] : [0.3, 0.55];
  h = withPoint(withPoint(h, 7, at(ix, 0.84)), 8, at(ix, 1));
  h = withPoint(withPoint(h, 11, at(mx, 0.84)), 12, at(mx, 1));
  return h;
}

test("crossed fingers, one and both hands", () => {
  assert.equal(classifyFrame([twoFingers(LEFT_OF_HEAD, true)], FACE), "crossed");
  // MediaPipe may call it a peace sign; crossing still wins.
  assert.equal(classifyFrame([twoFingers(LEFT_OF_HEAD, true, "Victory")], FACE), "crossed");
  assert.equal(classifyFrame([twoFingers(LEFT_OF_HEAD, true), twoFingers(RIGHT_OF_HEAD, true)], FACE), "doubleCrossed");
  // Uncrossed with a Victory label is a peace sign.
  assert.equal(classifyFrame([twoFingers(LEFT_OF_HEAD, false, "Victory")], FACE), "peace");
});

test("heart hands: index tips touching above thumb tips touching", () => {
  const left = withPoint(withPoint(hand("None", { minX: 0.3, minY: 0.5, maxX: 0.5, maxY: 0.8 }), 8, { x: 0.5, y: 0.52 }), 4, { x: 0.5, y: 0.75 });
  const right = withPoint(withPoint(hand("None", { minX: 0.5, minY: 0.5, maxX: 0.7, maxY: 0.8 }), 8, { x: 0.51, y: 0.52 }), 4, { x: 0.51, y: 0.75 });
  assert.equal(classifyFrame([left, right], FACE), "heart");
  // Same hands pulled apart: no heart.
  const apart = withPoint(withPoint(right, 8, { x: 0.68, y: 0.52 }), 4, { x: 0.68, y: 0.75 });
  assert.notEqual(classifyFrame([left, apart], FACE), "heart");
});

test("one- and two-handed canned gestures", () => {
  const cases: [string[], GestureId][] = [
    [["Thumb_Up"], "thumbsUp"],
    [["Thumb_Up", "Thumb_Up"], "doubleThumbsUp"],
    [["Victory"], "peace"],
    [["Victory", "Victory"], "doublePeace"],
    [["Thumb_Down"], "thumbsDown"],
    [["ILoveYou"], "rock"],
    [["Closed_Fist"], "fist"],
  ];
  for (const [gestures, expected] of cases) {
    const hands = gestures.map((g, i) => hand(g, i === 0 ? LOW : RIGHT_OF_HEAD, "fist"));
    assert.equal(classifyFrame(hands, FACE), expected, gestures.join("+"));
  }
});

test("small phantom hands in the background are ignored", () => {
  // Seen live: a 0.3-face-height "thumbs up" beside the head at eye level, no hand there.
  const fh = FACE.maxY - FACE.minY;
  const phantom: Box = { minX: 0.66, minY: 0.25, maxX: 0.66 + 0.2 * fh, maxY: 0.25 + 0.3 * fh };
  assert.equal(classifyFrame([hand("Thumb_Up", phantom, "fist", 0.7)], FACE), null);
  // With no face to compare against, size can't be judged, so it still counts.
  assert.equal(classifyFrame([hand("Thumb_Up", phantom, "fist", 0.7)], null), "thumbsUp");
});

test("low-confidence gestures are ignored", () => {
  assert.equal(classifyFrame([hand("Thumb_Up", LOW, "fist", 0.4)], FACE), null);
});

test("a two-hand gesture accepts a less certain second hand", () => {
  // Scores seen live: the second thumb hovered around 0.5-0.65.
  const hands = [hand("Thumb_Up", LOW, "fist", 0.7), hand("Thumb_Up", RIGHT_OF_HEAD, "fist", 0.5)];
  assert.equal(classifyFrame(hands, FACE), "doubleThumbsUp");
  // But not two uncertain hands.
  const weak = [hand("Thumb_Up", LOW, "fist", 0.45), hand("Thumb_Up", RIGHT_OF_HEAD, "fist", 0.45)];
  assert.equal(classifyFrame(weak, FACE), null);
});

/** Feeds `label` every 100ms from `from` to `to` and returns what fired. */
function feed(s: Stabilizer, label: GestureId | null, from: number, to: number): GestureId[] {
  const fired: GestureId[] = [];
  for (let t = from; t <= to; t += 100) {
    const g = s.push(label, t);
    if (g) fired.push(g);
  }
  return fired;
}

test("stabilizer fires once per hold, only after the hold time", () => {
  const s = new Stabilizer();
  assert.deepEqual(feed(s, "thumbsDown", 0, 400), []);
  assert.deepEqual(feed(s, "thumbsDown", 500, 3000), ["thumbsDown"]);
});

test("stabilizer ignores a brief flicker", () => {
  const s = new Stabilizer();
  assert.deepEqual(feed(s, "thumbsDown", 0, 200), []);
  assert.deepEqual(feed(s, null, 300, 400), []);
  assert.deepEqual(feed(s, "thumbsDown", 500, 700), []);
});

test("stabilizer refires only after release and cooldown", () => {
  const s = new Stabilizer();
  assert.deepEqual(feed(s, "thumbsDown", 0, 1000), ["thumbsDown"]);
  assert.deepEqual(feed(s, null, 1100, 1600), []);
  // Released, but still inside the 3s cooldown.
  assert.deepEqual(feed(s, "thumbsDown", 1700, 2900), []);
  assert.deepEqual(feed(s, "thumbsDown", 3000, 3600), ["thumbsDown"]);
});

test("a fist must be held 1.5s", () => {
  const s = new Stabilizer();
  assert.deepEqual(feed(s, "fist", 0, 1400), []);
  assert.deepEqual(feed(s, "fist", 1500, 1600), ["fist"]);
});

test("raising a second hand upgrades to the two-hand gesture without firing the one-hand one", () => {
  const s = new Stabilizer();
  const fired = [...feed(s, "peace", 0, 400), ...feed(s, "doublePeace", 500, 1500)];
  assert.deepEqual(fired, ["doublePeace"]);
});

test("a second hand flickering in and out still fires the two-hand gesture, once", () => {
  const s = new Stabilizer();
  const fired: GestureId[] = [];
  for (let t = 0; t <= 2000; t += 100) {
    const g = s.push(t % 200 === 0 ? "doubleThumbsUp" : "thumbsUp", t);
    if (g) fired.push(g);
  }
  assert.deepEqual(fired, ["doubleThumbsUp"]);
});

test("one thumb held alone still fires thumbs up", () => {
  const s = new Stabilizer();
  assert.deepEqual(feed(s, "thumbsUp", 0, 1500), ["thumbsUp"]);
});

test("a middle finger fires within 3 frames, and again right after it's lowered", () => {
  const s = new Stabilizer();
  assert.deepEqual(feed(s, "middleFinger", 0, 200), ["middleFinger"]);
  assert.deepEqual(feed(s, null, 300, 800), []);
  assert.deepEqual(feed(s, "middleFinger", 900, 1100), ["middleFinger"]);
});

test("engine remembers the face while the hand hides it", () => {
  const engine = new GestureEngine();
  const fired: (GestureId | null)[] = [];
  engine.process({ hands: [], face: FACE, time: 0 });
  for (let t = 100; t <= 1000; t += 100) {
    fired.push(engine.process({ hands: [hand("Open_Palm", OVER_FACE)], face: null, time: t }).gesture);
  }
  assert.deepEqual(fired.filter(Boolean), ["facepalm"]);
});

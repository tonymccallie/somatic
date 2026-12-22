import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings, presetFor, serializeSettings, meetingCode } from "../src/catalog.ts";
import { zoomMeetingKey } from "../src/zoom-actions.ts";

test("settings from before presets become Casual, with Work added", () => {
  const s = normalizeSettings({ enabled: false, gestures: { peace: { action: "snow", emoji: "" }, rock: false } });
  assert.equal(s.enabled, false);
  assert.deepEqual(s.presets.map((p) => p.name), ["Work", "Casual"]);
  assert.equal(s.defaultPreset, "casual");
  const casual = s.presets[1]!.gestures;
  assert.equal(casual.peace.action, "snow");
  assert.equal(casual.rock.action, "off");
  assert.equal(s.presets[0]!.gestures.peace.action, "off");
  assert.equal(s.presets[0]!.gestures.shush.action, "mute");
});

test("presets survive a storage round trip, and stale keys are removed", () => {
  const s = normalizeSettings({});
  s.presets.push({ id: "party", name: "Party", gestures: structuredClone(s.presets[1]!.gestures) });
  s.presets[2]!.gestures.thumbsUp.action = "confetti";
  s.defaultPreset = "party";
  s.blur = true;
  const { set, remove } = serializeSettings(s, ["gestures", "preset:old", "enabled"]);
  assert.deepEqual(remove.sort(), ["gestures", "preset:old"]);
  const back = normalizeSettings(set);
  assert.deepEqual(back, s);
  // Blur is off unless turned on.
  assert.equal(normalizeSettings({}).blur, false);
});

test("a meeting uses its own preset, else the default; deleted presets fall back", () => {
  const s = normalizeSettings({});
  assert.equal(presetFor(s, {}, "abc-defg-hij").id, "casual");
  assert.equal(presetFor(s, { "abc-defg-hij": "work" }, "abc-defg-hij").id, "work");
  assert.equal(presetFor(s, { "abc-defg-hij": "gone" }, "abc-defg-hij").id, "casual");
  assert.equal(presetFor(s, { "abc-defg-hij": "work" }, null).id, "casual");
});

test("meeting codes", () => {
  assert.equal(meetingCode("/abc-defg-hij"), "abc-defg-hij");
  assert.equal(meetingCode("/abc-defg-hij/"), "abc-defg-hij");
  assert.equal(meetingCode("/landing"), null);
  assert.equal(meetingCode("/"), null);
  assert.equal(zoomMeetingKey("/wc/78534914348/start"), "zoom:78534914348");
  assert.equal(zoomMeetingKey("/wc/78534914348/join"), "zoom:78534914348");
  assert.equal(zoomMeetingKey("/wc/home"), null);
});

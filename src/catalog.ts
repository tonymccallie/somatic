// The gestures and actions the extension knows about, with their default pairing.
// The settings page is generated from these lists.
import type { ActionId, Bindings, GestureBinding, GestureId, MeetingPresets, Preset, Settings } from "./types.ts";

export interface GestureInfo {
  id: GestureId;
  glyph: string;
  name: string;
  how: string;
  default: GestureBinding;
}

export const GESTURES: GestureInfo[] = [
  { id: "thumbsUp", glyph: "👍", name: "Thumbs up", how: "One thumb up", default: { action: "reaction", emoji: "👍" } },
  { id: "doubleThumbsUp", glyph: "👍👍", name: "Two thumbs up", how: "Both thumbs up", default: { action: "fireworks", emoji: "👍" } },
  { id: "thumbsDown", glyph: "👎", name: "Thumbs down", how: "One thumb down", default: { action: "rainCloud", emoji: "👎" } },
  { id: "peace", glyph: "✌️", name: "Peace sign", how: "One hand", default: { action: "balloons", emoji: "✌️" } },
  { id: "doublePeace", glyph: "✌️✌️", name: "Double peace", how: "Both hands", default: { action: "disco", emoji: "✌️" } },
  { id: "crossed", glyph: "🤞", name: "Fingers crossed", how: "Index and middle crossed", default: { action: "burst", emoji: "🤞" } },
  { id: "doubleCrossed", glyph: "🤞🤞", name: "Double crossed", how: "Both hands", default: { action: "emojiRain", emoji: "🍀" } },
  { id: "rock", glyph: "🤟", name: "Rock on", how: "Thumb, index, and pinky out", default: { action: "lasers", emoji: "🤟" } },
  { id: "pointUp", glyph: "☝️", name: "Point up", how: "Index finger up, away from your face", default: { action: "spotlight", emoji: "☝️" } },
  { id: "heart", glyph: "🫶", name: "Heart hands", how: "Fingertips and thumbs touching", default: { action: "hearts", emoji: "❤️" } },
  { id: "jazzHands", glyph: "👐", name: "Jazz hands", how: "Both palms open, fingers up", default: { action: "sparkles", emoji: "✨" } },
  { id: "cry", glyph: "😭", name: "Crying", how: "Fists under both eyes", default: { action: "tears", emoji: "😭" } },
  { id: "middleFinger", glyph: "🖕", name: "Middle finger", how: "Censored while you hold it", default: { action: "censor", emoji: "🖕" } },
  { id: "doubleMiddleFinger", glyph: "🖕🖕", name: "Double middle finger", how: "Both hands", default: { action: "technicalDifficulties", emoji: "🖕" } },
  { id: "facepalm", glyph: "🤦", name: "Facepalm", how: "Open hand over your face", default: { action: "burst", emoji: "🤦" } },
  { id: "shush", glyph: "🤫", name: "Shush", how: "Finger to your lips", default: { action: "mute", emoji: "🤫" } },
  { id: "earCup", glyph: "👂", name: "Cup your ear", how: "Hand beside your ear, held 1s", default: { action: "unmute", emoji: "👂" } },
  { id: "fist", glyph: "✊", name: "Fist", how: "Closed fist, held 1.5s", default: { action: "off", emoji: "✊" } },
];

export interface ActionInfo {
  id: ActionId;
  name: string;
  group: "Meet" | "Effects" | "Emoji effects" | "";
  /** Which emoji input it takes, if any. */
  emoji?: "meet" | "any";
}

export const ACTIONS: ActionInfo[] = [
  { id: "reaction", name: "Reaction", group: "Meet", emoji: "meet" },
  { id: "mute", name: "Mute microphone", group: "Meet" },
  { id: "unmute", name: "Unmute microphone", group: "Meet" },
  { id: "balloons", name: "Balloons", group: "Effects" },
  { id: "bubbles", name: "Bubbles", group: "Effects" },
  { id: "censor", name: "Censored", group: "Effects" },
  { id: "codeRain", name: "Code rain", group: "Effects" },
  { id: "confetti", name: "Confetti", group: "Effects" },
  { id: "disco", name: "Disco", group: "Effects" },
  { id: "fireworks", name: "Fireworks", group: "Effects" },
  { id: "glitch", name: "Glitch", group: "Effects" },
  { id: "hearts", name: "Hearts", group: "Effects" },
  { id: "lasers", name: "Lasers", group: "Effects" },
  { id: "mathEquations", name: "Math equations", group: "Effects" },
  { id: "rainCloud", name: "Rain cloud", group: "Effects" },
  { id: "snow", name: "Snow", group: "Effects" },
  { id: "sparkles", name: "Sparkles", group: "Effects" },
  { id: "spotlight", name: "Spotlight", group: "Effects" },
  { id: "technicalDifficulties", name: "Technical difficulties", group: "Effects" },
  { id: "tears", name: "Tears", group: "Effects" },
  { id: "thoughtBubble", name: "Thought bubble", group: "Effects" },
  { id: "thisIsFine", name: "This is fine (room on fire)", group: "Effects" },
  { id: "vignettePulse", name: "Vignette pulse", group: "Effects" },
  { id: "zoomPunch", name: "Zoom punch", group: "Effects" },
  { id: "burst", name: "Emoji burst", group: "Emoji effects", emoji: "any" },
  { id: "emojiRain", name: "Emoji rain", group: "Emoji effects", emoji: "any" },
  { id: "off", name: "Off", group: "" },
];

/** Meet's reaction bar, in its order. Teams has 👍 💖 👏 😂 😮; the others become an emoji burst there. */
export const MEET_REACTIONS = ["💖", "👍", "🎉", "👏", "😂", "😮", "😢", "🤔", "👎"];

const ACTION_IDS = new Set<string>(ACTIONS.map((a) => a.id));

/** Bindings for the Casual starter: every gesture's own default. */
export function casualBindings(): Bindings {
  return Object.fromEntries(GESTURES.map((g) => [g.id, { ...g.default }])) as Bindings;
}

/** Bindings for the Work starter: Meet reactions, mute/unmute, and the censor; no big effects. */
export function workBindings(): Bindings {
  const b = casualBindings();
  for (const id of Object.keys(b) as GestureId[]) b[id] = { ...b[id], action: "off" };
  const set = (id: GestureId, action: ActionId, emoji?: string) => (b[id] = { action, emoji: emoji ?? b[id].emoji });
  set("thumbsUp", "reaction", "👍");
  set("doubleThumbsUp", "reaction", "🎉");
  set("thumbsDown", "reaction", "👎");
  set("heart", "reaction", "💖");
  set("jazzHands", "reaction", "👏");
  set("cry", "reaction", "😢");
  set("middleFinger", "censor");
  set("doubleMiddleFinger", "censor");
  set("shush", "mute");
  set("earCup", "unmute");
  return b;
}

export function defaultSettings(): Settings {
  return {
    enabled: true,
    presets: [
      { id: "work", name: "Work", gestures: workBindings() },
      { id: "casual", name: "Casual", gestures: casualBindings() },
    ],
    defaultPreset: "casual",
    blur: false,
  };
}

/** Completes and validates stored bindings; also reads the v0.1 shape where each gesture was a boolean. */
export function normalizeBindings(stored: unknown): Bindings {
  const out = casualBindings();
  const s = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  for (const g of GESTURES) {
    const v = s[g.id];
    if (v === false) {
      out[g.id] = { ...g.default, action: "off" };
    } else if (v && typeof v === "object") {
      const b = v as Partial<GestureBinding>;
      out[g.id] = {
        action: typeof b.action === "string" && ACTION_IDS.has(b.action) ? b.action : g.default.action,
        emoji: typeof b.emoji === "string" && b.emoji.trim() ? b.emoji.trim() : g.default.emoji,
      };
    }
  }
  return out;
}

/**
 * Builds complete, valid settings from raw storage. Presets are stored one per key
 * ("preset:<id>", ordered by "presetOrder") to stay under sync's per-item size limit.
 * Settings from before presets (a single "gestures" map) become the Casual preset,
 * with the Work starter added beside it.
 */
export function normalizeSettings(raw: unknown): Settings {
  const out = defaultSettings();
  if (!raw || typeof raw !== "object") return out;
  const s = raw as Record<string, unknown>;
  if (typeof s.enabled === "boolean") out.enabled = s.enabled;
  if (typeof s.blur === "boolean") out.blur = s.blur;

  if (Array.isArray(s.presetOrder)) {
    const presets: Preset[] = [];
    for (const id of s.presetOrder) {
      const p = s[`preset:${id}`] as { name?: unknown; gestures?: unknown } | undefined;
      if (typeof id !== "string" || !p) continue;
      const name = typeof p.name === "string" && p.name.trim() ? p.name.trim() : "Untitled";
      presets.push({ id, name, gestures: normalizeBindings(p.gestures) });
    }
    if (presets.length) out.presets = presets;
  } else if (s.gestures && typeof s.gestures === "object") {
    out.presets = [
      { id: "work", name: "Work", gestures: workBindings() },
      { id: "casual", name: "Casual", gestures: normalizeBindings(s.gestures) },
    ];
  }
  const ids = out.presets.map((p) => p.id);
  out.defaultPreset = typeof s.defaultPreset === "string" && ids.includes(s.defaultPreset) ? s.defaultPreset : ids.includes("casual") ? "casual" : ids[0]!;
  return out;
}

/** The storage items for `settings`, and the old keys to remove. */
export function serializeSettings(settings: Settings, existingKeys: string[]): { set: Record<string, unknown>; remove: string[] } {
  const set: Record<string, unknown> = {
    enabled: settings.enabled,
    blur: settings.blur,
    defaultPreset: settings.defaultPreset,
    presetOrder: settings.presets.map((p) => p.id),
  };
  for (const p of settings.presets) set[`preset:${p.id}`] = { name: p.name, gestures: p.gestures };
  const remove = existingKeys.filter((k) => (k.startsWith("preset:") || k === "gestures") && !(k in set));
  return { set, remove };
}

/** The preset a meeting uses: its own if it has one, otherwise the default. */
export function presetFor(settings: Settings, meetings: MeetingPresets, meeting: string | null): Preset {
  const id = (meeting && meetings[meeting]) || settings.defaultPreset;
  return settings.presets.find((p) => p.id === id) ?? settings.presets.find((p) => p.id === settings.defaultPreset) ?? settings.presets[0]!;
}

/** "abc-defg-hij" when on a meeting page, else null. */
export function meetingCode(pathname: string): string | null {
  return pathname.match(/^\/([a-z]{3,}-[a-z]{3,}-[a-z]{3,})(\/|$)/)?.[1] ?? null;
}

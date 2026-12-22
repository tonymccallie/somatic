// Settings page, shown both as the toolbar popup and as the extension's options page.
// Changes save immediately; open call tabs pick them up through chrome.storage.onChanged.
import { ACTIONS, casualBindings, defaultSettings, GESTURES, MEET_REACTIONS, presetFor, workBindings, type GestureInfo } from "./catalog.ts";
import { createEffect, EffectsLayer, isEffect } from "./effects/index.ts";
import { loadMeetingPresets, loadSettings, saveSettings, setMeetingPreset } from "./settings.ts";
import type { ActionId, Preset, Scene, Settings } from "./types.ts";

const enabledInput = document.getElementById("enabled") as HTMLInputElement;
const blurInput = document.getElementById("blur") as HTMLInputElement;
const fieldset = document.getElementById("gestures") as HTMLFieldSetElement;
const resetButton = document.getElementById("reset") as HTMLButtonElement;

let settings: Settings = defaultSettings();
/** The preset being edited. */
let currentId = settings.defaultPreset;

const params = new URLSearchParams(location.search);
/** Set inside a meeting's panel: picking a preset there also picks it for that meeting. */
const meeting = params.get("meeting");

// Inside the in-meeting panel: fill the panel, and let Escape close it.
if (params.has("embedded")) {
  document.documentElement.classList.add("embedded");
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.parent.postMessage({ type: "meet-gestures-close" }, "*");
  });
}

// ---- Rows ----

interface Row {
  info: GestureInfo;
  el: HTMLElement;
  action: HTMLSelectElement;
  meetEmoji: HTMLSelectElement;
  anyEmoji: HTMLInputElement;
  play: HTMLButtonElement;
}

function el<T extends HTMLElement = HTMLElement>(tag: string, props: Partial<T> = {}, ...children: (Node | string)[]): T {
  const node = Object.assign(document.createElement(tag) as T, props);
  node.append(...children);
  return node;
}

function actionSelect(label: string): HTMLSelectElement {
  const select = el<HTMLSelectElement>("select", { className: "action" });
  select.setAttribute("aria-label", label);
  const groups = new Map<string, HTMLElement>();
  for (const a of ACTIONS) {
    const option = el<HTMLOptionElement>("option", { value: a.id, textContent: a.name });
    if (!a.group) { select.append(option); continue; }
    let group = groups.get(a.group);
    if (!group) {
      group = el<HTMLOptGroupElement>("optgroup", { label: a.group });
      groups.set(a.group, group);
      select.append(group);
    }
    group.append(option);
  }
  return select;
}

const rows: Row[] = GESTURES.map((info) => {
  const action = actionSelect(`${info.name} action`);
  const meetEmoji = el<HTMLSelectElement>("select", { className: "emoji" });
  meetEmoji.setAttribute("aria-label", `${info.name} reaction`);
  for (const e of MEET_REACTIONS) meetEmoji.append(el<HTMLOptionElement>("option", { value: e, textContent: e }));
  const anyEmoji = el<HTMLInputElement>("input", { type: "text", className: "emoji", maxLength: 16, spellcheck: false });
  anyEmoji.setAttribute("aria-label", `${info.name} emoji`);
  const play = el<HTMLButtonElement>("button", { type: "button", className: "play", textContent: "▶", title: "Preview" });
  play.setAttribute("aria-label", `Preview ${info.name}`);

  const row = el(
    "div",
    { className: "row" },
    el("span", { className: [...info.glyph].filter((c) => /\p{Extended_Pictographic}/u.test(c)).length > 1 ? "glyph pair" : "glyph", textContent: info.glyph, ariaHidden: "true" }),
    el("span", { className: "text" }, el("strong", { textContent: info.name }), el("small", { textContent: info.how })),
    action,
    el("span", { className: "emoji-slot" }, meetEmoji, anyEmoji),
    play,
  );
  fieldset.append(row);
  return { info, el: row, action, meetEmoji, anyEmoji, play };
});

function emojiKind(action: ActionId) {
  return ACTIONS.find((a) => a.id === action)?.emoji;
}

// ---- Presets ----

const presetSelect = document.getElementById("preset") as HTMLSelectElement;
const presetName = document.getElementById("preset-name") as HTMLInputElement;
const newButton = document.getElementById("preset-new") as HTMLButtonElement;
const renameButton = document.getElementById("preset-rename") as HTMLButtonElement;
const deleteButton = document.getElementById("preset-delete") as HTMLButtonElement;
const defaultBox = document.getElementById("preset-default") as HTMLInputElement;
const presetNote = document.getElementById("preset-note")!;
if (meeting) document.getElementById("preset-label")!.textContent = meeting === "teams" ? "Teams calls" : meeting === "slack" ? "Slack huddles" : "This meeting";

function current(): Preset {
  return settings.presets.find((p) => p.id === currentId) ?? settings.presets[0]!;
}

function renderPresets(): void {
  presetSelect.replaceChildren(
    ...settings.presets.map((p) =>
      el<HTMLOptionElement>("option", { value: p.id, textContent: p.id === settings.defaultPreset ? `${p.name} (default)` : p.name }),
    ),
  );
  presetSelect.value = current().id;
  deleteButton.disabled = settings.presets.length < 2;
  defaultBox.checked = current().id === settings.defaultPreset;
  defaultBox.disabled = defaultBox.checked;
  presetNote.textContent = meeting === "teams" ? "Remembered for all Teams calls" : meeting === "slack" ? "Remembered for all Slack huddles" : meeting ? "Remembered for this meeting link" : "";
}

/** Swaps the dropdown for a name field; Enter or leaving it saves, Escape cancels. */
function editName(initial: string, commit: (name: string) => void, cancel: () => void = () => {}): void {
  presetSelect.hidden = renameButton.hidden = newButton.hidden = deleteButton.hidden = true;
  presetName.hidden = false;
  presetName.value = initial;
  presetName.focus();
  presetName.select();
  let done = false;
  const finish = (ok: boolean) => {
    if (done) return;
    done = true;
    presetName.hidden = true;
    presetSelect.hidden = renameButton.hidden = newButton.hidden = deleteButton.hidden = false;
    const name = presetName.value.trim();
    if (ok && name) commit(name);
    else cancel();
    render();
  };
  presetName.onkeydown = (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") {
      e.stopPropagation(); // don't also close the meeting panel
      finish(false);
    }
  };
  presetName.onblur = () => finish(true);
}

async function choosePreset(id: string): Promise<void> {
  currentId = id;
  render();
  // Picking the default goes back to following the default.
  if (meeting) await setMeetingPreset(meeting, id === settings.defaultPreset ? null : id);
}

presetSelect.addEventListener("change", () => void choosePreset(presetSelect.value));

newButton.addEventListener("click", () => {
  const copy: Preset = { id: `p${Date.now().toString(36)}`, name: "New preset", gestures: structuredClone(current().gestures) };
  editName(copy.name, (name) => {
    copy.name = name;
    settings.presets.push(copy);
    void save();
    void choosePreset(copy.id);
  });
});

renameButton.addEventListener("click", () => {
  const p = current();
  editName(p.name, (name) => {
    p.name = name;
    void save();
  });
});

// Two clicks to delete, so a stray click can't lose a preset.
let deleteArmed = 0;
deleteButton.addEventListener("click", () => {
  if (!deleteArmed) {
    deleteButton.textContent = `Delete "${current().name}"?`;
    deleteButton.classList.add("danger");
    deleteArmed = window.setTimeout(disarmDelete, 3000);
    return;
  }
  disarmDelete();
  const gone = current().id;
  settings.presets = settings.presets.filter((p) => p.id !== gone);
  if (settings.defaultPreset === gone) settings.defaultPreset = settings.presets[0]!.id;
  void save();
  void choosePreset(settings.defaultPreset);
});
function disarmDelete(): void {
  clearTimeout(deleteArmed);
  deleteArmed = 0;
  deleteButton.textContent = "Delete";
  deleteButton.classList.remove("danger");
}

defaultBox.addEventListener("change", () => {
  settings.defaultPreset = current().id;
  void save();
  render();
  // This meeting now just follows the default.
  if (meeting) void setMeetingPreset(meeting, null);
});

function render(): void {
  renderPresets();
  enabledInput.checked = settings.enabled;
  blurInput.checked = settings.blur;
  fieldset.disabled = !settings.enabled;
  for (const r of rows) {
    const b = current().gestures[r.info.id];
    const kind = emojiKind(b.action);
    r.action.value = b.action;
    r.meetEmoji.hidden = kind !== "meet";
    r.anyEmoji.hidden = kind !== "any";
    if (kind === "meet" && !MEET_REACTIONS.includes(b.emoji)) r.meetEmoji.value = MEET_REACTIONS[1]!;
    else r.meetEmoji.value = b.emoji;
    if (document.activeElement !== r.anyEmoji) r.anyEmoji.value = b.emoji;
    r.el.classList.toggle("off", b.action === "off");
    r.play.disabled = !previewable(b.action);
  }
}

async function save(): Promise<void> {
  await saveSettings(settings);
}

for (const r of rows) {
  const binding = () => current().gestures[r.info.id];
  r.action.addEventListener("change", () => {
    const action = r.action.value as ActionId;
    const b = binding();
    b.action = action;
    // Switching to a Meet reaction needs one of Meet's emoji.
    if (emojiKind(action) === "meet" && !MEET_REACTIONS.includes(b.emoji)) b.emoji = MEET_REACTIONS[1]!;
    render();
    void save();
    preview(r);
  });
  r.meetEmoji.addEventListener("change", () => {
    binding().emoji = r.meetEmoji.value;
    void save();
  });
  r.anyEmoji.addEventListener("change", () => {
    const v = r.anyEmoji.value.trim();
    if (v) binding().emoji = v;
    render();
    void save();
  });
  r.play.addEventListener("click", () => preview(r));
}

blurInput.addEventListener("change", () => {
  settings.blur = blurInput.checked;
  void save();
});

enabledInput.addEventListener("change", () => {
  settings.enabled = enabledInput.checked;
  render();
  void save();
});

resetButton.addEventListener("click", () => {
  const p = current();
  p.gestures = p.id === "work" ? workBindings() : casualBindings();
  render();
  void save();
});

// ---- Preview ----

const canvas = document.getElementById("preview") as HTMLCanvasElement;
const previewLabel = document.getElementById("preview-label")!;
const ctx = canvas.getContext("2d")!;
const layer = new EffectsLayer();
// Where the stand-in person is, so effects that follow you have something to follow.
const SCENE: Scene = {
  face: { minX: 0.42, minY: 0.2, maxX: 0.58, maxY: 0.55 },
  eyes: [{ x: 0.47, y: 0.33 }, { x: 0.53, y: 0.33 }],
  middleFingers: [],
  hands: [
    { minX: 0.16, minY: 0.32, maxX: 0.28, maxY: 0.58 },
    { minX: 0.72, minY: 0.32, maxX: 0.84, maxY: 0.58 },
  ],
};
layer.setScene(SCENE);
let animating = false;

function previewable(action: ActionId): boolean {
  return action === "reaction" || isEffect(action);
}

/** A simple room and a person-shaped silhouette, standing in for the camera. */
function drawBackdrop(): void {
  const w = canvas.width, h = canvas.height;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#5b6b7a");
  bg.addColorStop(1, "#2e3640");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#c9a27e";
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.375, w * 0.075, h * 0.175, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3d5a80";
  ctx.beginPath();
  ctx.moveTo(w * 0.26, h);
  ctx.quadraticCurveTo(w * 0.28, h * 0.6, w * 0.5, h * 0.58);
  ctx.quadraticCurveTo(w * 0.72, h * 0.6, w * 0.74, h);
  ctx.fill();
  ctx.fillStyle = "#c9a27e";
  for (const hand of SCENE.hands) {
    ctx.beginPath();
    ctx.ellipse(((hand.minX + hand.maxX) / 2) * w, ((hand.minY + hand.maxY) / 2) * h, w * 0.045, h * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function frame(): void {
  drawBackdrop();
  layer.draw(ctx, canvas.width, canvas.height);
  if (layer.active) requestAnimationFrame(frame);
  else animating = false;
}

function preview(r: Row): void {
  const { action, emoji } = current().gestures[r.info.id];
  if (!previewable(action)) return;
  layer.add(createEffect(isEffect(action) ? action : "burst", emoji));
  const name = ACTIONS.find((a) => a.id === action)?.name ?? action;
  previewLabel.textContent =
    action === "reaction" ? `${r.info.name}: sends ${emoji} as a reaction (shown here as a burst)` : `${r.info.name}: ${name}`;
  if (!animating) {
    animating = true;
    requestAnimationFrame(frame);
  }
}

drawBackdrop();

async function load(): Promise<void> {
  settings = await loadSettings();
  if (meeting) currentId = presetFor(settings, await loadMeetingPresets(), meeting).id;
  else if (!settings.presets.some((p) => p.id === currentId)) currentId = settings.defaultPreset;
  if (presetName.hidden) render();
}
let loaded = false;
void load().then(() => {
  if (!loaded) {
    loaded = true;
    if (!meeting) currentId = settings.defaultPreset;
    render();
  }
});
// Follow changes made elsewhere: the pill's on/off and preset menu, another window.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" || (area === "local" && "meetingPresets" in changes)) void load();
});

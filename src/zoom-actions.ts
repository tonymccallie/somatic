// Everything that touches Zoom's DOM lives here, like meet-actions.ts for Meet.
// Zoom's web client (app.zoom.us/wc/...) runs the meeting in a same-origin iframe;
// these run inside it. Matched on aria-label. Seen in December 2026.
import type { ActionResult } from "./meet-actions.ts";

const LABELS = {
  micOn: /^mute my microphone$/i, // shown while the mic is live
  micOff: /^unmute my microphone$/i, // shown while muted
  reactions: /^react$/i,
  leave: /^(end|leave)$/i,
};

/** Zoom's reactions, by the emoji used for Meet's. Others aren't available in Zoom. */
const REACTION_LABELS: Record<string, RegExp> = {
  "👏": /^clapping hands$/i,
  "👍": /^thumbs up$/i,
  "😂": /^face with tears of joy$/i,
  "😮": /^face with open mouth$/i,
  "💖": /^red heart$/i,
  "❤️": /^red heart$/i,
  "🎉": /^party popper$/i,
};

function findButton(label: RegExp): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("button[aria-label]")) {
    if (label.test(el.getAttribute("aria-label") ?? "") && el.offsetParent !== null) return el;
  }
  return null;
}

async function waitForButton(label: RegExp, timeoutMs = 1200): Promise<HTMLElement | null> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const el = findButton(label);
    if (el) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

/** True in the frame that holds the meeting's toolbar. */
export function inZoomCall(): boolean {
  return findButton(LABELS.leave) !== null;
}

/** "zoom:<meeting id>" from /wc/<id>/..., else null. */
export function zoomMeetingKey(pathname: string): string | null {
  const id = pathname.match(/^\/wc\/(\d+)(\/|$)/)?.[1];
  return id ? `zoom:${id}` : null;
}

export function setMicrophone(muted: boolean): ActionResult {
  if (findButton(muted ? LABELS.micOff : LABELS.micOn)) return "already";
  const btn = findButton(muted ? LABELS.micOn : LABELS.micOff);
  if (!btn) return "unavailable";
  btn.click();
  return "done";
}

/** Sends a Zoom reaction, opening the reactions menu if needed. */
export async function sendReaction(emoji: string): Promise<ActionResult> {
  const label = REACTION_LABELS[emoji];
  if (!label) return "unavailable";
  let btn = findButton(label);
  let opened = false;
  if (!btn) {
    const menu = findButton(LABELS.reactions);
    if (!menu) return "unavailable";
    menu.click();
    opened = true;
    btn = await waitForButton(label);
  }
  btn?.click();
  // Leave Zoom's UI as we found it.
  if (opened) setTimeout(() => findButton(label) && findButton(LABELS.reactions)?.click(), 300);
  return btn ? "done" : "unavailable";
}

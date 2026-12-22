// Everything that touches Teams' DOM lives here, like meet-actions.ts for Meet.
// Teams gives its call buttons stable ids, which are matched rather than labels.
// Seen in the web app (teams.cloud.microsoft), December 2026.
import type { ActionResult } from "./meet-actions.ts";

const IDS = {
  mic: "microphone-button", // aria-label "Mute mic" while live, "Unmute mic" while muted
  reactionsMenu: "reaction-menu-button",
};

/** Teams' reactions, by the emoji used for Meet's. Others aren't available in Teams. */
const REACTION_IDS: Record<string, string> = {
  "👍": "like-button",
  "💖": "heart-button",
  "❤️": "heart-button",
  "👏": "applause-button",
  "😂": "laugh-button",
  "😮": "surprised-button",
};

function visible(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  return el && el.offsetParent !== null ? el : null;
}

async function waitFor(id: string, timeoutMs = 1200): Promise<HTMLElement | null> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const el = visible(id);
    if (el) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

export function inTeamsCall(): boolean {
  return document.getElementById("hangup-button") !== null;
}

export function setMicrophone(muted: boolean): ActionResult {
  const btn = visible(IDS.mic);
  if (!btn) return "unavailable";
  const isMuted = /^unmute/i.test(btn.getAttribute("aria-label") ?? "");
  if (isMuted === muted) return "already";
  btn.click();
  return "done";
}

/** Sends a Teams reaction, opening the reactions menu if needed. */
export async function sendReaction(emoji: string): Promise<ActionResult> {
  const id = REACTION_IDS[emoji];
  if (!id) return "unavailable";
  let btn = visible(id);
  let opened = false;
  if (!btn) {
    const menu = visible(IDS.reactionsMenu);
    if (!menu) return "unavailable";
    menu.click();
    opened = true;
    btn = await waitFor(id);
  }
  btn?.click();
  // Leave Teams' UI as we found it.
  if (opened) setTimeout(() => visible(id) && visible(IDS.reactionsMenu)?.click(), 300);
  return btn ? "done" : "unavailable";
}

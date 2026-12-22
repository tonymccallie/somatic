// Everything that touches Slack's DOM lives here, like meet-actions.ts for Meet.
// A huddle's controls live in a popup Slack opens with window.open("about:blank") and
// renders from the main window, so the page script keeps a reference to every window
// it opens and searches those as well as the page. Matched on data-qa. December 2026.
import type { ActionResult } from "./meet-actions.ts";

const QA = {
  mic: "segmented-mute-button-main", // aria-label "Mute microphone" while live
  reactions: "huddle_toolbar_emoji_menu_button",
  pickerSearch: "emoji_picker_input",
  picker: "emoji-picker",
};

/** Slack's names for the emoji reactions are likely to be set to. Others become a burst. */
const SLACK_NAMES: Record<string, string> = {
  "👍": "+1",
  "👎": "-1",
  "💖": "sparkling_heart",
  "❤️": "heart",
  "🎉": "tada",
  "👏": "clap",
  "😂": "joy",
  "😮": "open_mouth",
  "😢": "cry",
  "😭": "sob",
  "🤔": "thinking_face",
  "🔥": "fire",
  "🙌": "raised_hands",
  "💯": "100",
  "🤞": "crossed_fingers",
  "🍀": "four_leaf_clover",
  "🤦": "face_palm",
  "✨": "sparkles",
  "😮‍💨": "face_exhaling",
};

const popups: Window[] = [];

/** Call once in the page's own JS context, before Slack opens its huddle window. */
export function trackSlackPopups(): void {
  const open = window.open;
  window.open = function (...args: Parameters<typeof window.open>) {
    const w = open.apply(window, args);
    if (w) popups.push(w);
    return w;
  };
}

/** The page, then any huddle windows still open. */
function documents(): Document[] {
  const docs = [document];
  for (const w of popups) {
    try {
      if (!w.closed) docs.push(w.document);
    } catch {
      // Navigated somewhere we can't read.
    }
  }
  return docs;
}

function byQa(qa: string, root?: ParentNode): HTMLElement | null {
  for (const d of root ? [root] : documents()) {
    for (const el of d.querySelectorAll<HTMLElement>(`[data-qa="${qa}"]`)) {
      if (el.offsetParent !== null) return el;
    }
  }
  return null;
}

async function waitFor<T>(find: () => T | null, timeoutMs = 1500): Promise<T | null> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const found = find();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

/** Whether a huddle is running; the main window's channel header then has a Leave button. */
export function inSlackHuddle(): boolean {
  for (const el of document.querySelectorAll<HTMLElement>("button[aria-label]")) {
    if (/^leave huddle$/i.test(el.getAttribute("aria-label") ?? "")) return true;
  }
  return false;
}

export function setMicrophone(muted: boolean): ActionResult {
  const btn = byQa(QA.mic);
  if (!btn) return "unavailable";
  const isMuted = /^unmute/i.test(btn.getAttribute("aria-label") ?? "");
  if (isMuted === muted) return "already";
  btn.click();
  return "done";
}

/** Types into a React-controlled input the way a user would. */
function typeInto(input: HTMLInputElement, text: string): void {
  const win = input.ownerDocument.defaultView!;
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, text);
  input.dispatchEvent(new win.Event("input", { bubbles: true }));
}

/** Sends a huddle reaction: opens the emoji picker, searches the emoji's name, picks the first match. */
export async function sendReaction(emoji: string): Promise<ActionResult> {
  const name = SLACK_NAMES[emoji];
  if (!name) return "unavailable";
  const toggle = byQa(QA.reactions);
  if (!toggle) return "unavailable";
  const doc = toggle.ownerDocument;
  let search = byQa(QA.pickerSearch, doc) as HTMLInputElement | null;
  if (!search) {
    toggle.click();
    search = (await waitFor(() => byQa(QA.pickerSearch, doc))) as HTMLInputElement | null;
  }
  if (!search) return "unavailable";
  typeInto(search, name);
  // The first result once the list shows the search, not the frequently-used grid.
  const first = await waitFor(() => {
    const picker = byQa(QA.picker, doc);
    const hit = picker?.querySelector<HTMLElement>('[role="gridcell"]');
    return hit && !picker?.querySelector('[aria-label="Frequently Used"]') ? hit : null;
  });
  if (!first) {
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return "unavailable";
  }
  first.click();
  // Leave Slack's UI as we found it, if picking didn't close the picker.
  setTimeout(() => {
    if (byQa(QA.pickerSearch, doc)) toggle.click();
  }, 300);
  return "done";
}

/**
 * Moves the in-call pill (made by the isolated content script, which can't see Slack's
 * windows) into the huddle window, so it sits on the call rather than the app. DOM nodes
 * are shared between the two scripts; the pill keeps its handlers when moved, and moves
 * itself back if the huddle window closes.
 */
export function keepPillOnHuddle(): void {
  setInterval(() => {
    const pill = document.querySelector("meet-gestures-control");
    if (!pill) return;
    for (const w of popups) {
      try {
        if (w.closed) continue;
        const leave = w.document.querySelector<HTMLElement>('[data-qa="huddle_toolbar__leave_button"]');
        if (leave?.offsetParent) {
          w.document.documentElement.appendChild(pill);
          return;
        }
      } catch {
        // Not readable; skip it.
      }
    }
  }, 1000);
}

// Isolated-world content script: the only page-side script with chrome.* APIs.
// It injects the recognizer iframe, wires a MessageChannel between it and the
// main-world script, relays settings from chrome.storage, and shows the in-meeting control.
import { PageControl } from "./page-control.ts";
import { casualBindings, meetingCode, presetFor } from "./catalog.ts";
import { loadMeetingPresets, loadSettings, saveSettings, setMeetingPreset } from "./settings.ts";
import { BRIDGE_TAG, type ActiveSettings, type BridgeMessage } from "./types.ts";

let mainReady = false;
let mainPort: MessagePort | null = null;
/** On/off plus the bindings of this meeting's preset. */
let settings: ActiveSettings = { enabled: true, gestures: casualBindings() };

function toMain(msg: BridgeMessage, transfer: Transferable[] = []): void {
  window.postMessage(msg, location.origin, transfer);
}

function flush(): void {
  if (!mainReady) return;
  toMain({ [BRIDGE_TAG]: true, type: "settings", settings });
  if (mainPort) {
    toMain({ [BRIDGE_TAG]: true, type: "port" }, [mainPort]);
    mainPort = null;
  }
}

let frame: HTMLIFrameElement | null = null;

function injectRecognizer(): void {
  frame = document.createElement("iframe");
  frame.src = chrome.runtime.getURL("recognizer.html");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // Not display:none, which can stop the frame from getting a GPU context.
  frame.style.cssText =
    "position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none;";
  const current = frame;
  current.addEventListener("load", () => {
    const channel = new MessageChannel();
    current.contentWindow?.postMessage({ [BRIDGE_TAG]: true, type: "port" }, "*", [channel.port1]);
    mainPort = channel.port2;
    flush();
  });
  // On <html>, not <body>: Meet rebuilds the body when you join a call.
  document.documentElement.appendChild(current);
}

/**
 * False once the extension is reloaded or removed: this script keeps running in open
 * Meet tabs, but every chrome.* call then throws "Extension context invalidated".
 */
const extensionAlive = () => !!chrome.runtime?.id;

/** setInterval that stops for good once the extension is gone. */
function whileAlive(fn: () => void, ms: number): void {
  const id = setInterval(() => (extensionAlive() ? fn() : clearInterval(id)), ms);
}

// Meet can still remove the frame; when it does, start a new one (and a new channel).
whileAlive(() => {
  if (frame && !frame.isConnected) {
    console.debug("[meet-gestures] recognizer frame was removed; re-injecting");
    injectRecognizer();
  }
}, 2000);

window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window || e.data?.[BRIDGE_TAG] !== true) return;
  if (e.data.type === "main-hello") {
    mainReady = true;
    flush();
  } else if (e.data.type === "fired") {
    control.flash(e.data.gesture);
  }
});
// In case the main-world script loaded first and its hello went unheard.
toMain({ [BRIDGE_TAG]: true, type: "isolated-hello" });

const control = new PageControl({
  onToggle: async (enabled) => {
    const all = await loadSettings();
    all.enabled = enabled;
    await saveSettings(all); // onChanged below relays it to the page
  },
  onPickPreset: async (id) => {
    const meeting = meetingCode(location.pathname);
    if (!meeting) return;
    const all = await loadSettings();
    // Picking the default goes back to following the default.
    await setMeetingPreset(meeting, id === all.defaultPreset ? null : id);
  },
});

async function refreshSettings(): Promise<void> {
  const all = await loadSettings();
  const active = presetFor(all, await loadMeetingPresets(), meetingCode(location.pathname));
  settings = { enabled: all.enabled, gestures: active.gestures };
  control.setEnabled(all.enabled);
  control.setPresets({ presets: all.presets.map(({ id, name }) => ({ id, name })), activeId: active.id, defaultId: all.defaultPreset });
  flush();
}
void refreshSettings();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" || (area === "local" && "meetingPresets" in changes)) void refreshSettings();
});
// Meet moves from the lobby into a call (or between calls) without reloading.
let lastPath = location.pathname;
whileAlive(() => {
  if (location.pathname !== lastPath) {
    lastPath = location.pathname;
    void refreshSettings();
  }
}, 1000);

if (document.body) injectRecognizer();
else document.addEventListener("DOMContentLoaded", injectRecognizer, { once: true });

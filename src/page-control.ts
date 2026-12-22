// The on/off pill shown inside a meeting. Lives in a closed shadow root on <html>,
// so Meet's styles can't reach it and Meet's re-renders of <body> don't remove it.
import { GESTURES } from "./catalog.ts";
import { inCall, meetingKey, PLATFORM } from "./platform.ts";
import type { GestureId } from "./types.ts";

export interface ControlHooks {
  onToggle(enabled: boolean): void;
  onPickPreset(id: string): void;
  onToggleBlur(blur: boolean): void;
}

export interface PresetChoice {
  presets: { id: string; name: string }[];
  activeId: string;
  defaultId: string;
  /** Whether background blur is on. */
  blur: boolean;
}

/** Where the pill was dragged to, kept per app: their layouts differ. */
const POSITION_KEY = PLATFORM === "meet" ? "controlPosition" : `controlPosition:${PLATFORM}`;

const HAND_PATH = "M21 7.5a1.5 1.5 0 0 0-3 0V12h-.5V4.5a1.5 1.5 0 0 0-3 0V12H14V3a1.5 1.5 0 0 0-3 0v9h-.5V5.5a1.5 1.5 0 0 0-3 0v9.3l-2.4-2.2a1.6 1.6 0 0 0-2.2 2.3l4.5 5A6 6 0 0 0 11.8 22H15a6 6 0 0 0 6-6z";
const GEAR_PATH = "M18.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L14 3h-4l-.4 2.9a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L5.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7 7 0 0 0 1.7 1L10 21h4l.4-2.9a7 7 0 0 0 1.7-1l2.5 1 2-3.5zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z";

/** Builds elements without innerHTML, which Meet's Trusted Types policy may block. */
function h(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

function icon(d: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

const STYLE = `
:host { all: initial; }
.pill {
  position: fixed; z-index: 2147483647; display: flex; align-items: center; gap: 2px;
  height: 36px; padding: 0 4px; border-radius: 18px;
  background: rgba(32,33,36,.9); color: #e8eaed; box-shadow: 0 2px 8px rgba(0,0,0,.35);
  font: 500 13px/1 "Google Sans", Roboto, system-ui, sans-serif;
  cursor: grab; user-select: none; touch-action: none;
}
.pill.dragging { cursor: grabbing; }
button {
  all: unset; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px;
  border-radius: 14px; cursor: pointer; white-space: nowrap;
}
button:hover { background: rgba(255,255,255,.08); }
button:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 1px; }
svg { width: 18px; height: 18px; }
.toggle .icon { color: #8ab4f8; display: flex; }
.pill.off .toggle .icon { color: #9aa0a6; }
.pill.off .label { color: #9aa0a6; }
.gear { padding: 0 6px; color: #9aa0a6; }
.label { min-width: 22px; }
.flash .label { color: #fff; }
.preset { padding: 0 8px; gap: 4px; color: #e8eaed; border-left: 1px solid rgba(255,255,255,.12); border-radius: 0 14px 14px 0; }
.preset .caret { font-size: 10px; color: #9aa0a6; }
.pill.off .preset { color: #9aa0a6; }
.menu {
  position: fixed; z-index: 2147483647; min-width: 180px; padding: 6px 0; border-radius: 8px;
  background: #2d2e31; color: #e8eaed; box-shadow: 0 4px 16px rgba(0,0,0,.45);
  font: 400 13px/1 "Google Sans", Roboto, system-ui, sans-serif;
}
.menu[hidden] { display: none; }
.menu .title { padding: 6px 14px 8px; color: #9aa0a6; font-size: 12px; }
.menu button { display: flex; width: 100%; box-sizing: border-box; height: 32px; padding: 0 14px; border-radius: 0; gap: 10px; }
.menu .check { width: 14px; color: #8ab4f8; }
.menu .note { margin-left: auto; color: #9aa0a6; font-size: 12px; }
.menu .separated { border-top: 1px solid rgba(255,255,255,.12); margin-top: 6px; }
.panel {
  position: fixed; z-index: 2147483647; width: 480px; display: flex; flex-direction: column;
  border-radius: 12px; overflow: hidden; background: #202124;
  box-shadow: 0 8px 28px rgba(0,0,0,.5);
}
.panel[hidden] { display: none; }
.panel header {
  display: flex; align-items: center; justify-content: flex-end; height: 32px; padding: 0 4px;
  background: #2d2e31; cursor: grab;
}
.panel header button { height: 24px; width: 24px; padding: 0; justify-content: center; color: #e8eaed; font: 18px/1 system-ui, sans-serif; }
.panel iframe { border: 0; width: 100%; flex: 1; background: #fff; color-scheme: normal; }
@media (prefers-color-scheme: dark) { .panel iframe { background: #202124; } }
`;

export class PageControl {
  private host = document.createElement("meet-gestures-control");
  private pill: HTMLElement;
  private toggle: HTMLButtonElement;
  private label: HTMLElement;
  private enabled = true;
  private flashTimer = 0;
  private dragged = false;
  private panel: HTMLElement;
  private presetButton: HTMLButtonElement;
  private presetName: HTMLElement;
  private menu: HTMLElement;
  private choice: PresetChoice | null = null;
  private frameMeeting: string | null = null;
  private frame: HTMLIFrameElement | null = null;
  private readonly hooks: ControlHooks;

  constructor(hooks: ControlHooks) {
    this.hooks = hooks;
    const root = this.host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    this.label = h("span", { class: "label" }, "On");
    this.toggle = h("button", { class: "toggle", type: "button" }, h("span", { class: "icon" }, icon(HAND_PATH)), this.label) as HTMLButtonElement;
    const gear = h("button", { class: "gear", type: "button", title: "Gesture settings", "aria-label": "Gesture settings" }, icon(GEAR_PATH));
    this.presetName = h("span", { class: "name" }, "");
    this.presetButton = h(
      "button",
      { class: "preset", type: "button", title: PLATFORM === "teams" ? "Preset for Teams calls" : PLATFORM === "slack" ? "Preset for Slack huddles" : "Preset for this meeting", "aria-haspopup": "menu" },
      this.presetName,
      h("span", { class: "caret", "aria-hidden": "true" }, "▾"),
    ) as HTMLButtonElement;
    this.pill = h("div", { class: "pill", role: "group", "aria-label": "Meet Gestures" }, this.toggle, this.presetButton, gear);
    this.menu = h("div", { class: "menu", role: "menu", hidden: "" });
    const close = h("button", { type: "button", title: "Close", "aria-label": "Close settings" }, "×");
    this.panel = h("div", { class: "panel", role: "dialog", "aria-label": "Meet Gestures settings", hidden: "" }, h("header", {}, close));
    root.append(style, this.pill, this.menu, this.panel);
    root.addEventListener("pointerdown", (e) => {
      const path = e.composedPath();
      if (!this.menu.hidden && !path.includes(this.menu) && !path.includes(this.presetButton)) this.menu.hidden = true;
    });
    this.presetButton.addEventListener("click", () => {
      if (this.dragged) return;
      if (this.menu.hidden) this.openMenu();
      else this.menu.hidden = true;
    });
    close.addEventListener("click", () => this.closePanel());

    this.toggle.addEventListener("click", () => {
      if (this.dragged) return;
      this.setEnabled(!this.enabled);
      this.hooks.onToggle(this.enabled);
    });
    gear.addEventListener("click", () => {
      if (!this.dragged) this.togglePanel();
    });
    this.enableDragging();
    this.setEnabled(true);
    void this.restorePosition();

    // Show only inside a call; the apps navigate without reloading, so keep checking.
    // Re-attach if anything removes us. In Slack, the page script may move us into the
    // huddle's own window; if that window closes, come back here.
    let placedIn: Document | null = null;
    const sync = () => {
      const show = inCall();
      const doc = this.host.ownerDocument;
      const orphaned = doc !== document && (doc.defaultView?.closed ?? true);
      if (show && (!this.host.isConnected || orphaned)) document.documentElement.appendChild(this.host);
      if (!show && this.host.isConnected) this.host.remove();
      if (this.host.isConnected && this.host.ownerDocument !== placedIn) {
        placedIn = this.host.ownerDocument;
        this.listenOn(this.view);
        // Position now that the call's layout exists (Zoom's meeting frame starts out empty).
        void this.restorePosition();
      }
    };
    sync();
    setInterval(sync, 1000);
  }

  /** The window the pill is in: the page's, or Slack's huddle window. */
  private get view(): Window {
    return this.host.ownerDocument.defaultView ?? window;
  }

  private listening = new WeakSet<Window>();

  /** Window-level handlers, added to each window the pill ends up in. */
  private listenOn(win: Window): void {
    if (this.listening.has(win)) return;
    this.listening.add(win);
    win.addEventListener("resize", () => {
      this.clampIntoView();
      if (!this.panel.hidden) this.positionPanel();
    });
    // Close on Escape (the settings page forwards it from inside its frame) or a click elsewhere.
    win.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !this.menu.hidden) this.menu.hidden = true;
      else if (e.key === "Escape" && !this.panel.hidden) this.closePanel();
    });
    win.addEventListener("message", (e) => {
      if (this.frame && e.source === this.frame.contentWindow && e.data?.type === "meet-gestures-close") this.closePanel();
    });
    win.addEventListener("pointerdown", (e) => {
      const inside = e.composedPath().includes(this.host);
      if (!this.panel.hidden && !inside) this.closePanel();
      // A closed shadow root hides our own elements from this path, so only the host shows up.
      if (!this.menu.hidden && !inside) this.menu.hidden = true;
    });
    win.addEventListener("pointermove", (e) => this.onDragMove(e));
    win.addEventListener("pointerup", () => this.onDragEnd());
  }

  setPresets(choice: PresetChoice): void {
    this.choice = choice;
    const active = choice.presets.find((p) => p.id === choice.activeId);
    this.presetName.textContent = active?.name ?? "";
    this.presetButton.setAttribute("aria-label", `Preset: ${active?.name ?? ""}`);
    if (!this.menu.hidden) this.openMenu();
  }

  private openMenu(): void {
    if (!this.choice) return;
    const { presets, activeId, defaultId, blur } = this.choice;
    const blurItem = h(
      "button",
      { type: "button", role: "menuitemcheckbox", "aria-checked": String(blur), class: "separated" },
      h("span", { class: "check", "aria-hidden": "true" }, blur ? "✓" : ""),
      "Blur my background",
    );
    blurItem.addEventListener("click", () => {
      this.menu.hidden = true;
      this.hooks.onToggleBlur(!blur);
    });
    this.menu.replaceChildren(
      h("div", { class: "title" }, PLATFORM === "teams" ? "Preset for Teams calls" : PLATFORM === "slack" ? "Preset for Slack huddles" : "Preset for this meeting"),
      ...presets.map((p) => {
        const item = h(
          "button",
          { type: "button", role: "menuitemradio", "aria-checked": String(p.id === activeId) },
          h("span", { class: "check", "aria-hidden": "true" }, p.id === activeId ? "✓" : ""),
          p.name,
          ...(p.id === defaultId ? [h("span", { class: "note" }, "default")] : []),
        );
        item.addEventListener("click", () => {
          this.menu.hidden = true;
          this.hooks.onPickPreset(p.id);
        });
        return item;
      }),
      blurItem,
    );
    this.menu.hidden = false;
    const r = this.pill.getBoundingClientRect();
    const m = this.menu.getBoundingClientRect();
    const top = r.top - 6 - m.height >= 8 ? r.top - 6 - m.height : r.bottom + 6;
    this.menu.style.top = `${top}px`;
    this.menu.style.left = `${Math.min(Math.max(8, r.left), this.view.innerWidth - m.width - 8)}px`;
    (this.menu.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.pill.classList.toggle("off", !enabled);
    this.toggle.setAttribute("aria-pressed", String(enabled));
    this.toggle.title = `Turn gestures ${enabled ? "off" : "on"} (Alt+Shift+G)`;
    if (!this.flashTimer) this.label.textContent = enabled ? "On" : "Off";
  }

  /** Briefly shows which gesture just fired. */
  flash(gesture: GestureId): void {
    const info = GESTURES.find((g) => g.id === gesture);
    if (!info) return;
    this.label.textContent = `${info.glyph} ${info.name}`;
    this.pill.classList.add("flash");
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.flashTimer = 0;
      this.pill.classList.remove("flash");
      this.setEnabled(this.enabled);
      this.clampIntoView();
    }, 1600);
  }

  private togglePanel(): void {
    if (this.panel.hidden) this.openPanel();
    else this.closePanel();
  }

  private openPanel(): void {
    // Load the settings page on first open, and keep it for later opens in the same meeting.
    const meeting = meetingKey();
    if (this.frame && this.frameMeeting !== meeting) {
      this.frame.remove();
      this.frame = null;
    }
    if (!this.frame) {
      this.frameMeeting = meeting;
      this.frame = document.createElement("iframe");
      this.frame.src = chrome.runtime.getURL(`options.html?embedded${meeting ? `&meeting=${meeting}` : ""}`);
      this.frame.title = "Meet Gestures settings";
      this.panel.append(this.frame);
    }
    this.panel.hidden = false;
    this.positionPanel();
  }

  private closePanel(): void {
    this.panel.hidden = true;
    this.toggle.focus();
  }

  /** Next to the pill: above it if there's room, otherwise below; kept on screen. */
  private positionPanel(): void {
    const pill = this.pill.getBoundingClientRect();
    const height = Math.min(640, this.view.innerHeight - 24);
    this.panel.style.height = `${height}px`;
    const width = Math.min(480, this.view.innerWidth - 24);
    this.panel.style.width = `${width}px`;
    const above = pill.top - 8 - height;
    const top = above >= 12 ? above : Math.min(pill.bottom + 8, this.view.innerHeight - height - 12);
    const left = Math.min(Math.max(12, pill.left), this.view.innerWidth - width - 12);
    this.panel.style.top = `${Math.max(12, top)}px`;
    this.panel.style.left = `${left}px`;
  }

  private dragStart: { x: number; y: number; left: number; top: number } | null = null;

  private enableDragging(): void {
    this.pill.addEventListener("pointerdown", (e) => {
      const r = this.pill.getBoundingClientRect();
      this.dragStart = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
      this.dragged = false;
    });
  }

  private onDragMove(e: PointerEvent): void {
    const start = this.dragStart;
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!this.dragged && Math.hypot(dx, dy) < 5) return;
    if (!this.dragged) {
      this.dragged = true;
      this.pill.classList.add("dragging");
      this.pill.setPointerCapture?.(e.pointerId);
    }
    this.place(start.left + dx, start.top + dy);
  }

  private onDragEnd(): void {
    if (!this.dragStart) return;
    this.dragStart = null;
    this.pill.classList.remove("dragging");
    if (this.dragged) {
      void this.savePosition();
      // Swallow the click that follows a drag, then allow clicks again.
      setTimeout(() => (this.dragged = false), 0);
    }
  }

  private place(left: number, top: number): void {
    const r = this.pill.getBoundingClientRect();
    const maxLeft = this.view.innerWidth - Math.max(r.width, 80) - 4;
    const maxTop = this.view.innerHeight - Math.max(r.height, 36) - 4;
    this.pill.style.left = `${Math.min(Math.max(4, left), maxLeft)}px`;
    this.pill.style.top = `${Math.min(Math.max(4, top), maxTop)}px`;
  }

  private clampIntoView(): void {
    const r = this.pill.getBoundingClientRect();
    this.place(r.left, r.top);
  }

  private async restorePosition(): Promise<void> {
    const stored = (await chrome.storage.local.get(POSITION_KEY))[POSITION_KEY] as { x: number; y: number } | undefined;
    // Default: bottom left. In Meet, above its control bar; in Teams (controls at the
    // top), at the very bottom, right of the app bar.
    const x = stored ? stored.x * this.view.innerWidth : PLATFORM === "teams" ? 84 : 16;
    const y = stored ? stored.y * this.view.innerHeight : this.view.innerHeight - (PLATFORM === "teams" ? 52 : 140);
    this.place(x, y);
  }

  private async savePosition(): Promise<void> {
    const r = this.pill.getBoundingClientRect();
    // Stored as fractions, so it lands in the same place at another window size.
    await chrome.storage.local.set({ [POSITION_KEY]: { x: r.left / this.view.innerWidth, y: r.top / this.view.innerHeight } });
  }
}

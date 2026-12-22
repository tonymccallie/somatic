// Shared pieces for effects: the Effect interface, the layer that runs them, and helpers.
import type { Box, Scene } from "../types.ts";

/** Works with both the page's OffscreenCanvas and the settings page's preview canvas. */
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Effect {
  /**
   * Draws the effect `t` ms after it started, over a frame already on the canvas.
   * `scene` holds smoothed face and hand positions. Returns false once finished.
   */
  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean;
  /** Reworks the camera image itself (zoom, glitch), so it runs before overlays. */
  readonly transformsFrame?: boolean;
}

export const PALETTE = ["#ff4d6d", "#ffb703", "#4cc9f0", "#80ed99", "#b388ff", "#ff8fab", "#f77f00"];
export const EMOJI_FONT = '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';

export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const easeOutCubic = (x: number) => 1 - (1 - clamp01(x)) ** 3;
export const easeOutBack = (x: number) => 1 + 2.7 * (clamp01(x) - 1) ** 3 + 1.7 * (clamp01(x) - 1) ** 2;

/** 0 → 1 over `inMs`, holds, then 1 → 0 over the last `outMs` of `total`. */
export function envelope(t: number, total: number, inMs: number, outMs: number): number {
  return Math.min(clamp01(t / inMs), clamp01((total - t) / outMs));
}

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(clamp01((c + amount * 255) / 255) * 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Face center and size in pixels; the middle of the frame when no face is known. */
export function facePx(scene: Scene, w: number, h: number): { x: number; y: number; fw: number; fh: number; top: number } {
  const f = scene.face;
  if (!f) return { x: w / 2, y: h * 0.42, fw: h * 0.3, fh: h * 0.38, top: h * 0.23 };
  const fw = (f.maxX - f.minX) * w, fh = (f.maxY - f.minY) * h;
  return { x: ((f.minX + f.maxX) / 2) * w, y: ((f.minY + f.maxY) / 2) * h, fw, fh, top: f.minY * h };
}

/** Both eyes in pixels, left of frame first; estimated from the face box when the detector gave none. */
export function eyesPx(scene: Scene, w: number, h: number): { x: number; y: number }[] {
  if (scene.eyes.length >= 2) {
    return scene.eyes.map((e) => ({ x: e.x * w, y: e.y * h })).sort((a, b) => a.x - b.x);
  }
  const f = facePx(scene, w, h);
  const y = f.top + f.fh * 0.38;
  return [{ x: f.x - f.fw * 0.2, y }, { x: f.x + f.fw * 0.2, y }];
}

/** Reusable offscreen copy of the current frame, for effects that redraw the camera image. */
export function snapshot(ctx: Ctx, w: number, h: number, cache: { canvas?: OffscreenCanvas }): OffscreenCanvas {
  if (!cache.canvas || cache.canvas.width !== w || cache.canvas.height !== h) cache.canvas = new OffscreenCanvas(w, h);
  const c = cache.canvas.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  c.drawImage(ctx.canvas, 0, 0);
  return cache.canvas;
}

function lerpBox(a: Box, b: Box, k: number): Box {
  return {
    minX: lerp(a.minX, b.minX, k),
    minY: lerp(a.minY, b.minY, k),
    maxX: lerp(a.maxX, b.maxX, k),
    maxY: lerp(a.maxY, b.maxY, k),
  };
}

/** Holds the running effects and draws them each frame. */
export class EffectsLayer {
  private running: { effect: Effect; start: number }[] = [];
  private target: Scene = { face: null, eyes: [], hands: [], middleFingers: [] };
  private scene: Scene = { face: null, eyes: [], hands: [], middleFingers: [] };

  add(effect: Effect): void {
    this.running.push({ effect, start: performance.now() });
  }

  get active(): boolean {
    return this.running.length > 0;
  }

  /** Positions arrive ~10 times a second; drawing eases toward them so followers don't jitter. */
  setScene(scene: Scene): void {
    this.target = scene;
  }

  draw(ctx: Ctx, w: number, h: number): void {
    const t = this.target;
    const prevEyes = this.scene.eyes;
    this.scene = {
      face: t.face && this.scene.face ? lerpBox(this.scene.face, t.face, 0.25) : t.face,
      eyes: t.eyes.map((e, i) => {
        const p = prevEyes[i];
        return p ? { x: lerp(p.x, e.x, 0.25), y: lerp(p.y, e.y, 0.25) } : e;
      }),
      hands: t.hands,
      middleFingers: t.middleFingers,
    };
    const now = performance.now();
    // Frame-transforming effects first, so overlays land on the reworked image.
    this.running.sort((a, b) => Number(!!b.effect.transformsFrame) - Number(!!a.effect.transformsFrame));
    this.running = this.running.filter(({ effect, start }) => {
      ctx.save();
      try {
        return effect.draw(ctx, w, h, now - start, this.scene);
      } catch (err) {
        console.warn("[somatic] effect failed", err);
        return false;
      } finally {
        ctx.restore();
      }
    });
  }
}

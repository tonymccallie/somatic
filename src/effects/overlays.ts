// Effects drawn over the frame, several of which follow your face or hands.
import type { Scene } from "../types.ts";
import {
  clamp01, easeOutBack, easeOutCubic, envelope, eyesPx, facePx, lerp, pick, rand,
  type Ctx, type Effect,
} from "./core.ts";

/** A dark cloud that hovers over your head and rains on you, with one lightning flash. */
export class RainCloud implements Effect {
  private static readonly DURATION = 5200;
  private drops = Array.from({ length: 70 }, () => ({ x: rand(-0.5, 0.5), offset: rand(0, 1), speed: rand(1.1, 1.6) }));
  /** [dx, dy, radius] as fractions of the cloud width. */
  private puffs = [
    [-0.34, 0.04, 0.16], [-0.16, -0.06, 0.21], [0.06, -0.1, 0.24], [0.28, -0.02, 0.19], [0.42, 0.06, 0.13],
    [-0.2, 0.08, 0.15], [0.02, 0.09, 0.17], [0.22, 0.08, 0.15],
  ] as const;

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    if (t > RainCloud.DURATION) return false;
    const env = envelope(t, RainCloud.DURATION, 400, 700);
    const f = facePx(scene, w, h);
    const cw = Math.max(f.fw * 1.5, w * 0.16);
    const cx = f.x;
    // Well clear of the top of your head, but never off the top of the frame.
    const cy = Math.max(cw * 0.3, f.top - f.fh * 0.75) - (1 - easeOutCubic(t / 600)) * h * 0.3 + Math.sin(t / 400) * h * 0.005;

    // Gloomy tint.
    ctx.fillStyle = `rgba(15,25,45,${0.3 * env})`;
    ctx.fillRect(0, 0, w, h);

    // Rain from under the cloud to the bottom of the frame.
    const top = cy + cw * 0.15;
    const span = h - top;
    ctx.strokeStyle = `rgba(170,200,255,${0.65 * env})`;
    ctx.lineWidth = Math.max(1, h * 0.003);
    ctx.beginPath();
    for (const d of this.drops) {
      const y = top + (((t / 1000) * d.speed + d.offset) % 1) * span;
      const x = cx + d.x * cw * 0.85 + (y - top) * 0.08;
      ctx.moveTo(x, y);
      ctx.lineTo(x + h * 0.006, y + h * 0.04);
    }
    ctx.stroke();

    // Lightning at ~2.2s: a bolt and a flash.
    const lt = t - 2200;
    if (lt > 0 && lt < 260) {
      ctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - lt / 260)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = `rgba(255,250,200,${1 - lt / 260})`;
      ctx.lineWidth = Math.max(2, h * 0.008);
      ctx.beginPath();
      let x = cx - cw * 0.05, y = top;
      ctx.moveTo(x, y);
      for (let i = 0; i < 5; i++) {
        x += (i % 2 ? 1 : -1) * cw * 0.07;
        y += h * 0.07;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // The cloud.
    ctx.globalAlpha = env;
    for (const [dx, dy, r] of this.puffs) {
      const px = cx + dx * cw, py = cy + dy * cw, pr = r * cw;
      const g = ctx.createRadialGradient(px - pr * 0.3, py - pr * 0.4, pr * 0.1, px, py, pr);
      g.addColorStop(0, "#8a8f98");
      g.addColorStop(1, "#3b4048");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }
}

/** Club lasers sweeping from the top corners, pulsing on the beat. */
export class Lasers implements Effect {
  private static readonly DURATION = 5000;
  private static readonly COLORS = ["255,40,80", "40,255,120", "40,200,255", "220,60,255"];
  private beams = Array.from({ length: 10 }, (_, i) => ({
    fromRight: i % 2 === 1,
    base: rand(0.25, 1.25),
    sweep: rand(0.25, 0.5),
    speed: rand(0.8, 1.6),
    phase: rand(0, Math.PI * 2),
    color: pick(Lasers.COLORS),
  }));

  draw(ctx: Ctx, w: number, h: number, t: number): boolean {
    if (t > Lasers.DURATION) return false;
    const env = envelope(t, Lasers.DURATION, 300, 600);
    const s = t / 1000;
    const beat = 0.55 + 0.45 * Math.abs(Math.sin(s * Math.PI * 2)); // 120 bpm
    const len = Math.hypot(w, h) * 1.2;

    ctx.fillStyle = `rgba(40,0,70,${0.28 * env})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const b of this.beams) {
      const ox = b.fromRight ? w : 0;
      // Angle measured downward from the horizontal, mirrored for the right side.
      const a = b.base + Math.sin(s * b.speed + b.phase) * b.sweep;
      const ang = b.fromRight ? Math.PI - a : a;
      const ex = ox + Math.cos(ang) * len, ey = Math.sin(ang) * len;
      for (const [width, alpha] of [[0.025, 0.12], [0.009, 0.35], [0.003, 0.9]] as const) {
        ctx.strokeStyle = `rgba(${b.color},${alpha * env * beat})`;
        ctx.lineWidth = Math.max(1, h * width);
        ctx.beginPath();
        ctx.moveTo(ox, 0);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
    // Glow where the beams come from.
    for (const ox of [0, w]) {
      const g = ctx.createRadialGradient(ox, 0, 0, ox, 0, h * 0.18);
      g.addColorStop(0, `rgba(255,255,255,${0.6 * env})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(ox - h * 0.18, 0, h * 0.36, h * 0.18);
    }
    return true;
  }
}

/** Darkens everything but a soft circle that follows your face. */
export class Spotlight implements Effect {
  private static readonly DURATION = 4500;

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    if (t > Spotlight.DURATION) return false;
    const env = envelope(t, Spotlight.DURATION, 350, 700);
    const f = facePx(scene, w, h);
    // Irises in from wide open.
    const r = lerp(Math.hypot(w, h), Math.max(f.fw, f.fh) * 0.85, easeOutCubic(t / 700));
    const g = ctx.createRadialGradient(f.x, f.y, r * 0.75, f.x, f.y, r * 1.25);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${0.85 * env})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Warm light inside the circle.
    const warm = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
    warm.addColorStop(0, `rgba(255,230,170,${0.12 * env})`);
    warm.addColorStop(1, "rgba(255,230,170,0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);
    return true;
  }
}

function star(ctx: Ctx, x: number, y: number, r: number, rot: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const b = a + Math.PI / 4;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(b) * r * 0.28, Math.sin(b) * r * 0.28);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Twinkling stars around your hands (or your face, if no hands are visible). */
export class Sparkles implements Effect {
  private static readonly SPAWN_MS = 3000;
  private static readonly LIFE = 750;
  private static readonly COLORS = ["#ffffff", "#fff3b0", "#ffd166", "#bde0fe"];
  private sparks: { x: number; y: number; born: number; size: number; rot: number; color: string }[] = [];
  private lastT = 0;

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    const dt = Math.min(100, t - this.lastT);
    this.lastT = t;
    if (t < Sparkles.SPAWN_MS) {
      for (let n = Math.round(dt * 0.12); n > 0; n--) this.spawn(t, w, h, scene);
    }
    this.sparks = this.sparks.filter((s) => t - s.born < Sparkles.LIFE);
    ctx.globalCompositeOperation = "lighter";
    for (const s of this.sparks) {
      const p = (t - s.born) / Sparkles.LIFE;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.fillStyle = s.color;
      star(ctx, s.x, s.y, s.size * Math.sin(p * Math.PI), s.rot + p);
    }
    return t < Sparkles.SPAWN_MS || this.sparks.length > 0;
  }

  private spawn(t: number, w: number, h: number, scene: Scene): void {
    let x: number, y: number;
    const hand = scene.hands.length && Math.random() < 0.75 ? pick(scene.hands) : null;
    if (hand) {
      const pad = 0.25;
      const bw = hand.maxX - hand.minX, bh = hand.maxY - hand.minY;
      x = rand(hand.minX - bw * pad, hand.maxX + bw * pad) * w;
      y = rand(hand.minY - bh * pad, hand.maxY + bh * pad) * h;
    } else {
      // On a loose ring around the face.
      const f = facePx(scene, w, h);
      const a = rand(0, Math.PI * 2), k = rand(0.65, 1.1);
      x = f.x + Math.cos(a) * f.fw * k;
      y = f.y + Math.sin(a) * f.fh * k;
    }
    this.sparks.push({ x, y, born: t, size: rand(0.012, 0.03) * h, rot: rand(0, 1), color: pick(Sparkles.COLORS) });
  }
}

/** Colored lights sweep the room while the color shifts. */
export class Disco implements Effect {
  private static readonly DURATION = 6000;
  private spots = Array.from({ length: 16 }, (_, i) => ({
    orbit: rand(0.15, 0.6),
    speed: rand(0.4, 0.9) * (i % 2 ? 1 : -1),
    phase: rand(0, Math.PI * 2),
    hue: (i * 360) / 16,
    size: rand(0.05, 0.1),
  }));

  draw(ctx: Ctx, w: number, h: number, t: number): boolean {
    if (t > Disco.DURATION) return false;
    const env = envelope(t, Disco.DURATION, 500, 800);
    const s = t / 1000;
    // The lights circle a point above the frame's center.
    const bx = w / 2;
    const by = h * 0.14;

    // Color wash.
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = `hsla(${(s * 90) % 360},100%,50%,${0.3 * env})`;
    ctx.fillRect(0, 0, w, h);

    // Light spots, flattened as if hitting walls.
    ctx.globalCompositeOperation = "lighter";
    for (const sp of this.spots) {
      const a = s * sp.speed + sp.phase;
      const x = bx + Math.cos(a) * sp.orbit * w * 1.4;
      const y = by + h * 0.4 + Math.sin(a) * sp.orbit * h;
      const rr = sp.size * h;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, `hsla(${sp.hue + s * 40},100%,70%,${0.55 * env})`);
      g.addColorStop(1, `hsla(${sp.hue + s * 40},100%,60%,0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rr * 1.3, rr, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    return true;
  }
}

/** A cartoon thought bubble above your head with animated dots. */
export class ThoughtBubble implements Effect {
  private static readonly DURATION = 3800;
  private static readonly PUFFS = [
    [-0.36, 0.05, 0.3], [-0.15, -0.18, 0.34], [0.14, -0.2, 0.34], [0.36, 0.02, 0.3], [0.12, 0.2, 0.3], [-0.15, 0.2, 0.3],
  ] as const;

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    if (t > ThoughtBubble.DURATION) return false;
    const leave = clamp01((t - (ThoughtBubble.DURATION - 400)) / 400);
    const f = facePx(scene, w, h);
    const bw = Math.max(f.fw * 1.5, w * 0.18);
    const bx = Math.min(w - bw * 0.55, Math.max(bw * 0.55, f.x + f.fw * 0.85));
    const by = Math.max(bw * 0.5, f.top - f.fh * 0.25);
    ctx.globalAlpha = 1 - leave;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#555";
    ctx.lineWidth = Math.max(2, h * 0.005);

    // Trail of little circles from your head to the bubble, appearing in turn.
    const trail = [[0.2, 0.04], [0.45, 0.055], [0.7, 0.075]] as const;
    trail.forEach(([k, r], i) => {
      const s = easeOutBack((t - i * 120) / 250);
      if (s <= 0) return;
      const x = lerp(f.x + f.fw * 0.3, bx - bw * 0.25, k), y = lerp(f.top, by + bw * 0.25, k);
      ctx.beginPath();
      ctx.arc(x, y, r * bw * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    const s = easeOutBack((t - 380) / 350);
    if (s <= 0) return true;
    // Outline every puff, then fill them all, so only the outer edge shows.
    const puffs = ThoughtBubble.PUFFS.map(([dx, dy, r]) => [bx + dx * bw * s, by + dy * bw * 0.6 * s, r * bw * s] as const);
    for (const [x, y, r] of puffs) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
    for (const [x, y, r] of puffs) { ctx.beginPath(); ctx.arc(x, y, r - ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); }

    // "..." bouncing in sequence.
    ctx.fillStyle = "#555";
    for (let i = 0; i < 3; i++) {
      const bounce = Math.max(0, Math.sin(t / 180 - i * 0.9)) * bw * 0.05;
      ctx.beginPath();
      ctx.arc(bx + (i - 1) * bw * 0.2, by - bounce, bw * 0.045 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }
}

/** The edges of the frame darken and pulse like a heartbeat. */
export class VignettePulse implements Effect {
  private static readonly DURATION = 3600;

  draw(ctx: Ctx, w: number, h: number, t: number): boolean {
    if (t > VignettePulse.DURATION) return false;
    const env = envelope(t, VignettePulse.DURATION, 300, 600);
    // Lub-dub every 850ms.
    const c = (t % 850) / 850;
    const beat = Math.max(Math.exp(-((c - 0.05) ** 2) / 0.002), 0.7 * Math.exp(-((c - 0.25) ** 2) / 0.002));
    const inner = Math.min(w, h) * (0.42 - 0.08 * beat);
    const g = ctx.createRadialGradient(w / 2, h / 2, inner, w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, "rgba(40,0,0,0)");
    g.addColorStop(1, `rgba(40,0,0,${env * (0.55 + 0.35 * beat)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return true;
  }
}

/** Cartoon tears: drops well up at your eyes, then gush out in arcing streams. */
export class Tears implements Effect {
  private static readonly EMIT_MS = 4200;
  private drops: { eye: number; born: number; vx: number; vy: number; size: number }[] = [];
  private lastT = 0;

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    const scale = Math.min(w, h);
    const eyes = eyesPx(scene, w, h);
    const dt = Math.min(100, t - this.lastT);
    this.lastT = t;

    // A few drops while welling up, then full streams.
    if (t < Tears.EMIT_MS) {
      const rate = t < 700 ? 0.006 : 0.07; // drops per ms per eye
      for (let eye = 0; eye < 2; eye++) {
        for (let n = 0; n < dt * rate || Math.random() < (dt * rate) % 1; n++) {
          if (n > 20) break;
          const side = eye === 0 ? -1 : 1;
          const gush = t < 700 ? 0.15 : 1;
          this.drops.push({
            eye,
            born: t - rand(0, dt),
            vx: side * rand(0.15, 0.4) * gush * scale,
            vy: rand(-0.25, 0) * gush * scale,
            size: rand(0.008, 0.016) * scale,
          });
        }
      }
    }

    const g = 1.6 * scale;
    this.drops = this.drops.filter((d) => {
      const a = (t - d.born) / 1000;
      const e = eyes[d.eye]!;
      const x = e.x + d.vx * a, y = e.y + d.vy * a + 0.5 * g * a * a;
      if (y > h + 20) return false;
      // Point the drop along its direction of travel.
      const angle = Math.atan2(d.vy + g * a, d.vx) - Math.PI / 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const r = d.size;
      const grad = ctx.createRadialGradient(-r * 0.3, r * 0.2, r * 0.1, 0, 0, r * 1.2);
      grad.addColorStop(0, "rgba(255,255,255,0.95)");
      grad.addColorStop(0.35, "rgba(150,210,255,0.9)");
      grad.addColorStop(1, "rgba(70,150,235,0.85)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI);
      ctx.quadraticCurveTo(-r, -r * 1.2, 0, -r * 2.4);
      ctx.quadraticCurveTo(r, -r * 1.2, r, 0);
      ctx.fill();
      ctx.restore();
      return true;
    });

    // A shine pooling at each eye while it's going.
    if (t < Tears.EMIT_MS) {
      for (const e of eyes) {
        const r = scale * 0.03 * clamp01(t / 500);
        const pool = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, r);
        pool.addColorStop(0, "rgba(200,235,255,0.8)");
        pool.addColorStop(1, "rgba(120,190,255,0)");
        ctx.fillStyle = pool;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + r * 0.2, r * 1.3, r * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return t < Tears.EMIT_MS || this.drops.length > 0;
  }
}

/**
 * Everything's on fire and you're calm about it: flames climb the sides of the
 * room, smoke gathers along the ceiling, embers drift up, and a speech bubble
 * by your face says "This is fine."
 */
export class ThisIsFine implements Effect {
  private static readonly DURATION = 6500;
  private readonly flames = Array.from({ length: 22 }, (_, i) => ({
    x: (i + rand(-0.25, 0.25)) / 21,
    phase: rand(0, Math.PI * 2),
    speed: rand(0.0009, 0.0015),
    width: rand(0.07, 0.1),
    curl: Math.random() < 0.5 ? -1 : 1,
  }));
  private readonly embers = Array.from({ length: 28 }, () => ({
    x: rand(0, 1), phase: rand(0, 1), speed: rand(0.000025, 0.00005), size: rand(0.004, 0.008), drift: rand(0, Math.PI * 2),
  }));
  private readonly smoke = Array.from({ length: 14 }, (_, i) => ({ x: i / 13, r: rand(0.09, 0.15), phase: rand(0, Math.PI * 2) }));

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    if (t > ThisIsFine.DURATION) return false;
    const env = envelope(t, ThisIsFine.DURATION, 900, 800);
    // The fire builds over the first two seconds.
    const grow = easeOutCubic(t / 2800) * env;

    // Warm, smoky tint over the whole room.
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = `rgba(255, 150, 80, ${0.5 * env})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";

    // Smoke along the ceiling, lowering as the fire grows.
    const smokeDepth = h * (0.06 + 0.13 * grow);
    const haze = ctx.createLinearGradient(0, 0, 0, smokeDepth * 1.6);
    haze.addColorStop(0, `rgba(40, 34, 32, ${0.75 * env})`);
    haze.addColorStop(1, "rgba(40, 34, 32, 0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, w, smokeDepth * 1.6);
    for (const s of this.smoke) {
      const x = (s.x + t * 0.000005 * (s.phase > 3 ? 1 : -1)) * w;
      const y = smokeDepth * (0.6 + 0.25 * Math.sin(t / 3600 + s.phase));
      const r = s.r * w;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(55, 48, 45, ${0.5 * env})`);
      g.addColorStop(1, "rgba(55, 48, 45, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Cartoon flames: flat red, orange, and yellow layers, one dark outline around
    // the whole fire. Tall at the edges, low in the middle so they don't cover you.
    const shapes = this.flames.map((f) => {
      const edge = Math.abs(f.x - 0.5) * 2;
      const flicker = 0.85 + 0.15 * Math.sin(t * f.speed + f.phase);
      return {
        x: f.x * w,
        fh: h * (0.05 + 0.55 * edge ** 1.8) * flicker * grow,
        fw: w * f.width * (0.7 + 0.5 * edge),
        sway: Math.sin(t / 1800 + f.phase) * 0.25,
        curl: f.curl,
      };
    }).filter((f) => f.fh > 2);
    const tongue = (f: (typeof shapes)[number], scale: number, grow = 0) => {
      const hh = f.fh * scale, ww = f.fw * (0.3 + 0.7 * scale) + grow * 2;
      const tipX = f.x + f.sway * f.fw + f.curl * ww * 0.25, tipY = h - hh - grow;
      ctx.beginPath();
      ctx.moveTo(f.x - ww / 2, h + 4);
      // A round bulb low down, narrowing to a tip that hooks to one side.
      ctx.bezierCurveTo(f.x - ww * 1.05, h - hh * 0.5, f.x - ww * 0.2 + f.sway * f.fw, h - hh * 0.62, tipX, tipY);
      ctx.bezierCurveTo(f.x + ww * 0.3 + f.sway * f.fw, h - hh * 0.6, f.x + ww * 1.05, h - hh * 0.5, f.x + ww / 2, h + 4);
      ctx.closePath();
    };
    const line = Math.max(2.5, h * 0.008);
    ctx.fillStyle = "#5a1206";
    for (const f of shapes) { tongue(f, 1, line); ctx.fill(); }
    for (const [scale, color] of [[1, "#e8401c"], [0.62, "#ff9419"], [0.3, "#ffd83d"]] as const) {
      ctx.fillStyle = color;
      for (const f of shapes) { tongue(f, scale); ctx.fill(); }
    }

    // Glow along the floor.
    ctx.globalCompositeOperation = "lighter";
    const glow = ctx.createLinearGradient(0, h, 0, h * 0.55);
    glow.addColorStop(0, `rgba(255, 110, 30, ${0.3 * grow})`);
    glow.addColorStop(1, "rgba(255, 120, 30, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, h * 0.55, w, h * 0.45);

    ctx.globalCompositeOperation = "source-over";
    // Chunky embers drifting up: little diamonds, cartoon style.
    for (const e of this.embers) {
      const k = (e.phase + t * e.speed) % 1;
      const y = h * (1 - k * 0.85);
      const x = (e.x + Math.sin(k * 5 + e.drift) * 0.03) * w;
      const r = e.size * h * (1 - k * 0.5);
      ctx.globalAlpha = (1 - k) * grow;
      ctx.fillStyle = k < 0.4 ? "#ffd83d" : "#ff9419";
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.7, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.7, y);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // "This is fine." beside your face, once the fire is going.
    const pop = easeOutBack((t - 1800) / 400) * (1 - clamp01((t - (ThisIsFine.DURATION - 600)) / 500));
    if (pop <= 0) return true;
    const f = facePx(scene, w, h);
    const size = Math.max(16, h * 0.06);
    ctx.font = `700 ${size}px "Comic Neue", "Comic Sans MS", "Chalkboard SE", system-ui, sans-serif`;
    const text = "This is fine.";
    const tw = ctx.measureText(text).width;
    const bw = tw + size * 1.2, bh = size * 1.8;
    // Right of the face if there's room, else left; level with the eyes.
    const right = f.x + f.fw * 0.75 + bw < w - 8;
    const bx = right ? f.x + f.fw * 0.75 : Math.max(8, f.x - f.fw * 0.75 - bw);
    const by = Math.max(smokeDepth * 0.3, f.y - f.fh * 0.55 - bh);
    const mouth = { x: f.x + (right ? 0.15 : -0.15) * f.fw, y: f.y + f.fh * 0.2 };
    ctx.save();
    ctx.translate(bx + bw / 2, by + bh / 2);
    ctx.scale(pop, pop);
    ctx.translate(-(bx + bw / 2), -(by + bh / 2));
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#222";
    ctx.lineWidth = Math.max(2, size * 0.09);
    // Short tail pointing toward your mouth, drawn as one outlined wedge.
    const tx = right ? bx + bw * 0.25 : bx + bw * 0.75;
    const ang = Math.atan2(mouth.y - (by + bh), mouth.x - tx);
    const tipX = tx + Math.cos(ang) * size * 1.1, tipY = by + bh + Math.max(size * 0.5, Math.sin(ang) * size * 1.1);
    ctx.beginPath();
    ctx.moveTo(tx - size * 0.3, by + bh - ctx.lineWidth * 1.5);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tx + size * 0.3, by + bh - ctx.lineWidth * 1.5);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, bh * 0.45);
    ctx.fill();
    // Re-stroke the bubble except where the tail joins it.
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx - size * 0.3 + ctx.lineWidth, by + bh - ctx.lineWidth * 1.5);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tx + size * 0.3 - ctx.lineWidth, by + bh - ctx.lineWidth * 1.5);
    ctx.fill();
    ctx.fillStyle = "#222";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, bx + bw / 2, by + bh / 2 + size * 0.05);
    ctx.restore();
    return true;
  }
}

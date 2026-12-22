// Effects built from text and line drawings.
import type { Scene } from "../types.ts";
import { envelope, facePx, pick, rand, type Ctx, type Effect } from "./core.ts";

// Half-width katakana, digits, and a few symbols.
const GLYPHS = "ｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789Z:.=*+-<>¦";

/** Green-tinted video with columns of glowing characters raining down. */
export class CodeRain implements Effect {
  private static readonly DURATION = 5500;
  private columns: { speed: number; offset: number; length: number; chars: string[] }[] = [];
  private cols = 0;

  draw(ctx: Ctx, w: number, h: number, t: number): boolean {
    if (t > CodeRain.DURATION) return false;
    const env = envelope(t, CodeRain.DURATION, 500, 900);
    const size = Math.max(10, Math.round(h / 32));
    const rows = Math.ceil(h / size);
    this.layout(Math.ceil(w / size), rows);

    // Turn the video green and a little darker.
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = `rgba(40,255,90,${0.75 * env})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `rgba(0,12,0,${0.45 * env})`;
    ctx.fillRect(0, 0, w, h);

    ctx.font = `${size}px "MS Gothic","Hiragino Kaku Gothic Pro","Noto Sans Mono CJK JP","Noto Sans CJK JP",monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const s = t / 1000;
    this.columns.forEach((c, i) => {
      // Row of the bright leading character; wraps around past the bottom.
      const head = Math.floor((s * c.speed + c.offset) % (rows + c.length));
      // A few characters change as they fall.
      if (Math.random() < 0.08) c.chars[Math.floor(Math.random() * rows)] = pick([...GLYPHS]);
      for (let k = 0; k < c.length; k++) {
        const row = head - k;
        if (row < 0 || row >= rows) continue;
        const fade = 1 - k / c.length;
        ctx.fillStyle = k === 0 ? `rgba(220,255,220,${env})` : `rgba(60,255,110,${env * fade * 0.9})`;
        ctx.fillText(c.chars[row]!, i * size + size / 2, row * size);
      }
    });
    return true;
  }

  private layout(cols: number, rows: number): void {
    if (cols === this.cols) return;
    this.cols = cols;
    this.columns = Array.from({ length: cols }, () => ({
      speed: rand(8, 22), // rows per second
      offset: rand(-rows, rows),
      length: Math.floor(rand(6, 22)),
      chars: Array.from({ length: rows }, () => pick([...GLYPHS])),
    }));
  }
}

const FORMULAS = [
  "a² + b² = c²", "∫ x² dx = x³/3", "e^(iπ) + 1 = 0", "sin²θ + cos²θ = 1", "x = (−b ± √(b²−4ac)) / 2a",
  "∑ 1/n² = π²/6", "dy/dx", "lim x→0 sin x / x", "∂f/∂x", "A = πr²", "f′(x) = 2x", "√2 ≈ 1.414",
  "Δx · Δp ≥ ℏ/2", "E = mc²", "log₂ 8 = 3", "∞", "θ = 45°", "2 + 2 = 5?", "x ≠ y", "∇ · E = ρ/ε₀",
];

type Sketch = "triangle" | "parabola" | "circle" | "angle";

/** Equations and geometry drifting around your head, as in the confused-math meme. */
export class MathEquations implements Effect {
  private static readonly DURATION = 5000;
  private items = Array.from({ length: 16 }, (_, i) => ({
    kind: i % 3 === 2 ? pick<Sketch>(["triangle", "parabola", "circle", "angle"]) : pick(FORMULAS),
    // Placement relative to the face: a ring around the head, some across the face.
    angle: rand(0, Math.PI * 2),
    dist: rand(0.3, 1.5),
    drift: { x: rand(-0.03, 0.03), y: rand(-0.04, -0.01) },
    delay: rand(0, 2200),
    life: rand(1800, 2800),
    size: rand(0.045, 0.075),
    tilt: rand(-0.25, 0.25),
  }));

  draw(ctx: Ctx, w: number, h: number, t: number, scene: Scene): boolean {
    if (t > MathEquations.DURATION) return false;
    const env = envelope(t, MathEquations.DURATION, 400, 700);
    const f = facePx(scene, w, h);

    // Dazed haze.
    ctx.fillStyle = `rgba(255,255,255,${0.12 * env})`;
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const it of this.items) {
      const p = (t - it.delay) / it.life;
      if (p < 0 || p > 1) continue;
      const alpha = Math.sin(p * Math.PI) * env;
      const s = t / 1000;
      const x = f.x + Math.cos(it.angle) * f.fw * it.dist * 1.6 + it.drift.x * w * s;
      const y = f.y + Math.sin(it.angle) * f.fh * it.dist + it.drift.y * h * s;
      const size = it.size * h;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(it.tilt);
      // A dark halo under white strokes keeps them readable on any background.
      ctx.shadowColor = `rgba(0,0,0,${0.6 * alpha})`;
      ctx.shadowBlur = size * 0.25;
      ctx.fillStyle = ctx.strokeStyle = `rgba(255,255,255,${0.9 * alpha})`;
      ctx.lineWidth = Math.max(1.5, size * 0.06);
      if (isSketch(it.kind)) sketch(ctx, it.kind, size * 2.2);
      else {
        ctx.font = `italic ${Math.round(size)}px "Cambria Math","STIX Two Math","Times New Roman",serif`;
        ctx.fillText(it.kind, 0, 0);
      }
      ctx.restore();
    }
    return true;
  }
}

function isSketch(k: string): k is Sketch {
  return k === "triangle" || k === "parabola" || k === "circle" || k === "angle";
}

/** Small labelled geometry drawings, centered on the origin, about `s` across. */
function sketch(ctx: Ctx, kind: Sketch, s: number): void {
  const label = (text: string, x: number, y: number) => {
    ctx.font = `italic ${Math.round(s * 0.2)}px "Times New Roman",serif`;
    ctx.fillText(text, x, y);
  };
  ctx.beginPath();
  switch (kind) {
    case "triangle":
      ctx.moveTo(-s / 2, s / 3);
      ctx.lineTo(s / 2, s / 3);
      ctx.lineTo(-s / 2, -s / 3);
      ctx.closePath();
      ctx.stroke();
      ctx.strokeRect(-s / 2, s / 3 - s * 0.1, s * 0.1, s * 0.1); // right angle
      label("a", -s / 2 - s * 0.1, 0);
      label("b", 0, s / 3 + s * 0.13);
      label("c", s * 0.08, -s * 0.08);
      break;
    case "parabola":
      ctx.moveTo(-s / 2, 0);
      ctx.lineTo(s / 2, 0);
      ctx.moveTo(0, -s / 2);
      ctx.lineTo(0, s / 2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) {
        const x = -s * 0.4 + (i / 20) * s * 0.8;
        const y = s * 0.35 - ((x / (s * 0.4)) ** 2) * s * 0.7;
        if (i) ctx.lineTo(x, -y + s * 0.1); else ctx.moveTo(x, -y + s * 0.1);
      }
      ctx.stroke();
      label("y = x²", s * 0.3, -s * 0.4);
      break;
    case "circle":
      ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2);
      ctx.moveTo(0, 0);
      ctx.lineTo(s * 0.35 * Math.cos(-0.6), s * 0.35 * Math.sin(-0.6));
      ctx.stroke();
      label("r", s * 0.17, -s * 0.2);
      break;
    case "angle":
      ctx.moveTo(s / 2, 0);
      ctx.lineTo(-s / 2, 0);
      ctx.lineTo(s * 0.3, -s * 0.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-s / 2, 0, s * 0.25, -0.51, 0);
      ctx.stroke();
      label("θ", -s * 0.15, -s * 0.08);
      break;
  }
}

// Background blur done by the extension itself, so effects can be drawn sharp on top
// in every app (Zoom blurs after us, in its own worker). The recognizer returns a person
// mask ~20 times a second; each camera frame is drawn blurred, then the person is drawn
// sharp through the latest mask.

/** Past this, the mask is too old to trust (the recognizer stalled or blur just started). */
const MASK_MAX_AGE_MS = 1000;
/** The background is blurred at 1/DOWNSCALE size: cheap, and very soft once scaled back up. */
const DOWNSCALE = 8;

export class BackgroundBlur {
  private mask = new OffscreenCanvas(1, 1);
  private maskCtx = this.mask.getContext("2d")!;
  private small = new OffscreenCanvas(1, 1);
  private smallCtx = this.small.getContext("2d")!;
  private soft = new OffscreenCanvas(1, 1);
  private softCtx = this.soft.getContext("2d")!;
  private person = new OffscreenCanvas(1, 1);
  private personCtx = this.person.getContext("2d")!;
  private maskAt = -Infinity;

  /** Whether a recent enough mask is available to blur with. */
  get ready(): boolean {
    return performance.now() - this.maskAt < MASK_MAX_AGE_MS;
  }

  /** Person confidence per pixel, 0-255. */
  setMask(confidence: Uint8Array, width: number, height: number): void {
    if (this.mask.width !== width || this.mask.height !== height) {
      this.mask.width = width;
      this.mask.height = height;
    }
    const img = new ImageData(width, height);
    for (let i = 0; i < confidence.length; i++) img.data[i * 4 + 3] = confidence[i]!;
    this.maskCtx.putImageData(img, 0, 0);
    this.maskAt = performance.now();
  }

  /** Draws `frame` onto `ctx` with the background blurred. */
  draw(ctx: OffscreenCanvasRenderingContext2D, frame: CanvasImageSource, w: number, h: number): void {
    const sw = Math.max(2, Math.round(w / DOWNSCALE)), sh = Math.max(2, Math.round(h / DOWNSCALE));
    fit(this.small, sw, sh);
    fit(this.soft, sw, sh);
    fit(this.person, w, h);

    // Background: shrink, blur, and scale back up. Drawn a little oversized so the
    // blur doesn't pull in transparent (dark) edges.
    this.smallCtx.drawImage(frame, 0, 0, sw, sh);
    this.softCtx.filter = "blur(2px)";
    this.softCtx.drawImage(this.small, -3, -3, sw + 6, sh + 6);
    this.softCtx.filter = "none";
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.soft, 0, 0, w, h);

    // Person: the sharp frame, cut out by the mask (feathered a little).
    const p = this.personCtx;
    p.globalCompositeOperation = "source-over";
    p.clearRect(0, 0, w, h);
    p.drawImage(frame, 0, 0, w, h);
    p.globalCompositeOperation = "destination-in";
    p.filter = `blur(${Math.max(1, Math.round(w / 640))}px)`;
    p.drawImage(this.mask, 0, 0, w, h);
    p.filter = "none";
    p.globalCompositeOperation = "source-over";
    ctx.drawImage(this.person, 0, 0);
  }
}

function fit(c: OffscreenCanvas, w: number, h: number): void {
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
}

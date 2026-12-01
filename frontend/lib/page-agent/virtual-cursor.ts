/**
 * VirtualCursor — Geodesic Kinematic Cursor & Mathematical Symmetry Canvas
 *
 * Uses Golden-Ratio Cubic Bézier geodesics, Minimum-Jerk Quintic timing,
 * RK4 harmonic stabilization, Gaussian-attenuated luminous wakes,
 * D_8 standing-wave interference ripples, and Lamé superellipse target locks.
 */

import "./cursor.css";
import {
  PHI,
  INV_PHI,
  createGoldenGeodesic,
  sampleGeodesic,
  quinticEase,
  stepSpringRK4,
  type GeodesicCurve,
  type SpringState,
} from "./math-engine";

export interface CursorMoveOptions {
  label?: string;
  durationMs?: number;
  highlight?: boolean;
}

interface TrailSample {
  x: number;
  y: number;
  bornAt: number;
}

interface WavefrontPulse {
  x: number;
  y: number;
  bornAt: number;
  durationMs: number;
  maxRadius: number;
  kind: "click" | "keystroke";
}

interface TargetLockRect {
  left: number;
  top: number;
  width: number;
  height: number;
  lockedAt: number;
}

export class VirtualCursor {
  private layer: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cursorEl: HTMLDivElement | null = null;
  private gimbalEl: HTMLDivElement | null = null;
  private badgeEl: HTMLDivElement | null = null;

  private dpr = 1;
  private width = 0;
  private height = 0;

  // Spatial position & RK4 spring channels for smooth target lock & banking
  private currentX = 0;
  private currentY = 0;
  private bankSpring: SpringState = { value: 0, velocity: 0 };

  // Active geodesic flight state
  private activeGeodesic: GeodesicCurve | null = null;
  private flightStartMs = 0;
  private flightDurationMs = 520;
  private flightTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private resolveMovePromise: (() => void) | null = null;
  private targetElementRef: HTMLElement | null = null;
  private lastRealPointer: { x: number; y: number; initialized: boolean } = {
    x: 0,
    y: 0,
    initialized: false,
  };
  private hasPositionedOnce = false;

  // Real-time Canvas2D mathematical primitives
  private trail: TrailSample[] = [];
  private pulses: WavefrontPulse[] = [];
  private targetLock: TargetLockRect | null = null;
  private animFrameId: number | null = null;
  private lastFrameMs = 0;
  private isVisible = false;
  private isAnimating = false;
  private resizeHandler: (() => void) | null = null;
  private pointerTrackHandler: ((e: PointerEvent) => void) | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      this.initDom();
    }
  }

  private initDom(): void {
    if (typeof document === "undefined") return;
    if (this.layer && this.layer.isConnected && this.cursorEl && this.canvas) return;

    const existing = document.getElementById("polaris-virtual-cursor-layer");
    if (existing) existing.remove();

    this.layer = document.createElement("div");
    this.layer.id = "polaris-virtual-cursor-layer";
    this.layer.className = "polaris-virtual-cursor-layer";
    this.layer.style.display = "none";
    this.layer.setAttribute("data-agent-internal", "true");

    // 1. High-DPI Mathematical Field Canvas (Trail, Tether, Superellipse Lock, Wavefronts)
    this.canvas = document.createElement("canvas");
    this.canvas.className = "polaris-math-canvas";
    this.canvas.setAttribute("data-agent-internal", "true");
    this.layer.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");

    // 2. Crystalline Astrolabe Pointer
    this.cursorEl = document.createElement("div");
    this.cursorEl.className = "polaris-ai-cursor";
    this.cursorEl.setAttribute("data-agent-internal", "true");

    this.gimbalEl = document.createElement("div");
    this.gimbalEl.className = "polaris-cursor-gimbal";
    this.gimbalEl.innerHTML = `
      <span class="polaris-cursor-orbit"></span>
      <svg class="polaris-cursor-svg" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="polarisPrismFill" x1="3" y1="2" x2="22" y2="25" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#eef4ff" />
            <stop offset="42%" stop-color="#7dd3fc" />
            <stop offset="100%" stop-color="#3b82f6" />
          </linearGradient>
          <linearGradient id="polarisInnerFacet" x1="4" y1="4" x2="15" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#0a1026" />
            <stop offset="100%" stop-color="#1e2952" />
          </linearGradient>
        </defs>
        <!-- Outer crystalline spearhead -->
        <path
          d="M4 3L24.5 13.8L15.1 15.8L11.2 25.2L4 3Z"
          fill="url(#polarisInnerFacet)"
          stroke="url(#polarisPrismFill)"
          stroke-width="1.45"
          stroke-linejoin="round"
        />
        <!-- Golden-ratio internal median spine -->
        <path
          d="M4.6 3.8L14.8 15.4"
          stroke="#e9c87b"
          stroke-width="0.9"
          stroke-opacity="0.88"
          stroke-linecap="round"
        />
        <!-- Focal vertex star point -->
        <circle cx="4" cy="3" r="1.8" fill="#eef4ff" />
      </svg>
    `;
    this.cursorEl.appendChild(this.gimbalEl);

    // 3. Telemetry Pill
    this.badgeEl = document.createElement("div");
    this.badgeEl.className = "polaris-cursor-badge";
    this.badgeEl.setAttribute("data-agent-internal", "true");
    this.cursorEl.appendChild(this.badgeEl);

    this.layer.appendChild(this.cursorEl);
    document.body.appendChild(this.layer);

    this.resizeCanvas();
    if (!this.resizeHandler) {
      this.resizeHandler = () => this.resizeCanvas();
      window.addEventListener("resize", this.resizeHandler);
    }
    if (!this.pointerTrackHandler) {
      this.pointerTrackHandler = (e: PointerEvent) => {
        if (e.isTrusted) {
          this.lastRealPointer = { x: e.clientX, y: e.clientY, initialized: true };
        }
      };
      window.addEventListener("pointermove", this.pointerTrackHandler, { passive: true });
    }

    if (!this.hasPositionedOnce) {
      this.currentX = this.lastRealPointer.initialized
        ? this.lastRealPointer.x
        : window.innerWidth * 0.5;
      this.currentY = this.lastRealPointer.initialized
        ? this.lastRealPointer.y
        : window.innerHeight * 0.72;
    }
    this.updatePointerDom();
  }

  private resizeCanvas(): void {
    if (!this.canvas || typeof window === "undefined") return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  private updatePointerDom(): void {
    if (!this.cursorEl) return;
    this.cursorEl.style.left = `${this.currentX.toFixed(2)}px`;
    this.cursorEl.style.top = `${this.currentY.toFixed(2)}px`;

    if (this.gimbalEl && !this.cursorEl.classList.contains("clicking")) {
      this.gimbalEl.style.transform = `rotate(${this.bankSpring.value.toFixed(2)}deg)`;
    }
  }

  private renderMathematicalOverlay(now: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Subtle Dihedral Corner Astrolabe Viewfinder Ticks
    this.drawCornerAstrolabeTicks(ctx, now);

    // 2. Gaussian-Decaying Geodesic Ribbon Wake
    this.drawLuminousTrail(ctx, now);

    // 3. Lamé Superellipse Target Caliper + Polar Vector Tether
    if (this.targetElementRef && this.targetElementRef.isConnected && this.targetLock) {
      const liveRect = this.targetElementRef.getBoundingClientRect();
      if (liveRect.width >= 4 && liveRect.height >= 4) {
        this.targetLock.left = liveRect.left;
        this.targetLock.top = liveRect.top;
        this.targetLock.width = liveRect.width;
        this.targetLock.height = liveRect.height;
      }
    }
    if (this.targetLock) {
      this.drawSuperellipseTargetLock(ctx, this.targetLock, now);
    }

    // 4. D_8 Interference Standing-Wave Ripples
    this.drawWavefrontPulses(ctx, now);

    ctx.restore();
  }

  private drawCornerAstrolabeTicks(ctx: CanvasRenderingContext2D, now: number): void {
    const pad = 18;
    const len = 18;
    const pulse = 0.28 + 0.14 * Math.sin(now * 0.0024);

    ctx.strokeStyle = `rgba(147, 197, 253, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 1;

    const corners: Array<[number, number, number, number]> = [
      [pad, pad, 1, 1],
      [this.width - pad, pad, -1, 1],
      [pad, this.height - pad, 1, -1],
      [this.width - pad, this.height - pad, -1, -1],
    ];

    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * len, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * len);
      ctx.stroke();

      // Golden-ratio inner subdivision tick
      ctx.fillStyle = `rgba(233, 200, 123, ${(pulse + 0.15).toFixed(3)})`;
      ctx.fillRect(cx + sx * (len * INV_PHI) - 0.75, cy - 0.75, 1.5, 1.5);
    }
  }

  private drawLuminousTrail(ctx: CanvasRenderingContext2D, now: number): void {
    const maxAge = 460;
    this.trail = this.trail.filter((pt) => now - pt.bornAt < maxAge);
    if (this.trail.length < 2) return;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let i = 1; i < this.trail.length; i++) {
      const prev = this.trail[i - 1];
      const curr = this.trail[i];
      if (!prev || !curr) continue;
      const ageNorm = (now - curr.bornAt) / maxAge;
      // Gaussian attenuation envelope: exp(-4.2 * t^2)
      const alpha = Math.exp(-4.2 * ageNorm * ageNorm);
      const width = 2.8 * (1 - ageNorm * 0.75);

      ctx.strokeStyle = `rgba(125, 211, 252, ${(alpha * 0.62).toFixed(3)})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.stroke();

      // Golden core filament along newest third of the geodesic
      if (ageNorm < 0.38) {
        ctx.strokeStyle = `rgba(233, 200, 123, ${((1 - ageNorm / 0.38) * 0.55).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
      }
    }
  }

  private drawSuperellipseTargetLock(
    ctx: CanvasRenderingContext2D,
    lock: TargetLockRect,
    now: number,
  ): void {
    const elapsed = (now - lock.lockedAt) / 360;
    const s = quinticEase(Math.min(1, elapsed));
    const expand = (1 - s) * 14;

    const cx = lock.left + lock.width * 0.5;
    const cy = lock.top + lock.height * 0.5;
    const rx = lock.width * 0.5 + 7 + expand;
    const ry = lock.height * 0.5 + 7 + expand;

    // 1. Lamé superellipse perimeter (p = 6 squircle)
    const p = 6;
    const invExp = 2 / p;
    const segments = 64;
    ctx.beginPath();
    for (let i = 0; i <= segments; i++) {
      const t = (i / segments) * Math.PI * 2;
      const cosT = Math.cos(t);
      const sinT = Math.sin(t);
      const px = cx + rx * Math.sign(cosT) * Math.pow(Math.abs(cosT), invExp);
      const py = cy + ry * Math.sign(sinT) * Math.pow(Math.abs(sinT), invExp);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = `rgba(59, 130, 246, ${(0.07 * s).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(125, 211, 252, ${(0.45 * s).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 2. Four C_4 Rotational Golden-Ratio Vernier Corner Brackets
    const bLen = Math.min(12, Math.min(lock.width, lock.height) * 0.35);
    const left = cx - rx;
    const right = cx + rx;
    const top = cy - ry;
    const bottom = cy + ry;

    ctx.strokeStyle = `rgba(233, 200, 123, ${(0.92 * s).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    const brackets: Array<[number, number, number, number]> = [
      [left, top, 1, 1],
      [right, top, -1, 1],
      [left, bottom, 1, -1],
      [right, bottom, -1, -1],
    ];
    for (const [bx, by, sx, sy] of brackets) {
      ctx.beginPath();
      ctx.moveTo(bx + sx * bLen, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by + sy * bLen);
      ctx.stroke();
    }

    // 3. Live Polar Vector Tether connecting Cursor Tip to Target Centroid
    const dx = cx - this.currentX;
    const dy = cy - this.currentY;
    const rho = Math.hypot(dx, dy);
    if (rho > 14) {
      const thetaDeg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = "rgba(196, 181, 253, 0.42)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(this.currentX, this.currentY);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.restore();

      // Polar vector telemetry at midpoint
      const midX = (this.currentX + cx) * 0.5;
      const midY = (this.currentY + cy) * 0.5;
      ctx.font = "500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "rgba(233, 200, 123, 0.85)";
      ctx.fillText(`ρ:${Math.round(rho)} θ:${Math.round(thetaDeg)}°`, midX + 6, midY - 6);
    }
  }

  private drawWavefrontPulses(ctx: CanvasRenderingContext2D, now: number): void {
    this.pulses = this.pulses.filter((p) => now - p.bornAt < p.durationMs);

    for (const pulse of this.pulses) {
      const t = (now - pulse.bornAt) / pulse.durationMs;
      const s = quinticEase(t);
      const fade = Math.pow(1 - t, 1.5);

      if (pulse.kind === "keystroke") {
        const r = 4 + s * pulse.maxRadius;
        ctx.beginPath();
        ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(196, 181, 253, ${(fade * 0.7).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
        continue;
      }

      // Click Wavefront: Dual Harmonic Interference Rings + D_8 Symmetry Petals
      const rPrimary = 4 + s * pulse.maxRadius;
      const rPhi = rPrimary * INV_PHI;

      // Outer spectral ring
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, rPrimary, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(125, 211, 252, ${(fade * 0.85).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Inner golden-ratio harmonic ring
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, rPhi, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(233, 200, 123, ${(fade * 0.75).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // 8-Fold Dihedral (D_8) Standing-Wave Petal Harmonics: r(θ) = R * (1 + 0.14*cos(8θ))
      ctx.beginPath();
      const harmonicSamples = 72;
      const rot = t * (Math.PI / 4);
      for (let i = 0; i <= harmonicSamples; i++) {
        const a = (i / harmonicSamples) * Math.PI * 2;
        const rMod = rPrimary * 0.82 * (1 + 0.14 * Math.cos(8 * (a - rot)));
        const px = pulse.x + rMod * Math.cos(a);
        const py = pulse.y + rMod * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(196, 181, 253, ${(fade * 0.65).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private startAnimationLoop(): void {
    if (this.isAnimating) return;
    this.isAnimating = true;
    this.lastFrameMs = performance.now();

    const frame = (now: number) => {
      if (!this.isVisible) {
        this.isAnimating = false;
        return;
      }

      const dt = Math.min((now - this.lastFrameMs) / 1000, 0.032);
      this.lastFrameMs = now;

      let desiredBankDeg = 0;

      if (this.activeGeodesic) {
        const rawT = Math.max(0, (now - this.flightStartMs) / Math.max(1, this.flightDurationMs));
        const u = quinticEase(rawT);
        const sample = sampleGeodesic(this.activeGeodesic, u);

        this.currentX = sample.x;
        this.currentY = sample.y;

        // Gentle velocity banking proportional to horizontal tangent
        desiredBankDeg = Math.max(-14, Math.min(14, sample.vx * 0.012));

        this.trail.push({ x: this.currentX, y: this.currentY, bornAt: now });

        if (rawT >= 1) {
          this.currentX = this.activeGeodesic.p3.x;
          this.currentY = this.activeGeodesic.p3.y;
          this.activeGeodesic = null;
          desiredBankDeg = 0;

          if (this.flightTimeoutId) {
            clearTimeout(this.flightTimeoutId);
            this.flightTimeoutId = null;
          }
          if (this.resolveMovePromise) {
            const resolve = this.resolveMovePromise;
            this.resolveMovePromise = null;
            resolve();
          }
        }
      }

      // RK4-stabilized pointer banking (omega=18, critically damped zeta=0.92)
      this.bankSpring = stepSpringRK4(this.bankSpring, desiredBankDeg, 18, 0.92, dt);

      this.updatePointerDom();
      this.renderMathematicalOverlay(now);

      this.animFrameId = requestAnimationFrame(frame);
    };

    this.animFrameId = requestAnimationFrame(frame);
  }

  public show(): void {
    if (typeof window === "undefined") return;
    this.initDom();
    if (
      !this.hasPositionedOnce &&
      this.lastRealPointer.initialized &&
      this.lastRealPointer.x > 0 &&
      this.lastRealPointer.y > 0
    ) {
      this.currentX = this.lastRealPointer.x;
      this.currentY = this.lastRealPointer.y;
      this.hasPositionedOnce = true;
    }
    if (this.layer) {
      this.layer.style.display = "block";
      this.isVisible = true;
      this.resizeCanvas();
      this.updatePointerDom();
      this.startAnimationLoop();
    }
  }

  public hide(): void {
    this.isVisible = false;
    this.activeGeodesic = null;
    this.targetLock = null;
    this.targetElementRef = null;
    this.trail = [];
    this.pulses = [];
    if (this.flightTimeoutId) {
      clearTimeout(this.flightTimeoutId);
      this.flightTimeoutId = null;
    }
    if (this.resolveMovePromise) {
      const resolve = this.resolveMovePromise;
      this.resolveMovePromise = null;
      resolve();
    }
    if (this.layer) {
      this.layer.style.display = "none";
    }
    if (this.badgeEl) {
      this.badgeEl.classList.remove("visible");
    }
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.isAnimating = false;
  }

  public setBadge(text: string | null): void {
    if (!this.badgeEl) return;
    if (text) {
      this.badgeEl.textContent = text;
      this.badgeEl.classList.add("visible");
    } else {
      this.badgeEl.classList.remove("visible");
    }
  }

  public async moveTo(x: number, y: number, options?: CursorMoveOptions): Promise<void> {
    this.show();
    this.hasPositionedOnce = true;

    if (this.flightTimeoutId) {
      clearTimeout(this.flightTimeoutId);
      this.flightTimeoutId = null;
    }
    if (this.resolveMovePromise) {
      const prevResolve = this.resolveMovePromise;
      this.resolveMovePromise = null;
      prevResolve();
    }

    if (options?.label) {
      this.setBadge(options.label);
    }

    const clampedX = Math.max(10, Math.min(window.innerWidth - 10, x));
    const clampedY = Math.max(10, Math.min(window.innerHeight - 10, y));

    const curve = createGoldenGeodesic(
      { x: this.currentX, y: this.currentY },
      { x: clampedX, y: clampedY },
    );

    // Distance-adaptive Fitts-like flight duration scaled by PHI
    const autoDuration = Math.max(240, Math.min(640, 160 + Math.sqrt(curve.length) * 14 * INV_PHI));
    this.flightDurationMs = options?.durationMs || autoDuration;
    this.flightStartMs = performance.now();
    this.activeGeodesic = curve;

    return new Promise<void>((resolve) => {
      this.resolveMovePromise = resolve;
      this.flightTimeoutId = setTimeout(() => {
        this.flightTimeoutId = null;
        if (this.resolveMovePromise === resolve) {
          this.currentX = clampedX;
          this.currentY = clampedY;
          this.activeGeodesic = null;
          this.updatePointerDom();
          this.resolveMovePromise = null;
          resolve();
        }
      }, this.flightDurationMs + 120);
    });
  }

  public async moveToElement(
    element: HTMLElement,
    options?: CursorMoveOptions,
  ): Promise<{ x: number; y: number }> {
    this.show();

    const preRect = element.getBoundingClientRect();
    const inSafeViewport =
      preRect.top >= 52 &&
      preRect.bottom <= window.innerHeight - 20 &&
      preRect.left >= 8 &&
      preRect.right <= window.innerWidth - 8;

    if (!inSafeViewport) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });

      // Wait until smooth scroll settles (max ~540ms) so target coordinates match final screen position
      let prevTop = preRect.top;
      let prevLeft = preRect.left;
      const settleStart = performance.now();
      while (performance.now() - settleStart < 540) {
        await new Promise((r) => setTimeout(r, 45));
        const currRect = element.getBoundingClientRect();
        if (Math.abs(currRect.top - prevTop) < 1 && Math.abs(currRect.left - prevLeft) < 1) {
          break;
        }
        prevTop = currRect.top;
        prevLeft = currRect.left;
      }
    }

    const rect = element.getBoundingClientRect();
    const targetX = rect.left + rect.width * 0.5;
    const targetY = rect.top + rect.height * 0.5;

    if (options?.highlight !== false && rect.width >= 4 && rect.height >= 4) {
      this.targetElementRef = element;
      this.targetLock = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        lockedAt: performance.now(),
      };
    } else {
      this.targetElementRef = null;
    }

    const label =
      options?.label ||
      element.getAttribute("data-agent-target") ||
      element.getAttribute("aria-label") ||
      element.innerText?.slice(0, 24) ||
      element.tagName.toLowerCase();

    await this.moveTo(targetX, targetY, { ...options, label });

    return { x: targetX, y: targetY };
  }

  public async click(element?: HTMLElement): Promise<void> {
    if (!this.cursorEl) return;

    this.cursorEl.classList.remove("clicking");
    void this.cursorEl.offsetHeight;
    this.cursorEl.classList.add("clicking");

    // Emit D_8 standing-wave interference ripple on Canvas2D
    this.pulses.push({
      x: this.currentX,
      y: this.currentY,
      bornAt: performance.now(),
      durationMs: Math.round(420 * PHI),
      maxRadius: 46,
      kind: "click",
    });

    if (element) {
      element.classList.add("polaris-agent-target-pulse");
      setTimeout(() => element.classList.remove("polaris-agent-target-pulse"), 700);

      const rect = element.getBoundingClientRect();
      const clientX = rect.left + rect.width * 0.5;
      const clientY = rect.top + rect.height * 0.5;

      const pointerOpts: PointerEventInit = {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        pointerType: "mouse",
        button: 0,
      };

      const mouseOpts: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        button: 0,
      };

      element.dispatchEvent(new PointerEvent("pointerover", pointerOpts));
      element.dispatchEvent(new PointerEvent("pointerenter", { ...pointerOpts, bubbles: false }));
      element.dispatchEvent(new MouseEvent("mouseover", mouseOpts));
      element.dispatchEvent(new MouseEvent("mouseenter", { ...mouseOpts, bubbles: false }));
      element.dispatchEvent(new PointerEvent("pointerdown", pointerOpts));
      element.dispatchEvent(new MouseEvent("mousedown", mouseOpts));

      element.focus({ preventScroll: true });

      element.dispatchEvent(new PointerEvent("pointerup", pointerOpts));
      element.dispatchEvent(new MouseEvent("mouseup", mouseOpts));
      element.click();
    }

    await new Promise((r) => setTimeout(r, 420));
    this.cursorEl.classList.remove("clicking");
  }

  public async typeText(
    element: HTMLInputElement | HTMLTextAreaElement,
    text: string,
    speedMs = 32,
  ): Promise<void> {
    if (!this.cursorEl) return;

    this.cursorEl.classList.add("typing");
    element.focus();

    const proto =
      element instanceof HTMLInputElement
        ? window.HTMLInputElement.prototype
        : window.HTMLTextAreaElement.prototype;
    const valueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

    let currentVal = "";
    for (let i = 0; i < text.length; i++) {
      currentVal += text[i];
      if (valueSetter) {
        valueSetter.call(element, currentVal);
      } else {
        element.value = currentVal;
      }
      element.dispatchEvent(new Event("input", { bubbles: true }));

      this.pulses.push({
        x: this.currentX,
        y: this.currentY,
        bornAt: performance.now(),
        durationMs: 260,
        maxRadius: 16,
        kind: "keystroke",
      });

      await new Promise((r) => setTimeout(r, speedMs));
    }

    element.dispatchEvent(new Event("change", { bubbles: true }));
    this.cursorEl.classList.remove("typing");
    await new Promise((r) => setTimeout(r, 180));
  }

  public clearHighlight(): void {
    this.targetLock = null;
  }
}

export const virtualCursor = new VirtualCursor();

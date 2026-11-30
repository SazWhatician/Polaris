/**
 * VirtualCursor — Harmonic Spring Screen Cursor & Caliper Reticle Engine
 *
 * Implements a frame-rate-independent 2D second-order damped harmonic oscillator
 * with continuous velocity transfer, aerodynamic banking, and caliper target locks.
 */

import "./cursor.css";

export interface CursorMoveOptions {
  label?: string;
  durationMs?: number;
  highlight?: boolean;
}

export class VirtualCursor {
  private layer: HTMLDivElement | null = null;
  private viewfinderEl: HTMLDivElement | null = null;
  private cursorEl: HTMLDivElement | null = null;
  private gimbalEl: HTMLDivElement | null = null;
  private badgeEl: HTMLDivElement | null = null;
  private caliperEl: HTMLDivElement | null = null;
  private coordsEl: HTMLSpanElement | null = null;

  // Second-order harmonic spring state
  private currentX = 0;
  private currentY = 0;
  private velX = 0;
  private velY = 0;
  private targetX = 0;
  private targetY = 0;
  private lastFrameTime = 0;

  private isAnimating = false;
  private isVisible = false;
  private animFrameId: number | null = null;
  private resolveMovePromise: (() => void) | null = null;

  // Tuned mechanical spring parameters (stiff, authoritative, zero bounce)
  private readonly stiffness = 250;
  private readonly damping = 26;

  constructor() {
    if (typeof window !== "undefined") {
      this.initDom();
    }
  }

  private initDom(): void {
    if (typeof document === "undefined" || this.layer) return;

    const existing = document.getElementById("polaris-virtual-cursor-layer");
    if (existing) {
      existing.remove();
    }

    // 1. Root Overlay Layer
    this.layer = document.createElement("div");
    this.layer.id = "polaris-virtual-cursor-layer";
    this.layer.className = "polaris-virtual-cursor-layer";
    this.layer.style.display = "none";
    this.layer.setAttribute("data-agent-internal", "true");

    // 2. Architectural Viewfinder Corner Reticles
    this.viewfinderEl = document.createElement("div");
    this.viewfinderEl.className = "polaris-viewfinder-frame";
    this.viewfinderEl.setAttribute("data-agent-internal", "true");
    this.viewfinderEl.innerHTML = `
      <span class="polaris-vf-corner polaris-vf-tl"></span>
      <span class="polaris-vf-corner polaris-vf-tr"></span>
      <span class="polaris-vf-corner polaris-vf-bl"></span>
      <span class="polaris-vf-corner polaris-vf-br"></span>
    `;
    this.layer.appendChild(this.viewfinderEl);

    // 3. Caliper Corner Target Frame
    this.caliperEl = document.createElement("div");
    this.caliperEl.className = "polaris-target-caliper";
    this.caliperEl.style.display = "none";
    this.caliperEl.setAttribute("data-agent-internal", "true");
    this.caliperEl.innerHTML = `
      <span class="polaris-caliper-bracket polaris-cb-tl"></span>
      <span class="polaris-caliper-bracket polaris-cb-tr"></span>
      <span class="polaris-caliper-bracket polaris-cb-bl"></span>
      <span class="polaris-caliper-bracket polaris-cb-br"></span>
    `;
    this.coordsEl = document.createElement("span");
    this.coordsEl.className = "polaris-caliper-coords";
    this.caliperEl.appendChild(this.coordsEl);
    this.layer.appendChild(this.caliperEl);

    // 4. Precision Instrument Cursor
    this.cursorEl = document.createElement("div");
    this.cursorEl.className = "polaris-ai-cursor";
    this.cursorEl.setAttribute("data-agent-internal", "true");

    const ripple = document.createElement("div");
    ripple.className = "polaris-cursor-ripple";
    this.cursorEl.appendChild(ripple);

    this.gimbalEl = document.createElement("div");
    this.gimbalEl.className = "polaris-cursor-gimbal";
    this.gimbalEl.innerHTML = `
      <svg class="polaris-cursor-svg" viewBox="0 0 26 26" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="polarisObsidianBody" x1="2" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#1e2028" />
            <stop offset="100%" stop-color="#090a0d" />
          </linearGradient>
        </defs>
        <path
          d="M3.2 2.6L21.4 12.1L13.1 14.3L9.4 22.4L3.2 2.6Z"
          fill="url(#polarisObsidianBody)"
          stroke="#f8fafc"
          stroke-width="1.35"
          stroke-linejoin="round"
        />
        <path
          d="M5.4 5.2L17.6 11.6L11.9 13.1"
          stroke="rgba(255,255,255,0.22)"
          stroke-width="0.75"
          stroke-linecap="round"
        />
      </svg>
      <span class="polaris-cursor-core"></span>
    `;
    this.cursorEl.appendChild(this.gimbalEl);

    // 5. Telemetry Status Pill
    this.badgeEl = document.createElement("div");
    this.badgeEl.className = "polaris-cursor-badge";
    this.badgeEl.setAttribute("data-agent-internal", "true");
    this.cursorEl.appendChild(this.badgeEl);

    this.layer.appendChild(this.cursorEl);
    document.body.appendChild(this.layer);

    this.currentX = window.innerWidth * 0.5;
    this.currentY = window.innerHeight * 0.5;
    this.targetX = this.currentX;
    this.targetY = this.currentY;
    this.renderCursorTransform();
  }

  private renderCursorTransform(): void {
    if (!this.cursorEl) return;
    this.cursorEl.style.left = `${this.currentX.toFixed(2)}px`;
    this.cursorEl.style.top = `${this.currentY.toFixed(2)}px`;

    // Subtle velocity-coupled bank angle (leans into horizontal trajectory)
    if (this.gimbalEl && !this.cursorEl.classList.contains("clicking")) {
      const bankDeg = Math.max(-13, Math.min(13, this.velX * 0.009));
      this.gimbalEl.style.transform = `rotate(${bankDeg.toFixed(2)}deg)`;
    }
  }

  private startAnimationLoop(): void {
    if (this.isAnimating) return;
    this.isAnimating = true;
    this.lastFrameTime = performance.now();

    const step = (now: number) => {
      if (!this.isVisible) {
        this.isAnimating = false;
        return;
      }

      // Clamp dt to 32ms to remain stable across tab switches & ProMotion displays
      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.032);
      this.lastFrameTime = now;

      const dx = this.targetX - this.currentX;
      const dy = this.targetY - this.currentY;

      // Second-order harmonic spring integration: a = -k*x - c*v
      const ax = this.stiffness * dx - this.damping * this.velX;
      const ay = this.stiffness * dy - this.damping * this.velY;

      this.velX += ax * dt;
      this.velY += ay * dt;
      this.currentX += this.velX * dt;
      this.currentY += this.velY * dt;

      const dist = Math.hypot(dx, dy);
      const speed = Math.hypot(this.velX, this.velY);

      if (dist < 0.75 && speed < 8) {
        this.currentX = this.targetX;
        this.currentY = this.targetY;
        this.velX = 0;
        this.velY = 0;
        this.renderCursorTransform();

        if (this.resolveMovePromise) {
          const resolve = this.resolveMovePromise;
          this.resolveMovePromise = null;
          resolve();
        }
      } else {
        this.renderCursorTransform();
      }

      this.animFrameId = requestAnimationFrame(step);
    };

    this.animFrameId = requestAnimationFrame(step);
  }

  public show(): void {
    if (typeof window === "undefined") return;
    this.initDom();
    if (this.layer) {
      this.layer.style.display = "block";
      this.isVisible = true;
      requestAnimationFrame(() => {
        this.viewfinderEl?.classList.add("active");
      });
      this.startAnimationLoop();
    }
  }

  public hide(): void {
    this.isVisible = false;
    this.viewfinderEl?.classList.remove("active");
    if (this.layer) {
      this.layer.style.display = "none";
    }
    if (this.caliperEl) {
      this.caliperEl.style.display = "none";
      this.caliperEl.removeAttribute("data-locked");
    }
    if (this.badgeEl) {
      this.badgeEl.classList.remove("visible");
    }
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.velX = 0;
    this.velY = 0;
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
    if (options?.label) {
      this.setBadge(options.label);
    }

    this.targetX = Math.max(10, Math.min(window.innerWidth - 10, x));
    this.targetY = Math.max(10, Math.min(window.innerHeight - 10, y));

    return new Promise<void>((resolve) => {
      this.resolveMovePromise = resolve;
      setTimeout(() => {
        if (this.resolveMovePromise === resolve) {
          this.currentX = this.targetX;
          this.currentY = this.targetY;
          this.velX = 0;
          this.velY = 0;
          this.renderCursorTransform();
          this.resolveMovePromise = null;
          resolve();
        }
      }, options?.durationMs || 950);
    });
  }

  public async moveToElement(
    element: HTMLElement,
    options?: CursorMoveOptions,
  ): Promise<{ x: number; y: number }> {
    this.show();

    element.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "nearest",
    });

    await new Promise((r) => setTimeout(r, 180));

    const rect = element.getBoundingClientRect();
    const targetX = rect.left + rect.width / 2;
    const targetY = rect.top + rect.height / 2;

    if (options?.highlight !== false && this.caliperEl) {
      this.caliperEl.style.display = "block";
      this.caliperEl.style.left = `${rect.left - 5}px`;
      this.caliperEl.style.top = `${rect.top - 5}px`;
      this.caliperEl.style.width = `${rect.width + 10}px`;
      this.caliperEl.style.height = `${rect.height + 10}px`;
      if (this.coordsEl) {
        this.coordsEl.textContent = `${Math.round(targetX)}·${Math.round(targetY)}`;
      }
      this.caliperEl.removeAttribute("data-locked");
      void this.caliperEl.offsetWidth;
      this.caliperEl.setAttribute("data-locked", "true");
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

    if (element) {
      element.classList.add("polaris-agent-target-pulse");
      setTimeout(() => element.classList.remove("polaris-agent-target-pulse"), 700);

      const rect = element.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;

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

      // Tactile keystroke pulse on cursor optical core
      this.cursorEl.classList.add("keystroke");
      setTimeout(() => this.cursorEl?.classList.remove("keystroke"), 60);

      await new Promise((r) => setTimeout(r, speedMs));
    }

    element.dispatchEvent(new Event("change", { bubbles: true }));
    this.cursorEl.classList.remove("typing");
    await new Promise((r) => setTimeout(r, 180));
  }

  public clearHighlight(): void {
    if (this.caliperEl) {
      this.caliperEl.style.display = "none";
      this.caliperEl.removeAttribute("data-locked");
    }
  }
}

export const virtualCursor = new VirtualCursor();

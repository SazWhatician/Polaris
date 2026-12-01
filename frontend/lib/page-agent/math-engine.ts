/**
 * Polaris Mathematical Motion & Symmetry Kernel
 *
 * Pure analytical routines for Lamé superellipses, Maurer roses, Vogel phyllotaxis,
 * minimum-jerk quintic kinematics, golden-ratio geodesics, and RK4 harmonic integration.
 */

export const PHI = (1 + Math.sqrt(5)) / 2; // 1.61803398875
export const INV_PHI = PHI - 1; // 0.61803398875
export const GOLDEN_ANGLE = 2 * Math.PI * (1 - INV_PHI); // ~2.39996323 rad (137.507764°)
export const SPIRAL_GROWTH = (2 * Math.log(PHI)) / Math.PI; // Logarithmic golden spiral b

export interface Vec2 {
  x: number;
  y: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

/**
 * Flash & Hogan Minimum-Jerk Quintic Trajectory
 * Guarantees s(0)=0, s(1)=1, s'(0)=s'(1)=0, s''(0)=s''(1)=0.
 */
export function quinticEase(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  const u3 = u * u * u;
  return u3 * (10 + u * (-15 + 6 * u));
}

export function quinticDerivative(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  const u2 = u * u;
  return 30 * u2 * (1 - 2 * u + u2);
}

/**
 * 4th-Order Runge-Kutta (RK4) Integrator for a Damped Harmonic Oscillator:
 *   dx/dt = v
 *   dv/dt = omega^2 * (target - x) - 2 * zeta * omega * v
 */
export function stepSpringRK4(
  state: SpringState,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
): SpringState {
  const accel = (x: number, v: number) => omega * omega * (target - x) - 2 * zeta * omega * v;

  const k1x = state.velocity;
  const k1v = accel(state.value, state.velocity);

  const k2x = state.velocity + 0.5 * dt * k1v;
  const k2v = accel(state.value + 0.5 * dt * k1x, k2x);

  const k3x = state.velocity + 0.5 * dt * k2v;
  const k3v = accel(state.value + 0.5 * dt * k2x, k3x);

  const k4x = state.velocity + dt * k3v;
  const k4v = accel(state.value + dt * k3x, k4x);

  return {
    value: state.value + (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x),
    velocity: state.velocity + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v),
  };
}

/**
 * Golden-Ratio Cubic Bézier Geodesic
 * Deflects perpendicular to the chord by distance * PHI^-3 so motion arcs smoothly
 * instead of translating along a rigid linear vector.
 */
export interface GeodesicCurve {
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
  p3: Vec2;
  length: number;
}

export function createGoldenGeodesic(start: Vec2, end: Vec2): GeodesicCurve {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);

  if (dist < 1) {
    return { p0: start, p1: start, p2: end, p3: end, length: dist };
  }

  // Unit perpendicular normal, sign chosen deterministically by quadrant symmetry
  const sign = dx >= 0 ? -1 : 1;
  const nx = (-dy / dist) * sign;
  const ny = (dx / dist) * sign;

  // Arch amplitude scaled by PHI^-3 (~0.236), capped for viewport elegance
  const arch = Math.min(115, dist * Math.pow(INV_PHI, 3));

  const p1: Vec2 = {
    x: start.x + dx * (1 - INV_PHI) + nx * arch,
    y: start.y + dy * (1 - INV_PHI) + ny * arch,
  };

  const p2: Vec2 = {
    x: start.x + dx * INV_PHI + nx * (arch * INV_PHI),
    y: start.y + dy * INV_PHI + ny * (arch * INV_PHI),
  };

  return { p0: start, p1, p2, p3: end, length: dist };
}

export interface GeodesicSample {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  curvature: number;
}

export function sampleGeodesic(curve: GeodesicCurve, t: number): GeodesicSample {
  const u = Math.max(0, Math.min(1, t));
  const m = 1 - u;
  const { p0, p1, p2, p3 } = curve;

  // Position P(u)
  const x = m * m * m * p0.x + 3 * m * m * u * p1.x + 3 * m * u * u * p2.x + u * u * u * p3.x;
  const y = m * m * m * p0.y + 3 * m * m * u * p1.y + 3 * m * u * u * p2.y + u * u * u * p3.y;

  // First derivative P'(u)
  const vx = 3 * m * m * (p1.x - p0.x) + 6 * m * u * (p2.x - p1.x) + 3 * u * u * (p3.x - p2.x);
  const vy = 3 * m * m * (p1.y - p0.y) + 6 * m * u * (p2.y - p1.y) + 3 * u * u * (p3.y - p2.y);

  // Second derivative P''(u)
  const ax = 6 * m * (p2.x - 2 * p1.x + p0.x) + 6 * u * (p3.x - 2 * p2.x + p1.x);
  const ay = 6 * m * (p2.y - 2 * p1.y + p0.y) + 6 * u * (p3.y - 2 * p2.y + p1.y);

  const speed = Math.hypot(vx, vy);
  const curvature = speed > 1e-4 ? (vx * ay - vy * ax) / (speed * speed * speed) : 0;

  return {
    x,
    y,
    vx,
    vy,
    angle: Math.atan2(vy, vx),
    curvature,
  };
}

/**
 * Lamé Superellipse Parametric Clip-Path Generator
 *   |x/a|^p + |y/b|^p = 1
 * Morphs continuously from rhombus singularity (p=1) -> circle (p=2) -> rounded frame (p=14).
 */
export function buildSuperellipseClipPath(progress: number, segments = 56): string {
  const s = quinticEase(progress);
  if (s >= 0.999) return "none";

  // Exponent climbs exponentially along the reveal manifold: 1.05 -> 14.0
  const p = 1.05 + Math.pow(s, 2.2) * 13.0;
  const invExp = 2 / p;

  // Semi-axes expand with golden-ratio aspect harmony
  const rx = 4 + 46 * s;
  const ry = 3 + 47 * Math.pow(s, 0.88);

  const points: string[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const x = 50 + rx * Math.sign(cosT) * Math.pow(Math.abs(cosT), invExp);
    const y = 50 + ry * Math.sign(sinT) * Math.pow(Math.abs(sinT), invExp);
    points.push(`${x.toFixed(2)}% ${y.toFixed(2)}%`);
  }

  return `polygon(${points.join(", ")})`;
}

/**
 * Maurer Rose Parametric Vertex Sampler
 *   r(k) = R * sin(n * k * d * pi / 180)
 * Produces intricate Dihedral D_n symmetry manifolds.
 */
export function sampleMaurerRose(
  cx: number,
  cy: number,
  radius: number,
  n: number,
  dDeg: number,
  phaseRad: number,
  steps = 180,
): Vec2[] {
  const pts: Vec2[] = new Array(steps + 1);
  const degToRad = Math.PI / 180;

  for (let i = 0; i <= steps; i++) {
    const k = i * dDeg * degToRad;
    const r = radius * Math.sin(n * k);
    const theta = k + phaseRad;
    pts[i] = {
      x: cx + r * Math.cos(theta),
      y: cy + r * Math.sin(theta),
    };
  }
  return pts;
}

/**
 * Vogel Phyllotaxis Seed Array
 * Optimal biological/mathematical packing via the Golden Angle.
 */
export function samplePhyllotaxis(
  cx: number,
  cy: number,
  count: number,
  maxRadius: number,
  rotationRad: number,
): Array<Vec2 & { normalizedRadius: number }> {
  const seeds: Array<Vec2 & { normalizedRadius: number }> = [];
  const scale = maxRadius / Math.sqrt(Math.max(1, count));

  for (let i = 1; i <= count; i++) {
    const r = scale * Math.sqrt(i);
    const theta = i * GOLDEN_ANGLE + rotationRad;
    seeds.push({
      x: cx + r * Math.cos(theta),
      y: cy + r * Math.sin(theta),
      normalizedRadius: r / maxRadius,
    });
  }
  return seeds;
}

// Interruptible velocity-aware spring physics (Apple HIG fluid interfaces)
// Pure ES module, zero external dependencies, CSP-safe.

export function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Progressive resistance past a boundary.
 * Mirrors Apple's rubber-band formula from Designing Fluid Interfaces.
 */
export function rubberband(overshoot, dimension = 200, constant = 0.55) {
  if (!dimension || dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Exponential-decay momentum projection (px) from release velocity (px/s).
 */
export function project(initialVelocity, decelerationRate = 0.998) {
  if (!Number.isFinite(initialVelocity)) return 0;
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Velocity-aware interruptible spring animation using damping ratio + response (seconds).
 * - damping = 1.0: critically damped (no overshoot)
 * - damping < 1.0: under-damped (subtle momentum bounce)
 */
export function animateSpring({
  from = 0,
  to = 0,
  velocity = 0,
  damping = 1.0,
  response = 0.35,
  precision = 0.35,
  velocityPrecision = 2,
  onUpdate,
  onComplete
}) {
  if (typeof onUpdate !== 'function') {
    return {
      cancel() {},
      getCurrentValue: () => to,
      getCurrentVelocity: () => 0
    };
  }

  let value = Number(from) || 0;
  let vel = Number(velocity) || 0;
  const target = Number(to) || 0;
  let cancelled = false;
  let rafId = 0;

  if (prefersReducedMotion() || (Math.abs(target - value) <= precision && Math.abs(vel) <= velocityPrecision)) {
    value = target;
    vel = 0;
    onUpdate(value);
    onComplete?.();
    return {
      cancel() {
        cancelled = true;
      },
      getCurrentValue: () => value,
      getCurrentVelocity: () => 0
    };
  }

  const safeResponse = Math.max(0.08, Number(response) || 0.35);
  const safeDamping = Math.max(0.2, Number(damping) || 1.0);
  const omega = (2 * Math.PI) / safeResponse;
  const stiffness = omega * omega;
  const dampingCoeff = 2 * safeDamping * omega;

  let lastTime = performance.now();

  const step = (now) => {
    if (cancelled) return;
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    // Clamp step to avoid instability across tab switches, sub-step for crispness
    const frameDt = Math.min(Math.max(rawDt, 0.001), 0.032);
    const subSteps = frameDt > 0.016 ? 2 : 1;
    const dt = frameDt / subSteps;

    for (let i = 0; i < subSteps; i++) {
      const displacement = value - target;
      const accel = -stiffness * displacement - dampingCoeff * vel;
      vel += accel * dt;
      value += vel * dt;
    }

    if (Math.abs(target - value) <= precision && Math.abs(vel) <= velocityPrecision) {
      value = target;
      vel = 0;
      onUpdate(value);
      onComplete?.();
      return;
    }

    onUpdate(value);
    rafId = requestAnimationFrame(step);
  };

  onUpdate(value);
  rafId = requestAnimationFrame(step);

  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    },
    getCurrentValue: () => value,
    getCurrentVelocity: () => vel
  };
}

/** Position and velocity of a value that springs toward a target. */
export type Spring = { x: number; v: number };

/**
 * Advance a critically damped spring by `dt` seconds (closed form, so it is stable at any frame rate).
 * `omega` sets the speed: the value covers about 80 % of the distance in 3 / omega seconds and never overshoots
 * unless it starts with velocity toward the target.
 */
export function stepSpring(s: Spring, target: number, omega: number, dt: number): void {
  const y0 = s.x - target;
  const k = s.v + omega * y0;
  const decay = Math.exp(-omega * dt);
  s.x = target + (y0 + k * dt) * decay;
  s.v = (s.v - omega * k * dt) * decay;
}

/** True once a spring is close enough to its target to stop animating. */
export const atRest = (s: Spring, target: number, epsilon = 0.001): boolean =>
  Math.abs(s.x - target) < epsilon && Math.abs(s.v) < epsilon * 4;

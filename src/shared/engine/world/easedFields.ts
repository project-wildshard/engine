/** Exact constant-speed easing shared by weather presentation and checkpointed weather mechanics. */
export function easeField(value: number, target: number, dt: number, ease: { readonly rate: number } | { readonly seconds: number }): number {
  const rate = 'rate' in ease ? ease.rate : ease.seconds;
  if (![value, target, rate, dt].every(Number.isFinite) || rate <= 0 || dt < 0) throw new RangeError('Invalid eased field');
  const delta = target - value;
  return value + Math.sign(delta) * Math.min(Math.abs(delta), 'rate' in ease ? ease.rate * dt : dt / ease.seconds);
}

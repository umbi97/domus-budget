/**
 * The lines of a value axis: round numbers, zero always among them, reaching
 * past the highest value and, when something is negative, past the lowest.
 *
 * At most five steps. A month spent beyond its income is the one a household
 * needs to see, so the space under zero is made whenever there is something to
 * put in it, and only then.
 */
export function axisTicks(values) {
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  if (max === min) return [0, 1];   // nothing but zeros: any scale will do
  const power = 10 ** Math.floor(Math.log10((max - min) / 5));
  for (const m of [1, 2, 2.5, 5, 10, 20]) {
    const step = m * power;
    const above = Math.ceil(max / step);
    const below = Math.ceil(-min / step);
    if (above + below <= 5) {
      return Array.from({ length: above + below + 1 },
        (_, i) => (i - below) * step);
    }
  }
  return [min, 0, max];   // not reached: 20 steps always cover five
}

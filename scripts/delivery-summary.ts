export function measuredNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
}

export function distribution(values: (number | null)[]) {
  const sorted = values.filter(measuredNumber).sort((a, b) => a - b)
  const n = sorted.length
  return {
    n,
    missing: values.length - n,
    p50: sorted[Math.ceil(n / 2) - 1] ?? null,
    p90: sorted[Math.ceil(n * 0.9) - 1] ?? null,
  }
}

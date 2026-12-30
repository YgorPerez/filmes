export function resourceSampling(start: number) {
  let last = start
  let missing: number | undefined
  let longest = 0
  const milliseconds = (ms: number) => Math.min(999999, Math.ceil(ms)) + 'ms'
  return {
    read(now: number) {
      longest = Math.max(longest, now - last)
      last = now
    },
    missed(now: number) {
      missing ??= now - last
    },
    failure() {
      if (missing !== undefined)
        return 'resource-missing:' + milliseconds(missing)
      if (longest > 2000) return 'resource-interval:' + milliseconds(longest)
      return undefined
    },
  }
}

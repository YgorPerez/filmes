/** Only compare a known media length with the episode's own runtime (#5130). */
export function isShortEpisode(durationMs: number, runtimeMinutes: number) {
  return (
    Number.isFinite(durationMs) &&
    durationMs > 0 &&
    Number.isFinite(runtimeMinutes) &&
    runtimeMinutes > 0 &&
    durationMs < runtimeMinutes * 6000
  )
}

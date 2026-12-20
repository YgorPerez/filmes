// Accept decimal provider fields and the small rounding error in Media3 floats.
export function frameRate(value: unknown) {
  const fps =
    typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)
      ? Number(value)
      : value
  return typeof fps === 'number'
    ? [23.976, 24, 25].find((rate) => Math.abs(rate - fps) < 0.0001)
    : undefined
}

export const FILM = 24000 / 1001

export function releaseRatio(value: object) {
  const subtitle = 'subtitleFps' in value && frameRate(value.subtitleFps)
  const video = 'videoFps' in value && frameRate(value.videoFps)
  const exact = (rate: number) => (rate === 23.976 ? FILM : rate)
  return subtitle && video ? exact(subtitle) / exact(video) : undefined
}

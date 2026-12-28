// The ways the measuring of a start may break, by the part of it that throws.
// None of them is something the player itself uses.
import { vi } from 'vite-plus/test'

class MeasuringBroke extends Error {
  override name = 'MeasuringBroke'
}
const broken = () => {
  throw new MeasuringBroke('https://secret.test')
}

/** The page does not let go of, or listen to, whether it is hidden: from the
 * first time, or after `spared`. */
function hiding(
  method: 'addEventListener' | 'removeEventListener',
  spared = 0,
) {
  const real = document[method].bind(document) as (...asked: unknown[]) => void
  let times = 0
  vi.spyOn(document, method).mockImplementation((...asked: unknown[]) => {
    if (asked[0] === 'visibilitychange' && ++times > spared) broken()
    real(...asked)
  })
}

export const BREAKS: Record<string, (video: HTMLVideoElement) => void> = {
  opening: () => hiding('addEventListener'),
  // A start listens once by itself, and once more with its `<video>`.
  attaching: () => hiding('addEventListener', 1),
  watching: (video) =>
    Object.defineProperty(video, 'webkitAudioDecodedByteCount', {
      get: broken,
      configurable: true,
    }),
  closing: () => hiding('removeEventListener'),
}
export const PARTS = Object.keys(BREAKS)

/** What the console was told of it. */
export const saidOfIt = () =>
  vi
    .mocked(console.warn)
    .mock.calls.filter(([said]) => String(said).includes('not measured'))

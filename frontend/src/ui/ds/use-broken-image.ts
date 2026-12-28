import { useState } from 'react'

/** Which of some pictures failed to load, by key: `watch(key)` goes on each
 * `img`. One that failed before hydration fired no `onError` React saw: it is
 * looked at as it mounts. */
export function useBrokenImages() {
  const [broken, setBroken] = useState<readonly string[]>([])
  const fail = (key: string) =>
    setBroken((now) => (now.includes(key) ? now : [...now, key]))
  const watch = (key: string) => ({
    ref: (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth === 0) fail(key)
    },
    onError: () => fail(key),
  })
  return { broken, watch }
}

/** Whether a picture failed to load, so its cover says the title. With a
 * `key`, another picture in its place starts over. */
export function useBrokenImage(key = '') {
  const { broken, watch } = useBrokenImages()
  const { ref: image, onError } = watch(key)
  return { broken: broken.includes(key), image, onError }
}

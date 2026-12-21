import type { Locator, Page } from '@playwright/test'

/** The video's subtitle shown, by language. */
export const shownSubtitle = (video: Locator) =>
  video.evaluate(
    (v: HTMLVideoElement) =>
      Array.from(v.textTracks).find((t) => t.mode === 'showing')?.language,
  )

/** Holds the next source lookup until the returned function lets it go. */
export async function holdResolver(page: Page) {
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route(
    '**/api/tv/resolver',
    async (route) => {
      await held
      await route.continue()
    },
    { times: 1 },
  )
  return answer
}

/** Two audio tracks, English on, as a remuxed source has: the browser's own
 * list is empty for the fixture. */
export function stubAudioTracks(page: Page, episode = false) {
  return page.addInitScript((episode) => {
    const lists = new WeakMap<HTMLVideoElement, EventTarget>()
    Object.defineProperty(HTMLVideoElement.prototype, 'audioTracks', {
      get(this: HTMLVideoElement) {
        if (!lists.has(this))
          lists.set(
            this,
            Object.assign(new EventTarget(), {
              length: 2,
              0: {
                id: 'en',
                kind: 'main',
                label: '',
                language: 'en',
                enabled: true,
              },
              1: {
                id: 'pt',
                kind: 'translation',
                label: '',
                language: episode
                  ? this.src.includes('german')
                    ? 'deu'
                    : 'hi'
                  : 'pt',
                enabled: false,
              },
              [Symbol.iterator]: Array.prototype[Symbol.iterator],
              getTrackById(this: ArrayLike<{ id: string }>, id: string) {
                return Array.from(this).find((t) => t.id === id) ?? null
              },
            }),
          )
        return lists.get(this)
      },
    })
  }, episode)
}

import type { Locator, Page } from '@playwright/test'

/** The video's subtitle shown, by language. */
export const shownSubtitle = (video: Locator) =>
  video.evaluate(
    (v: HTMLVideoElement) =>
      Array.from(v.textTracks).find((t) => t.mode === 'showing')?.language,
  )

/** Answers the page's own position writes in the document, so a synthetic
 * position (a seek past the clip's end, a gap) never reaches Bruno's saved
 * progress, which the other tests and the other project read. A keepalive
 * can outlive Playwright's routes, hence the override of `fetch`. */
export function keepPositionsInPage(page: Page) {
  return page.addInitScript(() => {
    const request = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (input === '/api/tv/posicao' && typeof init?.body === 'string') {
        const { position, revisions } = JSON.parse(init.body) as {
          position?: number
          revisions: unknown
        }
        if (position !== undefined)
          return Response.json({ position, revisions })
      }
      return request(input, init)
    }
  })
}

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
export async function stubAudioTracks(page: Page, episode = false) {
  // The first track is the title's original, whatever the fixture says of it
  // (#2702).
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const text = await response.text()
    if (!text.includes('"originalAudio"')) return route.fulfill({ response })
    const found = JSON.parse(text) as object
    const json = { ...found, originalAudio: ['en'] }
    return route.fulfill({ response, json })
  })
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

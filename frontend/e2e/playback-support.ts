import type { Locator, Page } from '@playwright/test'
import { expect, reactHydrated } from './support'

/** The video's subtitle shown, by language. */
export const shownSubtitle = (video: Locator) =>
  video.evaluate(
    (v: HTMLVideoElement) =>
      Array.from(v.textTracks).find((t) => t.mode === 'showing')?.language,
  )

/** The small player's one button (#3654). */
export const playerChoices = (page: Page) =>
  page.getByRole('button', { name: 'Qualidade, voz e legenda', exact: true })

/** Puts the small player in full screen, which has what it leaves out:
 * Detalhes, next and, in Opções, Episódios (#3654, #3780). Any other player stays as it is. */
export async function wholePlayer(page: Page) {
  const details = page.getByRole('button', { name: 'Detalhes', exact: true })
  await expect(playerChoices(page).or(details).first()).toBeVisible()
  if (await playerChoices(page).isVisible())
    await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
}

/** Says no to the Motor do filmes, offered under the first title played on a
 * computer without it (#4919). */
export async function declineMotorOffer(page: Page) {
  const offer = page.getByRole('region', { name: 'Motor do filmes' })
  await offer.getByRole('button', { name: 'Agora não' }).click()
  await expect(offer).toHaveCount(0)
}

/** Opens a panel of the player: by its own button, or, on the small player of
 * an upright phone, from the sheet of its one button. */
export async function openPlayerPanel(
  page: Page,
  name: 'Qualidade' | 'Voz' | 'Legenda' | 'Opções',
) {
  // Qualidade says which one plays: "Qualidade: 1080p".
  const own = page.getByRole('button', { name: new RegExp(`^${name}(: |$)`) })
  // One click on whichever is there: entering full screen changes one for the
  // other, and may do it between a look and the click (#3775).
  await own.or(playerChoices(page)).click()
  const choices = page.getByRole('dialog', { name: 'Qualidade, voz e legenda' })
  const panel = page.getByRole('dialog', { name, exact: true })
  await expect(choices.or(panel)).toBeVisible()
  if (await choices.isVisible())
    await choices.getByRole('button', { name: new RegExp('^' + name) }).click()
}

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

/** Keep the resolver's source selection, but serve real full-length media
 * for episode tests. The normal 60s film clips are too short for an
 * episode, even before the player sends progress to the server. */
export function serveWholeEpisode(page: Page) {
  return page.route(/\/fixture(?:-96)?\.webm$/, (route) =>
    route.continue({ url: new URL('/long.webm', route.request().url()).href }),
  )
}

/** The film clips again and again for 4 minutes: enough for an episode of the
 * fixture (#5929), and two pictures a second. The player counts a play from
 * its second picture (#5770), which long.webm has only at 10 s. The recorded
 * IntroDB markers are said to be of a file that long. */
export async function serveLoopedEpisode(page: Page) {
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const text = await response.text()
    if (!text.includes('"introdb"')) return route.fulfill({ response })
    const json = JSON.parse(text) as {
      markers?: Record<string, { source?: string; duration?: number }>
    }
    for (const marker of Object.values(json.markers ?? {}))
      if (marker.source === 'introdb') marker.duration = 240
    return route.fulfill({ response, json })
  })
  await page.route(/\/fixture(?:-96)?\.webm(?:\?.*)?$/, (route) => {
    const url = new URL(route.request().url())
    url.pathname = url.pathname.replace('.webm', '-episode.webm')
    return route.continue({ url: url.href })
  })
}

/** Waits until the film went on past its second picture: the player keeps a
 * play only from there (#5770), and the clips have two a second. It adds up what
 * played, since a jump to where she stopped shows no second picture. The browser
 * counts a decoded picture before it shows it. */
export const playsOn = (video: Locator) =>
  expect
    .poll(() =>
      video.evaluate(({ played }: HTMLVideoElement) =>
        Array.from(
          { length: played.length },
          (_, at) => played.end(at) - played.start(at),
        ).reduce((sum, seconds) => sum + seconds, 0),
      ),
    )
    .toBeGreaterThan(1.5)

/** Holds the next source lookup until the returned function lets it go. */
export async function holdResolver(page: Page) {
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route(
    '**/api/tv/resolver',
    async (route) => {
      await held
      await route.fallback()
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

/** No two of the player's buttons on the screen are over each other, and
 * all are inside its frame. */
export async function expectApart(frame: Locator) {
  const wrong = await frame.evaluate((player) => {
    const inside = player.getBoundingClientRect()
    const boxes = Array.from(player.querySelectorAll('button'))
      .filter((b) => b.checkVisibility() && !b.closest('dialog'))
      .map((b) => ({
        name: b.getAttribute('aria-label') ?? b.textContent,
        box: b.getBoundingClientRect(),
      }))
    const out = boxes
      .filter(
        ({ box }) => box.left < inside.left - 1 || box.right > inside.right + 1,
      )
      .map(({ name }) => [name, 'out'])
    const together = boxes.flatMap(({ name, box: a }, i) =>
      boxes
        .slice(i + 1)
        .filter(
          ({ box: b }) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
        )
        .map((other) => [name, other.name]),
    )
    return [...out, ...together]
  })
  expect(wrong).toEqual([])
}

/** The notice holding `link` touches none of the player's buttons. */
export async function clearOfControls(page: Page, link: Locator) {
  const box = (await link.locator('..').boundingBox())!
  const player = page.getByLabel('Reprodução do filme').locator('..')
  for (const button of await player.getByRole('button').all()) {
    const other = await button.boundingBox()
    const name =
      (await button.getAttribute('aria-label')) ?? (await button.innerText())
    if (!other || name === 'Fechar aviso') continue
    const apart =
      other.x >= box.x + box.width ||
      box.x >= other.x + other.width ||
      other.y >= box.y + box.height ||
      box.y >= other.y + other.height
    expect(apart, name).toBe(true)
  }
}

export async function browseSeason(page: Page, number: number) {
  const choose = page.getByRole('button', { name: /Escolher temporada/ })
  await reactHydrated(choose)
  if (await page.getByRole('list', { name: 'Temporada ' + number }).isVisible())
    return
  await choose.click()
  await page
    .getByRole('button', { name: 'Temporada ' + number, exact: true })
    .click()
  await expect(page.locator('video')).toHaveCount(0)
}

/** The first press starts Acertar o corte (#3181), and is not scored. */
export async function startTheCut(page: Page) {
  await expect(page.locator('[data-cut-area]')).toBeVisible()
  await expect(page.locator('[data-cut-marker]')).toHaveCount(0)
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })),
  )
  await expect(page.locator('[data-cut-marker]')).toBeVisible()
}

/** Counts each time the page was left without the game from here on. */
export async function watchForGaps(page: Page) {
  await page.evaluate(() => {
    const seen = { gaps: 0 }
    Object.assign(window, { cutSeen: seen })
    new MutationObserver(() => {
      if (!document.querySelector('[data-cut-marker]')) seen.gaps++
    }).observe(document.body, { childList: true, subtree: true })
  })
  return () =>
    page.evaluate(
      () => (window as unknown as { cutSeen: { gaps: number } }).cutSeen.gaps,
    )
}

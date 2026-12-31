import type { Locator, Page } from '@playwright/test'
import { addHouseholdMember, audioProfile } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  ownOwner,
  reactHydrated,
  snap,
  test,
} from './support'
import { openPlayerPanel } from './playback-support'

// Aparência da legenda in the player (#2045, map #2041): the player draws the cue itself, in the profile's look, and
// Legenda changes it at once over the paused picture and saves it on the account.

/** Starts the film and shows a line of a Portuguese subtitle for its whole
 * length; the player picks the track by the profile. */
async function playWithCue(page: Page, film: string) {
  await page.goto('/filme/' + film)
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    const track = v.addTextTrack('subtitles', 'Português', 'pt-BR')
    const dialogue = new VTTCue(0, 3600, 'Uma fala da cena')
    dialogue.snapToLines = false
    dialogue.line = 98
    dialogue.position = 50
    track.addCue(dialogue)
  })
  const cue = page.locator('[data-cue]').filter({ hasText: 'Uma fala da cena' })
  await expect(cue).toHaveText('Uma fala da cena')
  return { video, cue }
}

const top = (locator: Locator) =>
  locator.evaluate((e) => e.getBoundingClientRect().top)
const bottom = (locator: Locator) =>
  locator.evaluate((e) => e.getBoundingClientRect().bottom)

test('Legenda › Aparência changes the cue at once over the paused picture and saves it on her account', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  // Saving a height changes the account across films, even while the
  // clearance test is starting playback in another browser.
  const { person, email } = await ownOwner('Legenda')
  await engineRun((engine) =>
    engine.run(addHouseholdMember({ household: 'casa-do-bruno', person }), {
      owner: 'bruno',
      // Seed playback access even if Bruno signed in before this owner existed.
      account: null,
    }),
  )
  await page.emulateMedia({ colorScheme: 'light' })
  await loginAs(page, email)
  await page.goto('/voce')
  const canvas = () =>
    page
      .locator('html')
      .evaluate((root) =>
        getComputedStyle(root).getPropertyValue('--color-canvas').trim(),
      )
  const personal = await canvas()
  const { video, cue } = await playWithCue(page, 'tt9000601')
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  // Padrão: orange yellow, outlined, no box.
  await expect(cue).toHaveCSS('color', 'rgb(255, 181, 46)')
  // Transparent, however the browser writes `color-mix` at 0%.
  await expect(cue).toHaveCSS(
    'background-color',
    /\b0 0 0 \/ 0\)$|0, 0, 0, 0\)$/,
  )
  await expect(cue).not.toHaveCSS('-webkit-text-stroke-width', '0px')
  await snap(page, info, 'subtitle-padrao', video.locator('..'))
  const panel = await openAppearance(page)
  await expect(panel).toHaveCSS('color-scheme', 'dark')
  expect(await canvas()).not.toBe(personal)
  // The line centers on the picture the side panel leaves in sight (#2052).
  await expect
    .poll(
      async () =>
        (await cue.boundingBox())!.x + (await cue.boundingBox())!.width,
    )
    .toBeLessThan((await panel.boundingBox())!.x)
  const saved = page.waitForResponse('**/api/tv/aparencia')
  await panel.getByRole('radio', { name: 'Amarelo clássico' }).click()
  await expect(cue).toHaveCSS('color', 'rgb(255, 235, 59)')
  expect((await saved).ok()).toBe(true)
  await verifySignPlacement(page, video, panel, cue)
  await customize(page, panel, cue)
  await snap(page, info, 'subtitle-custom', video.locator('..'))
  await expect
    .poll(async () => {
      const { profile } = await engineRun((engine) =>
        engine.run(audioProfile({ person }), { owner: person }),
      )
      return profile
    })
    .toMatchObject({
      subtitleColor: '#4DD0E1',
      subtitleEdge: 'shadow',
      subtitleScale: 150,
      subtitleBackground: 100,
      subtitleBackgroundColor: '#0D2B52',
      subtitlePosition: '80%',
    })
  await page.goBack()
  await expect(page).toHaveURL(/\/voce$/)
  await expect.poll(canvas).toBe(personal)
})

async function verifySignPlacement(
  page: Page,
  video: Locator,
  panel: Locator,
  cue: Locator,
) {
  await video.evaluate((v: HTMLVideoElement) => {
    const sign = new VTTCue(0, 3600, 'Estação central')
    sign.snapToLines = false
    sign.line = 18
    sign.position = 25
    Array.from(v.textTracks)
      .find((t) => t.mode === 'showing')!
      .addCue(sign)
  })
  const sign = page.getByText('Estação central', { exact: true })
  await expect(sign).toBeVisible()
  const anchor = await top(sign)
  // The height is one of Personalizar's sliders, open with a look of her own.
  await panel.locator('summary').click()
  const height = panel.getByRole('slider', { name: /Altura da legenda/ })
  await height.fill('45')
  await expect.poll(() => heightPercent(cue)).toBeCloseTo(45, 1)
  // The arrows move the slider, and ← does not leave the menu (#3029).
  await height.press('ArrowLeft')
  await expect(height).toHaveValue('44')
  await height.press('ArrowRight')
  await expect(height).toHaveValue('45')
  expect(await top(sign)).toBeCloseTo(anchor, 0)
}

async function openAppearance(page: Page) {
  await openPlayerPanel(page, 'Legenda')
  const menu = page.getByRole('dialog', { name: 'Legenda' })
  await menu.getByRole('button', { name: /Aparência\s*Padrão/ }).click()
  return page.getByRole('dialog', { name: 'Aparência' })
}

/** Personalizar: each option redraws the line at once. */
async function customize(page: Page, panel: Locator, cue: Locator) {
  const size = () =>
    cue.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
  const before = await size()
  // The keyboard moves a slider, and the slider says where it is.
  const letters = panel.getByRole('slider', { name: 'Tamanho' })
  await letters.press('ArrowRight')
  await expect(letters).toHaveAttribute('aria-valuetext', '102,5%')
  await letters.fill('150')
  await expect.poll(size).toBeCloseTo(before * 1.5, 0)
  await panel.getByRole('slider', { name: 'Opacidade do fundo' }).fill('100')
  await panel
    .getByRole('group', { name: 'Cor do fundo' })
    .getByRole('radio', { name: 'Azul-escura' })
    .click()
  // Opaque, however the browser writes `color-mix` at 100%.
  await expect(cue).toHaveCSS(
    'background-color',
    /^(rgb\(13, 43, 82\)|color\(srgb 0\.05\d* 0\.16\d* 0\.32\d*\))$/,
  )
  await panel.getByLabel('Cor do texto, Outra cor').fill('#ff5252')
  await expect(cue).toHaveCSS('color', 'rgb(255, 82, 82)')
  await panel.getByRole('radio', { name: 'Ciano' }).click()
  await expect(cue).toHaveCSS('color', 'rgb(77, 208, 225)')
  await panel.getByRole('radio', { name: 'Com serifa' }).click()
  await expect(cue).toHaveCSS('font-family', /Georgia/)
  await panel.getByRole('slider', { name: 'Altura da legenda' }).fill('80')
  const frame = page.locator('[data-player]')
  const middle = await frame.evaluate((e) => {
    const box = e.getBoundingClientRect()
    return box.top + box.height / 2
  })
  await expect.poll(() => bottom(cue)).toBeLessThan(middle)
  await panel.getByRole('radio', { name: 'Sem serifa' }).click()
}

const heightPercent = (cue: Locator) =>
  cue.evaluate((line) => {
    const frame = line.closest('[data-player]')!.getBoundingClientRect()
    return (
      ((frame.bottom - line.getBoundingClientRect().bottom) / frame.height) *
      100
    )
  })

/** Whether the cue overlaps either bar of the controls. */
async function underControls(cue: Locator) {
  return cue.evaluate((line) => {
    const box = line.getBoundingClientRect()
    return [
      ...document.querySelectorAll(
        '[data-controls-top], [data-controls-bottom]',
      ),
    ]
      .map((bar) => bar.getBoundingClientRect())
      .some((bar) => box.bottom > bar.top && box.top < bar.bottom)
  })
}

test(
  'the cue stays clear of the controls while they show, and moves back once they fade',
  {
    tag: '@layout',
  },
  async ({ page }, info) => {
    // Each project plays its own film to keep resume positions separate.
    await loginAsBruno(page)
    const film = info.project.name === 'desktop' ? 'tt9000602' : 'tt9000103'
    const { video, cue } = await playWithCue(page, film)
    const controls = page.locator('[data-controls-content]')
    // A mouse move brings the controls back, on the phone's frame too.
    await controls.dispatchEvent('pointermove', {
      pointerType: 'mouse',
      bubbles: true,
    })
    await expect(controls).toHaveCSS('opacity', '1')
    await expect.poll(() => underControls(cue)).toBe(false)
    // A phone's play and jumps fill the picture's middle: the line waits
    // for them to fade (#2052).
    if (info.project.name === 'mobile') await expect(cue).toBeHidden()
    else await expect(cue).toBeVisible()
    await snap(page, info, 'subtitle-over-controls', video.locator('..'))
    // Once idle, Padrão returns to 6% above the bottom of the picture.
    await expect(controls).toHaveAttribute('data-idle', { timeout: 10_000 })
    await expect(controls).toHaveCSS('opacity', '0')
    await expect(cue).toBeVisible()
    await expect.poll(() => heightPercent(cue)).toBeCloseTo(6, 1)
  },
)

/** Where the canvas of a styled subtitle is painted `colour`, in parts of its
 * size. The screen itself has the shade of the controls over it. */
async function inkOf(page: Page, colour: number[]) {
  const canvas = page.locator('video ~ div > canvas')
  return canvas.evaluate((canvas: HTMLCanvasElement, wanted) => {
    const { width, height } = canvas
    const context = new OffscreenCanvas(width, height).getContext('2d')!
    context.drawImage(canvas, 0, 0)
    const { data } = context.getImageData(0, 0, width, height)
    const found = { count: 0, left: 1, top: 1, bottom: 0 }
    for (let at = 0; at < data.length; at += 4) {
      if ([...wanted, 255].some((v, i) => Math.abs(v - data[at + i]!) > 24))
        continue
      const x = ((at / 4) % width) / width
      const y = Math.floor(at / 4 / width) / height
      found.count++
      found.left = Math.min(found.left, x)
      found.top = Math.min(found.top, y)
      found.bottom = Math.max(found.bottom, y)
    }
    return found
  }, colour)
}

/** A paused film with an ASS subtitle that has a line and a placed sign, and
 * Aparência open. */
async function playWithSign(page: Page, name: string) {
  const { person, email } = await ownOwner(name)
  await engineRun((engine) =>
    engine.run(addHouseholdMember({ household: 'casa-do-bruno', person }), {
      owner: 'bruno',
      account: null,
    }),
  )
  await loginAs(page, email)
  // The file's own style is green, at the bottom; the sign is magenta.
  await page.route('**/placas.ass', (route) =>
    route.fulfill({
      contentType: 'text/plain',
      body: [
        '[Script Info]',
        'ScriptType: v4.00+',
        'PlayResX: 640',
        'PlayResY: 360',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        'Style: Default,Arial,28,&H0000FF00,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,2,10,10,12,1',
        'Style: Placa,Arial,28,&H00FF00FF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,7,10,10,12,1',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        'Dialogue: 0,0:00:00.00,1:00:00.00,Default,,0,0,0,,Uma fala da cena',
        'Dialogue: 0,0:00:00.00,1:00:00.00,Placa,,0,0,0,,{\\pos(60,70)}HOTEL',
      ].join('\n'),
    }),
  )
  await page.route('**/api/tv/resolver', async (route) => {
    const source = (await (await route.fetch()).json()) as object
    await route.fulfill({
      json: {
        ...source,
        styledSubtitles: [{ language: 'pt', url: '/placas.ass' }],
      },
    })
  })
  await page.goto('/filme/tt9000601')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await openPlayerPanel(page, 'Legenda')
  const menu = page.getByRole('dialog', { name: 'Legenda' })
  await menu.getByRole('radio', { name: /Português.*com estilo/ }).click()
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await menu.getByRole('button', { name: /Aparência/ }).click()
  const panel = page.getByRole('dialog', { name: 'Aparência' })
  const speech = page.getByText('Uma fala da cena', { exact: true })
  const sign = () => inkOf(page, [255, 0, 255])
  return { video, panel, speech, sign }
}

test('a paused film shows its sign when the font of the sign comes late (#6114)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the player is the same there')
  const held = Promise.withResolvers<void>()
  let asked = 0
  // The site's service worker asks for it, and not the page.
  await page.context().route(/\/assets\/default-.*\.woff2$/, async (route) => {
    asked++
    await held.promise
    await route.continue()
  })
  const { video, speech, sign } = await playWithSign(page, 'Fonte')
  await expect(speech).toBeVisible()
  await expect.poll(() => asked).toBeGreaterThan(0)
  // By now the page has drawn the moment as often as it does.
  await page.waitForTimeout(1000)
  expect((await sign()).count).toBe(0)
  held.resolve()
  await expect.poll(async () => (await sign()).count).toBeGreaterThan(100)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
})

test('the dialogue of an ASS subtitle takes the look, Padrão too, and a placed sign keeps its place and its own colour (#3944)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the player is the same there')
  const { video, panel, speech, sign } = await playWithSign(page, 'Placas')
  await expect(speech).toHaveCSS('color', 'rgb(255, 181, 46)')
  await expect.poll(async () => (await sign()).count).toBeGreaterThan(100)
  // Nor is it in the canvas a second time, in the file's own style.
  expect((await inkOf(page, [0, 255, 0])).count).toBe(0)
  await snap(page, info, 'subtitle-ass', video.locator('..'))
  const placed = await sign()
  const low = await heightPercent(speech)
  await panel.locator('summary').click()
  await panel.getByRole('slider', { name: 'Altura da legenda' }).fill('50')
  await expect.poll(() => heightPercent(speech)).toBeGreaterThan(low + 20)
  await panel.getByRole('radio', { name: 'Ciano' }).click()
  await expect(speech).toHaveCSS('color', 'rgb(77, 208, 225)')
  const after = await sign()
  expect(after.top).toBeCloseTo(placed.top, 2)
  expect(after.left).toBeCloseTo(placed.left, 2)
})

test('a line leaves on time even when the browser still lists it as active (#2695)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the player is the same there')
  // Chrome under load keeps a line that ended until the next one ends.
  await page.addInitScript(() => {
    Object.defineProperty(TextTrack.prototype, 'activeCues', {
      get(this: TextTrack) {
        return this.cues
      },
    })
  })
  await loginAsBruno(page)
  const { video, cue } = await playWithCue(page, 'tt9000601')
  await video.evaluate((v: HTMLVideoElement) => {
    const track = Array.from(v.textTracks).find((t) => t.mode === 'showing')!
    for (const old of Array.from(track.cues ?? [])) track.removeCue(old)
    const half = v.duration / 2
    track.addCue(new VTTCue(0, half, 'A primeira fala'))
    track.addCue(new VTTCue(half, 3600, 'A segunda fala'))
    v.currentTime = half - 1
    return v.play()
  })
  await expect(cue).toHaveCount(0)
  const lines = page.locator('[data-cue]')
  await expect(lines).toHaveText(['A primeira fala'])
  await expect(lines).toHaveText(['A segunda fala'])
})

import { expectColor, playFile, serveEpisodes } from './embedded-audio-support'
import { browseSeason, openPlayerPanel } from './playback-support'
import { pickVersion } from './playback-steps'
import { expect, loginAsBruno, reactHydrated, snap, test } from './support'

// styled.mkv is 12 seconds of black and silence, an OP chapter and an ASS
// track. Its own tiny font has just one glyph, X, a solid square. The
// second X changes from red to blue at 5 s through karaoke.
// styled-episode.mkv has the same track, font and chapter in the 31 minutes of
// the episode: a file far shorter than its episode is refused (#5929).
test('the sign keeps its font, colours and position across seeks and full screen', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.route('**/api/tv/aparencia', (route) =>
    route.fulfill({ json: {} }),
  )
  const video = await playFile(page, 'styled.mkv', {
    language: 'ja',
    remux: true,
  })
  const seek = (time: number) =>
    video.evaluate((v: HTMLVideoElement, at) => {
      v.pause()
      v.currentTime = at
    }, time)
  await seek(3)
  await openPlayerPanel(page, 'Legenda')
  await page.getByRole('radio', { name: /Português.*com estilo/ }).click()
  await page.keyboard.press('Escape')
  const square = [200 / 640, 0.5] as const
  const shows = (colour: number[]) =>
    expect(async () => {
      await expectColor(video, square, colour)
    }).toPass()
  await shows([255, 0, 0])
  const speech = page.getByText('Chegamos, enfim!', { exact: true })
  const bottom = page.locator('[data-controls-bottom]')
  await expect
    .poll(async () => {
      const box = await speech.boundingBox()
      return box ? box.y + box.height : Infinity
    })
    .toBeLessThan((await bottom.boundingBox())!.y)
  await snap(page, info, 'styled-subtitles', video.locator('..'))
  await openPlayerPanel(page, 'Legenda')
  await page.getByRole('button', { name: /Aparência/ }).click()
  await page.getByRole('radio', { name: 'Amarelo clássico' }).click()
  await expect(speech).toHaveCSS('color', 'rgb(255, 235, 59)')
  const size = () =>
    speech.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
  const before = await size()
  await page.getByText('Personalizar', { exact: true }).click()
  await page.getByRole('slider', { name: 'Tamanho' }).fill('150')
  await expect.poll(size).toBeCloseTo(before * 1.5, 0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await shows([255, 0, 0])
  await seek(7)
  await shows([0, 0, 255])
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true)
  await shows([0, 0, 255])
  await seek(1)
  await shows([0, 0, 0])
})

// styled-fonts.mkv is styled.mkv with 100 KB of something else before its font,
// so that the page has to ask for it (#6057).
test('the lines do not wait for the fonts, and take them when they come', async ({
  page,
}) => {
  await loginAsBruno(page)
  const come = Promise.withResolvers<void>()
  let asked = 0
  await page.route('**/styled-fonts.mkv', async (route) => {
    const range = route.request().headers()['range'] ?? ''
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range) ?? []
    // The one request that starts in the attachments and reads them whole.
    if (Number(from) > 0 && Number(to) - Number(from) > 90_000) {
      asked++
      await come.promise
    }
    await route.continue()
  })
  const video = await playFile(page, 'styled-fonts.mkv', {
    language: 'ja',
    remux: true,
  })
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 3
  })
  await openPlayerPanel(page, 'Legenda')
  await page.getByRole('radio', { name: /Português.*com estilo/ }).click()
  await page.keyboard.press('Escape')
  await expect(
    page.getByText('Chegamos, enfim!', { exact: true }),
  ).toBeVisible()
  await expect(page.locator('[aria-hidden=true] > canvas')).toBeVisible()
  await expect.poll(() => asked).toBe(1)
  // The corner of the square its own font has instead of an X.
  const corner = [230 / 640, 153 / 360] as const
  await expect(expectColor(video, corner, [255, 0, 0])).rejects.toThrow()
  come.resolve()
  await expect(async () => {
    await expectColor(video, corner, [255, 0, 0])
  }).toPass()
  expect(asked).toBe(1)
})

for (const failure of ['ass_no_fonts', 'ass_font_invalid', 'ass_renderer']) {
  test(
    failure + ' keeps plain dialogue and leaves its reason in the report',
    async ({ page }) => {
      await loginAsBruno(page)
      if (failure !== 'ass_renderer') {
        await page.route('**/styled.mkv', async (route) => {
          const response = await route.fetch()
          const body = await response.body()
          const name = body.indexOf('square.ttf')
          if (name >= 0) {
            if (failure === 'ass_no_fonts') body.write('unused.txt', name)
            else {
              const signature = body.indexOf(Buffer.from([0, 1, 0, 0]), name)
              if (signature >= 0) body.write('bad!', signature)
            }
          }
          await route.fulfill({ response, body })
        })
      } else {
        await page.addInitScript(() => {
          HTMLCanvasElement.prototype.transferControlToOffscreen = () => {
            throw new Error('unavailable')
          }
        })
      }
      const sent = page.waitForRequest(
        (request) =>
          request.url().endsWith('/api/falhas') &&
          request.method() === 'POST' &&
          request.postData()?.includes(failure) === true,
      )
      const video = await playFile(page, 'styled.mkv', {
        language: 'ja',
        remux: true,
      })
      await video.evaluate((v: HTMLVideoElement) => {
        v.pause()
        v.currentTime = 3
      })
      await openPlayerPanel(page, 'Legenda')
      await page.getByRole('radio', { name: /Português.*com estilo/ }).click()
      await page.keyboard.press('Escape')
      await expect(
        page.getByText('Chegamos, enfim!', { exact: true }),
      ).toBeVisible()
      expect((await sent).postData()).not.toContain('styled.mkv')
      await video.evaluate((v: HTMLVideoElement) => {
        v.currentTime = 11
      })
      await expect(
        page.getByText('Chegamos, enfim!', { exact: true }),
      ).toHaveCount(0)
    },
  )
}

test('the embedded OP chapter beats the episode recap for this file', async ({
  page,
}, info) => {
  await serveEpisodes(page, { tt9050732: 'styled-episode.mkv' }, 1860)
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.duration))
    .toBeGreaterThan(10)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 1
  })
  const skip = page.getByRole('button', { name: 'Pular abertura' })
  await expect(skip).toBeVisible()
  await expect(skip).toHaveAttribute('data-source', 'chapter')
  await expect(page.getByRole('button', { name: 'Pular resumo' })).toHaveCount(
    0,
  )
  await snap(page, info, 'skip-chapter', video.locator('..'))
  await skip.click()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(2, 1)
})

test('an unreadable ASS script leaves a matching plain track visible', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.route('**/missing.ass', (route) => route.fulfill({ status: 404 }))
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const original = (await response.json()) as object
    await route.fulfill({
      response,
      json: {
        ...original,
        audio: ['pt'],
        styledSubtitles: [{ language: 'pt', url: '/missing.ass' }],
      },
    })
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.locator('video').first()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    const signs = v.addTextTrack('subtitles', 'Portuguese Signs', 'pt')
    signs.addCue(new VTTCue(0, 60, 'Signs only'))
    const track = v.addTextTrack('subtitles', 'Portuguese', 'pt')
    track.mode = 'hidden'
    track.addCue(new VTTCue(0, 60, 'Plain alternative'))
  })
  await openPlayerPanel(page, 'Legenda')
  await pickVersion(page, 'Português', /com estilo/)
  await page.keyboard.press('Escape')
  await expect(
    page.getByText('Plain alternative', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'styled-fallback', video.locator('..'))
})

// A film opened at a place: the Motor makes nothing before it (#6132).
import { opensByMotor } from './motor-list'
import { openPlayerPanel } from './playback-support'
import { expect, test } from './support'

const VOICES = [{ language: 'por', main: true as const }, { language: 'eng' }]
/** In the ninth segment, of 6 seconds each. */
const PLACE = 48.7

test('a film goes on from the saved place, and so does its other file', async ({
  page,
}) => {
  const { video, parts, numbers, goesOn } = await opensByMotor(
    page,
    [
      { says: ['pt', 'en'], voices: VOICES },
      { says: ['pt', 'en'], voices: VOICES, height: 720 },
    ],
    PLACE,
  )
  await goesOn()
  const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  expect(await at()).toBeGreaterThan(PLACE)
  expect(Math.min(...numbers)).toBe(8)
  expect(numbers.slice(0, 2)).toEqual([8, 8])

  await openPlayerPanel(page, 'Qualidade')
  await page
    .getByRole('dialog', { name: 'Qualidade', exact: true })
    .getByRole('radio', { name: /720p/ })
    .click({ force: true })
  await expect.poll(() => parts).toContain('2:picture')
  await goesOn()
  expect(await at()).toBeGreaterThan(PLACE)
  expect(Math.min(...numbers)).toBe(8)
})

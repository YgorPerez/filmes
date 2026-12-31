// A film opened at a place: the Motor makes nothing before it (#6132).
import { opensByMotor } from './motor-list'
import { switchSource } from './playback-steps'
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
  await goesOn(PLACE)
  expect(Math.min(...numbers)).toBe(8)
  expect(numbers.slice(0, 2)).toEqual([8, 8])

  const plays = () => video.evaluate((v: HTMLVideoElement) => v.currentSrc)
  const first = await plays()
  // By its place in the list: a pick in Qualidade measures the picture, and this
  // one is no 720p.
  await switchSource(page)
  await expect.poll(() => parts).toContain('2:picture')
  // The first file plays on until the other one takes its place.
  await expect.poll(plays).not.toBe(first)
  await goesOn(PLACE)
  expect(Math.min(...numbers)).toBe(8)
})

import { expect, test } from 'vite-plus/test'
import { fingerprints } from '../test/fingerprints'
import { carryMarkers, seasonMarkers } from './audio-markers'

const { at, sound, heard, join, theme, endTheme, episode } = fingerprints()
const file = (name: string, n: number, points: Uint32Array) => ({
  file: name,
  episode: n,
  points,
})

test('after two episodes of a season, each gets its intro and its credits', () => {
  const found = seasonMarkers([
    file('a/1', 1, episode(120)),
    file('a/2', 2, episode(40)),
  ])

  const one = found.get('a/1')
  expect(one?.intro?.start).toBeCloseTo(120, -0.5)
  expect(one?.intro?.end).toBeCloseTo(170, -0.5)
  expect(one?.credits?.start).toBeCloseTo(170 + 20 * 60, -0.5)
  expect(one?.credits?.end).toBeCloseTo(170 + 20 * 60 + 70, -0.5)
  const two = found.get('a/2')
  expect(two?.intro?.start).toBeCloseTo(40, -0.5)
  expect(two?.intro?.end).toBeCloseTo(90, -0.5)
  expect(two?.credits?.start).toBeCloseTo(90 + 20 * 60, -0.5)
  expect(one?.recap).toBeUndefined()
  expect(two?.recap).toBeUndefined()
})

test('an episode alone in its season has no markers', () => {
  expect(seasonMarkers([file('a/1', 1, episode(60))]).size).toBe(0)
})

test('a start that quotes an earlier episode is the recap', () => {
  const body = sound(20 * 60)
  // "Anteriormente": three clips of the first episode's body, then the intro.
  const clips = [300, 600, 900].map((s) => heard(body.slice(at(s), at(s + 8))))
  const second = join(
    ...clips,
    sound(10),
    heard(theme),
    sound(20 * 60),
    heard(endTheme),
  )
  const found = seasonMarkers([
    file('a/1', 1, episode(60, body)),
    file('a/2', 2, second),
  ])

  expect(found.get('a/2')?.recap?.start).toBeCloseTo(0, -0.5)
  expect(found.get('a/2')?.recap?.end).toBeCloseTo(24, -0.5)
  expect(found.get('a/2')?.intro?.start).toBeCloseTo(34, -0.5)
  expect(found.get('a/1')?.recap).toBeUndefined()
})

test('another release of the same episode gets the markers carried over', () => {
  const original = file('a/2', 2, episode(40))
  // Another release: 12 s more at the start, another encode of the rest.
  const other = file('b/2', 2, join(sound(12), heard(original.points)))
  const moved = carryMarkers(
    original,
    { intro: { start: 40, end: 90 }, credits: { start: 1290, end: 1360 } },
    other,
  )

  expect(moved.intro?.start).toBeCloseTo(52, -0.5)
  expect(moved.intro?.end).toBeCloseTo(102, -0.5)
  expect(moved.credits?.start).toBeCloseTo(1302, -0.5)
  expect(moved.credits?.end).toBeCloseTo(1372, -0.5)
})

test('a dubbed release gets the recap its own sound cannot show, from the original', () => {
  const body = sound(20 * 60)
  const clips = [300, 600, 900].map((s) => heard(body.slice(at(s), at(s + 8))))
  const original = join(
    ...clips,
    sound(10),
    heard(theme),
    sound(20 * 60),
    heard(endTheme),
  )
  // The dub's recap is dubbed too, so it quotes nothing the first
  // episode (heard only in the original) has; the rest sounds the same.
  const dubbed = join(sound(24), heard(original.slice(at(24))))
  const found = seasonMarkers([
    file('a/1', 1, episode(60, body)),
    file('a/2', 2, original),
    file('b/2', 2, dubbed),
  ])

  expect(found.get('b/2')?.recap?.start).toBeCloseTo(0, -0.5)
  expect(found.get('b/2')?.recap?.end).toBeCloseTo(24, -0.5)
  expect(found.get('b/2')?.intro?.start).toBeCloseTo(34, -0.5)
})

test('a release heard only in part gets what was heard and nothing else', () => {
  const second = episode(40)
  // Only the first five minutes were heard: the rest is unknown (0).
  const partial = second.map((p, i) => (i < at(300) ? p : 0))
  const found = seasonMarkers([
    file('a/1', 1, episode(120)),
    file('c/2', 2, partial),
  ])

  expect(found.get('c/2')?.intro?.start).toBeCloseTo(40, -0.5)
  expect(found.get('c/2')?.credits).toBeUndefined()
})

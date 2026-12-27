import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FIRE_TV_ANSWERS,
  inTesting,
  TV_CHOICES,
  tvChoice,
  tvGuide,
  tvGuidePath,
  type TvKind,
} from './tv-guide.ts'

const KINDS: readonly TvKind[] = [
  'fire-os',
  'vega-os',
  'android-tv',
  'samsung-lg',
  'chromecast',
  'other',
]
const typed = (kind: TvKind, code?: string) =>
  tvGuide(kind, code).steps.flatMap((step) => step.typed ?? [])
const words = (kind: TvKind) => JSON.stringify(tvGuide(kind))

void test('she picks from five names, and a Fire TV asks for its system first', () => {
  assert.deepEqual(
    TV_CHOICES.map(({ label }) => label),
    [
      'Fire TV',
      'Android TV ou Google TV',
      'Samsung ou LG',
      'Chromecast sem Google TV',
      'Outra TV',
    ],
  )
  assert.equal(TV_CHOICES[0].choice, 'fire-tv')
  assert.deepEqual(
    FIRE_TV_ANSWERS.map(({ choice }) => choice),
    ['fire-os', 'vega-os'],
  )
})

void test('a kind is "em teste" until it is proven, and one with no path never is', () => {
  assert.deepEqual(
    KINDS.filter((kind) => inTesting(kind, [])),
    ['fire-os', 'vega-os', 'android-tv', 'samsung-lg', 'chromecast'],
  )
  assert.equal(inTesting('vega-os', ['vega-os']), false)
  assert.equal(inTesting('samsung-lg', ['vega-os']), true)
})

void test('every choice has an address that leads back to it', () => {
  for (const choice of ['fire-tv', ...KINDS] as const) {
    const url = new URL(tvGuidePath(choice), 'https://finder.example')
    assert.equal(url.pathname, '/na-tv')
    assert.equal(tvChoice(url.searchParams.get('tv')), choice)
  }
  assert.equal(tvGuidePath(), '/na-tv')
  assert.equal(tvChoice('geladeira'), undefined)
  assert.equal(tvChoice(null), undefined)
})

void test('Downloader takes the short address, or its code once there is one', () => {
  for (const kind of ['fire-os', 'android-tv'] as const) {
    assert.deepEqual(typed(kind), ['finder.temestudo.cloud/apk'])
    assert.deepEqual(typed(kind, '1234567'), ['1234567'])
  }
})

void test('a failed install leads to the TV page', () => {
  for (const kind of ['fire-os', 'android-tv'] as const)
    assert.deepEqual(
      tvGuide(kind).fallback?.steps.flatMap((step) => step.typed ?? []),
      ['finder.temestudo.cloud/tv'],
    )
})

void test('a TV that installs nothing gets the TV page and no Downloader', () => {
  for (const kind of ['vega-os', 'samsung-lg'] as const) {
    assert.deepEqual(typed(kind), ['finder.temestudo.cloud/tv'])
    assert.doesNotMatch(words(kind), /Downloader/)
  }
})

void test('the Chromecast path says an iPhone cannot cast to it', () => {
  assert.match(words('chromecast'), /iPhone ou iPad não transmite/)
})

void test('another TV gets the sticks that work apart from those that do not', () => {
  const { sticks } = tvGuide('other')
  assert.deepEqual(sticks, {
    work: [
      'Fire TV Stick HD de 2024 (1ª geração)',
      'Fire TV Stick Lite',
      'Fire TV Stick 4K Plus',
      'Fire TV Stick 4K Max',
      'Fire TV Cube',
    ],
    avoid: [
      'Fire TV Stick 4K Select (2025)',
      'Fire TV Stick HD de 2026 (2ª geração)',
      'Fire TV Stick 4K de 3ª geração',
    ],
  })
  assert.doesNotMatch(words('other'), /https?:|R\$/)
})

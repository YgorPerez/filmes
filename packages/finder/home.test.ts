import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  cardInfo,
  homeHero,
  returnToShelf,
  homeRows,
  trailerAutoplay,
  trailerEmbed,
  youtubeId,
} from './home.ts'

void test('Home from a search result keeps the group and chooser but leaves both screens', () => {
  const session = {
    kind: 'shelf' as const,
    viewers: ['a', 'b'],
    chooser: 'b',
    shelf: ['x'],
  }
  const detail = { ...session, film: 'y', search: { query: 'yy' } }
  const home = returnToShelf(detail)
  assert.deepEqual(home, { ...session, film: undefined, search: undefined })
  assert.deepEqual(returnToShelf(home), home)
  assert.equal(detail.film, 'y')
})

const film = (id: string) => ({
  id,
  title: id,
  ...(id === 'z' && { position: 10, lengthMs: 100 }),
})
const shelves = [
  { slug: 'para-voce', title: 'Para você', films: [film('a'), film('b')] },
  { slug: 'leve', title: 'Leve', films: [film('c')] },
  { slug: 'series', title: 'Séries para você', films: [film('s')] },
  { slug: 'aposta', title: 'Aposta', films: [film('d')] },
  { slug: 'lancamentos', title: 'Lançamentos', films: [film('e')] },
  { slug: 'da-sua-lista', title: 'Da sua lista', films: [film('f')] },
  { slug: 'tenso', title: 'Tenso', films: [film('g')] },
  { slug: 'pra-pensar', title: 'Pra pensar', films: [] },
]

void test('the home follows the map: continue, Para você, moods, lists, releases, Aposta', () => {
  const rows = homeRows({ shelves, unfinished: [film('z')] })
  assert.deepEqual(
    rows.map((row) => row.key),
    [
      'continuar',
      'para-voce',
      'leve',
      'tenso',
      'da-sua-lista',
      'lancamentos',
      'aposta',
      'series',
    ],
  )
  assert.equal(rows[0]!.films[0]?.id, 'z')
  assert.equal(homeHero(rows)?.id, 'a')
})

void test('in a group, the group recommendation is Para você and leads the hero', () => {
  const rows = homeRows({ shelves, group: [film('g1'), film('g2')] })
  assert.deepEqual(rows.slice(0, 2), [
    { key: 'grupo', title: 'Para você', films: [film('g1'), film('g2')] },
    { key: 'leve', title: 'Leve', films: [film('c')] },
  ])
  assert.ok(!rows.some((row) => row.key === 'para-voce'))
  assert.equal(homeHero(rows)?.id, 'g1')
})

void test('an empty home has no hero, and one with only progress leads with it', () => {
  assert.equal(homeHero(homeRows({ shelves: [] })), undefined)
  const rows = homeRows({ shelves: [], unfinished: [film('z')] })
  assert.equal(homeHero(rows)?.id, 'z')
})

void test('the trailer plays muted by itself only where it exists and the device can afford it', () => {
  const trailer = 'https://www.youtube.com/watch?v=hOrAsPtBr01'
  assert.equal(trailerAutoplay(trailer, {}), true)
  assert.equal(trailerAutoplay(trailer, { memory: 8 }), true)
  assert.equal(trailerAutoplay(trailer, { memory: 2 }), false)
  assert.equal(trailerAutoplay(trailer, { lowMemory: true }), false)
  assert.equal(trailerAutoplay(trailer, { saveData: true }), false)
  assert.equal(trailerAutoplay(trailer, { reducedMotion: true }), false)
  assert.equal(trailerAutoplay(null, {}), false)
  assert.equal(trailerAutoplay('https://evil.example/watch?v=x', {}), false)
})

void test('only a YouTube link becomes a muted, privacy-enhanced embed', () => {
  assert.equal(youtubeId('https://youtu.be/abcDEF123'), 'abcDEF123')
  assert.equal(youtubeId('https://www.youtube.com/watch?v=a&b=c'), null)
  const embed = new URL(
    trailerEmbed('https://www.youtube.com/watch?v=hOrAsPtBr01')!,
  )
  assert.equal(embed.origin, 'https://www.youtube-nocookie.com')
  assert.equal(embed.pathname, '/embed/hOrAsPtBr01')
  assert.equal(embed.searchParams.get('mute'), '1')
  assert.equal(embed.searchParams.get('autoplay'), '1')
  assert.equal(trailerEmbed(undefined), null)
})

void test('film thresholds, dismissal and episode progress apply across poster rows', () => {
  const points = [2, 3, 95, 96].map((position) => ({
    id: String(position),
    position,
    lengthMs: 100,
  }))
  const episode = { id: 'show', episode: { code: 'T2E5' }, position: 0 }
  const hidden = { id: 'hidden', position: 50, lengthMs: 100, dismissed: true }
  const unfinished = [...points, episode, hidden]
  const rows = homeRows<{ id: string } & Parameters<typeof cardInfo>[0]>({
    unfinished,
    shelves: [{ title: 'Lista', films: unfinished.map(({ id }) => ({ id })) }],
  })
  assert.deepEqual(
    rows[0]?.films.map((f) => f.id),
    ['3', '95', 'show'],
  )
  assert.deepEqual(
    rows[1]?.films.map((f) => cardInfo(f).percent),
    [2, 3, 95, 96, 0, 50],
  )
  assert.equal(
    cardInfo({ year: 2010, predicted: 8.7 }).detail,
    '2010 · previsto 8,7',
  )
})

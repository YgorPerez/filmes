// The Retrospectiva's share image (#628, #3324), as who gets the link asks for it: each kind at its own address, told
// from what a visitor sees. The titles a picture tells of show in the posters it asks TMDB for, which a stand-in
// `fetch` answers: no test uses the network.
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import {
  makeEngine,
  markEpisodes,
  personRate,
  personSeen,
  signIn,
  type Engine,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDED } from '../../../packages/engine/test/sources/support'
import { Route } from '#/routes/u/$handle/retrospectiva/$ano/imagem[.]png'
import * as engines from './engine'
import * as owners from './owners'
import { yearInReviewImagePage } from './stats'

const HORAS = 'tt9000104'
const MILAGRES = 'tt9000601'
const VILA = 'tt9050701'
/** TMDB's poster of each, in the recordings. */
const HORAS_POSTER = 'hOrAsLeNtAs9104.jpg'
const VILA_POSTER = 'vIlAsErEnA9501.jpg'

let engine: Engine
/** The posters asked of TMDB. */
let asked: string[]

/** Ana's 2025: As Horas Lentas, an episode of Vila Serena and, "só eu",
 * the film she liked most. */
beforeEach(async () => {
  engine = makeEngine({ ...useFixture().vars, ...RECORDED })
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  asked = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.slice(url.lastIndexOf('/') + 1))
    return new Response(null, { status: 404 })
  })
  const signed = await engine.run(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.exitCode !== 0 || signed.output.kind !== 'account')
    throw new Error('no account')
  const as = { account: signed.output.account, owner: 'ana' }
  const see = (film: string, rating: string, hidden: boolean) =>
    personSeen({
      person: 'ana',
      film,
      watched: '2025-03-10',
      source: 'página do filme',
      rating,
      private: hidden,
    })
  const marked = markEpisodes({
    person: 'ana',
    show: VILA,
    episodes: ['tt9050711'],
    date: '2025-01-05',
  })
  const rated = personRate({
    person: 'ana',
    ratings: [{ film: VILA, rating: 9 }],
  })
  for (const { exitCode } of [
    await engine.run(see(HORAS, '8/10', false), as),
    await engine.run(see(MILAGRES, '10/10', true), as),
    await engine.run(marked, as),
    await engine.run(rated, as),
  ])
    if (exitCode !== 0) throw new Error('not written')
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await engine.dispose()
})

/** `GET .../imagem.png` as nobody, or as `person`. */
const image = (query = '', person: string | null = null, handle = 'ana') => {
  vi.spyOn(owners, 'currentOwner').mockResolvedValue(
    person === null
      ? null
      : { person, name: person, email: `${person}@example.org`, admin: false },
  )
  const { GET: get } = (
    Route.options.server as {
      handlers: {
        GET: (input: { request: Request; params: object }) => Promise<Response>
      }
    }
  ).handlers
  return get({
    request: new Request(
      `https://x/u/${handle}/retrospectiva/2025/imagem.png${query}`,
    ),
    params: { handle, ano: '2025' },
  })
}

/** The picture at `query` and the posters it has. */
const drawn = async (query: string) => {
  asked = []
  const response = await image(query)
  expect(response.status).toBe(200)
  return {
    picture: Buffer.from(await response.arrayBuffer()).toString('base64'),
    posters: [...new Set(asked)].sort(),
  }
}

it('tells the kind of its address, and everything without one', async () => {
  const all = await drawn('')
  expect(all.posters).toEqual([HORAS_POSTER, VILA_POSTER])
  expect((await drawn('?tipo=filmes')).posters).toEqual([HORAS_POSTER])
  expect((await drawn('?tipo=series')).posters).toEqual([VILA_POSTER])
  expect((await drawn('?formato=story&tipo=series')).posters).toEqual([
    VILA_POSTER,
  ])
  // Nothing of the kind in the year is a picture too: the link's preview.
  expect((await drawn('?tipo=anime')).posters).toEqual([])
  // A word that is no kind is no kind.
  expect(await drawn('?tipo=drama')).toEqual(all)
})

it('never gives one kind the picture of another', async () => {
  const pictures = []
  for (const format of ['', '&formato=story'])
    for (const kind of ['tudo', 'filmes', 'series', 'anime'])
      pictures.push((await drawn(`?tipo=${kind}${format}`)).picture)
  expect(new Set(pictures).size).toBe(8)
  // Anyone's browser keeps an address for an hour; hers keeps nothing.
  const visited = await image('?tipo=series')
  expect(visited.headers.get('cache-control')).toBe('public, max-age=3600')
  const own = await image('?tipo=series', 'ana')
  expect(own.headers.get('cache-control')).toBe('private, no-store')
})

const KINDS = ['all', 'films', 'shows', 'anime'] as const

it.each(KINDS)(
  'tells of %s only what a visitor sees, to herself too',
  async (kind) => {
    const seen = await yearInReviewImagePage(engine, 'ana', null, 2025, kind)
    if (seen === null || seen === 'unknown') throw new Error('no image')
    // Not even that she liked another film more, "só eu".
    expect(JSON.stringify(seen)).not.toContain(MILAGRES)
    expect(seen.values.numbers.find(({ key }) => key === 'films')?.value).toBe(
      kind === 'all' || kind === 'films' ? 1 : undefined,
    )
    expect(seen.review).not.toHaveProperty('sessions')
    expect(seen.review).not.toHaveProperty('favouriteChoice')
    expect(
      await yearInReviewImagePage(engine, 'ana', 'ana', 2025, kind),
    ).toEqual(seen)
  },
)

it('has no image where there is no Perfil', async () => {
  for (const kind of ['', '?tipo=series'])
    expect((await image(kind, null, 'ninguem')).status).toBe(404)
})

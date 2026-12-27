import { Effect } from 'effect'
import { filmPage, updateAnimeMap, updateAnimeFacts } from '@filmes/engine'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { type Fixture, useFixture, ROOT } from '../../engine/test/fixture.ts'
import { loveHelena } from '../../engine/test/recommendation/support.ts'
import { ORIGINAL, RELEASE, addReleases } from '../../engine/test/releases.ts'
import { crowdedCatalog } from '../../engine/test/titled-catalog.ts'
import { makeAnimation } from '../../engine/test/make-anime.ts'
import { connect } from './connect.ts'
import {
  RECORDINGS,
  RECORDED,
  recordingsCopy,
} from '../../engine/test/sources/support.ts'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { refreshReleases } from '@filmes/engine'
import { INSTRUCTIONS } from '../src/index.ts'

describe('browse catalog', () => {
  const ids = (page: { films: Array<{ id: string }> }) =>
    page.films.map((f) => f.id)

  describe('browse_catalog', () => {
    test('a language goes by the name of a variant too (#3372)', async () => {
      const fixture = useFixture()
      const db = new DatabaseSync(fixture.database)
      db.exec(`UPDATE idiomas_originais SET idioma_id = 'Q7976', rotulo = 'inglês americano'
                WHERE filme_id = 'tt9000201'`)
      db.close()
      const c = await connect(fixture)
      const whole = await c.ok('browse_catalog', { language: 'inglês' })
      const variant = await c.ok('browse_catalog', {
        language: 'Inglês Americano',
      })
      assert.ok(whole.total > 1)
      assert.equal(variant.total, whole.total)
    })

    test('sorts by IMDb rating above 25,000 votes unless minVotes replaces the floor', async () => {
      const c = await connect(useFixture(), 'bruno')

      const ranked = await c.ok('browse_catalog', {
        sort: 'rating',
        limit: 60,
      })
      const explicitFloor = await c.ok('browse_catalog', {
        sort: 'rating',
        minVotes: 25000,
        limit: 60,
      })
      const lowerFloor = await c.ok('browse_catalog', {
        sort: 'rating',
        minVotes: 1000,
        limit: 60,
      })

      assert.equal(ranked.total, explicitFloor.total)
      assert.deepEqual(ids(ranked), ids(explicitFloor))
      assert.ok(
        ranked.films.every((film: { votes: number }) => film.votes >= 25000),
      )
      assert.equal(ids(lowerFloor)[0], 'tt9005605')
    })

    test("'unseen' is about the logged-in Dono when no Pessoa is named", async () => {
      const c = await connect(useFixture(), 'bruno')

      const all = await c.ok('browse_catalog', { limit: 60 })
      const unseen = await c.ok('browse_catalog', { seen: 'unseen', limit: 60 })
      const seen = await c.ok('browse_catalog', { seen: 'seen', limit: 60 })

      assert.ok(seen.total > 0)
      assert.equal(unseen.total + seen.total, all.total)
    })

    test('a page is of films unless the kind says otherwise; Anime mixes them (#2713)', async () => {
      const c = await connect(useFixture(), 'bruno')

      const plain = await c.ok('browse_catalog', { minVotes: 50000 })
      const anime = await c.ok('browse_catalog', { kind: 'anime' })

      assert.deepEqual(
        plain.films.map((f: { kind: string }) => f.kind),
        ['film', 'film', 'film', 'film'],
      )
      assert.deepEqual(
        anime.films.map((f: { id: string; kind: string }) => [f.id, f.kind]),
        [
          ['tt9271302', 'show'],
          ['tt9271301', 'film'],
        ],
      )
    })

    test('the second tap of a Nota and of the top 250: below it, and without them (#3173)', async () => {
      const c = await connect(useFixture(), 'bruno')
      const total = async (input: Record<string, unknown>) =>
        (await c.ok('browse_catalog', { kind: 'all', ...input })).total
      const all = await total({})

      const below = await c.ok('browse_catalog', {
        kind: 'all',
        belowRating: 7,
      })

      assert.ok(below.total > 0)
      assert.ok(below.films.every((f: { rating: number }) => f.rating < 7))
      assert.equal(
        below.total,
        (await total({ minRating: 0 })) - (await total({ minRating: 7 })),
      )
      assert.equal(
        await total({ notTopRated: true }),
        all - (await total({ topRated: true })),
      )
    })

    test('one of the tags is enough, as ever, unless every one is asked (#3843)', async () => {
      const c = await connect(useFixture(), 'bruno')
      const include = { tags: ['feel-good', 'suspense'] }
      const found = async (input: Record<string, unknown>) =>
        (
          await c.ok('browse_catalog', { include, limit: 60, ...input })
        ).films.map((f: { id: string }) => f.id)

      const any = await found({})
      const all = await found({ allTags: true })

      assert.deepEqual(all.toSorted(), ['tt9001101', 'tt9001103'])
      assert.ok(any.length > all.length)
      assert.deepEqual(await found({ allTags: false }), any)
    })

    test('the second tap of the votes, the Classificação and the Watchlist (#3175)', async () => {
      const c = await connect(useFixture(), 'bruno')
      const total = async (input: Record<string, unknown>) =>
        (await c.ok('browse_catalog', { kind: 'all', ...input })).total
      const all = await total({})

      assert.equal(
        await total({ belowVotes: 1000 }),
        all - (await total({ minVotes: 1000 })),
      )
      assert.equal(
        await total({ aboveAgeRating: '12' }),
        (await total({ maxAgeRating: '18' })) -
          (await total({ maxAgeRating: '12' })),
      )
      assert.equal(
        await total({ notOnWatchlist: true }),
        all - (await total({ onWatchlist: true })),
      )
    })

    test('an anime says it is one in the page and in the search, and is called Anime (#3188)', async () => {
      const c = await connect(useFixture(), 'bruno')

      const page = await c.ok('browse_catalog', { kind: 'anime' })
      const found = await c.ok('search_catalog', {
        query: 'Pequenos Espíritos',
      })

      assert.deepEqual(
        page.films.map((f: { anime?: true }) => f.anime),
        [true, true],
      )
      assert.equal(found.shows[0].anime, true)
      assert.match(INSTRUCTIONS, /`anime: true`[^.]*Anime/)
    })

    test('a donghua and an aeni say Anime too (#4186)', async () => {
      const fixture = useFixture()
      makeAnimation(fixture, 'tt9050702', { language: 'Q9192' })
      makeAnimation(fixture, 'tt9271303', { country: 'Q884' })
      const c = await connect(fixture, 'bruno')

      const page = await c.ok('browse_catalog', { kind: 'anime' })

      assert.deepEqual(
        page.films
          .filter((f: { anime?: true }) => f.anime === true)
          .map((f: { id: string }) => f.id)
          .sort(),
        ['tt9050702', 'tt9271301', 'tt9271302', 'tt9271303'],
      )
    })

    test('kinds combine in `include` and `exclude`: séries without anime (#3172)', async () => {
      const c = await connect(useFixture(), 'bruno')

      const shows = await c.ok('browse_catalog', { kind: 'show' })
      const without = await c.ok('browse_catalog', {
        include: { kinds: ['show'] },
        exclude: { kinds: ['anime'] },
      })

      assert.equal(without.total, shows.total - 1)
      assert.ok(
        without.films.every((f: { id: string }) => f.id !== 'tt9271302'),
      )
    })
  })
})

describe('browse catalog offers', () => {
  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  const ids = (page: { films: Array<{ id: string }> }) =>
    page.films.map((f) => f.id)

  test('offerTypes says which offers of a service count', async () => {
    const c = await connect(useFixture(), 'bruno', TMDB)
    const apple = { include: { services: [2] } }

    const plain = await c.ok('browse_catalog', apple)
    const toBuy = await c.ok('browse_catalog', {
      ...apple,
      offerTypes: ['buy'],
    })
    const refused = await c.client.callTool({
      name: 'browse_catalog',
      arguments: { ...apple, offerTypes: ['pirate'] },
    })

    assert.deepEqual(ids(plain), [])
    assert.deepEqual(ids(toBuy), ['tt9000104'])
    assert.equal(refused.isError, true)
  })

  test('releaseYear is this year or the last, by Today', async () => {
    // The fixture has 2 films of 2023 and 4 of 2022.
    const c = await connect(useFixture(), 'bruno', {
      FILMES_HOJE: '2023-06-01',
    })

    const now = await c.ok('browse_catalog', { releaseYear: 'this' })
    const last = await c.ok('browse_catalog', { releaseYear: 'last' })

    assert.equal(now.total, 2)
    assert.equal(last.total, 4)
    assert.ok(last.films.every((film: { year: number }) => film.year === 2022))

    // One set with the decades, on both sides (#3175).
    const both = await c.ok('browse_catalog', {
      include: { releaseYears: ['this', 'last'] },
    })
    const decade = await c.ok('browse_catalog', {
      include: { decades: [2020] },
    })
    const without = await c.ok('browse_catalog', {
      include: { decades: [2020] },
      exclude: { releaseYears: ['this', 'last'] },
    })
    assert.equal(both.total, 6)
    assert.equal(without.total, decade.total - 6)
  })
})

describe('content notes', () => {
  const RECORDED = {
    FILMES_DDD_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
  }

  describe('content_notes', () => {
    test('gives each theme with its state and votes, and the attribution', async () => {
      const c = await connect(useFixture(), 'bruno', RECORDED, { admin: false })

      const notes = await c.ok('content_notes', { film: 'tt9000104' })

      assert.equal(notes.source.attribution, 'Powered by DoesTheDogDie.com')
      assert.deepEqual(notes.notes[0], {
        topic: 'a dog dies',
        label: 'um cachorro morre',
        state: 'yes',
        yes: 12,
        no: 2,
      })
    })

    test('without the key, warns and gives no source', async () => {
      const c = await connect(useFixture(), 'bruno')

      const notes = await c.ok('content_notes', { film: 'tt9000104' })

      assert.equal(notes.source, null)
      assert.equal(notes.warnings.length, 1)
    })
  })
})

describe('film details', () => {
  describe('film_details', () => {
    test('an id out of the Catálogo answers unknown_target', async () => {
      const c = await connect(useFixture(), 'bruno')

      const answer = await c.error('film_details', {
        films: ['tt9055801', 'tt0000000'],
      })

      assert.equal(answer.error.code, 'unknown_target')
    })

    test('gives the ten roles, and who only TMDB has by its id (#3819)', async () => {
      const fixture = useFixture()
      const recordings = recordingsCopy(fixture)
      writeFileSync(
        join(recordings, 'tmdb/extras-9055801.json'),
        JSON.stringify({
          keywords: { keywords: [] },
          credits: {
            crew: [
              { id: 1, name: 'Outra Pessoa', job: 'Director' },
              { id: 2, name: 'Célia Marinho', job: 'Novel' },
            ],
          },
        }),
      )
      const c = await connect(fixture, 'bruno', {
        ...RECORDED,
        FILMES_GRAVACOES: recordings,
      })

      const { films, attributions } = await c.ok('film_details', {
        films: ['tt9055801'],
      })

      assert.deepEqual(Object.keys(films[0].crew), [
        'director',
        'writer',
        'originalAuthor',
        'cinematography',
        'editor',
        'music',
        'producer',
        'casting',
        'productionDesigner',
        'costumeDesigner',
      ])
      assert.equal(films[0].crew.director[0].name, 'Irene Faria')
      assert.deepEqual(films[0].crew.originalAuthor, [
        { id: 'tmdb-person-2', name: 'Célia Marinho' },
      ])
      assert.equal(attributions[0].source, 'TMDB')
    })

    test('takes at most 10 films', async () => {
      const c = await connect(useFixture(), 'bruno')

      const answer = await c.call('film_details', {
        films: Array.from({ length: 11 }, (_, i) => `tt90551${i + 10}`),
      })

      assert.equal(answer.isError, true)
    })
  })

  describe('recommend and billboard', () => {
    type Card = { id: string; ageRating: unknown; cast: unknown }

    const byId = (films: Card[]) =>
      Object.fromEntries(films.map((f) => [f.id, f]))

    test('carry each film ClassInd and the first names of its cast', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const c = await connect(fixture, 'bruno')

      const output = await c.ok('recommend', { attendees: ['dono'], count: 15 })
      const { billboard } = await c.ok('billboard', {
        session: output.session.id,
      })

      for (const films of [output.films, billboard.films]) {
        const film = byId(films)
        // As Horas Lentas: ClassInd 12, no cast in the Catálogo.
        assert.equal(film.tt9000104?.ageRating, '12')
        assert.deepEqual(film.tt9000104?.cast, [])
        // Voo Noturno: no ClassInd; of the IMDb top 3, one has an item.
        assert.equal(film.tt9001902?.ageRating, null)
        assert.deepEqual(film.tt9001902?.cast, ['Rita Lobo'])
      }
    })
  })
})

describe('search catalog', () => {
  describe('search_catalog', () => {
    test('gives the target for a Declarado, which person then records', async () => {
      const c = await connect(useFixture(), 'bruno')

      const { people } = await c.ok('search_catalog', {
        query: 'Helena Prado',
        kinds: ['person'],
        limit: 1,
      })
      const [helena] = people
      await c.ok('person', {
        action: 'state',
        person: 'iara',
        text: 'adora a Helena Prado',
        entity: helena.id,
        reaction: 'love',
      })
      const view = await c.ok('person', { action: 'view', person: 'iara' })

      assert.deepEqual(helena.links, ['director'])
      assert.ok(JSON.stringify(view).includes(helena.id))
    })

    test('a title of another country finds the film, which keeps its title (#3816)', async () => {
      const c = await connect(useFixture(), 'bruno')

      const { films } = await c.ok('search_catalog', { query: '砂の灯台' })

      assert.deepEqual(
        films.map((f: Record<string, unknown>) => [
          f.id,
          f.title,
          f.otherCountry,
        ]),
        [['tt9000101', 'O Farol de Areia', true]],
      )
    })

    test('a whole title of another country keeps a place among partial matches (#3816)', async () => {
      const fixture = useFixture()
      const { partial } = await crowdedCatalog(fixture)
      const c = await connect(fixture, 'bruno')

      const { films } = await c.ok('search_catalog', { query: 'alecrim' })

      assert.deepEqual(
        films.map((f: { id: string }) => f.id),
        [...partial.slice(0, 7), 'tt9000102'],
      )
    })

    test('kinds: ["anime"] finds the anime, films and séries (#3189)', async () => {
      const c = await connect(useFixture(), 'bruno')
      const ids = async (query: string) => {
        const found = await c.ok('search_catalog', { query, kinds: ['anime'] })
        return [...found.films, ...found.shows].map((t: { id: string }) => t.id)
      }

      assert.deepEqual(await ids('Lanterna do Vale'), ['tt9271301'])
      assert.deepEqual(await ids('Pequenos Espíritos'), ['tt9271302'])
      assert.deepEqual(await ids('Vila Serena'), [])
    })

    test('a work the IMDb lists twice is found once by either id, and a mark on one is on it (#3377)', async () => {
      const c = await connect(addReleases(useFixture()), 'bruno')
      for (const query of ['Vila Serena', ORIGINAL, RELEASE]) {
        const { shows } = await c.ok('search_catalog', { query })
        assert.deepEqual(
          shows.map((t: { id: string }) => t.id),
          [ORIGINAL],
        )
      }
      const { id } = await c.ok('list_create', {
        title: 'Séries',
        films: [ORIGINAL, 'tt9000301'],
      })
      const list = await c.ok('list_add_film', {
        list: id,
        film: RELEASE,
        note: 'a de 2021',
      })
      assert.deepEqual(
        list.items.map((i: { film: string; note: string | null }) => [
          i.film,
          i.note,
        ]),
        [
          [ORIGINAL, 'a de 2021'],
          ['tt9000301', null],
        ],
      )
    })

    test('a query too short is the engine coded refusal; a bad limit, the schema', async () => {
      const c = await connect(useFixture(), 'bruno')

      const short = await c.error('search_catalog', { query: 'é' })
      const limit = await c.call('search_catalog', { query: 'mar', limit: 99 })

      assert.equal(short.error.code, 'invalid_usage')
      assert.equal(limit.isError, true)
      assert.match(JSON.stringify(limit.content), /Input validation error/)
    })
  })
})

describe('search tags', () => {
  describe('search_tags', () => {
    test('finds a tag by its pt-BR label, which recommend then takes', async () => {
      const fixture = useFixture()
      writeFileSync(
        join(fixture.config, 'tag_labels.toml'),
        '["enemies to lovers"]\nlabel = "de inimigos a amantes"\n',
      )
      const c = await connect(fixture, 'bruno')

      const found = await c.ok('search_tags', { query: 'Inimigos' })
      assert.deepEqual(found.tags, [
        {
          name: 'enemies to lovers',
          label: 'de inimigos a amantes',
          sources: ['movielens'],
        },
      ])

      const output = await c.ok('recommend', {
        attendees: ['dono'],
        count: 10,
        tags: ['enemies to lovers'],
        onlyTags: ['enemies to lovers'],
      })
      assert.deepEqual(
        output.films.map((f: { title: string }) => f.title),
        ['Dia de Feira'],
      )
      assert.ok(
        output.films[0].filmLines.some(
          (l: { text: string }) => l.text === 'tag: de inimigos a amantes',
        ),
      )
    })
  })
})

describe('releases', () => {
  /** A connection after the daily read: no tool waits for the shows. */
  const connectAfterRead = async (person: string, fixture: Fixture) => {
    await fixture.ok(refreshReleases, RECORDED)
    return connect(fixture, person, RECORDED)
  }

  test('lists the window by popularity, each title with an IMDb id with its tconst (#2459)', async () => {
    const c = await connectAfterRead('bruno', useFixture())

    const out = await c.ok('releases', {})

    assert.deepEqual(
      out.items.map((item: { tmdbId: number; filmId: string | null }) => [
        item.tmdbId,
        item.filmId,
      ]),
      [
        [64006, 'tt9200601'],
        [65003, 'tt9408203'],
        [64004, 'tt9000701'],
        [64001, 'tt9000601'],
        [64002, null],
        [65001, 'tt9408201'],
        [64005, 'tt9200602'],
        [65002, null],
        [9501, 'tt9050701'],
      ],
    )
    assert.equal(out.items[0].originalTitle, 'Guardians: Final Hour')
    assert.deepEqual(out.warnings, [])
  })

  test('each says its kind, and the kinds filter (#4084)', async () => {
    const c = await connectAfterRead('bruno', useFixture())
    const listed = async (kinds: object) =>
      (await c.ok('releases', { kinds })).items.map(
        (item: { tmdbId: number; kind: string }) => [item.tmdbId, item.kind],
      )

    assert.deepEqual(await listed({ include: ['show'] }), [
      [65003, 'show'],
      [65001, 'show'],
      [65002, 'show'],
      [9501, 'season'],
    ])
    assert.deepEqual(
      (await listed({ exclude: ['show'] })).map(([id]: [number]) => id),
      [64006, 64004, 64001, 64002, 64005],
    )
    const { tools } = await c.client.listTools()
    const tool = tools.find(({ name }) => name === 'releases')
    assert.match(tool?.description ?? '', /Sem `kinds`, vêm filmes e séries/)
  })

  test('a season says its number, and hers come to her alone (#4085)', async () => {
    const fixture = useFixture()
    const listed = async (person: string) =>
      (await (await connectAfterRead(person, fixture)).ok('releases', {})).items
        .filter((item: { kind: string }) => item.kind === 'season')
        .map((item: { filmId: string; season: number; title: string }) => [
          item.filmId,
          item.season,
          item.title,
        ])

    const everyones = ['tt9050701', 4, 'Vila Serena']
    assert.deepEqual(await listed('vera'), [
      everyones,
      ['tt9050703', 2, 'Estação Norte'],
    ])
    assert.deepEqual(await listed('bruno'), [everyones])
  })

  test('recommend accepts an added release as similar', async () => {
    const { ok } = await connect(useFixture(), 'bruno', RECORDED)
    const { items } = await ok('releases')
    const { filmId } = items.find(
      (item: { tmdbId: number }) => item.tmdbId === 64006,
    )
    assert.equal(filmId, 'tt9200601')
    const result = await ok('recommend', {
      attendees: ['bruno'],
      similar: [filmId],
    })
    assert.deepEqual(result.constraints.similar.films, [filmId])
  })

  test('the server and releases explain how to use the IMDb id', async () => {
    const { client } = await connect(useFixture())
    const { tools } = await client.listTools()
    const releases = tools.find((tool) => tool.name === 'releases')
    for (const text of [client.getInstructions(), releases?.description]) {
      assert.match(text ?? '', /IMDb[^.]*`filmId`[^.]*`similar`/)
    }
  })

  test('sort date: the oldest date first', async () => {
    const c = await connectAfterRead('bruno', useFixture())

    const out = await c.ok('releases', { sort: 'date' })

    assert.deepEqual(
      out.items.map((item: { tmdbId: number }) => item.tmdbId),
      [64001, 65001, 64002, 64006, 65002, 9501, 64004, 65003, 64005],
    )
  })

  test('takes the filters (#1543): a genre and where to watch', async () => {
    const c = await connect(useFixture(), 'bruno', RECORDED)

    const out = await c.ok('releases', { genres: ['Drama'], where: ['cinema'] })

    assert.deepEqual(
      out.items.map((item: { tmdbId: number }) => item.tmdbId),
      [64001],
    )
  })

  test('without the TMDB key, an empty list and the warning', async () => {
    const c = await connect(useFixture(), 'bruno', {
      ...RECORDED,
      FILMES_TMDB_CHAVE: undefined,
    })

    const out = await c.ok('releases', { sort: 'predicted' })

    assert.deepEqual(out.items, [])
    assert.match(out.warnings[0], /Lançamentos sai vazia/)
  })
})

describe('sagas', () => {
  test('search, list the films, record the seen ones', async () => {
    const { ok } = await connect(useFixture())

    const found = await ok('search_sagas', { query: 'cais' })
    assert.deepEqual(
      found.sagas.map((s: { id: string }) => s.id),
      ['Q9016501'],
    )
    await ok('record_seen', {
      person: 'teo',
      films: [{ film: 'tt9016501' }],
      saga: 'Q9016501',
    })
    const saga = await ok('saga_films', { saga: 'Q9016501', person: 'teo' })
    assert.deepEqual(
      saga.films.map((f: { title: string; seen: boolean }) => [
        f.title,
        f.seen,
      ]),
      [
        ['Cais', true],
        ['Cais 2', false],
        ['Cais 3', false],
        ['Cais: Origens', false],
      ],
    )
    const view = await ok('person', { action: 'view', person: 'teo' })
    assert.ok(
      view.seen.some(
        (s: { film: string; source: string }) =>
          s.film === 'tt9016501' && s.source === 'saga Trilogia do Cais',
      ),
    )
  })
})

test('film_details reveals the anime source and a voice whose titles browse_catalog can filter', async () => {
  const fixture = useFixture()
  await fixture.ok(updateAnimeFacts, RECORDED)
  const client = await connect(fixture, null, RECORDED)
  const { films } = await client.ok('film_details', { films: ['tt9271301'] })
  assert.deepEqual(films[0].animeFacts.sourceWorks[0].authors, ['Aya Mori'])
  const include = {
    animeSources: ['manga'],
    demographics: ['seinen'],
    people: [films[0].animeFacts.voices[0].id],
  }
  const page = await client.ok('browse_catalog', { kind: 'anime', include })
  assert.deepEqual(
    page.films.map((f: { id: string }) => f.id),
    ['tt9271301'],
  )
  assert.equal(
    (
      await client.ok('browse_catalog', {
        kind: 'anime',
        include,
        exclude: { animeSources: ['manga'] },
      })
    ).total,
    0,
  )
})

test('AniList-only results route to browse_catalog and an explicit reveal returns one protected tag', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const file = join(dir, 'anilist/199.json')
  const recorded = JSON.parse(readFileSync(file, 'utf8')) as {
    response: { data: { Media: { tags: Array<{ isMediaSpoiler: boolean }> } } }
  }
  const { tags } = recorded.response.data.Media
  tags.push({ ...tags[1], isMediaSpoiler: false })
  writeFileSync(file, JSON.stringify(recorded))
  const vars = {
    ...RECORDED,
    FILMES_GRAVACOES: dir,
    FILMES_CONNECTIONS_OFF: undefined,
  }
  const id = 'tt0245429'
  {
    using db = new DatabaseSync(fixture.database)
    db.prepare(
      'INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, ?, 2001, 900, ?)',
    ).run(id, 'Spirited Away', 'film')
  }
  makeAnimation(fixture, id, { country: 'Q17' })
  await fixture.ok(updateAnimeMap, vars)
  await fixture.ok(Effect.andThen(filmPage({ id }), Effect.yieldNow), vars)
  const { ok } = await connect(fixture, 'bruno', vars)
  const read = async (spoilers = false) =>
    (await ok('film_details', { films: [id], spoilers })).films[0].animeTags
  await read()
  const [match] = (await ok('search_tags', { query: 'metamorfose' })).tags
  assert.equal(match.filter, 'animeTags')
  const result = await ok('browse_catalog', {
    kind: 'anime',
    include: { [match.filter]: [match.name] },
  })
  assert.equal(result.films[0].id, id)
  assert.deepEqual(
    (await read()).map((t: { tag: string }) => t.tag),
    ['coming of age'],
  )
  assert.deepEqual(
    (await read(true)).map((t: { tag: string; spoiler: boolean }) => [
      t.tag,
      t.spoiler,
    ]),
    [
      ['coming of age', false],
      ['shapeshifting', true],
    ],
  )
})

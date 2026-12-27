import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  animeFacts,
  filmPage,
  namePage,
  searchCatalog,
  browseCatalog,
  browseOptions,
  animeFactIndex,
  updateAnimeFacts,
  updateAnimeMap,
} from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { makeAnime } from './make-anime.ts'
import {
  OFFLINE,
  RECORDED,
  recordingsCopy,
  recordFailure,
} from './sources/support.ts'

const FILM = 'tt9271301'

test('the source work and studio keep their dated Catálogo facts even offline', async () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  db.exec(`
    INSERT INTO entidades VALUES ('Q100001','Luz do Vale'),('Q100002','Lantern'),('Q100003','光');
    INSERT INTO arestas VALUES
    ('original','tt9271301','baseado_em','Q100001','Wikidata','2026-10-11'),
    ('studio','tt9271301','estudio','Q100002','Wikidata','2026-10-12'),
    ('hidden','tt9271301','estudio','Q100003','Wikidata','2026-10-12')`)
  expect(await fixture.ok(animeFacts(FILM), OFFLINE)).toEqual({
    sourceWorks: [
      {
        id: 'Q100001',
        name: 'Luz do Vale',
        factId: 'original',
        source: 'Wikidata',
        date: '2026-10-11',
      },
    ],
    studios: [
      {
        id: 'Q100002',
        name: 'Lantern',
        factId: 'studio',
        source: 'Wikidata',
        date: '2026-10-12',
      },
    ],
    demographics: [],
    voices: [],
  })
  expect(await fixture.ok(animeFacts('tt9271303'), OFFLINE)).toBeNull()
})

const binding = (fields: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, { value }]),
  )

test('the daily load covers the catalogue before anyone visits the page', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  writeFileSync(
    join(dir, 'anime', 'facts-tt9271301.json'),
    JSON.stringify({
      results: {
        bindings: [
          binding({
            title: FILM,
            role: 'work',
            item: 'http://www.wikidata.org/entity/Q204',
            name: 'Luz',
            kind: 'manga',
            author: 'Aya Mori',
          }),
          binding({
            title: FILM,
            role: 'audience',
            item: 'http://www.wikidata.org/entity/Q205',
            name: 'seinen manga',
          }),
          binding({
            title: FILM,
            role: 'audience',
            item: 'http://www.wikidata.org/entity/Q206',
            name: 'fantasy',
          }),
        ],
      },
    }),
  )
  expect(await fixture.ok(updateAnimeFacts, vars)).toMatchObject({
    titles: 2,
    sourceWorks: 1,
    demographics: 1,
    studios: 0,
    voices: 0,
  })
  const include = { animeSources: ['manga'], demographics: ['seinen'] }
  expect(await fixture.ok(browseOptions, vars)).toMatchObject({
    animeSources: [{ id: 'manga', label: 'Mangá' }],
    demographics: [{ id: 'seinen', label: 'Seinen' }],
  })
  expect(
    (
      await fixture.ok(browseCatalog({ kind: 'anime', include }), vars)
    ).films.map((f) => f.id),
  ).toEqual([FILM])
  expect(
    (
      await fixture.ok(
        browseCatalog({ kind: 'anime', exclude: { demographics: ['seinen'] } }),
        vars,
      )
    ).films.map((f) => f.id),
  ).toEqual(['tt9271302'])
  const facts = await fixture.ok(animeFacts(FILM), vars)
  expect(facts?.sourceWorks).toEqual([
    {
      id: 'Q204',
      name: 'Luz',
      kind: 'manga',
      authors: ['Aya Mori'],
      source: 'Wikidata',
      date: '2026-11-20',
      factId: expect.any(String),
    },
  ])
  expect(facts?.demographics).toEqual([
    {
      id: 'seinen',
      name: 'Seinen',
      source: 'Wikidata',
      date: '2026-11-20',
      factId: expect.any(String),
    },
  ])
  expect((await fixture.ok(animeFactIndex, vars)).get(FILM)).toEqual(facts)
  expect((await fixture.ok(filmPage({ id: FILM }), vars)).animeFacts).toEqual(
    facts,
  )
})

// All names and Annict responses are invented. Only the mapping uses a real title.
test('a Japanese cast match adds roles to one linked voice, never another title or an untranslated name', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = {
    ...RECORDED,
    FILMES_GRAVACOES: dir,
    FILMES_ANNICT_CHAVE: 'test',
  }
  const title = 'tt0245429'
  using db = new DatabaseSync(fixture.database)
  db.exec(`INSERT INTO filmes(id,titulo) VALUES ('tt0245429','Farol');
 INSERT INTO entidades VALUES ('Q701','Yuki Mar');
 INSERT INTO itens_tmdb VALUES ('person',701,'Q701')`)
  makeAnime(fixture, title)
  await fixture.ok(updateAnimeMap, vars)
  const record = (file: string, body: unknown) =>
    writeFileSync(join(dir, file + '.json'), JSON.stringify(body))
  record('anime/facts-' + title, {
    results: {
      bindings: [
        binding({
          title,
          role: 'voice',
          item: 'http://www.wikidata.org/entity/Q701',
          name: 'Yuki Mar',
          ja: '海雪',
          character: 'Ki',
        }),
      ],
    },
  })
  record('tmdb/find-' + title + '-pt-BR', { movie_results: [{ id: 9 }] })
  record('tmdb/extras-9', {
    production_companies: [{ id: 8, name: 'Vale' }],
    credits: {
      cast: [
        { id: 701, name: 'Mar Yuki', character: 'Ki (voice)' },
        { id: 702, name: '雨', character: '雨 (voice)' },
      ],
    },
  })
  const cast = (nameEn: string) => ({
    person: { name: '海 雪' },
    character: { nameEn },
  })
  record('anime/annict-' + title, {
    data: {
      searchWorks: {
        nodes: [
          { malAnimeId: '199', casts: { nodes: [cast('Lua'), cast('雨')] } },
          { malAnimeId: '900', casts: { nodes: [cast('Sol')] } },
        ],
      },
    },
  })
  expect(await fixture.ok(updateAnimeFacts, vars)).toMatchObject({
    titles: 3,
    sourceWorks: 0,
    demographics: 0,
    studios: 1,
    voices: 1,
  })
  const facts = await fixture.ok(animeFacts(title), vars)
  expect(
    (
      await fixture.ok(
        searchCatalog({ query: 'Yuki Mar', kinds: ['person'] }),
        vars,
      )
    ).people,
  ).toMatchObject([{ id: 'Q701', filmCount: 1, knownFor: [{ id: title }] }])
  expect(await fixture.ok(namePage({ id: 'Q701' }), vars)).toMatchObject({
    name: 'Yuki Mar',
    roles: [{ role: 'cast', films: [{ id: title }] }],
  })
  expect(
    (
      await fixture.ok(browseCatalog({ include: { people: ['Q701'] } }), vars)
    ).films.map((f) => f.id),
  ).toEqual([title])
  expect(facts?.studios).toMatchObject([
    { id: 'tmdb-company-8', name: 'Vale', source: 'TMDB', date: '2026-11-20' },
  ])
  expect(facts?.voices).toMatchObject([
    {
      id: 'Q701',
      name: 'Yuki Mar',
      characters: ['Ki', 'Lua'],
      credits: [
        { name: 'Ki', source: 'Wikidata' },
        { name: 'Ki', source: 'TMDB' },
        {
          name: 'Lua',
          source: 'Annict',
          date: '2026-11-20',
          factId: expect.any(String),
        },
      ],
    },
  ])
})

test('Wikidata failing leaves TMDB available and reports the reason', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  recordFailure(dir, 'anime', 'facts-' + FILM, { motivo: 'HTTP 503' })
  writeFileSync(
    join(dir, 'tmdb', 'find-' + FILM + '-pt-BR.json'),
    JSON.stringify({ movie_results: [{ id: 77 }] }),
  )
  writeFileSync(
    join(dir, 'tmdb', 'extras-77.json'),
    JSON.stringify({ production_companies: [{ id: 5, name: 'East' }] }),
  )
  expect(await fixture.ok(updateAnimeFacts, vars)).toMatchObject({
    titles: 2,
    studios: 1,
    failure: 'HTTP 503',
  })
})

test('a unique original name on the same title joins the voice even without a TMDB number on Wikidata', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  writeFileSync(
    join(dir, 'anime', 'facts-' + FILM + '.json'),
    JSON.stringify({
      results: {
        bindings: [
          binding({
            title: FILM,
            role: 'voice',
            item: 'http://www.wikidata.org/entity/Q404',
            name: 'Rin Sol',
            ja: '日鈴',
          }),
        ],
      },
    }),
  )
  writeFileSync(
    join(dir, 'tmdb', 'find-' + FILM + '-pt-BR.json'),
    JSON.stringify({ movie_results: [{ id: 78 }] }),
  )
  writeFileSync(
    join(dir, 'tmdb', 'extras-78.json'),
    JSON.stringify({
      credits: {
        cast: [
          {
            id: 17,
            name: 'Sol Rin',
            original_name: '日 鈴',
            character: 'Luz (voice)',
          },
        ],
      },
    }),
  )
  await fixture.ok(updateAnimeFacts, vars)
  expect((await fixture.ok(animeFacts(FILM), vars))?.voices).toMatchObject([
    { id: 'Q404', name: 'Rin Sol', characters: ['Luz'] },
  ])
})

// WDQS, 2026-12-27. One binding per populated field for the four IMDb ids in the map recording.
test('Wikidata coverage across the recorded map, without keyed sources', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = { ...OFFLINE, FILMES_GRAVACOES: dir }
  const ids = ['tt0245429', 'tt0303022', 'tt0409591', 'tt2560140']
  using db = new DatabaseSync(fixture.database)
  for (const id of ids)
    db.prepare('INSERT INTO filmes(id,titulo) VALUES (?,?)').run(id, id)
  makeAnime(fixture, ...ids)
  const row = (
    title: string,
    role: string,
    id: string,
    name: string,
    kind?: string,
  ) =>
    binding({
      title,
      role,
      item: 'http://www.wikidata.org/entity/' + id,
      name,
      ...(kind ? { kind } : {}),
    })
  writeFileSync(
    join(dir, 'anime', 'facts-tt0245429.json'),
    JSON.stringify({
      results: {
        bindings: [
          row('tt0245429', 'voice', 'Q1041546', 'Ryūnosuke Kamiki'),
          row('tt0245429', 'studio', 'Q182950', 'Studio Ghibli'),
          row('tt0409591', 'audience', 'Q231302', 'shōnen'),
          row('tt0409591', 'work', 'Q26971382', 'Naruto', 'manga series'),
          row('tt0409591', 'studio', 'Q734663', 'TV Tokyo'),
          row('tt2560140', 'voice', 'Q104751847', 'Brad Venable'),
          row('tt2560140', 'studio', 'Q11231001', 'MAPPA'),
          row('tt2560140', 'audience', 'Q231302', 'shōnen'),
          row(
            'tt2560140',
            'work',
            'Q586025',
            'Attack on Titan',
            'manga series',
          ),
        ],
      },
    }),
  )
  // Includes two fixture titles without Wikidata answers.
  expect(await fixture.ok(updateAnimeFacts, vars)).toMatchObject({
    titles: 6,
    sourceWorks: 2,
    demographics: 2,
    studios: 3,
    voices: 2,
  })
  const index = await fixture.ok(animeFactIndex, vars)
  expect(index.get('tt0409591')?.sourceWorks).toMatchObject([
    { name: 'Naruto', kind: 'manga' },
  ])
  expect(index.get('tt2560140')?.demographics).toMatchObject([
    { name: 'Shōnen' },
  ])
})

test('a shared name does not merge two people with distinct TMDB numbers', async () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  writeFileSync(
    join(dir, 'anime', 'facts-' + FILM + '.json'),
    JSON.stringify({ results: { bindings: [] } }),
  )
  writeFileSync(
    join(dir, 'tmdb', 'find-' + FILM + '-pt-BR.json'),
    JSON.stringify({ movie_results: [{ id: 79 }] }),
  )
  writeFileSync(
    join(dir, 'tmdb', 'extras-79.json'),
    JSON.stringify({
      credits: {
        cast: [
          { id: 17, name: 'Sol Rin', character: 'Luz (voice)' },
          { id: 18, name: 'Sol Rin', character: 'Lua (voice)' },
        ],
      },
    }),
  )
  await fixture.ok(updateAnimeFacts, vars)
  expect(
    (await fixture.ok(animeFacts(FILM), vars))?.voices.map(
      (person) => person.id,
    ),
  ).toEqual(['tmdb-person-17', 'tmdb-person-18'])
})

test('TMDB voice, character and studio facts survive renamed credits and new Wikidata matches', async () => {
  const load = async (
    fixture: ReturnType<typeof useFixture>,
    matched: boolean,
  ) => {
    const dir = recordingsCopy(fixture)
    const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
    if (matched) {
      using db = new DatabaseSync(fixture.database)
      db.exec(`INSERT INTO entidades VALUES ('Q810001','New name'), ('Q810002','New studio');
        INSERT INTO itens_tmdb VALUES ('person',810001,'Q810001'), ('company',810002,'Q810002')`)
    }
    const record = (file: string, body: unknown) =>
      writeFileSync(join(dir, file + '.json'), JSON.stringify(body))
    record('anime/facts-' + FILM, { results: { bindings: [] } })
    record('tmdb/find-' + FILM + '-pt-BR', { movie_results: [{ id: 78 }] })
    record('tmdb/extras-78', {
      production_companies: [{ id: 810002, name: 'Old studio' }],
      credits: {
        cast: [{ id: 810001, name: 'Old name', character: 'Lua (voice)' }],
      },
    })
    await fixture.ok(updateAnimeFacts, vars)
    const facts = await fixture.ok(animeFacts(FILM), vars)
    const voice = facts!.voices[0]!
    expect(voice.id).toBe(matched ? 'Q810001' : 'tmdb-person-810001')
    return [voice.factId, voice.credits[0]!.factId, facts!.studios[0]!.factId]
  }
  expect(await load(useFixture(), true)).toEqual(
    await load(useFixture(), false),
  )
})

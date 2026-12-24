// A work the IMDb lists twice is one entry for everyone (#3377). Vila Serena is the original; its release, with
// episodes of its own, is written into the copy of the fixture's database.

import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  browseOptions,
  browseTags,
  consult,
  favoritesSet,
  filmPage,
  importImdb,
  listCreate,
  listEdit,
  listGet,
  listsWithFilm,
  markEpisodes,
  namePage,
  personRatingOf,
  personRatingsOf,
  personRemove,
  personSeen,
  personSeenOf,
  personStats,
  personVeto,
  personView,
  personWatchlistOf,
  popularTags,
  progress,
  recommend,
  reloadData,
  searchCatalog,
  searchTitles,
  unmarkEpisodes,
  unseeFilm,
  restoreUnseen,
  watchlistAdd,
  watchlistRemove,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import {
  CHAPTERS,
  ORIGINAL,
  PARTS,
  RELEASE,
  addReleases,
  pairTitles,
} from './releases.ts'

const vera = (film: string) => ({ person: 'vera', film })
const AS_VERA = { owner: 'vera' }
const file = (f: Fixture) => f.docs.read('people/vera.md')

describe('a mark on either id is on the entry shown, and stays as it was written', () => {
  test('a Nota: the newest of the two ids counts', async () => {
    const f = addReleases(useFixture())
    await f.ok(
      personSeen({ ...vera(RELEASE), rating: '8/10', date: '2026-11-10' }),
    )
    expect((await f.ok(personRatingOf(vera(ORIGINAL))))?.rating).toBe(8)
    expect(file(f)).toContain(`(${RELEASE})`)
    expect(file(f)).not.toContain(ORIGINAL)
    await f.ok(
      personSeen({ ...vera(ORIGINAL), rating: '6/10', date: '2026-11-12' }),
    )
    const both = { person: 'vera', films: [ORIGINAL, RELEASE] }
    expect(await f.ok(personRatingsOf(both))).toEqual({
      [ORIGINAL]: 6,
      [RELEASE]: 6,
    })
    expect(file(f)).toContain(`(${RELEASE})`)
  })

  test('a Já visto: Não vi on the entry shown takes out the one on the release, and Desfazer puts it back', async () => {
    const f = addReleases(useFixture())
    await f.ok(personSeen(vera(RELEASE)))
    const before = file(f)
    const seen = { person: 'vera', films: [ORIGINAL] }
    expect(await f.ok(personSeenOf(seen))).toEqual({ [ORIGINAL]: 'seen' })
    await f.ok(unseeFilm({ ...vera(ORIGINAL), undoMs: 3_600_000 }))
    expect(await f.ok(personSeenOf(seen))).toEqual({})
    await f.ok(restoreUnseen(vera(ORIGINAL)))
    expect(await f.ok(personSeenOf(seen))).toEqual({ [ORIGINAL]: 'seen' })
    expect(file(f)).toBe(before)
  })

  test('Quero ver: one entry, which either id takes off', async () => {
    const f = addReleases(useFixture())
    await f.ok(watchlistAdd(vera(RELEASE)))
    const films = { person: 'vera', films: [ORIGINAL] }
    expect(await f.ok(personWatchlistOf(films))).toEqual({
      [ORIGINAL]: 'filmes',
    })
    expect((await f.ok(watchlistAdd(vera(ORIGINAL)))).new).toBe(false)
    expect(file(f)).toContain(RELEASE)
    await f.ok(watchlistRemove(vera(ORIGINAL)))
    expect(await f.ok(personWatchlistOf(films))).toEqual({})
  })

  test('a Veto: one per work, which either id takes back', async () => {
    const f = addReleases(useFixture())
    const veto = (target: string) =>
      personVeto({ person: 'vera', text: 'nunca mais', target })
    await f.ok(veto(RELEASE))
    expect((await f.ok(veto(ORIGINAL))).new).toBe(false)
    const { vetoes } = await f.ok(personView('vera'))
    expect(vetoes.map((v) => v.target)).toEqual([ORIGINAL])
    await f.ok(personRemove({ person: 'vera', kind: 'veto', id: ORIGINAL }))
    expect((await f.ok(personView('vera'))).vetoes).toEqual([])
  })

  test('a Favorito keeps its id when she edits the list', async () => {
    const f = addReleases(useFixture())
    const set = (films: string[]) => favoritesSet({ person: 'vera', films })
    const { favorites } = await f.ok(set([RELEASE]))
    expect(favorites.map((film) => film.film)).toEqual([ORIGINAL])
    await f.ok(set([ORIGINAL, 'tt9000301']))
    expect(JSON.parse(f.docs.read('favorites/vera.json'))).toEqual([
      RELEASE,
      'tt9000301',
    ])
  })

  test('a Lista has the work once, and an edit keeps the ids it had', async () => {
    const f = addReleases(useFixture())
    const as = <A, E>(effect: Parameters<typeof f.ok<A, E>>[0]) =>
      f.ok(effect, undefined, AS_VERA)
    const created = await as(
      listCreate({ title: 'Séries', items: [{ film: RELEASE, note: 'boa' }] }),
    )
    expect(created.items.map((i) => i.film)).toEqual([ORIGINAL])
    const { id } = created
    await as(
      listEdit({
        id,
        items: [{ film: 'tt9000301' }, { film: ORIGINAL, note: 'ótima' }],
      }),
    )
    const path = `lists/vera/${id}.md`
    expect(f.docs.read(path)).toContain(RELEASE)
    expect(f.docs.read(path)).not.toContain(ORIGINAL)
    const { items } = await as(listGet({ id, viewer: 'vera' }))
    expect(items.map((i) => [i.film, i.note])).toEqual([
      ['tt9000301', null],
      [ORIGINAL, 'ótima'],
    ])
    const holding = await as(listsWithFilm({ film: ORIGINAL, viewer: 'vera' }))
    expect(holding.total).toBe(1)
  })

  test('an import that brings the other id lands on the entry shown, in the counts and in a consult', async () => {
    const f = addReleases(useFixture())
    const csv = `Const,Your Rating,Date Rated,Title,Title Type\n${RELEASE},9,2026-11-10,Vila Serena,TV Series\n`
    await f.ok(
      importImdb({
        person: 'vera',
        original: 'ratings.csv',
        content: new TextEncoder().encode(csv),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )
    expect((await f.ok(personRatingOf(vera(ORIGINAL))))?.rating).toBe(9)
    const { rows } = await f.ok(
      consult(
        `SELECT f.titulo, f.ano FROM notas_vigentes n JOIN filmes f ON f.id = shown_title('${RELEASE}')
         WHERE n.pessoa = 'vera' AND n.filme_id = f.id`,
      ),
    )
    expect(rows).toHaveLength(1)
  })

  test('a mark from before the pair counts after the next start, with no document changed', async () => {
    const f = addReleases(useFixture())
    f.docs.write(
      'episodes/vera.md',
      `## Episódios vistos\n\n- 2026-11-10 · Finder TV · Vila Serena (${RELEASE}) · T1E1 Parte 1 (${PARTS[0]}) · nota 9\n`,
    )
    f.docs.write('favorites/vera.json', `["${RELEASE}"]\n`)
    const documents = f.docs.list('').map((path) => f.docs.read(path))
    await f.ok(reloadData)
    const seen = { person: 'vera', films: [ORIGINAL] }
    expect(await f.ok(personSeenOf(seen))).toEqual({ [ORIGINAL]: 'seen' })
    const { favorites } = await f.ok(personView('vera'))
    expect(favorites.map((film) => film.film)).toEqual([ORIGINAL])
    expect(f.docs.list('').map((path) => f.docs.read(path))).toEqual(documents)
  })
})

describe('Progresso', () => {
  const mark = (show: string, episodes: string[], date?: string) =>
    markEpisodes({ person: 'vera', show, episodes, ...(date && { date }) })

  test('she continues in the release she watches', async () => {
    const f = addReleases(useFixture())
    await f.ok(mark(RELEASE, PARTS.slice(0, 3), '2026-11-10'))
    const { shows } = await f.ok(progress({ person: 'vera' }))
    const ofWork = shows.filter((s) => [ORIGINAL, RELEASE].includes(s.show))
    expect(ofWork).toHaveLength(1)
    expect(ofWork[0]).toMatchObject({
      show: RELEASE,
      watched: 3,
      last: { episode: PARTS[2] },
      next: { episode: PARTS[3] },
    })
  })

  test('a certain match counts in the other release; the joined episode counts in neither of its two', async () => {
    const f = addReleases(useFixture())
    await f.ok(mark(RELEASE, PARTS.slice(0, 3)))
    const marked = await f.ok(mark(ORIGINAL, CHAPTERS.slice(0, 3)))
    expect(marked.already.map((e) => e.episode)).toEqual(CHAPTERS.slice(0, 2))
    expect(marked.marked.map((e) => e.episode)).toEqual([CHAPTERS[2]])
    expect(marked.progress).toMatchObject({
      show: ORIGINAL,
      next: { episode: CHAPTERS[3] },
    })
  })

  test('taking a mark back works from the other release, and gives the ids asked for', async () => {
    const f = addReleases(useFixture())
    await f.ok(mark(RELEASE, [PARTS[0]!, PARTS[2]!]))
    const undo = { person: 'vera', episodes: [CHAPTERS[0]!] }
    expect((await f.ok(unmarkEpisodes(undo))).removed).toEqual([CHAPTERS[0]])
    expect(f.docs.read('episodes/vera.md')).not.toContain(PARTS[0])
    expect(f.docs.read('episodes/vera.md')).toContain(PARTS[2])
  })
})

describe('the number on a chip is what its list has', () => {
  test('the number of a tag in Filtros and in the popular ones', async () => {
    const counts = async (f: Fixture) => {
      const { groups } = await f.ok(browseTags({ kind: 'all', limit: 100 }))
      const { tags } = await f.ok(popularTags({ limit: 50 }))
      return [groups.flatMap((g) => g.tags), tags].map(
        (list) => list.find((tag) => tag.name === 'road trip')?.films,
      )
    }
    const f = useFixture()
    const before = await counts(f)
    // Both have the tag.
    pairTitles(f, 'tt9006702', 'tt9006713')
    const [inGroup, popular] = await counts(f)

    expect([inGroup, popular]).toEqual(before.map((films) => films! - 1))
    const listed = browseCount({
      kind: 'all',
      include: { tags: ['road trip'] },
    })
    expect((await f.ok(listed)).total).toBe(inGroup)
  })
})

describe('every list has the work once', () => {
  const ids = (films: ReadonlyArray<{ readonly id: string }>) =>
    films
      .map((film) => film.id)
      .filter((id) => [ORIGINAL, RELEASE].includes(id))

  test('Explorar and its count', async () => {
    const f = addReleases(useFixture())
    const request = { q: 'Vila Serena', kind: 'show' } as const
    const page = await f.ok(browseCatalog(request))
    expect(ids(page.films)).toEqual([ORIGINAL])
    expect(page.total).toBe(page.films.length)
    expect(await f.ok(browseCount(request))).toMatchObject({
      total: page.total,
    })
  })

  test('the number of a country and of a language in Filtros', async () => {
    const f = useFixture()
    const numbers = async () => {
      const { countries, languages } = await f.ok(browseOptions)
      return { countries, languages }
    }
    const before = await numbers()
    pairTitles(f, 'tt9000101', 'tt9000102')
    const after = await numbers()

    expect(after).not.toEqual(before)
    for (const field of ['countries', 'languages'] as const)
      for (const { id, films } of after[field]) {
        const listed = browseCount({ kind: 'all', include: { [field]: [id] } })
        expect([id, (await f.ok(listed)).total]).toEqual([id, films])
      }
  })

  test('the search, by the name and by either id', async () => {
    const f = addReleases(useFixture())
    for (const query of ['Vila Serena', 'vi', ORIGINAL, RELEASE]) {
      expect(ids((await f.ok(searchTitles({ query }))).titles)).toEqual([
        ORIGINAL,
      ])
      const { shows } = await f.ok(searchCatalog({ query, kinds: ['show'] }))
      expect(ids(shows)).toEqual([ORIGINAL])
    }
  })

  test('the page of a name, and its count in the search', async () => {
    const f = addReleases(useFixture())
    const { roles } = await f.ok(namePage({ id: 'Q9050902' }))
    const films = roles.flatMap((role) => role.films)
    expect(ids(films)).toEqual([ORIGINAL])
    const { people } = await f.ok(
      searchCatalog({ query: 'Q9050902', kinds: ['person'] }),
    )
    expect(people[0]).toMatchObject({ filmCount: films.length })
  })

  test('a Recomendação of Séries de TV', async () => {
    const f = addReleases(useFixture())
    const { films } = await f.ok(
      recommend({ attendees: ['teo'], kind: 'show', count: 50 }),
    )
    expect(ids(films)).toEqual([ORIGINAL])
  })

  test('the Estatísticas count an episode watched in both releases once', async () => {
    const f = addReleases(useFixture())
    for (const [show, episodes] of [
      [RELEASE, PARTS.slice(0, 3)],
      [ORIGINAL, CHAPTERS.slice(0, 1)],
    ] as const)
      await f.ok(markEpisodes({ person: 'teo', show, episodes }))
    const stats = await f.ok(personStats({ person: 'teo', period: 'all' }))
    expect(stats.shows).toMatchObject({ shows: 1, episodes: 3 })
  })
})

describe('the page of each id', () => {
  test('the marks are the same, the episodes are its own, and each links to the other', async () => {
    const f = addReleases(useFixture())
    await f.ok(personSeen({ ...vera(RELEASE), rating: '8/10' }))
    await f.ok(
      markEpisodes({
        person: 'vera',
        show: RELEASE,
        episodes: PARTS.slice(0, 3),
      }),
    )
    const shown = await f.ok(filmPage({ id: ORIGINAL, viewer: 'vera' }))
    const other = await f.ok(filmPage({ id: RELEASE, viewer: 'vera' }))
    expect(shown).toMatchObject({
      id: ORIGINAL,
      otherRelease: { id: RELEASE, year: 2021, shown: false },
      viewer: {
        rating: { value: 8 },
        progress: { watched: CHAPTERS.slice(0, 2), last: 'T1E2' },
      },
    })
    expect(other).toMatchObject({
      id: RELEASE,
      otherRelease: { id: ORIGINAL, year: 2019, shown: true },
      viewer: {
        rating: { value: 8 },
        progress: { watched: PARTS.slice(0, 3), last: 'T1E3' },
      },
    })
    const alone = await f.ok(filmPage({ id: 'tt9000301' }))
    expect(alone.otherRelease).toBeNull()
  })
})

// The Galeria's page (#556) on the real engine fixture (120 films) and the
// TMDB recordings: one page at a time from the cursor the last gave (#894),
// the filters of the query, and each poster's Portuguese title and cover.
import { readFileSync, writeFileSync } from 'node:fs'
import { makeEngine, watchlistAdd, type Engine } from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import type { GallerySearch } from '#/content/gallery-search'
import { galleryPage, posterMark, type GalleryPage } from './gallery'

const RECORDINGS = new URL('../../../tests/fixture/gravacoes', import.meta.url)
  .pathname

async function withEngine<A>(
  vars: Record<string, string | undefined>,
  task: (engine: Engine) => Promise<A>,
) {
  const engine = makeEngine(vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const tmdb = (vars: Record<string, string | undefined>) => ({
  ...vars,
  FILMES_GRAVACOES: RECORDINGS,
  FILMES_TMDB_CHAVE: 'chave-de-teste',
})

/** The first `count` pages, each from the cursor the one before gave, as
 * the app's infinite query asks for them. */
async function pagesOf(
  engine: Engine,
  search: GallerySearch,
  count = Number.POSITIVE_INFINITY,
): Promise<GalleryPage[]> {
  const pages: GalleryPage[] = []
  let cursor: string | undefined
  while (pages.length < count) {
    const page = await galleryPage(engine, 'bruno', search, { cursor })
    if (page === null) throw new Error('no page')
    pages.push(page)
    if (page.next === null) break
    cursor = page.next
  }
  return pages
}

const filmsOf = (pages: ReadonlyArray<GalleryPage>) =>
  pages.flatMap((page) => page.films)

// galleryPage:
it('shows the first 24 of the whole Catálogo, and each cursor the next page', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (engine) => {
    const first = await galleryPage(engine, 'bruno', {})
    const all = await pagesOf(engine, {})

    expect(first?.total).toBe(120)
    expect(first?.films).toHaveLength(24)
    expect(first?.next).not.toBeNull()
    expect(first?.options).toBeDefined()
    expect(all[0]?.films).toEqual(first?.films)
    // The filters' choices come on the first page only.
    expect(all[1]?.options).toBeUndefined()
    expect(all[1]?.total).toBe(120)
    expect(all).toHaveLength(5)
    expect(filmsOf(all)).toHaveLength(120)
    expect(new Set(filmsOf(all).map((f) => f.id)).size).toBe(120)
    expect(all.at(-1)?.next).toBeNull()
  })
})

it('narrows by genre and “não vi” for whoever looks', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (engine) => {
    const drama = await galleryPage(engine, 'bruno', { genero: 'Drama' })
    const unseen = await pagesOf(engine, { genero: 'Drama', visto: 'nao' })
    const seen = await pagesOf(engine, { genero: 'Drama', visto: 'sim' })

    expect(drama?.total).toBeLessThan(96)
    expect(unseen[0]!.total + seen[0]!.total).toBe(drama?.total)
    expect(filmsOf(seen).map((f) => f.id)).toContain('tt9000101')
    expect(filmsOf(unseen).map((f) => f.id)).not.toContain('tt9000101')
  })
})

it('narrows by Clima, and drops a Clima a link names outside the vocabulary', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (engine) => {
    const scary = await galleryPage(engine, 'bruno', { clima: 'assustador' })
    const broken = await galleryPage(engine, 'bruno', {
      clima: 'xpto,assustador',
    })
    const none = await galleryPage(engine, 'bruno', { clima: 'xpto' })

    expect(scary?.films.map((f) => f.title)).toEqual([
      'Noite de Lobos',
      'Grito no Sótão',
    ])
    expect(broken?.films).toEqual(scary?.films)
    expect(none?.total).toBe(120)
    expect(scary?.options?.moods).toContain('assustador')
  })
})

it('lists the filters’ choices, genres in Portuguese', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (engine) => {
    const page = await galleryPage(engine, 'bruno', {})

    expect(page?.options?.genres).toContainEqual(
      expect.objectContaining({ id: 'Comedy', label: 'Comédia' }),
    )
    expect(page?.options?.countries.length).toBeGreaterThan(0)
  })
})

it('names each film by its Portuguese title, with the cover and the IMDb rating', async () => {
  const fixture = useFixture()
  await withEngine(tmdb(fixture.vars), async (engine) => {
    const byId = new Map(
      filmsOf(await pagesOf(engine, {})).map((f) => [f.id, f]),
    )

    expect(byId.get('tt9000105')).toMatchObject({
      title: 'Sal & Ferrugem',
      year: 2023,
    })
    expect(byId.get('tt9000104')).toEqual({
      id: 'tt9000104',
      title: 'As Horas Lentas',
      year: 2021,
      rating: '7,4',
      poster: 'https://image.tmdb.org/t/p/w342/hOrAsLeNtAs9104.jpg',
      seen: null,
      watchlist: null,
    })
  })
})

it('stamps the films the one who looks has seen with her Nota (#562)', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (engine) => {
    const byId = new Map(
      filmsOf(await pagesOf(engine, {})).map((f) => [f.id, f]),
    )

    // Bruno gave O Farol de Areia a 5 of 5 on Letterboxd.
    expect(byId.get('tt9000101')?.seen).toBe(10)
    expect(byId.get('tt9000104')?.seen).toBeNull()
  })
})

it('under a service, says how far it looked and that it may look further (#559)', async () => {
  const fixture = useFixture()
  const reach = fixture.root + '/weights-reach.toml'
  writeFileSync(
    reach,
    readFileSync(
      new URL('../../../config/weights.toml', import.meta.url),
      'utf8',
    ).replace('reach = 200', 'reach = 10'),
  )
  await withEngine(
    tmdb({ ...fixture.vars, FILMES_PESOS: reach }),
    async (engine) => {
      const [first, second] = await pagesOf(engine, { servico: '8' }, 2)

      expect(first?.films).toEqual([])
      expect(first?.streaming).toEqual({ looked: 10, stopped: true })
      expect(first?.next).not.toBeNull()
      // The cursor carries how far the pages looked.
      expect(second?.films.map((f) => f.id)).toEqual(['tt9000104'])
      expect(second?.streaming).toEqual({ looked: 20, stopped: true })
    },
  )
})

it('under a service with no TMDB key, shows every film and the warning once', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (engine) => {
    const [page, second] = await pagesOf(engine, { servico: '8' }, 2)

    expect(page?.films).toHaveLength(24)
    expect(second?.films).toHaveLength(24)
    expect(page?.streaming).toBeUndefined()
    expect(page?.warnings).toEqual([
      expect.stringContaining('O filtro de streaming não vale agora'),
    ])
  })
})

it('marks the films on her lists, her Lista do filmes as `filmes` (#566)', async () => {
  const fixture = useFixture()
  await fixture.ok(watchlistAdd({ person: 'bruno', film: 'tt9000104' }))
  await withEngine(fixture.vars, async (engine) => {
    const byId = new Map(
      filmsOf(await pagesOf(engine, {})).map((f) => [f.id, f]),
    )

    expect(byId.get('tt9000104')?.watchlist).toBe('filmes')
    expect(byId.get('tt9000105')?.watchlist).toBeNull()
  })
})

it('is null when the engine cannot run here, and says why in the log', async () => {
  const fixture = useFixture()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const page = await withEngine(
      { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
      (engine) => galleryPage(engine, 'bruno', {}),
    )

    expect(page).toBeNull()
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
  }
})

// posterMark:
it('reads one poster’s mark as a page of the Galeria stamps it (#1695)', async () => {
  const fixture = useFixture()
  await fixture.ok(watchlistAdd({ person: 'bruno', film: 'tt9000104' }))
  await withEngine(fixture.vars, async (engine) => {
    // Bruno gave O Farol de Areia a 5 of 5 on Letterboxd.
    expect(await posterMark(engine, 'bruno', 'tt9000101')).toEqual({
      seen: 10,
      watchlist: null,
    })
    expect(await posterMark(engine, 'bruno', 'tt9000104')).toEqual({
      seen: null,
      watchlist: 'filmes',
    })
  })
})

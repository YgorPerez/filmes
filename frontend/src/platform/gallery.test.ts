// The Galeria's page (#556) on the real engine fixture (117 films) and the
// TMDB recordings: the pages "Mais filmes" adds, the filters of the query,
// and each poster's Portuguese title and cover.
import { readFileSync, writeFileSync } from 'node:fs'
import { makeEngine, watchlistAdd, type Engine } from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { galleryPage } from './gallery'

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

describe('galleryPage', () => {
  it('shows the first 24 of the whole Catálogo, and “Mais filmes” adds a page each', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const first = await galleryPage(engine, 'bruno', {})
      const two = await galleryPage(engine, 'bruno', { paginas: 2 })
      const all = await galleryPage(engine, 'bruno', { paginas: 5 })

      expect(first?.total).toBe(117)
      expect(first?.films).toHaveLength(24)
      expect(first?.more).toBe(true)
      expect(two?.films.slice(0, 24)).toEqual(first?.films)
      expect(two?.films).toHaveLength(48)
      expect(new Set(two?.films.map((f) => f.id)).size).toBe(48)
      expect(all?.films).toHaveLength(117)
      expect(all?.more).toBe(false)
    })
  })

  it('narrows by genre and “não vi” for whoever looks', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const drama = await galleryPage(engine, 'bruno', { genero: 'Drama' })
      const unseen = await galleryPage(engine, 'bruno', {
        genero: 'Drama',
        visto: 'nao',
        paginas: 4,
      })
      const seen = await galleryPage(engine, 'bruno', {
        genero: 'Drama',
        visto: 'sim',
        paginas: 4,
      })

      expect(drama?.total).toBeLessThan(117)
      expect(unseen!.total + seen!.total).toBe(drama?.total)
      expect(seen?.films.map((f) => f.id)).toContain('tt9000101')
      expect(unseen?.films.map((f) => f.id)).not.toContain('tt9000101')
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
      expect(none?.total).toBe(117)
      expect(scary?.options.moods).toContain('assustador')
    })
  })

  it('lists the filters’ choices, genres in Portuguese', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const page = await galleryPage(engine, 'bruno', {})

      expect(page?.options.genres).toContainEqual(
        expect.objectContaining({ id: 'Comedy', label: 'Comédia' }),
      )
      expect(page?.options.countries.length).toBeGreaterThan(0)
    })
  })

  it('names each film by its Portuguese title, with the cover and the IMDb rating', async () => {
    const fixture = useFixture()
    await withEngine(tmdb(fixture.vars), async (engine) => {
      const page = await galleryPage(engine, 'bruno', { paginas: 5 })
      const byId = new Map(page?.films.map((f) => [f.id, f]))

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
      const page = await galleryPage(engine, 'bruno', { paginas: 5 })
      const byId = new Map(page?.films.map((f) => [f.id, f]))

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
        const first = await galleryPage(engine, 'bruno', { servico: '8' })
        const two = await galleryPage(engine, 'bruno', {
          servico: '8',
          paginas: 2,
        })

        expect(first?.films).toEqual([])
        expect(first?.streaming).toEqual({ looked: 10, stopped: true })
        expect(first?.more).toBe(true)
        expect(two?.films.map((f) => f.id)).toEqual(['tt9000104'])
        expect(two?.streaming).toEqual({ looked: 20, stopped: true })
      },
    )
  })

  it('under a service with no TMDB key, shows every film and the warning once', async () => {
    const fixture = useFixture()
    await withEngine(fixture.vars, async (engine) => {
      const page = await galleryPage(engine, 'bruno', {
        servico: '8',
        paginas: 2,
      })

      expect(page?.films).toHaveLength(48)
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
      const page = await galleryPage(engine, 'bruno', { paginas: 5 })
      const byId = new Map(page?.films.map((f) => [f.id, f]))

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
})

import { describe, expect, it, vi } from 'vite-plus/test'
import { writeFileSync, readFileSync } from 'node:fs'
import {
  makeEngine,
  type Engine,
  type Outcome,
  recommendSession,
  recordFeedback,
  type SetupGuide,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { command } from '../../test/domain-command'
import { galleryPage, type GalleryPage } from './people'
import { type GallerySearch } from '#/content/gallery-search'
import { requestInput } from '#/content/session-mutations'
import { Notes } from './operations'
import {
  sessionEditPage,
  sessionEditsFromEngine,
  type SessionEdits,
} from './households'
import { sessionEditAction, homeData, type SessionItem } from './sessions'

const RECORDINGS = new URL('../../../tests/fixture/gravacoes', import.meta.url)
  .pathname

describe('setup-guide', () => {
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

      // Todos (#2713): the fixture's 122 films and its 4 Séries de TV.
      expect(first?.total).toBe(126)
      expect(first?.films).toHaveLength(24)
      expect(first?.next).not.toBeNull()
      expect(first?.options).toBeDefined()
      expect(all[0]?.films).toEqual(first?.films)
      // The filters' choices come on the first page only.
      expect(all[1]?.options).toBeUndefined()
      expect(all[1]?.total).toBe(126)
      expect(all).toHaveLength(6)
      expect(filmsOf(all)).toHaveLength(126)
      expect(new Set(filmsOf(all).map((f) => f.id)).size).toBe(126)
      expect(all.at(-1)?.next).toBeNull()
      // Each card says its own kind, so it opens its own page.
      expect(
        filmsOf(all)
          .filter((f) => f.kind === 'show')
          .map((f) => f.id)
          .toSorted(),
      ).toEqual(['tt9050701', 'tt9050702', 'tt9050703', 'tt9271302'])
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

  const ORIGIN = 'http://localhost'
  const BRUNO = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }

  const open = async (fixture: Fixture, attendees: string[]) =>
    (
      await fixture.ok(
        recommendSession({
          attendees,
          count: 3,
          request: 'algo bom',
          maxDuration: 150,
        }),
        {},
        { owner: 'bruno' },
      )
    ).session.id

  const post = (fields: [string, string][], origin = ORIGIN) => {
    const body = new URLSearchParams()
    for (const [name, value] of fields) body.append(name, value)
    return command(requestInput, {
      fields: body,
      headers: { origin },
    })
  }

  /** Runs `task` with the edits over the fixture's engine. */
  async function withEdits<A>(
    fixture: Fixture,
    task: (edits: ReturnType<typeof sessionEditsFromEngine>) => Promise<A>,
  ) {
    const engine = makeEngine(fixture.vars)
    try {
      return await task(sessionEditsFromEngine(engine))
    } finally {
      await engine.dispose()
    }
  }

  /** A Session of Bruno and Iara, open, and one of Bruno and Quim, told. */
  async function openAndTold(fixture: Fixture) {
    const id = await open(fixture, ['bruno', 'iara'])
    const told = await open(fixture, ['bruno', 'quim'])
    await fixture.ok(recordFeedback({ session: told, film: null }))
    return { id, told }
  }

  describe('sessionEditPage when editing is unavailable', () => {
    it('says why there is no form', async () => {
      const fixture = useFixture()
      const { id, told } = await openAndTold(fixture)
      const pages = await withEdits(fixture, async (edits) => [
        await sessionEditPage(id, 'vera', edits),
        await sessionEditPage(told, 'bruno', edits),
        await sessionEditPage('2026-01-01-ninguem', 'bruno', edits),
      ])
      expect(pages).toEqual(['absent', 'closed', 'unknown'])
    })
  })

  /** Posts `fields` to Session `id`'s edit as `person`; gives where it went. */
  const sendEdit = (
    edits: ReturnType<typeof sessionEditsFromEngine>,
    id: string,
    fields: [string, string][],
    person = 'bruno',
  ) =>
    sessionEditAction(
      post(fields),
      id,
      { person, name: person, email: `${person}@example.org`, admin: false },
      edits,
      new Notes(),
      ORIGIN,
    )

  describe('sessionEditAction refusals', () => {
    it('goes back to the form saying why not', async () => {
      const fixture = useFixture()
      const { id, told } = await openAndTold(fixture)
      const where = (response: import('./form-post').Result) => response.to
      const locations = await withEdits(fixture, async (edits) => [
        where(await sendEdit(edits, id, [['duracao', 'muito']])),
        where(await sendEdit(edits, id, [['parecido', 'tt0000001']])),
        where(await sendEdit(edits, id, [['duracao', '90']], 'vera')),
        where(await sendEdit(edits, told, [['duracao', '90']])),
        where(await sendEdit(edits, id, [['presentes-campo', 'sim']])),
      ])
      expect(locations).toEqual([
        `/sessoes/${id}/pedido?erro=duracao`,
        `/sessoes/${id}/pedido?erro=parecido`,
        `/sessoes/${id}/pedido?erro=ausente`,
        `/sessoes/${told}/pedido?erro=fechada`,
        `/sessoes/${id}/pedido?erro=presentes`,
      ])
    })
  })

  describe('sessionEditPage, when the engine fails', () => {
    const failed = async (): Promise<Outcome<never>> => ({
      exitCode: 1,
      output: { error: { code: 'internal', message: 'falhou' } },
    })
    const draft: SessionEdits['draft'] = async () => ({
      exitCode: 0,
      output: { moods: [], attendees: ['bruno'] },
    })
    const stub = (over: Partial<SessionEdits>): SessionEdits => ({
      draft,
      moods: async () => ({
        exitCode: 0,
        output: { moods: [], noMoods: [], moodGenres: {} },
      }),
      people: async () => ({ exitCode: 0, output: [] }),
      ours: async () => ({ household: null, offered: null }),
      panel: async () => ({
        exitCode: 0,
        output: { sliders: [], popularTags: [] },
      }),
      filters: async () => ({}),
      edit: failed,
      ...over,
    })

    it('gives null when the draft, the Climas, the Pessoas or the Painel fail', async () => {
      const pages = [
        await sessionEditPage('s', 'bruno', stub({ draft: failed })),
        await sessionEditPage('s', 'bruno', stub({ moods: failed })),
        await sessionEditPage('s', 'bruno', stub({ people: failed })),
        await sessionEditPage('s', 'bruno', stub({ panel: failed })),
      ]
      expect(pages).toEqual([null, null, null, null])
    })
  })

  describe('sessionEditAction, who may post', () => {
    it('takes a form only from a Dono of this site', async () => {
      const fixture = useFixture()
      const id = await open(fixture, ['bruno', 'iara'])
      const [anyone, elsewhere] = await withEdits(fixture, async (edits) => [
        await sessionEditAction(post([]), id, null, edits, new Notes(), ORIGIN),
        await sessionEditAction(
          post([], 'https://outro.example'),
          id,
          BRUNO,
          edits,
          new Notes(),
          ORIGIN,
        ),
      ])
      expect(anyone?.to).toBe('/entrar')
      expect(elsewhere?.status).toBe(403)
    })
  })

  type Source = Parameters<typeof homeData>[1]

  const DOWN: Outcome<never> = {
    exitCode: 1,
    output: { error: { code: 'missing_data', message: 'sem dados' } },
  }

  const STEPS: SetupGuide['steps'] = [
    { step: 'taste', done: true, skipped: false },
    { step: 'import', done: false, skipped: true },
    { step: 'connector', done: false, skipped: false },
  ]

  /** A guide that answers `guide` and records the steps it is asked to
   * skip. */
  function fakeSource(complete = false, outcome?: Outcome<never>) {
    const skipped: string[] = []
    const source: Source = {
      guide: async () =>
        outcome ?? {
          exitCode: 0,
          output: {
            person: 'bruno',
            steps: STEPS,
            ratings: 4,
            needed: 20,
            fewRatings: true,
            complete,
          },
        },
      skip: async (_owner, step) => {
        skipped.push(step)
        return { exitCode: 0, output: { person: 'bruno', step, new: true } }
      },
    }
    return { source, skipped }
  }

  const session = (
    id: string,
    attendees: string[],
    more: Partial<SessionItem> = {},
  ): SessionItem => ({
    id,
    date: id.slice(0, 10),
    request: null,
    attendees: attendees.map((person) => ({
      person,
      name: person,
      owner: false,
    })),
    recommendation: [],
    open: true,
    chosen: null,
    moods: [],
    constraints: [],
    version: 1,
    toTell: false,
    additions: [],
    ...more,
  })

  describe("homeData's Sessões (#2944)", () => {
    const TODAY = '2026-11-20'
    const toTell = { toTell: true }
    const told = {
      open: false,
      chosen: { id: 'tt1', title: 'O Farol de Areia' },
    }
    const shelf = {
      today: async () => TODAY,
      covers: async (films: readonly string[]) =>
        Object.fromEntries(films.map((id) => [id, `/${id}.jpg`])),
      reactions: async () => [
        {
          person: 'teo',
          predicted: null,
          rating: '8,5',
          reaction: null,
          comment: null,
        },
        {
          person: 'bruno',
          predicted: '7,1',
          rating: null,
          reaction: 'liked' as const,
          comment: null,
        },
      ],
    }
    const sessionsOf = async (...items: SessionItem[]) =>
      (await homeData(BRUNO, fakeSource().source, items, ORIGIN, shelf))
        .sessions

    it('has none before her first one', async () => {
      expect(await sessionsOf(session('2026-11-19-1', ['iara']))).toEqual({
        today: TODAY,
        tonight: null,
        last: null,
        waiting: 0,
      })
    })

    it("keeps tonight's on the top and the one before as the last", async () => {
      const { tonight, last } = await sessionsOf(
        session(TODAY + '-1', ['teo', 'bruno']),
        session('2026-11-18-1', ['bruno'], toTell),
      )
      expect(tonight).toMatchObject({
        id: TODAY + '-1',
        people: ['Você', 'teo'],
      })
      expect(last).toMatchObject({ id: '2026-11-18-1', state: 'to-tell' })
    })

    it('shows what they saw in the last one with what each one gave', async () => {
      expect(
        (await sessionsOf(session('2026-11-18-1', ['teo', 'bruno'], told)))
          .last,
      ).toEqual({
        id: '2026-11-18-1',
        date: '2026-11-18',
        state: 'told',
        film: { title: 'O Farol de Areia', poster: '/tt1.jpg' },
        people: [
          { person: 'bruno', name: 'Você', level: 'liked' },
          { person: 'teo', name: 'teo', rating: 8.5 },
        ],
      })
    })

    it('counts the others still to tell, not the one on the card', async () => {
      const waiting = await sessionsOf(
        session('2026-11-19-1', ['bruno'], toTell),
        session('2026-11-18-1', ['bruno'], toTell),
        session('2026-11-17-1', ['bruno'], told),
        session('2026-11-16-1', ['bruno'], toTell),
        session('2026-11-15-1', ['teo'], toTell),
      )
      expect(waiting.last?.id).toBe('2026-11-19-1')
      expect(waiting.waiting).toBe(2)
    })
  })

  describe('homeData when the engine fails', () => {
    it('shows no guide and no Sessão when the engine cannot run', async () => {
      const home = await homeData(
        BRUNO,
        fakeSource(false, DOWN).source,
        null,
        undefined,
      )
      expect(home).toEqual({
        person: 'bruno',
        setup: null,
        mcpUrl: null,
        sessions: { today: null, tonight: null, last: null, waiting: 0 },
      })
    })
  })
})

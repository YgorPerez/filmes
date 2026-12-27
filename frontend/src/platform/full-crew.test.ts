// "Ver toda a equipe" (#3814) through the app's own handlers: in words, and to nobody the title's page refuses.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete a Conta (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { childBirthYearSet } from '@filmes/engine'
import type { setResponseHeader } from '@tanstack/react-start/server'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  RECORDED,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support.ts'
import { pairedDevice } from '../../test/finder'
import { outsideLog } from '../../test/outside-log'
import { AS_BRUNO, site } from '../../test/profile-site'
import type { Owner } from './owners'

const getRequest = vi.hoisted(() => vi.fn<() => Request>())
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  getRequest,
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))

/** Ficha Completa, 14, directed by Irene Faria (Q9055801). */
const FILM = 'tt9055801'

const credit = (id: number, name: string, department: string, job: string) => ({
  id,
  name,
  department,
  job,
  profile_path: id === 1 ? '/irene.jpg' : null,
})

/** The recordings, with a crew for Ficha Completa. */
function withCrew(fixture: Fixture) {
  const dir = recordingsCopy(fixture)
  const write = (key: string, body: object) =>
    writeFileSync(join(dir, 'tmdb', `${key}.json`), JSON.stringify(body))
  write('extras-9055801', {
    keywords: { keywords: [] },
    credits: {
      cast: [],
      crew: [
        credit(1, 'Irene Faria', 'Directing', 'Director'),
        credit(1, 'Irene Faria', 'Writing', 'Writer'),
        credit(1, 'Irene Faria', 'Writing', 'Screenplay'),
        credit(1, 'Irene Faria', 'Production', 'Executive Producer'),
        credit(2, 'Lara Dias', 'Crew', 'Pigeon Wrangler'),
        credit(2, 'Lara Dias', 'Crew', 'Stunts'),
      ],
    },
  })
  write('find-Q9055801-pt-BR', { person_results: [{ id: 1 }] })
  return { ...RECORDED, FILMES_GRAVACOES: dir }
}

const CREW = [
  {
    title: 'Direção',
    people: [
      {
        key: 1,
        id: 'Q9055801',
        name: 'Irene Faria',
        photo: 'https://image.tmdb.org/t/p/w185/irene.jpg',
        // Two jobs of one name in Portuguese are said once.
        jobs: 'Direção, Roteiro, Produção executiva',
      },
    ],
  },
  {
    title: 'Outras funções',
    // No word for it: as TMDB has it.
    people: [
      {
        key: 2,
        // Only TMDB knows her (#3819).
        id: 'tmdb-person-2',
        name: 'Lara Dias',
        jobs: 'Pigeon Wrangler, Dublê',
        // For the screen reader, which would read it as Portuguese (#3808).
        jobParts: [
          { text: 'Pigeon Wrangler', language: 'en' },
          { text: 'Dublê' },
        ],
      },
    ],
  },
]

test('on the site: for a visitor as for anyone, and never over the limit of a child', async () => {
  outsideLog()
  const fixture = useFixture()
  const recorded = withCrew(fixture)
  vi.stubEnv('FILMES_GRAVACOES', recorded.FILMES_GRAVACOES)
  vi.stubEnv('FILMES_TMDB_CHAVE', recorded.FILMES_TMDB_CHAVE)
  const { vera, scope } = await site(fixture)
  const { appFullCrew } = await import('./title-card')
  const { appEngine } = await import('./engine')
  const limited = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await appEngine().run(limited, AS_BRUNO)).exitCode).toBe(0)
  /** What `profileMiddleware`, which guards `readFullCrew`, lets through. */
  const crewOf = (id: string) =>
    scope.withRequestScope(async () => {
      const { profileMiddleware } = await import('#/content/owner')
      getRequest.mockReturnValue(vera.request('/'))
      const server = profileMiddleware.options.server as unknown as (call: {
        data: string
        next: (more: { context: { owner: Owner } }) => Promise<unknown>
      }) => Promise<{ result: unknown }>
      const { result } = await server({
        data: id,
        next: async ({ context }) => ({
          result: await appFullCrew(id),
          context,
        }),
      })
      return result
    })

  await vera.open('teo')
  await expect(crewOf(FILM)).rejects.toThrow('child_limit')
  // O Farol de Areia is L: hers to open, and TMDB has no answer of it here.
  expect(await crewOf('tt9000101')).toEqual([])
  await vera.open('iara')
  expect(await crewOf(FILM)).toEqual(CREW)
  // A visitor.
  expect(await scope.withRequestScope(() => appFullCrew(FILM))).toEqual(CREW)
  expect(await scope.withRequestScope(() => appFullCrew('tt0000000'))).toBe(
    null,
  )
})

test('on the app: the page says there is a crew, and gives it apart, within the profile', async () => {
  const fixture = useFixture()
  const recorded = {
    ...fixture,
    vars: { ...fixture.vars, ...withCrew(fixture) },
  }
  const { engine, api, deviceToken } = await pairedDevice(recorded)
  const ask = (person: string, film: string, part?: string) =>
    api('titulo', deviceToken, { person, film, ...(part && { part }) })

  const page = (await (await ask('bruno', FILM)).json()) as { about: object }
  expect(page.about).toMatchObject({ fullCrew: true })
  expect(JSON.stringify(page)).not.toContain('Lara Dias')
  const read = await ask('bruno', FILM, 'crew')
  expect(await read.json()).toEqual({ crew: CREW })

  expect((await ask('bruno', 'tt0000000', 'crew')).status).toBe(404)
  // Not of the paired Casa.
  expect((await ask('ana', FILM, 'crew')).status).toBe(400)
  const set = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect((await ask('teo', FILM, 'crew')).status).toBe(404)
})

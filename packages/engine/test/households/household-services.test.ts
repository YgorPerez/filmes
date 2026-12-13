// A Casa's Serviços (#494): the streaming services of Brazil, from TMDB's
// provider list (JustWatch's data), and the ones a Casa says it has.
import { expect, test } from 'vite-plus/test'
import {
  JUSTWATCH_ATTRIBUTION,
  readHousehold,
  setHouseholdServices,
  streamingServices,
  TMDB_ATTRIBUTION,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

test('lists the services of Brazil, the most common first, with their logos', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(streamingServices, TMDB, AS_BRUNO)
  const services = out.services ?? []
  expect(services.slice(0, 5)).toEqual([
    {
      id: 8,
      name: 'Netflix',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO8.jpg',
      aliases: [1796],
    },
    {
      id: 119,
      name: 'Amazon Prime Video',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO119.jpg',
      aliases: [],
    },
    {
      id: 337,
      name: 'Disney+',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO337.jpg',
      aliases: [],
    },
    {
      id: 1899,
      name: 'Max',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO1899.jpg',
      aliases: [],
    },
    {
      id: 307,
      name: 'Globoplay',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO307.jpg',
      aliases: [],
    },
  ])
  // Apple TV+ (350) and Apple's store (2) are one service, Apple TV.
  expect(services).toHaveLength(17)
  expect(services.at(-1)).toEqual({
    id: 546,
    name: 'WOW Presents Plus',
    logo: null,
    aliases: [],
  })
  expect(out.attributions).toEqual([TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION])
  expect(out.warnings).toEqual([])
})

test('names each service once, the way it goes by in Brazil', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(streamingServices, TMDB, AS_BRUNO)
  const services = out.services ?? []
  const names = services.map((s) => s.name)
  expect(names).toContain('Paramount+')
  expect(names).toContain('Claro TV+')
  expect(names).not.toContain('Disney Plus')
  expect(names).not.toContain('Apple TV+')
  expect(services.filter((s) => s.name === 'Apple TV')).toEqual([
    {
      id: 350,
      name: 'Apple TV',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO350.jpg',
      aliases: [2],
    },
  ])
})

test('a Casa that has the id of a collapsed service keeps it, and gains the other', async () => {
  const fixture = useFixture()
  const set = await fixture.ok(
    setHouseholdServices({ household: 'casa-do-bruno', services: [2, 8] }),
    TMDB,
    AS_BRUNO,
  )
  expect(set.services).toEqual([2, 8])
})

test('without TMDB there is no list, and the request warns', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(streamingServices, NO_TMDB, AS_BRUNO)
  expect(out.services).toBeNull()
  expect(out.attributions).toEqual([])
  expect(out.warnings).toHaveLength(1)
  expect(out.warnings[0]).toContain('TMDB')
})

test('sets and reads a Casa’s services, in the order given, each once', async () => {
  const fixture = useFixture()
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([])

  const set = await fixture.ok(
    setHouseholdServices({
      household: 'casa-do-bruno',
      services: [307, 8, 307],
    }),
    TMDB,
    AS_BRUNO,
  )
  expect(set.services).toEqual([307, 8])
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([307, 8])
  expect(fixture.docs.read('households/casa-do-bruno.md')).toContain(
    'created_on: 2026-11-01\nservices: [307, 8]\n',
  )
})

test('refuses a provider id that is no service of Brazil, and writes nothing', async () => {
  const fixture = useFixture()
  expect(
    await errorOf(
      fixture.run(
        setHouseholdServices({
          household: 'casa-do-bruno',
          services: [8, 9999],
        }),
        TMDB,
        AS_BRUNO,
      ),
    ),
  ).toEqual({
    code: 'invalid_usage',
    message: 'nenhum Serviço 9999 no Brasil',
    reason: 'unknown_service',
  })
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([])
})

test('without TMDB, a Casa keeps or drops the services it has but gains none', async () => {
  const fixture = useFixture()
  const file = 'households/casa-do-bruno.md'
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace(
        'created_on: 2026-11-01\n',
        'created_on: 2026-11-01\nservices: [8, 307]\n',
      ),
  )
  expect(
    (
      await fixture.ok(
        setHouseholdServices({ household: 'casa-do-bruno', services: [307] }),
        NO_TMDB,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([307])
  expect(
    await errorOf(
      fixture.run(
        setHouseholdServices({
          household: 'casa-do-bruno',
          services: [307, 119],
        }),
        NO_TMDB,
        AS_BRUNO,
      ),
    ),
  ).toEqual({
    code: 'source_unavailable',
    message:
      'sem a lista de Serviços do TMDB, a Casa não ganha Serviço novo agora',
  })
})

test('a Dono who is not a member sets no services', async () => {
  const fixture = useFixture()
  expect(
    (
      await errorOf(
        fixture.run(
          setHouseholdServices({ household: 'casa-do-bruno', services: [8] }),
          TMDB,
          { owner: 'vera' },
        ),
      )
    )?.code,
  ).toBe('unknown_household')
})

test('a services key that is no list of ids is invalid data', async () => {
  const fixture = useFixture()
  const file = 'households/casa-do-bruno.md'
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace(
        'created_on: 2026-11-01\n',
        'created_on: 2026-11-01\nservices: [netflix]\n',
      ),
  )
  expect(
    (
      await errorOf(
        fixture.run(
          readHousehold({ household: 'casa-do-bruno' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('invalid_data')
})

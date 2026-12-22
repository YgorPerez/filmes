import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  addToHouseholdList,
  childBirthYearSet,
  dueNotifications,
  setHouseholdServices,
} from '@filmes/engine'
import type { ExploreChrome } from '@filmes/finder/explore-chrome'
import type { TitleCard } from '@filmes/finder/title-card'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { recordingsCopy } from '../../../packages/engine/test/sources/support'
import { pairedDevice, tvCasa } from '../../test/finder'

test('Finder: Chegou is a Destaque when a Casa of hers has Serviços, and lists what arrived (#2868)', async () => {
  const fixture = useFixture()
  const recordings = recordingsCopy(fixture)
  const vars = (date: string) => ({
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: recordings,
    FILMES_HOJE: date,
  })
  // Sal e Ferrugem: for rent on the 20th, on Netflix from the 28th.
  const film = 'tt9000105'
  const offers = (kind: 'rent' | 'flatrate') =>
    writeFileSync(
      join(recordings, 'tmdb', 'provedores-9105-BR.json'),
      JSON.stringify({
        id: 9105,
        results: {
          BR: {
            [kind]: [
              { provider_id: 8, provider_name: 'Netflix', display_priority: 8 },
            ],
          },
        },
      }),
    )
  offers('rent')
  const { engine, explore } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...vars('2026-11-29') },
  })
  const page = async (filters: object, person?: string) =>
    (await (await explore(filters, person)).json()) as {
      films: TitleCard[]
      warnings: string[]
      chrome: ExploreChrome
    }
  const chips = async (filters: object, person?: string) =>
    (await page(filters, person)).chrome.highlights.map((chip) => chip.key)
  expect(await chips({})).toEqual(['lancamentos'])
  const owner = { owner: 'bruno' }
  const household = tvCasa
  const services = setHouseholdServices({ household, services: [8] })
  expect((await engine.run(services, owner)).exitCode).toBe(0)
  const wanted = addToHouseholdList({ household, film })
  expect((await engine.run(wanted, owner)).exitCode).toBe(0)
  for (const filters of [{}, { destaque: 'lancamentos' }])
    expect(await chips(filters)).toEqual(['lancamentos', 'chegou'])
  expect(await chips({ grupo: 'iara' })).toEqual([])
  const empty = await page({ destaque: 'chegou' })
  expect(empty.films).toEqual([])
  expect(empty.warnings).toEqual([expect.stringMatching(/^Nada chegou ainda/)])

  await fixture.ok(dueNotifications('arrival'), vars('2026-11-20'))
  offers('flatrate')
  await fixture.ok(dueNotifications('arrival'), vars('2026-11-28'))
  const arrived = await page({ destaque: 'chegou' })
  expect(arrived.films).toMatchObject([{ id: film }])
  expect(arrived.warnings).toEqual([])
  expect(arrived.chrome.highlights).toMatchObject([
    { key: 'lancamentos', on: false },
    { key: 'chegou', on: true, next: {} },
  ])
  // A child of the Casa sees only what her age allows.
  const child = childBirthYearSet({ person: 'teo', birthYear: 2022 })
  expect((await engine.run(child, owner)).exitCode).toBe(0)
  expect((await page({ destaque: 'chegou' }, 'teo')).films).toEqual([])
})

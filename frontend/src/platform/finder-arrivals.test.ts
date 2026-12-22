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
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { recordingsCopy } from '../../../packages/engine/test/sources/support'
import { pairedDevice, tvCasa } from '../../test/finder'

// Sal e Ferrugem: for rent on the 20th, on Netflix from the 28th.
const FILM = 'tt9000105'
const OWNER = { owner: 'bruno' }

/** The Casa's device on the 29th, with the offers as the days go by. */
async function casaDevice(fixture: Fixture) {
  const recordings = recordingsCopy(fixture)
  const vars = (date: string) => ({
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: recordings,
    FILMES_HOJE: date,
  })
  const netflix = {
    provider_id: 8,
    provider_name: 'Netflix',
    display_priority: 8,
  }
  const offers = (kind: 'rent' | 'flatrate') =>
    writeFileSync(
      join(recordings, 'tmdb', 'provedores-9105-BR.json'),
      JSON.stringify({ id: 9105, results: { BR: { [kind]: [netflix] } } }),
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
  const chips = async (filters: object) =>
    (await page(filters)).chrome.highlights.map((chip) => chip.key)
  /** Netflix in the Casa, and the film on its list. */
  const wants = async () => {
    const services = setHouseholdServices({ household: tvCasa, services: [8] })
    expect((await engine.run(services, OWNER)).exitCode).toBe(0)
    const wanted = addToHouseholdList({ household: tvCasa, film: FILM })
    expect((await engine.run(wanted, OWNER)).exitCode).toBe(0)
  }
  const arrive = async () => {
    await fixture.ok(dueNotifications('arrival'), vars('2026-11-20'))
    offers('flatrate')
    await fixture.ok(dueNotifications('arrival'), vars('2026-11-28'))
  }
  return { engine, page, chips, wants, arrive }
}

test('Finder: Chegou is a Destaque once a Casa of hers has Serviços (#2868)', async () => {
  const { page, chips, wants } = await casaDevice(useFixture())
  expect(await chips({})).toEqual(['lancamentos'])
  await wants()
  for (const filters of [{}, { destaque: 'lancamentos' }])
    expect(await chips(filters)).toEqual(['lancamentos', 'chegou'])
  expect(await chips({ grupo: 'iara' })).toEqual([])
  const empty = await page({ destaque: 'chegou' })
  expect(empty.films).toEqual([])
  expect(empty.warnings).toEqual([expect.stringMatching(/^Nada chegou ainda/)])
})

test('Finder: Chegou lists what arrived, a child only what her age allows (#2868)', async () => {
  const { engine, page, wants, arrive } = await casaDevice(useFixture())
  await wants()
  await arrive()
  const arrived = await page({ destaque: 'chegou' })
  expect(arrived.films).toMatchObject([{ id: FILM }])
  expect(arrived.warnings).toEqual([])
  expect(arrived.chrome.highlights).toMatchObject([
    { key: 'lancamentos', on: false },
    { key: 'chegou', on: true, next: {} },
  ])
  const child = childBirthYearSet({ person: 'teo', birthYear: 2022 })
  expect((await engine.run(child, OWNER)).exitCode).toBe(0)
  expect((await page({ destaque: 'chegou' }, 'teo')).films).toEqual([])
})

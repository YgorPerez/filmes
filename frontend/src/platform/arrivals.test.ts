import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addToHouseholdList,
  dueNotifications,
  makeEngine,
  setHouseholdServices,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { recordingsCopy } from '../../../packages/engine/test/sources/support.ts'
import { arrivalsPage } from './arrivals'

const CASA = 'casa-do-bruno'
const SAL = 'tt9000105'
const BRUNO = { owner: 'bruno' }

/** Sal e Ferrugem on the Lista of Casa do Bruno, which has Netflix: for
 * rent on the 20th, on Netflix on the 28th. Gives the vars of the 29th. */
const arrived = async (fixture: ReturnType<typeof useFixture>) => {
  const recordings = recordingsCopy(fixture)
  const on = (date: string) => ({
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: recordings,
    FILMES_HOJE: date,
  })
  const offers = (kind: 'rent' | 'flatrate') =>
    writeFileSync(
      join(recordings, 'tmdb', 'provedores-9105-BR.json'),
      JSON.stringify({
        id: 9105,
        results: {
          BR: { [kind]: [{ provider_id: 8, provider_name: 'Netflix' }] },
        },
      }),
    )
  offers('rent')
  await fixture.ok(
    setHouseholdServices({ household: CASA, services: [8] }),
    on('2026-11-20'),
    BRUNO,
  )
  await fixture.ok(
    addToHouseholdList({ household: CASA, film: SAL }),
    {},
    BRUNO,
  )
  await fixture.ok(dueNotifications('arrival'), on('2026-11-20'))
  offers('flatrate')
  await fixture.ok(dueNotifications('arrival'), on('2026-11-28'))
  return { ...fixture.vars, ...on('2026-11-29') }
}

describe('the Chegou page', () => {
  it('has what arrived on her Casa, each film with its poster slot', async () => {
    const engine = makeEngine(await arrived(useFixture()))
    try {
      const page = await arrivalsPage(engine, 'bruno')

      expect(page).toMatchObject({ next: null, households: 1, withServices: 1 })
      expect(page?.items).toEqual([
        expect.objectContaining({
          film: SAL,
          day: '2026-11-28',
          service: expect.objectContaining({ id: 8, name: 'Netflix' }),
          whose: 'Está na lista da Casa',
        }),
      ])
      expect(page?.items[0]).toHaveProperty('poster')
    } finally {
      await engine.dispose()
    }
  })

  it('is null when the engine refuses, as to a Pessoa who is no Dono', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      expect(await arrivalsPage(engine, 'iara')).toBeNull()
    } finally {
      await engine.dispose()
    }
  })
})

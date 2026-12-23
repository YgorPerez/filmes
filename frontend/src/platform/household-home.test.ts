import {
  addToCollection,
  addToHouseholdList,
  setHouseholdServices,
} from '@filmes/engine'
import type { HouseholdHome } from '@filmes/finder/household-page'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, tvCasa } from '../../test/finder'

// The Casa's page as a paired device reads it (#2988), with no Dono's code.

test('a paired device reads the Casa: who is in it, what it has, and what is on, with no key or login', async () => {
  const fixture = useFixture()
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const bruno = { owner: 'bruno' }
  const household = tvCasa
  await engine.run(setHouseholdServices({ household, services: [] }), bruno)
  await engine.run(
    addToCollection({ household, film: 'tt9000101', format: 'disc' }),
    bruno,
  )
  await engine.run(addToHouseholdList({ household, film: 'tt9000301' }), bruno)

  const answer = await api('administrar', deviceToken, { action: 'home' })
  expect(answer.status).toBe(200)
  const home = (await answer.json()) as HouseholdHome
  expect(home).toMatchObject({
    household: tvCasa,
    name: 'Casa do Bruno',
    members: [
      { person: 'bruno', owner: true },
      { person: 'iara', owner: false },
      { person: 'teo', owner: false },
    ],
    services: { chosen: [] },
    collection: [{ film: 'tt9000101', format: 'disc' }],
    wanted: [{ film: 'tt9000301', addedByName: 'Bruno' }],
    technical: {
      access: false,
      devices: 1,
      debrid: null,
      deepl: false,
      openSubtitles: false,
    },
  })
  expect(home.collection![0]).toHaveProperty('poster')
  expect(home.wanted![0]).toHaveProperty('poster')
})

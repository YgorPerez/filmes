import { expect, test } from 'vite-plus/test'
import {
  accountShelves,
  createHousehold,
  pairTv,
  remakeTvHomes,
  tvShelves,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import { valueOf } from '../sessions/prepare-support.ts'
import { homeEngine } from './home-engine.ts'

// The homes made again after a Sessão opened (#4869). Each takes some 7 s of
// the VPS's one vCPU, so they go one at a time and behind who waits (#4864).

/** A Casa's TV, and the homes its engine computes: each starts, and ends once
 * the test lets it. */
async function heldHomes({ vars }: Fixture) {
  const started: string[] = []
  const held = new Map<string, PromiseWithResolvers<void>>()
  const holdOf = (person: string) => {
    const hold = held.get(person) ?? Promise.withResolvers<void>()
    held.set(person, hold)
    return hold
  }
  const { engine } = homeEngine(vars, {
    home: async ({ person, shows }) => {
      // Her Séries come first, and leave the rest to the engine.
      if (shows) {
        started.push(person)
        await holdOf(person).promise
      }
      return {
        exitCode: 0,
        output: {
          shows: [],
          shelves: null,
          sourceFailed: false,
          stalePredictions: false,
        },
      }
    },
  })
  const casa = async (household: string, owner = 'bruno') =>
    valueOf(await engine.run(pairTv(household), { owner })).deviceToken
  return {
    engine,
    casa,
    tv: await casa('casa-do-bruno'),
    started,
    release: (...people: string[]) => {
      for (const person of people) holdOf(person).resolve()
    },
    begins: async (person: string) =>
      await expect.poll(() => started, { interval: 1 }).toContain(person),
    /** As after a Sessão opened. */
    remake: (tv: string, attendees: string[], chooser = attendees[0]!) =>
      engine.run(remakeTvHomes(tv, { attendees, chooser })),
    /** Her own home, as she opens it. */
    open: (person: string) =>
      engine.run(accountShelves(person), { owner: person }),
  }
}

/** Whatever was ready to start has started. */
const turns = async () => {
  for (let n = 0; n < 20; n++) await new Promise(setImmediate)
}

test('homes made again: who opens hers meanwhile goes before the next one', async () => {
  const { remake, tv, started, release, begins, open } =
    await heldHomes(useFixture())
  const remade = remake(tv, ['bruno', 'iara', 'teo'])
  await begins('bruno')
  const rosa = open('rosa')
  await begins('rosa')
  release('bruno')
  valueOf(await open('bruno'))
  await turns()
  expect(started).toEqual(['bruno', 'rosa'])
  release('rosa', 'iara', 'teo')
  valueOf(await rosa)
  expect(valueOf(await remade)).toBe(3)
  expect(started).toEqual(['bruno', 'rosa', 'iara', 'teo'])
})

test('homes made again: a newer Sessão of the Casa takes the place of the older one', async () => {
  const { remake, tv, started, release, begins } = await heldHomes(useFixture())
  const older = remake(tv, ['bruno', 'iara'])
  await begins('bruno')
  const newer = remake(tv, ['bruno', 'teo'])
  await turns()
  release('bruno', 'iara', 'teo')
  expect(valueOf(await older)).toBe(1)
  expect(valueOf(await newer)).toBe(2)
  expect(started).toEqual(['bruno', 'teo'])
})

test('homes made again: two Casas at once still make one at a time', async () => {
  const { engine, remake, casa, tv, started, release, begins } =
    await heldHomes(useFixture())
  const { household } = valueOf(
    await engine.run(createHousehold({ name: 'Nova', members: ['rosa'] }), {
      owner: 'vera',
    }),
  )
  const other = await casa(household, 'vera')
  const remade = [remake(tv, ['bruno', 'iara'])]
  await begins('bruno')
  remade.push(remake(other, ['vera', 'rosa']))
  await turns()
  expect(started).toEqual(['bruno'])
  release('bruno', 'iara', 'vera', 'rosa')
  for (const each of remade) expect(valueOf(await each)).toBe(2)
})

test("homes made again: the chooser's come first, as she asks for them in the group", async () => {
  const { engine, remake, tv, started, release, begins } =
    await heldHomes(useFixture())
  const remade = remake(tv, ['bruno', 'iara'], 'iara')
  await begins('iara')
  const asked = engine.run(tvShelves(tv, 'iara', undefined, ['bruno', 'iara']))
  await turns()
  release('iara', 'bruno')
  valueOf(await asked)
  valueOf(await remade)
  expect(started).toEqual(['iara', 'bruno'])
})

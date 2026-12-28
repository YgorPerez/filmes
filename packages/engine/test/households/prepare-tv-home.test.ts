import { expect, test } from 'vite-plus/test'
import {
  pairTv,
  prepareTvHome,
  tvSession,
  tvSessions,
  tvShelves,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { engineOf, valueOf } from '../sessions/prepare-support.ts'

// Início of a group on the TV (#4869): its recommendation took 7 s and the
// chooser's rows 5 to 20 s, both asked only once she pressed Continuar. They
// are made while she still looks at who is in.

const GROUP = ['bruno', 'iara']

test('Finder TV: a group opens on the list made while she still chose who watches', async () => {
  const plain = engineOf(useFixture())
  const token = async ({ run }: typeof plain) =>
    valueOf(await run(pairTv('casa-do-bruno'))).deviceToken
  const without = valueOf(await plain.run(tvSession(await token(plain), GROUP)))

  const engine = engineOf(useFixture())
  const tv = await token(engine)
  valueOf(
    await engine.run(prepareTvHome(tv, { attendees: GROUP, chooser: 'bruno' })),
  )
  // Looking at who is in opens nothing.
  expect(valueOf(await engine.run(tvSessions(tv))).sessions).toEqual([])
  const lists: string[] = []
  const opened = valueOf(
    await engine.run(tvSession(tv, GROUP), {
      owner: 'bruno',
      onOpening: ({ list }) => void lists.push(list),
    }),
  )
  expect(lists).toEqual(['reused'])
  expect(opened).toEqual(without)
  expect(valueOf(await engine.run(tvSessions(tv))).sessions).toHaveLength(1)
})

test("Finder TV: the chooser's rows are made with the group's list", async () => {
  const { run } = engineOf(useFixture())
  const { deviceToken: tv } = valueOf(await run(pairTv('casa-do-bruno')))
  const made: string[] = []
  const rows = async () =>
    valueOf(
      await run(tvShelves(tv, 'bruno', undefined, GROUP), {
        onTiming: (part) => void made.push(part),
      }),
    ).shelves
  valueOf(await run(prepareTvHome(tv, { attendees: GROUP, chooser: 'bruno' })))
  expect(await rows()).not.toEqual([])
  expect(made).toContain('finderSections')
  expect(made).not.toContain('finderFilms')
})

test('Finder TV: nothing is made for who is not of the Casa, nor for a chooser out of the group', async () => {
  const { run } = engineOf(useFixture())
  const { deviceToken: tv } = valueOf(await run(pairTv('casa-do-bruno')))
  for (const asked of [
    { attendees: ['bruno', 'vera'], chooser: 'bruno' },
    { attendees: ['bruno'], chooser: 'bruno' },
    { attendees: GROUP, chooser: 'teo' },
  ])
    expect((await run(prepareTvHome(tv, asked))).exitCode).not.toBe(0)
})

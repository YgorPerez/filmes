import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  pairTv,
  prepareTvHome,
  tvSession,
  tvSessions,
  tvShelves,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { codeOf, engineOf, valueOf } from '../sessions/prepare-support.ts'
import { homeEngine } from './home-engine.ts'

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

test('Finder TV: when neither the list nor the rows are made, the log says why of both', async () => {
  const { engine } = homeEngine(useFixture().vars, {
    home: () =>
      Promise.resolve({
        exitCode: 1,
        output: { error: { code: 'internal', message: 'bruno SECRET' } },
      }),
  })
  const { deviceToken: tv } = valueOf(
    await engine.run(pairTv('casa-do-bruno'), { owner: 'bruno' }),
  )
  const said: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((...line) => {
    said.push(line.map(String).join(' '))
  })
  onTestFinished(() => log.mockRestore())
  // One list is made at a time: the second is refused.
  const [, both] = await Promise.all(
    [GROUP, [...GROUP, 'teo']].map((attendees) =>
      engine.run(prepareTvHome(tv, { attendees, chooser: 'bruno' })),
    ),
  )
  expect(codeOf(both!)).toBe('internal')
  const lines = said.filter((line) => line.includes("the group's list"))
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain('rate_limited')
  expect(said.join()).not.toContain('SECRET')
})

// Nada agradou? (#549, map #454): after two consecutive versions in which
// every film on the screen was Trocado or Já vi, the request is wrong, and
// the next Cartaz asks for a new one (`askRequest`) above the list.

import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  billboard,
  currentVersion,
  readSession,
  recommendSession,
  sessionAsksRequest,
  shownFilms,
  yamlToJson,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

/** The current version's screen and number. */
const screenOf = (fixture: Fixture, id: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const version = currentVersion((yield* readSession(id)).frontmatter)
      return {
        screen: shownFilms(version),
        number: String(yamlToJson(version.get('version') ?? null)),
      }
    }),
  )

/** Marks each film of the current screen (`marks(film index)`), pastes the
 * Cartaz back and redoes the Session with what it keeps. */
const answerAndRedo = async (
  fixture: Fixture,
  id: string,
  marks: (index: number) => string | null,
) => {
  const { screen, number } = await screenOf(fixture, id)
  const lines = screen.flatMap((film, index) => {
    const mark = marks(index)
    return mark === null ? [] : [`${film.position} ${film.id} · ${mark}`]
  })
  const reply = await fixture.ok(
    answerBillboard({
      session: id,
      text: [`#cartaz ${id} v${number}`, ...lines, ''].join('\n'),
    }),
  )
  await fixture.ok(
    recommendSession({ attendees: ['dono'], session: id, keep: reply.keep }),
  )
}

const asks = async (fixture: Fixture, id: string) => ({
  engine: await fixture.ok(sessionAsksRequest(id)),
  cartaz: (await fixture.ok(billboard({ session: id }))).billboard.askRequest,
})

const open = async (fixture: Fixture) =>
  (
    await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 3, request: 'algo bom' }),
    )
  ).session.id

test('two versions all Trocado or Já vi ask for a new request on the third', async () => {
  const fixture = useFixture()
  const id = await open(fixture)

  // v1: two Trocados and a Já vi.
  await answerAndRedo(fixture, id, (i) => (i === 0 ? 'já vi: dono' : 'trocar'))
  expect((await asks(fixture, id)).engine).toBe(false)
  expect((await asks(fixture, id)).cartaz).toBeUndefined()

  // v2: everything Trocado.
  await answerAndRedo(fixture, id, () => 'trocar')
  const third = await asks(fixture, id)
  expect(third.engine).toBe(true)
  expect(third.cartaz?.presets.length).toBeGreaterThan(0)
})

test('a version that kept a film does not count', async () => {
  const fixture = useFixture()
  const id = await open(fixture)

  await answerAndRedo(fixture, id, () => 'trocar')
  // v2 keeps its first film.
  await answerAndRedo(fixture, id, (i) => (i === 0 ? null : 'trocar'))

  expect(await asks(fixture, id)).toEqual({
    engine: false,
    cartaz: undefined,
  })
})

test('"outras opções" (the whole screen in swap) counts as all Trocado', async () => {
  const fixture = useFixture()
  const id = await open(fixture)
  for (let round = 0; round < 2; round++) {
    const { screen } = await screenOf(fixture, id)
    await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        session: id,
        swap: screen.map((film) => film.id),
      }),
    )
  }

  expect((await asks(fixture, id)).engine).toBe(true)
})

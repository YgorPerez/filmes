// Trazer de volta (#538, map #454): the Cartaz lists what a tag Restrição
// took out of the top (`removed` of the version, #537) and the Dono brings
// a film back. The text carries `trazer: <id>`; the redo puts the film in
// the Session's Exceções and adds it at the end of the list, keeping the
// rest. Fixture: Pequenos Milagres has "sad" by 5 users in tags.csv, Deserto
// Branco "tearjerker" 0.6 in the Tag Genome (see no-sad.test.ts).

import { expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  billboardModel,
  billboardText,
  recommendSession,
  sessionRedoRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const PEQUENOS_MILAGRES = 'tt9000601'
const DESERTO_BRANCO = 'tt9000701'

const ids = (out: { films: ReadonlyArray<{ id: string }> }) =>
  out.films.map((film) => film.id)

const openSad = (fixture: Fixture) =>
  fixture.ok(recommendSession({ attendees: ['dono'], noSad: true }))

const removedIds = async (fixture: Fixture, session: string) =>
  ((await fixture.ok(billboardModel({ session }))).removed ?? []).flatMap(
    (group) => group.films.map((film) => film.id),
  )

test('the Cartaz shows what a tag Restrição took out, by Restrição, with the tag label or none', async () => {
  const fixture = useFixture()
  const first = await openSad(fixture)

  const model = await fixture.ok(billboardModel({ session: first.session.id }))

  const [group] = model.removed ?? []
  expect(group?.constraint).toBe('no_sad')
  expect(group?.text).toMatch(/^\d+ tirados? por nada triste$/)
  expect(group?.films).toEqual(
    expect.arrayContaining([
      // `sad` has a pt-BR label; `tearjerker` has none, so no tag shows.
      { id: PEQUENOS_MILAGRES, title: 'Pequenos Milagres', tag: 'triste' },
      { id: DESERTO_BRANCO, title: 'Deserto Branco', tag: null },
    ]),
  )
})

test('the Cartaz text carries the films to bring back', () => {
  expect(
    billboardText({
      session: 's',
      version: 2,
      attendees: ['dono'],
      addition: '',
      films: [],
      bringBack: [PEQUENOS_MILAGRES, DESERTO_BRANCO],
    }),
  ).toBe(`#cartaz s v2\ntrazer: ${PEQUENOS_MILAGRES}, ${DESERTO_BRANCO}\n`)
})

test('bringing a film back redoes the Session with it at the end, the rest kept, and the strip no longer lists it', async () => {
  const fixture = useFixture()
  const first = await openSad(fixture)
  const id = first.session.id

  const reply = await fixture.ok(
    answerBillboard({
      session: id,
      text: `#cartaz ${id} v1\ntrazer: ${PEQUENOS_MILAGRES}\n`,
    }),
  )
  expect(reply.regenerate).toBe(true)
  expect(reply.bringBack).toEqual([PEQUENOS_MILAGRES])
  expect(reply.keep).toEqual(ids(first))

  const asked = await fixture.ok(sessionRedoRequest(id))
  const redone = await fixture.ok(
    recommendSession({
      ...asked,
      keep: reply.keep,
      bringBack: reply.bringBack,
    }),
  )

  expect(ids(redone)).toEqual([...ids(first), PEQUENOS_MILAGRES])
  expect(redone.films.at(-1)?.new).toBe(true)
  expect(await removedIds(fixture, id)).not.toContain(PEQUENOS_MILAGRES)
  expect(await removedIds(fixture, id)).toContain(DESERTO_BRANCO)
})

test('a film the version did not remove is not brought back, with a warning', async () => {
  const fixture = useFixture()
  const first = await openSad(fixture)
  const id = first.session.id

  const reply = await fixture.ok(
    answerBillboard({ session: id, text: `#cartaz ${id} v1\ntrazer: tt1\n` }),
  )

  expect(reply.bringBack).toEqual([])
  expect(reply.regenerate).toBe(false)
  expect(reply.warnings.join('\n')).toContain('trazer tt1 ignorado')
})

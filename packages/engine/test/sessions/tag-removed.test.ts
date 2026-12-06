// What a tag Restrição removed, and the Session's Exceções (#537, map
// #454): the version records the films `no_sad`, `no_slow`, `no_mood`,
// `no_violence` and the tag Vetos took out among those that would reach the
// first `[constraints] on_demand_reach` places, with the tag that took each.
// A film in the Session's `exceptions` passes every tag Restrição, and a
// Mantido everyone voted yes to survives a tag Restrição a redo adds.
// Fixture: Pequenos Milagres has "sad" by 5 users in tags.csv; Deserto
// Branco "tearjerker" 0.6 in the Tag Genome; Fim de Tarde has the Holocaust
// as Wikidata theme (see no-sad.test.ts).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  castVotes,
  constraintLabel,
  parseYaml,
  sessionRequestEditDraft,
  recommendSession,
  yamlToJson,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const PEQUENOS_MILAGRES = 'tt9000601'
const DESERTO_BRANCO = 'tt9000701'

const recommend = (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession(request))

const ids = (out: { films: ReadonlyArray<{ id: string }> }) =>
  out.films.map((film) => film.id)

const front = (fixture: Fixture, id: string) => {
  const text = readFileSync(join(fixture.data, 'sessions', `${id}.md`), 'utf8')
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

test('a sad film in the reach is listed in `removed` with the tag that took it', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    noSad: true,
  })

  expect(ids(out)).not.toContain(PEQUENOS_MILAGRES)
  expect(out.removed).toEqual(
    expect.arrayContaining([
      { filmId: PEQUENOS_MILAGRES, constraint: 'no_sad', tag: 'sad' },
      { filmId: DESERTO_BRANCO, constraint: 'no_sad', tag: 'tearjerker' },
    ]),
  )
  expect(front(fixture, out.session.id)['removed']).toEqual(out.removed)
})

test('a film in the exceptions passes the tag Restrição, and the next redo keeps it', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    noSad: true,
    count: 100,
  })
  const back = await recommend(fixture, {
    session: first.session.id,
    attendees: ['dono'],
    noSad: true,
    exceptions: [PEQUENOS_MILAGRES],
  })

  expect(ids(back)).toContain(PEQUENOS_MILAGRES)
  expect((back.removed ?? []).map((r) => r.filmId)).not.toContain(
    PEQUENOS_MILAGRES,
  )
  expect(front(fixture, back.session.id)['context'].constraints).toEqual(
    expect.arrayContaining([
      { name: 'exceptions', films: [PEQUENOS_MILAGRES] },
    ]),
  )

  const next = await recommend(fixture, {
    session: first.session.id,
    attendees: ['dono'],
    noSad: true,
  })
  expect(ids(next)).toContain(PEQUENOS_MILAGRES)
  expect(
    (await fixture.ok(sessionRequestEditDraft(first.session.id))).exceptions,
  ).toEqual([PEQUENOS_MILAGRES])
})

test('the Exceções read as the films brought back', () => {
  expect(constraintLabel({ name: 'exceptions', films: ['tt1'] })).toBe(
    '1 filme trazido de volta',
  )
  expect(constraintLabel({ name: 'exceptions', films: ['tt1', 'tt2'] })).toBe(
    '2 filmes trazidos de volta',
  )
})

test('an exception does not lift a Veto or `unseen`', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    unseen: true,
    count: 100,
  })
  const seen = await recommend(fixture, {
    attendees: ['dono'],
    count: 100,
  })
  const seenOnly = ids(seen).find((id) => !ids(out).includes(id))
  expect(seenOnly).toBeDefined()

  const excepted = await recommend(fixture, {
    attendees: ['dono'],
    unseen: true,
    count: 100,
    exceptions: [seenOnly!],
  })
  expect(ids(excepted)).not.toContain(seenOnly)
})

test('a Mantido everyone voted yes to survives a newly added tag Restrição, with a warning', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 100,
  })
  expect(ids(first)).toContain(PEQUENOS_MILAGRES)
  await fixture.ok(
    castVotes({
      session: first.session.id,
      person: 'bruno',
      version: 1,
      votes: [{ film: PEQUENOS_MILAGRES, vote: 'yes' }],
    }),
  )

  const redone = await recommend(fixture, {
    session: first.session.id,
    attendees: ['dono'],
    keep: ids(first),
    noSad: true,
  })

  expect(ids(redone)).toContain(PEQUENOS_MILAGRES)
  expect(redone.warnings.join('\n')).toContain('Pequenos Milagres')
})

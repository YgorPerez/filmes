// The Painel [panel] in the Session (#481): the version keeps the steps off
// the default in `context.panel`, a refazer without a panel keeps them, and
// another panel replaces the whole list, as another Clima does (#179).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  parseYaml,
  recommendSession,
  sessionRedoRequest,
  yamlToJson,
  type RecommendSessionRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const recommend = async (
  fixture: Fixture,
  request: Partial<RecommendSessionRequest>,
): Promise<SessionRecommendation> =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({ attendees: ['dono'], count: 10, ...request }),
      ),
    ),
  ) as SessionRecommendation

const context = (fixture: Fixture, id: string): Record<string, unknown> => {
  const text = readFileSync(join(fixture.data, 'sessions', `${id}.md`), 'utf8')
  const front = yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, Record<string, unknown>>
  return front['context'] ?? {}
}

describe('the Painel in the Session', () => {
  test('the version keeps the steps off the default, and only them', async () => {
    const fixture = useFixture()
    const off = await recommend(fixture, { panel: { popularity: 5 } })
    const at = await recommend(fixture, { panel: { popularity: 3 } })

    expect(off.panel).toEqual({ popularity: 5 })
    expect(context(fixture, off.session.id)['panel']).toEqual({ popularity: 5 })
    expect(at.panel).toBeUndefined()
    expect(context(fixture, at.session.id)).not.toHaveProperty('panel')
  })

  test('a refazer without a panel keeps the version’s, and the kept films', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { panel: { popularity: 5 } })
    const id = first.session.id
    const stays = first.films[1]!.id

    const second = await recommend(fixture, { session: id, keep: [stays] })

    expect(second.panel).toEqual({ popularity: 5 })
    expect(second.kept).toEqual([stays])
    expect(context(fixture, id)['panel']).toEqual({ popularity: 5 })
  })

  test('the refazer request carries the version’s panel', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { panel: { popularity: 5 } })
    const plain = await recommend(fixture, {})

    const asked = await fixture.ok(sessionRedoRequest(first.session.id))
    const none = await fixture.ok(sessionRedoRequest(plain.session.id))

    expect(asked.panel).toEqual({ popularity: 5 })
    expect(none.panel).toBeUndefined()
  })

  // Iara alone, 10 films: at step 5, four films with many votes leave.
  test('another panel redoes the whole list and ignores keep, with a warning', async () => {
    const fixture = useFixture()
    const iara = { attendees: ['iara'] }
    const first = await recommend(fixture, iara)
    const id = first.session.id
    const screen = first.films.map((f) => f.id)

    const second = await recommend(fixture, {
      ...iara,
      session: id,
      panel: { popularity: 5 },
      keep: [screen[0]!],
    })

    expect(second.kept).toEqual([])
    expect(second.warnings).toContain(
      `--manter ${screen[0]}: ignorado, o Painel novo troca a lista inteira`,
    )
    expect(second.dropped?.length).toBe(4)
    expect(new Set(second.dropped?.map((d) => d.cause))).toEqual(
      new Set(['panel']),
    )
  })

  test('going back to the default steps is another panel too', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { panel: { popularity: 1 } })
    const id = first.session.id

    const second = await recommend(fixture, { session: id, panel: {} })

    expect(second.panel).toBeUndefined()
    expect(context(fixture, id)).not.toHaveProperty('panel')
  })
})

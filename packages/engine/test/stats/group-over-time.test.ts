// Group stats over time (#613, map #586): for the Pessoas asked, the
// Satisfação of each after every Session of the group with Feedback (what
// the next Recomendação of the group would weigh then), the Aposta hit rate
// of each from the Histórico de apostas, and the Compatibilidade of each
// pair.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  groupStats,
  personCompatibility,
  rebuild,
  recommendSession,
  recordFeedback,
  satisfactionNow,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const BET_FILM = 'tt9000105'

const told = async (fixture: Fixture, ratings: string[]) => {
  const { session, films } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({ session: session.id, film: films[0]!.id, ratings }),
    undefined,
    AS_BRUNO,
  )
  const now = await fixture.ok(satisfactionNow(['bruno', 'iara']))
  return {
    session: session.id,
    people: now.people.map(({ person, satisfaction }) => ({
      person,
      satisfaction,
    })),
    disagreement: now.disagreement,
  }
}

/** A Session of Iara and Bruno whose 5th place was an Aposta. */
const pastBet = (fixture: Fixture, id: string, facts = '') => {
  const folder = join(fixture.data, 'sessions')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, `${id}.md`),
    `---
date: 2026-11-19
owner: bruno
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 1, id: tt9000101}, {position: 5, id: ${BET_FILM}, bet: true}]
${facts}
---
`,
  )
}

describe('groupStats over time', () => {
  test('the Satisfação of each after every Session, as the Regra weighed it then', async () => {
    const fixture = useFixture()
    const first = await told(fixture, ['bruno=2', 'iara=5'])
    const second = await told(fixture, ['bruno=5', 'iara=3'])

    const stats = await fixture.ok(
      groupStats({ people: ['bruno', 'iara'] }),
      undefined,
      AS_BRUNO,
    )

    expect(
      stats.satisfaction.map(({ session, people, disagreement }) => ({
        session,
        people,
        disagreement,
      })),
    ).toEqual([first, second])
    expect(first.disagreement).not.toBe(second.disagreement)
  })

  test('the Aposta hit rate of each, by the Histórico de apostas', async () => {
    const fixture = useFixture()
    pastBet(
      fixture,
      'said-no',
      `votes: [{person: bruno, film: ${BET_FILM}, vote: 'no', date: 2026-11-19}]`,
    )
    pastBet(
      fixture,
      'liked-it',
      `chosen: ${BET_FILM}
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: bruno, kind: report, reaction: liked}, {person: iara, kind: report, reaction: liked}]`,
    )
    pastBet(fixture, 'seen-swap')
    pastBet(fixture, 'owner-swap')
    const answer = (id: string, marks: string) =>
      fixture.ok(
        answerBillboard({
          session: id,
          text: `#cartaz ${id} v1\n5 ${BET_FILM} · ${marks}`,
        }),
        undefined,
        AS_BRUNO,
      )
    // The Trocar a Já vi marked is not a failure; the Dono's own is.
    await answer('seen-swap', 'já vi: bruno · trocar: já vi')
    await answer('owner-swap', 'trocar')
    await fixture.ok(rebuild)

    const stats = await fixture.ok(
      groupStats({ people: ['iara', 'bruno'] }),
      undefined,
      AS_BRUNO,
    )

    expect(stats.bets).toEqual([
      { person: 'iara', successes: 1, failures: 0, rate: 1 },
      { person: 'bruno', successes: 1, failures: 2, rate: 0.3333 },
    ])
  })

  test('the Compatibilidade of each pair, as on the Pessoa’s page', async () => {
    const fixture = useFixture()
    const weights = weightsWith(
      fixture,
      'min_shared = 10\nfilms = 3',
      'min_shared = 2\nfilms = 3',
    )

    const stats = await fixture.ok(
      groupStats({ people: ['bruno', 'iara', 'quim'] }),
      weights,
      AS_BRUNO,
    )
    const ofBruno = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
      weights,
    )

    const iara = ofBruno.others.find((o) => o.person === 'iara')!
    const quim = ofBruno.others.find((o) => o.person === 'quim')!
    expect(stats.compatibility).toEqual(
      expect.arrayContaining([
        { people: ['bruno', 'iara'], shared: 2, agreement: iara.agreement },
        { people: ['bruno', 'quim'], shared: 4, agreement: quim.agreement },
      ]),
    )
    expect(iara.agreement).toBeCloseTo(0.61)
    expect(
      stats.compatibility.every(({ shared }) => shared >= ofBruno.minShared),
    ).toBe(true)
  })
})

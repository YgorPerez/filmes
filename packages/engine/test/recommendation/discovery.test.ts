// The slider Conhecido do gosto ↔ Descoberta (#488): the share of the
// list that goes to Apostas, from the bottom. The default step is today's
// one Aposta at `[bet] position`. As in `bet.test.ts`, only Bruno has taste
// neighbours, once `[taste_neighbors]` is lowered; with `max_facts` raised
// and their 5 in more films he has no Fact on, more films may be bets.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  panelSliders,
  recommendSession,
  type Recommendation,
  type RecommendRequest,
  type SessionRecommendation,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, weightsWith } from './support.ts'

const NEIGHBOURS = ['k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5'] as const

/** Bruno's neighbours on; `wide` has them give 5 to three more films no
 * Presente has a Fact on, so up to four may be bets. */
const betVars = (fixture: Fixture, wide = false): Vars => {
  if (wide) {
    const db = new DatabaseSync(fixture.database)
    const insert = db.prepare(
      'INSERT OR REPLACE INTO notas_gosto_movielens VALUES (?, ?, 5.0)',
    )
    for (const user of [10, 20, 30])
      for (const film of ['tt9000602', 'tt9000801', 'tt9000901'])
        insert.run(user, film)
    db.close()
  }
  return weightsWith(fixture, ...NEIGHBOURS)
}

const bruno = (
  fixture: Fixture,
  vars: Vars,
  request: Partial<RecommendRequest> = {},
) =>
  engineRecommendation(
    fixture,
    { attendees: ['bruno'], seed: '2026-11-20-bruno', ...request },
    vars,
  )

const bets = (out: Recommendation) =>
  out.films.filter((f) => f.bet).map((f) => f.position)

describe('the slider Conhecido do gosto ↔ Descoberta', () => {
  test('panelSliders gives its shares', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'discovery')).toEqual({
      name: 'discovery',
      label: 'Conhecido do gosto ↔ Descoberta',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'só o conhecido', value: 0 },
        { step: 2, label: '10% de apostas', value: 0.1 },
        { step: 3, label: '20% de apostas', value: 0.2 },
        { step: 4, label: '40% de apostas', value: 0.4 },
        { step: 5, label: '60% de apostas', value: 0.6 },
      ],
    })
  })

  test('the default step is today’s one Aposta at its place', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const plain = await bruno(fixture, vars, { count: 10 })

    expect(
      await bruno(fixture, vars, { count: 10, panel: { discovery: 3 } }),
    ).toEqual(plain)
    expect(bets(plain)).toEqual([5])
  })

  test('step 1 has no Aposta', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture)
    const out = await bruno(fixture, vars, { panel: { discovery: 1 } })

    expect(bets(out)).toEqual([])
    expect(out.films).toHaveLength(5)
  })

  test('step 5 on 5 films puts 3 different Apostas at the bottom', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const out = await bruno(fixture, vars, { panel: { discovery: 5 } })

    expect(bets(out)).toEqual([3, 4, 5])
    const ids = out.films.filter((f) => f.bet).map((f) => f.id)
    expect(new Set(ids).size).toBe(3)
    // The Regra's first two are the same as without the Apostas.
    const known = await bruno(fixture, vars, { panel: { discovery: 1 } })
    expect(out.films.slice(0, 2).map((f) => f.id)).toEqual(
      known.films.slice(0, 2).map((f) => f.id),
    )
  })

  test('with fewer films that may be bets, the Regra fills the rest', async () => {
    const fixture = useFixture()
    const out = await bruno(fixture, betVars(fixture), {
      panel: { discovery: 5 },
    })

    expect(bets(out)).toEqual([3])
    expect(out.films).toHaveLength(5)
  })

  test('the Session keeps every Aposta, and a refazer keeps them', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const ask = async (request: object) =>
      JSON.parse(
        JSON.stringify(
          await fixture.ok(
            recommendSession({ attendees: ['bruno'], ...request }),
            vars,
          ),
        ),
      ) as SessionRecommendation
    const first = await ask({ panel: { discovery: 5 } })
    const [swapped, ...rest] = first.films.map((f) => f.id)
    const next = await ask({
      session: first.session.id,
      keep: rest,
      swap: [swapped ?? ''],
    })

    expect(bets(first)).toEqual([3, 4, 5])
    expect(next.films.filter((f) => f.bet).map((f) => f.id)).toEqual(
      first.films.filter((f) => f.bet).map((f) => f.id),
    )
  })
})

describe('the Histórico de apostas with several Apostas', () => {
  test('a no to the second Aposta of a version counts', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture)
    const seeds = Array.from({ length: 12 }, (_, i) => `next-${i}`)
    const draw = () =>
      Promise.all(
        seeds.map((seed) => bruno(fixture, vars, { seed, panel: {} })),
      )
    const folder = join(fixture.data, 'sessions')
    mkdirSync(folder, { recursive: true })
    for (let i = 1; i <= 20; i++)
      writeFileSync(
        join(folder, `two-bets-${i}.md`),
        `---
date: 2026-11-19
owner: iara
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 4, id: tt9000101, bet: true}, {position: 5, id: tt9000105, bet: true}]
votes: [{person: bruno, film: tt9000105, vote: 'no', date: 2026-11-19}]
---
`,
      )

    expect(
      (await draw()).filter((out) => bets(out).length).length,
    ).toBeLessThan(4)
  })
})

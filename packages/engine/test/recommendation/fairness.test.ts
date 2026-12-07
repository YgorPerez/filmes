// The Painel's Justo com o grupo ↔ Maioria slider (#1007, map #985): a
// multiplier on `[satisfaction] factor`. After a Session that Bruno (the
// Dono) disliked and Quim liked, Bruno is behind; step 1 weighs that as a
// factor twice as big, step 5 not at all, as if the factor were 0.

import { describe, expect, test } from 'vite-plus/test'
import {
  panelSliders,
  recordFeedback,
  recommendSession,
  type RecommendRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles, weightsWith } from './support.ts'

const ask = (fixture: Fixture, request: Partial<RecommendRequest>, vars = {}) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono', 'quim'], count: 50, ...request },
    vars,
  )

const factor = (fixture: Fixture, value: number) =>
  weightsWith(fixture, 'factor = 0.25\n', `factor = ${value}\n`)

/** A fixture where Bruno is behind Quim in the Satisfação. */
const behind = async (fixture: Fixture): Promise<Fixture> => {
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'quim'], count: 5 }),
  )
  await fixture.ok(
    recordFeedback({
      session: opened.session.id,
      film: 'Pequenos Milagres',
      ratings: ['dono=1', 'quim=5'],
    }),
  )
  return fixture
}

describe('the slider Justo com o grupo ↔ Maioria', () => {
  test('has 5 steps from the Satisfação ×2 to nothing', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'fairness')).toEqual({
      name: 'fairness',
      label: 'Justo com o grupo ↔ Maioria',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem justo', value: 2 },
        { step: 2, label: 'mais justo', value: 1.5 },
        { step: 3, label: 'equilibrado', value: 1 },
        { step: 4, label: 'mais a maioria', value: 0.5 },
        { step: 5, label: 'a maioria', value: 0 },
      ],
    })
  })

  test('each step orders as the factor times its number', async () => {
    const fixture = await behind(useFixture())
    const plain = await ask(fixture, {})

    expect(plain.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
    expect(await ask(fixture, { panel: { fairness: 3 } })).toEqual(plain)
    const fair = titles(await ask(fixture, { panel: { fairness: 1 } }))
    const most = titles(await ask(fixture, { panel: { fairness: 5 } }))
    expect(fair).toEqual(titles(await ask(fixture, {}, factor(fixture, 0.5))))
    expect(most).toEqual(titles(await ask(fixture, {}, factor(fixture, 0))))
    expect(fair).not.toEqual(most)
  })

  test('at Maioria nobody gets the satisfaction line', async () => {
    const fixture = await behind(useFixture())
    // Without the IMDb bonus the order is the utility's, which the
    // satisfaction moves (whole-output.test.ts).
    const noImdbBonus = weightsWith(
      fixture,
      '\nweight = 0.3\n\n[no_sad]',
      '\nweight = 0.0\n\n[no_sad]',
    )
    const named = async (step: 3 | 5) =>
      (
        await ask(fixture, { panel: { fairness: step } }, noImdbBonus)
      ).films.some((f) => f.filmLines.some((l) => l.person === 'bruno'))

    expect(await named(3)).toBe(true)
    expect(await named(5)).toBe(false)
  })

  test('outside the default Regra the slider changes nothing', async () => {
    const fixture = await behind(useFixture())

    expect(
      titles(await ask(fixture, { rule: 'average', panel: { fairness: 1 } })),
    ).toEqual(titles(await ask(fixture, { rule: 'average' })))
  })
})

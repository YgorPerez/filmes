// The slider Parecidos entre si ↔ Variados (#491): the λ of the
// Diversidade (MMR, #177), 1.0 at the default step (off, as `[diversity]
// lambda`), down to 0.8. It only reorders; `diversity.test.ts` explains the
// fixture's numbers: in Bruno's first 7, Sal e Ferrugem is a Helena Prado
// film like As Horas Lentas (Parecença 0.5); the others are by other
// directors (0).

import { describe, expect, test } from 'vite-plus/test'
import {
  panelSliders,
  recommendSession,
  type RecommendRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles } from './support.ts'

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 7, ...request })

const BY_RULE = [
  'As Horas Lentas',
  'Noite de Estreia',
  'A Volta do Mar',
  'A Casa das Marés',
  'Vento Norte',
  'Sal e Ferrugem',
  'Maré Cheia',
]

describe('the slider Parecidos entre si ↔ Variados', () => {
  test('panelSliders gives its steps with the λ of each', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'variety')).toEqual({
      name: 'variety',
      label: 'Parecidos entre si ↔ Variados',
      defaultStep: 1,
      steps: [
        { step: 1, label: 'tanto faz', value: 1 },
        { step: 2, label: 'um pouco variados', value: 0.95 },
        { step: 3, label: 'variados', value: 0.9 },
        { step: 4, label: 'bem variados', value: 0.85 },
        { step: 5, label: 'o mais variado possível', value: 0.8 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { variety: 1 } })).toEqual(
      await ask(fixture, {}),
    )
    expect(titles(await ask(fixture, {}))).toEqual(BY_RULE)
  })

  test('step 5 moves the film like the one above it down', async () => {
    const fixture = useFixture()
    const out = await ask(fixture, { panel: { variety: 5 } })

    // λ 0.8, as in diversity.test.ts: Sal e Ferrugem loses the sixth place
    // to Maré Cheia and the seventh to Fronteira II, out of the seven.
    expect(titles(out)).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
      'A Volta do Mar',
      'A Casa das Marés',
      'Vento Norte',
      'Maré Cheia',
      'Fronteira II',
    ])
    // The same films, the utility still the Regra's.
    expect(out.films[1]?.utility).toEqual({ bruno: 0.8221 })
  })

  test('the step is kept in the Session version and a refazer inherits it', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        count: 7,
        panel: { variety: 5 },
      }),
    )
    const redone = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        session: opened.session.id,
        keep: ['tt9000104'],
      }),
    )

    expect(opened.panel).toEqual({ variety: 5 })
    expect(redone.panel).toEqual({ variety: 5 })
    // As in diversity.test.ts with λ 0.8: Sal e Ferrugem, a Helena film
    // like the kept one, falls out of the seven.
    expect(titles(redone)).toEqual([
      'As Horas Lentas',
      'Luz de Inverno',
      'Silêncio no Lago',
      'Segunda Chamada',
      'Porto Seguro',
      'Voo Noturno',
      'Outro Dia Qualquer',
    ])
  })
})

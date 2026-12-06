// The Painel's Leve ↔ Pesado slider (#484): the bonus of the Clima leve or
// sombrio, times the step's number. In the fixture, Dia de Feira and Outro
// Dia Qualquer tie on the Dono's taste, and only Dia de Feira is leve
// ("feel-good" by 14 users); the six films of `tests/fixture/model_tags`
// have Noite Escura, the only sombrio one (dark 0.75 as a Tag do modelo).

import { describe, expect, test } from 'vite-plus/test'
import { panelSliders, type RecommendRequest } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { addModelTags, engineRecommendation, film, titles } from './support.ts'

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 50, ...request })

const leveLines = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  ask(fixture, request).then((out) =>
    film(out, 'Dia de Feira').filmLines.filter((l) =>
      l.text.startsWith('Clima leve'),
    ),
  )

describe('the slider Leve ↔ Pesado', () => {
  test('has 5 steps from the leve bonus ×2 to the sombrio ×2', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'tone')).toEqual({
      name: 'tone',
      label: 'Leve ↔ Pesado',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem leve', value: 2 },
        { step: 2, label: 'mais leve', value: 1 },
        { step: 3, label: 'tanto faz', value: 0 },
        { step: 4, label: 'mais pesado', value: -1 },
        { step: 5, label: 'bem pesado', value: -2 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { tone: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('step 1 puts the leve film above the one tied with it, with the Clima line', async () => {
    const fixture = useFixture()
    const plain = titles(await ask(fixture, {}))
    const out = await ask(fixture, { panel: { tone: 1 } })

    expect(plain.indexOf('Outro Dia Qualquer')).toBeLessThan(
      plain.indexOf('Dia de Feira'),
    )
    expect(titles(out).indexOf('Dia de Feira')).toBeLessThan(
      titles(out).indexOf('Outro Dia Qualquer'),
    )
    expect([...titles(out)].sort()).toEqual([...plain].sort())
    // The [mood] weight, 0.3, for a strong tag, twice.
    expect(film(out, 'Dia de Feira').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'Clima leve: 14 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        contribution: 0.6,
      }),
    )
  })

  test('step 5 puts the sombrio film above the ones tied with it', async () => {
    const fixture = useFixture()
    await addModelTags(fixture)
    const request = { attendees: ['teo'], since: 2026, count: 10 }
    const plain = titles(await engineRecommendation(fixture, request))
    const heavy = titles(
      await engineRecommendation(fixture, { ...request, panel: { tone: 5 } }),
    )

    expect(plain.indexOf('Noite Escura')).toBeGreaterThan(0)
    expect(heavy[0]).toBe('Noite Escura')
    expect([...heavy].sort()).toEqual([...plain].sort())
  })

  test('step 2 with the leve chip ranks as the chip alone', async () => {
    const fixture = useFixture()
    const chip = await ask(fixture, { moods: ['leve'] })
    const both = await ask(fixture, { moods: ['leve'], panel: { tone: 2 } })

    expect(titles(both)).toEqual(titles(chip))
    expect(film(both, 'Dia de Feira').filmLines).toEqual(
      film(chip, 'Dia de Feira').filmLines,
    )
  })

  test('with the chip of the same end, the larger bonus counts, not the sum', async () => {
    const fixture = useFixture()

    expect(
      await leveLines(fixture, { moods: ['leve'], panel: { tone: 1 } }),
    ).toMatchObject([{ contribution: 0.6 }])
    expect(
      await leveLines(fixture, { moods: ['leve'], panel: { tone: 4 } }),
    ).toMatchObject([{ contribution: 0.3 }])
  })
})

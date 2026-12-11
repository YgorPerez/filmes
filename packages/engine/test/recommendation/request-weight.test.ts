// The Painel's Pedido ↔ Gosto slider (#490): a multiplier on every request
// bonus (the Climas asked, the tags asked and the other sliders' lines),
// never on the film's own (IMDb rating, awards, curated lists, critics,
// group or alone). With the Clima leve asked, the Dono's Pipa no Céu holds
// it weakly (0.09 over a utility of 0.56) and Vento Norte (0.71) does not;
// Dia de Feira holds it strongly (0.3). From the default step up, a film the
// Clima backs comes before every film it does not (#937); on the taste
// side, the bonus only pulls, and utility puts A Volta do Mar (0.68) above
// Dia de Feira (0.56).

import { describe, expect, test } from 'vite-plus/test'
import { panelSliders, type RecommendRequest } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 50,
    moods: ['leve'],
    ...request,
  })

const above = (order: string[], a: string, b: string): boolean =>
  order.indexOf(a) < order.indexOf(b)

/** Each film line that is not a request bonus, as "title · text ·
 * contribution", sorted. */
const ownLines = (out: Awaited<ReturnType<typeof ask>>): string[] =>
  out.films
    .flatMap((f) =>
      f.filmLines
        .filter(
          (l) => !l.text.startsWith('Clima') && !l.text.includes('pedido'),
        )
        .map((l) => `${f.title} · ${l.text} · ${l.contribution}`),
    )
    .sort((a, b) => a.localeCompare(b))

describe('the slider Pedido ↔ Gosto', () => {
  test('has 5 steps from the request ×2 to ×0.25', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'request')).toEqual({
      name: 'request',
      label: 'Pedido ↔ Gosto',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'mais o pedido', value: 2 },
        { step: 2, label: 'pedido', value: 1.5 },
        { step: 3, label: 'equilibrado', value: 1 },
        { step: 4, label: 'gosto', value: 0.5 },
        { step: 5, label: 'mais o gosto', value: 0.25 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { request: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('step 1 puts a film of the Clima above one of higher utility', async () => {
    const fixture = useFixture()
    const plain = await ask(fixture, { panel: { request: 4 } })
    const out = await ask(fixture, { panel: { request: 1 } })

    expect(above(titles(plain), 'Vento Norte', 'Pipa no Céu')).toBe(true)
    expect(above(titles(out), 'Pipa no Céu', 'Vento Norte')).toBe(true)
    expect(film(out, 'Pipa no Céu').filmLines).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/^Clima leve/),
        contribution: 0.18,
      }),
    )
    expect(titles(out).sort()).toEqual(titles(plain).sort())
  })

  test('step 5 leaves the utility order', async () => {
    const fixture = useFixture()
    const plain = await ask(fixture, {})
    const out = await ask(fixture, { panel: { request: 5 } })

    expect(above(titles(plain), 'Dia de Feira', 'A Volta do Mar')).toBe(true)
    expect(above(titles(out), 'A Volta do Mar', 'Dia de Feira')).toBe(true)
    expect(film(out, 'Dia de Feira').filmLines).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/^Clima leve/),
        contribution: 0.075,
      }),
    )
  })

  test("the other sliders' lines are request bonuses too", async () => {
    const fixture = useFixture()
    const out = await ask(fixture, { panel: { request: 1, era: 1 } })

    expect(film(out, 'Maré Baixa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 2015, pedido novo',
        contribution: 0.4,
      }),
    )
  })

  test("the film's own bonuses are the same at every step", async () => {
    const fixture = useFixture()
    const plain = ownLines(await ask(fixture, {}))

    expect(plain).toContain('As Horas Lentas · nota 7,4 no IMDb · 0.04')
    expect(plain.some((line) => line.includes(' · para ver '))).toBe(true)
    for (const step of [1, 2, 4, 5] as const)
      expect(
        ownLines(await ask(fixture, { panel: { request: step } })),
      ).toEqual(plain)
  })
})

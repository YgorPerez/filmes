// Diversidade [diversity] (#177): MMR in the final order. Each next place
// goes to the film with the best `λ·score − (1−λ)·Parecença to the films
// already above it`, with the Parecença of `--parecido` measured from the
// film above.
//
// In the fixture, Bruno's first 7 by the Regra are As Horas Lentas (Helena
// Prado, 0.9077), Noite de Estreia (Otávio Lins, 0.8221), A Volta do Mar
// (Rui Tavares, 0.729), A Casa das Marés (0.6933), Vento Norte (Marta
// Quintal, 0.6849), Sal e Ferrugem (Helena, 0.6738: no IMDb genre in common
// with his Helena dramas, so her link is weak, #535) and Maré Cheia
// (0.6419), with the Decaimento of his Notas (#173) and the diminishing
// return of the Evidence (#997). The tests ask for 7, so a Helena film is in
// reach of MMR.
// These films have no MovieLens data, so the Parecença from a Helena film
// is the director (1) and the IMDb genres (Jaccard), weight 0.1 each: 0.5
// to Sal e Ferrugem (no genre in common), 2/3 to Cidade de Vidro (Drama of
// two genres and one); 0 to the other directors' films.

import { describe, expect, test } from 'vite-plus/test'
import {
  recommendSession,
  recordFeedback,
  type Recommendation,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles, weightsWith } from './support.ts'

/** The weights with MMR on (λ 0.8; `config/weights.toml` keeps it off
 * until the real evaluation), and each pair of `more`. */
const diverse = (
  fixture: Fixture,
  more: ReadonlyArray<readonly [string, string]> = [],
): Vars => weightsWith(fixture, 'lambda = 1.0', 'lambda = 0.8', more)

// Cidade de Vidro, which Bruno has seen, is out of them since the Já
// visto weighs 3 (#440).
const BY_RULE = [
  'As Horas Lentas',
  'Noite de Estreia',
  'A Volta do Mar',
  'A Casa das Marés',
  'Vento Norte',
  'Sal e Ferrugem',
  'Maré Cheia',
]

const SEVEN = { attendees: ['dono'], count: 7 }

describe('diversity in the final order', () => {
  test('a film like the one above it gives way to a film by another director', async () => {
    const fixture = useFixture()
    const out = await engineRecommendation(fixture, SEVEN, diverse(fixture))

    // λ 0.8. Sal e Ferrugem, a Helena film like As Horas Lentas (Parecença
    // 0.5), loses 0.2 × 0.5: the sixth place goes to Maré Cheia and the
    // seventh to Fronteira II, and it falls out of the seven.
    expect(titles(out)).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
      'A Volta do Mar',
      'A Casa das Marés',
      'Vento Norte',
      'Maré Cheia',
      'Fronteira II',
    ])
    // Positions follow the new order; the utility stays the Regra's.
    expect(out.films.map((f) => f.position)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(out.films[1]?.utility).toEqual({ bruno: 0.8221 })
  })

  test('with λ 1 the order is the Regra de escolha alone', async () => {
    const fixture = useFixture()
    const out = await engineRecommendation(fixture, SEVEN)

    expect(titles(out)).toEqual(BY_RULE)
  })

  test('only the first places are chosen by MMR', async () => {
    const fixture = useFixture()
    const out = await engineRecommendation(
      fixture,
      SEVEN,
      diverse(fixture, [['depth = 10', 'depth = 6']]),
    )

    // Maré Cheia takes the sixth place; the seventh follows the Regra.
    expect(titles(out)).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
      'A Volta do Mar',
      'A Casa das Marés',
      'Vento Norte',
      'Maré Cheia',
      'Sal e Ferrugem',
    ])
  })
})

describe('diversity in the final order', () => {
  test('MMR chooses only among the first films of the order', async () => {
    const fixture = useFixture()
    const out = await engineRecommendation(
      fixture,
      SEVEN,
      diverse(fixture, [['pool = 30', 'pool = 2']]),
    )

    // Only As Horas Lentas and Noite de Estreia compete: nothing moves.
    expect(titles(out)).toEqual(BY_RULE)
  })

  test('a kept film counts as already chosen', async () => {
    const fixture = useFixture()
    const vars = diverse(fixture)
    const opened = await fixture.ok(recommendSession(SEVEN), vars)
    const redone = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        session: opened.session.id,
        keep: ['tt9000104'],
      }),
      vars,
    )

    // The other six were swapped and stay out of the Session. The best
    // free film by the Regra, Sal e Ferrugem (0.6738), is a Helena film
    // like the kept one: 0.2 × 0.5 less puts it out of the seven.
    expect(titles(redone)).toEqual([
      'As Horas Lentas',
      'Luz de Inverno',
      'Silêncio no Lago',
      'Segunda Chamada',
      'Porto Seguro',
      'Voo Noturno',
      'Outro Dia Qualquer',
    ])
    expect(redone.kept).toEqual(['tt9000104'])
  })
})

describe('diversity in the final order', () => {
  test('a film MMR moves up gets no satisfaction line', async () => {
    const fixture = useFixture()
    // As in satisfaction.test.ts: Bruno is behind in satisfaction after a
    // Session with Quim that only Quim liked; the IMDb bonus is off there.
    const noImdbBonus: ReadonlyArray<readonly [string, string]> = [
      ['\nweight = 0.3\n\n[no_sad]', '\nweight = 0.0\n\n[no_sad]'],
    ]
    const off = weightsWith(
      fixture,
      'lambda = 1.0',
      'lambda = 1.0',
      noImdbBonus,
    )
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'quim'], count: 50 }),
      off,
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: 'Pequenos Milagres',
        ratings: ['dono=1', 'quim=5'],
      }),
    )
    const request = { attendees: ['dono', 'quim'], count: 50 }
    const withSatisfaction = (out: Recommendation) =>
      out.films
        .filter((f) => f.filmLines.some((l) => l.person === 'bruno'))
        .map((f) => f.id)
        .sort()

    const plain = await engineRecommendation(fixture, request, off)
    const diversified = await engineRecommendation(
      fixture,
      request,
      diverse(fixture, noImdbBonus),
    )

    // The same 50 films, in another order: MMR only moves the first 30.
    expect(titles(diversified)).not.toEqual(titles(plain))
    expect(titles(diversified).sort()).toEqual(titles(plain).sort())
    // The satisfaction line says weighing the satisfaction moved the film up
    // in the Regra's order, whatever MMR did after.
    expect(withSatisfaction(plain).length).toBeGreaterThan(0)
    expect(withSatisfaction(diversified)).toEqual(withSatisfaction(plain))
  })
})

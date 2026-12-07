// The Climas steer the top and the refills, and an Indicação no asked
// Clima backs is flagged (#937, map #919). In the fixture, Bruno's taste
// puts As Horas Lentas, Noite de Estreia and A Volta do Mar (dramas with
// no Clima tag) among his first five; the films 1101 to 1110 carry the
// leve and pra rir tags and genres (see the fixture's LEIAME), and Porão
// Escuro (1801) is terror.

import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  nominateFilm,
  recommendSession,
  type SessionRecommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const OWNER = { owner: 'bruno' }
const MOODS = ['leve', 'pra rir']

const backed = (film: SessionRecommendation['films'][number]) =>
  film.filmLines.some((line) => line.text.startsWith('Clima '))

const open = (
  fixture: Fixture,
  attendees: string[],
  more: { panel?: Record<string, number> } = {},
) =>
  fixture.ok(
    recommendSession({ attendees, count: 5, moods: MOODS, ...more }),
    undefined,
    OWNER,
  )

describe('the Climas steer the order', () => {
  test('a film no asked Clima backs does not lead while backed films remain', async () => {
    const out = await open(useFixture(), ['bruno'])

    expect(out.films.map((f) => [f.title, backed(f)])).toEqual([
      ['Dia de Feira', true],
      ['Quermesse', true],
      ['Tarde de Domingo', true],
      ['Bolo de Fubá', true],
      ['Carnaval de Rua', true],
    ])
  })

  test('the refill after a Trocar comes from a backed film', async () => {
    const fixture = useFixture()
    const opened = await open(fixture, ['bruno'])

    const redone = await fixture.ok(
      recommendSession({
        session: opened.session.id,
        attendees: ['bruno'],
        moods: MOODS,
        keep: opened.films.slice(1).map((f) => f.id),
        swap: [opened.films[0]!.id],
      }),
      undefined,
      OWNER,
    )

    const refill = redone.films.filter((f) => f.new)
    expect(refill.map((f) => f.title)).toEqual(['Piquenique'])
    expect(refill.every(backed)).toBe(true)
  })

  test('on the taste side of Pedido ↔ Gosto the Climas only pull', async () => {
    const out = await open(useFixture(), ['bruno'], { panel: { request: 5 } })

    expect(out.films.some((f) => !backed(f))).toBe(true)
  })
})

describe('an Indicação off the Climas', () => {
  test('enters with "não é leve" on its line and in the warnings', async () => {
    const fixture = useFixture()
    const opened = await open(fixture, ['bruno', 'iara'])

    const redone = await fixture.ok(
      nominateFilm({
        session: opened.session.id,
        person: 'iara',
        film: 'tt9001801',
      }),
      undefined,
      OWNER,
    )

    const entered = redone.films.find((f) => f.id === 'tt9001801')
    expect(entered).toMatchObject({ position: 6, nominatedBy: ['iara'] })
    expect(entered?.filmLines).toContainEqual(
      expect.objectContaining({
        text: 'indicado por Iara, mas não é leve nem pra rir',
      }),
    )
    expect(redone.warnings).toContain(
      'Porão Escuro não é leve nem pra rir: entrou pela Indicação de Iara.',
    )
    const billboard = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )
    expect(billboard.films.find((f) => f.id === 'tt9001801')).toMatchObject({
      nomination: 'indicado por Iara, mas não é leve nem pra rir',
    })
  })

  test('a nominated film a Clima backs keeps the plain line', async () => {
    const fixture = useFixture()
    const opened = await open(fixture, ['bruno', 'iara'])

    const redone = await fixture.ok(
      nominateFilm({
        session: opened.session.id,
        person: 'iara',
        film: 'tt9001104',
      }),
      undefined,
      OWNER,
    )

    expect(
      redone.films.find((f) => f.id === 'tt9001104')?.filmLines,
    ).toContainEqual(expect.objectContaining({ text: 'indicado por Iara' }))
    expect(redone.warnings.some((w) => w.includes('Indicação'))).toBe(false)
  })
})

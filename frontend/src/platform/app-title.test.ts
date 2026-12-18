import { expect, test } from 'vite-plus/test'
import { childBirthYearSet } from '@filmes/engine'
import {
  breakdownLines,
  type TitleActionDone,
  type TitlePage,
} from '@filmes/finder/title-page'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { weightsWith } from '../../../packages/engine/test/recommendation/support.ts'
import { pairedDevice } from '../../test/finder'
import { titlePage } from './title-page'

// The title page on the phone and the TV (#2153): `titulo` answers the
// view model the web's `/filme` reads, and `acao` runs the page's actions
// for the profile.

const PEQUENOS_MILAGRES = 'tt9000601'
const FICHA_COMPLETA = 'tt9055801'

/** The fixture with ten taste neighbours, where Iara has a Nota prevista
 * of 6,9 for Pequenos Milagres, from 5 of her 6 neighbours. */
function useNeighbours() {
  const fixture = useFixture()
  const vars = weightsWith(
    fixture,
    'k = 50\nmin_shared = 10',
    'k = 10\nmin_shared = 1',
  )
  return { ...fixture, vars: { ...fixture.vars, ...vars } }
}

test('the app reads the title page the web builds, with her explained Nota prevista', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useNeighbours())
  const response = await api('titulo', deviceToken, {
    person: 'iara',
    film: PEQUENOS_MILAGRES,
  })
  expect(response.status).toBe(200)
  const page = (await response.json()) as TitlePage
  expect(page).toEqual(
    await titlePage(engine, PEQUENOS_MILAGRES, 'iara', { log: () => {} }),
  )
  expect(page.you?.predicted).toMatchObject({
    value: 6.87,
    caption:
      'Nota prevista para você: 6,9, com 42% de confiança, pela nota de 5 pessoas de gosto parecido',
  })
  expect(breakdownLines(page.you!.breakdown!)[0]).toBe(
    '5 de 6 pessoas de gosto parecido deram nota a este filme.',
  )
})

test('the title page says the Ficha, the cast, the rating and the related films', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const read = async (film: string) =>
    (await (
      await api('titulo', deviceToken, { person: 'bruno', film })
    ).json()) as TitlePage
  const ficha = await read(FICHA_COMPLETA)
  // ClassInd 14 (tests/fixture/LEIAME.md).
  expect(ficha.about.ageRating).toBe('14 anos')
  expect(ficha.about.ficha).toContainEqual({
    label: 'Direção',
    value: 'Irene Faria',
  })
  expect(ficha.about.cast?.map((member) => member.name)).toContain(
    'Zeca Prates',
  )
  // Only the FSK's 6, on ClassInd's scale (#1222): another country's, in words.
  expect((await read('tt9000103')).about.ageRating).toBe('10 (Alemanha)')
  // Fronteira II's series, as cards with Bruno's 5 of 5 on Fronteira.
  expect((await read('tt9001903')).about.related).toEqual([
    {
      heading: 'Série: Trilogia da Fronteira',
      films: [expect.objectContaining({ id: 'tt9000401', seen: 10 })],
    },
  ])
})

test('the title page is only for a profile of the Casa, and a child sees only what her age allows', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const status = async (person: string, film: string) =>
    (await api('titulo', deviceToken, { person, film })).status
  expect(await status('ana', FICHA_COMPLETA)).toBe(400)
  expect(await status('bruno', 'not-a-film')).toBe(400)
  // Teo, 12 on the fixture's day: Fronteira is R.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  expect(await status('teo', 'tt9000401')).toBe(404)
  const hidden = await api('titulo', deviceToken, {
    person: 'teo',
    film: 'tt9000401',
  })
  expect(await hidden.json()).toEqual({ error: 'not_found' })
  expect(await status('teo', 'tt9000104')).toBe(200)
})

test('Quero ver and Nunca mais from the app, and back, answer with the page again', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const act = async (acao: string, extra: object = {}) => {
    const response = await api('acao', deviceToken, {
      person: 'bruno',
      film: FICHA_COMPLETA,
      acao,
      ...extra,
    })
    expect(response.status).toBe(200)
    return (await response.json()) as TitleActionDone
  }
  const wanted = await act('quero-ver')
  expect(wanted.notice).toBe('Na sua lista para ver.')
  expect(wanted.page.you?.actions).toContainEqual({ kind: 'unwant' })
  const unwanted = await act('tirar-da-lista')
  expect(unwanted.page.you?.actions).toContainEqual({ kind: 'want' })
  const vetoed = await act('vetar')
  const veto = vetoed.page.you?.actions.find((a) => a.kind === 'unveto')
  expect(veto).toMatchObject({ text: 'nunca mais' })
  const back = await act('remover-veto', {
    id: veto?.kind === 'unveto' ? veto.id : '',
  })
  expect(back.notice).toBe('Veto tirado.')
  expect(back.page.you?.actions).toContainEqual({ kind: 'veto' })
  const refused = await api('acao', deviceToken, {
    person: 'bruno',
    film: FICHA_COMPLETA,
    acao: 'nota',
  })
  expect(refused.status).toBe(400)
})

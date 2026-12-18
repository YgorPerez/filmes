import { expect, test } from 'vite-plus/test'
import { childBirthYearSet } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice } from '../../test/finder'
import { titlePage } from './title-page'

// The title page's view model (#2153, ADR 0017): the phone and the TV read
// through the paired device's API what the web's `/filme` reads.

const FAROL = 'tt9000101'

test('Finder title page: a member reads the page the web reads; a stranger or a title out of the Catálogo does not', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const read = (body: object) => api('titulo', deviceToken, body)
  const reply = await read({ person: 'iara', film: FAROL })
  expect(reply.status).toBe(200)
  const page = (await reply.json()) as Record<string, unknown>
  expect(page).toMatchObject({
    card: { id: FAROL, title: 'O Farol de Areia', year: 2012 },
    facts: expect.stringContaining('2012 · 1h52'),
    you: { why: { title: expect.any(String) } },
  })
  expect(page).toEqual(await titlePage(engine, FAROL, 'iara'))
  expect((await read({ person: 'vera', film: FAROL })).status).toBe(400)
  expect((await read({ person: 'iara', film: 'tt0000000' })).status).toBe(404)
  expect((await read({ person: 'iara' })).status).toBe(400)
})

test('Finder title page: a visitor reads the Catálogo part alone', async () => {
  const { engine } = await pairedDevice(useFixture())
  const page = await titlePage(engine, FAROL, null)
  expect(page).toMatchObject({ card: { id: FAROL } })
  expect(page).not.toHaveProperty('you')
  expect(page).not.toHaveProperty('friends')
})

test('Finder title page: a child opens only a title her age allows', async () => {
  const { engine, api, deviceToken } = await pairedDevice(useFixture())
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const read = (film: string) =>
    api('titulo', deviceToken, { person: 'teo', film })
  expect((await read('tt9000401')).status).toBe(404)
  expect((await read('tt9000104')).status).toBe(200)
})

test('Finder title page: a member puts the title on her list, rates it and vetoes it, and reads the page again', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const act = (action: object, person = 'iara') =>
    api('acao', deviceToken, { person, film: FAROL, action })
  const answer = async (action: object) => {
    const reply = await act(action)
    expect(reply.status).toBe(200)
    return (await reply.json()) as {
      message: string
      page: { you: Record<string, unknown> }
    }
  }
  const want = await answer({ action: 'quero-ver' })
  expect(want.message).toBe('Na sua lista para ver.')
  expect(want.page.you.want).toBe('own')
  const unwant = await answer({ action: 'tirar-da-lista' })
  expect(unwant.page.you).not.toHaveProperty('want')
  const rated = await answer({ action: 'nota', rating: '8' })
  expect(rated.message).toBe('Nota salva.')
  expect(rated.page.you).toMatchObject({ rating: { value: 8 }, seen: true })
  const vetoed = await answer({ action: 'vetar' })
  const vetoes = vetoed.page.you.vetoes as { id: string; text: string }[]
  expect(vetoes).toEqual([{ id: expect.any(String), text: 'nunca mais' }])
  const unvetoed = await answer({ action: 'remover-veto', id: vetoes[0]!.id })
  expect(unvetoed.message).toBe('Veto tirado.')
  expect(unvetoed.page.you).not.toHaveProperty('vetoes')
  expect((await act({ action: 'nao-vi' })).status).toBe(400)
  expect((await act({ action: 'nota', rating: '11' })).status).toBe(400)
  expect((await act({ action: 'quero-ver' }, 'vera')).status).toBe(400)
})

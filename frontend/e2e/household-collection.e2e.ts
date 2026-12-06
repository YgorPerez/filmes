// The Coleção da Casa (#656) over the build, on the fixture copy: a Dono
// puts a film the Casa has on disc in the Coleção, and a Session of the
// Casa with Só o que temos has it, with no streaming offer for it. Nova
// Sessão has no Só o que temos control yet (#500), so the Session opens
// through the engine, as the MCP `recommend` does. The two projects run at
// once on the same copy, so each one makes a Casa of its own.

import { join } from 'node:path'
import { recommendSession } from '@filmes/engine'
import type { Page } from '@playwright/test'
import { engineRun, expect, loginAsBruno, notice, snap, test } from './support'

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

const EMPTY = 'A Casa ainda não tem nenhum filme na Coleção.'

/** A new Casa of Bruno's, named `name`; gives its slug. */
async function newCasa(page: Page, name: string) {
  await loginAsBruno(page)
  await page.goto('/casas/nova')
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await page.getByRole('button', { name: 'Criar Casa' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  return decodeURIComponent(
    new URL(page.url()).pathname.split('/').at(-1) ?? '',
  )
}

/** A Session of the Casa with Só o que temos on Netflix, through the
 * engine, as the MCP `recommend` opens it. */
const openWithNetflix = (household: string) =>
  engineRun(
    (engine) =>
      engine.run(
        recommendSession({
          attendees: [],
          household,
          onlyOurs: { services: [8] },
          count: 5,
        }),
        { owner: 'bruno' },
      ),
    {
      FILMES_TMDB_CHAVE: 'e2e',
      FILMES_GRAVACOES: join(
        import.meta.dirname,
        '../../tests/fixture/gravacoes',
      ),
    },
  )

test('a film in the Coleção comes in a Session with Só o que temos', async ({
  page,
}, info) => {
  const slug = await newCasa(page, `Coleção ${info.project.name}`)
  const collection = page.getByRole('region', { name: 'Coleção' })
  await expect(collection).toContainText(EMPTY)
  // Sal e Ferrugem has no streaming offer in Brazil (the TMDB recordings).
  await collection
    .getByRole('searchbox', { name: /Filme/ })
    .fill('Sal e Ferrugem')
  await collection
    .getByRole('button', { name: /Usar Sal e Ferrugem/ })
    .first()
    .click()
  await collection.getByRole('radio', { name: /Em arquivo/ }).check()
  await snap(page, info, 'casa-colecao-form')
  await collection.getByRole('button', { name: 'Pôr na Coleção' }).click()
  await expect(notice(page)).toHaveText('Filme na Coleção.')
  await expect(collection.getByRole('list', { name: 'Coleção' })).toHaveText(
    /Sal e Ferrugem \(2023\)\s*arquivo/,
  )
  await snap(page, info, 'casa-colecao')

  const opened = await openWithNetflix(slug)
  expect(opened.films.map((f) => f.title)).toContain('Sal e Ferrugem')
  await page.goto(`/sessoes/${encodeURIComponent(opened.session.id)}`)
  const card = page.getByRole('article').filter({ hasText: 'Sal e Ferrugem' })
  await expect(card).toContainText('na coleção da Casa')
  await snap(page, info, 'sessao-colecao')
})

test('"Tirar" takes a film out of the Coleção', async ({ page }, info) => {
  const slug = await newCasa(page, `Tirar ${info.project.name}`)
  const collection = page.getByRole('region', { name: 'Coleção' })
  await collection
    .getByRole('searchbox', { name: /Filme/ })
    .fill('Noite de Estreia')
  await collection
    .getByRole('button', { name: /Usar Noite de Estreia/ })
    .first()
    .click()
  await collection.getByRole('button', { name: 'Pôr na Coleção' }).click()
  await expect(notice(page)).toHaveText('Filme na Coleção.')

  await collection
    .getByRole('button', { name: 'Tirar Noite de Estreia da Coleção' })
    .click()
  await expect(notice(page)).toHaveText('Filme fora da Coleção.')
  await expect(collection).toContainText(EMPTY)
  const opened = await openWithNetflix(slug)
  expect(opened.films.map((f) => f.title)).not.toContain('Noite de Estreia')
})

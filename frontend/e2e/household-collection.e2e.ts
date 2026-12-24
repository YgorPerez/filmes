// The Coleção da Casa (#656) over the build, on the fixture copy: a Dono
// puts a film the Casa has on disc in the Coleção, and a Session of the
// Casa with Só o que temos has it, with no streaming offer for it. Nova
// Sessão has no Só o que temos control yet (#500), so the Session opens
// through the engine, as the MCP `recommend` does. The two projects run at
// once on the same copy, so each one makes a Casa of its own.

import { join } from 'node:path'
import { recommendSession } from '@filmes/engine'
import {
  engineRun,
  expect,
  newCasa,
  notice,
  openFilmRow,
  snap,
  test,
  unfold,
} from './support'

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

const EMPTY = 'Os títulos que a Casa tem em disco ou em arquivo.'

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
  await unfold(collection)
  // Sal e Ferrugem has no streaming offer in Brazil (the TMDB recordings).
  await collection
    .getByRole('combobox', { name: 'Título para a Coleção' })
    .fill('Sal e Ferrugem')
  await collection
    .getByRole('option', { name: /^Sal e Ferrugem/ })
    .first()
    .click()
  await collection.getByRole('radio', { name: /Em arquivo/ }).check()
  await snap(page, info, 'casa-colecao-form')
  await collection.getByRole('button', { name: 'Pôr na Coleção' }).click()
  await expect(notice(page)).toHaveText('Título na Coleção.')
  await expect(collection.getByRole('list', { name: 'Coleção' })).toHaveText(
    /Sal e Ferrugem \(2023\)\s*arquivo/,
  )
  await snap(page, info, 'casa-colecao')
  // The page itself shows the poster, which opens the film (#2988).
  await page.reload()
  await expect(
    collection.getByRole('link', { name: 'Sal e Ferrugem (2023)' }),
  ).toHaveAttribute('href', /^\/filme\/tt/)

  const opened = await openWithNetflix(slug)
  // The Cartaz names it by TMDB's pt-BR title (#470).
  expect(opened.films.map((f) => f.title)).toContain('Sal & Ferrugem')
  await page.goto(`/sessoes/${encodeURIComponent(opened.session.id)}`)
  const card = page.getByRole('article').filter({ hasText: 'Sal & Ferrugem' })
  await expect(await openFilmRow(card)).toContainText('na coleção da Casa')
  await snap(page, info, 'sessao-colecao')
})

test('"Tirar" takes a film out of the Coleção', async ({ page }, info) => {
  const slug = await newCasa(page, `Tirar ${info.project.name}`)
  const collection = page.getByRole('region', { name: 'Coleção' })
  await unfold(collection)
  await collection
    .getByRole('combobox', { name: 'Título para a Coleção' })
    .fill('Noite de Estreia')
  await collection
    .getByRole('option', { name: /^Noite de Estreia/ })
    .first()
    .click()
  await collection.getByRole('button', { name: 'Pôr na Coleção' }).click()
  await expect(notice(page)).toHaveText('Título na Coleção.')

  // The row's × asks; its confirmation removes (#1428).
  await collection.locator('summary', { hasText: 'Noite de Estreia' }).click()
  await collection
    .getByRole('button', { name: 'Tirar Noite de Estreia da Coleção' })
    .click()
  await expect(notice(page)).toHaveText('Título fora da Coleção.')
  await page.reload()
  await expect(collection).toContainText(EMPTY)
  const opened = await openWithNetflix(slug)
  expect(opened.films.map((f) => f.title)).not.toContain('Noite de Estreia')
})

test('the keyboard alone picks a film for the Coleção (#924)', async ({
  page,
}, info) => {
  await newCasa(page, `Teclado ${info.project.name}`)
  const collection = page.getByRole('region', { name: 'Coleção' })
  await collection.locator('summary').first().focus()
  await page.keyboard.press('Enter')
  const box = collection.getByRole('combobox', {
    name: 'Título para a Coleção',
  })
  await box.focus()
  await page.keyboard.type('Noite de Estreia')
  await expect(collection.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(box).toHaveAttribute('aria-activedescendant', /.+/)
  // Enter takes the film; it does not send the form.
  await page.keyboard.press('Enter')
  await expect(
    collection.getByRole('button', { name: /^Trocar Noite de Estreia/ }),
  ).toBeVisible()
  await expect(page).not.toHaveURL(/colecao/)
  await collection.getByRole('button', { name: 'Pôr na Coleção' }).focus()
  await page.keyboard.press('Enter')
  await expect(notice(page)).toHaveText('Título na Coleção.')
  await expect(collection.getByRole('list', { name: 'Coleção' })).toContainText(
    'Noite de Estreia',
  )
})

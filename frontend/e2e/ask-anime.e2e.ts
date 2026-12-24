// Asking for an Anime on Pedir filme (#3190). Its own file, for its own
// server: the fixture's anime are under the votes a Candidato needs, so
// these tests make a film of its copy into one.

import { join } from 'node:path'
import { sessionRequestEditDraft } from '@filmes/engine'
import type { Page } from '@playwright/test'
import { makeAnime } from '../../packages/engine/test/make-anime.ts'
import {
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  recommendNew,
  snap,
  test,
  toStep,
} from './support'

test.beforeAll(() =>
  makeAnime({ database: join(engineRoot(), 'filmes.sqlite') }, 'tt9000101'),
)

/** What the open Session on the page asks, of its kind. */
async function kindAsked(page: Page) {
  const id = new URL(page.url()).pathname.split('/').at(-1)!
  const { kind, anime } = await engineRun((engine) =>
    engine.run(sessionRequestEditDraft(id)),
  )
  return { kind, anime }
}

test('an Anime Session has only anime, its Cartaz says it, and Editar o pedido keeps it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  const form = await toStep(page, 'tipo')
  await form
    .getByRole('radiogroup', { name: 'Filme, série ou anime?' })
    .getByRole('radio', { name: 'Anime' })
    .check()
  const which = form.getByRole('radiogroup', {
    name: 'Anime em série ou em filme?',
  })
  const night = page.locator('[data-action-bar] p').last()
  await expect(which.getByRole('radio', { name: 'Série' })).toBeChecked()
  await expect(night).toContainText('anime, série')
  await which.getByRole('radio', { name: 'Filme' }).check()
  await expect(night).toContainText('anime, filme')
  await snap(page, info, 'nova-sessao-anime')
  await recommendNew(page)

  await expect(page).toHaveURL(/\?feito=aberta/u)
  await expect(page.getByText('só anime').first()).toBeVisible()
  await snap(page, info, 'cartaz-anime')
  expect(await kindAsked(page)).toEqual({ kind: undefined, anime: true })

  await page.goto(`${new URL(page.url()).pathname}/pedido`)
  const edit = page.getByRole('form', { name: 'Editar o pedido da Sessão' })
  await reactHydrated(edit)
  await expect(edit.getByText('Anime, filme')).toBeVisible()
  await snap(page, info, 'editar-pedido-anime')
  await edit.getByRole('button', { name: 'Salvar e refazer' }).click()
  await expect(page).toHaveURL(/\?feito=regerada/u)
  expect(await kindAsked(page)).toEqual({ kind: undefined, anime: true })
})

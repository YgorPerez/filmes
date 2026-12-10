// Continuar assistindo (#520) over the build, on the fixture copy: a Dono
// with Vila Serena watched up to T1E2 sees T2E1 next on the home, "Vi"
// advances it, and her page has the same list, with the undo. The two
// projects run at once on the same copy, so each one has its own Dono.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen there.

import type { Page } from '@playwright/test'
import { markEpisodes, personRate } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  notice,
  section,
  snap,
  test,
} from './support'

const VILA = 'tt9050701'

// Meu gosto has the push setting's own status too.
const showNotice = (page: Page) =>
  notice(page).filter({ hasText: 'Vila Serena' })

test('a Dono halfway through a show marks the next episode', async ({
  page,
}, info) => {
  const slug = `serie-${info.project.name}`
  const email = `${slug}@example.org`
  await addOwner(`Serie ${info.project.name}`, email)
  await engineRun((engine) =>
    engine.run(markEpisodes({ person: slug, show: VILA, upTo: 'tt9050712' })),
  )
  // One Nota: a first visit's home is the setup guide alone (#1109).
  await engineRun((engine) =>
    engine.run(
      personRate({ person: slug, ratings: [{ film: 'tt9000101', rating: 8 }] }),
    ),
  )
  await loginAs(page, email)

  const list = section(page, 'Continuar assistindo')
  await expect(list.getByText('T2E1 a seguir')).toBeVisible()
  await expect(list.getByText('Inverno', { exact: true })).toBeVisible()
  await snap(page, info, 'continuar-assistindo-inicio', list)

  await list.getByRole('button', { name: 'Vi T2E1 de Vila Serena' }).click()
  await expect(page).toHaveURL(/resultado=marcado/)
  await expect(showNotice(page)).toContainText(
    'Vila Serena: 1 episódio marcado.',
  )
  await expect(list.getByText('T2E2 a seguir')).toBeVisible()
  await expect(list.getByText('O Farol', { exact: true })).toBeVisible()

  await page.goto('/meu-gosto')
  const mine = section(page, 'Continuar assistindo')
  await expect(mine.getByText('T2E2 a seguir')).toBeVisible()
  await mine.getByText('Marcar episódios').click()
  await mine
    .getByRole('form', { name: 'Marcar episódios de Vila Serena' })
    .getByLabel('Último episódio visto')
    .selectOption({ label: 'T3E1 · Despedida' })
  await mine.getByRole('button', { name: 'Marcar até aqui' }).click()
  await expect(showNotice(page)).toContainText(
    'Vila Serena: 2 episódios marcados.',
  )
  await expect(mine.getByText('Terminou em T3E1')).toBeVisible()
  await snap(page, info, 'continuar-assistindo-pessoa', mine)

  await mine.getByRole('button', { name: /^Desfazer/ }).click()
  await expect(showNotice(page)).toContainText('Vila Serena: desfeito.')
  await expect(mine.getByText('T2E2 a seguir')).toBeVisible()
})

test('a new account that marks an episode keeps Continuar assistindo under the guide (#1128)', async ({
  page,
}, info) => {
  await page.goto('/')
  await loginAs(page, `estreia.${info.project.name}@example.org`)
  await expect(page).toHaveURL(/\/$/)

  await page.goto(`/serie/${VILA}`)
  await page
    .getByRole('button', { name: 'Marcar até T1E1 de Vila Serena' })
    .click()
  await expect(notice(page)).toContainText('Vila Serena: 1 episódio marcado.')

  await page.goto('/')
  // No Nota yet: the guide still leads, with nothing to ask for a film.
  const guide = page.getByRole('region', { name: 'Para começar' })
  await expect(guide).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pedir filme' })).toHaveCount(0)
  const list = section(page, 'Continuar assistindo')
  await expect(list.getByText('T1E2 a seguir')).toBeVisible()
  await snap(page, info, 'continuar-assistindo-primeira-visita')
})

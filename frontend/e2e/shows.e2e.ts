// Continuar assistindo (#520) over the build, on the fixture copy: a Dono
// with Vila Serena watched up to T1E2 sees T2E1 next on the home, "Vi"
// advances it, and the undo takes it back. Meu gosto has no list of its
// own (#1419). The two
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
  reactHydrated,
  section,
  snap,
  test,
} from './support'

const VILA = 'tt9050701'

// The home has other notices too.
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

  // Meu gosto has no list of its own (#1419): the home's undoes too.
  await list.getByRole('button', { name: /^Desfazer/ }).click()
  await expect(showNotice(page)).toContainText('Vila Serena: desfeito.')
  await expect(list.getByText('T2E1 a seguir')).toBeVisible()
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
  // No Nota yet: the guide still leads, with Pedir filme available.
  const guide = page.getByRole('region', { name: 'Para começar' })
  await expect(guide).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pedir filme' })).toBeVisible()
  const list = section(page, 'Continuar assistindo')
  await expect(list.getByText('T1E2 a seguir')).toBeVisible()
  await snap(page, info, 'continuar-assistindo-primeira-visita')
})

test('Meu gosto identifies a series rating from episodes', async ({
  page,
}, info) => {
  const person = 'gosto-' + info.project.name
  const email = person + '@example.org'
  await addOwner('Gosto ' + info.project.name, email)
  for (const [episode, rating] of [
    ['tt9050711', 6],
    ['tt9050712', 8],
    ['tt9050713', 9],
  ] as const)
    await engineRun((engine) =>
      engine.run(
        markEpisodes({ person, show: VILA, episodes: [episode], rating }),
      ),
    )
  await loginAs(page, email)
  await page.goto('/meu-gosto')
  const notes = section(page, 'Notas')
  await notes.getByText('Ver as Notas, uma a uma').click()
  await expect(notes).toContainText('Nota calculada pelos episódios')
  await snap(page, info, 'taste', notes)
  await page.goto('/serie/' + VILA)
  // The Nota folds under Vi, as on a film's page (#2829).
  const vi = page.getByRole('button', { name: /^Vi .*Nota/ })
  await reactHydrated(vi)
  await vi.click()
  await expect(page.getByText(/Nota calculada pelos episódios/)).toBeVisible()
  await snap(page, info, 'series')
  await page
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(page.getByText(/Sua nota: 3,5 de 5 estrelas/)).toBeVisible()
  await page.reload()
  await reactHydrated(vi)
  await vi.click()
  await expect(page.getByText(/Sua nota: 3,5 de 5 estrelas/)).toBeVisible()
  await snap(page, info, 'series-personal')
})

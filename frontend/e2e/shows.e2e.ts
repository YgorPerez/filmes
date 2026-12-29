// Home resumes the series. Tracking lives in Para ver.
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

test('Home opens the indicated episode and Para ver advances the series without a Casa', async ({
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
  const card = list.getByRole('link', { name: /Vila Serena.*T2E1/ })
  await expect(card).toHaveAttribute('href', '/serie/tt9050701#tt9050713')
  await expect(list.getByRole('button', { name: /^Vi / })).toHaveCount(0)
  await snap(page, info, 'continuar-assistindo-inicio', list)
  await card.click()
  await expect(page).toHaveURL(/serie\/tt9050701/)
  await expect(page.getByText(/Você parou em T1E2/)).toBeVisible()
  await page.goBack()
  await list.getByRole('link', { name: 'Ver todas' }).click()
  await expect(page).toHaveURL(/para-ver\?situacao=comecados/)
  await expect(page.getByRole('heading', { name: 'Para ver' })).toBeVisible()
  const menu = page.getByRole('button', { name: /Opções: Vila Serena/ })
  await reactHydrated(menu)
  await menu.click()
  await page.getByRole('button', { name: 'Vi T2E1' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('/')
  await expect(
    list.getByRole('link', { name: /Vila Serena.*T2E2/ }),
  ).toBeVisible()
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
  // No Nota yet: the guide still leads, with O que assistir? available.
  const guide = page.getByRole('region', { name: 'Para começar' })
  await expect(guide).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'O que assistir?' }),
  ).toBeVisible()
  const list = section(page, 'Continuar assistindo')
  await expect(list.getByText('T1E2', { exact: true })).toBeVisible()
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
  await page.goto('/meu-gosto?aba=notas')
  const notes = section(page, 'Notas')
  await expect(notes).toContainText('Nota calculada pelos episódios')
  await snap(page, info, 'taste', notes)
  await page.goto('/serie/' + VILA)
  const seen = page.getByRole('button', { name: 'Já vi', exact: true })
  await reactHydrated(seen)
  await expect(page.getByText(/Nota calculada pelos episódios/)).toBeVisible()
  await snap(page, info, 'series')
  await page
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(page.getByText(/Sua nota: 3,5 de 5 estrelas/)).toBeVisible()
  await page.reload()
  await expect(page.getByText(/Sua nota: 3,5 de 5 estrelas/)).toBeVisible()
  await snap(page, info, 'series-personal')
})

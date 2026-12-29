import { join } from 'node:path'
import {
  createHousehold,
  setHouseholdLogin,
  updateAnimeMap,
  refreshReleases,
  watchlistAdd,
} from '@filmes/engine'
import {
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  snap,
  test,
} from './support'

test.use({ timezoneId: 'America/Manaus' })

async function prepareBroadcasts() {
  const recordings = join(engineRoot(), 'broadcasts')
  await engineRun((engine) => engine.run(updateAnimeMap), {
    FILMES_GRAVACOES: recordings,
  })
  await engineRun((engine) => engine.run(refreshReleases), {
    FILMES_TMDB_CHAVE: 'e2e',
    FILMES_GRAVACOES: recordings,
  })
}

test('Home opens next week’s show and a shared screen hydrates its local broadcast time', async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== 'desktop',
    'the projects share a Casa and its calendar',
  )
  await prepareBroadcasts()
  const film = 'tt9408201'
  await engineRun((engine) =>
    engine.run(watchlistAdd({ person: 'bruno', film }), { owner: 'bruno' }),
  )
  const errors: string[] = []
  page.on('pageerror', (error) =>
    errors.push(error.message.match(/#\d+/)?.[0] ?? error.name),
  )
  await loginAsBruno(page)
  const row = page.getByRole('region', { name: 'Próximos episódios' })
  const show = row.getByRole('link', { name: /Luzes do Porto.*T1:E2, 23 nov/ })
  await expect(show.getByText('23 nov')).toBeVisible()
  await snap(page, info, 'home-episodes')
  await show.press('Enter')
  await expect(page).toHaveURL(/\/serie\/tt9408201$/)

  const owner = { owner: 'bruno' }
  await engineRun((engine) =>
    engine.run(watchlistAdd({ person: 'bruno', film: 'tt9050701' }), owner),
  )
  const { household } = await engineRun((engine) =>
    engine.run(
      createHousehold({ name: 'Casa episódios', members: ['iara'] }),
      owner,
    ),
  )
  const key = 'episodios-' + info.project.name
  const password = 'senha da casa de teste'
  await engineRun((engine) =>
    engine.run(setHouseholdLogin(household, key, password), owner),
  )
  await page.context().clearCookies()
  await page.goto('/perfis')
  await page.getByLabel('Identificador da Casa').fill(key)
  await page.getByLabel('Senha da Casa').fill(password)
  await page.getByRole('button', { name: 'Entrar na Casa' }).click()
  await page.getByRole('link', { name: 'Bruno', exact: true }).click()
  const timed = page.getByRole('link', { name: /Vila Serena.*23 nov · 21:30/ })
  await expect(timed).toBeVisible()
  const response = await page.reload()
  const html = await response?.text()
  expect(html).toMatch(/aria-label="Vila Serena[^"]*2[34] nov/u)
  expect(html).not.toContain('24 nov · 01:30')
  await expect(timed).toContainText('23 nov · 21:30')
  expect(errors).toEqual([])
  await snap(page, info, 'shared-airing', row)
})

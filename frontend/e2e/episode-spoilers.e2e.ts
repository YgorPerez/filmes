import { markEpisodes } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  reactHydrated,
  snap,
  test,
} from './support'

test('hide unseen episodes across visits and reveal just one', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 1050 })
  const email = 'sem-spoilers@example.org'
  await addOwner('Sem Spoilers', email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({
        person: 'sem-spoilers',
        show: 'tt9050701',
        upTo: 'tt9050712',
      }),
    ),
  )
  await loginAs(page, email)
  await page.route('https://image.tmdb.org/**', (route) =>
    route.fulfill({ path: 'src/ui/fixture-posters/tt9000101-backdrop.svg' }),
  )
  const series = '/serie/tt9050701'
  const season = page.getByRole('list', { name: 'Temporada 2' })
  const plot = page.getByText('A vila enfrenta uma tempestade.')
  await page.goto(series)
  await expect(plot).toBeVisible()
  const capture = async (name: string) => {
    await season.evaluate((element) =>
      element.scrollIntoView({ block: 'center', behavior: 'instant' }),
    )
    await snap(page, info, name, season)
  }
  await capture('episodes-default')
  await page.goto('/reproducao')
  const panel = page.getByRole('region', { name: 'Episódios', exact: true })
  await reactHydrated(panel)
  await snap(page, info, 'profile', panel)
  const preference = page.getByRole('checkbox', { name: /Ocultar spoilers/ })
  await expect(preference).not.toBeChecked()
  await preference.check()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.goto(series)
  const reveal = (code: string) =>
    page.getByRole('button', { name: 'Mostrar detalhes de ' + code })
  await expect(reveal('T2E1')).toBeVisible()
  await expect(plot).toHaveCount(0)
  await expect(page.locator('img[src$="winter.jpg"]')).toHaveCount(0)
  expect(await page.locator('body').ariaSnapshot()).not.toMatch(
    /O inverno chega|O Farol|uma tempestade/,
  )
  await capture('episodes-hidden')
  await reveal('T2E1').click()
  await expect(plot).toBeVisible()
  await expect(reveal('T2E2')).toBeVisible()
  await expect(season).not.toContainText('O Farol')
  await capture('episodes-opened')
})

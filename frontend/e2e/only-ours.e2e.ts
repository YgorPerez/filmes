// Só o que temos from a Casa (#500) over the build, on the fixture copy:
// a Casa with Serviços, Nova Sessão from it with the chip on, and the
// Cartaz says it at the top. TMDB answers from the recordings. The two
// projects run at once on the same copy, so each one makes its own Casa,
// and a retry another: the first attempt's Casa is still there.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen there.

import { listSessions } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  notice,
  reactHydrated,
  toStep,
  recommendNew,
  snap,
  test,
} from './support'

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

test('a Casa with services opens a Session with Só o que temos, and the Cartaz says it', async ({
  page,
}, info) => {
  const name = `Nosso ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`
  await loginAsBruno(page)
  await page.goto('/casas/nova')
  await reactHydrated(page.getByRole('textbox', { name: /Nome da Casa/ }))
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await page.getByRole('button', { name: 'Criar Casa' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  const services = page.getByRole('region', { name: 'Serviços' })
  await services.getByRole('checkbox', { name: 'Netflix' }).check()
  await services.getByRole('button', { name: 'Salvar serviços' }).click()
  await expect(notice(page)).toHaveText('Serviços salvos.')

  // The Padrões offer it now that the Casa has a service.
  const defaults = page.getByRole('region', { name: 'Padrões' })
  await defaults.getByText('Mudar os padrões', { exact: true }).click()
  await expect(
    defaults.getByRole('checkbox', { name: 'Só o que temos' }),
  ).toBeVisible()
  await snap(page, info, 'casa-padroes-so-o-que-temos')

  await page.goto('/sessoes/nova')
  await reactHydrated(page.getByRole('form', { name: 'Nova Sessão' }))
  const casa = page
    .getByRole('group', { name: 'Casa', includeHidden: true })
    .getByRole('button', { name, exact: true, includeHidden: true })
  await casa.click()
  // The chip fills the form in the browser (#1578), on Quem (#1504): the
  // address stays.
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(casa).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  // Só o que temos is the Onde step (#1480).
  await toStep(page, 'onde')
  // Tanto faz until she picks Só o que temos (#1581). The radio is hidden
  // under its label, which takes the tap.
  const ours = page.getByRole('radio', { name: 'Só o que temos' })
  await page.locator('label').filter({ has: ours }).click()
  await expect(ours).toBeChecked()
  await expect(page.getByText(`Netflix, da ${name}`)).toBeVisible()
  await snap(page, info, 'sessoes-nova-so-o-que-temos')
  await recommendNew(page)

  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
  await expect(
    page.getByRole('img', { name: /só no que vocês têm/ }),
  ).toBeVisible()
  await snap(page, info, 'cartaz-so-o-que-temos')
  const id = decodeURIComponent(
    new URL(page.url()).pathname.split('/').at(-1) ?? '',
  )
  const opened = (
    await engineRun((engine) => engine.run(listSessions))
  ).sessions.find((s) => s.id === id)
  expect(opened?.constraints).toContain('só no que vocês têm')
})

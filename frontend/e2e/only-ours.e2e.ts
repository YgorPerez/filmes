// Só o que temos from a Casa (#500) over the build, on the fixture copy:
// a Casa with Serviços, Nova Sessão from it with the chip on, and the
// Cartaz says it at the top. TMDB answers from the recordings. The two
// projects run at once on the same copy, so each one makes its own Casa,
// and a retry another: the first attempt's Casa is still there.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen there.

import { listSessions } from '@filmes/engine'
import { engineRun, expect, loginAsBruno, notice, snap, test } from './support'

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
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await page.getByRole('button', { name: 'Criar Casa' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  const services = page.getByRole('region', { name: 'Serviços' })
  // Folded until opened (#938).
  await services.getByRole('heading', { name: 'Serviços' }).click()
  await services.getByRole('checkbox', { name: 'Netflix' }).check()
  await services.getByRole('button', { name: 'Gravar serviços' }).click()
  await expect(notice(page)).toHaveText('Serviços gravados.')

  // The Padrões offer it now that the Casa has a service.
  const defaults = page.getByRole('region', { name: 'Padrões' })
  await defaults.getByText('Mudar os padrões', { exact: true }).click()
  await expect(
    defaults.getByRole('checkbox', { name: 'Só o que temos' }),
  ).toBeVisible()
  await snap(page, info, 'casa-padroes-so-o-que-temos')

  await page.goto('/sessoes/nova')
  const casa = page
    .getByRole('region', { name: 'Casa' })
    .getByRole('button', { name, exact: true })
  await casa.click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)
  // The URL changes before the loader answers: the form filled from the
  // Casa takes the old one's place (and closes Mais opções) only then.
  await expect(casa).toHaveAttribute('aria-pressed', 'true')
  await page.getByText('Mais opções', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Só o que temos' }).check()
  await expect(page.getByText(`Netflix, da ${name}`)).toBeVisible()
  await snap(page, info, 'sessoes-nova-so-o-que-temos')
  // "Abrir outra" when the Dono already has an open Session of today (#548).
  await page.getByRole('button', { name: /^(Recomendar|Abrir outra)$/ }).click()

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

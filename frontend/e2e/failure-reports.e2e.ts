// A play that fails on the site ends as a Falha in Operações (#2927), with its
// Relatório (#2924), over this file's own fixture copy, where Bruno is an admin.

import { GOOGLE_PORT } from './servers'
import {
  expect,
  loginAsBruno,
  makeBrunoAdmin,
  reactHydrated,
  section,
  snap,
  test,
} from './support'

test.beforeAll(() => {
  makeBrunoAdmin()
})

test('a play that fails is a failure in Operações, with its report: Conta, title, file, version, browser and last steps @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const url = `http://localhost:${GOOGLE_PORT}/fixture.webm?token=SEGREDO`
  await page.route('**/api/tv/resolver', (route) =>
    route.fulfill({
      json: {
        url,
        fileId: 'a'.repeat(64),
        linkId: 'link-1',
        next: 1,
        remaining: 0,
        sources: [1],
        audio: ['pt-BR'],
        sourceDetails: [
          {
            next: 1,
            fileId: 'a'.repeat(64),
            release: 'Mare.Baixa.2012.1080p.WEB-DL.mkv',
            resolution: 1080,
            codec: 'HEVC',
            size: 2_147_483_648,
            audio: ['pt-BR'],
            addons: ['torrentio'],
          },
        ],
      },
    }),
  )
  await page.route('**/fixture.webm*', (route) =>
    route.fulfill({ contentType: 'video/webm', body: 'invalid' }),
  )
  await page.goto('/filme/tt9000301')
  const start = page.getByRole('button', { name: /^Assistir filme/ })
  await reactHydrated(start)
  const sent = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/falhas') &&
      response.request().method() === 'POST',
  )
  await start.click()
  expect((await sent).status()).toBe(204)
  // The failure itself says what it always said.
  await expect(
    page.getByText(/As tentativas automáticas terminaram/),
  ).toBeVisible()

  await page.goto('/operacoes#falhas')
  const failures = section(page, 'Falhas')
  const failed = failures.getByRole('listitem').first()
  await expect(failed).toContainText('media_error_4')
  await expect(failed).toContainText('Nova')
  await expect(failed).toContainText('1 Conta em 30 dias')
  await expect(failed).not.toContainText('Bruno')
  await snap(page, info, 'operacoes-falhas', failures)
  await failed.getByRole('link').click()

  await expect(page).toHaveURL(/\/operacoes\/falhas\/\d+$/)
  const row = section(page, 'Relatórios').getByRole('listitem').first()
  await expect(row).toContainText('Bruno')
  await snap(page, info, 'operacoes-falha')
  await row.getByRole('link').click()

  await expect(page).toHaveURL(/\/operacoes\/relatorios\/\d+$/)
  const what = section(page, 'O que falhou')
  await expect(what).toContainText('Bruno')
  await expect(what).toContainText('media_error_4')
  await expect(what.getByRole('link')).toHaveAttribute(
    'href',
    '/filme/tt9000301',
  )
  const where = section(page, 'Onde')
  await expect(where).toContainText('chrome')
  await expect(where).toContainText(/\d{8}\.\d{6}-[\da-f]+/)
  const file = section(page, 'Arquivo')
  await expect(file).toContainText('Mare.Baixa.2012.1080p.WEB-DL.mkv')
  await expect(file).toContainText('torrentio debrid')
  const steps = section(page, 'Últimos passos')
  await expect(steps.getByRole('listitem').first()).toContainText('start')
  await expect(steps).toContainText('media')
  await expect(page.locator('body')).not.toContainText('SEGREDO')
  await snap(page, info, 'operacoes-relatorio')
})

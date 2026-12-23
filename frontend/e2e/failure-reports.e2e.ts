// A play that fails on the site ends as a Falha in Operações (#2927), with its
// Relatório (#2924), over this file's own fixture copy, where Bruno is an admin.

import { GOOGLE_PORT } from './servers'
import {
  expect,
  googleLogin,
  loginAsBruno,
  makeBrunoAdmin,
  openUsersDb,
  ownName,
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

test('a Conta of before sees the strip once, goes from it to the switch, and off sends nothing @layout', async ({
  page,
}, info) => {
  // A Conta of her own: the two projects share this file's server.
  const email = `${ownName('Faixa').toLowerCase().replace(' ', '.')}@example.org`
  await page.goto('/entrar')
  await googleLogin(page, email)
  const db = openUsersDb()
  try {
    db.prepare(
      `UPDATE accounts SET failure_notice_shown_on = NULL,
         failure_notice_closed_on = NULL WHERE email = ?`,
    ).run(email)
  } finally {
    db.close()
  }
  const strip = page.getByRole('region', {
    name: 'Mudança na Política de privacidade',
  })
  const saved = () =>
    page.waitForResponse(
      (response) =>
        response.url().includes('/_serverFn/') &&
        response.request().method() === 'POST',
    )
  /** Whether the server would take a report of hers now. */
  const automatic = () =>
    page.evaluate(async () => {
      const asked = await fetch('/api/falhas')
      return ((await asked.json()) as { automatic: boolean }).automatic
    })
  expect(await automatic()).toBe(false)
  const shown = saved()
  await page.goto('/voce')
  await expect(strip).toBeVisible()
  await shown
  expect(await automatic()).toBe(true)
  await snap(page, info, 'faixa-da-politica')
  // Seen is not closed: it is there until she says so.
  await page.reload()
  const toSwitch = strip.getByRole('link', { name: 'Ver ou desligar' })
  await reactHydrated(toSwitch)
  const closed = saved()
  await toSwitch.click()
  await closed
  await expect(page).toHaveURL(/\/meu-gosto\/conta#relatorios$/)
  await expect(strip).toBeHidden()

  const reports = section(page, 'Relatórios de falha')
  const toggle = reports.getByRole('switch')
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(reports).toContainText('Desligado em todos os seus aparelhos')
  await snap(page, info, 'conta-relatorios', reports)
  await page.reload()
  await expect(toggle).not.toBeChecked()
  await expect(strip).toBeHidden()
  expect(await automatic()).toBe(false)
})

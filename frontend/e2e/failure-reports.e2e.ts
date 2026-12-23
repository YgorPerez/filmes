// A play that fails on the site ends as a Falha in Operações (#2927), with its
// Relatório (#2924), over this file's own fixture copy, where Bruno is an admin.

import { DatabaseSync } from 'node:sqlite'
import { GOOGLE_PORT } from './servers'
import {
  engineRoot,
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

/** The number of the last report the server kept. */
function newestReport() {
  const db = new DatabaseSync(`${engineRoot()}/filmes-reports.sqlite`)
  try {
    return Number(db.prepare('SELECT MAX(id) AS id FROM reports').get()?.id)
  } finally {
    db.close()
  }
}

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

test('the case of #2919: a link the page may not read, whose start the service worker fetched, is named with the worker', async ({
  page,
  context,
}, info) => {
  // The worker as it was: once it met such a link, it left the next ranges to
  // the page, and the browser refuses those (Opaque Response Blocking). The
  // clip is too short for a second range, so its start is cut and the refusal
  // is this test's.
  await context.route('**/sw.js', async (route) => {
    const response = await route.fetch()
    const now = await response.text()
    const then = now.replace(/if \(\s*video &&/, '$& !video.opaque &&')
    expect(then).not.toBe(now)
    await route.fulfill({ response, body: then })
  })
  const url = 'https://media.example/audio-tracks.mkv'
  const readers: string[] = []
  await context.route(url, async (route) => {
    const request = route.request()
    const by = request.serviceWorker() ? 'worker' : request.resourceType()
    // Read by the page once, before the play; by nobody after it.
    const open = by === 'fetch' && !readers.includes('fetch')
    readers.push(by)
    if (by === 'media' && readers.includes('worker'))
      return route.abort('blockedbyresponse')
    const response = await route.fetch({
      url: `http://localhost:${GOOGLE_PORT}/no-cors/audio-tracks.mkv`,
      headers: { range: by === 'worker' ? 'bytes=0-20000' : 'bytes=0-0' },
    })
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        // Playwright lets any page read an answer that does not say who may.
        'access-control-allow-origin': open ? '*' : 'https://media.example',
      },
    })
  })
  await loginAsBruno(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { position: 7000, revisions: [] } }),
  )
  await page.route('**/api/tv/resolver', (route) =>
    route.fulfill({
      json: {
        url,
        fileId: 'b'.repeat(64),
        next: 1,
        remaining: 0,
        sources: [1],
      },
    }),
  )
  // Another film: the same failure on the same title is kept once (#2927).
  await page.goto('/filme/tt9000302')
  const start = page.getByRole('button', {
    name: /^(?:Assistir filme|Continuar de)/,
  })
  await reactHydrated(start)
  const sent = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/falhas') &&
      response.request().method() === 'POST',
  )
  await start.click()
  expect((await sent).status()).toBe(204)
  expect(readers).toContain('worker')
  expect(readers).toContain('media')

  await page.goto(`/operacoes/relatorios/${newestReport()}`)
  const file = section(page, 'Arquivo')
  await expect(file).toContainText('o player não pôde ler')
  await expect(file).toContainText('respondeu ao player')
  const steps = section(page, 'Últimos passos')
  await expect(steps).toContainText('cache')
  await expect(steps).toContainText('given')
  await expect(page.locator('body')).not.toContainText('media.example')
  await snap(page, info, 'operacoes-falha-link')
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

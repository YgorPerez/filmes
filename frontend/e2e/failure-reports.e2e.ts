// A play that fails on the site ends as a Falha in Operações (#2927), with its
// Relatório (#2924), over this file's own fixture copy, where Bruno is an admin.

import { DatabaseSync } from 'node:sqlite'
import type { Page } from '@playwright/test'
import { GOOGLE_PORT } from './servers'
import {
  engineRoot,
  expect,
  googleLogin,
  loginAsBruno,
  makeBrunoAdmin,
  openUsersDb,
  openVia,
  ownName,
  reactHydrated,
  section,
  snap,
  test,
} from './support'
import { openPlayerPanel } from './playback-support'

/** The two projects share this file's server: the film may have been started. */
const PLAY = /^(Assistir filme|Continuar de)/

test.beforeAll(() => {
  makeBrunoAdmin()
})

/** The number of the last failed play of `film` the server kept: another test
 * may send a report of its own meanwhile. */
function newestReport(film: string) {
  const db = new DatabaseSync(`${engineRoot()}/filmes-reports.sqlite`)
  try {
    const last = db.prepare(
      `SELECT MAX(id) AS id FROM reports
       WHERE report ->> '$.film' = ? AND report ->> '$.code' = 'media_error_4'`,
    )
    return Number(last.get(film)?.id)
  } finally {
    db.close()
  }
}

/** The resolver gives the fixture's clip, as the file `fileId`. */
const playsFixture = (page: Page, fileId: string) =>
  page.route('**/api/tv/resolver', (route) =>
    route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm?token=SEGREDO`,
        fileId,
        linkId: 'link-1',
        next: 1,
        remaining: 0,
        sources: [1],
        audio: ['pt-BR'],
        sourceDetails: [
          {
            next: 1,
            fileId,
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

/** The phone on its side and back up, which draws the player's panel again. */
async function turnPhone(page: Page) {
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 600, height: 900 })
  await page.setViewportSize({ width: 900, height: 600 })
  await page.setViewportSize(size)
}

test('a play that fails is a failure in Operações, with its report: Conta, title, file, version, browser and last steps @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await playsFixture(page, 'a'.repeat(64))
  await page.route('**/fixture.webm*', (route) =>
    route.fulfill({ contentType: 'video/webm', body: 'invalid' }),
  )
  await page.goto('/filme/tt9000301')
  const start = page.getByRole('button', { name: PLAY })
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
  const failed = failures
    .getByRole('listitem')
    .filter({ hasText: 'media_error_4' })
    .first()
  await expect(failed).toContainText('Nova')
  await expect(failed).toContainText('1 Conta em 30 dias')
  await expect(failed).not.toContainText('Bruno')
  await snap(page, info, 'operacoes-falhas', failures)
  await failed.getByRole('link').click()

  await expect(page).toHaveURL(/\/operacoes\/falhas\/\d+$/)
  const row = section(page, 'Relatórios').getByRole('listitem').first()
  await expect(row).toContainText('Bruno')
  await snap(page, info, 'operacoes-falha')
  await section(page, 'Relatórios')
    .locator(`a[href="/operacoes/relatorios/${newestReport('tt9000301')}"]`)
    .click()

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

  await page.goto(`/operacoes/relatorios/${newestReport('tt9000302')}`)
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
  // Without the strip, the switch has its own row in Ajustes.
  await openVia(page, 'Você', 'Relatórios de falha')
  await expect(page).toHaveURL(/\/meu-gosto\/conta#relatorios$/)
  await expect(toggle).toBeInViewport()
})

test('with the switch off, she sends a page’s problem with a text and an image, seen before, and an admin reads them @layout', async ({
  page,
  browser,
}, info) => {
  const name = ownName('Relato')
  const email = `${name.toLowerCase().replace(' ', '.')}@example.org`
  await page.goto('/entrar')
  await googleLogin(page, email)
  await page.goto('/meu-gosto/conta')
  const toggle = section(page, 'Relatórios de falha').getByRole('switch')
  await reactHydrated(toggle)
  await toggle.click()
  await expect(toggle).not.toBeChecked()

  await page.goto('/filme/tt9000301')
  const button = page.getByRole('button', { name: 'Relatar problema' })
  await reactHydrated(button)
  await button.scrollIntoViewIfNeeded()
  await snap(page, info, 'relatar-botao')
  await button.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Relatar problema' })
  await sheet
    .getByRole('textbox', { name: 'O que aconteceu?' })
    .fill('O pôster não aparece')
  await sheet.locator('input[type=file]').setInputFiles({
    name: 'tela.png',
    mimeType: 'image/png',
    buffer: await page.screenshot(),
  })
  await expect(
    sheet.getByRole('img', { name: 'A imagem que vai junto' }),
  ).toBeVisible()
  await snap(page, info, 'relatar-imagem')
  const goes = sheet.getByRole('region', { name: 'O que vai junto' })
  await expect(goes).toContainText('Jardim Suspenso')
  await expect(goes).toContainText('chrome')
  await goes.scrollIntoViewIfNeeded()
  await snap(page, info, 'relatar-o-que-vai')
  await sheet.getByRole('button', { name: 'Enviar' }).click()
  await expect(sheet.getByText('Problema enviado. Obrigado!')).toBeVisible()
  await snap(page, info, 'relatar-enviado')
  await sheet.getByRole('button', { name: 'Fechar' }).last().click()
  await expect(sheet).toBeHidden()
  await expect(button).toBeFocused()

  const admin = await browser.newPage()
  await loginAsBruno(admin)
  await admin.goto('/operacoes#falhas')
  // The other project's reports are Falhas of their own here.
  const reported = section(admin, 'Falhas')
    .getByRole('listitem')
    .filter({ hasText: 'Problema relatado' })
    .getByRole('link')
  await expect(reported.first()).toBeVisible()
  const paths = await reported.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href')!),
  )
  for (const path of paths) {
    await admin.goto(path)
    await expect(section(admin, 'Relatórios')).toBeVisible()
    if (await section(admin, 'Relatórios').getByText(name).count()) break
  }
  await section(admin, 'Relatórios').getByRole('link').first().click()
  await expect(section(admin, 'O que a pessoa escreveu')).toContainText(
    'O pôster não aparece',
  )
  await expect(section(admin, 'O que falhou')).toContainText(name)
  const image = admin.getByRole('img', { name: 'Imagem que veio junto' })
  await expect
    .poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(100)
  await snap(admin, info, 'operacoes-relato')
  await admin.close()
})

test('from the player’s Opções a problem goes with the file and the last steps, and typing does not reach the player @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await playsFixture(page, 'c'.repeat(64))
  await page.goto('/filme/tt9000301')
  const start = page.getByRole('button', { name: PLAY })
  await reactHydrated(start)
  await start.click()
  const video = page.locator('video')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await page.mouse.move(100, 200)
  await openPlayerPanel(page, 'Opções')
  const menu = page.getByRole('dialog', { name: 'Opções' })
  const row = menu.getByRole('button', { name: 'Relatar problema' })
  await row.scrollIntoViewIfNeeded()
  await snap(page, info, 'player-opcoes-relatar')
  await row.click()
  const sheet = page.getByRole('dialog', { name: 'Relatar problema' })
  const text = sheet.getByRole('textbox', { name: 'O que aconteceu?' })
  await text.focus()
  const muted = () => video.evaluate((v: HTMLVideoElement) => v.muted)
  const before = await muted()
  await page.keyboard.type('fim da legenda some k')
  await expect(text).toHaveValue('fim da legenda some k')
  expect(await muted()).toBe(before)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await turnPhone(page)
  await expect(text).toHaveValue('fim da legenda some k')
  // A tap on the sheet is not one on the film.
  await sheet.getByText(/^Mande o que está/).click()
  await sheet.getByText('Arquivo e últimos passos').click()
  await expect(sheet).toContainText('Mare.Baixa.2012.1080p.WEB-DL.mkv')
  await expect(sheet).not.toContainText('SEGREDO')
  await snap(page, info, 'player-relatar')
  const sent = page.waitForRequest((request) =>
    request.url().endsWith('/api/falhas?botao=1'),
  )
  await sheet.getByRole('button', { name: 'Enviar' }).click()
  expect((await sent).postDataJSON()).toMatchObject({
    watchers: ['bruno'],
    text: 'fim da legenda some k',
    report: {
      operation: 'playback',
      code: 'reported',
      film: 'tt9000301',
      file: { id: 'c'.repeat(64) },
    },
  })
  await expect(sheet.getByText('Problema enviado. Obrigado!')).toBeVisible()
  // Closing it leaves her in the player's menu, where she was.
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(row).toBeVisible()
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
})

test('Entrar, which runs no script, takes a visitor to the sheet', async ({
  page,
}) => {
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Relatar problema' }).click()
  const sheet = page.getByRole('dialog', { name: 'Relatar problema' })
  await expect(sheet).toContainText('/entrar')
  await sheet.getByRole('button', { name: 'Enviar' }).click()
  await expect(sheet.getByText('Problema enviado. Obrigado!')).toBeVisible()
})

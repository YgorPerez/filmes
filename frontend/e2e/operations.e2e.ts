// Operações over the build, on this file's fixture copy (never the real
// filmes-dados). Bruno, one of the fixture's two Donos, becomes admin here,
// on the copy. Only the desktop evaluates (one run at a time per server,
// and the two projects share it). `E2E_SCREENSHOTS=<folder>` saves each
// screen there.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Locator, type Page, type TestInfo } from '@playwright/test'
import {
  engineRoot,
  expect,
  loginAsBruno,
  makeBrunoAdmin,
  openVia,
  reactHydrated,
  section,
  snap,
  test,
} from './support'

test.beforeAll(() => {
  makeBrunoAdmin()
})

test('the admin consults the database, read-only', async ({ page }, info) => {
  await loginAsBruno(page)
  await openVia(page, 'Você', 'Operações')
  await expect(page).toHaveURL(/\/operacoes$/)
  await expect(page.getByRole('heading', { name: 'Operações' })).toBeVisible()
  await snap(page, info, 'operacoes')

  const consult = section(page, 'Consultar o banco')
  const sql = consult.getByLabel('SQL')
  await reactHydrated(sql)
  await sql.fill(
    "SELECT slug, nome FROM pessoas WHERE slug IN ('bruno', 'iara') ORDER BY slug",
  )
  await consult.getByRole('button', { name: 'Consultar' }).click()
  await expect(page).toHaveURL(/\/operacoes\?sql=/)
  const table = consult.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(['slug', 'nome'])
  await expect(table.getByRole('row')).toHaveText([
    'slugnome',
    'brunoBruno',
    'iaraIara',
  ])
  await expect(consult.getByRole('status')).toHaveText('2 linhas.')
  await snap(page, info, 'operacoes-consulta')

  // Consultar opened the page again.
  await reactHydrated(sql)
  await sql.fill('DELETE FROM pessoas')
  await consult.getByRole('button', { name: 'Consultar' }).click()
  await expect(consult.getByRole('alert')).toContainText(
    'O console só lê o banco. Use um SELECT.',
  )
  await expect(consult.getByRole('alert')).toContainText('read_only')
  await snap(page, info, 'operacoes-consulta-recusada')
})

// The worker would answer the scripts the test holds.
const heldTest = test.extend({ serviceWorkers: 'block' })

heldTest(
  'the SQL field takes no text the page would lose as it hydrates',
  async ({ page }) => {
    await loginAsBruno(page)
    const scripts = Promise.withResolvers<void>()
    await page.route('**/assets/*.js', async (route) => {
      await scripts.promise
      await route.continue()
    })
    const last = 'SELECT nome FROM pessoas'
    await page.goto('/operacoes?sql=' + encodeURIComponent(last), {
      waitUntil: 'commit',
    })
    const sql = section(page, 'Consultar o banco').getByLabel('SQL')
    await expect(sql).toHaveValue(last)
    await sql.focus()
    await expect(sql).not.toBeFocused()

    scripts.resolve()
    await reactHydrated(sql)
    await sql.focus()
    await page.keyboard.press('End')
    await page.keyboard.type(' LIMIT 1')
    await expect(sql).toHaveValue(last + ' LIMIT 1')
  },
)

/** An Avaliar whose post the server refuses: the button waits while it
 * goes, and the form stays as it was. */
async function refusedEvaluation(
  page: Page,
  info: TestInfo,
  evaluation: Locator,
) {
  await page.locator('html').evaluate((root) => {
    root.dataset.evaluation = 'open'
  })
  const { promise, resolve } = Promise.withResolvers<void>()
  let refused = false
  await page.route('**/_serverFn/**', async (route) => {
    const body = route.request().postData()
    if (
      refused ||
      route.request().method() !== 'POST' ||
      !body?.includes('"kind"') ||
      !body.includes('"grid"') ||
      !body.includes('"evaluate"')
    )
      return route.continue()
    refused = true
    await promise
    await route.continue({ postData: body.replace('"evaluate"', '"invalid"') })
  })

  const grid = evaluation.getByRole('checkbox', {
    name: 'Testar outras combinações de pesos',
  })
  await grid.check()
  try {
    await evaluation
      .getByRole('button', { name: 'Avaliar', exact: true })
      .click()
    await expect(
      evaluation.getByRole('button', { name: 'Avaliando…' }),
    ).toBeDisabled()
    await snap(page, info, 'operacoes-enviando-avaliacao')
  } finally {
    resolve()
  }
  await expect(page.getByRole('alert')).toContainText(
    'Esse pedido não veio desta tela. Use o botão da ação.',
  )
  expect(refused).toBe(true)
  await expect(grid).toBeChecked()
  await expect(
    evaluation.getByRole('button', { name: 'Avaliar', exact: true }),
  ).toBeEnabled()
  return grid
}

async function evaluationReport(
  page: Page,
  info: TestInfo,
  evaluation: Locator,
  grid: Locator,
) {
  await grid.uncheck()
  await evaluation.getByRole('button', { name: 'Avaliar', exact: true }).click()
  await expect(page).toHaveURL(/\/operacoes\?feito=avaliando#avaliar$/)
  await expect(evaluation.getByRole('status').first()).toContainText(
    'Terminou em',
    { timeout: 30_000 },
  )
  // Other files add Pessoas and Notas meanwhile: the numbers vary.
  await expect(
    evaluation.getByRole('row', { name: /^Pessoas/ }).first(),
  ).toBeVisible()
  await expect(
    evaluation.getByRole('heading', { name: 'Relatório de 20 nov 2026' }),
  ).toBeVisible()
  await evaluation.getByText('Calibração da Força').click()
  await expect(evaluation.getByText(/Recall@50/).first()).toBeVisible()
  await snap(page, info, 'operacoes-avaliacao')
  await expect(page.locator('html')).toHaveAttribute('data-evaluation', 'open')

  const report = join(engineRoot(), 'evaluations/2026-11-20.md')
  expect(readFileSync(report, 'utf8')).toContain('Recall@50')
}

test('the admin can retry a refused evaluation and read the report', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'one evaluation per server')
  await loginAsBruno(page)
  await page.goto('/operacoes')

  // No remote in the e2e: the push is off, and says so.
  await expect(section(page, 'Envio dos dados')).toContainText(
    'O envio está desligado neste servidor',
  )

  const evaluation = section(page, 'Avaliar a Recomendação')
  const grid = await refusedEvaluation(page, info, evaluation)
  await evaluationReport(page, info, evaluation, grid)
})

test('the admin replays the Sessions in the worker while the site answers', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name === 'mobile', 'one replay per server')
  await loginAsBruno(page)
  await page.goto('/operacoes')
  const replay = section(page, 'Repetir as Sessões')
  await replay.getByRole('button', { name: 'Repetir as Sessões' }).click()
  await expect(page).toHaveURL(/feito=repetindo/)
  // The replay runs in the admin worker (#1032): the app keeps answering.
  const health = await request.get('/saude')
  expect(await health.text()).toBe('ok\n')
  // Without waiting on the page's own asking: a reload shows the result.
  await expect(async () => {
    await page.goto('/operacoes#repetir')
    await expect(replay.getByText('Média das Sessões')).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await expect(
    replay.getByRole('button', { name: 'Repetir de novo' }),
  ).toBeVisible()
  await snap(page, info, 'operacoes-repetir')
})

/** The film page's play button. */
const watch = (page: Page) =>
  page.getByRole('button', { name: 'Assistir filme' })

test('the admin stops a Casa from playing and lets it play again', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  // Before: her Casa plays, and the film page offers Assistir.
  await page.goto('/filme/tt9000102')
  await expect(watch(page)).toBeVisible()
  await snap(page, info, 'filme-com-reproducao')
  await page.goto('/operacoes#reproducao')
  const casas = section(page, 'Reprodução nas Casas')
  const casa = casas.getByRole('listitem').filter({ hasText: 'Casa do Bruno' })
  await expect(casa).toContainText('Liberada em')
  await snap(page, info, 'operacoes-reproducao', casas)

  await casa.getByRole('button', { name: 'Bloquear Casa do Bruno' }).click()
  await expect(casas.getByRole('status')).toHaveText(
    'A Casa não reproduz mais.',
  )
  await expect(casa).toContainText('Sem reprodução')
  await snap(page, info, 'operacoes-reproducao-bloqueada', casas)

  // Her only Casa plays nothing: the film page says so in place of Assistir.
  await page.goto('/filme/tt9000102')
  await expect(
    page.getByText('A reprodução não está liberada nas suas Casas.'),
  ).toBeVisible()
  await expect(watch(page)).toHaveCount(0)
  await snap(page, info, 'filme-sem-reproducao')

  await page.goto('/operacoes#reproducao')
  await casa.getByRole('button', { name: 'Liberar Casa do Bruno' }).click()
  await expect(casa).toContainText('Liberada em')
})

test('a page says how fast it was in four facts, with no cookie and no address, after the policy says so, and Operações shows it @layout', async ({
  page,
  isMobile,
}, info) => {
  await page.goto('/privacidade')
  await expect(page.getByText('Da velocidade das páginas.')).toBeVisible()

  await loginAsBruno(page)
  const all: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/velocidade')) all.push(request.url())
  })
  await page.goto('/filme/tt9000301?de=segredo')
  const title = page.getByRole('heading', { level: 1 })
  await reactHydrated(title)
  await title.click()
  // What watches the speed comes in the same file as the offline reader.
  await page.waitForFunction(() =>
    localStorage.getItem('finder.pages.v1')?.includes('/filme/tt9000301'),
  )
  const before = all.length
  const asked = page.waitForRequest('**/api/velocidade')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const request = await asked
  const body = request.postDataJSON() as Record<string, unknown>
  expect(body).toEqual({
    page: 'film',
    device: isMobile ? 'phone' : 'computer',
    content: expect.any(Number),
    answer: expect.any(Number),
  })
  expect(new URL(request.url()).search).toBe('')
  const headers = await request.allHeaders()
  expect(headers).not.toHaveProperty('cookie')
  expect(headers).not.toHaveProperty('referer')
  expect(headers).not.toHaveProperty('authorization')
  expect(JSON.stringify([headers, body])).not.toMatch(/tt9000301|segredo/)
  expect((await request.response())?.status()).toBe(204)
  expect(all).toHaveLength(before + 1)

  await page.goto('/operacoes#velocidade')
  const speed = section(page, 'Velocidade das páginas')
  const name = isMobile ? 'Filme no celular' : 'Filme no computador'
  const film = speed.getByRole('listitem').filter({ hasText: name })
  await expect(film).toContainText('Conteúdo · metade em até')
  await film.getByText(`${name}, por dia`).click()
  await expect(film.getByRole('row')).toHaveCount(2)
  await snap(page, info, 'operacoes-velocidade', speed)
})

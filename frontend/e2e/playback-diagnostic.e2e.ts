// The playback diagnostic of Operações (#6271) over the build, on made-up plays in this file's fixture copy: each
// answer of the restricted report on the screen, and the code nowhere but in its field. `E2E_SCREENSHOTS=<folder>`
// saves each one there.

import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Page } from '@playwright/test'
import { FIXTURE_TODAY } from '../../packages/engine/test/paths.ts'
import {
  engineRoot,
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

const PLAY = 'a1'.repeat(16)
const CAST = 'c2'.repeat(16)

const measured = {
  type: 'conditions',
  bytesPerSecond: 1_850_000,
  reserveMs: 14_000,
  audioAdvancing: true,
  videoAdvancing: true,
  subtitles: true,
}
const PHONE = [
  { type: 'started', trigger: 'resume', order: 1, at: 0 },
  { type: 'stage', stage: 'list', from: 120, order: 2, at: 840 },
  { type: 'requested', file: 1, route: 'debrid', order: 3, at: 860 },
  { type: 'retry', order: 4, at: 2100 },
  { type: 'requested', file: 2, route: 'debrid', order: 5, at: 2140 },
  { type: 'firstByte', order: 6, at: 2900 },
  { type: 'effective', file: 2, route: 'debrid', order: 7, at: 3600 },
  { type: 'picture', moving: true, order: 8, at: 3650 },
  { type: 'sound', state: 'unknown', order: 9, at: 3700 },
  { type: 'gap', order: 12, at: 9000 },
  { ...measured, order: 13, at: 10_000 },
  { type: 'stall', order: 14, at: 11_200 },
  { ...measured, audioAdvancing: null, reserveMs: 0, order: 15, at: 12_000 },
]
const SENDER = [{ type: 'started', trigger: 'play', order: 1, at: 0 }]
const RECEIVER = [
  { type: 'firstByte', order: 1, at: 0 },
  { type: 'picture', moving: true, order: 2, at: 700 },
]

/** Made-up plays, the same however many times: the two projects share the
 * server. A question made the file before. */
function inventPlays() {
  const db = new DatabaseSync(join(engineRoot(), 'filmes-speed.sqlite'), {
    timeout: 5000,
  })
  try {
    db.exec('BEGIN IMMEDIATE')
    for (const table of [
      'playback_timelines',
      'cut_plays',
      'live_plays',
      'cohort_weeks',
      'cohort_parts',
      'playback_cohorts',
    ])
      db.exec(`DELETE FROM ${table}`)
    const tell = db.prepare(
      `INSERT INTO playback_timelines (id, part, mode, sample, control, day, ordinal, entries)
       VALUES (?, ?, ?, 'real', 0, ?, ?, ?)`,
    )
    for (const [id, part, mode, entries] of [
      [PLAY, 'whole', 'phone', PHONE],
      [CAST, 'sender', 'cast', SENDER],
      [CAST, 'receiver', 'cast', RECEIVER],
    ] as const)
      tell.run(
        id,
        part,
        mode,
        FIXTURE_TODAY,
        entries.at(-1)!.order,
        JSON.stringify(entries),
      )
    db.prepare('INSERT INTO cut_plays VALUES (?, ?, ?)').run(
      PLAY,
      FIXTURE_TODAY,
      PHONE.at(-1)!.order,
    )
    const count = db.prepare(
      `INSERT INTO playback_cohorts VALUES ('2026-11-03', 0, ?, ?, 'debrid', 'start', ?, ?)`,
    )
    count.run('phone', '1150', 'passed', 62)
    count.run('phone', '1150', 'missed', 11)
    count.run('phone', '1150', 'inconclusive', 3)
    count.run('phone', '1151', 'missed', 4)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

/** Opens `pessoa`'s profile in this browser, as another tab would. */
const openProfile = async (page: Page, pessoa: string) =>
  expect(
    await page.evaluate(
      async (body) =>
        (
          await fetch('/auth/perfil', {
            method: 'POST',
            body: new URLSearchParams(body),
          })
        ).status,
      { pessoa, casa: 'casa-do-bruno' },
    ),
  ).toBe(200)

/** All the page keeps or shows of itself, apart from the field. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const cached: string[] = []
    for (const name of await caches.keys())
      for (const { url } of await (await caches.open(name)).keys())
        cached.push(url)
    return JSON.stringify([
      location.href,
      document.title,
      history.state,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      cached,
    ])
  })

test(
  'an admin reads one play and the totals, and the code stays in its field',
  { tag: '@layout' },
  async ({ page }, info) => {
    const told: string[] = []
    page.on('request', (request) => told.push(request.url()))
    page.on('console', (message) => told.push(message.text()))
    await loginAsBruno(page)
    await page.goto('/operacoes')
    const panel = section(page, 'Diagnóstico da reprodução')
    const one = panel.getByRole('region', { name: 'Uma reprodução' })
    const groups = panel.getByRole('region', { name: 'Grupos de reproduções' })
    const code = one.getByLabel('Código da reprodução')
    await reactHydrated(code)
    await expect(groups.getByRole('radio')).toHaveCount(2)
    await snap(page, info, 'operacoes')
    // Room for a whole answer under the header, which stays on top.
    if (info.project.name === 'desktop')
      await page.setViewportSize({ width: 1280, height: 1600 })
    await snap(page, info, 'diagnostico', panel)

    // No control was ever made up here: no week can be told of.
    await groups.getByText('Controles', { exact: true }).click()
    await groups.getByRole('button', { name: 'Ver os totais' }).click()
    await expect(groups.getByRole('status')).toContainText(
      'Isso não quer dizer zero reproduções.',
    )
    await snap(page, info, 'diagnostico-totais-vazio', groups)
    inventPlays()

    // By the keyboard alone.
    await code.focus()
    await page.keyboard.type(PLAY)
    await page.keyboard.press('Enter')
    await expect(one.getByRole('status')).toHaveText(
      'Reprodução encontrada, com 13 registros.',
    )
    const missing = one.getByRole('region', { name: 'Não observado' })
    await expect(missing.getByRole('listitem')).toHaveText([
      'Decodificador pronto',
      'Som',
      'Fim da reprodução',
      'Observações 10 a 12',
    ])
    await expect(one.getByRole('table')).toContainText('Som: não medido')
    await expect(one.getByText(/^Interrompida\./)).toBeVisible()
    await snap(page, info, 'diagnostico-reproducao', one)
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    )
    expect(wide).toBeLessThanOrEqual(0)

    await code.fill(CAST)
    await expect(one.getByRole('table')).toHaveCount(0)
    await one.getByRole('button', { name: 'Ver a reprodução' }).click()
    await expect(one.getByRole('table')).toHaveCount(2)
    // The sender has no ending to tell, and nobody said the TV was cut off.
    await expect(one.getByText(/^Parou de dar notícia\./)).toHaveCount(1)
    await snap(page, info, 'diagnostico-chromecast', one)

    await one.getByText('Controles', { exact: true }).click()
    await one.getByRole('button', { name: 'Ver a reprodução' }).click()
    await expect(one.getByRole('status')).toContainText('Nada guardado')
    await snap(page, info, 'diagnostico-codigo-sem-registro', one)

    await code.fill('incompleto')
    await code.press('Enter')
    await expect(one.getByRole('alert')).toContainText('Cole o código inteiro')
    await snap(page, info, 'diagnostico-codigo-invalido', one)

    await groups.getByText('Reais', { exact: true }).click()
    await groups.getByLabel('Modo').selectOption('Celular')
    await groups.getByRole('button', { name: 'Ver os totais' }).click()
    const totals = groups.getByRole('region', { name: 'Totais' })
    await expect(totals).toContainText('≥ 60')
    await expect(totals).toContainText('2 nov 2026 a 8 nov 2026')
    await snap(page, info, 'diagnostico-totais', groups)
    await groups.getByLabel('Versão do app').fill('1151')
    await groups.getByRole('button', { name: 'Ver os totais' }).click()
    await expect(totals).toContainText('Filtro ignorado: Versão 1151.')
    await snap(page, info, 'diagnostico-filtro-ignorado', groups)

    // Both answers open, and the login ends in another tab.
    const look = () =>
      one.getByRole('button', { name: 'Ver a reprodução' }).click()
    const openBoth = async () => {
      await one.getByText('Reais', { exact: true }).click()
      await code.fill(PLAY)
      await look()
      await expect(one.getByRole('table')).toBeVisible()
      await groups.getByRole('button', { name: 'Ver os totais' }).click()
      await expect(totals).toBeVisible()
    }
    const nothingLeft = async (
      why: string,
      notice = panel.getByRole('alert'),
    ) => {
      await expect(notice).toContainText(why)
      await expect(panel.getByRole('table')).toHaveCount(0)
      await expect(totals).toHaveCount(0)
      await expect(code).toHaveValue('')
    }
    await openBoth()
    const everywhere = (await kept(page)) + told.join('\n')
    for (const secret of [PLAY, CAST]) expect(everywhere).not.toContain(secret)

    // Room for both questions between the bars that stay on the screen.
    const { width } = page.viewportSize()!
    await page.setViewportSize({ width, height: 1800 })
    const login = await page.context().cookies()
    await page.context().clearCookies()
    await groups.getByRole('button', { name: 'Ver os totais' }).click()
    await nothingLeft('Só para administradores.')
    await snap(page, info, 'diagnostico-sem-acesso', panel)

    await page.context().addCookies(login)
    await openBoth()
    await page.context().clearCookies()
    await look()
    await nothingLeft('Só para administradores.')

    await page.context().addCookies(login)
    await openBoth()
    // Another profile opened in this browser since: not hers to ask, and no
    // failure of the connection. The site's banner is what announces it.
    await openProfile(page, 'iara')
    await look()
    await nothingLeft(
      'O seu perfil não está mais aberto',
      panel.getByText('O seu perfil não está mais aberto'),
    )
    await expect(panel.getByRole('alert')).toHaveCount(0)
    await snap(page, info, 'diagnostico-outro-perfil', panel)
  },
)

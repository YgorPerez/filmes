// Serviços conectados over the build (#4196), with a Trakt in the server's own process (`trakt.ts`): she reads what her yes is
// to, connects, and what is hers goes there once; a list that empties at once waits for her; and the undo takes back only
// what the Finder sent. `E2E_SCREENSHOTS=<folder>` saves each screen there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DataStore, ENGINE_AUTHOR, markEpisodes } from '@filmes/engine'
import { NOT_OPENED } from '@filmes/finder/page-read'
import { SERVICES_WORDS as COPY } from '@filmes/finder/service-connections'
import type { Page } from '@playwright/test'
import { Effect } from 'effect'
import type { TraktPlay } from '../../packages/engine/test/sources/trakt-site.ts'
import { serverOf } from './servers'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

// Both Trakt flows write Bruno's grant and history. Let the first disconnect
// before the next starts its own authorization.
test.describe.configure({ mode: 'default' })

const file = () => join(serverOf(import.meta.filename).engine, 'trakt.json')
const plays = () =>
  existsSync(file())
    ? (JSON.parse(readFileSync(file(), 'utf8')) as TraktPlay[])
    : []
const put = (all: readonly TraktPlay[]) =>
  writeFileSync(file(), JSON.stringify(all))

/** Trakt asks her and says yes: the browser never leaves for it. */
const traktSaysYes = (page: Page) =>
  page.route('**/trakt/conectar', async (route) => {
    const sent = await route.fetch({ maxRedirects: 0 })
    const asked = new URL(String(sent.headers()['location']))
    expect(asked.hostname).toBe('auth.trakt.tv')
    const back = new URL(String(asked.searchParams.get('redirect_uri')))
    back.search = new URLSearchParams({
      code: 'e2e',
      state: String(asked.searchParams.get('state')),
    }).toString()
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(back.href)})</script>`,
    })
  })

test('she connects Trakt, answers a deletion that stopped, and undoes what went', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her account')
  // Films of hers there.
  const hers = [501, 502, 503, 601, 602, 701, 702, 801].map(
    (film, i): TraktPlay => ({
      id: i + 1,
      kind: 'movies',
      imdb: `tt9000${film}`,
      at: '2026-01-02T12:00:00.000Z',
    }),
  )
  put(hers)
  // And two episodes she saw in the Finder.
  await engineRun((engine) =>
    engine.run(
      markEpisodes({
        person: 'bruno',
        show: 'tt9050701',
        episodes: ['tt9050711', 'tt9050712'],
        source: 'Finder',
      }),
    ),
  )
  // One the Finder has no record of yet gets no play in the first hour.
  await engineRun((engine) =>
    engine.run(
      Effect.flatMap(DataStore, (store) =>
        store.transaction(
          { author: ENGINE_AUTHOR, message: 'an older connection' },
          () =>
            store.write(
              'connected-services/bruno/trakt-limits.json',
              '{"since":0}\n',
            ),
        ),
      ),
    ),
  )
  await traktSaysYes(page)
  await loginAsBruno(page)
  await page.goto('/trakt')
  await expect(page).toHaveURL('/servicos?servico=trakt')
  const trakt = page.getByRole('region', { name: 'Trakt' })
  await expect(trakt.getByText('O Finder envia ao seu Trakt')).toBeVisible()
  await expect(trakt.getByText('O Finder guarda no servidor')).toBeVisible()
  // Without Simkl's keys, MyAnimeList's file and Kitsu, which has none, are
  // beside it.
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Trakt',
    'MyAnimeList',
    'Kitsu',
  ])
  await reactHydrated(trakt.getByRole('checkbox'))
  await snap(page, info, 'servicos-antes')
  await trakt.getByRole('checkbox').click()
  await trakt.getByRole('button', { name: 'Conectar o Trakt' }).click()

  await expect(trakt.getByText(/Última sincronização/)).toBeVisible({
    timeout: 20_000,
  })
  const sent = plays().filter((play) => !hers.some(({ id }) => id === play.id))
  // Each once.
  expect(sent.map(({ imdb }) => imdb).toSorted()).toEqual([
    'tt9050711',
    'tt9050712',
  ])
  await expect(trakt.getByText('2 mudanças feitas pelo Finder')).toBeVisible()
  await snap(page, info, 'servicos-conectado')

  // Her account there empties at once.
  const all = plays()
  put([])
  const now = trakt.getByRole('button', { name: 'Sincronizar agora' })
  await now.click()
  await expect(trakt.getByText('A sincronização parou')).toBeVisible({
    timeout: 20_000,
  })
  await expect(now).toHaveCount(0)
  await reactHydrated(trakt.getByRole('button', { name: /Fui eu/ }))
  await snap(page, info, 'servicos-parado')
  await trakt.getByRole('button', { name: /Fui eu/ }).click()
  const asks = page.getByRole('dialog', { name: /^Tirar .* do Finder\?$/ })
  await expect(asks).toBeVisible()
  await snap(page, info, 'servicos-confirmar')
  await asks.getByRole('button', { name: 'Cancelar' }).click()
  // It was a mistake there, and it has them back.
  put(all)
  await trakt.getByRole('button', { name: /Não apaguei/ }).click()
  await expect(trakt.getByText('Nada sai do Finder')).toBeVisible()
  await expect(trakt.getByText('A sincronização parou')).toHaveCount(0)

  const undo = trakt.getByRole('button', { name: 'Desfazer o envio' })
  await reactHydrated(undo)
  await undo.click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Desfazer', exact: true })
    .click()
  await expect(undo).toHaveCount(0, { timeout: 20_000 })
  await expect
    .poll(
      () =>
        plays()
          .map(({ id }) => id)
          .toSorted((a, b) => a - b),
      {
        timeout: 20_000,
      },
    )
    .toEqual(hers.map(({ id }) => id))

  await trakt.getByRole('button', { name: 'Desconectar o Trakt' }).click()
  await expect(trakt.getByText('Conectado', { exact: true })).toHaveCount(0)
  await expect(
    trakt.getByRole('button', { name: 'Conectar o Trakt' }),
  ).toBeVisible()
})

test('a page open on a busy service stays as it was when it cannot be read again, and asks for nothing while hidden', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her account')
  test.setTimeout(90_000)
  put([])
  await traktSaysYes(page)
  await loginAsBruno(page)
  await page.goto('/servicos?servico=trakt')
  const trakt = page.getByRole('region', { name: 'Trakt' })
  await reactHydrated(trakt.getByRole('checkbox'))
  await trakt.getByRole('checkbox').click()
  await trakt.getByRole('button', { name: 'Conectar o Trakt' }).click()
  await expect(trakt.getByText(/Última sincronização/)).toBeVisible({
    timeout: 20_000,
  })

  // A sync that goes on until the test ends it.
  const syncUntil = (until: number) => {
    using db = new DatabaseSync(serverOf(import.meta.filename).authDatabase, {
      timeout: 5000,
    })
    db.prepare(
      "UPDATE service_syncs SET running_until = ? WHERE service = 'trakt' AND person = 'bruno'",
    ).run(until)
  }
  syncUntil(Date.now() + 3_600_000)
  await page.clock.install()
  await page.reload()
  const going = trakt.getByText(COPY.syncing.both)
  await expect(going).toBeVisible()

  let reads = 0
  let fails = true
  await context.route('**/_serverFn/**', (route) => {
    reads++
    return fails ? route.abort() : route.continue()
  })
  const told: string[] = []
  context.on('request', (request) => {
    if (request.url().endsWith('/api/falhas') && request.method() === 'POST')
      told.push(request.postData() ?? '')
  })
  // Two looks, each asked twice.
  await expect.poll(() => reads, { timeout: 20_000 }).toBeGreaterThan(3)
  await expect(page.getByText(NOT_OPENED.title)).toHaveCount(0)
  await expect(going).toBeVisible()
  // The looks that fail in a row are one failure.
  await expect.poll(() => told.length).toBe(1)
  expect(told[0]).toContain('"network_error"')

  const show = (visible: boolean) =>
    page.evaluate((seen) => {
      Object.defineProperties(document, {
        hidden: { get: () => !seen, configurable: true },
        visibilityState: {
          get: () => (seen ? 'visible' : 'hidden'),
          configurable: true,
        },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, visible)
  await show(false)
  fails = false
  syncUntil(0)
  reads = 0
  // Time for several looks.
  await page.clock.runFor(20_000)
  expect(reads).toBe(0)
  await expect(going).toBeVisible()

  await show(true)
  await expect(going).toHaveCount(0)
  await expect(trakt.getByText(/Última sincronização/)).toBeVisible()
  expect(told).toHaveLength(1)

  // A first opening that fails still says so, and is told.
  await page.goto('/voce/ajustes')
  const link = page.getByRole('link', { name: 'Serviços conectados' })
  await reactHydrated(link)
  fails = true
  await link.click()
  await expect(page.getByText(NOT_OPENED.title)).toBeVisible()
  await expect.poll(() => told.length).toBe(2)
})

test(
  'the ways to the services, and the file of MyAnimeList',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/voce/ajustes')
    await page.getByRole('link', { name: 'Serviços conectados' }).click()
    await expect(
      page.getByRole('heading', { name: 'Serviços conectados', level: 1 }),
    ).toBeVisible()
    await snap(page, info, 'servicos')
    // The app on her phone opens it for one service: that one is in view.
    await page.goto('/servicos?servico=kitsu&app=1')
    await expect(page.getByRole('heading', { name: 'Kitsu' })).toBeInViewport()
    const file = page.getByRole('link', {
      name: 'Importar o arquivo do MyAnimeList',
    })
    // Its export page opens in another tab, and this one waits for the file.
    await page
      .context()
      .route('https://myanimelist.net/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: 'Export' }),
      )
    await reactHydrated(file)
    const opened = page.waitForEvent('popup')
    await file.click()
    const there = await opened
    await expect(there).toHaveURL('https://myanimelist.net/panel.php?go=export')
    await there.close()
    await expect(page).toHaveURL('/meu-gosto/importar?fonte=myanimelist')
    await expect(page.getByText('Escolher o arquivo')).toBeInViewport()
    await expect(page.getByLabel('Arquivo do MyAnimeList')).toBeAttached()
    await snap(page, info, 'mal-esperando-arquivo')
  },
)

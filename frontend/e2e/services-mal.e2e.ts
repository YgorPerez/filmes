// MyAnimeList's connection over the build (#4199), with a MyAnimeList in the server's own process (`mal.ts`): she reads what her yes
// is to, connects, brings her file, and what changes here goes there; a title the file lacks waits for her word; the
// undo and the disconnect. `E2E_SCREENSHOTS=<folder>` saves each screen there.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { personSeen, updateAnimeMap } from '@filmes/engine'
import { SERVICES_WORDS as COPY } from '@filmes/finder/service-connections'
import { serverOf } from './servers'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

/** The limit on MyAnimeList spaces the requests of a sync. */
const SENT = { timeout: 30_000 }
const inEngine = (...path: string[]) =>
  join(serverOf(import.meta.filename).engine, ...path)
const there = () =>
  JSON.parse(readFileSync(inEngine('mal.json'), 'utf8')) as {
    list: [number, { status: string; progress: number }][]
    forbidden: string[]
  }
const see = (film: string) =>
  engineRun((engine) =>
    engine.run(personSeen({ person: 'bruno', film, watched: '2026-11-19' })),
  )

test('she connects MyAnimeList, brings her file, and says what else may go', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her account')
  // Several syncs, at one request a second.
  test.setTimeout(90_000)
  await engineRun((engine) => engine.run(updateAnimeMap), {
    FILMES_GRAVACOES: '../tests/fixture/gravacoes',
  })
  await see('tt9115502')
  // MyAnimeList asks her and says yes: the browser never leaves for it.
  await page.route('**/myanimelist/conectar', async (route) => {
    const sent = await route.fetch({ maxRedirects: 0 })
    const asked = new URL(String(sent.headers()['location']))
    expect(asked.hostname).toBe('myanimelist.net')
    expect(asked.href).not.toContain('e2e-secret')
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
  await loginAsBruno(page)
  await page.goto('/servicos?servico=myanimelist')
  const mal = page.getByRole('region', { name: 'MyAnimeList' })
  await expect(mal.getByText('O Finder envia ao seu MyAnimeList')).toBeVisible()
  await reactHydrated(mal.getByRole('checkbox'))
  await snap(page, info, 'mal-consentimento')
  await mal.getByRole('checkbox').click()
  await mal.getByRole('button', { name: 'Conectar o MyAnimeList' }).click()

  // Nothing goes before her file.
  await expect(mal.getByText(/Para começar, importe o arquivo/)).toBeVisible()
  await expect(mal.getByRole('button', { name: 'Enviar agora' })).toHaveCount(0)
  await snap(page, info, 'mal-sem-arquivo')
  const fileLink = mal.getByRole('link', { name: 'Já tenho o arquivo' })
  await reactHydrated(fileLink)
  await fileLink.click()
  const list = page.getByLabel('Arquivo do MyAnimeList', { exact: true })
  await reactHydrated(list)
  await list.setInputFiles({
    name: 'animelist_1.xml.gz',
    mimeType: 'application/octet-stream',
    buffer: gzipSync(
      '<myanimelist><anime><series_animedb_id>9990002</series_animedb_id><my_status>Completed</my_status><my_watched_episodes>1</my_watched_episodes><my_score>8</my_score></anime></myanimelist>',
    ),
  })
  await page.getByRole('button', { name: 'Ver prévia da lista' }).click()
  await page.getByRole('button', { name: 'Confirmar importação' }).click()
  await expect(page.getByText('Lista importada')).toBeVisible()
  await snap(page, info, 'mal-importado')

  await page.getByRole('link', { name: 'Ir para Serviços conectados' }).click()
  await expect(mal).toBeInViewport()
  const send = mal.getByRole('button', { name: 'Enviar agora' })
  await expect(send).toBeVisible()
  await send.click()
  // Her file has not the film she saw here: one yes sends it at once.
  const asks = mal.getByText('1 anime espera a sua resposta')
  await expect(asks).toBeVisible(SENT)
  // Its MyAnimeList keeps this file from the first request on.
  expect(existsSync(inEngine('mal.json'))).toBe(false)
  await snap(page, info, 'mal-pergunta')
  await mal.getByRole('button', { name: 'Criar', exact: true }).click()
  await expect(
    page.getByText('Certo. O Finder faz como você respondeu.'),
  ).toBeVisible(SENT)
  await expect(asks).toHaveCount(0)
  await expect(mal.getByText(/Último envio/)).toBeVisible(SENT)
  await snap(page, info, 'mal-enviado')
  const film = { status: 'completed', progress: 1, score: 0 }
  expect(there()).toEqual({ list: [[9_990_001, film]], forbidden: [] })

  // One more, answered by itself in the list.
  await see('tt9271303')
  await send.click()
  await expect(asks).toBeVisible(SENT)
  await mal.getByText('Ver a lista e responder um por um').click()
  await snap(page, info, 'mal-lista')
  await mal.getByRole('button', { name: /^Criar no MyAnimeList: / }).click()
  await expect(asks).toHaveCount(0, SENT)
  await expect.poll(() => there().list.length, SENT).toBe(2)

  // The undo takes out the two the Finder created.
  await page.goto('/servicos?servico=myanimelist')
  const undo = mal.getByRole('button', { name: COPY.undo.button })
  await reactHydrated(undo)
  await undo.click()
  await snap(page, info, 'mal-desfazer')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: COPY.undo.ask.yes, exact: true })
    .click()
  await expect.poll(() => there(), SENT).toEqual({ list: [], forbidden: [] })

  await page.goto('/servicos?servico=myanimelist')
  await mal.getByRole('button', { name: 'Desconectar o MyAnimeList' }).click()
  await expect(mal.getByText('Conectado', { exact: true })).toHaveCount(0)
})

test('the login gives back the page that waits for her file (#5146)', async ({
  page,
}) => {
  const waiting = '/meu-gosto/importar?fonte=myanimelist'
  await page.goto(waiting)
  await expect(page).toHaveURL(/\/entrar\?/)
  expect(new URL(page.url()).searchParams.get('voltar')).toBe(waiting)
})

test(
  'the yes she gives to MyAnimeList fits the phone',
  { tag: '@layout' },
  async ({ page }, info) => {
    test.skip(info.project.name === 'desktop', 'the other test has it there')
    await loginAsBruno(page)
    await page.goto('/servicos')
    const connect = page.getByRole('button', { name: 'Conectar o MyAnimeList' })
    // The first button of its panel, with no file yet (#5146).
    await expect(
      page.getByRole('link', { name: 'Importar o arquivo do MyAnimeList' }),
    ).toHaveCount(0)
    await reactHydrated(connect)
    await connect.scrollIntoViewIfNeeded()
    await snap(page, info, 'mal-conectar')
    await connect.click()
    await expect(page.getByRole('checkbox')).toBeAttached()
    await connect.scrollIntoViewIfNeeded()
    await expect(connect).toBeInViewport()
    // Nothing is wider than the screen.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0)
    await snap(page, info, 'mal-consentimento')
  },
)

// The Stremio add-on (#698), over the build and the fixture copy: a Dona of
// this project alone connects on Meu gosto and gets the add-on's link once;
// the add-on answers the manifest and a catalog by that token, and a
// `subtitles` request (Stremio opening a film) answers an empty list. A film
// she opened yesterday (marked through the engine with yesterday's date) is
// a question on the home, which a Nota answers. The film opened today is
// not asked yet.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { personRate, stremioOpened } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  notice,
  snap,
  test,
  addOwner,
} from './support'

test('connect, the add-on by its token, and the next-day question', async ({
  page,
  request,
}, info) => {
  const slug = `sara-${info.project.name}`
  const email = `${slug}@example.org`
  await addOwner(`Sara ${info.project.name}`, email)
  // A Nota puts her past the first visit, whose home is the guide alone
  // and has no Perguntas do Stremio (#1109).
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: slug,
        ratings: [{ film: 'tt9000102', rating: 8 }],
      }),
    ),
  )
  await loginAs(page, email)

  await page.goto('/meu-gosto?aba=dados')
  const ficha = page.getByRole('region', { name: 'Stremio', exact: true })
  await ficha.getByRole('button', { name: 'Conectar ao Stremio' }).click()
  await expect(
    ficha.getByRole('link', { name: 'Instalar no Stremio' }),
  ).toHaveAttribute(
    'href',
    /^stremio:\/\/localhost:\d+\/stremio\/[\w-]+\/manifest\.json$/,
  )
  await expect(page).toHaveURL(/#stremio$/)
  await snap(page, info, 'stremio-ficha', ficha)
  const manifestUrl = await ficha.getByLabel('Endereço do add-on').inputValue()
  const token = /\/stremio\/([\w-]+)\/manifest\.json$/.exec(manifestUrl)![1]!
  const base = manifestUrl.replace(/manifest\.json$/, '')

  const manifest = await request.get(manifestUrl)
  expect(manifest.status()).toBe(200)
  const catalogs: { id: string }[] = (await manifest.json()).catalogs
  expect(catalogs.map((c) => c.id)).toEqual(
    expect.arrayContaining(['recommended', 'session', 'watchlist', 'mood-1']),
  )
  const catalog = await request.get(`${base}catalog/movie/recommended.json`)
  expect(catalog.status()).toBe(200)
  expect((await catalog.json()).metas.length).toBeGreaterThan(0)
  const opened = await request.get(
    `${base}subtitles/movie/tt9000601/videoSize=1.json`,
  )
  expect(await opened.json()).toEqual({ subtitles: [] })

  await engineRun(
    (engine) => engine.run(stremioOpened({ token, film: 'tt9000602' })),
    { FILMES_HOJE: '2026-11-19' },
  )
  await page.goto('/')
  const asked = page.getByRole('region', { name: 'Abriu no Stremio' })
  await expect(
    asked.getByText('Você viu Casa Cheia (2021) ontem?'),
  ).toBeVisible()
  await expect(asked.getByText(/Pequenos Milagres/)).toHaveCount(0)
  await snap(page, info, 'stremio-pergunta', asked)

  await asked.getByLabel('Nota de 1 a 10').selectOption('9')
  await asked.getByRole('button', { name: 'Salvar' }).click()
  await expect(notice(page).filter({ hasText: 'Nota salva' })).toBeVisible()
  await expect(asked.getByText(/Casa Cheia/)).toHaveCount(0)
})

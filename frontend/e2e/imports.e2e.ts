// The Imports screens over the build, on the fixture copy (never the real
// filmes-dados), with TMDB and the Letterboxd RSS answering from the
// recordings. The tests run at once on the same copy, and the queue is
// shared: one test imports the Letterboxd ZIP and the RSS into Olga and
// works the queue; the others import into a Pessoa of their own and resolve
// nothing for the Letterboxd queue. `E2E_SCREENSHOTS=<folder>` saves each screen there.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { personImports, personView, viewQueue } from '@filmes/engine'
import { type Locator, type Page, type TestInfo } from '@playwright/test'
import { zipOf } from '../../packages/engine/test/imports/zip.ts'
import {
  addOwner,
  addPerson,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  notice,
  openVia,
  ownName,
  reactHydrated,
  section,
  snap,
  test,
} from './support'

const FIXTURE = join(import.meta.dirname, '../../tests/fixture')

const folderZip = (folder: string, prefix = '') =>
  zipOf(
    readdirSync(join(FIXTURE, folder))
      .sort()
      .map(
        (name) =>
          [prefix + name, readFileSync(join(FIXTURE, folder, name))] as const,
      ),
  )

const importsOf = (person: string) =>
  engineRun((engine) => engine.run(personImports(person)))

const LETTERBOXD_UPLOAD = 'Envie o ZIP aqui'
const OTHER_UPLOAD = 'De outro site'
const PROFILE = 'Perfil do Letterboxd'
const RESULTS = 'O que já entrou'

/** Opens a fold by its summary, unless it is open or not there. */
async function openFold(summary: Locator) {
  if ((await summary.count()) === 0) return
  const open = await summary.evaluate(
    (element) => (element.parentElement as HTMLDetailsElement).open,
  )
  if (!open) await summary.click()
}

type Source = 'Letterboxd' | 'Trakt' | 'Outro site ou planilha'

/** Opens the row of a source (#1421): right after an import the rows wait
 * under "Importar mais", and each row opens its own steps. */
async function openSource(page: Page, source: Source) {
  await openFold(page.locator('summary').filter({ hasText: /^Importar mais$/ }))
  await openFold(
    page.locator('summary').filter({ hasText: new RegExp(`^${source}$`) }),
  )
}

/** Sends a file through the guided Letterboxd upload, or the other sites'
 * (`outro`): the server tells the service by what the file holds. */
async function upload(
  page: Page,
  name: string,
  buffer: Buffer,
  mimeType = 'application/zip',
  to: 'letterboxd' | 'outro' = 'letterboxd',
) {
  await openSource(
    page,
    to === 'letterboxd' ? 'Letterboxd' : 'Outro site ou planilha',
  )
  const form = page.getByRole('form', {
    name: to === 'letterboxd' ? LETTERBOXD_UPLOAD : OTHER_UPLOAD,
  })
  await form.locator('input[type=file]').setInputFiles({
    name,
    mimeType,
    buffer,
  })
  await form
    .getByRole('button', {
      name: to === 'letterboxd' ? 'Importar o ZIP' : 'Importar',
      exact: true,
    })
    .click()
}

/** The profile's form, open. */
async function profile(page: Page) {
  await openSource(page, 'Letterboxd')
  return page.getByRole('form', { name: PROFILE })
}

async function removeImport(page: Page, original: string) {
  const files = section(page, 'Arquivos e perfis')
  await files.getByLabel(`Tirar ${original}`).click()
  await files
    .getByRole('listitem')
    .filter({ hasText: original })
    .getByRole('button', { name: 'Tirar este import' })
    .click()
}

async function openOlgaImports(page: Page, info: TestInfo) {
  // A Pessoa's imports are on her page, under Pessoas.
  await openVia(page, 'Amigos', 'Pessoas')
  await page.getByRole('link', { name: /Olga/ }).click()
  await expect(page).toHaveURL(/\/pessoas\/olga$/)
  await section(page, 'Notas')
    .getByRole('link', {
      name: 'Importar e exportar',
    })
    .click()
  await expect(page).toHaveURL(/\/pessoas\/olga\/importar$/)
  await expect(
    page.getByRole('heading', { name: 'Importar e exportar: Olga' }),
  ).toBeVisible()
  // Nothing imported: the guided flow is the page, and Olga's diary needs
  // her yes.
  await expect(section(page, 'Arquivos e perfis')).toHaveCount(0)
  await expect(section(page, RESULTS)).toHaveCount(0)
  // Its row opens the Letterboxd steps (#1421).
  await expect((await profile(page)).getByRole('checkbox')).toHaveCount(1)
  await expect(
    section(page, 'Do Letterboxd').getByRole('link', {
      name: 'Abrir letterboxd.com/settings/data',
    }),
  ).toHaveAttribute('href', 'https://letterboxd.com/settings/data/')
  await snap(page, info, 'importar-pessoa-vazia')
}

/** Gives the section of what came in. */
async function importOlgaZip(page: Page, info: TestInfo) {
  await upload(page, 'letterboxd-olga.zip', folderZip('letterboxd/olga'))
  await expect(notice(page)).toContainText(
    'O ZIP do Letterboxd entrou: entraram',
  )
  await expect(section(page, 'Arquivos e perfis')).toContainText(
    'letterboxd-olga.zip',
  )
  const letterboxd = section(page, RESULTS)
  await expect(letterboxd).toContainText('Letterboxd: 10 filmes')
  await expect(letterboxd).toContainText(
    '2 filmes a gente não achou sozinho: diga qual é.',
  )
  await snap(page, info, 'importar-letterboxd')
  return letterboxd
}

/** Refuses what is not a film, confirms Vento Norte, takes it back and
 * confirms it again; gives the section of Filme Perdido. */
async function confirmInQueue(page: Page, info: TestInfo, letterboxd: Locator) {
  await letterboxd.getByRole('link', { name: 'Dizer qual é' }).click()
  await expect(page).toHaveURL(/\/meu-gosto\/fila\?de=olga$/)
  const wind = section(page, 'Vento Norte (2020)')
  const lost = section(page, 'Filme Perdido (2001)')
  await expect(wind).toContainText('Nordwind')
  await expect(lost).toContainText('Conta no gosto de Olga')
  // The Nota Olga's file gave Vento Norte, 3.5 of 5 (#932).
  await expect(wind).toContainText('Olga deu 3,5 estrelas · do Letterboxd')
  await snap(page, info, 'fila')

  // Something that is not a film: the queue says why, and nothing changes.
  // No suggestion for it: the search is already open (#1292).
  await expect(lost.getByText('Qual é este filme?')).toBeVisible()
  const confirmLost = lost.getByRole('form', {
    name: 'Confirmar Filme Perdido (2001)',
  })
  await confirmLost.getByLabel(/^Link ou ID/).fill('um filme qualquer')
  await confirmLost.getByRole('button', { name: 'Confirmar' }).click()
  await expect(page).toHaveURL(/\/meu-gosto\/fila\?erro=filme&de=olga$/)
  await expect(page.getByRole('alert')).toContainText('Cole um link')

  // Each suggestion says its director, runtime and country (#274).
  await wind
    .getByRole('button', {
      name: /^É este: Vento Norte \(2020\), Direção: Helena Prado/,
    })
    .click()
  await expect(notice(page)).toHaveText(
    'Pronto, as Notas de Vento Norte (2020) entraram.',
  )
  await expect(section(page, 'Vento Norte (2020)')).toHaveCount(0)
  // Taken back, it waits again; then confirmed for good.
  await page
    .getByRole('button', {
      name: 'Desfazer a decisão sobre Vento Norte (2020)',
    })
    .click()
  await expect(notice(page)).toHaveText(
    'Vento Norte (2020) voltou para a fila.',
  )
  await section(page, 'Vento Norte (2020)')
    .getByRole('button', {
      name: /^É este: Vento Norte \(2020\), Direção: Helena Prado/,
    })
    .click()
  await expect(section(page, 'Vento Norte (2020)')).toHaveCount(0)
  return lost
}

async function dropAndSearchAgain(page: Page, info: TestInfo, lost: Locator) {
  // Searched again while a film still waits: an empty queue has no
  // "Procurar de novo" (#348).
  const reprocess = page.getByRole('form', { name: 'Procurar de novo' })
  await reprocess.getByRole('button').click()
  await expect(notice(page)).toContainText('Procurei de novo')

  await lost
    .getByRole('button', { name: 'Não é filme: Filme Perdido (2001)' })
    .click()
  await expect(notice(page)).toHaveText('Filme Perdido (2001) saiu da fila.')
  const queue = await engineRun((engine) => engine.run(viewQueue))
  expect(queue.items.map((i) => i.name)).not.toContain('Filme Perdido')
  expect(queue.items.map((i) => i.name)).not.toContain('Vento Norte')
  await expect(reprocess).toHaveCount(0)
  await snap(page, info, 'fila-decidida')
}

async function readRssAndRemoveZip(page: Page, info: TestInfo) {
  await page.goto('/importar/olga')
  // Nothing waits for her: no count of zero (#1363) and no film asks to be
  // solved.
  await expect(section(page, RESULTS)).not.toContainText('a gente não achou')
  await expect(page.getByRole('link', { name: 'Dizer qual é' })).toHaveCount(0)

  // Her RSS, with her consent. Its TMDB ids would resolve Vento Norte for
  // everyone, so it comes after the queue.
  const rss = await profile(page)
  await rss
    .getByLabel(/^Nome do perfil no Letterboxd/)
    .fill('https://letterboxd.com/olga_farol/')
  await rss
    .getByRole('checkbox', { name: /^Olga concordou que o Finder leia/ })
    .check()
  await rss.getByRole('button', { name: 'Ler o perfil' }).click()
  await expect(notice(page)).toContainText('Perfil do Letterboxd lido')
  await expect(section(page, 'Arquivos e perfis')).toContainText('@olga_farol')
  await snap(page, info, 'importar-rss')
  await removeImport(page, 'letterboxd-olga.zip')
  await expect(notice(page)).toContainText('Import tirado')
  expect((await importsOf('olga')).imports.map((i) => i.kind)).toEqual([
    'letterboxd-rss',
  ])
}

test('the Dono imports a Letterboxd ZIP and works the queue', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the queue is shared: one project')
  await addPerson('Olga')
  await loginAsBruno(page)
  await openOlgaImports(page, info)
  const letterboxd = await importOlgaZip(page, info)
  const lost = await confirmInQueue(page, info, letterboxd)
  await dropAndSearchAgain(page, info, lost)
  await readRssAndRemoveZip(page, info)
})

test('the Dono imports a Trakt ZIP; a ZIP of neither and a profile that does not exist say so', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her file')
  await addPerson('Lia')
  await loginAsBruno(page)
  await page.goto('/importar/lia')

  await upload(page, 'outro.zip', zipOf([['notas.csv', 'Nome,Nota\n']]))
  // The refusal shows under the upload that sent it.
  await expect(
    page.getByRole('form', { name: LETTERBOXD_UPLOAD }).getByRole('alert'),
  ).toContainText(
    'Esse arquivo não é do Letterboxd, do Trakt, do IMDb, do Simkl, do TV Time nem da Netflix.',
  )

  await upload(
    page,
    'trakt-lia.zip',
    folderZip('trakt', 'trakt-export/'),
    'application/zip',
    'outro',
  )
  await expect(notice(page)).toHaveText(
    // The film of the history has a Nota too: no Já visto alone (#274).
    // The fixture's Séries de TV count apart from the films (#514).
    'O ZIP do Trakt entrou: entraram 2 Notas novas. Séries de TV: entraram 2 séries e 5 episódios.',
  )
  await expect(section(page, RESULTS)).not.toContainText('Letterboxd:')
  // The card counts by film, as the notice (#274).
  // Every count said (#932).
  await expect(section(page, RESULTS)).toContainText(
    'Trakt: 2 Notas, nenhum Já visto sem Nota e nenhum filme na watchlist',
  )
  // Right after the import, the sources wait under "Importar mais"
  // (#1421), each file field named (#932).
  await expect(
    page.locator('summary').filter({ hasText: /^Importar mais$/ }),
  ).toBeVisible()
  await expect(
    page.getByLabel('ZIP do Letterboxd', { exact: true }),
  ).toBeAttached()
  await snap(page, info, 'importar-trakt')

  const rss = await profile(page)
  await rss.getByLabel(/^Nome do perfil no Letterboxd/).fill('@ninguem_aqui')
  await rss
    .getByRole('checkbox', { name: /^Lia concordou que o Finder leia/ })
    .check()
  await rss.getByRole('button', { name: 'Ler o perfil' }).click()
  await expect(
    page.getByRole('form', { name: PROFILE }).getByRole('alert'),
  ).toContainText('O Letterboxd não tem um perfil com esse nome')

  await removeImport(page, 'trakt-lia.zip')
  await expect(notice(page)).toHaveText(
    'Import tirado: o que só ele trazia saiu do gosto.',
  )
  expect((await importsOf('lia')).imports).toEqual([])
})

test('the Dono imports an IMDb ratings CSV', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Nina is the desktop’s')
  await addPerson('Nina')
  await loginAsBruno(page)
  await page.goto('/importar/nina')

  await upload(
    page,
    'ratings.csv',
    readFileSync(join(FIXTURE, 'imdb/vera.csv')),
    'text/csv',
    'outro',
  )
  await expect(notice(page)).toHaveText(
    'O CSV do IMDb entrou: entraram 3 Notas novas. 1 filme ficou de fora: o Catálogo do Finder não tem.',
  )
  await expect(section(page, RESULTS)).toContainText('IMDb: 3 Notas')
  await snap(page, info, 'importar-imdb')
  expect((await importsOf('nina')).imdb).toEqual({ ratings: 3, watchlist: 0 })
})

test('the Dono imports an IMDb Watchlist CSV', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her file')
  await addPerson('Tales')
  await loginAsBruno(page)
  await page.goto('/importar/tales')

  await upload(
    page,
    'WATCHLIST.csv',
    readFileSync(join(FIXTURE, 'imdb/teo-watchlist.csv')),
    'text/csv',
    'outro',
  )
  await expect(notice(page)).toHaveText(
    'O CSV do IMDb entrou: entraram 1 filme na watchlist. 1 filme ficou de fora: o Catálogo do Finder não tem.',
  )
  await expect(section(page, RESULTS)).toContainText(
    // Every count said (#932).
    'IMDb: nenhuma Nota, nenhum Já visto sem Nota e 1 filme na watchlist',
  )
  await snap(page, info, 'importar-imdb-watchlist')
  expect((await importsOf('tales')).imdb).toEqual({ ratings: 0, watchlist: 1 })
})

test('the Dono maps another CSV, sees its preview and imports it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Celia is the desktop’s')
  await addPerson('Celia')
  await loginAsBruno(page)
  await page.goto('/importar/celia')

  await openSource(page, 'Outro site ou planilha')
  const form = page.getByRole('form', { name: 'Outro CSV' })
  await expect(async () => {
    await form.locator('input[type=file]').setInputFiles({
      name: 'lista.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        JSON.stringify({
          lists: [{ series_id: 123, series_type: 0, status: 2 }],
          messages: ['private'],
        }),
      ),
    })
    await expect(form.getByText('Esse arquivo não é um CSV.')).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await expect(form.getByRole('combobox')).toHaveCount(0)
  await expect(form.getByRole('button', { name: 'Ver a prévia' })).toHaveCount(
    0,
  )
  const file = {
    name: 'planilha.csv',
    mimeType: 'text/csv',
    // The film outside the Catálogo has its IMDb id: by its title alone it
    // would wait in the queue, which the desktop's Letterboxd test needs
    // empty when it decides Olga's films.
    buffer: Buffer.from(
      [
        'Título;Ano;Nota;Data;IMDb',
        'O Farol de Areia;2012;8;05/03/2025;',
        'Maré Baixa;2016;10;2025-03-06;',
        'Um Filme Que Ninguém Fez;1999;7;2025-03-07;tt0000001',
      ].join('\n'),
    ),
  }
  // A file picked before the page hydrates is never read on a busy machine:
  // pick it again until its columns show.
  await expect(async () => {
    await form.locator('input[type=file]').setInputFiles(file)
    await expect(
      form.getByRole('combobox', { name: 'Título', exact: true }),
    ).toHaveValue('Título', { timeout: 1000 })
  }).toPass()
  await form.getByRole('button', { name: 'Ver a prévia' }).click()
  const preview = form.getByRole('table')
  await expect(preview).toContainText('O Farol de Areia (2012)')
  await expect(preview).toContainText('fora do Catálogo')
  await snap(page, info, 'importar-csv-previa', form)
  // The preview wrote nothing.
  expect((await importsOf('celia')).imports).toEqual([])

  await form.getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(notice(page)).toHaveText(
    'O CSV entrou: entraram 2 Notas novas. 1 filme ficou de fora: o Catálogo do Finder não tem.',
  )
  await expect(section(page, RESULTS)).toContainText('Outro CSV: 2 Notas')
  await snap(page, info, 'importar-csv')
  expect((await importsOf('celia')).csv).toMatchObject({ ratings: 2 })
})

test('the Dono imports a Simkl backup ZIP', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her file')
  await addPerson('Sara')
  await loginAsBruno(page)
  await page.goto('/importar/sara')

  const backup: unknown = JSON.parse(
    readFileSync(join(FIXTURE, 'simkl/SimklBackup.json'), 'utf8'),
  )
  if (!backup || typeof backup !== 'object' || Array.isArray(backup))
    throw new Error('Invalid Simkl fixture')

  await upload(
    page,
    'SimklBackup.zip',
    zipOf([
      [
        'SimklBackup.json',
        JSON.stringify({
          ...backup,
          shows: [
            {
              show: { ids: { imdb: 'tt9050701' } },
              user_rating: 8,
              seasons: [
                {
                  number: 1,
                  episodes: [{ number: 1, watched_at: '2026-11-03T14:00:00Z' }],
                },
              ],
            },
          ],
        }),
      ],
    ]),
    'application/zip',
    'outro',
  )
  await expect(notice(page)).toHaveText(
    /^O backup do Simkl entrou: entraram 3 Notas novas.* 2 filmes ficaram de fora: o Catálogo do Finder não tem\. Séries de TV: entraram .* e 1 episódio\./,
  )
  await expect(section(page, RESULTS)).toContainText(
    'Simkl: 3 Notas, 2 Já vistos sem Nota e 1 filme na watchlist',
  )
  await snap(page, info, 'importar-simkl')
  expect((await importsOf('sara')).simkl).toEqual({
    ratings: 3,
    seen: 2,
    watchlist: 1,
  })
})

test('the Dono imports a TV Time backup', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Ravi is the desktop’s')
  await addPerson('Ravi')
  await loginAsBruno(page)
  await page.goto('/importar/ravi')

  // The Liberator's films that name their tconst: none for the shared queue.
  const movies = (
    JSON.parse(
      readFileSync(join(FIXTURE, 'tvtime/liberator/movies.json'), 'utf8'),
    ) as { id: { imdb: string } }[]
  ).filter((movie) => movie.id.imdb.startsWith('tt'))
  await upload(
    page,
    'tv-time-export.zip',
    zipOf([['movies.json', JSON.stringify(movies)]]),
    'application/zip',
    'outro',
  )
  await expect(notice(page)).toHaveText(
    /^O backup do TV Time entrou: entraram 2 Notas novas.* 1 filme ficou de fora: o Catálogo do Finder não tem\.$/,
  )
  await expect(section(page, RESULTS)).toContainText(
    'TV Time: 2 Notas, 1 Já visto sem Nota e 1 filme na watchlist',
  )
  await snap(page, info, 'importar-tvtime')
  expect((await importsOf('ravi')).tvtime).toEqual({
    ratings: 2,
    seen: 3,
    stated: 0,
    watchlist: 1,
  })
})

test('the Dono imports a Netflix viewing history', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Nadia is the desktop’s')
  await addPerson('Nadia')
  await loginAsBruno(page)
  await page.goto('/importar/nadia')

  // The fixture's history without the titles that wait in the shared
  // queue: two films and two series episodes.
  const history = readFileSync(
    join(FIXTURE, 'netflix/NetflixViewingHistory.csv'),
    'utf8',
  )
    .split(/\r?\n/)
    .filter((line) => !/Reprise|Ninguém/.test(line))
    .join('\n')
  await upload(
    page,
    'NetflixViewingHistory.csv',
    Buffer.from(history),
    'text/csv',
    'outro',
  )
  await expect(notice(page)).toHaveText(
    'O histórico da Netflix entrou: entraram 2 Já vistos novos. 2 episódios de série ficaram de fora.',
  )
  await expect(section(page, RESULTS)).toContainText(
    'Netflix: nenhuma Nota, 2 Já vistos sem Nota',
  )
  await snap(page, info, 'importar-netflix')
  expect((await importsOf('nadia')).netflix).toEqual({
    ratings: 0,
    seen: 3,
    stated: 0,
    watchlist: 0,
    series: 2,
  })
})

// The mutation tests cover anonymous access, consent and foreign origins.
test('the Dono’s own page asks no consent for her profile', async ({
  page,
}) => {
  await loginAsBruno(page)
  // The old address of his imports leads to Meu gosto's.
  await page.goto('/importar/bruno')
  await expect(page).toHaveURL(/\/meu-gosto\/importar$/)
  const rss = await profile(page)
  await expect(rss.getByLabel(/^Nome do perfil no Letterboxd/)).toBeVisible()
  await expect(rss.getByRole('checkbox')).toHaveCount(0)
})

test('a name no Pessoa has says so', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/importar/ninguem')
  await expect(page.getByRole('alert')).toContainText(
    'Nenhuma Pessoa com esse nome',
  )
})

// The rating screen (#144), the Import's twin for a Dona with no Letterboxd
// nor Trakt: the guide sends her to the Galeria's rating mode (#571), which
// Dar notas is too (#1508): she rates two films from it filtered, with no
// reload, and Pronto writes them to her file in one go. Each project has
// its own Dona, so the other tests never see her Notas.
test('a Dona with no history is sent to the rating mode, and rates from it filtered', async ({
  page,
}, info) => {
  const slug = `nina-${info.project.name}`
  const email = `${slug}@example.org`
  await addOwner(`Nina ${info.project.name}`, email)
  await loginAs(page, email)
  await page.getByRole('link', { name: 'Dar notas' }).click()
  await expect(page).toHaveURL(/\/explorar\?avaliar=1&visto=nao$/)

  // Dar notas is that page (#1508): she rates from it filtered, by the
  // title search and a quick chip, and the Pronto bar stays.
  await page.goto('/meu-gosto/notas')
  await expect(page).toHaveURL(/\/explorar\?avaliar=1&visto=nao$/)
  const grid = page.getByRole('list', { name: 'Títulos' })
  const strip = page.getByRole('dialog', { name: /^Nota de / })
  const rate = async (film: string, rating: string) => {
    const cover = grid.getByRole('link', { name: film })
    await expect(async () => {
      await cover.click()
      await expect(strip).toBeVisible({ timeout: 1000 })
    }).toPass()
    await strip
      .getByRole('button', { name: `${rating} de 5 estrelas`, exact: true })
      .click()
    await expect(cover).toHaveAccessibleName(
      new RegExp(`, Já vi · ${rating} de 5 estrelas$`),
    )
  }
  const search = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
  await reactHydrated(search)
  await search.fill('fronteira')
  await expect(page).toHaveURL(/[?&]q=fronteira/)
  await rate('Fronteira (2008)', '3')
  await search.fill('')
  await expect(page).not.toHaveURL(/[?&]q=/)
  await page
    .locator('button[aria-haspopup="menu"]')
    .filter({ hasText: /^Ano/ })
    .click()
  await page
    .getByRole('menu', { name: 'Ano' })
    .getByRole('menuitem', { name: 'anos 2010', exact: true })
    .click()
  await expect(page).toHaveURL(/[?&]decada=2010/)
  await rate('Pequenos Milagres (2019)', '4')
  await expect(page.getByText('2 notas a gravar')).toBeVisible()
  await snap(page, info, 'notas-rascunho')
  await page.getByRole('button', { name: 'Pronto' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: '2 notas salvas.' }),
  ).toBeVisible()
  const view = await engineRun((engine) => engine.run(personView(slug)))
  expect(
    (view.ratings ?? [])
      .map((r) => [r.filmId, r.rating])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  ).toEqual([
    ['tt9000401', 3],
    ['tt9000601', 4],
  ])
})

test.describe('upload validation', () => {
  test('an invalid zip shows the refusal in place', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/meu-gosto/importar')
    await upload(page, 'outro.zip', zipOf([['notas.csv', 'Nome,Nota\n']]))
    await expect(page.getByRole('alert')).toContainText(
      'Esse arquivo não é do Letterboxd, do Trakt, do IMDb, do Simkl, do TV Time nem da Netflix.',
    )
  })
})

test('Importar records a saga, and then shows its films as already seen', async ({
  page,
}, info) => {
  const name = ownName('Nina')
  const slug = name.toLowerCase().replace(' ', '-')
  const email = `${slug}@example.org`
  await addOwner(name, email)
  await loginAs(page, email)
  // Meu gosto leads to Importar, where the Sagas are (#3174).
  await page.goto('/meu-gosto/importar')
  const picker = section(page, 'Viu uma saga? Marque de uma vez')
  const cover = picker.getByRole('button', {
    name: 'Trilogia do Cais, 4 filmes',
  })
  await reactHydrated(cover)
  await cover.click()
  const sheet = page.getByRole('dialog', { name: 'Trilogia do Cais' })
  await sheet.getByRole('button', { name: 'Próximo' }).click()
  await sheet
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  await sheet.getByRole('button', { name: 'Gravar', exact: true }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'de Trilogia do Cais' }),
  ).toHaveText('4 filmes de Trilogia do Cais marcados como vistos.')

  await page.reload()
  await reactHydrated(cover)
  await snap(page, info, 'importar-saga-capas')
  await cover.click()
  await expect(
    page
      .getByRole('dialog', { name: 'Trilogia do Cais' })
      .getByRole('button', { name: /, já visto$/u }),
  ).toHaveCount(4)
})

test('a Pessoa previews an anime list before bringing it in', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1200 })
  await addPerson('Ami')
  await loginAsBruno(page)
  await page.goto('/importar/ami')
  await openSource(page, 'Outro site ou planilha')
  const input = page.getByLabel('Lista de anime', { exact: true })
  await input.setInputFiles({
    name: 'kitsu-private-anime.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(
      '<myanimelist><myinfo><user_export_type>1</user_export_type></myinfo><anime><series_animedb_id>7654321</series_animedb_id><my_status>Dropped</my_status></anime><manga><manga_title>private</manga_title></manga></myanimelist>',
    ),
  })
  await page.getByRole('button', { name: 'Ver prévia da lista' }).click()
  await expect(page.getByText('Prévia · Nada foi salvo')).toBeVisible()
  await expect(page.getByText(/Mangás ignorados: 1/)).toBeVisible()
  await expect(page.getByText(/private/)).toHaveCount(0)
  if (process.env.E2E_SCREENSHOTS)
    await page
      .locator('#outros')
      .locator('../..')
      .screenshot({
        path: join(process.env.E2E_SCREENSHOTS, 'lane7-after.png'),
      })
  await page.getByRole('button', { name: 'Confirmar importação' }).click()
  await expect(page.getByText('Lista importada')).toBeVisible()
  await input.setInputFiles({
    name: 'private.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        lists: [{ series_type: 0, series_id: 912378, status: 2, score: 4 }],
        messages: ['private'],
      }),
    ),
  })
  await page.getByRole('button', { name: 'Ver prévia da lista' }).click()
  const scale = page.getByRole('button', { name: '5 pontos' })
  await expect(scale).toBeVisible()
  if (process.env.E2E_SCREENSHOTS)
    await page
      .locator('#outros')
      .locator('../..')
      .screenshot({
        path: join(process.env.E2E_SCREENSHOTS, 'anilist-scale.png'),
      })
  await scale.click()
  await expect(page.getByText('Prévia · Nada foi salvo')).toBeVisible()
  await expect(page.getByText(/private/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Confirmar importação' }).click()
  await expect(page.getByText('Lista importada')).toBeVisible()
  if (process.env.E2E_SCREENSHOTS) {
    await page.goto('/privacidade')
    await page
      .locator('p')
      .filter({ hasText: 'guardamos o arquivo enviado' })
      .screenshot({
        path: join(process.env.E2E_SCREENSHOTS, 'lane7-privacy-after.png'),
      })
  }
})

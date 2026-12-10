import { readFileSync } from 'node:fs'
import {
  exportRatings,
  personVeto,
  recordSeenBatch,
  type ExportFormat,
} from '@filmes/engine'
import { type Page } from '@playwright/test'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  notice,
  openVia,
  section,
  test,
} from './support'

/** The file the engine writes for `person`, over the same fixture copy the
 * app serves. */
const engineFile = async (person: string, format: ExportFormat) =>
  (await engineRun((engine) => engine.run(exportRatings(person, format))))
    .content

const LINKS: Record<ExportFormat, string> = {
  imdb: 'Baixar o CSV das Notas (formato do IMDb)',
  letterboxd: 'Baixar o CSV do diário',
  'letterboxd-watchlist': 'Baixar o CSV da watchlist',
}

/** Opens Levar daqui from the Notas section of the page on screen:
 * Importar e exportar (#1301), then its link at the foot (#1421). */
async function openImportExport(page: Page) {
  await section(page, 'Notas')
    .getByRole('link', { name: 'Importar e exportar' })
    .click()
  await page.getByRole('link', { name: 'Levar daqui para outro app' }).click()
}

/** Downloads the CSV from Levar daqui, reached from the page on screen,
 * and checks it is the engine's, byte for byte. */
async function download(
  page: Page,
  slug: string,
  format: ExportFormat = 'imdb',
) {
  await openImportExport(page)
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: LINKS[format] }).click(),
  ])
  expect(file.suggestedFilename()).toBe(`filmes-${slug}-${format}.csv`)
  const saved = readFileSync(await file.path(), 'utf8')
  expect(saved).toBe(await engineFile(slug, format))
  expect(saved.split('\r\n').length).toBeGreaterThan(2)
}

test('the Dono downloads her own IMDb CSV and a Pessoa’s, equal to the engine’s', async ({
  page,
}) => {
  await loginAsBruno(page)
  await openVia(page, 'Você', 'Meu gosto')
  await download(page, 'bruno')
  await expect(page).toHaveURL(/\/meu-gosto\/levar$/)

  await openVia(page, 'Amigos', 'Pessoas')
  await page.getByRole('link', { name: /Iara/ }).click()
  await download(page, 'iara')
  await expect(page).toHaveURL(/\/pessoas\/iara\/levar$/)
})

test('the Dono downloads a Pessoa’s Letterboxd CSV, equal to the engine’s', async ({
  page,
}) => {
  await loginAsBruno(page)
  await openVia(page, 'Amigos', 'Pessoas')
  await page.getByRole('link', { name: /Iara/ }).click()
  await download(page, 'iara', 'letterboxd')
  await expect(page).toHaveURL(/\/pessoas\/iara\/levar$/)
})

test('a Pessoa that is gone sends the Dono back to Pessoas with the reason', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/exportar/imdb.csv?pessoa=ninguem')
  await expect(page).toHaveURL(/\/pessoas\?erro=baixar$/)
  await expect(page.getByRole('alert')).toContainText(
    'Não deu para baixar o CSV: essa Pessoa não existe mais.',
  )
})

test('a download that fails shows the page with the reason, not a file', async ({
  page,
}) => {
  await loginAsBruno(page)
  await openVia(page, 'Você', 'Meu gosto')
  await openImportExport(page)
  // The login ran out while the page was open: the link goes to log in.
  // The page first ends what it still reads behind it: a read that lands
  // after the cookies are gone fails with "Dono required", and the page
  // gives way to "Esta página não abriu" before the click.
  await page.waitForLoadState('networkidle')
  await page.context().clearCookies()
  await page.getByRole('link', { name: LINKS.imdb }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await expect(
    page.getByRole('link', { name: 'Entrar com Google' }),
  ).toBeVisible()
})

test('the old export page is Levar daqui', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/exportar')
  await expect(page).toHaveURL(/\/meu-gosto\/levar$/)
})

test('the download needs a Dono', async ({ request }) => {
  for (const path of [
    'imdb.csv?pessoa=bruno',
    'letterboxd.csv?pessoa=bruno',
    'letterboxd-watchlist.csv?pessoa=bruno',
    'letterboxd-lista.csv?lista=0123456789',
  ]) {
    const response = await request.get(`/exportar/${path}`, {
      maxRedirects: 0,
    })
    expect(response.status()).toBe(303)
    expect(response.headers()['location']).toBe('/entrar')
  }
})

test('Meu gosto downloads all her data as a ZIP (#605)', async ({ page }) => {
  await loginAsBruno(page)
  await openVia(page, 'Você', 'Meu gosto')
  await page
    .getByRole('navigation', { name: 'Partes de Meu gosto' })
    .getByRole('link', { name: 'Dados' })
    .click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    section(page, 'Seus dados')
      .getByRole('link', { name: 'Baixar meus dados' })
      .click(),
  ])
  expect(file.suggestedFilename()).toMatch(
    /^filmes-meus-dados-\d{4}-\d{2}-\d{2}\.zip$/,
  )
  const saved = readFileSync(await file.path())
  expect(saved.subarray(0, 2).toString()).toBe('PK')
  expect(saved.includes('people/bruno.md')).toBe(true)
})

test('a package uploaded on Meu gosto is previewed, then restored (#642)', async ({
  page,
}) => {
  // Two Donos of this project alone: mobile and desktop share the copy.
  const project = test.info().project.name
  const from = `pacote-${project}`
  await addOwner(`Pacote ${project}`, `${from}@example.org`)
  await addOwner(`Destino ${project}`, `destino-${project}@example.org`)
  await engineRun((engine) =>
    engine.run(
      personVeto({ person: from, text: 'nunca mais', target: 'tt9000602' }),
    ),
  )
  await engineRun((engine) =>
    engine.run(
      recordSeenBatch({
        person: from,
        films: [{ film: 'tt9000101', rating: 8 }, { film: 'tt9000201' }],
      }),
    ),
  )
  await loginAs(page, `${from}@example.org`)
  await openVia(page, 'Você', 'Meu gosto')
  await page
    .getByRole('navigation', { name: 'Partes de Meu gosto' })
    .getByRole('link', { name: 'Dados' })
    .click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    section(page, 'Seus dados')
      .getByRole('link', { name: 'Baixar meus dados' })
      .click(),
  ])
  // The download's path has no extension; the picker wants a .zip.
  const zip = {
    name: file.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: readFileSync(await file.path()),
  }
  await page.context().clearCookies()

  await loginAs(page, `destino-${project}@example.org`)
  await openVia(page, 'Você', 'Meu gosto')
  await page
    .getByRole('navigation', { name: 'Partes de Meu gosto' })
    .getByRole('link', { name: 'Dados' })
    .click()
  const upload = page.getByRole('form', { name: 'Restaurar de um pacote' })
  await upload.locator('input[type=file]').setInputFiles(zip)
  await upload.getByRole('button', { name: 'Ver o que entra' }).click()

  const preview = page.getByRole('form', { name: 'O que entra no seu gosto' })
  await expect(preview).toContainText('O pacote é de outra conta')
  await expect(preview.getByRole('listitem').first()).toContainText('Já vistos')
  await preview.getByRole('button', { name: 'Restaurar' }).click()

  await expect(page).toHaveURL(/\/meu-gosto\?restauro=feito/)
  await expect(notice(page)).toHaveText(
    'Pacote restaurado. O gosto dele já está no seu.',
  )

  // The same package again brings nothing new.
  await upload.locator('input[type=file]').setInputFiles(zip)
  await upload.getByRole('button', { name: 'Ver o que entra' }).click()
  await expect(preview).toContainText('Nada novo')
  await expect(preview.getByRole('button', { name: 'Restaurar' })).toHaveCount(
    0,
  )
})

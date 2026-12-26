// The Parecidos of a title past the tab's first ones (#3841), over the build and on the fixture copy: the list that
// reads on to 100, Explorar's filters in the address, and Back to them and to the scroll. What it shows is the story's
// (`src/ui/screens/filme.stories.tsx`), and which titles, the engine's test (`similar-list.test.ts`).

import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import {
  engineRoot,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

const LETTERS = '/filme/tt9006701'

/** Titles more alike to it than the fixture's three. */
function inventAlike() {
  const db = new DatabaseSync(join(engineRoot(), 'filmes.sqlite'), {
    timeout: 5000,
  })
  const film = db.prepare(
    `INSERT OR IGNORE INTO filmes (id, titulo, ano, duracao_min, votos, nota_imdb, kind)
     VALUES (?, ?, 2015, 100, ?, 7, 'film')`,
  )
  const genre = db.prepare(
    "INSERT OR IGNORE INTO generos_imdb (filme_id, ordem, genero) VALUES (?, 1, 'Drama')",
  )
  const neighbour = db.prepare(
    `INSERT OR IGNORE INTO vizinhos (filme_id, vizinho_id, base, ambos, fonte, data, fato_id)
     VALUES ('tt9006701', ?, 500, ?, 'MovieLens ml-32m', '2023-10-13', ?)`,
  )
  db.exec('BEGIN IMMEDIATE')
  for (let n = 1; n <= 110; n++) {
    const id = `tt93841${String(n).padStart(3, '0')}`
    film.run(id, `Carta ${n}`, 60_000 + n)
    genre.run(id)
    neighbour.run(id, 450 - n, `carta-${n}`)
  }
  db.exec('COMMIT')
  db.close()
}

const listIn = (within: Page | Locator) => within.locator('#parecidos')
const card = (within: Page | Locator, n: number) =>
  listIn(within).getByRole('link', { name: new RegExp(`^Carta ${n}\\b`) })

/** Scrolls until the card `n`, of a later read, is there. */
async function readTo(page: Page, n: number) {
  await expect(async () => {
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    )
    await expect(card(page, n)).toBeAttached({ timeout: 500 })
  }).toPass()
  await card(page, n).scrollIntoViewIfNeeded()
}

test(
  'Parecidos reads on, and Back finds the filters and the scroll',
  { tag: '@layout' },
  async ({ page }, info) => {
    inventAlike()
    await loginAsBruno(page)
    await page.goto(`${LETTERS}#parecidos`)
    await expect(listIn(page).getByRole('listitem')).toHaveCount(24)
    const seen = listIn(page).getByRole('link', { name: 'Já vi', exact: true })
    await reactHydrated(seen)
    await snap(page, info, 'parecidos-filtros')

    // The address says the filter.
    await seen.click()
    await expect(page).toHaveURL(`${LETTERS}?visto=sim#parecidos`)
    await expect(
      listIn(page).getByText('Nenhum parecido com esses filtros'),
    ).toBeVisible()
    await snap(page, info, 'parecidos-nenhum')
    await listIn(page).getByRole('button', { name: 'Limpar filtros' }).click()
    await expect(page).toHaveURL(`${LETTERS}#parecidos`)
    await listIn(page)
      .getByRole('button', { name: /^Filtros/ })
      .click()
    const panel = page.getByRole('dialog', { name: 'Filtros' })
    await panel.getByRole('button', { name: 'Drama', exact: true }).click()
    await panel.getByRole('button', { name: /^Ver \d+ títulos?$/ }).click()
    await expect(page).toHaveURL(`${LETTERS}?genero=Drama#parecidos`)

    await readTo(page, 60)
    await card(page, 60).click()
    // Drawn, not only in the address: a Back before that leaves the scroll at
    // the top.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Carta 60')
    await page.goBack()
    await expect(page).toHaveURL(`${LETTERS}?genero=Drama#parecidos`)
    await expect(card(page, 60)).toBeInViewport()
    await expect(
      listIn(page).getByRole('button', { name: 'Filtros · 1' }),
    ).toBeAttached()
  },
)

test('a shared link opens with its filters, for a visitor too', async ({
  page,
}) => {
  await page.goto(`${LETTERS}?genero=Family#parecidos`)
  // The third of the fixture, Rascunho, has another genre.
  await expect(listIn(page).getByRole('listitem')).toHaveText([
    /Tinta e Papel/,
    /Mesa de Domingo/,
  ])
})

test(
  'in the sheet, the filters open over it and the address stays',
  { tag: '@layout' },
  async ({ page }, info) => {
    inventAlike()
    await loginAsBruno(page)
    await page.goto('/explorar?q=cartas')
    const poster = page.getByRole('link', { name: /^Escrever Cartas/ })
    await reactHydrated(poster)
    await poster.click()
    const address = page.url()
    const sheet = page.getByRole('dialog', { name: 'Filme' })
    await sheet.getByRole('tab', { name: 'Parecidos' }).click()
    await expect(listIn(sheet).getByRole('listitem')).toHaveCount(24)
    await listIn(sheet)
      .getByRole('button', { name: /^Filtros/ })
      .click()
    const panel = page.getByRole('dialog', { name: 'Filtros' })
    await expect(panel).toBeVisible()
    await snap(page, info, 'parecidos-folha-filtros')
    // Esc closes the one on top alone.
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(sheet).toBeVisible()
    await listIn(sheet)
      .getByRole('button', { name: /^Filtros/ })
      .click()
    await panel.getByRole('button', { name: 'Drama', exact: true }).click()
    await panel.getByRole('button', { name: /^Ver \d+ títulos?$/ }).click()
    await expect(panel).toBeHidden()
    await expect(
      listIn(sheet).getByRole('button', { name: 'Filtros · 1' }),
    ).toBeVisible()
    expect(page.url()).toBe(address)
    await snap(page, info, 'parecidos-folha')
  },
)

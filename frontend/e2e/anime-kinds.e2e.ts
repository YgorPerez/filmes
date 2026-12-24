// Filmes, Séries and Anime outside Explorar (#3189): a Lista takes a title
// of any kind from its search, and its page and a name's cut by the kinds
// they have.

import { addOwner, expect, loginAs, reactHydrated, test } from './support'

const kindsOf = (page: import('@playwright/test').Page) =>
  page.getByRole('navigation', { name: 'Tipo de título' }).getByRole('link')

test('a Lista with an anime offers Anime, in Explorar’s three taps', async ({
  page,
}, info) => {
  const name = info.project.name === 'desktop' ? 'Noemi' : 'Otília'
  const email = `${info.project.name}-anime@example.org`
  await addOwner(name, email)
  await loginAs(page, email)
  await page.goto('/listas')
  const add = page.getByRole('button', { name: 'Nova Lista' })
  await reactHydrated(add)
  await add.click()
  await page
    .getByRole('dialog', { name: 'Nova Lista' })
    .getByRole('textbox', { name: 'Título' })
    .fill('Para maratonar')
  await page.getByRole('button', { name: 'Criar Lista' }).click()
  await expect(page).toHaveURL(/\/listas\/[^/?]+\?feito=criada$/)

  const field = page.getByRole('combobox', { name: 'Título para a Lista' })
  for (const title of ['Pequenos Espíritos', 'O Farol de Areia']) {
    await field.fill(title)
    await page.getByRole('option', { name: new RegExp(`^${title}`) }).click()
  }
  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page).toHaveURL(/\?feito=salva$/)
  await page.getByRole('link', { name: 'Ver como os outros veem' }).click()
  await expect(page).toHaveURL(/\/u\/[^/]+\/lista\/[^/?]+$/)

  const shown = page.getByRole('heading', { level: 2 })
  await expect(shown).toHaveText([/Pequenos Espíritos/, /O Farol de Areia/])
  await expect(kindsOf(page)).toHaveText(['Filmes', 'Séries', 'Anime'])
  const anime = kindsOf(page).filter({ hasText: 'Anime' })
  await reactHydrated(anime)
  await anime.click()
  await expect(page).toHaveURL(/\?tipo=anime$/)
  await expect(shown).toHaveText([/Pequenos Espíritos/])
  await anime.click()
  await expect(page).toHaveURL(/\?sem-tipo=anime$/)
  await expect(shown).toHaveText([/O Farol de Areia/])
  await anime.click()
  await expect(shown).toHaveCount(2)
})

test('a name with films and a série offers the two, and no Anime', async ({
  page,
}) => {
  await page.goto('/nome/Q9001902')
  await expect(kindsOf(page)).toHaveText(['Filmes', 'Séries'])
  const shows = kindsOf(page).filter({ hasText: 'Séries' })
  await reactHydrated(shows)
  await shows.click()
  await expect(page).toHaveURL('/nome/Q9001902?tipo=serie')
  await expect(
    page.getByRole('list', { name: 'Títulos' }).getByRole('link'),
  ).toHaveCount(1)
})

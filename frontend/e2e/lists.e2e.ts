// The Listas (#596, map #459): a Dona of each project (they share the copy)
// logs in, so her Conta makes her Perfil, and creates a Lista from Meu
// gosto's "Suas Listas". In the editor she puts three films in by the
// search, moves one up by a click and again by the keyboard, numbers it,
// writes a note, makes it public and saves. A visitor with no login opens
// it under her Perfil, in her order with the numbers and the note, and
// finds it on the Perfil; another Dona copies it to hers.

import { type Page } from '@playwright/test'
import {
  reactHydrated,
  addOwner,
  expect,
  loginAs,
  notice,
  snap,
  test,
} from './support'

/** The two Donas of the project: the one who writes the Lista and the
 * one who copies it. */
const donasOf = (project: string) =>
  project === 'desktop'
    ? {
        dona: { name: 'Paula', slug: 'paula', email: 'paula@example.org' },
        other: { name: 'Rita', email: 'rita@example.org' },
      }
    : {
        dona: { name: 'Quitéria', slug: 'quiteria', email: 'quit@example.org' },
        other: { name: 'Sônia', email: 'sonia@example.org' },
      }

/** The title of the form of a new Lista, behind the + (#2986). */
async function newList(page: Page) {
  const add = page.getByRole('button', { name: 'Nova Lista' })
  await reactHydrated(add)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await add.click()
  return page
    .getByRole('dialog', { name: 'Nova Lista' })
    .getByRole('textbox', { name: 'Título' })
}

/** Searches the Catálogo in the editor and puts the film in. */
async function putIn(page: Page, query: string, title: RegExp) {
  const field = page.getByRole('combobox', { name: 'Filme para a Lista' })
  await field.fill(query)
  await page.getByRole('option', { name: title }).click()
}

/** The films of the editor, in order. */
const editorFilms = (page: Page) =>
  // The search's results have a "Filmes" of their own.
  page.locator('#filmes').getByRole('heading', { level: 3 })

test('a Dona makes a ranked public Lista, a visitor reads it, another Dona copies it', async ({
  page,
  browser,
}, info) => {
  const { dona, other } = donasOf(info.project.name)
  await addOwner(dona.name, dona.email)
  await addOwner(other.name, other.email)
  await loginAs(page, dona.email)

  await page.goto('/meu-gosto/conta')
  await page.getByRole('link', { name: 'Suas Listas' }).click()
  await expect(page).toHaveURL(/\/listas$/)
  await expect(
    page.getByRole('heading', { name: 'Nenhuma Lista ainda' }),
  ).toBeVisible()
  await snap(page, info, 'lists-empty')
  const name = await newList(page)
  await expect(name).toBeFocused()
  await snap(page, info, 'create')
  await name.fill('Faróis e marés')
  await page.getByRole('button', { name: 'Criar Lista' }).click()
  await expect(page).toHaveURL(/\/listas\/[^/?]+\?feito=criada$/)
  await expect(notice(page)).toHaveText('Lista criada.')
  const editor = page.url().split('?')[0]!
  const id = decodeURIComponent(editor.split('/').at(-1)!)

  await putIn(page, 'Farol', /^O Farol de Areia/)
  await putIn(page, 'Maré', /^Maré Baixa/)
  await putIn(page, 'Cidade', /^Cidade de Vidro/)
  await expect(editorFilms(page)).toHaveText([
    /O Farol de Areia/,
    /Maré Baixa/,
    /Cidade de Vidro/,
  ])
  // Up by a click, then by the keyboard: the focus stays on the film.
  await page.getByRole('button', { name: /^Subir Cidade de Vidro/ }).click()
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('button', { name: /^Descer Cidade de Vidro/ }),
  ).toBeFocused()
  await page.getByRole('checkbox', { name: 'Numerada' }).check()
  // An empty note is folded behind "+ comentário" (#1044).
  await page
    .getByRole('button', {
      name: /^Escrever um comentário sobre O Farol de Areia/,
    })
    .click()
  await page
    .getByRole('textbox', { name: /^Comentário sobre O Farol de Areia/ })
    .fill('O farol no fim.')
  await page.getByRole('radio', { name: /^Pública/ }).check()
  await snap(page, info, 'list-editor')
  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page).toHaveURL(/\?feito=salva$/)
  await expect(notice(page).filter({ hasText: 'Lista salva.' })).toHaveText(
    'Lista salva.',
  )
  await expect(editorFilms(page)).toHaveText([
    '1ºCidade de Vidro (2018)',
    '2ºO Farol de Areia (2012)',
    '3ºMaré Baixa (2015)',
  ])

  await page.goto('/listas/' + id)
  await expect(page.getByText(`Editando como ${dona.name}`)).toBeVisible()
  await expect(editorFilms(page)).toHaveText([
    /Cidade de Vidro/,
    /O Farol de Areia/,
    /Maré Baixa/,
  ])
  await snap(page, info, 'editor')
  const visitor = await browser.newContext({
    viewport: page.viewportSize(),
    isMobile: info.project.name === 'mobile',
  })
  const anonymous = await visitor.newPage()
  const copier = await browser.newContext({
    viewport: page.viewportSize(),
    isMobile: info.project.name === 'mobile',
  })
  const rita = await copier.newPage()
  try {
    const response = await anonymous.goto(`/u/${dona.slug}/lista/${id}`)
    expect(response?.status()).toBe(200)
    expect(response?.headers()['x-robots-tag']).toBe('noindex')
    await expect(
      anonymous.getByRole('heading', { level: 1, name: 'Faróis e marés' }),
    ).toBeVisible()
    await expect(anonymous.getByRole('heading', { level: 2 })).toHaveText([
      '1º Cidade de Vidro (2018)',
      '2º O Farol de Areia (2012)',
      '3º Maré Baixa (2015)',
    ])
    await expect(anonymous.getByText('O farol no fim.')).toBeVisible()
    await expect(
      anonymous.getByRole('link', { name: `Perfil de ${dona.name}` }),
    ).toBeVisible()
    await expect(
      anonymous.getByRole('button', { name: 'Copiar para mim' }),
    ).toHaveCount(0)
    expect(await anonymous.content()).not.toContain(dona.email)
    await snap(anonymous, info, 'list-public')

    // The way back is her Perfil, at her Listas (#993).
    await anonymous
      .getByRole('link', { name: `Perfil de ${dona.name}` })
      .click()
    await expect(anonymous).toHaveURL(new RegExp(`/u/${dona.slug}#listas$`))
    await expect(
      anonymous.getByRole('link', { name: 'Faróis e marés' }),
    ).toBeVisible()
    await snap(anonymous, info, 'list-on-profile')

    await loginAs(rita, other.email)
    await rita.goto(`/u/${dona.slug}/lista/${id}`)
    await snap(rita, info, 'list-public-logged-in')
    await rita.getByRole('button', { name: 'Copiar para mim' }).click()
    await expect(rita).toHaveURL(/\/listas\/[^/?]+\?feito=copiada$/)
    await expect(notice(rita)).toContainText('Lista copiada')
    await expect(rita.getByRole('textbox', { name: 'Título' })).toHaveValue(
      'Faróis e marés',
    )
    await expect(rita.getByRole('radio', { name: /^Privada/ })).toBeChecked()
    await expect(editorFilms(rita)).toHaveCount(3)
    expect(rita.url()).not.toContain(encodeURIComponent(id))
    await reactHydrated(page.getByRole('textbox', { name: 'Título' }))
    await page.getByRole('radio', { name: /^Privada/ }).check()
    await page.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(notice(page).filter({ hasText: 'Lista salva.' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('radio', { name: /^Privada/ })).toBeChecked()
    for (const reader of [anonymous, rita]) {
      const refused = await reader.goto(`/u/${dona.slug}/lista/${id}`)
      expect(refused?.status()).toBe(404)
      expect(await reader.content()).not.toContain('O farol no fim.')
    }
  } finally {
    await visitor.close()
    await copier.close()
  }
})

// Leaving the editor with changes not saved (#968): "Listas" asks
// first, in a sheet (#1044), staying keeps the film just put in, and Salvar never asks.
test('the editor asks before leaving with changes not saved', async ({
  page,
}, info) => {
  const email = `teca-${info.project.name}@example.org`
  await addOwner(`Teca ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/listas')
  await (await newList(page)).fill('Para depois')
  await page.getByRole('button', { name: 'Criar Lista' }).click()
  await expect(page).toHaveURL(/\/listas\/[^/?]+\?feito=criada$/)

  // A search typed is not a change of the Lista.
  await page.getByRole('combobox', { name: 'Filme para a Lista' }).fill('Farol')
  await page.getByRole('option', { name: /^O Farol de Areia/ }).click()
  await expect(page.getByText('Há mudanças não salvas.')).toBeVisible()

  // The room's sheet asks (#1044), not the browser's confirm.
  const back = page.getByRole('link', { name: 'Listas', exact: true })
  await back.click()
  const sheet = page.getByRole('dialog', { name: 'Sair sem salvar?' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Continuar editando' }).click()
  await expect(sheet).toBeHidden()
  await expect(page).toHaveURL(/\/listas\/[^/?]+/)
  await expect(editorFilms(page)).toHaveText([/O Farol de Areia/])

  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(notice(page).filter({ hasText: 'Lista salva.' })).toHaveText(
    'Lista salva.',
  )
  await back.click()
  await expect(page).toHaveURL(/\/listas$/)
})

// The editor with the keyboard (#1107): Enter at once, before the search
// has answered, puts the first film in; two films with the whole title
// typed open the list instead; on desktop each film is one line.
test('Enter puts a film in before the answer, and asks between films of the same title', async ({
  page,
}, info) => {
  const email = `enter-${info.project.name}@example.org`
  await addOwner(`Enzo ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/listas')
  await (await newList(page)).fill('Noir essencial')
  await page.getByRole('button', { name: 'Criar Lista' }).click()
  await expect(page).toHaveURL(/\/listas\/[^/?]+\?feito=criada$/)

  const field = page.getByRole('combobox', { name: 'Filme para a Lista' })
  for (const [query, title] of [
    ['Maré Baixa', /Maré Baixa/],
    ['Cidade de Vidro', /Cidade de Vidro/],
    ['O Farol de Areia', /O Farol de Areia/],
  ] as const) {
    await field.fill(query)
    await field.press('Enter')
    await expect(editorFilms(page).last()).toHaveText(title)
    await expect(field).toHaveValue('')
  }

  // Two films are "Reprise" (2011 and 2004): Enter opens the list.
  await field.fill('Reprise')
  await field.press('Enter')
  await expect(page.getByRole('option', { name: /^Reprise/ })).toHaveCount(2)
  // The open list hides the page from a screen reader (Base UI): the rows
  // are counted by their markup.
  await expect(page.locator('#filmes h3')).toHaveCount(3)
  await field.press('ArrowDown')
  await field.press('ArrowDown')
  await field.press('Enter')
  await expect(editorFilms(page).last()).toHaveText('Reprise (2004)')

  if (info.project.name === 'desktop') {
    // One line a film: the title, "+ comentário" and Tirar side by side.
    const row = page.locator('[data-list-index="1"]')
    const box = await row.boundingBox()
    expect(box!.height).toBeLessThan(72)
    const title = await row.getByRole('heading').boundingBox()
    const remove = await row
      .getByRole('button', { name: /^Tirar Cidade de Vidro/ })
      .boundingBox()
    expect(Math.abs(remove!.y - title!.y)).toBeLessThan(box!.height)
    expect(remove!.x).toBeGreaterThan(title!.x + title!.width)
  }
  await snap(page, info, 'list-editor-rows')
})

test('creating and deleting a private list offline synchronizes on reconnect', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Clara', 'clara-edits@example.org')
  await loginAs(page, 'clara-edits@example.org')
  await page.goto('/listas')
  const title = page.getByRole('textbox', { name: 'Título' })
  const retry = page.getByRole('button', { name: 'Enviar alteração' })
  const offline = async (button: string, shot: string) => {
    await context.setOffline(true)
    await page.getByRole('button', { name: button }).click()
    await expect(retry).toBeVisible()
    await snap(page, info, shot)
    await context.setOffline(false)
    await expect(retry).toHaveCount(0)
    await page.goto('/listas')
  }
  await (await newList(page)).fill('No inverno')
  await offline('Criar Lista', 'lista-criar-pendente')
  await page.getByRole('link', { name: /^No inverno/ }).click()
  await reactHydrated(title)
  await expect(title).toHaveValue('No inverno')
  await page.getByText('Excluir esta Lista').click()
  await offline('Excluir de vez', 'lista-excluir-pendente')
  await expect(page).toHaveURL(/\/listas$/)
  await expect(page.getByRole('link', { name: 'No inverno' })).toHaveCount(0)
})

// A new Lista from a card's sheet (#2986): the form of Listas, then the page
// she was on; Listas shows it with the film.
test('a card puts its film in a new Lista', async ({ page }, info) => {
  const email = `caio-${info.project.name}@example.org`
  await addOwner(`Caio ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/explorar?q=farol')
  const dots = page.getByRole('button', { name: 'Opções: O Farol de Areia' })
  await reactHydrated(dots)
  await dots.click()
  const sheet = page.getByRole('dialog', { name: 'O Farol de Areia' })
  await sheet.getByRole('button', { name: 'Pôr numa nova Lista' }).click()
  await sheet.getByRole('textbox', { name: 'Título' }).fill('Faróis')
  await snap(page, info, 'card-new-list')
  await sheet.getByRole('button', { name: 'Criar Lista' }).click()
  await expect(
    sheet.getByText('Está na sua nova Lista “Faróis”.'),
  ).toBeVisible()

  await page.goto('/listas')
  const list = page.getByRole('link', { name: 'Faróis 1 filme, privada' })
  await expect(list).toBeVisible()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await snap(page, info, 'lists-cards')
  await list.click()
  await expect(editorFilms(page)).toHaveText([/O Farol de Areia/])
})

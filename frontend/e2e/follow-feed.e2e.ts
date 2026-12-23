// Seguir and the Feed (#599, map #459): two Donas of each project (they
// share the copy) log in, so their Contas make their Perfis. The second
// writes a public watch with what she thought through the engine, and sees no button on
// her own Perfil. The first opens it, follows it, finds herself on its followers' page and sees the
// entry on `/feed` (the tab); then she unfollows, and the Feed is empty
// again, with the hint.

import {
  addOwner,
  expect,
  loginAs,
  notice,
  openFriendsMenu,
  reactHydrated,
  snap,
  tab,
  test,
  writeWatch,
} from './support'
import type { Locator, Page } from '@playwright/test'

/** The two Donas of the project: who follows, and whom. */
const donasOf = (project: string) =>
  project === 'desktop'
    ? [
        { name: 'Paula', slug: 'paula', email: 'paula@example.org' },
        { name: 'Quitéria', slug: 'quiteria', email: 'quiteria@example.org' },
      ]
    : [
        { name: 'Renata', slug: 'renata', email: 'renata@example.org' },
        { name: 'Sônia', slug: 'sonia', email: 'sonia@example.org' },
      ]

const WRITEUP = 'Fui sem saber nada, e o farol me pegou.'

/** Her public watch with what she thought, once. */
const writeEntry = (slug: string) =>
  writeWatch(slug, {
    film: 'tt9000101',
    watched: '2026-11-17',
    rating: 9,
    text: WRITEUP,
  })

test('she follows a Perfil, sees its entry on the Feed, and unfollows', async ({
  page,
  browser,
}, info) => {
  const [reader, writer] = donasOf(info.project.name)
  if (!reader || !writer) throw new Error('no Donas')
  for (const dona of [reader, writer]) await addOwner(dona.name, dona.email)
  // The writer's first login makes her Conta, and so her Perfil.
  const other = await browser.newContext()
  try {
    const own = await other.newPage()
    await loginAs(own, writer.email)
    // No button on her own Perfil.
    await own.goto(`/u/${writer.slug}`)
    await expect(
      own.getByRole('heading', { level: 1, name: writer.name }),
    ).toBeVisible()
    await expect(own.getByRole('button', { name: /Seguir/ })).toHaveCount(0)
  } finally {
    await other.close()
  }
  await writeEntry(writer.slug)
  await loginAs(page, reader.email)

  // A retry may find her following already.
  await page.goto(`/u/${writer.slug}`)
  await expect(
    page.getByRole('button', { name: /^(Seguir|Deixar de seguir)$/ }),
  ).toBeVisible()
  const leave = page.getByRole('button', { name: 'Deixar de seguir' })
  if (await leave.isVisible()) {
    await leave.click()
    await expect(notice(page)).toContainText('deixou de seguir')
  }

  await page.getByRole('button', { name: 'Seguir', exact: true }).click()
  await expect(page).toHaveURL(
    new RegExp(`/u/${writer.slug}\\?seguir=seguindo$`),
  )
  await expect(notice(page)).toContainText('aparecem no seu Feed')
  await expect(page.getByText(`Você segue ${writer.name}.`)).toBeVisible()
  await snap(page, info, 'perfil-seguindo')

  await page.getByRole('link', { name: '1 seguidor' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: `Quem segue ${writer.name}` }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: reader.name })).toHaveAttribute(
    'href',
    `/u/${reader.slug}`,
  )
  await snap(page, info, 'seguidores')

  // The Feed is on Amigos itself (#1456).
  await tab(page, 'Amigos').click()
  await expect(page).toHaveURL(/\/amigos$/)
  await expect(tab(page, 'Amigos')).toHaveAttribute('aria-current', 'page')
  await expect(
    page.getByRole('link', { name: `${writer.name} viu` }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'O Farol de Areia' }),
  ).toBeVisible()
  await expect(page.getByText(WRITEUP)).toBeVisible()
  await expect(
    page.getByText('4,5 de 5 estrelas', { exact: true }),
  ).toBeVisible()
  // The day she watched, not the day she wrote it (#1108).
  await expect(page.getByText('em 17 nov 2026')).toBeVisible()
  await snap(page, info, 'feed')
  // Amigos and Você at the phone's width and the desktop's, for the PR.
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto('/amigos')
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await snap(page, info, `amigos-${width}`)
    await page.goto('/voce')
    await expect(page.getByRole('link', { name: 'Ajustes' })).toBeVisible()
    await snap(page, info, `voce-${width}`)
    const settings = page.getByRole('link', { name: 'Ajustes' })
    await settings.press('Enter')
    await expect(page).toHaveURL(/\/voce\/ajustes$/)
    const account = page.getByRole('link', { name: 'Conta' })
    await snap(page, info, `ajustes-${width}`)
    // Back finds each row where she left it, Ajustes and then Você.
    await account.press('Enter')
    await expect(page).toHaveURL(/\/meu-gosto\/conta$/)
    await page.goBack()
    await expect(account).toBeFocused()
    await page.goBack()
    await expect(settings).toBeFocused()
  }
  await page.goto('/amigos')

  // The heart is given in place and holds after a reload; the balloon opens
  // the entry's own page, whose title opens the film's (#1039, #2960).
  const heart = page.getByRole('button', { name: /^Curtir, / })
  await reactHydrated(heart)
  // A retry may find it given already.
  if ((await heart.getAttribute('aria-pressed')) === 'true') await heart.click()
  await expect(heart).toHaveAccessibleName('Curtir, 0 curtidas')
  await heart.click()
  await expect(heart).toHaveAccessibleName('Curtir, 1 curtida')
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/\/amigos$/)
  await page.reload()
  await expect(heart).toHaveAccessibleName('Curtir, 1 curtida')
  await page.getByRole('link', { name: 'Comentar, 0 comentários' }).click()
  await expect(page).toHaveURL(new RegExp(`/u/${writer.slug}/historico/`))
  await expect(page.getByRole('button', { name: /^Curtiu/ })).toBeVisible()
  await page.getByRole('link', { name: 'O Farol de Areia' }).click()
  await expect(page).toHaveURL(/\/filme\/tt/)
  await page.goto(`/u/${writer.slug}`)
  await page.getByRole('button', { name: 'Deixar de seguir' }).click()
  await expect(notice(page)).toContainText(
    `Você deixou de seguir ${writer.name}`,
  )
  await expect(
    page.getByRole('button', { name: 'Seguir', exact: true }),
  ).toBeVisible()

  // The Feed's old address opens Amigos.
  await page.goto('/feed')
  await expect(page).toHaveURL(/\/amigos$/)
  await expect(
    page.getByRole('heading', { name: 'Seu Feed está vazio' }),
  ).toBeVisible()
  await snap(page, info, 'feed-vazio')
})

test('what a Pessoa saw in one week is one block, whose last place opens the rest', async ({
  page,
  browser,
}, info) => {
  const mobile = info.project.name === 'mobile'
  const [reader, writer] = mobile ? ['Ximena', 'Yara'] : ['Zulmira', 'Wanda']
  const slug = writer!.toLowerCase()
  await addOwner(reader!, `${reader!.toLowerCase()}@example.org`)
  await addOwner(writer!, `${slug}@example.org`)
  const other = await browser.newPage()
  try {
    await loginAs(other, `${slug}@example.org`)
  } finally {
    await other.close()
  }
  await writeEntry(slug)
  for (const n of [2, 3, 4, 5, 6])
    await writeWatch(slug, { film: `tt900010${n}`, watched: '2026-11-18' })
  await loginAs(page, `${reader!.toLowerCase()}@example.org`)
  await page.goto(`/u/${slug}`)
  const follow = page.getByRole('button', { name: 'Seguir', exact: true })
  if (await follow.isVisible()) {
    await follow.click()
    await expect(notice(page)).toContainText('aparecem no seu Feed')
  }

  await page.goto('/amigos')
  const title = `${writer} viu 6 filmes`
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByText('de 17 a 18 nov 2026')).toBeVisible()
  await expect(page.getByText(WRITEUP)).toHaveCount(0)
  await snap(page, info, 'feed-bloco')
  await page.getByRole('link', { name: 'Ver os 6 filmes' }).click()
  await expect(page).toHaveURL(`/u/${slug}/historico/semana-2026-11-16`)
  await expect(
    page.getByRole('heading', { level: 1, name: title }),
  ).toBeVisible()
  const films = page.getByRole('list', { name: 'Filmes' })
  await expect(films.getByRole('listitem')).toHaveCount(6)
  await snap(page, info, 'bloco')
  await films
    .getByRole('link', { name: 'O Farol de Areia, 4,5 de 5 estrelas' })
    .click()
  await expect(page.getByText(WRITEUP)).toBeVisible()
})

test('the lists of a Pessoa without a Perfil, and of an unknown handle, are the 404', async ({
  page,
}) => {
  for (const path of ['/u/iara/seguidores', '/u/ninguem/seguindo']) {
    const response = await page.goto(path)
    expect(response?.status()).toBe(404)
  }
})

/** From Resenhas, the header search finds the writer's Perfil, and going
 * back from it keeps the results, the text and the selected feed. */
async function searchAndComeBack(
  page: Page,
  {
    search,
    field,
    feeds,
    writer,
    handle,
  }: {
    search: Locator
    field: Locator
    feeds: Locator
    writer: string
    handle: string
  },
) {
  await reactHydrated(search)
  await search.press('Enter')
  await expect(field).toBeFocused()
  await field.fill(writer)
  await field.press('Enter')
  const result = page.getByRole('link', { name: new RegExp(`/u/${handle}`) })
  await expect(result).toBeVisible()
  await expect(feeds.getByText('Resenhas')).toHaveAttribute(
    'aria-current',
    'page',
  )
  await result.click()
  await expect(page).toHaveURL(`/u/${handle}`)
  await page.goBack()
  await expect(result).toBeVisible()
  await expect(field).toHaveValue(writer)
  await reactHydrated(search)
  await field.press('Escape')
  await expect(search).toBeFocused()
  await expect(field).toBeHidden()
  await expect(feeds.getByText('Resenhas')).toHaveAttribute(
    'aria-current',
    'page',
  )
}

/** Amigos' ⋯ (#2972) opens her follows, the Pessoas and Bloqueados, by
 * keyboard; her face over Você, her Perfil, which leads to how the others see
 * it. Each one reloads. */
async function expectFollowLinks(page: Page, slug: string) {
  const opens = async (link: Locator, path: string) => {
    await expect(link).toHaveAttribute('href', path)
    await link.press('Enter')
    await expect(page).toHaveURL(path)
    expect((await page.reload())?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  }
  for (const [name, path] of [
    ['Quem você segue', `/u/${slug}/seguindo`],
    ['Quem segue você', `/u/${slug}/seguidores`],
    ['Pessoas', '/pessoas'],
    ['Bloqueados', '/amigos/bloqueados'],
  ] as const) {
    await page.goto('/amigos')
    await openFriendsMenu(page)
    await opens(page.getByRole('link', { name, exact: true }), path)
  }
  await page.goto('/voce')
  await opens(page.getByRole('link', { name: /Seu Perfil$/ }), `/u/${slug}`)
  await opens(
    page.getByRole('link', { name: /^Como os outros me veem/ }),
    `/u/${slug}?como=seguidor`,
  )
}

test('Amigos keeps the search and selected feed and opens her follows @layout', async ({
  page,
  browser,
}, info) => {
  const mobile = info.project.name === 'mobile'
  const reader = mobile ? 'Luisa' : 'Elisa'
  const writer = mobile ? 'Flora' : 'Diana'
  const slug = reader.toLowerCase()
  const handle = writer.toLowerCase()
  await addOwner(reader, `${slug}@example.org`)
  await addOwner(writer, `${handle}@example.org`)
  const other = await browser.newPage()
  try {
    await loginAs(other, `${handle}@example.org`)
  } finally {
    await other.close()
  }
  await loginAs(page, `${slug}@example.org`)
  await page.goto('/amigos')
  const search = page.locator('summary[aria-label="Buscar pessoas"]')
  const field = page.getByRole('searchbox', {
    name: 'Nome ou endereço do Perfil',
  })
  // Her Feed is empty: the search opens with its suggestions (#929).
  await expect(field).toBeVisible()
  await expect(field).not.toBeFocused()
  const feeds = page.getByRole('navigation', { name: 'O que ver em Amigos' })
  await expect(feeds.getByText('Seguindo')).toHaveAttribute(
    'aria-current',
    'page',
  )
  await feeds.getByText('Resenhas').click()
  await expect(feeds.getByText('Resenhas')).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page).toHaveURL('/amigos?aba=resenhas')
  await expect(page.getByRole('region', { name: 'Resenhas' })).toBeVisible()
  await expect(field).toBeHidden()
  await searchAndComeBack(page, { search, field, feeds, writer, handle })
  await expectFollowLinks(page, slug)
})

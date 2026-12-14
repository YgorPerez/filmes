// Curtidas and comments (#602, map #459): Dona B writes a public Diário
// entry; Dona A, another Conta, opens its page from B's Perfil, hearts it
// and comments; a visitor with no login reads both, with the way in; B
// removes A's comment on her entry. Then A comments on B's public Lista,
// and B reports the comment from the Lista's page (#604's dialog). One
// pair of Donas per test and project.

import type { Browser, Page, TestInfo } from '@playwright/test'
import { diaryAdd, diaryList, listCreate, listsOf } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  notice,
  snap,
  test,
} from './support'

const donasOf = (project: string) =>
  project === 'desktop'
    ? {
        a: { name: 'Rita', slug: 'rita', email: 'rita@example.org' },
        b: { name: 'Sara', slug: 'sara', email: 'sara@example.org' },
      }
    : {
        a: { name: 'Tina', slug: 'tina', email: 'tina@example.org' },
        b: { name: 'Úrsula', slug: 'ursula', email: 'ursula@example.org' },
      }

/** Her public entry, once: a retry finds it there. */
async function writeEntry(slug: string): Promise<string> {
  const written = await engineRun((engine) =>
    engine.run(diaryList({ handle: slug, viewer: slug })),
  )
  const first = written.entries[0]
  if (first) return first.id
  const entry = await engineRun((engine) =>
    engine.run(
      diaryAdd({ film: 'tt9000101', rating: 9, writeup: 'O farol no fim.' }),
      { owner: slug },
    ),
  )
  return entry.id
}

/** The Lista's pair, apart from the entry's: the two tests run at once,
 * and a Dona's first login makes her Conta. */
const listDonasOf = (project: string) =>
  project === 'desktop'
    ? {
        a: { name: 'Lia', slug: 'lia', email: 'lia@example.org' },
        b: { name: 'Mel', slug: 'mel', email: 'mel@example.org' },
      }
    : {
        a: { name: 'Nina', slug: 'nina', email: 'nina@example.org' },
        b: { name: 'Olga', slug: 'olga', email: 'olga@example.org' },
      }

/** Her public Lista, once: a retry finds it there. */
async function writeList(slug: string): Promise<string> {
  const written = await engineRun((engine) =>
    engine.run(listsOf({ handle: slug, viewer: slug })),
  )
  const first = written.lists[0]
  if (first) return first.id
  const list = await engineRun((engine) =>
    engine.run(
      listCreate({
        title: 'Faróis e marés',
        items: [{ film: 'tt9000101', note: 'O farol no fim.' }],
      }),
      { owner: slug },
    ),
  )
  return list.id
}

/** Another browser, as the test's page is (a phone or not). */
const contextLike = (browser: Browser, page: Page, info: TestInfo) =>
  browser.newContext({
    viewport: page.viewportSize(),
    isMobile: info.project.name === 'mobile',
  })

/** She comments `text` on the page's item. */
async function postComment(page: Page, text: string) {
  await page.getByLabel('Seu comentário').fill(text)
  await page.getByRole('button', { name: 'Comentar' }).click()
  await expect(notice(page)).toContainText('Comentário publicado.')
}

test('one Conta hearts and comments on another’s Diário entry, which she removes', async ({
  page,
  browser,
}, info) => {
  const { a, b } = donasOf(info.project.name)
  const context = () => contextLike(browser, page, info)
  await addOwner(a.name, a.email)
  await addOwner(b.name, b.email)
  const author = await context()
  const bPage = await author.newPage()
  const visitor = await context()
  try {
    // B's first login makes her Conta, and so her Perfil.
    await loginAs(bPage, b.email)
    const id = await writeEntry(b.slug)
    const path = `/u/${b.slug}/historico/${id}`

    await loginAs(page, a.email)
    await page.goto(`/u/${b.slug}`)
    await page.getByRole('link', { name: 'O Farol de Areia' }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByText('O farol no fim.')).toBeVisible()

    const heart = page.getByRole('button', { name: /^Curtir · 0 curtidas/ })
    await heart.click()
    await expect(
      page.getByRole('button', { name: /^Curtiu · 1 curtida/ }),
    ).toHaveAttribute('aria-pressed', 'true')

    const comment = `Que farol! (${info.project.name})`
    await postComment(page, comment)
    await expect(page.getByText(comment)).toBeVisible()
    await expect(page.getByLabel('Seu comentário')).toHaveValue('')
    await snap(page, info, 'reactions-commented')

    // A visitor reads them, with the way in and no form.
    const anonymous = await visitor.newPage()
    const response = await anonymous.goto(path)
    expect(response?.headers()['x-robots-tag']).toBe('noindex')
    await expect(anonymous.getByText(comment)).toBeVisible()
    await expect(anonymous.getByText('1 curtida')).toBeVisible()
    await expect(
      anonymous.getByRole('link', { name: 'Entre para curtir e comentar' }),
    ).toBeVisible()
    await expect(anonymous.getByLabel('Seu comentário')).toHaveCount(0)
    await snap(anonymous, info, 'reactions-visitor')

    // B removes A's comment on her entry.
    await bPage.goto(path)
    await expect(bPage.getByRole('button', { name: /Curtir/ })).toHaveCount(0)
    await bPage.getByText('Apagar', { exact: true }).click()
    await bPage.getByRole('button', { name: 'Apagar comentário' }).click()
    await expect(notice(bPage)).toContainText('Comentário apagado.')
    await expect(bPage.getByText(comment)).toHaveCount(0)
    await snap(bPage, info, 'reactions-removed')
  } finally {
    await author.close()
    await visitor.close()
  }
})

test('one Conta comments on another’s Lista, who reports the comment', async ({
  page,
  browser,
}, info) => {
  const { a, b } = listDonasOf(info.project.name)
  await addOwner(a.name, a.email)
  await addOwner(b.name, b.email)
  const author = await contextLike(browser, page, info)
  const bPage = await author.newPage()
  try {
    await loginAs(bPage, b.email)
    const id = await writeList(b.slug)
    const path = `/u/${b.slug}/lista/${id}`

    await loginAs(page, a.email)
    await page.goto(path)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Faróis e marés' }),
    ).toBeVisible()
    const comment = `Que lista! (${info.project.name})`
    await postComment(page, comment)
    await expect(page.getByText(comment)).toBeVisible()
    await snap(page, info, 'reactions-list-commented')

    await bPage.goto(path)
    const said = bPage.getByRole('listitem').filter({ hasText: comment })
    await said.getByRole('button', { name: 'Denunciar' }).click()
    const dialog = bPage.getByRole('dialog', {
      name: `Denunciar o comentário de ${a.name}?`,
    })
    await dialog.getByLabel('Spam').check()
    await dialog.getByRole('button', { name: 'Enviar denúncia' }).click()
    await expect(notice(bPage)).toContainText('Denúncia enviada.')
    await expect(dialog).toBeHidden()
    await expect(bPage).toHaveURL(new RegExp(`${path}\\?moderacao=denunciado`))
    await snap(bPage, info, 'reactions-list-reported')
  } finally {
    await author.close()
  }
})

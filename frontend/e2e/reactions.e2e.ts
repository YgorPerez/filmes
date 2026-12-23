// Curtidas and comments (#602, map #459): Dona B marks a public watch
// (a Diário entry before #1744); Dona A, another Conta, opens its page from B's Perfil, hearts it
// and comments; a visitor with no login reads both, with the way in; B
// removes A's comment on her entry. Then A comments on B's public Lista,
// and B reports the comment from the Lista's page (#604's dialog). One
// pair of Donas per test and project.

import type { Browser, Page, TestInfo } from '@playwright/test'
import { listCreate, listsOf } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  notice,
  reactHydrated,
  snap,
  test,
  writeWatch,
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

/** Her public watch, once: a retry finds it there. */
const review =
  'A luz do farol demora a aparecer. '.repeat(25) + '\n\nValeu esperar.'
const writeEntry = (slug: string, withReview: boolean) =>
  writeWatch(slug, {
    film: 'tt9000101',
    ...(withReview && { rating: 9, text: review }),
  })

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
  const field = page.getByLabel('Seu comentário')
  // The form is inert until React takes the page: a fill before that is lost.
  await reactHydrated(field)
  await field.fill(text)
  await page.getByRole('button', { name: 'Comentar' }).click()
  await expect(notice(page)).toContainText('Comentário publicado.')
}

/** The watch's page shows the review and the Nota only when she wrote them. */
async function expectWatchBody(page: Page, withReview: boolean) {
  if (withReview) {
    await expect(page.getByText('Valeu esperar.')).toBeVisible()
    await expect(
      page.getByText('4,5 de 5 estrelas', { exact: true }),
    ).toBeVisible()
  } else {
    await expect(page.getByRole('article')).toHaveCount(0)
    await expect(page.getByText(/de 5 estrelas/)).toHaveCount(0)
  }
}

/** Signed out, the watch's page reads the reactions and offers the way in. */
async function expectVisitorView(page: Page, path: string, comment: string) {
  const response = await page.goto(path)
  expect(response?.headers()['x-robots-tag']).toBe('noindex')
  await expect(page.getByText(comment)).toBeVisible()
  await expect(page.getByText('1 curtida')).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Entre para curtir e comentar' }),
  ).toBeVisible()
  await expect(page.getByLabel('Seu comentário')).toHaveCount(0)
}

/** The comment field grows with the text and is back to one line once sent. */
async function postGrowingComment(page: Page, comment: string) {
  const field = page.getByLabel('Seu comentário')
  const height = () => field.evaluate((area) => area.clientHeight)
  const initial = await height()
  await field.fill(comment)
  expect(await height()).toBeGreaterThan(initial)
  await postComment(page, comment)
  await expect(page.getByText(comment)).toBeVisible()
  await expect(field).toHaveValue('')
  expect(await height()).toBe(initial)
}

test('one Conta hearts and comments on another’s watch, which she removes @layout', async ({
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
    const withReview = info.project.name === 'desktop'
    await writeEntry(b.slug, withReview)
    await loginAs(page, a.email)
    await page.goto(`/u/${b.slug}`)
    await page.getByRole('link', { name: 'O Farol de Areia (2012)' }).click()
    // The watch's own page (#1747).
    await expect(page).toHaveURL(new RegExp(`/u/${b.slug}/historico/[^/?]+$`))
    const path = new URL(page.url()).pathname

    await expectWatchBody(page, withReview)
    const heart = page.getByRole('button', { name: /^Curtir 0 curtidas/ })
    await expect(heart).toHaveAttribute('aria-pressed', 'false')
    await heart.click()
    const liked = page.getByRole('button', { name: /^Curtiu 1 curtida/ })
    await expect(liked).toHaveAttribute('aria-pressed', 'true')

    const comment = `Que farol! (${info.project.name})\nQue final!\nAdorei.`
    await postGrowingComment(page, comment)
    await snap(page, info, 'reactions-commented')

    // A visitor reads them, with the way in and no form.
    const anonymous = await visitor.newPage()
    await expectVisitorView(anonymous, path, comment)
    await snap(anonymous, info, 'reactions-visitor')

    await liked.click()
    await expect(heart).toHaveAttribute('aria-pressed', 'false')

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

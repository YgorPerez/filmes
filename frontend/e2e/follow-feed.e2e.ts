// Seguir and the Feed (#599, map #459): two Donas of each project (they
// share the copy) log in, so their Contas make their Perfis. The second
// writes a public Diário entry through the engine, and sees no button on
// her own Perfil. The first opens it, follows it, finds herself on its followers' page and sees the
// entry on `/feed` (the tab); then she unfollows, and the Feed is empty
// again, with the hint.

import { diaryAdd, diaryList } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  notice,
  openVia,
  snap,
  tab,
  test,
} from './support'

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

/** Her public entry, once: a retry finds it there. */
async function writeEntry(slug: string) {
  const written = await engineRun((engine) =>
    engine.run(diaryList({ handle: slug, viewer: slug })),
  )
  if (written.total > 0) return
  await engineRun((engine) =>
    engine.run(
      diaryAdd({
        film: 'tt9000101',
        watched: '2026-11-17',
        rating: 9,
        writeup: WRITEUP,
      }),
      {
        owner: slug,
      },
    ),
  )
}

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

  // The Feed is under Amigos (#987).
  await openVia(page, 'Amigos', 'Feed')
  await expect(page).toHaveURL(/\/feed$/)
  await expect(tab(page, 'Amigos')).toHaveAttribute('aria-current', 'page')
  await expect(
    page.getByRole('link', { name: `${writer.name} viu` }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'O Farol de Areia' }),
  ).toBeVisible()
  await expect(page.getByText(WRITEUP)).toBeVisible()
  await expect(page.getByLabel('nota 9 de 10')).toBeVisible()
  // The day she watched, not the day she wrote it (#1108).
  await expect(page.getByText('em 17 nov 2026')).toBeVisible()
  await snap(page, info, 'feed')

  // The item opens the entry's own page, where she hearts and comments,
  // and its title opens the film's (#1039).
  await page.getByRole('link', { name: 'Curtir e comentar' }).click()
  await expect(page).toHaveURL(new RegExp(`/u/${writer.slug}/diario/`))
  await expect(page.getByRole('button', { name: /Curtir/ })).toBeVisible()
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

  await page.goto('/feed')
  await expect(
    page.getByRole('heading', { name: 'Seu Feed está vazio' }),
  ).toBeVisible()
  await snap(page, info, 'feed-vazio')
})

test('the lists of a Pessoa without a Perfil, and of an unknown handle, are the 404', async ({
  page,
}) => {
  for (const path of ['/u/iara/seguidores', '/u/ninguem/seguindo']) {
    const response = await page.goto(path)
    expect(response?.status()).toBe(404)
  }
})

import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { markEpisodes } from '@filmes/engine'
import {
  addOwner,
  engineRoot,
  engineRun,
  expect,
  loginAs,
  reactHydrated,
  snap,
  test,
} from './support'

// Same catalog positions with and without a classification, including a season boundary.
test('a viewer passes a filler on this show and can still open its card', async ({
  page,
}, info) => {
  await page.goto('/creditos')
  const credit = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: 'SkipTheFiller' }) })
  await expect(credit).toContainText('CC BY 4.0')
  await expect(
    credit.getByRole('link', { name: 'SkipTheFiller' }),
  ).toHaveAttribute('href', 'https://skipthefiller.com')
  await credit
    .getByRole('link', { name: 'SkipTheFiller' })
    .click({ trial: true })
  await snap(page, info, 'filler-credit', credit)
  const slug = 'anime-filler-' + info.project.name
  const email = slug + '@example.org'
  await addOwner('Anime Filler ' + info.project.name, email)
  await loginAs(page, email)
  for (const [show, which] of [
    ['tt9420600', 'unclassified'],
    ['tt0409591', 'classified'],
  ] as const) {
    using db = new DatabaseSync(join(engineRoot(), 'filmes.sqlite'), {
      timeout: 5000,
    })
    db.prepare(
      "INSERT INTO filmes (id,titulo,ano,votos,kind) VALUES (?, 'Naruto',2002,900,'show')",
    ).run(show)
    const insert = db.prepare(
      'INSERT INTO episodios VALUES (?, ?, ?, ?, ?, 2002, 24)',
    )
    for (let i = 1; i <= 27; i++)
      insert.run(
        show + i,
        show,
        i <= 25 ? 1 : 2,
        i <= 25 ? i : i - 25,
        'Capítulo ' + i,
      )
    await engineRun((engine) =>
      engine.run(markEpisodes({ person: slug, show, episodes: [show + 25] })),
    )
    await page.goto('/serie/' + show)
    const more = page.getByRole('button', { name: 'Mais opções' })
    await reactHydrated(more)
    await expect(page.getByRole('heading', { name: /^T2E1/ })).toBeVisible()
    await snap(page, info, 'filler-' + which)
    await more.click()
    const toggle = page.getByRole('button', { name: 'Pular fillers' })
    if (which === 'unclassified') {
      await expect(toggle).toHaveCount(0)
      await expect(
        page.getByRole('heading', { name: /^T2E1 · Filler/ }),
      ).toHaveCount(0)
      continue
    }
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await snap(page, info, 'filler-choice')
    await toggle.click()
    await expect(page.getByText(/A seguir: T2E2/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: /^T2E2 · Misto/ }),
    ).toBeVisible()
    await snap(page, info, 'filler-next')
    await page.reload()
    await expect(page.getByText(/A seguir: T2E2/)).toBeVisible()
    await reactHydrated(more)
    await page.getByRole('button', { name: 'Ver o episódio anterior' }).click()
    await expect(
      page.getByRole('heading', { name: /^T2E1 · Filler/ }),
    ).toBeVisible()
    await more.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await toggle.click()
    await expect(page.getByText(/A seguir: T2E1/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: /^T2E1 · Filler/ }),
    ).toBeVisible()
  }
})

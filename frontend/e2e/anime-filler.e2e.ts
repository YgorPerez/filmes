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
test('a viewer passes a filler on this show and can still play it', async ({
  page,
}, info) => {
  const slug = 'anime-filler-' + info.project.name
  const email = slug + '@example.org'
  await addOwner('Anime Filler ' + info.project.name, email)
  await loginAs(page, email)
  for (const [show, which] of [
    ['tt9420600', 'before'],
    ['tt0409591', 'after'],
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
    if (which === 'before') {
      await expect(toggle).toHaveCount(0)
      continue
    }
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await snap(page, info, 'filler-choice')
    await toggle.click()
    await expect(page.getByText(/A seguir: T2E2/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: /^T2E2 · Misto/ }),
    ).toBeVisible()
    await page.reload()
    await expect(page.getByText(/A seguir: T2E2/)).toBeVisible()
    await more.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await toggle.click()
    await expect(
      page.getByRole('heading', { name: /^T2E1 · Filler/ }),
    ).toBeVisible()
  }
})

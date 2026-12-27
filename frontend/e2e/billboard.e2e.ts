// The Cartaz over the build, on the fixture copy (never the real
// filmes-dados), with the sources answering from the recordings. The Dono
// marks films, reloads (the marks come back), sends, and the Session is
// redone: the films that stayed keep their number, the new ones have the
// "novo" sticker (#380), and "Saiu" says what left and why. A Já vi writes a Já
// visto in the Pessoa's file, so each project marks a Pessoa of its own
// (the file's other tests read the fixture's Pessoas).
// `E2E_SCREENSHOTS=<folder>` saves each screen.

import { starsLabel } from '@filmes/finder/stars'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { history, billboard, recommend, recommendSession } from '@filmes/engine'
import { type Locator, type Page, type TestInfo } from '@playwright/test'
import {
  addPerson,
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  openFilmRow,
  reactHydrated,
  toStep,
  notice,
  snap,
  test,
} from './support'

/** Opens a Session for Bruno and `person`, as Bruno; gives its id. */
const openSession = async (person: string, count: number) =>
  (
    await engineRun((engine) =>
      engine.run(recommendSession({ attendees: ['bruno', person], count }), {
        owner: 'bruno',
      }),
    )
  ).session.id

/** `config/weights.toml` of the fixture copy with Bruno's taste neighbours
 * on, written next to it for this project alone; the app keeps the
 * default, where nobody has neighbours. */
const tasteWeights = (project: string) => {
  const root = engineRoot()
  const file = join(root, `weights-taste-${project}.toml`)
  writeFileSync(
    file,
    readFileSync(join(root, 'config/weights.toml'), 'utf8').replace(
      'k = 50\nmin_shared = 10',
      'k = 3\nmin_shared = 5',
    ),
  )
  return { FILMES_PESOS: file }
}

/** Enviar, and the Session's page saying what it did. */
async function send(page: Page, id: string, done: string, says: string) {
  await page.evaluate(() => {
    document.documentElement.dataset.cartaz = 'original'
  })
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${id}\\?feito=${done}(&nota=[\\w-]+)?(&desde=\\d+)?$`),
  )
  await expect(notice(page).first()).toContainText(says)
  await expect(page.locator('html')).toHaveAttribute('data-cartaz', 'original')
}

const hydrated = (page: Page) =>
  reactHydrated(card(page, 1).getByRole('heading').first().getByRole('button'))

const cards = (page: Page) => page.getByRole('article')
async function openSheet(page: Page, n: number) {
  const row = await openRow(page, n)
  await row.getByRole('button', { name: 'Ver detalhes' }).click()
  return page.getByRole('dialog', { name: 'Filme' })
}
/** Closes the film sheet. */
const closeSheet = (page: Page) =>
  page
    .getByRole('dialog', { name: 'Filme' })
    .getByRole('button', { name: 'Fechar' })
    .click()
const card = (page: Page, n: number) => cards(page).nth(n - 1)
const openRow = (page: Page, n: number) => openFilmRow(card(page, n))
/** Someone's option in film `n`'s Já vi sheet, opened by "Já vi ▾"
 * (#1409). */
async function seenOption(page: Page, n: number, name: string) {
  await (
    await openRow(page, n)
  )
    .getByRole('button', { name: /^Já vi( · \d+)?$/ })
    .click()
  return page.getByRole('dialog').getByRole('button', { name, exact: true })
}
/** Marks `name`'s Já vi on film `n`, closes the sheet and gives her Nota,
 * without which nothing is marked (#1542). */
async function markSeen(page: Page, n: number, name: string, nota = 7) {
  await (await seenOption(page, n, name)).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click()
  await page
    .getByRole('group', {
      name: `nota de ${name} para o filme ${n}`,
    })
    .getByRole('button', { name: starsLabel(nota), exact: true })
    .click()
}
const titleOf = async (page: Page, n: number) =>
  (await card(page, n).getByRole('heading').first().innerText())
    .replace(/^\d+\s*/, '')
    .split('\n')[0]!
    .trim()

/** Marks a Já vi with a Nota and a comment, a Trocar, a Vontade and a
 * comment; gives the bar at the foot. */
async function markEveryKind(page: Page) {
  await markSeen(page, 1, 'Nina', 8)
  await page.getByLabel('o que Nina achou do filme 1').fill('lindo')
  await (await openRow(page, 2)).getByRole('button', { name: 'Trocar' }).click()
  // The stamp on the row, which stays when it closes.
  await expect(
    // Not the button's own label (`data-text`).
    card(page, 2)
      .locator('span:not([data-text])')
      .filter({ hasText: /^Trocar$/ }),
  ).toBeVisible()
  const sheet = await openSheet(page, 3)
  await sheet.getByRole('radio', { name: 'Bastante', exact: true }).click()
  await sheet.getByRole('button', { name: 'Comentar' }).click()
  await sheet.getByLabel('comentário sobre o filme 3').fill('longo')
  await closeSheet(page)
  // What was marked goes with Enviar, in the bar at the foot.
  const bar = page.getByRole('region', { name: 'O que você marcou' })
  await expect(
    bar.getByText(
      // The Já vi marks the Trocar too: "Só o que ninguém viu" is on
      // by default (#996).
      '2 trocados, 1 já visto, 1 filme com a vontade marcada e 1 comentário',
    ),
  ).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Enviar' })).toBeInViewport()
  return bar
}

async function expectMarksBack(page: Page, info: TestInfo) {
  // A reload gives the marks back (one key per Session and version).
  await page.reload()
  const nina = await seenOption(page, 1, 'Nina')
  await expect(nina).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click()
  await expect(page.getByLabel('o que Nina achou do filme 1')).toHaveValue(
    'lindo',
  )
  await expect(
    (await openRow(page, 2)).getByRole('button', { name: 'Trocar' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    (await openSheet(page, 3)).getByRole('radio', {
      name: 'Bastante',
      exact: true,
    }),
  ).toBeChecked()
  await closeSheet(page)
  await snap(page, info, 'cartaz-marcado')
}

async function refusedPostKeepsReply(
  page: Page,
  info: TestInfo,
  id: string,
  bar: Locator,
) {
  // A refused post leaves the reply ready to retry.
  const refusal = Promise.withResolvers<void>()
  let refused = false
  await page.route('**/_serverFn/**', async (route) => {
    if (refused || !route.request().postData()?.includes('lindo'))
      return route.continue()
    refused = true
    await refusal.promise
    await route.fulfill({
      json: { result: { to: `/sessoes/${id}?erro=indisponivel` } },
    })
  })
  await bar.getByRole('button', { name: 'Enviar' }).click()
  try {
    await expect(bar.getByRole('button', { name: 'Enviando…' })).toBeDisabled()
    await expect(
      card(page, 2).getByRole('button', { name: 'Trocar' }),
    ).toBeDisabled()
    await snap(page, info, 'cartaz-enviando', bar)
  } finally {
    refusal.resolve()
  }
  await expect(page.getByRole('alert')).toContainText('Não deu para salvar')
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}$`))
  await expect(page.getByLabel('o que Nina achou do filme 1')).toHaveValue(
    'lindo',
  )
  await expect(
    (await openSheet(page, 3)).getByLabel('comentário sobre o filme 3'),
  ).toHaveValue('longo')
  await closeSheet(page)
}

async function sendAndSeeRedone(
  page: Page,
  info: TestInfo,
  id: string,
  bar: Locator,
  [seen, swapped, third, fourth]: string[],
) {
  await bar.getByRole('button', { name: 'Enviar' }).click()
  await expect(page).toHaveURL(
    new RegExp(
      `/sessoes/${id}\\?feito=regerada(&nota=[\\w-]+)?(&desde=\\d+)?$`,
    ),
  )
  // A toast above the bar says what changed, wherever the page lands
  // (#934); its "por quê" opens the line on the Cartaz, with why each left
  // (#1217).
  await expect(
    page.getByRole('status').filter({ hasText: 'Refeito: 2 saíram, 2 novos.' }),
  ).toBeInViewport()
  const left = page.getByText(`Saiu da prateleira: ${seen} (Nina já viu)`)
  // The page may still settle after the post: open the fold until it stays.
  const traded = page.getByText(`Saiu da prateleira: ${swapped} (trocado)`)
  await expect(async () => {
    if (!(await left.isVisible()))
      await page.getByText('por quê', { exact: true }).click()
    await expect(left).toBeVisible({ timeout: 1000 })
    await expect(traded).toBeVisible({ timeout: 1000 })
  }).toPass()
  // The kept films stay at their number; the ones that came in are new
  // (#380).
  expect(await titleOf(page, 3)).toBe(third)
  expect(await titleOf(page, 4)).toBe(fourth)
  for (const n of [1, 2])
    await expect(card(page, n).getByText('novo', { exact: true })).toBeVisible()
  for (const n of [3, 4])
    await expect(card(page, n).getByText('novo', { exact: true })).toHaveCount(
      0,
    )
  // The new version starts with no marks.
  await expect(
    (await openRow(page, 2)).getByRole('button', { name: 'Trocar' }),
  ).toHaveAttribute('aria-pressed', 'false')
  await snap(page, info, 'cartaz-regerado')
}

test('the Dono marks, reloads, sends, and the Cartaz comes back redone', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Pessoa per project')
  await addPerson('Nina')
  const id = await openSession('nina', 4)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(4)
  // Who came is in the head, never on the shelf label (#1589).
  await expect(page.getByText('Vocês dois', { exact: false })).toHaveCount(0)
  await hydrated(page)
  await snap(page, info, 'cartaz')
  const [seen, swapped, third, fourth] = await Promise.all(
    [1, 2, 3, 4].map((n) => titleOf(page, n)),
  )

  // Nothing marked: no bar, no Enviar (#1533).
  await expect(page.getByRole('button', { name: 'Enviar' })).toHaveCount(0)

  const bar = await markEveryKind(page)
  await expectMarksBack(page, info)
  await refusedPostKeepsReply(page, info, id, bar)
  await sendAndSeeRedone(page, info, id, bar, [seen, swapped, third, fourth])
})

test('by keyboard, a mark reaches Enviar in a few Tabs, and focus lands on Refeito (#1091)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Pessoa per project')
  await addPerson('Kika')
  const id = await openSession('kika', 4)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(4)
  await hydrated(page)
  // Nothing marked: no skip link in the tab order.
  await expect(page.getByRole('link', { name: 'Ir para Enviar' })).toHaveCount(
    0,
  )
  const swap = (await openRow(page, 1)).getByRole('button', { name: 'Trocar' })
  await swap.focus()
  await page.keyboard.press('Space')
  await expect(swap).toHaveAttribute('aria-pressed', 'true')
  // The card's own Já vi, then the skip link: not the whole list.
  const skip = card(page, 1).getByRole('link', { name: 'Ir para Enviar' })
  let tabs = 0
  while (
    tabs < 6 &&
    !(await skip.evaluate((el) => el === document.activeElement))
  ) {
    await page.keyboard.press('Tab')
    tabs += 1
  }
  await expect(skip).toBeFocused()
  await expect(skip).toBeVisible()
  await snap(page, info, 'cartaz-teclado-pular')
  await page.keyboard.press('Enter')
  const bar = page.getByRole('region', { name: 'O que você marcou' })
  await expect(bar.getByRole('button', { name: 'Enviar' })).toBeFocused()
  await snap(page, info, 'cartaz-teclado-enviar')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(
    new RegExp(
      `/sessoes/${id}\\?feito=regerada(&nota=[\\w-]+)?(&desde=\\d+)?$`,
    ),
  )
  // The redo is said where the focus is: a screen reader hears it.
  await expect(
    page.getByRole('status').filter({ hasText: /^Refeito:/ }),
  ).toBeFocused()
  await snap(page, info, 'cartaz-teclado-refeito')
})

/** `guest`'s Já vi on film `n` and Enviar: the page comes back redone. A
 * Já vi, not a Trocar: a Trocado weighs on Bruno's other Sessions for 60
 * days (#522), and this file's other tests share his data. */
async function seenAndSend(page: Page, id: string, guest: string, n: number) {
  await hydrated(page)
  await markSeen(page, n, guest)
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${id}\\?feito=regerada(&nota=[\\w-]+)?&desde=1$`),
    // A redo of the whole list takes a while on a busy machine.
    { timeout: 30_000 },
  )
}

test(
  'two replies to the same version: Refeito counts both, only after her own Enviar (#1092)',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    // Two redoes of the whole list.
    test.setTimeout(120_000)
    const mobile = info.project.name === 'mobile'
    // The personas' phone width (#1092's prints).
    if (mobile) await page.setViewportSize({ width: 390, height: 844 })
    const name = mobile ? 'Dalva' : 'Edu'
    await addPerson(name)
    const id = await openSession(name.toLowerCase(), 4)
    await loginAsBruno(page)
    await page.goto(`/sessoes/${id}`)
    await expect(cards(page)).toHaveCount(4)
    const first = await Promise.all([1, 2, 3, 4].map((n) => titleOf(page, n)))
    await snap(page, info, 'cartaz-v1')

    // Another browser (another Dona, in P4-5) answers v1 first.
    const elsewhere = await browser.newContext({
      baseURL: new URL(page.url()).origin,
    })
    const other = await elsewhere.newPage()
    await loginAsBruno(other)
    await other.goto(`/sessoes/${id}`)
    await seenAndSend(other, id, name, 1)
    await elsewhere.close()

    // This page still shows v1, and answers it too.
    await seenAndSend(page, id, name, 2)
    const { billboard: now } = await engineRun((engine) =>
      engine.run(billboard({ session: id }), { owner: 'bruno' }),
    )
    expect(now.version).toBe(3)
    const titles = now.films.map((f) => f.title)
    const left = first.filter((t) => !titles.includes(t)).length
    const arrived = titles.filter((t) => !first.includes(t)).length
    expect(left).toBeGreaterThanOrEqual(2)
    const redone = new RegExp(
      `^Refeito: ${left} saíram, ${arrived} ${arrived === 1 ? 'novo' : 'novos'}\\.`,
    )
    // One redo, one notice (#1407): the Refeito, said once on the page.
    await expect(page.getByRole('status').getByText(redone)).toBeVisible()
    await expect(page.getByText(/^Refeito:/)).toHaveCount(1)
    await snap(page, info, 'cartaz-refeito-duas-respostas')

    // Back later, with no send of hers: nothing says Refeito.
    await page.goto(`/sessoes/${id}`)
    await expect(cards(page).first()).toBeVisible()
    await expect(page.getByText(/^Refeito:/)).toHaveCount(0)
    await snap(page, info, 'cartaz-depois')
  },
)

test(
  'a Nota mínima she asked shows on the label, the floor does not (#1092)',
  { tag: '@layout' },
  async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'one Pessoa per project')
    await page.setViewportSize({ width: 390, height: 844 })
    await addPerson('Noir')
    const opened = await engineRun((engine) =>
      engine.run(
        recommendSession({
          attendees: ['bruno', 'noir'],
          count: 2,
          minRating: 8,
        }),
        { owner: 'bruno' },
      ),
    )
    await loginAsBruno(page)
    await page.goto(`/sessoes/${opened.session.id}`)
    await expect(
      page.getByRole('img', { name: /^nota 8\+ no IMDb/ }),
    ).toBeVisible()
    await snap(page, info, 'cartaz-nota-minima')
  },
)

test('in the dark, the Vontade de ver alone only notes, and stay on the card (#272)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Pessoa per project')
  await page.emulateMedia({ colorScheme: 'dark' })
  await addPerson('Otto')
  const id = await openSession('otto', 3)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(3)
  await hydrated(page)
  const film = await card(page, 1)
    .getByRole('heading')
    .first()
    .getByRole('button')
    .getAttribute('aria-controls')
  const imdb = /tt\d+/.exec(film ?? '')?.[0]

  await (
    await openSheet(page, 1)
  )
    .getByRole('radio', { name: 'Muita', exact: true })
    .click()
  await closeSheet(page)
  // The web sends the reply itself: no Copiar pro chat (#272).
  await expect(
    page.getByRole('button', { name: 'Copiar pro chat' }),
  ).toHaveCount(0)
  expect(imdb).toMatch(/^tt\d+$/)
  await snap(page, info, 'cartaz-escuro')

  await send(page, id, 'anotada', 'A lista não mudou')
  await expect(page.getByText('Saiu da prateleira:')).toHaveCount(0)
  // The Vontade it was given fills its control, never a second row (#272).
  await hydrated(page)
  await expect(
    (await openSheet(page, 1)).getByRole('radio', {
      name: 'Muita',
      exact: true,
    }),
  ).toBeChecked()
  await closeSheet(page)
  await expect(
    (await openRow(page, 1)).getByText(/vontade de ver/),
  ).toHaveCount(0)
  await snap(page, info, 'cartaz-anotado')
})

// Pequenos Milagres, which Bruno's taste neighbours in the fixture's sample
// rated (#174): with k = 3 and min_shared = 5 they predict 8,3 for him, which the
// Calibration against his own Notas (#210) lifts to 8,8.
const PEQUENOS_MILAGRES = 'tt9000601'

async function checkGroupExplanation(page: Page, at: number) {
  const group = card(page, at).getByRole('button', { name: 'Por que para nós' })
  await group.click()
  const shared = page.getByRole('dialog', { name: 'Por que para nós' })
  await expect(shared).toContainText('Passou pelas restrições da Sessão.')
  await shared.getByText('Ver detalhes', { exact: true }).click()
  await expect(shared.getByRole('link', { name: /IMDb/ })).toBeVisible()
  await expect(shared).not.toContainText(
    /previsto|Nota prevista|Fatos de cada um|Como chegamos nisso/,
  )
  await page.keyboard.press('Escape')
  await expect(group).toBeFocused()
}

test('the Nota prevista the Session recorded, per Presente who has one', async ({
  page,
}, info) => {
  const vars = tasteWeights(info.project.name)
  const request = { attendees: ['bruno', 'iara'] }
  // A Session long enough to reach Pequenos Milagres; the Aposta (#178) may
  // move it up, so its card is found by the Session's own position. The
  // Session leaves seen films out by default (#996), so the plain list does
  // too.
  const { films } = await engineRun(
    (engine) => engine.run(recommend({ ...request, count: 50, unseen: true })),
    vars,
  )
  const count = films.find((f) => f.id === PEQUENOS_MILAGRES)?.position ?? 0
  const session = await engineRun(
    (engine) =>
      engine.run(recommendSession({ ...request, count }), { owner: 'bruno' }),
    vars,
  )
  const id = session.session.id
  const at =
    session.films.find((f) => f.id === PEQUENOS_MILAGRES)?.position ?? 0
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(count)
  await snap(page, info, 'cartaz-nota-prevista')
  await openRow(page, at)
  await snap(page, info, 'cartaz-nota-prevista-card', card(page, at))

  // After the reason lines, the plain line of each one's Nota prevista,
  // with how sure it is (#1644, #1702); in the film's sheet, the name opens
  // "Como chegamos nisso" (#651). The panel is computed when it opens, by
  // the app, which keeps the default weights where nobody has taste
  // neighbours: the Session recorded 8,8 with them on, the panel finds none.
  await expect(card(page, at).locator('p', { hasText: 'previsto' })).toHaveText(
    /^previsto · Você\s*4,5/,
    { useInnerText: true },
  )
  await expect(
    card(page, at).getByRole('button', { name: /como chegamos nisso/ }),
  ).toHaveCount(0)
  await hydrated(page)
  await checkGroupExplanation(page, at)
  const sheet = await openSheet(page, at)
  const name = sheet.getByRole('button', {
    name: /^Você 4,5 de 5 estrelas \(\d+%\): como chegamos nisso$/,
  })
  await name.click()
  await expect(name).toHaveAttribute('aria-expanded', 'true')
  await expect(
    sheet.getByText('Como chegamos nisso', { exact: true }),
  ).toBeVisible()
  await expect(
    sheet.getByText(
      'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
    ),
  ).toBeVisible()
  await snap(page, info, 'cartaz-como-chegamos-nisso', sheet)
})

test('Cartaz keeps the draft through details and Back, then reopens with the changed request and history (#2359)', async ({
  page,
}, info) => {
  const name = info.project.name === 'desktop' ? 'Jana' : 'Mara'
  const person = name.toLowerCase()
  await addPerson(name)
  const id = await openSession(person, 4)
  const path = '/sessoes/' + id
  await loginAsBruno(page)
  await page.goto(path)
  await hydrated(page)
  const model = async () =>
    (await engineRun((engine) => engine.run(billboard({ session: id }))))
      .billboard
  const first = (await model()).films[0]!.id
  await markSeen(page, 1, name, 8)
  const swap = (await openRow(page, 2)).getByRole('button', { name: 'Trocar' })
  await swap.click()
  await openSheet(page, 3)
  await closeSheet(page)
  const edit = async () => {
    await page.getByRole('link', { name: 'Editar pedido' }).click()
    await expect(page).toHaveURL(path + '/pedido')
  }
  await edit()
  await page.goBack()
  await hydrated(page)
  await openRow(page, 2)
  await expect(swap).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(page).toHaveURL(/feito=regerada/)
  await edit()
  const words = await toStep(page, 'frase')
  await words.getByRole('textbox', { name: /^O pedido/u }).fill('algo leve')
  const form = await toStep(page, 'resumo')
  await form.getByRole('button', { name: 'Salvar e refazer' }).click()
  await expect(page).toHaveURL(/feito=regerada/)
  await page.goto(path)
  await hydrated(page)
  expect((await model()).request.speech).toBe('algo leve')
  const saved = await engineRun((engine) =>
    engine.run(history({ person, viewer: person })),
  )
  expect(saved.items.filter((item) => item.film === first)).toMatchObject([
    { rating: 8 },
  ])
})

test(
  'the Cartaz is a list of rows, and one press opens a film’s reasons (#2957)',
  { tag: '@layout' },
  async ({ page }, info) => {
    const mobile = info.project.name === 'mobile'
    if (mobile) await page.setViewportSize({ width: 390, height: 844 })
    const id = await openSession('iara', 6)
    await loginAsBruno(page)
    await page.goto(`/sessoes/${id}`)
    await hydrated(page)
    await snap(page, info, 'cartaz-linhas')
    const film = card(page, 1)
    await expect(film).toBeInViewport({ ratio: 1 })
    // Editar pedido is in sight, and nowhere else (#2980).
    await expect(
      page.getByRole('link', { name: 'Editar pedido' }),
    ).toBeInViewport()
    // At least four films fit on one phone screen, closed.
    const boxes = await Promise.all(
      [1, 4].map((n) => card(page, n).boundingBox()),
    )
    const [first, fourth] = boxes
    expect(fourth!.y + fourth!.height - first!.y).toBeLessThan(844)

    const title = film.getByRole('heading').first().getByRole('button')
    // The poster is part of the row's button.
    const { x, y } = first!
    if (mobile) await page.touchscreen.tap(x + 40, y + 60)
    else await page.mouse.click(x + 40, y + 60)
    await expect(title).toHaveAttribute('aria-expanded', 'true')
    for (const person of ['Você', 'Iara'])
      await expect(
        film.getByRole('list', {
          name: `Por que cada um vai gostar ${person}`,
          exact: true,
        }),
      ).toBeVisible()
    await snap(page, info, 'cartaz-linha-aberta')

    // A Nota given stays while the sheet and the row open and close.
    await markSeen(page, 1, 'Iara')
    const sheet = await openSheet(page, 1)
    await expect(
      sheet.getByRole('heading', { name: 'Fatos de cada um' }),
    ).toBeInViewport()
    await sheet.getByRole('tab', { name: 'Iara' }).click()
    await closeSheet(page)
    await title.press('Enter')
    await expect(title).toHaveAttribute('aria-expanded', 'false')
    await openRow(page, 1)
    await expect(
      film.getByRole('button', { name: '3,5 de 5 estrelas', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
)

test(
  'a solo attendee without ratings still gets direct marks on sparse cards',
  { tag: '@layout' },
  async ({ page }, info) => {
    const name = info.project.name === 'mobile' ? 'Lina' : 'Lino'
    await addPerson(name)
    const opened = await engineRun((engine) =>
      engine.run(
        recommendSession({ attendees: [name.toLowerCase()], count: 3 }),
        { owner: 'bruno' },
      ),
    )
    await loginAsBruno(page)
    await page.goto(`/sessoes/${opened.session.id}`)
    const film = await openRow(page, 1)
    await expect(film.getByRole('button', { name: 'Trocar' })).toBeVisible()
    await expect(film.getByText(/previsto ·/)).toHaveCount(0)
    await snap(page, info, 'sparse', film)
    await film.getByRole('button', { name: 'Já vi' }).click()
    await expect(
      film.getByRole('button', { name: '3,5 de 5 estrelas', exact: true }),
    ).toBeVisible()
  },
)

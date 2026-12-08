// The Cartaz over the build, on the fixture copy (never the real
// filmes-dados), with the sources answering from the recordings. The Dono
// marks films, reloads (the marks come back), sends, and the Session is
// redone: the films that stayed keep their number, the new ones have the
// "novo" sticker (#380), and "Saiu" says what left and why. A Já vi writes a Já
// visto in the Pessoa's file, so each project marks a Pessoa of its own
// (the file's other tests read the fixture's Pessoas).
// `E2E_SCREENSHOTS=<folder>` saves each screen.

import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { billboard, recommend, recommendSession } from '@filmes/engine'
import { type Locator, type Page, type TestInfo } from '@playwright/test'
import {
  addPerson,
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  notice,
  section,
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

/** Opens a Session for Bruno and `person` with Bruno's taste neighbours
 * on (the fixture's users 10, 20 and 30), so the 5th place is the Aposta
 * (#178), Pequenos Milagres; gives its id. */
const openBetSession = async (person: string, project: string) => {
  const opened = await engineRun(
    (engine) =>
      engine.run(recommendSession({ attendees: ['bruno', person] }), {
        owner: 'bruno',
      }),
    tasteWeights(project),
  )
  return opened.session.id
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

/** The note on keeping the marks shows once the page has hydrated: a click
 * before that is lost when the machine is busy. */
const hydrated = (page: Page) =>
  expect(page.getByText('fica guardado neste navegador')).toBeVisible()

const cards = (page: Page) => page.getByRole('article')
/** Opens a closed card's fold (#934): the stars, Nunca mais, reveria and
 * Comentar live there. */
const openFold = (page: Page, n: number) =>
  card(page, n).getByText('Mais sobre o filme e opções').click()
const card = (page: Page, n: number) => cards(page).nth(n - 1)
const titleOf = async (page: Page, n: number) =>
  (await card(page, n).getByRole('heading', { level: 3 }).innerText())
    .replace(/^\d+\s*/, '')
    .split('\n')[0]!
    .trim()

test('the Aposta has its stamp and its section; the films stand under their Motivo, in both themes', async ({
  page,
}, info) => {
  const mobile = info.project.name === 'mobile'
  if (mobile) await page.emulateMedia({ colorScheme: 'dark' })
  const name = mobile ? 'Rui' : 'Pia'
  await addPerson(name)
  const id = await openBetSession(name.toLowerCase(), info.project.name)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(5)
  await expect(card(page, 5).getByText('aposta', { exact: true })).toBeVisible()
  for (const n of [1, 2, 3, 4])
    await expect(
      card(page, n).getByText('aposta', { exact: true }),
    ).toHaveCount(0)

  // Only Bruno has Notas: every Motivo is his (#183).
  const sections = page.getByRole('region', { name: /^(Porque você|Aposta)/ })
  const titles = await sections
    .getByRole('heading', { level: 2 })
    .allInnerTexts()
  expect(titles[0]).toMatch(/^Porque você (gosta|gostou) de /)
  expect(titles.at(-1)).toBe('Aposta')
  // Same films, same order: the sections hold the five cards.
  const counts = await Promise.all(
    titles.map((_, i) => sections.nth(i).getByRole('article').count()),
  )
  expect(counts.reduce((a, b) => a + b, 0)).toBe(5)
  await expect(
    section(page, 'Aposta').getByRole('article').getByText('aposta', {
      exact: true,
    }),
  ).toBeVisible()
  await snap(page, info, 'cartaz-secoes')
  await card(page, 5).scrollIntoViewIfNeeded()
  await snap(page, info, 'cartaz-aposta')
})

test('the Aposta’s Motivo explains a higher predicted-rating floor', async ({
  page,
}, info) => {
  const name = info.project.name === 'mobile' ? 'Celia' : 'Dora'
  await addPerson(name)
  // This history belongs only to this recommendation. Other Cartaz tests
  // still start with Bruno's regular history.
  const data = info.outputPath('data')
  cpSync(join(engineRoot(), 'data', 'people'), join(data, 'people'), {
    recursive: true,
  })
  const sessions = join(data, 'sessions')
  mkdirSync(sessions, { recursive: true })
  writeFileSync(
    join(sessions, 'past-bet.md'),
    `---
date: 2026-11-19
owner: bruno
attendees: [bruno]
rule: {name: default}
recommendation: [{position: 5, id: tt9000105, bet: true}]
swapped: [tt9000105]
bet_marks: [{person: bruno, film: tt9000105, kind: swapped, rating: null, date: 2026-11-19}]
---
`,
  )
  const weights = tasteWeights(`cautious-${info.project.name}`).FILMES_PESOS
  writeFileSync(
    weights,
    readFileSync(weights, 'utf8').replace(
      'min_success_rate = 0.3',
      'min_success_rate = 0.0',
    ),
  )
  const {
    session: { id },
  } = await engineRun(
    (engine) =>
      engine.run(
        recommendSession({ attendees: ['bruno', name.toLowerCase()] }),
        {
          owner: 'bruno',
        },
      ),
    { FILMES_DADOS: data, FILMES_PESOS: weights },
  )
  const appSessions = join(engineRoot(), 'data', 'sessions')
  mkdirSync(appSessions, { recursive: true })
  copyFileSync(join(sessions, `${id}.md`), join(appSessions, `${id}.md`))
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(
    section(page, 'Aposta').getByText(
      'O histórico de apostas do grupo pediu uma nota prevista mais alta.',
      { exact: true },
    ),
  ).toBeVisible()
  await snap(page, info, 'cartaz-aposta-cautelosa')
})

/** Marks a Já vi with a Nota and a comment, a Trocar, stars, a comment
 * and the acrescentar; gives the bar at the foot. */
async function markEveryKind(page: Page) {
  await card(page, 1).getByRole('button', { name: 'Nina' }).click()
  await page
    .getByRole('group', { name: 'nota de Nina para o filme 1, de 1 a 10' })
    .getByRole('button', { name: '8', exact: true })
    .click()
  await page.getByLabel('o que Nina achou do filme 1').fill('lindo')
  await card(page, 2).getByRole('button', { name: 'Trocar' }).click()
  // The stamp on the poster, beside the cover link since #263.
  await expect(
    // Not the button's own label (`data-text`).
    card(page, 2)
      .locator('span:not([data-text])')
      .filter({ hasText: /^Trocar$/ }),
  ).toBeVisible()
  await openFold(page, 3)
  await card(page, 3).getByRole('button', { name: '4 de 5' }).click()
  await card(page, 3).getByRole('button', { name: 'Comentar' }).click()
  await page.getByLabel('comentário sobre o filme 3').fill('longo')
  await page.getByLabel(/Acrescentar/).fill('na próxima vez')
  // What was marked goes with Enviar, in the bar at the foot.
  const bar = page.getByRole('region', { name: 'O que você marcou' })
  await expect(
    bar.getByText(
      // The Já vi marks the Trocar too: "Só filmes que ninguém viu" is on
      // by default (#996).
      '2 Trocar, 1 Já vi, estrelas em 1 filme, 1 comentário e um acréscimo ao pedido',
    ),
  ).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Enviar' })).toBeInViewport()
  return bar
}

async function expectMarksBack(page: Page, info: TestInfo) {
  // A reload gives the marks back (one key per Session and version).
  await page.reload()
  await expect(
    card(page, 1).getByRole('button', { name: 'Nina' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('o que Nina achou do filme 1')).toHaveValue(
    'lindo',
  )
  await expect(
    card(page, 2).getByRole('button', { name: 'Trocar' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    card(page, 3).getByRole('button', { name: '4 de 5' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('fica guardado neste navegador')).toBeVisible()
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
  await page.route(
    `**/sessoes/${id}/responder`,
    async (route) => {
      await refusal.promise
      await route.fulfill({ json: { to: `/sessoes/${id}?erro=indisponivel` } })
    },
    { times: 1 },
  )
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
  await expect(page.getByLabel('comentário sobre o filme 3')).toHaveValue(
    'longo',
  )
}

async function sendAndSeeRedone(
  page: Page,
  info: TestInfo,
  id: string,
  bar: Locator,
  [seen, swapped, third, fourth]: string[],
) {
  // The reading does not take "na próxima vez": the bar asks before
  // anything is recorded, and "Enviar assim" sends it as a note (#272).
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(bar.getByRole('alert')).toContainText('“próxima vez”')
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}$`))
  await bar.getByRole('button', { name: 'Enviar assim' }).click()
  await expect(page).toHaveURL(
    new RegExp(
      `/sessoes/${id}\\?feito=regerada(&nota=[\\w-]+)?(&desde=\\d+)?$`,
    ),
  )
  // The notice says it; the hand note under the request shows it (#272).
  await expect(
    page.getByRole('status').filter({ hasText: /na próxima vez/ }),
  ).toBeVisible()
  // A toast at the top of the window says what changed, wherever the page
  // lands (#934); the line on the Cartaz keeps why each left behind "por
  // quê".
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
    card(page, 2).getByRole('button', { name: 'Trocar' }),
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
  await expect(page.getByText('Vocês dois', { exact: false })).toBeVisible()
  await hydrated(page)
  await snap(page, info, 'cartaz')
  const [seen, swapped, third, fourth] = await Promise.all(
    [1, 2, 3, 4].map((n) => titleOf(page, n)),
  )

  // Nothing marked: Enviar is off (#934).
  await expect(page.getByRole('button', { name: 'Enviar' })).toBeDisabled()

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
  const swap = card(page, 1).getByRole('button', { name: 'Trocar' })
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

/** `guest`'s Já vi on film `n`, with `words` in the acrescentar, and
 * Enviar: the page comes back redone. A Já vi, not a Trocar: a Trocado
 * weighs on Bruno's other Sessions for 60 days (#522), and this file's
 * other tests share his data. */
async function seenAndSend(
  page: Page,
  id: string,
  guest: string,
  n: number,
  words: string,
) {
  await hydrated(page)
  await card(page, n).getByRole('button', { name: guest, exact: true }).click()
  await page.getByLabel(/Acrescentar/).fill(words)
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${id}\\?feito=regerada(&nota=[\\w-]+)?&desde=1$`),
    // A redo of the whole list takes a while on a busy machine.
    { timeout: 30_000 },
  )
}

test('two replies to the same version: Refeito counts both, only after her own Enviar, and the earlier acrescentar folds (#1092)', async ({
  page,
  browser,
}, info) => {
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
  await seenAndSend(other, id, name, 1, 'nada de terror')
  await elsewhere.close()

  // This page still shows v1, and answers it too.
  await seenAndSend(page, id, name, 2, 'nada longo')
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
  await expect(
    page.getByRole('status').filter({ hasText: redone }),
  ).toBeVisible()
  // The request as it is now: the last acrescentar, the earlier folded.
  await expect(page.getByText('+ nada longo')).toBeVisible()
  await expect(page.getByText('+ nada de terror')).toBeHidden()
  await page.getByText('pedido anterior').click()
  await expect(page.getByText('+ nada de terror')).toBeVisible()
  await snap(page, info, 'cartaz-refeito-duas-respostas')

  // Back later, with no send of hers: nothing says Refeito.
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page).first()).toBeVisible()
  await expect(page.getByText(/^Refeito:/)).toHaveCount(0)
  await snap(page, info, 'cartaz-depois')
})

test('a Nota mínima she asked shows on the label, the floor does not (#1092)', async ({
  page,
}, info) => {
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
    page.getByRole('img', { name: /^Vocês dois · nota 8\+ no IMDb/ }),
  ).toBeVisible()
  await snap(page, info, 'cartaz-nota-minima')
})

test('in the dark, stars alone only note, and stay on the card (#272)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'one Pessoa per project')
  await page.emulateMedia({ colorScheme: 'dark' })
  await addPerson('Otto')
  const id = await openSession('otto', 3)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(3)
  await hydrated(page)
  const film = await card(page, 1)
    .getByRole('link')
    .first()
    .getAttribute('href')
  const imdb = /tt\d+/.exec(film ?? '')?.[0]

  await openFold(page, 1)
  await card(page, 1).getByRole('button', { name: '5 de 5' }).click()
  // The web sends the reply itself: no Copiar pro chat (#272).
  await expect(
    page.getByRole('button', { name: 'Copiar pro chat' }),
  ).toHaveCount(0)
  expect(imdb).toMatch(/^tt\d+$/)
  await snap(page, info, 'cartaz-escuro')

  await send(page, id, 'anotada', 'Estrelas e comentários')
  await expect(page.getByText('Saiu da prateleira:')).toHaveCount(0)
  // The stars it was given fill its controls, never a second row (#272).
  await expect(
    card(page, 1).getByRole('button', { name: '5 de 5' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    card(page, 1).getByRole('img', { name: /estrelas/ }),
  ).toHaveCount(0)
  await snap(page, info, 'cartaz-anotado')
})

test('a slider moved on the Cartaz redoes the Session with that Painel (#495)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Pessoa per project')
  await addPerson('Tito')
  const id = await openSession('tito', 4)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await expect(cards(page)).toHaveCount(4)
  await hydrated(page)
  // Every step at its default: no line on top.
  await expect(page.getByRole('link', { name: /^Painel:/ })).toHaveCount(0)
  await snap(page, info, 'cartaz-painel-padrao')

  await page.getByText('Mexer no Painel').click()
  await page
    .getByRole('slider', { name: 'Conhecido ou Desconhecido' })
    .fill('5')
  await expect(
    page.getByRole('link', { name: /^Painel: Bem desconhecido/ }),
  ).toBeVisible()
  await snap(page, info, 'cartaz-painel')

  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(page).toHaveURL(
    new RegExp(
      `/sessoes/${id}\\?feito=regerada(&nota=[\\w-]+)?(&desde=\\d+)?$`,
    ),
  )
  await expect(
    page.getByRole('status').filter({ hasText: /^Refeito:/ }),
  ).toBeVisible()
  const { billboard: redone } = await engineRun((engine) =>
    engine.run(billboard({ session: id }), { owner: 'bruno' }),
  )
  expect(redone.version).toBe(2)
  expect(redone.panel).toEqual({ popularity: 5 })
  await expect(
    page.getByRole('link', { name: /^Painel: Bem desconhecido/ }),
  ).toBeVisible()
  await snap(page, info, 'cartaz-painel-refeito')
})

// Pequenos Milagres, which Bruno's taste neighbours in the fixture's sample
// rated (#174): with k = 3 and min_shared = 5 they predict 8,3 for him, which the
// Calibration against his own Notas (#210) lifts to 8,8.
const PEQUENOS_MILAGRES = 'tt9000601'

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
  await snap(page, info, 'cartaz-nota-prevista-card', card(page, at))

  // Under "Por que", the line of each one's Nota prevista; the name opens
  // "Como chegamos nisso" (#651). The panel is computed when it opens, by
  // the app, which keeps the default weights where nobody has taste
  // neighbours: the Session recorded 8,8 with them on, the panel finds none.
  const name = card(page, at).getByRole('button', {
    name: 'Você 8,8: como chegamos nisso',
  })
  await expect(card(page, at).locator('p', { hasText: 'previsto' })).toHaveText(
    /^previsto · Você 8,8/,
    { useInnerText: true },
  )
  await name.click()
  await expect(name).toHaveAttribute('aria-expanded', 'true')
  await expect(card(page, at).getByText('Como chegamos nisso')).toBeVisible()
  await expect(
    card(page, at).getByText(
      'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
    ),
  ).toBeVisible()
  await snap(page, info, 'cartaz-como-chegamos-nisso', card(page, at))
})

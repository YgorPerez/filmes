// The same-phone swipe (#1482) over the build: Recomendar, and the
// Cartaz's Votar (#1530), open it, one Presente at a time, a turn each,
// the others' sins first (#1529), and the first film everyone said yes to
// is the match, tonight's film at once (#1511). Leaving keeps the turns:
// the Cartaz says "Retomar votação" (#1530). Each test opens its Session with Pessoas of its own
// (#1054), so the engine never reuses another test's (#547).

import {
  history,
  personRate,
  personRatingOf,
  readSession,
  recommendSession,
  votingReport,
} from '@filmes/engine'
import { type Locator, type Page } from '@playwright/test'
import {
  callPresente,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  ownOwner,
  ownPerson,
  pastTutorial,
  phoneSwipe,
  pressVote,
  recommendNew,
  expectTouchTarget,
  snap,
  sessionMenuButton,
  test,
  toStep,
} from './support'

/** Sends Nova Sessão with `count` films and keeps the swipe it opens. */
async function recommendWithSwipe(page: Page, count: string) {
  await toStep(page, 'grupo')
  await page.getByLabel('Quantos filmes', { exact: false }).fill(count)
  await recommendNew(page, { swipe: true })
  await expect(page).toHaveURL(/[?&]feito=aberta(&|$)/u)
  await expect(phoneSwipe(page)).toBeVisible()
}

/** Her answer on the card, once its buttons are on (they are off while
 * a card leaves). */
const answerButton = (page: Page, name: 'Não' | 'Quero' | 'Topo') =>
  phoneSwipe(page).getByRole('button', { name, exact: true, disabled: false })

const vote = (page: Page, name: 'Não' | 'Quero' | 'Topo') =>
  answerButton(page, name).click()

async function expectTurnHeader(page: Page) {
  const turn = phoneSwipe(page).getByText('Vez de Bruno', { exact: true })
  await expect(turn).toBeInViewport()
  const progress = await phoneSwipe(page)
    .getByText('Filme 2 de 8', { exact: true })
    .first()
    .boundingBox()
  const name = await turn.boundingBox()
  expect(progress!.y).toBeGreaterThan(name!.y + name!.height)
  const undo = await phoneSwipe(page)
    .getByRole('button', { name: 'Desfazer' })
    .boundingBox()
  expect(undo!.y).toBeGreaterThan(name!.y + name!.height)
  expect(undo!.height).toBeGreaterThanOrEqual(44)
}

async function startPractice(page: Page) {
  await expect(page.getByText('Quem começa?')).toBeVisible()
  const start = phoneSwipe(page).getByRole('button', {
    name: 'Começar com Bruno',
  })
  if (test.info().project.name === 'mobile') await start.tap()
  else await start.press('Enter')
  await expect(
    phoneSwipe(page).getByRole('article').getByText('Filme de exemplo'),
  ).toBeVisible()
  const example = phoneSwipe(page).getByRole('article')
  await expect(example.getByText('Topo')).toBeVisible()
  await expect(example).toHaveCSS('transform', /matrix\([^,]+, 0\.[1-9]/)
  await snap(page, test.info(), 'practice-tilt', phoneSwipe(page))
  await expect(example).toHaveCSS('transform', 'none')
  await expect(phoneSwipe(page)).not.toContainText(/[←↑↓→]/)
  await snap(page, test.info(), 'practice', phoneSwipe(page))
  await practice(page)
}

async function brunoHandsOff(page: Page, guest: string) {
  await startPractice(page)
  // Replace Topo with Quero before handing off the sole survivor.
  if (test.info().project.name === 'mobile')
    await answerButton(page, 'Topo').tap()
  else await vote(page, 'Topo')
  const position = (at: number) =>
    phoneSwipe(page)
      .getByText('Filme ' + at + ' de 8', { exact: true })
      .first()
  await expect(position(2)).toBeVisible()
  await expectTurnHeader(page)
  const film = await phoneSwipe(page).getByRole('article').innerText()
  await page.getByRole('button', { name: 'Como votar' }).click()
  await vote(page, 'Topo')
  await expect(
    page.getByRole('heading', { name: 'Não', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Pular', exact: true }).click()
  await expect(position(2)).toBeVisible()
  expect(await phoneSwipe(page).getByRole('article').innerText()).toBe(film)
  const undo = phoneSwipe(page).getByRole('button', { name: 'Desfazer' })
  if (test.info().project.name === 'mobile') await undo.tap()
  else await undo.click()
  await expect(position(1)).toBeVisible()
  if (test.info().project.name === 'mobile')
    await answerButton(page, 'Quero').tap()
  else await answerButton(page, 'Quero').press('Enter')
  const handOff = page.getByRole('heading', {
    name: `Passe o celular para ${guest}`,
  })
  for (const at of [2, 3]) {
    await expect(position(at)).toBeVisible()
    await vote(page, 'Não')
  }
  await expect(position(4)).toBeVisible()
  await phoneSwipe(page).getByRole('button', { name: 'Passar a vez' }).click()
  await page.getByRole('button', { name: 'Passar mesmo assim' }).click()
  await expect(handOff).toBeVisible()
  await snap(page, test.info(), 'handoff', phoneSwipe(page))
  await expect(page.getByText('1 filme em comum')).toBeVisible()
  await page.getByRole('button', { name: 'Treinar', exact: true }).click()
  await expect(
    phoneSwipe(page).getByRole('article').getByText('Filme de exemplo'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Pular', exact: true }).click()
  await expect(handOff).toBeVisible()
  await page.getByRole('button', { name: `Sou ${guest}, começar` }).click()
}

async function practice(page: Page) {
  const heading = (name: string) =>
    page.getByRole('heading', { name, exact: true })
  const mobile = test.info().project.name === 'mobile'
  await expect(heading('Topo')).toBeVisible()
  if (mobile) {
    await dragCard(page, 20, 0)
    await expect(page.getByText('Arraste um pouco mais')).toBeVisible()
  } else await page.keyboard.press('ArrowUp')
  await vote(page, 'Não')
  await expect(page.getByText('Tente para a direita.')).toBeVisible()
  await expect(page.getByRole('article').getByText('Topo')).toBeVisible()
  await expect(heading('Topo')).toBeVisible()
  await swipeRight(page)
  for (const [name, key, x, y, color] of [
    ['Não', 'ArrowLeft', -160, 0, 'rgb(255, 122, 110)'],
    ['Quero', 'ArrowUp', 0, -180, 'rgb(127, 178, 255)'],
    ['Já vi', 'ArrowDown', 0, 180, 'rgb(245, 154, 60)'],
  ] as const) {
    // Observe the short demonstration on animation frames, across the previous card's exit.
    await page.waitForFunction(
      (label) =>
        Array.from(
          document.querySelectorAll('dialog article, [role="dialog"] article'),
        ).some((card) => card.textContent?.includes(label)),
      name,
    )
    await expect(heading(name)).toBeVisible()
    const stamp = phoneSwipe(page)
      .getByRole('article')
      .getByText(name, { exact: true })
    await expect(stamp).toBeVisible()
    await expect(stamp).toHaveCSS('background-color', color)
    if (mobile) await dragCard(page, x, y)
    else await page.keyboard.press(key)
  }
  await practiceReactions(page, mobile)
}

async function practiceReactions(page: Page, mobile: boolean) {
  const heading = (name: string) =>
    page.getByRole('heading', { name, exact: true })
  const choose = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  await expect(heading('O que achou?')).toBeVisible()
  await expect(phoneSwipe(page).getByRole('article')).toHaveCount(0)
  await choose('Gostei · 3,5 estrelas')
  await snap(page, test.info(), 'first-error', phoneSwipe(page))
  await expect(
    page.getByText('Tente de novo. Toque em Gostei muito.'),
  ).toBeVisible()
  await choose('Odiei · 1 estrela')
  await expect(
    page.getByRole('button', { name: 'Gostei muito · 4,5 estrelas' }),
  ).toHaveCSS('outline-width', '2px')
  await expect(page.getByText('Toque em Gostei muito.')).toBeVisible()
  await snap(page, test.info(), 'practice-reaction', phoneSwipe(page))
  if (mobile) await choose('Gostei muito · 4,5 estrelas')
  else await page.keyboard.press('ArrowUp')
  await expect(heading('Veria de novo hoje?')).toBeVisible()
  await choose('Quero')
  await expect(page.getByText('Tente de novo. Toque em Topo.')).toBeVisible()
  await choose('Hoje não')
  await expect(
    page.getByRole('button', { name: 'Topo', exact: true }),
  ).toHaveCSS('outline-width', '2px')
  await snap(page, test.info(), 'practice-rewatch', phoneSwipe(page))
  if (mobile) await choose('Topo')
  else await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Como votar' })).toBeVisible()
}

async function practiceByButton(page: Page) {
  const dialog = phoneSwipe(page)
  for (const [name, arrow, direction] of [
    ['Topo', '→', 'direita'],
    ['Não', '←', 'esquerda'],
    ['Quero', '↑', 'cima'],
    ['Já vi', '↓', 'baixo'],
  ] as const) {
    const heading = dialog.getByRole('heading', { name, exact: true })
    await expect(heading).toBeFocused()
    await expect(heading).toContainText(arrow)
    await expect(
      dialog.getByRole('article').getByText(name, { exact: true }),
    ).toBeVisible()
    await expect(
      dialog.getByRole('status').filter({ hasText: direction }),
    ).toBeVisible()
    await expect(dialog.getByRole('article')).toHaveCSS('transform', 'none')
    const button = dialog.getByRole('button', {
      name,
      exact: true,
    })
    await expect(button).toBeInViewport({ ratio: 1 })
    await expectTouchTarget(button)
    await snap(page, test.info(), 'reduced-' + name, dialog)
    await button.press('Enter')
  }
  for (const [question, name] of [
    ['O que achou?', 'Gostei muito · 4,5 estrelas'],
    ['Veria de novo hoje?', 'Topo'],
  ] as const) {
    await expect(dialog.getByRole('heading', { name: question })).toBeFocused()
    const button = dialog.getByRole('button', { name, exact: true })
    await expect(button).toBeInViewport({ ratio: 1 })
    await expectTouchTarget(button)
    await snap(page, test.info(), 'reduced-' + name + '-button', dialog)
    await button.press('Enter')
  }
}

async function swipeRight(page: Page) {
  if (test.info().project.name === 'mobile') await dragCard(page, 160, 0)
  else await page.keyboard.press('ArrowRight')
}

async function dragCard(page: Page, x: number, y: number, stamp?: string) {
  const card = await phoneSwipe(page).getByRole('article').boundingBox()
  if (!card) throw new Error('Missing card')
  const touch = await page.context().newCDPSession(page)
  // A zero-duration CDP swipe is a fling. Chrome then consumes the next tap to stop it.
  const end = Date.now() / 1000
  const point = (fraction: number) => ({
    x: card.x + card.width / 2 + x * fraction,
    y: card.y + card.height / 2 + y * fraction,
  })
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    timestamp: end - 0.6,
    touchPoints: [point(-0.5)],
  })
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    timestamp: end - 0.2,
    touchPoints: [point(0.5)],
  })
  if (stamp) {
    const preview = phoneSwipe(page)
      .getByRole('article')
      .getByText(stamp, { exact: true })
    await expect(preview).toBeVisible()
    const color =
      x < 0
        ? 'rgb(255, 122, 110)'
        : x > 0
          ? 'rgb(111, 211, 154)'
          : y < 0
            ? 'rgb(127, 178, 255)'
            : 'rgb(245, 154, 60)'
    await expect(preview).toHaveCSS('background-color', color)
  }
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    timestamp: end,
    touchPoints: [],
  })
  await touch.detach()
}

async function expectLongName(page: Page, name: string) {
  const turn = phoneSwipe(page).getByText('Vez de ' + name, {
    exact: true,
  })
  await expect(turn).toBeInViewport({ ratio: 1 })
  if (test.info().project.name === 'mobile') {
    await page.setViewportSize({ width: 320, height: 640 })
    await expect(turn).toBeInViewport({ ratio: 1 })
    expect((await turn.boundingBox())!.width).toBeGreaterThan(120)
    await expect(
      page.getByRole('button', { name: 'Como votar' }),
    ).toBeInViewport({ ratio: 1 })
    await expect(
      phoneSwipe(page).getByRole('link', { name: 'Voltar ao Cartaz' }),
    ).toBeInViewport({ ratio: 1 })
    await expect(answerButton(page, 'Quero')).toBeInViewport({ ratio: 1 })
    await snap(page, test.info(), 'narrow', phoneSwipe(page))
    await page.setViewportSize({ width: 390, height: 844 })
  }
}

test(
  'practice repeats every two seconds until the card is held',
  { tag: '@layout' },
  async ({ page }) => {
    const guest = await ownPerson('Lia')
    await loginAsBruno(page)
    await page.goto('/sessoes/nova')
    await callPresente(page, guest.name)
    await recommendWithSwipe(page, '3')
    const dialog = phoneSwipe(page)
    await dialog.getByRole('button', { name: 'Começar com Bruno' }).click()
    await pastTutorial(page)
    const help = dialog.getByRole('button', { name: 'Como votar' })
    await expect(help).toBeVisible()
    const now = Date.now()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(now + 2000)
    await help.dispatchEvent('click')
    const card = dialog.getByRole('article')
    const stamp = card.getByText('Topo')
    await expect(dialog.getByText('Treino', { exact: true })).toBeVisible()
    await page.clock.runFor(224)
    await expect(stamp).toBeVisible()
    await page.clock.runFor(1760)
    await expect(stamp).toBeHidden()
    await page.clock.runFor(240)
    await expect(stamp).toBeVisible()
    const box = (await card.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await expect(stamp).toBeHidden()
    await page.clock.runFor(2000)
    await expect(card).toHaveCSS('transform', 'none')
    await expect(stamp).toBeHidden()
    await page.mouse.up()
  },
)

test(
  'two Presentes pass the phone until a match',
  { tag: '@layout' },
  async ({ page }) => {
    if (test.info().project.name === 'mobile')
      await page.setViewportSize({ width: 390, height: 844 })
    const guest = await ownPerson('Ana Beatriz de Almeida Souza')
    await loginAsBruno(page)
    await page.goto('/sessoes/nova')
    await callPresente(page, guest.name)
    await recommendWithSwipe(page, '3')
    await brunoHandsOff(page, guest.name)
    await expectLongName(page, guest.name)
    // Only Bruno's accepted film reaches her.
    await expect(phoneSwipe(page).getByText('Quero: Bruno')).toBeVisible()
    await phoneSwipe(page)
      .getByRole('link', { name: 'Voltar ao Cartaz' })
      .click()
    await page.reload()
    await page.getByRole('link', { name: 'Retomar votação' }).click()
    await expect(phoneSwipe(page).getByText('Quero: Bruno')).toBeVisible()
    await snap(page, test.info(), 'card', phoneSwipe(page))
    await swipeRight(page)
    await expect(
      page.getByRole('heading', { name: 'Deu match!' }),
    ).toBeVisible()
    await expect(page.getByText(`Bruno e ${guest.name} toparam.`)).toBeVisible()
    await expect(page.getByText('Quero: Bruno')).toBeVisible()
    await expect(page.getByText('Topo: ' + guest.name)).toBeVisible()
    await snap(page, test.info(), 'result', phoneSwipe(page))
    await page.getByRole('button', { name: 'Ver o Cartaz' }).click()
    await expect(phoneSwipe(page)).toHaveCount(0)
    // The match is tonight's film: the Votos closed.
    await expect(
      page.getByRole('heading', { name: 'Deu match', exact: true }),
    ).toBeVisible()
  },
)

test('one Presente alone gets "Hoje é este!"', async ({ page }) => {
  const dona = await ownOwner('Sozinha')
  await page.addInitScript(() =>
    localStorage.setItem('filmes-swipe-tutorial', 'visto'),
  )
  await loginAs(page, dona.email)
  await page.goto('/sessoes/nova')
  await recommendWithSwipe(page, '3')
  expect(await pastTutorial(page)).toBe(true)
  await expect(page.getByText('Quem começa?')).toHaveCount(0)
  await vote(page, 'Não')
  await vote(page, 'Topo')
  await expect(
    page.getByRole('heading', { name: 'Hoje é este!' }),
  ).toBeVisible()
  await expect(page.getByText(/toparam\./u)).toHaveCount(0)
  await page.getByRole('button', { name: 'Ver o Cartaz' }).click()
  await expect(
    page.getByRole('heading', { name: 'Deu match', exact: true }),
  ).toBeVisible()
})

/** The head's vote is beside the ⋯, whole, on the narrowest phone (#3132). */
async function besideMenu(page: Page, vote: Locator) {
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 360, height: 800 })
  const boxes = [
    page.getByRole('heading', { level: 1 }),
    vote,
    sessionMenuButton(page),
  ].map((part) => part.evaluate((el) => el.getBoundingClientRect().toJSON()))
  const [date, button, menu] = await Promise.all(boxes)
  expect(date.right).toBeLessThan(button.left)
  expect(button.right).toBeLessThan(menu.left)
  expect(menu.right).toBeLessThanOrEqual(360)
  expect([button.height, menu.height]).toEqual([44, 44])
  expect(button.top).toBe(menu.top)
  await page.setViewportSize(size)
}

async function resumeMixedTurn(page: Page) {
  await expect(
    phoneSwipe(page).getByText('Filme 2 de 3', { exact: true }).first(),
  ).toBeVisible()
  await phoneSwipe(page).getByRole('link', { name: 'Voltar ao Cartaz' }).click()
  await expect(phoneSwipe(page)).toHaveCount(0)
  // The Cartaz keeps the turns: back at the card where the host stopped.
  const back = page.getByRole('link', { name: 'Retomar votação' })
  await expect(back).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Votar', exact: true }),
  ).toHaveCount(0)
  await besideMenu(page, back)
  await back.click()
  await expect(
    phoneSwipe(page).getByText('Filme 2 de 3', { exact: true }).first(),
  ).toBeVisible()
}

test(
  'mixed turns resume with private rewatch votes after undo',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const guest = await ownPerson('Poltrona', host.person)
    await page.goto('/sessoes/nova')
    await callPresente(page, guest.name)
    await recommendWithSwipe(page, '3')
    await phoneSwipe(page)
      .getByRole('button', { name: 'Votar por link' })
      .click()
    await pastTutorial(page)
    const choose = (name: string) =>
      phoneSwipe(page).getByRole('button', { name, exact: true }).click()
    const react = async (name: string) => {
      await choose('Já vi')
      await choose(name)
    }
    await snap(page, test.info(), 'mixed-vote', phoneSwipe(page))
    await react('Gostei · 3,5 estrelas')
    await choose('Desfazer')
    await react('Odiei · 1 estrela')
    await choose('Desfazer')
    await choose('Já vi')
    await snap(page, test.info(), 'mixed-reaction', phoneSwipe(page))
    await choose('Gostei muito · 4,5 estrelas')
    await snap(page, test.info(), 'mixed-rewatch', phoneSwipe(page))
    await choose('Quero')
    await resumeMixedTurn(page)
    await react('Não gostei · 2 estrelas')
    await vote(page, 'Não')
    await expect(
      page.getByRole('heading', { name: `Passe o celular para ${guest.name}` }),
    ).toBeVisible()
    await choose(`Sou ${guest.name}, começar`)
    await expect(phoneSwipe(page).getByText('Quero: ' + host.name)).toHaveCount(
      0,
    )
    await choose('Já vi')
    await choose('Gostei muito · 4,5 estrelas')
    await choose('Topo')
    await expect(
      page.getByRole('heading', { name: 'Deu match!' }),
    ).toBeVisible()
  },
)

async function answerRewatch(page: Page, title: string) {
  const dialog = phoneSwipe(page)
  const control = (name: string) =>
    dialog.getByRole('button', { name, exact: true })
  const mobile = test.info().project.name === 'mobile'
  await control('Voltar à votação').click()
  await expect(dialog.getByRole('article')).toContainText(title)
  await control('Já vi').click()
  if (mobile) await control('Gostei muito · 4,5 estrelas').tap()
  else await control('Gostei muito · 4,5 estrelas').press('Enter')
  const question = dialog.getByText('Veria de novo hoje?')
  await expect(question).toBeFocused()
  await expect(dialog.getByRole('article')).toHaveCount(0)
  await expect(dialog).toContainText(title)
  for (const name of ['Hoje não', 'Voltar', 'Quero', 'Topo'])
    await expect(control(name)).toBeInViewport()
  await snap(page, test.info(), 'rewatch', dialog)
  if (mobile) await control('Voltar').tap()
  else await control('Voltar').press('Enter')
  await expect(dialog.getByText('O que achou?')).toBeFocused()
  await control('Gostei muito · 4,5 estrelas').click()
  await control('Voltar').click()
  await control('Voltar à votação').click()
  await expect(dialog.getByRole('article')).toContainText(title)
  await control('Já vi').click()
  await control('Gostei muito · 4,5 estrelas').click()
  await expect(question).toBeFocused()
  if (mobile) await control('Topo').tap()
  else await page.keyboard.press('ArrowUp')
}

async function reactOnSameCard(page: Page) {
  const dialog = phoneSwipe(page)
  const control = (name: string) =>
    dialog.getByRole('button', { name, exact: true })
  const mobile = test.info().project.name === 'mobile'
  await expect(control('Já vi')).toBeInViewport()
  if (!mobile) await page.emulateMedia({ reducedMotion: 'reduce' })
  const scroll = await page.evaluate(() => window.scrollY)
  await snap(page, test.info(), 'vote', dialog)
  const title = await dialog.getByRole('heading').first().innerText()
  if (mobile) await dragCard(page, 0, 180, 'Já vi')
  else await page.keyboard.press('ArrowDown')
  await expect(dialog.getByText('O que achou?')).toBeFocused()
  await expect(dialog.getByRole('article')).toHaveCount(0)
  await expect(control('Já vi')).toHaveCount(0)
  await expect(dialog).toContainText(title)
  const choices = dialog
    .getByRole('group', { name: 'O que achou?' })
    .getByRole('button')
  await expect(choices).toHaveText([
    'Odiei · 1 estrela',
    'Não gostei · 2 estrelas',
    'Gostei · 3,5 estrelas',
    'Gostei muito · 4,5 estrelas',
  ])
  for (const choice of await choices.all())
    await expect(choice).toBeInViewport()
  const positions = await choices.evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y } = button.getBoundingClientRect()
      return [x, y]
    }),
  )
  expect(new Set(positions.map(([x]) => x)).size).toBe(2)
  expect(new Set(positions.map(([, y]) => y)).size).toBe(2)
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
  await snap(page, test.info(), 'reaction', dialog)
  await answerRewatch(page, title)
  await expect(
    dialog.getByText('Filme 2 de 8', { exact: true }).first(),
  ).toBeVisible()
  await control('Desfazer').click()
  await expect(
    dialog.getByText('Filme 1 de 8', { exact: true }).first(),
  ).toBeVisible()
  await expect(dialog.getByRole('article')).toContainText(title)
  await control('Já vi').click()
  if (mobile) await control('Odiei · 1 estrela').tap()
  else await page.keyboard.press('ArrowDown')
  await expect(
    phoneSwipe(page).getByText('Filme 2 de 8', { exact: true }).first(),
  ).toBeVisible()
}

async function passEarly(page: Page) {
  const dialog = phoneSwipe(page)
  const pass = dialog.getByRole('button', { name: 'Passar a vez' })
  if (test.info().project.name === 'mobile')
    await page.setViewportSize({ width: 320, height: 640 })
  await expect(pass).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole('button', { name: 'Desfazer' })).toBeInViewport(
    { ratio: 1 },
  )
  await expect(dialog).not.toContainText('aceites sugeridos')
  const card = dialog.getByRole('article')
  const title = await card.innerText()
  await dialog.getByRole('button', { name: 'Já vi', exact: true }).click()
  await expect(pass).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Voltar à votação' }).click()
  expect(await card.innerText()).toBe(title)
  await pass.click()
  const question = page.getByRole('dialog', {
    name: 'Passar a vez com só 1 opção?',
  })
  await expect(question).toBeVisible()
  expect(
    await question.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await snap(page, test.info(), 'pass-question', question)
  await expect(
    question.getByRole('button', { name: 'Continuar votando' }),
  ).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(question).toBeHidden()
  await expect(pass).toBeFocused()
  expect(await card.innerText()).toBe(title)
  await pass.click()
  await question.getByRole('button', { name: 'Continuar votando' }).click()
  expect(await card.innerText()).toBe(title)
  await pass.click()
  await question.getByRole('button', { name: 'Passar mesmo assim' }).click()
}

test(
  'the second Presente starts and passes back to the host',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const guest = await ownPerson('Primeira', host.person)
    await page.goto('/sessoes/nova')
    await callPresente(page, guest.name)
    await recommendWithSwipe(page, '1')
    await expect(phoneSwipe(page)).toContainText('8 filmes · meta de 3 aceites')
    await expect(
      phoneSwipe(page).getByRole('button', { name: 'Votar por link' }),
    ).toBeInViewport()
    await snap(page, test.info(), 'shared-entry', phoneSwipe(page))
    const start = phoneSwipe(page).getByRole('button', {
      name: 'Começar com ' + guest.name,
    })
    if (test.info().project.name === 'mobile') await start.tap()
    else await start.click()
    await pastTutorial(page)
    await reactOnSameCard(page)
    await vote(page, 'Topo')
    await passEarly(page)
    await expect(
      page.getByRole('heading', { name: 'Passe o celular para ' + host.name }),
    ).toBeVisible()
    await page
      .getByRole('button', { name: 'Sou ' + host.name + ', começar' })
      .click()
    await vote(page, 'Topo')
    await expect(
      page.getByRole('heading', { name: 'Deu match!' }),
    ).toBeVisible()
  },
)
test(
  'an intermediate refusal pauses the shared vote after a reload',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const second = await ownPerson('Meio', host.person)
    const last = await ownPerson('Fim', host.person)
    await page.goto('/sessoes/nova')
    await callPresente(page, second.name)
    await callPresente(page, last.name)
    await recommendWithSwipe(page, '3')
    const dialog = phoneSwipe(page)
    const choose = async (name: string) => {
      const button = dialog.getByRole('button', {
        name,
        exact: name !== 'Começar com ' + host.name,
      })
      if (test.info().project.name === 'mobile') await button.tap()
      else await button.press('Enter')
    }
    await choose('Começar com ' + host.name)
    await pastTutorial(page)
    await choose('Topo')
    await expect(
      dialog.getByText('Filme 2 de 11', { exact: true }).first(),
    ).toBeVisible()
    await snap(page, test.info(), 'shared-pass', dialog)
    await choose('Passar a vez')
    await snap(page, test.info(), 'early-pass', dialog)
    await choose('Passar mesmo assim')
    await choose('Sou ' + second.name + ', começar')
    await expect(
      dialog.getByText('Filme 1 de 1', { exact: true }).first(),
    ).toBeVisible()
    await choose('Já vi')
    await choose('Gostei muito · 4,5 estrelas')
    await expect(dialog.getByText('Veria de novo hoje?')).toBeVisible()
    await page.reload()
    if (!(await dialog.isVisible()))
      await page.getByRole('link', { name: 'Retomar votação' }).click()
    await expect(dialog.getByText('Veria de novo hoje?')).toHaveCount(0)
    await choose('Já vi')
    await choose('Gostei muito · 4,5 estrelas')
    await expect(dialog.getByText('Veria de novo hoje?')).toBeVisible()
    await choose('Hoje não')
    await expect(dialog.getByText('Nenhum filme em comum')).toBeVisible()
    await snap(page, test.info(), 'shared-pause', dialog)
    await choose('Ver o Cartaz')
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await page.getByRole('link', { name: 'Retomar votação' }).click()
    await expect(dialog.getByText('Nenhum filme em comum')).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: /Tentar de novo com/ }),
    ).toHaveCount(1)
    await choose('Tentar de novo com ' + last.name)
    await expect(
      dialog.getByText('Filme 1 de 11', { exact: true }).first(),
    ).toBeVisible()
    await snap(page, test.info(), 'shared-retry', dialog)
  },
)

test('large groups see the real supply and capped goal before starting', async ({
  page,
}) => {
  const host = await ownOwner('Sala')
  await loginAs(page, host.email)
  const owner = { owner: host.person }
  const attendees = [host.person]
  for (let i = 1; i < 9; i++) {
    attendees.push((await ownPerson('Convidado ' + i, host.person)).person)
  }
  for (const [size, goal] of [
    [6, 6],
    [9, 8],
    [2, 3],
  ] as const) {
    const { session } = await engineRun((engine) =>
      engine.run(
        recommendSession({
          attendees: attendees.slice(0, size),
          count: 5,
          ...(size === 2 && { maxDuration: 86 }),
        }),
        owner,
      ),
    )
    await page.goto('/sessoes/' + session.id)
    await expect(sessionMenuButton(page)).toBeVisible()
    await pressVote(page)
    await expect(phoneSwipe(page)).toContainText(
      size === 2
        ? '1 filme · aceite se quiser'
        : '20 filmes · meta de ' + goal + ' aceites',
    )
  }
})

test(
  'a retry with no eligible films stays paused without another handoff',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const guest = await ownPerson('Fim', host.person)
    const { session } = await engineRun((engine) =>
      engine.run(
        recommendSession({
          attendees: [host.person, guest.person],
          count: 1,
          maxDuration: 86,
        }),
        { owner: host.person },
      ),
    )
    await page.goto('/sessoes/' + session.id)
    await expect(sessionMenuButton(page)).toBeVisible()
    await pressVote(page)
    const dialog = phoneSwipe(page)
    await dialog
      .getByRole('button', { name: 'Começar com ' + host.name })
      .click()
    await pastTutorial(page)
    await vote(page, 'Não')
    await dialog
      .getByRole('button', { name: 'Tentar de novo com ' + guest.name })
      .click()
    await expect(dialog).toContainText(
      'Não há mais filmes que atendam ao pedido',
    )
    await expect(
      dialog.getByRole('button', { name: /Tentar de novo/ }),
    ).toHaveCount(0)
    await snap(page, test.info(), 'shared-exhausted', dialog)
  },
)

async function threeSurvivors(page: Page) {
  const host = await ownOwner('Sala')
  await loginAs(page, host.email)
  const guest = await ownPerson('Escolha', host.person)
  await page.goto('/sessoes/nova')
  await callPresente(page, guest.name)
  await recommendWithSwipe(page, '5')
  const dialog = phoneSwipe(page)
  await dialog.getByRole('button', { name: 'Começar com ' + host.name }).click()
  await pastTutorial(page)
  const position = (at: number) =>
    dialog.getByText(new RegExp('^Filme ' + at + ' de ')).first()
  const pass = dialog.getByRole('button', { name: 'Passar a vez' })
  await expect(position(1)).toBeVisible()
  await expect(pass).toHaveCount(0)
  for (const at of [1, 2, 3]) {
    await expect(position(at)).toBeVisible()
    await vote(page, 'Topo')
  }
  await expect(position(4)).toBeVisible()
  await dialog.getByRole('button', { name: 'Desfazer' }).click()
  await expect(position(3)).toBeVisible()
  await pass.click()
  await expect(
    page.getByRole('dialog', { name: 'Passar a vez com só 2 opções?' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await vote(page, 'Topo')
  await expect(position(4)).toBeVisible()
  await pass.click()
  await dialog
    .getByRole('button', { name: 'Sou ' + guest.name + ', começar' })
    .click()
  return { dialog, position, guest, host }
}

test(
  'the only all-Topo match is confirmed after the resumed final turn',
  { tag: '@layout' },
  async ({ page }) => {
    const { dialog, position, guest, host } = await threeSurvivors(page)
    await expect(position(1)).toBeVisible()
    await vote(page, 'Topo')
    await expect(position(2)).toBeVisible()
    await dialog.getByRole('link', { name: 'Voltar ao Cartaz' }).click()
    await page.reload()
    await page.getByRole('link', { name: 'Retomar votação' }).click()
    for (const at of [2, 3]) {
      await expect(position(at)).toBeVisible()
      await vote(page, 'Não')
    }
    await expect(
      dialog.getByRole('heading', { name: 'Deu match!' }),
    ).toBeVisible()
    await expect(
      dialog.getByText('Topo: ' + host.name + ' e ' + guest.name),
    ).toBeVisible()
    await snap(page, test.info(), 'automatic', dialog)
  },
)

test(
  'compare all matches after the final turn and resume the choice',
  { tag: '@layout' },
  async ({ page }) => {
    const { dialog, position, guest, host } = await threeSurvivors(page)
    const titles = []
    for (const at of [1, 2, 3]) {
      await expect(position(at)).toBeVisible()
      const status = await dialog
        .getByRole('status')
        .filter({ hasText: 'filme ' + at + ' de 3' })
        .innerText()
      titles.push(
        status.slice(status.indexOf(': ') + 2, status.lastIndexOf(', filme')),
      )
      await vote(page, at === 1 ? 'Topo' : 'Quero')
    }
    const choices = dialog.getByRole('button', { name: /Hoje é este/ })
    await expect(choices).toHaveCount(3)
    await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
      titles[1]!,
      titles[2]!,
      titles[0]!,
    ])
    await expect(dialog.getByText('Quero: ' + guest.name)).toHaveCount(2)
    await expect(
      dialog.getByText('Topo: ' + host.name + ' e ' + guest.name),
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Ver o Cartaz' }).click()
    await page.reload()
    await page.getByRole('link', { name: 'Retomar votação' }).click()
    await expect(choices).toHaveCount(3)
    await snap(page, test.info(), 'matches', dialog)
    if (test.info().project.name === 'mobile') await choices.last().tap()
    else await choices.last().press('Enter')
    await expect(
      dialog.getByRole('heading', { name: 'Deu match!' }),
    ).toBeVisible()
    await expect(
      dialog.getByRole('paragraph').filter({ hasText: titles[0]! }),
    ).toHaveText(titles[0]!)
    await snap(page, test.info(), 'chosen', dialog)
  },
)

test('replaying practice during a six-person turn leaves votes, ratings, history and metrics intact', async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== 'desktop',
    'the projects share the voting report',
  )
  const host = await ownOwner('Treino')
  await loginAs(page, host.email)
  const attendees = [host.person]
  for (let i = 1; i < 6; i++)
    attendees.push((await ownPerson('Convidado ' + i, host.person)).person)
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees, count: 5 }), {
      owner: host.person,
    }),
  )
  const state = async () => ({
    session: await engineRun((engine) => engine.run(readSession(session.id))),
    history: await engineRun((engine) =>
      engine.run(history({ person: host.person, viewer: host.person })),
    ),
    report: await engineRun((engine) => engine.run(votingReport)),
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/sessoes/' + session.id)
  await expect(sessionMenuButton(page)).toBeVisible()
  await pressVote(page)
  const dialog = phoneSwipe(page)
  await dialog.getByRole('button', { name: 'Começar com ' + host.name }).click()
  await pastTutorial(page)
  await vote(page, 'Topo')
  const second = dialog.getByText('Filme 2 de 20', { exact: true }).first()
  await expect(second).toBeVisible()
  const before = await state()
  expect(before.history.total).toBe(0)
  expect(before.report).toMatchObject({ starts: 1, pending: 1 })
  await dialog.getByRole('button', { name: 'Como votar' }).click()
  await practiceByButton(page)
  await expect(second).toBeVisible()
  expect(await state()).toEqual(before)
  await snap(page, test.info(), 'six-resumed', dialog)
})

// Let page.route hold the deal GET as well as the vote POST. The service
// worker otherwise handles the read before Playwright can intercept it.
const networkTest = test.extend({ serviceWorkers: 'block' })

async function holdVoting(page: Page) {
  let writes = 0
  let gate: ReturnType<typeof hold> | undefined
  function hold(method = 'GET') {
    const arrived = Promise.withResolvers<void>()
    const answer = Promise.withResolvers<boolean>()
    gate = { method, arrived, answer }
    return { method, arrived, answer }
  }
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    const method = request.method()
    if (
      method === 'POST'
        ? !request.postData()?.includes('shared')
        : !request.url().includes('away')
    )
      return route.continue()
    if (method === 'POST') writes++
    if (gate?.method === method) {
      const waiting = gate
      gate = undefined
      waiting.arrived.resolve()
      if (!(await waiting.answer.promise)) return route.abort()
    }
    return route.continue()
  })
  const flashes = await page.evaluateHandle(() => {
    const seen: string[] = []
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (
            /Sim ou não, um de cada vez|Trazendo os filmes/u.test(
              node.textContent ?? '',
            )
          )
            seen.push(node.textContent ?? '')
    }).observe(document.body, { childList: true, subtree: true })
    return seen
  })
  return { hold, writes: () => writes, flashes }
}

async function recoverVote(
  page: Page,
  network: Awaited<ReturnType<typeof holdVoting>>,
) {
  const dialog = phoneSwipe(page)
  const topo = answerButton(page, 'Topo')
  const position = () => dialog.evaluate((el) => [window.scrollY, el.scrollTop])
  const first = await dialog.getByRole('article').innerText()
  const save = network.hold('POST')
  await topo.focus()
  const before = await position()
  await topo.press('Enter')
  await save.arrived.promise
  await expect(topo).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await topo.click()
  const refresh = network.hold()
  save.answer.resolve(true)
  await refresh.arrived.promise
  await expect(topo).toBeFocused()
  expect(await position()).toEqual(before)
  expect(await dialog.getByRole('article').innerText()).toBe(first)
  await snap(page, test.info(), 'vote-wait', dialog)
  await expect(dialog.getByText('Salvando voto…')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  refresh.answer.resolve(false)
  const retry = page.getByRole('button', { name: 'Atualizar votação' })
  await expect(retry).toBeVisible()
  const failure = page.getByRole('dialog', { name: 'Falha na votação' })
  expect(await failure.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await snap(page, test.info(), 'vote-recovery', failure)
  await retry.click()
  await expect(dialog).toContainText('Filme 2 de 8')
  expect(network.writes()).toBe(2)
}

networkTest(
  'shared transitions keep the current screen until the next deal',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const guest = await ownPerson('Visita', host.person)
    await page.goto('/sessoes/nova')
    await callPresente(page, guest.name)
    await recommendWithSwipe(page, '3')
    const dialog = phoneSwipe(page)
    const network = await holdVoting(page)
    const entry = network.hold()
    await dialog
      .getByRole('button', { name: 'Começar com ' + host.name })
      .click()
    await entry.arrived.promise
    await snap(page, test.info(), 'entry-wait', dialog)
    await expect(dialog).toContainText('Quem começa?')
    entry.answer.resolve(true)
    await pastTutorial(page)
    await recoverVote(page, network)
    const retry = page.getByRole('button', { name: 'Atualizar votação' })
    const pass = network.hold()
    await dialog.getByRole('button', { name: 'Passar a vez' }).click()
    await page.getByRole('button', { name: 'Passar mesmo assim' }).click()
    await pass.arrived.promise
    await expect(dialog).toContainText('Filme 2 de 8')
    pass.answer.resolve(true)
    const begin = dialog.getByRole('button', {
      name: 'Sou ' + guest.name + ', começar',
    })
    const handoff = network.hold('POST')
    await begin.click()
    await handoff.arrived.promise
    await expect(begin).toBeVisible()
    handoff.answer.resolve(false)
    await retry.click()
    await begin.click()
    await expect(dialog).toContainText('Filme 1 de 1')
    await dialog.getByRole('link', { name: 'Voltar ao Cartaz' }).click()
    await expect(dialog).toHaveCount(0)
    expect(await network.flashes.jsonValue()).toEqual([])
    await page.reload()
    const resume = await holdVoting(page)
    const reload = resume.hold()
    const back = page.getByRole('link', { name: 'Retomar votação' })
    await back.click()
    await reload.arrived.promise
    await expect(back).toBeVisible()
    await expect(dialog).toHaveCount(0)
    reload.answer.resolve(false)
    await retry.click()
    await expect(dialog).toContainText('Vez de ' + guest.name)
    await expect(dialog).toContainText('Filme 1 de 1')
    expect(resume.writes()).toBe(0)
    expect(await resume.flashes.jsonValue()).toEqual([])
  },
)

test(
  'starter grid keeps navigation in reach',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const attendees = [host.person]
    for (let i = 1; i < 9; i++)
      attendees.push((await ownPerson('Convidado ' + i, host.person)).person)
    for (const size of [4, 9]) {
      const { session } = await engineRun((engine) =>
        engine.run(
          recommendSession({ attendees: attendees.slice(0, size), count: 5 }),
          { owner: host.person },
        ),
      )
      await page.goto('/sessoes/' + session.id)
      await expect(sessionMenuButton(page)).toBeVisible()
      await pressVote(page)
      const dialog = phoneSwipe(page)
      const choices = dialog.getByRole('button', { name: /^Começar com / })
      await expect(choices).toHaveCount(size)
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 540 })
        await page.evaluate((large) => {
          document.documentElement.style.fontSize = large ? '125%' : ''
        }, size === 9)
        await snap(page, test.info(), 'starter-' + size + '-' + width, dialog)
        const mixed = dialog.getByRole('button', { name: 'Votar por link' })
        await expect(mixed).toBeInViewport({ ratio: 1 })
        const back = dialog.getByRole('link', { name: 'Voltar ao Cartaz' })
        if (size === 4) {
          await expect(dialog).toContainText('14 filmes · meta de 4 aceites')
          await expect(choices.last()).toBeInViewport({ ratio: 1 })
        } else {
          const position = () =>
            dialog.evaluate((panel) => [window.scrollY, panel.scrollTop])
          const before = await position()
          await choices.first().focus()
          const first = await choices.first().boundingBox()
          for (let i = 1; i < size; i++) await page.keyboard.press('Tab')
          await expect(choices.last()).toBeFocused()
          await expect(choices.last()).toBeInViewport({ ratio: 1 })
          expect((await choices.first().boundingBox())!.y).toBeLessThan(
            first!.y,
          )
          expect(await position()).toEqual(before)
          await snap(page, test.info(), 'last-attendee-' + width, dialog)
        }
        await expect(back).toBeInViewport({ ratio: 1 })
        await expect(mixed).toBeInViewport({ ratio: 1 })
        const help = dialog.getByRole('button', { name: 'Como votar' })
        await help.click()
        await expect(dialog.getByText(/filmes extras/)).toBeInViewport()
        await help.click()
        await back.click()
        await pressVote(page)
      }
      if (size === 9)
        await dialog.getByRole('button', { name: 'Votar por link' }).click()
      else await choices.last().click()
      await expect(dialog.getByText('Quem começa?')).toHaveCount(0)
    }
  },
)

for (const own of [true, false])
  test(
    'a prior rating stays private when voting as ' +
      (own ? 'the owner' : 'another attendee'),
    { tag: '@layout' },
    async ({ page }) => {
      const host = await ownOwner('Sala')
      await loginAs(page, host.email)
      const guest = await ownPerson('Amiga', host.person)
      const voter = own ? host : guest
      const { session, films } = await engineRun((engine) =>
        engine.run(
          recommendSession({
            attendees: [host.person, guest.person],
            count: 5,
          }),
          { owner: host.person },
        ),
      )
      await engineRun((engine) =>
        engine.run(
          personRate({
            person: voter.person,
            ratings: [{ film: films[0]!.id, rating: 10 }],
          }),
          { owner: host.person },
        ),
      )
      await page.goto('/sessoes/' + session.id)
      await expect(sessionMenuButton(page)).toBeVisible()
      await pressVote(page)
      const dialog = phoneSwipe(page)
      await dialog
        .getByRole('button', { name: 'Começar com ' + voter.name })
        .click()
      await pastTutorial(page)
      await dialog.getByRole('button', { name: 'Já vi', exact: true }).click()
      await expect(
        dialog.getByRole('button', {
          name: own ? 'Gostei' : 'Gostei · 3,5 estrelas',
          exact: true,
        }),
      ).toBeVisible()
      await expect(dialog.getByText('Sua nota será mantida')).toHaveCount(
        own ? 1 : 0,
      )
      if (own) await snap(page, test.info(), 'preserved', dialog)
    },
  )

/** Presses Votar in the first turn of the page's own loop after React
 * committed it, where a press made while the page hydrates lands. */
function pressAsVoteCommits() {
  type Fiber = {
    type: unknown
    stateNode: unknown
    child: Fiber | null
    sibling: Fiber | null
  }
  const committed = () => {
    const root = Object.entries(document).find(([key]) =>
      key.startsWith('__reactContainer$'),
    )?.[1] as { stateNode: { current: Fiber } } | undefined
    const left = root ? [root.stateNode.current] : []
    for (let at = left.pop(); at; at = left.pop()) {
      const node = at.stateNode
      if (at.type === 'a' && node instanceof HTMLElement)
        if (node.textContent === 'Votar') return node
      if (at.sibling) left.push(at.sibling)
      if (at.child) left.push(at.child)
    }
    return null
  }
  const turns = new MessageChannel()
  turns.port1.onmessage = () => {
    const vote = committed()
    if (vote) vote.click()
    else turns.port2.postMessage(null)
  }
  turns.port2.postMessage(null)
}

test('a press on Votar as the page hydrates opens the swipe', async ({
  page,
}) => {
  const host = await ownOwner('Sala')
  await loginAs(page, host.email)
  const guest = await ownPerson('Amiga', host.person)
  const { session } = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: [host.person, guest.person], count: 5 }),
      { owner: host.person },
    ),
  )
  await page.addInitScript(pressAsVoteCommits)
  await page.goto('/sessoes/' + session.id)
  await expect(
    phoneSwipe(page).getByRole('button', { name: /^Começar com / }),
  ).toHaveCount(2)
})

networkTest(
  'four attendees choose a rewatch after practice, undo and resume',
  { tag: '@layout' },
  async ({ page }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const guests: Awaited<ReturnType<typeof ownPerson>>[] = []
    for (const name of ['Ana', 'Bia', 'Cris'])
      guests.push(await ownPerson(name, host.person))
    const { session, films } = await engineRun((engine) =>
      engine.run(
        recommendSession({
          attendees: [host.person, ...guests.map((guest) => guest.person)],
          count: 5,
        }),
        { owner: host.person },
      ),
    )
    const person = host.person
    const rating = (film: string) =>
      engineRun((engine) =>
        engine.run(personRatingOf({ person, film }), { owner: person }),
      )
    await engineRun((engine) =>
      engine.run(
        personRate({
          person,
          ratings: [
            { film: films[0]!.id, rating: 10 },
            { film: films[1]!.id, rating: 8 },
          ],
        }),
        { owner: person },
      ),
    )
    await page.goto('/sessoes/' + session.id)
    await expect(sessionMenuButton(page)).toBeVisible()
    await pressVote(page)
    const dialog = phoneSwipe(page)
    const choose = (name: string) =>
      dialog.getByRole('button', { name, exact: true, disabled: false }).click()
    const at = (n: number) =>
      expect(dialog).toContainText('Filme ' + n + ' de 14')
    await expect(dialog).toContainText('14 filmes · meta de 4 aceites')
    await choose('Começar com ' + host.name)
    await practice(page)
    await choose('Já vi')
    await choose('Gostei')
    await at(2)
    await choose('Já vi')
    await choose('Gostei muito')
    await expect(dialog).toContainText('Veria de novo hoje?')
    await choose('Voltar')
    await choose('Gostei muito')
    await choose('Quero')
    await at(3)
    await choose('Desfazer')
    await at(2)
    await page.reload()
    if (!(await dialog.isVisible()))
      await page.getByRole('link', { name: 'Retomar votação' }).click()
    await at(2)
    await choose('Já vi')
    await expect(dialog).toContainText('Sua nota será mantida')
    await choose('Gostei muito')
    await choose('Quero')
    await at(3)
    await choose('Já vi')
    await choose('Gostei muito · 4,5 estrelas')
    const network = await holdVoting(page)
    const save = network.hold('POST')
    await choose('Topo')
    await save.arrived.promise
    await page.keyboard.press('ArrowRight')
    await at(3)
    save.answer.resolve(false)
    await page.getByRole('button', { name: 'Atualizar votação' }).click()
    await at(3)
    expect(await rating(films[2]!.id)).toBeNull()
    await choose('Já vi')
    await choose('Gostei muito · 4,5 estrelas')
    const commit = network.hold('POST')
    await choose('Topo')
    await commit.arrived.promise
    await page.keyboard.press('ArrowDown')
    commit.answer.resolve(true)
    await at(4)
    await choose('Desfazer')
    await at(3)
    await expect(dialog.getByRole('article')).toBeVisible()
    await choose('Já vi')
    await choose('Gostei muito · 4,5 estrelas')
    await choose('Topo')
    await at(4)
    expect(network.writes()).toBe(4)
    expect(await network.flashes.jsonValue()).toEqual([])
    expect(await rating(films[2]!.id)).toBeNull()
    await choose('Passar a vez')
    await choose('Passar mesmo assim')
    for (const guest of guests) {
      await choose('Sou ' + guest.name + ', começar')
      await expect(dialog).toContainText('Filme 1 de 2')
      await choose('Topo')
      await expect(dialog).toContainText('Filme 2 de 2')
      await choose('Topo')
    }
    const choices = dialog.getByRole('button', { name: /Hoje é este/ })
    await expect(choices).toHaveCount(2)
    await expect(dialog.getByText('Quero: ' + host.name)).toBeVisible()
    await snap(page, test.info(), 'four-matches', dialog)
    await choices.first().click()
    await expect(dialog).toContainText('Deu match!')
    for (const [i, value] of [10, 8, 9].entries())
      expect(await rating(films[i]!.id)).toMatchObject({ rating: value })
  },
)

test(
  'the Cartaz resumes the same turn below the Presentes',
  { tag: '@layout' },
  async ({ page }) => {
    const mobile = test.info().project.name === 'mobile'
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    const guests = []
    for (const name of [
      'Ana Beatriz de Almeida Souza',
      'Maria Eduarda da Silva',
      'Alexandre Rodrigues',
    ]) {
      guests.push(await ownPerson(name, host.person))
    }
    await page.goto('/sessoes/nova')
    for (const guest of guests) await callPresente(page, guest.name)
    await recommendWithSwipe(page, '3')
    const dialog = phoneSwipe(page)
    await dialog
      .getByRole('button', { name: 'Começar com ' + host.name })
      .click()
    await pastTutorial(page)
    await vote(page, 'Topo')
    await expect(
      dialog.getByText('Filme 2 de 14', { exact: true }).first(),
    ).toBeVisible()
    const film = await dialog.getByRole('article').innerText()
    await dialog.getByRole('link', { name: 'Voltar ao Cartaz' }).click()
    if (mobile) await page.setViewportSize({ width: 320, height: 740 })
    await page.reload()
    await expect(sessionMenuButton(page)).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await snap(page, test.info(), 'cartaz-header')
    const resume = page.getByRole('link', { name: 'Retomar votação' })
    await expect(resume).toBeVisible()
    const people = await page
      .locator('header p')
      .filter({ hasText: 'Alexandre Rodrigues' })
      .boundingBox()
    const date = await page
      .getByRole('heading', { name: 'sex, 20 nov' })
      .boundingBox()
    const menu = await sessionMenuButton(page).boundingBox()
    expect(date!.x + date!.width).toBeLessThan(menu!.x)
    expect(people!.y).toBeGreaterThanOrEqual(menu!.y + menu!.height)
    const action = await resume.boundingBox()
    expect(action!.y).toBeGreaterThan(people!.y + people!.height)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width)
    if (mobile) await resume.tap()
    else await resume.press('Enter')
    await expect(dialog).toContainText('Vez de ' + host.name)
    await expect(dialog.getByRole('article')).toHaveText(film, {
      useInnerText: true,
    })
  },
)

// The Sessions screens over the build, on the fixture copy (never the real
// filmes-dados): the Dono asks for a Session with the form, sees its
// Recomendação, finds it among the open Sessions with the way to its
// Feedback. The two projects share the copy, so each opens Sessions for its
// own group (desktop: Bruno and Iara; mobile: Bruno and Quim) and reads the
// id from the page it lands on. `E2E_SCREENSHOTS=<folder>` saves a capture
// of each screen.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  billboardModel,
  sessionTonight,
  castVotes,
  createHousehold,
  listSessions,
  personVeto,
  recommend,
  readPeople,
  recommendSession,
  recordFeedback,
  sessionRedoRequest,
} from '@filmes/engine'
import {
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import {
  callPresente,
  closeAdjust,
  engineRoot,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  notice,
  openAdjust,
  onSteps,
  toStep,
  openVia,
  ownName,
  ownOwner,
  ownPerson,
  pastTutorial,
  pickOther,
  recommendNew,
  roomForOpenSessions,
  sessionLinkOn,
  snap,
  test,
} from './support'

// Both projects open their Sessions as Bruno on this file's copy, more than
// the 30 a Conta keeps open (#527).
test.beforeAll(() => roomForOpenSessions(200))

/** Opens a new Session from the form (`recommendNew`). */
const ask = recommendNew

/** A Clima asked, apart from the same chip under "Nada de" (#346); on its
 * step of Nova Sessão (#1480), or in the card of Editar o pedido. */
const mood = (page: Page, name: string) =>
  page
    .getByRole('region', {
      name: /^(Qual o clima de hoje\?|(Programa, )?Clima e tempo)$/u,
      includeHidden: true,
    })
    .getByRole('checkbox', { name, includeHidden: true })

/** The night on the bar by Recomendar: the request's one summary, which
 * names what "Ajustar" only counts (#1166). */
const nightLine = (page: Page) => page.locator('[data-action-bar] p').last()

/** The "Ajustar" button: it names what is off the default, and its
 * description counts it (#1353). */
const adjustButton = (page: Page) =>
  page.getByRole('button', { name: 'Ajustar', exact: true })

/** The Tempo's own minutes: "outra" opens the field in place (#1157). */
async function maxDuration(page: Page, minutes: string) {
  if (onSteps(page)) await toStep(page, 'tempo')
  const field = page.getByLabel('Duração máxima', { exact: false })
  if (!(await field.isVisible()))
    await page.getByRole('button', { name: 'outra', exact: true }).click()
  await field.fill(minutes)
}

async function checkMood(page: Page, name: string) {
  if (onSteps(page)) await toStep(page, 'clima')
  await mood(page, name).check()
}

/** Nova Sessão once it has hydrated: on a step, Continuar moves the steps
 * only then (#1480); on the summary, the bar by Recomendar says the night
 * only then. A click before it posts the form plainly. */
const newSessionReady = (page: Page) =>
  expect(
    page
      .locator('[data-action-bar] button:enabled')
      .filter({ hasText: /^(Continuar|Ver o resumo)$/u })
      .or(page.getByText(/^Só você(?: · |$)/u)),
  ).toBeVisible()

const openedId = (page: Page) =>
  decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1) ?? '')

const sessionFile = async (id: string) =>
  (await engineRun((engine) => engine.run(listSessions))).sessions.find(
    (s) => s.id === id,
  )

/** The head's ⋯ menu (#272). */
const openMenu = (page: Page) => page.getByLabel('Mais ações da Sessão').click()

const sessionLinkFor = async (page: Page, person: string) => {
  const href = new URL(await sessionLinkOn(page))
  href.searchParams.set('presente', person)
  return href.href
}

/** The open Session `id` in the list, with the way to its Feedback. */
async function findInList(page: Page, info: TestInfo, id: string) {
  await openVia(page, 'Hoje', 'Sessões')
  const row = page
    .getByRole('list', { name: 'Sessões' })
    .getByRole('listitem')
    .filter({
      has: page.locator(`a[href="/sessoes/${id}"]`),
    })
  await expect(row).toContainText('eu e a Iara')
  await expect(
    row.getByRole('link', { name: 'Contar como foi' }),
  ).toHaveAttribute('href', `/sessoes/${id}/contar`)
  await snap(page, info, 'sessoes-lista-com-sessao')
}

test('the Dono opens a Session with Restrições and finds it in the list', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  await snap(page, info, 'inicio')
  await openVia(page, 'Hoje', 'Sessões')
  await expect(page).toHaveURL(/\/sessoes$/)
  await snap(page, info, 'sessoes-lista')

  // Bruno's list is empty until a test running beside this one opens him a
  // Sessão, and the empty list has its own link in place of the header's
  // (#272, #1346).
  await page
    .getByRole('link', { name: 'Nova Sessão', exact: true })
    .or(page.getByRole('link', { name: 'Pedir filme', exact: true }))
    .click()
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  await expect(page.getByRole('checkbox', { name: /Bruno/ })).toBeChecked()
  await callPresente(page, 'Iara')
  await page.getByLabel('Em uma frase', { exact: false }).fill('eu e a Iara')
  await snap(page, info, 'sessoes-nova')
  // A step per screen (#1480): Clima, Tempo, Limites, then the summary.
  await checkMood(page, 'leve')
  await maxDuration(page, '130')
  await toStep(page, 'limites')
  await page.getByRole('checkbox', { name: 'Nada lento' }).check()
  await openAdjust(page)
  await page.getByLabel('Quantos filmes', { exact: false }).fill('3')
  await snap(page, info, 'sessoes-nova-ajustar')
  await ask(page)

  // The sentence is read on Recomendar (#1071): its note comes along.
  await expect(page).toHaveURL(
    /\/sessoes\/2026-11-20-iara[^/]*\?feito=aberta&nota=[\w-]+$/,
  )
  const id = openedId(page)
  // A new Session opens on its Cartaz, with no notice above it (#272).
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'sex, 20 nov',
  )
  await expect(
    page.getByRole('img', { name: /até 2h10 · .*nada lento/ }),
  ).toBeVisible()
  const films = page.getByRole('article')
  await expect(films.first()).toBeVisible()
  expect(await films.count()).toBeLessThanOrEqual(3)
  await snap(page, info, 'sessoes-aberta')

  // The engine wrote what the form asked.
  const written = await sessionFile(id)
  expect(written).toMatchObject({
    open: true,
    attendees: ['bruno', 'iara'],
    request: 'eu e a Iara',
    moods: ['leve'],
    constraints: ['até 2h10', 'nada lento'],
  })

  await findInList(page, info, id)
})

test('“Ajustar” on Nova Sessão turns a decade away and keeps only a Clima (#989, #1157)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const sheet = await openAdjust(page)
  // One scroll, a title per section, and the count on the foot's button
  // (#1424).
  const titles = await sheet.getByRole('heading').allTextContents()
  // "Parecido com" and the Com fulano are a step of their own (#1480).
  const sections = ['Painel', 'Filtros', 'Restrições']
  expect(titles.filter((title) => sections.includes(title))).toEqual(sections)
  await sheet.getByRole('button', { name: /^leve/ }).click()
  await sheet.getByRole('button', { name: /^Anos 1970/ }).click()
  await sheet.getByRole('button', { name: /^Anos 1970/ }).click()
  await expect(
    sheet.getByRole('button', { name: /^Usar filtros · \d+ filmes?$/u }),
  ).toBeInViewport()
  await snap(page, info, 'sessoes-nova-filtros')
  await closeAdjust(page)
  await expect(nightLine(page)).toContainText('sem Anos 1970')
  await expect(adjustButton(page)).toHaveAccessibleDescription(
    /ajustes? fora do padrão$/u,
  )
  await ask(page)

  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta$/)
  const written = await sessionFile(openedId(page))
  expect(written?.moods).toEqual(['leve'])
  expect(written?.constraints).toEqual(
    expect.arrayContaining([expect.stringMatching(/^sem /)]),
  )
})

test('two decades on the Limites step reach the request (#1506)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const limits = await toStep(page, 'limites')
  const decades = limits.getByRole('group', { name: 'Década' })
  await decades.getByRole('button', { name: 'anos 80' }).click()
  await decades.getByRole('button', { name: 'anos 90' }).click()
  await expect(
    decades.getByRole('button', { name: 'Tanto faz' }),
  ).toHaveAttribute('aria-pressed', 'false')
  await snap(page, info, 'sessoes-nova-decadas')
  await toStep(page, 'resumo')
  await expect(
    page.getByRole('button', { name: /^Limites: anos 80 e 90/ }),
  ).toBeVisible()
  await ask(page)

  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta$/)
  const written = await sessionFile(openedId(page))
  expect(written?.constraints).toEqual(
    expect.arrayContaining([expect.stringMatching(/anos 1980.*anos 1990/)]),
  )
})

test('“Mais alguém?” makes a Pessoa in place and checks her, the form kept (#971)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Pessoa per project')
  // A name of this run alone: a retry would find hers taken (#1054).
  const name = ownName('Zuleica')
  const slug = name.toLowerCase().replace(' ', '-')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await checkMood(page, 'leve')
  await toStep(page, 'quem')
  // Iara has few Notas, but is not coming: no link for her (#971).
  await expect(
    page.getByRole('link', { name: 'Avaliar o que Iara já viu' }),
  ).toHaveCount(0)
  // "Criar pessoa nova" is the combobox's last option (#1156).
  await pickOther(page, page.getByRole('option', { name: 'Criar pessoa nova' }))
  await page.getByLabel('Vai ver com alguém?', { exact: false }).fill(name)
  await page.getByRole('button', { name: 'Acrescentar', exact: true }).click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/nova\\?.*pessoa=${slug}`, 'u'),
  )
  await expect(notice(page)).toHaveText(`Pronto: ${name} vai assistir.`)
  await expect(page.getByRole('checkbox', { name })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /Bruno/ })).toBeChecked()
  await expect(mood(page, 'leve')).toBeChecked()
  await snap(page, info, 'sessoes-nova-pessoa')
  // The same name again is refused under the field, over what was typed.
  await pickOther(page, page.getByRole('option', { name: 'Criar pessoa nova' }))
  await page.getByLabel('Vai ver com alguém?', { exact: false }).fill(name)
  await page.getByRole('button', { name: 'Acrescentar', exact: true }).click()
  await expect(page).toHaveURL(/pessoa-erro=/)
  await expect(
    page.getByLabel('Vai ver com alguém?', { exact: false }),
  ).toHaveValue(name)
})

test('“Nova Sessão com” a director opens a Session of her films only (#650)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  // Helena Prado (Q9000001) directs tt9000101 to tt9000105 in the fixture.
  const hers = ['tt9000101', 'tt9000102', 'tt9000103', 'tt9000104', 'tt9000105']
  await loginAsBruno(page)
  await page.goto('/sessoes/nova?com=Q9000001')
  await newSessionReady(page)

  // The page opens on the summary (#1480): who came in the link is its
  // Parecido line, and is on that step.
  await expect(
    page.getByRole('button', { name: /^Parecido: .*Helena Prado/u }),
  ).toBeVisible()
  await toStep(page, 'parecido')
  await expect(
    page
      .getByRole('region', { name: 'Com um diretor ou ator?' })
      .getByRole('button', { name: /^Helena Prado.*incluído$/u }),
  ).toBeVisible()
  await snap(page, info, 'sessoes-nova-com')
  await ask(page)

  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta$/)
  const session = openedId(page)
  await expect(page.getByText(/com Helena Prado/).first()).toBeVisible()
  const { films } = await engineRun((engine) =>
    engine.run(billboardModel({ session })),
  )
  expect(films.length).toBeGreaterThan(0)
  for (const film of films) expect(hers).toContain(film.id)
})

/** The chip of `age` in "Idade da criança mais nova", the one child
 * control once the request says an age (#1276). */
const childAge = (page: Page, age: string) =>
  page
    .getByRole('radiogroup', {
      name: 'Idade da criança mais nova',
      includeHidden: true,
    })
    .getByRole('radio', { name: age, includeHidden: true })

test('“Ler” fills the form from one sentence and says what it left out', async ({
  page,
}, info) => {
  // Reads only, so both projects run it: no Session is opened.
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await snap(page, info, 'sessoes-nova-frase-vazia')

  // "Ler" with no sentence: the page says so, in place (#235).
  await page.getByRole('button', { name: 'Ler' }).click()
  await expect(page.getByRole('alert')).toContainText('Escreva a frase')
  await expect(page).toHaveURL(/\/sessoes\/nova$/)

  // What the Dono set before "Ler" stays: the reading fills on top.
  await checkMood(page, 'pra rir')
  const sentence =
    'eu e a Iara, algo leve, até 2h, tem criança de 7, nada lento, parecido com Reprise, com pipoca'
  await toStep(page, 'quem')
  await page.getByLabel('Em uma frase', { exact: false }).fill(sentence)
  await page.getByRole('button', { name: 'Ler' }).click()
  // The sentence travels in a note, never in the URL.
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)

  await expect(page.getByLabel('Em uma frase', { exact: false })).toHaveValue(
    sentence,
  )
  // Back on Quem (#1504): the steps hold what it read.
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(
    page.getByRole('checkbox', { name: /Bruno/, includeHidden: true }),
  ).toBeChecked()
  await expect(
    page.getByRole('checkbox', { name: 'Iara', includeHidden: true }),
  ).toBeChecked()
  await expect(mood(page, 'pra rir')).toBeChecked()
  await expect(mood(page, 'leve')).toBeChecked()
  // The Limites are a step.
  await expect(
    page.getByRole('checkbox', { name: 'Nada lento', includeHidden: true }),
  ).toBeChecked()
  await expect(page.getByLabel('Duração máxima', { exact: false })).toHaveValue(
    '2h',
  )
  await expect(childAge(page, '7')).toBeChecked()
  const said = notice(page)
  await expect(said).toContainText('Entendi: você, Iara')
  await expect(said).toContainText('Deixei “pipoca” de fora')
  await expect(
    page.getByText('Qual destes filmes você quis dizer com “Reprise”?'),
  ).toBeVisible()
  await snap(page, info, 'sessoes-nova-frase-lida')

  // "Usar" on one of the films takes it for "Parecido com" in place, and
  // the form keeps what "Ler" filled.
  await page.getByRole('button', { name: 'Usar Reprise (2004)' }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)
  // The summary's bar says the night (#1166).
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText('nada lento')
  await expect(nightLine(page)).toContainText('parecidos com Reprise (2004)')
  await snap(page, info, 'sessoes-nova-parecido')
  await expect(mood(page, 'pra rir')).toBeChecked()
  await expect(childAge(page, '7')).toBeChecked()
})

/** Types `sentence` in Nova Sessão and taps Recomendar without "Ler"
 * (#1071): the Session carries the Clima and the duration it asked, and
 * the Cartaz says what it read. */
async function recommendFromSentence(
  page: Page,
  sentence: string,
  javaScript = true,
) {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  if (javaScript) await newSessionReady(page)
  await page.getByLabel('Em uma frase', { exact: false }).fill(sentence)
  await ask(page)
  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta/)
  const asked = await engineRun((engine) =>
    engine.run(sessionRedoRequest(openedId(page))),
  )
  expect(asked.request).toBe(sentence)
  expect(asked.moods).toEqual(expect.arrayContaining(['leve', 'pra rir']))
  expect(asked.maxDuration).toBe(100)
  await expect(page.getByText(/^Da sua frase, entendi:/)).toBeVisible()
}

test('Recomendar reads the sentence “Ler” did not (#1071)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await recommendFromSentence(page, 'algo leve pra rir, até 1h40')
  await snap(page, info, 'sessoes-frase-sem-ler')
})

test.describe('with the JavaScript off', () => {
  test.use({ javaScriptEnabled: false })

  test('Recomendar reads the sentence, with no “Ler” to run (#1071)', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'one group per project')
    await recommendFromSentence(
      page,
      'quero algo leve pra rir, até 1h40',
      false,
    )
  })
})

test('the Dono saves the form as a Programa, taps it on a new form and manages it on Meu gosto (#635)', async ({
  page,
}, info) => {
  // A name of this run alone: the projects and repeats share the fixture
  // copy, and two Programas of one name are refused (#1054).
  const name = ownName('Sexta')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await checkMood(page, 'leve')
  await maxDuration(page, '100')
  // On the summary (#1480).
  await toStep(page, 'resumo')
  await page.getByText('Salvar como Programa', { exact: true }).click()
  await page.getByLabel('Nome do Programa', { exact: false }).fill(name)
  await page.getByRole('button', { name: 'Salvar Programa' }).click()
  await expect(page).toHaveURL(
    /\/sessoes\/nova\?programa=salvo&nota=[\w-]+&passo=resumo$/,
  )
  await expect(page.getByText(/Programa salvo/)).toBeVisible()
  await snap(page, info, 'sessoes-nova-programa-salvo')

  // A fresh form: her Programa is a shortcut of the first step after the
  // fixed ones, and it fills the steps and stays on Quem (#1504).
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const chip = page
    .getByRole('region', { name: 'Ou vá direto', includeHidden: true })
    .getByRole('button', { name, includeHidden: true })
  await expect(chip).toContainText('seu')
  await chip.click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  // Under the chip, before and after the tap, what it holds (#1166).
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('leve · até 1h40', { exact: true })).toBeVisible()
  await expect(mood(page, 'leve')).toBeChecked()
  await expect(page.getByLabel('Duração máxima', { exact: false })).toHaveValue(
    '1h40',
  )

  // Meu gosto lists it, and takes it out.
  await page.goto('/meu-gosto')
  const mine = page.getByRole('region', { name: 'Programas' })
  await expect(mine.getByText(name, { exact: true })).toBeVisible()
  await snap(page, info, 'meu-gosto-programas')
  await mine.getByRole('button', { name: `Excluir o Programa ${name}` }).click()
  await expect(mine.getByRole('status')).toHaveText('Programa excluído.')
  await expect(mine.getByText(name, { exact: true })).toHaveCount(0)
})

test('the child Programa stays marked and asks the child’s age on the Limites (#1103, #1480)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const programs = page.getByRole('region', {
    name: 'Ou vá direto',
    includeHidden: true,
  })
  const chip = programs.getByRole('button', {
    name: 'Noite com as crianças',
    includeHidden: true,
  })
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await chip.click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  const limits = await toStep(page, 'limites')
  const ages = limits.getByRole('radiogroup', {
    name: 'Idade da criança mais nova',
  })
  await expect(ages.getByRole('radio', { name: 'L' })).toBeChecked()
  await ages.getByRole('radio', { name: '10' }).check()
  await expect(ages.getByRole('radio', { name: '10' })).toBeChecked()
  // The age refines the Programa: it stays marked; and it says nada
  // violento now (#1103).
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(chip).toHaveAccessibleDescription(/nada violento/u)
  await toStep(page, 'resumo')
  await expect(page.locator('[data-action-bar]')).toContainText(
    'com criança de 10 anos',
  )
  await snap(page, info, 'sessoes-nova-programa-crianca')
})

test('the Continuar bar names a Presente of another Conta and says every limit (#1103)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  // Lia signs up (a Conta of the cadastro, her Pessoa made by her first
  // login): Dora's Conta never gets to choose her.
  const liaName = ownName('Lia')
  const liaEmail = `${liaName.toLowerCase().replace(' ', '.')}@example.org`
  const dora = await ownOwner('Dora')
  await loginAs(page, dora.email)
  await page.context().clearCookies()
  await loginAs(page, liaEmail)
  await page.context().clearCookies()
  await loginAs(page, dora.email)
  const lia = (await engineRun((engine) => engine.run(readPeople))).find(
    (p) => p.email === liaEmail,
  )
  if (lia === undefined) throw new Error('Lia has no Pessoa')
  await engineRun((engine) =>
    engine.run(
      // With no Conta, as the Link da Sessão runs: it sees both.
      recommendSession({
        attendees: [dora.person, 'iara', lia.slug],
        count: 3,
      }),
    ),
  )
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  // The bar comes only with a Presente in common besides Dora (#1117):
  // Lia is no one Dora's Conta can check, Iara is.
  await callPresente(page, 'Iara')
  // The years are a Limite (#1480); Recomendar from the summary.
  await toStep(page, 'limites')
  // The years are in "Ano exato" (#1506).
  await page.getByText('Ano exato', { exact: true }).click()
  await page.getByLabel('Lançado desde', { exact: false }).fill('1990')
  await page.getByLabel('Lançado até', { exact: false }).fill('1999')
  await toStep(page, 'resumo')
  await page.getByRole('button', { name: 'Recomendar', exact: true }).click()
  const bar = page.locator('[data-action-bar]')
  await expect(bar).toContainText(`Sessão de hoje com Iara e ${lia.name}`)
  await expect(bar).not.toContainText(lia.slug)
  await expect(bar).toContainText('entre 1990 e 1999')
  await expect(bar).not.toContainText('limite')
  await snap(page, info, 'sessoes-nova-continuar-nomes')
})

test('the Nota mínima: “Ler” sets the select and the bar says it (#648)', async ({
  page,
}) => {
  // Reads only, so both projects run it: no Session is opened.
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)

  await page
    .getByLabel('Em uma frase', { exact: false })
    .fill('algo leve, nota 8 ou mais')
  await page.getByRole('button', { name: 'Ler' }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)

  const select = page.getByLabel('Nota mínima no IMDb')
  await expect(select).toHaveValue('8')
  await expect(notice(page)).toContainText('nota 8+ no IMDb')
  // A Limite (#1480): on its step, and in the summary, not in "Ajustar".
  await toStep(page, 'limites')
  await select.selectOption('9')
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText('nota 9+')
  await expect(adjustButton(page)).toHaveText('Ajustar')
})

test('the form says why it refused, and “o gosto de uma Pessoa” orders', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)

  // No Presente: the page refuses before the engine, in place, with the
  // form as it was (#235).
  await page.getByRole('checkbox', { name: /Bruno/ }).uncheck()
  await ask(page)
  await expect(page.getByRole('alert')).toContainText(
    'Marque pelo menos um Presente',
  )
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  await expect(page.getByRole('checkbox', { name: /Bruno/ })).not.toBeChecked()
  await snap(page, info, 'sessoes-recusa')

  // A film the Catálogo does not have (from a link): the engine refuses.
  await page.goto('/sessoes/nova?parecido=tt0000001')
  await newSessionReady(page)
  await ask(page)
  await expect(page.getByRole('alert')).toContainText('Parecido com')
  // The refusal is of the Parecido: the form comes back on that step.
  await page.getByRole('button', { name: 'Tirar tt0000001' }).click()

  await callPresente(page, 'Quim')
  await openAdjust(page)
  await page.getByRole('radio', { name: 'O gosto de uma Pessoa' }).check()
  await page.getByRole('combobox', { name: /^De quem/ }).selectOption('quim')
  await ask(page)
  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-quim[^/]*\?feito=aberta$/)
  const id = openedId(page)
  expect((await sessionFile(id))?.attendees).toEqual(['bruno', 'quim'])
  await snap(page, info, 'sessoes-aberta')
})

test(
  'a step of the Painel goes into the Session’s version (#493)',
  { tag: '@layout' },
  async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'one Session per project')
    await loginAsBruno(page)
    await page.goto('/sessoes/nova')
    await newSessionReady(page)
    await toStep(page, 'resumo')
    await expect(adjustButton(page)).toHaveText('Ajustar')
    const sheet = await openAdjust(page)
    // Full height on the phone, as the Galeria's Filtros (#1157).
    const box = await sheet.boundingBox()
    expect(box?.height).toBeCloseTo(page.viewportSize()?.height ?? 0, 0)
    const slider = page.getByRole('slider', {
      name: 'Conhecido ou Desconhecido',
    })
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    await expect(slider).toHaveAttribute('aria-valuetext', 'Desconhecido')
    await snap(page, info, 'sessoes-nova-painel')
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(nightLine(page)).toContainText('Desconhecido')
    await expect(adjustButton(page)).toHaveAccessibleDescription(
      '1 ajuste fora do padrão',
    )
    await ask(page)
    await expect(page).toHaveURL(
      /\/sessoes\/2026-11-20-bruno[^/]*\?feito=aberta$/,
    )
    const file = readFileSync(
      join(engineRoot(), 'data', 'sessions', `${openedId(page)}.md`),
      'utf8',
    )
    expect(file).toMatch(/context:[\s\S]*\bpanel: \{popularity: 4\}/u)
  },
)

test('a tag the picker finds goes into the Session’s version (#588)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await openAdjust(page)
  await page
    .getByRole('searchbox', { name: 'Subgênero ou tag' })
    .fill('enemies')
  // The picker finds the tag by its name and shows its pt-BR label.
  await page.getByRole('button', { name: 'Pôr de inimigos a amantes' }).click()
  await snap(page, info, 'sessoes-nova-tags')
  await closeAdjust(page)
  await expect(nightLine(page)).toContainText('de inimigos a amantes')
  await ask(page)
  await expect(page).toHaveURL(
    /\/sessoes\/2026-11-20-bruno[^/]*\?feito=aberta$/,
  )
  const file = readFileSync(
    join(engineRoot(), 'data', 'sessions', `${openedId(page)}.md`),
    'utf8',
  )
  expect(file).toMatch(/tag[\s\S]*enemies to lovers/u)
})

test('two tiles of the Grade de sementes become the Parecido (#499)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  // On the Parecido step (#1480).
  await toStep(page, 'parecido')
  // The grid asks for its tiles once it comes near the screen (#888).
  await page
    .getByRole('heading', { name: 'Filmes como o de hoje' })
    .scrollIntoViewIfNeeded()
  const grid = page.getByRole('list', { name: 'Filmes como o de hoje' })
  const farol = grid.getByRole('button', { name: /^O Farol de Areia/u })
  await farol.click()
  await expect(farol).toHaveAttribute('aria-pressed', 'true')
  // The pick opens 3 similar tiles right after it; the second is one.
  const second = grid.getByRole('listitem').nth(1).getByRole('button')
  await second.click()
  await expect(page.getByText('Sua escolha · 2')).toBeVisible()
  await snap(page, info, 'sessoes-nova-sementes')
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText(
    'parecidos com O Farol de Areia (2012) e ',
  )
  const similar = (
    await page.locator('input[name="parecido"]').inputValue()
  ).split(',')
  expect(similar).toHaveLength(2)
  expect(similar[0]).toBe('tt9000101')
  await ask(page)
  await expect(page).toHaveURL(
    /\/sessoes\/2026-11-20-bruno[^/]*\?feito=aberta$/,
  )
  const file = readFileSync(
    join(engineRoot(), 'data', 'sessions', `${openedId(page)}.md`),
    'utf8',
  )
  for (const id of similar)
    expect(file).toMatch(new RegExp(String.raw`similar[\s\S]*${id}`, 'u'))
})

// The Séries de TV in the Painel (#531): with "Série" checked, the Grade
// de sementes is of shows; Vila Serena picked, the Session is of shows only.
test('with “Série”, the Grade de sementes and the Session are of shows (#531)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the panel stays in the page')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  // The toggle's radio is under its label: the tap is on the word.
  await toStep(page, 'tipo')
  await page
    .getByRole('radiogroup', { name: 'Filme ou série?' })
    .getByText('Série', { exact: true })
    .click()
  await expect(page.getByRole('radio', { name: 'Série' })).toBeChecked()
  await toStep(page, 'parecido')
  // The grid asks for its tiles once it comes near the screen (#888).
  await page
    .getByRole('heading', { name: 'Séries como a de hoje' })
    .scrollIntoViewIfNeeded()
  const grid = page.getByRole('list', { name: 'Séries como a de hoje' })
  const vila = grid.getByRole('button', { name: /^Vila Serena/u })
  await vila.click()
  await expect(vila).toHaveAttribute('aria-pressed', 'true')
  await expect(grid.getByRole('button', { name: /^O Farol/u })).toHaveCount(0)
  await snap(page, info, 'sessoes-nova-series')
  await ask(page)
  // The fixture has three shows: the Falta comes as a notice (`nota`).
  await expect(page).toHaveURL(
    /\/sessoes\/2026-11-20-bruno[^/?]*\?feito=aberta(&nota=[\w-]+)?$/,
  )
  const file = readFileSync(
    join(engineRoot(), 'data', 'sessions', `${openedId(page)}.md`),
    'utf8',
  )
  expect(file).toMatch(/\bkind: show\b/u)
  const ids = [...file.matchAll(/\bid: (tt\d+)/gu)].map((m) => m[1])
  expect(ids.length).toBeGreaterThan(0)
  for (const id of ids) expect(id).toMatch(/^tt90507\d\d$/u)
})

/** The Presente of this run of the test alone, slug and name: a guest
 * the fixture has would carry the Votos, Já vi and Trocados of every other
 * test that runs at the same time (#1054). */
const guestOf = (info: TestInfo) =>
  ownPerson(info.project.name === 'desktop' ? 'Visita' : 'Conviva')

/** Opens a Session as Bruno, through the engine. */
const openAsBruno = (request: Parameters<typeof recommendSession>[0]) =>
  engineRun((engine) =>
    engine.run(recommendSession(request), { owner: 'bruno' }),
  )

/** Runs `steps` as a Presente with no login, in a context of her own that
 * closes after; she starts at `href` when it is given. `javaScript: false`
 * runs her without it. */
async function asParticipant(
  browser: Browser,
  href: string | undefined,
  steps: (participant: Page, guest: BrowserContext) => Promise<void>,
  { javaScript = true }: { javaScript?: boolean } = {},
) {
  const guest = await browser.newContext({ javaScriptEnabled: javaScript })
  try {
    const participant = await guest.newPage()
    if (href !== undefined) await participant.goto(href)
    await steps(participant, guest)
  } finally {
    await guest.close()
  }
}

// The Link da Sessão (#180): the Dono shares it, a Presente with no login
// picks who she is and sees the current films, until the Feedback.

test('the Dono shares the current films with a Presente who has no login', async ({
  page,
  browser,
}, info) => {
  const { person, name } = await guestOf(info)
  const opened = await openAsBruno({
    attendees: ['dono', person],
    count: 3,
    request: 'Pedido particular da Sessão',
  })
  await loginAsBruno(page)
  const ownerPage = await page.goto(`/sessoes/${opened.session.id}`)
  expect(ownerPage?.headers()['cache-control']).toContain('no-store')
  await snap(page, info, 'sessao-link')
  const href = new URL(await sessionLinkOn(page))
  await asParticipant(browser, undefined, async (participant) => {
    const response = await participant.goto(href.href)
    expect(response?.headers()).toMatchObject({
      'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex',
    })
    await expect(
      participant.getByRole('heading', { name: 'Quem é você?' }),
    ).toBeVisible()
    // The Dono who opened it is no guest to pick (#275).
    await expect(participant.getByRole('link', { name: 'Bruno' })).toHaveCount(
      0,
    )
    await expect(participant.getByRole('link', { name: 'Iara' })).toHaveCount(0)
    await snap(participant, info, 'sessao-escolher-presente')
    // "Não estou na lista" with a name on it says to tap it; with the name
    // of a Pessoa of filmes out of this Session, to add a surname (#1099).
    const join = async (typed: string) => {
      const fold = participant.locator('details', {
        hasText: 'Não estou na lista',
      })
      if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open)))
        await fold.getByText('Não estou na lista').click()
      await fold.getByRole('textbox', { name: /Seu nome/u }).fill(typed)
      await fold.getByRole('button', { name: 'Entrar na noite' }).click()
    }
    await join(name.toLocaleLowerCase('pt-BR'))
    await expect(
      participant.getByText(`${name} já está na lista: toque no nome acima.`),
    ).toBeVisible()
    await snap(participant, info, 'sessao-nome-na-lista')
    await join('Iara')
    await expect(
      participant.getByText(
        'Esse nome já é de outra pessoa no filmes: acrescente um sobrenome.',
      ),
    ).toBeVisible()
    const choice = participant.getByRole('link', { name, exact: true })
    const selected = new URL((await choice.getAttribute('href')) ?? '', href)
    const selectedPage = await participant.goto(selected.href)
    const films = participant.getByRole('list', { name: 'Filmes da Sessão' })
    await expect(films.getByRole('listitem')).toContainText(
      opened.films.map((film) => film.title),
    )
    expect(await selectedPage?.text()).not.toMatch(
      /Pedido particular da Sessão|@example\.org|"evidence"|"utility"/u,
    )
    await snap(participant, info, 'sessao-filmes-presentes')
    await expect(
      participant.getByRole('button', { name: 'Enviar' }),
    ).toHaveCount(0)
  })
})

// A guest who taps "Não estou na lista" lands on "Traga o seu gosto"
// first (#1490): she says she saw a Saga, leaves one film unchecked, and
// is back on her films, the list redone with her taste.
test('a guest joins, brings a Saga from her taste step and is back on the films', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  const opened = await openAsBruno({ attendees: ['dono', person], count: 3 })
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  const href = await sessionLinkOn(page)
  await asParticipant(browser, href, async (participant) => {
    await participant.getByText('Não estou na lista').click()
    await participant
      .getByRole('textbox', { name: /Seu nome/u })
      .fill(ownName('Hóspede'))
    await participant.getByRole('button', { name: 'Entrar na noite' }).click()
    await expect(
      participant.getByRole('heading', { level: 1, name: 'Traga o seu gosto' }),
    ).toBeVisible()
    await expect(participant.getByRole('link', { name: 'Pular' })).toBeVisible()
    await expect(
      participant.getByText('IMDb, Netflix, TV Time, Simkl ou uma planilha'),
    ).toBeVisible()
    await snap(participant, info, 'participar-gosto-passo')
    // A tap before the page hydrates is lost: tap until the saga's sheet
    // opens (#1513).
    const sheet = participant.getByRole('dialog', { name: 'Trilogia do Cais' })
    await expect(async () => {
      if (!(await sheet.isVisible()))
        await participant
          .getByRole('button', { name: 'Trilogia do Cais, 4 filmes' })
          .click()
      await expect(sheet).toBeVisible({ timeout: 1000 })
    }).toPass()
    await sheet.getByRole('button', { name: /^Cais: Origens/u }).click()
    await snap(participant, info, 'participar-gosto-saga')
    await sheet.getByRole('button', { name: 'Próximo' }).click()
    await sheet.getByRole('button', { name: 'Gravar sem notas' }).click()
    await expect(
      participant.getByText(
        'Pronto: 3 filmes da saga entraram como visto. A lista da noite foi refeita com o seu gosto.',
      ),
    ).toBeVisible()
    await expect(
      participant.getByRole('heading', { name: 'Filmes da Sessão' }),
    ).toBeVisible()
    expect(new URL(participant.url()).searchParams.get('trouxe')).toBe('saga')
  })
})

// The Código da Sessão (#646): read under the QR on the Cartaz, typed on
// /participar from a device with no link, it lands on the Session's link.
test('a Presente types the code from the Cartaz and lands on the Session link', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  const opened = await openAsBruno({ attendees: ['dono', person], count: 2 })
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  const dialog = page.getByRole('dialog', { name: 'Entrem pelo celular' })
  const shown = dialog.getByLabel(/^Código da Sessão: /u)
  // A tap before the Cartaz hydrates is lost on a busy machine: tap until
  // the dialog opens.
  await expect(async () => {
    if ((await dialog.count()) === 0)
      await page.getByRole('button', { name: 'Chamar', exact: true }).click()
    await expect(shown).toBeVisible({ timeout: 1000 })
  }).toPass()
  await snap(page, info, 'sessao-qr-codigo')
  const code = (await shown.textContent()) ?? ''
  expect(code).toMatch(/^[A-Z2-9]{6}$/u)

  const typing = new URL('/participar', page.url()).href
  await asParticipant(browser, typing, async (participant) => {
    await expect(
      participant.getByRole('heading', { name: 'Tenho um código' }),
    ).toBeVisible()
    const field = participant.getByRole('textbox', {
      name: /Código da Sessão/u,
    })
    await field.fill('ZZZZZZ')
    await participant.getByRole('button', { name: 'Entrar' }).click()
    await expect(field).toHaveAccessibleDescription(
      'Esse código não existe. Confira as letras no Cartaz.',
    )
    await snap(participant, info, 'participar-codigo-inexistente')
    await field.fill(code.toLowerCase())
    await participant.getByRole('button', { name: 'Entrar' }).click()
    await expect(
      participant.getByRole('heading', { name: 'Quem é você?' }),
    ).toBeVisible()
    expect(new URL(participant.url()).searchParams.get('sessao')).toBe(
      opened.session.id,
    )
  })
})

/** The Link para os Presentes of the Session at `path`, the same after a
 * reload; gives it and the link on the page. */
async function sharedLinkOf(page: Page, path: string) {
  await loginAsBruno(page)
  await page.goto(path)
  const shared = await sessionLinkOn(page)
  await page.reload()
  expect(await sessionLinkOn(page)).toBe(shared)
  return shared
}

/** The link opens no films without the Presente's choice, nor for another
 * Session or without its key. */
async function linkOpensOnlyItsSession(
  participant: Page,
  shared: string,
  session: string,
  other: string,
) {
  const unavailable = participant.getByRole('heading', {
    name: 'Esse link não abre',
  })
  const href = new URL(shared)
  href.searchParams.set('presente', 'iara')
  await participant.goto(href.href)
  await expect(
    participant.getByRole('heading', { name: 'Quem é você?' }),
  ).toBeVisible()
  await expect(
    participant.getByRole('list', { name: 'Filmes da Sessão' }),
  ).toHaveCount(0)

  href.searchParams.set('sessao', other)
  await participant.goto(href.href)
  await expect(unavailable).toBeVisible()

  href.searchParams.set('sessao', session)
  href.searchParams.delete('chave')
  await participant.goto(href.href)
  await expect(unavailable).toBeVisible()
}

test('the link only works for its Session while it is open', async ({
  page,
  browser,
}, info) => {
  test.skip(
    info.project.name !== 'desktop',
    'the capability is device-independent',
  )
  const open = async (person: string) =>
    (await openAsBruno({ attendees: ['dono', person] })).session.id
  const session = await open('teo')
  const other = await open('iara')
  const path = `/sessoes/${session}`
  const shared = await sharedLinkOf(page, path)
  const invite = (on: Page) =>
    on.getByRole('button', { name: 'Chamar', exact: true })

  await asParticipant(browser, undefined, async (participant, guest) => {
    await linkOpensOnlyItsSession(participant, shared, session, other)

    // Another site's Dono can see the normal Cartaz, but cannot issue its link.
    await loginAs(await guest.newPage(), 'vera@example.org')
    await participant.goto(new URL(path, shared).href)
    await expect(
      participant.getByRole('heading', {
        name: 'sex, 20 nov',
      }),
    ).toBeVisible()
    await expect(invite(participant)).toHaveCount(0)

    await engineRun((engine) =>
      engine.run(recordFeedback({ session, film: null }), { owner: 'bruno' }),
    )
    await page.reload()
    await expect(invite(page)).toHaveCount(0)
    await participant.goto(shared)
    await expect(
      participant.getByRole('heading', { name: 'Essa Sessão já fechou' }),
    ).toBeVisible()
    await snap(participant, info, 'sessao-link-encerrado')
  })
})

/** Opens the Session at `path` as Bruno; gives the link of `person`. */
async function brunoSharesWith(page: Page, path: string, person: string) {
  await loginAsBruno(page)
  await page.goto(path)
  return sessionLinkFor(page, person)
}

/** Bruno opens a Session of 3 films with this project's Presente and
 * shares her link; `steps` run as her, with her name and the titles. */
async function asSharedGuest(
  { page, browser }: { page: Page; browser: Browser },
  info: TestInfo,
  steps: (
    participant: Page,
    guest: { name: string; titles: string[] },
  ) => Promise<void>,
  options: { javaScript?: boolean } = {},
) {
  const { person, name } = await guestOf(info)
  const opened = await openAsBruno({ attendees: ['dono', person], count: 3 })
  const href = await brunoSharesWith(
    page,
    `/sessoes/${opened.session.id}`,
    person,
  )
  const guest = { name, titles: opened.films.map((film) => film.title) }
  await asParticipant(
    browser,
    href,
    (participant) => steps(participant, guest),
    options,
  )
  return guest
}

/** The Cartaz after the second of three films was swapped: the other two
 * stay. */
async function expectSwapped(
  page: Page,
  [first, second, third]: readonly (string | undefined)[],
) {
  const onCartaz = (title?: string) =>
    page.getByRole('heading', { level: 3 }).filter({ hasText: title })
  await expect(onCartaz(second)).toHaveCount(0)
  await expect(onCartaz(first)).toHaveCount(1)
  await expect(onCartaz(third)).toHaveCount(1)
}

// The Perguntas par a par (#181): through the link, a Presente says which of
// two films she liked more; the answers wait on the Session's page until
// the Dono records them.

/** The fixture's groups (`tests/fixture/config/film_groups.toml`, #940). */
const FIXTURE_GROUPS = [
  'Faróis e marés',
  'Barulho e fronteira',
  'Casa cheia',
  'Inverno e estrada',
]

/** The Escolha de grupo comes first for a Presente with few Notas (#415,
 * #940): she picks "Faróis e marés". */
async function pickAGroup(participant: Page, info: TestInfo) {
  const groups = participant.getByRole('form', {
    name: 'Qual destes grupos tem mais a sua cara?',
  })
  await expect(groups.getByRole('checkbox')).toHaveCount(FIXTURE_GROUPS.length)
  for (const group of FIXTURE_GROUPS)
    await expect(groups.getByRole('checkbox', { name: group })).toBeVisible()
  await snap(participant, info, 'escolha-de-grupo')
  await groups.getByRole('checkbox', { name: FIXTURE_GROUPS[0] }).check()
  await expect(groups).toContainText('1 de 3')
  // The bar holds Pronto and Nenhum on the screen, groups two a row
  // (#1099).
  await expect(groups.getByRole('button', { name: 'Pronto' })).toBeInViewport()
  await expect(groups.getByRole('button', { name: 'Nenhum' })).toBeInViewport()
  await groups.getByRole('button', { name: 'Pronto' }).click()
  await expect(participant.getByText('Grupos guardados.')).toBeVisible()
}

/** Picks a group, then prefers one film of the first pair and has not
 * seen the second pair; gives the form and the two films of the first
 * pair. */
async function answerTwoQuestions(participant: Page, info: TestInfo) {
  await participant.getByRole('link', { name: 'Responder perguntas' }).click()
  await pickAGroup(participant, info)
  const question = participant.getByRole('form', {
    name: 'Qual dos dois você gostou mais?',
  })
  await expect(question).toContainText('Pergunta 1 de 10')
  await snap(participant, info, 'perguntas-par-a-par')
  const [chosen, other] = await question
    .getByRole('button')
    // The title under each tape; the tape without a poster repeats it.
    .evaluateAll((buttons) =>
      buttons.map((b) => b.lastElementChild?.textContent ?? ''),
    )
  await question.getByRole('button', { name: chosen }).click()
  await expect(question).toContainText('Pergunta 2 de 10')
  await question.getByRole('button', { name: 'Não vi um dos dois' }).click()
  await expect(question).toContainText('Pergunta 3 de 10')
  return { question, chosen, other }
}

async function brunoRecordsAnswers(
  page: Page,
  info: TestInfo,
  path: string,
  name: string,
  [chosen, other]: (string | undefined)[],
) {
  await page.reload()
  const answers = page.getByRole('form', { name })
  await expect(answers.getByRole('listitem')).toHaveText([
    'Escolheu o grupo Faróis e marés: O Farol de Areia, Cidade de Vidro, Maré Baixa',
    `Preferiu ${chosen} a ${other}`,
  ])
  await snap(page, info, 'sessao-perguntas-dono')
  await page.evaluate(() => {
    document.documentElement.dataset.perguntas = 'original'
  })
  const post = Promise.withResolvers<void>()
  await page.route(`**${path}/perguntas`, async (route) => {
    await post.promise
    await route.continue()
  })
  const record = answers.getByRole('button', {
    name: `Gravar no gosto de ${name}`,
  })
  await record.click()
  try {
    await expect(
      page.getByRole('status').filter({ hasText: 'Salvando…' }),
    ).toBeVisible()
    await expect(record).toBeDisabled()
    await expect(
      answers.getByRole('button', { name: 'Descartar' }),
    ).toBeDisabled()
    await snap(page, info, 'sessao-perguntas-enviando')
  } finally {
    post.resolve()
  }
  await expect(page).toHaveURL(/\?feito=perguntas-gravadas$/)
  await expect(notice(page).first()).toContainText('Respostas salvas')
  await expect(page.getByRole('form', { name })).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute(
    'data-perguntas',
    'original',
  )
  await snap(page, info, 'sessao-perguntas-gravadas')
}

/** A later answer can still be discarded through a plain POST. */
async function discardWithoutJavaScript(
  browser: Browser,
  page: Page,
  question: Locator,
  path: string,
  name: string,
) {
  await question.getByRole('button').first().click()
  await expect(question).toContainText('Pergunta 4 de 10')
  const plain = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  })
  try {
    const owner = await plain.newPage()
    await owner.goto(new URL(path, page.url()).href)
    await owner
      .getByRole('form', { name })
      .getByRole('button', { name: 'Descartar' })
      .click()
    await expect(notice(owner).first()).toContainText('Respostas descartadas')
    await expect(owner.getByRole('form', { name })).toHaveCount(0)
  } finally {
    await plain.close()
  }
}

test(
  'a Presente answers pairwise questions and the Dono records them',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const { person, name } = await guestOf(info)
    const opened = await openAsBruno({ attendees: ['dono', person], count: 2 })
    const path = `/sessoes/${opened.session.id}`
    const href = await brunoSharesWith(page, path, person)

    await asParticipant(browser, href, async (participant) => {
      const { question, chosen, other } = await answerTwoQuestions(
        participant,
        info,
      )
      await brunoRecordsAnswers(page, info, path, name, [chosen, other])
      if (info.project.name === 'desktop')
        await discardWithoutJavaScript(browser, page, question, path, name)
    })
  },
)

/** Votes yes, no and yes on the three films, from the first. */
/** The deck's first Voto, a sim, and the deck live for the next. The
 * deck page comes by a plain link, and a tap before it hydrates is lost on
 * a busy machine, so the tap is repeated only while the first card is
 * still up: never a second Voto. A tap that posts the card without the
 * script (#1038) reloads the deck, and a Voto tapped there before it
 * hydrates is sent with no recap nor Ordem (#1054): the next tap waits
 * for the script's buttons. */
async function firstYes(page: Page, total: number) {
  const first = page.getByText(`Filme 1 de ${total}`)
  const yes = page.getByRole('button', { name: 'Sim', exact: true })
  await pastTutorial(page)
  await expect(first).toBeVisible()
  await expect(async () => {
    if (await first.isVisible()) await yes.click()
    await expect(first).toBeHidden({ timeout: 1000 })
  }).toPass()
  if (total > 1) await expect(yes).toHaveAttribute('type', 'button')
}

/** Her first swipe opens on the tutorial (#1341): the example card plays
 * each move, Próximo goes on, and Pular closes it for good; a reload does
 * not bring it back, and "?" opens it again. */
async function firstTutorial(participant: Page, info: TestInfo) {
  const tutorial = (step: string) =>
    participant.getByRole('heading', { name: step, exact: true })
  await expect(tutorial('Sim')).toBeVisible()
  await snap(participant, info, 'sessao-votar-tutorial')
  await participant.getByRole('button', { name: 'Próximo' }).click()
  await expect(tutorial('Não')).toBeVisible()
  // Pular keeps it in her file, by the link's only POST here.
  const kept = participant.waitForResponse(
    (response) => response.request().method() === 'POST',
  )
  expect(await pastTutorial(participant)).toBe(true)
  await kept
  await participant.reload()
  expect(await pastTutorial(participant)).toBe(false)
  await participant.getByRole('button', { name: 'Como votar' }).click()
  await expect(tutorial('Sim')).toBeVisible()
  await participant.getByRole('button', { name: 'Pular', exact: true }).click()
}

/** The title the Link's deck shows: with no Título brasileiro, the TMDB's
 * pt-BR one where the fixture's recording has it (#470; LEIAME.md). */
const deckTitle = (title: string | undefined) =>
  title === 'Sal e Ferrugem' ? 'Sal & Ferrugem' : title

/** The title the Dono's waiting answers name a film by: the Catálogo's,
 * with no TMDB to ask (#470), where the Session shows the TMDB's pt-BR one
 * (LEIAME.md). */
const answerTitle = (title: string | undefined) =>
  title === 'Sal & Ferrugem' ? 'Sal e Ferrugem' : title

async function voteYesNoYes(
  participant: Page,
  info: TestInfo,
  name: string,
  titles: (string | undefined)[],
) {
  const [first, second, third] = titles.map(deckTitle)
  await expect(participant.getByText(name, { exact: true })).toBeVisible()
  await participant.getByRole('link', { name: 'Votar nos filmes' }).click()
  await firstTutorial(participant, info)
  await expect(participant.getByRole('heading', { name: first })).toBeVisible()
  await snap(participant, info, 'sessao-votar')

  // A tap on the full-screen card opens its full sheet (#377). The first
  // tap can land before the deck hydrates, so tap until the sheet opens.
  // The sheet, named by its film; the deck under it is a dialog too.
  const sheet = participant.getByRole('dialog', { name: first })
  await expect(async () => {
    if ((await sheet.count()) === 0)
      await participant
        .getByRole('article')
        .click({ position: { x: 24, y: 260 } })
    await expect(sheet.getByRole('heading', { name: first })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await expect(
    sheet.getByRole('link', { name: /IMDb.* votos$/u }),
  ).toBeVisible()
  await snap(participant, info, 'sessao-votar-ficha')
  // Scrolled to its end, where Nunca mais is, the X is still in view
  // (#1342), and the sheet leaves room above it on a phone.
  await sheet
    .getByRole('button', { name: 'Nunca mais' })
    .scrollIntoViewIfNeeded()
  const close = sheet.getByRole('button', { name: 'Fechar' })
  await expect(close).toBeInViewport()
  if (info.project.name === 'mobile') {
    const box = await sheet.boundingBox()
    const screen = participant.viewportSize()
    expect(box!.height).toBeLessThanOrEqual(screen!.height * 0.85 + 1)
  }
  await close.click()
  await expect(sheet).toHaveCount(0)

  // By button, by the keyboard, and from the sheet.
  await participant.getByRole('button', { name: 'Sim', exact: true }).click()
  await expect(participant.getByRole('heading', { name: second })).toBeVisible()
  await participant.keyboard.press('ArrowLeft')
  await expect(participant.getByRole('heading', { name: second })).toHaveCount(
    0,
  )
  await participant.getByRole('button', { name: 'Mais sobre o filme' }).click()
  await participant
    .getByRole('dialog', { name: third })
    .getByRole('button', { name: 'Sim', exact: true })
    .click()
  await expect(participant.getByText('2 sins · 1 não')).toBeVisible()
  await snap(participant, info, 'sessao-votos-resumo')
}

/** Sends the votes; the no swaps `second` for a film to vote on. */
async function sendVotesSwapping(
  participant: Page,
  info: TestInfo,
  second: string | undefined,
) {
  // Keep the POST pending long enough to check the sending state.
  const send = Promise.withResolvers<void>()
  await participant.route('**/participar/votos?**', async (route) => {
    await send.promise
    await route.continue()
  })
  await participant.evaluate(() => {
    document.documentElement.dataset.votePage = 'original'
  })
  // Two yes films: her Ordem comes before the send (#379); she keeps it.
  await participant.getByRole('button', { name: 'Pôr em ordem' }).click()
  try {
    await participant.getByRole('button', { name: 'Enviar votos' }).click()
    await expect(
      participant.getByRole('button', { name: 'Enviando votos…' }),
    ).toBeDisabled()
    await snap(participant, info, 'sessao-votos-enviando')
  } finally {
    send.resolve()
  }
  // One não, so no "Cada não": the list names what left (pass 5 F3).
  await expect(participant.getByRole('status')).toHaveText(
    'Pronto, seus votos contaram e a lista da noite foi refeita.',
  )
  await expect(participant.locator('html')).toHaveAttribute(
    'data-vote-page',
    'original',
  )
  // The night's list as it is now; only the film that came in is left
  // to vote on.
  await expect(
    participant.getByRole('heading', { name: 'Votos enviados' }),
  ).toBeVisible()
  // She is done; the film that came in is an extra she may skip (#939),
  // with no "nothing else to do" before the extras (#1288).
  await expect(
    participant.getByText(/^A lista ainda pode mudar/u),
  ).toBeVisible()
  await participant.getByRole('link', { name: 'Votar no que chegou' }).click()
  await pastTutorial(participant)
  const newcomer = participant.getByRole('article')
  await expect(newcomer).toHaveCount(1)
  await expect(newcomer).not.toContainText(deckTitle(second) ?? '')
  await expect(participant.getByText('Filme 1 de 1')).toBeVisible()
  await snap(participant, info, 'sessao-votos-enviados')
}

test(
  'each Presente votes on the films; a no swaps the film and the Session is redone',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    await asSharedGuest({ page, browser }, info, async (participant, guest) => {
      const { name, titles } = guest
      const [first, second, third] = titles
      await voteYesNoYes(participant, info, name, [first, second, third])
      await sendVotesSwapping(participant, info, second)

      await page.reload()
      // The Votos redid it, not a send of the Dono's: no Refeito (#1092).
      await expect(page.getByText(/^Refeito:/u)).toHaveCount(0)
      await expectSwapped(page, [first, second, third])
      await snap(page, info, 'sessao-cartaz-depois-dos-votos')
    })
  },
)

// Without JavaScript (#1038): each button asks for the deck again on the
// next card, and the last one posts every Voto, as the deck does with it.
test('without JavaScript, a Presente votes card by card and her no swaps the film', async ({
  page,
  browser,
}, info) => {
  await asSharedGuest(
    { page, browser },
    info,
    async (participant, { name, titles }) => {
      const [first, second, third] = titles
      const yes = participant.getByRole('button', { name: 'Sim', exact: true })
      await expect(participant.getByText(name, { exact: true })).toBeVisible()
      await participant.getByRole('link', { name: 'Votar nos filmes' }).click()

      await expect(
        participant.getByRole('heading', { name: deckTitle(first) }),
      ).toBeVisible()
      await expect(participant.getByText('Filme 1 de 3')).toBeVisible()
      await snap(participant, info, 'sessao-votar-sem-js')
      await yes.click()
      await expect(participant.getByText('Filme 2 de 3')).toBeVisible()
      await expect(
        participant.getByRole('heading', { name: deckTitle(second) }),
      ).toBeVisible()
      await participant
        .getByRole('button', { name: 'Não', exact: true })
        .click()
      await expect(participant.getByText('Filme 3 de 3')).toBeVisible()
      await yes.click()

      await expect(participant.getByRole('status')).toHaveText(
        'Pronto, seus votos contaram e a lista da noite foi refeita.',
      )
      await snap(participant, info, 'sessao-votos-sem-js')
      await page.reload()
      await expectSwapped(page, [first, second, third])
    },
    { javaScript: false },
  )
})

// The trailer in place (#636): on the Session link, the film sheet plays
// it without leaving the page, and the swipe keeps its place.
test(
  'a Presente plays a trailer in the film sheet and the swipe keeps its place',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const { person, name } = await guestOf(info)
    // The fixture's one film with an official trailer in pt-BR (#289), among
    // its director's, Helena Prado's (Q9000001): the vote test above swaps it
    // with the same Presentes, and a Trocado recente (#522) would push it far
    // down a list of every film.
    const opened = await openAsBruno({
      attendees: ['dono', person],
      count: 10,
      withPeople: ['Q9000001'],
    })
    const title = 'As Horas Lentas'
    const position = opened.films.findIndex((film) => film.title === title)
    expect(position).toBeGreaterThanOrEqual(0)
    const href = await brunoSharesWith(
      page,
      `/sessoes/${opened.session.id}`,
      person,
    )
    await asParticipant(browser, href, async (participant) => {
      // Never the network: YouTube's player is an empty page here.
      await participant.route('https://www.youtube-nocookie.com/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
      )
      await expect(participant.getByText(name, { exact: true })).toBeVisible()
      await participant.getByRole('link', { name: 'Votar nos filmes' }).click()
      const total = opened.films.length
      if (position > 0) await firstYes(participant, total)
      else await pastTutorial(participant)
      for (let n = 2; n <= position; n++) {
        await expect(
          participant.getByText(`Filme ${n} de ${total}`, { exact: true }),
        ).toBeVisible()
        await participant
          .getByRole('button', { name: 'Sim', exact: true })
          .click()
      }
      const place = participant.getByText(`Filme ${position + 1} de ${total}`, {
        exact: true,
      })
      await expect(place).toBeVisible()
      await expect(
        participant.getByRole('heading', { name: title }),
      ).toBeVisible()

      await participant
        .getByRole('button', { name: 'Mais sobre o filme' })
        .click()
      const sheet = participant.getByRole('dialog', { name: title })
      await expect(participant.locator('iframe')).toHaveCount(0)
      await sheet
        .getByRole('button', { name: `Ver o trailer de ${title}` })
        .click()
      const frame = sheet.getByTitle(`Trailer de ${title}`)
      await expect(frame).toHaveAttribute(
        'src',
        'https://www.youtube-nocookie.com/embed/hOrAsPtBr01?autoplay=1',
      )
      await snap(participant, info, 'sessao-votar-ficha-trailer')
      // Esc takes the player out, never the sheet; the focus goes back.
      await participant.keyboard.press('Escape')
      await expect(frame).toHaveCount(0)
      await expect(
        sheet.getByRole('button', { name: `Ver o trailer de ${title}` }),
      ).toBeFocused()
      await sheet.getByRole('button', { name: 'Fechar' }).click()
      await expect(sheet).toHaveCount(0)

      await expect(place).toBeVisible()
      await expect(
        participant.getByRole('heading', { name: title }),
      ).toBeVisible()
    })
  },
)

test('a guest nominates a film on the link and the Cartaz says who did (#506)', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  // Unseen, as the Session is by default (#996): a seen film would not go in.
  const wider = await engineRun((engine) =>
    engine.run(
      recommend({ attendees: ['bruno', person], count: 8, unseen: true }),
    ),
  )
  await asSharedGuest({ page, browser }, info, async (participant, guest) => {
    const [film, vetoed] = wider.films.filter(
      (f) => !guest.titles.includes(f.title),
    )
    if (!film || !vetoed) throw new Error('Expected films off the screen')
    await engineRun((engine) =>
      engine.run(
        personVeto({ person, target: vetoed.id, text: 'esse eu não vejo' }),
      ),
    )
    await participant.getByRole('link', { name: 'Indicar um filme' }).click()
    const field = participant.getByRole('searchbox', {
      name: 'Título do filme',
    })
    const nominate = participant.getByRole('button', { name: /^Indicar / })
    // The search marks the film her Veto keeps out before she taps
    // (#1077), by its target, not by her words. Enter searches before the
    // page hydrates; after, the search runs as she types.
    await field.fill(vetoed.id)
    await field.press('Enter')
    await expect(
      participant.getByText(`${guest.name} vetou este filme`),
    ).toBeVisible()
    await expect(
      participant.getByRole('button', { name: / não entra$/ }),
    ).toBeDisabled()
    await snap(participant, info, 'indicar-recusa')
    await field.fill(film.id)
    await field.press('Enter')
    await snap(participant, info, 'indicar-busca')
    // The search by id finds only this film; its row may carry the
    // Catálogo title rather than the Brazilian one the Session shows (#470).
    await expect(nominate).toBeEnabled()
    await nominate.click()
    // The list says it went in, and her row says who nominated it (#935).
    await expect(
      participant.getByText(/^Pronto: .+ está na lista, indicado por você\.$/u),
    ).toBeVisible()
    await expect(
      participant.getByText('indicado por você', { exact: true }),
    ).toBeVisible()
    await snap(participant, info, 'indicar-feito')
    // Nothing keeps asking the server: the page goes quiet (#967).
    await participant.waitForLoadState('networkidle')

    // Her Indicação is her sim: the deck does not offer it back (#967).
    const total = guest.titles.length
    await participant.getByRole('link', { name: 'Votar nos filmes' }).click()
    await firstYes(participant, total)
    const second = participant.getByText(`Filme 2 de ${total}`, { exact: true })
    await expect(second).toBeVisible()
    // A reload mid-swipe comes back to the card she was on (#967).
    await participant.reload()
    await expect(second).toBeVisible()
    await participant.waitForLoadState('networkidle')

    await page.reload()
    await expect(page.getByText(`indicado por ${guest.name}`)).toBeVisible()
    await snap(page, info, 'sessao-cartaz-indicado')
  })
})

// The Dono's Indicação is a sheet over her Cartaz (#935): the search runs
// as she types, and the film that went in says "indicado por você".
test('the Dono nominates a film from a sheet on her Cartaz', async ({
  page,
}, info) => {
  // A group no other test opens.
  const other = info.project.name === 'desktop' ? 'quim' : 'rosa'
  const attendees = ['dono', 'iara', other]
  const opened = await openAsBruno({ attendees, count: 3 })
  // Unseen, as the Session is by default (#996): a seen film would not go in.
  const wider = await engineRun((engine) =>
    engine.run(
      recommend({
        attendees: ['bruno', 'iara', other],
        count: 8,
        unseen: true,
      }),
    ),
  )
  const shown = new Set(opened.films.map((f) => f.id))
  const film = wider.films.find((f) => !shown.has(f.id))
  if (!film) throw new Error('Expected a film off the screen')

  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  // Before the page hydrates, the row leads to the link's page instead:
  // back to the Cartaz until the sheet opens.
  const cartaz = `/sessoes/${opened.session.id}`
  const sheet = page.getByRole('dialog', { name: 'Indicar um filme' })
  const nominate = page.getByRole('link', { name: 'Indicar um filme' })
  await expect(async () => {
    if (!page.url().endsWith(cartaz)) await page.goto(cartaz)
    // A lost tap leaves the menu open: opening it again would close it.
    if (!(await nominate.isVisible())) await openMenu(page)
    await nominate.click({ timeout: 2000 })
    await expect(sheet).toBeVisible({ timeout: 2000 })
  }).toPass()
  // No Buscar: the search runs as she types.
  await expect(sheet.getByRole('button', { name: 'Buscar' })).toHaveCount(0)
  await sheet.getByRole('searchbox').fill(film.id)
  await sheet.getByRole('button', { name: /^Indicar / }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText(/entrou na Sessão\.$/u)).toBeVisible()
  await expect(
    page.getByText('indicado por você', { exact: true }).first(),
  ).toBeVisible()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${opened.session.id}$`, 'u'),
  )
  await snap(page, info, 'sessao-indicar-folha')
})

/** Drags the full-screen card up or down past the line, as a finger
 * would. */
async function dragCard(participant: Page, dy: number) {
  const box = await participant.getByRole('article').boundingBox()
  if (!box) throw new Error('Expected the card')
  const x = box.x + box.width / 2
  const y = box.y + box.height * 0.35
  await participant.mouse.move(x, y)
  await participant.mouse.down()
  await participant.mouse.move(x, y + dy, { steps: 8 })
  await participant.mouse.up()
}

/** Swipes the first two films up and down (seen, liked and not), says
 * yes to the third and sends. */
async function swipeTwoSeen(
  participant: Page,
  info: TestInfo,
  [first, second, third]: readonly string[],
) {
  await participant.getByRole('link', { name: 'Votar nos filmes' }).click()
  await pastTutorial(participant)
  const card = (title?: string) =>
    participant.getByRole('heading', { name: title })
  await expect(card(first)).toBeVisible()
  // Before the deck hydrates a drag does nothing: drag again until the
  // card answers. Up is Vi e gostei, which goes at once (#1510).
  await expect(async () => {
    if (await card(first).isVisible()) await dragCard(participant, -200)
    await expect(card(second)).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(card(second)).toBeVisible()
  await dragCard(participant, 200)
  await expect(card(third)).toBeVisible()
  await participant.getByRole('button', { name: 'Sim', exact: true }).click()
  await expect(
    participant.getByText('1 sim · nenhum não · 2 já vistos'),
  ).toBeVisible()
  await expect(
    participant.getByText(`Vai sair da noite: ${first}, ${second}.`),
  ).toBeVisible()
  await snap(participant, info, 'sessao-vi-resumo')
  await participant.getByRole('button', { name: 'Enviar votos' }).click()
  await expect(participant.getByRole('status')).toHaveText(
    'Pronto, seus votos contaram e a lista da noite foi refeita.',
  )
}

test(
  'a Presente swipes up and down on films she saw; they leave and wait for the Dono (#378)',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const guest = await asSharedGuest(
      { page, browser },
      info,
      (participant, { titles }) => swipeTwoSeen(participant, info, titles),
    )
    const { name } = guest
    const [first, second, third] = guest.titles

    await page.reload()
    const onCartaz = (title?: string) =>
      page.getByRole('heading', { level: 3 }).filter({ hasText: title })
    await expect(onCartaz(first)).toHaveCount(0)
    await expect(onCartaz(second)).toHaveCount(0)
    await expect(onCartaz(third)).toHaveCount(1)
    const answers = page.getByRole('form', { name })
    const items = answers.getByRole('listitem')
    await expect(items).toHaveCount(2)
    await expect(items.nth(0)).toContainText(
      `Viu e gostou de ${answerTitle(first)}`,
    )
    await expect(items.nth(1)).toContainText(
      `Viu e não gostou de ${answerTitle(second)}`,
    )
    await snap(page, info, 'sessao-vi-dono')
    await answers
      .getByRole('button', { name: `Gravar no gosto de ${name}` })
      .click()
    await expect(page).toHaveURL(/\?feito=perguntas-gravadas$/u)
    await expect(page.getByRole('form', { name })).toHaveCount(0)
  },
)

/** `who` says yes to `films` on the first version, in that Ordem when
 * `ranked` (#379). */
async function castYes(
  session: string,
  who: string,
  films: readonly string[],
  ranked: boolean,
) {
  await engineRun((engine) =>
    engine.run(
      castVotes({
        session,
        person: who,
        version: 1,
        votes: films.map((film) => ({ film, vote: 'yes' as const })),
        ...(ranked && { ranking: films }),
      }),
    ),
  )
}

/** `who` says no to `films` on the first version: she voted, and no film
 * of hers is a match (#1511). */
async function castNo(session: string, who: string, films: readonly string[]) {
  await engineRun((engine) =>
    engine.run(
      castVotes({
        session,
        person: who,
        version: 1,
        votes: films.map((film) => ({ film, vote: 'no' as const })),
      }),
    ),
  )
}

/** The titles of the Ordem's rows, in order. */
const ordered = (participant: Page) =>
  participant
    .getByRole('list', { name: 'Sua ordem' })
    .getByRole('listitem')
    .allInnerTexts()

/** Waits until the Ordem lists `films` in that order. */
type Film = { readonly title: string }

const expectOrdered = (participant: Page, films: readonly Film[]) =>
  expect
    .poll(() => ordered(participant))
    .toEqual(
      films.map((f, i) => expect.stringContaining(`${i + 1}. ${f.title}`)),
    )

test('two Presentes rank their yes films and the Cartaz follows the lowest sum of positions', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  const other = info.project.name === 'desktop' ? 'iara' : 'teo'
  const opened = await openAsBruno({
    attendees: ['dono', person, other],
    count: 3,
  })
  const [a, b, c] = [opened.films[0]!, opened.films[1]!, opened.films[2]!]
  const session = opened.session.id
  // The other Presente ranked c, a, b. This one said yes to the first film
  // before, with no Ordem: the deck holds the 2 she has not voted on, and
  // her Ordem has all three.
  await castYes(session, other, [c.id, a.id, b.id], true)
  await castYes(session, person, [a.id], false)

  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  const titles = page.getByRole('article').getByRole('heading', { level: 3 })
  await expect(titles).toHaveCount(3)
  await expect(titles).toContainText([a.title, b.title, c.title])
  const href = await sessionLinkFor(page, person)

  await asParticipant(browser, href, async (participant) => {
    await rankFirstLast(participant, [a, b, c])
    await snap(participant, info, 'sessao-ordem')
    await participant.getByRole('button', { name: 'Enviar votos' }).click()
    await expect(participant.getByRole('status')).toHaveText(
      'Pronto, seus votos contaram e a lista da noite já mudou.',
    )

    // c 1+2, b 3+1, a 2+3.
    await page.reload()
    await expect(titles).toHaveCount(3)
    await expect(titles).toContainText([c.title, b.title, a.title])
    await snap(page, info, 'sessao-cartaz-pela-ordem')

    await changeVotesKeepsOrder(participant, info, [b, c, a])
  })
})

/** Says yes to the 2 films that came in and ranks `a, b, c` as `b, c,
 * a`: the first film goes down twice. */
async function rankFirstLast(
  participant: Page,
  [a, b, c]: readonly [Film, Film, Film],
) {
  await participant
    .getByRole('link', { name: 'Votar nos 2 que chegaram' })
    .click()
  await firstYes(participant, 2)
  await participant.getByRole('button', { name: 'Sim', exact: true }).click()
  await expect(participant.getByText('2 sins · nenhum não')).toBeVisible()
  await participant.getByRole('button', { name: 'Pôr em ordem' }).click()
  await expect(
    participant.getByRole('heading', { level: 1, name: 'Sua ordem' }),
  ).toBeVisible()
  await expectOrdered(participant, [a, b, c])
  const move = participant.getByRole('button', {
    name: new RegExp(`^Mover ${a.title}`, 'u'),
  })
  await move.press('ArrowDown')
  await move.press('ArrowDown')
  await expectOrdered(participant, [b, c, a])
}

/** Pôr em ordem on a page that came by a plain link (Mudar votos): a tap
 * before it hydrates is lost on a busy machine, so the tap is repeated
 * only while the recap's button is still up. */
async function startOrdem(participant: Page) {
  const start = participant.getByRole('button', { name: 'Pôr em ordem' })
  const list = participant.getByRole('list', { name: 'Sua ordem' })
  await expect(async () => {
    if (await start.isVisible()) await start.click()
    await expect(list).toBeVisible({ timeout: 1000 })
  }).toPass()
}

/** Mudar votos opens again over every film (pass 4 F1): the router writes
 * `mudar` back, and the page must keep it. Her Votos come back chosen, on
 * the recap (#340), and her Ordem as she left it (#379); Recomeçar clears
 * them. */
async function changeVotesKeepsOrder(
  participant: Page,
  info: TestInfo,
  order: readonly Film[],
) {
  await participant
    .getByRole('link', { name: 'Mudar votos', exact: true })
    .click()
  await expect(participant).toHaveURL(/[?&]mudar=true(?:&|$)/u)
  await expect(
    participant.getByRole('heading', { level: 1, name: 'Revise seus votos' }),
  ).toBeVisible()
  await expect(
    participant.getByText(/Seus votos de antes estão marcados/u),
  ).toBeVisible()
  await snap(participant, info, 'sessao-mudar-votos')
  await startOrdem(participant)
  await expectOrdered(participant, order)
  await participant.getByRole('button', { name: 'Voltar aos votos' }).click()
  await participant.getByRole('button', { name: 'Recomeçar' }).click()
  await participant.getByRole('button', { name: 'Apagar e recomeçar' }).click()
  await expect(
    participant.getByText('Filme 1 de 3', { exact: true }),
  ).toBeVisible()
}

/** Hoje é este (#398) once everyone voted: the link suggests it, the Dono
 * confirms it on the Cartaz, and the link's Votos close. */
async function confirmTonight(
  page: Page,
  participant: Page,
  session: string,
  first: string,
  info: TestInfo,
) {
  await expect(
    participant.getByRole('region', { name: 'Hoje é este?' }),
  ).toContainText(first)
  await snap(participant, info, 'link-hoje-sugestao')

  await page.goto(`/sessoes/${session}`)
  await expect(page.getByText(/^1º na ordem do grupo/u)).toBeVisible()
  await snap(page, info, 'sessao-hoje-sugestao')
  await page
    .getByRole('form', { name: 'Hoje é este?' })
    .getByRole('button', { name: 'Confirmar' })
    .click()
  // No notice: the Cartaz itself says it, as for a redo.
  await expect(page.getByRole('heading', { name: 'Hoje é este' })).toBeVisible()
  await expect(page.getByText(/^Os Votos fecharam/u)).toBeVisible()
  await snap(page, info, 'sessao-hoje-confirmado')

  await participant.reload()
  await expect(participant.getByText(/Os Votos fecharam/u)).toBeVisible()
  await expect(
    participant.getByRole('link', { name: 'Mudar votos', exact: true }),
  ).toHaveCount(0)
  await snap(participant, info, 'link-hoje-confirmado')
}

// Hoje é este (#398): once everyone voted, the Cartaz and the link suggest
// the group order's first film; before, the Dono asks for it. Confirmar
// closes the Votos, and "Contar como foi" starts with the film.
test('the Cartaz suggests tonight’s film, the Dono confirms it and the Votos close', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  // A group no other test opens (see the Dono's Votar below).
  const other = info.project.name === 'desktop' ? 'teo' : 'iara'
  const opened = await openAsBruno({
    attendees: ['dono', person, other],
    count: 3,
  })
  const session = opened.session.id
  const films = opened.films.map((film) => film.id)
  // As the Cartaz names it: the card's Portuguese title.
  const first = (
    await engineRun((engine) => engine.run(billboardModel({ session })))
  ).films[0]!.title
  await castYes(session, other, films, false)

  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  await expect(page.getByText(/^Falta o seu Voto e /u)).toBeVisible()
  await page
    .getByRole('link', { name: 'Sugerir com os Votos de agora' })
    .click()
  const suggestion = page.getByRole('form', { name: 'Hoje é este?' })
  await expect(suggestion).toBeVisible()
  await expect(
    page.getByText(/^Com os Votos de agora\. Falta o seu Voto/u),
  ).toBeVisible()
  await snap(page, info, 'sessao-hoje-com-os-votos-de-agora')

  await castYes(session, person, films, false)
  // A yes of his on them would be the match (#1511): his Voto is a no on
  // the last film.
  await castNo(session, 'bruno', films.slice(-1))
  const href = await sessionLinkFor(page, person)
  await asParticipant(browser, href, (participant) =>
    confirmTonight(page, participant, session, first, info),
  )

  await page
    .getByRole('region', { name: 'Hoje é este', exact: true })
    .getByRole('link', { name: 'Contar como foi' })
    .click()
  await expect(
    page.getByRole('radio', { name: new RegExp(first, 'u') }),
  ).toBeChecked()
})

// Surpreenda-me (#652): the Dono draws a film from the Session's list,
// "Outro" draws another, and accepting one is Hoje é este's Confirmar.
test('the Dono draws a film, draws another and confirms it as tonight’s', async ({
  page,
}, info) => {
  // A group no other test opens.
  const other = info.project.name === 'desktop' ? 'vera' : 'teo'
  const opened = await openAsBruno({
    attendees: ['dono', 'quim', other],
    count: 3,
  })
  const session = opened.session.id

  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  // The draw is a sheet over the Cartaz (#935); a tap before the page
  // hydrates draws on a new page, which becomes the sheet once it does.
  await page.getByRole('link', { name: 'Surpreenda-me' }).click()
  const drawn = page.getByRole('dialog', { name: 'Surpresa' })
  // The draw reads the Session again: slow on a busy machine.
  await expect(drawn.getByRole('button', { name: 'Hoje é este' })).toBeVisible({
    timeout: 15_000,
  })
  // From here on, "Outro" draws in place, without reloading the page.
  await page.evaluate(() => Object.assign(window, { beforeTheDraw: true }))
  const firstFilm = await drawn
    .locator('input[name=filme]')
    .getAttribute('value')
  await drawn.getByRole('link', { name: 'Outro' }).click()
  await expect(page).toHaveURL(new RegExp(`surpresa=${firstFilm}`, 'u'))
  const second = drawn.locator('input[name=filme]')
  await expect(second).not.toHaveValue(firstFilm!)
  expect(await page.evaluate(() => 'beforeTheDraw' in window)).toBe(true)
  const title = await drawn.locator('p.text-title-m').textContent()
  await snap(page, info, 'sessao-surpresa')

  // The X is Deixa pra lá (#1457); the next draw opens the sheet again.
  await drawn.getByRole('button', { name: 'Fechar' }).click()
  await expect(drawn).toHaveCount(0)
  await page.getByRole('link', { name: 'Surpreenda-me' }).click()
  await expect(drawn).toBeVisible()
  // The draw is seeded, never by the clock: the same film again.
  await expect(drawn.locator('input[name=filme]')).toHaveValue(firstFilm!)
  await drawn.getByRole('link', { name: 'Outro' }).click()
  await expect(drawn.locator('input[name=filme]')).not.toHaveValue(firstFilm!)

  await drawn.getByRole('button', { name: 'Hoje é este' }).click()
  // The block itself, not another copy of the title on the page.
  const tonight = page.getByRole('region', { name: 'Hoje é este', exact: true })
  await expect(tonight).toBeVisible()
  await expect(tonight).toContainText(title!)
  await expect(page.getByRole('link', { name: 'Surpreenda-me' })).toBeHidden()
})

// The match (#1511): the first film every Presente sent a yes to is
// tonight's film at once, and the Cartaz and the link say "Deu match". The
// Dono undoes it from ⋯; then Todos toparam (#647) shows, in one card with
// the suggestion (#1075), and the Dono confirms it.
test('everyone said yes to a film: the match, undone by the Dono, then confirmed as Todos toparam', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  // A group no other test opens (see the Dono's Votar below).
  const opened = await openAsBruno({
    attendees: ['dono', person, 'iara', 'teo'],
    count: 2,
  })
  const session = opened.session.id
  const [first, second] = opened.films.map((film) => film.id) as [
    string,
    string,
  ]
  const title = (
    await engineRun((engine) => engine.run(billboardModel({ session })))
  ).films.find((film) => film.id === second)!.title
  for (const who of ['iara', 'teo', 'bruno'])
    await castYes(session, who, [second], false)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  // The Link before the match: a confirmed Cartaz has no Chamar (#1037).
  const href = await sessionLinkFor(page, person)
  await castYes(session, person, [first, second], false)

  await page.reload()
  const matched = page.getByRole('region', { name: 'Deu match', exact: true })
  await expect(matched).toContainText(title)
  await expect(page.getByText(/^Os Votos fecharam/u)).toBeVisible()
  await snap(page, info, 'sessao-deu-match')
  await asParticipant(browser, href, async (participant) => {
    await expect(
      participant.getByRole('region', { name: 'Deu match', exact: true }),
    ).toContainText(title)
    await snap(participant, info, 'link-deu-match')
  })

  await page.getByLabel('Mais ações da Sessão').click()
  await page.getByRole('button', { name: 'Desfazer o filme de hoje' }).click()
  await expect(page).toHaveURL(/[?&]feito=reaberta(&|$)/u)
  const card = page.getByRole('region', { name: 'Todos toparam: hoje é este?' })
  await expect(card).toContainText(title)
  const banner = card.getByRole('form', { name: 'Todos toparam: hoje é este?' })
  await snap(page, info, 'sessao-todos-toparam')

  await banner.getByRole('button', { name: 'Confirmar' }).click()
  await expect(page.getByText(/^Os Votos fecharam/u)).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Hoje é este', exact: true }),
  ).toBeVisible()
  await expect(banner).toHaveCount(0)
  const tonight = await engineRun((engine) =>
    engine.run(sessionTonight(session)),
  )
  expect(tonight).toMatchObject({ film: second, confirmed: true })
})

// The Dono's own Votar (#376): from her Cartaz, the group swipe opens as
// her, by the login, with no name to pick; the address alone does not.
test('the Dono votes from her Cartaz by the login, and the Cartaz follows', async ({
  page,
  browser,
}, info) => {
  const { person } = await guestOf(info)
  // A group no other test opens: Session ids are taken by checking the
  // folder, so two workers opening the same group at once share one.
  const opened = await openAsBruno({
    attendees: ['dono', person, 'vera'],
    count: 3,
  })
  const [first, second, third] = opened.films.map((film) => film.title)
  await loginAsBruno(page)
  const cartaz = `/sessoes/${opened.session.id}`
  await page.goto(cartaz)
  const vote = page.getByRole('link', { name: 'Votar', exact: true })
  await snap(page, info, 'sessao-cartaz-votar')
  const href = new URL((await vote.getAttribute('href')) ?? '', page.url())
  await vote.click()

  await expect(page.getByText('Você entrou como')).toContainText('Bruno')
  await expect(page.getByRole('heading', { name: 'Quem é você?' })).toHaveCount(
    0,
  )
  await pastTutorial(page)
  await expect(page.getByRole('heading', { name: first })).toBeVisible()
  await firstYes(page, 3)
  await expect(page.getByRole('heading', { name: second })).toBeVisible()
  await page.getByRole('button', { name: 'Não', exact: true }).click()
  await expect(page.getByRole('heading', { name: third })).toBeVisible()
  await page.getByRole('button', { name: 'Sim', exact: true }).click()
  await expect(page.getByText('2 sins · 1 não')).toBeVisible()
  await snap(page, info, 'sessao-dono-votos-resumo')
  // Two yes films: her Ordem comes first (#379); she keeps it.
  await page.getByRole('button', { name: 'Pôr em ordem' }).click()
  await page.getByRole('button', { name: 'Enviar votos' }).click()
  await expect(page.getByRole('status')).toHaveText(
    'Pronto, seus votos contaram e a lista da noite foi refeita.',
  )

  // Her no is a Trocar from her, through the same path as a guest's.
  await page.getByRole('link', { name: 'Voltar ao Cartaz' }).click()
  await expect(page).toHaveURL(new RegExp(`${cartaz}$`, 'u'))
  await expectSwapped(page, [first, second, third])
  // She voted: the head's Votar is Mudar votos, over every film (#1288).
  await expect(
    page.getByRole('link', { name: 'Votar', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'Mudar votos', exact: true }),
  ).toHaveAttribute('href', /mudar=true/u)
  await snap(page, info, 'sessao-cartaz-depois-do-voto-do-dono')

  // The same address, logged out: no swipe as her, only the names.
  await asParticipant(browser, href.href, async (participant) => {
    await expect(
      participant.getByRole('heading', { name: 'Quem é você?' }),
    ).toBeVisible()
    await expect(participant.getByRole('link', { name: 'Bruno' })).toHaveCount(
      0,
    )
  })
})

test('the Dono deletes a Session and its Link shows that it was deleted', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const withFacts = info.project.name === 'desktop'
  const { session } = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: ['bruno', withFacts ? 'iara' : 'quim'] }),
    ),
  )
  await page.goto(`/sessoes/${session.id}`)
  const link = await sessionLinkFor(page, withFacts ? 'iara' : 'quim')
  if (withFacts) {
    await engineRun((engine) =>
      engine.run(
        recordFeedback({
          session: session.id,
          film: 'Pequenos Milagres',
          ratings: ['bruno=5'],
        }),
      ),
    )
    await page.reload()
  }
  await openMenu(page)
  await snap(page, info, 'excluir-sessao-menu')
  await page.getByRole('button', { name: 'Excluir', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Excluir Sessão?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('radio')).toHaveCount(withFacts ? 2 : 0)
  if (withFacts)
    await dialog.getByRole('radio', { name: /Manter o gosto/ }).check()
  await snap(page, info, 'excluir-sessao-confirmacao')
  await dialog.getByRole('button', { name: 'Excluir Sessão' }).click()
  await expect(page).toHaveURL(/\/sessoes\?feito=excluida$/)
  await expect(page.getByRole('status')).toHaveText('Sessão excluída.')
  await expect(page.locator(`a[href="/sessoes/${session.id}"]`)).toHaveCount(0)

  await page.goto(link)
  await expect(
    page.getByRole('heading', { name: 'Esta Sessão foi excluída' }),
  ).toBeVisible()
  await snap(page, info, 'excluir-sessao-link')
})

// --- editing the request (#372) -------------------------------------------------

/** Opens a Session as Bruno, through the engine; gives its id. */
const openIdAsBruno = async (request: Parameters<typeof recommendSession>[0]) =>
  (await openAsBruno(request)).session.id

/** The edit form, reached from the Session page's ⋯ menu ("Editar
 * pedido", #548, #1509), filled with what Session `id` asked: Pedir
 * filme's first step (#1504), then its summary (#1481). */
async function editForm(page: Page, id: string) {
  await page.goto(`/sessoes/${id}`)
  await page.getByLabel('Mais ações da Sessão').click()
  await page.getByRole('link', { name: 'Editar pedido' }).click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}/pedido$`))
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await toStep(page, 'resumo')
  const form = page.getByRole('form', { name: 'Editar o pedido da Sessão' })
  await expect(form.getByRole('textbox', { name: /^O pedido/u })).toHaveValue(
    'algo bom',
  )
  await expect(
    form.getByRole('button', { name: /^Tempo: até 2h30\. Mudar$/u }),
  ).toBeVisible()
  return form
}

test('the Dono edits the request from the Session page and the Session is redone', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const asked = { attendees: ['bruno', 'iara'], count: 3, maxDuration: 150 }
  const id = await openIdAsBruno({ ...asked, request: 'algo bom' })
  await loginAsBruno(page)
  const form = await editForm(page, id)
  await form.getByRole('textbox', { name: /^O pedido/u }).fill('algo curto')
  // 2h30 is a chip of the Tempo: "outra" opens the minutes (#1157).
  await maxDuration(page, '120')
  // The kind is the Session's, on its step without a choice (#933).
  await expect(
    (await toStep(page, 'tipo')).getByText('para trocar, abra outra Sessão'),
  ).toBeVisible()
  await toStep(page, 'resumo')
  // "Ano exato" is the Limites step's (#1506).
  await expect(form.locator('details > summary')).toHaveText([
    'Ano exato',
    'Salvar como Programa',
  ])
  await snap(page, info, 'sessao-editar-pedido')
  await openAdjust(page)
  await form
    .getByRole('slider', { name: 'Conhecido ou Desconhecido' })
    .fill('4')
  await snap(page, info, 'sessao-editar-pedido-ajustar')
  await closeAdjust(page)
  // Nada lento is the Limites step's (#1481), with Salvar in its bar.
  await (
    await toStep(page, 'limites')
  )
    .getByRole('checkbox', { name: 'Nada lento' })
    .check()
  await form.getByRole('button', { name: 'Salvar e refazer' }).click()

  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${id}\\?feito=regerada(&nota=[^&]+)?(&desde=\\d+)?$`),
  )
  await snap(page, info, 'sessao-editada')
  expect(await sessionFile(id)).toMatchObject({
    version: 2,
    request: 'algo curto',
    constraints: ['até 2h', 'nada lento'],
  })
  const file = readFileSync(
    join(engineRoot(), 'data', 'sessions', `${id}.md`),
    'utf8',
  )
  expect(file).toMatch(/context:[\s\S]*\bpanel: \{popularity: 4\}/u)
})

test('Quem vai assistir: the Casa gives the chips and opens the summary, the combobox calls someone else, and the next Nova Sessão opens empty (#1156, #1480)', async ({
  page,
}, info) => {
  // A Dono of this test alone: the Casa of her last Session is hers.
  const { person: dono, name, email } = await ownOwner('Nair')
  const casa = `Casa da ${name}`
  await engineRun((engine) =>
    engine.run(createHousehold({ name: casa, members: ['iara'] }), {
      owner: dono,
    }),
  )
  await loginAs(page, email)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const who = page.getByRole('region', { name: 'Quem vai assistir?' })
  // No Casa used yet: she is the only chip, and the Casa is not pressed.
  await expect(who.getByRole('checkbox')).toHaveCount(1)
  const pill = who
    .getByRole('group', { name: 'Casa' })
    .getByRole('button', { name: casa, exact: true })
  await expect(pill).toHaveAttribute('aria-pressed', 'false')
  await snap(page, info, 'sessoes-nova-quem')

  await pill.click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+&passo=quem$/)
  // A Casa is a shortcut: it fills the steps and stays on Quem (#1504).
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(pill).toHaveAttribute('aria-pressed', 'true')
  await expect(who.getByRole('checkbox', { name: 'Iara' })).toBeChecked()
  // Teo is in no Casa of hers: he comes through the combobox, by name.
  await expect(who.getByRole('checkbox', { name: 'Teo' })).toHaveCount(0)
  const field = who.getByRole('combobox', { name: /^Chamar mais alguém/ })
  await expect(field).toHaveJSProperty('tagName', 'INPUT')
  await field.fill('te')
  await snap(page, info, 'sessoes-nova-quem-combobox')
  await who.getByRole('option', { name: 'Teo', exact: true }).click()
  await expect(who.getByRole('checkbox', { name: 'Teo' })).toBeChecked()
  await snap(page, info, 'sessoes-nova-quem-casa')

  await recommendNew(page)
  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
  expect((await sessionFile(openedId(page)))?.attendees).toEqual([
    dono,
    'iara',
    'teo',
  ])

  // The next one starts empty, with no memory of the last (#1480).
  await page.goto('/sessoes/nova')
  await expect(pill).toHaveAttribute('aria-pressed', 'false')
  await expect(who.getByRole('checkbox')).toHaveCount(1)
})

test('a new Session offers to continue today’s open one, which gets a new version (#548)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  // A Dono of this run alone: Bruno's open Session of today, opened last,
  // is whichever test opened one last (#1054).
  const { person: dono, email } = await ownOwner('Dora')
  await engineRun((engine) =>
    engine.run(recommendSession({ attendees: [dono, 'iara'], count: 3 }), {
      owner: dono,
    }),
  )
  await loginAs(page, email)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await callPresente(page, 'Iara')
  await callPresente(page, 'Teo')
  await page.getByLabel('Em uma frase', { exact: false }).fill('algo leve')
  // The choice comes once she presses Recomendar (#933), not before;
  // "Recomendar já" on a step (#1480).
  await expect(
    page.getByText(/^Você já abriu a Sessão de hoje com/),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Recomendar já', exact: true }).click()
  const go = page.getByRole('button', { name: 'Continuar nela' })
  await expect(
    page.getByText(/^Você já abriu a Sessão de hoje com/),
  ).toBeVisible()
  const id = (await go.getAttribute('value')) ?? ''
  const before = await sessionFile(id)
  await snap(page, info, 'sessoes-nova-continuar')
  await go.click()

  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}/pedido\\?nota=`))
  const form = page.getByRole('form', { name: 'Editar o pedido da Sessão' })
  // The edit opens on step 1 (#1504); the words are on its summary.
  await toStep(page, 'resumo')
  await expect(form.getByRole('textbox', { name: /^O pedido/u })).toHaveValue(
    'algo leve',
  )
  await expect(
    (await toStep(page, 'quem')).getByRole('checkbox', { name: 'Teo' }),
  ).toBeChecked()
  await form.getByRole('button', { name: 'Salvar e refazer' }).click()

  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${id}\\?feito=regerada(&nota=[^&]+)?(&desde=\\d+)?$`),
  )
  expect(await sessionFile(id)).toMatchObject({
    version: (before?.version ?? 0) + 1,
    request: 'algo leve',
    attendees: expect.arrayContaining([dono, 'iara', 'teo']),
  })
})

test('a new Session with nobody of today’s open one opens another with plain Recomendar (#1117)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const { person: dono, email } = await ownOwner('Dalva')
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: [dono, 'iara'], count: 3 }), {
      owner: dono,
    }),
  )
  await loginAs(page, email)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await callPresente(page, 'Teo')
  await page.getByRole('button', { name: 'Recomendar já', exact: true }).click()

  await expect(page).toHaveURL(/\/sessoes\/(?!nova)[^/?]+(\?|$)/u)
  await expect(
    page.getByRole('button', { name: 'Continuar nela' }),
  ).toHaveCount(0)
  expect(page.url()).not.toContain(opened.session.id)
})

test('a told Session and a Dono who was not there get no form', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const told = await openIdAsBruno({ attendees: ['bruno', 'vera'], count: 3 })
  await engineRun((engine) =>
    engine.run(recordFeedback({ session: told, film: null })),
  )
  const other = await openIdAsBruno({ attendees: ['bruno', 'iara'], count: 3 })

  await loginAsBruno(page)
  await page.goto(`/sessoes/${told}/pedido`)
  await expect(page.getByText('Esta Sessão já foi contada')).toBeVisible()
  await expect(page.getByRole('form')).toHaveCount(0)

  await page.context().clearCookies()
  await loginAs(page, 'vera@example.org')
  await page.goto(`/sessoes/${other}/pedido`)
  await expect(
    page.getByText('Só quem estava na Sessão edita o pedido dela.'),
  ).toBeVisible()
  await expect(page.getByRole('form')).toHaveCount(0)
})

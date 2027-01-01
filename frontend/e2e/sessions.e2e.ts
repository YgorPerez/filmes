// The Sessions screens over the build, on the fixture copy (never the real
// filmes-dados): the Dono asks for a Session with the form, sees its
// Recomendação, finds it among the open Sessions with the way to its
// Feedback. The two projects share the copy, so each opens Sessions for its
// own group (desktop: Bruno and Iara; mobile: Bruno and Quim) and reads the
// id from the page it lands on. `E2E_SCREENSHOTS=<folder>` saves a capture
// of each screen.

import type { Invitation } from '@filmes/finder/invitation'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addToCollection,
  createHousehold,
  confirmTonight as chooseFilm,
  recordedFeedback,
  billboardModel,
  sessionTonight,
  sessionJoinCode,
  castVotes,
  castVotesNow,
  listSessions,
  personVeto,
  recommend,
  readPeople,
  recommendSession,
  recordFeedback,
  sessionRedoRequest,
  sessionRequestEditDraft,
} from '@filmes/engine'
import {
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import {
  callPresente,
  engineRoot,
  engineRun,
  expect,
  inventFacets,
  loginAs,
  loginAsBruno,
  notice,
  openSessionMenu,
  onSteps,
  otherField,
  toPage,
  toStep,
  tab,
  ownName,
  ownOwner,
  ownPerson,
  pastTutorial,
  phoneSwipe,
  pickOther,
  pressVote,
  reactHydrated,
  recommendNew,
  sentence,
  roomForOpenSessions,
  sessionLinkOn,
  snap,
  test,
  velvets,
} from './support'

// Both projects open their Sessions as Bruno on this file's copy, more than
// the 30 a Conta keeps open (#527).
test.beforeAll(() => roomForOpenSessions(200))

/** Opens a new Session from the form (`recommendNew`). */
const ask = recommendNew

/** The Clima's place on O que assistir? and Editar o pedido. */
const CLIMA = '#pedir-clima'

/** A Clima that puxa (#1480): the chip has three states
 * (#1580), and its puxa is the form's hidden `climas` box. */
const mood = (page: Page, name: string) =>
  page.locator(`${CLIMA} input[name="climas"][value="${name}"]`)

/** The night on the bar by Recomendar: the request's one summary
 * (#1166). */
const nightLine = (page: Page) => page.locator('[data-action-bar] p').last()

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
  if (await mood(page, name).isChecked()) return
  await page
    .locator(CLIMA)
    .getByRole('button', { name: new RegExp(`^${name}`, 'u') })
    .click()
  await expect(mood(page, name)).toBeChecked()
}

/** O que assistir? once it has hydrated: until then its form is inert, and
 * takes neither a tap nor what is typed. */
const newSessionReady = async (page: Page) => {
  const ready = page
    .locator('[data-action-bar]')
    .getByRole('button', { name: 'Recomendar', exact: true })
  await expect(ready).toBeEnabled()
  await reactHydrated(ready)
}

const openedId = (page: Page) =>
  decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1) ?? '')

const sessionFile = async (id: string) =>
  (await engineRun((engine) => engine.run(listSessions))).sessions.find(
    (s) => s.id === id,
  )

/** The head's ⋯ menu (#272). */
const openMenu = (page: Page) => openSessionMenu(page)

const sessionLinkFor = async (page: Page, person: string) => {
  const href = new URL(await sessionLinkOn(page))
  href.searchParams.set('presente', person)
  return href.href
}

/** The open Session `id` in the list, by who is in it and its posters. */
async function findInList(page: Page, info: TestInfo, id: string) {
  await tab(page, 'Sessões').click()
  const row = page
    .getByRole('list', { name: 'Sessões' })
    .getByRole('listitem')
    .filter({
      has: page.locator(`a[href="/sessoes/${id}"]`),
    })
  await expect(row.getByRole('heading', { name: 'Você e Iara' })).toBeVisible()
  await expect(row).toContainText('Hoje · Aberta')
  await snap(page, info, 'sessoes-lista-com-sessao')
}

test('the Dono opens a Session with Restrições and finds it in the list', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  await snap(page, info, 'inicio')
  await tab(page, 'Sessões').click()
  await expect(page).toHaveURL(/\/sessoes$/)
  await snap(page, info, 'sessoes-lista')

  // The header's button and the empty list's say the same (#2832); only one
  // of them shows (#272, #1346).
  await page.getByRole('link', { name: 'O que assistir?', exact: true }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  await expect(page.getByRole('checkbox', { name: /Bruno/ })).toBeChecked()
  await callPresente(page, 'Iara')
  await (await sentence(page)).fill('eu e a Iara')
  await snap(page, info, 'sessoes-nova')
  await checkMood(page, 'leve')
  await maxDuration(page, '130')
  await toStep(page, 'limites')
  await page.getByRole('checkbox', { name: 'Nada lento' }).check()
  await toStep(page, 'ajuste')
  await page.getByLabel('Quantos títulos', { exact: false }).fill('3')
  await snap(page, info, 'sessoes-nova-grupo')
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

test('the Clima and Gênero pages keep only a Clima and turn a genre away (#989, #1531)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await checkMood(page, 'leve')
  const clima = await toPage(page, 'clima')
  // One list (#1580): the Clima puxa, and "Só esses climas" keeps only it.
  await clima.getByRole('switch', { name: 'Só esses climas' }).click()
  // The genres, a tap includes and two exclude, as in the Galeria.
  const genero = await toStep(page, 'genero')
  await genero.getByRole('button', { name: /^Drama/ }).click()
  await genero.getByRole('button', { name: /^(só )?Drama/ }).click()
  await snap(page, info, 'sessoes-nova-genero')
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText('sem Drama')
  await ask(page)

  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta$/)
  const written = await sessionFile(openedId(page))
  expect(written?.moods).toEqual(['leve'])
  expect(written?.constraints).toEqual(
    expect.arrayContaining([expect.stringMatching(/^sem /)]),
  )
})

test('two decades on Época, origem e prêmios reach the request (#1506, #1531)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  // No film passes both decades, and an open Session with no film is redone
  // by the next request of the same group (#547): hers alone.
  const { email } = await ownOwner('Nina')
  await loginAs(page, email)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const era = await toStep(page, 'origem')
  // The Galeria's three-state chips (#1556): one tap includes.
  const decades = era.getByRole('region', { name: 'Década' })
  await decades.getByRole('button', { name: /^anos 80/ }).click()
  await decades.getByRole('button', { name: /^anos 90/ }).click()
  await expect(
    decades.getByRole('button', { name: /^anos 90/ }),
  ).toHaveAttribute('data-state', 'include')
  await snap(page, info, 'sessoes-nova-decadas')
  await toStep(page, 'resumo')
  // Its row says it (#3191).
  await expect(
    page.getByRole('button', { name: /^Época, origem e prêmios/u }),
  ).toContainText('anos 80 e 90')
  await ask(page)

  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta$/)
  const written = await sessionFile(openedId(page))
  expect(written?.constraints).toEqual(
    expect.arrayContaining([expect.stringMatching(/anos 1980.*anos 1990/)]),
  )
})

test('the draft keeps the list filters, the film and the running time she tapped (#2870)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one draft per project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova?limpar=sim')
  await newSessionReady(page)
  // Only a tap, then away in the app: no field heard an `input`.
  const drama = (await toStep(page, 'genero')).getByRole('button', {
    name: /^Drama/,
  })
  await drama.click()
  await expect(drama).toHaveAttribute('data-state', 'include')
  await toStep(page, 'resumo')
  await page.getByRole('link', { name: 'Explorar' }).first().click()
  await expect(page).toHaveURL(/\/explorar/)

  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await toStep(page, 'genero')
  await expect(drama).toHaveAttribute('data-state', 'include')
  await maxDuration(page, '95')
  await page.reload()
  await newSessionReady(page)
  await expect(page.getByLabel('Duração máxima', { exact: false })).toHaveValue(
    '1h35',
  )
  await toStep(page, 'genero')
  await expect(drama).toHaveAttribute('data-state', 'include')

  // A title a link brought stays once the link is gone, and is named both
  // times, a série too (#3759).
  await page.goto('/sessoes/nova?parecido=tt9050701')
  await newSessionReady(page)
  await expect(nightLine(page)).toContainText('parecidos com Vila Serena')
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await expect(nightLine(page)).toContainText('parecidos com Vila Serena')
  await toStep(page, 'parecido')
  await expect(
    page.getByRole('button', { name: 'Desmarcar Vila Serena (2019)' }),
  ).toBeVisible()
  await toStep(page, 'genero')
  await expect(drama).toHaveAttribute('data-state', 'include')
  // The next test starts clean.
  await page.goto('/sessoes/nova?limpar=sim')
  await newSessionReady(page)
})

test('O que assistir? counts the films that pass, fewer with a genre (#1634)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'it only reads; one project')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const genero = await toStep(page, 'genero')
  const line = page.getByText(/^(\d[\d.]* filmes? passam?|Nenhum filme passa)/)
  const counted = async () => {
    const said = (await line.textContent()) ?? ''
    return Number(/^[\d.]+/.exec(said)?.[0].replaceAll('.', '') ?? 0)
  }
  await expect(line).toBeVisible()
  const before = await counted()
  expect(before).toBeGreaterThan(0)

  await genero.getByRole('button', { name: /^Drama/ }).click()

  await expect.poll(counted).toBeLessThan(before)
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
    page.getByRole('link', { name: 'Dar notas como Iara' }),
  ).toHaveCount(0)
  // "Criar pessoa nova" is the combobox's last option (#1156).
  await pickOther(page, page.getByRole('option', { name: 'Criar pessoa nova' }))
  await page.getByLabel('Vai ver com alguém?', { exact: false }).fill(name)
  await page.getByRole('button', { name: 'Acrescentar', exact: true }).click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/nova\\?.*pessoa=${slug}`, 'u'),
  )
  // By its words: the covers may still be loading, in a status of their own.
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: `Pronto: ${name} vai assistir.` }),
  ).toBeVisible()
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

test('“O que assistir com” a director opens a Session of her films only (#650)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  // Helena Prado (Q9000001) directs tt9000101 to tt9000105 in the fixture.
  const hers = ['tt9000101', 'tt9000102', 'tt9000103', 'tt9000104', 'tt9000105']
  await loginAsBruno(page)
  await page.goto('/sessoes/nova?com=Q9000001')
  await newSessionReady(page)

  // Who came in the link is said by Parecido com (#3191), and is on its page.
  await expect(
    page.getByRole('region', { name: 'Parecido com', exact: true }),
  ).toContainText('com Helena Prado')
  await expect(
    (await toStep(page, 'parecido')).getByRole('button', {
      name: /^Helena Prado.*incluído$/u,
    }),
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
  await sentence(page)
  await page.getByRole('button', { name: 'Ler' }).click()
  await expect(page.getByRole('alert')).toContainText('Escreva a frase')
  await expect(page).toHaveURL(/\/sessoes\/nova$/)

  // What the Dono set before "Ler" stays: the reading fills on top.
  await checkMood(page, 'pra rir')
  const words =
    'eu e a Iara, algo leve, até 2h, tem criança de 7, nada lento, parecido com Reprise, com pipoca'
  await (await sentence(page)).fill(words)
  await page.getByRole('button', { name: 'Ler' }).click()
  // The sentence travels in a note, never in the URL.
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)

  await expect(page.getByLabel('Em uma frase', { exact: false })).toHaveValue(
    words,
  )
  // Back on its page (#3191): the rest of the form holds what it read.
  await expect(
    page.getByRole('dialog', { name: 'Frase ou Programa' }),
  ).toBeVisible()
  await expect(
    page.getByRole('checkbox', { name: /Bruno/, includeHidden: true }),
  ).toBeChecked()
  await expect(
    page.getByRole('checkbox', { name: 'Iara', includeHidden: true }),
  ).toBeChecked()
  await expect(mood(page, 'pra rir')).toBeChecked()
  await expect(mood(page, 'leve')).toBeChecked()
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
    page.getByText('Qual destes títulos você quis dizer com “Reprise”?'),
  ).toBeVisible()
  await snap(page, info, 'sessoes-nova-frase-lida')

  // "Usar" on one of the films takes it for "Parecido com" in place, and
  // the form keeps what "Ler" filled.
  await page.getByRole('button', { name: 'Usar Reprise (2004)' }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)
  // The summary's bar says the night (#1166).
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText('nada lento')
  await expect(nightLine(page)).toContainText('parecidos com Reprise (2004)')
  await snap(page, info, 'sessoes-nova-parecido')
  await expect(mood(page, 'pra rir')).toBeChecked()
  await expect(childAge(page, '7')).toBeChecked()
})

/** Types `words` in O que assistir? and taps Recomendar without "Ler"
 * (#1071): the Session carries the Clima and the duration it asked, and
 * the Cartaz says what it read. */
async function recommendFromSentence(page: Page, words: string) {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await (await sentence(page)).fill(words)
  await ask(page)
  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-[^/]*\?feito=aberta/)
  const asked = await engineRun((engine) =>
    engine.run(sessionRedoRequest(openedId(page))),
  )
  expect(asked.request).toBe(words)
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
  await toStep(page, 'frase')
  await page.getByText('Salvar como Programa', { exact: true }).click()
  await page.getByLabel('Nome do Programa', { exact: false }).fill(name)
  await page.getByRole('button', { name: 'Salvar Programa' }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?programa=salvo&nota=[\w-]+$/)
  await expect(page.getByText(/Programa salvo/)).toBeVisible()
  await snap(page, info, 'sessoes-nova-programa-salvo')

  // A fresh form: her Programa comes after the fixed ones, and it fills the
  // form and stays on its page (#1504, #3191). The form
  // she left is a draft until "Limpar" (#1690).
  await page.goto('/sessoes/nova?limpar=sim')
  await newSessionReady(page)
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  const chip = page
    .locator('#pagina-frase')
    .getByRole('button', { name, includeHidden: true })
  await sentence(page)
  await expect(chip).toContainText('seu')
  await chip.click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)
  await expect(
    page.getByRole('dialog', { name: 'Frase ou Programa' }),
  ).toBeVisible()
  // Under the chip, before and after the tap, what it holds (#1166).
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('leve · até 1h40', { exact: true })).toBeVisible()
  await expect(mood(page, 'leve')).toBeChecked()
  await expect(page.getByLabel('Duração máxima', { exact: false })).toHaveValue(
    '1h40',
  )

  // Meu gosto lists it, and takes it out.
  await page.goto('/meu-gosto?aba=programas')
  const mine = page.getByRole('region', { name: 'Programas' })
  await expect(mine.getByText(name, { exact: true })).toBeVisible()
  await snap(page, info, 'meu-gosto-programas')
  await mine.getByText(name, { exact: true }).click()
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
  await sentence(page)
  const programs = page.locator('#pagina-frase')
  const chip = programs.getByRole('button', {
    name: 'Noite com as crianças',
    includeHidden: true,
  })
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await chip.click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)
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
  // The years are Época, origem e prêmios' (#3191).
  await toStep(page, 'origem')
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

  await (await sentence(page)).fill('algo leve, nota 8 ou mais')
  await page.getByRole('button', { name: 'Ler' }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)

  const select = page.getByLabel('Nota mínima no IMDb')
  await expect(select).toHaveValue('8')
  await expect(notice(page)).toContainText('nota 8+ no IMDb')
  // A Limite (#1480): on its step, and in the summary.
  await toStep(page, 'limites')
  await select.selectOption('9')
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText('nota 9+')
})

test('the form says why it refused, and “o gosto de uma Pessoa” orders', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  await loginAsBruno(page)
  // One is open today with him already, as another test may leave it: the
  // form asks which one, beside the refusal below.
  await openAsBruno({ attendees: ['bruno', 'quim'] })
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
  // The form is a draft (#1690): the link below adds to it, Bruno back in.
  await page.getByRole('checkbox', { name: /Bruno/ }).check()

  // A film the Catálogo does not have (from a link): the engine refuses.
  await page.goto('/sessoes/nova?parecido=tt0000001')
  await newSessionReady(page)
  await ask(page)
  await expect(page.getByRole('alert')).toContainText('Parecido com')
  // The refusal is of the Parecido: the form comes back on that step.
  await page.getByRole('button', { name: 'Desmarcar Título escolhido' }).click()

  await callPresente(page, 'Quim')
  await toStep(page, 'ajuste')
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
    // The Painel is a step of its own (#1531), without Novo ↔ Clássico.
    const painel = await toStep(page, 'ajuste')
    await expect(
      painel.getByRole('slider', { name: 'Novo ou Clássico' }),
    ).toHaveCount(0)
    const slider = painel.getByRole('slider', {
      name: 'Conhecido ou Desconhecido',
    })
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    await expect(slider).toHaveAttribute('aria-valuetext', 'Desconhecido')
    await snap(page, info, 'sessoes-nova-painel')
    await toStep(page, 'resumo')
    await expect(nightLine(page)).toContainText('Desconhecido')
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
  await toStep(page, 'tags')
  await page
    .getByRole('searchbox', { name: 'Subgênero ou tag' })
    .fill('enemies')
  // The picker finds the tag by its name and shows its pt-BR label.
  await page.getByRole('button', { name: 'Pôr de inimigos a amantes' }).click()
  await snap(page, info, 'sessoes-nova-tags')
  await toStep(page, 'resumo')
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
  // The grid opens on Já vi (#1582): the films Bruno has seen.
  await expect(
    page
      .getByRole('group', { name: 'Alguém de quem vai assistir já viu?' })
      .getByRole('link', { name: 'Já vi' }),
  ).toHaveAttribute('aria-current', 'true')
  // The line over the tiles says what Já vi shows (#1646).
  await expect(
    page.getByText('O que alguém de quem vai assistir já viu.'),
  ).toBeVisible()
  const farol = grid.getByRole('button', { name: /^O Farol de Areia/u })
  await farol.click()
  await expect(farol).toHaveAttribute('aria-pressed', 'true')
  // The pick opens 3 similar tiles right after it, unseen even on Já vi:
  // the tile after it is one ("Novo pra você"). The `has` locator is
  // looked for inside each listitem, so it starts from the page.
  const next = grid
    .getByRole('listitem')
    .filter({
      has: page.getByRole('button', { name: /^O Farol de Areia/u }),
    })
    .locator('xpath=following-sibling::*[1]')
  await expect(next).toContainText('Novo pra você')
  await next.getByRole('button').first().click()
  await expect(page.getByText('Sua escolha · 2')).toBeVisible()
  // A pick shows once, in "Sua escolha" (#1646).
  await expect(
    page.getByRole('button', { name: 'Desmarcar O Farol de Areia (2012)' }),
  ).toHaveCount(1)
  await snap(page, info, 'sessoes-nova-sementes')
  await toStep(page, 'resumo')
  await expect(nightLine(page)).toContainText(
    'parecidos com O Farol de Areia (2012) e ',
  )
  const similar = (
    await page
      .getByRole('form', { name: 'O que assistir?' })
      .evaluate((form: HTMLFormElement) => {
        const value = new FormData(form).get('parecido')
        return typeof value === 'string' ? value : ''
      })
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
  await toStep(page, 'tipo')
  await page
    .getByRole('radiogroup', { name: 'O que vai ser?' })
    .getByRole('radio', { name: 'Série' })
    .check()
  await toStep(page, 'parecido')
  // The grid asks for its tiles once it comes near the screen (#888).
  await page
    .getByRole('heading', { name: 'Séries como a de hoje' })
    .scrollIntoViewIfNeeded()
  // Bruno has seen no show: the grid opens on Todos, not on an empty
  // Já vi (#1582).
  await expect(
    page
      .getByRole('group', { name: 'Alguém de quem vai assistir já viu?' })
      .getByRole('link', { name: 'Todos' }),
  ).toHaveAttribute('aria-current', 'true')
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
const guestOf = (info: TestInfo, owner?: string) =>
  ownPerson(info.project.name === 'desktop' ? 'Visita' : 'Conviva', owner)

/** Opens a Session as Bruno, through the engine. */
const openAsBruno = (request: Parameters<typeof recommendSession>[0]) =>
  engineRun((engine) =>
    engine.run(recommendSession(request), { owner: 'bruno' }),
  )

/** Runs `steps` as a Presente with no login, in a context of her own that
 * closes after; she starts at `href` when it is given. */
async function asParticipant(
  browser: Browser,
  href: string | undefined,
  steps: (participant: Page, guest: BrowserContext) => Promise<void>,
) {
  const guest = await browser.newContext()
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
      const field = fold.getByRole('textbox', { name: /Seu nome/u })
      await reactHydrated(field)
      await field.fill(typed)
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
        'Esse nome já é de outra pessoa no Finder: acrescente um sobrenome.',
      ),
    ).toBeVisible()
    const choice = participant.getByRole('link', { name, exact: true })
    const selected = new URL((await choice.getAttribute('href')) ?? '', href)
    const selectedPage = await participant.goto(selected.href)
    const films = participant.getByRole('list', { name: 'Títulos da Sessão' })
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
    const field = participant.getByRole('textbox', { name: /Seu nome/u })
    // Hydration would empty a name typed before it.
    await reactHydrated(field)
    await field.fill(ownName('Hóspede'))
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
      participant.getByRole('heading', { name: 'Títulos da Sessão' }),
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
      await (
        await openSessionMenu(page)
      )
        .getByRole('button', { name: 'Chamar', exact: true })
        .click()
    await expect(dialog).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(dialog.getByRole('img')).toBeVisible()
  await expect(shown).toHaveCount(0)
  await snap(page, info, 'sessao-qr')
  await dialog.getByRole('button', { name: 'Não consigo ler o QR' }).click()
  await expect(shown).toBeVisible()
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
    await reactHydrated(field)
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
    participant.getByRole('list', { name: 'Títulos da Sessão' }),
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

/** A Dono of this test alone opens a Session of 3 films with this project's
 * Presente and shares her link; `steps` run as her, with who they are and the
 * titles. Not Bruno: a film that another test says he saw meanwhile leaves
 * this Session on its next redo (#3277). */
async function asSharedGuest(
  { page, browser }: { page: Page; browser: Browser },
  info: TestInfo,
  steps: (
    participant: Page,
    guest: { person: string; name: string; dono: string; titles: string[] },
  ) => Promise<void>,
) {
  const { person: dono, email } = await ownOwner('Dona')
  const { person, name } = await guestOf(info, dono)
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: [dono, person], count: 3 }), {
      owner: dono,
    }),
  )
  await loginAs(page, email)
  await page.goto(`/sessoes/${opened.session.id}`)
  const href = await sessionLinkFor(page, person)
  const titles = opened.films.map((film) => film.title)
  const guest = { person, name, dono, titles }
  await asParticipant(browser, href, (participant) => steps(participant, guest))
  return guest
}

/** The Cartaz after the second of three films was swapped: the other two
 * stay. */
async function expectSwapped(
  page: Page,
  [first, second, third]: readonly (string | undefined)[],
) {
  const onCartaz = (title?: string) =>
    page.getByRole('article').filter({ hasText: title })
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
  await page.route('**/_serverFn/**', async (route) => {
    if (!route.request().postData()?.includes('gravar')) return route.continue()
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

/** A later answer can still be discarded in another tab. */
async function discardFromAnotherPage(
  browser: Browser,
  page: Page,
  question: Locator,
  path: string,
  name: string,
) {
  await question.getByRole('button').first().click()
  await expect(question).toContainText('Pergunta 4 de 10')
  const plain = await browser.newContext({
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
      await brunoRecordsAnswers(page, info, name, [chosen, other])
      if (info.project.name === 'desktop')
        await discardFromAnotherPage(browser, page, question, path, name)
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
  const first = page.getByText(`Título 1 de ${total}`, { exact: true })
  const yes = page.getByRole('button', { name: 'Topo', exact: true })
  await pastTutorial(page)
  await expect(first).toBeVisible()
  await expect(async () => {
    if (await first.isVisible()) await yes.click()
    await expect(first).toBeHidden({ timeout: 1000 })
  }).toPass()
  if (total > 1) await expect(yes).toHaveAttribute('type', 'button')
}

async function firstTutorial(participant: Page, info: TestInfo) {
  const tutorial = (step: string) =>
    participant.getByRole('heading', { name: step, exact: true })
  await expect(tutorial('Topo')).toBeVisible()
  await snap(participant, info, 'sessao-votar-tutorial')
  await participant.keyboard.press('ArrowLeft')
  await expect(participant.getByText('Tente para a direita.')).toBeVisible()
  await expect(tutorial('Topo')).toBeVisible()
  await participant.keyboard.press('ArrowRight')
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
  await expect(tutorial('Topo')).toBeVisible()
  for (const name of ['Topo', 'Não', 'Quero', 'Já vi']) {
    await expect(tutorial(name)).toBeVisible()
    await participant.getByRole('button', { name, exact: true }).click()
  }
  await expect(tutorial('O que achou?')).toBeVisible()
  await participant
    .getByRole('button', { name: 'Gostei muito · 4,5 estrelas' })
    .click()
  await expect(tutorial('Veria de novo hoje?')).toBeVisible()
  await participant.getByRole('button', { name: 'Topo' }).click()
  await expect(participant.getByRole('article').first()).toBeVisible()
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

async function returnToLinkList(
  participant: Page,
  info: TestInfo,
  name: string,
) {
  await expect(participant.getByText(name, { exact: true })).toBeVisible()
  await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
  await firstTutorial(participant, info)
  await expect(
    participant.getByText('Vez de ' + name, { exact: true }),
  ).toBeInViewport()
  await participant.getByRole('link', { name: 'Sair e ver a lista' }).click()
  await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
  await expect(
    participant.getByText('Título 1 de 3', { exact: true }),
  ).toBeVisible()
}

async function voteYesNoYes(
  participant: Page,
  info: TestInfo,
  name: string,
  titles: (string | undefined)[],
) {
  const [first, second] = titles.map(deckTitle)
  await returnToLinkList(participant, info, name)
  await expect(participant.getByRole('heading', { name: first })).toBeVisible()
  await snap(participant, info, 'sessao-votar')

  // A tap on the full-screen card opens its full sheet (#377). The first
  // tap can land before the deck hydrates, so tap until the sheet opens.
  // The sheet is the film's whole page (#1534), named "Filme"; the deck
  // under it is a dialog too.
  const sheet = participant.getByRole('dialog', { name: 'Filme' })
  await expect(async () => {
    if ((await sheet.count()) === 0)
      await participant
        .getByRole('article', { name: first })
        .click({ position: { x: 24, y: 260 } })
    await expect(sheet.getByRole('heading', { name: first })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await expect(
    sheet.getByRole('link', { name: 'Abrir no IMDb' }),
  ).toBeAttached()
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
  await participant.getByRole('button', { name: 'Topo', exact: true }).click()
  await expect(participant.getByRole('heading', { name: second })).toBeVisible()
  await participant.keyboard.press('ArrowLeft')
  await expect(participant.getByRole('heading', { name: second })).toHaveCount(
    0,
  )
  await participant.getByRole('button', { name: 'Mais sobre o título' }).click()
  await participant
    .getByRole('dialog', { name: 'Filme' })
    .getByRole('button', { name: 'Topo', exact: true })
    .click()
  await expect(participant.getByText('2 sins · 1 não')).toBeVisible()
  await snap(participant, info, 'sessao-votos-resumo')
}

/** Sends the votes; the no, saved at the swipe, swapped `second` for a
 * film to vote on. */
async function sendVotesSwapping(
  participant: Page,
  info: TestInfo,
  second: string | undefined,
) {
  // Keep the POST pending long enough to check the sending state.
  const send = Promise.withResolvers<void>()
  await participant.route('**/_serverFn/**', async (route) => {
    if (!route.request().postData()?.includes('versao')) return route.continue()
    await send.promise
    await route.continue()
  })
  await participant.evaluate(() => {
    document.documentElement.dataset.votePage = 'original'
  })
  // No Ordem before the send (#1529): Enviar votos sends them.
  try {
    await participant.getByRole('button', { name: 'Enviar votos' }).click()
    await expect(
      participant.getByRole('button', { name: 'Enviando votos…' }),
    ).toBeDisabled()
    await snap(participant, info, 'sessao-votos-enviando')
  } finally {
    send.resolve()
  }
  // Her não was saved and redid the Session the moment she swiped it
  // (#1586): the send carries only her sins, so it redoes nothing.
  await expect(notice(participant)).toHaveText('Pronto, seus votos contaram.')
  await expect(participant.locator('html')).toHaveAttribute(
    'data-vote-page',
    'original',
  )
  // Her turn is done (a sim): the next round comes at once, the film that
  // came in the only one left to vote on (#1529, #1530).
  await pastTutorial(participant)
  const newcomer = participant.getByRole('article')
  await expect(newcomer).toHaveCount(1)
  await expect(newcomer).not.toContainText(deckTitle(second) ?? '')
  await expect(
    participant.getByText('Título 1 de 1', { exact: true }),
  ).toBeVisible()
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

// A guest taps a name in a card's sheet (#1633): the name page opens with
// no login and nothing of a Dono, and Back lands on the same card (#1585).
test('a guest opens a name from the film sheet and Back lands on the same card', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const { person: guest } = await guestOf(info)
  // Films of Helena Prado's (Q9000001): the plain request's films have no
  // director nor cast in the fixture, so their sheets have no name to tap.
  const opened = await openAsBruno({
    attendees: ['dono', guest],
    count: 3,
    withPeople: ['Q9000001'],
  })
  const href = await brunoSharesWith(
    page,
    `/sessoes/${opened.session.id}`,
    guest,
  )
  await asParticipant(browser, href, async (participant) => {
    const first = deckTitle(opened.films[0]?.title)
    await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
    await pastTutorial(participant)
    const sheet = participant.getByRole('dialog', { name: 'Filme' })
    await expect(async () => {
      if ((await sheet.count()) === 0)
        await participant
          .getByRole('button', { name: 'Mais sobre o título' })
          .click()
      await expect(sheet.getByRole('heading', { name: first })).toBeVisible({
        timeout: 1000,
      })
    }).toPass()

    const person = sheet.locator('a[href^="/nome/"]').first()
    // As a reader hears it: the portrait's initials are hidden from her.
    const name = /^- link "(.+)"/u.exec(await person.ariaSnapshot())?.[1] ?? ''
    await person.click()
    await expect(participant).toHaveURL(/\/nome\/Q\d+$/u)
    // Never indexed, and no login asked: the page itself, not /entrar.
    const served = await participant.request.get(participant.url())
    expect(served.status()).toBe(200)
    expect(served.headers()['x-robots-tag']).toBe('noindex')
    await expect(
      participant.getByRole('heading', { level: 1, name }),
    ).toBeVisible()
    await expect(participant.getByRole('link', { name: /Já vi/u })).toHaveCount(
      0,
    )
    await expect(
      participant.getByRole('link', { name: /^O que assistir com/u }),
    ).toHaveCount(0)
    await expect(
      participant.getByRole('region', { name: 'Você e este nome' }),
    ).toHaveCount(0)
    await expect(
      participant.getByRole('link', { name: 'Voltar à votação' }),
    ).toBeVisible()

    await participant.goBack()
    await expect(sheet.getByRole('heading', { name: first })).toBeVisible()
  })
})

/** The pages of a country, a language and a studio. */
const FACETS = ['/pais/', '/idioma/', '/estudio/'] as const

/** Opens a page of the Ficha técnica from the open sheet. */
async function toFacet(page: Page, sheet: Locator, path: string) {
  const link = sheet.locator(`a[href^="${path}"]`).first()
  const name = (await link.textContent())?.trim() ?? ''
  await link.click()
  await expect(page).toHaveURL(new RegExp(`${path}Q\\d+$`, 'u'))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    new RegExp(`^${name}$`, 'iu'),
  )
}

/** A Session whose one film has a country, a language and a studio. */
async function openWithFacets(guest: string) {
  const opened = await openAsBruno({
    attendees: ['dono', guest],
    count: 1,
    withPeople: ['Q9000001'],
  })
  inventFacets(opened.films[0]!.id)
  return opened
}

// The pages the Ficha técnica opens (#3817) come back to the card as a
// name's does (#3808).
test(
  'a guest opens a country, a language and a studio from the film sheet, and each goes back to the card',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const { person: guest } = await guestOf(info)
    const opened = await openWithFacets(guest)
    const href = await brunoSharesWith(
      page,
      `/sessoes/${opened.session.id}`,
      guest,
    )
    await asParticipant(browser, href, async (participant) => {
      const title = deckTitle(opened.films[0]?.title)
      await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
      await pastTutorial(participant)
      const more = participant.getByRole('button', {
        name: 'Mais sobre o título',
      })
      await reactHydrated(more)
      await more.click()
      const sheet = participant.getByRole('dialog', { name: 'Filme' })
      const back = participant.getByRole('link', { name: 'Voltar à votação' })
      for (const path of FACETS) {
        await toFacet(participant, sheet, path)
        await snap(participant, info, `votacao${path.replaceAll('/', '-')}`)
        await expect(back).toBeVisible()
        // The link and the browser's Back lead to the same card.
        if (path === '/idioma/') await back.click()
        else await participant.goBack()
        await expect(sheet.getByRole('heading', { name: title })).toBeVisible()
      }
    })
  },
)

test('on one phone, a country opened from the film sheet comes back to her turn', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const { person: guest } = await guestOf(info)
  const opened = await openWithFacets(guest)
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  await pressVote(page)
  await phoneSwipe(page)
    .getByRole('button', { name: 'Começar com Bruno' })
    .click()
  await page.getByRole('button', { name: 'Pular', exact: true }).click()
  await phoneSwipe(page)
    .getByRole('button', { name: 'Mais sobre o título' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Filme' })
  await toFacet(page, sheet, '/pais/')
  await page.goBack()
  await expect(phoneSwipe(page)).toBeVisible()
  await expect(
    sheet.getByRole('heading', { name: opened.films[0]?.title }),
  ).toBeVisible()
})

test('a Presente votes card by card and her no swaps the film', async ({
  page,
  browser,
}, info) => {
  await asSharedGuest(
    { page, browser },
    info,
    async (participant, { name, titles }) => {
      const [first, second, third] = titles
      const yes = participant.getByRole('button', { name: 'Topo', exact: true })
      await expect(participant.getByText(name, { exact: true })).toBeVisible()
      await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
      await pastTutorial(participant)

      await expect(
        participant.getByRole('heading', { name: deckTitle(first) }),
      ).toBeVisible()
      await expect(
        participant.getByText('Título 1 de 3', { exact: true }),
      ).toBeVisible()
      await snap(participant, info, 'sessao-votar-por-carta')
      await yes.click()
      await expect(
        participant.getByText('Título 2 de 3', { exact: true }),
      ).toBeVisible()
      await expect(
        participant.getByRole('heading', { name: deckTitle(second) }),
      ).toBeVisible()
      await participant
        .getByRole('button', { name: 'Não', exact: true })
        .click()
      await expect(
        participant.getByText('Título 3 de 3', { exact: true }),
      ).toBeVisible()
      // The deck advances optimistically. Verify the live swap (#1586)
      // before submitting the remaining votes, which must not redo it.
      await expect(async () => {
        await page.reload()
        await expectSwapped(page, [first, second, third])
      }).toPass({ timeout: 15_000 })
      await yes.click()
      await participant.getByRole('button', { name: 'Enviar votos' }).click()
      await expect(notice(participant)).toHaveText(
        'Pronto, seus votos contaram.',
      )
      await snap(participant, info, 'sessao-votos-por-carta')
      await page.reload()
      await expectSwapped(page, [first, second, third])
    },
  )
})

async function checkVoteTarget(
  target: Locator,
  finger: CDPSession,
  place: (at: number) => Promise<void>,
) {
  const page = target.page()
  const undo = page.getByRole('button', { name: 'Desfazer', exact: true })
  const { x, y } = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    if (document.elementFromPoint(x, y)?.closest('button') !== element)
      throw new Error('Vote button covered')
    return { x, y }
  })
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchCancel' | 'touchEnd',
    touchPoints: { x: number; y: number }[],
  ) => finger.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', [{ x, y }])
  await touch('touchCancel', [])
  await touch('touchStart', [{ x, y }])
  await touch('touchMove', [{ x, y: y - 100 }])
  await touch('touchEnd', [])
  await place(1)
  await page.touchscreen.tap(x, y)
  await place(2)
  await undo.click()
  await place(1)
  // Even with auto, two quick taps here can vote on successive titles.
  await page.touchscreen.tap(x, y)
  await page.touchscreen.tap(x, y)
  await place(3)
  await undo.click()
  await place(2)
  await undo.click()
  await place(1)
}

async function checkLinkTaps(page: Page) {
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  const place = (at: number) =>
    expect(page.getByText(`Título ${at} de 3`, { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Votar nos títulos' }).click()
  await expect(button('Pular')).toBeVisible()
  for (const name of ['Topo', 'Quero'])
    await expect(button(name)).toHaveCSS('touch-action', 'auto')
  await pastTutorial(page)
  await place(1)
  await button('Mais sobre o título').click()
  const sheet = page.getByRole('dialog', { name: 'Filme' })
  for (const name of ['Topo', 'Quero'])
    await expect(sheet.getByRole('button', { name, exact: true })).toHaveCSS(
      'touch-action',
      'auto',
    )
  await sheet.getByRole('button', { name: 'Fechar' }).click()
  await expect(sheet).toBeHidden()
  for (const name of ['Não', 'Já vi'])
    await expect(button(name)).toHaveCSS('touch-action', 'auto')
  for (const name of ['Topo', 'Quero'])
    await expect(button(name)).toHaveCSS('touch-action', 'manipulation')

  const finger = await page.context().newCDPSession(page)
  for (const name of ['Topo', 'Quero'])
    await checkVoteTarget(button(name), finger, place)
  await pinchVote(page, finger)
  await finger.detach()
  await page.keyboard.press('ArrowRight')
  await place(2)
  await button('Quero').tap()
  await place(3)
  await page.reload()
  await place(3)
}

async function pinchVote(page: Page, finger: CDPSession) {
  const want = page.getByRole('button', { name: 'Quero', exact: true })
  const box = (await want.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  for (const dx of [20, 40, 60, 80])
    await finger.send('Input.dispatchTouchEvent', {
      type: dx === 20 ? 'touchStart' : 'touchMove',
      touchPoints: [
        { x: x - dx, y },
        { x: x + dx, y },
      ],
    })
  await finger.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })
  await expect
    .poll(() => page.evaluate(() => window.visualViewport!.scale))
    .toBeGreaterThan(1)
  await expect(page.getByText('Título 1 de 3', { exact: true })).toBeVisible()
  await finger.send('Emulation.resetPageScaleFactor')
}

test(
  'link vote touch targets and consecutive taps (#4846)',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    test.skip(info.project.name !== 'mobile', 'Needs a touch screen')
    await asSharedGuest({ page, browser }, info, checkLinkTaps)
  },
)

// The film her saved não brings can be dealt ahead of the ones she answered
// (#4995): here the Dono's sim puts it first. A third Presente, who never
// votes, keeps that sim from being a match.
test('a reload after a saved no keeps every Voto on its own title', async ({
  page,
  browser,
}, info) => {
  const { person: dono, email } = await ownOwner('Dona')
  const { person } = await guestOf(info, dono)
  const opened = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: [dono, person, 'teo'], count: 4 }),
      { owner: dono },
    ),
  )
  const session = opened.session.id
  const dealt = opened.films.map((film) => film.id)
  const [first, , third] = opened.films.map((film) => deckTitle(film.title))
  await loginAs(page, email)
  await page.goto(`/sessoes/${session}`)
  const href = await sessionLinkFor(page, person)
  await asParticipant(browser, href, async (participant) => {
    const place = (at: number) =>
      participant.getByText(`Título ${at} de 4`, { exact: true })
    const card = (name?: string) =>
      participant.getByRole('heading', { name, exact: true })
    const press = (name: string) =>
      participant.getByRole('button', { name, exact: true }).click()
    await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
    await firstYes(participant, 4)
    await press('Não')
    await expect(place(3)).toBeVisible()
    await press('Quero')
    await expect(place(4)).toBeVisible()

    const newcomer = async () =>
      (
        await engineRun((engine) => engine.run(billboardModel({ session })))
      ).films.find((film) => !dealt.includes(film.id))
    await expect.poll(newcomer).toBeDefined()
    const came = (await newcomer())!
    await engineRun((engine) =>
      engine.run(
        castVotesNow({
          session,
          person: dono,
          votes: [{ film: came.id, vote: 'yes' }],
        }),
      ),
    )

    // Her two sins stay answered and the newcomer is the card up; a second
    // reload finds them too, as the first did not shorten the draft.
    for (const _ of [1, 2]) {
      await participant.reload()
      await expect(place(3)).toBeVisible()
      await expect(card(deckTitle(came.title))).toBeVisible()
    }
    await press('Desfazer')
    await expect(card(third)).toBeVisible()
    await press('Desfazer')
    await expect(card(first)).toBeVisible()
    for (const at of [2, 3, 4]) {
      await press('Topo')
      await expect(place(at)).toBeVisible()
    }
    await press('Topo')
    await expect(participant.getByText(/^4 sins/u)).toBeVisible()
    await press('Enviar votos')
    await expect(notice(participant)).toHaveText('Pronto, seus votos contaram.')
  })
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
      await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
      const total = opened.films.length
      if (position > 0) await firstYes(participant, total)
      else await pastTutorial(participant)
      for (let n = 2; n <= position; n++) {
        await expect(
          participant.getByText(`Título ${n} de ${total}`, { exact: true }),
        ).toBeVisible()
        await participant
          .getByRole('button', { name: 'Topo', exact: true })
          .click()
      }
      const place = participant.getByText(
        `Título ${position + 1} de ${total}`,
        {
          exact: true,
        },
      )
      await expect(place).toBeVisible()
      await expect(
        participant.getByRole('heading', { name: title }),
      ).toBeVisible()

      await participant
        .getByRole('button', { name: 'Mais sobre o título' })
        .click()
      const sheet = participant.getByRole('dialog', { name: 'Filme' })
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
  await asSharedGuest({ page, browser }, info, async (participant, guest) => {
    const { person, dono } = guest
    // Unseen, as the Session is by default (#996): a seen film would not go in.
    const wider = await engineRun((engine) =>
      engine.run(
        recommend({ attendees: [dono, person], count: 8, unseen: true }),
      ),
    )
    const [film, vetoed] = wider.films.filter(
      (f) => !guest.titles.includes(f.title),
    )
    if (!film || !vetoed) throw new Error('Expected films off the screen')
    await engineRun((engine) =>
      engine.run(
        personVeto({ person, target: vetoed.id, text: 'esse eu não vejo' }),
      ),
    )
    await participant.getByRole('link', { name: 'Indicar um título' }).click()
    const field = participant.getByRole('searchbox', {
      name: 'Título',
    })
    const nominate = participant.getByRole('button', { name: /^Indicar / })
    // The search marks the film her Veto keeps out before she taps
    // (#1077), by its target, not by her words. The search runs as she
    // types; what she typed before the page hydrated is searched then.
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
    await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
    // The reload below must not cut the POST that keeps the tutorial as done.
    const kept = participant.waitForResponse(
      (response) => response.request().method() === 'POST',
    )
    expect(await pastTutorial(participant)).toBe(true)
    await kept
    await firstYes(participant, total)
    const second = participant.getByText(`Título 2 de ${total}`, {
      exact: true,
    })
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
  const sheet = page.getByRole('dialog', { name: 'Indicar um título' })
  const nominate = page.getByRole('link', { name: 'Indicar um título' })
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
  await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
  await pastTutorial(participant)
  const card = (title?: string) =>
    participant.getByRole('heading', { name: title })
  await expect(card(first)).toBeVisible()
  await snap(participant, info, 'link-card', phoneSwipe(participant))
  const button = (name: string) =>
    participant.getByRole('button', { name, exact: true })
  await expect(button('Já vi')).toBeEnabled()
  await dragCard(participant, 200)
  await expect(button('Gostei muito · 4,5 estrelas')).toBeVisible()
  await snap(participant, info, 'link-reactions', phoneSwipe(participant))
  await expect(participant.getByRole('article')).toHaveCount(0)
  await button('Gostei muito · 4,5 estrelas').click()
  await expect(button('Voltar')).toBeVisible()
  await snap(participant, info, 'link-rewatch', phoneSwipe(participant))
  await button('Voltar').click()
  await button('Voltar à votação').click()
  await expect(card(first)).toBeVisible()
  await participant.getByRole('link', { name: 'Sair e ver a lista' }).click()
  await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
  await pastTutorial(participant)
  await button('Já vi').click()
  await participant.keyboard.press('ArrowUp')
  await participant.keyboard.press('ArrowRight')
  await expect(card(second)).toBeVisible()
  await participant.reload()
  await expect(card(second)).toBeVisible()
  await button('Desfazer').click()
  await expect(card(first)).toBeVisible()
  await participant.keyboard.press('ArrowDown')
  await button('Gostei · 3,5 estrelas').click()
  await expect(card(second)).toBeVisible()
  await dragCard(participant, 200)
  await button('Não gostei · 2 estrelas').click()
  await expect(card(third)).toBeVisible()
  await dragCard(participant, -200)
  await expect(
    participant.getByText('1 sim · nenhum não · 2 já vistos'),
  ).toBeVisible()
  await expect(
    participant.getByText(`Vai sair da noite: ${first}, ${second}.`),
  ).toBeVisible()
  await snap(participant, info, 'sessao-vi-resumo')
  await participant.getByRole('button', { name: 'Enviar votos' }).click()
  await expect(notice(participant)).toHaveText(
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
      page.getByRole('article').filter({ hasText: title })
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

// Back on the list, Quem já viu? is read again and comes above Votar: on a
// phone it pushed the button down between her press and her lift, and the tap
// did nothing (#3374).
test(
  'Votar stays under her finger while Quem já viu? arrives (#3374)',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    await asSharedGuest({ page, browser }, info, async (participant) => {
      const vote = participant.getByRole('link', { name: 'Votar nos títulos' })
      await vote.click()
      await pastTutorial(participant)
      const asked = Promise.withResolvers<void>()
      const pressed = Promise.withResolvers<void>()
      await participant.route('**/_serverFn/**', async (route) => {
        if (route.request().method() === 'GET') {
          asked.resolve()
          await pressed.promise
        }
        await route.continue()
      })
      await participant
        .getByRole('link', { name: 'Sair e ver a lista' })
        .click()
      await asked.promise
      await vote.hover()
      await participant.mouse.down()
      pressed.resolve()
      await expect(participant.getByText(/^Mostrar os \d+/u)).toBeVisible()
      await participant.mouse.up()
      await expect(participant).toHaveURL(/\/participar\/votar\?/u)
    })
  },
)

/** `who` says yes to `films` on the first version. */
async function castYes(session: string, who: string, films: readonly string[]) {
  await engineRun((engine) =>
    engine.run(
      castVotes({
        session,
        person: who,
        version: 1,
        votes: films.map((film) => ({ film, vote: 'yes' as const })),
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
  await expect(page.getByText(/^O que teve mais sins/u)).toBeVisible()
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
// the film with the most yeses; before, the page only says whose Votos are
// missing (#1533). Confirmar closes the Votos, and "Contar como foi"
// starts with the film.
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
  await castYes(session, other, films)

  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  await expect(page.getByText(/^Falta o seu Voto e /u)).toBeVisible()
  // No "Sugerir" under the list (#1533).
  await expect(
    page.getByRole('link', { name: 'Sugerir com os Votos de agora' }),
  ).toHaveCount(0)
  await snap(page, info, 'sessao-faltam-votos')

  await castYes(session, person, films)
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
    page
      .getByRole('region', { name: 'O que vocês viram?' })
      .getByRole('paragraph')
      .filter({ hasText: first }),
  ).toBeVisible()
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
  // Surpreenda-me is in the ⋯ (#1533); the draw is a sheet over the
  // Cartaz (#935).
  await (
    await openSessionMenu(page)
  )
    .getByRole('link', { name: 'Surpreenda-me' })
    .click()
  const drawn = page.getByRole('dialog', { name: 'Surpresa' })
  // The draw reads the Session again: slow on a busy machine.
  await expect(drawn.getByRole('button', { name: 'Hoje é este' })).toBeVisible({
    timeout: 15_000,
  })
  // From here on, "Outro" draws in place, without reloading the page.
  await page.evaluate(() => Object.assign(window, { beforeTheDraw: true }))
  const drawnTitle = drawn.locator('p.text-title-m')
  const firstTitle = await drawnTitle.innerText()
  await drawn.getByRole('link', { name: 'Outro' }).click()
  await expect(page).toHaveURL(/surpresa=tt\d+/u)
  await expect(drawnTitle).not.toHaveText(firstTitle)
  expect(await page.evaluate(() => 'beforeTheDraw' in window)).toBe(true)
  const title = await drawn.locator('p.text-title-m').textContent()
  await snap(page, info, 'sessao-surpresa')

  // The X is Deixa pra lá (#1457); the next draw opens the sheet again.
  await drawn.getByRole('button', { name: 'Fechar' }).click()
  await expect(drawn).toHaveCount(0)
  await (
    await openSessionMenu(page)
  )
    .getByRole('link', { name: 'Surpreenda-me' })
    .click()
  await expect(drawn).toBeVisible()
  // The draw is seeded, never by the clock: the same film again.
  await expect(drawnTitle).toHaveText(firstTitle)
  await drawn.getByRole('link', { name: 'Outro' }).click()
  await expect(drawnTitle).not.toHaveText(firstTitle)

  await drawn.getByRole('button', { name: 'Hoje é este' }).click()
  // The block itself, not another copy of the title on the page.
  const tonight = page.getByRole('region', { name: 'Hoje é este', exact: true })
  await expect(tonight).toBeVisible()
  await expect(tonight).toContainText(title!)
  // Confirmed, the ⋯ draws no more.
  await expect(
    (await openSessionMenu(page)).getByRole('link', { name: 'Surpreenda-me' }),
  ).toHaveCount(0)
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
    await castYes(session, who, [second])
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  // The Link before the match: a confirmed Cartaz has no Chamar (#1037).
  const href = await sessionLinkFor(page, person)
  await castYes(session, person, [first, second])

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

  await openSessionMenu(page)
  await page.getByRole('button', { name: 'Desfazer a escolha de hoje' }).click()
  await expect(page).toHaveURL(/[?&]feito=reaberta(&|$)/u)
  const card = page.getByRole('region', { name: 'Todos toparam: hoje é este?' })
  await expect(card).toContainText(title)
  const banner = card.getByRole('form', { name: 'Todos toparam: hoje é este?' })
  await snap(page, info, 'sessao-todos-toparam')
  // Confirmar is the velvet; the head's Votar steps down (#2731).
  await expect(velvets(page)).toHaveText(['Confirmar'])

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

// The Dono's own Votar (#376): from her Cartaz, the same-phone turns open
// (#1530), her turn first; her Votos go as hers, by the login, and leaving
// keeps the turns as "Retomar votação". The Link's address alone does
// not vote as her.
test('the Dono votes from her Cartaz on the same phone, and the Cartaz follows', async ({
  page,
  browser,
}, info) => {
  // A Dono of this test alone, as in `asSharedGuest`: a film that another test
  // says Bruno saw leaves his Session as her no redoes it (#4241).
  const dona = await ownOwner('Dona')
  const { person, name } = await guestOf(info, dona.person)
  const other = await ownPerson('Vizinha', dona.person)
  const opened = await engineRun((engine) =>
    engine.run(
      recommendSession({
        attendees: [dona.person, person, other.person],
        count: 3,
      }),
      { owner: dona.person },
    ),
  )
  const [first, second, third] = opened.films.map((film) => film.title)
  await loginAs(page, dona.email)
  const cartaz = `/sessoes/${opened.session.id}`
  await page.goto(cartaz)
  const vote = page.getByRole('link', { name: 'Votar', exact: true })
  await snap(page, info, 'sessao-cartaz-votar')
  const href = new URL((await vote.getAttribute('href')) ?? '', page.url())
  const swipe = phoneSwipe(page)
  await reactHydrated(vote)
  await vote.click()
  await expect(swipe).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${cartaz}$`, 'u'))
  await swipe.getByRole('button', { name: 'Votar por link' }).click()
  await pastTutorial(page)
  await expect(swipe.getByRole('heading', { name: first })).toBeVisible()
  for (const name of ['Topo', 'Quero'])
    await expect(swipe.getByRole('button', { name, exact: true })).toHaveCSS(
      'touch-action',
      'auto',
    )
  await swipe.getByRole('button', { name: 'Topo', exact: true }).click()
  await expect(swipe.getByRole('heading', { name: second })).toBeVisible()
  await swipe.getByRole('button', { name: 'Não', exact: true }).click()
  await expect(swipe.getByRole('heading', { name: third })).toBeVisible()
  await swipe.getByRole('button', { name: 'Topo', exact: true }).click()
  // Her turn went: the phone passes to the next Presente.
  await expect(
    page.getByRole('heading', { name: `Passe o celular para ${name}` }),
  ).toBeVisible()
  await snap(page, info, 'sessao-dono-passa-o-celular')

  // Her no is a Trocar from her, through the same path as a guest's.
  await page.reload()
  await expect(swipe).toHaveCount(0)
  await expectSwapped(page, [first, second, third])
  // The turns wait: the head's Votar is Retomar votação (#1530).
  await expect(
    page.getByRole('link', { name: 'Votar', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'Retomar votação' }),
  ).toBeVisible()
  await snap(page, info, 'sessao-cartaz-depois-do-voto-do-dono')

  // The same address, logged out: no swipe as her, only the names.
  await asParticipant(browser, href.href, async (participant) => {
    await expect(
      participant.getByRole('heading', { name: 'Quem é você?' }),
    ).toBeVisible()
    await expect(
      participant.getByRole('link', { name: dona.name }),
    ).toHaveCount(0)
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
  const ask = page.getByRole('button', { name: 'Excluir', exact: true })
  await ask.click()
  const dialog = page.getByRole('dialog', { name: 'Excluir Sessão?' })
  await expect(dialog).toBeVisible()
  // A press outside cancels and deletes nothing (#2907).
  await page.mouse.click(5, 5)
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${session.id}$`))
  if (!(await ask.isVisible())) await openMenu(page)
  await ask.click()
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

/** The edit form of Session `id`, by its address, on the page and answering. */
async function editForm(page: Page, id: string) {
  await page.goto(`/sessoes/${id}/pedido`)
  const form = page.getByRole('form', { name: 'Editar o pedido da Sessão' })
  await reactHydrated(form)
  return form
}

/** The Session redone by an edit. */
const redone = (id: string) =>
  new RegExp(`/sessoes/${id}\\?feito=regerada(&nota=[^&]+)?(&desde=\\d+)?$`)

/** What the current version of Session `id` asks, but the size, which is
 * how many films came. */
async function requestAsked(id: string) {
  const { count: _count, ...asked } = await engineRun((engine) =>
    engine.run(sessionRequestEditDraft(id)),
  )
  return asked
}

test('Editar o pedido saved with no change keeps every value (#2980)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  // No film passes all of this, and an open Session with no film is redone
  // by the next request of the same group (#547): a group of this test alone.
  const { person } = await ownPerson('Lia')
  const id = await openIdAsBruno({
    attendees: ['bruno', person],
    count: 3,
    request: 'tudo de uma vez',
    moods: ['leve'],
    onlyMoods: ['leve'],
    noMoods: ['tenso'],
    similar: ['tt9000101'],
    withPeople: ['Q9000001'],
    maxDuration: 155,
    minDuration: 30,
    child: 12,
    since: 1950,
    until: 2025,
    triggers: ['morte de animal'],
    unseen: false,
    noSlow: true,
    noSad: true,
    minRating: 7,
    minVotes: 1500,
    seriesOrder: 'all',
    onlyOurs: { services: [8, 119] },
    panel: { era: 2, popularity: 4 },
    filters: {
      include: { genres: ['Comedy'], services: [8] },
      exclude: { genres: ['Horror'], decades: [1960] },
      offerTypes: ['subscription', 'rent'],
      maxAgeRating: '14',
    },
  })
  const before = await requestAsked(id)
  expect(before).toMatchObject({
    minRating: 7,
    onlyOurs: { services: [8, 119] },
  })
  await loginAsBruno(page)
  const form = await editForm(page, id)
  await expect(form.getByText('Nada mudou ainda.')).toBeVisible()
  await snap(page, info, 'sessao-editar-pedido-cheio')
  await form.getByRole('button', { name: 'Salvar e refazer' }).click()
  await expect(page).toHaveURL(redone(id))
  expect(await requestAsked(id)).toEqual(before)
})

test("Editar o pedido saves Só o que temos asked with the Casa's Coleção and no service (#2980)", async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  // Her Session has no film, and the next request of the same group would
  // redo it (#547): a Dono of this test alone.
  const { person: owner, email } = await ownOwner('Gil')
  const { household: casa } = await engineRun((engine) =>
    engine.run(createHousehold({ name: 'Casa dos discos', members: [] }), {
      owner,
    }),
  )
  await engineRun((engine) =>
    engine.run(
      addToCollection({
        household: casa,
        film: 'tt9000101',
        format: 'disc',
      }),
      { owner },
    ),
  )
  const { session } = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: [owner], household: casa, onlyOurs: {} }),
      { owner },
    ),
  )
  const { id } = session
  const before = await requestAsked(id)
  expect(before.onlyOurs).toEqual({ services: [], household: casa })
  await loginAs(page, email)
  const form = await editForm(page, id)
  await toStep(page, 'onde')
  await expect(
    form.getByText('Só entra o que está na Coleção da Casa.', { exact: false }),
  ).toBeVisible()
  await snap(page, info, 'sessao-editar-pedido-colecao')
  await toStep(page, 'resumo')
  await form.getByRole('button', { name: 'Salvar e refazer' }).click()
  await expect(page).toHaveURL(redone(id))
  expect(await requestAsked(id)).toEqual(before)
})

test('Editar o pedido opens a refusal on its field, and changes the time in three taps from the Sessão (#2980)', async ({
  page,
}, info) => {
  const id = await openIdAsBruno({
    attendees: ['bruno', info.project.name === 'desktop' ? 'iara' : 'quim'],
    count: 3,
    maxDuration: 150,
  })
  const before = await requestAsked(id)
  await loginAsBruno(page)
  const form = await editForm(page, id)
  const save = form.getByRole('button', { name: 'Salvar e refazer' })
  const era = await toStep(page, 'origem')
  const since = era.getByLabel('Lançado desde', { exact: false })
  const until = era.getByLabel('Lançado até', { exact: false })
  await since.fill('1999')
  await until.fill('1990')
  await toStep(page, 'resumo')
  await expect(era).toBeHidden()
  await save.click()
  await expect(era.getByRole('alert')).toContainText('anos de quatro dígitos')
  await expect(since).toBeFocused()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}/pedido$`))
  await snap(page, info, 'sessao-editar-pedido-recusa')

  // Three taps from the Sessão: Editar pedido, the time, Salvar.
  await page.goto(`/sessoes/${id}`)
  await page.getByRole('link', { name: 'Editar pedido' }).click()
  await reactHydrated(form)
  await form.getByRole('button', { name: '2h', exact: true }).click()
  await expect(form.getByText('Entra: até 2h. Sai: até 2h30.')).toBeVisible()
  await save.click()
  await expect(page).toHaveURL(redone(id))
  expect(await requestAsked(id)).toEqual({ ...before, maxDuration: 120 })
})

test('Editar o pedido counts the films that pass, fewer with a genre (#1640)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const id = await openIdAsBruno({ attendees: ['bruno'], count: 3 })
  await loginAsBruno(page)
  await editForm(page, id)
  const genero = await toStep(page, 'genero')
  const line = page.getByText(/^(\d[\d.]* filmes? passam?|Nenhum filme passa)/)
  const counted = async () => {
    const said = (await line.textContent()) ?? ''
    return Number(/^[\d.]+/.exec(said)?.[0].replaceAll('.', '') ?? 0)
  }
  await expect(line).toBeVisible()
  const before = await counted()
  expect(before).toBeGreaterThan(0)

  await genero.getByRole('button', { name: /^Drama/ }).click()

  await expect.poll(counted).toBeLessThan(before)
})

test('the Dono edits the request from the Session page and the Session is redone', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const asked = { attendees: ['bruno', 'iara'], count: 3, maxDuration: 150 }
  const id = await openIdAsBruno({ ...asked, request: 'algo bom' })
  await loginAsBruno(page)
  const form = await editForm(page, id)
  const words = (await toStep(page, 'frase')).getByRole('textbox', {
    name: /^O pedido/u,
  })
  await expect(words).toHaveValue('algo bom')
  await words.fill('algo curto')
  // 2h30 is a chip of the Tempo: "outra" opens the minutes (#1157).
  await maxDuration(page, '120')
  // The kind is the Session's, without a choice (#933).
  await expect(form.getByText('para trocar, abra outra Sessão')).toBeVisible()
  await snap(page, info, 'sessao-editar-pedido')
  await (
    await toStep(page, 'ajuste')
  )
    .getByRole('slider', { name: 'Conhecido ou Desconhecido' })
    .fill('4')
  await snap(page, info, 'sessao-editar-pedido-painel')
  await (
    await toStep(page, 'limites')
  )
    .getByRole('checkbox', { name: 'Nada lento' })
    .check()
  // A page has Salvar at its foot too (#3191).
  await (
    await toStep(page, 'limites')
  )
    .getByRole('button', { name: 'Salvar e refazer' })
    .click()

  await expect(page).toHaveURL(redone(id))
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
  // A Casa is a shortcut: it fills the steps and stays on Quem (#1504), in
  // the browser (#1578), the address kept.
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(pill).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  await expect(who.getByRole('checkbox', { name: 'Iara' })).toBeChecked()
  // Teo is in no Casa of hers: he comes through the combobox, by name.
  await expect(who.getByRole('checkbox', { name: 'Teo' })).toHaveCount(0)
  const field = await otherField(page)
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
  await (await sentence(page)).fill('algo leve')
  await toStep(page, 'resumo')
  // The choice comes once she presses Recomendar (#933), not before.
  await expect(
    page.getByText(/^Você já abriu a Sessão de hoje com/),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Recomendar', exact: true }).click()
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
  await expect(
    (await toStep(page, 'frase')).getByRole('textbox', { name: /^O pedido/u }),
  ).toHaveValue('algo leve')
  await expect(
    (await toStep(page, 'quem')).getByRole('checkbox', { name: 'Teo' }),
  ).toBeChecked()
  await form.getByRole('button', { name: 'Salvar e refazer' }).click()

  await expect(page).toHaveURL(redone(id))
  expect(await sessionFile(id)).toMatchObject({
    version: (before?.version ?? 0) + 1,
    request: 'algo leve',
    attendees: expect.arrayContaining([dono, 'iara', 'teo']),
  })
})

test('the question about today’s Session stays when the page reads again under it (#3381)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const { person: dono, email } = await ownOwner('Dirce')
  const casa = ownName('Casa')
  await engineRun((engine) =>
    engine.run(recommendSession({ attendees: [dono, 'iara'], count: 3 }), {
      owner: dono,
    }),
  )
  await loginAs(page, email)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  await callPresente(page, 'Iara')
  const ajuste = await toStep(page, 'ajuste')
  // Recomendar on this page closes it, a step back in the history, and the
  // router reads the options again. That answer waits for the question.
  const reading = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'GET') await reading.promise
    await route.continue()
  })
  await ajuste.getByRole('button', { name: 'Recomendar', exact: true }).click()
  const another = page.getByRole('button', { name: 'Abrir outra' })
  await expect(another).toBeVisible()

  // Meanwhile her last open Session of today becomes one with nobody of
  // these Presentes, and a Casa of hers says when the answer is in.
  await engineRun((engine) =>
    engine.run(recommendSession({ attendees: [dono], count: 3 }), {
      owner: dono,
    }),
  )
  await engineRun((engine) =>
    engine.run(createHousehold({ name: casa, members: ['iara'] }), {
      owner: dono,
    }),
  )
  reading.resolve()
  await expect(page.locator('form').getByText(casa)).toBeVisible()

  await expect(
    page.getByText(/^Você já abriu a Sessão de hoje com Iara/),
  ).toBeVisible()
  await another.click()
  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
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
  await page.getByRole('button', { name: 'Recomendar', exact: true }).click()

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

test('someone else, a Clima and a time go to Recomendar with no page change (#2956)', async ({
  page,
}, info) => {
  // A Dono of this run alone: nobody opened a Session of today with hers.
  const { person: dono, email } = await ownOwner('Dora')
  await loginAs(page, email)
  // The Dono is on from the first paint: nothing there asks who comes.
  const served = await page.goto('/sessoes/nova')
  expect(await served?.text()).not.toContain('Marque quem vai assistir')
  await newSessionReady(page)
  const pages = new Set([page.url()])
  page.on('framenavigated', (frame) => pages.add(frame.url()))
  await callPresente(page, 'Iara')
  await checkMood(page, 'leve')
  await page.getByRole('button', { name: '2h', exact: true }).click()
  await snap(page, info, 'pedir-filme-preenchido')
  expect([...pages]).toEqual([page.url()])
  await ask(page)
  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
  expect(await sessionFile(openedId(page))).toMatchObject({
    attendees: [dono, 'iara'],
    moods: ['leve'],
    constraints: ['até 2h'],
  })
})

test('a refusal opens the page of its field (#2956, #3191)', async ({
  page,
}, info) => {
  // Refused, so no Session is opened: both projects run it.
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await newSessionReady(page)
  const era = await toStep(page, 'origem')
  await page.getByLabel('Lançado desde', { exact: false }).fill('1999')
  await page.getByLabel('Lançado até', { exact: false }).fill('1990')
  // Closed again: the refusal opens it.
  await toStep(page, 'resumo')
  await expect(era).toBeHidden()
  await page.getByRole('button', { name: 'Recomendar', exact: true }).click()
  await expect(era.getByRole('alert')).toContainText('anos de quatro dígitos')
  await expect(page.getByLabel('Lançado desde', { exact: false })).toBeFocused()
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  await snap(page, info, 'pedir-filme-recusa')
})

async function nativeGuest(page: Page, data: object) {
  const origin = new URL(page.url()).origin
  const response = await page.request.post(origin + '/api/tv/convite', {
    headers: { origin },
    data,
  })
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toContain('no-store')
  const result = (await response.json()) as {
    view?: Invitation
    expired?: boolean
    error?: string
  }
  expect(JSON.stringify(result)).not.toMatch(
    /keepRating|predicted|utility|@example.org|evidence|namedVotes/,
  )
  return result
}

async function verifyGuestScope(
  page: Page,
  participant: Page,
  id: string,
  person: string,
  name: string,
) {
  const code = await engineRun((engine) => engine.run(sessionJoinCode(id)))
  const pick = (await nativeGuest(participant, { code })).view!
  expect(pick.names).toContainEqual({ person, name })
  expect(pick.films).toEqual([])
  const href = new URL(participant.url())
  const path = href.pathname + href.search
  expect(
    (await nativeGuest(page, { path: pick.path + '&presente=bruno' })).expired,
  ).toBe(true)
  expect(
    (
      await nativeGuest(participant, {
        path: path.replace(id, 'outra-sessao'),
      })
    ).expired,
  ).toBe(true)
  return { path, href }
}
async function guestRound(page: Page, path: string) {
  const read = async (data: object) => nativeGuest(page, { path, ...data })
  const deck = (await read({})).view!
  expect(deck.step).toBe('/votar')
  expect(deck.films.length).toBeGreaterThan(0)
  const version = deck.version
  const send = (answers: object[]) => read({ action: 'vote', answers, version })
  const answers = deck.films.map(({ id }, index) => ({
    film: id,
    vote: index ? 'willing' : 'want',
  }))
  expect(
    (await send([{ ...answers[0], vote: 'seen' }, ...answers.slice(1)])).error,
  ).toBeTruthy()
  expect((await read({})).view?.films).toEqual(deck.films)
  const saved = await send(answers)
  expect(saved.view?.step).toBe('')
  expect(saved.view?.films[0]?.mine).toBe('yes')
  return saved.view!.path
}

async function personalLink(page: Page, name: string) {
  await page.getByRole('button', { name: 'Copiar link de ' + name }).click()
  await expect(
    page.getByText('Copiado. Agora mande para ' + name + '.'),
  ).toBeVisible()
  const url = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  return url.pathname + url.search
}

async function reopenReactions(
  participant: Page,
  info: TestInfo,
  origin: string,
  a: string,
  b: string,
) {
  await participant.goto(origin + a)
  await expect(participant.getByRole('status')).toHaveText(
    'Anotado: 4 de 5 estrelas',
  )
  await snap(participant, info, 'guest-response')
  await participant.goto(origin + b)
  await snap(participant, info, 'guest-tell')
  await participant
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(participant.getByRole('status')).toHaveText(
    'Anotado: 3,5 de 5 estrelas',
  )
  // Nobody says there who holds the link, a child or not (#2931).
  expect((await nativeGuest(participant, { path: b })).view).toMatchObject({
    rating: 7,
    child: true,
  })
  expect((await nativeGuest(participant, { path: a })).view?.rating).toBe(8)
}

test('two guests reopen Como foi across clients without borrowing a Link identity (#2361)', async ({
  page,
  browser,
}, info) => {
  const first = await guestOf(info)
  const second = await ownPerson('Colega')
  const id = (
    await openAsBruno({
      attendees: ['dono', first.person, second.person],
      count: 3,
    })
  ).session.id
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await loginAsBruno(page)
  await page.goto('/sessoes/' + id)
  const href = await sessionLinkFor(page, first.person)
  await asParticipant(browser, href, async (participant) => {
    const url = new URL(href)
    const general = url.pathname + url.search
    const film = (await nativeGuest(participant, { path: general })).view!
      .films[0]!.id
    const submit = (path: string, extra: object = {}) =>
      nativeGuest(participant, {
        path,
        action: 'tell',
        film,
        rating: 8,
        ...extra,
      })
    await engineRun((engine) =>
      engine.run(chooseFilm({ session: id, film }), { owner: 'bruno' }),
    )
    await participant.reload()
    await expect(participant.getByText(/abra seu link pessoal/)).toBeVisible()
    expect((await submit(general)).error).toBeTruthy()
    await page.goto('/sessoes/' + id + '/contar')
    const a = await personalLink(page, first.name)
    const b = await personalLink(page, second.name)
    expect(
      (
        await submit(
          a.replace('/' + first.person + '?', '/' + second.person + '?'),
        )
      ).expired,
    ).toBe(true)
    expect((await submit(a, { person: second.person })).error).toBeTruthy()
    expect((await submit(a, { film: 'tt0000000' })).error).toBeTruthy()
    expect((await submit(a)).view?.rating).toBe(8)
    expect((await submit(a)).view?.rating).toBe(8)
    expect((await nativeGuest(participant, { path: general })).expired).toBe(
      true,
    )
    await reopenReactions(participant, info, url.origin, a, b)
    const told = await engineRun((engine) => engine.run(recordedFeedback(id)))
    expect(told?.reactions).toEqual([
      expect.objectContaining({ person: first.person, rating: 8 }),
      expect.objectContaining({ person: second.person, rating: 7 }),
    ])
  })
})

test('on an Android phone, "Abrir no app" comes without moving the names a guest taps (#2741)', async ({
  page,
  browser,
}, info) => {
  const { person, name } = await guestOf(info)
  const { session } = await openAsBruno({
    attendees: ['dono', person],
    count: 3,
  })
  await loginAsBruno(page)
  await page.goto('/sessoes/' + session.id)
  const link = await sessionLinkOn(page)
  const guest = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile',
    viewport: { width: 390, height: 844 },
  })
  try {
    const participant = await guest.newPage()
    // The page as the server sent it, until its scripts are let through.
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await participant.route('**/assets/*.js', async (route) => {
      await held
      await route.continue()
    })
    await participant.goto(link, { waitUntil: 'commit' })
    const own = participant.getByRole('link', { name, exact: true })
    const app = participant.getByRole('link', { name: 'Abrir no app' })
    await expect(own).toBeVisible()
    await participant.evaluate(() => document.fonts.ready.then(() => null))
    await expect(app).toHaveCount(0)
    const before = await own.boundingBox()
    release()
    await expect(app).toBeVisible()
    expect(await own.boundingBox()).toEqual(before)
    await snap(participant, info, 'guest-picker-android')
  } finally {
    await guest.close()
  }
})

test('a guest resumes a Link on another client and cannot cross sessions (#2360)', async ({
  page,
  browser,
}, info) => {
  const { person, name } = await guestOf(info)
  const id = (await openAsBruno({ attendees: ['dono', person], count: 3 }))
    .session.id
  await loginAsBruno(page)
  await page.goto('/sessoes/' + id)
  const link = await sessionLinkOn(page)
  const guest = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile',
    viewport: { width: 390, height: 844 },
  })
  try {
    const participant = await guest.newPage()
    await participant.goto(link)
    await expect(
      participant.getByRole('heading', { name: 'Quem é você?' }),
    ).toBeVisible()
    await snap(participant, info, 'guest-picker')
    await participant.getByRole('link', { name, exact: true }).click()
    await expect(
      participant.getByRole('list', { name: 'Títulos da Sessão' }),
    ).toBeVisible()
    await snap(participant, info, 'guest-list')
    const { path, href } = await verifyGuestScope(
      page,
      participant,
      id,
      person,
      name,
    )
    href.pathname = '/participar/votar'
    await participant.goto(href.href)
    const handoff = participant.getByRole('link', { name: 'Abrir no app' })
    await expect(handoff).toHaveAttribute(
      'href',
      /^intent:\/\/participar\/votar\?/,
    )
    const sent = await handoff.getAttribute('href')
    const returned = await guestRound(
      participant,
      sent!.split('#')[0]!.slice('intent:/'.length),
    )
    await participant.goto(new URL(returned, link).href)
    await expect(
      participant.getByRole('heading', { name: 'Votos enviados' }),
    ).toBeVisible()
    await engineRun((engine) =>
      engine.run(recordFeedback({ session: id, film: null }), {
        owner: 'bruno',
      }),
    )
    expect((await nativeGuest(participant, { path })).expired).toBe(true)
    await participant.reload()
    await expect(
      participant.getByRole('link', { name: 'Sair do convite' }),
    ).toBeVisible()
  } finally {
    await guest.close()
  }
})

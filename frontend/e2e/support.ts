// What the e2e files share: `test`, on the file's own app server
// (`server-test.ts`), logging in as one of the fixture's Donos, a
// screenshot per screen, the regions and the notice of a page, and the
// engine over the file's fixture copy (`servers.ts`), to check what the app
// wrote or to prepare what a screen needs.

import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  PLAYBACK_TERMS,
  history,
  makeEngine,
  personCreate,
  personSeen,
  signIn,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import { type Locator, type Page, type TestInfo } from '@playwright/test'
import { expect, test } from './server-test'
import { serverOf } from './servers'

export { expect, test }

/** The fixture copy of the running test's file: its `config/`, `data/`
 * and database. */
export const engineRoot = (): string => serverOf(test.info().file).engine

/** How long a write waits for the server's lock, as the engine's own. */
const BUSY_TIMEOUT_MS = 5000

/** The server's users.sqlite, which it writes to while the test does (#2661):
 * without the timeout, the test's write fails with `database is locked`. */
const openUsersDb = () =>
  new DatabaseSync(join(engineRoot(), 'filmes-users.sqlite'), {
    timeout: BUSY_TIMEOUT_MS,
  })

/** The Casa let play (#2610), as an admin does on Operações: a new Casa
 * starts without playback. The server's users.sqlite, the git store's. */
export function letPlay(household: string) {
  const db = openUsersDb()
  try {
    db.prepare('INSERT OR IGNORE INTO household_playback VALUES (?, ?)').run(
      household,
      '2026-11-20',
    )
  } finally {
    db.close()
  }
}

/** Runs `task` on an engine over the file's fixture copy and gives its output; an
 * engine error fails the test. `vars` add to the engine's variables. */
export async function engineRun<A>(
  task: (engine: Engine) => Promise<Outcome<A>>,
  vars: Readonly<Record<string, string>> = {},
): Promise<A> {
  const root = engineRoot()
  const engine = makeEngine({
    FILMES_CONFIG: `${root}/config`,
    FILMES_DADOS: `${root}/data`,
    FILMES_BANCO: `${root}/filmes.sqlite`,
    FILMES_HOJE: '2026-11-20',
    ...vars,
  })
  try {
    const outcome = await task(engine)
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome.output))
    return outcome.output
  } finally {
    await engine.dispose()
  }
}

/** A watch of hers with the film page's Nota (#1742), once: a retry finds
 * her Histórico already holding the film and writes nothing. In place of
 * a Diário entry (#1744). */
export async function writeWatch(
  slug: string,
  watch: {
    film: string
    watched?: string
    rating?: number
    text?: string
    private?: boolean
  },
) {
  const read = await engineRun((engine) =>
    engine.run(history({ person: slug, viewer: slug, limit: 100 })),
  )
  if (read.items.some((item) => item.film === watch.film)) return
  await engineRun((engine) =>
    engine.run(
      personSeen({
        person: slug,
        film: watch.film,
        source: 'página do filme',
        watched: watch.watched ?? 'today',
        ...(watch.rating !== undefined && { rating: `${watch.rating}/10` }),
        ...(watch.text !== undefined && { text: watch.text }),
        ...(watch.private !== undefined && { private: watch.private }),
      }),
      { owner: slug },
    ),
  )
}

/** A Pessoa of one test alone: the file's other tests and its other
 * project read the fixture's Pessoas on the same copy, and an import or a
 * Já vi changes their Declarados and Notas. On a retry she is already
 * there. The Dono `by` (Bruno unless said) creates her, as on the app's
 * Pessoas: her Conta keeps her (#516), or, before her first login, the
 * login keeps every Pessoa there is. */
export async function addPerson(name: string, by = 'bruno') {
  // The Dono's Conta first: created while another worker's test logs her
  // in for the first time, the Pessoa could miss both the login's sweep
  // and her Conta's keeping, and then she would not see her.
  const email = `${by}@example.org`
  await engineRun((engine) =>
    engine.run(signIn({ sub: email, email, name: null })),
  )
  await engineRun((engine) =>
    engine.run(personCreate({ name }), { owner: by }),
  ).catch((error: Error) => {
    if (!error.message.includes('person_exists')) throw error
  })
}

/** `base` and a word of this run of the test alone: its title, project,
 * repeat and retry. Two runs of one test at once (`--repeat-each`), or a
 * retry after a first attempt that wrote, never share what it names. */
export function ownName(base: string): string {
  const { titlePath, project, repeatEachIndex, retry } = test.info()
  const hash = createHash('sha1')
    .update([...titlePath, project.name, repeatEachIndex, retry].join('\0'))
    .digest()
  const letters = [...hash.subarray(0, 6)]
    .map((byte) => String.fromCodePoint(97 + (byte % 26)))
    .join('')
  return `${base} ${letters[0]!.toUpperCase()}${letters.slice(1)}`
}

const ownPeople = new Map<string, { person: string; name: string }>()

/** A Pessoa of this run of the test alone (`ownName`), created by the Dono
 * the first time it is asked for: a guest's Votos, Já vi and Trocados, or
 * a Session the engine reuses for the same Presentes (#547), never reach
 * another test (#1054). Gives her slug and name. */
export async function ownPerson(
  base: string,
  owner = 'bruno',
): Promise<{ person: string; name: string }> {
  const name = ownName(base)
  const known = ownPeople.get(name)
  if (known) return known
  const { person } = await engineRun((engine) =>
    engine.run(personCreate({ name }), { owner }),
  )
  const own = { person, name }
  ownPeople.set(name, own)
  return own
}

/** A Dono of this run of the test alone (`ownName`), who logs in with
 * the e-mail it gives: Bruno's and Vera's Sessions, avisos and Programas
 * are every other test's too (#1054). */
export async function ownOwner(
  base: string,
): Promise<{ person: string; name: string; email: string }> {
  const name = ownName(base)
  const email = `${name.toLowerCase().replace(' ', '.')}@example.org`
  const { person } = await engineRun((engine) =>
    engine.run(personCreate({ name, owner: true, email })),
  )
  return { person, name, email }
}

/** A Dono of one test alone, who logs in with `email`; on a retry she is
 * already there. */
export async function addOwner(name: string, email: string) {
  await engineRun((engine) =>
    engine.run(personCreate({ name, owner: true, email })),
  ).catch((error: Error) => {
    if (!/taken|exists/.test(error.message)) throw error
  })
}

/** Through the stand-in Google as the Dono with `email`, to the home. The
 * fixture has two: Bruno (`bruno@example.org`), whom `operations.e2e.ts`
 * makes admin on its own copy, and Vera (`vera@example.org`), who is not. */
export async function loginAs(page: Page, email: string) {
  await page.goto('/entrar')
  await googleLogin(page, email)
  await expect(page).toHaveURL(/\/$/)
}

/** From `/entrar`, the stand-in Google as `email`, past the sign-up step. */
export async function googleLogin(page: Page, email: string) {
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
}

/** Past the sign-up step (#2534) after the stand-in Google: on her first
 * login on this copy the app asks it, every box is ticked and the Perfil
 * is public (#2535), as the Perfis of the fixture are; after it, the login
 * goes on to the page it was going to. */
export async function pastSignUpStep(page: Page) {
  const { origin } = serverOf(test.info().file)
  await page.waitForURL(
    (url) => url.origin === origin && !url.pathname.startsWith('/auth/'),
  )
  if (new URL(page.url()).pathname !== '/aceite') return
  await reactHydrated(page.getByRole('button', { name: 'Continuar' }))
  await page.getByRole('checkbox', { name: 'Tenho 18 anos ou mais.' }).check()
  await page
    .getByRole('checkbox', { name: /Li e aceito os Termos de Uso/u })
    .check()
  await page.getByRole('radio', { name: /^Perfil público/u }).check()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL((url) => url.pathname !== '/aceite')
  playbackTermsOf(null, PLAYBACK_TERMS.version)
}

/** The Conta of `person` (every Conta of the file's copy, with null) has
 * accepted the Termos de reprodução of `version`, or none (#2611): the
 * sign-up step accepts them for every Conta, so the fixture's play as before
 * unless a test asks for the terms. */
export function playbackTermsOf(person: string | null, version: number | null) {
  const db = openUsersDb()
  try {
    db.prepare(
      `UPDATE accounts SET playback_terms_version = ?1,
         playback_terms_on = CASE WHEN ?1 IS NULL THEN NULL ELSE '2026-11-20' END
       WHERE ?2 IS NULL OR person = ?2`,
    ).run(version, person)
  } finally {
    db.close()
  }
}

/** A tab of the app shell (#987): Hoje, Explorar, Amigos or Você, at the
 * bottom on the phone and in the top bar from 900px. */
export const tab = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name, exact: true })

/** Opens Você, the tab with her name, Operações for an admin and Sair, and
 * gives its page. */
export async function youTab(page: Page): Promise<Locator> {
  await tab(page, 'Você').click()
  await expect(page).toHaveURL(/\/voce$/u)
  return page.locator('body')
}

/** Who is logged in: Você's landing is titled with her name. */
export async function expectSignedInAs(page: Page, name: string) {
  const you = await youTab(page)
  await expect(you.getByRole('heading', { level: 1, name })).toBeVisible()
}

/** A row of a tab's landing (`ds/link-list.tsx`), by the screen's name:
 * the row's name is the screen's, then its line. */
export const landingLink = (page: Page, name: string) =>
  page.getByRole('link', { name: new RegExp(`^${name}(\\s|$)`, 'u') })

/** Amigos' rows, behind the ⋯ beside its title (#2972). */
const FRIENDS_ROWS = new Set([
  'Quem você segue',
  'Quem segue você',
  'Pessoas',
  'Bloqueados',
])

/** Você's rows inside Ajustes (#2972). */
const SETTINGS_ROWS = new Set([
  'Reprodução',
  'Avisos',
  'Conta',
  'Dados',
  'Operações',
])

/** Opens the ⋯ of Amigos. */
export async function openFriendsMenu(page: Page) {
  const more = page.getByRole('button', { name: 'Mais em Amigos' })
  await reactHydrated(more)
  await more.click()
}

/** A screen through its tab (#987): the tab, then the row of its landing
 * (Hoje's rows are at the end of the home; the follows, Pessoas and
 * Bloqueados behind Amigos' ⋯, the settings in Você's Ajustes). */
export async function openVia(page: Page, tabName: string, row: string) {
  await tab(page, tabName).click()
  if (tabName === 'Amigos' && FRIENDS_ROWS.has(row)) await openFriendsMenu(page)
  if (tabName === 'Você' && SETTINGS_ROWS.has(row))
    await landingLink(page, 'Ajustes').click()
  await landingLink(page, row).click()
}

/** Edits a file of the copy in one step. The workers of a spec share it and
 * edit it at once: `writeFileSync` empties the file first, and a worker that
 * read it then would write the empty text back for good. */
function editShared(file: string, edit: (text: string) => string) {
  const text = readFileSync(file, 'utf8')
  const edited = edit(text)
  if (edited === text) return
  const beside = `${file}.${process.pid}`
  writeFileSync(beside, edited)
  renameSync(beside, file)
}

/** Makes Bruno admin on the copy (`operations.e2e.ts`, `owners.e2e.ts`):
 * the other files do not mind. */
export function makeBrunoAdmin() {
  editShared(join(engineRoot(), 'data/people/bruno.md'), (text) =>
    /^admin: true$/m.test(text)
      ? text
      : text.replace(/^---\n/, '---\nadmin: true\n'),
  )
}

/** Lets a Conta keep `open` Sessions open on the copy, for a file whose
 * tests open more of them as Bruno than `[quotas] open_sessions` and leave
 * them open. The engine's tests check the quota itself. */
export function roomForOpenSessions(open: number) {
  editShared(join(engineRoot(), 'config/limits.toml'), (text) =>
    text.replace(/^open_sessions = \d+$/m, `open_sessions = ${open}`),
  )
}

// Hydration attaches props before the first client commit releases the
// form. Filling an inert number input can silently lose the first edit.
export const reactHydrated = (target: Locator) =>
  expect
    .poll(() =>
      target.evaluate(
        (node) =>
          !node.closest('form[inert]') &&
          Object.keys(node).some((key) => key.startsWith('__reactProps$')),
      ),
    )
    .toBe(true)

/** Past the swipe's first-time tutorial (#1341): it covers the deck once
 * the page hydrates, for a Presente who never finished nor skipped it;
 * for one who did, "?" shows in its place. Taps Pular when it shows, and
 * says whether it did. */
export async function pastTutorial(page: Page): Promise<boolean> {
  // The starter grid keeps its own help button until the deck arrives.
  await expect(page.getByRole('heading', { name: 'Quem começa?' })).toBeHidden()
  const skip = page.getByRole('button', { name: 'Pular', exact: true })
  const help = page.getByRole('button', { name: 'Como votar', exact: true })
  await expect(skip.or(help)).toBeVisible()
  if (!(await skip.isVisible())) return false
  await skip.click()
  await expect(help).toBeVisible()
  return true
}

/** The screens of Editar o pedido, a step each (#1481, twelve since
 * #1531): the question that names it and its line in the summary. */
const STEPS = {
  quem: ['Quem vai assistir?', 'Quem'],
  tipo: ['Filme ou série?', 'Tipo'],
  clima: ['Qual o clima de hoje?', 'Clima'],
  parecido: ['Parecido com um filme ou com alguém?', 'Parecido'],
  tempo: ['Quanto tempo vocês têm?', 'Tempo'],
  onde: ['Onde vocês vão assistir?', 'Onde'],
  limites: ['Algum limite?', 'Limites'],
  genero: ['Gênero e época', 'Gênero'],
  origem: ['Origem e prêmios', 'Origem'],
  tags: ['Algum subgênero ou tag?', 'Tags'],
  painel: ['O Painel', 'Painel'],
  grupo: ['Como o grupo escolhe', 'Grupo'],
  resumo: ['Editar o pedido', ''],
} as const

export type NewSessionStep = keyof typeof STEPS

const stepScreen = (page: Page, step: NewSessionStep) =>
  page.getByRole('region', { name: STEPS[step][0], exact: true })

/** Pedir filme's groups of Mais ajustes (#2956), by the step each was. */
const MORE: Partial<Record<NewSessionStep, string>> = {
  parecido: 'Parecido com',
  onde: 'Onde assistir',
  limites: 'Limites',
  genero: 'Gênero e época',
  origem: 'Origem e prêmios',
  tags: 'Tags',
  painel: 'Painel',
  grupo: 'Como o grupo escolhe',
}

/** Opens a fold of the page once: its summary closes an open one. */
async function openFold(fold: Locator) {
  if ((await fold.getAttribute('open')) === null)
    await fold.locator('> summary').click()
}

/** What asks `step` on Pedir filme's one screen (#2956): its question, or
 * its group with Mais ajustes open over it. */
async function askPlace(page: Page, step: NewSessionStep) {
  const form = page.getByRole('form', { name: 'Pedir filme' })
  await reactHydrated(form)
  const more = MORE[step]
  if (more === undefined)
    return step === 'tipo' || step === 'resumo' ? form : stepScreen(page, step)
  await openFold(page.locator('#mais-ajustes'))
  const group = page.getByRole('region', { name: more, exact: true })
  await openFold(group.locator('> details'))
  return group
}

/** The sentence of Pedir filme, its fold open over the Programas too. */
export async function sentence(page: Page) {
  const field = page.getByLabel('Em uma frase', { exact: false })
  await openFold(page.locator('details').filter({ has: field }))
  return field
}

/** Whether the page asks for a film: Pedir filme (#2956), or Editar o
 * pedido, a step a screen (#1481). */
export const onSteps = (page: Page) =>
  /^\/sessoes\/(nova|[^/]+\/pedido)$/u.test(new URL(page.url()).pathname)

/** Shows what asks `step`: its place on Pedir filme's one screen (#2956), or
 * its screen of Editar o pedido, keeping what the form holds: Continuar up
 * to the summary, then the step's line in it. Each of those moves changes
 * the address (`?passo=`), which also says the page hydrated. */
export async function toStep(page: Page, step: NewSessionStep) {
  if (new URL(page.url()).pathname === '/sessoes/nova')
    return askPlace(page, step)
  const screen = stepScreen(page, step)
  if (await screen.isVisible()) return screen
  const summary = stepScreen(page, 'resumo')
  const next = page
    .locator('[data-action-bar]')
    .getByRole('button', { name: /^(Ajustar pedido|Continuar|Ver o resumo)$/u })
  for (let moves = 0; moves <= 12 && !(await summary.isVisible()); moves++) {
    const before = page.url()
    await expect(async () => {
      // A previous click can finish between retries. On the summary
      // there is no next button and retrying would wait forever.
      if (page.url() !== before || (await summary.isVisible())) return
      await next.click({ timeout: 1000 })
      await expect(page).not.toHaveURL(before, { timeout: 1000 })
    }).toPass()
  }
  if (step !== 'resumo') {
    const line = summary.getByRole('button', {
      name: new RegExp(`^${STEPS[step][1]}: `, 'u'),
      includeHidden: true,
    })
    // A step left as "tanto faz" is in the fold under the ones set (#1593).
    if (!(await line.isVisible()))
      await summary.getByText(/^Mais \d+ sem escolha$/u).click()
    await line.click()
  }
  await expect(screen).toBeVisible()
  return screen
}

/** Marks `name` among the Presentes of Nova Sessão or of an edit: her
 * chip, or, when she is not one (#1156), her name in the combobox of
 * "Chamar mais alguém", which makes her a marked chip. */
export async function callPresente(page: Page, name: string) {
  if (onSteps(page)) await toStep(page, 'quem')
  const chip = page.getByRole('checkbox', { name, exact: true })
  if ((await chip.count()) === 0)
    await pickOther(page, page.getByRole('option', { name, exact: true }))
  await chip.check()
}

/** Opens the combobox of "Chamar mais alguém" and takes `option` of its
 * list. */
export async function pickOther(page: Page, option: Locator) {
  const field = page.getByRole('combobox', { name: /^Chamar mais alguém/ })
  await reactHydrated(field)
  await field.click()
  await page
    .getByRole('listbox', { name: 'Pessoas para chamar' })
    .locator(option)
    .click()
}

/** Sends Nova Sessão: Recomendar, then "Abrir outra" when the Dono
 * already has an open Session of today, which asks only then (#548, #933).
 * Waits for whichever comes first, the question or the form's answer: a
 * refusal comes back in place (#235), with no new address to wait for.
 * A Session it opens comes with the same-phone swipe over its Cartaz
 * (#1482), which it leaves for the Cartaz unless `swipe` keeps it. */
export async function recommendNew(page: Page, { swipe = false } = {}) {
  // An earlier refusal stays on the page until the form is sent: it answers
  // nothing here, and must not hide the question that comes beside it.
  const alerts = page.getByRole('alert')
  const old = (await alerts.count()) ? await alerts.first().textContent() : null
  const posted = Promise.race([
    page.waitForURL(/\/sessoes\/[^/?]+\?feito=aberta/).then(() => true),
    alerts
      // The choice is an alert too. It still needs a click before the form posts.
      .filter({ hasNotText: 'Continuar nela ou abrir outra?' })
      .filter(old ? { hasNotText: old } : {})
      .first()
      .waitFor()
      .then(() => false),
  ])
  await page
    .locator('[data-action-bar]')
    .getByRole('button', { name: 'Recomendar', exact: true })
    .click()
  const another = page.getByRole('button', { name: 'Abrir outra' })
  const asked = await Promise.race([
    another.waitFor().then(
      () => true,
      () => false,
    ),
    posted.then(() => false),
  ])
  if (asked) await another.click()
  if ((await posted) && !swipe) await pastPhoneSwipe(page)
}

/** The same-phone swipe (#1482): its own screens and the link's deck. */
export const phoneSwipe = (page: Page) =>
  page.getByRole('dialog', { name: /^(Escolher no celular|Sim ou não\?)$/u })

/** Leaves the same-phone swipe that Recomendar opens over the new Cartaz
 * (#1482) for the Cartaz, in place (the address stays): past the
 * first-time tutorial, then Sair, or "Ver o Cartaz" while it reads the
 * films. Nova Sessão marks the Session in `sessionStorage` and the Cartaz
 * takes the mark once it shows the swipe (or knows it will not, for a
 * Session the Dono is not in): from then on, whether it came is known. */
export async function pastPhoneSwipe(page: Page) {
  await expect(page).toHaveURL(/[?&]feito=aberta(&|$)/u)
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('filmes-escolher')))
    .toBeNull()
  const swipe = phoneSwipe(page)
  const out = page
    .getByRole('button', { name: 'Pular', exact: true })
    .or(page.getByRole('link', { name: 'Voltar ao Cartaz' }))
    .or(page.getByRole('button', { name: 'Ver o Cartaz' }))
  for (let moves = 0; moves < 5; moves++) {
    await expect
      .poll(
        async () =>
          (await swipe.count()) === 0 || (await out.first().isVisible()),
      )
      .toBe(true)
    if ((await swipe.count()) === 0) return
    await out.first().click()
  }
  await expect(swipe).toHaveCount(0)
}

/** `loginAs` Bruno. */
export const loginAsBruno = (page: Page) => loginAs(page, 'bruno@example.org')

/** With `E2E_SCREENSHOTS=<folder>`, a full-page capture named by project;
 * with `part`, only that part of the page. */
export async function snap(
  page: Page,
  info: TestInfo,
  name: string,
  part?: Locator,
) {
  const folder = process.env.E2E_SCREENSHOTS
  if (!folder) return
  const path = join(folder, `${info.project.name}-${name}.png`)
  await (part
    ? part.screenshot({ path })
    : page.screenshot({ path, fullPage: true }))
}

/** The head's ⋯: a sheet's button (#1533). */
export const sessionMenuButton = (page: Page) =>
  page.locator(
    'button[aria-haspopup="dialog"][aria-label="Mais ações da Sessão"]',
  )

/** Opens the Session's ⋯ sheet and gives it (#1533). */
export async function openSessionMenu(page: Page) {
  const menu = page.getByRole('dialog', { name: 'Sessão', exact: true })
  await expect(async () => {
    if (!(await menu.isVisible())) await sessionMenuButton(page).click()
    await expect(menu).toBeVisible({ timeout: 2000 })
  }).toPass()
  return menu
}

/** The Link para os Presentes on a Session's Cartaz: in the dialog that
 * "Chamar", in the head's ⋯ (#1533), opens (#1037, #1509).
 * Gives its address and closes the dialog. Before the page hydrates a tap
 * does nothing, so it is tried again until the dialog opens. */
export async function sessionLinkOn(page: Page): Promise<string> {
  const dialog = page.getByRole('dialog', { name: 'Entrem pelo celular' })
  await expect(async () => {
    if (!(await dialog.isVisible()))
      await (
        await openSessionMenu(page)
      )
        .getByRole('button', { name: 'Chamar', exact: true })
        .click()
    await expect(dialog).toBeVisible({ timeout: 2000 })
  }).toPass()
  const href = await dialog
    .getByRole('link', { name: 'Link para os Presentes' })
    .getAttribute('href')
  if (!href) throw new Error('the Session had no link')
  await dialog.getByRole('button', { name: 'Fechar' }).click()
  return new URL(href, page.url()).href
}

/** The filled velvet buttons and links on the page (The One Velvet Rule,
 * DESIGN.md): a screen shows one at most (#2731). */
export const velvets = (page: Page) =>
  page.locator(':is(a, button)[class~="bg-brand"]:visible')

/** A section of the page by its exact title. */
export const section = (page: Page, name: string) =>
  page.getByRole('region', { name, exact: true })

/** What the last action did (`role="status"`), not the state line beside a
 * switch (the push switch on Meu gosto says whether this device gets
 * avisos, also as a status), nor a toast region with no toast in it (the
 * filter sheet's, #989). */
export const notice = (page: Page) =>
  page
    .getByRole('status')
    .and(page.locator(':not([role="switch"] ~ [role="status"]):not(:empty)'))

/** A new Casa of Bruno's, named `name`, with `members` checked; logs Bruno
 * in and gives the Casa's slug, from its page. */
export async function newCasa(
  page: Page,
  name: string,
  members: readonly string[] = [],
) {
  await loginAsBruno(page)
  await page.goto('/casas/nova')
  await reactHydrated(page.getByRole('textbox', { name: /Nome da Casa/ }))
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  for (const member of members)
    await page.getByRole('checkbox', { name: member }).check()
  await page.getByRole('button', { name: 'Criar Casa' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  return decodeURIComponent(
    new URL(page.url()).pathname.split('/').at(-1) ?? '',
  )
}

/** Opens the editing of a part of the Casa's page, or a part of its Ajustes
 * técnicos: both start folded (#2836, #2988). */
export const unfold = (section: Locator) =>
  section.locator('summary').first().click()

/** From the Casa's page to its Ajustes técnicos (#2988). */
export async function openTechnical(page: Page) {
  await page.getByRole('link', { name: /^Ajustes técnicos/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Ajustes técnicos',
  )
}

export async function expectTouchTarget(control: Locator) {
  const box = await control.boundingBox()
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(48)
  return box
}

export async function sizeText(
  page: Page,
  width: number,
  height: number,
  scale: number,
) {
  await page.setViewportSize({ width, height })
  await page.evaluate((percent) => {
    document.documentElement.style.fontSize = percent + '%'
  }, scale)
}

/** A film's row on the Cartaz, opened (#2957): its title is the button, and
 * the reasons and the marks come under it. */
export async function openFilmRow(row: Locator) {
  const title = row.getByRole('heading').first().getByRole('button')
  await reactHydrated(title)
  if ((await title.getAttribute('aria-expanded')) === 'false')
    await title.click()
  await expect(title).toHaveAttribute('aria-expanded', 'true')
  return row
}

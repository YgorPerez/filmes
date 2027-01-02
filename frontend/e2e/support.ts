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
  createHousehold,
  history,
  makeEngine,
  personCreate,
  personSeen,
  personState,
  setProfilePin,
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
export const openUsersDb = () =>
  new DatabaseSync(join(engineRoot(), 'filmes-users.sqlite'), {
    timeout: BUSY_TIMEOUT_MS,
  })

/** Gives title `film` the country, the language and the studio it lacks, for
 * the links of its Ficha técnica (#3817). */
export function inventFacets(film: string) {
  const db = new DatabaseSync(join(engineRoot(), 'filmes.sqlite'), {
    timeout: BUSY_TIMEOUT_MS,
  })
  for (const [predicate, id] of [
    ['pais', 'Q9055806'],
    ['estudio', 'Q9055807'],
  ])
    db.prepare(
      `INSERT OR IGNORE INTO arestas (fato_id, filme_id, predicado, entidade_id, fonte, data)
       SELECT 'e2e-' || ?1 || ?2, ?1, ?2, ?3, 'Wikidata', '2026-11-20'
       WHERE NOT EXISTS (SELECT 1 FROM arestas WHERE filme_id = ?1 AND predicado = ?2)`,
    ).run(film, predicate!, id!)
  db.prepare(
    `INSERT OR IGNORE INTO idiomas_originais (fato_id, filme_id, idioma_id, codigo, rotulo, fonte, data)
     SELECT 'e2e-idioma-' || ?1, ?1, 'Q5146', 'pt', 'português', 'Wikidata', '2026-11-20'
     WHERE NOT EXISTS (SELECT 1 FROM idiomas_originais WHERE filme_id = ?1)`,
  ).run(film)
  db.close()
}

/** Gives title `film` the English and the original name it lacks (#4187). */
export function inventNames(film: string, english: string, original: string) {
  const db = new DatabaseSync(join(engineRoot(), 'filmes.sqlite'), {
    timeout: BUSY_TIMEOUT_MS,
  })
  db.prepare(
    'UPDATE filmes SET titulo_br = titulo, titulo_en = ?, titulo_original = ? WHERE id = ?',
  ).run(english, original, film)
  db.close()
}

/** This browser's login made more than five minutes ago: the next thing
 * that needs a recent one asks for Google (#3203). Only hers: the file's
 * other tests share the server. */
export async function ageLogin(page: Page) {
  const cookies = await page.context().cookies()
  const token = cookies.find(({ name }) => name === 'local-session')?.value
  const db = new DatabaseSync(serverOf(test.info().file).authDatabase, {
    timeout: BUSY_TIMEOUT_MS,
  })
  try {
    db.prepare(
      'UPDATE web_sessions SET confirmed_until = 0 WHERE token_hash = ?',
    ).run(
      createHash('sha256')
        .update(token ?? '')
        .digest('base64url'),
    )
  } finally {
    db.close()
  }
}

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

/** What Bruno says of a director is the Evidência his pages show of a seen film (#3823). */
export const brunoLovesHelena = () =>
  engineRun((engine) =>
    engine.run(
      personState({
        person: 'bruno',
        text: 'adoro Helena Prado',
        target: 'Q9000001',
        reaction: 'love',
      }),
      { owner: 'bruno' },
    ),
  )

/** A watch of hers with the film page's Nota (#1742), once: a retry finds
 * her Diário already holding the film and writes nothing. */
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

/** The Conta of the fixture's Dono `slug`, before a Pessoa is created for
 * her: created while another worker's test logs her in for the first time, the
 * Pessoa could miss both the login's sweep and her Conta's keeping, and then
 * she would not see her (#3910). */
async function openAccount(slug: string) {
  const email = `${slug}@example.org`
  await engineRun((engine) =>
    engine.run(signIn({ sub: email, email, name: null })),
  )
}

/** A Pessoa of one test alone: the file's other tests and its other
 * project read the fixture's Pessoas on the same copy, and an import or a
 * Já vi changes their Declarados and Notas. On a retry she is already
 * there. The Dono `by` (Bruno unless said) creates her, as on the app's
 * Pessoas: her Conta keeps her (#516), or, before her first login, the
 * login keeps every Pessoa there is. */
export async function addPerson(name: string, by = 'bruno') {
  await openAccount(by)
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
 * another test (#1054). The Dono is Bruno, whom every test of the file logs
 * in, or `owner`, one of this test alone. Gives her slug and name. */
export async function ownPerson(
  base: string,
  owner?: string,
): Promise<{ person: string; name: string }> {
  const name = ownName(base)
  const known = ownPeople.get(name)
  if (known) return known
  if (owner === undefined) await openAccount('bruno')
  const { person } = await engineRun((engine) =>
    engine.run(personCreate({ name }), { owner: owner ?? 'bruno' }),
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

/** A Casa of this run of the test alone: Bruno, who has a Conta and logs in
 * with his e-mail, and Iara and Teo, whom he keeps. For a test that sets a
 * PIN (`pin`): it closes the profile in every browser it is open in, another
 * test's and the other project's too. */
export async function ownCasa() {
  const bruno = await ownOwner('Bruno')
  const { email } = bruno
  // A PIN needs his Conta, before he logs in for the first time.
  await engineRun((engine) =>
    engine.run(signIn({ sub: email, email, name: null })),
  )
  const iara = await ownPerson('Iara', bruno.person)
  const teo = await ownPerson('Teo', bruno.person)
  const as = { owner: bruno.person }
  const { household } = await engineRun((engine) =>
    engine.run(
      createHousehold({
        name: `Casa de ${bruno.name}`,
        members: [iara.person, teo.person],
      }),
      as,
    ),
  )
  const pin = (person: string, value: string) =>
    engineRun((engine) => engine.run(setProfilePin(person, value), as))
  return { bruno, iara, teo, household, as, pin }
}
export type OwnCasa = Awaited<ReturnType<typeof ownCasa>>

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

/** Below 900px the tabs are at the bottom and Você has the faces; from there
 * on, the bar at the top has them (#3685). */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 900

/** Whose Você is open: from 900px its title is her name, and on a phone hers
 * is the marked face under "Quem está assistindo". */
export async function expectYouOf(page: Page, name: string) {
  const main = page.getByRole('main')
  await expect(
    isPhone(page)
      ? main.getByRole('button', {
          name: new RegExp(`^${name}\\b.*em uso`, 'u'),
        })
      : main.getByRole('heading', { level: 1, name }),
  ).toBeVisible()
}

/** Who is logged in, by her Você. */
export async function expectSignedInAs(page: Page, name: string) {
  await youTab(page)
  await expectYouOf(page, name)
}

/** The faces, to change profile, and what holds them: on a phone the Você
 * page, by its tab (#3685); from 900px, and on "Quem vai assistir?", which has
 * no tabs, the menu that the face in the bar opens. */
export async function openFaces(page: Page): Promise<Locator> {
  const face = page.getByRole('button', { name: /(trocar|Escolher) perfil$/ })
  const you = tab(page, 'Você')
  // The page may still be on its way: whichever of the two it has says which.
  if (isPhone(page)) await expect(you.or(face).first()).toBeVisible()
  if (isPhone(page) && (await you.isVisible())) {
    await youTab(page)
    const main = page.getByRole('main')
    await reactHydrated(main.locator('button[aria-current="true"]').first())
    return main
  }
  await reactHydrated(face)
  await face.click()
  return page.getByRole('dialog', { name: /assistindo$|^Quem vai assistir\?$/ })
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
  'Relatórios de falha',
  'Dados',
  'Operações',
])

/** Opens the ⋯ of Amigos; from 900px its rows are open beside the Feed
 * (#2962). */
export async function openFriendsMenu(page: Page) {
  if (!isPhone(page)) return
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

/** The page says it is on mobile data, where it holds the least film ahead:
 * the clips are too short for the two minutes of a computer (#3726). */
export const onMobileData = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', {
      value: Object.assign(new EventTarget(), { type: 'cellular' }),
    }),
  )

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
export const reactHydrated = (target: Locator, timeout?: number) =>
  expect
    .poll(
      () =>
        target.evaluate(
          (node) =>
            !node.closest('form[inert]') &&
            Object.keys(node).some((key) => key.startsWith('__reactProps$')),
        ),
      { timeout },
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

/** The lines of O que assistir? (#2956, #3191), Editar o pedido's too
 * (#2980), that need no page of their own, by the name of each. */
const LINES = {
  quem: 'Quem vai assistir?',
  clima: 'Qual o clima de hoje?',
  tempo: 'Quanto tempo vocês têm?',
} as const

/** The pages of the screen: what opens each, and its title. */
const PAGES = {
  clima: [/^Ver todos, Qual o clima/u, 'Qual o clima de hoje?'],
  parecido: [/^Buscar, Parecido com$/u, 'Parecido com'],
  genero: [/^Ver todos, Gênero$/u, 'Gênero'],
  onde: [/^Ver todos, Onde assistir$/u, 'Onde assistir'],
  limites: [/^Limites/u, 'Limites'],
  origem: [/^Época, origem e prêmios/u, 'Época, origem e prêmios'],
  tags: [/^Tags/u, 'Tags'],
  ajuste: [/^Ajuste fino da lista/u, 'Ajuste fino da lista'],
  frase: [/^Frase ou Programa/u, 'Frase ou Programa'],
} as const

/** A place of the screen: `tipo` and `resumo` are the form itself. */
type NewSessionStep =
  | keyof typeof LINES
  | keyof typeof PAGES
  | 'tipo'
  | 'resumo'

/** The form of O que assistir? or of Editar o pedido. */
const askForm = (page: Page) =>
  page.getByRole('form', {
    name: /^(O que assistir\?|Editar o pedido da Sessão)$/u,
  })

/** The page open over the screen; none, no element. */
const openAskPage = (page: Page) =>
  page.locator('dialog[id^="pagina-"]').filter({ visible: true })

/** Voltar from the page open, if one is. */
async function closeAskPage(page: Page) {
  const open = openAskPage(page)
  if ((await open.count()) === 0) return
  await open.getByRole('button', { name: 'Voltar', exact: true }).click()
  await expect(open).toHaveCount(0)
}

/** Opens the page of `name` over the screen, and gives it. */
export async function toPage(page: Page, name: keyof typeof PAGES) {
  const [way, title] = PAGES[name]
  const form = askForm(page)
  await reactHydrated(form)
  const wanted = page.getByRole('dialog', { name: title, exact: true })
  if (await wanted.isVisible()) return wanted
  await closeAskPage(page)
  await form.getByRole('button', { name: way }).click()
  await expect(wanted).toBeVisible()
  return wanted
}

/** The sentence of O que assistir?, on the page it shares with the
 * Programas. */
export async function sentence(page: Page) {
  return (await toPage(page, 'frase')).getByLabel('Em uma frase', {
    exact: false,
  })
}

/** Whether the page asks what to watch: O que assistir? (#2956), or Editar
 * o pedido (#2980). */
export const onSteps = (page: Page) =>
  /^\/sessoes\/(nova|[^/]+\/pedido)$/u.test(new URL(page.url()).pathname)

/** What asks `step` on the screen of O que assistir? (#2956, #3191) and
 * Editar o pedido (#2980): its line, with no page over it, or its page. */
export async function toStep(page: Page, step: NewSessionStep) {
  if (step !== 'tipo' && step !== 'resumo' && !(step in LINES))
    return toPage(page, step as keyof typeof PAGES)
  const form = askForm(page)
  await reactHydrated(form)
  await closeAskPage(page)
  return step in LINES
    ? page.getByRole('region', {
        name: LINES[step as keyof typeof LINES],
        exact: true,
      })
    : form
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

/** The combobox of "Chamar mais alguém", which "+ Alguém" shows on O que
 * assistir? (#3191). */
export async function otherField(page: Page) {
  const field = page.getByRole('combobox', { name: /^Chamar mais alguém/ })
  const more = page.getByRole('button', { name: 'Alguém', exact: true })
  await expect(field.or(more).first()).toBeVisible()
  if (!(await field.isVisible())) {
    await reactHydrated(more)
    await more.click()
  }
  await reactHydrated(field)
  return field
}

/** Opens the combobox of "Chamar mais alguém" and takes `option` of its
 * list. */
export async function pickOther(page: Page, option: Locator) {
  const field = await otherField(page)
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
  // From the page open, whose foot has it too (#3191), or from the bar.
  const over = openAskPage(page)
  await ((await over.count()) > 0 ? over : page.locator('[data-action-bar]'))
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

/** Presses Votar on the Session's page, once it opens the same-phone swipe
 * in place: before it hydrates, it is a link to her own deck. */
export async function pressVote(page: Page) {
  const vote = page.getByRole('link', { name: 'Votar', exact: true })
  await reactHydrated(vote)
  await vote.click()
}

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

/** Phone and desktop, as the page draws them. */
export async function snapSizes(page: Page, info: TestInfo, name: string) {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height })
    await snap(page, info, `${name}-${width}`)
  }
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
  const link = page.getByRole('link', { name: /^Ajustes técnicos/ })
  // On return from login the router scrolls back to #membros during hydration.
  await reactHydrated(link)
  await link.click()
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

type PlantedEdit = { id: string; person: string; [field: string]: unknown }

/** The offline edits this browser had. With `rows`, only those are left, as
 * another tab of the site would leave them, and the page hears of it; they
 * wait for `locked` to sign in again. */
export async function offlineEdits(
  page: Page,
  rows?: readonly PlantedEdit[],
  locked?: string,
) {
  // The page makes the database (`edits-database.ts`), never the test.
  await page.waitForFunction(async () =>
    (await indexedDB.databases()).some(({ name }) => name === 'finder-edits'),
  )
  return page.evaluate(
    async ([planted, person]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open('finder-edits')
        opening.onsuccess = () => resolve(opening.result)
        opening.onerror = () => reject(opening.error!)
      })
      const tx = db.transaction(['edits', 'locked'], 'readwrite')
      const edits = tx.objectStore('edits')
      const before = edits.getAll()
      if (planted) edits.clear()
      for (const row of planted ?? []) edits.put(row, row.id)
      if (person) tx.objectStore('locked').put(person, 'person')
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error!)
      })
      db.close()
      if (planted) {
        const tabs = new BroadcastChannel('finder-edits')
        tabs.postMessage(null)
        tabs.close()
      }
      return before.result as PlantedEdit[]
    },
    [rows, locked] as const,
  )
}

/** Leaves in the browser a playback start the server does not have yet. */
export const keepStart = (page: Page, scope: 'site' | 'shared' | 'tv') =>
  page.evaluate((scope) => {
    const id = 'a'.repeat(32)
    const day = new Date().toISOString().slice(0, 10)
    const entries = [{ type: 'ended', at: 3, order: 1 }]
    // On the site, whose it is: who this page opened, and in which login.
    const player = localStorage.getItem('finder.starts-of')
    const whose = scope === 'tv' ? '' : '|' + player
    localStorage.setItem(
      `finder.pending-starts.${scope}.${id}.whole`,
      Date.now() +
        whose +
        JSON.stringify({
          id,
          sample: 'real',
          mode: 'computer',
          events: [],
          timeline: { day, entries },
        }),
    )
  }, scope)
export const startsKept = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.includes('pending-start')),
  )

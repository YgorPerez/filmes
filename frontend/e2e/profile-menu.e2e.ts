// Changing profile from the face on the site signed in with a Conta (#3678): a
// tap, a PIN, and every way back to Vera's pages without hers.
import { setHouseholdLogin } from '@filmes/engine'
import type { Page } from '@playwright/test'
import { expect, test } from './server-test'
import {
  engineRun,
  keepStart,
  loginAs,
  openFaces,
  ownCasa,
  reactHydrated,
  snap,
  startsKept,
  type OwnCasa,
} from './support'

const PIN = '0482'
/** The day the site of the tests is in. */
const SITE_DAY = new Date('2026-11-20T12:00:00Z')

const face = (name: string) => new RegExp(`^${name}`)
const whose = (page: Page) => page.locator('html')
const isOf = (page: Page, person: string) =>
  expect(whose(page)).toHaveAttribute('data-profile', person)
/** On the Casa's page of `person`; its address may say more. */
const onCasaPage = (page: Page, person: string) =>
  expect(page).toHaveURL(
    (url) =>
      url.pathname === '/perfis' && url.searchParams.get('pessoa') === person,
  )
const picker = (page: Page) =>
  page.getByRole('heading', { name: 'Quem vai assistir?', level: 1 })

/** Opens the faces while `name` watches; what holds them. */
async function openMenu(page: Page, name: string) {
  const menu = await openFaces(page)
  await expect(
    menu.getByRole('button', { name: new RegExp(`^${name}\\b.*em uso`) }),
  ).toBeVisible()
  return menu
}

test(
  'a face opens with one tap, one with a PIN asks for it, and her own pages come back only with hers',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    const { bruno, iara, teo, pin } = await ownCasa()
    await pin(bruno.person, PIN)
    await pin(iara.person, '1357')
    await loginAs(page, bruno.email)
    await isOf(page, bruno.person)
    await page.goto('/voce')
    const second = await context.newPage()
    await second.goto('/diario')
    await isOf(second, bruno.person)

    const menu = await openMenu(page, bruno.name)
    await expect(
      menu.getByRole('button', { name: face(iara.name) }),
    ).toBeVisible()
    await snap(page, info, 'profile-menu')
    await menu.getByRole('button', { name: face(teo.name) }).click()
    await expect(page).toHaveURL(/\/$/)
    await isOf(page, teo.person)
    // The other tab follows.
    await isOf(second, teo.person)

    const pinned = await openMenu(page, teo.name)
    await pinned.getByRole('button', { name: face(iara.name) }).click()
    await expect(
      pinned.getByRole('button', { name: 'Esqueci o PIN' }),
    ).toHaveCount(0)
    await pinned.getByLabel('PIN de ' + iara.name).fill('0000')
    await pinned.getByRole('button', { name: 'Desbloquear' }).click()
    await expect(pinned.getByRole('alert')).toBeVisible()
    await isOf(page, teo.person)
    // Refused, the field is empty for another try.
    await expect(pinned.getByLabel('PIN de ' + iara.name)).toHaveValue('')
    await pinned.getByLabel('PIN de ' + iara.name).fill('1357')
    await pinned.getByRole('button', { name: 'Desbloquear' }).click()
    await isOf(page, iara.person)
    await isOf(second, iara.person)

    // Back, a typed address, and a page kept for the offline reader.
    await page.goBack()
    await isOf(page, iara.person)
    await page.goto('/voce')
    await expect(page.getByText(bruno.email)).toHaveCount(0)
    expect(
      await page.evaluate(() => localStorage.getItem('finder.pages.v1')),
    ).toBeNull()
    // An Aviso's address asks to go back first.
    await page.goto('/voltar?ir=%2Fdiario')
    await expect(
      page.getByRole('heading', { name: 'Volte para o seu perfil' }),
    ).toBeVisible()
    await isOf(page, iara.person)
    await page.getByRole('button', { name: face(bruno.name) }).click()
    await snap(page, info, 'back-to-own')
    await page.getByLabel('PIN de ' + bruno.name).fill(PIN)
    await page.getByRole('button', { name: 'Desbloquear' }).click()
    await expect(page).toHaveURL(/\/diario$/)
    await isOf(page, bruno.person)
    await isOf(second, bruno.person)
  },
)

test('a browser opened again asks who watches when the last one has a PIN, and Google resets her own', async ({
  page,
  context,
}, info) => {
  const { bruno, pin } = await ownCasa()
  await pin(bruno.person, PIN)
  await loginAs(page, bruno.email)
  // The proof ends with the browser.
  await context.clearCookies({ name: /profile$/ })
  for (const path of ['/', '/voce', '/diario', '/filme/tt9000104']) {
    expect((await page.goto(path))?.status(), path).toBe(403)
    await expect(picker(page), path).toBeVisible()
    await expect(whose(page), path).not.toHaveAttribute('data-profile', /./)
  }
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  const own = page.getByRole('button', { name: face(bruno.name) })
  await expect(own).toBeVisible()
  await snap(page, info, 'profile-picker')
  // Hers goes on where she was; the PIN she forgot, by Google.
  await own.click()
  await page.getByRole('button', { name: 'Esqueci o PIN' }).click()
  await page.getByLabel('E-mail').fill(bruno.email)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/voce\/perfil\?feito=google#pin$/)
  await isOf(page, bruno.person)
  await expect(page.getByText('Escolha um PIN novo.')).toBeVisible()
})

test('Sair leaves from the picker and from another profile', async ({
  page,
  context,
}) => {
  const { bruno, teo, pin } = await ownCasa()
  await pin(bruno.person, PIN)
  await loginAs(page, bruno.email)
  await context.clearCookies({ name: /profile$/ })
  await page.goto('/')
  await reactHydrated(page.getByRole('button', { name: 'Sair' }))
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await loginAs(page, bruno.email)
  const menu = await openMenu(page, bruno.name)
  await menu.getByRole('button', { name: face(teo.name) }).click()
  await isOf(page, teo.person)
  await page.goto('/voce')
  await reactHydrated(page.getByRole('button', { name: 'Sair' }))
  // A play the server does not have: one try, which here nobody answers (#6262).
  await page.route('**/api/tv/desfecho', () => undefined)
  await keepStart(page, 'site')
  const told = page.waitForRequest('**/api/tv/desfecho')
  await page.getByRole('button', { name: 'Sair' }).click()
  expect((await told).headers()['x-finder-profile']).toBe(teo.person)
  await expect(page).toHaveURL(/\/entrar$/)
  expect(await startsKept(page)).toEqual([])
  // As does a login that ended with no Sair, which only opens this page.
  await keepStart(page, 'site')
  await page.reload()
  await expect.poll(() => startsKept(page)).toEqual([])
})

test('a play the server does not have waits for who played it, and leaves with hers as another opens', async ({
  page,
  context,
}) => {
  // The site refuses a play of a day that it has not reached.
  await page.clock.setSystemTime(SITE_DAY)
  const { bruno, teo, pin } = await ownCasa()
  await pin(bruno.person, PIN)
  await loginAs(page, bruno.email)
  await page.goto('/voce')
  await isOf(page, bruno.person)
  await keepStart(page, 'site')
  // The browser opened again asks for her PIN, and she is still who played.
  await context.clearCookies({ name: /profile$/ })
  await page.goto('/')
  await expect(picker(page)).toBeVisible()
  await page.getByRole('button', { name: face(bruno.name) }).click()
  await page.getByLabel('PIN de ' + bruno.name).fill(PIN)
  await page.getByRole('button', { name: 'Desbloquear' }).click()
  await isOf(page, bruno.person)
  expect(await startsKept(page)).toHaveLength(1)

  const told = page.waitForResponse('**/api/tv/desfecho')
  const menu = await openMenu(page, bruno.name)
  await menu.getByRole('button', { name: face(teo.name) }).click()
  const answer = await told
  expect(answer.status()).toBe(204)
  expect(answer.request().headers()['x-finder-profile']).toBe(bruno.person)
  await isOf(page, teo.person)
  expect(await startsKept(page)).toEqual([])
})

/** Enters `casa` with its password, as nobody's Conta. */
async function enterCasa(page: Page, { household, bruno, as }: OwnCasa) {
  const password = 'uma senha da fixture'
  const identifier = 'sala-' + bruno.person
  const save = () =>
    engineRun((engine) =>
      engine.run(setHouseholdLogin(household, identifier, password), as),
    )
  await save()
  await page.goto('/perfis')
  const entered = await page.request.post('/api/casa/entrar', {
    headers: { origin: new URL(page.url()).origin },
    form: { identificador: identifier, senha: password },
  })
  expect(entered.ok()).toBe(true)
  /** The Casa has another password from here on. */
  return save
}

test(
  'a browser that entered with the Casa’s password opens every page of who watches',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    const casa = await ownCasa()
    const { bruno, iara, teo, pin } = casa
    await pin(bruno.person, PIN)
    await pin(iara.person, '1357')
    const newPassword = await enterCasa(page, casa)
    await page.goto('/perfis?pessoa=' + teo.person)
    await page.getByRole('link', { name: 'Você', exact: true }).click()
    await expect(page).toHaveURL(/\/voce$/)
    await isOf(page, teo.person)
    await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: 'Este aparelho' }),
    ).toBeVisible()
    await snap(page, info, 'casa-voce')
    for (const path of [
      '/diario',
      '/listas',
      '/meu-gosto',
      '/amigos',
      `/pessoas/${teo.person}/estatisticas`,
      '/reproducao',
    ]) {
      expect((await page.goto(path))?.status(), path).toBe(200)
      await isOf(page, teo.person)
    }
    const second = await context.newPage()
    await second.goto('/diario')
    await isOf(second, teo.person)

    // Início there is the Casa's own page.
    await page.goto('/')
    await onCasaPage(page, teo.person)
    await page.goto('/diario')
    const menu = await openMenu(page, teo.name)
    await expect(
      menu.getByRole('button', { name: 'Esqueci o PIN' }),
    ).toHaveCount(0)
    await menu.getByRole('button', { name: face(iara.name) }).click()
    await menu.getByLabel('PIN de ' + iara.name).fill('1357')
    await menu.getByRole('button', { name: 'Desbloquear' }).click()
    await onCasaPage(page, iara.person)
    await isOf(second, iara.person)

    // What takes her own sign-in says so, and leads to the login.
    expect((await page.goto('/meu-gosto/conta'))?.status()).toBe(403)
    await expect(
      page.getByRole('heading', { name: 'Esta página pede o login próprio' }),
    ).toBeVisible()
    await snap(page, info, 'casa-own-sign-in')
    await page.getByRole('link', { name: 'Entrar', exact: true }).click()
    await expect(page).toHaveURL(/\/entrar/)

    // Another PIN asks for it again; another password ends the Casa there.
    await pin(iara.person, '2468')
    await page.goto('/diario')
    await onCasaPage(page, iara.person)
    await expect(page.getByLabel('PIN de ' + iara.name)).toBeVisible()
    await page.goto('/perfis?pessoa=' + teo.person)
    // The other tab has followed: what it asks finds the Casa still open.
    await isOf(second, teo.person)
    await newPassword()
    await page.goto('/diario')
    await expect(
      page.getByRole('button', { name: 'Entrar na Casa' }),
    ).toBeVisible()
  },
)

test('the menu opens and closes as the mouse goes down, and stays so as it comes up', async ({
  page,
}) => {
  const { bruno } = await ownCasa()
  await loginAs(page, bruno.email)
  await page.goto('/voce')
  const trigger = page.getByRole('button', { name: /trocar perfil$/u })
  const menu = page.getByRole('dialog')
  const inUse = menu.getByRole('button', {
    name: new RegExp(`^${bruno.name}\\b.*em uso`),
  })
  await reactHydrated(trigger)
  await trigger.hover()
  // The first opening loads the menu; the second finds it here.
  for (const _ of ['first', 'again']) {
    await page.mouse.down()
    await expect(inUse).toBeFocused()
    await page.mouse.up()
    await expect(inUse).toBeFocused()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await page.mouse.down()
    await expect(menu).toHaveCount(0)
    await page.mouse.up()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toBeFocused()
  }
})

/** Each start this page sends from here on. */
function startsSent(page: Page) {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/desfecho')) sent.push(request.url())
  })
  return sent
}

test('a play of a Conta whose login ended never leaves by a Casa entered after it', async ({
  page,
  context,
}) => {
  await page.clock.setSystemTime(SITE_DAY)
  const casa = await ownCasa()
  const { bruno, teo } = casa
  await loginAs(page, bruno.email)
  await page.goto('/voce')
  await isOf(page, bruno.person)
  await keepStart(page, 'site')
  // It ends by itself, and nobody passes by /entrar.
  await context.clearCookies()
  const sent = startsSent(page)
  await enterCasa(page, casa)
  expect(await startsKept(page)).toHaveLength(1)
  await page.goto('/perfis?pessoa=' + teo.person)
  await reactHydrated(page.getByRole('link', { name: 'Você', exact: true }))
  expect(await startsKept(page)).toEqual([])
  await page.goto('/voce')
  await isOf(page, teo.person)
  expect(sent).toEqual([])
})

test('a play in a Casa is not of the next face after someone passed by /entrar', async ({
  page,
}) => {
  await page.clock.setSystemTime(SITE_DAY)
  const casa = await ownCasa()
  const { iara, teo } = casa
  await enterCasa(page, casa)
  await page.goto('/perfis?pessoa=' + teo.person)
  await reactHydrated(page.getByRole('link', { name: 'Você', exact: true }))
  await keepStart(page, 'shared')
  const sent = startsSent(page)
  await page.goto('/entrar')
  await page.goto('/perfis')
  const other = page.getByRole('link', { name: face(iara.name) })
  await reactHydrated(other)
  expect(await startsKept(page)).toHaveLength(1)
  await other.click()
  await onCasaPage(page, iara.person)
  await expect.poll(() => startsKept(page)).toEqual([])
  // Her player opens with the page, and finds nothing to send.
  await page.goto(`/perfis?pessoa=${iara.person}&filme=tt9000104`)
  await reactHydrated(page.getByRole('link', { name: 'Você', exact: true }))
  expect(sent).toEqual([])
})

test('in a Casa’s browser a face sends what the last one played, and the next player is hers', async ({
  page,
}) => {
  // The site refuses a play of a day that it has not reached.
  await page.clock.setSystemTime(SITE_DAY)
  const casa = await ownCasa()
  const { iara, teo } = casa
  await enterCasa(page, casa)
  await page.goto('/perfis?pessoa=' + teo.person)
  await reactHydrated(page.getByRole('link', { name: 'Você', exact: true }))
  await keepStart(page, 'shared')
  await page.goto('/perfis')
  const other = page.getByRole('link', { name: face(iara.name) })
  await reactHydrated(other)
  expect(await startsKept(page)).toHaveLength(1)
  const told = page.waitForResponse('**/api/casa/desfecho')
  await other.click()
  expect((await told).status()).toBe(204)
  await onCasaPage(page, iara.person)
  expect(await startsKept(page)).toEqual([])

  // By the address of a film, whose player opens with the page.
  await keepStart(page, 'shared')
  const sent = page.waitForResponse('**/api/casa/desfecho')
  await page.goto(`/perfis?pessoa=${teo.person}&filme=tt9000104`)
  expect((await sent).status()).toBe(204)
  await reactHydrated(page.getByRole('link', { name: 'Você', exact: true }))
  const login = () =>
    page.evaluate(() => localStorage.getItem('finder.starts-login.shared'))
  expect(await login()).toBeTruthy()
})

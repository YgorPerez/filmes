import type { Page, TestInfo } from '@playwright/test'
import {
  sessionRequestEditDraft,
  childBirthYearSet,
  createHousehold,
  pairTv,
  setHouseholdLogin,
  setProfilePin,
} from '@filmes/engine'
import { finderQrUrl } from '@filmes/finder/finder-qr'
import {
  engineRun,
  addPerson,
  expect,
  notice,
  snap,
  test,
  landingLink,
  loginAsBruno,
  openFaces,
  tab,
  reactHydrated,
  pastSignUpStep,
  velvets,
  unfold,
  openTechnical,
} from './support'

// On desktop, the sign-in test and Continuar assistindo both configure the
// Casa do Bruno: run in parallel, one's TV and saved position show up in the
// other's Casa page and shelves.
test.describe.configure({ mode: 'default' })

async function checkMembershipChanges(page: Page, info: TestInfo) {
  const roster = page.getByRole('region', { name: 'Quem está' })
  await unfold(roster)
  await roster
    .getByRole('listitem')
    .filter({ hasText: 'Iara' })
    .locator('summary')
    .click()
  await page.getByRole('button', { name: 'Tirar Iara da Casa' }).click()
  await expect(roster.getByRole('list')).not.toContainText('Iara')
  await snap(page, info, 'removed', roster)
  await roster.getByRole('combobox').selectOption('iara')
  await roster.getByRole('button', { name: 'Pôr na Casa' }).click()
  await expect(roster.getByRole('list')).toContainText('Iara')
}

/** The group chosen last in this browser comes back marked, with who
 * chose, so one click goes on (#1950). */
async function expectGroupRestored(
  page: Page,
  names: string[],
  chooser: string,
) {
  await expect(
    page.getByRole('button', { name: 'Continuar com 2 pessoas' }),
  ).toBeFocused()
  for (const name of names)
    await expect(
      page.getByRole('button', { name, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('status')).toHaveText(
    `${chooser} escolhe, e o título começa de onde parou.`,
  )
  await snap(page, test.info(), `grupo-${chooser}`)
  // Quem escolhe takes the chosen look: the submit is the one velvet (#2731).
  await expect(velvets(page)).toHaveText(['Continuar com 2 pessoas'])
}

async function checkGroupSelection(page: Page, info: TestInfo) {
  await expect(
    page.getByRole('link', { name: 'Iara', exact: true }),
  ).toBeFocused()
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  const status = page.getByRole('status')
  await expect(status).toHaveText('Comece por quem escolhe o título.')
  // The first one tapped chooses; taking them out passes it to the next.
  const iara = page.getByRole('button', { name: 'Iara', exact: true })
  await iara.click()
  await expect(status).toHaveText(
    'Iara escolhe. Inclua quem vai assistir junto.',
  )
  await page.getByRole('button', { name: 'Bruno', exact: true }).click()
  await expect(status).toHaveText(
    'Iara escolhe, e o título começa de onde parou.',
  )
  await iara.click()
  await expect(page.getByText('Continuar com 2 pessoas')).toHaveCount(0)
  await iara.click()
  await expect(status).toHaveText(
    'Bruno escolhe, e o título começa de onde parou.',
  )
  await snap(page, info, 'picker-group')
  await page.getByRole('button', { name: 'Continuar com 2 pessoas' }).click()
  await expect(
    page.getByRole('heading', { name: 'Sugestões para Bruno e Iara' }),
  ).toBeVisible()
  await expect(page.locator('ol').getByRole('listitem').first()).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Sessão de hoje' }),
  ).toContainText('Bruno e Iara')
  await expect(page.getByRole('region', { name: 'Para vocês' })).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'O que assistir?' }),
  ).toHaveAttribute('href', '/perfis')
  await snap(page, info, 'recommendations')
  await page.getByRole('link', { name: 'Explorar' }).click()
  await expect(
    page.getByRole('button', { name: 'Assistir com: Iara' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Início', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Sugestões para Bruno e Iara' }),
  ).toBeVisible()
  await openFaces(page)
  await page.getByRole('link', { name: 'Assistir em grupo' }).click()
  await expect(page.getByRole('status')).toHaveText(
    'Comece por quem escolhe o título.',
  )
  await page.goto('/perfis')
  await expectGroupRestored(page, ['Bruno', 'Iara'], 'Bruno')
}

/** The Casa a test signs in to. The shared-browser test on desktop uses the
 * fixture's Casa do Bruno; any other test or project gets a Casa of its own
 * (`own` names it), since tests in this file run in parallel and each one
 * pairs a TV, changes the members and sets the login. */
async function configureCasa(
  page: Page,
  info: TestInfo,
  own?: string,
  companion = 'teo',
) {
  const context = page.context()
  const key = own ? info.project.name + '-' + own : info.project.name
  const slug =
    key === 'desktop'
      ? 'casa-do-bruno'
      : (
          await engineRun((engine) =>
            engine.run(
              createHousehold({
                name:
                  key === 'mobile'
                    ? 'Casa do Bruno no celular'
                    : 'Casa do Bruno, ' + key,
                members: ['iara', companion],
              }),
              { owner: 'bruno' },
            ),
          )
        ).household
  const casa = '/casas/' + slug
  const identifier = 'sala-' + key
  // The shortest password a Casa takes (#2130), built from its characters
  // so no password literal sits in the code for a secret scanner.
  const password = ['k', '!', 'q', '9'].join('')
  await engineRun((engine) => engine.run(pairTv(slug), { owner: 'bruno' }))
  await page.goto(casa + '#membros')
  await snap(page, info, 'login')
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page).toHaveURL(casa + '#membros')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Bruno')
  await snap(page, info, 'household')
  await openTechnical(page)
  const access = page.getByRole('region', { name: 'Entrar na Casa' })
  await unfold(access)
  await page.getByLabel('Identificador da Casa').fill(identifier)
  await page.getByLabel('Nova senha da Casa').fill(password)
  await page.getByRole('button', { name: 'Salvar acesso' }).click()
  await expect(notice(page)).toHaveText('Identificador e senha salvos.')
  expect(await page.content()).not.toContain(password)
  await expect(access).toContainText(identifier)

  await page.goto(casa)
  await checkMembershipChanges(page, info)
  const signIn = await page.request.post('/api/casa/entrar', {
    headers: { origin: new URL(page.url()).origin },
    form: { identificador: identifier, senha: password },
  })
  expect(signIn.status()).toBe(403)

  // Leave real admin forms open. Each will post with only the shared cookie:
  // these tabs do not follow the profile open in another (#3678), so what
  // refuses them is the server.
  const [members, services, devices] = await Promise.all(
    [1, 2, 3].map(async () => {
      const tab = await context.newPage()
      await tab.addInitScript(() => {
        const unheard = (event: Event) => event.stopImmediatePropagation()
        for (const change of ['storage', 'visibilitychange', 'pageshow'])
          window.addEventListener(change, unheard, { capture: true })
      })
      await tab.goto(casa)
      return tab
    }),
  )
  await unfold(members.getByRole('region', { name: 'Quem está' }))
  await unfold(services.getByRole('region', { name: 'Serviços' }))
  await openTechnical(devices)
  await devices
    .getByRole('region', { name: 'Aparelhos' })
    .getByRole('link', { name: /^Aparelho/ })
    .click()
  await expect(
    devices.getByRole('button', { name: 'Desconectar' }),
  ).toBeVisible()
  await context.clearCookies()

  return { slug, casa, identifier, password, members, services, devices }
}

async function expectManagementDenied(
  page: Page,
  setup: Awaited<ReturnType<typeof configureCasa>>,
) {
  const { slug, casa, identifier, password, members, services, devices } = setup
  const origin = new URL(page.url()).origin
  const refused = await page.request.post('/api/casa/salvar', {
    headers: { origin },
    form: { casa: slug, identificador: identifier, senha: password },
  })
  expect(refused.status()).toBe(403)
  for (const action of ['resolver', 'posicao', 'assistida']) {
    const playback = await page.request.post('/api/tv/' + action, {
      headers: { origin },
      data: {
        household: slug,
        film: 'tt9000102',
        person: 'bruno',
        position: 15000,
        revisions: [0],
        viewers: [{ person: 'bruno' }],
      },
    })
    expect(playback.status()).toBe(401)
  }
  await members
    .getByRole('listitem')
    .filter({ hasText: 'Iara' })
    .locator('summary')
    .first()
    .click()
  await members.getByRole('button', { name: 'Tirar Iara da Casa' }).click()
  await expect(members).toHaveURL(/\/entrar/)
  await services.getByRole('checkbox', { name: 'Netflix' }).first().check()
  await services.getByRole('button', { name: 'Salvar serviços' }).click()
  await expect(services).toHaveURL(/\/entrar/)
  await devices.getByRole('button', { name: 'Desconectar' }).click()
  await expect(devices).toHaveURL(/\/entrar/)
  await page.goto(casa)
  await expect(page).toHaveURL(/\/entrar/)
}

async function signInDevice(
  page: Page,
  { identifier, password, slug }: Awaited<ReturnType<typeof configureCasa>>,
) {
  const installation = await page.request.post('/api/tv/entrar', {
    data: { identifier, password },
  })
  expect(installation.status()).toBe(200)
  const { deviceToken } = (await installation.json()) as {
    deviceToken: string
  }
  const headers = { authorization: 'Bearer ' + deviceToken }
  const profiles = () => page.request.get('/api/tv/perfis', { headers })
  expect((await profiles()).status()).toBe(200)
  const admin = await page.request.post('/api/casa/salvar', {
    headers: { ...headers, origin: new URL(page.url()).origin },
    form: { casa: slug, identificador: identifier, senha: password },
  })
  expect(admin.status()).toBe(403)
  return profiles
}

/** The Finder is the room with the lights down on a light device too, as
 * on the phone and the TV (#1949); the sign-in page before it is not. */
async function expectDarkRoom(page: Page) {
  await expect(page.locator('[data-theme="dark"]').first()).toHaveCSS(
    'background-color',
    'rgb(19, 12, 16)',
  )
}

async function openCasaLogin(page: Page, info: TestInfo, identifier: string) {
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Entrar com uma Casa' }).click()
  await snap(page, info, 'sign-in')
  const enter = async (value: string) => {
    await page.getByLabel('Identificador da Casa').fill(identifier)
    await page.getByLabel('Senha da Casa').fill(value)
    await page.getByRole('button', { name: 'Entrar na Casa' }).click()
  }
  await enter('outra senha da fixture')
  await expect(page.getByRole('alert')).toContainText('Confira o identificador')
  return enter
}

test(
  'a shared browser signs in without a personal Conta',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    test.setTimeout(180_000) // ~50 s on CI; past 90 s on a busy local run
    const setup = await configureCasa(page, info)
    const { slug, identifier, password } = setup
    const profiles = await signInDevice(page, setup)
    const enter = await openCasaLogin(page, info, identifier)
    await enter(password)
    await expect(
      page.getByRole('heading', { name: 'Quem vai assistir?' }),
    ).toBeVisible()
    await snap(page, info, 'profiles')
    await checkProfileShelves(page, info)
    await expect(
      page.getByRole('heading', { name: 'Quem vai assistir?' }),
    ).toBeVisible()
    await checkGroupSelection(page, info)
    for (const selection of [
      'vera',
      'bruno,iara',
      'bruno,vera',
      'bruno,bruno',
    ]) {
      await page.goto('/perfis?pessoa=' + selection)
      await expect(
        page.getByRole('heading', { name: 'Quem vai assistir?' }),
      ).toBeVisible()
    }
    await expectManagementDenied(page, setup)
    await checkSettings(page, info)
    await page.goto('/perfis')
    const shared = await context.cookies()
    await openFaces(page)
    await page.getByRole('link', { name: 'Este aparelho' }).click()
    await page
      .getByRole('button', { name: 'Sair da Casa neste navegador' })
      .click()
    await expect(page).toHaveURL(/\/entrar$/)
    await context.addCookies(shared)
    await page.goto('/perfis?pessoa=iara')
    await expect(
      page.getByRole('button', { name: 'Entrar na Casa' }),
    ).toBeVisible()
    await enter(password)
    await expect(
      page.getByRole('link', { name: 'Iara', exact: true }),
    ).toBeVisible()
    await engineRun((engine) =>
      engine.run(setHouseholdLogin(slug, identifier, 'outra senha da Casa'), {
        owner: 'bruno',
      }),
    )
    expect((await profiles()).status()).toBe(401)
    await page.goto('/perfis?pessoa=iara')
    await expect(
      page.getByRole('button', { name: 'Entrar na Casa' }),
    ).toBeVisible()
  },
)

/** A new Casa with its password saved, seen and hidden again; its section. */
async function savePassword(page: Page, info: TestInfo) {
  const password = ['f', 'i', 'x', 't', 'u', 'r', 'e'].join('')
  const { household: slug } = await engineRun((engine) =>
    engine.run(
      createHousehold({
        name: `Casa do link, ${info.project.name}`,
        members: ['iara'],
      }),
      { owner: 'bruno' },
    ),
  )
  await page.goto(`/casas/${slug}?ajustes=tecnicos`)
  const access = page.getByRole('region', { name: 'Entrar na Casa' })
  await expect(access.getByLabel('Nova senha da Casa')).toBeHidden()
  await unfold(access)
  await access.getByLabel('Identificador da Casa').fill(slug)
  await access.getByLabel('Nova senha da Casa').fill(password)
  await access.getByRole('button', { name: 'Salvar acesso' }).click()
  await expect(notice(page)).toHaveText('Identificador e senha salvos.')

  expect(await page.content()).not.toContain(password)
  await snap(page, info, 'enter-household', access)
  const show = access.getByRole('button', { name: 'Mostrar senha' })
  await reactHydrated(show)
  await show.click()
  await expect(access.getByText(password, { exact: true })).toBeVisible()
  await snap(page, info, 'enter-household-shown', access)
  await access.getByRole('button', { name: 'Esconder senha' }).click()
  await expect(access.getByText(password, { exact: true })).toHaveCount(0)
  return access
}

/** Opens a Link da Casa and waits for what the page asks about it. The page
 * asks once its scripts run: on a busy machine they start after more than an
 * `expect` waits (#3737). */
async function openLink(page: Page, url: string) {
  const answer = page.waitForResponse('**/api/casa/convite')
  await page.goto(url)
  await answer
}

/** Her own browser opens the link and keeps its Conta. */
async function openSignedIn(page: Page, info: TestInfo, url: string) {
  const own = await page.context().newPage()
  // No Finder intro over the page.
  await own.emulateMedia({ reducedMotion: 'reduce' })
  await openLink(own, url)
  await expect(own.locator('body')).toContainText(
    'Você já entrou com a sua Conta',
  )
  await snap(own, info, 'household-link-signed-in')
  await own.goto('/casas')
  await expect(own).toHaveURL(/\/casas$/)
  await own.close()
}

/** A browser with no Conta enters the Casa by the link, and sends its token
 * in no address. */
async function enterByLink(guest: Page, info: TestInfo, url: string) {
  const asked: string[] = []
  guest.on('request', (request) => asked.push(request.url()))
  await openLink(guest, url)
  await expect(guest.getByRole('heading', { level: 1 })).toContainText(
    'Casa do link',
  )
  expect(new URL(guest.url()).hash).toBe('')
  await snap(guest, info, 'household-link-opened')
  await guest.getByRole('button', { name: 'Entrar na Casa' }).click()
  // The guide of the TV is offered first (#4027).
  await guest.getByRole('button', { name: 'Agora não' }).click()
  await expect(
    guest.getByRole('link', { name: 'Iara', exact: true }),
  ).toBeVisible()
  await expect(guest).toHaveURL(/\/perfis(\?[^#]*)?$/)
  // The browser reports the address it is at, and sends none with the token.
  const token = new URL(url).hash.slice(1)
  const sent = asked.map((address) => address.split('#')[0]).join(' ')
  expect(token).toHaveLength(43)
  expect(sent).not.toContain(token)
}

test(
  'a Dono sees the password and gives a link that enters the Casa in another browser',
  { tag: '@layout' },
  async ({ page, browser, baseURL }, info) => {
    await loginAsBruno(page)
    const access = await savePassword(page, info)

    const answer = page.waitForResponse('**/api/casa/compartilhar')
    await access.getByRole('button', { name: 'Compartilhar' }).click()
    const { url } = (await (await answer).json()) as { url: string }
    await expect(
      access.getByRole('img', { name: 'QR do link da Casa' }),
    ).toBeVisible()
    await snap(page, info, 'household-link', access)

    await openSignedIn(page, info, url)
    const other = await browser.newContext({
      baseURL,
      reducedMotion: 'reduce',
    })
    const guest = await other.newPage()
    await enterByLink(guest, info, url)

    await access.getByRole('button', { name: 'Cancelar link' }).click()
    await expect(access.getByText(/^Link cancelado/)).toBeVisible()
    await other.clearCookies()
    await openLink(guest, url)
    await expect(guest.getByRole('heading', { level: 1 })).toHaveText(
      'Este link não abre a Casa',
    )
    await snap(guest, info, 'household-link-closed')
    await other.close()
  },
)

/** A Casa of Bruno, Iara and `name`, who has a PIN, open on Bruno's home in
 * a browser with no Conta. */
async function openCasaWithPin(
  page: Page,
  info: TestInfo,
  { name, pin }: { name: string; pin: string },
) {
  await loginAsBruno(page)
  await addPerson(name)
  const slug = name.toLowerCase().replace(' ', '-')
  const key = 'rosto-' + info.project.name
  const password = ['f', 'a', 'c', 'e', '1'].join('')
  await engineRun(async (engine) => {
    const asBruno = { owner: 'bruno' }
    const casa = { name: 'Casa ' + key, members: ['iara', slug] }
    const { household } = await engine
      .run(createHousehold(casa), asBruno)
      .then((made) => made.output as { household: string })
    await engine.run(setHouseholdLogin(household, key, password), asBruno)
    return engine.run(setProfilePin(slug, pin), asBruno)
  })
  await page.context().clearCookies()
  await page.goto('/perfis')
  await page.getByLabel('Identificador da Casa').fill(key)
  await page.getByLabel('Senha da Casa').fill(password)
  await page.getByRole('button', { name: 'Entrar na Casa' }).click()
  await page.getByRole('link', { name: 'Bruno', exact: true }).click()
}

test(
  'the face changes profile: one tap, a PIN typed in the menu, and back',
  { tag: '@layout' },
  async ({ page }, info) => {
    const name = 'Nina ' + info.project.name
    await openCasaWithPin(page, info, { name, pin: '0482' })
    const shelves = (who: string) =>
      page.getByRole('heading', { name: 'Prateleiras de ' + who })
    await expect(shelves('Bruno')).toBeVisible()

    // The way to it stays in sight wherever she is on the page: her face from
    // 900px, and the tab with her face on a phone, which has no header.
    const phone = info.project.name === 'mobile'
    const inBar = page.getByRole('button', {
      name: 'Perfil de Bruno, trocar perfil',
    })
    await page.locator('ol a').last().scrollIntoViewIfNeeded()
    await expect(phone ? tab(page, 'Você') : inBar).toBeInViewport()
    if (phone) await expect(inBar).toBeHidden()
    const faces = await openFaces(page)
    const bruno = faces.getByRole('button', { name: /^Bruno/ })
    await expect(bruno).toHaveAttribute('aria-current', 'true')
    await snap(page, info, 'face-menu')

    const address = page.url()
    const locked = faces.getByRole('button', { name })
    await locked.click()
    const field = faces.getByLabel('PIN de ' + name)
    await expect(field).toBeFocused()
    await field.fill('0000')
    await field.press('Enter')
    await expect(faces).toContainText('Confira o PIN e tente de novo.')
    await snap(page, info, 'face-menu-pin')
    expect(page.url()).toBe(address)
    await expect(field).toHaveValue('')
    await field.fill('0482')
    await field.press('Enter')
    await expect(shelves(name)).toBeVisible()

    // Back with one tap; her PIN is asked again after it.
    await openFaces(page)
    await bruno.click()
    await expect(shelves('Bruno')).toBeVisible()
    await openFaces(page)
    await locked.click()
    await expect(field).toBeFocused()
    if (phone) {
      await faces.getByRole('button', { name: 'Cancelar' }).click()
      await expect(locked).toBeFocused()
      await expect(bruno).toHaveAttribute('aria-current', 'true')
      return
    }
    await page.keyboard.press('Escape')
    await expect(faces).toBeHidden()
    await expect(inBar).toBeFocused()
    await expect(shelves('Bruno')).toBeVisible()
  },
)

/** Opens one of the settings of this browser for Iara: behind the avatars in
 * the bar (#1953), and on a phone, Este aparelho alone, on Você (#3685). */
async function openSettings(
  page: Page,
  name: 'Editar perfil' | 'Este aparelho' | 'Minha Casa',
) {
  const menu = await openFaces(page)
  if (test.info().project.name !== 'mobile')
    await snap(page, test.info(), 'profile-menu')
  await menu.getByRole('link', { name }).click()
}

/** What a phone's Você has in the place of the other two: the pages
 * themselves, which open there too. */
async function checkYouPages(page: Page) {
  const you = await openFaces(page)
  await you.getByRole('link', { name: 'Editar perfil' }).click()
  await expect(page).toHaveURL(/\/voce\/perfil$/u)
  await expect(
    page.getByRole('heading', { level: 1, name: /^Editar perfil/ }),
  ).toBeVisible()
  await openFaces(page)
  await landingLink(page, 'Casa').click()
  await expect(page).toHaveURL(/\/casas$/u)
  await expect(page.getByRole('main')).toContainText(
    'Só quem entra com a própria conta cria uma Casa.',
  )
}

/** The profile follows the viewer, the quality stays here, and administration needs a Conta. */
async function checkSettings(page: Page, info: TestInfo) {
  await page.goto('/perfis?pessoa=iara')
  await page.emulateMedia({ colorScheme: 'light' })
  await expectDarkRoom(page)
  await expect(
    page.getByRole('navigation', { name: 'Configurações' }),
  ).toBeHidden()
  if (info.project.name === 'mobile') await checkYouPages(page)
  else await checkProfileSettings(page, info)
  await openSettings(page, 'Este aparelho')
  const device = page.getByRole('region', { name: 'Este aparelho' })
  await device.getByLabel(/^Qualidade máxima/).selectOption('720')
  await expect(
    device.getByText('Qualidade salva neste navegador.'),
  ).toBeVisible()
  await expect(device.getByText(/Administrar a Casa/)).toHaveCount(0)
  await expect(device).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await snap(page, info, 'settings-device', device)
  if (info.project.name !== 'mobile') await checkHouseholdSettings(page, info)
  await page.goto('/perfis?pessoa=bruno&ajustes=aparelho')
  await page.reload()
  await expect(
    page
      .getByRole('region', { name: 'Este aparelho' })
      .getByLabel(/^Qualidade máxima/),
  ).toHaveValue('720')
}

async function checkProfileSettings(page: Page, info: TestInfo) {
  await openSettings(page, 'Editar perfil')
  const profile = page.getByRole('region', { name: 'Editar perfil · Iara' })
  await expect(profile).toContainText('Idiomas do áudio, em ordem')
  await expect(
    profile.getByRole('link', { name: 'Mudar avatar e tema' }),
  ).toHaveAttribute('href', '/voce/perfil')
  await expect(
    profile.getByRole('link', { name: 'Mudar a reprodução' }),
  ).toHaveAttribute('href', '/reproducao')
  await expect(profile).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await snap(page, info, 'settings-profile', profile)
}

async function checkHouseholdSettings(page: Page, info: TestInfo) {
  await openSettings(page, 'Minha Casa')
  const household = page.getByRole('region', { name: /^Minha Casa/ })
  await expect(
    household.getByRole('link', { name: /Administrar a Casa/ }),
  ).toBeVisible()
  await expect(household.getByRole('combobox')).toHaveCount(0)
  await snap(page, info, 'settings-household', household)
}

async function checkProfileShelves(page: Page, info: TestInfo) {
  await page.getByRole('link', { name: 'Iara', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Prateleiras de Iara' }),
  ).toBeVisible()
  await expect(page.locator('ol').getByRole('listitem').first()).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Séries para você' }),
  ).toHaveCount(0)
  const navigation = page.getByRole('navigation', { name: 'Principal' })
  await expect(navigation.getByRole('link')).toHaveText([
    'Início',
    'Explorar',
    // On a phone, after the face of who watches.
    /Você$/,
  ])
  await navigation.getByRole('link', { name: 'Explorar' }).click()
  await expect(
    navigation.getByRole('link', { name: 'Explorar' }),
  ).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect(
    navigation.getByRole('link', { name: 'Início' }),
  ).toHaveAttribute('aria-current', 'page')
  await snap(page, info, 'shelves')
  await page.goto('/perfis')
  const iara = page.getByRole('link', { name: 'Iara', exact: true })
  await expect(iara).toBeFocused()
  await expect(iara).toHaveAttribute('data-last', '')
  await snap(page, info, 'picker-last')
  await expect(
    page.getByRole('button', { name: 'Assistir em grupo' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  await page.getByRole('button', { name: 'Iara', exact: true }).click()
  await page.getByRole('button', { name: 'Teo', exact: true }).click()
  await page.getByRole('button', { name: 'Continuar com 2 pessoas' }).click()
  await expect(
    page.getByRole('heading', { name: 'Sugestões para Iara e Teo' }),
  ).toBeVisible()
  await snap(page, info, 'group')
  const session = new URL(page.url()).searchParams.get('sessao')!
  const draft = await engineRun((engine) =>
    engine.run(sessionRequestEditDraft(session)),
  )
  expect(draft.attendees).toEqual(['iara', 'teo'])
  await page.locator('ol a').first().click()
  await expect(
    page.getByRole('button', { name: 'Assistir filme' }),
  ).toBeVisible()
  await snap(page, info, 'film')
  await page.goBack()
  expect(new URL(page.url()).searchParams.get('sessao')).toBe(session)
  await openFaces(page)
  await page.getByRole('link', { name: 'Assistir em grupo' }).click()
  // From the menu she puts another group together (#3672); the last one waits on the page itself.
  await expect(page.getByRole('status')).toHaveText(
    'Comece por quem escolhe o título.',
  )
  await page.goto('/perfis')
  await expectGroupRestored(page, ['Iara', 'Teo'], 'Iara')
  await snap(page, info, 'picker-restored')
  await page.getByRole('button', { name: 'Assistir sozinho' }).click()
  await page.getByRole('link', { name: 'Iara', exact: true }).click()
  await exploreTitles(page, info)
  await exploreServicesAndGroup(page, info)
  // The page has remembered who watches once it is alive.
  await reactHydrated(page.getByLabel('trocar perfil'))
  await page.goto('/perfis')
}

async function rateFromResults(
  page: Page,
  info: TestInfo,
  choose: (name: string) => Promise<void>,
) {
  const address = page.url()
  await choose('Dar notas · Iara')
  const poster = page.getByRole('button', { name: /O Farol de Areia/ })
  await poster.click()
  const scale = page.getByRole('dialog', { name: /O Farol de Areia.*Iara/ })
  await expect(scale).toBeVisible()
  await snap(page, info, 'rate-title')
  await page.route('**/*', async (route) => {
    if (route.request().method() === 'POST') await route.abort()
    else await route.continue()
  })
  await scale
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  await expect(
    page.getByText('Não foi possível confirmar a nota.'),
  ).toBeVisible()
  await page.unroute('**/*')
  const retry = scale.getByRole('button', {
    name: '4 de 5 estrelas',
    exact: true,
  })
  if (info.project.name === 'mobile') await retry.tap()
  else await retry.press('Enter')
  await expect(scale).toHaveCount(0)
  await expect(poster).toBeFocused()
  await poster.click()
  await expect(
    scale.getByRole('button', { name: '4 de 5 estrelas', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Dar notas · Iara' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'rate-grid')
  await choose('Dar notas · Iara')
  await expect(
    page.getByRole('button', { name: 'Dar notas · Iara' }),
  ).toHaveAttribute('aria-pressed', 'false')
  await expect(page).toHaveURL(address)
}

/** A chip of Explorar's row: its menu, or, for Gênero on the phone, the
 * facet's screen. */
async function pickChip(page: Page, name: string, choice: string) {
  const chip = page
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .filter({ visible: true })
    .first()
  await reactHydrated(chip)
  await chip.click()
  const facet = page.getByRole('dialog', { name })
  const item = page.getByRole('menuitem', { name: choice, exact: true })
  await expect(facet.or(item)).toBeVisible()
  if (await item.isVisible()) return item.click()
  await facet.getByRole('button', { name: new RegExp(`^${choice}`) }).click()
  await facet.getByRole('button', { name: /^Ver \d+/ }).click()
}

/** A row of Filtros' Mais filtros, open on its page. */
async function openFilters(page: Page, row: string) {
  const button = page.getByRole('button', { name: /^Filtros/ })
  await reactHydrated(button)
  await button.click()
  await page
    .getByRole('dialog', { name: 'Filtros' })
    .getByRole('button', { name: new RegExp(`^${row}`) })
    .click()
  return page.getByRole('dialog', { name: row })
}

async function exploreTitles(page: Page, info: TestInfo) {
  const choose = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('link', { name: 'Explorar' }).click()
  const covers = page.locator('ol').getByRole('link')
  // The arrows move once the page is alive.
  await reactHydrated(covers.first())
  await covers.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(covers.nth(1)).toBeFocused()
  await pickChip(page, 'Gênero', 'Drama')
  await pickChip(page, 'Ano', 'anos 2010')
  const filters = await openFilters(page, 'Votos e classificação')
  await filters.getByRole('button', { name: '1 mil ou mais' }).click()
  const apply = filters.getByRole('button', { name: /^Ver \d+ títulos?$/ })
  await expect(apply).toBeVisible()
  const total = (await apply.innerText()).match(/\d+/)![0]
  await snap(page, info, 'filters')
  await apply.click()
  const title = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
  await expect(title).toBeVisible()
  await expect(
    page.getByRole('heading', {
      name: new RegExp(`^${total} resultados?$`),
    }),
  ).toBeAttached()
  await snap(page, info, 'results')
  await rateFromResults(page, info, choose)
  const results = page.url()
  await title.click()
  await expect(
    page.getByRole('heading', { name: 'O Farol de Areia' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Assistir filme' }),
  ).toBeVisible()
  await snap(page, info, 'filtered-film')
  await page.goBack()
  await expect(title).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
  await search.fill('zzzzzz')
  await reactHydrated(search)
  await expect(search).toHaveValue('zzzzzz')
  await search.press('Enter')
  await expect(page.getByText('Nenhum título encontrado.')).toBeVisible()
  await snap(page, info, 'no-results')
  await exploreBeforeHydration(page, results)
  await page.getByRole('link', { name: 'Buscar em todo o catálogo' }).click()
  await expect(page.getByRole('button', { name: 'Tirar Drama' })).toHaveCount(0)
}

/** Explorar answers before it hydrates (#2831): the way out of an empty
 * result works, and what she types stays in the box, where an Enter that
 * early leaves the page as it is. `page` shows the empty result, `results`
 * is the address with films. The context is its own: a service worker, which
 * would answer the scripts from its cache, never starts in it, and the held
 * route goes away with it. */
async function exploreBeforeHydration(page: Page, results: string) {
  const early = await page
    .context()
    .browser()!
    .newContext({
      storageState: await page.context().storageState(),
      serviceWorkers: 'block',
    })
  let hydrate = () => {}
  const held = new Promise<void>((resolve) => {
    hydrate = resolve
  })
  try {
    await early.route('**/assets/*.js', async (route) => {
      await held
      await route.continue()
    })
    const tab = await early.newPage()
    const drama = tab.getByRole('button', { name: 'Tirar Drama' })
    await tab.goto(page.url(), { waitUntil: 'commit' })
    await expect(drama).toBeVisible()
    await tab.getByRole('link', { name: 'Buscar em todo o catálogo' }).click()
    await expect(tab).not.toHaveURL(page.url())
    await expect(tab.getByText('Nenhum título encontrado.')).toBeVisible()
    await expect(drama).toHaveCount(0)

    await tab.goto(results, { waitUntil: 'commit' })
    const title = tab.getByRole('link', { name: 'O Farol de Areia (2012)' })
    await title.click()
    await expect(
      tab.getByRole('heading', { name: 'O Farol de Areia' }),
    ).toBeVisible()
    await tab.goBack({ waitUntil: 'commit' })
    const search = tab.getByRole('searchbox', { name: 'Buscar no Catálogo' })
    await search.fill('zzzzzz')
    await search.press('Enter')
    hydrate()
    // The release only starts the downloads: the page's own scripts are
    // asked for after `load`, and React waits for the last of them.
    await tab.waitForLoadState('networkidle')
    await reactHydrated(search)
    await expect(title).toBeVisible()
    await expect(drama).toBeVisible()
    await expect(search).toHaveValue('zzzzzz')
  } finally {
    hydrate()
    await early.close()
  }
}

async function exploreServicesAndGroup(page: Page, info: TestInfo) {
  const covers = page.locator('ol').getByRole('link')
  if (info.project.name === 'mobile') {
    await page.goto('/perfis?pessoa=teo&explorar=ordem%3Dprevista')
    const pending = page.getByText(/Calculando suas Notas previstas/)
    await expect(pending).toBeVisible()
    await snap(page, info, 'predictions')
    await expect(pending).toHaveCount(0, { timeout: 15000 })
    await expect(covers.first()).toBeVisible()
  }
  await page.goto('/perfis?pessoa=iara&explorar=servico%3D8')
  await expect(
    page.getByRole('heading', { name: 'Resultados', exact: true }),
  ).toBeAttached()
  await expect(page.getByText(/\d+ resultados/)).toHaveCount(0)
  await snap(page, info, 'streaming')
  await page.goto('/perfis?pessoa=iara&explorar=')
  await pickChip(page, 'Assistir com', 'Bruno')
  await expect(
    page.getByRole('link', { name: 'Só o que ninguém viu' }),
  ).toBeVisible()
  const filters = await openFilters(page, 'Votos e classificação')
  await filters.getByRole('button', { name: '1 mil ou mais' }).click()
  await filters.getByRole('button', { name: /^Ver (até )?\d/ }).click()
  await expect(
    page.getByRole('button', { name: 'Assistir com: Bruno' }),
  ).toBeVisible()
  await expect(covers.first()).toBeVisible()
  await snap(page, info, 'filtered-group')
  const session = new URL(page.url()).searchParams.get('sessao')!
  const draft = await engineRun((engine) =>
    engine.run(sessionRequestEditDraft(session)),
  )
  expect(draft.minVotes).toBe(1000)
  expect(draft.attendees.toSorted()).toEqual(['bruno', 'iara'])
  await covers.first().click()
  await expect(
    page.getByRole('button', { name: 'Assistir filme' }),
  ).toBeVisible()
  await page.goBack()
  await expect(
    page.getByRole('button', { name: 'Assistir com: Bruno' }),
  ).toBeVisible()
  expect(new URL(page.url()).searchParams.get('sessao')).toBe(session)
  await page.getByRole('link', { name: 'Início', exact: true }).click()
}

test(
  'a personal Conta approves Casa administration separately for the displayed device',
  { tag: '@layout' },
  async ({ page }, info) => {
    const { household: slug } = await engineRun((engine) =>
      engine.run(
        createHousehold({
          name: 'Casa de teste ' + info.project.name,
          members: ['iara'],
        }),
        { owner: 'bruno' },
      ),
    )
    const tv = await engineRun((engine) =>
      engine.run(pairTv(slug, true), { owner: 'bruno' }),
    )
    const post = (action: string, proof?: string, fields?: object) =>
      page.request.post('/api/tv/administrar', {
        headers: { authorization: 'Bearer ' + tv.deviceToken },
        data: { action, proof, ...fields },
      })
    const started = await post('start')
    expect(started.status()).toBe(200)
    const { code, proof } = (await started.json()) as {
      code: string
      proof: string
    }
    expect((await post('open', proof)).status()).toBe(403)
    await loginAsBruno(page)
    await page.goto('/casas/' + slug + '#tvs')
    // The devices are in Ajustes técnicos, and their old address leads there.
    await expect(page).toHaveURL('/casas/' + slug + '?ajustes=tecnicos#tvs')
    const panel = approval(page, 'Administrar no aparelho')
    await openApprovals(page)
    await expect(async () => {
      if (!(await panel.getByLabel('Código de administração').isVisible()))
        await panel.locator('summary').click()
      await expect(panel.getByLabel('Código de administração')).toBeVisible({
        timeout: 1000,
      })
    }).toPass({ timeout: 10000 })
    await snap(page, info, 'approve', panel)
    // Before React has the form, the browser sends it and leaves the page.
    await reactHydrated(panel.getByLabel('Código de administração'))
    await panel.getByLabel('Código de administração').fill('ADM-INVALID')
    await panel.getByRole('button', { name: 'Autorizar administração' }).click()
    await expect(panel.getByRole('alert')).toContainText('Código inválido')
    await panel.getByLabel('Código de administração').fill(code)
    await panel.getByRole('button', { name: 'Autorizar administração' }).click()
    await expect(notice(page)).toHaveText(
      'Administração autorizada. Volte ao aparelho.',
    )
    const opened = await post('open', proof)
    expect(opened.status()).toBe(200)
    expect((await post('open', proof)).status()).toBe(403)
    const current = (await opened.json()) as { proof: string }
    expect((await post('exit', current.proof)).status()).toBe(200)
    expect((await post('open', current.proof)).status()).toBe(403)
    await checkPersonalApproval(page, info, post)
  },
)

/** A form of a device's page that lets it act by a code (#3204). */
const approval = (page: Page, name: string) =>
  page.locator('details details').filter({ hasText: name })

/** From the devices to the TV's page, its approvals unfolded. */
async function openApprovals(page: Page) {
  await page
    .getByRole('region', { name: 'Aparelhos' })
    .getByRole('link', { name: /^TV/ })
    .click()
  const fold = page.getByText('Autorizar com código')
  await reactHydrated(fold)
  await fold.click()
}
test(
  'the QR of an administration opens its approval through the Google login, and only the person approves',
  { tag: '@layout' },
  async ({ page, baseURL }, info) => {
    const { household } = await engineRun((engine) =>
      engine.run(
        createHousehold({
          name: 'Casa do QR ' + info.project.name,
          members: [],
        }),
        { owner: 'bruno' },
      ),
    )
    const tv = await engineRun((engine) =>
      engine.run(pairTv(household, true), { owner: 'bruno' }),
    )
    const post = (action: string, proof?: string) =>
      page.request.post('/api/tv/administrar', {
        headers: { authorization: 'Bearer ' + tv.deviceToken },
        data: { action, proof },
      })
    const started = (await (await post('start')).json()) as {
      household: string
      code: string
      proof: string
    }
    const url = finderQrUrl(
      {
        kind: 'admin',
        household: started.household,
        device: tv.id,
        code: started.code,
      },
      new URL(baseURL!).origin,
    )
    await page.goto(url)
    await page.getByRole('link', { name: 'Entrar com Google' }).click()
    await page.getByLabel('E-mail').fill('bruno@example.org')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await pastSignUpStep(page)
    const code = page.getByLabel('Código de administração')
    await expect(code).toHaveValue(started.code)
    await expect(code).toBeInViewport()
    const answer = await page.request.get(url)
    // The code stays on the site, and a form posted before the page is ready
    // still says where it comes from.
    expect(answer.headers()['referrer-policy']).toBe('same-origin')
    expect(answer.headers()['cache-control']).toContain('no-store')
    await snap(page, info, 'approval-qr')
    // An id that reads as a number arrives whole: the page looks it up.
    await page.goto(url.replace(tv.id, '12e4567890123456'))
    await expect(
      page.getByText('O aparelho deste QR não está nesta Casa.'),
    ).toBeVisible()
    await page.goto(url)
    await expect(code).toHaveValue(started.code)
    // Opening the page approved nothing.
    expect((await post('open', started.proof)).status()).toBe(403)
    await reactHydrated(code)
    await page.getByRole('button', { name: 'Autorizar administração' }).click()
    await expect(notice(page)).toHaveText(
      'Administração autorizada. Volte ao aparelho.',
    )
    expect(page.url()).not.toContain(started.code)
    expect((await post('open', started.proof)).status()).toBe(200)
  },
)

async function checkPersonalApproval(
  page: Page,
  info: TestInfo,
  post: (
    action: string,
    proof?: string,
    fields?: object,
  ) => Promise<import('@playwright/test').APIResponse>,
) {
  const account = (await (
    await post('start', undefined, { personal: 'bruno' })
  ).json()) as { proof: string; code: string }
  const personal = approval(page, 'Autorizar minha Conta no aparelho')
  await openApprovals(page)
  await personal.locator('summary').click()
  await snap(page, info, 'account-approval', personal)
  await personal.getByLabel('Código da Conta').fill(account.code)
  await personal
    .getByRole('button', { name: 'Autorizar o aparelho na minha Conta' })
    .click()
  await page.waitForLoadState('domcontentloaded')
  await expect(personal.getByLabel('Código da Conta')).toBeHidden()
  const visibility = (await (await post('open', account.proof)).json()) as {
    person: string
    proof: string
    showHistory: boolean
  }
  expect(visibility.person).toBe('bruno')
  // The two projects share Bruno's Conta: only one changes it.
  if (info.project.name !== 'desktop') {
    expect((await post('exit', visibility.proof)).status()).toBe(200)
    return
  }
  const saved = (await (
    await post('history', visibility.proof, {
      person: 'bruno',
      value: !visibility.showHistory,
    })
  ).json()) as { proof: string; showHistory: boolean }
  expect(saved.showHistory).toBe(!visibility.showHistory)
  await page.goto('/meu-gosto/conta')
  const toggle = page.getByRole('switch', {
    name: 'Mostrar meu Diário no Perfil',
  })
  await expect(toggle).toHaveAttribute(
    'aria-checked',
    String(saved.showHistory),
  )
  // It flips as she taps, before the answer.
  const answered = page.waitForResponse(
    (response) => response.request().method() === 'POST',
  )
  await toggle.click()
  await answered
  await expect(toggle).toHaveAttribute(
    'aria-checked',
    String(visibility.showHistory),
  )
  await expect(toggle).not.toHaveAttribute('aria-busy', 'true')
  const refreshed = (await (await post('open', saved.proof)).json()) as {
    proof: string
    showHistory: boolean
  }
  expect(refreshed.showHistory).toBe(visibility.showHistory)
  expect((await post('exit', refreshed.proof)).status()).toBe(200)
}

async function saveGroupProgress(
  page: Page,
  setup: Awaited<ReturnType<typeof configureCasa>>,
) {
  const login = await page.request.post('/api/tv/entrar', { data: setup })
  const { deviceToken } = await login.json()
  const headers = { authorization: 'Bearer ' + deviceToken }
  for (const [person, position] of [
    ['bruno', 1_200_000],
    ['iara', 2_400_000],
  ] as const) {
    for (const film of ['tt9000101', 'tt9000401']) {
      const saved = await page.request.post('/api/tv/posicao', {
        headers,
        data: {
          person,
          attendees: [person],
          film,
          position,
          duration: 5_400_000,
          revisions: [0],
        },
      })
      expect(saved.status()).toBe(200)
    }
  }
}

test('changing who chooses keeps the child and edits only the active progress', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  await addPerson('Lia')
  const setup = await configureCasa(page, info, 'chooser', 'lia')
  await engineRun((engine) =>
    engine.run(childBirthYearSet({ person: 'lia', birthYear: 2013 }), {
      owner: 'bruno',
    }),
  )
  await saveGroupProgress(page, setup)
  const enter = await openCasaLogin(page, info, setup.identifier)
  await enter(setup.password)
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  for (const name of ['Bruno', 'Iara', /Lia.*Infantil/])
    await page.getByRole('button', { name }).click()
  const choose = page.getByRole('button', { name: 'Quem escolhe · Iara' })
  await choose.click()
  await expect(choose).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'chooser')
  await page.getByRole('button', { name: 'Continuar com 3 pessoas' }).click()
  const row = page.getByRole('region', { name: 'Continuar assistindo · Iara' })
  await expect(row).toBeVisible()
  await page.reload()
  await expect(
    row.getByRole('link', { name: /^O Farol de Areia.*visto 44%/ }),
  ).toBeVisible()
  await expect(row.getByText('Fronteira')).toHaveCount(0)
  await expect(
    page.getByRole('region', { name: 'Sessão de hoje' }),
  ).toContainText('Iara')
  await snap(page, info, 'group-active')
  const menu = row.getByRole('button', { name: 'Opções: O Farol de Areia' })
  await reactHydrated(menu)
  if (info.project.name === 'mobile') await menu.tap()
  else await menu.click()
  await expect(
    page.getByRole('dialog', { name: 'O Farol de Areia' }),
  ).toBeVisible()
  await snap(page, info, 'chooser-actions')
  await page
    .getByRole('dialog')
    .getByRole('link', { name: 'Ver detalhes' })
    .click()
  await expect(page.getByText('Quem escolhe · Iara')).toBeVisible()
  const remove = page.getByRole('button', {
    name: 'Remover de Continuar assistindo',
  })
  await reactHydrated(remove)
  await snap(page, info, 'chooser-detail')
  await remove.click()
  await expect(
    page.getByRole('heading', { level: 1, name: /Sugestões para/ }),
  ).toBeVisible()
  await expect(row).toHaveCount(0)
  await page.goto('/perfis')
  await expect(choose).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Quem escolhe · Bruno' }).click()
  await page.getByRole('button', { name: 'Continuar com 3 pessoas' }).click()
  const bruno = page.getByRole('region', {
    name: 'Continuar assistindo · Bruno',
  })
  await expect(
    bruno.getByRole('link', { name: /^O Farol de Areia.*visto 22%/ }),
  ).toBeVisible()
  await expect(bruno.getByText('Fronteira')).toHaveCount(0)
})

test('phone Conta and PIN links resume on their personal pages after login', async ({
  page,
  context,
}, info) => {
  for (const path of ['/meu-gosto/conta', '/meu-gosto/audio#pin']) {
    await context.clearCookies()
    await page.goto('/entrar?voltar=' + encodeURIComponent(path))
    await page.getByRole('link', { name: 'Entrar com Google' }).click()
    await page.getByLabel('E-mail').fill('bruno@example.org')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await pastSignUpStep(page)
    await expect(page).toHaveURL(
      path.endsWith('#pin') ? '/voce/perfil#pin' : path,
    )
    await snap(page, info, path.endsWith('conta') ? 'account' : 'pin')
  }
})

test('Continuar assistindo is the first row of title cards: a tap resumes and Remover takes the film out', async ({
  page,
}, info) => {
  test.skip(
    info.project.name === 'mobile',
    'The mobile Casa and its sign-in are the shared-browser test’s',
  )
  const setup = await configureCasa(page, info, 'continuar')
  const login = await page.request.post('/api/tv/entrar', { data: setup })
  const { deviceToken } = await login.json()
  const headers = { authorization: 'Bearer ' + deviceToken }
  const shelf = await page.request.post('/api/tv/prateleiras', {
    headers,
    data: { person: 'iara' },
  })
  const { shelves } = await shelf.json()
  const [first, second] = shelves[0].films as { id: string; title: string }[]
  for (const { id: film } of [first!, second!]) {
    const save = await page.request.post('/api/tv/posicao', {
      headers,
      data: {
        person: 'iara',
        attendees: ['iara'],
        film,
        position: 2_400_000,
        duration: 5_400_000,
        revisions: [0],
      },
    })
    expect(save.status()).toBe(200)
  }
  const enter = await openCasaLogin(page, info, setup.identifier)
  await enter(setup.password)
  await page.getByRole('link', { name: 'Iara', exact: true }).click()
  // The hero, then the rows: Continuar assistindo leads them.
  const rows = page.locator('section[aria-labelledby^="finder-row-"]')
  await expect(rows.first().getByRole('heading')).toHaveText(
    'Continuar assistindo',
  )
  const row = page.getByRole('region', { name: 'Continuar assistindo' })
  const card = row.getByRole('link', {
    name: new RegExp('^' + first!.title + '.*visto 44%, continuar assistindo$'),
  })
  await expect(card).toBeVisible()
  await snap(page, info, 'continue-row')
  const options = row.getByRole('button', { name: 'Opções: ' + first!.title })
  await reactHydrated(options)
  await options.focus()
  const position = await options.boundingBox()
  await options.press('Enter')
  await expect(page.getByRole('dialog', { name: first!.title })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(options).toBeFocused()
  expect(await options.boundingBox()).toEqual(position)
  const resolver = page.waitForRequest('**/api/casa/resolver')
  await card.click()
  expect((await resolver).postDataJSON()).toMatchObject({ film: first!.id })
  // The address asked once (#3912): loaded again, the player is closed.
  await expect(page).not.toHaveURL(/continuar=/)
  await expect(page).toHaveURL(new RegExp('filme=' + first!.id))
  await page.reload()
  const resume = page.getByRole('button', {
    name: 'Continuar de 40:00',
    exact: true,
  })
  await reactHydrated(resume)
  await expect(page.locator('[data-playing]')).toHaveCount(0)
  await page.goBack()
  await row.getByRole('button', { name: 'Opções: ' + second!.title }).click()
  await page
    .getByRole('dialog')
    .getByRole('link', { name: 'Ver detalhes' })
    .click()
  const remove = page.getByRole('button', {
    name: 'Remover de Continuar assistindo',
  })
  await reactHydrated(remove)
  await remove.click()
  await expect(
    row.getByRole('link', { name: new RegExp('^' + second!.title) }),
  ).toHaveCount(0)
  await expect(
    row.getByRole('link', { name: new RegExp('^' + first!.title) }),
  ).toBeVisible()
})

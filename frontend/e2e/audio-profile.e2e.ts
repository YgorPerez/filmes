import type { Locator, Page, BrowserContext, TestInfo } from '@playwright/test'
// Finder TV's per-Pessoa audio and subtitle preferences (#1811): edit in
// Reprodução, save through the page, and read the same profile from engine.

import {
  setHouseholdLogin,
  audioProfile,
  type PlaybackProfile,
} from '@filmes/engine'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import {
  addOwner,
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  openVia,
  ownCasa,
  snap,
  test,
  engineRun,
  inventNames,
  type OwnCasa,
} from './support'

const browserQuality = (page: Page) =>
  page.getByLabel(/^Qualidade máxima neste navegador/)

const savedProfile = async () =>
  (
    await engineRun((engine) =>
      engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
    )
  ).profile

/** Editar perfil (#2961), a row of Você. */
async function chooseAvatarAndTheme(page: Page, info: TestInfo) {
  await openVia(page, 'Você', 'Editar perfil')
  await expect(page).toHaveURL(/\/voce\/perfil$/u)
  await page.getByText('Trocar avatar').click()
  await page.getByText('Raposa', { exact: true }).click()
  await expect(page.getByText('Avatar salvo.')).toBeVisible()
  await page.getByLabel('Tema no celular e na web').selectOption('dark')
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await snap(page, info, 'my-profile')
}

/** The two names of a title (#4187): chosen in Editar perfil, read on its
 * page. */
async function chooseTitleNames(page: Page, info: TestInfo) {
  inventNames('tt9000601', 'Small Miracles', 'Pequeños milagros')
  await page.goto('/filme/tt9000601')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pequenos Milagres' }),
  ).toBeVisible()
  await expect(
    page.getByRole('main').getByText('Pequeños milagros', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'title-default')
  await page.goto('/voce/perfil')
  await expect(
    page.getByText(
      'Se o principal for original ou romaji, o segundo será o brasileiro.',
      { exact: false },
    ),
  ).toBeVisible()
  const main = page.getByLabel('Nome principal')
  await expect(main).toHaveValue('brazilian')
  await main.selectOption('english')
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.getByLabel('Segundo nome').selectOption('brazilian')
  await expect
    .poll(async () => {
      const { titleNames } = await engineRun((engine) =>
        engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
      )
      return titleNames
    })
    .toEqual({ main: 'english', second: 'brazilian' })
  await page.reload()
  await expect(main).toHaveValue('english')
  await expect(page.getByLabel('Segundo nome')).toHaveValue('brazilian')
  await snap(page, info, 'title-names')
  await page.goto('/filme/tt9000601')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Small Miracles' }),
  ).toBeVisible()
  await expect(
    page.getByRole('main').getByText('Pequenos Milagres', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'title-names-page')
}

const audio = (page: Page) => page.getByRole('region', { name: 'Áudio' })
const audioItems = (page: Page) => audio(page).getByRole('listitem')
const addAudio = (page: Page) =>
  page.getByRole('combobox', { name: 'Adicionar idioma de áudio' })
const onlyThese = (page: Page) =>
  audio(page).getByRole('checkbox', { name: /^Só estes/ })
const AUDIO = [/^1\. Japonês/, /^2\. Inglês/]

/** Japanese, then English, and no other (#3937): put in order from the
 * keyboard alone. */
async function chooseAudio(page: Page) {
  await expect(onlyThese(page)).not.toBeChecked()
  await addAudio(page).selectOption('ja')
  const press = async (name: string) => {
    await audio(page).getByRole('button', { name }).focus()
    await page.keyboard.press('Enter')
  }
  await press('Remover Áudio original')
  await press('Subir Japonês')
  // "Subir" is gone at the top; the keyboard stays on the row.
  await expect(
    page.getByRole('button', { name: 'Remover Japonês' }),
  ).toBeFocused()
  await expect(audioItems(page)).toHaveText(AUDIO)
  await onlyThese(page).focus()
  await page.keyboard.press('Space')
}

async function setLanguages(page: Page) {
  const add = page.getByRole('combobox', {
    name: 'Adicionar idioma de legenda',
  })
  await add.selectOption('es')
  await add.selectOption('en')
  const list = page.getByRole('region', { name: 'Legendas' })
  await list.getByRole('button', { name: 'Subir Espanhol' }).click()
  await list.getByRole('button', { name: 'Subir Inglês' }).click()
}

test('Bruno saves his Finder TV audio and subtitle preferences', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  await page.goto('/meu-gosto')
  await expect(
    page.getByRole('link', { name: /Áudio e legendas|Reprodução/ }),
  ).toHaveCount(0)
  await openVia(page, 'Você', 'Reprodução')
  await expect(page).toHaveURL(/\/reproducao$/u)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Reprodução' }),
  ).toBeVisible()
  await chooseLanguages(page)
  await chooseAppearance(page, info)
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await expect(audioItems(page)).toHaveText(AUDIO)
  await snap(page, info, 'audio-profile')

  const profile: PlaybackProfile = {
    audioLanguages: ['ja', 'en'],
    onlyAudioLanguages: true,
    onlySubtitleLanguages: false,
    animeAudio: 'dubbed',
    preferredAudioLanguage: 'ja',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'es',
    subtitleFallbacks: ['en', 'pt-BR'],
    autoplay: false,
    autoSkip: true,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: false,
    subtitleSize: 'large',
    subtitleScale: 125,
    subtitleColor: '#FFEB3B',
    subtitleEdgeWidth: 100,
    subtitleEdgeColor: '#000000',
    subtitleBackgroundColor: '#000000',
    subtitleStyle: 'yellow',
    subtitleAutosync: false,
    subtitleEdge: 'shadow',
    subtitleBackground: 50,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  }
  expect(await savedProfile()).toEqual(profile)
  await browserQuality(page).selectOption('480')
  await expect(page.getByText('Qualidade salva neste navegador.')).toBeVisible()
  // This browser's own limit is not one of her preferences.
  expect(await savedProfile()).toEqual(profile)
  await chooseAvatarAndTheme(page, info)
  // The theme alone went, and every other setting kept its value (#2961).
  expect(await savedProfile()).toEqual({ ...profile, theme: 'dark' })
  await chooseTitleNames(page, info)
  const other = await browser.newContext()
  try {
    const second = await other.newPage()
    await loginAsBruno(second)
    await second.goto('/reproducao')
    await expect(audioItems(second)).toHaveText(AUDIO)
    await expect(onlyThese(second)).toBeChecked()
    await expect(second.getByLabel('Áudio de animes')).toHaveValue('dubbed')
    await expect(second.getByText('1. Espanhol')).toBeVisible()
    await expect(browserQuality(second)).toHaveValue('2160')
    await expect(second.getByLabel('Novo PIN')).toHaveCount(0)
    await second.goto('/voce/perfil')
    await expect(
      second.getByRole('main').locator('img[src="/avatares/fox.svg"]').first(),
    ).toBeVisible()
    await second.getByText('Trocar avatar').click()
    await expect(second.getByRole('radio', { name: 'Raposa' })).toBeChecked()
  } finally {
    await other.close()
  }
  await page.context().clearCookies()
  await addOwner('Lara', 'lara-settings@example.org')
  await loginAs(page, 'lara-settings@example.org')
  await page.goto('/reproducao')
  await expect(browserQuality(page)).toHaveValue('480')
  await expect(audioItems(page).first()).not.toContainText('Japonês')
  await page.context().setOffline(true)
  await addAudio(page).selectOption('it')
  const again = page.getByRole('button', { name: 'Tentar novamente' })
  await expect(again).toBeVisible()
  await snap(page, info, 'settings-retry')
  await page.context().setOffline(false)
  await again.click()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.reload()
  await expect(audioItems(page).last()).toContainText('Italiano')
})

async function chooseLanguages(page: Page) {
  const skip = page.getByRole('checkbox', {
    name: 'Pular aberturas e resumos automaticamente',
  })
  await expect(skip).not.toBeChecked()
  await skip.check()
  await chooseAudio(page)
  await page.getByLabel('Áudio de animes').selectOption('dubbed')
  await setLanguages(page)
  await page
    .getByRole('checkbox', {
      name: 'Só mostrar legendas quando o áudio não estiver no meu idioma',
    })
    .uncheck()
  const autosync = page.getByRole('checkbox', {
    name: 'Sincronizar automaticamente as legendas feitas para outra versão do vídeo',
  })
  await expect(autosync).toBeChecked()
  await autosync.uncheck()
  await page
    .getByRole('checkbox', {
      name: 'Reproduzir o próximo episódio automaticamente',
    })
    .uncheck()
  const quality = page.getByRole('combobox', { name: 'Qualidade', exact: true })
  await expect(quality).toHaveValue('0')
  await quality.selectOption('1080')
}

/** Aparência da legenda (#2045): a preset, then Personalizar, each step
 * drawn at once on the preview. */
async function chooseAppearance(page: Page, info: TestInfo) {
  const preview = page
    .getByRole('region', { name: 'Aparência da legenda' })
    .getByRole('img', { name: /^Prévia da legenda/ })
    .first()
  const cue = preview.locator('[data-cue]')
  await expect(preview).toHaveAccessibleName('Prévia da legenda: Padrão')
  // Transparent, however the browser writes `color-mix` at 0%.
  await expect(cue).toHaveCSS(
    'background-color',
    /\b0 0 0 \/ 0\)$|0, 0, 0, 0\)$/,
  )
  await page.getByRole('radio', { name: 'Amarelo clássico' }).check()
  await expect(cue).toHaveCSS('color', 'rgb(255, 235, 59)')
  const medium = await cue.evaluate((e) =>
    parseFloat(getComputedStyle(e).fontSize),
  )
  await page.getByRole('button', { name: 'Personalizar' }).click()
  const sheet = page.getByRole('dialog', { name: 'Personalizar legenda' })
  await checkCustomize(sheet, info)
  // Esc, as the phone's Back, closes the sheet alone and keeps the choices.
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(page).toHaveURL(/\/reproducao$/u)
  await expect(page.getByRole('button', { name: 'Personalizar' })).toBeFocused()
  await expect(preview).toHaveAccessibleName('Prévia da legenda: Personalizada')
  // Black at half opacity, however the browser writes `color-mix`.
  await expect(cue).toHaveCSS(
    'background-color',
    /\b0 0 0 \/ 0\.5\)$|0, 0, 0, 0\.5\)$/,
  )
  expect(
    await cue.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
  ).toBeCloseTo(medium * 1.25, 0)
}

/** In the sheet (#3369): "Voltar ao Padrão" undoes the choices before it,
 * and the arrows of the keyboard move a slider as a drag does. */
async function checkCustomize(sheet: Locator, info: TestInfo) {
  const line = sheet.locator('[data-cue]')
  await sheet.getByRole('radio', { name: 'Verde' }).check()
  await expect(line).toHaveCSS('color', 'rgb(139, 195, 74)')
  await sheet.getByRole('button', { name: 'Voltar ao Padrão' }).click()
  await expect(line).toHaveCSS('color', 'rgb(255, 181, 46)')
  await sheet.getByRole('radio', { name: 'Amarela' }).check()
  await sheet.getByRole('radio', { name: 'Sombra' }).check()
  const size = sheet.getByRole('slider', { name: 'Tamanho' })
  for (let step = 0; step < 10; step++) await size.press('ArrowRight')
  await expect(size).toHaveAttribute('aria-valuetext', '125%')
  await sheet.getByRole('slider', { name: 'Opacidade do fundo' }).fill('50')
  const page = sheet.page()
  await snap(page, info, 'subtitle-customize', sheet)
  const desktop = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  await snap(page, info, 'subtitle-customize-phone', sheet)
  await page.setViewportSize(desktop)
}

/** A face of the picker whose profile has a PIN. */
const withPin = (name: string) => new RegExp(name + '.*PIN')

test('a keeper protects a profile and switching viewers locks it again', async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000)
  const casa = await ownCasa()
  const { bruno, iara, household, as } = casa
  await loginAs(page, bruno.email)
  const settings = `/meu-gosto/audio?pessoa=${iara.person}#pin`
  await protectProfiles(page, info, casa)
  const identifier = 'sala-' + bruno.person
  const password = 'senha da sala compartilhada'
  await engineRun((engine) =>
    engine.run(setHouseholdLogin(household, identifier, password), as),
  )
  const personal = await context.cookies()
  await context.clearCookies()
  await page.goto('/perfis')
  await page.getByLabel('Identificador da Casa').fill(identifier)
  await page.getByLabel('Senha da Casa').fill(password)
  await page.getByRole('button', { name: 'Entrar na Casa' }).click()
  await expect(
    page.getByRole('link', { name: withPin(iara.name) }),
  ).toBeVisible()
  await snap(page, info, 'profiles-pin')
  await page.goto('/perfis?pessoa=' + iara.person)
  await expect(page.getByText('Prateleiras de ' + iara.name)).toHaveCount(0)
  const submit = async (pin: string) => {
    await page.getByLabel('PIN de ' + iara.name).fill(pin)
    await page.getByRole('button', { name: 'Desbloquear' }).click()
  }
  await submit('0000')
  await expect(page.getByRole('alert')).toContainText('Confira o PIN')
  await snap(page, info, 'unlock')
  await submit('0482')
  await expect(page.getByText('Prateleiras de ' + iara.name)).toBeVisible()
  await page.getByRole('link', { name: 'Explorar' }).click()
  await expect(
    page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Início', exact: true }).click()
  await expect(page.getByText('Prateleiras de ' + iara.name)).toBeVisible()
  // The page has remembered who watches once it is alive.
  await reactHydrated(page.getByLabel('trocar perfil'))
  await page.goto('/perfis')
  await checkCancelledSwitch(page, casa)
  await checkGroupUnlock(page, casa, submit)
  await resetGroupPin(page, { ...casa, personal, settings }, submit)
  // From the group's page, which is Bruno's: he chooses.
  const denied = await page.request.post('/api/casa/pin', {
    headers: {
      origin: new URL(page.url()).origin,
      [PAGE_PROFILE]: bruno.person,
    },
    form: { pessoa: iara.person, remover: 'sim' },
  })
  expect(denied.status()).toBe(403)
  await checkPinWait(page, { info, iara }, submit)
  await context.clearCookies()
  await loginAs(page, bruno.email)
  await page.goto(settings)
  await page.getByRole('button', { name: 'Remover PIN' }).click()
  await expect(page.getByText('PIN removido.')).toBeVisible()
})

/** After many wrong PINs, the page says how long until another (#3675). */
async function checkPinWait(
  page: Page,
  { info, iara }: { info: TestInfo; iara: OwnCasa['iara'] },
  submit: (pin: string) => Promise<void>,
) {
  await page.goto('/perfis?pessoa=' + iara.person)
  const alert = page.getByRole('alert')
  for (let wrong = 0; wrong < 5; wrong++) {
    // Each answer is the same page again.
    const answered = page.waitForEvent('load')
    await submit('0000')
    await answered
  }
  await submit('0482')
  await expect(alert).toHaveText(
    'Muitas tentativas. Tente de novo em 1 minuto.',
  )
  await page.goto(`/perfis?pessoa=${iara.person}&erro=limite&espera=290`)
  await expect(alert).toContainText('Tente de novo em 5 minutos.')
  await snap(page, info, 'unlock-waits')
}

async function checkCancelledSwitch(
  page: Page,
  { bruno, iara: { name } }: OwnCasa,
) {
  const iara = page.getByRole('link', { name: withPin(name) })
  await expect(iara).toBeFocused()
  await page.getByRole('link', { name: withPin(bruno.name) }).click()
  await expect(page.getByLabel('PIN de ' + bruno.name)).toBeVisible()
  await page.getByRole('link', { name: 'Cancelar' }).click()
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(iara).toBeFocused()
  await iara.click()
  await expect(page.getByLabel('PIN de ' + name)).toBeVisible()
  await expect(page.getByText('Prateleiras de ' + name)).toHaveCount(0)
  await page.getByRole('link', { name: 'Cancelar' }).click()
}

async function protectProfiles(page: Page, info: TestInfo, { iara }: OwnCasa) {
  await page.goto(`/meu-gosto/audio?pessoa=${iara.person}#pin`)
  // The address from before #2044, and the page from before #2961.
  await expect(page).toHaveURL(
    new RegExp(`/voce/perfil\\?pessoa=${iara.person}#pin$`, 'u'),
  )
  await expect(
    page.getByText(/Sem PIN, qualquer pessoa da Casa abre este perfil inteiro/),
  ).toBeVisible()
  await expect(page.getByText(/confirme a sua Conta/)).toBeVisible()
  await page.getByLabel('Novo PIN').fill('0482')
  await page.getByRole('button', { name: 'Salvar PIN' }).click()
  await expect(page.getByText('PIN atualizado.')).toBeVisible()
  await snap(page, info, 'settings')
  await expect(page.getByLabel('Novo PIN')).toHaveValue('')
  await page.goto('/meu-gosto/audio#pin')
  await page.getByLabel('Novo PIN').fill('1357')
  await page.getByRole('button', { name: 'Salvar PIN' }).click()
  await expect(page.getByText('PIN atualizado.')).toBeVisible()
}

async function checkGroupUnlock(
  page: Page,
  casa: OwnCasa,
  submit: (pin: string) => Promise<void>,
) {
  const { bruno, iara } = casa
  const other = await page.context().newPage()
  await other.goto(page.url())
  await startGroup(page, casa, 'bruno')
  await page.getByLabel('PIN de ' + bruno.name).fill('1357')
  await page.getByRole('button', { name: 'Desbloquear' }).click()
  await expect(page.getByLabel('PIN de ' + iara.name)).toBeVisible()
  await expect(page.getByText('Para ver juntos')).toHaveCount(0)
  await page.goto(page.url() + '&explorar=grupo%3D' + iara.person)
  await expect(page.getByLabel('PIN de ' + iara.name)).toBeVisible()
  await expect(
    page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
  ).toHaveCount(0)
  await page.goBack()
  await submit('0482')
  await expect(
    page.getByText(`Sugestões para ${bruno.name} e ${iara.name}`),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Explorar' }).click()
  await expect(
    page.getByRole('button', { name: 'Assistir com: ' + iara.name }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Dar notas · ' + bruno.name }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Início', exact: true }).click()
  await expect(
    page.getByText(`Sugestões para ${bruno.name} e ${iara.name}`),
  ).toBeVisible()
  // In another tab, the same two with Iara choosing:
  // the PINs ask again, and the shelves lead with her.
  await startGroup(other, casa, 'iara')
  await other.getByLabel('PIN de ' + iara.name).fill('0482')
  await other.getByRole('button', { name: 'Desbloquear' }).click()
  await other.getByLabel('PIN de ' + bruno.name).fill('1357')
  await other.getByRole('button', { name: 'Desbloquear' }).click()
  await expect(
    other.getByText(`Sugestões para ${iara.name} e ${bruno.name}`),
  ).toBeVisible()
  await other.getByRole('link', { name: 'Explorar' }).click()
  await expect(
    other.getByRole('button', { name: 'Dar notas · ' + iara.name }),
  ).toBeVisible()
  await other.close()
  // The Casa keeps one group per browser: Bruno's group asks again.
  await page.goto('/perfis')
  await page.getByRole('button', { name: 'Assistir sozinho' }).click()
  await startGroup(page, casa, 'bruno')
  await page.getByLabel('PIN de ' + bruno.name).fill('1357')
  await page.getByRole('button', { name: 'Desbloquear' }).click()
  await submit('0482')
  await expect(
    page.getByText(`Sugestões para ${bruno.name} e ${iara.name}`),
  ).toBeVisible()
}

async function startGroup(
  page: Page,
  { bruno, iara }: OwnCasa,
  chooser: 'bruno' | 'iara',
) {
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  for (const name of [withPin(bruno.name), withPin(iara.name)])
    await page.getByRole('button', { name }).click()
  if (chooser === 'iara') {
    await snap(page, test.info(), 'chooser-pin')
    await page
      .getByRole('button', { name: 'Quem escolhe · ' + iara.name })
      .click()
  }
  await page.getByRole('button', { name: 'Continuar com 2 pessoas' }).click()
  await expect(
    page.getByLabel('PIN de ' + (chooser === 'iara' ? iara : bruno).name),
  ).toBeVisible()
}

async function resetGroupPin(
  page: Page,
  {
    bruno,
    iara,
    personal,
    settings,
  }: OwnCasa & {
    personal: Awaited<ReturnType<BrowserContext['cookies']>>
    settings: string
  },
  submit: (pin: string) => Promise<void>,
) {
  const context = page.context()
  const saved = page.url()
  const shared = await context.cookies()
  await context.clearCookies()
  await context.addCookies(personal)
  await page.goto(settings)
  await page.getByLabel('Novo PIN').fill('0483')
  await page.getByRole('button', { name: 'Salvar PIN' }).click()
  await expect(page.getByText('PIN atualizado.')).toBeVisible()
  await context.clearCookies()
  await context.addCookies(shared)
  await page.goto(saved)
  await expect(page.getByLabel('PIN de ' + iara.name)).toBeVisible()
  await expect(
    page.getByText(`Sugestões para ${bruno.name} e ${iara.name}`),
  ).toHaveCount(0)
  await submit('0483')
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('sessao') ===
      new URL(saved).searchParams.get('sessao'),
  )
  await expect(
    page.getByText(`Sugestões para ${bruno.name} e ${iara.name}`),
  ).toBeVisible()
}

import { createHash, randomBytes } from 'node:crypto'
import { childBirthYearSet } from '@filmes/engine'
import { type Page } from '@playwright/test'
import { expect, test } from './server-test'
import {
  engineRun,
  expectYouOf,
  openVia,
  reactHydrated,
  snap,
  youTab,
  pastSignUpStep,
  velvets,
} from './support'

/** Through the app's button to the stand-in Google, as `email`. */
async function loginAs(page: Page, email: string) {
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
}

test(
  'a Dono logs in with Google, sees her name in Você and logs out',
  { tag: '@layout' },
  async ({ page }) => {
    // Hoje is open (#2063): its Entrar comes back to it.
    await page.goto('/')
    // The bar and the page share one left edge.
    const mark = await page
      .getByRole('banner')
      .getByRole('link')
      .first()
      .boundingBox()
    const title = await page
      .getByRole('heading', { name: /^Entre e o Finder/ })
      .boundingBox()
    expect(mark!.x).toBeCloseTo(title!.x, 0)
    await page.getByRole('link', { name: 'Entrar', exact: true }).click()
    await expect(page).toHaveURL(/\/entrar\?voltar=%2F$/)
    await loginAs(page, 'bruno@example.org')
    await expect(page).toHaveURL(/\/$/)
    await expect(
      page.getByRole('heading', { name: 'O que vai ser hoje?' }),
    ).toBeVisible()

    await page.goto('/entrar')
    await expect(page).toHaveURL(/\/$/)

    const you = await youTab(page)
    await expectYouOf(page, 'Bruno')
    await expect(
      you.getByText('bruno@example.org').filter({ visible: true }),
    ).toHaveCount(1)
    await expect(
      you.getByRole('link', { name: /^Sobre o Finder/ }),
    ).toHaveAttribute('href', '/voce/sobre')
    await you.getByRole('button', { name: 'Sair' }).click()
    await expect(page).toHaveURL(/\/entrar$/)
    await page.goto('/')
    await expect(page).toHaveURL(/\/$/)
    await expect(
      page.getByRole('heading', {
        name: 'Entre e o Finder escolhe o filme da noite para o seu grupo',
      }),
    ).toBeVisible()
  },
)

test('a visitor reads the example Cartaz from Entrar, with no account', async ({
  page,
}) => {
  await page.goto('/entrar')
  const robots = page.locator('meta[name="robots"]')
  await expect(robots).toHaveCount(0)
  await page.getByRole('link', { name: 'Ver um exemplo' }).click()
  await expect(page).toHaveURL(/\/exemplo$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'O Cartaz de uma noite' }),
  ).toBeVisible()
  // A made-up night: nothing for a search engine to keep.
  await expect(robots).toHaveAttribute('content', 'noindex')
  await expect(page.getByRole('heading', { level: 3 })).toHaveText([
    '1 Sal & Ferrugem',
    '2 Jardim Suspenso',
    '3 Cais 2',
  ])
  await expect(page.getByText('Iara: sim, em 1º lugar')).toBeAttached()
  // Read-only, but for the page's own "Relatar problema": the way on is the
  // sign-in, and the way back is Início.
  await expect(page.getByRole('button')).toHaveText(['Relatar problema'])
  await expect(
    page.getByRole('link', { name: 'Entrar com Google' }),
  ).toHaveAttribute('href', '/auth/google')
  await page.getByRole('link', { name: 'Início', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(robots).toHaveCount(0)
})

test('a visitor reads the privacy policy from Entrar, with no account', async ({
  page,
}) => {
  await page.goto('/entrar')
  const card = page.getByRole('region', { name: 'Entrar' })
  await expect(
    card.getByRole('link', { name: 'Termos de uso' }),
  ).toHaveAttribute('href', '/termos')
  const footer = page.getByRole('contentinfo')
  await expect(
    footer.getByRole('link', { name: 'privacidade@temestudo.cloud' }),
  ).toHaveAttribute('href', 'mailto:privacidade@temestudo.cloud')
  await expect(
    footer.getByRole('link', { name: 'Termos de uso' }),
  ).toHaveAttribute('href', '/termos')
  await card.getByRole('link', { name: 'Política de privacidade' }).click()
  await expect(page).toHaveURL(/\/privacidade$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Política de privacidade' }),
  ).toBeVisible()
  await snap(page, test.info(), 'privacy', page.locator('#secao-2'))
  await expect(
    page.getByText('Versão 15, em vigor desde 29 de dezembro de 2026'),
  ).toBeVisible()
  await expect(page.getByText(/não guarda cada visita/)).toBeVisible()
  await expect(
    page.getByText(
      /um registro por tentativa.*sem a sua conta.*título.*identificador do aparelho/,
    ),
  ).toBeVisible()
  await expect(
    page.getByText(/comparar essa ordem.*registro de acessos/),
  ).toBeVisible()
  await expect(
    page.getByText(
      /As tentativas de reprodução: 30 dias.*não entram nas cópias de segurança/,
    ),
  ).toBeVisible()
  await expect(page.getByText(/código aleatório.*só na memória/)).toBeVisible()
  await expect(
    page.getByText(/No Android, o app guarda.*47 horas/),
  ).toBeVisible()
  await expect(page.getByText(/^Versão 15: .*segundo plano/)).toBeVisible()
  await expect(page.getByText(/CNPJ 60\.431\.991\/0001-99/)).toBeVisible()
  await expect(page).toHaveTitle('Política de privacidade · Finder')
})

test('a new e-mail signs up: her own Pessoa, the guide, no Sessions', async ({
  page,
}, info) => {
  // One e-mail per project: the mobile run renames its Pessoa, and the
  // desktop one would sign in to her.
  const handle = `nina.souza.${info.project.name}`
  const full = `Nina Souza ${info.project.name}`
  await page.goto('/entrar')
  await loginAs(page, `${handle}@example.org`)
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page.getByRole('heading', { name: 'Para começar' }),
  ).toBeVisible()

  // The guide asks her name first (#926), with the one she came with:
  // Google's stand-in gives none, so her e-mail's, formatted (#1109).
  const guide = page.getByRole('region', { name: 'Para começar' })
  const name = guide.getByRole('textbox', { name: 'Nome' })
  const project = info.project.name
  await expect(name).toHaveValue(
    `Nina Souza ${project.charAt(0).toUpperCase()}${project.slice(1)}`,
  )
  // Before her first Nota, the guide leaves the catalog and requests available.
  await expect(
    page.getByRole('link', { name: 'O que assistir?' }),
  ).toBeVisible()
  await expect(guide.getByText('Conector no Claude')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Última Sessão' })).toHaveCount(
    0,
  )
  await expect(guide.getByRole('link', { name: 'Dar notas' })).toBeVisible()
  await snap(page, info, 'primeira-visita')
  // The guide's call is the one velvet: O que assistir? is an outline (#2731).
  await expect(velvets(page)).toHaveText(['Dar notas'])
  // After the name, "Traga o seu gosto": a card per source, each opening
  // its row of the import page (#1512).
  await expect(
    guide.getByRole('heading', { name: 'Traga o seu gosto' }),
  ).toBeVisible()
  const sources = guide.getByRole('list', { name: 'De onde trazer' })
  for (const source of [
    'Letterboxd',
    'Trakt',
    'IMDb',
    'Netflix',
    'TV Time',
    'Simkl',
    'Outro CSV',
  ])
    await expect(
      sources.getByRole('link', { name: new RegExp(`^${source}`) }),
    ).toBeVisible()
  await snap(page, info, 'home-traga-o-seu-gosto')
  await sources.getByRole('link', { name: /^Netflix/ }).click()
  await expect(page).toHaveURL(/\/meu-gosto\/importar\?fonte=netflix$/)
  // The row and Netflix's "Como baixar" open.
  await expect(page.getByText('Abra “Atividade de visualização”')).toBeVisible()
  await page.goto('/')
  await reactHydrated(name)
  await name.fill(full)
  await guide.getByRole('button', { name: 'Salvar nome' }).click()
  await expect(guide.getByText('Nome salvo.')).toBeVisible()

  await page.goto('/meu-gosto')
  await expect(
    page.getByRole('heading', { name: 'Meu gosto', level: 1 }),
  ).toBeVisible()
  await expect(page.getByText(`Seu nome nas Sessões: ${full}`)).toBeVisible()
  // And she changes it again in Conta, Você's row (#1419).
  await openVia(page, 'Você', 'Conta')
  const mine = page.getByRole('region', { name: 'Seu nome' })
  await mine
    .getByRole('textbox', { name: 'Nome' })
    .fill(`Nina S. ${info.project.name}`)
  await mine.getByRole('button', { name: 'Salvar nome' }).click()
  await expect(mine.getByText('Nome salvo.')).toBeVisible()
  // Meu gosto's header says the name the Sessões give her; Conta has
  // its own title (#1419).
  await page.goto('/meu-gosto')
  await expect(
    page.getByText(`Seu nome nas Sessões: Nina S. ${info.project.name}`),
  ).toBeVisible()
  await page.goto('/sessoes')
  await expect(page.getByText('Nenhuma Sessão ainda.')).toBeVisible()
})

test('a visitor opens the Termos de uso from Entrar and from its footer, with no account', async ({
  page,
}) => {
  await page.goto('/entrar')
  const card = page.getByRole('region', { name: 'Entrar' })
  await expect(card.getByText('18 anos ou mais')).toBeVisible()
  await expect(
    card.getByRole('link', { name: 'Política de privacidade' }),
  ).toHaveAttribute('href', '/privacidade')
  await card.getByRole('link', { name: 'Termos de uso' }).click()
  await expect(page).toHaveURL(/\/termos$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Termos de uso' }),
  ).toBeVisible()
  await expect(page.getByText(/^Versão 1, em vigor desde /)).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'privacidade@temestudo.cloud' }).first(),
  ).toHaveAttribute('href', 'mailto:privacidade@temestudo.cloud')
  await expect(page.getByText('5 dias úteis')).toBeVisible()

  await page.goto('/entrar')
  const footer = page.getByRole('contentinfo')
  await expect(
    footer.getByRole('link', { name: 'Política de privacidade' }),
  ).toHaveAttribute('href', '/privacidade')
  await footer.getByRole('link', { name: 'Termos de uso' }).click()
  await expect(page).toHaveURL(/\/termos$/)
})

// The texts under Sobre o Finder lead back to it (#2837, #2945); a visitor has none.
test('a Dono goes back to Sobre o Finder from the Termos de uso; a visitor sees no way there', async ({
  page,
}) => {
  await page.goto('/termos')
  const back = page
    .getByRole('main')
    .getByRole('link', { name: 'Sobre o Finder', exact: true })
  await expect(
    page.getByRole('heading', { level: 1, name: 'Termos de uso' }),
  ).toBeVisible()
  await expect(back).toHaveCount(0)

  await page.goto('/entrar')
  await loginAs(page, 'vera@example.org')
  await page.goto('/voce/sobre')
  await page.getByRole('link', { name: /^Termos de uso/ }).click()
  await expect(page).toHaveURL(/\/termos$/)
  await back.click()
  await expect(page).toHaveURL(/\/voce\/sobre$/)
})

/** The phone is in her Casa, and in its list of devices, until it is removed there (#3199). */
async function leavesHerCasa(
  page: Page,
  { deviceToken, id }: { deviceToken: string; id: string },
) {
  const profiles = async () => {
    const answer = await page.request.get('/api/tv/perfis', {
      headers: { authorization: `Bearer ${deviceToken}` },
    })
    return answer.status()
  }
  expect(await profiles()).toBe(200)
  await page.goto(`/casas/casa-do-bruno?ajustes=aparelho-${id}`)
  await page.getByRole('button', { name: 'Desconectar', exact: true }).click()
  await expect.poll(profiles).toBe(401)
}

/** What the phone app opens in her browser, in no Casa yet. */
async function phoneAsks(page: Page, baseURL = '') {
  const back = `${baseURL}/oauth/app`
  const verifier = randomBytes(32).toString('base64url')
  const registered = await page.request.post('/oauth/register', {
    data: { redirect_uris: [back] },
  })
  const { client_id } = (await registered.json()) as { client_id: string }
  const address = `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: back,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope: 'finder',
    state: 'e2e-state',
    casa: 'sim',
  })}`
  return { back, verifier, client_id, address }
}

// Its policy allows only the site's own files: the look proves they load.
test(
  'the page that connects an app has the look of the site, and says when a code is not good (#3373)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await page.goto('/oauth/device')
    await expect(page.getByLabel('Código')).toBeVisible()
    await expect(page.locator('body')).toHaveCSS('font-family', /Archivo/)
    await snap(page, info, 'device-login')
    await page.getByLabel('Código').fill('abcd-efgh')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByRole('alert')).toContainText('já expirou')
    await snap(page, info, 'device-login-refused')
  },
)

test(
  'a code is confirmed with the Conta open on the site, and the request that waits for it ends then (#4069)',
  { tag: '@layout' },
  async ({ page }, info) => {
    const registered = await page.request.post('/oauth/register', {
      data: {
        client_name: 'Finder no celular',
        grant_types: ['urn:ietf:params:oauth:grant-type:device_code'],
      },
    })
    const { client_id } = (await registered.json()) as { client_id: string }
    const started = await page.request.post('/oauth/device_authorization', {
      form: { client_id, scope: 'finder' },
    })
    const { user_code, device_code } = (await started.json()) as {
      user_code: string
      device_code: string
    }
    // Signed out: the login, which comes back to the code.
    await page.goto(`/oauth/device?user_code=${user_code}`)
    await page.getByLabel('E-mail').fill('bruno@example.org')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await pastSignUpStep(page)
    await expect(page.getByText(user_code)).toBeVisible()
    await expect(page.getByText('como Bruno (@bruno)')).toBeVisible()
    await snap(page, info, 'device-login-code')

    // Signed in by now: the client's open request ends with her confirmation (#4069).
    const waiting = page.request.post('/oauth/token', {
      form: {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code,
        client_id,
        wait: '30',
      },
    })
    await page.getByRole('button', { name: 'Continuar', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: 'Pronto, conectado' }),
    ).toBeVisible()
    expect(await (await waiting).json()).toMatchObject({ scope: 'finder' })
  },
)

// The phone app's side is a request each: what is asked in the browser is the page. The desktop has no app, so the
// return stays on its page.
test(
  'the app sends her to the site: Google when she is out, one confirmation for her Conta and her Casa, and the code is good once',
  { tag: '@layout' },
  async ({ page, baseURL }, info) => {
    const { back, verifier, client_id, address } = await phoneAsks(
      page,
      baseURL,
    )

    await page.goto(address)
    await page.getByLabel('E-mail').fill('bruno@example.org')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await pastSignUpStep(page)
    await expect(
      page.getByRole('heading', { name: 'Entrar no app do Finder?' }),
    ).toBeVisible()
    await expect(page.getByText('como Bruno (@bruno)')).toBeVisible()
    await expect(
      page.getByText('se conecta à sua Casa, Casa do Bruno'),
    ).toBeVisible()
    await snap(page, info, 'app-sign-in')

    // Signed in by now: the same address asks for the confirmation alone.
    await page.goto(address)
    const returning = page.waitForRequest(
      (request) => new URL(request.url()).pathname === '/oauth/app',
    )
    await page.getByRole('button', { name: 'Continuar', exact: true }).click()
    const returned = new URL((await returning).url()).searchParams
    expect(returned.get('state')).toBe('e2e-state')
    await expect(
      page.getByRole('heading', { name: 'Volte ao Finder' }),
    ).toBeVisible()
    await snap(page, info, 'app-return')
    // The code does not stay in the address.
    await expect(page).toHaveURL(`${baseURL}/oauth/voltar`)

    const trade = () =>
      page.request.post('/oauth/token', {
        form: {
          grant_type: 'authorization_code',
          code: returned.get('code')!,
          client_id,
          redirect_uri: back,
          code_verifier: verifier,
        },
      })
    const token = (await (await trade()).json()) as {
      scope: string
      person: string
      household: { deviceToken: string; id: string }
    }
    expect(token).toMatchObject({ scope: 'finder', person: 'bruno' })
    expect((await trade()).status()).toBe(400)

    await leavesHerCasa(page, token.household)
  },
)

/** Opens `pessoa`'s profile in this browser, without its menu
 * (`profile-menu.e2e.ts`). */
const openProfile = (page: Page, pessoa: string) =>
  page.evaluate(
    async (body) => {
      const answer = await fetch('/auth/perfil', {
        method: 'POST',
        body: new URLSearchParams(body),
      })
      return answer.status
    },
    { pessoa, casa: 'casa-do-bruno' },
  )

/** Bruno, logged in on a page of his. */
async function signIn(page: Page) {
  await page.goto('/entrar')
  await loginAs(page, 'bruno@example.org')
  await expect(await youTab(page)).toBeVisible()
}

test("in someone else's profile, what takes her own sign-in answers 403 until she is back (#3676)", async ({
  page,
}) => {
  await signIn(page)
  const open = (pessoa: string) => openProfile(page, pessoa)
  const download = async (path: string) =>
    (await page.request.get(path, { maxRedirects: 0 })).status()
  expect(await download('/meus-dados.zip')).toBe(200)
  expect(await open('iara')).toBe(200)
  for (const path of [
    '/meus-dados.zip',
    '/exportar/imdb.csv',
    '/operacoes/relatorio.md',
  ])
    expect(await download(path)).toBe(403)
  expect(await open('bruno')).toBe(200)
  expect(await download('/meus-dados.zip')).toBe(200)
})

test(
  'the pages are hers in a profile someone else opened (#3677)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await signIn(page)
    await page.goto('/voce')
    await expect(
      page.getByText('bruno@example.org').filter({ visible: true }),
    ).toHaveCount(1)
    await snap(page, info, 'voce-own')

    expect(await openProfile(page, 'iara')).toBe(200)
    await page.goto('/voce')
    await expectYouOf(page, 'Iara')
    await expect(page.getByText('bruno@example.org')).toHaveCount(0)
    await snap(page, info, 'voce-borrowed')
    for (const path of [
      '/',
      '/explorar',
      '/diario',
      '/historico',
      '/meu-gosto',
      '/meu-gosto/importar',
      '/pessoas/iara',
      '/amigos',
      '/casas',
      '/filme/tt9000104',
      '/sessoes/nova',
    ]) {
      await page.goto(path)
      await expect(page.locator('html')).toHaveAttribute('data-profile', 'iara')
      await expect(page.getByRole('main').first(), path).toBeVisible()
      await expect(
        page.getByRole('heading', {
          name: /não abriu|login próprio|Outro perfil/,
        }),
        path,
      ).toHaveCount(0)
      // The picker's title: a new Sessão asks the same in a part of its own.
      await expect(
        page.getByRole('heading', { name: 'Quem vai assistir?', level: 1 }),
        path,
      ).toHaveCount(0)
    }
  },
)

test(
  'in a profile someone else opened, a page that takes her own sign-in says so (#3677)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await signIn(page)
    expect(await openProfile(page, 'iara')).toBe(200)
    await page.addInitScript(() => {
      let shown = false
      new MutationObserver(() => {
        const now = document.querySelector('h1') !== null
        if (shown && !now) document.documentElement.dataset['blank'] = 'yes'
        shown ||= now
      }).observe(document, { childList: true, subtree: true })
    })
    for (const path of [
      '/meu-gosto/dados',
      '/meu-gosto/conta',
      '/meu-gosto/excluir-conta',
      '/servicos',
      '/pessoas/iara/entregar',
    ]) {
      expect((await page.goto(path))?.status(), path).toBe(403)
      await expect(
        page.getByRole('heading', { name: 'Esta página pede o login próprio' }),
        path,
      ).toBeVisible()
    }
    // Nor does it leave the screen while the page comes alive.
    await reactHydrated(page.getByRole('link', { name: 'Ir para o início' }))
    expect(
      await page.evaluate(() => document.documentElement.dataset['blank']),
    ).toBeUndefined()
    await snap(page, info, 'closed-page')
    await page.goto('/casas/casa-do-bruno')
    await expect(page.getByText(/Os ajustes desta Casa só abrem/)).toBeVisible()
    await snap(page, info, 'casa-closed')
  },
)

test('a page of the profile open before follows the new one, and writes nothing (#3677)', async ({
  page,
}) => {
  await signIn(page)
  // Another tab, on Bruno's page: it follows (#3678).
  const behind = await page.context().newPage()
  await behind.goto('/filme/tt9000104')
  await reactHydrated(behind.getByRole('button').first())

  expect(await openProfile(page, 'iara')).toBe(200)
  await page.goto('/voce')
  await expect(behind.locator('html')).toHaveAttribute('data-profile', 'iara')
  // What a page of Bruno still asks is for him, and Iara is open.
  const wrote = await behind.evaluate(async () => {
    const answer = await fetch('/api/tv/controle', {
      method: 'POST',
      headers: { 'x-finder-profile': 'bruno' },
      body: '{}',
    })
    return answer.status
  })
  expect(wrote).toBe(409)
})

test(
  "a child's profile opens no title over her limit (#3677)",
  { tag: '@layout' },
  async ({ page }, info) => {
    await signIn(page)
    const age = childBirthYearSet({ person: 'teo', birthYear: 2016 })
    await engineRun((engine) => engine.run(age, { owner: 'bruno' }))
    expect(await openProfile(page, 'teo')).toBe(200)
    await page.goto('/filme/tt9000101')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'O Farol de Areia',
    )
    await page.goto('/filme/tt9000104')
    await expect(
      page.getByRole('heading', {
        name: 'Acima da classificação deste perfil',
      }),
    ).toBeVisible()
    await snap(page, info, 'child-limit')
    await page.goto('/explorar')
    await expect(page.locator('a[href*="tt9000101"]').first()).toBeVisible()
    await expect(page.locator('a[href*="tt9000104"]')).toHaveCount(0)
    await snap(page, info, 'child-explore')
  },
)

import { strict as assert } from 'node:assert'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import {
  inShellPath,
  isUnderTitle,
  linkPlace,
  routeMove,
  TAB_ROUTE_NAMES,
  tabMove,
  tabState,
  titlePush,
  placePath,
  routePlace,
  screenPath,
} from './routes.ts'
import { galleryHref, type GallerySearch } from './filter-query.ts'
import {
  listenLinks,
  listenReturns,
  redirectSystemPath,
} from './incoming-link.ts'

const linkRoute = (link: string) => {
  const place = linkPlace(link)
  return place && placePath(place)
}
const site = 'https://finder.temestudo.cloud'

const shelf = { kind: 'shelf' }

void test('Início, Explorar and a title page sit on the site paths', () => {
  assert.equal(screenPath(shelf, false), '/')
  assert.equal(
    screenPath({ ...shelf, search: { query: '', filters: {} } }, false),
    '/explorar',
  )
  assert.equal(
    screenPath({ ...shelf, film: { id: 'tt9000102', kind: 'movie' } }, false),
    '/filme/tt9000102',
  )
  assert.equal(
    screenPath({ ...shelf, film: { id: 'tt9000301', kind: 'show' } }, false),
    '/serie/tt9000301',
  )
})

void test("the TV's remote covers her shell and leaves the page under it (#3036)", () => {
  assert.equal(inShellPath('/controle-remoto'), false)
  const opened = routeMove(['/', '/filme/tt9000102'], '/controle-remoto')
  assert.equal(opened.move, 'push')
  assert.equal(routeMove(opened.stack, '/filme/tt9000102').move, 'pop')
})

void test('the filters of a title’s Parecidos are pages over it (#3841)', () => {
  const similar = { film: 'tt9000102', filters: {}, editing: true }
  const title = { ...shelf, film: { id: 'tt9000102', kind: 'movie' } }
  assert.equal(screenPath({ ...title, similar }, false), '/explorar/filtros')
  assert.equal(
    screenPath({ ...title, similar: { ...similar, facet: 'genero' } }, false),
    '/explorar/filtros/genero',
  )
  const other = { ...title, film: { id: 'tt9000103', kind: 'movie' } }
  assert.equal(screenPath({ ...other, similar }, false), '/filme/tt9000103')
  const opened = routeMove(['/', '/filme/tt9000102'], '/explorar/filtros')
  assert.equal(opened.move, 'push')
  assert.equal(routeMove(opened.stack, '/filme/tt9000102').move, 'pop')
})

void test('the filters are two pages over Explorar, the facets and one facet (#2770)', () => {
  const search = { query: '', filters: {}, editing: true }
  assert.equal(screenPath({ ...shelf, search }, false), '/explorar/filtros')
  assert.equal(
    screenPath({ ...shelf, search: { ...search, facet: 'genero' } }, true),
    '/explorar/filtros/genero',
  )
  const opened = routeMove(['/', '/explorar'], '/explorar/filtros')
  const facet = routeMove(opened.stack, '/explorar/filtros/genero')
  assert.equal(facet.move, 'push')
  assert.deepEqual(routeMove(facet.stack, '/explorar/filtros'), {
    move: 'pop',
    stack: ['/', '/explorar', '/explorar/filtros'],
  })
  assert.deepEqual(routeMove(facet.stack, '/explorar').stack, [
    '/',
    '/explorar',
  ])
  // A link to them opens Explorar.
  assert.deepEqual(linkPlace('/explorar/filtros/genero'), { page: 'explore' })
})

void test('the TV keeps its Buscar on a path of its own', () => {
  const search = { ...shelf, search: { query: 'duna' } }
  assert.equal(screenPath(search, true), '/buscar')
  assert.equal(screenPath(search, false), '/explorar')
})

void test('the QR of Conectar celular opens as the code it carries, and only that', () => {
  const place = { page: 'control', code: 'ABCDEFGH' }
  assert.deepEqual(linkPlace('finder://controle?codigo=ABCDEFGH'), place)
  assert.deepEqual(
    linkPlace('https://finder.temestudo.cloud/controle?codigo=ABCDEFGH'),
    place,
  )
  for (const link of [
    'finder://controle',
    'finder://controle?codigo=abc',
    'finder://controle?codigo=ABCDEFGH&mais=1',
    'https://elsewhere.example/controle?codigo=ABCDEFGH',
  ])
    assert.equal(linkPlace(link), null, link)
})

void test('what a Resenha opens stands over its title, which stays as it was (#3832)', () => {
  const route = { kind: 'profile', handle: 'iara' }
  const path = screenPath({ kind: 'friends', route }, false)!
  const opened = tabMove(['/', '/filme/tt9000101'], path)
  assert.equal(opened.move, 'push')
  assert.deepEqual(tabMove(opened.stack, '/filme/tt9000101'), {
    move: 'pop',
    stack: ['/', '/filme/tt9000101'],
  })
})

void test('the browser leads back to the connected services (#4231)', () => {
  assert.deepEqual(linkPlace('finder://voce/servicos'), { page: 'services' })
  assert.equal(placePath({ page: 'services' }), '/voce/servicos')
  assert.equal(linkPlace('finder://voce/servicos/simkl'), null)
})

void test('every other page has a path, the site one when the site has it', () => {
  const paths = {
    sessions: '/sessoes',
    you: '/voce',
    menu: '/voce',
    toWatch: '/para-ver',
    friends: '/amigos',
    connect: '/voce/conectar-celular',
    remote: '/controle-remoto',
    accounts: '/voce/contas',
    device: '/voce/aparelho',
    reports: '/voce/relatorios',
    services: '/voce/servicos',
    about: '/voce/sobre',
    import: '/voce/importar',
    site: '/voce/no-site',
    household: '/voce/casa',
    administration: '/voce/administrar',
    downloads: '/downloads',
    login: '/entrar',
    pair: '/parear',
    profiles: '/perfis',
  }
  for (const [kind, path] of Object.entries(paths))
    assert.equal(screenPath({ kind }, false), path, kind)
  assert.equal(
    screenPath({ kind: 'menu', settings: true }, false),
    '/voce/ajustes',
  )
  assert.equal(
    screenPath({ kind: 'household', technical: true }, false),
    '/voce/ajustes-tecnicos',
  )
  assert.equal(
    screenPath({ kind: 'session', id: 'abc' }, false),
    '/sessoes/abc',
  )
  assert.equal(
    screenPath({ kind: 'library', person: 'bruno' }, false),
    '/downloads/bruno',
  )
  assert.equal(
    screenPath({ kind: 'unlock', person: 'bruno' }, false),
    '/downloads/bruno',
  )
  assert.equal(
    screenPath({ kind: 'social', section: 'lists' }, true),
    '/voce/listas',
  )
  assert.equal(
    screenPath({ kind: 'social', section: 'history' }, true),
    '/voce/historico',
  )
})

void test('a page on its way or one that failed keeps the path it was opened on', () => {
  assert.equal(screenPath({ kind: 'start' }, false), undefined)
  assert.equal(screenPath({ kind: 'error' }, false), undefined)
})

void test('a link to a site page, from the site or as finder://, opens that page', () => {
  for (const link of [
    'https://finder.temestudo.cloud/filme/tt9000102',
    'https://cinema.temestudo.cloud/filme/tt9000102',
    'finder://filme/tt9000102',
    '/filme/tt9000102',
  ])
    assert.deepEqual(
      linkPlace(link),
      { page: 'title', id: 'tt9000102', show: false },
      link,
    )
  assert.deepEqual(linkPlace('/serie/tt9000301'), {
    page: 'title',
    id: 'tt9000301',
    show: true,
  })
  assert.deepEqual(linkPlace('finder://sessoes/abc-1'), {
    page: 'session',
    id: 'abc-1',
  })
  const pages = {
    '/': 'today',
    '/explorar': 'explore',
    '/buscar': 'search',
    '/sessoes': 'sessions',
    '/voce': 'you',
    '/para-ver': 'toWatch',
    '/amigos': 'friends',
    '/downloads': 'downloads',
  }
  for (const [path, page] of Object.entries(pages))
    assert.deepEqual(linkPlace(path), { page }, path)
})

void test('a site sub-page App Links send to the app opens its app page, or the site', () => {
  // O que assistir? has its page (#2956); Contar como foi is on the app's Sessão.
  assert.deepEqual(linkPlace(site + '/sessoes/nova'), { page: 'ask' })
  assert.equal(linkPlace('/sessoes/nova/mais'), null)
  assert.equal(screenPath({ kind: 'ask' }, false), '/sessoes/nova')
  assert.deepEqual(linkPlace(site + '/sessoes/abc-1/contar'), {
    page: 'session',
    id: 'abc-1',
  })
  // The lists a title is in and Editar o pedido open in the browser.
  for (const path of [
    '/filme/tt9000102/listas',
    '/serie/tt9000301/listas',
    '/sessoes/abc-1/pedido',
  ])
    assert.deepEqual(linkPlace(site + path), { page: 'site', path }, path)
  assert.equal(linkRoute(site + '/sessoes/nova'), '/sessoes/nova')
  assert.equal(linkRoute(site + '/sessoes/abc-1/contar'), '/sessoes/abc-1')
  assert.equal(
    linkRoute(site + '/filme/tt9000102/listas?pagina=2'),
    '/filme/tt9000102/listas',
  )
})

void test('the page of a studio, a country or a language has the path of the site (#3818)', () => {
  const facet = { kind: 'country', id: 'Q17' } as const
  const screen = { kind: 'facet', facet, search: { query: '', filters: {} } }
  assert.equal(screenPath(screen, false), '/pais/Q17')
  const editing = { ...screen, search: { ...screen.search, editing: true } }
  assert.equal(screenPath(editing, false), '/explorar/filtros')
  assert.equal(
    screenPath(
      { ...editing, search: { ...editing.search, facet: 'genero' } },
      false,
    ),
    '/explorar/filtros/genero',
  )
  // Back from it finds the title as she left it.
  const opened = routeMove(['/', '/filme/tt9000102'], '/pais/Q17')
  assert.equal(opened.move, 'push')
  assert.equal(routeMove(opened.stack, '/filme/tt9000102').move, 'pop')
  assert.deepEqual(routePlace('/pais/Q17').route, '/pais/$id')
})

void test('a link to one of the three pages opens it, with its filters and its order (#3818)', () => {
  const japan = { kind: 'country', id: 'Q17' }
  assert.deepEqual(linkPlace(site + '/pais/Q17'), {
    page: 'facet',
    facet: japan,
  })
  assert.deepEqual(linkPlace('finder://estudio/Q1'), {
    page: 'facet',
    facet: { kind: 'studio', id: 'Q1' },
  })
  assert.deepEqual(linkPlace('/idioma/Q5287'), {
    page: 'facet',
    facet: { kind: 'language', id: 'Q5287' },
  })
  assert.deepEqual(linkPlace(site + '/pais/Q17?genero=Drama&visto=nao'), {
    page: 'facet',
    facet: japan,
    filters: { genero: 'Drama', visto: 'nao', ordem: 'ano' },
  })
  assert.deepEqual(linkPlace(site + '/pais/Q17?ordem=votos'), {
    page: 'facet',
    facet: japan,
    filters: {},
  })
  assert.equal(linkRoute(site + '/pais/Q17?genero=Drama'), '/pais/Q17')
  // A filter of a newer site: the browser shows all of it.
  assert.deepEqual(linkPlace(site + '/pais/Q17?novo=1'), {
    page: 'site',
    path: '/pais/Q17?novo=1',
  })
  for (const link of ['/pais/Brasil', '/pais/Q17/listas', '/estudio/toString'])
    assert.equal(linkPlace(link), null, link)
})

void test('the page of a person has the path of the site, and its links open it with their filters (#4518)', () => {
  assert.equal(screenPath({ kind: 'name', id: 'Q42' }, true), '/nome/Q42')
  assert.deepEqual(routePlace('/nome/Q42').route, '/nome/$id')
  const opened = routeMove(['/', '/filme/tt9000102'], '/nome/Q42')
  assert.equal(routeMove(opened.stack, '/filme/tt9000102').move, 'pop')
  assert.deepEqual(linkPlace(site + '/nome/Q42'), { page: 'name', id: 'Q42' })
  assert.deepEqual(linkPlace('finder://nome/tmdb-person-7'), {
    page: 'name',
    id: 'tmdb-person-7',
  })
  const filtered = site + '/nome/Q42?papel=direcao%2Celenco&ordem=votos&x=1'
  assert.deepEqual(linkPlace(filtered), {
    page: 'name',
    id: 'Q42',
    filters: { papel: 'direcao,elenco', ordem: 'votos' },
  })
  assert.equal(linkRoute(filtered), '/nome/Q42')
  assert.equal(linkPlace('/nome/helena'), null)
})

void test('a link the app does not know, or another site, opens nothing', () => {
  for (const link of [
    'https://example.org/filme/tt9000102',
    '/filme/abc',
    '/termos',
    '/filme/tt9000102/outra',
    '/filme/abc/listas',
    '/nome/Q42/listas',
    '/sessoes/nova/contar',
    '/sessoes/abc/outra',
    '/sessoes/abc/contar/mais',
    'finder://outro/abc',
    // These keep their own handlers: the player, the guest and the pairing.
    'finder://play/tt9000102',
    'finder://participar/abc',
    'finder://como-foi/abc',
    'finder://conectado',
  ])
    assert.equal(linkPlace(link), null, link)
})

void test('the router takes a link on the site path of its page', () => {
  assert.equal(linkRoute('finder://filme/tt9000102'), '/filme/tt9000102')
  assert.equal(
    linkRoute('https://finder.temestudo.cloud/serie/tt9000301?temporada=2'),
    '/serie/tt9000301',
  )
  assert.equal(linkRoute('https://finder.temestudo.cloud/'), '/')
  assert.equal(linkRoute('finder://sessoes/abc'), '/sessoes/abc')
  assert.equal(linkRoute('finder://nome/Q42'), '/nome/Q42')
  assert.equal(linkRoute('finder://explorar'), '/explorar')
  assert.equal(linkRoute('finder://play/tt9000102'), null)
})

void test('a new page goes on top of the pages she came through', () => {
  assert.deepEqual(routeMove(['/'], '/explorar'), {
    move: 'push',
    stack: ['/', '/explorar'],
  })
  assert.deepEqual(routeMove(['/', '/explorar'], '/filme/tt9000601'), {
    move: 'push',
    stack: ['/', '/explorar', '/filme/tt9000601'],
  })
})

void test('the page she is on stays as it is', () => {
  assert.deepEqual(routeMove(['/', '/explorar'], '/explorar'), {
    move: 'stay',
    stack: ['/', '/explorar'],
  })
})

void test('a page she came through is gone back to, kept as she left it', () => {
  assert.deepEqual(
    routeMove(['/', '/explorar', '/filme/tt9000601'], '/explorar'),
    { move: 'pop', stack: ['/', '/explorar'] },
  )
  assert.deepEqual(
    routeMove(['/', '/explorar', '/sessoes', '/sessoes/abc'], '/'),
    { move: 'pop', stack: ['/'] },
  )
})

void test('the login, the picker, the pairing and the downloads start over', () => {
  assert.deepEqual(routeMove(['/', '/explorar'], '/perfis'), {
    move: 'reset',
    stack: ['/perfis'],
  })
  assert.deepEqual(routeMove(['/perfis'], '/'), {
    move: 'reset',
    stack: ['/'],
  })
  assert.deepEqual(routeMove(['/entrar'], '/parear'), {
    move: 'reset',
    stack: ['/parear'],
  })
  assert.deepEqual(routeMove(['/downloads'], '/downloads/ana'), {
    move: 'reset',
    stack: ['/downloads/ana'],
  })
})

void test('a link to Explorar opens it with the filters it asks for (#2868)', () => {
  assert.deepEqual(linkPlace(site + '/explorar?genero=Horror&decada=1980'), {
    page: 'explore',
    filters: { genero: 'Horror', decada: '1980' },
  })
  // Each filter the site writes, its own way of writing them included: the
  // router puts a text that reads as a number in quotes.
  const search: GallerySearch = {
    tipo: 'filme',
    q: 'cães & gatos',
    genero: 'Drama,Comedy',
    'sem-genero': 'Horror',
    decada: '1990,este',
    'sem-decada': 'passado',
    servico: 8,
    oferta: 'aluguel',
    nota: 7.5,
    votos: 1000,
    classificacao: 12,
    visto: 'nao',
    lista: 'sim',
    maior_nota: 'sim',
    ordem: 'nota',
  }
  assert.deepEqual(linkPlace(site + galleryHref(search)), {
    page: 'explore',
    filters: Object.fromEntries(
      Object.entries(search).map(([key, value]) => [key, String(value)]),
    ),
  })
  assert.deepEqual(linkPlace('/explorar?q=%222001%22#capas'), {
    page: 'explore',
    filters: { q: '2001' },
  })
  assert.deepEqual(linkPlace('/explorar?genero=Drama&genero=Comedy'), {
    page: 'explore',
    filters: { genero: 'Drama,Comedy' },
  })
  // Nothing asked for, or the default order.
  for (const query of ['', '?', '?ordem=votos', '?q='])
    assert.deepEqual(linkPlace('/explorar' + query), { page: 'explore' })
})

void test('a link to Lançamentos, Chegou or a search opens it in the app (#2868)', () => {
  for (const destaque of ['lancamentos', 'chegou'])
    assert.deepEqual(linkPlace(site + '/explorar?destaque=' + destaque), {
      page: 'explore',
      filters: { destaque },
    })
  // With its kinds, as the site's address has them (#4086).
  for (const [query, kinds] of [
    ['&tipo=serie', { tipo: 'serie' }],
    [
      '&tipo=serie,filme&sem-tipo=anime',
      { tipo: 'filme,serie', 'sem-tipo': 'anime' },
    ],
  ] as const)
    assert.deepEqual(
      linkPlace(site + '/explorar?destaque=lancamentos' + query),
      { page: 'explore', filters: { destaque: 'lancamentos', ...kinds } },
    )
  assert.deepEqual(linkPlace(site + '/buscar?q=matrix+reloaded'), {
    page: 'explore',
    filters: { q: 'matrix reloaded' },
  })
})

void test('a link to a season opens the show on it (#4086)', () => {
  const show = { page: 'title', id: 'tt9050703', show: true }
  const path = site + '/serie/tt9050703'
  assert.deepEqual(linkPlace(path + '?temporada=4'), { ...show, season: 4 })
  assert.deepEqual(linkPlace(path + '?temporada=x'), show)
  assert.deepEqual(linkPlace(path), show)
})

void test('a query the app cannot show whole opens in the browser (#2868)', () => {
  for (const path of [
    '/explorar?avaliar=1',
    '/explorar?genero=Drama&lista_id=0123456789',
    '/explorar?destaque=lancamentos&onde=cinema',
    '/explorar?destaque=outro',
    '/explorar?genero=Drama&filtro-novo=1',
    '/explorar?ordem=ordem-nova',
    '/explorar?genero=%E0%A4%A',
    '/buscar?q=matrix&genero=Drama',
  ])
    assert.deepEqual(linkPlace(site + path), { page: 'site', path }, path)
})

void test('a malformed link opens the app where it is (#2868)', () => {
  for (const link of ['/filme/%E0%A4%A', site + '/sessoes/%', 'finder://%zz']) {
    assert.equal(linkPlace(link), null, link)
    assert.equal(redirectSystemPath({ path: link, initial: true }), '/')
    assert.equal(redirectSystemPath({ path: link, initial: false }), null)
  }
})

void test('a link that comes on Perfis, Entrar or Downloads reaches the app and leaves the router where it is (#2885)', () => {
  // The router has no page for a link before she is in: rewriting its route
  // there left the app blank.
  const heard: string[] = []
  const stop = listenLinks((place) => heard.push(placePath(place)))
  for (const kind of ['profiles', 'login', 'downloads']) {
    const here = screenPath({ kind }, false)
    assert.ok(here, kind)
    assert.equal(
      redirectSystemPath({ path: site + '/filme/tt9000102', initial: false }),
      null,
      here,
    )
    // Once her shelves are here, the app opens the page over that one.
    assert.equal(heard.pop(), '/filme/tt9000102')
    assert.equal(routeMove([here], '/filme/tt9000102').move !== 'stay', true)
  }
  stop()
})

void test('the return from the browser reaches the sign-in, never a page or the router (#3198)', () => {
  const pages: unknown[] = []
  const links: string[] = []
  const back = site + '/oauth/app?code=one-use&state=hers'
  assert.equal(redirectSystemPath({ path: back, initial: true }), '/')
  const stop = [
    listenLinks((place) => pages.push(place)),
    listenReturns((link) => links.push(link)),
  ]
  assert.equal(redirectSystemPath({ path: back, initial: false }), null)
  redirectSystemPath({ path: site + '/oauth/apps?code=x', initial: false })
  redirectSystemPath({ path: site + '/oauth/app', initial: false })
  for (const end of stop) end()
  assert.deepEqual(links, [back, back])
  assert.deepEqual(pages, [])
})

void test('a Conectar celular QR reaches the app with its code, and a broken one opens nothing (#3038)', () => {
  const heard: unknown[] = []
  const stop = listenLinks((place) => heard.push(place))
  const link = (path: string) =>
    redirectSystemPath({ path: site + path, initial: false })
  assert.equal(link('/controle?codigo=JKLMNPQR'), null)
  assert.equal(link('/controle?codigo=curto'), null)
  assert.equal(link('/controle'), null)
  stop()
  assert.deepEqual(heard, [{ page: 'control', code: 'JKLMNPQR' }])
  // The code stays out of the path the router and its errors hold.
  assert.equal(linkRoute(site + '/controle?codigo=JKLMNPQR'), '/controle')
})

void test('the app hears each link, the one that launched it first (#2868)', () => {
  const heard: unknown[] = []
  const link = (path: string, initial = false) =>
    redirectSystemPath({ path: site + path, initial })
  assert.equal(link('/filme/tt9000102', true), '/')
  const stop = listenLinks((place) => heard.push(place))
  assert.equal(link('/explorar?genero=Drama'), null)
  stop()
  assert.deepEqual(heard, [
    { page: 'title', id: 'tt9000102', show: false },
    { page: 'explore', filters: { genero: 'Drama' } },
  ])
})

// Expo Router's own modules: what it does with a link it takes itself.
const load = createRequire(import.meta.url)
const router = (module: string) =>
  load(
    load
      .resolve('expo-router/package.json')
      .replace('package.json', 'build/' + module),
  )

/** Her pages as the router has them, over Início, film A and film B: its
 * state, what it does with `path`, and what an action does to the stack. */
function routerPages() {
  const files = readdirSync(new URL('app', import.meta.url), {
    recursive: true,
  })
    .map(String)
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => './' + file)
  const context = Object.assign(() => ({ default: () => null }), {
    keys: () => files,
  })
  const root = router('getRoutesCore').getRoutes(context, {
    skipGenerated: true,
    ignoreEntryPoints: true,
    importMode: 'sync',
  })
  type Node = { route: string; children: Node[] }
  const names = (node: Node) => node.children.map((child) => child.route)
  const shell = root.children.find((node: Node) => node.route === '(abas)')
  type Route = { key?: string; name: string; params?: object; state?: object }
  const stack = (key: string, routeNames: string[], routes: Route[]) => ({
    stale: false,
    type: 'stack',
    key,
    routeKeySeq: 9,
    index: routes.length - 1,
    routeNames,
    preloadedRoutes: [],
    routes,
  })
  const pages = stack('pages', names(shell), [
    { key: 'inicio', name: 'index', params: {} },
    { key: 'a', name: 'filme/[id]', params: { id: 'tt0000001' } },
    { key: 'b', name: 'filme/[id]', params: { id: 'tt0000002' } },
  ])
  const outer = stack('outer', names(root), [
    { key: 'shell', name: '(abas)', params: {}, state: pages },
  ])
  const { getStateForAction } = router(
    'react-navigation/routers/StackRouter',
  ).StackRouter({})
  const entry = (routeNames: string[]) => ({
    type: 'stack',
    reduce: (state: object, action: object) =>
      getStateForAction(state, action, { routeNames, routeGetIdList: {} }),
  })
  const registry = new Map([
    ['outer', entry(names(root))],
    ['pages', entry(names(shell))],
  ])
  const resolve = (path: string, action: object) =>
    router(
      'global-state/resolveNavigationDestination',
    ).resolveNavigationDestination({
      targetState: router('fork/getStateFromPath').getStateFromPath(
        path,
        router('getReactNavigationConfig').getReactNavigationConfig(root, true),
        [],
      ),
      navigationState: outer,
      routeNode: root,
      registry,
      action,
    })
  const reduce = (action: object) =>
    registry.get('pages')!.reduce(pages, action).state.routes as {
      key: string
      name: string
      params: { id?: string }
    }[]
  return { state: outer, resolve, reduce }
}

/** The keys and params of her stack after the router takes `path`. */
function routerTakes(path: string) {
  const { resolve, reduce } = routerPages()
  // As Expo Router's useLinking sends a link.
  const action = resolve(path, { type: 'NAVIGATE', payload: { pop: true } })
  assert.equal(action.target, 'pages')
  return reduce(action).map(({ key, params }) => [key, params.id])
}

void test('a title goes on top of her pages as `router.push` would put it (#4871)', () => {
  const { state, resolve, reduce } = routerPages()
  const top = (action: object) => {
    const routes = reduce(action)
    const { name, params } = routes.at(-1)!
    return { under: routes.slice(0, -1).map(({ key }) => key), name, params }
  }
  for (const path of ['/filme/tt0000003', '/serie/tt0000004']) {
    const action = titlePush(state, path)
    assert.ok(action, path)
    assert.equal(action.target, 'pages')
    assert.deepEqual(
      top(action),
      top(resolve(path, { type: 'PUSH', payload: {} })),
    )
  }
  assert.deepEqual(top(titlePush(state, '/filme/tt0000003')!), {
    under: ['inicio', 'a', 'b'],
    name: 'filme/[id]',
    params: { id: 'tt0000003' },
  })
})

void test('only a title over her shell skips the queue of the router (#4871)', () => {
  const { state } = routerPages()
  for (const path of ['/voce/ajustes', '/nome/nm1', '/filme/%zz', '/filme/a?b'])
    assert.equal(titlePush(state, path), undefined, path)
  const filters = { key: 'x', name: 'explorar/filtros/index' }
  assert.equal(
    titlePush(
      { ...state, index: 1, routes: [...state.routes, filters] },
      '/filme/tt1',
    ),
    undefined,
  )
  // Her shell before its pages are there.
  assert.equal(
    titlePush({ ...state, routes: [{ name: '(abas)' }] }, '/filme/tt1'),
    undefined,
  )
})

void test('a link to a film she came through goes back to it, which the router alone does not do (#2868)', () => {
  // The router rewrites the route of film B to A, and the page drawn on it
  // stays B's: the link seemed to do nothing.
  assert.deepEqual(routerTakes('/filme/tt0000001'), [
    ['inicio', undefined],
    ['a', 'tt0000001'],
    ['b', 'tt0000001'],
  ])
  // So the router never gets the link: the app opens the page, and its
  // path goes back to the one she left.
  const heard: string[] = []
  const stop = listenLinks((place) => heard.push(placePath(place)))
  assert.equal(
    redirectSystemPath({ path: site + '/filme/tt0000001', initial: false }),
    null,
  )
  stop()
  assert.deepEqual(heard, ['/filme/tt0000001'])
  assert.deepEqual(
    routeMove(['/', '/filme/tt0000001', '/filme/tt0000002'], heard[0]!),
    { move: 'pop', stack: ['/', '/filme/tt0000001'] },
  )
})

void test('Perfis, the login, Downloads and the filters stand outside her shell', () => {
  for (const path of [
    '/perfis',
    '/entrar',
    '/parear',
    '/downloads/ana',
    '/explorar/filtros/genero',
  ])
    assert.equal(inShellPath(path), false, path)
  for (const path of ['/', '/explorar', '/filme/tt0133093', '/voce'])
    assert.equal(inShellPath(path), true, path)
})

void test("a tab leaves the others under it and takes the last one's pages away (#3416)", () => {
  assert.deepEqual(tabMove(['/', '/filme/tt1'], '/explorar'), {
    move: 'tab',
    stack: ['/explorar'],
  })
  // Back from a film, and her lit tab.
  assert.deepEqual(tabMove(['/explorar', '/filme/tt1'], '/explorar'), {
    move: 'tab',
    stack: ['/explorar'],
  })
  assert.equal(tabMove(['/explorar'], '/explorar').move, 'stay')
  // Any other page, and the ones outside her shell, go as before.
  assert.deepEqual(tabMove(['/voce'], '/voce/ajustes'), {
    move: 'push',
    stack: ['/voce', '/voce/ajustes'],
  })
  assert.equal(tabMove(['/perfis'], '/').move, 'reset')
  assert.equal(tabMove(['/voce'], '/perfis').move, 'reset')
  assert.equal(tabMove(['/filme/tt1'], '/').move, 'push')
})

void test('the router goes to a tab without dropping the pages of the others (#3416)', () => {
  const tabs = {
    type: 'tab',
    index: 0,
    history: [],
    routes: [
      { key: 'i', name: 'index' },
      { key: 'e', name: 'explorar' },
      { key: 'v', name: 'voce/index' },
    ],
  }
  const shell = {
    type: 'stack',
    index: 1,
    routes: [
      { key: 'r', name: '(raiz)', state: tabs },
      { key: 'f', name: 'filme/[id]' },
    ],
  }
  const root = {
    type: 'stack',
    index: 1,
    routes: [
      { key: 's', name: '(abas)', state: shell },
      { key: 'x', name: 'explorar/filtros/index' },
    ],
  }
  const next = tabState(root, '/voce')
  assert.ok(next)
  assert.deepEqual(next, {
    ...root,
    index: 0,
    routes: [
      {
        ...root.routes[0],
        state: {
          ...shell,
          index: 0,
          routes: [
            {
              ...shell.routes[0],
              state: {
                ...tabs,
                index: 2,
                history: [{ type: 'route', key: 'v' }],
              },
            },
          ],
        },
      },
    ],
  })
  // One she has not been to is not in the state yet: without a route for it
  // the router got there a frame after her tab was lit.
  const first = tabState(tabs, '/amigos')
  assert.deepEqual(first, {
    ...tabs,
    index: 3,
    routes: [...tabs.routes, { key: 'amigos-tab', name: 'amigos' }],
    history: [{ type: 'route', key: 'amigos-tab' }],
  })
  assert.equal(
    tabState({ ...root, routes: root.routes.slice(1) }, '/voce'),
    undefined,
  )
})

void test('each tab has its page in the group of her tabs (#3416)', () => {
  const files = readdirSync(new URL('app/(abas)/(raiz)', import.meta.url), {
    recursive: true,
  })
    .map(String)
    .filter((file) => file.endsWith('.tsx') && file !== '_layout.tsx')
    .map((file) => file.replace('.tsx', ''))
  assert.deepEqual(files.sort(), [...TAB_ROUTE_NAMES].sort())
})

void test('only the page right under a title is under one (#4871)', () => {
  const under = (...names: string[]) =>
    names.map((_, at) => isUnderTitle(names, at))
  assert.deepEqual(under('(raiz)'), [false])
  assert.deepEqual(under('(raiz)', 'filme/[id]'), [true, false])
  assert.deepEqual(under('(raiz)', 'serie/[id]'), [true, false])
  // Ajustes, and Reprodução over it.
  assert.deepEqual(under('(raiz)', 'voce/[secao]', 'voce/[secao]'), [
    false,
    false,
    false,
  ])
  assert.deepEqual(under('(raiz)', 'nome/[id]', 'filme/[id]'), [
    false,
    true,
    false,
  ])
  // What is under a title stays so while another page is over the title.
  assert.deepEqual(under('(raiz)', 'filme/[id]', 'nome/[id]'), [
    true,
    false,
    false,
  ])
})

void test('the titles of the stack are the routes of app/ (#4871)', () => {
  const routes = readdirSync(new URL('./app/(abas)/', import.meta.url), {
    recursive: true,
    encoding: 'utf8',
  }).map((file) => file.replaceAll('\\', '/').replace(/\.tsx$/, ''))
  const titles = routes.filter((name) => isUnderTitle(['(raiz)', name], 0))
  assert.deepEqual(titles.sort(), ['filme/[id]', 'serie/[id]'])
  for (const kind of ['movie', 'show'])
    assert.match(
      screenPath({ kind: 'shelf', film: { id: 'tt1', kind } }, false)!,
      /^\/(filme|serie)\/tt1$/,
    )
  for (const page of [
    { kind: 'menu', settings: true as const },
    { kind: 'accounts' },
  ])
    assert.match(screenPath(page, false)!, /^\/voce\/[^/]+$/)
  assert.ok(routes.includes('voce/[secao]'))
})

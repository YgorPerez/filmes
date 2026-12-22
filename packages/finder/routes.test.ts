import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  linkPlace,
  linkRoute,
  routeMove,
  routeSeen,
  screenPath,
} from './routes.ts'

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

void test('every other page has a path, the site one when the site has it', () => {
  const paths = {
    sessions: '/sessoes',
    you: '/voce',
    menu: '/voce',
    friends: '/amigos',
    accounts: '/voce/contas',
    device: '/voce/aparelho',
    import: '/voce/importar',
    site: '/voce/no-site',
    administration: '/voce/administrar',
    downloads: '/downloads',
    login: '/entrar',
    pair: '/parear',
    profiles: '/perfis',
  }
  for (const [kind, path] of Object.entries(paths))
    assert.equal(screenPath({ kind }, false), path, kind)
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
  assert.deepEqual(linkPlace('https://finder.temestudo.cloud/nome/Q42'), {
    page: 'site',
    path: '/nome/Q42',
  })
  assert.deepEqual(linkPlace('finder://sessoes/abc-1'), {
    page: 'session',
    id: 'abc-1',
  })
  const pages = {
    '/': 'today',
    '/explorar?ordem=nota': 'explore',
    '/buscar': 'search',
    '/sessoes': 'sessions',
    '/voce': 'you',
    '/amigos': 'friends',
    '/downloads': 'downloads',
  }
  for (const [path, page] of Object.entries(pages))
    assert.deepEqual(linkPlace(path), { page }, path)
})

void test('a site sub-page App Links send to the app opens its app page, or the site', () => {
  const site = 'https://finder.temestudo.cloud'
  // Pedir filme and Contar como foi are on the app's Sessões and Sessão.
  assert.deepEqual(linkPlace(site + '/sessoes/nova'), { page: 'sessions' })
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
  assert.equal(linkRoute(site + '/sessoes/nova'), '/sessoes')
  assert.equal(linkRoute(site + '/sessoes/abc-1/contar'), '/sessoes/abc-1')
  assert.equal(
    linkRoute(site + '/filme/tt9000102/listas?pagina=2'),
    '/filme/tt9000102/listas',
  )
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

void test('a path the router took itself is followed in her history', () => {
  const stack = ['/', '/explorar', '/filme/tt9000601']
  assert.deepEqual(routeSeen(stack, '/filme/tt9000601'), stack)
  assert.deepEqual(routeSeen(stack, '/'), ['/'])
  assert.deepEqual(routeSeen(stack, '/sessoes/abc'), [...stack, '/sessoes/abc'])
  assert.deepEqual(routeSeen(stack, '/perfis'), ['/perfis'])
})

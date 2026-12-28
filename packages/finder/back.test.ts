import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { backStep, dismissCredit, leavesWithCasa } from './back.ts'

const home = { kind: 'shelf' }

void test('Back at Início warns, then closes the app', () => {
  assert.deepEqual(backStep(home, true), { step: 'exit' })
  // Her Início still on its way at a launch is Início.
  assert.deepEqual(backStep({ kind: 'start', shelves: true }, true), {
    step: 'exit',
  })
})

void test('Back while another profile comes in goes to Quem vai assistir?, on the phone and the TV (#3671)', () => {
  const change = { kind: 'start', shelves: true, entering: true }
  assert.deepEqual(backStep(change, false), { step: 'picker' })
  // With no connection the next one's shell is already there.
  assert.deepEqual(backStep(change, true), { step: 'picker' })
})

void test('Para ver goes back to the Você that opened it, or on the TV to Início (#3684)', () => {
  const menu = { kind: 'menu', back: home }
  assert.deepEqual(backStep({ kind: 'toWatch', back: home, menu }, true), {
    step: 'show',
    to: menu,
  })
  assert.deepEqual(backStep({ kind: 'toWatch', back: home }, true), {
    step: 'show',
    to: home,
  })
})

void test('a title page goes back to the page under it', () => {
  const film = { id: 'tt9000102' }
  assert.deepEqual(backStep({ ...home, film }, true), {
    step: 'show',
    to: { ...home, film: undefined },
  })
  const search = { query: 'duna', filters: {} }
  assert.deepEqual(backStep({ ...home, search, film }, true), {
    step: 'show',
    to: { ...home, search, film: undefined },
  })
  const session = { kind: 'session', id: 'abc' }
  assert.deepEqual(backStep({ ...home, film, fromSession: session }, true), {
    step: 'show',
    to: session,
  })
  // A row of her Histórico (#2885), on the phone and on the TV.
  const from = { kind: 'you', initial: { person: 'ana', kind: 'history' } }
  assert.deepEqual(backStep({ ...home, film, from }, true), {
    step: 'show',
    to: from,
  })
  // A title a link opened before her Início came: Início.
  assert.deepEqual(backStep({ ...home, film, pending: true }, true), {
    step: 'home',
  })
})

void test('the page of a country goes back to the title that opened it, and its filters to it (#3818)', () => {
  const title = { ...home, film: { id: 'tt9000102' } }
  const search = { query: '', filters: { ordem: 'ano' } }
  const page = { kind: 'facet', back: title, search }
  assert.deepEqual(backStep(page, true), { step: 'show', to: title })
  const editing = { ...search, editing: true, draft: { filters: {} } }
  const facet = { ...page, search: { ...editing, facet: 'genero' } }
  const facets = { ...page, search: { ...editing, facet: undefined } }
  assert.deepEqual(backStep(facet, true), { step: 'show', to: facets })
  const left = backStep(facets, true)
  assert.ok(left.step === 'show')
  assert.equal(left.to.kind, 'facet')
  assert.equal(left.to.search?.editing, false)
  // A title of its grid comes back to it.
  assert.deepEqual(backStep({ ...title, from: page }, true), {
    step: 'show',
    to: page,
  })
})

void test('the filters of a title’s Parecidos go back to its page (#3841)', () => {
  const similar = {
    film: 'tt9000102',
    query: '',
    filters: { genero: 'Drama' },
    editing: true,
    draft: { filters: {} },
  }
  const title = { ...home, film: { id: 'tt9000102' }, similar }
  const facet = { ...title, similar: { ...similar, facet: 'genero' } }
  const facets = { ...title, similar: { ...similar, facet: undefined } }
  assert.deepEqual(backStep(facet, true), { step: 'show', to: facets })
  const left = backStep(facets, true)
  assert.ok(left.step === 'show')
  assert.deepEqual(left.to.film, title.film)
  assert.equal(left.to.similar?.editing, false)
  assert.deepEqual(left.to.similar?.filters, { genero: 'Drama' })
  // Then out of the title, as before.
  const out = backStep(left.to, true)
  assert.ok(out.step === 'show')
  assert.equal(out.to.film, undefined)
  // Another title over it has none of them.
  const other = { ...facet, film: { id: 'tt9000103' }, from: title }
  assert.deepEqual(backStep(other, true), { step: 'show', to: title })
})

void test('a facet goes back to the facets, keeping what she chose (#2770)', () => {
  const draft = { filters: { genero: 'drama' }, found: [] }
  const search = { query: '', filters: {}, editing: true, draft }
  assert.deepEqual(
    backStep({ ...home, search: { ...search, facet: 'genero' } }, true),
    { step: 'show', to: { ...home, search: { ...search, facet: undefined } } },
  )
})

void test('a facet a chip of Explorar opened goes back to Explorar (#2770)', () => {
  const search = {
    query: '',
    filters: {},
    editing: true,
    facet: 'genero',
    straight: true,
    draft: { filters: { genero: 'drama' }, found: [] },
  }
  assert.deepEqual(backStep({ ...home, search }, true), {
    step: 'show',
    to: {
      ...home,
      search: {
        ...search,
        editing: false,
        facet: undefined,
        straight: undefined,
        draft: undefined,
        // The TV's focus goes back to that chip (#2918).
        returned: 'genero',
      },
    },
  })
})

void test('Explorar closes the filters, then the rating, then the search', () => {
  const results = { query: '', filters: { genero: 'drama' } }
  const draft = { filters: { genero: 'drama,horror' }, found: [] }
  assert.deepEqual(
    backStep({ ...home, search: { ...results, editing: true, draft } }, true),
    {
      step: 'show',
      to: {
        ...home,
        search: {
          ...results,
          editing: false,
          facet: undefined,
          straight: undefined,
          draft: undefined,
          // The TV's focus goes back to Filtros (#2918).
          returned: 'filters',
        },
      },
    },
  )
  assert.deepEqual(
    backStep({ ...home, search: { ...results, rating: 'tt9000102' } }, true),
    {
      step: 'show',
      to: { ...home, search: { ...results, rating: undefined } },
    },
  )
  const earlier = { query: '', filters: {} }
  assert.deepEqual(
    backStep({ ...home, search: { ...results, back: earlier } }, true),
    { step: 'show', to: { ...home, search: earlier }, clearSelection: true },
  )
  assert.deepEqual(backStep({ ...home, search: results }, true), {
    step: 'show',
    to: { ...home, search: undefined },
    clearSelection: true,
  })
  assert.deepEqual(
    backStep({ ...home, search: results, pending: true }, true),
    { step: 'home', clearSelection: true },
  )
})

void test('her other pages go back to where they opened, else to Início', () => {
  const menu = { kind: 'menu' }
  assert.deepEqual(backStep({ kind: 'menu', back: home }, true), {
    step: 'shelf',
    to: home,
  })
  assert.deepEqual(backStep(menu, true), { step: 'return-home' })
  // Ajustes (#2972) goes back to Você, on the row that opened it.
  assert.deepEqual(
    backStep({ kind: 'menu', unlock: true, back: home }, true),
    {
      step: 'show',
      to: { kind: 'menu', unlock: undefined, back: home },
    },
    'from the PIN of what waits there (#3425), Você',
  )
  assert.deepEqual(
    backStep({ kind: 'menu', settings: true, back: home }, true),
    {
      step: 'show',
      to: { kind: 'menu', settings: undefined, focus: 'settings', back: home },
    },
  )
  // Ajustes técnicos goes back to the Casa, and the Casa to Você (#2988).
  assert.deepEqual(
    backStep({ kind: 'household', technical: true, menu }, true),
    {
      step: 'show',
      to: {
        kind: 'household',
        technical: undefined,
        focus: 'Ajustes técnicos',
        menu,
      },
    },
  )
  // Amigos opens from her Perfil where it has no tab, and goes back there.
  const profile = { kind: 'social', menu }
  // The TV's remote (#3036) covers any page and goes back to it.
  assert.deepEqual(backStep({ kind: 'remote', back: profile }, true), {
    step: 'show',
    to: profile,
  })
  assert.deepEqual(backStep({ kind: 'social', menu, back: profile }, true), {
    step: 'show',
    to: profile,
  })
  assert.deepEqual(backStep({ kind: 'accounts', menu }, true), {
    step: 'show',
    to: menu,
  })
  assert.deepEqual(backStep({ kind: 'accounts' }, true), {
    step: 'return-home',
  })
  for (const kind of [
    'import',
    'device',
    'reports',
    'services',
    'social',
    'site',
    'household',
  ])
    assert.deepEqual(backStep({ kind, menu }, true), { step: 'show', to: menu })
  // Importar goes back to the Meu gosto that opened it (#2985).
  const taste = { kind: 'social', section: 'taste', menu }
  assert.deepEqual(backStep({ kind: 'import', menu, back: taste }, true), {
    step: 'show',
    to: taste,
  })
  assert.deepEqual(backStep({ kind: 'about', back: menu }, true), {
    step: 'show',
    to: menu,
  })
  const login = { kind: 'login' }
  assert.deepEqual(backStep({ kind: 'about', back: login }, false), {
    step: 'show',
    to: login,
  })
  for (const kind of ['you', 'friends', 'connect', 'sessions']) {
    assert.deepEqual(backStep({ kind, back: home }, true), {
      step: 'show',
      to: home,
    })
    assert.deepEqual(backStep({ kind }, true), { step: 'launch' })
  }
  const list = { kind: 'sessions', back: home }
  assert.deepEqual(backStep({ kind: 'session', back: home, list }, true), {
    step: 'show',
    to: list,
  })
  // O que assistir? (#2956), from the Sessões or from Início.
  assert.deepEqual(backStep({ kind: 'ask', back: home, list }, true), {
    step: 'show',
    to: list,
  })
  // Or from the title it asks for more like (#2978).
  const title = { kind: 'shelf', film: { id: 'tt1' } }
  assert.deepEqual(backStep({ kind: 'ask', back: title }, true), {
    step: 'show',
    to: title,
  })
  assert.deepEqual(
    backStep({ kind: 'shelf', film: { id: 'tt2' }, from: title }, true),
    { step: 'show', to: title },
  )
  // Explorar opened by a theme of its Parecidos (#3842): out of the search,
  // the title again; a film of the results goes back to them first.
  const search = { query: '', filters: { tag: 'christmas' } }
  const explored = { kind: 'shelf', search, exploredFrom: title }
  assert.deepEqual(backStep(explored, true), { step: 'show', to: title })
  assert.deepEqual(backStep({ ...explored, film: { id: 'tt3' } }, true), {
    step: 'show',
    to: { ...explored, film: undefined },
  })
  // And from the page of a country (#3818).
  const country = { kind: 'facet', back: title }
  assert.deepEqual(backStep({ ...explored, exploredFrom: country }, true), {
    step: 'show',
    to: country,
  })
  assert.deepEqual(backStep({ kind: 'ask', back: home }, true), {
    step: 'show',
    to: home,
  })
  assert.deepEqual(backStep({ kind: 'session', back: home }, true), {
    step: 'show',
    to: home,
  })
  // A page on its way in her shell: Início.
  assert.deepEqual(backStep({ kind: 'start' }, true), { step: 'home' })
  assert.deepEqual(backStep({ kind: 'start' }, false), { step: 'system' })
})

void test('a failed page leaves; Downloads goes back to her launch', () => {
  assert.deepEqual(backStep({ kind: 'error' }, false), { step: 'leave' })
  // Opened from the login, it closed the app (#2884).
  assert.deepEqual(backStep({ kind: 'downloads' }, false), {
    step: 'return-home',
  })
  for (const kind of ['library', 'unlock'])
    assert.deepEqual(backStep({ kind }, false), { step: 'downloads' })
})

void test('Conectar celular goes back to its row of Você (#3424)', () => {
  const menu = { kind: 'menu', focus: 'connect', back: { kind: 'shelf' } }
  assert.deepEqual(backStep({ kind: 'connect', back: menu }, true), {
    step: 'show',
    to: menu,
  })
})

void test('Downloads opened from Você goes back to its row (#2955)', () => {
  const menu = { kind: 'menu', focus: 'downloads' }
  assert.deepEqual(backStep({ kind: 'downloads', menu }, true), {
    step: 'show',
    to: menu,
  })
  // A profile's downloads and its PIN keep the way back.
  for (const kind of ['library', 'unlock'])
    assert.deepEqual(backStep({ kind, menu }, true), {
      step: 'downloads',
      menu,
    })
})

void test('Back never returns to the login or the picker once she is in', () => {
  const login = { kind: 'login' }
  // Before she signs in, Sua Conta and the pairing go back to the login.
  assert.deepEqual(backStep({ kind: 'you', back: login }, false), {
    step: 'show',
    to: login,
  })
  assert.deepEqual(backStep({ kind: 'pair' }, false), {
    step: 'show',
    // The login opens on Entrar com QR, where she left it.
    to: { ...login, from: 'pair' },
  })
  // Sua Conta connects the phone to a Casa (#3199), and is what Back returns to.
  const you = { kind: 'you', back: login }
  assert.deepEqual(backStep({ kind: 'pair', back: you }, false), {
    step: 'show',
    to: you,
  })
  // The TV opens on the pairing's QR (#3039): Back closes the app there, and
  // leaves the password for it.
  const pair = { kind: 'pair', qr: 'data:image/png;base64,' }
  assert.deepEqual(backStep(pair, false), { step: 'system' })
  assert.deepEqual(backStep({ ...login, back: pair }, false), {
    step: 'show',
    to: { ...pair, from: 'password' },
  })
  for (const kind of ['login', 'profiles', 'pair'])
    assert.deepEqual(backStep({ kind: 'you', back: { kind } }, true), {
      step: 'return-home',
    })
  // The picker's own PIN prompt takes Back; on the login, Back closes the app.
  for (const kind of ['profiles', 'login'])
    assert.deepEqual(backStep({ kind }, false), { step: 'system' })
})

void test('a device the Casa took out leaves its pages, but not the way in nor its downloads', () => {
  for (const kind of ['shelf', 'session', 'administration', 'profiles'])
    assert.equal(leavesWithCasa(kind), true)
  for (const kind of ['login', 'pair', 'downloads'])
    assert.equal(leavesWithCasa(kind), false)
})

void test('Back from a show keeps the exact broadcast and selected calendar period', () => {
  const search = {
    query: '',
    filters: { destaque: 'lancamentos' },
    calendar: { vista: 'semana', data: '2026-11-16', todas: 'sim' },
    broadcast: 'simkl:931899:2',
  }
  const film = { id: 'tt2560140', kind: 'show' }
  assert.deepEqual(backStep({ ...home, search, film }, true), {
    step: 'show',
    to: { ...home, search, film: undefined },
  })
})

void test('the page of a person goes back to the title that opened it, and a title of hers to it (#4518)', () => {
  const credit = { id: 'Q1', name: 'Helena' }
  const title = { ...home, film: { id: 'tt1', credit }, from: home }
  const person = { kind: 'name', id: 'Q1', back: title }
  assert.deepEqual(backStep(person, true), { step: 'show', to: title })
  const opened = { ...home, film: { id: 'tt2' }, from: person }
  assert.deepEqual(backStep(opened, true), { step: 'show', to: person })
  // The place among her names is only for that return.
  const back = dismissCredit(title)
  assert.equal(back.film.credit, undefined)
  assert.equal(dismissCredit(back), back)
})

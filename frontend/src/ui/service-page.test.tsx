// @vitest-environment happy-dom
// The screen of the connected services (#4196): what each one offers, by what is true of it.
import {
  cleanup,
  fireEvent,
  renderHook,
  screen,
  within,
} from '@testing-library/react'
import {
  isConnectable,
  type ServiceView,
} from '@filmes/finder/service-connections'
import { afterEach, expect, test } from 'vite-plus/test'
import { showScreen } from '../../test/show-screen'
import { useFromApp } from './from-app'
import { ServicesScreen } from './service-page'

afterEach(cleanup)

const VIEW: ServiceView = {
  service: 'simkl',
  way: 'both',
  connected: true,
  remains: false,
  titles: 10,
  own: 0,
  counted: 0,
  waiting: [],
  syncing: false,
  syncedAt: Date.UTC(2026, 10, 20, 15),
  failed: false,
  waitUntil: null,
  slow: false,
  endsAt: null,
  endsSoon: false,
  stopped: null,
  undo: null,
}

const show = (services: ServiceView[], more: object = {}) =>
  showScreen(
    '/servicos',
    <ServicesScreen
      page={{ status: 'open', name: 'Vera', child: false, services }}
      inApp
      {...more}
    />,
  )
const text = () => document.body.textContent
/** The form that posts there, with what it sends. */
const formTo = (action: string) =>
  [...document.querySelectorAll('form')]
    .filter((form) => form.getAttribute('action') === action)
    .map((form) => Object.fromEntries(new FormData(form)))

test.each(['trakt', 'simkl', 'anilist', 'kitsu', 'myanimelist'] as const)(
  'before she connects %s, she reads what is read, kept and sent, and says yes',
  async (service) => {
    expect(isConnectable(service)).toBe(true)
    await show([{ ...VIEW, service, connected: false, syncedAt: null }], {
      service,
    })
    for (const does of ['O Finder lê', 'servidor dele', 'O Finder envia'])
      expect(text()).toContain(does)
    const yes = document.querySelector<HTMLInputElement>(
      'input[name="consentir"]',
    )!
    expect(yes.form?.getAttribute('action')).toBe(`/${service}/conectar`)
    expect(yes.required).toBe(true)
  },
)

test('a form with no yes says so by the box, with the focus there', async () => {
  await show(
    [
      { ...VIEW, service: 'trakt', connected: false },
      { ...VIEW, connected: false },
    ],
    { service: 'trakt', error: 'consentimento' },
  )
  const said = screen.getByRole('alert')
  expect(said.textContent).toContain('Marque a caixa para conectar o Trakt.')
  const box = document.activeElement!
  expect(box.getAttribute('role')).toBe('checkbox')
  const form = box.closest('form')!
  expect(form.getAttribute('action')).toBe('/trakt/conectar')
  expect(form.contains(said)).toBe(true)
  const by = document.getElementById(box.getAttribute('aria-describedby')!)
  expect(by?.contains(said)).toBe(true)
})

test('an access that is not renewed says its end, and near it asks for a new yes', async () => {
  const endsAt = Date.UTC(2027, 10, 20, 15)
  const view = { ...VIEW, service: 'anilist' as const, endsAt }
  await show([view])
  expect(text()).toContain('pede uma nova autorização')
  expect(formTo('/anilist/conectar')).toEqual([])
  cleanup()
  await show([{ ...view, endsSoon: true }])
  expect(screen.getByRole('alert').textContent).toContain(
    'Conecte de novo antes disso',
  )
  expect(formTo('/anilist/conectar')).toHaveLength(1)
  expect(
    screen.getByRole('button', { name: 'Conectar o AniList de novo' }),
  ).toBeDefined()
  expect(text()).toContain('desmarca aqui no meio continua contado lá')
  // What goes on now goes on.
  expect(formTo('/servicos/sincronizar')).toEqual([{ servico: 'anilist' }])
})

const KITSU: ServiceView = { ...VIEW, service: 'kitsu', connected: false }

test('Kitsu asks for the password there, and says first where it goes', async () => {
  await show([KITSU, { ...VIEW, service: 'trakt', connected: false }])
  const secret = screen.getByLabelText<HTMLInputElement>('Senha do Kitsu')
  const name = screen.getByLabelText<HTMLInputElement>(
    'E-mail ou nome de usuário do Kitsu',
  )
  // Trakt asks for none.
  expect(document.querySelectorAll('[type="password"]')).toHaveLength(1)
  expect([secret.type, secret.name, name.name]).toEqual([
    'password',
    'senha',
    'usuario',
  ])
  for (const field of [name, secret]) {
    expect(field.required).toBe(true)
    expect(field.autocomplete).toBe('off')
    const said = document.getElementById(
      field.getAttribute('aria-describedby')!,
    )!
    expect(said.textContent).toContain('passa uma vez pelo servidor do Finder')
    expect(
      said.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  }
  const form = secret.form!
  expect([form.getAttribute('action'), form.method]).toEqual([
    '/kitsu/conectar',
    'post',
  ])
  expect(form.textContent).not.toContain('Depois você volta')
})

test.each([
  ['senha', /não aceitou esse usuário/, true],
  ['dados', /Escreva o seu usuário/, true],
  ['tentativas', /Espere 15 minutos/, false],
  ['fila', /Espere um minuto/, false],
  ['indisponivel', /não quer dizer que a sua senha está errada/, false],
] as const)(
  'a login that failed by %s says so, with the form open and empty',
  async (error, words, byField) => {
    await show([KITSU], { service: 'kitsu', error })
    const said = screen.getByRole('alert')
    expect(said.textContent).toMatch(words)
    const secret = screen.getByLabelText<HTMLInputElement>('Senha do Kitsu')
    expect(secret.value).toBe('')
    expect(secret.form!.contains(said)).toBe(byField)
    expect(secret.getAttribute('aria-invalid')).toBe(byField ? 'true' : null)
    expect(document.activeElement?.getAttribute('name') === 'usuario').toBe(
      byField,
    )
  },
)

test('after an undo, she reads how much stayed there and why', async () => {
  const undo = { until: 1, changes: 0, checks: true, running: false, stayed: 3 }
  const kitsu = { ...VIEW, service: 'kitsu' } as const
  await show([{ ...kitsu, undo }], { service: 'kitsu', notice: 'desfeito' })
  expect(text()).toContain('3 mudanças continuam no Kitsu')
  expect(text()).not.toContain('O Finder desfez o que tinha enviado')
  cleanup()
  await show([kitsu], { service: 'kitsu', notice: 'desfeito' })
  expect(text()).toContain('O Finder desfez o que tinha enviado')
})

test('she reads which episodes the service goes on counting', async () => {
  await show([{ ...VIEW, service: 'kitsu', counted: 1 }])
  expect(text()).toContain(
    '1 episódio que você desmarcou aqui continua contado no Kitsu',
  )
  cleanup()
  await show([{ ...VIEW, service: 'kitsu' }])
  expect(text()).not.toContain('continua contado')
})

test('before she disconnects, she reads that the undo ends then', async () => {
  const undo = {
    until: Date.UTC(2026, 11, 20),
    changes: 3,
    checks: true,
    running: false,
    stayed: 0,
  }
  await show([{ ...VIEW, undo }])
  expect(text()).toContain('não dá mais para desfazer')
  cleanup()
  await show([VIEW])
  expect(text()).not.toContain('não dá mais para desfazer')
})

test('an undo says what it left there, also once it ended by itself', async () => {
  const undo = { until: 1, changes: 0, checks: true, running: false, stayed: 5 }
  await show([{ ...VIEW, undo }])
  expect(document.body.textContent).toContain('5 mudanças continuam no')
  // What went since may be undone too.
  await show([{ ...VIEW, undo: { ...undo, changes: 2, stayed: 1 } }])
  expect(document.body.textContent).toContain('1 mudança continua no')
  // Whose it is may not be known.
  expect(document.body.textContent).toContain(
    'ou não deu para saber se a mudança era do Finder',
  )
  await show([{ ...VIEW, undo: { ...undo, running: true, stayed: 3 } }])
  expect(document.body.textContent).not.toContain('3 mudanças continuam no')
})

test('a service only written to says its last send, and how its changes come in', async () => {
  await show([{ ...VIEW, service: 'myanimelist', way: 'write' }])
  expect(text()).toContain('Último envio')
  expect(text()).not.toContain('Última sincronização')
  expect(text()).toContain('só entra aqui com um arquivo novo')
  const file = screen.getByRole('link', {
    name: 'Importar o arquivo do MyAnimeList',
  })
  // A link of its own opens the tab: no browser blocks it.
  expect([file.getAttribute('href'), file.getAttribute('target')]).toEqual([
    'https://myanimelist.net/panel.php?go=export',
    '_blank',
  ])
  expect(
    screen
      .getByRole('link', { name: 'Já tenho o arquivo' })
      .getAttribute('href'),
  ).toBe('/meu-gosto/importar?fonte=myanimelist')
})

const SENDS: NonNullable<ServiceView['sends']> = {
  needsFile: false,
  left: 0,
  asks: [],
}
const MAL: ServiceView = {
  ...VIEW,
  service: 'myanimelist',
  way: 'write',
  titles: 0,
  sends: SENDS,
}

test('before MyAnimeList, she reads that nothing is read there, and says yes to no reading', async () => {
  await show([{ ...MAL, connected: false, syncedAt: null, sends: null }])
  // The way to connect is the first button, and the file waits for it (#5146).
  const mal = within(screen.getByRole('region', { name: 'MyAnimeList' }))
  expect(mal.getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Conectar o MyAnimeList',
  ])
  expect(mal.queryByRole('link')).toBeNull()
  expect(formTo('/myanimelist/conectar')).toEqual([])
  fireEvent.click(mal.getByRole('button'))
  expect(
    document.querySelector<HTMLInputElement>('input[name="consentir"]')
      ?.required,
  ).toBe(true)
  expect(document.activeElement?.getAttribute('action')).toBe(
    '/myanimelist/conectar',
  )
  expect(text()).toContain('só chega ao Finder com um arquivo novo')
  expect(text()).toContain('pode passar por cima')
  expect(text()).toContain('Autorizo a guarda e o envio descritos acima')
  expect(text()).not.toContain('Autorizo a leitura')
})

test('the screen says both sides stay the same only of a service that is read', async () => {
  await show([MAL])
  expect(text()).not.toContain('fica igual dos dois lados')
  cleanup()
  await show([VIEW, MAL])
  expect(text()).toContain('dois lados, menos no MyAnimeList, que só recebe.')
  cleanup()
  await show([VIEW])
  expect(text()).toContain('fica igual dos dois lados.')
})

test('without her file, MyAnimeList asks for it and has nothing to send', async () => {
  await show([{ ...MAL, syncedAt: null, sends: { ...SENDS, needsFile: true } }])
  expect(text()).toContain('Para começar, importe o arquivo')
  expect(formTo('/servicos/sincronizar')).toEqual([])
})

test('she says at once of all the titles her file lacks, or of each one, if it goes', async () => {
  const asks = [
    { id: 199, name: 'Glass City', year: 2001 },
    { id: 35760, name: 'Vila Serena', year: null },
  ]
  await show([{ ...MAL, sends: { ...SENDS, left: 40, asks } }])
  expect(text()).toContain('40 animes ainda vão')
  expect(text()).toContain('2 animes esperam a sua resposta')
  const of = (resposta: string, titulos = '199,35760') => ({
    servico: 'myanimelist',
    resposta,
    titulos,
  })
  expect(formTo('/servicos/criar')).toEqual([
    of('criar'),
    of('deixar'),
    of('criar', '199'),
    of('deixar', '199'),
    of('criar', '35760'),
    of('deixar', '35760'),
  ])
  // The answer for all is in sight, outside the fold.
  expect(
    screen.getByRole('button', { name: 'Criar todos' }).closest('details'),
  ).toBeNull()
  expect(
    [...document.querySelectorAll('a')]
      .map((link) => link.getAttribute('href'))
      .filter((href) => href?.includes('myanimelist.net/anime/')),
  ).toEqual([
    'https://myanimelist.net/anime/199',
    'https://myanimelist.net/anime/35760',
  ])
})

test('MyAnimeList with its access ended says to use the same account', async () => {
  await show([{ ...MAL, connected: false, remains: true, sends: null }])
  expect(text()).toContain('Conecte a mesma conta de novo')
  const [connect, erase] = screen.getAllByRole('button')
  expect([connect?.textContent, erase?.textContent]).toEqual([
    'Conectar o MyAnimeList',
    'Apagar o registro do envio',
  ])
})

test('a reading that does not end in time says so, and what an undo waits for', async () => {
  const waitUntil = Date.UTC(2026, 10, 21, 5)
  const undo = {
    until: waitUntil,
    changes: 2,
    checks: true,
    running: true,
    stayed: 0,
  }
  const late = { ...VIEW, failed: true, waitUntil, undo }
  await show([{ ...late, slow: true }])
  expect(text()).toContain('não terminou em 4 minutos')
  expect(text()).toContain('nada entra nem sai')
  expect(text()).toContain('Falta desfazer')
  expect(text()).not.toContain('deu um tempo nos pedidos')
  expect(text()).not.toContain('até uma hora')
  cleanup()
  await show([late])
  expect(text()).toContain('deu um tempo nos pedidos')
  expect(text()).not.toContain('até uma hora')
})

test('MyAnimeList with no connection offers only its file', async () => {
  await show([
    { ...VIEW, service: 'myanimelist', way: 'file', connected: false },
  ])
  expect(document.querySelectorAll('form')).toHaveLength(0)
  expect(
    screen.getByRole('link', { name: 'Importar o arquivo do MyAnimeList' }),
  ).toBeTruthy()
})

test('a stopped deletion keeps at once, and takes out only after she confirms', async () => {
  await show([{ ...VIEW, stopped: { id: 'one', titles: 6, of: 10 } }])
  expect(text()).toContain('6 dos 10 títulos')
  const asked = { servico: 'simkl', parada: 'one' }
  expect(formTo('/servicos/responder')).toEqual([
    { ...asked, resposta: 'devolver' },
  ])
  // Nothing to sync while it waits.
  expect(formTo('/servicos/sincronizar')).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: /tirar do Finder/ }))
  const dialog = await screen.findByRole('dialog', {
    name: 'Tirar 6 títulos do Finder?',
  })
  expect(within(dialog).getByText(/não desfaz/)).toBeTruthy()
  expect(formTo('/servicos/responder')).toContainEqual({
    ...asked,
    resposta: 'tirar',
  })
})

test.each([
  [true, 'também fica como está'],
  [false, 'não tem como ver'],
])(
  'the undo asks first, and says whether it sees her later changes (%s)',
  async (checks, said) => {
    const undo = { until: Date.UTC(2026, 11, 20), changes: 3, checks }
    await show([{ ...VIEW, undo: { ...undo, running: false, stayed: 0 } }])
    expect(formTo('/servicos/desfazer')).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer o envio' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(said)
    // Where it cannot see, one she already had may go too.
    expect(dialog.textContent!.includes('O que você já tinha lá fica')).toBe(
      checks,
    )
    expect(formTo('/servicos/desfazer')).toEqual([{ servico: 'simkl' }])
  },
)

test('a title with no place has a way to it in the Finder and there', async () => {
  const waiting = {
    key: 'simkl:1',
    kind: 'show',
    name: 'Vila Serena',
    year: 2019,
    number: '1',
    page: 'https://simkl.com/tv/1',
    reason: 'no_episode',
    title: 'tt9050701',
    episodes: 2,
  } as const
  await show([
    {
      ...VIEW,
      waiting: [
        waiting,
        { ...waiting, key: 'simkl:2', name: 'Outra', title: null },
      ],
    },
  ])
  const links = [...document.querySelectorAll('li a')].map((link) =>
    link.getAttribute('href'),
  )
  expect(links).toEqual([
    '/serie/tt9050701',
    'https://simkl.com/tv/1',
    '/explorar?q=Outra',
    'https://simkl.com/tv/1',
  ])
  expect(formTo('/servicos/dispensar')).toEqual([
    { servico: 'simkl', titulo: 'simkl:1' },
    { servico: 'simkl', titulo: 'simkl:2' },
  ])
  expect(screen.getByRole('button', { name: /Vila Serena/ })).toBeTruthy()
})

test('a child’s profile connects nothing and only takes out what it had', async () => {
  const page = {
    status: 'open',
    name: 'Vera',
    child: true,
    services: [VIEW, { ...VIEW, service: 'trakt', connected: false }],
  }
  await show([], { page })
  expect(text()).toContain('não conecta contas de fora')
  expect(
    [...document.querySelectorAll('form')].map((form) =>
      form.getAttribute('action'),
    ),
  ).toEqual(['/simkl/desconectar'])
})

test('the page the app opened leads back to it, after the service too', async () => {
  const back = () => screen.queryByRole('link', { name: 'Voltar ao Finder' })
  await show([VIEW])
  expect(back()).toBeNull()
  cleanup()
  await show([VIEW], { fromApp: true })
  expect(back()?.getAttribute('href')).toBe('finder://voce/servicos')
  cleanup()

  const { result, rerender } = renderHook(useFromApp, { initialProps: false })
  expect(result.current).toBe(false)
  rerender(true)
  expect(result.current).toBe(true)
  // Back from the service, the address no longer says it.
  expect(renderHook(() => useFromApp(false)).result.current).toBe(true)
  sessionStorage.clear()
})

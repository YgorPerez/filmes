// @vitest-environment happy-dom
// The Sessions list and a Session's page: what each shows, and where its
// links go.
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import {
  afterEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import type { CartazPage } from '#/platform/billboard'
import type { SessionItem } from '#/platform/sessions'
import { BILLBOARD } from './billboard.copy'
import { CLOSED as TOLD, MODEL } from './billboard.fixture'
import { SessionList, SessionScreen } from './sessions'
import { SESSION_EDIT } from './session-edit.copy'
import { SESSIONS } from './sessions.copy'
import { saveVoting } from './phone-ask'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const OPEN: SessionItem = {
  id: '2026-11-20-iara',
  date: '2026-11-20',
  request: 'eu e a Iara',
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
  ],
  recommendation: [
    { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    { position: 2, id: 'tt9000601', title: 'Pequenos Milagres' },
  ],
  open: true,
  chosen: null,
  moods: ['leve'],
  constraints: ['até 2h', 'com criança de 7 anos'],
  version: 1,
  toTell: true,
  additions: [],
}

const CLOSED: SessionItem = {
  ...OPEN,
  id: '2026-11-19-quim',
  date: '2026-11-19',
  request: null,
  attendees: [{ person: 'quim', name: 'Quim', owner: false }],
  open: false,
  toTell: false,
  chosen: { id: 'tt9000601', title: 'Pequenos Milagres' },
  moods: [],
  constraints: [],
}

describe('the Sessions list', () => {
  it('never shows the id of a chosen film the Catálogo lacks (#1034)', () => {
    render(
      <SessionList
        sessions={[{ ...CLOSED, chosen: { id: 'tt1306980', title: null } }]}
      />,
    )
    const [row] = screen.getAllByRole('listitem')
    expect(row!.textContent).toContain('Viram um filme fora do Catálogo')
    expect(row!.textContent).not.toContain('tt1306980')
  })

  it('says “aberta”, not “para contar”, on the day the Session was opened (#936)', () => {
    render(<SessionList sessions={[{ ...OPEN, toTell: false }]} />)
    const [row] = screen.getAllByRole('listitem')
    expect(row!.textContent).toContain(SESSIONS.list.open)
    expect(row!.textContent).not.toContain(SESSIONS.list.toTell)
  })

  it('says the Climas and Restrições when the Dono typed no words', () => {
    render(<SessionList sessions={[{ ...OPEN, request: null }]} />)
    expect(screen.getByRole('listitem').textContent).toContain('até 2h')
  })
})

describe('the Sessions list, its name and when empty', () => {
  it('an open Session with no film says so on its row', () => {
    render(<SessionList sessions={[{ ...OPEN, recommendation: [] }]} />)
    expect(screen.getByRole('listitem').textContent).toContain(
      SESSIONS.films(0),
    )
  })
})

const PAGE: CartazPage = {
  session: OPEN,
  billboard: MODEL,
  warnings: [],
  addition: null,
}

/** The head's ⋯, opened: a sheet with the JavaScript (#1533). */
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: SESSIONS.session.menu }))
  return screen.getByRole('dialog', { name: SESSIONS.session.menuTitle })
}

describe('the head’s ⋯ (#272, #1509, #1533)', () => {
  it('opens a sheet with its actions as rows with an icon, and the key of the Forças', async () => {
    const user = userEvent.setup()
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    render(
      <SessionScreen
        page={{
          ...PAGE,
          sessionLink,
          billboard: { ...MODEL, panel: { popularity: 4 } },
        }}
      />,
    )
    const menu = await openMenu(user)
    const rows = [...menu.querySelector('ul')!.children] as HTMLElement[]
    // Chamar, the Painel's line, Surpreenda-me and Editar pedido moved
    // here from the page (#1533).
    expect(rows.map((row) => row.textContent)).toEqual([
      'Chamar',
      SESSIONS.list.feedback,
      SESSIONS.editAttendees.title,
      SESSION_EDIT.menu,
      'Painel: Desconhecido',
      SESSIONS.session.groupStats,
    ])
    for (const row of rows) expect(row.querySelector('svg')).not.toBeNull()
    // Each row its own icon: Chamar is no Editar Presentes (#1597).
    const icons = rows.map((row) => row.querySelector('svg')!.innerHTML)
    expect(new Set(icons).size).toBe(icons.length)
    // The Painel's line leads to Editar o pedido, which changes it.
    expect(
      within(menu)
        .getByRole('link', { name: 'Painel: Desconhecido' })
        .getAttribute('href'),
    ).toBe(
      within(menu)
        .getByRole('link', { name: SESSION_EDIT.menu })
        .getAttribute('href'),
    )
    expect(
      within(menu)
        .getByRole('link', { name: SESSIONS.session.groupStats })
        .getAttribute('href'),
    ).toBe(
      `/estatisticas/grupo?p=${PAGE.session.attendees.map((a) => a.person).join(',')}`,
    )
    // The key of the Forças opens in place.
    const key = within(menu).getByText(BILLBOARD.legend).closest('details')!
    expect(key.open).toBe(false)
    await user.click(within(menu).getByText(BILLBOARD.legend))
    expect(key.open).toBe(true)
    expect(within(key).getByText(BILLBOARD.legendLead)).toBeTruthy()
  })
})

describe('the head’s ⋯ (#272, #1509, #1533), second part', () => {
  it('closes on Fechar', async () => {
    const user = userEvent.setup()
    render(<SessionScreen page={PAGE} />)
    const menu = await openMenu(user)
    await user.click(within(menu).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the head, one row on top (#1509, #1533)', () => {
  it('has only the date, Votar and the ⋯: no Chamar, no Painel, no "?"', () => {
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    const voteLink = '/participar/votar?sessao=x&chave=y&presente=bruno'
    render(
      <SessionScreen
        page={{
          ...PAGE,
          sessionLink,
          voteLink,
          billboard: { ...MODEL, panel: { popularity: 4 } },
        }}
      />,
    )
    const head = screen.getByRole('banner')
    expect(within(head).queryByLabelText(BILLBOARD.legend)).toBeNull()
    expect(within(head).queryByRole('button', { name: 'Chamar' })).toBeNull()
    expect(screen.queryByText(/^Painel:/)).toBeNull()
    expect(
      within(head).getByRole('link', { name: SESSIONS.session.vote }),
    ).toBeTruthy()
    expect(
      within(head).getByRole('button', { name: SESSIONS.session.menu }),
    ).toBeTruthy()
    expect(
      within(head).queryByRole('link', { name: SESSION_EDIT.menu }),
    ).toBeNull()
  })

  it('leaves Editar pedido out of the ⋯ for a Dono who was not there, and on a told Session', async () => {
    const user = userEvent.setup()
    const absent = {
      ...PAGE.session,
      attendees: PAGE.session.attendees.map((a) => ({ ...a, owner: false })),
    }
    const told = { ...PAGE.session, open: false }
    for (const session of [absent, told]) {
      render(<SessionScreen page={{ ...PAGE, session }} />)
      await openMenu(user)
      expect(screen.queryByRole('link', { name: SESSION_EDIT.menu })).toBeNull()
      cleanup()
    }
  })
})

describe('the head’s Presentes (#1090)', () => {
  const head = () => screen.getByRole('banner')

  it('links only the Presentes whose page the Conta opens (#516)', () => {
    render(<SessionScreen page={{ ...PAGE, personPages: ['bruno'] }} />)
    expect(within(head()).queryByRole('link', { name: 'Iara' })).toBeNull()
    expect(within(head()).getByText('Iara')).toBeTruthy()
    expect(within(head()).getByRole('link', { name: 'Você' })).toBeTruthy()
  })
})

describe('the Link da Sessão without the JavaScript (#1090)', () => {
  // The server's page, as a browser without the JavaScript keeps it.
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('makes Chamar a link to it, in the ⋯ menu', () => {
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    document.body.innerHTML = renderToString(
      <SessionScreen page={{ ...PAGE, sessionLink }} />,
    )
    expect(
      screen.getByRole('link', { name: 'Chamar' }).getAttribute('href'),
    ).toBe(sessionLink)
  })
})

/** The Session's page under a router at `path`; gives the router. */
function renderSessionAt(path: string, loader?: () => Promise<void> | void) {
  const router = createRouter({
    routeTree: createRootRoute({
      ...(loader ? { loader } : {}),
      component: () => <SessionScreen page={PAGE} />,
    }),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

/** The first card's Trocar, a mark kept until it is sent. */
const swapFirst = () =>
  within(screen.getAllByRole('article')[0]!).getByRole('button', {
    name: 'Trocar',
  })
const swapped = () => swapFirst().getAttribute('aria-pressed') === 'true'

describe('a Session’s page, a refused reply', () => {
  it('keeps a refused Cartaz reply ready to retry and clears it when saved', async () => {
    const path = '/sessoes/2026-11-20-iara'
    const pending = Promise.withResolvers<Response>()
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce(Response.json({ to: `${path}?feito=anotada` })),
    )
    const router = renderSessionAt(path)
    const user = userEvent.setup()
    await screen.findAllByRole('article')
    await user.click(swapFirst())
    await user.click(screen.getByRole('button', { name: 'Enviar' }))
    // The fieldset around it turns it off (happy-dom's `:disabled` does
    // not see the fieldset).
    expect(
      screen
        .getByRole<HTMLButtonElement>('button', { name: 'Enviando…' })
        .closest('fieldset')?.disabled,
    ).toBe(true)

    pending.resolve(Response.json({ to: `${path}?erro=indisponivel` }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      SESSIONS.session.refusals.indisponivel,
    )
    expect(router.state.location.href).toBe(path)
    expect(swapped()).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => {
      expect(router.state.location.href).toBe(`${path}?feito=anotada`)
      expect(swapped()).toBe(false)
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })
})

describe('a Session’s page, the marks and the Link da Sessão', () => {
  it('keeps the Cartaz marks until the new Cartaz is in', async () => {
    const path = '/sessoes/2026-11-20-iara'
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() =>
        Promise.resolve(Response.json({ to: `${path}?feito=regerada` })),
      ),
    )
    const reload = Promise.withResolvers<void>()
    let first = true
    const loads = vi.fn<() => Promise<void> | void>(() => {
      if (first) first = false
      else return reload.promise
    })
    renderSessionAt(path, loads)
    const user = userEvent.setup()
    await screen.findAllByRole('article')
    await user.click(swapFirst())
    expect(localStorage.length).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(loads).toHaveBeenCalledTimes(2))
    expect(swapped()).toBe(true)
    expect(localStorage.length).toBe(1)
    reload.resolve()
    await waitFor(() => expect(swapped()).toBe(false))
    expect(localStorage.length).toBe(0)
  })

  it('shares the Link da Sessão from the Cartaz, copied without a share sheet (#1037)', async () => {
    const user = userEvent.setup()
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    render(<SessionScreen page={{ ...PAGE, sessionLink }} />)

    // Behind Chamar, in the ⋯ (#1533), in its dialog (#1509).
    await user.click(
      within(await openMenu(user)).getByRole('button', { name: 'Chamar' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await user.click(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    )
    expect(await navigator.clipboard.readText()).toBe(
      `Vem escolher o filme de hoje: ${sessionLink}`,
    )
    expect(
      screen.getByText('Copiado', { selector: '[role=status]' }),
    ).toBeTruthy()
    // The word takes the button's place, not a line under it (#1238).
    expect(
      within(dialog).getByRole('button', { name: 'Compartilhar' }).textContent,
    ).toContain('Copiado')
  })
})

describe('a Session’s page, the marks and the Link da Sessão, second part', () => {
  it('offers the Dono her own swipe, by the login, only when she may vote (#376)', () => {
    const voteLink = '/participar/votar?sessao=x&chave=y&presente=bruno'
    render(<SessionScreen page={{ ...PAGE, voteLink }} />)
    expect(
      screen.getByRole('link', { name: SESSIONS.session.vote }),
    ).toHaveProperty('href', `http://localhost:3000${voteLink}`)
    cleanup()
    render(<SessionScreen page={{ ...PAGE, voteLink: null }} />)
    expect(
      screen.queryByRole('link', { name: SESSIONS.session.vote }),
    ).toBeNull()
  })

  it('Votar opens the same-phone turns, and says Voltar à votação while this browser keeps some (#1530)', async () => {
    const voteLink = '/participar/votar?sessao=x&chave=y&presente=bruno'
    const opened = vi.fn<(event: Event) => void>()
    window.addEventListener('filmes-votar', opened)
    onTestFinished(() => {
      window.removeEventListener('filmes-votar', opened)
      localStorage.clear()
    })
    render(<SessionScreen page={{ ...PAGE, voteLink, voted: true }} />)
    fireEvent.click(screen.getByRole('link', { name: SESSIONS.session.vote }))
    expect(opened).toHaveBeenCalledOnce()
    act(() => saveVoting(PAGE.session.id, { turns: {} }))
    const back = screen.getByRole('link', { name: SESSIONS.session.voteBack })
    expect(back).toHaveProperty('href', `http://localhost:3000${voteLink}`)
    // Secondary, not the velvet: the films lead the page (#1589).
    expect(back.className.split(' ')).not.toContain('bg-brand')
  })
})

describe('a Session’s page, the Link da Sessão as a QR code (#396)', () => {
  const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'

  // The dialog itself opens in Chrome: session-qr.stories.tsx.

  it('has no Chamar without the link or once the Session is told', async () => {
    const user = userEvent.setup()
    render(<SessionScreen page={PAGE} />)
    await openMenu(user)
    expect(screen.queryByRole('button', { name: 'Chamar' })).toBeNull()
    cleanup()
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: { ...OPEN, open: false },
          billboard: TOLD,
          sessionLink,
        }}
      />,
    )
    await openMenu(user)
    expect(screen.queryByRole('button', { name: 'Chamar' })).toBeNull()
  })
})

const TONIGHT_FILM = {
  film: 'tt9000601',
  title: 'Pequenos Milagres',
  reason: 'Porque você e Iara gostam de Rui Tavares',
  confirmed: false,
  waiting: [] as string[],
  allYes: [] as string[],
}

/** The Cartaz with Hoje é este (#398); `owner`: Bruno is among the
 * Presentes. */
const withTonight = (
  more: Partial<typeof TONIGHT_FILM>,
  owner = true,
): CartazPage => ({
  ...PAGE,
  billboard: {
    ...MODEL,
    attendees: MODEL.attendees.map((p) =>
      p.slug === 'bruno' ? { ...p, owner } : p,
    ),
    tonight: { ...TONIGHT_FILM, ...more },
  },
})

const ASK = 'Sugerir com os Votos de agora'

describe('a Session’s page, Hoje é este (#398)', () => {
  it('suggests the group order’s first film with its Motivo, and the Dono confirms it', () => {
    const first = MODEL.films[0]!.id
    render(<SessionScreen page={withTonight({ film: first })} />)
    const form = screen.getByRole('form', { name: 'Hoje é este?' })
    expect(form.getAttribute('action')).toBe('/sessoes/2026-11-20-iara/hoje')
    const film = form.querySelector('input[name=filme]') as HTMLInputElement
    expect(film.value).toBe(first)
    expect(within(form).getByRole('button', { name: 'Confirmar' })).toBeTruthy()
    const reason =
      'O que teve mais sins. Porque você e Iara gostam de Rui Tavares.'
    expect(screen.getByText(reason)).toBeTruthy()
  })

  it('a film below one nobody voted on is not called the first (#1075)', () => {
    render(<SessionScreen page={withTonight({})} />)
    expect(screen.queryByText(/O que teve mais sins/u)).toBeNull()
    expect(
      screen.getByText('Porque você e Iara gostam de Rui Tavares.'),
    ).toBeTruthy()
  })

  it('waits for the others, under the list only who still owes Votos (#1533)', () => {
    render(<SessionScreen page={withTonight({ waiting: ['iara'] })} />)
    expect(screen.getByText('Falta o Voto de Iara.')).toBeTruthy()
    const title = screen.queryByText('Pequenos Milagres', { selector: 'p' })
    expect(title).toBeNull()
    // No Sugerir, no Surpreenda-me on the page: the draw is in the ⋯.
    expect(screen.queryByRole('link', { name: ASK })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Surpreenda-me' })).toBeNull()
    expect(screen.queryByText(/Já viram um filme\?/)).toBeNull()
  })

  it('suggests from the Votos so far when the Dono asks', () => {
    const page = withTonight({ waiting: ['iara'] })
    render(<SessionScreen page={page} suggest />)
    expect(
      screen.getByText('Com os Votos de agora. Falta o Voto de Iara.'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeTruthy()
  })
})

describe('a Session’s page, Hoje é este with the Ficha (#572)', () => {
  it('shows the compact Ficha técnica of a film on the Cartaz', () => {
    const page = withTonight({ film: 'tt9000104', title: 'As Horas Lentas' })
    render(<SessionScreen page={page} />)
    const tonight = within(screen.getByRole('region', { name: 'Hoje é este?' }))
    expect(
      tonight.getByText(
        'Brasil · português · Marta Lume, Caio Pena, Lia Torres',
      ),
    ).toBeTruthy()
    expect(
      tonight.getByRole('img', { name: 'Classificação indicativa: 12 anos' }),
    ).toBeTruthy()
  })
})

describe('a Session’s page, Hoje é este by whom (#398)', () => {
  it('a Dono not among the Presentes cannot ask', () => {
    render(<SessionScreen page={withTonight({ waiting: ['iara'] }, false)} />)
    expect(screen.queryByRole('link', { name: ASK })).toBeNull()
  })

  it('a Dono not among the Presentes cannot confirm', () => {
    render(<SessionScreen page={withTonight({}, false)} />)
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    const who = screen.getByText('Quem abriu a Sessão confirma.')
    expect(who).toBeTruthy()
  })

  it('once confirmed, the Votos are closed and Contar como foi starts with it', () => {
    render(<SessionScreen page={withTonight({ confirmed: true })} />)
    expect(screen.getByRole('heading', { name: 'Hoje é este' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    const card = screen.getByRole('region', { name: 'Hoje é este' })
    const tell = within(card).getByRole('link', { name: 'Contar como foi' })
    expect(tell.getAttribute('href')).toBe('/sessoes/2026-11-20-iara/contar')
  })
})

/** The film Surpreenda-me drew. */
const drawn = {
  after: ['tt9000101'],
  draw: { film: 'tt9000403', title: 'A Volta do Mar', left: 1 },
}

describe('a Session’s page, Surpreenda-me (#652)', () => {
  it('offers the draw to a Dono among the Presentes, in the ⋯ (#1533)', async () => {
    const user = userEvent.setup()
    render(<SessionScreen page={withTonight({ waiting: ['iara'] })} />)
    const ask = within(await openMenu(user)).getByRole('link', {
      name: 'Surpreenda-me',
    })
    expect(ask.getAttribute('href')).toBe(
      '/sessoes/2026-11-20-iara?surpresa=sim',
    )
  })

  it('shows the drawn film with Confirmar and Outro', () => {
    render(<SessionScreen page={withTonight({})} surprise={drawn} />)
    const form = screen.getByRole('form', { name: 'Surpresa' })
    expect(form.getAttribute('action')).toBe('/sessoes/2026-11-20-iara/hoje')
    const film = form.querySelector('input[name=filme]') as HTMLInputElement
    expect(film.value).toBe('tt9000403')
    expect(
      screen.getByRole('link', { name: 'Outro' }).getAttribute('href'),
    ).toBe('/sessoes/2026-11-20-iara?surpresa=tt9000101,tt9000403')
    // In the sheet its X is Deixa pra lá: no link says it again (#1457).
    expect(screen.queryByRole('link', { name: 'Deixa pra lá' })).toBeNull()
  })
})

describe('a Session’s page, Surpreenda-me at the end (#652)', () => {
  it('has no Outro for the last film, and says when all came out', () => {
    const last = { ...drawn, draw: { ...drawn.draw, left: 0 } }
    const { unmount } = render(
      <SessionScreen page={withTonight({})} surprise={last} />,
    )
    expect(screen.queryByRole('link', { name: 'Outro' })).toBeNull()
    unmount()
    render(
      <SessionScreen
        page={withTonight({})}
        surprise={{ after: ['tt9000101'], draw: null }}
      />,
    )
    expect(
      screen.getByText('Todos os filmes da lista já saíram no sorteio.'),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Sortear de novo' })).toBeTruthy()
  })

  it('is not there once confirmed, nor for a Dono not among the Presentes', async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <SessionScreen page={withTonight({ confirmed: true })} />,
    )
    await openMenu(user)
    expect(screen.queryByRole('link', { name: 'Surpreenda-me' })).toBeNull()
    unmount()
    render(<SessionScreen page={withTonight({}, false)} />)
    await openMenu(user)
    expect(screen.queryByRole('link', { name: 'Surpreenda-me' })).toBeNull()
  })
})

describe('a Session’s page, Todos toparam (#647)', () => {
  const ALL_YES = 'Todos toparam As Horas Lentas'

  it('names the film every Presente said yes to, and the Dono confirms it', () => {
    render(<SessionScreen page={withTonight({ allYes: ['tt9000104'] })} />)
    const form = screen.getByRole('form', { name: ALL_YES })
    expect(form.getAttribute('action')).toBe('/sessoes/2026-11-20-iara/hoje')
    const film = form.querySelector('input[name=filme]') as HTMLInputElement
    expect(film.value).toBe('tt9000104')
  })

  it('a Dono not among the Presentes sees it without Confirmar', () => {
    const page = withTonight({ allYes: ['tt9000104'] }, false)
    render(<SessionScreen page={page} />)
    expect(screen.getByText(ALL_YES)).toBeTruthy()
    expect(screen.queryByRole('form', { name: ALL_YES })).toBeNull()
  })

  it('without one, no banner', () => {
    render(<SessionScreen page={withTonight({})} />)
    expect(screen.queryByText(/Todos toparam/u)).toBeNull()
  })

  it('is one card with one Confirmar when Hoje é este suggests the same film (#1036)', () => {
    const same = { film: 'tt9000104', allYes: ['tt9000104'] }
    render(<SessionScreen page={withTonight(same)} />)
    expect(screen.queryByText(/^Todos toparam As Horas Lentas/u)).toBeNull()
    const card = screen.getByRole('region', {
      name: 'Todos toparam: hoje é este?',
    })
    expect(
      within(card).getAllByRole('button', { name: 'Confirmar' }),
    ).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Confirmar' })).toHaveLength(1)
  })
})

describe('a Session’s page, its warnings (#1036)', () => {
  const noKey =
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse'

  it('says a source with no key once, in plain words', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          warnings: [noKey],
          billboard: { ...MODEL, warnings: [noKey] },
        }}
      />,
    )
    expect(
      screen.getAllByText(/Capas e sinopses voltam daqui a pouco/u),
    ).toHaveLength(1)
    expect(screen.queryByText(/FILMES_/u)).toBeNull()
  })

  it('says one warning as a line, not a one-item list (#1358)', () => {
    render(<SessionScreen page={{ ...PAGE, warnings: [noKey] }} />)
    const line = screen.getByText('Capas e sinopses voltam daqui a pouco.')
    expect(line.closest('ul')).toBeNull()
  })

  it('lists the kept films that left under their own heading (#1352)', () => {
    const left = 'Cais 3 saiu: passa de 1h40.'
    const other = 'só 2 passaram nas Restrições'
    render(<SessionScreen page={{ ...PAGE, warnings: [left, other] }} />)
    // The heading says they left: the line does not say it again (#1407).
    const item = screen.getByText('Cais 3 · passa de 1h40')
    const notice = item.closest('[role="status"]') as HTMLElement
    expect(within(notice).getByText(SESSIONS.session.keptLeft)).toBeTruthy()
    expect(within(notice).queryByText(other)).toBeNull()
    expect(screen.getByText(other)).toBeTruthy()
  })
})

describe('a Session’s page, no Quem já viu? (#1509)', () => {
  it('has no grid over the Cartaz', () => {
    render(<SessionScreen page={PAGE} />)
    expect(screen.queryByText('Quem já viu?')).toBeNull()
  })
})

describe('a Session’s page of a group (#966)', () => {
  it('a group says who still owes her Voto in plain words', () => {
    render(<SessionScreen page={withTonight({ waiting: ['bruno', 'iara'] })} />)
    expect(screen.getByText('Falta o seu Voto e o de Iara.')).toBeTruthy()
  })
})

describe('a Session’s page, the answers from the link (#966)', () => {
  const waiting = [
    {
      person: 'iara',
      name: 'Iara',
      groups: [],
      answers: [],
      seen: [
        {
          film: { id: 'tt9000601', title: 'Pequenos Milagres', year: 2019 },
          reaction: 'like' as const,
        },
      ],
    },
  ]

  it('asks in plain words while the Session is open', () => {
    render(<SessionScreen page={{ ...PAGE, pairwise: waiting }} />)
    expect(
      screen.getByText('Viu e gostou de Pequenos Milagres (2019)'),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Gravar no gosto de Iara' }),
    ).toBeTruthy()
  })

  it('is gone once the Session is counted', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: { ...OPEN, open: false },
          billboard: TOLD,
          pairwise: waiting,
        }}
      />,
    )
    expect(
      screen.queryByRole('button', { name: 'Gravar no gosto de Iara' }),
    ).toBeNull()
  })
})

describe('a Session’s page, the Link da Sessão by hand and what the reply left', () => {
  it('shows the Link da Sessão to select when the clipboard refuses it', async () => {
    const user = userEvent.setup()
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new Error('denied'),
    )
    render(<SessionScreen page={{ ...PAGE, sessionLink }} />)

    await user.click(
      within(await openMenu(user)).getByRole('button', { name: 'Chamar' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await user.click(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    )
    expect(
      screen
        .getByText('Selecione o link abaixo para copiar.')
        .getAttribute('role'),
    ).toBe('status')
    const field = screen.getByRole('textbox', { name: 'Compartilhar' })
    expect((field as HTMLInputElement).value).toBe(sessionLink)
    await user.click(field)
    const input = field as HTMLInputElement
    expect([input.selectionStart, input.selectionEnd]).toEqual([
      0,
      sessionLink.length,
    ])
  })
})

describe('a Session’s page, the acrescentar', () => {
  it('says what Recomendar read of the sentence of a new Session (#1071)', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          reading: {
            understood: ['Clima leve', 'até 1h40'],
            notUnderstood: ['pipoca'],
            ambiguities: [],
          },
        }}
        notice="aberta"
      />,
    )
    expect(screen.getByText(/^Da sua frase, entendi:/).textContent).toBe(
      'Da sua frase, entendi: Clima leve, até 1h40. Deixei “pipoca” de fora.',
    )
  })

  it('says when the sentence gave the request nothing', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          reading: { understood: [], notUnderstood: ['oi'], ambiguities: [] },
        }}
        notice="aberta"
      />,
    )
    expect(
      screen.getByText(SESSIONS.session.sentenceNothing, { exact: false }),
    ).toBeTruthy()
  })
})

describe('a Session’s page, an acrescentar all understood', () => {
  it('says who came in, with no word about keeping a gosto (#272)', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          addition: 'chegou a Rosa e a Iara',
          reading: {
            understood: ['Presente: Rosa', 'Presente: Iara'],
            notUnderstood: [],
            ambiguities: [],
          },
        }}
        notice="regerada"
      />,
    )
    // One redo, one notice (#1407): who came in, then the Refeito, and no
    // other Refeito on the page.
    const [addition] = screen.getAllByRole('status')
    expect(addition!.textContent).toMatch(
      /^Rosa e Iara entraram na Sessão\.Refeito: /u,
    )
    expect(screen.getAllByText(/^Refeito:/u)).toHaveLength(1)
    expect(within(addition!).queryByRole('link')).toBeNull()
  })
})

describe('a Session’s page, an acrescentar only noted and a told Session', () => {
  it('says in one line that Enviar assim only noted the acrescentar', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          addition: 'a Iara odeia terror',
          reading: {
            understood: [],
            notUnderstood: ['Iara odeia terror'],
            ambiguities: [],
          },
        }}
        notice="anotada"
      />,
    )
    // One line, only what happened (#1293): no word on stars nobody gave.
    const [addition, ...rest] = screen.getAllByRole('status')
    expect(addition!.textContent).toBe(
      '“a Iara odeia terror” ficou como anotação; a lista não mudou.',
    )
    expect(rest.map((status) => status.textContent)).not.toContainEqual(
      SESSIONS.session.notices.anotada,
    ) // "Enviar assim" redid nothing: no Refeito of the last redo (#1351).
    expect(screen.queryByText(/^Refeito:/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Fechar aviso' })).toBeNull()
  })
})

describe('a Session’s page, an acrescentar only noted and a told Session, second part', () => {
  it('opens a told Session with the tape given back, and folds the shelf', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: CLOSED,
          billboard: { ...MODEL, open: false },
        }}
      />,
    )
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    expect(tape.textContent).toContain('Pequenos Milagres')
    // The chosen film leads to its page, as on the open Cartaz (#1060).
    expect(
      within(tape)
        .getByRole('link', { name: 'Pequenos Milagres' })
        .getAttribute('href'),
    ).toBe('/filme/tt9000601')
    // A record: no Satisfação of now, which later Sessions change (#272).
    expect(tape.textContent).not.toContain('satisfação')
    expect(
      within(tape)
        .getByRole('link', { name: SESSIONS.session.again })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?presentes=quim')
    expect(
      screen.queryByRole('link', { name: SESSIONS.list.feedback }),
    ).toBeNull()
    // Bruno was not there: no correction for him (#344).
    expect(
      within(tape).queryByRole('link', { name: SESSIONS.session.correct }),
    ).toBeNull()
  })

  it('a Dono who was there may correct what was told (#344)', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: {
            ...CLOSED,
            attendees: [{ person: 'bruno', name: 'Bruno', owner: true }],
          },
          billboard: { ...MODEL, open: false },
        }}
      />,
    )
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    expect(
      within(tape)
        .getByRole('link', { name: SESSIONS.session.correct })
        .getAttribute('href'),
    ).toBe(`/sessoes/${CLOSED.id}/contar?corrigir=sim`)
  })
})

describe('a Session’s page, a told Session', () => {
  it('opens with the shelf label and the Dono’s note above the tape, not in the fold (#346)', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: {
            ...CLOSED,
            chosen: { id: 'tt9000104', title: 'As Horas Lentas' },
          },
          // A note that says more than the label: one that only repeats
          // it is left out (#1407).
          billboard: {
            ...TOLD,
            request: { ...TOLD.request, speech: 'algo leve pra ver com a vó' },
          },
        }}
      />,
    )
    const label = screen.getByRole('img', { name: /^até 2h05/ })
    const note = screen.getByText('algo leve pra ver com a vó')
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    for (const top of [label, note]) {
      expect(top.closest('details')).toBeNull()
      expect(
        top.compareDocumentPosition(tape) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
    expect(screen.getAllByRole('img', { name: /^até 2h05/ })).toHaveLength(1)
  })

  it('right after Contar, says the film told and that each Nota went in (#1358)', () => {
    render(
      <SessionScreen
        notice="contada"
        page={{
          ...PAGE,
          session: {
            ...CLOSED,
            attendees: [
              { person: 'bruno', name: 'Bruno', owner: true },
              { person: 'quim', name: 'Quim', owner: false },
            ],
            chosen: { id: 'tt9000104', title: 'As Horas Lentas' },
          },
          billboard: TOLD,
        }}
      />,
    )
    expect(
      screen.getByText('Gravado: As Horas Lentas, com a nota de cada um.'),
    ).toBeTruthy()
  })
})

describe('a Session’s page, a told Session, second part', () => {
  it('a told Session with its Reações: each one on the tape, the rest of the shelf folded', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: {
            ...CLOSED,
            chosen: { id: 'tt9000104', title: 'As Horas Lentas' },
          },
          billboard: TOLD,
        }}
      />,
    )
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    expect(within(tape).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText(SESSIONS.session.others(1))).toBeTruthy()
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('offers the film they saw to her Diário, which telling does not write (#973)', () => {
    const told = (kind?: 'show') =>
      render(
        <SessionScreen
          page={{
            ...PAGE,
            session: {
              ...CLOSED,
              chosen: { id: 'tt9000104', title: 'As Horas Lentas' },
            },
            billboard: { ...TOLD, kind },
          }}
        />,
      )
    told()
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    expect(
      within(tape)
        .getByRole('link', { name: SESSIONS.session.diary })
        .getAttribute('href'),
    ).toBe('/diario?filme=tt9000104#registrar')
    cleanup()
    // A show's night is told by its episodes.
    told('show')
    expect(
      screen.queryByRole('link', { name: SESSIONS.session.diary }),
    ).toBeNull()
  })
})

describe('a Session’s page, a told Session, third part', () => {
  it('says Contar, not Corrigir, over a Feedback only Como foi wrote (#1076)', () => {
    const told = (partial: boolean) =>
      render(
        <SessionScreen
          page={{
            ...PAGE,
            session: {
              ...CLOSED,
              attendees: OPEN.attendees,
              chosen: { id: 'tt9000104', title: 'As Horas Lentas' },
              ...(partial && { partial: true as const }),
            },
            billboard: TOLD,
          }}
        />,
      )
    const tape = () =>
      screen.getByRole('region', { name: SESSIONS.session.returned })
    told(false)
    expect(
      within(tape()).getByRole('link', { name: SESSIONS.session.correct }),
    ).toBeTruthy()
    cleanup()
    told(true)
    expect(
      within(tape())
        .getByRole('link', { name: SESSIONS.list.feedback })
        .getAttribute('href'),
    ).toMatch(/\/contar\?corrigir=sim$/u)
    expect(
      within(tape()).queryByRole('link', { name: SESSIONS.session.correct }),
    ).toBeNull()
  })

  it('a told Session where nothing was seen says so, over the whole shelf', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: { ...CLOSED, chosen: null },
          billboard: { ...MODEL, open: false },
        }}
      />,
    )
    expect(screen.getByText(SESSIONS.session.returnedNothing)).toBeTruthy()
    expect(
      screen.queryByRole('link', { name: SESSIONS.session.diary }),
    ).toBeNull()
    expect(screen.getByText(SESSIONS.session.shelf)).toBeTruthy()
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })
})

const ASKING: CartazPage = {
  ...PAGE,
  billboard: { ...MODEL, askRequest: { presets: [] } },
}

describe('a Session’s page, the reading and refusals', () => {
  it('asks in the bar about the words the reading did not take, until the Dono goes to fix them', async () => {
    const user = userEvent.setup()
    const scrolled = vi.fn<() => void>()
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrolled,
    })
    try {
      // The words come from "Nada agradou?", the one acrescentar left
      // (#1533).
      render(<SessionScreen page={ASKING} refusal="leitura" words={['xpto']} />)
      // The bar asks; no refusal is alerted above.
      expect(screen.getByRole('alert').textContent).toContain(
        BILLBOARD.reply.unread(['xpto']),
      )
      await user.click(
        screen.getByRole('button', { name: BILLBOARD.reply.edit }),
      )
      expect(screen.queryByRole('alert')).toBeNull()
      expect(scrolled).toHaveBeenCalled()
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    }
  })

  it('a list filter in the acrescentar leads to Editar o pedido filled with it, not to Não entendi (#1221)', () => {
    render(
      <SessionScreen
        page={PAGE}
        refusal="leitura"
        filters={['nada de animação']}
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(
      BILLBOARD.reply.unreadFilters(['nada de animação']),
    )
    expect(alert.textContent).not.toContain('Não entendi')
    const edit = within(alert).getByRole('link', {
      name: BILLBOARD.reply.editRequest,
    })
    const href = new URL(edit.getAttribute('href') ?? '', 'http://x')
    expect(href.pathname).toBe(`/sessoes/${PAGE.session.id}/pedido`)
    expect(href.searchParams.getAll('filtro')).toEqual(['nada de animação'])
  })
})

describe('a Session’s page, the reading and refusals, second part', () => {
  it('an exclusion it understood, and nothing else, applies in one tap: no Enviar assim (#1411)', () => {
    render(
      <SessionScreen
        page={PAGE}
        refusal="leitura"
        filters={['nada de animação']}
        excluded={['animação']}
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(
      BILLBOARD.reply.understoodFilters(['nada de animação']),
    )
    const apply = within(alert).getByRole('button', {
      name: 'Tirar animação e refazer',
    })
    expect(apply.getAttribute('name')).toBe('confirmar')
    expect(apply.getAttribute('value')).toBe('filtros')
    within(alert).getByRole('button', { name: BILLBOARD.reply.edit })
    expect(
      within(alert).queryByRole('button', {
        name: BILLBOARD.reply.sendAnyway,
      }),
    ).toBeNull()
  })
})

describe('a Session’s page, the reading and refusals, third part', () => {
  it('the exclusion it read leaves the address and goes once she types new words (#1449)', () => {
    window.history.replaceState(
      null,
      '',
      '/sessoes/s?erro=leitura&filtro=nada+de+anima%C3%A7%C3%A3o&tirar=anima%C3%A7%C3%A3o&feito=x',
    )
    render(
      <SessionScreen
        page={ASKING}
        refusal="leitura"
        filters={['nada de animação']}
        excluded={['animação']}
      />,
    )
    // A reload does not ask again nor apply the exclusion.
    expect(window.location.search).toBe('?feito=x')
    expect(
      screen.getByRole('button', { name: 'Tirar animação e refazer' }),
    ).toBeTruthy()
    fireEvent.change(
      within(screen.getByRole('region', { name: /Nada agradou/ })).getByRole(
        'textbox',
      ),
      { target: { value: 'algo leve' } },
    )
    expect(
      screen.queryByRole('button', { name: 'Tirar animação e refazer' }),
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: BILLBOARD.reply.send }),
    ).toBeTruthy()
    window.history.replaceState(null, '', '/')
  })

  it('a reading refusal with no words left is an alert', () => {
    render(<SessionScreen page={PAGE} refusal="leitura" />)
    expect(screen.getByRole('alert').textContent).toBe(
      SESSIONS.session.refusals.leitura,
    )
  })
})

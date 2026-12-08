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
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { CartazPage } from '#/platform/billboard'
import type { SessionItem } from '#/platform/sessions'
import { BILLBOARD } from './billboard.copy'
import { CLOSED as TOLD, MODEL } from './billboard.fixture'
import { SessionList, SessionScreen } from './sessions'
import { SESSION_EDIT } from './session-edit.copy'
import { SESSIONS } from './sessions.copy'
import { SEEN_CHECK } from './seen-check.copy'
import { TEO } from './seen-check.fixture'
import { NOMINATE } from './nominate.copy'
import { SESSION_QR } from './session-link.copy'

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
  it('links to the Estatísticas of the Dono’s Sessions (#623)', () => {
    render(<SessionList sessions={[CLOSED]} viewer="bruno" />)
    expect(
      screen.getByRole('link', { name: 'Estatísticas' }).getAttribute('href'),
    ).toBe('/estatisticas/grupo?p=bruno')
    cleanup()
    render(<SessionList sessions={[]} viewer="bruno" />)
    expect(screen.queryByRole('link', { name: 'Estatísticas' })).toBeNull()
    cleanup()
    render(<SessionList sessions={null} viewer="bruno" />)
    expect(screen.queryByRole('link', { name: 'Estatísticas' })).toBeNull()
  })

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

  it('shows dates, outcomes and a way to tell how an open Session went', () => {
    render(
      <SessionList
        sessions={[
          CLOSED,
          { ...OPEN, version: 2, additions: ['chegou a Rosa'] },
          { ...CLOSED, id: 'x', chosen: null },
        ]}
      />,
    )
    expect(
      screen.getByRole('link', { name: 'Nova Sessão' }).getAttribute('href'),
    ).toBe('/sessoes/nova')
    // The open Session first, then the told ones (#272).
    const [open, closed, nothing] = screen.getAllByRole('listitem')
    expect(
      within(closed!).getByRole('link', { name: /Quim/ }).getAttribute('href'),
    ).toBe('/sessoes/2026-11-19-quim')
    expect(closed!.textContent).toContain('Viram Pequenos Milagres')
    expect(closed!.textContent).toContain('Qui, 19 nov')
    expect(closed!.textContent).toContain(SESSIONS.list.told)
    expect(
      within(closed!).queryByRole('link', { name: 'Contar como foi' }),
    ).toBeNull()
    expect(
      within(open!)
        .getByRole('link', { name: /Bruno, Iara/ })
        .getAttribute('href'),
    ).toBe('/sessoes/2026-11-20-iara')
    expect(open!.textContent).toContain(SESSIONS.list.toTell)
    // No version number: the engine's, not hers (#936).
    expect(open!.textContent).not.toContain('versão')
    // The words, then what she added; not the Climas again (#272).
    expect(open!.textContent).toContain('eu e a Iara + chegou a Rosa')
    expect(open!.textContent).not.toContain('até 2h')
    // The shelf by title, so the night is easy to place (#272).
    expect(open!.textContent).toContain('O Farol de Areia · Pequenos Milagres')
    expect(
      within(open!)
        .getByRole('link', { name: 'Contar como foi' })
        .getAttribute('href'),
    ).toBe('/sessoes/2026-11-20-iara/contar')
    expect(nothing!.textContent).toContain('Não viram nada')
  })

  it('says “aberta”, not “para contar”, on the day the Session was opened (#936)', () => {
    render(<SessionList sessions={[{ ...OPEN, toTell: false }]} />)
    const [row] = screen.getAllByRole('listitem')
    expect(row!.textContent).toContain(SESSIONS.list.open)
    expect(row!.textContent).not.toContain(SESSIONS.list.toTell)
  })

  it('says “Sessão excluída.” after Excluir (#936)', () => {
    render(<SessionList sessions={[CLOSED]} deleted />)
    expect(screen.getByRole('status').textContent).toBe(SESSIONS.list.deleted)
  })

  it('says the Climas and Restrições when the Dono typed no words', () => {
    render(<SessionList sessions={[{ ...OPEN, request: null }]} />)
    expect(screen.getByRole('listitem').textContent).toContain('até 2h')
  })

  it('has one orange button on an empty list (#272)', () => {
    render(<SessionList sessions={[]} />)
    expect(screen.queryByRole('link', { name: 'Nova Sessão' })).toBeNull()
    expect(
      screen.getByRole('link', { name: SESSIONS.list.emptyAction }),
    ).toBeTruthy()
  })

  it('explains an empty list and highlights its current filter', () => {
    render(<SessionList sessions={[]} pendingOnly />)
    expect(
      screen
        .getByRole('link', { name: 'Para contar' })
        .getAttribute('aria-current'),
    ).toBe('page')
    expect(
      screen.getByRole('link', { name: 'Todas' }).getAttribute('href'),
    ).toBe('/sessoes')
    expect(
      screen.getByRole('heading', { name: SESSIONS.list.pendingEmpty }),
    ).toBeTruthy()
    expect(screen.getByText(SESSIONS.list.pendingEmptyLead)).toBeTruthy()
  })
})

describe('the Sessions list, its name and when empty', () => {
  it('names the list by its filter, and says when there is no Session at all', () => {
    render(<SessionList sessions={[OPEN]} pendingOnly />)
    expect(screen.getByRole('list', { name: 'Para contar' })).toBeTruthy()
    cleanup()
    render(<SessionList sessions={[]} />)
    expect(
      screen.getByRole('link', { name: 'Todas' }).getAttribute('aria-current'),
    ).toBe('page')
    expect(
      screen.getByRole('heading', { name: SESSIONS.list.empty }),
    ).toBeTruthy()
    // Empty, the list says what a Session is and opens one (#272).
    expect(screen.getByText(SESSIONS.list.emptyLead)).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: SESSIONS.list.emptyAction })
        .getAttribute('href'),
    ).toBe('/sessoes/nova')
  })

  it('an open Session with no film says so on its row', () => {
    render(<SessionList sessions={[{ ...OPEN, recommendation: [] }]} />)
    expect(screen.getByRole('listitem').textContent).toContain(
      SESSIONS.films(0),
    )
  })

  it('says when the engine cannot run here', () => {
    render(<SessionList sessions={null} />)
    expect(screen.getByRole('alert').textContent).toContain(
      SESSIONS.unavailable,
    )
  })
})

const PAGE: CartazPage = {
  session: OPEN,
  billboard: MODEL,
  warnings: [],
  addition: null,
}

describe('a Session’s page', () => {
  it('shows the Cartaz of a Session just opened, posting to its reply, and the way to its Feedback', () => {
    render(<SessionScreen page={PAGE} notice="aberta" />)
    // A new Session needs no notice: the Cartaz is it (#272).
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Sex, 20 nov',
    )
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(
      screen.getByRole('form', { name: 'Cartaz' }).getAttribute('action'),
    ).toBe('/sessoes/2026-11-20-iara/responder')
    // In the head's ⋯ menu, and after the last film.
    const told = screen.getAllByRole('link', { name: SESSIONS.list.feedback })
    expect(told.map((link) => link.getAttribute('href'))).toEqual([
      '/sessoes/2026-11-20-iara/contar',
      '/sessoes/2026-11-20-iara/contar',
    ])
  })
})

describe('the head’s ⋯ menu and "?" legend (#272)', () => {
  const opened = () => {
    const menu = screen
      .getByLabelText(SESSIONS.session.menu)
      .closest('details')!
    const legend = screen.getByLabelText(BILLBOARD.legend).closest('details')!
    return { menu, legend }
  }

  it('lists its actions as rows with an icon, as the account menu (#346)', async () => {
    const user = userEvent.setup()
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    render(<SessionScreen page={{ ...PAGE, sessionLink }} />)
    await user.click(screen.getByLabelText(SESSIONS.session.menu))
    const { menu } = opened()
    const rows = within(menu).getAllByRole('listitem')
    // Pessoas and Pedido are in the head of an open Session: the menu
    // does not repeat them (#934); the Link is by the QR (#1037).
    expect(rows.map((row) => row.textContent)).toEqual([
      SESSIONS.list.feedback,
      SESSIONS.session.groupStats,
    ])
    for (const row of rows) expect(row.querySelector('svg')).not.toBeNull()
    expect(
      within(menu)
        .getByRole('link', { name: SESSIONS.session.groupStats })
        .getAttribute('href'),
    ).toBe(
      `/estatisticas/grupo?p=${PAGE.session.attendees.map((a) => a.person).join(',')}`,
    )
  })

  it('close on a tap outside and on Esc, and one opening closes the other', async () => {
    const user = userEvent.setup()
    render(<SessionScreen page={PAGE} />)
    const { menu, legend } = opened()

    await user.click(screen.getByLabelText(SESSIONS.session.menu))
    expect(menu.open).toBe(true)
    await user.click(screen.getByRole('heading', { level: 1 }))
    expect(menu.open).toBe(false)

    await user.click(screen.getByLabelText(BILLBOARD.legend))
    expect(legend.open).toBe(true)
    await user.keyboard('{Escape}')
    expect(legend.open).toBe(false)
    expect(document.activeElement).toBe(screen.getByLabelText(BILLBOARD.legend))

    await user.click(screen.getByLabelText(SESSIONS.session.menu))
    await user.click(screen.getByLabelText(BILLBOARD.legend))
    await waitFor(() => expect(menu.open).toBe(false))
    expect(legend.open).toBe(true)
    // A tap inside keeps it open.
    await user.click(screen.getByText(BILLBOARD.legendLead))
    expect(legend.open).toBe(true)
  })
})

describe('the head’s edit buttons (#548)', () => {
  it('puts “Pessoas” and “Pedido” in the head of an open Session', () => {
    render(<SessionScreen page={PAGE} />)
    const id = PAGE.session.id
    expect(
      screen.getByRole('link', { name: SESSIONS.session.editPeople }),
    ).toHaveProperty(
      'href',
      expect.stringMatching(`/sessoes/${id}\\?editar=presentes$`),
    )
    expect(
      screen.getByRole('link', { name: SESSIONS.session.editRequest }),
    ).toHaveProperty('href', expect.stringMatching(`/sessoes/${id}/pedido$`))
  })

  it('has none for a Dono who was not there, nor on a told Session', () => {
    const absent = {
      ...PAGE.session,
      attendees: PAGE.session.attendees.map((a) => ({ ...a, owner: false })),
    }
    const told = { ...PAGE.session, open: false }
    for (const session of [absent, told]) {
      render(<SessionScreen page={{ ...PAGE, session }} />)
      expect(
        screen.queryByRole('link', { name: SESSIONS.session.editRequest }),
      ).toBeNull()
      cleanup()
    }
  })
})

describe('the head’s Presentes (#1090)', () => {
  const head = () => screen.getByRole('banner')

  it('names each Presente whole, the Dono who looks as “Você”, linked to her page', () => {
    render(<SessionScreen page={PAGE} />)
    const names = within(head()).getByText(
      SESSIONS.session.attendeesLabel,
    ).parentElement!
    expect(names.textContent).toBe(
      `${SESSIONS.session.attendeesLabel} Você e Iara`,
    )
    // Nothing cuts the names: they wrap.
    expect(names.className).not.toContain('truncate')
    expect(
      within(head()).getByRole('link', { name: 'Você' }).getAttribute('href'),
    ).toBe('/meu-gosto')
    expect(
      within(head()).getByRole('link', { name: 'Iara' }).getAttribute('href'),
    ).toBe('/pessoas/iara')
  })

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

  it('makes Mostrar QR a link to it and Compartilhar its field', () => {
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    document.body.innerHTML = renderToString(
      <SessionScreen page={{ ...PAGE, sessionLink }} />,
    )
    expect(
      screen.getByRole('link', { name: 'Mostrar QR' }).getAttribute('href'),
    ).toBe(sessionLink)
    const field = screen.getByLabelText(SESSION_QR.linkField)
    expect(field.closest('details')).toBeTruthy()
    expect((field as HTMLInputElement).value).toBe(sessionLink)
  })
})

describe('the head’s ⋯ menu, “Editar pedido” (#372)', () => {
  it('offers "Editar pedido" only to a Dono who was there (#372)', async () => {
    const user = userEvent.setup()
    const session = {
      ...PAGE.session,
      attendees: PAGE.session.attendees.map((a) => ({ ...a, owner: false })),
    }
    render(<SessionScreen page={{ ...PAGE, session }} />)
    await user.click(screen.getByLabelText(SESSIONS.session.menu))
    expect(screen.queryByRole('link', { name: SESSION_EDIT.menu })).toBeNull()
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

/** The acrescentar's box. */
const additionBox = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: /Acrescentar/ })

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
    await screen.findByRole('textbox', { name: /Acrescentar/ })
    await user.type(additionBox(), 'na próxima vez')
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
    expect(additionBox().value).toBe('na próxima vez')

    await user.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => {
      expect(router.state.location.href).toBe(`${path}?feito=anotada`)
      expect(additionBox().value).toBe('')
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
    await screen.findByRole('textbox', { name: /Acrescentar/ })
    await user.type(additionBox(), 'na próxima vez')
    expect(localStorage.length).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(loads).toHaveBeenCalledTimes(2))
    expect(additionBox().value).toBe('na próxima vez')
    expect(localStorage.length).toBe(1)
    reload.resolve()
    await waitFor(() => expect(additionBox().value).toBe(''))
    expect(localStorage.length).toBe(0)
  })

  it('shares the Link da Sessão from the Cartaz, copied without a share sheet (#1037)', async () => {
    const user = userEvent.setup()
    const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
    render(<SessionScreen page={{ ...PAGE, sessionLink }} />)

    await user.click(screen.getByRole('button', { name: 'Compartilhar' }))
    expect(await navigator.clipboard.readText()).toBe(
      `Vem escolher o filme de hoje: ${sessionLink}`,
    )
    expect(screen.getByText('Copiado').getAttribute('role')).toBe('status')
  })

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
})

describe('a Session’s page, the Link da Sessão as a QR code (#396)', () => {
  const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'

  // The dialog itself opens in Chrome: session-qr.stories.tsx.
  it('offers Mostrar QR, Compartilhar and the code on the Cartaz of an open Session (#1037)', () => {
    render(
      <SessionScreen page={{ ...PAGE, sessionLink, joinCode: 'K7Q2MX' }} />,
    )
    const form = screen.getByRole('form', { name: BILLBOARD.label })
    expect(
      within(form).getByRole('button', { name: 'Mostrar QR' }),
    ).toBeTruthy()
    expect(
      within(form).getByRole('button', { name: 'Compartilhar' }),
    ).toBeTruthy()
    expect(
      within(form).getByLabelText('Código da Sessão: K 7 Q 2 M X').textContent,
    ).toBe('Código K7Q2MX')
  })

  it('has no QR without the link or once the Session is told', () => {
    render(<SessionScreen page={PAGE} />)
    expect(screen.queryByRole('button', { name: 'Mostrar QR' })).toBeNull()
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
    expect(screen.queryByRole('button', { name: 'Mostrar QR' })).toBeNull()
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
      '1º na ordem do grupo · Porque você e Iara gostam de Rui Tavares'
    expect(screen.getByText(reason)).toBeTruthy()
  })

  it('a film below one nobody voted on is not called the first (#1075)', () => {
    render(<SessionScreen page={withTonight({})} />)
    expect(screen.queryByText(/1º na ordem do grupo/u)).toBeNull()
    expect(
      screen.getByText('Porque você e Iara gostam de Rui Tavares'),
    ).toBeTruthy()
  })

  it('waits for the others, with the way to ask', () => {
    render(<SessionScreen page={withTonight({ waiting: ['iara'] })} />)
    expect(screen.getByText('Falta o Voto de Iara.')).toBeTruthy()
    const title = screen.queryByText('Pequenos Milagres', { selector: 'p' })
    expect(title).toBeNull()
    const ask = screen.getByRole('link', { name: ASK })
    expect(ask.getAttribute('href')).toBe(
      '/sessoes/2026-11-20-iara?sugestao=sim',
    )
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

describe('a Session’s page, Surpreenda-me (#652)', () => {
  const drawn = {
    after: ['tt9000101'],
    draw: { film: 'tt9000403', title: 'A Volta do Mar', left: 1 },
  }

  it('offers the draw to a Dono among the Presentes', () => {
    render(<SessionScreen page={withTonight({ waiting: ['iara'] })} />)
    const ask = screen.getByRole('link', { name: 'Surpreenda-me' })
    expect(ask.getAttribute('href')).toBe(
      '/sessoes/2026-11-20-iara?surpresa=sim',
    )
  })

  it('shows the drawn film with Confirmar, Outro and the way out', () => {
    render(<SessionScreen page={withTonight({})} surprise={drawn} />)
    const form = screen.getByRole('form', { name: 'Surpresa' })
    expect(form.getAttribute('action')).toBe('/sessoes/2026-11-20-iara/hoje')
    const film = form.querySelector('input[name=filme]') as HTMLInputElement
    expect(film.value).toBe('tt9000403')
    expect(
      screen.getByRole('link', { name: 'Outro' }).getAttribute('href'),
    ).toBe('/sessoes/2026-11-20-iara?surpresa=tt9000101,tt9000403')
    expect(
      screen.getByRole('link', { name: 'Deixa pra lá' }).getAttribute('href'),
    ).toBe('/sessoes/2026-11-20-iara')
  })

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

  it('is not there once confirmed, nor for a Dono not among the Presentes', () => {
    const { unmount } = render(
      <SessionScreen page={withTonight({ confirmed: true })} />,
    )
    expect(screen.queryByRole('link', { name: 'Surpreenda-me' })).toBeNull()
    unmount()
    render(<SessionScreen page={withTonight({}, false)} />)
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

describe('a Session’s page once Hoje é este is confirmed (#966)', () => {
  const sessionLink = 'https://cinema.example/participar?sessao=x&chave=y'
  const voteLink = '/participar/votar?sessao=x&chave=y&presente=bruno'
  const nominateLink = '/participar/indicar?sessao=x&chave=y&presente=bruno'

  it('has no Votar, QR, Indicar, Quem já viu? nor the marks of each card', () => {
    render(
      <SessionScreen
        page={{
          ...withTonight({ confirmed: true }),
          sessionLink,
          voteLink,
          nominateLink,
          seenCheck: [TEO],
        }}
      />,
    )
    expect(
      screen.queryByRole('link', { name: SESSIONS.session.vote }),
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mostrar QR' })).toBeNull()
    expect(screen.queryByRole('region', { name: SEEN_CHECK.title })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Trocar/u })).toBeNull()
    expect(screen.queryByRole('form', { name: BILLBOARD.label })).toBeNull()
    // The films stay, to read.
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0)
    // Nor, in the ⋯ menu, Indicar: it redoes the list.
    expect(screen.queryByText(NOMINATE.invite)).toBeNull()
    cleanup()
    render(
      <SessionScreen
        page={{ ...withTonight({}), sessionLink, voteLink, nominateLink }}
      />,
    )
    expect(screen.getByText(NOMINATE.invite)).toBeTruthy()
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
    expect(screen.getAllByText(/Sem capas e sinopses agora/u)).toHaveLength(1)
    expect(screen.queryByText(/FILMES_/u)).toBeNull()
  })
})

describe('a Session’s page, Quem já viu? (#543, #966)', () => {
  it('comes above the Cartaz, not after the films', () => {
    render(<SessionScreen page={{ ...PAGE, seenCheck: [TEO] }} />)
    const seen = screen.getByRole('region', { name: SEEN_CHECK.title })
    const cartaz = screen.getByRole('form', { name: BILLBOARD.label })
    expect(
      seen.compareDocumentPosition(cartaz) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})

describe('a Session’s page of one Presente (#966)', () => {
  const bruno = MODEL.attendees.filter((p) => p.owner)
  const solo: CartazPage = {
    ...PAGE,
    session: { ...OPEN, attendees: OPEN.attendees.slice(0, 1) },
    billboard: {
      ...MODEL,
      attendees: bruno,
      tonight: { ...TONIGHT_FILM, waiting: ['bruno'] },
    },
    sessionLink: 'https://cinema.example/participar?sessao=x&chave=y',
    voteLink: '/participar/votar?sessao=x&chave=y&presente=bruno',
  }

  it('has no Votar, QR nor Votos to wait for, and talks to her alone', () => {
    render(<SessionScreen page={{ ...solo, joinCode: 'K7Q2MX' }} />)
    expect(
      screen.queryByRole('link', { name: SESSIONS.session.vote }),
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mostrar QR' })).toBeNull()
    // A guest still gets in, by one quiet button: no code in sight
    // (#1037).
    expect(
      screen.getByRole('button', { name: 'Chamar alguém' }).className,
    ).toContain('underline')
    expect(screen.queryByRole('button', { name: 'Compartilhar' })).toBeNull()
    expect(screen.queryByText('K7Q2MX')).toBeNull()
    expect(screen.queryByText(/Voto/u)).toBeNull()
    expect(screen.queryByRole('link', { name: ASK })).toBeNull()
    expect(screen.getByText('Já viu um filme?')).toBeTruthy()
    // Surpreenda-me still draws for her.
    expect(screen.getByRole('link', { name: 'Surpreenda-me' })).toBeTruthy()
  })

  it('a group says who still owes her Voto in plain words', () => {
    render(<SessionScreen page={withTonight({ waiting: ['bruno', 'iara'] })} />)
    expect(screen.getByText('Falta o seu Voto e o de Iara.')).toBeTruthy()
    expect(screen.getByText('Já viram um filme?')).toBeTruthy()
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

    await user.click(screen.getByRole('button', { name: 'Compartilhar' }))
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

  it('shows what the reply or the form left: the warnings, the acrescentar, a refusal', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          warnings: ['só 2 passaram nas Restrições'],
          addition: 'chegou a Ana',
        }}
        notice="regerada"
        refusal="regerar"
      />,
    )
    // The redo is said by the Cartaz's own line ("Refeito: ..."), #272,
    // and again in the toast at the top of the window, #934.
    expect(screen.getAllByText(/^Refeito:/)).toHaveLength(2)
    const [warnings, addition] = screen.getAllByRole('status')
    expect(warnings!.textContent).toBe(
      `${SESSIONS.session.warnings}: só 2 passaram nas Restrições`,
    )
    expect(addition!.textContent).toContain('chegou a Ana')
    expect(within(addition!).getByRole('link').getAttribute('href')).toBe(
      '/pessoas',
    )
    expect(screen.getByRole('alert').textContent).toContain(
      SESSIONS.session.refusals.regerar,
    )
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

  it('says what the acrescentar put in the request and what it did not understand', () => {
    render(
      <SessionScreen
        page={{
          ...PAGE,
          addition: 'chegou a Iara e o Zeca, parecido com Reprise e Amélie',
          reading: {
            understood: ['Presente: Iara', 'até 1h50'],
            notUnderstood: ['Zeca'],
            ambiguities: [
              {
                field: 'similar',
                words: 'Reprise',
                candidates: [
                  { id: 'tt9012601', label: 'Reprise (2011)' },
                  { id: 'tt9012602', label: 'Reprise (2004)' },
                ],
              },
              { field: 'similar', words: 'Amélie', candidates: [] },
            ],
          },
        }}
        notice="regerada"
      />,
    )
    const [addition] = screen.getAllByRole('status')
    // The reading as a sentence (#272).
    expect(addition!.textContent).toBe(
      'Iara entrou na Sessão. Acrescentei ao pedido até 1h50. ' +
        'Deixei “Zeca” só como anotação. ' +
        '“Reprise” pode ser Reprise (2011) ou Reprise (2004). Diga qual na próxima vez. ' +
        '“Amélie” não está no Catálogo. ' +
        'Para guardar um gosto, vá à página da Pessoa.',
    )
    expect(within(addition!).getByRole('link').getAttribute('href')).toBe(
      '/pessoas',
    )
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
    const [addition] = screen.getAllByRole('status')
    expect(addition!.textContent).toBe('Rosa e Iara entraram na Sessão.')
    expect(within(addition!).queryByRole('link')).toBeNull()
  })
})

describe('a Session’s page, an acrescentar only noted and a told Session', () => {
  it('says an acrescentar with nothing understood was only noted', () => {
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
    const [, addition] = screen.getAllByRole('status')
    expect(addition!.textContent).toBe(
      'Você acrescentou “a Iara odeia terror”. ' +
        'Deixei “Iara odeia terror” só como anotação. ' +
        'Para guardar um gosto, vá à página da Pessoa.',
    )
  })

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
          billboard: TOLD,
        }}
      />,
    )
    const label = screen.getByRole('img', { name: /^Vocês dois/ })
    const note = screen.getByText(TOLD.request.speech!)
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    for (const top of [label, note]) {
      expect(top.closest('details')).toBeNull()
      expect(
        top.compareDocumentPosition(tape) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
    expect(screen.getAllByRole('img', { name: /^Vocês dois/ })).toHaveLength(1)
  })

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

  it('the tape gives each comment and what the Cartaz kept of the film (#272)', () => {
    const [seen, ...rest] = TOLD.films
    render(
      <SessionScreen
        page={{
          ...PAGE,
          session: {
            ...CLOSED,
            chosen: { id: 'tt9000104', title: 'As Horas Lentas' },
          },
          billboard: {
            ...TOLD,
            films: [
              {
                ...seen!,
                reactions: seen!.reactions!.map((r) =>
                  r.person === 'iara' ? { ...r, comment: 'dormiu no meio' } : r,
                ),
                notes: { stars: 4, comments: ['a Iara riu do trailer'] },
              },
              ...rest,
            ],
          },
        }}
      />,
    )
    const tape = screen.getByRole('region', { name: SESSIONS.session.returned })
    expect(tape.textContent).toContain('“dormiu no meio”')
    expect(tape.textContent).toContain(SESSIONS.session.stars(4))
    expect(tape.textContent).toContain('“a Iara riu do trailer”')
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

describe('a Session’s page, the reading and refusals', () => {
  it('asks in the bar about the words the reading did not take, until the Dono goes to fix them', async () => {
    const user = userEvent.setup()
    const scrolled = vi.fn<() => void>()
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrolled,
    })
    try {
      render(<SessionScreen page={PAGE} refusal="leitura" words={['xpto']} />)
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

  it('a reading refusal with no words left is an alert', () => {
    render(<SessionScreen page={PAGE} refusal="leitura" />)
    expect(screen.getByRole('alert').textContent).toBe(
      SESSIONS.session.refusals.leitura,
    )
  })

  it('says when the Cartaz could not be made, when there is no such Session, or the engine cannot run', () => {
    render(<SessionScreen page={{ ...PAGE, billboard: null }} />)
    expect(screen.getByRole('alert').textContent).toContain(
      SESSIONS.unavailable,
    )
    cleanup()
    render(<SessionScreen page="unknown" />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      SESSIONS.session.unknown,
    )
    expect(
      screen
        .getByRole('link', { name: SESSIONS.session.toList })
        .getAttribute('href'),
    ).toBe('/sessoes')
    cleanup()
    render(<SessionScreen page={null} />)
    expect(screen.getByRole('alert').textContent).toContain(
      SESSIONS.unavailable,
    )
  })
})

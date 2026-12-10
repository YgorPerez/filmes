// @vitest-environment happy-dom
// The group swipe's deck (#182): one film at a time, Não or Sim, and the
// form that posts every Voto at once.
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { FETCH_HEADER } from '#/content/fetch-answer'
import { markSwipeTutorial } from '#/content/session-link'
import { votePath, voteSearch } from '#/content/session-votes-address'
import { VOTES } from './session-votes.copy'
import { VoteCards, VoteScreen } from './session-votes'
import { BILLBOARD } from './billboard.copy'
import { NEW_STICKER } from './session-marks'
import { SHEET } from './film-sheet.copy'
import { FILM_DETAILS } from './film-details.copy'
import { NEVER_AGAIN } from './never-again.copy'
import { REWATCH } from './billboard-rewatch.copy'
import {
  GUEST_DECK as DECK,
  GUEST_FILMS as FILMS,
  IARA_SEES,
  OWNER_DECK,
} from './session-votes.fixture'

// The tutorial's write (#1341) is a server function: here, only called.
vi.mock('#/content/session-link', async (original) => ({
  ...(await original<typeof import('#/content/session-link')>()),
  markSwipeTutorial: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  // The swipe in progress is kept per Sessão and Presente (#967).
  localStorage.clear()
})

const posted = () => {
  const form = document.querySelector('form')
  if (!form) throw new Error('Expected the deck’s form')
  return [...new FormData(form)]
}

it('shows one film at a time and posts every Voto with the version', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos?sessao=s" />)

  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  expect(screen.getByText(VOTES.of(1, 3))).toBeTruthy()
  expect(screen.queryByRole('button', { name: VOTES.send })).toBeNull()

  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  expect(screen.getByRole('heading', { name: 'Noite de Estreia' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.back }))
  expect(
    screen.getByRole('heading', { name: 'Pequenos Milagres' }),
  ).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  await user.click(screen.getByRole('button', { name: VOTES.yes }))

  expect(
    screen.getByRole('heading', { name: VOTES.summary(2, 1) }),
  ).toBeTruthy()
  expect(screen.getByText(VOTES.leaving(['Pequenos Milagres']))).toBeTruthy()
  // Two yes films: the recap leads to her Ordem, which sends (#379).
  expect(screen.queryByRole('button', { name: VOTES.send })).toBeNull()
  expect(document.querySelector('form')?.getAttribute('action')).toBe(
    '/participar/votos?sessao=s',
  )
  const votes = [
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['nao', 'tt9000601'],
    ['sim', 'tt9000701'],
  ]
  expect(posted()).toEqual(votes)
  await user.click(screen.getByRole('button', { name: VOTES.rankStart }))
  expect(screen.getByRole('button', { name: VOTES.send })).toBeTruthy()
  expect(posted()).toEqual([
    ...votes,
    ['ordem', 'tt9000101'],
    ['ordem', 'tt9000701'],
  ])
  await user.click(screen.getByRole('button', { name: VOTES.rankBack }))
  expect(document.activeElement?.textContent).toBe(VOTES.summary(2, 1))
  expect(posted()).toEqual(votes)

  await user.click(screen.getByRole('button', { name: VOTES.restart }))
  await user.click(screen.getByRole('button', { name: VOTES.restartYes }))
  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  expect(posted()).toEqual([['versao', '2']])
})

it('a drag to the left is a no and to the right a yes; a short one is nothing', () => {
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  const drag = (from: number, to: number) => {
    const card = screen.getByRole('article')
    fireEvent.pointerDown(card, { clientX: from })
    fireEvent.pointerUp(card, { clientX: to })
  }

  drag(200, 180)
  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  // A cancelled drag, or a release with no press, votes nothing.
  const card = screen.getByRole('article')
  fireEvent.pointerDown(card, { clientX: 200 })
  fireEvent.pointerCancel(card)
  fireEvent.pointerUp(card, { clientX: 40 })
  fireEvent.pointerUp(card, { clientX: 400 })
  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  drag(200, 40)
  drag(40, 200)

  expect(posted()).toEqual([
    ['versao', '2'],
    ['nao', 'tt9000101'],
    ['sim', 'tt9000601'],
  ])
})

/** A pointer event at `t` ms, the way a finger moves the card. */
const finger = (
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  x: number,
  y: number,
  t: number,
) => {
  const card = screen.getByRole('article')
  const event = createEvent[type](card, { clientX: x, clientY: y })
  Object.defineProperty(event, 'timeStamp', { value: t })
  fireEvent(card, event)
}

/** The card as wide as on a phone: 400px, so the line is at 140px. */
const sized = (width = 400) => {
  const card = screen.getByRole('article')
  card.getBoundingClientRect = () =>
    ({ width, height: width * 1.5, x: 0, y: 0 }) as DOMRect
}

/** A slow drag from (200, 400) by `dx`, `dy`, 200ms between each step,
 * with the finger still a moment before it lifts. */
const slowDrag = (dx: number, dy: number, t = 0) => {
  sized()
  finger('pointerDown', 200, 400, t)
  finger('pointerMove', 200 + dx / 2, 400 + dy / 2, t + 200)
  finger('pointerMove', 200 + dx, 400 + dy, t + 400)
  finger('pointerUp', 200 + dx, 400 + dy, t + 600)
}

const onFilm = (title: string) =>
  expect(screen.getByRole('heading', { name: title })).toBeTruthy()

it('a slow drag casts past 35% of the card’s width; a shorter one springs back (#420)', () => {
  motion(false)
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  slowDrag(130, 0)
  onFilm('O Farol de Areia')
  expect(screen.getByRole('article').style.transform).toBe('')
  slowDrag(0, -130, 1000)
  onFilm('O Farol de Areia')

  slowDrag(150, 0, 2000)
  fireEvent.transitionEnd(screen.getByRole('article'))
  onFilm('Pequenos Milagres')
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
  ])
})

it('a flick casts a short drag; the same drag held still before it lifts does not (#420)', () => {
  motion(true)
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  sized()

  // 50px to the left in 50ms, and the finger lifts still moving.
  finger('pointerDown', 200, 400, 0)
  finger('pointerMove', 180, 400, 20)
  finger('pointerMove', 150, 400, 50)
  finger('pointerUp', 150, 400, 55)
  onFilm('Pequenos Milagres')

  // The same 50px, held still for half a second before lifting.
  finger('pointerDown', 200, 400, 1000)
  finger('pointerMove', 180, 400, 1020)
  finger('pointerMove', 150, 400, 1050)
  finger('pointerUp', 150, 400, 1550)
  onFilm('Pequenos Milagres')

  // A flick up is a vi e gostei.
  finger('pointerDown', 200, 400, 2000)
  finger('pointerMove', 200, 360, 2030)
  finger('pointerUp', 200, 350, 2040)
  fireEvent.click(screen.getByRole('button', { name: VOTES.again.no }))
  expect(posted()).toEqual([
    ['versao', '2'],
    ['nao', 'tt9000101'],
    ['gostei', 'tt9000601'],
  ])
})

it('a drag locks to the axis it took in its first 12px (#420)', () => {
  motion(false)
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  sized()

  // It starts down, then the finger slides far to the right: the card
  // only goes down, and 30px down is no answer.
  finger('pointerDown', 200, 400, 0)
  finger('pointerMove', 202, 414, 100)
  finger('pointerMove', 400, 430, 300)
  expect(screen.getByRole('article').style.transform).toBe(
    'translate(0px, 30px) rotate(0deg)',
  )
  finger('pointerUp', 400, 430, 600)
  onFilm('O Farol de Areia')
  expect(posted()).toEqual([['versao', '2']])
})

it('a Voto flies the card off its way and the next one comes from behind; the buttons and keys too (#420)', async () => {
  motion(false)
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  const card = () => screen.getByRole('article')
  const offBy = () => {
    const [x = 0, y = 0] = (
      /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/u.exec(card().style.transform) ??
      []
    )
      .slice(1)
      .map(Number)
    return { x, y }
  }
  // The next film waits behind, hidden from a screen reader.
  const behind = () =>
    [...document.querySelectorAll('article[aria-hidden="true"]')].map(
      (a) => a.textContent,
    )
  expect(behind().join()).toContain('Pequenos Milagres')

  slowDrag(-200, 0)
  onFilm('O Farol de Areia')
  expect(offBy().x).toBeLessThan(-window.innerWidth)
  fireEvent.transitionEnd(card())
  onFilm('Pequenos Milagres')
  expect(behind().join()).toContain('Noite de Estreia')

  await user.click(screen.getByRole('button', { name: VOTES.like }))
  await user.click(screen.getByRole('button', { name: VOTES.again.no }))
  onFilm('Pequenos Milagres')
  expect(offBy().y).toBeLessThan(-window.innerHeight)
  // While it flies, nothing else answers.
  await user.keyboard('{ArrowRight}')
  fireEvent.transitionEnd(card())
  onFilm('Noite de Estreia')

  await user.keyboard('{ArrowRight}')
  expect(offBy().x).toBeGreaterThan(window.innerWidth)
  fireEvent.transitionEnd(card())
  expect(posted()).toEqual([
    ['versao', '2'],
    ['nao', 'tt9000101'],
    ['gostei', 'tt9000601'],
    ['sim', 'tt9000701'],
  ])
})

it('Desfazer waits while a card flies, so it never takes back the one before (#420)', async () => {
  motion(false)
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  fireEvent.transitionEnd(screen.getByRole('article'))
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  const undo = screen.getByRole<HTMLButtonElement>('button', {
    name: VOTES.back,
  })
  expect(undo.disabled).toBe(true)
  fireEvent.transitionEnd(screen.getByRole('article'))
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['nao', 'tt9000601'],
  ])
})

it('Desfazer after a dragged Voto brings the card back straight, without its sticker (#420)', async () => {
  motion(false)
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  slowDrag(150, 0)
  fireEvent.transitionEnd(screen.getByRole('article'))
  onFilm('Pequenos Milagres')
  await user.click(screen.getByRole('button', { name: VOTES.back }))
  onFilm('O Farol de Areia')
  expect(screen.getByRole('article').style.transform).toBe('')
  expect(screen.queryByText(VOTES.stampYes, STAMP)).toBeNull()
})

it('the screen takes the side’s colour, the button lights up and the phone buzzes once at the line; a tap throws the card with its stamp (#1340)', async () => {
  motion(false)
  const vibrate = vi.fn<(pattern: number) => boolean>(() => true)
  // The test DOM has no vibration: the phone's, for this test only.
  Object.defineProperty(navigator, 'vibrate', {
    value: vibrate,
    configurable: true,
  })
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, 'vibrate')
  })
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  sized()
  const tint = () => document.querySelector<HTMLElement>('[data-swipe-tint]')
  const no = () =>
    screen.getByRole('button', { name: VOTES.no }).querySelector('span')

  // Past the line to the left (140px), and on: one buzz.
  finger('pointerDown', 200, 400, 0)
  finger('pointerMove', 130, 400, 200)
  expect(tint()?.dataset.swipeTint).toBe('no')
  expect(Number(tint()?.style.opacity)).toBeLessThan(0.42)
  finger('pointerMove', 50, 400, 300)
  finger('pointerMove', 20, 400, 400)
  expect(vibrate).toHaveBeenCalledTimes(1)
  expect(Number(tint()?.style.opacity)).toBeCloseTo(0.42)
  expect(no()?.style.scale).toBe('1.18')
  expect(screen.getByText(VOTES.stampNo, STAMP)).toBeTruthy()
  // Back under the line and over it again: another buzz.
  finger('pointerMove', 150, 400, 500)
  finger('pointerMove', 20, 400, 600)
  expect(vibrate).toHaveBeenCalledTimes(2)
  finger('pointerUp', 150, 400, 1200)
  expect(tint()?.dataset.swipeTint).toBe('')

  // A tap on Sim plays the same: the card flies with SIM, on green.
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  expect(tint()?.dataset.swipeTint).toBe('yes')
  expect(screen.getByText(VOTES.stampYes, STAMP)).toBeTruthy()
  fireEvent.transitionEnd(screen.getByRole('article'))
  onFilm('Pequenos Milagres')
  expect(tint()?.dataset.swipeTint).toBe('')
})

/** The deck with its way out, after a sim, with Sair's question open. */
async function askingToLeave() {
  motion(true)
  const user = userEvent.setup()
  render(
    <VoteCards
      deck={DECK}
      action="/participar/votos"
      exit="/participar?sessao=s"
      voter={{ name: 'Iara', initial: 'I', color: 1 }}
    />,
  )
  // Nothing to lose yet: Sair is a plain link.
  expect(
    screen.getByRole('link', { name: VOTES.leave }).getAttribute('href'),
  ).toBe('/participar?sessao=s')
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.leaveUnsent }))
  return {
    user,
    ask: screen.getByRole('group', { name: VOTES.leaveAsk(1) }),
  }
}

const off = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name }).disabled

it('Sair with answers on the screen asks first; Continuar votando stays on the card (#420)', async () => {
  const { user, ask } = await askingToLeave()
  expect(screen.getByText('Iara')).toBeTruthy()
  expect(document.activeElement?.textContent).toBe(VOTES.leaveAsk(1))
  expect(
    within(ask)
      .getByRole('link', { name: VOTES.leaveYes })
      .getAttribute('href'),
  ).toBe('/participar?sessao=s')
  await user.click(within(ask).getByRole('button', { name: VOTES.leaveNo }))
  expect(screen.queryByRole('group', { name: VOTES.leaveAsk(1) })).toBeNull()
  expect(document.activeElement?.textContent).toBe('Pequenos Milagres')
})

it('while Sair asks, nothing votes: keys, buttons, Desfazer and the sheet wait (#420)', async () => {
  const { user } = await askingToLeave()
  await user.keyboard('{ArrowRight}')
  expect(off(VOTES.yes)).toBe(true)
  expect(off(VOTES.back)).toBe(true)
  await user.click(screen.getByRole('button', { name: VOTES.more }))
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
  ])
})

const LINK = { sessao: '2026-11-20-iara', chave: 'k', presente: 'iara' }
const HOME = '/participar?sessao=2026-11-20-iara&chave=k&presente=iara'

it('keeps the votes on screen when the server could not record them', async () => {
  const answer = Promise.withResolvers<Response>()
  const fetchVotes = vi.fn<typeof fetch>(() => answer.promise)
  vi.stubGlobal('fetch', fetchVotes)
  render(<VoteScreen deck={DECK} search={LINK} home={HOME} />)
  const user = userEvent.setup()
  for (const name of [VOTES.yes, VOTES.no, VOTES.yes, VOTES.rankStart]) {
    await user.click(screen.getByRole('button', { name }))
  }
  const fields = posted()
  await user.click(screen.getByRole('button', { name: VOTES.send }))

  const sending = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Enviando votos…',
  })
  expect(sending.disabled).toBe(true)
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: VOTES.rankBack })
      .disabled,
  ).toBe(true)
  sending.form?.requestSubmit()
  expect(fetchVotes).toHaveBeenCalledOnce()
  const [url, init] = fetchVotes.mock.calls[0] ?? []
  expect(url).toBe(
    new URL(votePath('votos', LINK), window.location.origin).href,
  )
  expect(new Headers(init?.headers).get(FETCH_HEADER)).toBe('1')
  const body = init?.body
  if (!(body instanceof FormData)) throw new Error('Expected a vote form')
  expect([...body]).toEqual(fields)

  answer.resolve(
    Response.json({ to: votePath('votar', LINK, { erro: 'indisponivel' }) }),
  )

  expect((await screen.findByRole('alert')).textContent).toBe(
    VOTES.refusals.indisponivel(),
  )
  expect(screen.getByRole('list', { name: VOTES.rankList })).toBeTruthy()
  expect(posted()).toEqual(fields)
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: VOTES.send })
      .disabled,
  ).toBe(false)
})

it('the NOVO sticker on a film that came in after her last Voto only (#380)', async () => {
  const user = userEvent.setup()
  const films = [FILMS[0]!, { ...FILMS[1]!, new: true }]
  render(<VoteScreen deck={{ ...DECK, films }} search={LINK} home={HOME} />)
  const card = () => screen.getByRole('article', { name: /./u })
  expect(within(card()).queryByText(NEW_STICKER)).toBeNull()
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  expect(within(card()).getByText(NEW_STICKER)).toBeTruthy()
})

it('the deck posts the link’s search', () => {
  render(<VoteScreen deck={DECK} search={LINK} home={HOME} />)

  expect(screen.queryByRole('alert')).toBeNull()
  expect(document.querySelector('form')?.getAttribute('action')).toBe(
    '/participar/votos?sessao=2026-11-20-iara&chave=k&presente=iara',
  )
})

it('after sending from an older deck, names the films her sim missed', () => {
  const films = [{ ...FILMS[0]!, mine: 'yes' as const }]
  const deck = {
    version: 3,
    films,
    left: { no: [], seen: [] },
    people: IARA_SEES,
    stale: ['Quermesse'],
  }
  const { rerender } = render(
    <VoteScreen
      deck={deck}
      search={{ ...LINK, feito: 'regerada' }}
      home={HOME}
    />,
  )
  expect(screen.getByText(VOTES.stale(['Quermesse']))).toBeTruthy()
  // Coming back later, without the send, the list does not say it.
  rerender(<VoteScreen deck={deck} search={LINK} home={HOME} />)
  expect(screen.queryByText(VOTES.stale(['Quermesse']))).toBeNull()
})

it('her standing Votos go again with the new ones; mudar asks every film', async () => {
  const user = userEvent.setup()
  const voted = {
    version: 3,
    films: [{ ...FILMS[0]!, mine: 'yes' as const }, FILMS[1]!],
    left: { no: [], seen: [] },
    people: IARA_SEES,
  }
  const { unmount } = render(
    <VoteCards deck={voted} action="/participar/votos" />,
  )
  expect(screen.getByText(VOTES.of(1, 1))).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  expect(posted()).toEqual([
    ['versao', '3'],
    ['sim', 'tt9000101'],
    ['nao', 'tt9000601'],
  ])
  unmount()

  // Mudar: her Votos come back chosen, and only the film without one is
  // asked (#340).
  render(<VoteCards deck={voted} revote action="/participar/votos" />)
  expect(screen.getByText(VOTES.of(2, 2))).toBeTruthy()
  expect(posted()).toEqual([
    ['versao', '3'],
    ['sim', 'tt9000101'],
  ])
})

it('mudar opens on the recap with her Votos chosen; Recomeçar asks every film again (#340)', async () => {
  const user = userEvent.setup()
  const voted = {
    version: 3,
    films: [
      { ...FILMS[0]!, mine: 'yes' as const },
      { ...FILMS[1]!, mine: 'no' as const },
    ],
    left: { no: [], seen: [] },
    people: IARA_SEES,
  }
  render(<VoteCards deck={voted} revote action="/participar/votos" />)
  expect(screen.getByText(VOTES.kept)).toBeTruthy()
  expect(posted()).toEqual([
    ['versao', '3'],
    ['sim', 'tt9000101'],
    ['nao', 'tt9000601'],
  ])
  await user.click(screen.getByRole('button', { name: VOTES.restart }))
  // The question takes the focus; Manter gives it back to Recomeçar.
  expect(document.activeElement?.textContent).toBe(VOTES.restartAsk(2))
  await user.click(screen.getByRole('button', { name: VOTES.restartNo }))
  expect(document.activeElement?.textContent).toBe(VOTES.restart)
  await user.click(screen.getByRole('button', { name: VOTES.restart }))
  await user.click(screen.getByRole('button', { name: VOTES.restartYes }))
  expect(screen.getByText(VOTES.of(1, 2))).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe(
    VOTES.now(1, 2, 'O Farol de Areia'),
  )
  expect(posted()).toEqual([['versao', '3']])
})

it('the arrow keys vote, the next title takes the focus and is announced; the recap changes a Voto', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.keyboard('{ArrowRight}')
  const title = screen.getByRole('heading', { name: 'Pequenos Milagres' })
  expect(document.activeElement).toBe(title)
  expect(screen.getByRole('status').textContent).toBe(
    VOTES.now(2, 3, 'Pequenos Milagres'),
  )
  await user.keyboard('{ArrowLeft}')
  await user.click(screen.getByRole('button', { name: VOTES.back }))
  expect(screen.getByRole('status').textContent).toBe(
    VOTES.wentBack('Pequenos Milagres'),
  )
  await user.keyboard('{ArrowLeft}{ArrowRight}')
  // After the last card: the count is said and the recap's title has the
  // focus.
  expect(screen.getByRole('status').textContent).toBe(VOTES.end)
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: VOTES.summary(2, 1) }),
  )

  // A row shows only her answer and "mudar" (#1457).
  const row = within(
    screen.getByRole('group', { name: VOTES.voteOn('Pequenos Milagres') }),
  )
  const change = VOTES.changeOn('Pequenos Milagres')
  expect(row.getByText(VOTES.no)).toBeTruthy()
  expect(row.getAllByRole('button')).toHaveLength(1)
  await user.click(row.getByRole('button', { name: change }))
  // Open, the four sides, the focus on hers.
  expect(row.getAllByRole('button')).toHaveLength(4)
  expect(document.activeElement).toBe(
    row.getByRole('button', { name: VOTES.no }),
  )
  expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true')
  // The side already chosen changes nothing, and closes the switch.
  await user.click(row.getByRole('button', { name: VOTES.no }))
  expect(screen.getByText(VOTES.summary(2, 1))).toBeTruthy()
  expect(document.activeElement).toBe(row.getByRole('button', { name: change }))
  await user.click(row.getByRole('button', { name: change }))
  await user.click(row.getByRole('button', { name: VOTES.yes }))
  expect(row.getByText(VOTES.yes)).toBeTruthy()
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['sim', 'tt9000601'],
    ['sim', 'tt9000701'],
  ])
  expect(
    screen.getByRole('heading', { name: VOTES.summary(3, 0) }),
  ).toBeTruthy()
})

it('the page’s search keeps only the notices and refusals it knows', () => {
  expect(
    voteSearch({ feito: 'votado', erro: 'indisponivel', mudar: 1 }),
  ).toEqual({
    feito: 'votado',
    erro: 'indisponivel',
    mudar: true,
    fora: undefined,
  })
  expect(
    voteSearch({ feito: 'x', erro: 3, mudar: 'sim', fora: ['tt1'] }),
  ).toEqual({
    feito: undefined,
    erro: undefined,
    mudar: undefined,
    fora: undefined,
  })
  expect(voteSearch({ fora: 'a b,,' })).toMatchObject({ fora: undefined })
})

it('mudar survives the router writing it back (pass 4 F1)', () => {
  // The router reads `mudar=true` as `true` and writes `true` back.
  for (const mudar of [true, 'true', 1, '1'])
    expect(voteSearch({ mudar }).mudar).toBe(true)
  const href = votePath('votar', { sessao: 's', chave: 'k' }, { mudar: true })
  const read = new URL(href, 'https://x').searchParams.get('mudar')
  expect(voteSearch({ mudar: JSON.parse(read ?? '') }).mudar).toBe(true)
})

it('fora keeps up to ten film ids', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `tt${i}`)
  expect(voteSearch({ fora: [...ids, 'x y'].join(',') }).fora).toBe(
    ids.slice(0, 10).join(','),
  )
})

// The sticker on the card, not the button of the same word.
// The card's stamp, not the rule's Não / Sim marks above the card.
const STAMP = { selector: 'article span' }

const motion = (reduce: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: reduce, media: query })),
  )

it('the dragged card follows the finger and shows the Voto it is near', () => {
  motion(false)
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  const card = screen.getByRole('article')

  fireEvent.pointerDown(card, { clientX: 200 })
  fireEvent.pointerMove(card, { clientX: 250 })
  expect(screen.getByText(VOTES.stampYes, STAMP)).toBeTruthy()
  expect(card.style.transform).toBe('translate(50px, 0px) rotate(3deg)')
  fireEvent.pointerMove(card, { clientX: 150 })
  expect(screen.getByText(VOTES.stampNo, STAMP)).toBeTruthy()
  fireEvent.pointerMove(card, { clientX: 210 })
  expect(screen.queryByText(VOTES.stampYes, STAMP)).toBeNull()
  expect(screen.queryByText(VOTES.stampNo, STAMP)).toBeNull()
  fireEvent.pointerUp(card, { clientX: 210 })
  expect(card.style.transform).toBe('')
})

it('with reduced motion the card stays put but shows the Voto it is near, and a press on a button drags nothing', () => {
  motion(true)
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  const card = screen.getByRole('article')

  // A flick: 100px in 60ms.
  finger('pointerDown', 200, 400, 0)
  finger('pointerMove', 300, 400, 50)
  expect(card.style.transform).toBe('')
  expect(screen.getByText(VOTES.stampYes, STAMP)).toBeTruthy()
  finger('pointerUp', 300, 400, 60)
  expect(
    screen.getByRole('heading', { name: 'Pequenos Milagres' }),
  ).toBeTruthy()

  const yes = screen.getByRole('button', { name: VOTES.yes })
  fireEvent.pointerDown(yes, { clientX: 200 })
  fireEvent.pointerUp(yes, { clientX: 400 })
  expect(
    screen.getByRole('heading', { name: 'Pequenos Milagres' }),
  ).toBeTruthy()
})

it('the arrow keys in a field type there, and do not vote', async () => {
  const user = userEvent.setup()
  render(
    <>
      <input aria-label="nome" />
      <VoteCards deck={DECK} action="/participar/votos" />
    </>,
  )
  await user.click(screen.getByRole('textbox', { name: 'nome' }))
  await user.keyboard('{ArrowRight}{ArrowLeft}')
  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(posted()).toEqual([['versao', '2']])
})

it('a standing não goes again, the original title shows, and the recap turns a sim into a não', async () => {
  const user = userEvent.setup()
  const films = [
    { ...FILMS[0]!, mine: 'no' as const },
    {
      ...FILMS[1]!,
      card: { ...FILMS[1]!.card!, originalTitle: 'Little Miracles' },
    },
  ]
  render(
    <VoteCards
      deck={{
        version: 4,
        films,
        left: { no: [], seen: [] },
        people: IARA_SEES,
      }}
      action="/participar/votos"
    />,
  )
  expect(screen.getByText('Little Miracles')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(
    screen.getByRole('button', {
      name: VOTES.changeOn('Pequenos Milagres'),
    }),
  )
  await user.click(
    within(
      screen.getByRole('group', { name: VOTES.voteOn('Pequenos Milagres') }),
    ).getByRole('button', { name: VOTES.no }),
  )
  expect(posted()).toEqual([
    ['versao', '4'],
    ['nao', 'tt9000101'],
    ['nao', 'tt9000601'],
  ])
  expect(screen.getByText(VOTES.leaving(['Pequenos Milagres']))).toBeTruthy()
})

it('the page title asks Sim ou não over the cards and says Revise on the recap', async () => {
  const user = userEvent.setup()
  render(<VoteScreen deck={DECK} search={LINK} home={HOME} />)
  const title = () => screen.getByRole('heading', { level: 1 }).textContent
  expect(title()).toBe(VOTES.title)
  // No text explains the gestures above the card: the tutorial does
  // (#1341), and "?" opens it.
  expect(screen.getByRole('button', { name: VOTES.help })).toBeTruthy()
  for (const name of [VOTES.yes, VOTES.no, VOTES.yes])
    await user.click(screen.getByRole('button', { name }))
  expect(title()).toBe(VOTES.review)
  await user.click(screen.getByRole('button', { name: VOTES.restart }))
  await user.click(screen.getByRole('button', { name: VOTES.restartYes }))
  expect(title()).toBe(VOTES.title)
})

// The full-screen card and its full sheet (#377).

/** The film sheets open: every dialog but the deck's. */
const sheets = () =>
  screen
    .queryAllByRole('dialog')
    .filter((d) => d.getAttribute('aria-label') !== VOTES.title)
const sheetOf = () => {
  const [sheet] = sheets()
  if (!sheet) throw new Error('Expected a film sheet')
  return within(sheet)
}
/** A line of the top card's facts, whose facts are each in a span. */
const facts = (text: string) =>
  within(screen.getByRole('article')).getByText(
    (_, el) => el?.tagName === 'P' && el.textContent === text,
  )

it('the card says what the film is about and her first reason; "i" opens the sheet, ↑ stays vi e gostei (#939)', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  const card = within(screen.getByRole('article'))
  expect(
    card.getByText(
      'Uma faroleira descobre que a ilha onde vive está afundando.',
    ),
  ).toBeTruthy()
  expect(card.getByText(/^deu 9 de 10 a Fronteira \(2008\)/u)).toBeTruthy()
  // The buttons say what they answer, in words under the glyphs.
  expect(screen.getByText(VOTES.like)).toBeTruthy()
  await user.keyboard('i')
  expect(sheets()).toHaveLength(1)
})

it('another Presente’s Votos never swap her cards mid-swipe (#939)', async () => {
  const user = userEvent.setup()
  const { rerender } = render(
    <VoteScreen deck={DECK} search={LINK} home={HOME} />,
  )
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  expect(screen.getByText(VOTES.of(2, 3))).toBeTruthy()
  rerender(
    <VoteScreen
      deck={{
        ...DECK,
        version: DECK.version + 1,
        films: DECK.films.slice(1).toReversed(),
      }}
      search={LINK}
      home={HOME}
    />,
  )
  expect(
    screen.getByRole('heading', { name: 'Pequenos Milagres' }),
  ).toBeTruthy()
  expect(screen.getByText(VOTES.of(2, 3))).toBeTruthy()
})

it('a tap on the card opens the full sheet with the public facts and only her own Evidence and Nota prevista', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  // The card: her own Nota prevista beside the IMDb.
  expect(facts('2012 · 1h44 · 7,6 IMDb')).toBeTruthy()
  expect(facts(VOTES.predicted('7,1'))).toBeTruthy()

  await user.click(screen.getByRole('article'))

  const sheet = sheetOf()
  expect(sheet.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  expect(
    sheet.getByRole('link', { name: '7,6 IMDb · 12 mil votos' }),
  ).toHaveProperty('href', 'https://www.imdb.com/title/tt9000101/')
  // The trailer plays in place, nothing of YouTube before the tap (#636).
  expect(
    sheet.getByRole('button', { name: 'Ver o trailer de O Farol de Areia' }),
  ).toBeTruthy()
  expect(document.querySelector('iframe')).toBeNull()
  expect(sheet.getByText('Vencedor do Oscar de Melhor Fotografia')).toBeTruthy()
  expect(sheet.getByText('93% no Rotten Tomatoes')).toBeTruthy()
  expect(
    sheet.getByText(
      'Uma faroleira descobre que a ilha onde vive está afundando.',
    ),
  ).toBeTruthy()
  expect(sheet.getByText('Por que pode ser para você')).toBeTruthy()
  const why = within(sheet.getByRole('list', { name: 'Por que' }))
  expect(why.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'Você: deu 9 de 10 a Fronteira (2008), também de Helena PradoLetterboxd, 2025-03-02',
  ])
  expect(sheet.getByText(/previsto/u).textContent).toBe('previsto · Você 7,1')
  expect(sheet.queryByText(/Bruno|Quim|8,3/u)).toBeNull()
})

it('the Dono’s sheet has every Presente’s Evidence and Nota prevista; the card, her own', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={OWNER_DECK} action="/participar/votos" />)
  expect(facts('2012 · 1h44 · 7,6 IMDb')).toBeTruthy()
  expect(facts(VOTES.predicted('8,3'))).toBeTruthy()

  await user.click(screen.getByRole('button', { name: VOTES.more }))

  const sheet = sheetOf()
  expect(sheet.getByText(BILLBOARD.card.why)).toBeTruthy()
  const why = within(sheet.getByRole('list', { name: 'Por que' }))
  expect(why.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'Você: dirigido por Helena Prado, como 2 filmes a que deu nota alta',
    'Iara: deu 9 de 10 a Fronteira (2008), também de Helena PradoLetterboxd, 2025-03-02',
    'Quim: sem fato sobre este filme',
  ])
  // Her name carries the hint of how many neighbours back it; who has
  // none is left out (#263, #1349).
  expect(sheet.getByText(/previsto/u).textContent).toMatch(
    /^previsto · Você.+ 8,3 · Iara 7,1$/u,
  )
})

it('votes from the sheet, closes it with Fechar, and the arrow keys wait while it is open', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.click(screen.getByRole('button', { name: VOTES.more }))
  await user.keyboard('{ArrowRight}')
  expect(sheets()).toHaveLength(1)
  await user.click(sheetOf().getByRole('button', { name: SHEET.close }))
  expect(sheets()).toHaveLength(0)
  expect(document.activeElement?.textContent).toBe('O Farol de Areia')

  await user.click(screen.getByRole('article'))
  await user.click(sheetOf().getByRole('button', { name: VOTES.yes }))
  expect(sheets()).toHaveLength(0)
  expect(
    screen.getByRole('heading', { name: 'Pequenos Milagres' }),
  ).toBeTruthy()
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
  ])
})

it('Nunca mais in the sheet is her não; the recap says it, and Não leaves it a plain não (#400)', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.click(screen.getByRole('article'))
  expect(sheetOf().getByText(NEVER_AGAIN.hint)).toBeTruthy()
  await user.click(sheetOf().getByRole('button', { name: NEVER_AGAIN.label }))
  expect(sheets()).toHaveLength(0)
  await user.keyboard('{ArrowRight}')
  await user.keyboard('{ArrowRight}')

  expect(
    screen.getByRole('heading', { name: VOTES.summary(2, 1) }),
  ).toBeTruthy()
  expect(screen.getByText(VOTES.leaving(['O Farol de Areia']))).toBeTruthy()
  expect(screen.getByText(NEVER_AGAIN.label)).toBeTruthy()
  const row = within(
    screen.getByRole('group', { name: VOTES.voteOn('O Farol de Areia') }),
  )
  // Her Nunca mais shows as the Não side.
  expect(row.getByText(VOTES.no)).toBeTruthy()
  expect(posted()).toEqual([
    ['versao', '2'],
    ['nuncamais', 'tt9000101'],
    ['sim', 'tt9000601'],
    ['sim', 'tt9000701'],
  ])

  await user.click(
    row.getByRole('button', { name: VOTES.changeOn('O Farol de Areia') }),
  )
  await user.click(row.getByRole('button', { name: VOTES.no }))
  expect(screen.queryByText(NEVER_AGAIN.label)).toBeNull()
  expect(posted()).toContainEqual(['nao', 'tt9000101'])
})

it('Já vi, mas reveria in the sheet goes with her Voto; a vi on the film wins over it (#401)', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.click(screen.getByRole('button', { name: VOTES.more }))
  const rewatch = sheetOf().getByRole('button', { name: REWATCH.sheet })
  await user.click(rewatch)
  expect(rewatch.getAttribute('aria-pressed')).toBe('true')
  expect(sheetOf().getByText(REWATCH.sheetOn)).toBeTruthy()
  await user.click(sheetOf().getByRole('button', { name: VOTES.yes }))

  await user.click(screen.getByRole('button', { name: VOTES.more }))
  await user.click(sheetOf().getByRole('button', { name: REWATCH.sheet }))
  await user.click(sheetOf().getByRole('button', { name: VOTES.like }))
  await user.click(screen.getByRole('button', { name: VOTES.again.no }))

  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['gostei', 'tt9000601'],
    ['reveria', 'tt9000101'],
  ])
})

it('★ and ↑ are vi e gostei, 👎 and ↓ vi e não gostei; the recap counts them and says they leave', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.click(screen.getByRole('button', { name: VOTES.like }))
  await user.click(screen.getByRole('button', { name: VOTES.again.no }))
  expect(screen.getByRole('status').textContent).toBe(
    VOTES.now(2, 3, 'Pequenos Milagres'),
  )
  await user.keyboard('{ArrowDown}')
  await user.keyboard('{ArrowUp}')
  await user.click(screen.getByRole('button', { name: VOTES.again.no }))

  expect(screen.getByRole('status').textContent).toBe(VOTES.end)
  expect(
    screen.getByRole('heading', { name: VOTES.summary(0, 0, 3) }),
  ).toBeTruthy()
  expect(
    screen.getByText(
      VOTES.leaving([
        'O Farol de Areia',
        'Pequenos Milagres',
        'Noite de Estreia',
      ]),
    ),
  ).toBeTruthy()
  const row = within(
    screen.getByRole('group', { name: VOTES.voteOn('Pequenos Milagres') }),
  )
  await user.click(
    row.getByRole('button', { name: VOTES.changeOn('Pequenos Milagres') }),
  )
  expect(
    row
      .getByRole('button', { name: VOTES.recapDisliked })
      .getAttribute('aria-pressed'),
  ).toBe('true')
  await user.click(row.getByRole('button', { name: VOTES.yes }))
  expect(posted()).toEqual([
    ['versao', '2'],
    ['gostei', 'tt9000101'],
    ['sim', 'tt9000601'],
    ['gostei', 'tt9000701'],
  ])
  expect(
    screen.getByRole('heading', { name: VOTES.summary(1, 0, 2) }),
  ).toBeTruthy()
})

it('a drag up is vi e gostei and down vi e não gostei, with their stickers', () => {
  motion(false)
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  const card = () => screen.getByRole('article')

  // Locked to the vertical: the few pixels sideways do not move it.
  fireEvent.pointerDown(card(), { clientX: 200, clientY: 400 })
  fireEvent.pointerMove(card(), { clientX: 210, clientY: 340 })
  expect(screen.getByText(VOTES.stampLike, STAMP)).toBeTruthy()
  expect(card().style.transform).toBe('translate(0px, -60px) rotate(0deg)')
  fireEvent.pointerUp(card(), { clientX: 210, clientY: 250 })
  // Vi e gostei asks first: the card waits where it was (#1100).
  expect(card().style.transform).toBe('')
  fireEvent.click(screen.getByRole('button', { name: VOTES.again.no }))
  fireEvent.transitionEnd(card())

  fireEvent.pointerDown(card(), { clientX: 200, clientY: 300 })
  fireEvent.pointerMove(card(), { clientX: 200, clientY: 360 })
  expect(screen.getByText(VOTES.stampDislike, STAMP)).toBeTruthy()
  fireEvent.pointerUp(card(), { clientX: 200, clientY: 450 })
  fireEvent.transitionEnd(card())

  expect(posted()).toEqual([
    ['versao', '2'],
    ['gostei', 'tt9000101'],
    ['naogostei', 'tt9000601'],
  ])
})

it('Vi e gostei asks "Veria de novo hoje?": Sim is her reveria and a sim, marked on the recap (#1100)', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)

  await user.click(screen.getByRole('button', { name: VOTES.like }))
  // The question takes the buttons' place and the focus; the card stays.
  expect(document.activeElement?.textContent).toBe(VOTES.again.ask)
  expect(screen.queryByRole('button', { name: VOTES.like })).toBeNull()
  onFilm('O Farol de Areia')
  // Voltar puts the buttons back, on the same card.
  await user.click(screen.getByRole('button', { name: VOTES.again.cancel }))
  onFilm('O Farol de Areia')

  await user.keyboard('{ArrowUp}')
  await user.click(screen.getByRole('button', { name: VOTES.again.yes }))
  onFilm('Pequenos Milagres')
  await user.click(screen.getByRole('button', { name: VOTES.like }))
  await user.click(screen.getByRole('button', { name: VOTES.again.no }))
  await user.click(screen.getByRole('button', { name: VOTES.no }))

  const row = (title: string) =>
    screen.getByRole('group', { name: VOTES.voteOn(title) }).parentElement!
  expect(within(row('O Farol de Areia')).getByText(REWATCH.label)).toBeTruthy()
  expect(within(row('Pequenos Milagres')).queryByText(REWATCH.label)).toBeNull()
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['gostei', 'tt9000601'],
    ['nao', 'tt9000701'],
    ['reveria', 'tt9000101'],
  ])
})

it('her sheet says plainly when nothing is known of her, not "sem fato" (#1100)', async () => {
  const user = userEvent.setup()
  const films = DECK.films.map((f) => ({
    ...f,
    sheet: f.sheet && { ...f.sheet, lines: [], withoutFact: ['iara'] },
  }))
  render(<VoteCards deck={{ ...DECK, films }} action="/participar/votos" />)
  await user.click(screen.getByRole('button', { name: VOTES.more }))
  expect(sheetOf().getByText(VOTES.unknownTaste)).toBeTruthy()
  expect(sheetOf().queryByText(/sem fato/u)).toBeNull()
})

it('without a sheet the card still votes, and the sheet has the titles and the card’s Ficha técnica alone', async () => {
  const user = userEvent.setup()
  const films = DECK.films.map((f) => ({ ...f, sheet: null }))
  render(<VoteCards deck={{ ...DECK, films }} action="/participar/votos" />)
  expect(facts('2012 · 1h44 · 7,6 IMDb')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.more }))
  expect(sheetOf().queryByRole('list', { name: 'Por que' })).toBeNull()
  expect(sheetOf().queryByRole('link', { name: /IMDb/u })).toBeNull()
  expect(
    sheetOf().getByRole('heading', { name: FILM_DETAILS.heading }),
  ).toBeTruthy()
})

// Her Ordem (#379).

const order = () =>
  within(screen.getByRole('list', { name: VOTES.rankList }))
    .getAllByRole('listitem')
    .map((li) => within(li).getByText(/^\d+\.$/u).parentElement?.textContent)

const voteAll = async (user: ReturnType<typeof userEvent.setup>) => {
  for (const name of [VOTES.yes, VOTES.yes, VOTES.yes, VOTES.rankStart])
    await user.click(screen.getByRole('button', { name }))
}

it('her yes films start in the engine’s order; the handle moves a film with ↑ ↓ and says where it went', async () => {
  const user = userEvent.setup()
  render(<VoteScreen deck={DECK} search={LINK} home={HOME} />)
  await voteAll(user)

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    VOTES.rankPage,
  )
  // One title, the page's; the focus starts on how to move a row (#1457).
  expect(screen.getAllByRole('heading')).toHaveLength(1)
  expect(document.activeElement?.textContent).toContain(VOTES.rankHint.touch)
  expect(order()).toEqual([
    '1. O Farol de Areia',
    '2. Pequenos Milagres',
    '3. Noite de Estreia',
  ])
  const handle = screen.getByRole('button', {
    name: VOTES.rankMove('Noite de Estreia', 3, 3),
  })
  handle.focus()
  await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}')
  expect(order()).toEqual([
    '1. Noite de Estreia',
    '2. O Farol de Areia',
    '3. Pequenos Milagres',
  ])
  expect(screen.getAllByRole('status')[0]?.textContent).toBe(
    VOTES.rankMoved('Noite de Estreia', 1, 3),
  )
  await user.keyboard('{ArrowDown}')
  expect(posted().filter(([name]) => name === 'ordem')).toEqual([
    ['ordem', 'tt9000101'],
    ['ordem', 'tt9000701'],
    ['ordem', 'tt9000601'],
  ])
})

it('a drag by the handle moves the film to the row under the pointer', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  await voteAll(user)
  const rows = within(
    screen.getByRole('list', { name: VOTES.rankList }),
  ).getAllByRole('listitem')
  rows.forEach((row, i) => {
    row.getBoundingClientRect = () => ({ top: i * 100, height: 100 }) as DOMRect
  })
  const handle = screen.getByRole('button', {
    name: VOTES.rankMove('O Farol de Areia', 1, 3),
  })
  fireEvent.pointerDown(handle, { clientY: 50 })
  fireEvent.pointerMove(handle, { clientY: 60 })
  expect(order()[0]).toBe('1. O Farol de Areia')
  fireEvent.pointerMove(handle, { clientY: 260 })
  fireEvent.pointerUp(handle, { clientY: 260 })
  fireEvent.pointerMove(handle, { clientY: 10 })
  expect(order()).toEqual([
    '1. Pequenos Milagres',
    '2. Noite de Estreia',
    '3. O Farol de Areia',
  ])
})

it('a tap on a film opens its sheet; its Não takes the film out like the swipe’s não', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos" />)
  await voteAll(user)

  await user.click(screen.getByRole('button', { name: '2. Pequenos Milagres' }))
  expect(
    sheetOf().getByRole('heading', { name: 'Pequenos Milagres' }),
  ).toBeTruthy()
  await user.click(sheetOf().getByRole('button', { name: VOTES.rankNo }))

  expect(sheets()).toHaveLength(0)
  expect(order()).toEqual(['1. O Farol de Areia', '2. Noite de Estreia'])
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['nao', 'tt9000601'],
    ['sim', 'tt9000701'],
    ['ordem', 'tt9000101'],
    ['ordem', 'tt9000701'],
  ])

  // One sim left: no Ordem, the recap sends.
  await user.click(screen.getByRole('button', { name: '2. Noite de Estreia' }))
  await user.click(sheetOf().getByRole('button', { name: VOTES.rankNo }))
  expect(screen.queryByRole('list', { name: VOTES.rankList })).toBeNull()
  expect(document.activeElement?.textContent).toBe(VOTES.summary(1, 2))
  expect(screen.getByRole('button', { name: VOTES.send })).toBeTruthy()
})

it('the film that came in after her Ordem goes in its middle; a não on a standing sim goes as não', async () => {
  const user = userEvent.setup()
  const deck = {
    version: 3,
    films: [
      { ...FILMS[0]!, mine: 'yes' as const },
      { ...FILMS[1]!, mine: 'yes' as const },
      FILMS[2]!,
    ],
    left: { no: [], seen: [] },
    people: IARA_SEES,
    ranking: ['tt9000601', 'tt9000101'],
  }
  render(<VoteCards deck={deck} action="/participar/votos" />)
  expect(screen.getByText(VOTES.of(1, 1))).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.rankStart }))

  expect(order()).toEqual([
    '1. Pequenos Milagres',
    '2. Noite de Estreia',
    '3. O Farol de Areia',
  ])
  await user.click(screen.getByRole('button', { name: '3. O Farol de Areia' }))
  await user.click(sheetOf().getByRole('button', { name: VOTES.rankNo }))
  expect(posted()).toEqual([
    ['versao', '3'],
    ['nao', 'tt9000101'],
    ['sim', 'tt9000601'],
    ['sim', 'tt9000701'],
    ['ordem', 'tt9000601'],
    ['ordem', 'tt9000701'],
  ])
})

it('Nunca mais from the Ordem’s sheet, on a new sim and on a standing one (#400)', async () => {
  const user = userEvent.setup()
  const deck = {
    version: 3,
    films: [{ ...FILMS[0]!, mine: 'yes' as const }, FILMS[1]!, FILMS[2]!],
    left: { no: [], seen: [] },
    people: IARA_SEES,
  }
  render(<VoteCards deck={deck} action="/participar/votos" />)
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.rankStart }))

  await user.click(
    screen.getByRole('button', { name: /^\d\. Pequenos Milagres$/u }),
  )
  await user.click(sheetOf().getByRole('button', { name: NEVER_AGAIN.label }))
  await user.click(
    screen.getByRole('button', { name: /^\d\. O Farol de Areia$/u }),
  )
  await user.click(sheetOf().getByRole('button', { name: NEVER_AGAIN.label }))
  expect(posted()).toEqual([
    ['versao', '3'],
    ['nuncamais', 'tt9000101'],
    ['nuncamais', 'tt9000601'],
    ['sim', 'tt9000701'],
  ])
})

it('mudar opens her Ordem as she left it', async () => {
  const user = userEvent.setup()
  const deck = {
    version: 3,
    films: FILMS.map((f) => ({ ...f, mine: 'yes' as const })),
    left: { no: [], seen: [] },
    people: IARA_SEES,
    ranking: ['tt9000701', 'tt9000101', 'tt9000601'],
  }
  render(<VoteCards deck={deck} revote action="/participar/votos" />)
  await user.click(screen.getByRole('button', { name: VOTES.rankStart }))
  expect(order()).toEqual([
    '1. Noite de Estreia',
    '2. O Farol de Areia',
    '3. Pequenos Milagres',
  ])
})

it('a reload mid-swipe comes back to the card she was on, until she sends (#967)', async () => {
  const user = userEvent.setup()
  const draft = 'filmes-votos:s:iara'
  const deck = () => (
    <VoteCards deck={DECK} action="/participar/votos?sessao=s" draft={draft} />
  )
  const first = render(deck())
  await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  expect(screen.getByText(VOTES.of(3, 3))).toBeTruthy()
  first.unmount()

  render(deck())
  expect(await screen.findByText(VOTES.of(3, 3))).toBeTruthy()
  expect(posted()).toEqual([
    ['versao', '2'],
    ['sim', 'tt9000101'],
    ['nao', 'tt9000601'],
  ])
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  const form = document.querySelector('form')!
  form.addEventListener('submit', (e) => e.preventDefault())
  fireEvent.submit(form)
  expect(localStorage.getItem(draft)).toBeNull()
})

it('a reload keeps her reveria with the Voto, as the recap showed it (#1211)', async () => {
  const user = userEvent.setup()
  const draft = 'filmes-votos:s:iara'
  const deck = () => (
    <VoteCards deck={DECK} action="/participar/votos?sessao=s" draft={draft} />
  )
  const first = render(deck())
  await user.click(screen.getByRole('button', { name: VOTES.like }))
  await user.click(screen.getByRole('button', { name: VOTES.again.yes }))
  first.unmount()

  render(deck())
  expect(await screen.findByText(VOTES.of(2, 3))).toBeTruthy()
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  await user.click(screen.getByRole('button', { name: VOTES.no }))
  const row = screen.getByRole('group', {
    name: VOTES.voteOn('O Farol de Areia'),
  }).parentElement!
  expect(within(row).getByText(REWATCH.label)).toBeTruthy()
  expect(posted()).toContainEqual(['reveria', 'tt9000101'])
})

it('a draft for other films brings back only the run that still fits (#967)', async () => {
  const draft = 'filmes-votos:s:iara'
  localStorage.setItem(
    draft,
    JSON.stringify({ tt9000101: 'yes', tt9000701: 'like', gone: 'no' }),
  )
  render(
    <VoteCards deck={DECK} action="/participar/votos?sessao=s" draft={draft} />,
  )
  // tt9000601 is second and has no Voto kept: the deck goes on from it.
  expect(await screen.findByText(VOTES.of(2, 3))).toBeTruthy()
})

it('her Ordem says its own step, not the recap’s count (#967)', async () => {
  const user = userEvent.setup()
  render(<VoteCards deck={DECK} action="/participar/votos?sessao=s" />)
  for (let i = 0; i < 3; i++)
    await user.click(screen.getByRole('button', { name: VOTES.yes }))
  await user.click(screen.getByRole('button', { name: VOTES.rankStart }))
  expect(screen.getByRole('status').textContent).toBe(VOTES.rankSaid)
  await user.click(screen.getByRole('button', { name: VOTES.rankBack }))
  expect(screen.getByRole('status').textContent).toBe(VOTES.recap)
})

// Before the JavaScript (#1038): the deck as the server sends it. Each
// card's button asks for the deck again with her answers so far, and
// only the last card posts them, as the JavaScript's deck does.

/** The page as the server sends it, in the document. */
function served(search: Parameters<typeof VoteScreen>[0]['search']) {
  document.body.innerHTML = renderToString(
    <VoteScreen deck={DECK} search={search} home={HOME} />,
  )
  const form = document.querySelector('form')
  if (!form) throw new Error('Expected the deck’s form')
  const button = (name: string) => {
    const found = [...form.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === name || b.textContent === name,
    )
    if (!found) throw new Error(`Expected the button ${name}`)
    return found
  }
  return { form, button, fields: [...new FormData(form)] }
}

it('before the JavaScript, a card’s button asks for the deck again with her answer, on the next card (#1038)', () => {
  const [first, second] = DECK.films
  const { button, fields } = served(LINK)

  expect(document.body.textContent).toContain(VOTES.of(1, 3))
  const yes = button(VOTES.yes)
  expect(yes.disabled).toBe(false)
  expect(yes.type).toBe('submit')
  expect([yes.name, yes.value]).toEqual(['sim', first!.id])
  expect(yes.getAttribute('formmethod')).toBe('get')
  expect(yes.getAttribute('formaction')).toBe('/participar/votar')
  // A GET form drops its action's query: the link goes as fields.
  expect(fields).toEqual([
    ['versao', '2'],
    ['sessao', LINK.sessao],
    ['chave', LINK.chave],
    ['presente', LINK.presente],
  ])
  expect([button(VOTES.no).name, button(VOTES.no).value]).toEqual([
    'nao',
    first!.id,
  ])

  // Back with her sim: the second card, and the sim goes on.
  const next = served({ ...LINK, sim: [first!.id] })
  expect(document.body.textContent).toContain(VOTES.of(2, 3))
  expect(next.fields).toContainEqual(['sim', first!.id])
  expect(next.button(VOTES.no).value).toBe(second!.id)
})

it('before the JavaScript, the last card’s button posts every Voto (#1038)', () => {
  const [first, second, third] = DECK.films
  const { form, button, fields } = served({
    ...LINK,
    sim: [first!.id],
    nao: [second!.id],
  })

  expect(document.body.textContent).toContain(VOTES.of(3, 3))
  const yes = button(VOTES.yes)
  expect(yes.type).toBe('submit')
  expect(yes.value).toBe(third!.id)
  expect(yes.hasAttribute('formmethod')).toBe(false)
  expect(form.getAttribute('method')).toBe('post')
  expect(form.getAttribute('action')).toBe(votePath('votos', LINK))
  expect(fields).toEqual([
    ['versao', '2'],
    ['sim', first!.id],
    ['nao', second!.id],
  ])
})

it('before the JavaScript, the deck covers the page and Sair is a plain link (#1038)', () => {
  served(LINK)

  expect(document.querySelector('dialog')?.className).toMatch(
    /(^| )fixed( |$)/u,
  )
  expect(document.querySelector(`a[href="${HOME}"]`)).toBeTruthy()
  expect(document.body.textContent).not.toContain(VOTES.back)
})

it('the deck’s query keeps the film ids of her answers so far (#1038)', () => {
  expect(
    voteSearch({ sim: 'tt1', nao: ['tt2', 'x y', 3], gostei: '' }),
  ).toMatchObject({
    sim: ['tt1'],
    nao: ['tt2', '3'],
    gostei: undefined,
    nuncamais: undefined,
  })
})

// The first-time tutorial (#1341): an example card plays each move with
// its colour and stamp, and the button of that side lights up; nothing is
// voted. Under reduced motion the card stands at its side.
it('the first swipe opens on the tutorial; Começar keeps it, and "?" shows it again', async () => {
  motion(true)
  const user = userEvent.setup()
  const keep = vi.mocked(markSwipeTutorial)
  keep.mockClear()
  render(
    <VoteScreen deck={{ ...DECK, tutorial: true }} search={LINK} home={HOME} />,
  )
  const { tutorial } = VOTES
  const steps = [
    [tutorial.yes.title, 'yes', VOTES.stampYes, VOTES.yes],
    [tutorial.no.title, 'no', VOTES.stampNo, VOTES.no],
    [tutorial.like.title, 'like', VOTES.stampLike, VOTES.like],
    [tutorial.dislike.title, 'dislike', VOTES.stampDislike, VOTES.dislike],
  ] as const
  expect(screen.queryByRole('article')).toBeNull()
  for (const [title, side, stamp, button] of steps) {
    expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    expect(document.querySelector(`[data-swipe-tint="${side}"]`)).toBeTruthy()
    expect(
      screen.getByText(stamp, { selector: '[data-swipe-tutorial] span' }),
    ).toBeTruthy()
    const lit = screen
      .getByRole('button', { name: button })
      .querySelector<HTMLElement>('span[aria-hidden="true"]')
    expect(lit?.style.opacity).toBe('1')
    await user.click(screen.getByRole('button', { name: tutorial.next }))
  }
  expect(screen.getByText(tutorial.ruleText)).toBeTruthy()
  expect(keep).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: tutorial.start }))

  expect(keep).toHaveBeenCalledWith({ data: LINK })
  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  // Nothing was voted.
  expect(posted().map(([name]) => name)).not.toContain('sim')

  await user.click(screen.getByRole('button', { name: VOTES.help }))
  expect(screen.getByRole('heading', { name: tutorial.yes.title })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: tutorial.skip }))
  expect(screen.getByRole('heading', { name: 'O Farol de Areia' })).toBeTruthy()
  expect(keep).toHaveBeenCalledTimes(1)
})

it('the tutorial plays each move in a loop where motion is allowed', () => {
  motion(false)
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  render(
    <VoteCards
      deck={DECK}
      action="/participar/votos"
      tutorial={{ due: true, done: () => {} }}
    />,
  )
  const onCard = { selector: '[data-example-card] span' }
  const card = () =>
    document.querySelector<HTMLElement>('[data-example-card]')!.style
  expect(card().transform).toBe('translate(0%, 0) rotate(0deg)')
  expect(screen.queryByText(VOTES.stampYes, onCard)).toBeNull()
  // Halfway through the drag: to the right, with SIM showing.
  act(() => {
    vi.advanceTimersByTime(800)
  })
  expect(card().transform).toMatch(/^translate\(\d+(\.\d+)?%, 0\)/u)
  expect(screen.getByText(VOTES.stampYes, onCard)).toBeTruthy()
  // Held at its side, the card still on the screen (#1415).
  act(() => {
    vi.advanceTimersByTime(800)
  })
  expect(card().transform).toBe('translate(35%, 0) rotate(14deg)')
  // Back in the middle, never thrown off: the loop starts again.
  act(() => {
    vi.advanceTimersByTime(1100)
  })
  expect(screen.queryByText(VOTES.stampYes, onCard)).toBeNull()
})

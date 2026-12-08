// @vitest-environment happy-dom
// The Presente's side of the Link da Sessão (#180, #275): the names, the
// night's list with Votar, and the link that no longer opens.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { FilmCover } from './session-marks'
import { APP_PICK } from './session-marks.copy'
import {
  LinkFilms,
  LinkHeader,
  LinkPicker,
  LinkUnavailable,
} from './session-link'
import { buttonVariants } from './session-actions'
import { PARTICIPATION } from './session-link.copy'
import { PEOPLE, VIEW, VOTED } from './session-link.fixture'
import { VOTES } from './session-votes.copy'

afterEach(cleanup)

const VOTE = { deck: '/votar', revote: '/votar?mudar=1' }

const link = (name: string | RegExp) => screen.getByRole('link', { name })

it('asks who she is, leaves the Dono out and warns about a name not in the Session', () => {
  render(
    <LinkPicker
      view={{ ...VIEW, selected: null }}
      hrefFor={(person) => `/participar?presente=${person}`}
      unknown
    />,
  )
  expect(screen.getByRole('heading', { name: PARTICIPATION.pick })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe(
    PARTICIPATION.unknownPerson,
  )
  expect(screen.queryByRole('link', { name: /Bruno/u })).toBeNull()
  expect(link('Iara').getAttribute('href')).toBe('/participar?presente=iara')
  expect(screen.getByText(/Bruno chamou você/u)).toBeTruthy()
})

it('a Session with the Dono alone lists her, marked', () => {
  render(
    <LinkPicker
      view={{ ...VIEW, attendees: VIEW.attendees.filter((p) => p.owner) }}
      hrefFor={() => '/x'}
    />,
  )
  expect(link(/Bruno/u).textContent).toContain(PARTICIPATION.opened)
})

it('without an owner, the picker invites to the night and shows no warning', () => {
  render(<LinkPicker view={{ ...VIEW, owner: null }} hrefFor={() => '/x'} />)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByText(/Escolha o filme da noite/u)).toBeTruthy()
})

it('tells a closed Session, with the film it ended with, from a broken link', () => {
  render(<LinkUnavailable closed={{ chosen: 'Dia de Feira' }} />)
  expect(
    screen.getByRole('heading', { name: PARTICIPATION.unavailable.closed }),
  ).toBeTruthy()
  expect(screen.getByText(/Vocês viram Dia de Feira\./u)).toBeTruthy()
  cleanup()
  render(<LinkUnavailable closed={{ chosen: null }} />)
  expect(
    screen.getByText(PARTICIPATION.unavailable.closedLead(null)),
  ).toBeTruthy()
  cleanup()
  render(<LinkUnavailable closed={null} />)
  expect(
    screen.getByRole('heading', { name: PARTICIPATION.unavailable.broken }),
  ).toBeTruthy()
  expect(screen.getByText(PARTICIPATION.unavailable.brokenLead)).toBeTruthy()
})

it('heads her pages with her name and the way back to the names', () => {
  render(
    <LinkHeader
      person={PEOPLE[1]!}
      notYou="/participar?sessao=s"
      cartaz="/sessoes/s"
    />,
  )
  expect(screen.getByText('Iara')).toBeTruthy()
  expect(link(PARTICIPATION.notYou).getAttribute('href')).toBe(
    '/participar?sessao=s',
  )
})

it('heads the opener’s pages with the way back to her Cartaz (#376)', () => {
  render(
    <LinkHeader
      person={PEOPLE[0]!}
      notYou="/participar?sessao=s"
      cartaz="/sessoes/s"
    />,
  )
  expect(link(PARTICIPATION.toCartaz).getAttribute('href')).toBe('/sessoes/s')
  expect(screen.queryByRole('link', { name: PARTICIPATION.notYou })).toBeNull()
})

it('before any Voto, lists the films and asks for every Voto', () => {
  render(<LinkFilms view={VIEW} vote={VOTE} questions="/perguntas" />)
  const list = screen.getByRole('list', { name: PARTICIPATION.films })
  expect(list.querySelectorAll('li')).toHaveLength(3)
  expect(screen.getByText(PARTICIPATION.lead(3))).toBeTruthy()
  expect(screen.getAllByText('IMDb 7,6')).toHaveLength(3)
  expect(link(PARTICIPATION.vote).getAttribute('href')).toBe('/votar')
  expect(screen.queryByRole('link', { name: VOTES.revote })).toBeNull()
  expect(link(VOTES.questions).getAttribute('href')).toBe('/perguntas')
  expect(screen.getByText(PARTICIPATION.questionsLead('Bruno'))).toBeTruthy()
  expect(screen.queryByText(new RegExp(PARTICIPATION.left, 'u'))).toBeNull()
  // Nothing came in after a Voto yet: no row says so.
  expect(screen.queryByText(PARTICIPATION.arrived)).toBeNull()
  // The veto rule marks Não and Sim with the buttons' colour, but not as
  // a button: no outline to tap (pass 4 F2).
  const rule = screen.getByText(
    (_, el) => el?.tagName === 'P' && el.textContent === VOTES.ruleText,
  )
  const no = within(rule).getByText(VOTES.rule.no)
  expect(no.className).toContain('font-bold')
  expect(no.className).not.toContain('border')
  expect(no.querySelector('.bg-brand-tint')).not.toBeNull()
})

it('after her Votos, says she is done; the newcomer is an optional extra (#939)', () => {
  render(<LinkFilms view={VOTED} vote={VOTE} questions="/perguntas" />)
  expect(screen.getByText(PARTICIPATION.voted)).toBeTruthy()
  expect(screen.getByText(PARTICIPATION.arrivedLead(1))).toBeTruthy()
  // Not the orange button: no new to-do.
  expect(link(PARTICIPATION.voteNew(1)).className).not.toBe(buttonVariants())
  expect(screen.getAllByText(PARTICIPATION.mine('yes'))).toHaveLength(2)
  expect(screen.queryByText('Novo')).toBeNull()
  // The film that came in after her Votos says so in words.
  expect(screen.getAllByText(PARTICIPATION.arrived)).toHaveLength(1)
  expect(
    screen.getByText(`${PARTICIPATION.left}: Sal e Ferrugem.`),
  ).toBeTruthy()
  expect(link(PARTICIPATION.voteNew(1)).getAttribute('href')).toBe('/votar')
  expect(link(VOTES.revote).getAttribute('href')).toBe('/votar?mudar=1')
})

it('her own Indicação is no film to vote on: nothing came in after her Votos (#967)', () => {
  const films = VOTED.films.map((f) =>
    f.mine === null ? { ...f, nomination: { by: ['você'], yours: true } } : f,
  )
  render(
    <LinkFilms view={{ ...VOTED, films }} vote={VOTE} questions="/perguntas" />,
  )
  expect(screen.getByText(PARTICIPATION.voted)).toBeTruthy()
  expect(screen.queryByText(PARTICIPATION.arrivedLead(1))).toBeNull()
  expect(screen.queryByText(PARTICIPATION.arrived)).toBeNull()
})

it('before her Votos, her own Indicação alone does not count as voted (#967)', () => {
  const films = VIEW.films.map((f, i) =>
    i === 0 ? { ...f, nomination: { by: ['você'], yours: true } } : f,
  )
  render(
    <LinkFilms view={{ ...VIEW, films }} vote={VOTE} questions="/perguntas" />,
  )
  expect(link(PARTICIPATION.vote).getAttribute('href')).toBe('/votar')
})

it('Quem já viu? comes above the films (#967)', () => {
  render(
    <LinkFilms
      view={VIEW}
      vote={VOTE}
      questions="/perguntas"
      seenCheck={<p>Quem já viu?</p>}
    />,
  )
  const seen = screen.getByText('Quem já viu?')
  const list = screen.getByRole('list', { name: PARTICIPATION.films })
  expect(
    seen.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
})

it('with every film voted, offers to change the Votos; without questions, no invite', () => {
  const films = VOTED.films.map((f) => ({ ...f, mine: 'no' as const }))
  render(
    <LinkFilms
      view={{ ...VOTED, films, questions: 0, owner: null }}
      vote={VOTE}
      questions="/perguntas"
    />,
  )
  expect(screen.getAllByText(PARTICIPATION.mine('no'))).toHaveLength(3)
  // The status is text, not a button label (pass 5 F2).
  expect(screen.getByText(PARTICIPATION.voted)).toBeTruthy()
  expect(link(VOTES.revote).getAttribute('href')).toBe('/votar?mudar=1')
  expect(screen.queryByText(PARTICIPATION.questionsTitle)).toBeNull()
  // Nothing left to vote on: no veto rule.
  expect(screen.queryByText(VOTES.rule.noDoes, { exact: false })).toBeNull()
})

it('with every film voted, the actions come in the deck’s order: the Perguntas, then Mudar votos', () => {
  const films = VOTED.films.map((f) => ({ ...f, mine: 'yes' as const }))
  render(
    <LinkFilms view={{ ...VOTED, films }} vote={VOTE} questions="/perguntas" />,
  )
  expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual([
    VOTES.questions,
    VOTES.revote,
  ])
  // The Perguntas are the orange button, as on the deck's page.
  expect(screen.getByRole('link', { name: VOTES.questions }).className).toBe(
    buttonVariants(),
  )
  expect(screen.getByText(PARTICIPATION.questionsLead('Bruno'))).toBeTruthy()
})

it('counts the list shown, says when an Indicação added one and labels the request as the Cartaz does (#939)', () => {
  render(
    <LinkFilms
      view={{
        ...VIEW,
        nominated: 1,
        shelf: ['até 2h', 'nota 8+ no IMDb', 'leve', 'nada triste'],
      }}
      vote={VOTE}
      questions="/perguntas"
    />,
  )
  expect(screen.getByText(PARTICIPATION.lead(3, 1))).toBeTruthy()
  expect(PARTICIPATION.lead(3, 1)).toMatch(
    /^Os 3 filmes da noite: 2 recomendados/u,
  )
  expect(screen.getByText('nada triste')).toBeTruthy()
  // A Nota mínima she asked is no floor: the label says it (#1092).
  expect(screen.getByText('nota 8+ no IMDb')).toBeTruthy()
})

it('a film without year or duration shows only its genres', () => {
  const [first] = VIEW.films
  const film = {
    ...first!,
    card: { ...first!.card!, year: null, duration: null, imdbRating: null },
  }
  render(
    <LinkFilms
      view={{ ...VIEW, films: [film] }}
      vote={VOTE}
      questions="/perguntas"
    />,
  )
  expect(screen.getByText(PARTICIPATION.lead(1))).toBeTruthy()
  expect(screen.getByText('Drama')).toBeTruthy()
  expect(screen.queryByText(/IMDb/u)).toBeNull()
})

it('a Session without films says so and has no Votar', () => {
  render(
    <LinkFilms
      view={{ ...VIEW, films: [] }}
      vote={VOTE}
      questions="/perguntas"
    />,
  )
  expect(screen.getByText(PARTICIPATION.empty)).toBeTruthy()
  expect(screen.queryByRole('link', { name: PARTICIPATION.vote })).toBeNull()
})

it('a tape shows the poster, else the title, and a small one its initial', () => {
  const { container } = render(
    <>
      <FilmCover poster="/p.jpg" title="Com pôster" sizes="64px" load="eager" />
      <FilmCover poster="/q.jpg" title="Preguiçoso" sizes="64px" />
      <FilmCover poster={null} title="Sem pôster" sizes="64px" />
      <FilmCover poster={null} title="«ébano»" sizes="64px" small />
    </>,
  )
  const images = [...container.querySelectorAll('img')]
  expect(images.map((img) => img.getAttribute('loading'))).toEqual([
    'eager',
    'lazy',
  ])
  expect(screen.getByText('Sem pôster')).toBeTruthy()
  expect(screen.queryByText('«ébano»')).toBeNull()
  expect(screen.getByText('É')).toBeTruthy()
})

it('a poster that fails to load falls back to the title on the cover', () => {
  const { container } = render(
    <>
      <FilmCover poster="/quebrado.jpg" title="As Horas Lentas" sizes="64px" />
      <FilmCover poster="/quebrado.jpg" title="Horas" sizes="64px" small />
    </>,
  )
  for (const img of container.querySelectorAll('img')) fireEvent.error(img)
  expect(container.querySelector('img')).toBeNull()
  expect(screen.getByText('As Horas Lentas')).toBeTruthy()
  expect(screen.getByText('H')).toBeTruthy()
})

it('a poster that already failed before hydration shows the title too', () => {
  const complete = vi
    .spyOn(HTMLImageElement.prototype, 'complete', 'get')
    .mockReturnValue(true)
  try {
    render(
      <FilmCover poster="/quebrado.jpg" title="Dia de Feira" sizes="64px" />,
    )
    expect(screen.getByText('Dia de Feira')).toBeTruthy()
  } finally {
    complete.mockRestore()
  }
})

const TONIGHT_FILM = {
  film: 'tt9000601',
  title: 'Pequenos Milagres',
  reason: 'Porque você gosta de Rui Tavares',
  confirmed: false,
}

const FIRST = { ...TONIGHT_FILM, film: VOTED.films[0]!.id }

it('suggests tonight’s film once everyone voted (#398)', () => {
  const view = { ...VOTED, tonight: FIRST }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.getByRole('heading', { name: 'Hoje é este?' })).toBeTruthy()
  const reason = '1º na ordem do grupo · Porque você gosta de Rui Tavares'
  expect(screen.getByText(reason)).toBeTruthy()
  expect(screen.getByText('Quem abriu a Sessão confirma.')).toBeTruthy()
  expect(link(VOTES.revote)).toBeTruthy()
})

it('says one film’s link in the singular (#1043)', () => {
  const view = {
    ...VOTED,
    tonight: { ...FIRST, reason: 'Ligados a Eric Stoltz' },
  }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(
    screen.getByText('1º na ordem do grupo · Ligado a Eric Stoltz'),
  ).toBeTruthy()
})

it('a film below one nobody voted on is not called the first (#1075)', () => {
  const view = { ...VOTED, tonight: { ...FIRST, film: VOTED.films[1]!.id } }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.queryByText(/1º na ordem do grupo/u)).toBeNull()
  expect(screen.getByText('Porque você gosta de Rui Tavares')).toBeTruthy()
})

it('closes the Votos once a Dono confirmed tonight’s film (#398)', () => {
  const view = { ...VOTED, tonight: { ...TONIGHT_FILM, confirmed: true } }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.getByRole('heading', { name: 'Hoje é este' })).toBeTruthy()
  expect(screen.getByText(/Os Votos fecharam/u)).toBeTruthy()
  expect(screen.queryByRole('link', { name: VOTES.revote })).toBeNull()
})

it('names the film every Presente said yes to (#647)', () => {
  const view = { ...VOTED, allYes: ['tt9000701'] }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.getByText('Todos toparam Noite de Estreia')).toBeTruthy()
  expect(screen.getByText('Quem abriu a Sessão confirma.')).toBeTruthy()
})

it('the Dono who opened the Session confirms Todos toparam from the link (#647)', () => {
  const view = { ...VOTED, selected: PEOPLE[0]!, allYes: ['tt9000701'] }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  const form = screen.getByRole('form', {
    name: 'Todos toparam Noite de Estreia',
  })
  expect(form.getAttribute('action')).toBe('/sessoes/2026-11-20-iara-quim/hoje')
  const film = form.querySelector('input[name=filme]') as HTMLInputElement
  expect(film.value).toBe('tt9000701')
})

it('says Todos toparam and Hoje é este in one card when they name the same film (#1036)', () => {
  const view = {
    ...VOTED,
    selected: PEOPLE[0]!,
    allYes: ['tt9000701'],
    tonight: { ...TONIGHT_FILM, film: 'tt9000701', title: 'Noite de Estreia' },
  }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.queryByText('Todos toparam Noite de Estreia')).toBeNull()
  const card = screen.getByRole('region', {
    name: 'Todos toparam: hoje é este?',
  })
  expect(
    within(card).getAllByRole('button', { name: 'Confirmar' }),
  ).toHaveLength(1)
  expect(screen.queryByText('Um Dono entre os Presentes confirma.')).toBeNull()
})

it('seals the film the app would have put first, and says why (#1001)', () => {
  const films = VOTED.films.map((f, i) =>
    i === 1 ? { ...f, appPick: true as const } : f,
  )
  render(
    <LinkFilms view={{ ...VOTED, films }} vote={VOTE} questions="/perguntas" />,
  )
  const rows = within(
    screen.getByRole('list', { name: PARTICIPATION.films }),
  ).getAllByRole('listitem')
  expect(within(rows[1]!).getByText(APP_PICK.seal)).toBeTruthy()
  expect(within(rows[1]!).getByText(APP_PICK.hint)).toBeTruthy()
  expect(within(rows[0]!).queryByText(APP_PICK.seal)).toBeNull()
})

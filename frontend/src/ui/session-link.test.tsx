// @vitest-environment happy-dom
// The Presente's side of the Link da Sessão (#180, #275): the names, the
// night's list with Votar, and the link that no longer opens.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { FilmCover } from './session-marks'
import { LinkFilms, LinkHeader, LinkPicker } from './session-link'
import { buttonVariants } from './session-actions'
import { PARTICIPATION } from './session-link.copy'
import { PEOPLE, VIEW, VOTED } from './session-link.fixture'
import { VOTES } from './session-votes.copy'

afterEach(cleanup)

const VOTE = { deck: '/votar', revote: '/votar?mudar=1' }

const link = (name: string | RegExp) => screen.getByRole('link', { name })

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

it('before her Votos, her own Indicação alone does not count as voted (#967)', () => {
  const films = VIEW.films.map((f, i) =>
    i === 0 ? { ...f, nomination: { by: ['você'], yours: true } } : f,
  )
  render(
    <LinkFilms view={{ ...VIEW, films }} vote={VOTE} questions="/perguntas" />,
  )
  expect(link(PARTICIPATION.vote).getAttribute('href')).toBe('/votar')
})

it('with every film voted, one status and the "Se quiser" rows of one weight, then Mudar votos (#1355)', () => {
  const films = VOTED.films.map((f) => ({ ...f, mine: 'yes' as const }))
  render(
    <LinkFilms
      view={{ ...VOTED, films }}
      vote={VOTE}
      questions="/perguntas"
      invites={{ nominate: { href: '/indicar' }, taste: '/importar' }}
    />,
  )
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(VOTES.sent)
  expect(screen.getByText(VOTES.after)).toBeTruthy()
  const links = screen.getAllByRole('link')
  expect(
    links.map((a) => a.getAttribute('aria-label') ?? a.textContent),
  ).toEqual([
    // Her taste before the questions (#1490).
    'Trazer meu Letterboxd ou Trakt',
    VOTES.questions,
    'Indicar um filme',
    VOTES.revote,
  ])
  // No row is a button: none outranks the others.
  const rows = links.slice(0, 3)
  for (const row of rows) {
    expect(row.className).not.toContain(buttonVariants({ variant: 'option' }))
    expect(row.className).not.toContain(buttonVariants())
  }
  expect(link(VOTES.revote).className).toBe(
    buttonVariants({ variant: 'link', className: 'min-h-touch self-start' }),
  )
  expect(screen.getByText(PARTICIPATION.questionsLead('Bruno'))).toBeTruthy()
})

it('a film that came in after her Votos is one row, said once (#1355, #1413)', () => {
  render(<LinkFilms view={VOTED} vote={VOTE} questions="/perguntas" />)
  expect(link(PARTICIPATION.voteNew(1)).getAttribute('href')).toBe('/votar')
  // A "novo" on its row, and no line above the list that says the row
  // again (#1457).
  expect(screen.queryByText(/entr(ou|aram) depois do seu voto/u)).toBeNull()
  expect(screen.getAllByText(PARTICIPATION.arrived)).toHaveLength(1)
})

it('the nominated row says the Climas it is not, as the Cartaz does (#937)', () => {
  const films = VOTED.films.map((f, i) =>
    i === 0
      ? { ...f, nomination: { by: ['Iara'], yours: false, notMoods: 'leve' } }
      : f,
  )
  render(
    <LinkFilms view={{ ...VOTED, films }} vote={VOTE} questions="/perguntas" />,
  )
  expect(screen.getByText('indicado por Iara, mas não é leve')).toBeTruthy()
})

it('tells a Dona no one else decides on her answers (#1214)', () => {
  const films = VOTED.films.map((f) => ({ ...f, mine: 'yes' as const }))
  const selected = { ...PEOPLE[0]!, dono: true }
  render(
    <LinkFilms
      view={{ ...VOTED, films, selected }}
      vote={VOTE}
      questions="/perguntas"
    />,
  )
  expect(
    screen.getByText(PARTICIPATION.questionsLead('Bruno', true)),
  ).toBeTruthy()
  expect(screen.queryByText(/decide se elas entram/u)).toBeNull()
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

it('a tape shows the poster, else the title, at any width (#1225)', () => {
  const { container } = render(
    <>
      <FilmCover poster="/p.jpg" title="Com pôster" sizes="64px" load="eager" />
      <FilmCover poster="/q.jpg" title="Preguiçoso" sizes="64px" />
      <FilmCover poster={null} title="Sem pôster" sizes="64px" />
      <FilmCover poster={null} title="«ébano»" sizes="40px" className="w-10" />
    </>,
  )
  const images = [...container.querySelectorAll('img')]
  expect(images.map((img) => img.getAttribute('loading'))).toEqual([
    'eager',
    'lazy',
  ])
  expect(screen.getByText('Sem pôster')).toBeTruthy()
  expect(screen.getByText('«ébano»')).toBeTruthy()
  expect(screen.queryByText('É')).toBeNull()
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
  const reason = 'O que teve mais sins. Porque você gosta de Rui Tavares.'
  expect(screen.getByText(reason)).toBeTruthy()
  expect(screen.getByText('Bruno confirma o filme.')).toBeTruthy()
  expect(link(VOTES.revote)).toBeTruthy()
})

it('sends a Dona who did not open the Session to confirm on the Cartaz (#1238)', () => {
  const iara = { ...PEOPLE[1]!, dono: true }
  const view = { ...VOTED, selected: iara, tonight: FIRST }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.queryByText(/confirma/u)).toBeNull()
  expect(link('Confirmar no Cartaz').getAttribute('href')).toBe(
    `/sessoes/${VOTED.session}`,
  )
})

it('says one film’s link in the singular (#1043)', () => {
  const view = {
    ...VOTED,
    tonight: { ...FIRST, reason: 'Ligados a Eric Stoltz' },
  }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(
    screen.getByText('O que teve mais sins. Ligado a Eric Stoltz.'),
  ).toBeTruthy()
})

it('a film below one nobody voted on is not called the first (#1075)', () => {
  const view = { ...VOTED, tonight: { ...FIRST, film: VOTED.films[1]!.id } }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.queryByText(/O que teve mais sins/u)).toBeNull()
  expect(screen.getByText('Porque você gosta de Rui Tavares.')).toBeTruthy()
})

it('closes the Votos once a Dono confirmed tonight’s film (#398)', () => {
  const view = { ...VOTED, tonight: { ...TONIGHT_FILM, confirmed: true } }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.getByRole('heading', { name: 'Hoje é este' })).toBeTruthy()
  expect(screen.getByText(/Os Votos fecharam/u)).toBeTruthy()
  expect(screen.queryByRole('link', { name: VOTES.revote })).toBeNull()
})

it('after a match, the night’s film leads, without “ainda pode mudar” nor “novo” (#1587)', () => {
  const view = {
    ...VOTED,
    tonight: { ...TONIGHT_FILM, confirmed: true, match: true as const },
  }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  const card = screen.getByRole('region', { name: 'Deu match' })
  const title = screen.getByRole('heading', { level: 1, name: VOTES.sent })
  expect(
    card.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(screen.queryByText(VOTES.after)).toBeNull()
  expect(screen.queryByText(PARTICIPATION.arrived)).toBeNull()
})

it('before tonight’s film, a film that came in after her Votos is “novo” (#1413)', () => {
  render(<LinkFilms view={VOTED} vote={VOTE} questions="/q" />)
  expect(screen.getByText(VOTES.after)).toBeTruthy()
  expect(screen.getByText(PARTICIPATION.arrived)).toBeTruthy()
})

it('names the film every Presente said yes to (#647)', () => {
  const view = { ...VOTED, allYes: ['tt9000701'] }
  render(<LinkFilms view={view} vote={VOTE} questions="/q" />)
  expect(screen.getByText('Todos toparam Noite de Estreia')).toBeTruthy()
  expect(screen.getByText('Bruno confirma o filme.')).toBeTruthy()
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

import { addReaction } from '@filmes/engine'
import { appLinkEngine } from './engine'
import {
  invitationPath,
  invitationStep,
  type Invitation,
  type GuestResponse,
} from '@filmes/finder/invitation'
import type { SessionCard } from '@filmes/finder/session-view'
import { sessionLinkSearch, type SessionLinkSearch } from '#/content/paths'
import { votesInput } from '#/content/session-link'
import { serveJoinCode } from './push'
import { serveGuestJoin, serveGuestImport } from './imports'
import { anonymousLink, serveGroupPick } from './session-votes'
type SessionLinkView = NonNullable<
  Awaited<ReturnType<typeof anonymousLink.read>>
>
type LinkFilm = SessionLinkView['films'][number]

// Use the Link's own permissions and rate limit, never an ambient login.
const expired = {
  error: 'Este convite não abre mais. Peça um novo código.',
  expired: true,
}
const refused = {
  error: 'Não deu para concluir. Confira os dados e tente de novo.',
}
type Body = Record<string, unknown>
type Guest = {
  path: string
  search: SessionLinkSearch
  link: SessionLinkView
  http: Request
  body: Body
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const record = (value: unknown): value is Body =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const response = (data: GuestResponse) =>
  Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
const query = (path: string) => new URLSearchParams(path.split('?')[1])

async function open(
  path: string,
  http: Request,
  body: Body,
): Promise<Guest | null> {
  const search = sessionLinkSearch(Object.fromEntries(query(path)))
  const link = await anonymousLink.read(search)
  if (!link || (search.presente && !link.selected)) return null
  return { path, http, search, body, link }
}

function card({ id, title, position, card, mine }: LinkFilm): SessionCard {
  return {
    id,
    title,
    number: position,
    ...(card?.poster && { poster: card.poster }),
    ...(card?.year && { year: card.year }),
    ...(mine && { vote: mine }),
  }
}

function round(path: string, deck: { films: LinkFilm[]; round: LinkFilm[] }) {
  const change = query(path).get('mudar')
  return change === '1' || change === 'true' ? deck.films : deck.round
}

async function viewOf({ link, path, search }: Guest): Promise<GuestResponse> {
  const step = path.split('?')[0]!.slice('/participar'.length)
  const names = link.attendees
    .filter((p) => !p.owner)
    .map(({ person, name }) => ({ person, name }))
  const view: Invitation = {
    step,
    path,
    names,
    version: link.version,
    films: link.films.map(card),
  }
  if (!link.selected) return { view }
  view.selected = link.selected.name
  view.guest = link.selected.guest
  if (link.tonight?.confirmed) {
    view.confirmed = link.tonight.title
    view.film = link.tonight.film
  }
  if (step === '/votar' && !view.confirmed) {
    const deck = await anonymousLink.deck(search)
    if (!deck) return expired
    view.version = deck.version
    view.tutorial = deck.tutorial
    view.films = round(path, deck).map(card)
  }
  return extra(view, search)
}
async function extra(
  view: Invitation,
  search: SessionLinkSearch,
): Promise<GuestResponse> {
  if (view.step === '/perguntas') {
    const questions = await anonymousLink.questions(search)
    if (!questions) return expired
    view.questions = questions
  }
  if (view.step === '/indicar') {
    const buscar = query(view.path).get('buscar')
    if (buscar) view.results = await suggestions(search, buscar)
  }
  return { view }
}

async function suggestions(search: SessionLinkSearch, buscar: string) {
  const answer = await anonymousLink.find(search, buscar)
  if (!answer || !('found' in answer)) return []
  return answer.found.films.map(({ id, title }) => ({ id, title }))
}

async function next(guest: Guest, path: string) {
  const safe = invitationPath(path)
  if (!safe) return expired
  const current = await open(safe, guest.http, {})
  return current ? viewOf(current) : expired
}

function formOf({ http, search }: Guest) {
  return {
    http,
    headers: http.headers,
    data: {
      session: search.sessao,
      token: search.chave,
      person: search.presente,
    },
  }
}

const fails = (result: { to?: string }) =>
  !result.to || result.to.includes('erro=')

async function answerQuestion(guest: Guest) {
  const { body } = guest
  const command = formOf(guest)
  if (Array.isArray(body.groups)) {
    if (!body.groups.every((item): item is string => typeof item === 'string'))
      return refused
    const result = await serveGroupPick({
      ...command,
      data: {
        ...command.data,
        groups: body.groups,
        action: body.groups.length ? 'grupos' : 'nenhum',
      },
    })
    if (fails(result)) return refused
  } else {
    const data = {
      ...command.data,
      first: text(body.first),
      second: text(body.second),
      choice: text(body.choice),
    }
    const result = await anonymousLink.answer({ ...command, data })
    if (fails(result)) return refused
  }
  return next(guest, guest.path)
}

async function nominate(guest: Guest) {
  const command = formOf(guest)
  const data = { ...command.data, film: text(guest.body.film) }
  const result = await anonymousLink.nominate({ ...command, data })
  if (!result.value || !('next' in result.value))
    return { error: 'Este filme não entrou na Sessão. Tente outro.' }
  return next(guest, result.value.next)
}

const fields: Record<string, string> = {
  want: 'sim',
  willing: 'sim',
  no: 'nao',
  love: 'gosteimuito',
  like: 'nota7',
  dislike: 'nota4',
  hate: 'odiei',
  'love-want': 'gosteimuito',
  'love-willing': 'gosteimuito',
}
function voteForm(
  answers: unknown,
  films: readonly LinkFilm[],
  version: number,
) {
  if (
    !Array.isArray(answers) ||
    !answers.length ||
    answers.length !== films.length
  )
    return null
  const form = new FormData()
  form.set('versao', String(version))
  for (const [index, answer] of answers.entries()) {
    if (!record(answer)) return null
    const film = text(answer.film)
    const vote = text(answer.vote)
    if (film !== films[index]!.id || !Object.hasOwn(fields, vote)) return null
    form.append('deck', film)
    form.append(fields[vote]!, film)
    if (vote.startsWith('love-')) {
      form.append('sim', film)
      form.append('reveria', film)
    }
  }
  return votesInput.read(form)
}

async function vote(guest: Guest) {
  const { http, search, body, path } = guest
  const deck = await anonymousLink.deck(search)
  if (!deck || deck.closed) return expired
  if (deck.version !== body.version)
    return {
      error: 'A lista mudou. Volte aos filmes e abra a votação de novo.',
    }
  const data = voteForm(body.answers, round(path, deck), deck.version)
  if (!data) return refused
  const saved = await anonymousLink.vote({
    http,
    headers: http.headers,
    data,
    search,
  })
  return fails(saved) ? refused : next(guest, invitationStep(path, ''))
}

async function join(guest: Guest) {
  const command = formOf(guest)
  const result = await serveGuestJoin({
    ...command,
    data: { ...command.data, name: text(guest.body.name) },
  })
  if (!result.to || result.to.includes('entrada='))
    return {
      error: 'Confira se seu nome está na lista ou acrescente o sobrenome.',
    }
  return next(guest, result.to)
}

async function taste(guest: Guest) {
  if (!guest.link.selected?.guest) return refused
  const { http, path, body } = guest
  const fields = new URLSearchParams({
    acao: body.source === 'rss' ? 'rss' : 'trakt',
    usuario: text(body.user),
  })
  const result = await serveGuestImport({
    http,
    headers: http.headers,
    search: query(path),
    fields,
  })
  return fails(result)
    ? refused
    : next(guest, invitationStep(path, '/perguntas'))
}

async function participate(guest: Guest): Promise<GuestResponse> {
  const { body, link } = guest
  if (!body.action) return viewOf(guest)
  if (!link.selected) return body.action === 'join' ? join(guest) : refused
  if (body.action === 'tell') {
    const { rating, film } = body
    if (
      link.selected.owner ||
      !link.tonight?.confirmed ||
      film !== link.tonight.film ||
      typeof rating !== 'number' ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 10 ||
      body.person !== undefined ||
      body.reports !== undefined
    )
      return refused
    const saved = await appLinkEngine().run(
      addReaction({
        session: link.session,
        person: link.selected.person,
        film,
        rating,
      }),
    )
    if (saved.exitCode !== 0) return refused
    return {
      view: {
        path: guest.path,
        step: '',
        names: [],
        selected: link.selected.name,
        films: [],
        version: link.version,
        saved: true,
      },
    }
  }
  return submit(guest)
}
async function submit(guest: Guest) {
  const { body, path } = guest
  switch (path.split('?')[0]) {
    case '/participar/perguntas':
      return ['answer', 'groups'].includes(text(body.action))
        ? answerQuestion(guest)
        : refused
    case '/participar/indicar':
      return body.action === 'nominate' ? nominate(guest) : refused
    case '/participar/importar':
      return body.action === 'taste' ? taste(guest) : refused
    case '/participar/votar':
      return voting(guest)
    default:
      return refused
  }
}
async function voting(guest: Guest) {
  if (guest.body.action === 'practice') {
    const done = await anonymousLink.practice(guest.search)
    return done ? viewOf(guest) : refused
  }
  return guest.body.action === 'vote' ? vote(guest) : refused
}

async function enter(http: Request, body: Body) {
  if (typeof body.code !== 'string') return invitationPath(text(body.path))
  const result = await serveJoinCode({
    http,
    headers: http.headers,
    data: { code: body.code },
  })
  if (!result.to) return null
  if (result.to.includes('codigo=espera'))
    return { error: 'Muitas tentativas. Aguarde um minuto.' }
  if (result.to.includes('codigo=inexistente'))
    return { error: 'Confira os seis caracteres do código no Cartaz.' }
  return invitationPath(result.to)
}

export async function serveInvitation(http: Request) {
  if (
    http.method !== 'POST' ||
    http.headers.has('authorization') ||
    !anonymousLink.accepts(http)
  )
    return new Response(null, { status: 403 })
  const body: unknown = await http.json().catch(() => null)
  if (!record(body)) return response(refused)
  const path = await enter(http, body)
  if (!path) return response(expired)
  if (typeof path !== 'string') return response(path)
  const guest = await open(path, http, body)
  return response(guest ? await participate(guest) : expired)
}

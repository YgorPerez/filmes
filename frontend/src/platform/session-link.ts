import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import {
  billboardModel,
  billboardPeople,
  currentVersion,
  appPick,
  engineOrder,
  filmCards,
  isMapping,
  isOpen,
  isSequence,
  latestRanking,
  gesturedFilms,
  latestVotes,
  groupPickQuestion,
  newSinceVote,
  pairwiseQuestions,
  pyStrValue,
  readPeople,
  childAges,
  readSession,
  requestLabelParts,
  sessionGuests,
  sessionJoinCode,
  sessionNominations,
  sessionVersions,
  sessionVoters,
  shownFilms,
  tonightOf,
  yamlToJson,
  type Engine,
  type PublicFilmCard,
  type ShownFilm,
  type VoteValue,
  type WatchProviders,
  type YamlMapping,
} from '@filmes/engine'
import { field } from '#/content/form-fields'
import {
  sessionLinkPath,
  sessionLinkSearch,
  type SessionLinkSearch,
} from '#/content/session-link-address'
import { openAuthDatabase } from './auth-database'
import { linkWanted, type WantedList } from './household-list-wanted'
import { fromThisSite } from './same-site'
import { attendeeSlugs } from './session-fields'

/** A Presente as the link shows her: her colour and initial are the
 * Cartaz's; `owner` marks who opened the Session, `dono` any Dono among
 * them (she decides herself whether her answers become taste, #1214),
 * `guest` one who joined by the link (#399), who may bring her own
 * Letterboxd or Trakt. */
export type LinkPerson = {
  person: string
  name: string
  initial: string
  color: number
  owner: boolean
  dono?: boolean
  guest?: boolean
  /** A child (her birth year, #1116): the link speaks to her as one
   * (#1222). */
  child?: true
}

/** A film of the current screen, with its public card (null when the
 * Catálogo no longer has it), the chosen Presente's standing Voto on it
 * and whether it came in after her last Voto (`new`, the NOVO sticker on
 * the swipe and the ranking, #380). */
export type LinkFilm = {
  position: number
  id: string
  title: string
  new: boolean
  card: PublicFilmCard | null
  mine: VoteValue | null
  /** Who nominated it (#506), by name, "você" for the chosen Presente
   * (#935), and whether she is among them; absent when nobody did. */
  nomination?: { by: string[]; yours: boolean; notMoods?: string }
  /** Escolha do app (#1001): the engine would have put it first and the
   * group's Ordem put another film first. Only once she has voted: before,
   * she sees the engine's order, whose first is this film anyway. */
  appPick?: true
}

/** What anyone with the link sees: no Evidence, Fato or Nota prevista. */
export type SessionLinkView = {
  session: string
  version: number
  /** The Session's day, ISO. */
  date: string
  /** Who opened the Session, when she is among the Presentes' names. */
  owner: string | null
  attendees: LinkPerson[]
  selected: LinkPerson | null
  /** The night's shelf label, the Cartaz's words (#939): the duration,
   * the Climas and the Restrições the Dono asked for. */
  shelf: string[]
  /** The current screen, only once a Presente is chosen. */
  films: LinkFilm[]
  /** The films her não (`no`) and her "vi" (`seen`) took out of the
   * Session, by title; a film she both voted não on and saw is `seen`. */
  left: { no: string[]; seen: string[] }
  /** How many films of the screen came in by an Indicação (#506), on
   * top of the ones the filmes picked; absent with none. */
  nominated?: number
  /** Her Ordem of her latest submission (#379), films of the screen only;
   * absent when she has none. */
  ranking?: string[]
  /** How many Perguntas par a par are left for her, and 1 for the groups
   * to pick first (#415); 0 without any. */
  questions: number
  /** Hoje é este (#398), once every Presente voted or a Dono confirmed
   * it: the first film of the group order, with its Motivo as the chosen
   * Presente's sheet has it (the opener's names everyone). */
  tonight?: LinkTonight
  /** The Lista da Casa of the Session's Casa (#502), when the chosen
   * Presente is in it, and the Dono who signs her changes to it. */
  wanted?: { list: WantedList; signer: string }
  /** Todos toparam (#647): the films every Presente sent a yes to, in the
   * group order, while no Dono confirmed tonight's film; absent with none. */
  allYes?: string[]
}

/** Tonight's film on the link. */
export type LinkTonight = {
  film: string
  title: string
  reason: string | null
  confirmed: boolean
  /** The Votos' match confirmed it (#1511): "Deu match". */
  match?: true
  /** Where to watch it in Brazil (#482), as the Cartaz's card has it. */
  watchProviders?: WatchProviders
}

export function signingKey(path: string, issue: boolean): Uint8Array | null {
  using db = openAuthDatabase(path)
  const select = db.prepare('SELECT secret FROM session_link_key WHERE id = 1')
  const existing = select.get()
  if (existing?.secret instanceof Uint8Array) return existing.secret
  if (!issue) return null
  // Both images can serve the site during a deploy. Use the key that won.
  db.prepare('INSERT OR IGNORE INTO session_link_key VALUES (1, ?)').run(
    randomBytes(32),
  )
  const created = select.get()?.secret
  return created instanceof Uint8Array ? created : null
}

function sign(session: string, key: Uint8Array) {
  return createHmac('sha256', key)
    .update('session-link:v1\0')
    .update(session)
    .digest('base64url')
}

/** How long a Como foi link opens (#581): 14 days from the day it was
 * issued. */
const QUICK_REACTION_DAYS = 14
const DAY_MS = 86_400_000

const quickReactionMac = (
  session: string,
  person: string,
  day: string,
  key: Uint8Array,
) =>
  createHmac('sha256', key)
    .update('como-foi:v1\0')
    .update(`${session}\0${person}\0${day}`)
    .digest('base64url')

/** The key of a Como foi link (#581): the day it was issued (`YYYYMMDD`)
 * and the HMAC, with the Session link's key, over the Session, the
 * Presente, `como-foi` and that day. Null without a key yet. */
export function quickReactionKey(
  session: string,
  person: string,
  today: string,
  database: string,
): string | null {
  const key = signingKey(database, true)
  const day = today.replaceAll('-', '')
  return key ? `${day}.${quickReactionMac(session, person, day, key)}` : null
}

/** Whether `chave` is the Como foi key of the Session and the Presente,
 * issued at most 14 days before `today`. */
export function quickReactionSigned(
  session: string,
  person: string,
  chave: string,
  today: string,
  database: string,
): boolean {
  const parts = /^(\d{4})(\d{2})(\d{2})\.([\w-]{43})$/u.exec(chave)
  if (parts === null) return false
  const [, year, month, day, mac] = parts
  const age =
    (Date.parse(today) - Date.parse(`${year}-${month}-${day}`)) / DAY_MS
  if (!(age >= 0 && age <= QUICK_REACTION_DAYS)) return false
  const key = signingKey(database, false)
  return (
    key !== null &&
    timingSafeEqual(
      Buffer.from(mac!),
      Buffer.from(
        quickReactionMac(session, person, `${year}${month}${day}`, key),
      ),
    )
  )
}

async function openSession(engine: Engine, session: string) {
  const result = await engine.run(readSession(session))
  if (result.exitCode !== 0 || !isOpen(result.output.frontmatter)) return null
  return result.output.frontmatter
}

/** The Presente the link names, when the link is good, its Session open
 * and she is among its Presentes; never the Dono who opened it, whom the
 * link alone does not speak for (#376). */
export async function linkAttendee(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
): Promise<string | null> {
  const session = signedSession(search, database)
  if (session === null || !search.presente) return null
  const front = await openSession(engine, session)
  if (!front) return null
  const owner = yamlToJson(front.get('owner') ?? null)
  const attendees = attendeeSlugs(yamlToJson(front.get('attendees') ?? null))
  return search.presente !== owner && attendees.includes(search.presente)
    ? search.presente
    : null
}

/** The shareable address of `session`, signed, with `person` chosen when
 * given (the Convite, #585): no check of who asks.
 * The MCP's `billboard` tool checks that itself (#396). */
export function signedSessionLink(
  session: string,
  database: string,
  origin: string | undefined,
  person?: string,
): string | null {
  if (!origin) return null
  const key = signingKey(database, true)
  return key
    ? new URL(sessionLinkPath(session, sign(session, key), person), origin).href
    : null
}

/** The path of `session`'s link with `person` chosen, signed: for a page
 * that already checked who she is (Como foi, #939). Null without a key. */
export function signedSessionLinkPath(
  session: string,
  person: string,
  database: string,
): string | null {
  const key = signingKey(database, false)
  return key ? sessionLinkPath(session, sign(session, key), person) : null
}

/** The shareable address of an open Session, issued to the Dono who
 * opened it and to every other Dono among its Presentes (#1076). */
export async function issueSessionLink(
  session: string,
  owner: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<string | null> {
  if (!origin) return null
  const front = await openSession(engine, session)
  if (!front) return null
  if (
    front.get('owner') !== owner &&
    !(await attendingDono(front, owner, engine))
  )
    return null
  return signedSessionLink(session, database, origin)
}

/** Whether `person` is among the Session's Presentes and is a Dono. */
async function attendingDono(
  front: YamlMapping,
  person: string,
  engine: Engine,
): Promise<boolean> {
  const attendees = attendeeSlugs(yamlToJson(front.get('attendees') ?? null))
  if (!attendees.includes(person)) return false
  const people = await engine.run(readPeople)
  return (
    people.exitCode === 0 &&
    people.output.some((p) => p.slug === person && p.owner)
  )
}

/** The open Session's join code (#646), given now when it has none; null
 * when the engine could not (the Cartaz shows the QR alone). */
export async function joinCodeFor(
  session: string,
  engine: Engine,
): Promise<string | null> {
  const result = await engine.run(sessionJoinCode(session))
  return result.exitCode === 0 ? result.output : null
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** The Session whose signature `chave` carries, or null: the link was
 * issued for it. */
export function signedSession(
  { sessao, chave }: SessionLinkSearch,
  database: string,
): string | null {
  if (!sessao || chave?.length !== 43 || !/^[\w-]+$/u.test(chave)) return null
  const key = signingKey(database, false)
  return key !== null &&
    timingSafeEqual(Buffer.from(chave), Buffer.from(sign(sessao, key)))
    ? sessao
    : null
}

/** A Session the link was issued for, now closed: its page says the
 * Session ended, with the film the Feedback chose (null for "não vimos
 * nada"), instead of that the link is broken. */
export type ClosedSession = { chosen: string | null } | 'deleted'

/** The closed Session `search` was issued for, or null: a broken link,
 * or a Session still open. */
export async function closedSessionLink(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
): Promise<ClosedSession | null> {
  const session = signedSession(search, database)
  if (session === null) return null
  const result = await engine.run(readSession(session))
  if (result.exitCode !== 0)
    return result.output.error.code === 'deleted_session' ? 'deleted' : null
  const front = result.output.frontmatter
  if (isOpen(front)) return null
  const chosen = text(front.get('chosen'))
  if (chosen === null) return { chosen: null }
  const shown = sessionVersions(front)
    .flatMap(shownFilms)
    .find((film) => film.id === chosen)
  const card = (await cardsById(engine, [chosen])).get(chosen)
  return { chosen: card?.title ?? shown?.title ?? chosen }
}

/** The public cards of `ids`, by id; none when the engine could not
 * read them (the page shows the titles alone). */
export async function cardsById(
  engine: Engine,
  ids: readonly string[],
): Promise<ReadonlyMap<string, PublicFilmCard>> {
  const cards = await engine.run(filmCards(ids))
  return new Map(cards.exitCode === 0 ? cards.output.map((c) => [c.id, c]) : [])
}

/** The current version's screen as `person` sees it: in the group's order
 * once she has voted (`sessionVoters`: her Votos form, even with only Vi
 * gestures), and before that in the engine's (#397),
 * since the group's would show the others' yes films. Numbered from 1. */
function screenFor(
  current: YamlMapping,
  voted: boolean,
): ReadonlyArray<ShownFilm> {
  const screen = shownFilms(current)
  const order = voted ? null : engineOrder(current)
  if (order === null) return screen
  const at = (id: string) => {
    const i = order.indexOf(id)
    return i === -1 ? order.length : i
  }
  return screen
    .toSorted((x, y) => at(x.id) - at(y.id) || x.position - y.position)
    .map((film, i) => ({ ...film, position: i + 1 }))
}

/** The screen of the current version, with her Votos and the cards. */
async function screenOf(
  front: YamlMapping,
  session: string,
  { person, owner: opener }: LinkPerson,
  engine: Engine,
  names: ReadonlyMap<string, string>,
): Promise<
  Pick<
    SessionLinkView,
    'films' | 'left' | 'questions' | 'ranking' | 'nominated'
  >
> {
  const mine = latestVotes(front, person)
  const nominated = nominationsOf(front, person, names)
  const notMoods = notMoodsOf(currentVersion(front))
  const voted = sessionVoters(front).has(person)
  const screen = screenFor(currentVersion(front), voted)
  const picked = voted ? appPick(currentVersion(front)) : null
  const fresh = newSinceVote(front, person)
  const byId = await cardsById(
    engine,
    screen.map((f) => f.id),
  )
  const titles = new Map(
    sessionVersions(front)
      .flatMap(shownFilms)
      .map((f) => [f.id, f.title ?? f.id]),
  )
  const onScreen = new Set(screen.map((f) => f.id))
  const ranking = (latestRanking(front, person) ?? []).filter((film) =>
    onScreen.has(film),
  )
  const nominatedCount = screen.filter((f) => nominated.has(f.id)).length
  return {
    ...(ranking.length > 0 && { ranking }),
    ...(nominatedCount > 0 && { nominated: nominatedCount }),
    questions: opener ? 0 : await questionsLeft(engine, session, person),
    films: screen.map((film) => {
      const card = byId.get(film.id) ?? null
      return {
        position: film.position,
        id: film.id,
        title: card?.title ?? film.title ?? film.id,
        new: fresh.has(film.id),
        card,
        mine: mine.get(film.id) ?? null,
        ...(nominated.has(film.id) && {
          nomination: withNotMoods(
            nominated.get(film.id),
            notMoods.get(film.id),
          ),
        }),
        ...(film.id === picked && { appPick: true as const }),
      }
    }),
    // Her não, and her Vi e gostei / Vi e não gostei (#378), which take
    // the film out too (#420), each said apart (#1288).
    left: leftBy(mine, seenBy(front, person), (film) =>
      onScreen.has(film) ? null : (titles.get(film) ?? film),
    ),
  }
}

/** The films `person` said Vi e gostei or Vi e não gostei to (#378), and
 * the ones a version dropped because she saw them: what she marked in Quem
 * já viu? leaves through a redo whose `dropped` says `seen` with her name
 * (#1354), as the Cartaz's Já vi for her. */
const seenBy = (front: YamlMapping, person: string): Set<string> =>
  new Set([
    ...[...gesturedFilms(front)].flatMap(([film, people]) =>
      people.includes(person) ? [film] : [],
    ),
    ...sessionVersions(front).flatMap((version) =>
      droppedSeen(version, person),
    ),
  ])

/** The films `version` dropped with the `seen` cause naming `person`. */
function droppedSeen(version: YamlMapping, person: string): string[] {
  const dropped = version.get('dropped')
  if (!isSequence(dropped)) return []
  return dropped.flatMap((drop) => {
    if (!isMapping(drop) || drop.get('cause') !== 'seen') return []
    const people = drop.get('people')
    return isSequence(people) && people.some((p) => pyStrValue(p) === person)
      ? [pyStrValue(drop.get('id') ?? null)]
      : []
  })
}

/** Her não and her "vi" as titles, off the screen (`title` null); a film
 * in both counts as seen. */
function leftBy(
  mine: ReadonlyMap<string, VoteValue>,
  seen: ReadonlySet<string>,
  title: (film: string) => string | null,
): { no: string[]; seen: string[] } {
  const titled = (films: Iterable<string>) =>
    [...films].flatMap((film) => title(film) ?? [])
  const no = [...mine].flatMap(([film, vote]) =>
    vote === 'no' && !seen.has(film) ? [film] : [],
  )
  return { no: titled(no), seen: titled(seen) }
}

/** Film → the Climas a nominated film is not (#937), from the line the
 * version saved, "indicado por Iara, mas não é leve": the Cartaz's words. */
function notMoodsOf(version: YamlMapping): ReadonlyMap<string, string> {
  const tails = new Map<string, string>()
  const listed = version.get('recommendation')
  if (!isSequence(listed)) return tails
  for (const film of listed) {
    if (!isMapping(film)) continue
    const line = film.get('nomination')
    const tail =
      typeof line === 'string' ? /, mas não é (.+)$/u.exec(line)?.[1] : null
    if (tail) tails.set(pyStrValue(film.get('id') ?? null), tail)
  }
  return tails
}

const withNotMoods = <T extends object>(
  nomination: T | undefined,
  notMoods: string | undefined,
) =>
  nomination && notMoods !== undefined
    ? { ...nomination, notMoods }
    : nomination

/** Film → who nominated it (#506), as the link names them: "você" for
 * `person` (#935). */
function nominationsOf(
  front: YamlMapping,
  person: string,
  names: ReadonlyMap<string, string>,
): ReadonlyMap<string, { by: string[]; yours: boolean }> {
  const by = new Map<string, { by: string[]; yours: boolean }>()
  for (const nomination of sessionNominations(front)) {
    const mine = nomination.person === person
    const name = mine ? 'você' : (names.get(nomination.person) ?? '')
    if (name === '') continue
    const listed = by.get(nomination.film) ?? { by: [], yours: false }
    by.set(nomination.film, {
      by: [...listed.by, name],
      yours: listed.yours || mine,
    })
  }
  return by
}

/** Hoje é este for `person` (#398), none while some Presente has not
 * voted and no Dono confirmed, and Todos toparam (#647). */
async function tonightFor(
  front: YamlMapping,
  session: string,
  { person, owner: opener }: LinkPerson,
  engine: Engine,
): Promise<{ tonight?: LinkTonight; allYes?: string[] }> {
  const tonight = tonightOf(front)
  if (tonight === null) return {}
  const allYes =
    tonight.allYes.length > 0 ? { allYes: [...tonight.allYes] } : {}
  if (!tonight.confirmed && tonight.waiting.length > 0) return allYes
  const made = await engine.run(
    billboardModel(opener ? { session } : { session, viewers: [person] }),
    { owner: person },
  )
  const model = made.exitCode === 0 ? made.output.tonight : undefined
  return {
    ...allYes,
    tonight: {
      film: tonight.film,
      title: model?.title ?? tonight.title,
      reason: model?.reason ?? null,
      confirmed: tonight.confirmed,
      ...(tonight.match && { match: true as const }),
      ...(model?.watchProviders !== undefined && {
        watchProviders: model.watchProviders,
      }),
    },
  }
}

/** How many Perguntas par a par are left for a guest, and 1 for the groups
 * to pick first (#415). The opener has none here. */
async function questionsLeft(
  engine: Engine,
  session: string,
  person: string,
): Promise<number> {
  const [asked, picks] = await Promise.all([
    engine.run(pairwiseQuestions({ session, person })),
    engine.run(groupPickQuestion({ session, person })),
  ])
  return (
    (asked.exitCode === 0 ? asked.output.pairs.length : 0) +
    (picks.exitCode === 0 && picks.output !== null ? 1 : 0)
  )
}

/** The shelf label's parts, as the Cartaz says them (#939), without the
 * IMDb floor, which holds for every Recomendação. */
const shelfOf = (front: YamlMapping): string[] => requestLabelParts(front, null)

/** The child Restrição's part of the label ("com criança de 9 anos"):
 * not said to the child herself, who reads the link (#1222). */
const CHILD_PART = /^(com criança|sem limite de idade)/u

/** Revalidate the capability and current Presentes before returning any data.
 * The anonymous view receives an explicit projection of the Session.
 * `viewer` is the logged-in Dono's Pessoa, or null: the opener is chosen
 * only when she is the one logged in (her Cartaz's Votar, #376), so the
 * link alone never votes as her. */
export async function resolveSessionLink(
  search: SessionLinkSearch,
  engine: Engine,
  database: string,
  viewer: string | null,
): Promise<SessionLinkView | null> {
  const sessao = signedSession(search, database)
  if (sessao === null) return null
  const { presente } = search
  const front = await openSession(engine, sessao)
  if (!front) return null
  const [people, ages] = await Promise.all([
    engine.run(readPeople),
    engine.run(childAges),
  ])
  if (people.exitCode !== 0) return null
  const children = new Set(ages.exitCode === 0 ? Object.keys(ages.output) : [])
  const names = new Map(people.output.map((p) => [p.slug, p.name]))
  const donos = new Set(people.output.filter((p) => p.owner).map((p) => p.slug))
  const owner = text(yamlToJson(front.get('owner') ?? null))
  const guests = new Set(sessionGuests(front))
  const attendees: LinkPerson[] = billboardPeople(
    attendeeSlugs(yamlToJson(front.get('attendees') ?? null)),
    names,
    owner,
  ).map(({ slug, name, initial, color, owner: opened }) => ({
    person: slug,
    name,
    initial,
    color,
    owner: opened,
    ...(donos.has(slug) && { dono: true }),
    ...(guests.has(slug) && { guest: true }),
    ...(children.has(slug) && { child: true as const }),
  }))
  const selected =
    attendees.find(
      (p) => p.person === presente && (!p.owner || p.person === viewer),
    ) ?? null
  return {
    session: sessao,
    version: Number(yamlToJson(currentVersion(front).get('version') ?? null)),
    date: String(yamlToJson(front.get('date') ?? null)),
    owner: owner === null ? null : (names.get(owner) ?? null),
    attendees,
    selected,
    shelf: shelfOf(front).filter(
      (part) => !(selected?.child && CHILD_PART.test(part)),
    ),
    ...(selected
      ? {
          ...(await screenOf(
            front,
            sessao,
            selected,
            engine,
            new Map(attendees.map((p) => [p.person, p.name])),
          )),
          ...(await tonightFor(front, sessao, selected, engine)),
          ...(await linkWanted(
            engine,
            text(yamlToJson(front.get('household') ?? null)),
            owner,
            selected.person,
          )),
        }
      : { films: [], left: { no: [], seen: [] }, questions: 0 }),
  }
}

/** A form posted from the link with its Presente: 403 from another site,
 * else the form and the link's address it names (still unchecked; the
 * caller revalidates it with `resolveSessionLink`). */
export async function linkPost(
  request: Request,
  origin: string | undefined,
): Promise<Response | { form: FormData; search: SessionLinkSearch }> {
  if (!fromThisSite(request, origin))
    return new Response('Origem recusada', { status: 403 })
  const form = await request.formData()
  const search = sessionLinkSearch({
    sessao: field(form, 'sessao'),
    chave: field(form, 'chave'),
    presente: field(form, 'presente'),
  })
  return { form, search }
}
